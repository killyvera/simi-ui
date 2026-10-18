"""Render key frames of every clip from the saved rig, close-up on the face, to find separations."""
import bpy, os, math
from mathutils import Vector

BLEND = r"C:\code\simiagente-3d\source\head_masks_rigged.blend"
OUT = r"C:\code\simiagente-3d\renders\anim_review"
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=BLEND)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 32
scene.render.resolution_x = 480; scene.render.resolution_y = 480
arm = bpy.data.objects['Rig']
for o in bpy.data.objects:
    if o.name.startswith('mascara'):
        o.hide_render = True
cam = bpy.data.objects.get('Cam')
if cam is None:
    cam_d = bpy.data.cameras.new("Cam"); cam = bpy.data.objects.new("Cam", cam_d); scene.collection.objects.link(cam)
scene.camera = cam
CENTER = Vector((0, 0, 0.44))
d = Vector((-0.15, -1.0, 0.12)).normalized()
cam.location = CENTER + d * 1.9 + Vector((0, 0, 0.1))
cam.rotation_euler = (CENTER - cam.location).to_track_quat('-Z', 'Y').to_euler()
frames = [('hablar', 6), ('hablar', 18), ('sorpresa', 8), ('sorpresa', 28), ('feliz', 12), ('feliz', 24)]
for clip, f in frames:
    arm.animation_data.action = bpy.data.actions[clip]
    scene.frame_set(f)
    scene.render.filepath = os.path.join(OUT, "%s_f%02d.png" % (clip, f))
    bpy.ops.render.render(write_still=True)
    print("RENDERED", clip, f)
