"""Dr. Simi, rig nuevo: construido sobre la malla nueva (source/head_nuevo.glb, 14013 vertices, 16 islas limpias).

Diferencias con rig_v5.py (que parte de la malla Tripo con textura):
- La malla ya viene separada en islas geometricas: cara (con la cavidad de la boca dentro), 2 orejas, 2 lobulos de bigote,
  2 cejas, 2 ojos, nariz y 6 cabellos. No hace falta segmentar por color de textura ni cortar la boca.
- Mapeo UV limpio (smart project por pieza) y un diseno de UV exportado a renders/nuevo/.
- Pesos por posicion como en v5 (misma geometria de la cara), con la cavidad detectada por posicion.
- Ojos: nunca entreabiertos. Solo abierto (1.0), cerrado (0.1) o muy abierto (> 1); el parpadeo es instantaneo (interpolacion CONSTANT).
Exporta web/model/head_rigged.glb (SIMI_OUT cambia la salida para probar sin reemplazar el modelo oficial).
"""
import bpy, bmesh, math, os, json, struct, sys, re
from collections import Counter
from mathutils import Vector
from mathutils.kdtree import KDTree

sys.path.insert(0, r"C:\code\simiagente-3d\scripts")
import textures_lib as T

try:
    _HERE = os.path.dirname(os.path.abspath(__file__))
except NameError:
    _HERE = r"C:\code\simiagente-3d\scripts"
NEW_SRC = r"C:\code\simiagente-3d\source\head_nuevo.glb"
# parametros de la boca (los mismos del v5; cada clave es opcional)
MOUTH_CFG = {}
_mc = os.path.join(_HERE, "mouth_rig.json")
if os.path.exists(_mc):
    with open(_mc, "r", encoding="utf-8") as fh:
        MOUTH_CFG = json.load(fh)
    print("MOUTH CONFIG", _mc)
# la boca de la malla nueva: linea de la boca en z 0.2125 (en la anterior 0.2235) y cierre total de los labios
for _k, _v in {"suavizado": {"z_linea_boca": 0.2125}, "labios": {"linea_z": 0.2125}, "cierre": {"fuerza": 1.0},
               # shape keys de la boca mas suaves: la ovoide apretaba la piel junto al labio inferior en surcos al abrir al maximo
               "spots": {"corner_L": [-0.13, -0.25, 0.24, 0.075, 1.0], "corner_R": [0.13, -0.25, 0.24, 0.075, 1.0]},
               # solo la U del borde inferior (sin el suavizado Taubin de la zona, que dejaba hoyos junto al menton)
               "correctivo": {"activar": True, "pasadas": 30, "solo_borde": True, "lambda": 0.6, "mu": -0.63, "borde_u": 1.0, "borde_p": 2.0, "borde_difusion": 25},
               "oval": {"fuerza": 0.5, "min_ancho": 0.78, "x_fin": 0.08, "caida": 0.22, "fade": 0.22}, "ancho": {"caida": 0.16}}.items():
    MOUTH_CFG.setdefault(_k, {}).update(_v)

OUT_GLB = os.environ.get("SIMI_OUT", r"C:\code\simiagente-3d\web\model\head_rigged.glb")
BLEND = r"C:\code\simiagente-3d\source\dr_simi_nuevo.blend"
RENDERS = r"C:\code\simiagente-3d\renders\nuevo"
EXPR_DIR = os.path.join(RENDERS, "expresiones")
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
os.makedirs(EXPR_DIR, exist_ok=True)
EPS = 0.0005
RADIUS = 0.05   # suavizado: los pesos del borde de la boca cambian poco a poco


def sstep(t):
    t = min(max(t, 0.0), 1.0)
    return t * t * (3 - 2 * t)


def gauss(p, c, s):
    d2 = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2
    return math.exp(-d2 / (2 * s * s))


# ---------- 0. malla nueva ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=NEW_SRC)
src = [o for o in bpy.data.objects if o.type == 'MESH'][0]
me = src.data

# orejas: se conservan las del modelo anterior (source/orejas_v5.glb). Se quitan las dos de la malla nueva (islas a los lados de la
# cabeza) y se suman las viejas a la misma malla, asi el resto del script las trata como cualquier otra isla.
EARS_SRC = r"C:\code\simiagente-3d\source\orejas_v5.glb"
_before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=EARS_SRC)
_ears = [o for o in bpy.data.objects if o not in _before and o.type == 'MESH']
assert len(_ears) == 2, "faltan las orejas anteriores en " + EARS_SRC
_bm = bmesh.new(); _bm.from_mesh(me); _bm.verts.ensure_lookup_table()
_ear_lay = _bm.verts.layers.int.new('ear')      # marca los vertices de las orejas anteriores
_seen = set(); _drop = []
for _v0 in _bm.verts:
    if _v0 in _seen: continue
    _st = [_v0]; _seen.add(_v0); _isl = []
    while _st:
        _c = _st.pop(); _isl.append(_c)
        for _e in _c.link_edges:
            _o = _e.other_vert(_c)
            if _o not in _seen: _seen.add(_o); _st.append(_o)
    _cx = sum(v.co.x for v in _isl) / len(_isl)
    if abs(_cx) > 0.3 and len(_isl) > 1000:
        _drop.extend(_isl)
print("EARS: new-mesh ear vertices removed", len(_drop))
bmesh.ops.delete(_bm, geom=_drop, context='VERTS')
for _eo in _ears:
    _tmp = _eo.data.copy()
    while _tmp.uv_layers: _tmp.uv_layers.remove(_tmp.uv_layers[0])
    _tmp.transform(_eo.matrix_world)
    # las orejas entran tal cual (sin soldar): mismos vertices, costuras y sombreado que en el modelo anterior
    _prev = set(_bm.verts)
    _bm.from_mesh(_tmp)
    for _v in _bm.verts:
        if _v not in _prev: _v[_ear_lay] = 1
    bpy.data.meshes.remove(_tmp)
_bm.to_mesh(me); _bm.free(); me.update()
for _eo in _ears:
    bpy.data.objects.remove(_eo, do_unlink=True)
NV, NF = len(me.vertices), len(me.polygons)
EAR_FLAG = [d.value for d in me.attributes['ear'].data]
ref_co = [v.co.copy() for v in me.vertices]
face_lab = ['rostro'] * NF      # sin textura no hay etiquetas por color: las piezas salen de las islas
face_side = ['L' if p.center.x < 0 else 'R' for p in me.polygons]

# ---------- 1. islas (la malla ya viene separada) ----------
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
# las orejas sin soldar son muchas islas: todas las de un lado forman una sola pieza
_remap = {}
for _side in (-1, 1):
    _ids = sorted({island[i] for i in range(NV) if EAR_FLAG[i] and (ref_co[i].x < 0) == (_side < 0)})
    for _k in _ids: _remap[_k] = _ids[0]
island = [_remap.get(g, g) for g in island]
_gid = {r: k for k, r in enumerate(sorted(set(island)))}
vert_group = [_gid[g] for g in island]
G = len(_gid)
face_group = [vert_group[p.vertices[0]] for p in me.polygons]

# ---------- 2. nombres (por tamano y posicion de cada isla) ----------
ear_groups = {vert_group[i] for i in range(NV) if EAR_FLAG[i]}
info = []
for g in range(G):
    members = [i for i in range(NV) if vert_group[i] == g]
    cen = sum((ref_co[i] for i in members), Vector()) / len(members)
    info.append((g, len(members), cen))
big = max(info, key=lambda t: t[1])[0]
names = {}
for g, n, cen in info:
    ax = abs(cen.x); side = 'L' if cen.x < 0 else 'R'
    if g == big: nm = 'cabeza_3'
    elif cen.z > 0.72 and n > 900: nm = 'cejas_' + side
    elif g in ear_groups: nm = 'oreja_' + side                      # las orejas anteriores
    elif ax > 0.25 and n < 500: nm = 'cabello_' + side
    elif cen.z < 0.45 and ax > 0.1 and n > 1200: nm = 'bigote_' + side
    elif n < 450 and ax > 0.05 and 0.5 < cen.z < 0.7: nm = 'ojo_' + side
    elif n < 450 and ax < 0.05 and cen.z < 0.5: nm = 'nariz'
    else: raise RuntimeError("isla sin nombre: verts %d centro %s" % (n, tuple(round(c, 3) for c in cen)))
    names[g] = nm
count = Counter(names.values())
numbered = Counter()
for g in sorted(names, key=lambda k: -info[k][2].z):
    if count[names[g]] > 1:
        numbered[names[g]] += 1
        names[g] = "%s_%d" % (names[g], numbered[names[g]])
print("GROUPS", G, sorted(names.values()))

# ---------- 3. cabellos: un hueso por mecha, de su raiz (extremo interno) a su punta ----------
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
LIPS = {'meseta': 0.0, 'converger': 0, 'limpiar': 1, 'linea_z': 0.22, 'ancho': 0.012, 'ancho_lados': 0.045, 'centro_ancho': 0.11, **MOUTH_CFG.get('labios', {})}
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
    a = sstep(min(1.0, abs(co.x) / LIPS['centro_ancho']))        # 0 at the centre, 1 at the side bones; smooth (a linear blend kinks the rim into a V at the centre)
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

# ---------- 4d. simetria de los pesos ----------
# Los campos suavizados y la convergencia dejaban la mitad derecha del interior de la boca distinta de la izquierda (un vertice a
# (0.067, -0.10, 0.21) se movia 0.02 distinto de su espejo y dejaba un punto oscuro). Cada vertice promedia sus pesos con los de su espejo en X
# (con los huesos L/R cambiados de lado) y se vuelve a cortar a 4 huesos.
def _mirror_bone(b):
    if len(b) > 2 and b[-1] in 'LR' and (b[-2] == '_' or b[-3:-1] in ('_U', '_D')):
        return b[:-1] + ('R' if b[-1] == 'L' else 'L')
    return b


def symmetrize_weights(tol=0.004):
    kd_m = KDTree(NV)
    for i, co in enumerate(ref_co):
        kd_m.insert(co, i)
    kd_m.balance()
    out, n = list(FINAL), 0
    for i, co in enumerate(ref_co):
        if abs(co.x) < 1e-4:
            continue
        _c, j, d = kd_m.find(Vector((-co.x, co.y, co.z)))
        if d > tol:
            continue
        mir = {_mirror_bone(b): v for b, v in FINAL[j].items()}
        keys_ = set(FINAL[i]) | set(mir)
        out[i] = cap_influences({b: 0.5 * FINAL[i].get(b, 0.0) + 0.5 * mir.get(b, 0.0) for b in keys_})
        n += 1
    FINAL[:] = out
    print("SYMMETRY weights averaged for", n, "of", NV, "vertices")


# ---------- 4c2. suavizado de pesos de la piel de abajo ----------
# Con la boca muy abierta (todos los modificadores al maximo) la piel junto al labio inferior y hacia las comisuras se comprimia en
# surcos: los pesos de la mandibula y de las comisuras cambian demasiado rapido por alli. Aqui se suavizan (Laplaciano sobre la malla,
# como "smooth weights" de Blender) en toda la cara de abajo, menos en la abertura y su borde, que conservan sus pesos.
def smooth_skin_weights(passes=160, alpha=0.7):
    cur = {wid: dict(FINAL[i]) for wid, i in _rep.items()}
    mask = {}
    for wid, i in _rep.items():
        co = ref_co[i]
        low = ((1.0 - sstep((abs(co.x) - 0.30) / 0.06)) * (1.0 - sstep((co.z - 0.33) / 0.05)) * (1.0 - sstep((co.y - 0.10) / 0.10)))
        outer = 1.0 - sstep((co.y + 0.246) / 0.008)              # 1 en la piel de fuera (y < -0.246), 0 en el borde y el interior de la boca
        band = sstep((math.hypot(co.x / 0.17, (co.z - 0.2125) / 0.03) - 1.0) / 0.3)   # 0 en la franja de la linea de la boca hasta las comisuras
        mask[wid] = low * outer * band
    for _p in range(passes):
        new = {}
        for wid, cw in cur.items():
            m_ = mask[wid]
            nbs = _nb[wid]
            if m_ <= 0.0 or not nbs:
                continue
            acc = {}
            for o in nbs:
                for b, v in cur[o].items():
                    acc[b] = acc.get(b, 0.0) + v / len(nbs)
            a_ = alpha * m_
            new[wid] = cap_influences({b: (1.0 - a_) * cw.get(b, 0.0) + a_ * acc.get(b, 0.0) for b in set(cw) | set(acc)})
        cur.update(new)
    for i in range(NV):
        FINAL[i] = cur[_wv[i]]
    print("SMOOTH skin weights: passes", passes)


smooth_skin_weights()
symmetrize_weights()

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

# ---------- 6. una pieza por isla (sus propias caras) ----------
# La cavidad de la boca viene dentro de la malla de la cara: sus caras (piso, techo y fondo) se marcan por posicion.
CAVITY = {'cz': 0.2125, 'rx': 0.09, 'rz': 0.052, 'y0': -0.236, 'y1': -0.03}   # elipse de la abertura (x, z) y fondo en y


def is_cavity_face(c):
    dx, dz = c.x / CAVITY['rx'], (c.z - CAVITY['cz']) / CAVITY['rz']
    return dx * dx + dz * dz <= 1.0 and CAVITY['y0'] < c.y < CAVITY['y1']


FACE_PARENTS = {}
objs = {}
rigid_objs = []
RIGID = {'boca_interior': 'mouth'}
for g in range(G):
    nm = names[g]
    keep = {i for i in range(NF) if face_group[i] == g}
    obj = src.copy(); obj.data = me.copy(); obj.name = nm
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
    obj.data.name = nm + "_mesh"

    def mat_of(fi):
        if nm.startswith('cabello'): return 'cabello'
        if nm.startswith('bigote'): return 'bigote'
        if nm.startswith('cejas'): return 'cejas'
        if nm.startswith('ojo'): return 'ojo'
        if nm == 'cabeza_3' and is_cavity_face(me.polygons[fi].center): return 'cavidad'
        return 'piel'
    slots, idx_of = [], {}
    for fi in origf:
        mname = mat_of(fi)
        if mname not in idx_of:
            idx_of[mname] = len(slots); slots.append(MATS[mname])
    obj.data.materials.clear()
    for mat in slots: obj.data.materials.append(mat)
    for k, p in enumerate(obj.data.polygons):
        p.material_index = idx_of[mat_of(origf[k])]
        p.use_smooth = True
    print("MAT", nm, dict(Counter(obj.data.materials[p.material_index].name for p in obj.data.polygons)))
    if nm.startswith('ojo'):
        rigid_objs.append((nm, obj)); RIGID[nm] = 'eye_' + nm[-1]
    else:
        objs[nm] = ('skin', obj, origv)
bpy.data.objects.remove(src, do_unlink=True)
bpy.data.meshes.remove(me)

# ---------- 7. piezas rigidas: la lengua (los ojos ya son piezas de la malla) ----------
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


# la lengua: larga y plana sobre el piso de la boca, raiz atras y punta hacia los labios; hija de la mandibula
interior = ellipsoid('boca_interior', (0.0, -0.165, 0.184), (0.062, 0.07, 0.022), MATS['lengua'])
rigid_objs.append(('boca_interior', interior))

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
    # the mustache lobes hang from the head (under the nose): on lip_U they dropped 0.067 with the closed-lips pose and came off the nose
    ('mus_L', (-0.05, -0.30, 0.31), (-0.30, -0.27, 0.30), 'head'),
    ('mus_R', (0.05, -0.30, 0.31), (0.30, -0.27, 0.30), 'head'),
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
        # tres huesos por ceja (interior, medio, exterior) con mezcla lineal en x: la pieza se curva con la frente sin partirse
        side = name[-1]
        gs = [obj.vertex_groups.new(name=n) for n in ('brow_%s_in' % side, 'brow_%s' % side, 'brow_%s_out' % side)]
        xs = [abs(v.co.x) for v in obj.data.vertices]
        lo, hi = min(xs), max(xs)
        cs, spn = [lo, (lo + hi) / 2.0, hi], (hi - lo) / 2.0
        for v, a_ in zip(obj.data.vertices, xs):
            w = [max(0.0, 1.0 - abs(a_ - c) / spn) for c in cs]
            t_ = sum(w) or 1.0
            for g_, wi in zip(gs, w):
                if wi / t_ > 1e-4:
                    g_.add([v.index], wi / t_, 'REPLACE')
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


EYE_CLOSED = 0.1     # escala Y de un ojo cerrado. Los ojos solo tienen tres estados: abierto (1), cerrado (0.1) y muy abierto (> 1)


def constant_scale(bone, from_frame=0):
    """La escala de los ojos salta de un valor a otro (sin tramos intermedios): nunca quedan entreabiertos."""
    act = arm.animation_data.action
    for fc in act.fcurves:
        if fc.data_path == 'pose.bones["%s"].scale' % bone:
            for kp in fc.keyframe_points:
                if kp.co[0] >= from_frame:
                    kp.interpolation = 'CONSTANT'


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
        # parpadeo: los ojos pasan de golpe de abiertos a cerrados y de vuelta (interpolacion CONSTANT), nunca a medias
        # el guino cierra un ojo un momento (frames 12 a 22) y lo vuelve a abrir: ningun ojo se queda cerrado
        pop = ch.get('pop')
        steps = ((0, 1.0), (12, EYE_CLOSED), (22, 1.0), (dur, 1.0)) if ch.get('wink') else ((0, 1.0), (dur - 9, EYE_CLOSED), (dur - 5, 1.0), (dur, 1.0))
        for f, k in steps:
            K(e, f, scl=(sx, sy * k, sz))
        if pop:   # ojos grandes un instante (sorpresa, miedo) y de vuelta a su tamano en pocos cuadros: nunca quedan agrandados
            for f, k in ((2, pop), (10, 1.0)):
                K(e, f, scl=(sx * k, sy * k, sz * k))
        constant_scale(e, 10 if pop else 0)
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
    for f, s in [(0, ONE), (39, (1, EYE_CLOSED, 1)), (43, ONE), (48, ONE)]:
        K(e, f, scl=s)
    constant_scale(e)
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
# ---------- cejas: se deslizan por la frente y se acomodan a su curvatura ----------
# Cada ceja es una pieza con tres huesos (interior, medio, exterior) y pesos suaves en x (se mezclan de forma lineal: sin escalones). Baja 'down'
# metros desde su sitio de reposo (arriba de la frente) con una inclinacion 'tilt' comun (giro rigido de toda la pieza sobre su centro). Como la frente
# se curva hacia atras a los lados, un movimiento totalmente rigido dejaba el extremo exterior flotando. Por eso cada hueso busca ademas su propio
# avance (Y), altura (Z) y cabeceo (X) midiendo la distancia de SUS vertices a la piel de la cabeza (en la direccion de la normal) y minimizando que se
# hundan o floten respecto a la distancia que tenian en reposo. Los tres huesos reciben la misma transformacion comun, asi que la pieza no se parte en V
# ni cambia de tamano: solo se curva con la frente.
from mathutils import Matrix
BROW_Z0 = 0.82
_face_pts = [v.co.copy() for v in objs['cabeza_3'][1].data.vertices if v.co.z > 0.40 and v.co.y < 0.2]
_face_nrm = [v.normal.copy() for v in objs['cabeza_3'][1].data.vertices if v.co.z > 0.40 and v.co.y < 0.2]
_face_kd = KDTree(len(_face_pts))
for _i, _p in enumerate(_face_pts):
    _face_kd.insert(_p, _i)
_face_kd.balance()


from mathutils.bvhtree import BVHTree
_bm_face = bmesh.new()
_bm_face.from_mesh(objs['cabeza_3'][1].data)
_face_bvh = BVHTree.FromBMesh(_bm_face)


def _gaps(points):
    # distancia con signo a la superficie real de la cabeza (punto mas cercano sobre las caras, no sobre los vertices, que estan separados)
    out = []
    for p in points:
        loc, nrm, _i, _d = _face_bvh.find_nearest(p)
        out.append((p - loc).dot(nrm))
    return out


def brow_weights(obj):
    """(peso por vertice y hueso) en x: tres hueso a lo ancho de la ceja, mezcla lineal."""
    xs = [abs(v.co.x) for v in obj.data.vertices]
    lo, hi = min(xs), max(xs)
    cs = [lo, (lo + hi) / 2.0, hi]            # interior, medio, exterior
    sp = (hi - lo) / 2.0
    out = []
    for a in xs:
        w = [max(0.0, 1.0 - abs(a - c) / sp) for c in cs]
        t = sum(w) or 1.0
        out.append([x / t for x in w])
    return out


def brow_pose(side, down, tilt=0.0):
    """Poses de los tres huesos de la ceja 'side' (L o R). down: m hacia abajo; tilt: rad, positivo = el extremo interior sube."""
    obj = objs['cejas_' + side][1]
    verts = [v.co.copy() for v in obj.data.vertices]
    W = brow_weights(obj)
    cen = sum(verts, Vector()) / len(verts)
    sgn = 1.0 if side == 'R' else -1.0
    roll = sgn * tilt
    piv = Matrix.Translation(cen)
    G = Matrix.Translation((0, 0, -down)) @ (piv @ Matrix.Rotation(roll, 4, 'Y') @ piv.inverted())     # movimiento comun
    names_ = ('brow_%s_in' % side, 'brow_%s' % side, 'brow_%s_out' % side)
    res, mats, pks = {}, {}, {}
    for k, bone in enumerate(names_):
        idx = [i for i in range(len(verts)) if W[i][k] > 0.25][::5]
        pts0 = [verts[i] for i in idx]
        g0 = sorted(_gaps(pts0))
        mean0 = sum(g0) / len(g0)
        p90_0 = g0[int(len(g0) * 0.9)]
        low0 = sum(g0[:max(1, len(g0) // 6)]) / max(1, len(g0) // 6)     # distancia del contacto (el sexto mas cercano a la piel)
        c = sum(pts0, Vector()) / len(pts0)
        pk = Matrix.Translation(G @ c)
        best, best_cost = (0.0, 0.0, 0.0), 1e9
        base = [G @ p for p in pts0]
        for th in [i * 0.05 for i in range(-10, 25)]:
            R = pk @ Matrix.Rotation(th, 4, 'X') @ pk.inverted()
            for dz in (0.0,):
                for dy in [-i * 0.005 for i in range(0, 61)]:
                    M = Matrix.Translation((0, dy, dz)) @ R
                    g = _gaps([M @ p for p in base])
                    pen = sum(max(0.0, -0.002 - x) ** 2 for x in g) / len(g)
                    gs_ = sorted(g)
                    low = sum(gs_[:max(1, len(gs_) // 6)]) / max(1, len(gs_) // 6)
                    # apoyada como en reposo: la misma distancia de contacto y la misma distancia media (si no, la ceja se despega de perfil)
                    cost = 400.0 * pen + (sum(g) / len(g) - mean0) ** 2 + 4.0 * (low - low0) ** 2 + 4.0 * (gs_[int(len(gs_) * 0.9)] - p90_0) ** 2 + 0.0005 * abs(th) + 0.02 * dz * dz
                    if cost < best_cost:
                        best_cost, best = cost, (dy, th, dz)
        dy, th, dz = best
        R = pk @ Matrix.Rotation(th, 4, 'X') @ pk.inverted()
        mats[bone] = Matrix.Translation((0, dy, dz)) @ R @ G
        pks[bone] = pk
        print("BROW", bone, "down %.2f tilt %+.2f -> avance %+.3f alto %+.3f cabeceo %+.2f (coste %.5f)" % (down, tilt, dy, dz, th, best_cost))
    # correccion global: se mide la malla de la ceja ya deformada por los tres huesos (con la mezcla de pesos) y se ajusta un avance comun para que
    # su distancia de contacto y su distancia media a la piel sean las de reposo
    full = list(range(0, len(verts), 4))
    g_rest = sorted(_gaps([verts[i] for i in full]))
    nlow = max(1, len(g_rest) // 12)
    low_r, mean_r = sum(g_rest[:nlow]) / nlow, sum(g_rest) / len(g_rest)
    p90_r = g_rest[int(len(g_rest) * 0.9)]
    dg = bpy.context.evaluated_depsgraph_get()

    def posed_gaps(dy2):
        reset_pose()
        for b_, M_ in mats.items():
            pb_ = arm.pose.bones[b_]
            pb_.rotation_mode = 'XYZ'
            pb_.matrix = Matrix.Translation((0, dy2, 0)) @ M_ @ arm.data.bones[b_].matrix_local
        bpy.context.view_layer.update()
        ev = obj.evaluated_get(dg)
        me_e = ev.to_mesh()
        pts = [me_e.vertices[i].co.copy() for i in full]
        ev.to_mesh_clear()
        return sorted(_gaps(pts))

    best2, cost2 = 0.0, 1e9
    for dy2 in [i * 0.004 for i in range(-14, 15)]:
        g = posed_gaps(dy2)
        low, mean = sum(g[:nlow]) / nlow, sum(g) / len(g)
        pen = sum(max(0.0, -0.002 - x) ** 2 for x in g) / len(g)
        c = 400.0 * pen + 4.0 * (low - low_r) ** 2 + (mean - mean_r) ** 2 + 4.0 * (g[int(len(g) * 0.9)] - p90_r) ** 2
        if c < cost2:
            cost2, best2 = c, dy2
    # refinamiento sobre la malla ya deformada: cada tercio (interior, medio, exterior) debe quedar apoyado en la piel como en reposo (el extremo
    # exterior se despegaba cuando la ceja gira mucho). Busqueda por coordenadas sobre avance y cabeceo de cada hueso.
    xs_f = [abs(verts[i].x) for i in full]
    _s = sorted(xs_f)
    t1, t2 = _s[len(_s) // 3], _s[2 * len(_s) // 3]
    groups = [[j for j, x in enumerate(xs_f) if x <= t1], [j for j, x in enumerate(xs_f) if t1 < x < t2], [j for j, x in enumerate(xs_f) if x >= t2]]

    def third_stats(gl):
        st = []
        for gr in groups:
            s_ = sorted(gl[j] for j in gr)
            st.append((sum(s_[:max(1, len(s_) // 6)]) / max(1, len(s_) // 6), s_[len(s_) // 2]))
        return st
    rest_st = third_stats(_gaps([verts[i] for i in full]))

    def posed_raw(mm, dy2):
        reset_pose()
        for b_, M_ in mm.items():
            pb_ = arm.pose.bones[b_]
            pb_.rotation_mode = 'XYZ'
            pb_.matrix = Matrix.Translation((0, dy2, 0)) @ M_ @ arm.data.bones[b_].matrix_local
        bpy.context.view_layer.update()
        ev = obj.evaluated_get(dg)
        me_e = ev.to_mesh()
        pts = [me_e.vertices[i].co.copy() for i in full]
        ev.to_mesh_clear()
        return _gaps(pts)

    def cost3(mm):
        gl = posed_raw(mm, best2)
        pen = sum(max(0.0, -0.002 - x) ** 2 for x in gl) / len(gl)
        st = third_stats(gl)
        return 400.0 * pen + sum(4.0 * (s[0] - r[0]) ** 2 + (s[1] - r[1]) ** 2 for s, r in zip(st, rest_st))

    cur = cost3(mats)
    def _delta(bone, kind, v):
        pk_ = pks[bone]
        if kind == 'x':
            return pk_ @ Matrix.Rotation(v, 4, 'X') @ pk_.inverted()
        if kind == 'y':
            return pk_ @ Matrix.Rotation(v, 4, 'Y') @ pk_.inverted()
        return Matrix.Translation((0, v, 0) if kind == 'ty' else (0, 0, v))

    steps = {'x': (-0.2, -0.07, 0.07, 0.2), 'y': (-0.15, -0.05, 0.05, 0.15), 'ty': (-0.03, -0.01, 0.01, 0.03), 'tz': (-0.03, -0.01, 0.01, 0.03)}
    for _it in range(4):
        for bone in names_:
            for kind, vals in steps.items():
                best_m, best_c = mats[bone], cur
                for v in vals:
                    cand = dict(mats)
                    cand[bone] = _delta(bone, kind, v) @ mats[bone]
                    cc = cost3(cand)
                    if cc < best_c:
                        best_m, best_c = cand[bone], cc
                mats[bone], cur = best_m, best_c
    print('BROWREF', side, 'coste tercios %.6f' % cur)

    g = posed_gaps(best2)
    # inclinacion real de la malla deformada (rad, positivo = el extremo interior queda mas arriba que el exterior), medida entre tercios interior/exterior
    def _ang(pts):
        xs_ = sorted(abs(p.x) for p in pts)
        a_, b_x = xs_[len(xs_) // 3], xs_[2 * len(xs_) // 3]
        inn = [p for p in pts if abs(p.x) <= a_]
        out = [p for p in pts if abs(p.x) >= b_x]
        ci, co = sum(inn, Vector()) / len(inn), sum(out, Vector()) / len(out)
        return math.atan2(ci.z - co.z, abs(ci.x - co.x))
    _ev = obj.evaluated_get(dg)
    _me = _ev.to_mesh()
    print("BROWANG", side, "down %.2f tilt %+.2f -> reposo %+.2f deformada %+.2f" % (down, tilt, _ang([v.co.copy() for v in obj.data.vertices]), _ang([v.co.copy() for v in _me.vertices])))
    def _thirds(pts):
        xs_ = sorted(abs(p.x) for p in pts)
        c1, c2 = xs_[len(xs_) // 3], xs_[2 * len(xs_) // 3]
        out_ = []
        for sel in (lambda x: x <= c1, lambda x: c1 < x < c2, lambda x: x >= c2):
            gg = sorted(_gaps([p for p in pts if sel(abs(p.x))]))
            out_.append('min %+.3f med %+.3f' % (gg[0], gg[len(gg) // 2]))
        return ' | '.join(out_)
    print('BROWTHIRDS', side, 'reposo', _thirds([v.co.copy() for v in obj.data.vertices]), '|| pose', _thirds([v.co.copy() for v in _me.vertices]))
    _ev.to_mesh_clear()
    for b_ in mats:
        pb_ = arm.pose.bones[b_]
        res[b_] = {'loc': tuple(pb_.location), 'rot': tuple(pb_.rotation_euler)}
    print("BROWP90", side, "%+.3f reposo %+.3f max %+.3f" % (g[int(len(g) * 0.9)], p90_r, g[-1]))
    print("BROW", side, "ajuste global %+.3f -> contacto %+.3f (reposo %+.3f) media %+.3f (reposo %+.3f)" % (best2, sum(g[:nlow]) / nlow, low_r, sum(g) / len(g), mean_r))
    reset_pose()
    return res


def brows(L, R=None):
    """L, R = (down, tilt) de cada ceja."""
    R = R or L
    return {**brow_pose('L', *L), **brow_pose('R', *R)}


def brow_rigid(side, down, tilt=0.0, fwd=0.0, pitch=0.0, back_out=0.0, pitch_out=0.0):
    """La ceja entera gira como un bloque: los tres huesos reciben la misma transformacion, asi la malla no cambia de forma
    (no se remodela ni se ajusta a la frente) y L y R son espejo exacto. tilt > 0: el extremo interior sube, como en brow_pose.
    down y fwd: metros hacia abajo y hacia el frente (-Y), para colocarla sobre la frente justo arriba de los ojos.
    pitch: rad de giro sobre X (de perfil), para que la ceja siga la curvatura de la frente y no flote.
    back_out, pitch_out: el hueso exterior (out) se mueve hacia atras (+Y) y se cabecea sobre el centro de su tercio exterior, para que pegue en la frente."""
    obj = objs['cejas_' + side][1]
    verts = [v.co.copy() for v in obj.data.vertices]
    cen = sum(verts, Vector()) / len(verts)
    sgn = 1.0 if side == 'R' else -1.0
    piv = Matrix.Translation(cen)
    M = Matrix.Translation((0, -fwd, -down)) @ (piv @ Matrix.Rotation(pitch, 4, 'X') @ piv.inverted()) @ (piv @ Matrix.Rotation(sgn * tilt, 4, 'Y') @ piv.inverted())
    # doblez del tercio exterior: el hueso out recibe ademas E (atras y cabeceo), con el centro de los vertices que pesan sobre out (brow_weights)
    outer = [v.co for v, w in zip(obj.data.vertices, brow_weights(obj)) if w[2] > 0.5]
    pivo = Matrix.Translation(sum(outer, Vector()) / len(outer))
    E = Matrix.Translation((0, back_out, 0)) @ (pivo @ Matrix.Rotation(pitch_out, 4, 'X') @ pivo.inverted())
    res = {}
    for bone in ('brow_%s_in' % side, 'brow_%s' % side, 'brow_%s_out' % side):
        pb_ = arm.pose.bones[bone]
        pb_.rotation_mode = 'XYZ'
        pb_.matrix = (E @ M if bone.endswith('_out') else M) @ arm.data.bones[bone].matrix_local
        bpy.context.view_layer.update()
        res[bone] = {'loc': tuple(pb_.location), 'rot': tuple(pb_.rotation_euler)}
    reset_pose()
    return res


def brows_rigid(L, R=None):
    """L, R = (down, tilt) de cada ceja, cada una girada como bloque rigido."""
    R = R or L
    return {**brow_rigid('L', *L), **brow_rigid('R', *R)}


EXPRESSIONS = {
    # reference: closed happy eyes, big open smile, brows a little raised
    'feliz': {
        'corner_L': {'loc': (0, 0.08, 0), 'scl': (1.6, 1, 1)}, 'corner_R': {'loc': (0, 0.08, 0), 'scl': (1.6, 1, 1)},
        'brow_L': {'loc': (0, 0.02, 0)}, 'brow_R': {'loc': (0, 0.02, 0)},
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
        'eye_L': {'wink': True},
        'corner_R': {'loc': (0, 0.025, 0)}, 'brow_L': {'loc': (0, -0.02, 0)},
        'mouth': {'scl': (1, 1.5, 1)}, 'jaw': {'rot': (0.15, 0, 0)},
        'head': {'rot': (0, 0.06, 0)},
    },
}
# cejas (down: interior, medio, exterior) segun la referencia, y ojos: solo parpadean; sorpresa y miedo los agrandan un instante
BROW_SPEC = {   # (down m, tilt rad) por ceja; tilt > 0: el extremo interior sube. Las cejas son los mechones grandes: en la referencia casi
    # todos se quedan arriba (feliz, sorpresa, miedo, asco, pensativo, guino) y solo triste y enojado los bajan sobre los ojos
    'feliz': ((0.02, 0.0), None),
    'triste': ((0.11, 0.15), None),
    # enojado: ceja girada como bloque rigido (RIGID_BROWS), simetrica L/R. Baja 0.08, se adelanta 0.14 y se cabecea -10 grados (pitch) para seguir la frente
    # encima de los ojos. Su hueso exterior se dobla 0.12 hacia atras y se cabecea 30 grados (back_out, pitch_out) para pegar el tercio exterior en la frente:
    # la punta interior queda a ~0.007 del ojo y la distancia mediana a la piel en cada tercio queda cerca de la del reposo. Pendiente -0.071 (referencia ~-0.066). tilt < 0 baja el extremo interior
    'enojado': ((0.08, -1.3, 0.14, -0.1745, 0.12, 0.5236), None),
    'sorpresa': ((-0.01, 0.0), None),
    'miedo': ((0.02, 0.05), None),
    'asco': ((0.05, -0.85), None),
    'pensativo': ((0.04, 0.0), (0.0, 0.10)),
    'guino': ((0.04, 0.0), (0.0, 0.05)),
}
EYE_POP = {'sorpresa': 1.3, 'miedo': 1.22}
# enojado: ceja girada como bloque rigido (sin remodelar ni ajustar a la frente, simetrica); el resto usa la pose ajustada
RIGID_BROWS = {'enojado'}
for _nm, (_L, _R) in BROW_SPEC.items():
    _pose = brows_rigid(_L, _R) if _nm in RIGID_BROWS else brows(_L, _R)
    EXPRESSIONS[_nm] = {**{k: v for k, v in EXPRESSIONS[_nm].items() if not k.startswith('brow_')}, **_pose}
for _nm, _pop in EYE_POP.items():
    for _e in ('eye_L', 'eye_R'):
        EXPRESSIONS[_nm][_e] = {'pop': _pop}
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
                    if cfg.get('solo_borde') and g not in rim:
                        continue                      # solo el borde del labio se suaviza: la piel conserva su forma (sin hoyos)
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


# ---------- 11. mapeo UV limpio ----------
# Smart project por pieza (islas con angulo limite 66 grados y margen), empaquetado por Blender. Todas las piezas de piel y pelo llevan
# UV: se pueden pintar texturas encima. El diseno de la cara se exporta a renders/nuevo/uv_cara.svg.
def unwrap(obj, angle=66.0, margin=0.015):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin, correct_aspect=True)
    bpy.ops.object.mode_set(mode='OBJECT')


for _nm, _entry in objs.items():
    unwrap(_entry[1], margin=0.008 if _nm == 'cabeza_3' else 0.02)
for _nm in HAIR_BONES:
    unwrap(bpy.data.objects[_nm])
for _nm, _o in rigid_objs:
    if _nm.startswith('ojo'):
        unwrap(_o)
def export_uv_svg(obj, path, size=2048):
    """Diseno de UV como SVG (el exportador de Blender necesita GPU y no funciona en segundo plano): aristas de cada cara, material en color."""
    me_ = obj.data
    uv = me_.uv_layers.active.data
    cols = {'piel': '#f0b48a', 'cavidad': '#d6616c'}
    out = ['<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 1 1">' % (size, size),
           '<rect width="1" height="1" fill="#1b1814"/>']
    for p in me_.polygons:
        pts = " ".join("%.5f,%.5f" % (uv[li].uv.x, 1.0 - uv[li].uv.y) for li in p.loop_indices)
        c = cols.get(me_.materials[p.material_index].name, '#aaaaaa')
        out.append('<polygon points="%s" fill="%s" fill-opacity="0.35" stroke="#111" stroke-width="0.0004"/>' % (pts, c))
    out.append('</svg>')
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write("\n".join(out))


export_uv_svg(objs['cabeza_3'][1], os.path.join(RENDERS, "uv_cara.svg"))
print("UV layout", os.path.join(RENDERS, "uv_cara.svg"))

# ---------- 11b. interior de la boca: color por vertice ----------
# Antes el borde entre la piel y la cavidad era un limite de materiales por cara (dientes de sierra). Ahora la cara es una sola pieza con
# material 'piel' y el interior de la boca es un color por vertice (COLOR_0): un campo suave de la posicion, asi la linea del labio es
# un contorno liso, no una cadena de triangulos. El color multiplica el color base de la piel, por eso es el cociente cavidad / piel
# (en lineal) y el fondo de la boca se oscurece con la profundidad. Las demas piezas de piel llevan blanco.
def _srgb_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _hex_lin(h):
    return tuple(_srgb_lin(((h >> s) & 255) / 255.0) for s in (16, 8, 0))


SKIN_LIN, CAV_LIN = _hex_lin(0xf0b48a), _hex_lin(0xc85d66)       # los colores de la aplicacion (index.html, simi-lite.js)
CAV_TINT = tuple(min(1.0, c / s) for c, s in zip(CAV_LIN, SKIN_LIN))
MOUTH_COLOR = {'cz': 0.2125, 'rx': 0.078, 'rz': 0.052, 'r_fade': 0.10, 'y0': -0.241, 'y_fade': 0.006,
               'depth0': -0.20, 'depth_w': 0.14, 'depth_dark': 0.55, **MOUTH_CFG.get('color_boca', {})}


def mouth_color(co):
    mc = MOUTH_COLOR
    r = math.hypot(co.x / mc['rx'], (co.z - mc['cz']) / mc['rz'])
    c = (1.0 - sstep((r - 1.0) / mc['r_fade'])) * sstep((co.y - mc['y0']) / mc['y_fade'])
    if c <= 0.0:
        return (1.0, 1.0, 1.0, 1.0)
    shade = 1.0 - mc['depth_dark'] * sstep((co.y - mc['depth0']) / mc['depth_w'])
    return tuple((1.0 - c) + c * t * shade for t in CAV_TINT) + (1.0,)


# Interior de la boca como MATERIAL: las caras de la cavidad llevan el material 'cavidad' (color solido) hasta el ultimo aro de la boca y ni una
# cara mas. La cavidad es una cupula dentro de la cabeza: se toma por inundacion desde un punto del fondo, atravesando caras vecinas, y se
# detiene en el labio, que son las caras que miran hacia el frente (normal y < NY) por delante de y = YF, y en el limite |x| < XL. Despues se
# limpian las espigas (caras con menos de 2 vecinas dentro) y se rellenan los huecos. Los colores por vertice quedan en blanco.
MOUTH_FLOOD = {'seed': (0.0, -0.1, 0.2), 'NY': -0.5, 'YF': -0.19, 'XL': 0.115, 'z0': 0.10, 'z1': 0.30, 'y1': -0.03,
               'aros_menos': 2, **MOUTH_CFG.get('aro_boca', {})}


def mouth_cavity_faces(me_):
    """Indices of the faces of the mouth cavity (see above). Vertices are welded by position, so a UV seam does not cut the flood."""
    f_ = MOUTH_FLOOD
    ef = {}
    for p in me_.polygons:
        ks = [tuple(round(c, 5) + 0.0 for c in me_.vertices[v].co) for v in p.vertices]
        for i in range(len(ks)):
            a_, b_ = ks[i], ks[(i + 1) % len(ks)]
            ef.setdefault((min(a_, b_), max(a_, b_)), []).append(p.index)
    adj = {p.index: set() for p in me_.polygons}
    for fs in ef.values():
        for a_ in fs:
            adj[a_].update(b_ for b_ in fs if b_ != a_)

    def ok(p):
        c = p.center
        if abs(c.x) > f_['XL'] or not (f_['z0'] < c.z < f_['z1']) or c.y > f_['y1']:
            return False
        return not (p.normal.y < f_['NY'] and c.y < f_['YF'])
    seed = min(me_.polygons, key=lambda p: (p.center - Vector(f_['seed'])).length)
    seen, stack = {seed.index}, [seed.index]
    while stack:
        cur = stack.pop()
        for n in adj[cur]:
            if n not in seen and ok(me_.polygons[n]):
                seen.add(n); stack.append(n)
    for _ in range(3):                                    # spikes out
        seen = {i for i in seen if len(adj[i] & seen) >= 2}
    for _ in range(2):                                    # holes in
        seen |= {i for i in adj if i not in seen and len(adj[i] & seen) >= 3 and ok(me_.polygons[i])}
    # the rim rings are the most stretched triangles: the cavity ends N rings inside the lip (a ring = the faces that touch a face outside)
    vf = {}
    for p in me_.polygons:
        for v in p.vertices:
            vf.setdefault(tuple(round(c, 5) + 0.0 for c in me_.vertices[v].co), set()).add(p.index)
    for _ in range(int(f_['aros_menos'])):
        edge = {i for i in seen if any(o not in seen for v in me_.polygons[i].vertices
                                       for o in vf[tuple(round(c, 5) + 0.0 for c in me_.vertices[v].co)])}
        seen -= edge
    return seen


for _nm, _entry in objs.items():
    _o = _entry[1]
    if _o.data.materials[0].name not in ('piel', 'cavidad'):
        continue
    _attr = _o.data.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='POINT')
    for _i, _v in enumerate(_o.data.vertices):
        _attr.data[_i].color = (1.0, 1.0, 1.0, 1.0)
    _o.data.color_attributes.active_color = _attr
_face = objs['cabeza_3'][1]
for _name in ('piel', 'cavidad'):
    if not any(m and m.name == _name for m in _face.data.materials):
        _face.data.materials.append(MATS[_name])
_slot = {m.name: i for i, m in enumerate(_face.data.materials) if m}
_cav_set = mouth_cavity_faces(_face.data)
for _p in _face.data.polygons:
    _p.material_index = _slot['cavidad'] if _p.index in _cav_set else _slot['piel']
print("MOUTH CAVITY faces", len(_cav_set), "of", len(_face.data.polygons))

# ---------- 12. export ----------
bpy.ops.object.select_all(action='DESELECT')
export_objs = ([entry[1] for entry in objs.values()] + [bpy.data.objects[h] for h in HAIR_BONES] + [o for n, o in rigid_objs])
for o in export_objs: o.select_set(True)
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', use_selection=True,
                          export_animations=True, export_animation_mode='ACTIONS', export_apply=False,
                          export_vertex_color='ACTIVE')
with open(os.path.join(os.path.dirname(OUT_GLB), "face_parents.json"), "w", encoding="utf-8") as fh:
    json.dump(FACE_PARENTS, fh)
with open(OUT_GLB, 'rb') as fh: data = fh.read()
jlen = struct.unpack('<I', data[12:16])[0]
j = json.loads(data[20:20 + jlen])
print("GLB animations", len(j.get('animations', [])), "skins", len(j.get('skins', [])),
      "meshes", len(j.get('meshes', [])), "materials", sorted(m.get('name') for m in j.get('materials', [])),
      "images", len(j.get('images', [])), "bytes", len(data))
bpy.ops.wm.save_as_mainfile(filepath=BLEND)
print("SAVED", BLEND)
if os.environ.get('SKIP_RENDER'):
    sys.exit(0)

# ---------- 13. renders con fondo transparente ----------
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
            ('sorpresa', 'sorpresa'), ('miedo', 'miedo'), ('asco', 'asco'), ('pensativo', 'pensativo'), ('guino', 'guino'),
            ('v_aa', 'v_aa'), ('v_oo', 'v_oo')]
for disk, action in CAPTURES:
    reset_pose()
    arm.animation_data.action = ACTIONS[action]
    scene.frame_set(0)
    scene.render.filepath = os.path.join(EXPR_DIR, disk + ".png")
    bpy.ops.render.render(write_still=True)
    print("CAPTURED", disk)
reset_pose()
arm.animation_data.action = ACTIONS['idle']
