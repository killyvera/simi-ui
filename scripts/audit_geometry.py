"""Read-only geometry audit of the head split.

Compares head_grupos.blend (16 mesh objects) against head_original.glb.
The original GLB is parsed directly in Python (no Blender), and Blender's own
glTF importer is also run on it so the reference can be compared both ways.
The .blend is opened but never saved; no source file is modified.

Run in Blender background mode:
  blender.exe -b --factory-startup --python C:/code/simiagente-3d/scripts/audit_geometry.py
"""
import bpy
import json
import math
import struct
from collections import Counter

from mathutils import Vector
from mathutils.kdtree import KDTree

ORIG_GLB = r"C:\code\simiagente-3d\source\head_original.glb"
SPLIT_BLEND = r"C:\code\simiagente-3d\source\head_grupos.blend"

EXPECTED_NAMES = sorted([
    "bigote_L", "bigote_R", "cabello_L_1", "cabello_L_2", "cabello_L_3",
    "cabello_R_1", "cabello_R_2", "cabello_R_3", "cabeza", "cejas_L",
    "cejas_R", "nariz", "ojo_L", "ojo_R", "oreja_L", "oreja_R",
])
EXPECTED_VERTS = 9545
EXPECTED_FACES = 11904

POS_TOL = 1e-6           # two positions closer than this are the same point
DEGEN_AREA = 1e-12       # faces with area at or below this are degenerate
SLIVER_ANGLE_DEG = 1.0   # triangle whose smallest angle is below this is a sliver
SPIKE_EDGE_RATIO = 20.0  # longest edge / median edge inside one object
THIN_BBOX_RATIO = 0.01   # smallest bbox extent / largest bbox extent


def log(*args):
    print("AUDIT|" + "|".join(str(a) for a in args), flush=True)


def gl2bl(p):
    # glTF is Y-up, Blender is Z-up. Same mapping the Blender glTF importer applies.
    return Vector((p[0], -p[2], p[1]))


def qkey(v):
    return (round(v[0] * 1e6), round(v[1] * 1e6), round(v[2] * 1e6))


COMP = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2),
        5125: ('I', 4), 5126: ('f', 4)}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def parse_glb(path):
    with open(path, 'rb') as fh:
        data = fh.read()
    magic, version, length = struct.unpack_from('<4sII', data, 0)
    if magic != b'glTF' or version != 2 or length != len(data):
        raise RuntimeError('not a valid GLB 2.0 file')
    off = 12
    clen, _ctype = struct.unpack_from('<II', data, off)
    off += 8
    gltf = json.loads(data[off:off + clen].decode('utf-8'))
    off += clen
    binchunk = None
    while off + 8 <= len(data):
        blen, btype = struct.unpack_from('<II', data, off)
        off += 8
        if btype == 0x004E4942:
            binchunk = data[off:off + blen]
        off += blen
    return gltf, binchunk


def read_accessor(gltf, binchunk, idx):
    acc = gltf['accessors'][idx]
    fmt_c, size = COMP[acc['componentType']]
    n = NCOMP[acc['type']]
    bv = gltf['bufferViews'][acc['bufferView']]
    base = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    stride = bv.get('byteStride', size * n)
    fmt = '<' + fmt_c * n
    return [struct.unpack_from(fmt, binchunk, base + i * stride)
            for i in range(acc['count'])]


def edge_stats(polys):
    """Return (unique edges, open edges, non-manifold edges) from index loops."""
    ec = Counter()
    for p in polys:
        n = len(p)
        for k in range(n):
            u, v = p[k], p[(k + 1) % n]
            if u == v:
                continue
            ec[(u, v) if u < v else (v, u)] += 1
    open_n = sum(1 for c in ec.values() if c == 1)
    nonman = sum(1 for c in ec.values() if c > 2)
    return len(ec), open_n, nonman


def unique_edge_lengths(wv, polys):
    seen = set()
    out = []
    for p in polys:
        n = len(p)
        for k in range(n):
            u, v = p[k], p[(k + 1) % n]
            if u == v:
                continue
            key = (u, v) if u < v else (v, u)
            if key in seen:
                continue
            seen.add(key)
            out.append((wv[u] - wv[v]).length)
    return out


def tri_area(a, b, c):
    return 0.5 * (b - a).cross(c - a).length


def poly_area(wv, p):
    s = 0.0
    for k in range(1, len(p) - 1):
        s += tri_area(wv[p[0]], wv[p[k]], wv[p[k + 1]])
    return s


def min_angle_deg(a, b, c):
    best = 180.0
    for p, q, r in ((a, b, c), (b, c, a), (c, a, b)):
        u = q - p
        w = r - p
        lu = u.length
        lw = w.length
        if lu == 0.0 or lw == 0.0:
            return 0.0
        cosv = max(-1.0, min(1.0, u.dot(w) / (lu * lw)))
        best = min(best, math.degrees(math.acos(cosv)))
    return best


def components(polys):
    verts = set(i for p in polys for i in p)
    parent = {i: i for i in verts}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for p in polys:
        r = find(p[0])
        for i in p[1:]:
            s = find(i)
            if s != r:
                parent[s] = r
    return len(set(find(i) for i in verts))


def build_kd(points):
    kd = KDTree(len(points))
    for i, v in enumerate(points):
        kd.insert(v, i)
    kd.balance()
    return kd


def max_nn_dist(kd, points):
    """For each point, distance to nearest point in kd. Returns (max, count over POS_TOL)."""
    worst = 0.0
    bad = 0
    for v in points:
        _co, _i, d = kd.find(v)
        if d > worst:
            worst = d
        if d > POS_TOL:
            bad += 1
    return worst, bad


def main():
    # ---- 1. Original GLB, parsed directly -------------------------------
    gltf, binc = parse_glb(ORIG_GLB)
    meshes = gltf.get('meshes', [])
    if len(meshes) != 1 or len(meshes[0]['primitives']) != 1:
        raise RuntimeError('expected one mesh with one primitive')
    prim = meshes[0]['primitives'][0]
    mode = prim.get('mode', 4)
    if mode != 4:
        raise RuntimeError('primitive mode %s is not TRIANGLES' % mode)
    node_tf = [(i, k) for i, nd in enumerate(gltf.get('nodes', []))
               for k in ('matrix', 'translation', 'rotation', 'scale') if k in nd]
    log('GLB', 'nodes', len(gltf.get('nodes', [])), 'node_transform_keys', node_tf)

    RAW_POS = [tuple(float(c) for c in p)
               for p in read_accessor(gltf, binc, prim['attributes']['POSITION'])]
    idx = [t[0] for t in read_accessor(gltf, binc, prim['indices'])]
    RAW_TRIS = [tuple(idx[i:i + 3]) for i in range(0, len(idx), 3)]
    RAW_W = [gl2bl(p) for p in RAW_POS]

    raw_pid = {}
    raw_pos_id = [raw_pid.setdefault(qkey(v), len(raw_pid)) for v in RAW_W]

    raw_used = set(i for t in RAW_TRIS for i in t)
    raw_ne_i, raw_open_i, raw_nm_i = edge_stats(RAW_TRIS)
    raw_ne_p, raw_open_p, raw_nm_p = edge_stats(
        [tuple(raw_pos_id[i] for i in t) for t in RAW_TRIS])
    raw_degen = 0
    raw_minang = []
    for t in RAW_TRIS:
        a, b, c = RAW_W[t[0]], RAW_W[t[1]], RAW_W[t[2]]
        if len(set(t)) < 3 or tri_area(a, b, c) <= DEGEN_AREA:
            raw_degen += 1
        raw_minang.append(min_angle_deg(a, b, c))
    raw_sliver = sum(1 for x in raw_minang if x < SLIVER_ANGLE_DEG)
    raw_dup_i = sum(n - 1 for n in Counter(tuple(sorted(t)) for t in RAW_TRIS).values() if n > 1)
    raw_dup_p = sum(n - 1 for n in Counter(
        tuple(sorted(raw_pos_id[i] for i in t)) for t in RAW_TRIS).values() if n > 1)
    raw_elen = sorted(unique_edge_lengths(RAW_W, RAW_TRIS))
    raw_med = raw_elen[len(raw_elen) // 2]
    raw_max = raw_elen[-1]
    raw_zero_len = sum(1 for L in raw_elen if L <= DEGEN_AREA)
    raw_ext = [max(v[k] for v in RAW_W) - min(v[k] for v in RAW_W) for k in range(3)]
    log('RAW', 'verts', len(RAW_POS), 'tris', len(RAW_TRIS),
        'unreferenced_verts', len(RAW_POS) - len(raw_used),
        'distinct_exact_pos', len(set(RAW_POS)), 'distinct_quant_pos', len(raw_pid),
        'edges_idx', raw_ne_i, 'open_idx', raw_open_i, 'nonmanifold_idx', raw_nm_i,
        'open_pos', raw_open_p, 'nonmanifold_pos', raw_nm_p,
        'degen', raw_degen, 'dup_idx', raw_dup_i, 'dup_pos', raw_dup_p,
        'sliver_lt_1deg', raw_sliver, 'min_angle', '%.4f' % min(raw_minang),
        'zero_len_edges', raw_zero_len,
        'elen_med', '%.6f' % raw_med, 'elen_max', '%.6f' % raw_max,
        'ratio', '%.2f' % (raw_max / raw_med if raw_med > 0 else float('inf')),
        'bbox_ext', ['%.4f' % e for e in raw_ext],
        'components', components(RAW_TRIS))

    kd_raw = build_kd(RAW_W)

    # ---- 2. Original GLB as Blender imports it (reference cross-check) --
    imp_w = []
    imp_open = None
    before = set(o.name for o in bpy.data.objects)
    try:
        bpy.ops.import_scene.gltf(filepath=ORIG_GLB)
        new_objs = [o for o in bpy.data.objects if o.name not in before]
        new_meshes = [o for o in new_objs if o.type == 'MESH']
        log('IMPORT', 'new_objects', len(new_objs), 'mesh_objects', len(new_meshes))
        imp_polys = []
        for o in new_meshes:
            M = o.matrix_world.copy()
            base = len(imp_w)
            imp_w.extend(M @ v.co for v in o.data.vertices)
            imp_polys.extend(tuple(base + i for i in p.vertices) for p in o.data.polygons)
        _ine, imp_open, imp_nm = edge_stats(imp_polys)
        log('IMPORT', 'verts', len(imp_w), 'faces', len(imp_polys),
            'open_edges', imp_open, 'nonmanifold', imp_nm)
        if imp_w:
            d1, b1 = max_nn_dist(kd_raw, imp_w)
            d2, b2 = max_nn_dist(build_kd(imp_w), RAW_W)
            log('IMPORT_VS_RAW', 'imported_to_raw_max', '%.3e' % d1, 'out_of_tol', b1,
                'raw_to_imported_max', '%.3e' % d2, 'uncovered', b2)
    except Exception as exc:  # the importer is a cross-check only
        imp_w = []
        log('IMPORT_FAILED', repr(exc))

    # ---- 3. Open the split .blend read-only (never saved) ---------------
    bpy.ops.wm.open_mainfile(filepath=SPLIT_BLEND, load_ui=False)

    mesh_objs = sorted((o for o in bpy.data.objects if o.type == 'MESH'), key=lambda o: o.name)
    non_mesh = [o.name for o in bpy.data.objects if o.type != 'MESH']
    names = [o.name for o in mesh_objs]
    log('SCENE', 'objects', len(bpy.data.objects), 'mesh_objects', len(mesh_objs),
        'non_mesh', non_mesh, 'mesh_datablocks', len(bpy.data.meshes))
    log('NAMES', 'match_expected', names == EXPECTED_NAMES,
        'missing', sorted(set(EXPECTED_NAMES) - set(names)),
        'extra', sorted(set(names) - set(EXPECTED_NAMES)))

    sums = Counter()
    per_obj_w = {}
    global_dup = Counter()
    hard_flags = []
    soft_flags = []
    raw_max_edge_global = raw_max

    for o in mesh_objs:
        me = o.data
        M = o.matrix_world.copy()
        wv = [M @ v.co for v in me.vertices]
        per_obj_w[o.name] = wv
        polys = [tuple(p.vertices) for p in me.polygons]
        nv, nf = len(wv), len(polys)
        tris = sum(len(p) - 2 for p in polys)
        used = set(i for p in polys for i in p)
        loose = nv - len(used)
        ne, open_n, nonman = edge_stats(polys)
        comps = components(polys) if polys else 0

        degen = 0
        rep = 0
        min_area = float('inf')
        minangs = []
        for p in polys:
            if len(set(p)) < len(p):
                rep += 1
            a = poly_area(wv, p)
            if a < min_area:
                min_area = a
            if a <= DEGEN_AREA:
                degen += 1
            if len(p) == 3:
                minangs.append(min_angle_deg(wv[p[0]], wv[p[1]], wv[p[2]]))
        dup_local = sum(n - 1 for n in Counter(tuple(sorted(p)) for p in polys).values() if n > 1)
        for p in polys:
            global_dup[tuple(sorted(qkey(wv[i]) for i in p))] += 1

        elen = sorted(unique_edge_lengths(wv, polys))
        med = elen[len(elen) // 2] if elen else 0.0
        mx = elen[-1] if elen else 0.0
        zero_len = sum(1 for L in elen if L <= DEGEN_AREA)
        ratio = mx / med if med > 0 else float('inf')

        if wv:
            xs = [v.x for v in wv]
            ys = [v.y for v in wv]
            zs = [v.z for v in wv]
            ext = [max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)]
            bbox_ratio = min(ext) / max(ext) if max(ext) > 0 else 0.0
        else:
            ext = [0.0, 0.0, 0.0]
            bbox_ratio = 0.0

        sliver = sum(1 for a in minangs if a < SLIVER_ANGLE_DEG)
        min_ang = min(minangs) if minangs else float('nan')
        dev_max, dev_bad = max_nn_dist(kd_raw, wv)

        sums['v'] += nv
        sums['f'] += nf
        sums['tri'] += tris
        sums['edges_mesh'] += len(me.edges)
        sums['open'] += open_n
        sums['nonman'] += nonman
        sums['loose'] += loose
        sums['degen'] += degen
        sums['rep'] += rep
        sums['dup_local'] += dup_local
        sums['sliver'] += sliver
        sums['zero_len'] += zero_len
        sums['comps'] += comps

        log('OBJ', o.name, 'v', nv, 'f', nf, 'tri', tris, 'edges', ne,
            'mesh_edges', len(me.edges), 'loose', loose, 'open', open_n,
            'nonman', nonman, 'comps', comps, 'degen', degen, 'rep', rep,
            'dup_local', dup_local, 'min_area', '%.3e' % min_area,
            'min_ang', '%.3f' % min_ang, 'sliver', sliver,
            'zero_len', zero_len, 'elen_med', '%.6f' % med, 'elen_max', '%.6f' % mx,
            'ratio', '%.2f' % ratio, 'bbox_ratio', '%.4f' % bbox_ratio,
            'ext', ['%.4f' % e for e in ext],
            'dev_max', '%.3e' % dev_max, 'dev_out_tol', dev_bad,
            'scale', [round(c, 4) for c in o.scale], 'loc', [round(c, 4) for c in o.location],
            'users', me.users, 'mods', len(o.modifiers))

        reasons = []
        if nv < 3 or nf == 0:
            reasons.append('tiny_or_no_faces(v=%d,f=%d)' % (nv, nf))
        if loose > 0:
            reasons.append('loose_verts=%d' % loose)
        if bbox_ratio < THIN_BBOX_RATIO and nf > 0:
            reasons.append('thin_bbox=%.4f' % bbox_ratio)
        if dev_bad > 0:
            reasons.append('positions_off_original=%d' % dev_bad)
        if reasons:
            hard_flags.append((o.name, reasons))
        soft = []
        if ratio >= SPIKE_EDGE_RATIO:
            soft.append('long_edge_ratio=%.1f(raw_max_edge=%.6f)' % (ratio, raw_max_edge_global))
        if sliver:
            soft.append('sliver_tris=%d' % sliver)
        if me.users > 1:
            soft.append('shared_mesh_data')
        if o.modifiers:
            soft.append('modifiers=%d' % len(o.modifiers))
        if soft:
            soft_flags.append((o.name, soft))

    split_w = [v for name in names for v in per_obj_w[name]]

    # ---- Check 1: counts -------------------------------------------------
    c1 = sums['v'] == EXPECTED_VERTS and sums['f'] == EXPECTED_FACES
    log('SUM', 'verts', sums['v'], 'expected', EXPECTED_VERTS,
        'faces_polygons', sums['f'], 'faces_triangles', sums['tri'],
        'expected', EXPECTED_FACES, 'mesh_edges', sums['edges_mesh'])
    log('CHECK1', 'PASS' if c1 else 'FAIL')

    # ---- Check 2: positions ----------------------------------------------
    split_max, split_bad = max_nn_dist(kd_raw, split_w)
    raw_cov_max, raw_uncov = max_nn_dist(build_kd(split_w), RAW_W)
    ms_raw = Counter(qkey(v) for v in RAW_W)
    ms_split = Counter(qkey(v) for v in split_w)
    ms_diff = sum(((ms_raw - ms_split) + (ms_split - ms_raw)).values())
    c2 = split_bad == 0 and split_max <= POS_TOL and raw_uncov == 0 and ms_diff == 0
    log('CHECK2_POS', 'split_to_raw_max', '%.3e' % split_max, 'split_out_of_tol', split_bad,
        'raw_to_split_max', '%.3e' % raw_cov_max, 'raw_uncovered', raw_uncov,
        'multiset_diff', ms_diff, 'tol', POS_TOL)
    log('CHECK2', 'PASS' if c2 else 'FAIL')

    # ---- Check 3: boundary edges -----------------------------------------
    c3 = sums['open'] == raw_open_i and (imp_open is None or sums['open'] == imp_open)
    log('CHECK3_OPEN', 'split_sum_open', sums['open'], 'raw_open_idx', raw_open_i,
        'raw_open_pos', raw_open_p, 'imported_open', imp_open,
        'split_nonmanifold_sum', sums['nonman'], 'raw_nonmanifold_idx', raw_nm_i)
    log('CHECK3', 'PASS' if c3 else 'FAIL')

    # ---- Check 4: degenerate and duplicate faces -------------------------
    dup_global = sum(n - 1 for n in global_dup.values() if n > 1)
    c4 = (sums['degen'] == 0 and sums['rep'] == 0 and sums['dup_local'] == 0
          and dup_global == 0 and sums['zero_len'] == 0)
    log('CHECK4_FACES', 'split_degen', sums['degen'], 'split_repeated_idx', sums['rep'],
        'split_dup_local', sums['dup_local'], 'split_dup_global_pos', dup_global,
        'split_zero_len_edges', sums['zero_len'],
        'raw_degen', raw_degen, 'raw_dup_idx', raw_dup_i, 'raw_dup_pos', raw_dup_p,
        'raw_zero_len_edges', raw_zero_len)
    log('CHECK4', 'PASS' if c4 else 'FAIL')

    # ---- Check 5: suspicious objects -------------------------------------
    c5_hard = len(hard_flags) == 0
    c5_sliver_new = sums['sliver'] <= raw_sliver
    c5 = c5_hard and c5_sliver_new
    log('CHECK5_HARD_FLAGS', len(hard_flags), hard_flags)
    log('CHECK5_SOFT_FLAGS', len(soft_flags), soft_flags)
    log('CHECK5_SLIVER', 'split_sliver_total', sums['sliver'], 'raw_sliver', raw_sliver)
    log('CHECK5', 'PASS' if c5 else 'FAIL')

    # ---- Context: connectivity ---------------------------------------------
    log('COMPONENTS_TOTAL', sums['comps'], 'raw_components', components(RAW_TRIS))

    all_pass = c1 and c2 and c3 and c4 and c5
    log('VERDICT', 'PASS' if all_pass else 'FAIL',
        'c1', c1, 'c2', c2, 'c3', c3, 'c4', c4, 'c5', c5)


main()
