"""Diagnostic: which faces of the head flip or stretch when the mouth opens (pose 'sorpresa')."""
import bpy
from mathutils import Vector
bpy.ops.wm.open_mainfile(filepath=r"C:\code\simiagente-3d\source\dr_simi_v5.blend")
arm = bpy.data.objects['Rig']
for pb in arm.pose.bones:
    pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
sc = bpy.context.scene
sc.frame_set(0); bpy.context.view_layer.update()
def snap(name):
    ob = bpy.data.objects[name]; dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg); me = ev.to_mesh()
    d = ([v.co.copy() for v in me.vertices], [(p.vertices[:], p.material_index, p.normal.copy()) for p in me.polygons])
    ev.to_mesh_clear(); return d
rest = snap('cabeza_3')
arm.animation_data.action = bpy.data.actions['sorpresa']; fr=bpy.data.actions['sorpresa'].frame_range; print('RANGE',tuple(fr)); sc.frame_set(int((fr[0]+fr[1])/2)); bpy.context.view_layer.update()
pose = snap('cabeza_3')
mats = [m.name for m in bpy.data.objects['cabeza_3'].data.materials]
flip = []
for k, (vs, mi, n0) in enumerate(rest[1]):
    n1 = pose[1][k][2]
    if n0.dot(n1) < 0.2:
        c = sum((rest[0][v] for v in vs), Vector()) / len(vs)
        flip.append((round(n0.dot(n1), 2), mats[mi], tuple(round(x, 3) for x in c)))
print("FLIPPED/TWISTED", len(flip))
for f in sorted(flip)[:40]: print(f)
# weights of cavity vertices
ob = bpy.data.objects['cabeza_3']; names = [g.name for g in ob.vertex_groups]
print("groups", names)
seen = set()
rows = []
for vs, mi, n in rest[1]:
    if mats[mi] != 'cavidad': continue
    for v in vs:
        if v in seen: continue
        seen.add(v)
        co = rest[0][v]; w = {names[g.group]: round(g.weight, 2) for g in ob.data.vertices[v].groups}
        rows.append((round(co.z, 3), round(co.y, 3), round(co.x, 3), w))
rows.sort(key=lambda r: r[:3])
print("CAVITY verts", len(rows))
for r in rows[::max(1, len(rows)//40)]: print(r)
