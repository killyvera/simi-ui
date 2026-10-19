"""Mesh quality of the mouth region: triangle quality (1 = equilateral) and spread of the edge lengths, at rest and in the
viewer poses. A well distributed mesh has a high mean quality, few slivers and edge lengths close to each other."""
import bpy, math, sys
from mathutils import Vector
bpy.ops.wm.open_mainfile(filepath=r"C:\code\simiagente-3d\source\dr_simi_v5.blend")
arm = bpy.data.objects['Rig']; face = bpy.data.objects['cabeza_3']; me = face.data
keys = me.shape_keys.key_blocks
def reset():
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
    for k in keys:
        if k.name != 'Basis': k.value = 0
reset(); arm.animation_data.action = bpy.data.actions['idle']; bpy.context.scene.frame_set(0); bpy.context.view_layer.update()
CLOSED = {pb.name: pb.location.copy() for pb in arm.pose.bones if pb.name.startswith('lip_')}
def coords():
    ev = face.evaluated_get(bpy.context.evaluated_depsgraph_get()); m = ev.to_mesh()
    c = [v.co.copy() for v in m.vertices]; ev.to_mesh_clear(); return c
reset(); arm.animation_data.action = None
for lb in CLOSED: arm.pose.bones[lb].location = CLOSED[lb]
bpy.context.view_layer.update(); rest = coords()
tris = [p.vertices[:] for p in me.polygons if len(p.vertices) == 3 and abs(rest[p.vertices[0]].x) < 0.14 and -0.31 < rest[p.vertices[0]].y < -0.08 and 0.12 < rest[p.vertices[0]].z < 0.32]
def quality(c):
    qs, es = [], []
    for t in tris:
        a, b, d = (c[i] for i in t); e = [(b - a).length, (d - b).length, (a - d).length]
        area = ((b - a).cross(d - a)).length * 0.5; s = sum(x * x for x in e)
        qs.append(4 * math.sqrt(3) * area / s if s > 0 else 0); es += e
    m = sum(es) / len(es); sd = math.sqrt(sum((x - m) ** 2 for x in es) / len(es))
    return sum(qs) / len(qs), sum(1 for q in qs if q < 0.35), sd / m, max(es) / min(x for x in es if x > 1e-6)
q = quality(rest)
print("CALIDAD rest      triangles %d | quality mean %.3f, slivers(<0.35) %d, edge CV %.2f, max/min edge %.0f" % ((len(tris),) + q))
VIS = {'aa': (.21, 1.08, 1, 0, 0), 'ee': (.10, 1.16, 1, 0, 0), 'oo': (.11, .6, 1, .5, 1), 'uu': (.07, .45, 1, 0, 0)}
for nm, (a, sx, op, rnd, arc) in VIS.items():
    reset(); arm.animation_data.action = None
    for lb in CLOSED: arm.pose.bones[lb].location = CLOSED[lb] * (1 - op)
    arm.pose.bones['jaw'].rotation_mode = 'XYZ'; arm.pose.bones['jaw'].rotation_euler = (a, 0, 0)
    keys['oval'].value = max(min(1, a / 0.45), rnd); keys['arco'].value = arc
    keys['pucker'].value = min(1, max(0, 1 - sx) / 0.45); keys['wide'].value = min(1, max(0, sx - 1) / 0.3)
    keys['cerrar'].value = max(0, 1 - a / 0.04); bpy.context.view_layer.update()
    q = quality(coords()); print("CALIDAD %-9s triangles %d | quality mean %.3f, slivers(<0.35) %d, edge CV %.2f, max/min edge %.0f" % ((nm, len(tris)) + q))
