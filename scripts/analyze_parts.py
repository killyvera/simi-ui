import bpy, bmesh
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=r"C:\code\simiagente-3d\source\head_original.glb")
o = [x for x in bpy.data.objects if x.type == 'MESH'][0]
me = o.data
img = bpy.data.images[0]
W, H = img.size
px = img.pixels[:]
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
uvl = me.uv_layers.active.data
face_cls = []; face_cen = []
for p in me.polygons:
    us = [uvl[li].uv for li in p.loop_indices]
    u = sum(q.x for q in us) / len(us); v = sum(q.y for q in us) / len(us)
    face_cls.append(cls(sample(u, v)))
    face_cen.append(p.center.copy())
from collections import Counter
print("FACE CLASSES", Counter(face_cls))
bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
seen = set(); comps = []
for f in bm.faces:
    if f.index in seen: continue
    stack = [f]; seen.add(f.index); comp = []
    while stack:
        c = stack.pop(); comp.append(c.index)
        for e in c.edges:
            for nf in e.link_faces:
                if nf.index not in seen:
                    seen.add(nf.index); stack.append(nf)
    comps.append(comp)
print("FACE-CONNECTED PARTS", len(comps), "sizes>=20:", sum(1 for c in comps if len(c) >= 20))
rows = []
for comp in comps:
    cnt = Counter(face_cls[i] for i in comp)
    cen = sum((face_cen[i] for i in comp), Vector()) / len(comp)
    rows.append((len(comp), cnt.most_common(1)[0][0], dict(cnt), tuple(round(c, 2) for c in cen)))
rows.sort(key=lambda r: -r[0])
for r in rows[:45]:
    print("PART faces=%d cls=%s mix=%s cen=%s" % (r[0], r[1], r[2], r[3]))
