"""Original head as one mesh, plus separate eyes and WEIGHT MASKS:
  bigote  (mustache)  -> follows the jaw
  cejas   (brows)     -> brow_L / brow_R bones
  cabello (the 3 hair strands on each side) -> whisk_L / whisk_R bones
Heat-map overlay meshes (mascara_*) show each mask in the viewer. Gray background for previews."""
import bpy, bmesh, math, os, json, struct, sys
import numpy as np
from mathutils import Vector

sys.path.insert(0, r"C:\code\simiagente-3d\scripts")
import segment_lib as S

SRC = r"C:\code\simiagente-3d\source\head_original.glb"
OUT_GLB = r"C:\code\simiagente-3d\web\model\head_rigged.glb"
RENDERS = r"C:\code\simiagente-3d\renders\masks"
BLEND = r"C:\code\simiagente-3d\source\head_masks_rigged.blend"
TEX_OUT = r"C:\code\simiagente-3d\source\textures\cabeza_ojos_piel.png"
os.makedirs(RENDERS, exist_ok=True)
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
os.makedirs(os.path.dirname(TEX_OUT), exist_ok=True)
GRAY = (0.55, 0.56, 0.58)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
head = [o for o in bpy.data.objects if o.type == 'MESH'][0]
head.name = 'cabeza'
me = head.data
N = len(me.vertices)
img = bpy.data.images[0]
W, H = img.size
px = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)
uvl = me.uv_layers.active.data


def sample_rgb(u, v):
    x = min(max(int(u * W), 0), W - 1); y = min(max(int(v * H), 0), H - 1)
    p = px[y, x]
    return (float(p[0]), float(p[1]), float(p[2]))


# ---------- 1. element labels from the original texture + position ----------
labels = []
for p in me.polygons:
    us = [uvl[li].uv for li in p.loop_indices]
    u = sum(q.x for q in us) / len(us); v = sum(q.y for q in us) / len(us)
    labels.append(S.label_face(S.cls(sample_rgb(u, v)), p.center.x, p.center.y, p.center.z))
print("LABELS", {k: labels.count(k) for k in sorted(set(labels))})


# ---------- 2. eyes: geometry patch, repainted to skin in the texture ----------
EYE_C = {'ojo_L': (-0.10, 0.585), 'ojo_R': (0.10, 0.585)}
eye_faces = {'ojo_L': [], 'ojo_R': []}
for i, p in enumerate(me.polygons):
    c = p.center
    if c.y > -0.12: continue
    for name, (cx, cz) in EYE_C.items():
        if ((c.x - cx) / 0.05) ** 2 + ((c.z - cz) / 0.07) ** 2 <= 1.0:
            eye_faces[name].append(i)

r, g, b = px[..., 0], px[..., 1], px[..., 2]
skin_mask = (r > 0.8) & (g > 0.45) & (g < 0.75) & (b < 0.5)
skin = np.median(px[skin_mask][:, :3], axis=0)


def paint_faces(face_idx, color):
    for i in face_idx:
        p = me.polygons[i]
        uv = [(uvl[li].uv.x * W, uvl[li].uv.y * H) for li in p.loop_indices]
        for k in range(1, len(uv) - 1):
            tri = [uv[0], uv[k], uv[k + 1]]
            xs = [t[0] for t in tri]; ys = [t[1] for t in tri]
            x0 = max(int(min(xs)) - 2, 0); x1 = min(int(max(xs)) + 3, W - 1)
            y0 = max(int(min(ys)) - 2, 0); y1 = min(int(max(ys)) + 3, H - 1)
            if x1 < x0 or y1 < y0: continue
            gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
            (ax, ay), (bx, by), (cx, cy) = tri
            den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
            if abs(den) < 1e-9: continue
            w1 = ((by - cy) * (gx - cx) + (cx - bx) * (gy - cy)) / den
            w2 = ((cy - ay) * (gx - cx) + (ax - cx) * (gy - cy)) / den
            w3 = 1 - w1 - w2
            m = (w1 >= -0.05) & (w2 >= -0.05) & (w3 >= -0.05)
            yi, xi = np.nonzero(m)
            px[y0 + yi, x0 + xi, :3] = color


paint_faces(eye_faces['ojo_L'] + eye_faces['ojo_R'], skin)
fixed = bpy.data.images.new("cabeza_ojos_piel", width=W, height=H, alpha=True)
fixed.pixels.foreach_set(px.ravel())
fixed.update()
fixed.filepath_raw = TEX_OUT; fixed.file_format = 'PNG'; fixed.save(); fixed.pack()
for mat in me.materials:
    if mat and mat.use_nodes:
        for node in mat.node_tree.nodes:
            if node.type == 'TEX_IMAGE':
                node.image = fixed

eye_mat = bpy.data.materials.new("ojo_negro"); eye_mat.use_nodes = True
bs = eye_mat.node_tree.nodes["Principled BSDF"]
bs.inputs["Base Color"].default_value = (0.02, 0.02, 0.025, 1)
bs.inputs["Roughness"].default_value = 0.12


def make_eye(side):
    cx = -0.10 if side == 'L' else 0.10
    tilt = math.radians(-15)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=1.0)
    for v in bm.verts:
        x, y, z = v.co.x * 0.043, v.co.y * 0.03, v.co.z * 0.062
        yr = y * math.cos(tilt) - z * math.sin(tilt)
        zr = y * math.sin(tilt) + z * math.cos(tilt)
        v.co = Vector((cx + x, -0.235 + yr, 0.585 + zr))
    me_eye = bpy.data.meshes.new('ojo_%s_mesh' % side)
    bm.to_mesh(me_eye); bm.free(); me_eye.update()
    obj = bpy.data.objects.new('ojo_' + side, me_eye)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(eye_mat)
    for p in obj.data.polygons: p.use_smooth = True
    return obj


eye_L = make_eye('L'); eye_R = make_eye('R')


# ---------- 3. weight masks (per vertex, 0..1), smoothed over the surface ----------
def vertex_values(label_set, passes=3):
    acc = [0.0] * N; cnt = [0] * N
    for p in me.polygons:
        val = 1.0 if labels[p.index] in label_set else 0.0
        for vi in p.vertices:
            acc[vi] += val; cnt[vi] += 1
    vals = [acc[i] / cnt[i] if cnt[i] else 0.0 for i in range(N)]
    nb = [[] for _ in range(N)]
    for e in me.edges:
        a, bb = e.vertices; nb[a].append(bb); nb[bb].append(a)
    for _ in range(passes):
        vals = [(vals[i] + sum(vals[j] for j in nb[i])) / (1 + len(nb[i])) if nb[i] else vals[i] for i in range(N)]
    return [min(1.0, x * 1.5) for x in vals]


M = {
    'bigote': vertex_values({'bigote'}),
    'cejas_L': vertex_values({'cejas_L'}), 'cejas_R': vertex_values({'cejas_R'}),
    'trazo_L': vertex_values({'trazo_bigote_L'}), 'trazo_R': vertex_values({'trazo_bigote_R'}),
}
for k, vals in M.items():
    print("MASK %-8s max %.2f  vertices>0.05: %d" % (k, max(vals), sum(1 for x in vals if x > 0.05)))


# ---------- 4. armature ----------
bpy.ops.object.armature_add(location=(0, 0, 0))
arm = bpy.context.object; arm.name = "Rig"; arm.data.name = "RigData"
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones
root = eb[0]; root.name = 'root'; root.head = (0, 0, 0); root.tail = (0, 0, 0.1)
for name, h, t, par in [
    ('head', (0, 0, 0.12), (0, 0, 0.85), 'root'),
    ('jaw', (0, 0.12, 0.26), (0, -0.22, 0.2), 'head'),
    ('eye_L', (-0.10, -0.22, 0.58), (-0.10, -0.22, 0.66), 'head'),
    ('eye_R', (0.10, -0.22, 0.58), (0.10, -0.22, 0.66), 'head'),
    ('brow_L', (-0.18, -0.03, 0.78), (-0.18, -0.03, 0.90), 'head'),
    ('brow_R', (0.18, -0.03, 0.78), (0.18, -0.03, 0.90), 'head'),
    ('whisk_L', (-0.30, 0.12, 0.66), (-0.46, 0.18, 0.62), 'head'),
    ('whisk_R', (0.30, 0.12, 0.66), (0.46, 0.18, 0.62), 'head'),
]:
    b = eb.new(name); b.head = h; b.tail = t; b.parent = eb[par]
bpy.ops.object.mode_set(mode='OBJECT')
for pb in arm.pose.bones:
    pb.rotation_mode = 'XYZ'


# ---------- 5. skin weights from the masks ----------
def jaw_weight(z, y):
    a = min(max((0.30 - z) / 0.15, 0.0), 1.0)
    b = min(max((0.10 - y) / 0.25, 0.0), 1.0)
    return a * b


GROUPS = ['head', 'jaw', 'brow_L', 'brow_R', 'whisk_L', 'whisk_R']
gobj = {gname: head.vertex_groups.new(name=gname) for gname in GROUPS}
# The original head is made of separate islands, so weights are smoothed over SPACE (not over the
# mesh edges): islands that touch in space get the same influence and do not pull apart when moving.
from mathutils.kdtree import KDTree
KEYS = ['jaw', 'brow_L', 'brow_R', 'whisk_L', 'whisk_R']
raw = []
for i, v in enumerate(me.vertices):
    x, y, z = v.co
    raw.append({
        'jaw': max(jaw_weight(z, y), 0.45 * M['bigote'][i]),
        'brow_L': 0.7 * M['cejas_L'][i], 'brow_R': 0.7 * M['cejas_R'][i],
        'whisk_L': 0.7 * M['trazo_L'][i], 'whisk_R': 0.7 * M['trazo_R'][i],
    })
kd = KDTree(N)
for i, v in enumerate(me.vertices):
    kd.insert(v.co, i)
kd.balance()
RADIUS = 0.06
for i, v in enumerate(me.vertices):
    acc = {k: 0.0 for k in KEYS}; wsum = 0.0
    for (_co, j, dist) in kd.find_range(v.co, RADIUS):
        k_ = 1.0 - dist / RADIUS
        wsum += k_
        for key in KEYS:
            acc[key] += k_ * raw[j][key]
    w = {key: acc[key] / wsum for key in KEYS}
    total = sum(w.values())
    if total > 1.0:
        w = {k: val / total for k, val in w.items()}
        total = 1.0
    w['head'] = 1.0 - total
    for k, val in w.items():
        if val > 1e-4:
            gobj[k].add([i], val, 'REPLACE')
for obj, bone in ((eye_L, 'eye_L'), (eye_R, 'eye_R')):
    g = obj.vertex_groups.new(name=bone)
    g.add([v.index for v in obj.data.vertices], 1.0, 'REPLACE')
for obj in (head, eye_L, eye_R):
    mod = obj.modifiers.new("Armature", 'ARMATURE'); mod.object = arm
    obj.parent = arm


# ---------- 6. heat-map overlays of the masks ----------
mask_mat = bpy.data.materials.new("mascara_color"); mask_mat.use_nodes = True
mnt = mask_mat.node_tree
mbsdf = mnt.nodes["Principled BSDF"]
mbsdf.inputs["Roughness"].default_value = 0.8
vcol = mnt.nodes.new("ShaderNodeVertexColor"); vcol.layer_name = 'mascara'
mnt.links.new(vcol.outputs["Color"], mbsdf.inputs["Base Color"])


def heat(t):
    t = min(max(t, 0.0), 1.0)
    return (t, 0.25 * (1 - t), 1 - t, 1.0)


def make_overlay(name, vals):
    o = head.copy(); o.data = me.copy(); o.name = name
    bpy.context.collection.objects.link(o)
    m = o.data
    bm = bmesh.new(); bm.from_mesh(m); bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    lay = bm.verts.layers.float.new('mask')
    for v in bm.verts:
        v[lay] = vals[v.index]
    keep = set(f.index for f in bm.faces if max(vals[v.index] for v in f.verts) > 0.05)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keep], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.normal_update()
    for v in bm.verts:
        v.co = v.co + v.normal * 0.004
    mask_vals = [v[lay] for v in bm.verts]
    bm.to_mesh(m); bm.free(); m.update()
    ca = m.color_attributes.new(name='mascara', type='FLOAT_COLOR', domain='POINT')
    for i, t in enumerate(mask_vals):
        ca.data[i].color = heat(t)
    try:
        m.color_attributes.active_color = ca
    except Exception as exc:
        print("active colour not set:", exc)
    m.materials.clear(); m.materials.append(mask_mat)
    mod = o.modifiers.new("Armature", 'ARMATURE'); mod.object = arm
    o.parent = arm
    print("OVERLAY", name, len(m.polygons), "faces")
    return o


overlays = {
    'mascara_bigote': make_overlay('mascara_bigote', M['bigote']),
    'mascara_cejas': make_overlay('mascara_cejas', [M['cejas_L'][i] + M['cejas_R'][i] for i in range(N)]),
    'mascara_cabello': make_overlay('mascara_cabello', [M['trazo_L'][i] + M['trazo_R'][i] for i in range(N)]),
}


# ---------- 7. clips ----------
def reset_pose():
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)


def new_action(name):
    reset_pose()
    if arm.animation_data is None: arm.animation_data_create()
    act = bpy.data.actions.new(name)
    act.use_fake_user = True  # keep every clip when the .blend is saved
    arm.animation_data.action = act
    return act


def K(bone, f, rot=None, scl=None, loc=None):
    pb = arm.pose.bones[bone]
    if loc is not None: pb.location = loc; pb.keyframe_insert('location', frame=f)
    if rot is not None: pb.rotation_euler = rot; pb.keyframe_insert('rotation_euler', frame=f)
    if scl is not None: pb.scale = scl; pb.keyframe_insert('scale', frame=f)


Z = (0, 0, 0); ONE = (1, 1, 1); CLOSED = (1, 0.1, 1)
BOTH_EYES = ('eye_L', 'eye_R')

new_action('idle')
for f, a in [(0, 0.0), (24, 0.04), (48, 0.0)]:
    K('head', f, rot=(0, 0, a))
for f, a in [(0, 0.0), (24, 0.015), (48, 0.0)]:
    K('head', f, rot=(a, 0, 0))
for e in BOTH_EYES:
    for f, s in [(0, ONE), (38, ONE), (40, CLOSED), (42, ONE), (48, ONE)]:
        K(e, f, scl=s)

new_action('hablar')
for f, a in [(0, 0.0), (6, 0.09), (12, 0.0), (18, 0.09), (24, 0.0), (30, 0.09), (36, 0.0), (42, 0.09), (48, 0.0)]:
    K('jaw', f, rot=(a, 0, 0))
for f, a in [(0, 0.0), (12, 0.03), (24, 0.0), (36, 0.03), (48, 0.0)]:
    K('head', f, rot=(a, 0, 0))
for e in BOTH_EYES:
    for f, s in [(0, ONE), (18, ONE), (20, CLOSED), (22, ONE), (48, ONE)]:
        K(e, f, scl=s)

new_action('sorpresa')
for f, a in [(0, 0.0), (8, 0.1), (28, 0.1), (36, 0.0)]:
    K('jaw', f, rot=(a, 0, 0))
for bname in ('brow_L', 'brow_R'):
    for f, l in [(0, Z), (8, (0, 0.03, 0)), (28, (0, 0.03, 0)), (36, Z)]:
        K(bname, f, loc=l)
for e in BOTH_EYES:
    for f, s in [(0, ONE), (8, (1, 1.25, 1)), (28, (1, 1.25, 1)), (36, ONE)]:
        K(e, f, scl=s)

new_action('feliz')
for f, a in [(0, 0.0), (12, -0.06), (24, 0.0), (36, 0.06), (48, 0.0)]:
    K('head', f, rot=(0, 0, a))
for e in BOTH_EYES:
    for f, s in [(0, ONE), (8, (1, 0.5, 1)), (40, (1, 0.5, 1)), (48, ONE)]:
        K(e, f, scl=s)
for f, a in [(0, 0), (6, 0.15), (12, 0), (18, -0.15), (24, 0), (30, 0.15), (36, 0), (42, -0.15), (48, 0)]:
    K('whisk_L', f, rot=(0, 0, a)); K('whisk_R', f, rot=(0, 0, -a))

ACTIONS = {a.name: a for a in bpy.data.actions}
arm.animation_data.action = ACTIONS['idle']
reset_pose()
print("ACTIONS", list(ACTIONS))

# ---------- 8. export ----------
bpy.ops.object.select_all(action='DESELECT')
for o in [arm, head, eye_L, eye_R] + list(overlays.values()):
    o.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', use_selection=True,
                          export_animations=True, export_animation_mode='ACTIONS',
                          export_apply=False, export_vertex_color='ACTIVE')
with open(OUT_GLB, 'rb') as fh: data = fh.read()
jlen = struct.unpack('<I', data[12:16])[0]
j = json.loads(data[20:20 + jlen])
print("GLB animations", [a.get('name') for a in j.get('animations', [])], "skins", len(j.get('skins', [])),
      "meshes", [m.get('name') for m in j.get('meshes', [])])

# ---------- 9. previews on a gray background ----------
scene = bpy.context.scene
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 48
scene.render.resolution_x = 640; scene.render.resolution_y = 640
world = bpy.data.worlds.new("World"); scene.world = world; world.use_nodes = True
bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (*GRAY, 1); bg.inputs[1].default_value = 1.0
sun_d = bpy.data.lights.new("Sun", type='SUN'); sun_d.energy = 3.0
sun = bpy.data.objects.new("Sun", sun_d); scene.collection.objects.link(sun)
sun.rotation_euler = (math.radians(50), 0, math.radians(30))
cam_d = bpy.data.cameras.new("Cam"); cam = bpy.data.objects.new("Cam", cam_d)
scene.collection.objects.link(cam); scene.camera = cam
CENTER = Vector((0, 0, 0.44))


def aim(d, dist):
    cam.location = CENTER + Vector(d).normalized() * dist + Vector((0, 0, 0.1))
    cam.rotation_euler = (CENTER - cam.location).to_track_quat('-Z', 'Y').to_euler()


def show_only(name):
    for k, o in overlays.items():
        o.hide_render = (k != name) if name else True


def shot(path):
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("RENDERED", os.path.basename(path))


aim((-0.15, -1.0, 0.12), 1.9)
arm.animation_data.action = ACTIONS['idle']; scene.frame_set(0)
show_only(None); shot(os.path.join(RENDERS, "base_front.png"))
for k in overlays:
    show_only(k); shot(os.path.join(RENDERS, "%s.png" % k))
show_only(None)
arm.animation_data.action = ACTIONS['sorpresa']; scene.frame_set(8)
shot(os.path.join(RENDERS, "pose_sorpresa_f08.png"))
arm.animation_data.action = ACTIONS['feliz']; scene.frame_set(6)
shot(os.path.join(RENDERS, "pose_feliz_f06.png"))

bpy.ops.wm.save_as_mainfile(filepath=BLEND)
print("SAVED", BLEND)
