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

# mouth weight parameters, editable without touching this script (scripts/mouth_rig.json); every key is optional
MOUTH_CFG = {}
_mc = os.path.join(_HERE, "mouth_rig.json")
if os.path.exists(_mc):
    with open(_mc, "r", encoding="utf-8") as fh:
        MOUTH_CFG = json.load(fh)
    print("MOUTH CONFIG", _mc)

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
for _b, _v in MOUTH_CFG.get('spots', {}).items():
    if _b in SPOTS and isinstance(_v, list) and len(_v) == 5:
        SPOTS[_b] = ((_v[0], _v[1], _v[2]), _v[3], _v[4])
JAW = {'z_centre': 0.20, 'z_ancho': 0.10, 'y_centre': 0.16, 'y_ancho': 0.22, **MOUTH_CFG.get('jaw', {})}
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

CORNER_JAW = {'fuerza': 0.5, 'sigma': 0.06, **MOUTH_CFG.get('comisura_jaw', {})}
raw = []
for i, co in enumerate(ref_co):
    # the jaw moves only the chin: the lips are moved by their own bones, so they can close and make an O
    w = {'jaw': sstep((JAW['z_centre'] - co.z) / JAW['z_ancho']) * sstep((JAW['y_centre'] - co.y) / JAW['y_ancho'])}
    for bone, (c, s, k) in SPOTS.items():
        w[bone] = k * gauss((co.x, co.y, co.z), c, s)
    # the corners of the mouth follow the jaw part of the way: with the corners fixed and the lower lip dropping with the jaw, the
    # triangles at the corners stretch into diagonals. Parameters: "comisura_jaw" in mouth_rig.json
    for _cn in ('corner_L', 'corner_R'):
        _cc, _cs, _ck = SPOTS[_cn]
        w['jaw'] = max(w['jaw'], CORNER_JAW['fuerza'] * gauss((co.x, co.y, co.z), _cc, CORNER_JAW['sigma']))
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

# topological smoothing of the mouth weights: the fields above are smooth in space, but the mouth is a low-poly mesh with long
# thin triangles (the cavity), so neighbouring vertices still get different weights and the lips look faceted when they move.
# Each vertex of the mouth region is blended towards the mean of its edge neighbours (seam copies share one welded vertex).
# A mask fades the effect out towards the cheeks, so the rest of the face keeps its weights.
_sm = MOUTH_CFG.get('suavizado', {})
MOUTH_SMOOTH_PASSES, MOUTH_SMOOTH_A = int(_sm.get('pasadas', 40)), float(_sm.get('fuerza', 0.7))
# Vertices closer than SEAM_TOL are one welded vertex. The original mesh has an unwelded slit in the cavity (two edge chains
# 0.0005 apart); with different weights on each side it tore open as soon as the jaw moved.
SEAM_TOL = float(_sm.get('soldar_tol', 0.0012))
_uf = list(range(NV))
def _find(a):
    while _uf[a] != a:
        _uf[a] = _uf[_uf[a]]; a = _uf[a]
    return a
for i, co in enumerate(ref_co):
    for (_c, j, _d) in kd.find_range(co, SEAM_TOL):
        ri, rj = _find(i), _find(j)
        if ri != rj:
            _uf[max(ri, rj)] = min(ri, rj)
_wid = {}
_wv = [0] * NV
for i in range(NV):
    _wv[i] = _wid.setdefault(_find(i), len(_wid))
_nb = [set() for _ in range(len(_wid))]
for p in me.polygons:
    vs = [_wv[v] for v in p.vertices]
    for a in vs:
        for b in vs:
            if a != b:
                _nb[a].add(b)
_rep = {}
for i in range(NV):
    _rep.setdefault(_wv[i], i)
_mask = {}
for wid, i in _rep.items():
    co = ref_co[i]
    mx = 1.0 - sstep((abs(co.x) - _sm.get('x_fin', 0.17)) / _sm.get('x_caida', 0.07))
    mz = sstep((co.z - _sm.get('z_min', 0.05)) / 0.07) * (1.0 - sstep((co.z - _sm.get('z_max', 0.33)) / 0.06))
    my = 1.0 - sstep((co.y + 0.08) / 0.05)          # not deeper than the back wall of the cavity
    _mask[wid] = mx * mz * my
_cur = {wid: dict(smooth[i]) for wid, i in _rep.items()}
# The cavity is made of long thin triangles that join the upper and the lower rim. Averaging across them made the upper and the
# lower lip end up with the same mixed weights (every lip bone at 0.1-0.2), so the mouth could not open cleanly and the inner
# mesh was stretched. Inside the mouth region a vertex only averages with neighbours on its own side of the mouth line.
MOUTH_MID_Z = float(_sm.get('z_linea_boca', 0.2235))
SIDE_X = float(_sm.get('lados_x', 0.075))
def _in_mouth_region(co):
    # only across the middle of the mouth, where the upper and the lower wall are two separate surfaces; at the corners the skin
    # is one continuous surface and its weights must blend across the line, or the wall folds over there
    return abs(co.x) < SIDE_X and -0.31 < co.y < -0.08 and 0.14 < co.z < 0.32
_side = {wid: (ref_co[i].z >= MOUTH_MID_Z) for wid, i in _rep.items() if _in_mouth_region(ref_co[i])}
_nb_s = {}
for wid in _rep:
    if wid in _side:
        _nb_s[wid] = [o for o in _nb[wid] if o not in _side or _side[o] == _side[wid]]
    else:
        _nb_s[wid] = [o for o in _nb[wid] if o not in _side]
        if not _nb_s[wid]:
            _nb_s[wid] = list(_nb[wid])
for _pass in range(MOUTH_SMOOTH_PASSES):
    _new = {}
    for wid, cw in _cur.items():
        m_ = _mask[wid]
        nbs = _nb_s[wid]
        if m_ <= 0.0 or not nbs:
            _new[wid] = cw; continue
        a = MOUTH_SMOOTH_A * m_
        n = len(nbs)
        _new[wid] = {k: (1 - a) * cw[k] + a * sum(_cur[o][k] for o in nbs) / n for k in FIELD_KEYS}
    _cur = _new
smooth = [_cur[_wv[i]] if _mask[_wv[i]] > 0.0 else smooth[i] for i in range(NV)]

CORNER_EASE = {'x0': 0.05, 'ancho': 0.09, 'fuerza': 0.8, **MOUTH_CFG.get('comisura_suave', {})}
# ---------- 4b. clean lip weights ----------
# The smoothing above spreads the lip weights over all the lip bones (every vertex of the rim ends up with 6 or 7 small weights, mixed
# between the upper bones, which stay with the head, and the lower ones, which go down with the jaw). With the 4 bones per vertex of glTF,
# neighbours keep different bones and the rim grows spikes. Here, inside the mouth: (1) the lip weight goes to the side of the vertex (lower
# lip bones below the mouth line, upper ones above, with a short transition), and (2) it is shared by x between two neighbouring bones
# only (left, centre, right), so a vertex has at most two lower or two upper lip bones.
LIPS = {'meseta': 0.0, 'converger': 0, 'limpiar': 1, 'linea_z': 0.22, 'ancho': 0.012, 'ancho_lados': 0.045, **MOUTH_CFG.get('labios', {})}
LIP_LOW = ('lip_DL', 'lip_D', 'lip_DR')
LIP_UP = ('lip_UL', 'lip_U', 'lip_UR')


def lip_clean(w, co):
    m = ((1.0 - sstep((abs(co.x) - 0.12) / 0.03)) * sstep((co.z - 0.12) / 0.03) * (1.0 - sstep((co.z - 0.32) / 0.03))
         * (1.0 - sstep((co.y + 0.10) / 0.03)))
    if m <= 0.0:
        return w
    tot = sum(w.get(k, 0.0) for k in LIP_LOW + LIP_UP)
    if tot <= 0.0:
        return w
    # the transition widens towards the corners: in the middle the upper and the lower wall of the mouth are two surfaces, at the sides
    # it is one continuous wall and its weights must change gradually
    wd = LIPS['ancho'] + LIPS['ancho_lados'] * sstep((abs(co.x) - 0.03) / 0.06)
    t = sstep((co.z - (LIPS['linea_z'] - wd)) / (2.0 * wd))                                      # 0 below the mouth line, 1 above it
    a = sstep(min(1.0, abs(co.x) / 0.07))        # 0 at the centre, 1 at the side bones; smooth (a linear blend kinks the rim into a V at the centre)
    new = {}
    for part, bones in ((tot * (1.0 - t), LIP_LOW), (tot * t, LIP_UP)):
        side = bones[0] if co.x < 0 else bones[2]
        new[bones[1]] = new.get(bones[1], 0.0) + part * (1.0 - a)
        new[side] = new.get(side, 0.0) + part * a
    out = {k: v for k, v in w.items() if k not in LIP_LOW + LIP_UP}
    for k, v in new.items():
        out[k] = out.get(k, 0.0) + v
    return {k: (1.0 - m) * w.get(k, 0.0) + m * out.get(k, 0.0) for k in set(w) | set(out)}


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
    if LIPS['limpiar']:
        w = lip_clean(w, co)
    # smooth the jump at the corners: the lower lip and the jaw drop together, the corner stays, and the faces between them stretch
    # up to six times. From CORNER_EASE x0 outwards the jaw-driven weights move to the corner bone, so the drop eases out gradually
    reg = ((1.0 - sstep((abs(co.x) - 0.15) / 0.05)) * sstep((co.z - 0.09) / 0.07) * (1.0 - sstep((co.z - 0.27) / 0.05))
           * (1.0 - sstep((co.y + 0.10) / 0.04)))             # smooth edges: a hard border would stretch the faces across it
    if reg > 0.0:
        t = sstep((abs(co.x) - CORNER_EASE['x0']) / CORNER_EASE['ancho']) * CORNER_EASE['fuerza'] * reg
        moved = 0.0
        for k in ('jaw', 'lip_D', 'lip_DL', 'lip_DR'):
            m_ = w.get(k, 0.0) * t
            if m_ > 0.0:
                w[k] -= m_; moved += m_
        ck = 'corner_L' if co.x < 0 else 'corner_R'
        w[ck] = w.get(ck, 0.0) + moved
    total = sum(w.values())
    if total > 1.0:
        w = {k: val / total for k, val in w.items()}
        total = 1.0
    w['head'] = 1.0 - total
    FINAL.append(w)


# glTF keeps 4 bones per vertex. The weights are capped here, to the 4 strongest and renormalised, so Blender shows what the viewer shows
# (with more than 4 the exporter cut the weakest at random between neighbours and the lip rim grew a spike).
MAX_BONES = int(MOUTH_CFG.get('labios', {}).get('max_huesos', 4))
def cap_influences(w):
    items = sorted(((v, k) for k, v in w.items() if v > 1e-4), reverse=True)[:MAX_BONES]
    tot = sum(v for v, _k in items) or 1.0
    return {k: v / tot for v, k in items}


# ---------- 4c. consistent bone sets ----------
# glTF keeps only 4 bones per vertex. Cutting each vertex on its own keeps different small bones on neighbouring vertices and shears the
# faces between them (about 40 flipped faces per pose around the mouth). Here the weights of the mouth are averaged with the neighbours
# AFTER the cut, then cut again, a few times: the neighbours settle on the same bones. Parameters: "labios" in mouth_rig.json.
def converge_weights(passes, alpha):
    capped = {}
    for wid, i in _rep.items():
        capped[wid] = cap_influences(FINAL[i])
    zone = [wid for wid, i in _rep.items()
            if (1.0 - sstep((abs(ref_co[i].x) - 0.15) / 0.04)) * sstep((ref_co[i].z - 0.10) / 0.04) * (1.0 - sstep((ref_co[i].z - 0.34) / 0.04))
            * (1.0 - sstep((ref_co[i].y + 0.08) / 0.04)) > 0.0]
    for _p in range(passes):
        new = {}
        for wid in zone:
            # inside the middle of the mouth the upper and the lower wall are two surfaces: do not average across the opening
            ns = [o for o in _nb[wid] if wid not in _side or o not in _side or _side[o] == _side[wid]]
            if not ns:
                continue
            acc = {}
            for o in ns:
                for b, v in capped[o].items():
                    acc[b] = acc.get(b, 0.0) + v / len(ns)
            keys_ = set(capped[wid]) | set(acc)
            new[wid] = cap_influences({b: (1.0 - alpha) * capped[wid].get(b, 0.0) + alpha * acc.get(b, 0.0) for b in keys_})
        capped.update(new)
    for i in range(NV):
        FINAL[i] = capped[_wv[i]]
    print("CONVERGE weights: zone", len(zone), "passes", passes)


def apply_plateau(plateau):
    """A plateau of jaw following around the centre of the lower lip. The share that does not follow the jaw (corner, upper bones, head)
    grows linearly from the centre, which bends the lower rim into a V when the jaw opens. Here it stays small near the centre and grows
    towards the corners, so the rim is a U. Run after the convergence, which would smear it."""
    n = 0
    for i in range(NV):
        co = ref_co[i]
        m = ((1.0 - sstep((abs(co.x) - 0.12) / 0.03)) * sstep((co.z - 0.12) / 0.03) * (1.0 - sstep((co.z - 0.32) / 0.03))
             * (1.0 - sstep((co.y + 0.10) / 0.03)))
        if m <= 0.0:
            continue
        wd = LIPS['ancho'] + LIPS['ancho_lados'] * sstep((abs(co.x) - 0.03) / 0.06)
        t = sstep((co.z - (LIPS['linea_z'] - wd)) / (2.0 * wd))
        w = dict(FINAL[i])
        follow = sum(w.get(k, 0.0) for k in ('jaw', ) + LIP_LOW)
        g = sstep(abs(co.x) / 0.10)
        f = plateau * m * (1.0 - t) * (1.0 - g) * max(0.0, 1.0 - follow)
        if f > 1e-5:
            w['jaw'] = w.get('jaw', 0.0) + f
            FINAL[i] = cap_influences(w); n += 1
    print("PLATEAU lower lip: vertices", n)


if LIPS.get('converger', 0):
    converge_weights(int(LIPS['converger']), float(LIPS.get('alfa_conv', 0.5)))
if LIPS.get('meseta', 0.0) > 0.0:
    apply_plateau(float(LIPS['meseta']))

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
    'lengua': solid_mat("lengua", (0.62, 0.24, 0.29), 0.4),   # the tongue: deeper red than the cavity, so it reads as its own volume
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
AUTO_LIP_RULES = True    # the automatic lip cut / fill / front-lip rules (False repaints the whole lip as cavity: 308 faces instead of 194)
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


CUT_FRONT_EDGE = True    # the front rim of the cavity is cut straight (see cut_cavity_front)
FRONT_CUT_Y = -0.216     # the cut plane: pink behind it, skin in front of it


def in_footprint(c):
    """Centre inside the cavity ellipse seen from the front (x, z), with a small margin."""
    return (c.x / (CAVITY_RX * 1.05)) ** 2 + ((c.z - CAVITY_CENTRE_Z) / (CAVITY_RZ * 1.15)) ** 2 <= 1.0


def cut_cavity_front(obj, origv, idx_of):
    """The cavity faces are long thin triangles that reach out over the lip, so painting them gives a saw-tooth rim that
    looks like pink polygons laid over the skin. Every cavity face that crosses the plane y = FRONT_CUT_Y is cut along it
    (new vertices get the blended skin weights of the edge they lie on), then every cavity face in front of the plane
    becomes skin. The rim is then one straight line and no face is duplicated."""
    me_ = obj.data
    bm = bmesh.new(); bm.from_mesh(me_); bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    cav_idx = idx_of['cavidad']
    crossing = []                                # (point, orig vertex a, orig vertex b, t)
    geom = set()
    for f in bm.faces:
        if f.material_index != cav_idx and not in_footprint(f.calc_center_median()):
            continue
        ys = [v.co.y for v in f.verts]
        if min(ys) < FRONT_CUT_Y < max(ys):
            geom.add(f)
            for e in f.edges:
                a, b = e.verts
                if (a.co.y - FRONT_CUT_Y) * (b.co.y - FRONT_CUT_Y) < 0:
                    t = (FRONT_CUT_Y - a.co.y) / (b.co.y - a.co.y)
                    crossing.append((a.co.lerp(b.co, t), origv[a.index], origv[b.index], t))
    n_old = len(bm.verts)
    full = list(geom) + [e for f in geom for e in f.edges] + [v for f in geom for v in f.verts]
    bmesh.ops.bisect_plane(bm, geom=list(set(full)), dist=1e-7, plane_co=(0, FRONT_CUT_Y, 0), plane_no=(0, 1, 0),
                           use_snap_center=False, clear_outer=False, clear_inner=False)
    bm.verts.ensure_lookup_table()
    origv = list(origv) + [-1] * (len(bm.verts) - len(origv))
    for v in bm.verts:
        if v.index < n_old or abs(v.co.y - FRONT_CUT_Y) > 1e-6:
            continue
        pt, a, b, t = min(crossing, key=lambda c: (c[0] - v.co).length)
        FINAL.append({bone: (1 - t) * FINAL[a].get(bone, 0.0) + t * FINAL[b].get(bone, 0.0)
                      for bone in set(FINAL[a]) | set(FINAL[b])})
        origv[v.index] = len(FINAL) - 1
    skin_idx = idx_of['piel']
    n_skin = n_fill = 0
    for f in bm.faces:
        c = f.calc_center_median()
        if f.material_index == cav_idx and c.y < FRONT_CUT_Y:
            f.material_index = skin_idx; n_skin += 1
        elif f.material_index == skin_idx and c.y >= FRONT_CUT_Y and c.y <= -0.10 and in_footprint(c):
            f.material_index = cav_idx; n_fill += 1       # fills the gaps between the old spikes
    print("CUT fill faces", n_fill)
    bm.to_mesh(me_); bm.free(); me_.update()
    for p in me_.polygons: p.use_smooth = True
    print("CUT cavity front: new vertices", sum(1 for o in origv if o >= NV), "faces moved to skin", n_skin)
    return origv


# ---------- 6b. mouth refinement: an even distribution of vertices ----------
# The cavity and the lip band are long thin triangles (0.08 long, 0.01 wide), so a jaw drop spreads their vertices far apart and
# the lips look faceted. Every edge longer than REFINE_LEN inside the mouth region is split at its midpoint (a few passes), after
# the materials are assigned, so every new face keeps the material of its parent. New vertices get the average of the two
# end weights. Parameters: scripts/mouth_rig.json -> "malla". Each new face is mapped to the original face it came from
# (web/model/face_parents.json), so the face editor keeps its saved assignments.
_rf = {'activar': True, 'largo': 0.02, 'pasadas': 4, **MOUTH_CFG.get('malla', {})}
REFINE_ON, REFINE_LEN, REFINE_PASSES = bool(_rf['activar']), float(_rf['largo']), int(_rf['pasadas'])
REFINE_BOX = ((-0.12, 0.12), (-0.40, -0.08), (0.14, 0.30))


def in_refine_box(c):
    return (REFINE_BOX[0][0] <= c.x <= REFINE_BOX[0][1] and REFINE_BOX[1][0] <= c.y <= REFINE_BOX[1][1]
            and REFINE_BOX[2][0] <= c.z <= REFINE_BOX[2][1])


def refine_mouth(obj, origv):
    me_ = obj.data
    bm = bmesh.new(); bm.from_mesh(me_)
    n_before = len(bm.verts)
    for _pass in range(REFINE_PASSES):
        bm.verts.ensure_lookup_table(); bm.edges.ensure_lookup_table()
        sel, mids = [], []
        for e in bm.edges:
            a, b = e.verts
            mid = (a.co + b.co) * 0.5
            if e.calc_length() > REFINE_LEN and in_refine_box(mid):
                sel.append(e); mids.append((mid, origv[a.index], origv[b.index]))
        if not sel:
            break
        n_old = len(bm.verts)
        bmesh.ops.subdivide_edges(bm, edges=sel, cuts=1, use_grid_fill=True, use_single_edge=False)
        bm.verts.ensure_lookup_table()
        origv = list(origv) + [-1] * (len(bm.verts) - len(origv))
        for v in bm.verts:
            if v.index < n_old:
                continue
            _m, a, b = min(mids, key=lambda c: (c[0] - v.co).length_squared)
            FINAL.append({bone: 0.5 * FINAL[a].get(bone, 0.0) + 0.5 * FINAL[b].get(bone, 0.0)
                          for bone in set(FINAL[a]) | set(FINAL[b])})
            origv[v.index] = len(FINAL) - 1
        bmesh.ops.triangulate(bm, faces=list(bm.faces))
        # triangulate may add no vertices, but keep the list the size of the mesh
        origv = list(origv) + [-1] * (len(bm.verts) - len(origv))
    bm.to_mesh(me_); bm.free(); me_.update()
    for p in me_.polygons: p.use_smooth = True
    print("REFINE mouth: vertices", n_before, "->", len(me_.vertices), "faces", len(me_.polygons))
    return origv


def face_parents(obj, src_me):
    """child face key -> key of the original face that contains it (only the keys that changed)."""
    from mathutils.geometry import intersect_point_tri
    kd_f = KDTree(len(src_me.polygons))
    for p in src_me.polygons:
        kd_f.insert(p.center, p.index)
    kd_f.balance()
    out = {}
    for p in obj.data.polygons:
        c = p.center
        parent = None
        for (_co, fi, _d) in kd_f.find_n(c, 10):
            sp = src_me.polygons[fi]
            if len(sp.vertices) != 3:
                continue
            t = [src_me.vertices[v].co for v in sp.vertices]
            hit = intersect_point_tri(c, t[0], t[1], t[2])
            if hit is not None and (hit - c).length < 2e-4:
                parent = fi; break
        if parent is None:                           # a relaxed face may lie a little outside its original triangle: take the nearest centre
            _co, fi, _d = kd_f.find(c)
            if _d < 0.012:
                parent = fi
        if parent is None:
            continue
        ck = "%s,%s,%s" % (key_num(c.x), key_num(c.y), key_num(c.z))
        pk = face_key(parent)
        if ck != pk:
            out[ck] = pk
    return out


# ---------- 6c. mouth relaxation: an even distribution of vertices ----------
# The tripo mesh has uneven triangles around the mouth (long slivers, clumps of vertices), which stretch and fold when the lips move.
# Every vertex of the region moves a fraction of the way to the mean of its neighbours and goes back onto the original surface, so
# the shape is kept and only the spacing changes (tangential relaxation). Vertices on the rim of the cavity (the boundary between
# the cavity and the skin materials) only slide along the rim. Vertices closer than 1.2 mm are one welded vertex (the unwelded slit of
# the cavity is closed), and the faces keep their order, so web/model/face_parents.json can map each moved face to its original key.
# Parameters: scripts/mouth_rig.json -> "relajar".
_rl = {'activar': True, 'pasadas': 12, 'alfa': 0.5, 'suavizar': 0.0, 'borde': False, 'beautify': True, 'taubin': 0, 'taubin_fuerza': 1.0, 'x_fin': 0.14, 'x_caida': 0.05, 'z_min': 0.10, 'z_max': 0.33, **MOUTH_CFG.get('relajar', {})}


def beautify_region(bm, mask):
    """Flip the edges of the region that improve the triangles (maximum minimum angle). Only edges whose two faces share a material, and
    that are not on the rim, so the cavity / skin boundary and the materials stay as they were."""
    bm.edges.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    faces = [f for f in bm.faces if len(f.verts) == 3 and mask(f.calc_center_median()) > 0.15]
    fset = set(faces)
    edges = [e for e in {e for f in faces for e in f.edges}
             if len(e.link_faces) == 2 and all(lf in fset for lf in e.link_faces)
             and e.link_faces[0].material_index == e.link_faces[1].material_index]
    bmesh.ops.beautify_fill(bm, faces=faces, edges=edges, use_restrict_tag=False, method='ANGLE')
    bm.normal_update()


def relax_mouth(obj):
    from mathutils.bvhtree import BVHTree
    me_ = obj.data
    bm = bmesh.new(); bm.from_mesh(me_); bm.verts.ensure_lookup_table(); bm.edges.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    bvh = BVHTree.FromBMesh(bm)                  # the surface to stay on (before any move)
    kd_v = KDTree(len(bm.verts))
    for v in bm.verts:
        kd_v.insert(v.co, v.index)
    kd_v.balance()
    group = list(range(len(bm.verts)))           # welded groups: coincident copies move together
    def find(a):
        while group[a] != a:
            group[a] = group[group[a]]; a = group[a]
        return a
    for v in bm.verts:
        for (_c, j, _d) in kd_v.find_range(v.co, 1e-5):
            ra, rb = find(v.index), find(j)
            if ra != rb:
                group[max(ra, rb)] = min(ra, rb)
    members = {}
    for v in bm.verts:
        members.setdefault(find(v.index), []).append(v.index)
    def mask(co):
        mx = 1.0 - sstep((abs(co.x) - _rl['x_fin']) / _rl['x_caida'])
        mz = sstep((co.z - _rl['z_min']) / 0.04) * (1.0 - sstep((co.z - _rl['z_max']) / 0.04))
        my = 1.0 - sstep((co.y + 0.08) / 0.03)
        return mx * mz * my
    # rim = boundary between materials (cavity / skin) or an open edge, judged on the WELDED edges (a UV seam is not an open edge)
    wedge = {}
    for f in bm.faces:
        for e in f.edges:
            ka, kb = sorted((find(e.verts[0].index), find(e.verts[1].index)))
            if ka != kb:
                wedge.setdefault((ka, kb), set()).add((f.index, f.material_index))
    rim, rim_nbr, nbr = set(), {}, {}
    for (ka, kb), fs_ in wedge.items():
        nbr.setdefault(ka, set()).add(kb); nbr.setdefault(kb, set()).add(ka)
        if len({fi for fi, _m in fs_}) < 2 or len({m for _fi, m in fs_}) > 1:
            rim.add(ka); rim.add(kb)
            rim_nbr.setdefault(ka, set()).add(kb); rim_nbr.setdefault(kb, set()).add(ka)
    pos = {gid: bm.verts[members[gid][0]].co.copy() for gid in members}
    norm = {gid: bm.verts[members[gid][0]].normal.copy() for gid in members}
    movable = [gid for gid in members if mask(pos[gid]) > 0.0]
    moved = 0
    beautify = bool(_rl['beautify'])
    if beautify:
        beautify_region(bm, mask)
        bm.verts.ensure_lookup_table(); bm.edges.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    for _it in range(int(_rl['pasadas'])):
        new = {}
        for gid in movable:
            m = mask(pos[gid]) * _rl['alfa']
            ns = rim_nbr[gid] if gid in rim else nbr[gid]
            if gid in rim and not _rl['borde']:
                continue                          # the rim stays where it is (sliding it made tiny faces at the corners)
            if gid in rim and len(ns) < 2:
                continue                          # an isolated end of the rim stays where it is
            if not ns:
                continue
            avg = sum((pos[o] for o in ns), Vector()) / len(ns)
            d = avg - pos[gid]
            if gid not in rim:
                n_ = norm[gid]
                d = d - n_ * d.dot(n_) * (1.0 - _rl['suavizar'])   # tangential only (suavizar > 0 also smooths the shape)
            tgt = pos[gid] + d * m
            hit = bvh.find_nearest(tgt)
            new[gid] = hit[0] if hit[0] is not None else tgt
        for gid, p in new.items():
            pos[gid] = p
        moved = len(new)
    # real smoothing of the SHAPE (the projection above keeps the surface, so it never smoothed it): Taubin, lambda | mu, no shrinking.
    # The rim only moves along the rim; across the opening the walls are not averaged.
    for _it in range(int(_rl['taubin'])):
        for lam in (0.5, -0.53):
            new = {}
            for gid in movable:
                ns = rim_nbr.get(gid, set()) if gid in rim else nbr[gid]
                if len(ns) < (2 if gid in rim else 1):
                    continue
                avg = sum((pos[o] for o in ns), Vector()) / len(ns)
                co_ = pos[gid]
                corner = sstep((abs(co_.x) - 0.075) / 0.02) * (1.0 - sstep((abs(co_.x) - 0.125) / 0.02)) * sstep((co_.z - 0.18) / 0.02) * (1.0 - sstep((co_.z - 0.26) / 0.02))
                new[gid] = pos[gid] + (avg - pos[gid]) * (lam * mask(co_) * (1.0 - corner) * _rl['taubin_fuerza'])   # the corners stay: tiny faces there flip
            pos.update(new)
    for gid, ms in members.items():
        for i in ms:
            bm.verts[i].co = pos[gid]
    if beautify:
        beautify_region(bm, mask)               # the vertices moved: flip the edges again so the triangles stay as equilateral as possible
    bm.to_mesh(me_); bm.free(); me_.update()
    for p in me_.polygons: p.use_smooth = True
    print("RELAX mouth: movable groups", len(movable), "rim", len(rim), "passes", _rl['pasadas'])


# ---------- 6. skin objects, one per group (their own faces only) ----------
FACE_PARENTS = {}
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
        if AUTO_LIP_RULES: stray_orig.update(origf[k] for k in cand if me.polygons[origf[k]].center.y < FRONT_LIP_Y)
    else:
        if any(face_lab[origf[k]] == 'boca' and in_mouth_box(me.polygons[origf[k]].center)
               for k in range(len(origf))):
            print("WARN cavity candidates outside cabeza_3 in group", names[g])
    skin_set = {fi for fi in origf if AUTO_LIP_RULES and names[g] == 'cabeza_3' and in_lip_cut(me.polygons[fi].center)}
    fill_set = {fi for fi in origf if AUTO_LIP_RULES and names[g] == 'cabeza_3' and in_lip_fill(me.polygons[fi].center)} - skin_set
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
    if names[g] == 'cabeza_3' and CUT_FRONT_EDGE:
        origv = cut_cavity_front(obj, origv, idx_of)
    if names[g] == 'cabeza_3' and REFINE_ON:
        origv = refine_mouth(obj, origv)
    if names[g] == 'cabeza_3':
        if _rl['activar']:
            relax_mouth(obj)
        FACE_PARENTS = face_parents(obj, me)
        print("FACE PARENTS", len(FACE_PARENTS))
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
# the tongue: long and flat, lying on the floor of the mouth, root at the back and tip towards the lips. Its front stays behind the lips
# (the lip skin is at y -0.27, the tip at -0.245) so it never pokes out or covers them; its top (z 0.203) stays under the line where the
# closed lips meet (0.215). A child of the jaw: it goes down with the chin.
interior = ellipsoid('boca_interior', (0.0, -0.185, 0.203), (0.066, 0.066, 0.026), MATS['lengua'])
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
    ('tongue', (0, -0.125, 0.186), (0, -0.195, 0.186), 'jaw'),          # root at the back of the tongue: the tip swings
    ('tongue_tip', (0, -0.195, 0.186), (0, -0.245, 0.186), 'tongue'),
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
        for bone, val in cap_influences(FINAL[ov]).items():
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

# the tongue follows the jaw (its bone is a child of the jaw) and swings from its root: the root half is on the tongue bone, the front
# half blends to the tip bone, so it can curl. No share on the mouth bone: the mouth scale only opens the lips.
bi = bpy.data.objects['boca_interior']
bi.vertex_groups.remove(bi.vertex_groups['mouth'])
g_tongue = bi.vertex_groups.new(name='tongue')
g_tip = bi.vertex_groups.new(name='tongue_tip')
for v in bi.data.vertices:
    t = min(max((-v.co.y - 0.125) / 0.12, 0.0), 1.0)
    tip = 0.95 * sstep(t)
    g_tongue.add([v.index], 1.0 - tip, 'REPLACE')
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
    poses = closed_default(dict(poses))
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
    poses = closed_default(dict(poses))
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

def wloc(bone, d):
    """World-space displacement -> pose location of this bone (its rest orientation)."""
    inv = arm.data.bones[bone].matrix_local.to_3x3().inverted()
    v = inv @ Vector(d)
    return (v.x, v.y, v.z)


# the standard face has the mouth CLOSED: the lips meet (the same displacements as boca_cerrada), the mouth bone is nearly flat
# and the tongue drops under the lips. Every clip that does not set a lip bone itself keeps them closed.
CLOSED_LIPS = {
    'lip_U': (0, 0, -0.0675), 'lip_D': (0, 0, 0.0675),
    'lip_UL': (0.006, 0, -0.0600), 'lip_UR': (-0.006, 0, -0.0600),
    'lip_DL': (0.006, 0, 0.0600), 'lip_DR': (-0.006, 0, 0.0600),
}
CLOSED_MOUTH = (1, 0.06, 0.4)


def closed_default(poses):
    """Add the closed-mouth lips to a poses dict for every lip bone it leaves alone (not when the jaw opens)."""
    jaw = poses.get('jaw', {}).get('rot', (0, 0, 0))[0]
    if jaw > 0.1 or 'mouth' in poses:
        return poses
    for b, d in CLOSED_LIPS.items():
        poses.setdefault(b, {'loc': wloc(b, d)})
    poses['mouth'] = {'scl': CLOSED_MOUTH}
    return poses


new_action('idle')
# one head loop: the x and z sway are keyed together, so the z yaw (0.04 rad) is not overwritten by a second loop
for f, rot in [(0, (0.0, 0, 0.0)), (24, (0.015, 0, 0.04)), (48, (0.0, 0, 0.0))]:
    K('head', f, rot=rot)
for e in ('eye_L', 'eye_R'):
    for f, s in [(0, ONE), (38, ONE), (40, (1, 0.1, 1)), (42, ONE), (48, ONE)]:
        K(e, f, scl=s)
for b, d in CLOSED_LIPS.items():
    for f in (0, 48):
        K(b, f, loc=wloc(b, d))
for f in (0, 48):
    K('mouth', f, scl=CLOSED_MOUTH)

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
        'tongue': {'rot': (0.25, 0, 0)}, 'tongue_tip': {'rot': (0.2, 0, 0)},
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
    'v_rest': {'mouth': {'scl': CLOSED_MOUTH}, 'jaw': {'rot': (0, 0, 0)}, 'tongue': {'rot': (0, 0, 0)}, **{b: {'loc': wloc(b, d)} for b, d in CLOSED_LIPS.items()}},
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
# mouth shapes: lip and corner displacements in world space (x: right, y: towards the viewer, z: up)
MOUTH_SHAPES = {
    # small round O: the lips gather sideways and the opening grows upwards and downwards
    'boca_o': {'scl': (0.55, 0.8, 0.8), 'jaw': 0.05, 'shape': {
        # a round O about 0.09 wide and 0.08 tall: the corners and the side lips come in evenly, the upper and lower lips
        # open by the same amount, so the opening is a circle and not a slit
        'corner_L': (0.04, 0, 0), 'corner_R': (-0.04, 0, 0),
        'lip_UL': (0.03, 0, 0.03), 'lip_UR': (-0.03, 0, 0.03),
        'lip_DL': (0.035, 0, 0.0), 'lip_DR': (-0.035, 0, 0.0),
        'lip_U': (0, 0, 0.03), 'lip_D': (0, 0, -0.03)}},
    # closed lips: the lips meet, and the tongue drops so the mouth interior stays under the lips
    'boca_cerrada': {'scl': (1, 0.06, 0.4), 'shape': {
        'lip_U': (0, 0, -0.0675), 'lip_D': (0, 0, 0.0675),
        'lip_UL': (0.006, 0, -0.0600), 'lip_UR': (-0.006, 0, -0.0600),
        'lip_DL': (0.006, 0, 0.0600), 'lip_DR': (-0.006, 0, 0.0600),
        'tongue': (0, 0, -0.02)}},
    # closed-lip smile: corners up and out, lips still together, tongue kept under the lips
    'sonrisa_cerrada': {'scl': (1, 0.06, 0.4), 'shape': {
        'corner_L': (-0.02, 0, 0.05), 'corner_R': (0.02, 0, 0.05),
        'lip_UL': (-0.01, 0, -0.0600), 'lip_UR': (0.01, 0, -0.0600), 'lip_U': (0, 0, -0.0675),
        'lip_DL': (-0.008, 0, 0.0600), 'lip_DR': (0.008, 0, 0.0600), 'lip_D': (0, 0, 0.0675),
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


# the tongue is a child of the jaw and lies on the floor of the mouth: it goes down with the chin but stays nearly level, so it turns
# back by 85 % of the jaw angle (a tongue that tilts with the jaw hides its tip behind the lower lip). hold_tongue is no longer used
for _nm, _poses in EXPRESSIONS.items():
    _j = _poses.get('jaw', {}).get('rot', (0.0,))[0]
    if _j > 0.05 and 'tongue' not in _poses:
        _poses['tongue'] = {'rot': (0.85 * _j, 0, 0)}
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

# ---------- 10b. oval shape key ----------
# The jaw opens the mouth as a straight-walled box: the lower lip drops as one piece and the corners stay put. 'oval' is a
# corrective shape key of the face (cabeza_3): at the pose of a wide-open jaw it squeezes the mouth width as an ellipse of the
# opening height (full width at mid-height, narrower at the top and bottom), with a smooth fade outside the mouth. The viewer
# sets its influence from the jaw angle (jaw / OVAL_JAW), so closed and half-open mouths are untouched. Parameters:
# scripts/mouth_rig.json -> "oval" (jaw, min_ancho, fuerza, x_fin, caida).
_ov = {'jaw': 0.45, 'min_ancho': 0.5, 'fuerza': 1.0, 'x_fin': 0.12, 'caida': 0.11, 'centro': 1.0, 'fade': 0.14, **MOUTH_CFG.get('oval', {})}
OVAL_JAW = float(_ov['jaw'])


def build_oval_key():
    face = objs['cabeza_3'][1]
    me_f = face.data
    cav_slots = {i for i, m in enumerate(me_f.materials) if m and m.name == 'cavidad'}
    targets = [face, interior]                 # the inner ellipsoid (tongue) is squeezed with the wall, or it pokes through
    for o in targets:
        o.shape_key_add(name='Basis', from_mix=False)
    reset_pose()
    arm.animation_data.action = ACTIONS['idle']
    bpy.context.scene.frame_set(0)
    arm.pose.bones['jaw'].rotation_mode = 'XYZ'
    arm.pose.bones['jaw'].rotation_euler = (OVAL_JAW, 0, 0)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    posed_of = {}
    for o in targets:
        ev = o.evaluated_get(dg)
        me_e = ev.to_mesh()
        posed_of[o.name] = [(o.matrix_world @ v.co).copy() for v in me_e.vertices]
        ev.to_mesh_clear()
    posed = posed_of[face.name]
    cav_v = {v for p in me_f.polygons if p.material_index in cav_slots for v in p.vertices}
    zs = [posed[v].z for v in cav_v if posed[v].y < -0.15]
    z_up, z_low = max(zs), min(zs)
    zc, hh = (z_up + z_low) / 2.0, max(1e-4, (z_up - z_low) / 2.0)
    for o in targets:
        sk = o.shape_key_add(name='oval', from_mix=False)
        if o is interior:
            continue                         # the tongue keeps its shape: the oval squeezed it into a needle when the jaw is wide open
        pz = posed_of[o.name]
        n_moved = 0
        for i, v in enumerate(o.data.vertices):
            P = pz[i]
            mx = 1.0 - sstep((abs(P.x) - _ov['x_fin']) / _ov['caida'])
            mz = 1.0 - sstep((abs(P.z - zc) - hh) / 0.04)
            my = 1.0 - sstep((P.y + 0.08) / 0.04)
            m = mx * mz * my
            if m <= 0.0:
                continue
            t = max(-1.0, min(1.0, (P.z - zc) / hh))
            c0 = _ov['centro']                  # height of the widest point, -1 bottom .. 1 top (the corners sit above the middle)
            u = (t - c0) / (1.0 - c0) if t > c0 else (t - c0) / (1.0 + c0)
            g = _ov['min_ancho'] + (1.0 - _ov['min_ancho']) * max(0.0, 1.0 - u * u)   # parabola: finite slope, the sqrt profile cut the mesh at the ends
            sk.data[i].co = v.co + Vector((-v.co.x * m * (1.0 - g) * _ov['fuerza'], 0.0, 0.0))
            n_moved += 1
        print("OVAL key", o.name, "moved", n_moved, "of", len(o.data.vertices), "opening z", round(z_low, 3), round(z_up, 3), "jaw", OVAL_JAW)
    reset_pose()


def build_width_keys():
    """Two more shape keys on the face and the inner ellipsoid: 'pucker' pulls the mouth width in and pushes the lips forward
    (o, u), 'wide' stretches it (ee). The viewer sets them from the mouth scale x of the clip or viseme (x < 1 pucker, x > 1 wide).
    Rest-pose masks: the mouth band, fading out towards the cheeks and the chin."""
    cfg = {'pucker': 0.5, 'avance': 0.014, 'wide': 0.3, 'x_fin': 0.15, 'caida': 0.08, 'z_min': 0.10, 'z_max': 0.34, **MOUTH_CFG.get('ancho', {})}
    for o in (objs['cabeza_3'][1], interior):
        sk_p = o.shape_key_add(name='pucker', from_mix=False)
        sk_w = o.shape_key_add(name='wide', from_mix=False)
        n = 0
        for i, v in enumerate(o.data.vertices):
            c = v.co
            mx = 1.0 - sstep((abs(c.x) - cfg['x_fin']) / cfg['caida'])
            mz = sstep((c.z - cfg['z_min']) / 0.06) * (1.0 - sstep((c.z - cfg['z_max']) / 0.06))
            my = 1.0 - sstep((c.y + 0.10) / 0.05)
            m = mx * mz * my
            if m <= 0.0:
                continue
            core = 1.0 - sstep((abs(c.x) - 0.06) / 0.06)
            sk_p.data[i].co = c + Vector((-c.x * m * cfg['pucker'], -cfg['avance'] * m * core, 0.0))
            sk_w.data[i].co = c + Vector((c.x * m * cfg['wide'], 0.0, 0.0))
            n += 1
        print("WIDTH keys", o.name, "moved", n)


def build_close_key():
    """'cerrar': at the idle pose the lips still leave a 0.02 gap (the cavity shows as a pink patch). This shape key brings the
    rim of the opening together: per column of the mouth, the vertices between the upper and the lower rim collapse towards
    the middle line (the lips meet), and the skin next to the rim follows with a smooth fade, so no triangle folds over.
    The viewer sets its influence from the jaw angle (full at 0, none from CLOSE_JAW up). Parameters: "cierre" in mouth_rig.json."""
    cfg = {'fuerza': 0.92, 'x_fin': 0.10, 'caida': 0.04, 'fade': 0.02, 'col': 0.012, **MOUTH_CFG.get('cierre', {})}
    face = objs['cabeza_3'][1]
    me_f = face.data
    cav_slots = {i for i, m in enumerate(me_f.materials) if m and m.name == 'cavidad'}
    reset_pose()
    arm.animation_data.action = ACTIONS['idle']
    bpy.context.scene.frame_set(0)
    bpy.context.view_layer.update()
    ev = face.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me_e = ev.to_mesh()
    posed = [(face.matrix_world @ v.co).copy() for v in me_e.vertices]
    ev.to_mesh_clear()
    # rim of the opening per column of x: lowest and highest cavity vertex in front of the back wall
    cav_v = {v for p in me_f.polygons if p.material_index in cav_slots for v in p.vertices}
    cols = {}
    for v in cav_v:
        P = posed[v]
        if P.y < -0.19:
            k = int(round(P.x / cfg['col']))
            lo, hi = cols.get(k, (9.0, -9.0))
            cols[k] = (min(lo, P.z), max(hi, P.z))
    sk = face.shape_key_add(name='cerrar', from_mix=False)
    n_moved = 0
    for i, v in enumerate(me_f.vertices):
        P = posed[i]
        k = int(round(P.x / cfg['col']))
        if k not in cols:
            ks = [kk for kk in cols if abs(kk - k) <= 2]
            if not ks:
                continue
            k = min(ks, key=lambda kk: abs(kk - k))
        lo, hi = cols[k]
        zm, h = (lo + hi) / 2.0, max(1e-4, (hi - lo) / 2.0)
        dz = P.z - zm
        mx = 1.0 - sstep((abs(P.x) - cfg['x_fin']) / cfg['caida'])
        my = 1.0 - sstep((P.y + 0.10) / 0.05)
        f = cfg['fuerza'] * mx * my * (1.0 - sstep((abs(dz) - h) / cfg['fade']))
        if f <= 0.0:
            continue
        sk.data[i].co = v.co + Vector((0.0, 0.0, -dz * f))
        n_moved += 1
    # the tongue sinks under the lips when they close, so it never shows through or covers them
    sk_t = interior.shape_key_add(name='Basis', from_mix=False) if interior.data.shape_keys is None else None
    sk_t = interior.shape_key_add(name='cerrar', from_mix=False)
    for i, v in enumerate(interior.data.vertices):
        sk_t.data[i].co = v.co + Vector((0.0, 0.0, -0.04))
    print("CLOSE key moved", n_moved, "columns", len(cols))
    reset_pose()


def build_arc_key():
    """'arco': rounds the upper lip. The rim of the upper lip is a flat line, so an O or an A has a straight top. This key
    lowers the lip towards its sides as a parabola (centre stays, the sides come down by 'caida'), so the top of the opening
    is an arc and the corners sit lower, like a circle. Rest-pose mask: the upper lip band, fading out towards the cheeks and
    the nose. The viewer sets its influence from the pucker (o, u) and, a little, from the jaw (a)."""
    cfg = {'caida': 0.022, 'x_arco': 0.10, 'z_min': 0.235, 'z_fade': 0.275, **MOUTH_CFG.get('arco', {})}
    face = objs['cabeza_3'][1]
    sk = face.shape_key_add(name='arco', from_mix=False)
    n = 0
    for i, v in enumerate(face.data.vertices):
        c = v.co
        mx = 1.0 - sstep((abs(c.x) - cfg['x_arco']) / 0.07)
        mz = sstep((c.z - cfg['z_min']) / 0.01) * (1.0 - sstep((c.z - cfg['z_fade']) / 0.03))
        my = 1.0 - sstep((c.y + 0.10) / 0.05)
        m = mx * mz * my
        if m <= 0.0:
            continue
        sk.data[i].co = c + Vector((0.0, 0.0, -cfg['caida'] * min(1.0, (c.x / cfg['x_arco']) ** 2) * m))
        n += 1
    print("ARC key moved", n)


def build_pose_correctives():
    """Pose-space correction of the open mouth. With the jaw wide open the lower rim stretches into a V and the lower lip thickens. This
    evaluates the deformed face at an open pose, smooths the deformed positions in the mouth and chin (Taubin smoothing: it does not
    shrink; the rim only slides along the rim; the upper and lower wall are not averaged across the opening) and stores the difference as
    a shape key, turned back into rest space through the inverse of the skin matrix of each vertex. Keys: 'abierto' (jaw only) and
    'abierto_pu' (jaw with the mouth puckered, as in 'sorpresa'); the viewer sets them from the jaw angle and the pucker.
    Parameters: scripts/mouth_rig.json -> "correctivo"."""
    from mathutils import Matrix
    cfg = {'activar': True, 'pasadas': 20, 'lambda': 0.5, 'mu': -0.53, 'jaw': 0.45, 'pu': 0.67, 'x_fin': 0.14, 'z_min': 0.03, 'z_max': 0.30,
           'borde_u': 0.85, 'borde_p': 2.0, 'borde_difusion': 40, **MOUTH_CFG.get('correctivo', {})}
    if not cfg['activar']:
        return
    face = objs['cabeza_3'][1]
    me_f = face.data
    keys_ = me_f.shape_keys.key_blocks
    basis = keys_['Basis']
    n = len(me_f.vertices)
    # topology: welded groups (coincident vertices move together), neighbours, rim (boundary between materials)
    kd_c = KDTree(n)
    for i, v in enumerate(me_f.vertices):
        kd_c.insert(basis.data[i].co, i)
    kd_c.balance()
    grp = list(range(n))
    def find(a):
        while grp[a] != a:
            grp[a] = grp[grp[a]]; a = grp[a]
        return a
    for i in range(n):
        for (_c, j, _d) in kd_c.find_range(basis.data[i].co, 1e-5):
            ra, rb = find(i), find(j)
            if ra != rb:
                grp[max(ra, rb)] = min(ra, rb)
    members = {}
    for i in range(n):
        members.setdefault(find(i), []).append(i)
    wedge = {}
    for p in me_f.polygons:
        vs = p.vertices
        for k in range(len(vs)):
            ka, kb = sorted((find(vs[k]), find(vs[(k + 1) % len(vs)])))
            if ka != kb:
                wedge.setdefault((ka, kb), set()).add((p.index, p.material_index))
    nbr, rim_nbr, rim = {}, {}, set()
    for (ka, kb), fs_ in wedge.items():
        nbr.setdefault(ka, set()).add(kb); nbr.setdefault(kb, set()).add(ka)
        if len({f for f, _m in fs_}) < 2 or len({m for _f, m in fs_}) > 1:
            rim.add(ka); rim.add(kb)
            rim_nbr.setdefault(ka, set()).add(kb); rim_nbr.setdefault(kb, set()).add(ka)
    rest_pos = {g: basis.data[ms[0]].co.copy() for g, ms in members.items()}
    def region(co):
        return ((1.0 - sstep((abs(co.x) - cfg['x_fin']) / 0.04)) * sstep((co.z - cfg['z_min']) / 0.04)
                * (1.0 - sstep((co.z - cfg['z_max']) / 0.04)) * (1.0 - sstep((co.y + 0.08) / 0.03)))
    zone = {g: region(rest_pos[g]) for g in members}
    zone = {g: m for g, m in zone.items() if m > 0.0}
    side_of = {g: rest_pos[g].z >= MOUTH_MID_Z for g in members if abs(rest_pos[g].x) < SIDE_X and -0.31 < rest_pos[g].y < -0.08 and 0.14 < rest_pos[g].z < 0.32}
    vg_names = [g.name for g in face.vertex_groups]

    def correct(jaw, pu, out_name):
        reset_pose()
        arm.animation_data.action = None
        for pb in arm.pose.bones:
            pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
        arm.pose.bones['jaw'].rotation_mode = 'XYZ'
        arm.pose.bones['jaw'].rotation_euler = (jaw, 0, 0)
        for k in keys_:
            if k.name != 'Basis':
                k.value = 0.0
        keys_['oval'].value = min(1.0, jaw / OVAL_JAW)
        keys_['pucker'].value = pu
        bpy.context.view_layer.update()
        ev = face.evaluated_get(bpy.context.evaluated_depsgraph_get())
        me_e = ev.to_mesh()
        P = [v.co.copy() for v in me_e.vertices]
        ev.to_mesh_clear()
        pos = {g: P[ms[0]].copy() for g, ms in members.items()}
        orig = {g: p.copy() for g, p in pos.items()}
        for it in range(int(cfg['pasadas'])):
            for lam in (cfg['lambda'], cfg['mu']):
                new = {}
                for g, m in zone.items():
                    ns = rim_nbr.get(g, set()) if g in rim else nbr.get(g, set())
                    if g not in rim and g in side_of:
                        ns = {o for o in ns if o not in side_of or side_of[o] == side_of[g]}
                    if g in rim and len(ns) < 2:
                        continue
                    if not ns:
                        continue
                    avg = sum((pos[o] for o in ns), Vector()) / len(ns)
                    new[g] = pos[g] + (avg - pos[g]) * (lam * m)
                pos.update(new)
        # the lower rim: bring it to a U. Its height is set to a parabola through the centre and the corners (a V falls linearly towards the
        # centre), and the change is spread to the lower wall and the chin by diffusion (the rim and everything above the mouth line stay).
        if cfg['borde_u'] > 0.0:
            zmid = sum(pos[g].z for g in rim) / max(1, len(rim))
            low = [g for g in rim if pos[g].z < zmid and abs(pos[g].x) < 0.13]
            if len(low) > 4:
                cen = [pos[g].z for g in low if abs(pos[g].x) < 0.012]
                z0 = sum(cen) / len(cen) if cen else min(pos[g].z for g in low)
                W = max(abs(pos[g].x) for g in low)
                zc = sum(pos[g].z for g in low if abs(pos[g].x) > W - 0.012) / max(1, sum(1 for g in low if abs(pos[g].x) > W - 0.012))
                dz = {}
                for g in low:
                    zt = z0 + (zc - z0) * (abs(pos[g].x) / W) ** cfg['borde_p']
                    dz[g] = cfg['borde_u'] * (zt - pos[g].z) * (1.0 - sstep((abs(pos[g].x) - (W - 0.02)) / 0.02))   # the corners stay
                lower = {g for g in zone if g not in rim and pos[g].z < zmid + 0.01}
                dz_all = {g: 0.0 for g in lower}
                dz_all.update(dz)
                for _it in range(int(cfg['borde_difusion'])):
                    nd = {}
                    for g in lower:
                        ns = [o for o in nbr.get(g, ()) if o in dz_all]
                        if ns:
                            nd[g] = sum(dz_all[o] for o in ns) / len(ns)
                    dz_all.update(nd)
                for g, d_ in dz_all.items():
                    pos[g] = pos[g] + Vector((0.0, 0.0, d_ * (zone.get(g, 1.0) if g not in rim else 1.0)))
        # skin matrices: armature space, linear part
        bone_m = {}
        for pb in arm.pose.bones:
            bone_m[pb.name] = pb.matrix @ pb.bone.matrix_local.inverted()
        sk = face.shape_key_add(name=out_name, from_mix=False)
        moved = 0
        for g, ms in members.items():
            d = pos[g] - orig[g]
            if d.length < 1e-7:
                continue
            for i in ms:
                M = Matrix(((0, 0, 0, 0), (0, 0, 0, 0), (0, 0, 0, 0), (0, 0, 0, 0)))
                for gr in me_f.vertices[i].groups:
                    nm = vg_names[gr.group]
                    if nm in bone_m:
                        M = M + bone_m[nm] * gr.weight
                A = M.to_3x3()
                try:
                    corr = A.inverted() @ d
                except ValueError:
                    continue
                sk.data[i].co = basis.data[i].co + corr
            moved += 1
        print("CORRECTIVE", out_name, "jaw", jaw, "pucker", pu, "groups moved", moved)
        reset_pose()
        for k in keys_:
            if k.name != 'Basis':
                k.value = 0.0

    correct(cfg['jaw'], 0.0, 'abierto')
    correct(cfg['jaw'], cfg['pu'], 'abierto_pu')


build_oval_key()
build_width_keys()
build_close_key()
build_arc_key()
build_pose_correctives()
arm.animation_data.action = ACTIONS['idle']
reset_pose()

# ---------- 11. export ----------
bpy.ops.object.select_all(action='DESELECT')
# the boca_interior ellipsoid lies in front of the cavity faces of cabeza_3 and hides them from the camera, so a colour set on
# those faces never shows. Off: only the cavity faces of the face mesh are the mouth interior (bones and weights are kept).
EXPORT_TONGUE_VOLUME = True
export_objs = ([entry[1] for entry in objs.values()] + [bpy.data.objects[h] for h in HAIR_BONES]
               + [o for n, o in rigid_objs if EXPORT_TONGUE_VOLUME or n != 'boca_interior'])
for o in export_objs: o.select_set(True)
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', use_selection=True,
                          export_animations=True, export_animation_mode='ACTIONS', export_apply=False)
# child face key -> original face key, so the face editor (web/editor.html) keeps its saved assignments on the refined mesh
with open(os.path.join(os.path.dirname(OUT_GLB), "face_parents.json"), "w", encoding="utf-8") as fh:
    json.dump(FACE_PARENTS, fh)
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
