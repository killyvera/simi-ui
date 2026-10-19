"""Roughness of the open-mouth deformation: how far each vertex's displacement is from the mean displacement of its
edge neighbours (uniform Laplacian of the displacement field). Lower = smoother. Reported for the mouth region."""
import bpy, sys
from mathutils import Vector
bpy.ops.wm.open_mainfile(filepath=r"C:\code\simiagente-3d\source\dr_simi_v5.blend")
arm = bpy.data.objects['Rig']
for pb in arm.pose.bones:
    pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
if arm.animation_data: arm.animation_data.action = None
bpy.context.view_layer.update()
ob = bpy.data.objects['cabeza_3']
def coords():
    dg = bpy.context.evaluated_depsgraph_get(); ev = ob.evaluated_get(dg); me = ev.to_mesh()
    c = [v.co.copy() for v in me.vertices]; ev.to_mesh_clear(); return c
rest = coords()
pb = arm.pose.bones
pb['jaw'].rotation_mode = 'XYZ'; pb['jaw'].rotation_euler = (0.45, 0, 0); pb['mouth'].scale = (0.7, 2.4, 1)
bpy.context.view_layer.update()
pose = coords()
me = ob.data
# weld by position so seam copies count once
key = lambda c: (round(c.x, 3), round(c.y, 3), round(c.z, 3))
nb = {}
for p in me.polygons:
    for a in p.vertices:
        for b in p.vertices:
            if a != b and ((rest[a].z >= 0.2235) == (rest[b].z >= 0.2235) or not (abs(rest[a].x) < 0.14 and -0.31 < rest[a].y < -0.08)): nb.setdefault(key(rest[a]), set()).add(key(rest[b]))
disp = {key(rest[i]): pose[i] - rest[i] for i in range(len(rest))}
tot = n = 0; worst = []
for k, ns in nb.items():
    if not (abs(k[0]) < 0.2 and -0.32 < k[1] < -0.05 and 0.08 < k[2] < 0.34): continue
    m = sum((disp[o] for o in ns), Vector()) / len(ns)
    r = (disp[k] - m).length
    tot += r; n += 1; worst.append((round(r, 4), k))
worst.sort(reverse=True)
print("ROUGHNESS mean %.5f over %d verts; p95 %.5f; worst %s" % (tot / n, n, worst[int(len(worst) * 0.05)][0], worst[:3]))
