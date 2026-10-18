"""Capture every expression and viseme as a still (front close-up, gray background) from the saved rig."""
import bpy, os, math
from mathutils import Vector

BLEND = r"C:\code\simiagente-3d\source\head_expr_rigged.blend"
OUT = r"C:\code\simiagente-3d\renders\expresiones"
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=BLEND)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 32
scene.render.resolution_x = 480; scene.render.resolution_y = 480
arm = bpy.data.objects['Rig']
for o in bpy.data.objects:
    if o.name.startswith('mascara'):
        o.hide_render = True
if scene.world is None:
    scene.world = bpy.data.worlds.new("World")
world = scene.world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.55, 0.56, 0.58, 1)
bg.inputs[1].default_value = 1.0
sun_d = bpy.data.lights.new("Sun", type='SUN'); sun_d.energy = 3.0
sun = bpy.data.objects.new("Sun", sun_d); scene.collection.objects.link(sun)
sun.rotation_euler = (math.radians(50), 0, math.radians(30))
cam = bpy.data.objects.get('Cam')
if cam is None:
    cam_d = bpy.data.cameras.new("Cam"); cam = bpy.data.objects.new("Cam", cam_d); scene.collection.objects.link(cam)
scene.camera = cam
CENTER = Vector((0, 0, 0.44))
d = Vector((-0.15, -1.0, 0.12)).normalized()
cam.location = CENTER + d * 1.9 + Vector((0, 0, 0.1))
cam.rotation_euler = (CENTER - cam.location).to_track_quat('-Z', 'Y').to_euler()

names = ['idle', 'feliz', 'triste', 'enojado', 'sorpresa', 'miedo', 'asco', 'pensativo', 'guino',
         'v_rest', 'v_mbp', 'v_aa', 'v_ee', 'v_oo', 'v_uu', 'v_fv', 'v_ltd', 'v_ss']
for name in names:
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
    arm.animation_data.action = bpy.data.actions[name]
    scene.frame_set(0)
    scene.render.filepath = os.path.join(OUT, "%s.png" % name)
    bpy.ops.render.render(write_still=True)
    print("CAPTURED", name)
