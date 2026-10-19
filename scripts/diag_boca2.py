"""Diagnostic 2: wide-open mouth. Coincident vertices that split apart, flipped faces, over-stretched edges."""
import bpy
from mathutils import Vector
from mathutils.kdtree import KDTree
bpy.ops.wm.open_mainfile(filepath=r"C:\code\simiagente-3d\source\dr_simi_v5.blend")
arm = bpy.data.objects['Rig']
for pb in arm.pose.bones:
    pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
if arm.animation_data: arm.animation_data.action = None
bpy.context.view_layer.update()
skins = [o for o in bpy.data.objects if o.type == 'MESH' and o.name.startswith('cabeza')]
def snap():
    dg = bpy.context.evaluated_depsgraph_get(); out = {}
    for o in skins:
        ev = o.evaluated_get(dg); me = ev.to_mesh()
        out[o.name] = ([ (o.matrix_world @ v.co).copy() for v in me.vertices], [(p.vertices[:], p.material_index, (o.matrix_world.to_3x3() @ p.normal).copy()) for p in me.polygons])
        ev.to_mesh_clear()
    return out
rest = snap()
pb = arm.pose.bones
pb['jaw'].rotation_mode = 'XYZ'; pb['jaw'].rotation_euler = (0.5, 0, 0)
pb['mouth'].scale = (1, 2.4, 1)
bpy.context.view_layer.update()
pose = snap()
# coincident pairs
allv = [(n, i, c) for n, (vs, _) in rest.items() for i, c in enumerate(vs)]
kd = KDTree(len(allv))
for k, (_, _, c) in enumerate(allv): kd.insert(c, k)
kd.balance()
bad = []
for k, (n, i, c) in enumerate(allv):
    for (_, j, d) in kd.find_range(c, 1e-5):
        if j <= k: continue
        n2, i2, _ = allv[j]
        a, b = pose[n][0][i], pose[n2][0][i2]
        if (a - b).length > 1e-4: bad.append((round((a-b).length, 4), n, n2, tuple(round(x, 3) for x in c)))
print("SPLIT PAIRS", len(bad))
for b in sorted(bad, reverse=True)[:15]: print(b)
for n in rest:
    mats = [m.name for m in bpy.data.objects[n].data.materials]
    flip = []
    for k, (vs, mi, n0) in enumerate(rest[n][1]):
        n1 = pose[n][1][k][2]
        if n0.dot(n1) < 0:
            c = sum((rest[n][0][v] for v in vs), Vector()) / len(vs)
            flip.append((round(n0.dot(n1), 2), mats[mi], tuple(round(x, 3) for x in c)))
    print(n, "FLIPPED", len(flip)); [print("  ", f) for f in sorted(flip)[:12]]
