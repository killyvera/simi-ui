import bpy
from mathutils import Vector
from collections import Counter, defaultdict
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
N = len(me.polygons)
fc = []; fcen = []
for p in me.polygons:
    us = [uvl[li].uv for li in p.loop_indices]
    u = sum(q.x for q in us) / len(us); v = sum(q.y for q in us) / len(us)
    fc.append(cls(sample(u, v))); fcen.append(p.center.copy())
# union-find over same-class faces whose centroids are within EPS (grid hash)
EPS = 0.035
parent = list(range(N))
def find(a):
    while parent[a] != a:
        parent[a] = parent[parent[a]]; a = parent[a]
    return a
def union(a, b):
    ra, rb = find(a), find(b)
    if ra != rb: parent[ra] = rb
grid = defaultdict(list)
for i, c in enumerate(fcen):
    grid[(int(c.x // EPS), int(c.y // EPS), int(c.z // EPS))].append(i)
for i, c in enumerate(fcen):
    gx, gy, gz = int(c.x // EPS), int(c.y // EPS), int(c.z // EPS)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for j in grid.get((gx + dx, gy + dy, gz + dz), []):
                    if j > i and fc[j] == fc[i] and (fcen[j] - c).length < EPS:
                        union(i, j)
groups = defaultdict(list)
for i in range(N): groups[find(i)].append(i)
clusters = sorted(groups.values(), key=lambda g: -len(g))
print("CLUSTERS total", len(clusters), "with>=15 faces", sum(1 for g in clusters if len(g) >= 15))
for g in clusters:
    if len(g) < 15 or fc[g[0]] == 'orange' and len(g) < 40: continue
    cen = sum((fcen[i] for i in g), Vector()) / len(g)
    xs = [fcen[i].x for i in g]; ys = [fcen[i].y for i in g]; zs = [fcen[i].z for i in g]
    print("CL cls=%s n=%d cen=(%.2f,%.2f,%.2f) x[%.2f,%.2f] y[%.2f,%.2f] z[%.2f,%.2f]" % (fc[g[0]], len(g), cen.x, cen.y, cen.z, min(xs), max(xs), min(ys), max(ys), min(zs), max(zs)))
print("ORANGE clusters >=40:")
for g in clusters:
    if fc[g[0]] == 'orange' and len(g) >= 40:
        cen = sum((fcen[i] for i in g), Vector()) / len(g)
        xs = [fcen[i].x for i in g]; ys = [fcen[i].y for i in g]; zs = [fcen[i].z for i in g]
        print("OR n=%d cen=(%.2f,%.2f,%.2f) x[%.2f,%.2f] y[%.2f,%.2f] z[%.2f,%.2f]" % (len(g), cen.x, cen.y, cen.z, min(xs), max(xs), min(ys), max(ys), min(zs), max(zs)))
