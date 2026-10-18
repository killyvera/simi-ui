"""Numeric check of the tip bones: where do the skin vertices move the most when one bone is posed?"""
import bpy
from mathutils import Vector

BLEND = r"C:\code\simiagente-3d\source\head_expr_rigged.blend"
bpy.ops.wm.open_mainfile(filepath=BLEND)
arm = bpy.data.objects['Rig']
head = bpy.data.objects['cabeza']
depsgraph = bpy.context.evaluated_depsgraph_get()


def evaluated_coords():
    depsgraph.update()
    ev = head.evaluated_get(depsgraph)
    me = ev.to_mesh()
    coords = [v.co.copy() for v in me.vertices]
    ev.to_mesh_clear()
    return coords


def reset():
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)


reset()
rest = evaluated_coords()
tests = [
    ('mtip_L', (0.45, 0, 0)), ('mtip_L', (0, 0, 0.45)),
    ('mtip_R', (0.45, 0, 0)),
    ('wtip_L', (0.6, 0, 0)),
    ('etip_L', (0, 0, 0.6)),
    ('mustache', (0.3, 0, 0)),
    ('jaw', (0.3, 0, 0)),
]
for bone, rot in tests:
    reset()
    arm.pose.bones[bone].rotation_euler = rot
    moved = evaluated_coords()
    mags = [(m - r).length for m, r in zip(moved, rest)]
    top = sorted(range(len(mags)), key=lambda i: -mags[i])
    n = max(1, len(top) // 20)  # top 5 percent
    c = sum((rest[i] for i in top[:n]), Vector()) / n
    label = bone + " rot=" + ",".join("%.2f" % r for r in rot)
    print("NUM %-30s max %.4f  top5pct centre x=%.2f y=%.2f z=%.2f  moved>0.002: %d" % (
        label, max(mags), c.x, c.y, c.z, sum(1 for m in mags if m > 0.002)))
reset()
