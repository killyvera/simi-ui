import bpy, bmesh
from collections import Counter

SRC = r"C:\code\simiagente-3d\source\head_original.glb"
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
src = [x for x in bpy.data.objects if x.type == 'MESH'][0]
me = src.data
img = bpy.data.images[0]
W, H = img.size
px = img.pixels[:]
uvl = me.uv_layers.active.data

def sample(u, v):
    x = min(max(int(u * W), 0), W - 1); y = min(max(int(v * H), 0), H - 1)
    i = (y * W + x) * 4
    return px[i], px[i + 1], px[i + 2]

def cls(c):
    r, g, b = c
    L = 0.3 * r + 0.59 * g + 0.11 * b
    if L < 0.25: return 'dark'
    if min(r, g, b) > 0.75: return 'white'
    if r > 0.55 and g < 0.35 and b < 0.35: return 'red'
    return 'orange'

def label_face(c, x, y, z):
    ax = abs(x); side = 'L' if x < 0 else 'R'
    if c == 'white':
        if z > 0.6 and ax > 0.04: return 'cejas_' + side
        return 'bigote'
    if c == 'dark':
        if y > 0.0 and ax > 0.25: return 'trazo_bigote_' + side
        if y < -0.15 and 0.45 < z < 0.7 and 0.03 < ax < 0.2: return 'ojo_' + side
        if y < -0.25 and ax < 0.25 and 0.25 < z < 0.42: return 'nariz'
        if y < 0 and z < 0.4: return 'boca'
        return 'trazo_bigote_' + side
    if c == 'red':
        return 'boca' if z < 0.4 else 'rostro'
    if ax > 0.33 and -0.1 < y < 0.35 and 0.33 < z < 0.67: return 'oreja_' + side
    if y < -0.33 and ax < 0.16 and 0.3 < z < 0.55: return 'nariz'
    return 'rostro'

labels = []
for p in me.polygons:
    us = [uvl[li].uv for li in p.loop_indices]
    u = sum(q.x for q in us) / len(us); v = sum(q.y for q in us) / len(us)
    labels.append(label_face(cls(sample(u, v)), p.center.x, p.center.y, p.center.z))

bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
seen = set(); comps = []
for v0 in bm.verts:
    if v0.index in seen: continue
    stack = [v0]; seen.add(v0.index); cv = []
    while stack:
        c = stack.pop(); cv.append(c)
        for e in c.link_edges:
            n = e.other_vert(c)
            if n.index not in seen:
                seen.add(n.index); stack.append(n)
    comps.append(cv)

print("ISLANDS total", len(comps))
pure = 0; pure_faces = 0; per_label = Counter(); per_label_faces = Counter(); impure = []
for cv in comps:
    fs = set(f.index for v in cv for f in v.link_faces)
    if not fs: continue
    cnt = Counter(labels[i] for i in fs)
    top, n = cnt.most_common(1)[0]
    share = n / len(fs)
    if share >= 0.95:
        pure += 1; pure_faces += len(fs); per_label[top] += 1; per_label_faces[top] += len(fs)
    elif len(fs) >= 30:
        xs = [v.co.x for v in cv]; ys = [v.co.y for v in cv]; zs = [v.co.z for v in cv]
        impure.append((len(fs), dict(cnt), (round(min(xs),2), round(max(xs),2)), (round(min(ys),2), round(max(ys),2)), (round(min(zs),2), round(max(zs),2))))
print("PURE islands (>=95%% one label)", pure, "faces", pure_faces, "of", len(labels))
print("PURE by label", dict(per_label))
print("IMPURE big islands", len(impure))
for it in sorted(impure, key=lambda t: -t[0])[:12]:
    print("IMPURE faces=%d mix=%s x%s y%s z%s" % it)
