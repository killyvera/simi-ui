"""Rig the head as connected GROUPS (no cut, no move) with shared smooth weights and per-element materials.

1. Groups: islands that touch within EPS are one object (lossless split of the original mesh).
2. Materials: every face gets the material of its element: piel (skin), bigote, cejas, ojo, cabello, boca.
   The original Tripo texture is removed; skin and hair textures are generated (textures_lib).
3. Weights: one continuous field computed from POSITIONS, so coincident seam vertices of different objects get
   identical weights and move together (no gaps while animating).
4. Bones and clips: the same rig as rig_expr (jaw, mouth, lips, corners, brows, ears, hairs, eyes, tips),
   clips idle, hablar, the expressions and the visemes.
5. Export to web/model/head_rigged.glb for the viewer."""
import bpy, bmesh, math, os, json, struct, sys
from collections import Counter
from mathutils import Vector
from mathutils.kdtree import KDTree

sys.path.insert(0, r"C:\code\simiagente-3d\scripts")
import segment_lib as S
import textures_lib as T

OUT_GLB = r"C:\code\simiagente-3d\web\model\head_rigged.glb"
BLEND = r"C:\code\simiagente-3d\source\head_grupos_rigged.blend"
EPS = 0.0005
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)

# ---------- 0. original mesh and its texture (used only to read the element of each face) ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=S.SRC)
src = [o for o in bpy.data.objects if o.type == 'MESH'][0]
me = src.data
NV, NF = len(me.vertices), len(me.polygons)
img = bpy.data.images[0]
W, H = img.size
px = img.pixels[:]
uvl = me.uv_layers.active.data


def sample(u, v):
    x = min(max(int(u * W), 0), W - 1); y = min(max(int(v * H), 0), H - 1)
    i = (y * W + x) * 4
    return px[i], px[i + 1], px[i + 2]


face_lab = []
for p in me.polygons:
    us = [uvl[li].uv for li in p.loop_indices]
    u = sum(q.x for q in us) / len(us); v = sum(q.y for q in us) / len(us)
    face_lab.append(S.label_face(S.cls(sample(u, v)), p.center.x, p.center.y, p.center.z))
ref_co = [v.co.copy() for v in me.vertices]

# ---------- 1. islands and groups (no face is cut) ----------
bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
island = [-1] * NV
n_isl = 0
for v0 in bm.verts:
    if island[v0.index] >= 0: continue
    stack = [v0]; island[v0.index] = n_isl
    while stack:
        c = stack.pop()
        for e in c.link_edges:
            o = e.other_vert(c)
            if island[o.index] < 0:
                island[o.index] = n_isl; stack.append(o)
    n_isl += 1
bm.free()

parent = list(range(n_isl))


def find(a):
    while parent[a] != a:
        parent[a] = parent[parent[a]]; a = parent[a]
    return a


kd0 = KDTree(NV)
for i, co in enumerate(ref_co):
    kd0.insert(co, i)
kd0.balance()
# An eye is its own piece: it touches the ring of skin around it, but it is not merged with that ring.
# So the eye disc becomes a group of its own, and the ring of skin joins the main skin. No face is cut.
eye_faces_in_island = Counter()
faces_in_island = Counter()
for p in me.polygons:
    k = island[p.vertices[0]]
    faces_in_island[k] += 1
    if face_lab[p.index] in ('ojo_L', 'ojo_R'):
        eye_faces_in_island[k] += 1
is_eye = {k: eye_faces_in_island[k] > 0.5 * faces_in_island[k] for k in faces_in_island}
print("EYE ISLANDS", sum(1 for k in is_eye if is_eye[k]))
for i, co in enumerate(ref_co):
    for (_c, j, dist) in kd0.find_range(co, EPS):
        if is_eye.get(island[i], False) != is_eye.get(island[j], False):
            continue  # an eye piece never merges with skin; eye pieces merge with eye pieces, skin with skin
        a, b = find(island[i]), find(island[j])
        if a != b:
            parent[a] = b
# all the eye pieces of one side form ONE object (no cut): the eye is not split into seams
island_x = Counter(); island_n = Counter()
for i, co in enumerate(ref_co):
    island_x[island[i]] += co.x; island_n[island[i]] += 1
eye_root = {}
for k in is_eye:
    if is_eye[k]:
        side_key = 'L' if island_x[k] / island_n[k] < 0 else 'R'
        if side_key in eye_root:
            a, b = find(k), find(eye_root[side_key])
            if a != b:
                parent[a] = b
        else:
            eye_root[side_key] = k
roots = sorted(set(find(island[i]) for i in range(NV)))
gid_of_root = {r: k for k, r in enumerate(roots)}
vert_group = [gid_of_root[find(island[i])] for i in range(NV)]
face_group = [vert_group[p.vertices[0]] for p in me.polygons]
G = len(roots)

# ---------- 2. names ----------
info = []
for g in range(G):
    labs = Counter(face_lab[i] for i in range(NF) if face_group[i] == g)
    members = [i for i in range(NV) if vert_group[i] == g]
    cen = sum((ref_co[i] for i in members), Vector()) / len(members)
    dom = labs.most_common(1)[0][0] if labs else 'vacio'
    for eye in ('ojo_L', 'ojo_R'):
        if labs.get(eye, 0) > 0.2 * sum(labs.values()):
            dom = eye
    info.append((g, dom, cen))
side = lambda c: 'L' if c.x < 0 else 'R'
names = {}
for g, dom, cen in info:
    if dom in ('rostro', 'boca', 'vacio'):
        nm = 'cabeza'
    elif dom == 'bigote':
        nm = 'bigote_' + side(cen)
    elif dom in ('cejas_L', 'cejas_R'):
        nm = 'cejas_' + side(cen)
    elif dom in ('oreja_L', 'oreja_R'):
        nm = 'oreja_' + side(cen)
    elif dom == 'nariz':
        nm = 'nariz'
    elif dom in ('ojo_L', 'ojo_R'):
        nm = 'ojo_' + side(cen)
    elif dom in ('trazo_bigote_L', 'trazo_bigote_R'):
        nm = 'cabello_' + side(cen)
    else:
        nm = dom
    names[g] = nm
seen = Counter(names.values())
numbered = Counter()
for g in sorted(names, key=lambda k: -info[k][2].z):
    if seen[names[g]] > 1:
        numbered[names[g]] += 1
        names[g] = "%s_%d" % (names[g], numbered[names[g]])
print("GROUPS", G, sorted(names.values()))

# ---------- 3. generic weights from POSITIONS (shared by every object) ----------
def sstep(t):
    t = min(max(t, 0.0), 1.0)
    return t * t * (3 - 2 * t)


def gauss(p, c, s):
    d2 = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2
    return math.exp(-d2 / (2 * s * s))


SPOTS = {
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
    'eye_L': ((-0.10, -0.22, 0.585), 0.06, 1.0),
    'eye_R': ((0.10, -0.22, 0.585), 0.06, 1.0),
    'mtip_L': ((-0.25, -0.27, 0.28), 0.09, 1.0),
    'mtip_R': ((0.25, -0.27, 0.28), 0.09, 1.0),
    'wtip_L': ((-0.42, 0.16, 0.64), 0.07, 1.0),
    'wtip_R': ((0.42, 0.16, 0.64), 0.07, 1.0),
    'etip_L': ((-0.44, 0.10, 0.48), 0.06, 1.0),
    'etip_R': ((0.44, 0.10, 0.48), 0.06, 1.0),
}
INFLUENCE = ['jaw'] + list(SPOTS)
raw = []
for co in ref_co:
    w = {'jaw': sstep((0.34 - co.z) / 0.16) * sstep((0.16 - co.y) / 0.22)}
    for bone, (c, s, k) in SPOTS.items():
        w[bone] = k * gauss((co.x, co.y, co.z), c, s)
    raw.append(w)
kd = KDTree(NV)
for i, co in enumerate(ref_co):
    kd.insert(co, i)
kd.balance()
RADIUS = 0.035
smooth = raw
for _pass in range(2):
    nxt = []
    for i, co in enumerate(ref_co):
        acc = {k: 0.0 for k in INFLUENCE}; wsum = 0.0
        for (_c, j, dist) in kd.find_range(co, RADIUS):
            kk = 1.0 - dist / RADIUS
            wsum += kk
            for key in INFLUENCE:
                acc[key] += kk * smooth[j][key]
        nxt.append({key: acc[key] / wsum for key in INFLUENCE})
    smooth = nxt
FINAL = []
for i in range(NV):
    w = dict(smooth[i])
    total = sum(w.values())
    if total > 1.0:
        w = {k: val / total for k, val in w.items()}
        total = 1.0
    w['head'] = 1.0 - total
    FINAL.append(w)

# ---------- 4. materials: one per element, textures generated ----------
for m in list(bpy.data.materials):
    m.user_clear(); bpy.data.materials.remove(m)
SKIN_IMG = T.skin_image()
HAIR_IMG = T.hair_image()


def image_mat(name, image, rough, tint=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = rough
    tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = image
    if tint is None:
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        mix = nt.nodes.new("ShaderNodeMixRGB"); mix.blend_type = 'MULTIPLY'; mix.inputs["Fac"].default_value = 1.0
        mix.inputs["Color2"].default_value = (*tint, 1)
        nt.links.new(tex.outputs["Color"], mix.inputs["Color1"])
        nt.links.new(mix.outputs["Color"], bsdf.inputs["Base Color"])
    return m


def solid_mat(name, color, rough):
    m = bpy.data.materials.new(name); m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = rough
    return m


MATS = {
    'piel': image_mat("piel", SKIN_IMG, 0.55),
    'bigote': image_mat("bigote", HAIR_IMG, 0.6, tint=(0.97, 0.96, 0.93)),
    'cejas': image_mat("cejas", HAIR_IMG, 0.6, tint=(0.80, 0.76, 0.70)),
    'ojo': solid_mat("ojo", (0.02, 0.02, 0.025), 0.12),
    'cabello': solid_mat("cabello", (0.05, 0.05, 0.055), 0.35),
    'boca': solid_mat("boca", (0.38, 0.05, 0.07), 0.45),
}
FACE_MAT = {'rostro': 'piel', 'boca': 'piel', 'nariz': 'piel', 'oreja_L': 'piel', 'oreja_R': 'piel',
            'bigote': 'bigote', 'cejas_L': 'cejas', 'cejas_R': 'cejas',
            'trazo_bigote_L': 'cabello', 'trazo_bigote_R': 'cabello', 'ojo_L': 'ojo', 'ojo_R': 'ojo'}

# ---------- 5. one object per group: its own faces only ----------
objs = {}
for g in range(G):
    keep = {i for i in range(NF) if face_group[i] == g}
    obj = src.copy(); obj.data = me.copy(); obj.name = names[g]
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new(); bm.from_mesh(obj.data); bm.faces.ensure_lookup_table(); bm.verts.ensure_lookup_table()
    lv = bm.verts.layers.int.new('ov'); lf = bm.faces.layers.int.new('of')
    for v in bm.verts: v[lv] = v.index
    for f in bm.faces: f[lf] = f.index
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keep], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    origv = [v[lv] for v in bm.verts]
    origf = [f[lf] for f in bm.faces]
    bm.to_mesh(obj.data); bm.free(); obj.data.update()
    if names[g].startswith('ojo'):
        # the eye piece sits 3 mm proud of the skin, so its rim never cuts into the skin (no torn fringe)
        bm = bmesh.new(); bm.from_mesh(obj.data)
        bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-6)  # weld the seams inside the eye
        bm.normal_update()
        for v in bm.verts:
            v.co = v.co + v.normal * 0.003
        bm.to_mesh(obj.data); bm.free(); obj.data.update()
    obj.data.name = names[g] + "_mesh"
    # material per face from its element, in one slot list for this object
    slots = []
    idx_of = {}
    for k, fi in enumerate(origf):
        mname = FACE_MAT.get(face_lab[fi], 'piel')
        if mname not in idx_of:
            idx_of[mname] = len(slots); slots.append(MATS[mname])
    obj.data.materials.clear()
    for mat in slots: obj.data.materials.append(mat)
    for k, p in enumerate(obj.data.polygons):
        p.material_index = idx_of[FACE_MAT.get(face_lab[origf[k]], 'piel')]
    for p in obj.data.polygons: p.use_smooth = True
    objs[names[g]] = (obj, origv)
bpy.data.objects.remove(src, do_unlink=True)
bpy.data.meshes.remove(me)
for img_ in list(bpy.data.images):
    if img_.name.startswith('tripo_'):
        bpy.data.images.remove(img_)

# ---------- 6. the mouth piece (generated, rigid to the mouth bone) ----------
def ellipsoid(name, center, radii, material, tilt_deg=0.0):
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


boca = ellipsoid('boca_lente', (0.0, -0.225, 0.21), (0.10, 0.04, 0.05), MATS['boca'])

# ---------- 7. armature (same bones as rig_expr) ----------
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

# ---------- 8. write the weights into each object (by original vertex index -> same position) ----------
for name, (obj, origv) in objs.items():
    groups = {}
    for k, ov in enumerate(origv):
        for bone, val in FINAL[ov].items():
            if val > 1e-4:
                if bone not in groups:
                    groups[bone] = obj.vertex_groups.new(name=bone)
                groups[bone].add([k], val, 'REPLACE')
    mod = obj.modifiers.new("Armature", 'ARMATURE'); mod.object = arm
    obj.parent = arm
g = boca.vertex_groups.new(name='mouth')
g.add([v.index for v in boca.data.vertices], 1.0, 'REPLACE')
mod = boca.modifiers.new("Armature", 'ARMATURE'); mod.object = arm
boca.parent = arm

# ---------- 9. clips (same as rig_expr) ----------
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
    new_action(name)
    for bone, ch in poses.items():
        for f in (0, dur):
            K(bone, f, loc=ch.get('loc'), rot=ch.get('rot'), scl=ch.get('scl'))


ONE = (1, 1, 1); Z = (0, 0, 0)
new_action('idle')
for f, a in [(0, 0.0), (24, 0.04), (48, 0.0)]:
    K('head', f, rot=(0, 0, a))
for f, a in [(0, 0.0), (24, 0.015), (48, 0.0)]:
    K('head', f, rot=(a, 0, 0))
for e in ('eye_L', 'eye_R'):
    for f, s in [(0, ONE), (38, ONE), (40, (1, 0.1, 1)), (42, ONE), (48, ONE)]:
        K(e, f, scl=s)

new_action('hablar')
for f, a in [(0, 0.0), (6, 0.12), (12, 0.0), (18, 0.12), (24, 0.0), (30, 0.12), (36, 0.0), (42, 0.12), (48, 0.0)]:
    K('jaw', f, rot=(a, 0, 0))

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
        'brow_L': {'loc': (0, -0.035, 0), 'rot': (0, 0, -0.7)}, 'brow_R': {'loc': (0, -0.035, 0), 'rot': (0, 0, 0.7)},
        'corner_L': {'loc': (0, -0.02, 0), 'scl': (0.9, 1, 1)}, 'corner_R': {'loc': (0, -0.02, 0), 'scl': (0.9, 1, 1)},
        'lip_U': {'loc': (0, 0.02, 0)},
        'eye_L': {'scl': (1, 0.6, 1)}, 'eye_R': {'scl': (1, 0.6, 1)},
        'jaw': {'rot': (0.08, 0, 0)},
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

# ---------- 10. export ----------
bpy.ops.object.select_all(action='DESELECT')
exp_objs = [o for o, _ in objs.values()] + [boca, arm]
for o in exp_objs: o.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', use_selection=True,
                          export_animations=True, export_animation_mode='ACTIONS', export_apply=False)
with open(OUT_GLB, 'rb') as fh: data = fh.read()
jlen = struct.unpack('<I', data[12:16])[0]
j = json.loads(data[20:20 + jlen])
print("GLB animations", len(j.get('animations', [])), "skins", len(j.get('skins', [])),
      "meshes", len(j.get('meshes', [])), "materials", [m.get('name') for m in j.get('materials', [])],
      "images", len(j.get('images', [])))
bpy.ops.wm.save_as_mainfile(filepath=BLEND)
print("SAVED", BLEND)
