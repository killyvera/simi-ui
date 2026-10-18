"""List every mesh object that can read as mustache or brow, with its size, bounds, modifiers and any
face-for-face duplicates between objects (same triangle centres). Read-only: does not save the blend."""
import bpy
from collections import Counter, defaultdict
from mathutils import Vector

bpy.ops.wm.open_mainfile(filepath=r"C:\code\simiagente-3d\source\dr_simi_v5.blend")
objs = [o for o in bpy.data.objects if o.type == 'MESH']
print("ALL MESH OBJECTS", len(objs))
for o in objs:
    me = o.data
    mats = Counter(me.materials[p.material_index].name if me.materials else None for p in me.polygons)
    mn = Vector((1e9, 1e9, 1e9)); mx = Vector((-1e9, -1e9, -1e9))
    for v in me.vertices:
        w = o.matrix_world @ v.co
        mn = Vector((min(mn[i], w[i]) for i in range(3))); mx = Vector((max(mx[i], w[i]) for i in range(3)))
    print("OBJ %-18s polys=%5d verts=%5d mods=%d parent=%s mats=%s bbox_min=(%.2f,%.2f,%.2f) bbox_max=(%.2f,%.2f,%.2f) users=%d" % (
        o.name, len(me.polygons), len(me.vertices), len(o.modifiers), o.parent.name if o.parent else None,
        dict(mats), mn.x, mn.y, mn.z, mx.x, mx.y, mx.z, me.users))

# faces that appear in more than one object (same centre and same area)
seen = defaultdict(list)
for o in objs:
    for p in o.data.polygons:
        c = o.matrix_world @ p.center
        key = (round(c.x, 4), round(c.y, 4), round(c.z, 4), round(p.area, 6))
        seen[key].append(o.name)
dups = Counter()
for key, names in seen.items():
    if len(names) > 1:
        dups[tuple(sorted(set(names)))] += 1
print("DUPLICATED FACES BETWEEN OBJECTS", sum(dups.values()))
for names, n in dups.most_common(12):
    print("DUP", n, names)
