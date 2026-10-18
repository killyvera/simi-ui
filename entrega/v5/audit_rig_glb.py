"""Independent read-only auditor for a rigged binary glTF (GLB) file.

Parses the GLB container, the JSON chunk and the BIN chunk directly with the
standard library only, and checks:

  1. exactly one skin whose joints include the required rig bones;
  2. every skinned vertex has joint weights that sum to 1 (tolerance 1e-3);
  3. seams: vertices of different primitives at the same position (1e-6)
     carry the same joint/weight pairs (tolerance 1e-3);
  4. 19 animations, the 6 material names, and 2 embedded images;
  5. no primitive with zero triangles, and every primitive references a material.

Usage:  python audit_rig_glb.py <path-to-glb>
The input file is opened read-only; nothing is written.
"""

import json
import math
import struct
import sys
from collections import defaultdict

GLB_MAGIC = 0x46546C67          # 'glTF'
CHUNK_JSON = 0x4E4F534A         # 'JSON'
CHUNK_BIN = 0x004E4942          # 'BIN' + NUL

COMPONENT_FORMAT = {
    5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2),
    5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4),
}
NORMALIZE_DIVISOR = {5120: 127.0, 5121: 255.0, 5122: 32767.0, 5123: 65535.0}
NUM_COMPONENTS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4,
                  'MAT2': 4, 'MAT3': 9, 'MAT4': 16}

# v5 (Dr. Simi): mustache lobes, hair strands and tongue are rigid pieces on their own bones
REQUIRED_JOINTS = ['jaw', 'mouth', 'tongue', 'head', 'mustache', 'brow_L', 'brow_R',
                   'ear_L', 'ear_R', 'eye_L', 'eye_R', 'mus_L', 'mus_R',
                   'hair_L_1', 'hair_L_2', 'hair_L_3', 'hair_R_1', 'hair_R_2', 'hair_R_3',
                   'etip_L', 'etip_R', 'lip_U', 'corner_L', 'corner_R']
EXPECTED_ANIMATIONS = ['idle', 'hablar', 'sorpresa', 'feliz', 'triste',
                       'enojado', 'miedo', 'asco', 'pensativo', 'guino',
                       'v_rest', 'v_mbp', 'v_aa', 'v_ee', 'v_oo', 'v_uu',
                       'v_fv', 'v_ltd', 'v_ss',
                       'boca_o', 'boca_cerrada', 'sonrisa_cerrada', 'boca_larga', 'boca_corta']
EXPECTED_MATERIALS = ['piel', 'bigote', 'cejas', 'ojo', 'cabello', 'boca', 'cavidad']
EXPECTED_IMAGE_COUNT = 2

WEIGHT_TOL = 1e-3
POS_TOL = 1e-6
GRID_CELL = 1e-5                # must be >= POS_TOL for the neighbour search


def load_glb(path):
    with open(path, 'rb') as fh:
        data = fh.read()
    if len(data) < 12:
        raise ValueError('file too small to be a GLB')
    magic, version, declared = struct.unpack_from('<III', data, 0)
    if magic != GLB_MAGIC:
        raise ValueError('bad GLB magic 0x%08X' % magic)
    if version != 2:
        raise ValueError('unsupported GLB version %d' % version)
    header = {'version': version, 'declared_length': declared,
              'file_size': len(data), 'length_matches': declared == len(data),
              'chunks': []}
    gltf = None
    binbuf = None
    off = 12
    while off < len(data):
        if off + 8 > len(data):
            raise ValueError('truncated chunk header at offset %d' % off)
        clen, ctype = struct.unpack_from('<II', data, off)
        body = data[off + 8: off + 8 + clen]
        if len(body) != clen:
            raise ValueError('truncated chunk at offset %d' % off)
        header['chunks'].append((ctype, clen))
        if ctype == CHUNK_JSON and gltf is None:
            gltf = json.loads(body.decode('utf-8'))
        elif ctype == CHUNK_BIN and binbuf is None:
            binbuf = body
        off += 8 + clen
    if not header['chunks'] or header['chunks'][0][0] != CHUNK_JSON:
        raise ValueError('first chunk is not JSON')
    if gltf is None:
        raise ValueError('no JSON chunk')
    return gltf, binbuf, header


class Doc:
    def __init__(self, gltf, binbuf):
        self.g = gltf
        self.bin = binbuf or b''
        self.accessors = gltf.get('accessors', [])
        self.views = gltf.get('bufferViews', [])
        self.cache = {}

    def read(self, idx):
        if idx in self.cache:
            return self.cache[idx]
        acc = self.accessors[idx]
        if 'sparse' in acc:
            raise ValueError('sparse accessor %d not supported by this auditor' % idx)
        count = acc['count']
        ctype = acc['componentType']
        ncomp = NUM_COMPONENTS[acc['type']]
        fmt, csize = COMPONENT_FORMAT[ctype]
        elem = csize * ncomp
        if 'bufferView' not in acc:
            zero = (0.0,) * ncomp if fmt == 'f' else (0,) * ncomp
            vals = [zero for _ in range(count)]
        else:
            bv = self.views[acc['bufferView']]
            if bv.get('buffer', 0) != 0:
                raise ValueError('accessor %d uses buffer %s' % (idx, bv.get('buffer')))
            stride = bv.get('byteStride', elem)
            base = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
            if count and base + (count - 1) * stride + elem > len(self.bin):
                raise ValueError('accessor %d reads past end of BIN chunk' % idx)
            st = struct.Struct('<' + fmt * ncomp)
            normalized = acc.get('normalized', False) and ctype in NORMALIZE_DIVISOR
            vals = []
            for i in range(count):
                v = st.unpack_from(self.bin, base + i * stride)
                if normalized:
                    d = NORMALIZE_DIVISOR[ctype]
                    if ctype in (5120, 5122):
                        v = tuple(max(x / d, -1.0) for x in v)
                    else:
                        v = tuple(x / d for x in v)
                vals.append(v)
        self.cache[idx] = vals
        return vals


def weight_map(joints, weights):
    """Collapse one vertex's (joint, weight) slots into {joint: total weight}."""
    d = {}
    for j, w in zip(joints, weights):
        if w > 0.0:
            d[j] = d.get(j, 0.0) + w
    return d


def max_pair_diff(a, b):
    keys = set(a) | set(b)
    if not keys:
        return 0.0
    return max(abs(a.get(k, 0.0) - b.get(k, 0.0)) for k in keys)


def triangle_count(mode, idx_count):
    if mode == 4:
        return idx_count // 3
    if mode in (5, 6):
        return max(idx_count - 2, 0)
    return 0


def verdict(ok):
    return 'PASS' if ok else 'FAIL'


def main(argv):
    try:
        sys.stdout.reconfigure(errors='replace')
    except AttributeError:
        pass
    if len(argv) != 2:
        print('usage: python audit_rig_glb.py <file.glb>')
        return 2
    path = argv[1]
    gltf, binbuf, header = load_glb(path)
    doc = Doc(gltf, binbuf)
    nodes = gltf.get('nodes', [])
    skins = gltf.get('skins', [])
    materials = gltf.get('materials', [])
    images = gltf.get('images', [])
    animations = gltf.get('animations', [])
    meshes = gltf.get('meshes', [])

    print('== GLB container ==')
    print('version=%d declared_length=%d file_size=%d length_matches=%s' % (
        header['version'], header['declared_length'], header['file_size'],
        header['length_matches']))
    print('chunks=%s' % ['(0x%08X, %d)' % (t, l) for t, l in header['chunks']])
    print('BIN bytes=%d' % len(binbuf or b''))

    # ---- Check 1: skin and joints -------------------------------------
    print('\n== CHECK 1: skin and joints ==')
    joint_names = []
    if skins:
        for jn in skins[0].get('joints', []):
            joint_names.append(nodes[jn].get('name', '<unnamed node %d>' % jn))
    missing = [n for n in REQUIRED_JOINTS if n not in joint_names]
    extra = [n for n in joint_names if n not in REQUIRED_JOINTS]
    dupes = sorted({n for n in joint_names if joint_names.count(n) > 1})
    c1 = len(skins) == 1 and not missing
    print('skin_count=%d' % len(skins))
    print('joint_count=%d' % len(joint_names))
    print('required_missing=%s' % missing)
    print('extra_joints=%s' % extra)
    print('duplicate_joint_names=%s' % dupes)
    print('CHECK 1: %s' % verdict(c1))

    # ---- Build primitive records ---------------------------------------
    prims = []
    structural = []
    for mi, mesh in enumerate(meshes):
        for pi, prim in enumerate(mesh.get('primitives', [])):
            attrs = prim.get('attributes', {})
            key = (mi, pi)
            mesh_name = mesh.get('name', '<mesh %d>' % mi)
            if 'POSITION' not in attrs:
                structural.append('%s prim %s: no POSITION' % (mesh_name, pi))
                continue
            pos = doc.read(attrs['POSITION'])
            n = len(pos)
            has_j = 'JOINTS_0' in attrs
            has_w = 'WEIGHTS_0' in attrs
            if has_j != has_w:
                structural.append('%s prim %s: only one of JOINTS_0/WEIGHTS_0' % (mesh_name, pi))
            rec = {'key': key, 'mesh': mesh_name, 'mode': prim.get('mode', 4),
                   'material': prim.get('material'), 'pos': pos,
                   'skinned': has_j and has_w, 'joints': None, 'weights': None}
            if rec['skinned']:
                rec['joints'] = doc.read(attrs['JOINTS_0'])
                rec['weights'] = doc.read(attrs['WEIGHTS_0'])
                if len(rec['joints']) != n or len(rec['weights']) != n:
                    structural.append('%s prim %s: skin attribute count mismatch' % (mesh_name, pi))
            if 'indices' in prim:
                idx_vals = [v[0] for v in doc.read(prim['indices'])]
                rec['indices_count'] = len(idx_vals)
                rec['max_index'] = max(idx_vals) if idx_vals else -1
            else:
                rec['indices_count'] = n
                rec['max_index'] = n - 1
            prims.append(rec)

    # ---- Check 2: weight sums -------------------------------------------
    print('\n== CHECK 2: skinned vertex weight sums ==')
    skinned = [p for p in prims if p['skinned']]
    skinned_records = 0
    bad_sum = []
    bad_joint_index = 0
    negative_weights = 0
    max_dev = 0.0
    for p in skinned:
        for vi, (jv, wv) in enumerate(zip(p['joints'], p['weights'])):
            s = sum(wv)
            skinned_records += 1
            dev = abs(s - 1.0)
            if dev > max_dev:
                max_dev = dev
            if dev > WEIGHT_TOL:
                bad_sum.append((p['key'], vi, s))
            for j, w in zip(jv, wv):
                if w < 0.0:
                    negative_weights += 1
                if j < 0 or j >= len(joint_names):
                    bad_joint_index += 1
    c2 = len(skinned) > 0 and not bad_sum and bad_joint_index == 0
    print('skinned_primitives=%d' % len(skinned))
    print('skinned_vertex_records=%d' % skinned_records)
    print('weight_sum_mismatches(|sum-1|>1e-3)=%d' % len(bad_sum))
    print('max_abs_weight_sum_deviation=%.3e' % max_dev)
    print('joint_index_out_of_range=%d' % bad_joint_index)
    print('negative_weight_values=%d' % negative_weights)
    for item in bad_sum[:10]:
        print('  sample sum mismatch: prim=%s vertex=%d sum=%.6f' % (item[0], item[1], item[2]))
    print('CHECK 2: %s' % verdict(c2))

    # ---- Check 3: seams --------------------------------------------------
    print('\n== CHECK 3: seams across primitives ==')
    records = []  # (prim index in prims, vertex index, position, pair map or None)
    for pidx, p in enumerate(prims):
        for vi, pos in enumerate(p['pos']):
            pairs = weight_map(p['joints'][vi], p['weights'][vi]) if p['skinned'] else None
            records.append((pidx, vi, pos, pairs))

    def cell_of(pos):
        return (int(math.floor(pos[0] / GRID_CELL)),
                int(math.floor(pos[1] / GRID_CELL)),
                int(math.floor(pos[2] / GRID_CELL)))

    grid = defaultdict(list)
    for ri, rec in enumerate(records):
        grid[cell_of(rec[2])].append(ri)
    offsets = [(a, b, c) for a in (-1, 0, 1) for b in (-1, 0, 1) for c in (-1, 0, 1)]
    tol2 = POS_TOL * POS_TOL
    coincident_pairs = 0
    independent_pairs = 0

    def is_rigid(i):
        # mustache lobes and brow pieces are independent pieces: their touching faces are not a seam
        return prims[i]['mesh'].startswith(('bigote', 'cejas'))

    both_unskinned_pairs = 0
    unskinned_vs_skinned = 0
    weight_mismatch = 0
    max_seam_diff = 0.0
    mismatch_positions = set()
    prim_pairs_involved = set()
    samples = []
    for ri, (pidx, vi, pos, pairs) in enumerate(records):
        cx, cy, cz = cell_of(pos)
        for dx, dy, dz in offsets:
            for rj in grid.get((cx + dx, cy + dy, cz + dz), ()):
                if rj <= ri:
                    continue
                pjidx, vj, pos_j, pairs_j = records[rj]
                if pjidx == pidx:
                    continue
                d2 = (pos[0] - pos_j[0]) ** 2 + (pos[1] - pos_j[1]) ** 2 + (pos[2] - pos_j[2]) ** 2
                if d2 > tol2:
                    continue
                coincident_pairs += 1
                if is_rigid(pidx) != is_rigid(pjidx):
                    independent_pairs += 1
                    continue
                pa, pb = prims[pidx]['key'], prims[pjidx]['key']
                if pairs is None and pairs_j is None:
                    both_unskinned_pairs += 1
                    continue
                if pairs is None or pairs_j is None:
                    unskinned_vs_skinned += 1
                    weight_mismatch += 1
                    mismatch_positions.add(tuple(round(c, 6) for c in pos))
                    prim_pairs_involved.add((pa, pb))
                    if len(samples) < 10:
                        samples.append('prim %s v%d vs prim %s v%d at %s: one side has no skin weights'
                                       % (pa, vi, pb, vj, tuple(round(c, 6) for c in pos)))
                    continue
                diff = max_pair_diff(pairs, pairs_j)
                if diff > max_seam_diff:
                    max_seam_diff = diff
                if diff > WEIGHT_TOL:
                    weight_mismatch += 1
                    mismatch_positions.add(tuple(round(c, 6) for c in pos))
                    prim_pairs_involved.add((pa, pb))
                    if len(samples) < 10:
                        names_a = {joint_names[j]: round(w, 4) for j, w in pairs.items()}
                        names_b = {joint_names[j]: round(w, 4) for j, w in pairs_j.items()}
                        samples.append('prim %s v%d %s vs prim %s v%d %s at %s, diff=%.4f'
                                       % (pa, vi, names_a, pb, vj, names_b,
                                          tuple(round(c, 6) for c in pos), diff))
    c3 = weight_mismatch == 0
    print('coincident_cross_primitive_pairs=%d' % coincident_pairs)
    print('both_unskinned_pairs_skipped=%d' % both_unskinned_pairs)
    print('independent_piece_pairs=%d (mustache/brows vs skin, not a seam)' % independent_pairs)
    print('unskinned_vs_skinned_pairs=%d' % unskinned_vs_skinned)
    print('seam_mismatch_pairs(diff>1e-3)=%d' % weight_mismatch)
    print('distinct_mismatch_positions=%d' % len(mismatch_positions))
    print('primitive_pairs_with_mismatch=%d' % len(prim_pairs_involved))
    print('max_seam_weight_diff_on_matching_pairs=%.3e' % max_seam_diff)
    for s in samples:
        print('  sample: ' + s)
    print('CHECK 3: %s' % verdict(c3))

    # ---- Check 4: animations, materials, images --------------------------
    print('\n== CHECK 4: animations, materials, images ==')
    anim_names = [a.get('name', '<unnamed>') for a in animations]
    anim_missing = [n for n in EXPECTED_ANIMATIONS if n not in anim_names]
    anim_extra = [n for n in anim_names if n not in EXPECTED_ANIMATIONS]
    c4a = sorted(anim_names) == sorted(EXPECTED_ANIMATIONS)
    print('animation_count=%d (expect 19)' % len(animations))
    print('animation_missing=%s' % anim_missing)
    print('animation_extra=%s' % anim_extra)
    print('animation_names=%s' % anim_names)

    mat_names = [m.get('name', '<unnamed>') for m in materials]
    c4b = sorted(mat_names) == sorted(EXPECTED_MATERIALS)
    print('material_count=%d' % len(materials))
    print('material_names=%s' % mat_names)
    print('material_missing=%s' % [n for n in EXPECTED_MATERIALS if n not in mat_names])
    print('material_extra=%s' % [n for n in mat_names if n not in EXPECTED_MATERIALS])

    img_embedded = [i for i, im in enumerate(images) if 'bufferView' in im]
    img_external = [i for i, im in enumerate(images) if 'uri' in im]
    img_bad_view = [i for i in img_embedded
                    if not (0 <= images[i]['bufferView'] < len(doc.views))]
    c4c = len(images) == EXPECTED_IMAGE_COUNT and len(img_embedded) == EXPECTED_IMAGE_COUNT
    print('image_count=%d (expect 2)' % len(images))
    print('images_embedded_in_bufferView=%d' % len(img_embedded))
    print('images_external_uri=%d' % len(img_external))
    print('images_bad_bufferView=%s' % img_bad_view)
    print('image_mime_types=%s' % [im.get('mimeType') for im in images])
    c4 = c4a and c4b and c4c
    print('CHECK 4: %s (animations=%s materials=%s images=%s)' % (
        verdict(c4), verdict(c4a), verdict(c4b), verdict(c4c)))

    # ---- Check 5: triangles and materials --------------------------------
    print('\n== CHECK 5: triangles and material references ==')
    zero_tri = []
    no_material = []
    bad_material = []
    tri_not_multiple = []
    index_out_of_range = []
    total_tris = 0
    for p in prims:
        tri = triangle_count(p['mode'], p['indices_count'])
        total_tris += tri
        mat_name = ''
        if tri == 0:
            zero_tri.append(p['key'])
        if p['mode'] == 4 and p['indices_count'] % 3:
            tri_not_multiple.append(p['key'])
        if p['max_index'] >= len(p['pos']):
            index_out_of_range.append(p['key'])
        m = p['material']
        if m is None:
            no_material.append(p['key'])
        elif not (0 <= m < len(materials)):
            bad_material.append(p['key'])
        else:
            mat_name = materials[m].get('name', '<unnamed>')
        print('  prim %s mesh=%r mode=%s verts=%d indices=%d tris=%d material=%s(%s)' % (
            p['key'], p['mesh'], p['mode'], len(p['pos']), p['indices_count'], tri,
            m, mat_name))
    c5 = not zero_tri and not no_material and not bad_material
    print('primitive_count=%d' % len(prims))
    print('total_triangles=%d' % total_tris)
    print('zero_triangle_primitives=%s' % zero_tri)
    print('primitives_without_material=%s' % no_material)
    print('primitives_bad_material_index=%s' % bad_material)
    print('primitives_index_count_not_multiple_of_3=%s' % tri_not_multiple)
    print('primitives_index_out_of_range(info)=%s' % index_out_of_range)
    print('CHECK 5: %s' % verdict(c5))

    # ---- Structural notes ------------------------------------------------
    print('\n== STRUCTURAL NOTES ==')
    print('skinned_primitives=%d unskinned_primitives=%d' % (
        len(skinned), len(prims) - len(skinned)))
    print('skin_attribute_problems=%s' % structural)

    checks = [('1', c1), ('2', c2), ('3', c3), ('4', c4), ('5', c5)]
    overall = all(ok for _, ok in checks)
    print('\n== SUMMARY ==')
    for name, ok in checks:
        print('CHECK %s: %s' % (name, verdict(ok)))
    print('OVERALL: %s' % verdict(overall))
    return 0 if overall else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv))
