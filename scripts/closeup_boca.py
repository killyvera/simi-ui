"""Close-up of the mouth with the 'sorpresa' pose, to check the colour of the cavity polygons against the tongue."""
import bpy, os, math
from mathutils import Vector

BLEND = r"C:\code\simiagente-3d\source\dr_simi_v5.blend"
OUT = r"C:\code\simiagente-3d\renders\v5\cavidad_closeup.png"
bpy.ops.wm.open_mainfile(filepath=BLEND)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 40
scene.render.resolution_x = 640; scene.render.resolution_y = 480
scene.render.film_transparent = False
if scene.world is None:
    scene.world = bpy.data.worlds.new("World")
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (0.55, 0.56, 0.58, 1); bg.inputs[1].default_value = 1.0
sun_d = bpy.data.lights.new("Sun", type='SUN'); sun_d.energy = 3.5
sun = bpy.data.objects.new("Sun", sun_d); bpy.context.collection.objects.link(sun)
sun.rotation_euler = (math.radians(50), 0, math.radians(30))
cam_d = bpy.data.cameras.new("Cam"); cam = bpy.data.objects.new("Cam", cam_d); bpy.context.collection.objects.link(cam); scene.camera = cam

arm = bpy.data.objects['Rig']
for pb in arm.pose.bones:
    pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
arm.animation_data.action = bpy.data.actions['sorpresa']
scene.frame_set(0)

target = Vector((0.0, -0.22, 0.22))
cam.location = target + Vector((0.0, -0.75, 0.06))
cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("CLOSEUP", OUT)
