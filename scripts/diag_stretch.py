"""Diagnostic: the most stretched or sheared faces of the face mesh in each expression pose (edge length and area ratio
against the rest pose). Faces are listed with the centroid and material so the weights around them can be fixed."""
import bpy, sys
from mathutils import Vector
bpy.ops.wm.open_mainfile(filepath=r"C:\code\simiagente-3d\source\dr_simi_v5.blend")
arm = bpy.data.objects['Rig']; face = bpy.data.objects['cabeza_3']
def reset():
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
def coords():
    ev = face.evaluated_get(bpy.context.evaluated_depsgraph_get()); me = ev.to_mesh()
    c = [v.co.copy() for v in me.vertices]; ev.to_mesh_clear(); return c
reset(); arm.animation_data.action = None; bpy.context.view_layer.update(); rest = coords()
polys = [(p.vertices[:], p.material_index) for p in face.data.polygons]
mats = [m.name for m in face.data.materials]
def tri_area(a, b, c): return ((b - a).cross(c - a)).length * 0.5
for name in sys.argv[sys.argv.index('--') + 1:]:
    reset(); arm.animation_data.action = bpy.data.actions[name]; bpy.context.scene.frame_set(24); bpy.context.view_layer.update()
    pose = coords(); rows = []
    for vs, mi in polys:
        if len(vs) != 3: continue
        c = sum((rest[v] for v in vs), Vector()) / 3
        if not (abs(c.x) < 0.2 and -0.32 < c.y < -0.05 and 0.08 < c.z < 0.34): continue
        a0 = tri_area(*[rest[v] for v in vs]); a1 = tri_area(*[pose[v] for v in vs])
        e0 = max((rest[vs[i]] - rest[vs[(i + 1) % 3]]).length for i in range(3)); e1 = max((pose[vs[i]] - pose[vs[(i + 1) % 3]]).length for i in range(3))
        rows.append((e1 / max(e0, 1e-6), a1 / max(a0, 1e-9), mats[mi], tuple(round(x, 3) for x in c)))
    rows.sort(reverse=True)
    print("STRETCH", name, "faces", len(rows), "mean edge ratio %.2f" % (sum(r[0] for r in rows) / len(rows)))
    for r in rows[:8]: print("   edge x%.2f area x%.2f %s %s" % r)
