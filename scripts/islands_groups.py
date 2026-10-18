"""Group the ORIGINAL head by islands, without cutting any face.
1. Islands = pieces that are connected by edges (Blender's loose parts).
2. Groups = islands that touch each other in space (vertices closer than EPS) are merged; islands that
   do not touch anything stay as their own group.
Prints a table so we can see what each group is (size, colour, position)."""
import bpy, bmesh, sys
from collections import Counter
from mathutils import Vector
from mathutils.kdtree import KDTree

sys.path.insert(0, r"C:\code\simiagente-3d\scripts")
import segment_lib as S

SRC = S.SRC
import os
EPS = float(os.environ.get('EPS', '0.006'))

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
src = [o for o in bpy.data.objects if o.type == 'MESH'][0]
me = src.data
img = bpy.data.images[0]
W, H = img.size
px = img.pixels[:]
uvl = me.uv_layers.active.data


def sample(u, v):
    x = min(max(int(u * W), 0), W - 1); y = min(max(int(v * H), 0), H - 1)
    i = (y * W + x) * 4
    return px[i], px[i + 1], px[i + 2]


# labels per face (texture class + position), same rules as the element split
face_lab = []
for p in me.polygons:
    us = [uvl[li].uv for li in p.loop_indices]
    u = sum(q.x for q in us) / len(us); v = sum(q.y for q in us) / len(us)
    face_lab.append(S.label_face(S.cls(sample(u, v)), p.center.x, p.center.y, p.center.z))

# 1. islands by edge connectivity (vertex level)
bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
island = [-1] * len(me.vertices)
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
print("ISLANDS", n_isl)

# 2. merge islands that touch in space (their vertices are within EPS of each other)
parent = list(range(n_isl))


def find(a):
    while parent[a] != a:
        parent[a] = parent[parent[a]]; a = parent[a]
    return a


kd = KDTree(len(me.vertices))
for i, v in enumerate(me.vertices):
    kd.insert(v.co, i)
kd.balance()
touch_pairs = 0
for i, v in enumerate(me.vertices):
    for (_c, j, dist) in kd.find_range(v.co, EPS):
        a, b = find(island[i]), find(island[j])
        if a != b and island[i] != island[j]:
            parent[a] = b; touch_pairs += 1
group_of_island = [find(k) for k in range(n_isl)]
groups = {}
for k in range(n_isl):
    groups.setdefault(group_of_island[k], []).append(k)
print("TOUCH pairs", touch_pairs, "GROUPS", len(groups))

# 3. describe every group
vert_island = island
rows = []
for gid, isl in groups.items():
    verts = [i for i, t in enumerate(vert_island) if t in set(isl)]
    faces = [p.index for p in me.polygons if me.vertices[p.vertices[0]].index in set(verts)]
    labs = Counter(face_lab[p.index] for p in me.polygons if p.vertices[0] in set(verts))
    cen = sum((me.vertices[i].co for i in verts), Vector()) / len(verts)
    xs = [me.vertices[i].co.x for i in verts]; ys = [me.vertices[i].co.y for i in verts]; zs = [me.vertices[i].co.z for i in verts]
    rows.append((len(verts), len(isl), labs.most_common(3), cen, (min(xs), max(xs)), (min(ys), max(ys)), (min(zs), max(zs))))
rows.sort(key=lambda r: -r[0])
for r in rows[:40]:
    print("GROUP verts=%5d islands=%3d labels=%s centre=(%.2f,%.2f,%.2f) x[%.2f,%.2f] y[%.2f,%.2f] z[%.2f,%.2f]" % (
        r[0], r[1], r[2], r[3].x, r[3].y, r[3].z, r[4][0], r[4][1], r[5][0], r[5][1], r[6][0], r[6][1]))
print("GROUP COUNT", len(rows))
