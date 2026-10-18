"""Measure which local axis of brow_L tilts its inner end up (world z grows) and by how much."""
import bpy
from mathutils import Vector

bpy.ops.wm.open_mainfile(filepath=r"C:\code\simiagente-3d\source\dr_simi_v5.blend")
arm = bpy.data.objects['Rig']
ceja = bpy.data.objects['cejas_L']
depsgraph = bpy.context.evaluated_depsgraph_get()


def inner_tip_world():
    depsgraph.update()
    ev = ceja.evaluated_get(depsgraph)
    me = ev.to_mesh()
    pts = [ev.matrix_world @ v.co for v in me.vertices]
    ev.to_mesh_clear()
    return max(pts, key=lambda p: p.x)  # inner end of the left brow is the one nearest the midline


def pose(rot):
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
    arm.pose.bones['brow_L'].rotation_euler = rot
    bpy.context.view_layer.update()


pose((0, 0, 0)); base = inner_tip_world()
print("BASE inner tip", round(base.x, 3), round(base.y, 3), round(base.z, 3))
for label, rot in [("rot_z +0.9", (0, 0, 0.9)), ("rot_z -0.9", (0, 0, -0.9)),
                   ("rot_z +1.4", (0, 0, 1.4)), ("rot_z -1.4", (0, 0, -1.4))]:
    pose(rot)
    p = inner_tip_world()
    print("MEAS %-11s dz=%+.4f dy=%+.4f dx=%+.4f" % (label, p.z - base.z, p.y - base.y, p.x - base.x))
for label, loc in [("loc_z +0.05", (0, 0, 0.05)), ("loc_z -0.03", (0, 0, -0.03))]:
    pose((0, 0, 0))
    arm.pose.bones['brow_L'].location = loc
    bpy.context.view_layer.update()
    p = inner_tip_world()
    print("MEAS %-11s dz=%+.4f dy=%+.4f dx=%+.4f" % (label, p.z - base.z, p.y - base.y, p.x - base.x))
pose((0, 0, 0))
