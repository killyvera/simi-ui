"""Layer 1 of the expression work: the face only (skin, ears, eyes, nose, mouth). Mustache, brows and hair are hidden.
Same camera as the full renders, so the two can be aligned with each other and with the blueprint."""
import bpy, os, math
from mathutils import Vector

BLEND = r"C:\code\simiagente-3d\source\dr_simi_v5.blend"
OUT = r"C:\code\simiagente-3d\renders\v5\cara"
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=BLEND)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 40
scene.render.resolution_x = 640; scene.render.resolution_y = 640
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'PNG'; scene.render.image_settings.color_mode = 'RGBA'

HIDE_PREFIX = ('bigote', 'cejas', 'cabello')
for o in bpy.data.objects:
    if o.type == 'MESH' and o.name.startswith(HIDE_PREFIX):
        o.hide_render = True

if scene.world is None:
    scene.world = bpy.data.worlds.new("World")
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (0.55, 0.56, 0.58, 1); bg.inputs[1].default_value = 1.0
sun_d = bpy.data.lights.new("Sun", type='SUN'); sun_d.energy = 3.0
sun = bpy.data.objects.new("Sun", sun_d); bpy.context.collection.objects.link(sun)
sun.rotation_euler = (math.radians(50), 0, math.radians(30))
cam_d = bpy.data.cameras.new("Cam"); cam = bpy.data.objects.new("Cam", cam_d); bpy.context.collection.objects.link(cam); scene.camera = cam
CENTER = Vector((0, 0, 0.44))
cam.location = CENTER + Vector((-0.15, -1.0, 0.12)).normalized() * 1.9 + Vector((0, 0, 0.1))
cam.rotation_euler = (CENTER - cam.location).to_track_quat('-Z', 'Y').to_euler()

arm = bpy.data.objects['Rig']
CLIPS = [('neutro', 'idle'), ('feliz', 'feliz'), ('triste', 'triste'), ('enojado', 'enojado'),
         ('sorpresa', 'sorpresa'), ('miedo', 'miedo'), ('asco', 'asco'), ('pensativo', 'pensativo'), ('guino', 'guino')]
for disk, action in CLIPS:
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
    arm.animation_data.action = bpy.data.actions[action]
    scene.frame_set(0)
    scene.render.filepath = os.path.join(OUT, disk + ".png")
    bpy.ops.render.render(write_still=True)
    print("FACE", disk)
