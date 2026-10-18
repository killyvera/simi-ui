"""Capture the grouped rig: rest, a seam check (close-up on the temple and cheek), expressions and visemes."""
import bpy, os, math
from mathutils import Vector

BLEND = r"C:\code\simiagente-3d\source\head_grupos_rigged.blend"
OUT = r"C:\code\simiagente-3d\renders\grupos_rig"
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=BLEND)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 40
scene.render.resolution_x = 480; scene.render.resolution_y = 480
arm = bpy.data.objects['Rig']
if scene.world is None:
    scene.world = bpy.data.worlds.new("World")
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.55, 0.56, 0.58, 1); bg.inputs[1].default_value = 1.0
sun_d = bpy.data.lights.new("Sun", type='SUN'); sun_d.energy = 3.0
sun = bpy.data.objects.new("Sun", sun_d); scene.collection.objects.link(sun)
sun.rotation_euler = (math.radians(50), 0, math.radians(30))
cam_d = bpy.data.cameras.new("Cam"); cam = bpy.data.objects.new("Cam", cam_d); scene.collection.objects.link(cam); scene.camera = cam
CENTER = Vector((0, 0, 0.44))
d = Vector((-0.15, -1.0, 0.12)).normalized()
cam.location = CENTER + d * 1.9 + Vector((0, 0, 0.1))
cam.rotation_euler = (CENTER - cam.location).to_track_quat('-Z', 'Y').to_euler()
for o in bpy.data.objects:
    if o.name.startswith('mascara'):
        o.hide_render = True

names = ['idle', 'feliz', 'sorpresa', 'enojado', 'v_aa', 'v_oo', 'v_ss', 'guino']
for name in names:
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
    arm.animation_data.action = bpy.data.actions[name]
    scene.frame_set(0)
    scene.render.filepath = os.path.join(OUT, "%s.png" % name)
    bpy.ops.render.render(write_still=True)
    print("CAPTURED", name)

# seam check: close-up on the temple (brow) and the cheek by the ear, with a strong pose so seams would open
for pb in arm.pose.bones:
    pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
arm.animation_data.action = bpy.data.actions['sorpresa']
scene.frame_set(8)
for name, target, dist in (("seam_temple", Vector((0.18, -0.03, 0.80)), 0.9), ("seam_cheek", Vector((-0.36, 0.05, 0.42)), 0.9)):
    cam.location = target + Vector((0.6, -0.8, 0.3)).normalized() * dist
    cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(OUT, name + ".png")
    bpy.ops.render.render(write_still=True)
    print("CAPTURED", name)
