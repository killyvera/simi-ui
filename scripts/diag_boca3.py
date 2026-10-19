"""Diagnostic 3: boundary (open) edges of the skin pieces around the mouth, welded across objects by position."""
import bpy
from collections import Counter
bpy.ops.wm.open_mainfile(filepath=r"C:\code\simiagente-3d\source\dr_simi_v5.blend")
cnt = Counter()
for o in bpy.data.objects:
    if o.type != 'MESH' or not o.name.startswith('cabeza'): continue
    me = o.data
    for p in me.polygons:
        for a, b in p.edge_keys:
            ka = tuple(round(x, 4) for x in (o.matrix_world @ me.vertices[a].co))
            kb = tuple(round(x, 4) for x in (o.matrix_world @ me.vertices[b].co))
            cnt[tuple(sorted((ka, kb)))] += 1
bd = [k for k, n in cnt.items() if n == 1]
print("BOUNDARY EDGES", len(bd))
mouth = [k for k in bd if all(abs(c[0]) < 0.14 and -0.31 < c[1] < -0.05 and 0.12 < c[2] < 0.33 for c in k)]
print("IN MOUTH", len(mouth))
for k in mouth[:40]: print(k)
