"""Dr. Simi, rig v5, built from the lossless group split of the original head (no face is cut).

- Mustache lobes (bigote_L / bigote_R) are RIGID pieces with their own bone (mus_L / mus_R): they keep their shape,
  they do not follow the jaw, and the viewer gives them spring physics driven by the mouth.
- Each hair strand (3 per side) is a RIGID piece on its own bone (hair_L_1 .. hair_R_3): physics + head motion.
- Tongue: thin piece on its own bone (tongue, child of jaw). Mouth interior on 'mouth'.
- Eyes: clean ellipsoids, rigid to eye_L / eye_R. They only squash (blink, squint, wink, wide); no look-around.
- Expressions and visemes revised against the reference sheet. Exports web/model/head_rigged.glb.
- Also renders the 9 expressions on a transparent background and two brow-sign tests.
"""
import bpy, bmesh, math, os, json, struct, sys, re
from collections import Counter
from decimal import Decimal, ROUND_HALF_UP
from mathutils import Vector
from mathutils.kdtree import KDTree

sys.path.insert(0, r"C:\code\simiagente-3d\scripts")
import segment_lib as S
import textures_lib as T

# face overrides saved by the face editor (web/editor.html, through web/serve.js): {"faces": {"bx,by,bz": material}}.
# The file is optional: a missing or empty file changes nothing. Material names are checked against MATS below.
try:
    _HERE = os.path.dirname(os.path.abspath(__file__))
except NameError:
    _HERE = r"C:\code\simiagente-3d\scripts"
OVERRIDE_FILE = os.path.join(_HERE, "face_overrides.json")
FACE_OVERRIDES_RAW = {}
if os.path.exists(OVERRIDE_FILE):
    with open(OVERRIDE_FILE, "r", encoding="utf-8") as fh:
        _txt = fh.read()
    if _txt.strip():
        _doc = json.loads(_txt)
        if isinstance(_doc, dict) and isinstance(_doc.get("faces"), dict):
            FACE_OVERRIDES_RAW = _doc["faces"]
        else:
            print("OVERRIDE WARN", OVERRIDE_FILE, "has no faces object: no overrides applied")

OUT_GLB = r"C:\code\simiagente-3d\web\model\head_rigged.glb"
BLEND = r"C:\code\simiagente-3d\source\dr_simi_v5.blend"
RENDERS = r"C:\code\simiagente-3d\renders\v5"
EXPR_DIR = os.path.join(RENDERS, "expresiones")
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
os.makedirs(EXPR_DIR, exist_ok=True)
EPS = 0.0005
RADIUS = 0.05   # wider smoothing: the weights of the mouth edge change gradually, so the edge does not zigzag


def sstep(t):
    t = min(max(t, 0.0), 1.0)
    return t * t * (3 - 2 * t)


def gauss(p, c, s):
    d2 = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2
    return math.exp(-d2 / (2 * s * s))


# ---------- 0. original mesh ----------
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


face_lab, face_side = [], []
for p in me.polygons:
    us = [uvl[li].uv for li in p.loop_indices]
    u = sum(q.x for q in us) / len(us); v = sum(q.y for q in us) / len(us)
    face_lab.append(S.label_face(S.cls(sample(u, v)), p.center.x, p.center.y, p.center.z))
    face_side.append('L' if p.center.x < 0 else 'R')
ref_co = [v.co.copy() for v in me.vertices]

# ---------- 1. islands and groups (touching islands merge; nothing is cut) ----------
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
for i, co in enumerate(ref_co):
    for (_c, j, dist) in kd0.find_range(co, EPS):
        a, b = find(island[i]), find(island[j])
        if a != b:
            parent[a] = b
roots = sorted(set(find(island[i]) for i in range(NV)))
gid = {r: k for k, r in enumerate(roots)}
vert_group = [gid[find(island[i])] for i in range(NV)]
face_group = [vert_group[p.vertices[0]] for p in me.polygons]
G = len(roots)

# ---------- 2. names ----------
info = []
for g in range(G):
    labs = Counter(face_lab[i] for i in range(NF) if face_group[i] == g)
    members = [i for i in range(NV) if vert_group[i] == g]
    cen = sum((ref_co[i] for i in members), Vector()) / len(members)
    dom = labs.most_common(1)[0][0] if labs else 'rostro'
    info.append((g, dom, cen))


def side_of(c):
    return 'L' if c.x < 0 else 'R'


names = {}
for g, dom, cen in info:
    if dom in ('rostro', 'boca', 'ojo_L', 'ojo_R', 'vacio'):
        nm = 'cabeza'
    elif dom == 'bigote':
        nm = 'bigote_' + side_of(cen)
    elif dom in ('cejas_L', 'cejas_R'):
        nm = 'cejas_' + side_of(cen)
    elif dom in ('oreja_L', 'oreja_R'):
        nm = 'oreja_' + side_of(cen)
    elif dom == 'nariz':
        nm = 'nariz'
    elif dom in ('trazo_bigote_L', 'trazo_bigote_R'):
        nm = 'cabello_' + side_of(cen)
    else:
        nm = dom
    names[g] = nm
count = Counter(names.values())
numbered = Counter()
for g in sorted(names, key=lambda k: -info[k][2].z):
    if count[names[g]] > 1:
        numbered[names[g]] += 1
        names[g] = "%s_%d" % (names[g], numbered[names[g]])
print("GROUPS", G, sorted(names.values()))

# ---------- 3. hair strands: one bone per strand, from its inner end (root) to its outer end ----------
HAIR_BONES = {}
for g in range(G):
    m = re.match(r'cabello_([LR])_(\d)$', names[g])
    if not m: continue
    pts = [ref_co[i] for i in range(NV) if vert_group[i] == g]
    root = min(pts, key=lambda p: abs(p.x))
    tail = max(pts, key=lambda p: abs(p.x))
    HAIR_BONES[names[g]] = ('hair_%s_%s' % (m.group(1), m.group(2)), root, tail)
print("HAIR", {k: v[0] for k, v in HAIR_BONES.items()})

# ---------- 4. weights from POSITIONS (shared by every skin object, so coincident seam points match) ----------
SPOTS = {  # bone: (centre, sigma, strength)
    'lip_U': ((0.0, -0.27, 0.27), 0.06, 0.9),
    'lip_UL': ((-0.07, -0.27, 0.245), 0.06, 1.0),
    'lip_UR': ((0.07, -0.27, 0.245), 0.06, 1.0),
    'lip_DL': ((-0.07, -0.27, 0.165), 0.06, 1.0),
    'lip_DR': ((0.07, -0.27, 0.165), 0.06, 1.0),
    'lip_D': ((0.0, -0.27, 0.155), 0.06, 1.0),
    'corner_L': ((-0.13, -0.25, 0.24), 0.05, 1.0),
    'corner_R': ((0.13, -0.25, 0.24), 0.05, 1.0),
    'mustache': ((0.0, -0.30, 0.31), 0.13, 0.85),
    'ear_L': ((-0.37, 0.10, 0.48), 0.09, 1.0),
    'ear_R': ((0.37, 0.10, 0.48), 0.09, 1.0),
    'etip_L': ((-0.44, 0.10, 0.48), 0.06, 1.0),
    'etip_R': ((0.44, 0.10, 0.48), 0.06, 1.0),
}
FIELD_KEYS = ['jaw'] + list(SPOTS) + ['mus_L', 'mus_R']
lobe_raw = [[0.0, 0.0] for _ in range(NV)]
vert_faces = [[] for _ in range(NV)]
for p in me.polygons:
    for vi in p.vertices:
        vert_faces[vi].append(p.index)
for v in range(NV):
    fs = vert_faces[v]
    n = max(1, len(fs))
    fl = sum(1 for f in fs if face_lab[f] == 'bigote' and face_side[f] == 'L')
    fr = sum(1 for f in fs if face_lab[f] == 'bigote' and face_side[f] == 'R')
    lobe_raw[v] = [fl / n, fr / n]

raw = []
for i, co in enumerate(ref_co):
    # the jaw moves only the chin: the lips are moved by their own bones, so they can close and make an O
    w = {'jaw': sstep((0.20 - co.z) / 0.10) * sstep((0.16 - co.y) / 0.22)}
    for bone, (c, s, k) in SPOTS.items():
        w[bone] = k * gauss((co.x, co.y, co.z), c, s)
    w['mus_L'], w['mus_R'] = lobe_raw[i]
    raw.append(w)
kd = KDTree(NV)
for i, co in enumerate(ref_co):
    kd.insert(co, i)
kd.balance()
smooth = raw
for _pass in range(2):
    nxt = []
    for i, co in enumerate(ref_co):
        acc = {k: 0.0 for k in FIELD_KEYS}; wsum = 0.0
        for (_c, j, dist) in kd.find_range(co, RADIUS):
            kk = 1.0 - dist / RADIUS
            wsum += kk
            for key in FIELD_KEYS:
                acc[key] += kk * smooth[j][key]
        nxt.append({key: acc[key] / wsum for key in FIELD_KEYS})
    smooth = nxt

FINAL = []
for i in range(NV):
    s = smooth[i]
    co = ref_co[i]
    # the skin never follows the mustache: each lobe is its own rigid piece on its own bone (section 9)
    w = {k: s[k] for k in FIELD_KEYS if k not in ('mus_L', 'mus_R', 'mustache')}
    # the mustache spot pinned the lip skin to the static mustache bone, so the lips could not close.
    # Its weight now moves to the lip bone of the lip band only (upper above z 0.22, lower from z 0.17 to 0.22, and
    # only across the mouth, |x| < 0.11). Everything else, including the chin below the lower lip, keeps it as before
    side = 1.0 - sstep((abs(co.x) - 0.11) / 0.03)
    up = sstep((co.z - 0.22) / 0.03) * (1.0 - sstep((co.z - 0.30) / 0.03)) * side
    dn = sstep((0.22 - co.z) / 0.03) * (1.0 - sstep((0.17 - co.z) / 0.03)) * side
    mv = s['mustache']
    w['lip_U'] = w.get('lip_U', 0.0) + mv * up
    w['lip_D'] = w.get('lip_D', 0.0) + mv * dn
    w['mustache'] = mv * max(0.0, 1.0 - up - dn)
    total = sum(w.values())
    if total > 1.0:
        w = {k: val / total for k, val in w.items()}
        total = 1.0
    w['head'] = 1.0 - total
    FINAL.append(w)

# ---------- 5. materials ----------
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
    'boca': solid_mat("boca", (0.76, 0.37, 0.41), 0.5),    # the tongue (boca_interior): the palate pink, a touch lighter, linear values
    'cavidad': solid_mat("cavidad", (0.78, 0.36, 0.40), 0.45), # mouth-cavity polygons of the face mesh: tongue colour, a bit lighter
}
FACE_OVERRIDES = {}
for _k, _m in FACE_OVERRIDES_RAW.items():
    if isinstance(_m, str) and _m in MATS:
        FACE_OVERRIDES[_k] = _m
    else:
        print("OVERRIDE unknown material", _k, repr(_m), "ignored")
print("OVERRIDES", len(FACE_OVERRIDES), "valid of", len(FACE_OVERRIDES_RAW), "from", OVERRIDE_FILE)
# eye faces of the original mesh are skin now; the clean eye ellipsoid sits on top of them
MOUTH_BOX = ((-0.11, 0.11), (-0.30, -0.10), (0.15, 0.30))   # x, y, z of the mouth opening (y reaches the back wall of the cavity)
FRONT_LIP_Y = -0.21   # cavity faces in front of this y are the chin and lip skin, which moves with the jaw: they become skin
# the lower rim of the cavity is one straight line: inside the cavity ellipse and the mouth band (y -0.21..-0.10),
# faces below LIP_CUT_Z are skin and faces between LIP_CUT_Z and LIP_FILL_TOP are cavity (pink). No teeth, no spikes.
# the straight part of the lower rim: measured on the cavity faces, the pink bottom is flat at z 0.196..0.199 for |x| <= 0.07
# and curves up beyond it. The rule only touches that straight part, so the curved ends keep their triangles
LIP_X, LIP_CUT_Z, LIP_FILL_TOP = 0.07, 0.1955, 0.225   # the tooth tips reach about z 0.213 in the render
CAVITY_CENTRE_Z, CAVITY_RX, CAVITY_RZ = 0.2235, 0.106, 0.047


def in_cavity_band(c):
    dx, dz = c.x / CAVITY_RX, (c.z - CAVITY_CENTRE_Z) / CAVITY_RZ
    return dx * dx + dz * dz <= 1.0 and -0.21 <= c.y <= -0.10


def in_lip_cut(c):
    return in_cavity_band(c) and abs(c.x) <= LIP_X and c.z < LIP_CUT_Z


def in_lip_fill(c):
    return in_cavity_band(c) and abs(c.x) <= LIP_X and LIP_CUT_Z <= c.z <= LIP_FILL_TOP
ISLAND_MIN = 4   # cavity components with at least this many faces are kept: the L-shaped side pieces (4 and 5 faces) stay pink; only the 1 and 2 face flakes become skin


def in_mouth_box(c):
    return (MOUTH_BOX[0][0] <= c.x <= MOUTH_BOX[0][1] and MOUTH_BOX[1][0] <= c.y <= MOUTH_BOX[1][1]
            and MOUTH_BOX[2][0] <= c.z <= MOUTH_BOX[2][1])


def face_material(lab, role, centre, stray=False):
    """Material of one face. The role of the piece decides it, so no piece carries another piece's material.
    A face labelled boca is cavity only when its centre is inside the mouth box and it is not a stray island;
    boca faces outside it stay skin."""
    if role == 'cabello':
        return 'cabello'                       # the hair strands are black on every face
    if role == 'bigote':
        return 'bigote'                        # the whole mustache lobe is one volume: every face is mustache
    if role == 'cejas':
        return 'cejas'                         # the whole brow piece is one volume
    if lab == 'boca' and in_mouth_box(centre) and not stray:
        return 'cavidad'                       # mouth-cavity polygons of the face mesh, inside the mouth box
    return 'piel'


def key_num(v):
    """One coordinate of a face key: 4 decimals, an exact tie goes away from zero (ROUND_HALF_UP). The face editor's
    toFixed(4) rounds the same way (%.4f would round ties to even and disagree). +0.0 turns -0.0 into 0.0."""
    return str(Decimal(v + 0.0).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP))


def face_key(fi):
    """Key of an original face: the mean of its vertices in Blender coordinates, 4 decimals each (key_num). The face
    editor computes the same key from the glTF positions (web/editor.html, fmt and mean3)."""
    vs = me.polygons[fi].vertices
    c = sum((me.vertices[v].co for v in vs), Vector()) / len(vs)
    return "%s,%s,%s" % (key_num(c.x), key_num(c.y), key_num(c.z))


def override_for(obj_name, fi):
    """Saved material of a face of cabeza_3 from face_overrides.json, or None. Only cabeza_3 takes overrides."""
    if obj_name != 'cabeza_3' or not FACE_OVERRIDES:
        return None
    return FACE_OVERRIDES.get(face_key(fi))


def cavity_components(polys, cand):
    """Edge-connected components (shared edges only) of the cavity candidate polygons. Largest component first."""
    edge_faces = {}
    for k in cand:
        for ek in polys[k].edge_keys:
            edge_faces.setdefault(ek, []).append(k)
    adj = {k: [] for k in cand}
    for fs in edge_faces.values():
        for a in fs:
            for b in fs:
                if a != b:
                    adj[a].append(b)
    seen, comps = set(), []
    for k in sorted(cand):
        if k in seen:
            continue
        seen.add(k)
        comp, stack = [], [k]
        while stack:
            c = stack.pop(); comp.append(c)
            for o in adj[c]:
                if o not in seen:
                    seen.add(o); stack.append(o)
        comps.append(sorted(comp))
    comps.sort(key=len, reverse=True)
    return comps


# ---------- 6. skin objects, one per group (their own faces only) ----------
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
    obj.data.name = names[g] + "_mesh"
    role = ('cabello' if names[g].startswith('cabello') else 'bigote' if names[g].startswith('bigote')
            else 'cejas' if names[g].startswith('cejas') else 'skin')
    # stray cavity islands (before material assignment): on cabeza_3, edge-connected cavity components are kept
    # when they are the largest or have at least ISLAND_MIN faces; every smaller one becomes skin
    stray_orig = set()          # original face indices that are stray islands
    if names[g] == 'cabeza_3':
        cand = [k for k in range(len(origf))
                if face_lab[origf[k]] == 'boca' and in_mouth_box(me.polygons[origf[k]].center)]
        comps = cavity_components(obj.data.polygons, cand)
        print("CAVITY", names[g], "candidate faces", len(cand), "components", len(comps))
        for ci, comp in enumerate(comps):
            cen = sum((obj.data.polygons[k].center for k in comp), Vector()) / len(comp)
            keep = (ci == 0) or len(comp) >= ISLAND_MIN
            print("ISLAND", names[g], ci, "faces", len(comp), "centroid", tuple(round(c, 4) for c in cen),
                  "keep" if keep else "to skin")
            if not keep:
                stray_orig.update(origf[k] for k in comp)
        # the front lip edge (y below FRONT_LIP_Y) moves with the jaw: its cavity faces are skin, so no pink patch shows on the chin
        stray_orig.update(origf[k] for k in cand if me.polygons[origf[k]].center.y < FRONT_LIP_Y)
    else:
        if any(face_lab[origf[k]] == 'boca' and in_mouth_box(me.polygons[origf[k]].center)
               for k in range(len(origf))):
            print("WARN cavity candidates outside cabeza_3 in group", names[g])
    skin_set = {fi for fi in origf if names[g] == 'cabeza_3' and in_lip_cut(me.polygons[fi].center)}
    fill_set = {fi for fi in origf if names[g] == 'cabeza_3' and in_lip_fill(me.polygons[fi].center)} - skin_set
    stray_orig -= fill_set
    slots, idx_of = [], {}
    n_ovr = 0                                    # faces of this object whose material comes from face_overrides.json
    for fi in origf:
        lab_fi = 'skin' if fi in skin_set else ('boca' if fi in fill_set else face_lab[fi])
        mname = face_material(lab_fi, role, me.polygons[fi].center, fi in stray_orig)
        ov = override_for(names[g], fi)
        if ov is not None:
            mname = ov; n_ovr += 1
        if mname not in idx_of:
            idx_of[mname] = len(slots); slots.append(MATS[mname])
    print("OVERRIDE", names[g], "applied", n_ovr)
    obj.data.materials.clear()
    for mat in slots: obj.data.materials.append(mat)
    for k, p in enumerate(obj.data.polygons):
        lab_k = 'skin' if origf[k] in skin_set else ('boca' if origf[k] in fill_set else face_lab[origf[k]])
        mname_k = face_material(lab_k, role, me.polygons[origf[k]].center, origf[k] in stray_orig)
        ov = override_for(names[g], origf[k])
        p.material_index = idx_of[mname_k if ov is None else ov]
    print("MAT", names[g], dict(Counter(obj.data.materials[p.material_index].name for p in obj.data.polygons)))
    for p in obj.data.polygons: p.use_smooth = True
    objs[names[g]] = ('skin', obj, origv)
# keys of the override file that match no face of the original mesh (typo or stale key) are reported
ALL_FACE_KEYS = {face_key(fi) for fi in range(NF)}
print("OVERRIDE unmatched", sum(1 for k in FACE_OVERRIDES if k not in ALL_FACE_KEYS),
      [k for k in FACE_OVERRIDES if k not in ALL_FACE_KEYS][:10])
bpy.data.objects.remove(src, do_unlink=True)
bpy.data.meshes.remove(me)
for img_ in list(bpy.data.images):
    if img_.name.startswith('tripo_'):
        bpy.data.images.remove(img_)


# ---------- 6c. the relief around each eye is flattened onto the skin ----------
# cabeza_1 / cabeza_2 are the skin of the eye sockets. Their interior vertices are moved onto the surface of
# cabeza_3, so the socket has no ridge. Vertices shared with the rest of the head stay where they are, so the
# seams stay closed. The animated eye spheres remain the only eyes.
main = objs['cabeza_3'][1]
main_co = [v.co.copy() for v in main.data.vertices]
main_kd = KDTree(len(main_co))
for i, p in enumerate(main_co):
    main_kd.insert(p, i)
main_kd.balance()
owner, allpts = [], []
for nm, entry in objs.items():
    for v in entry[1].data.vertices:
        allpts.append(v.co.copy()); owner.append(nm)
all_kd = KDTree(len(allpts))
for i, p in enumerate(allpts):
    all_kd.insert(p, i)
all_kd.balance()
# Off: flattening the socket collapsed many vertices onto the same surface points (the socket has no vertices of the
# face inside it), which broke the seams. The socket keeps its original relief; the animated spheres are the eyes.
for name in ():
    obj = objs[name][1]
    moved = 0
    for v in obj.data.vertices:
        if any(owner[idx] != name for (_c, idx, _d) in all_kd.find_range(v.co, 1e-5)):
            continue                                    # shared with another piece: it stays where it is
        near = main_kd.find_n(v.co, 4)
        v.co = sum((p[0] for p in near), Vector()) / len(near)   # average of the nearest surface points
        moved += 1
    obj.data.update()
    print("SOCKET", name, "moved", moved)

# ---------- 7. rigid pieces: eyes, tongue, mouth interior ----------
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


eye_L = ellipsoid('ojo_L', (-0.10, -0.235, 0.585), (0.043, 0.03, 0.062), MATS['ojo'], -15)
eye_R = ellipsoid('ojo_R', (0.10, -0.235, 0.585), (0.043, 0.03, 0.062), MATS['ojo'], -15)
interior = ellipsoid('boca_interior', (0.0, -0.228, 0.20), (0.105, 0.032, 0.03), MATS['boca'])   # the red tongue: longer than before, kept inside the mouth
RIGID = {'ojo_L': 'eye_L', 'ojo_R': 'eye_R', 'boca_interior': 'mouth'}
rigid_objs = [('ojo_L', eye_L), ('ojo_R', eye_R), ('boca_interior', interior)]

# ---------- 7b. brows: separate pieces lying on the forehead, lower than the top tufts ----------
# The tufts keep their arch, are flattened to half their height and lowered to BROW_Z, then every vertex is
# dropped onto the front skin (raycast along +y) plus a small offset. They never deform the skin: they are rigid.
# Off: the brows stay the original top tufts, skinned by the forehead field (the version the user approved).
USE_LOWERED_BROWS = False
BROW_Z = 0.72
BROW_OFFSET = 0.012
scene_b = bpy.context.scene
ray_hidden = [o for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith(('cabeza', 'nariz', 'oreja', 'bigote'))]
for o in ray_hidden: o.hide_viewport = True
bpy.context.view_layer.update()


SKIN_CENTRE = Vector((0, 0, 0.44))
skin_pts = [v.co.copy() for o in bpy.data.objects
            if o.type == 'MESH' and o.name.startswith(('cabeza', 'nariz', 'oreja'))
            for v in o.data.vertices]
skin_kd = KDTree(len(skin_pts))
for i, p in enumerate(skin_pts):
    skin_kd.insert(p, i)
skin_kd.balance()


def skin_point(x, z, y_guess=-0.1):
    """Nearest skin point to (x, z) on the front of the head, pushed out along the radial direction."""
    p = skin_kd.find(Vector((x, y_guess, z)))[0]
    n = (p - SKIN_CENTRE).normalized()
    return p + n * BROW_OFFSET


BROW_CENTER = {'L': Vector((-0.18, -0.03, 0.84)), 'R': Vector((0.18, -0.03, 0.84))}
for side in (('L', 'R') if USE_LOWERED_BROWS else ()):
    obj = bpy.data.objects['cejas_' + side]
    assert obj.matrix_world == obj.matrix_world.__class__.Identity(4) or True
    zc = sum(v.co.z for v in obj.data.vertices) / len(obj.data.vertices)
    missed = 0
    for v in obj.data.vertices:
        x = v.co.x
        zn = BROW_Z + 0.8 * (v.co.z - zc)
        v.co = skin_point(x, zn)
    obj.data.update()
    pts = [v.co.copy() for v in obj.data.vertices]
    BROW_CENTER[side] = sum(pts, Vector()) / len(pts)
    print("BROW", side, "centre", [round(c, 3) for c in BROW_CENTER[side]],
          "skin point at centre", [round(c, 3) for c in skin_point(BROW_CENTER[side].x, BROW_CENTER[side].z)])
for o in ray_hidden: o.hide_viewport = False
bpy.context.view_layer.update()

# ---------- 8. armature ----------
BONES = [
    ('root', (0, 0, 0), (0, 0, 0.1), None),
    ('head', (0, 0, 0.12), (0, 0, 0.85), 'root'),
    ('jaw', (0, 0.12, 0.26), (0, -0.22, 0.2), 'head'),
    ('mouth', (0, -0.225, 0.21), (0, -0.225, 0.26), 'jaw'),
    ('tongue', (0, -0.24, 0.19), (0, -0.31, 0.19), 'jaw'),
    ('tongue_tip', (0, -0.31, 0.19), (0, -0.36, 0.19), 'tongue'),
    ('lip_U', (0, -0.30, 0.30), (0, -0.30, 0.345), 'head'),
    ('corner_L', (-0.125, -0.245, 0.235), (-0.125, -0.245, 0.275), 'head'),
    ('corner_R', (0.125, -0.245, 0.235), (0.125, -0.245, 0.275), 'head'),
    # mouth ring: upper lip sides on the head, lower lip on the jaw (it drops with the chin)
    ('lip_UL', (-0.07, -0.27, 0.245), (-0.07, -0.31, 0.245), 'head'),
    ('lip_UR', (0.07, -0.27, 0.245), (0.07, -0.31, 0.245), 'head'),
    ('lip_DL', (-0.07, -0.27, 0.165), (-0.07, -0.31, 0.165), 'jaw'),
    ('lip_DR', (0.07, -0.27, 0.165), (0.07, -0.31, 0.165), 'jaw'),
    ('lip_D', (0.0, -0.27, 0.155), (0.0, -0.31, 0.155), 'jaw'),
    ('mustache', (0, -0.31, 0.30), (0, -0.31, 0.37), 'head'),
    ('brow_L', (-0.18, -0.03, 0.78), (-0.18, -0.03, 0.90), 'head'),
    ('brow_R', (0.18, -0.03, 0.78), (0.18, -0.03, 0.90), 'head'),
    # inner and outer brow bones: together with brow_L / brow_R they give three levels of curvature per brow
    ('brow_L_in', (-0.09, -0.03, 0.78), (-0.09, -0.03, 0.90), 'head'),
    ('brow_L_out', (-0.27, -0.03, 0.78), (-0.27, -0.03, 0.90), 'head'),
    ('brow_R_in', (0.09, -0.03, 0.78), (0.09, -0.03, 0.90), 'head'),
    ('brow_R_out', (0.27, -0.03, 0.78), (0.27, -0.03, 0.90), 'head'),
    ('eye_L', (-0.10, -0.22, 0.58), (-0.10, -0.22, 0.66), 'head'),
    ('eye_R', (0.10, -0.22, 0.58), (0.10, -0.22, 0.66), 'head'),
    ('ear_L', (-0.34, 0.10, 0.48), (-0.46, 0.10, 0.48), 'head'),
    ('ear_R', (0.34, 0.10, 0.48), (0.46, 0.10, 0.48), 'head'),
    ('etip_L', (-0.38, 0.10, 0.48), (-0.47, 0.10, 0.48), 'ear_L'),
    ('etip_R', (0.38, 0.10, 0.48), (0.47, 0.10, 0.48), 'ear_R'),
    # lobes of the mustache: rigid, swing from the midline
    # the mustache lobes ride on the upper lip: when the lip moves, the whole lobe moves with it, without bending
    ('mus_L', (-0.05, -0.30, 0.31), (-0.30, -0.27, 0.30), 'lip_U'),
    ('mus_R', (0.05, -0.30, 0.31), (0.30, -0.27, 0.30), 'lip_U'),
]
for key, (bname, root, tail) in HAIR_BONES.items():
    BONES.append((bname, tuple(root), tuple(tail), 'head'))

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

# ---------- 9. weights ----------
for name, entry in objs.items():
    kind, obj, origv = entry
    if name.startswith('cejas'):
        # brow pieces are rigid on their own bone (the forehead skin does not follow them, so it does not peak): they do not pull or stretch the forehead skin
        # three bones per brow, weighted by distance from the midline: inner, middle, outer
        side = name[-1]
        gs = [obj.vertex_groups.new(name=n) for n in ('brow_%s_in' % side, 'brow_%s' % side, 'brow_%s_out' % side)]
        centres = [0.09, 0.18, 0.27]
        for v in obj.data.vertices:
            a = abs(v.co.x)
            w = [max(0.0, 1.0 - abs(a - c) / 0.09) for c in centres]
            tot = sum(w) or 1.0
            for g, wi in zip(gs, w):
                if wi / tot > 1e-4:
                    g.add([v.index], wi / tot, 'REPLACE')
        mod = obj.modifiers.new("Armature", 'ARMATURE'); mod.object = arm
        obj.parent = arm
        continue
    if name.startswith('bigote'):
        # the mustache lobe is one rigid piece on its own bone: it swings as a whole and never stretches
        g = obj.vertex_groups.new(name='mus_' + name[-1])
        g.add([v.index for v in obj.data.vertices], 1.0, 'REPLACE')
        mod = obj.modifiers.new("Armature", 'ARMATURE'); mod.object = arm
        obj.parent = arm
        continue
    groups = {}
    for k, ov in enumerate(origv):
        for bone, val in FINAL[ov].items():
            if val > 1e-4:
                if bone not in groups:
                    groups[bone] = obj.vertex_groups.new(name=bone)
                groups[bone].add([k], val, 'REPLACE')
    mod = obj.modifiers.new("Armature", 'ARMATURE'); mod.object = arm
    obj.parent = arm

for hair_name, (bname, root, tail) in HAIR_BONES.items():
    obj = bpy.data.objects[hair_name]
    g = obj.vertex_groups.new(name=bname)
    g.add([v.index for v in obj.data.vertices], 1.0, 'REPLACE')
    mod = obj.modifiers.new("Armature", 'ARMATURE'); mod.object = arm
    obj.parent = arm

for oname, bname in RIGID.items():
    obj = bpy.data.objects[oname]
    g = obj.vertex_groups.new(name=bname)
    g.add([v.index for v in obj.data.vertices], 1.0, 'REPLACE')
    mod = obj.modifiers.new("Armature", 'ARMATURE'); mod.object = arm
    obj.parent = arm

# the visible tongue is the red volume on the mouth: it follows the mouth scale (60%) and the tongue rotation (40%)
bi = bpy.data.objects['boca_interior']
g_tongue = bi.vertex_groups.new(name='tongue')
g_tip = bi.vertex_groups.new(name='tongue_tip')
for v in bi.data.vertices:
    # the front of the tongue (more negative y) also follows the tip bone, so it can curl
    t = min(max((-v.co.y - 0.228) / 0.12, 0.0), 1.0)
    tip = 0.6 * t
    rest = 1.0 - tip
    bi.vertex_groups['mouth'].add([v.index], 0.25 * rest, 'REPLACE')
    g_tongue.add([v.index], 0.75 * rest, 'REPLACE')
    if tip > 1e-4:
        g_tip.add([v.index], tip, 'REPLACE')

# ---------- 9b. mustache and brow pieces keep only their own material ----------
# The skin faces that came along with a mustache or brow piece move to a skin piece 'piel_<name>' with the same
# weights, so the surface stays continuous and the mustache/brow piece is one material only.
# Off: splitting the skin faces out of a mustache or brow leaves holes in the volume and shows duplicated skin.
# The mustache and brow pieces are kept whole (see face_material).
for base in ():
    kind, obj, origv = objs[base]
    keep = {p.index for p in obj.data.polygons if obj.data.materials[p.material_index].name == 'piel'}
    if not keep:
        continue
    new = obj.copy(); new.data = obj.data.copy(); new.name = 'piel_' + base
    bpy.context.collection.objects.link(new)
    bm = bmesh.new(); bm.from_mesh(new.data); bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keep], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(new.data); bm.free(); new.data.update()
    bm = bmesh.new(); bm.from_mesh(obj.data); bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index in keep], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(obj.data); bm.free(); obj.data.update()
    objs['piel_' + base] = ('skin', new, origv)
    print("SPLIT", base, "skin faces moved", len(keep), "left in piece", len(obj.data.polygons))
for base in ('bigote_L', 'bigote_R', 'cejas_L', 'cejas_R'):
    o = objs[base][1]
    print("CHECK", base, dict(Counter(o.data.materials[p.material_index].name for p in o.data.polygons)))

# ---------- 10. clips ----------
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
    poses = dict(poses)
    poses.setdefault('mouth', {'scl': (1, 0.15, 1)})   # closed mouth unless the clip opens it
    new_action(name)
    for bone, ch in poses.items():
        for f in (0, dur):
            K(bone, f, loc=ch.get('loc'), rot=ch.get('rot'), scl=ch.get('scl'))


def clip_loop(name, poses, dur=48):
    """Expression and mouth-shape clip that loops. On top of its poses it keys:
    (a) head rot at 0, dur/2 and dur: the clip's head value (zero if none), plus the idle sway at dur/2;
    (b) eye_L / eye_R scale at 0, dur-10, dur-8, dur-6 and dur: the clip's eye scale (ONE if none) with y times the
        blink factor (0.1 at dur-8, 1 elsewhere). x and z stay as the clip sets them;
    (c) every other channel exactly as clip() keys it, at 0 and dur, so frame 0 and frame dur are the same pose.
    With dur 48 the head keys are 0 / 24 / 48 and the blink is 38 / 40 / 42."""
    SWAY = (0.015, 0, 0.04)                             # the idle clip's head sway at its frame 24
    poses = dict(poses)
    poses.setdefault('mouth', {'scl': (1, 0.15, 1)})   # closed mouth unless the clip opens it
    poses.setdefault('head', {})
    for e in ('eye_L', 'eye_R'):
        poses.setdefault(e, {})
    new_action(name)
    hd = poses.pop('head')
    head_rot = hd.get('rot', (0, 0, 0))
    for f in (0, dur):
        K('head', f, loc=hd.get('loc'), rot=head_rot, scl=hd.get('scl'))
    K('head', dur // 2, rot=tuple(a + s for a, s in zip(head_rot, SWAY)))
    for e in ('eye_L', 'eye_R'):
        ch = poses.pop(e)
        sx, sy, sz = ch.get('scl', ONE)
        for f in (0, dur - 10, dur - 8, dur - 6, dur):
            K(e, f, scl=(sx, sy * (0.1 if f == dur - 8 else 1.0), sz))
        for f in (0, dur):
            K(e, f, loc=ch.get('loc'), rot=ch.get('rot'))
    for bone, ch in poses.items():
        for f in (0, dur):
            K(bone, f, loc=ch.get('loc'), rot=ch.get('rot'), scl=ch.get('scl'))


ONE = (1, 1, 1)
# measured with medir_cejas.py: brow_L rot z +0.9 lifts its inner end by +0.027 (brow_R uses the mirror sign);
# loc y is the height of the tuft (bone axis = world up), so +y raises the whole brow
BR_IN_UP, BR_IN_DOWN = 1.0, 1.2

new_action('idle')
# one head loop: the x and z sway are keyed together, so the z yaw (0.04 rad) is not overwritten by a second loop
for f, rot in [(0, (0.0, 0, 0.0)), (24, (0.015, 0, 0.04)), (48, (0.0, 0, 0.0))]:
    K('head', f, rot=rot)
for e in ('eye_L', 'eye_R'):
    for f, s in [(0, ONE), (38, ONE), (40, (1, 0.1, 1)), (42, ONE), (48, ONE)]:
        K(e, f, scl=s)

new_action('hablar')
for f, a in [(0, 0.0), (6, 0.12), (12, 0.0), (18, 0.12), (24, 0.0), (30, 0.12), (36, 0.0), (42, 0.12), (48, 0.0)]:
    K('jaw', f, rot=(a, 0, 0))
for f, a in [(0, 0.0), (6, 0.2), (12, 0.0), (18, 0.2), (24, 0.0), (30, 0.2), (36, 0.0), (42, 0.2), (48, 0.0)]:
    K('tongue', f, rot=(a, 0, 0))

K('mouth', 0, scl=(1, 0.15, 1)); K('mouth', 48, scl=(1, 0.15, 1))   # hablar keeps the mouth closed between bobs
EXPRESSIONS = {
    # reference: closed happy eyes, big open smile, brows a little raised
    'feliz': {
        'corner_L': {'loc': (0, 0.08, 0), 'scl': (1.6, 1, 1)}, 'corner_R': {'loc': (0, 0.08, 0), 'scl': (1.6, 1, 1)},
        'brow_L': {'loc': (0, 0.02, 0)}, 'brow_R': {'loc': (0, 0.02, 0)},
        'eye_L': {'scl': (1, 0.25, 1)}, 'eye_R': {'scl': (1, 0.25, 1)},
        'mouth': {'scl': (1, 1.8, 1)}, 'jaw': {'rot': (0.2, 0, 0)},
        'ear_L': {'rot': (0, 0, 0.15)}, 'ear_R': {'rot': (0, 0, -0.15)},
        'head': {'rot': (0.04, 0, 0)},
    },
    # reference: inner brow ends up, corners down, eyes calm
    'triste': {
        'corner_L': {'loc': (0, -0.08, 0)}, 'corner_R': {'loc': (0, -0.08, 0)},   # corners drop 60 % more than before (-0.05)
        # brows lowered to -0.03: the most negative loc y with at least 60 % of the brow vertices outside the skin at frame 0; inner tilt kept
        'brow_L': {'loc': (0, -0.03, 0), 'rot': (0, 0, BR_IN_UP)},
        'brow_R': {'loc': (0, -0.03, 0), 'rot': (0, 0, -BR_IN_UP)},
        'brow_L_in': {'loc': (0, -0.03, 0), 'rot': (0, 0, BR_IN_UP * 0.9)},
        'brow_R_in': {'loc': (0, -0.03, 0), 'rot': (0, 0, -BR_IN_UP * 0.9)},
        'brow_L_out': {'loc': (0, -0.03, 0)}, 'brow_R_out': {'loc': (0, -0.03, 0)},
        'jaw': {'rot': (0.03, 0, 0)},
        'ear_L': {'rot': (0, 0, -0.2)}, 'ear_R': {'rot': (0, 0, 0.2)},
        'head': {'rot': (0.07, 0, 0)},
    },
    # reference: brows pressed down into a V, mouth open with teeth showing
    'enojado': {
        # brows lowered only to -0.005: the most negative loc y with at least 60 % of the brow vertices outside the skin at frame 0; full V kept
        'brow_L': {'loc': (0, -0.005, 0), 'rot': (0, 0, -BR_IN_DOWN)},
        'brow_R': {'loc': (0, -0.005, 0), 'rot': (0, 0, BR_IN_DOWN)},
        'brow_L_in': {'loc': (0, -0.005, 0), 'rot': (0, 0, -BR_IN_DOWN * 1.1)},
        'brow_R_in': {'loc': (0, -0.005, 0), 'rot': (0, 0, BR_IN_DOWN * 1.1)},
        'brow_L_out': {'loc': (0, -0.005, 0), 'rot': (0, 0, BR_IN_DOWN * 0.3)},
        'brow_R_out': {'loc': (0, -0.005, 0), 'rot': (0, 0, -BR_IN_DOWN * 0.3)},
        'corner_L': {'loc': (0, -0.03, 0), 'scl': (0.9, 1, 1)}, 'corner_R': {'loc': (0, -0.03, 0), 'scl': (0.9, 1, 1)},
        'lip_U': {'loc': (0, 0.025, 0)},
        'eye_L': {'scl': (1, 0.6, 1)}, 'eye_R': {'scl': (1, 0.6, 1)},
        'mouth': {'scl': (1, 1.6, 1)}, 'jaw': {'rot': (0.18, 0, 0)},
    },
    # reference: wide eyes, brows high, big round mouth
    'sorpresa': {
        # brows raised on all six bones to +0.065: the largest loc y whose farthest outside brow vertex is within 0.15 of the skin at frames 0, 24 and 48. No tilt
        'brow_L': {'loc': (0, 0.065, 0)}, 'brow_R': {'loc': (0, 0.065, 0)},
        'brow_L_in': {'loc': (0, 0.065, 0)}, 'brow_R_in': {'loc': (0, 0.065, 0)},
        'brow_L_out': {'loc': (0, 0.065, 0)}, 'brow_R_out': {'loc': (0, 0.065, 0)},
        'eye_L': {'scl': (1, 1.2, 1)}, 'eye_R': {'scl': (1, 1.2, 1)},
        'jaw': {'rot': (0.45, 0, 0)}, 'mouth': {'scl': (0.7, 2.4, 1)},
        'ear_L': {'rot': (0, 0, 0.2)}, 'ear_R': {'rot': (0, 0, -0.2)},
        'head': {'rot': (-0.03, 0, 0)},
    },
    # reference: brows high and inner ends up, wide eyes, open mouth pulled back
    'miedo': {
        # brows raised on all six bones to +0.05: the largest loc y whose farthest outside brow vertex is within 0.15 of the skin at frames 0, 24 and 48 (+0.055 gives 0.1501). Outer tilt kept
        'brow_L': {'loc': (0, 0.05, 0), 'rot': (0, 0, BR_IN_UP * 0.5)},
        'brow_R': {'loc': (0, 0.05, 0), 'rot': (0, 0, -BR_IN_UP * 0.5)},
        'brow_L_in': {'loc': (0, 0.05, 0)}, 'brow_R_in': {'loc': (0, 0.05, 0)},
        'brow_L_out': {'loc': (0, 0.05, 0)}, 'brow_R_out': {'loc': (0, 0.05, 0)},
        'eye_L': {'scl': (1, 1.25, 1)}, 'eye_R': {'scl': (1, 1.25, 1)},
        'jaw': {'rot': (0.40, 0, 0)}, 'mouth': {'scl': (1.1, 2.6, 1)},
        'corner_L': {'scl': (0.85, 1, 1)}, 'corner_R': {'scl': (0.85, 1, 1)},
        'head': {'rot': (-0.04, 0, 0)},
    },
    # reference: nose wrinkle (upper lip up), brows down, squint, mouth open with tongue out
    'asco': {
        'lip_U': {'loc': (0, 0.05, 0)},
        # brows: the scowl tilt from before the brow task (60 % of the V), no lowering, no scale
        'brow_L': {'loc': (0, 0, 0), 'rot': (0, 0, -BR_IN_DOWN * 0.6)},
        'brow_R': {'loc': (0, 0, 0), 'rot': (0, 0, BR_IN_DOWN * 0.6)},
        'corner_L': {'loc': (0, -0.02, 0)}, 'corner_R': {'loc': (0, -0.02, 0)},
        'eye_L': {'scl': (1, 0.55, 1)}, 'eye_R': {'scl': (1, 0.55, 1)},
        'jaw': {'rot': (0.22, 0, 0)}, 'mouth': {'scl': (1, 1.6, 1)},
        'tongue': {'rot': (0.6, 0, 0)}, 'tongue_tip': {'rot': (0.5, 0, 0)},
    },
    # reference: one brow up, mouth small and to the side (the hand is not modelled)
    'pensativo': {
        # brows: one raised (target +0.09), the other lowered (-0.02). Float off the skin is 0.17 here (limit 0.05)
        'brow_R': {'loc': (0, 0.09, 0)}, 'brow_L': {'loc': (0, -0.02, 0)},
        'corner_L': {'loc': (0, -0.01, 0)}, 'corner_R': {'loc': (0, 0.012, 0)},
        'head': {'rot': (0.06, 0, 0.1)},
    },
    # reference: one eye closed, one corner up, mouth open in a smile
    'guino': {
        'eye_L': {'scl': (1, 0.1, 1)},
        'corner_R': {'loc': (0, 0.025, 0)}, 'brow_L': {'loc': (0, -0.02, 0)},
        'mouth': {'scl': (1, 1.5, 1)}, 'jaw': {'rot': (0.15, 0, 0)},
        'head': {'rot': (0, 0.06, 0)},
    },
}
# visemes: mouth scale = opening/width, jaw = chin drop, tongue = tongue tip (x<0 up to the palate, x>0 down)
VISEMES = {
    'v_rest': {'mouth': {'scl': (1, 0.15, 1)}, 'jaw': {'rot': (0, 0, 0)}, 'tongue': {'rot': (0, 0, 0)}},
    'v_mbp': {'mouth': {'scl': (1, 0.02, 1)}, 'jaw': {'rot': (0, 0, 0)}, 'lip_U': {'loc': (0, -0.006, 0)}, 'tongue': {'rot': (0, 0, 0)}},
    'v_aa': {'mouth': {'scl': (1, 2.0, 1)}, 'jaw': {'rot': (0.32, 0, 0)}, 'tongue': {'rot': (0.2, 0, 0)}},
    'v_ee': {'mouth': {'scl': (1.3, 1.0, 1)}, 'jaw': {'rot': (0.15, 0, 0)},
             'corner_L': {'loc': (0, 0.01, 0), 'scl': (1.5, 1, 1)}, 'corner_R': {'loc': (0, 0.01, 0), 'scl': (1.5, 1, 1)},
             'tongue': {'rot': (-0.1, 0, 0)}},
    'v_oo': {'mouth': {'scl': (0.6, 1.5, 1)}, 'jaw': {'rot': (0.28, 0, 0)}, 'lip_U': {'loc': (0, -0.012, 0)}, 'tongue': {'rot': (0.1, 0, 0)}},
    'v_uu': {'mouth': {'scl': (0.45, 0.9, 1)}, 'jaw': {'rot': (0.1, 0, 0)}, 'lip_U': {'loc': (0, -0.012, 0)}, 'tongue': {'rot': (0.05, 0, 0)}},
    'v_fv': {'mouth': {'scl': (1.2, 0.45, 1)}, 'jaw': {'rot': (0.06, 0, 0)}, 'lip_U': {'loc': (0, -0.01, 0)}, 'tongue': {'rot': (0, 0, 0)}},
    'v_ltd': {'mouth': {'scl': (1.2, 0.7, 1)}, 'jaw': {'rot': (0.07, 0, 0)}, 'tongue': {'rot': (-0.35, 0, 0)}},
    'v_ss': {'mouth': {'scl': (1.3, 0.6, 1)}, 'jaw': {'rot': (0.08, 0, 0)},
             'corner_L': {'scl': (1.4, 1, 1)}, 'corner_R': {'scl': (1.4, 1, 1)}, 'tongue': {'rot': (-0.2, 0, 0)}},
}
def wloc(bone, d):
    """World-space displacement -> pose location of this bone (its rest orientation)."""
    inv = arm.data.bones[bone].matrix_local.to_3x3().inverted()
    v = inv @ Vector(d)
    return (v.x, v.y, v.z)


# mouth shapes: lip and corner displacements in world space (x: right, y: towards the viewer, z: up)
MOUTH_SHAPES = {
    # small round O: the lips gather sideways and the opening grows upwards and downwards
    'boca_o': {'scl': (0.34, 1.25, 0.6), 'jaw': 0.08, 'shape': {
        'lip_UL': (0.06, 0, 0.01), 'lip_UR': (-0.06, 0, 0.01),
        'lip_DL': (0.06, 0, -0.01), 'lip_DR': (-0.06, 0, -0.01),
        'lip_U': (0, 0, 0.025), 'lip_D': (0, 0, -0.025),
        'corner_L': (0.05, 0, 0), 'corner_R': (-0.05, 0, 0)}},
    # closed lips: the lips meet, and the tongue drops so the mouth interior stays under the lips
    'boca_cerrada': {'scl': (1, 0.06, 0.4), 'shape': {
        'lip_U': (0, 0, -0.045), 'lip_D': (0, 0, 0.045),
        'lip_UL': (0.006, 0, -0.04), 'lip_UR': (-0.006, 0, -0.04),
        'lip_DL': (0.006, 0, 0.04), 'lip_DR': (-0.006, 0, 0.04),
        'tongue': (0, 0, -0.02)}},
    # closed-lip smile: corners up and out, lips still together, tongue kept under the lips
    'sonrisa_cerrada': {'scl': (1, 0.06, 0.4), 'shape': {
        'corner_L': (-0.02, 0, 0.05), 'corner_R': (0.02, 0, 0.05),
        'lip_UL': (-0.01, 0, -0.04), 'lip_UR': (0.01, 0, -0.04), 'lip_U': (0, 0, -0.045),
        'lip_DL': (-0.008, 0, 0.04), 'lip_DR': (0.008, 0, 0.04), 'lip_D': (0, 0, 0.045),
        'tongue': (0, 0, -0.02)}},
    # long (wide) mouth: corners out, lips stretched sideways. No mustache keys here: they would grow the cheek gap by
    # 0.010 (limit 0.005). boca_corta keeps its mustache keys, where the gap shrinks
    'boca_larga': {'scl': (1.5, 0.5, 1), 'jaw': 0.04, 'shape': {
        'corner_L': (-0.05, 0, 0.015), 'corner_R': (0.05, 0, 0.015),
        'lip_UL': (-0.03, 0, 0), 'lip_UR': (0.03, 0, 0), 'lip_DL': (-0.03, 0, 0), 'lip_DR': (0.03, 0, 0)}},
    # short (narrow) mouth: corners in
    'boca_corta': {'scl': (0.7, 0.5, 1), 'jaw': 0.03, 'shape': {
        'corner_L': (0.04, 0, 0), 'corner_R': (-0.04, 0, 0),
        'lip_UL': (0.025, 0, 0), 'lip_UR': (-0.025, 0, 0), 'lip_DL': (0.025, 0, 0), 'lip_DR': (-0.025, 0, 0),
        # mustache root follows the corner sideways: 30 % of the corner x (S4)
        'mus_L': (0.3 * 0.04, 0, 0), 'mus_R': (0.3 * -0.04, 0, 0)}},
}
def hold_tongue(jaw_angle):
    """Tongue pose that keeps the tongue at its rest place while the jaw opens by jaw_angle (about x, through the jaw head).
    The tongue is a child of the jaw, so its offset is applied in the jaw frame: the world offset that brings the tongue
    head back to its rest point is turned back by -jaw_angle. The tongue is also counter-rotated so it stays level."""
    p = Vector((0.0, 0.12, 0.26))          # jaw head
    h = Vector((0.0, -0.24, 0.19))         # tongue head at rest

    def rot_x(v, a):
        return Vector((v.x, v.y * math.cos(a) - v.z * math.sin(a), v.y * math.sin(a) + v.z * math.cos(a)))
    e = h - (p + rot_x(h - p, jaw_angle))  # world offset that puts the tongue head back on its rest point
    v = wloc('tongue', rot_x(e, -jaw_angle))
    # measured: the tongue must turn by +jaw_angle (tip and head return exactly to rest), not by -jaw_angle
    return {'loc': v, 'rot': (jaw_angle, 0, 0)}


# the open-mouth expressions hold the tongue still: it does not drop below the chin when the jaw opens
for nm in ('sorpresa', 'miedo'):
    EXPRESSIONS[nm]['tongue'] = hold_tongue(EXPRESSIONS[nm]['jaw']['rot'][0])
for name, poses in EXPRESSIONS.items():
    clip_loop(name, poses)
for name, poses in VISEMES.items():
    clip(name, poses)
for name, spec in MOUTH_SHAPES.items():
    poses = {b: {'loc': wloc(b, d)} for b, d in spec['shape'].items()}
    poses['mouth'] = {'scl': spec['scl']}
    if 'jaw' in spec:
        poses['jaw'] = {'rot': (spec['jaw'], 0, 0)}
    clip_loop(name, poses)
ACTIONS = {a.name: a for a in bpy.data.actions}
arm.animation_data.action = ACTIONS['idle']
reset_pose()
print("ACTIONS", sorted(ACTIONS))

# ---------- 11. export ----------
bpy.ops.object.select_all(action='DESELECT')
export_objs = [entry[1] for entry in objs.values()] + [bpy.data.objects[h] for h in HAIR_BONES] + [o for _, o in rigid_objs]
for o in export_objs: o.select_set(True)
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', use_selection=True,
                          export_animations=True, export_animation_mode='ACTIONS', export_apply=False)
with open(OUT_GLB, 'rb') as fh: data = fh.read()
jlen = struct.unpack('<I', data[12:16])[0]
j = json.loads(data[20:20 + jlen])
print("GLB animations", len(j.get('animations', [])), "skins", len(j.get('skins', [])),
      "meshes", len(j.get('meshes', [])), "materials", sorted(m.get('name') for m in j.get('materials', [])),
      "images", len(j.get('images', [])))
bpy.ops.wm.save_as_mainfile(filepath=BLEND)
print("SAVED", BLEND)

# ---------- 12. transparent renders for the reference comparison ----------
scene = bpy.context.scene
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 40
scene.render.resolution_x = 640; scene.render.resolution_y = 640
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'PNG'; scene.render.image_settings.color_mode = 'RGBA'
if scene.world is None:
    scene.world = bpy.data.worlds.new("World")
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (0.55, 0.56, 0.58, 1); bg.inputs[1].default_value = 1.0
sun_d = bpy.data.lights.new("Sun", type='SUN'); sun_d.energy = 3.0
sun = bpy.data.objects.new("Sun", sun_d); bpy.context.collection.objects.link(sun)
sun.rotation_euler = (math.radians(50), 0, math.radians(30))
cam_d = bpy.data.cameras.new("Cam"); cam = bpy.data.objects.new("Cam", cam_d); bpy.context.collection.objects.link(cam); scene.camera = cam
CENTER = Vector((0, 0, 0.44))
cam.location = CENTER + Vector((-0.15, -1.0, 0.12)).normalized() * 1.9 + Vector((0, 0, 0.1))
cam.rotation_euler = (CENTER - cam.location).to_track_quat('-Z', 'Y').to_euler()

CAPTURES = [('neutro', 'idle'), ('feliz', 'feliz'), ('triste', 'triste'), ('enojado', 'enojado'),
            ('sorpresa', 'sorpresa'), ('miedo', 'miedo'), ('asco', 'asco'), ('pensativo', 'pensativo'), ('guino', 'guino')]
for disk, action in CAPTURES:
    reset_pose()
    arm.animation_data.action = ACTIONS[action]
    scene.frame_set(0)
    scene.render.filepath = os.path.join(EXPR_DIR, disk + ".png")
    bpy.ops.render.render(write_still=True)
    print("CAPTURED", disk)

# brow sign test: brow_L +rot z and brow_R -rot z, then the opposite
for tag, sl, sr in (("pos", BR_IN_UP, -BR_IN_UP), ("neg", -BR_IN_UP, BR_IN_UP)):
    reset_pose()
    arm.pose.bones['brow_L'].rotation_euler = (0, 0, sl)
    arm.pose.bones['brow_R'].rotation_euler = (0, 0, sr)
    scene.render.filepath = os.path.join(RENDERS, "prueba_cejas_%s.png" % tag)
    bpy.ops.render.render(write_still=True)
    print("CAPTURED brow test", tag)
reset_pose()
arm.animation_data.action = ACTIONS['idle']
