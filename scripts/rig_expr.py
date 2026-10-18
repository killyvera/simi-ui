"""Full face rig on the original head: jaw, mouth (boca) + upper lip + mouth corners, mustache, brows,
ears, hair strands and eyes. Weights are smooth (Gaussian / smoothstep falloff, then spatially blended),
so the skin deforms like liquify. Clips: expressions (feliz, triste, enojado, sorpresa, miedo, asco,
pensativo, guino), visemes for lipsync (v_rest, v_mbp, v_aa, v_ee, v_oo, v_uu, v_fv, v_ltd, v_ss),
plus idle and hablar. Heat-map overlays show the weight of each region."""
import bpy, bmesh, math, os, json, struct, sys
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree

sys.path.insert(0, r"C:\code\simiagente-3d\scripts")
import segment_lib as S

SRC = r"C:\code\simiagente-3d\source\head_original.glb"
OUT_GLB = r"C:\code\simiagente-3d\web\model\head_rigged.glb"
BLEND = r"C:\code\simiagente-3d\source\head_expr_rigged.blend"
TEX_OUT = r"C:\code\simiagente-3d\source\textures\cabeza_expr.png"
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
os.makedirs(os.path.dirname(TEX_OUT), exist_ok=True)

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


# ---------- 1. labels from the original texture ----------
labels = []
for p in me.polygons:
    us = [uvl[li].uv for li in p.loop_indices]
    u = sum(q.x for q in us) / len(us); v = sum(q.y for q in us) / len(us)
    labels.append(S.label_face(S.cls(sample_rgb(u, v)), p.center.x, p.center.y, p.center.z))

# ---------- 2. eyes and mouth: repaint their texture area to skin (they become separate objects) ----------
EYE_C = {'ojo_L': (-0.10, 0.585), 'ojo_R': (0.10, 0.585)}
eye_faces = []
for i, p in enumerate(me.polygons):
    c = p.center
    if c.y > -0.12: continue
    for (cx, cz) in EYE_C.values():
        if ((c.x - cx) / 0.05) ** 2 + ((c.z - cz) / 0.07) ** 2 <= 1.0:
            eye_faces.append(i)
mouth_faces = [i for i, lab in enumerate(labels) if lab == 'boca']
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


paint_faces(eye_faces + mouth_faces, skin)
fixed = bpy.data.images.new("cabeza_expr", width=W, height=H, alpha=True)
fixed.pixels.foreach_set(px.ravel())
fixed.update()
fixed.filepath_raw = TEX_OUT; fixed.file_format = 'PNG'; fixed.save(); fixed.pack()
for mat in me.materials:
    if mat and mat.use_nodes:
        for node in mat.node_tree.nodes:
            if node.type == 'TEX_IMAGE':
                node.image = fixed
print("EYE FACES", len(eye_faces), "MOUTH FACES", len(mouth_faces))

eye_mat = bpy.data.materials.new("ojo_negro"); eye_mat.use_nodes = True
bs = eye_mat.node_tree.nodes["Principled BSDF"]
bs.inputs["Base Color"].default_value = (0.02, 0.02, 0.025, 1)
bs.inputs["Roughness"].default_value = 0.12
mouth_mat = bpy.data.materials.new("boca_interior"); mouth_mat.use_nodes = True
ms = mouth_mat.node_tree.nodes["Principled BSDF"]
ms.inputs["Base Color"].default_value = (0.38, 0.05, 0.07, 1)
ms.inputs["Roughness"].default_value = 0.45


def ellipsoid(name, center, radii, material, tilt_deg=0.0):
    """UV sphere scaled to radii, optionally tilted around X (top leaning back), moved to center."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=1.0)
    t = math.radians(tilt_deg)
    for v in bm.verts:
        x, y, z = v.co.x * radii[0], v.co.y * radii[1], v.co.z * radii[2]
        yr = y * math.cos(t) - z * math.sin(t)
        zr = y * math.sin(t) + z * math.cos(t)
        v.co = Vector((center[0] + x, center[1] + yr, center[2] + zr))
    m = bpy.data.meshes.new(name + "_mesh")
    bm.to_mesh(m); bm.free(); m.update()
    o = bpy.data.objects.new(name, m)
    bpy.context.collection.objects.link(o)
    m.materials.append(material)
    for p in m.polygons: p.use_smooth = True
    return o


eye_L = ellipsoid('ojo_L', (-0.10, -0.235, 0.585), (0.043, 0.03, 0.062), eye_mat, -15)
eye_R = ellipsoid('ojo_R', (0.10, -0.235, 0.585), (0.043, 0.03, 0.062), eye_mat, -15)
boca = ellipsoid('boca', (0.0, -0.225, 0.21), (0.10, 0.04, 0.05), mouth_mat, 0)


# ---------- 3. armature ----------
BONES = [
    ('root', (0, 0, 0), (0, 0, 0.1), None),
    ('head', (0, 0, 0.12), (0, 0, 0.85), 'root'),
    ('jaw', (0, 0.12, 0.26), (0, -0.22, 0.2), 'head'),
    ('mouth', (0, -0.225, 0.21), (0, -0.225, 0.26), 'jaw'),
    ('lip_U', (0, -0.30, 0.30), (0, -0.30, 0.345), 'head'),
    ('corner_L', (-0.125, -0.245, 0.235), (-0.125, -0.245, 0.275), 'head'),
    ('corner_R', (0.125, -0.245, 0.235), (0.125, -0.245, 0.275), 'head'),
    ('mustache', (0, -0.31, 0.30), (0, -0.31, 0.37), 'head'),
    ('brow_L', (-0.18, -0.03, 0.78), (-0.18, -0.03, 0.90), 'head'),
    ('brow_R', (0.18, -0.03, 0.78), (0.18, -0.03, 0.90), 'head'),
    ('eye_L', (-0.10, -0.22, 0.58), (-0.10, -0.22, 0.66), 'head'),
    ('eye_R', (0.10, -0.22, 0.58), (0.10, -0.22, 0.66), 'head'),
    ('ear_L', (-0.34, 0.10, 0.48), (-0.46, 0.10, 0.48), 'head'),
    ('ear_R', (0.34, 0.10, 0.48), (0.46, 0.10, 0.48), 'head'),
    ('whisk_L', (-0.30, 0.12, 0.66), (-0.46, 0.18, 0.62), 'head'),
    ('whisk_R', (0.30, 0.12, 0.66), (0.46, 0.18, 0.62), 'head'),
    # secondary-motion tips: the viewer swings them with a spring (mass-damper) driven by the parent's motion
    ('mtip_L', (-0.12, -0.29, 0.30), (-0.34, -0.27, 0.29), 'mustache'),
    ('mtip_R', (0.12, -0.29, 0.30), (0.34, -0.27, 0.29), 'mustache'),
    ('wtip_L', (-0.40, 0.15, 0.645), (-0.48, 0.18, 0.62), 'whisk_L'),
    ('wtip_R', (0.40, 0.15, 0.645), (0.48, 0.18, 0.62), 'whisk_R'),
    ('etip_L', (-0.38, 0.10, 0.48), (-0.47, 0.10, 0.48), 'ear_L'),
    ('etip_R', (0.38, 0.10, 0.48), (0.47, 0.10, 0.48), 'ear_R'),
]
bpy.ops.object.armature_add(location=(0, 0, 0))
arm = bpy.context.object; arm.name = "Rig"; arm.data.name = "RigData"
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones
eb[0].name = 'root'; eb[0].head = (0, 0, 0); eb[0].tail = (0, 0, 0.1)
for name, h, t, par in BONES[1:]:
    b = eb.new(name); b.head = h; b.tail = t
    b.parent = eb[par]
bpy.ops.object.mode_set(mode='OBJECT')
for pb in arm.pose.bones:
    pb.rotation_mode = 'XYZ'


# ---------- 4. smooth weights ----------
def sstep(t):
    t = min(max(t, 0.0), 1.0)
    return t * t * (3 - 2 * t)


def gauss(p, c, s):
    d2 = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2
    return math.exp(-d2 / (2 * s * s))


SPOTS = {  # bone: (centre, sigma, strength)
    'lip_U': ((0.0, -0.27, 0.27), 0.06, 0.9),
    'corner_L': ((-0.13, -0.25, 0.24), 0.05, 1.0),
    'corner_R': ((0.13, -0.25, 0.24), 0.05, 1.0),
    'mustache': ((0.0, -0.30, 0.31), 0.13, 0.85),
    'brow_L': ((-0.18, -0.03, 0.82), 0.10, 1.0),
    'brow_R': ((0.18, -0.03, 0.82), 0.10, 1.0),
    'ear_L': ((-0.37, 0.10, 0.48), 0.09, 1.0),
    'ear_R': ((0.37, 0.10, 0.48), 0.09, 1.0),
    'whisk_L': ((-0.36, 0.15, 0.66), 0.10, 1.0),
    'whisk_R': ((0.36, 0.15, 0.66), 0.10, 1.0),
    'mtip_L': ((-0.25, -0.27, 0.28), 0.09, 1.0),
    'mtip_R': ((0.25, -0.27, 0.28), 0.09, 1.0),
    'wtip_L': ((-0.42, 0.16, 0.64), 0.07, 1.0),
    'wtip_R': ((0.42, 0.16, 0.64), 0.07, 1.0),
    'etip_L': ((-0.44, 0.10, 0.48), 0.06, 1.0),
    'etip_R': ((0.44, 0.10, 0.48), 0.06, 1.0),
}
GROUPS = ['head', 'jaw'] + list(SPOTS)
raw = []
for v in me.vertices:
    x, y, z = v.co
    w = {'jaw': sstep((0.34 - z) / 0.16) * sstep((0.16 - y) / 0.22)}
    for bone, (c, s, k) in SPOTS.items():
        w[bone] = k * gauss((x, y, z), c, s)
    raw.append(w)

# spatial blending: islands that touch in space share the same influence (no pulling apart)
kd = KDTree(N)
for i, v in enumerate(me.vertices):
    kd.insert(v.co, i)
kd.balance()
RADIUS = 0.035
smooth = raw
for _pass in range(2):
    nxt = []
    for i, v in enumerate(me.vertices):
        acc = {k: 0.0 for k in GROUPS if k != 'head'}; wsum = 0.0
        for (_c, j, dist) in kd.find_range(v.co, RADIUS):
            kk = 1.0 - dist / RADIUS
            wsum += kk
            for key in acc:
                acc[key] += kk * smooth[j][key]
        nxt.append({key: acc[key] / wsum for key in acc})
    smooth = nxt

gobj = {gname: head.vertex_groups.new(name=gname) for gname in GROUPS}
FINAL = []
for i in range(N):
    w = dict(smooth[i])
    total = sum(w.values())
    if total > 1.0:
        w = {k: val / total for k, val in w.items()}
        total = 1.0
    w['head'] = 1.0 - total
    FINAL.append(w)
    for k, val in w.items():
        if val > 1e-4:
            gobj[k].add([i], val, 'REPLACE')

for obj, bone in ((eye_L, 'eye_L'), (eye_R, 'eye_R')):
    g = obj.vertex_groups.new(name=bone)
    g.add([vv.index for vv in obj.data.vertices], 1.0, 'REPLACE')
g = boca.vertex_groups.new(name='mouth')
g.add([vv.index for vv in boca.data.vertices], 1.0, 'REPLACE')
for obj in (head, eye_L, eye_R, boca):
    mod = obj.modifiers.new("Armature", 'ARMATURE'); mod.object = arm
    obj.parent = arm

# ---------- 5. heat-map overlays of the regions ----------
mask_mat = bpy.data.materials.new("mascara_color"); mask_mat.use_nodes = True
mnt = mask_mat.node_tree
mnt.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.8
vcol = mnt.nodes.new("ShaderNodeVertexColor"); vcol.layer_name = 'mascara'
mnt.links.new(vcol.outputs["Color"], mnt.nodes["Principled BSDF"].inputs["Base Color"])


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
    m.materials.clear(); m.materials.append(mask_mat)
    mod = o.modifiers.new("Armature", 'ARMATURE'); mod.object = arm
    o.parent = arm
    return o


def gsum(keys):
    return [sum(FINAL[i].get(k, 0.0) for k in keys) for i in range(N)]


overlays = {
    'mascara_bigote': make_overlay('mascara_bigote', gsum(['mustache'])),
    'mascara_cejas': make_overlay('mascara_cejas', gsum(['brow_L', 'brow_R'])),
    'mascara_cabello': make_overlay('mascara_cabello', gsum(['whisk_L', 'whisk_R'])),
    'mascara_labios': make_overlay('mascara_labios', gsum(['lip_U', 'corner_L', 'corner_R'])),
}


# ---------- 6. clips ----------
def reset_pose():
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)


def new_action(name):
    reset_pose()
    if arm.animation_data is None: arm.animation_data_create()
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data.action = act
    return act


def K(bone, f, loc=None, rot=None, scl=None):
    pb = arm.pose.bones[bone]
    if loc is not None: pb.location = loc; pb.keyframe_insert('location', frame=f)
    if rot is not None: pb.rotation_euler = rot; pb.keyframe_insert('rotation_euler', frame=f)
    if scl is not None: pb.scale = scl; pb.keyframe_insert('scale', frame=f)


def clip(name, poses, dur=48):
    """Static pose held for dur frames (keys at both ends so it can loop)."""
    new_action(name)
    for bone, ch in poses.items():
        for f in (0, dur):
            K(bone, f, loc=ch.get('loc'), rot=ch.get('rot'), scl=ch.get('scl'))


ONE = (1, 1, 1); Z = (0, 0, 0)

# idle: sway and blink
new_action('idle')
for f, a in [(0, 0.0), (24, 0.04), (48, 0.0)]:
    K('head', f, rot=(0, 0, a))
for f, a in [(0, 0.0), (24, 0.015), (48, 0.0)]:
    K('head', f, rot=(a, 0, 0))
for e in ('eye_L', 'eye_R'):
    for f, s in [(0, ONE), (38, ONE), (40, (1, 0.1, 1)), (42, ONE), (48, ONE)]:
        K(e, f, scl=s)

# hablar: small chin bob (the lipsync in the viewer uses the visemes below)
new_action('hablar')
for f, a in [(0, 0.0), (6, 0.12), (12, 0.0), (18, 0.12), (24, 0.0), (30, 0.12), (36, 0.0), (42, 0.12), (48, 0.0)]:
    K('jaw', f, rot=(a, 0, 0))

# Expressions are held poses. Amounts are large enough to read at head size (bones move the skin they weigh).
EXPRESSIONS = {
    'feliz': {
        'corner_L': {'loc': (0, 0.025, 0), 'scl': (1.4, 1, 1)}, 'corner_R': {'loc': (0, 0.025, 0), 'scl': (1.4, 1, 1)},
        'brow_L': {'loc': (0, 0.01, 0)}, 'brow_R': {'loc': (0, 0.01, 0)},
        'eye_L': {'scl': (1, 0.5, 1)}, 'eye_R': {'scl': (1, 0.5, 1)},
        'ear_L': {'rot': (0, 0, 0.2)}, 'ear_R': {'rot': (0, 0, -0.2)},
        'head': {'rot': (0.04, 0, 0)},
    },
    'triste': {
        'corner_L': {'loc': (0, -0.025, 0)}, 'corner_R': {'loc': (0, -0.025, 0)},
        'brow_L': {'loc': (0, 0.02, 0), 'rot': (0, 0, 0.4)}, 'brow_R': {'loc': (0, 0.02, 0), 'rot': (0, 0, -0.4)},
        'eye_L': {'scl': (1, 0.9, 1)}, 'eye_R': {'scl': (1, 0.9, 1)},
        'ear_L': {'rot': (0, 0, -0.25)}, 'ear_R': {'rot': (0, 0, 0.25)},
        'head': {'rot': (0.08, 0, 0)},
    },
    'enojado': {
        'brow_L': {'loc': (0, -0.025, 0), 'rot': (0, 0, -0.45)}, 'brow_R': {'loc': (0, -0.025, 0), 'rot': (0, 0, 0.45)},
        'corner_L': {'loc': (0, -0.012, 0), 'scl': (0.9, 1, 1)}, 'corner_R': {'loc': (0, -0.012, 0), 'scl': (0.9, 1, 1)},
        'lip_U': {'loc': (0, 0.012, 0)},
        'eye_L': {'scl': (1, 0.7, 1)}, 'eye_R': {'scl': (1, 0.7, 1)},
        'jaw': {'rot': (0.05, 0, 0)},
    },
    'sorpresa': {
        'brow_L': {'loc': (0, 0.05, 0)}, 'brow_R': {'loc': (0, 0.05, 0)},
        'eye_L': {'scl': (1, 1.35, 1)}, 'eye_R': {'scl': (1, 1.35, 1)},
        'jaw': {'rot': (0.3, 0, 0)}, 'mouth': {'scl': (1, 2.2, 1)},
        'ear_L': {'rot': (0, 0, 0.25)}, 'ear_R': {'rot': (0, 0, -0.25)},
        'head': {'rot': (-0.03, 0, 0)},
    },
    'miedo': {
        'brow_L': {'loc': (0, 0.035, 0), 'rot': (0, 0, -0.25)}, 'brow_R': {'loc': (0, 0.035, 0), 'rot': (0, 0, 0.25)},
        'eye_L': {'scl': (1, 1.3, 1)}, 'eye_R': {'scl': (1, 1.3, 1)},
        'jaw': {'rot': (0.15, 0, 0)}, 'mouth': {'scl': (0.9, 1.8, 1)},
        'corner_L': {'scl': (0.85, 1, 1)}, 'corner_R': {'scl': (0.85, 1, 1)},
        'head': {'rot': (-0.04, 0, 0)},
    },
    'asco': {
        'lip_U': {'loc': (0, 0.025, 0)},
        'brow_L': {'loc': (0, -0.02, 0)}, 'brow_R': {'loc': (0, -0.02, 0)},
        'corner_L': {'loc': (0, -0.01, 0)}, 'corner_R': {'loc': (0, -0.01, 0)},
        'eye_L': {'scl': (1, 0.6, 1)}, 'eye_R': {'scl': (1, 0.6, 1)},
    },
    'pensativo': {
        'brow_R': {'loc': (0, 0.04, 0)}, 'brow_L': {'loc': (0, -0.01, 0)},
        'corner_L': {'loc': (0, -0.01, 0)}, 'corner_R': {'loc': (0, 0.01, 0)},
        'head': {'rot': (0.06, 0, 0.1)},
    },
    'guino': {
        'eye_L': {'scl': (1, 0.1, 1)},
        'corner_R': {'loc': (0, 0.02, 0)}, 'brow_L': {'loc': (0, -0.02, 0)},
        'head': {'rot': (0, 0.06, 0)},
    },
}
# Visemes for lipsync: mouth scale Y = opening, X = width; jaw = how far the chin drops.
VISEMES = {
    'v_rest': {'mouth': {'scl': (1, 0.3, 1)}, 'jaw': {'rot': (0, 0, 0)}},
    'v_mbp': {'mouth': {'scl': (1, 0.08, 1)}, 'jaw': {'rot': (0, 0, 0)}, 'lip_U': {'loc': (0, -0.006, 0)}},
    'v_aa': {'mouth': {'scl': (1, 2.4, 1)}, 'jaw': {'rot': (0.4, 0, 0)}},
    'v_ee': {'mouth': {'scl': (1.3, 1.0, 1)}, 'jaw': {'rot': (0.15, 0, 0)},
             'corner_L': {'loc': (0, 0.01, 0), 'scl': (1.5, 1, 1)}, 'corner_R': {'loc': (0, 0.01, 0), 'scl': (1.5, 1, 1)}},
    'v_oo': {'mouth': {'scl': (0.6, 1.7, 1)}, 'jaw': {'rot': (0.28, 0, 0)}, 'lip_U': {'loc': (0, -0.012, 0)}},
    'v_uu': {'mouth': {'scl': (0.45, 0.9, 1)}, 'jaw': {'rot': (0.1, 0, 0)}, 'lip_U': {'loc': (0, -0.012, 0)}},
    'v_fv': {'mouth': {'scl': (1.2, 0.45, 1)}, 'jaw': {'rot': (0.06, 0, 0)}, 'lip_U': {'loc': (0, -0.01, 0)}},
    'v_ltd': {'mouth': {'scl': (1.2, 1.2, 1)}, 'jaw': {'rot': (0.14, 0, 0)}},
    'v_ss': {'mouth': {'scl': (1.3, 0.6, 1)}, 'jaw': {'rot': (0.08, 0, 0)},
             'corner_L': {'scl': (1.4, 1, 1)}, 'corner_R': {'scl': (1.4, 1, 1)}},
}
for name, poses in list(EXPRESSIONS.items()) + list(VISEMES.items()):
    clip(name, poses)

ACTIONS = {a.name: a for a in bpy.data.actions}
arm.animation_data.action = ACTIONS['idle']
reset_pose()
print("ACTIONS", sorted(ACTIONS))

# ---------- 7. export ----------
bpy.ops.object.select_all(action='DESELECT')
for o in [arm, head, eye_L, eye_R, boca] + list(overlays.values()):
    o.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', use_selection=True,
                          export_animations=True, export_animation_mode='ACTIONS',
                          export_apply=False, export_vertex_color='ACTIVE')
with open(OUT_GLB, 'rb') as fh: data = fh.read()
jlen = struct.unpack('<I', data[12:16])[0]
j = json.loads(data[20:20 + jlen])
print("GLB animations", len(j.get('animations', [])), "skins", len(j.get('skins', [])))
print("GLB nodes", [n.get('name') for n in j.get('nodes', []) if n.get('name')][:40])

bpy.ops.wm.save_as_mainfile(filepath=BLEND)
print("SAVED", BLEND)
