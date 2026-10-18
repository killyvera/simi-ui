"""Rig the original head as ONE mesh (no separation): head + jaw bones, height-based skin weights,
two clips (idle, hablar), GLB export for the web viewer and a few preview renders."""
import bpy, math, os, json, struct
from mathutils import Vector

SRC = r"C:\code\simiagente-3d\source\head_original.glb"
OUT_GLB = r"C:\code\simiagente-3d\web\model\head_rigged.glb"
RENDERS = r"C:\code\simiagente-3d\renders\original"
BLEND = r"C:\code\simiagente-3d\source\head_original_rigged.blend"
os.makedirs(RENDERS, exist_ok=True)
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
head = [o for o in bpy.data.objects if o.type == 'MESH'][0]
head.name = 'cabeza'
print("MESH", head.name, "verts", len(head.data.vertices), "faces", len(head.data.polygons),
      "materials", [m.name for m in head.data.materials if m])

# ---------- armature: root -> head -> jaw ----------
bpy.ops.object.armature_add(location=(0, 0, 0))
arm = bpy.context.object; arm.name = "Rig"; arm.data.name = "RigData"
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones
root = eb[0]; root.name = 'root'; root.head = (0, 0, 0); root.tail = (0, 0, 0.1)
for name, h, t, par in [
    ('head', (0, 0, 0.12), (0, 0, 0.85), 'root'),
    ('jaw', (0, 0.12, 0.26), (0, -0.22, 0.2), 'head'),
]:
    b = eb.new(name); b.head = h; b.tail = t; b.parent = eb[par]
bpy.ops.object.mode_set(mode='OBJECT')
for pb in arm.pose.bones:
    pb.rotation_mode = 'XYZ'


# ---------- skin weights: the chin/lower face follows the jaw, the rest follows the head ----------
def jaw_weight(z, y):
    a = min(max((0.30 - z) / 0.15, 0.0), 1.0)
    b = min(max((0.10 - y) / 0.25, 0.0), 1.0)
    return a * b


hg = head.vertex_groups.new(name='head'); jg = head.vertex_groups.new(name='jaw')
for v in head.data.vertices:
    wj = jaw_weight(v.co.z, v.co.y)
    if wj > 0: jg.add([v.index], wj, 'REPLACE')
    hg.add([v.index], 1.0 - wj, 'REPLACE')
mod = head.modifiers.new("Armature", 'ARMATURE'); mod.object = arm
head.parent = arm


# ---------- clips ----------
def reset_pose():
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)


def new_action(name):
    reset_pose()
    if arm.animation_data is None: arm.animation_data_create()
    act = bpy.data.actions.new(name)
    arm.animation_data.action = act
    return act


def K(bone, f, rot):
    pb = arm.pose.bones[bone]
    pb.rotation_euler = rot
    pb.keyframe_insert('rotation_euler', frame=f)


new_action('idle')
for f, a in [(0, 0.0), (24, 0.04), (48, 0.0)]:
    K('head', f, (0, 0, a))
for f, a in [(0, 0.0), (24, 0.015), (48, 0.0)]:
    K('head', f, (a, 0, 0))

new_action('hablar')
for f, a in [(0, 0.0), (6, 0.09), (12, 0.0), (18, 0.09), (24, 0.0), (30, 0.09), (36, 0.0), (42, 0.09), (48, 0.0)]:
    K('jaw', f, (a, 0, 0))
for f, a in [(0, 0.0), (12, 0.03), (24, 0.0), (36, 0.03), (48, 0.0)]:
    K('head', f, (a, 0, 0))

ACTIONS = {a.name: a for a in bpy.data.actions}
arm.animation_data.action = ACTIONS['idle']
reset_pose()
print("ACTIONS", list(ACTIONS))

# ---------- export ----------
bpy.ops.object.select_all(action='DESELECT')
arm.select_set(True); head.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', use_selection=True,
                          export_animations=True, export_animation_mode='ACTIONS', export_apply=False)
with open(OUT_GLB, 'rb') as fh: data = fh.read()
jlen = struct.unpack('<I', data[12:16])[0]
j = json.loads(data[20:20 + jlen])
print("GLB animations", [a.get('name') for a in j.get('animations', [])], "skins", len(j.get('skins', [])),
      "images", len(j.get('images', [])), "meshes", [m.get('name') for m in j.get('meshes', [])])

# ---------- preview renders (original texture) ----------
scene = bpy.context.scene
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 64
scene.render.resolution_x = 640; scene.render.resolution_y = 640
world = bpy.data.worlds.new("World"); scene.world = world; world.use_nodes = True
bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (0.85, 0.85, 0.85, 1); bg.inputs[1].default_value = 1.0
sun_d = bpy.data.lights.new("Sun", type='SUN'); sun_d.energy = 3.0
sun = bpy.data.objects.new("Sun", sun_d); scene.collection.objects.link(sun)
sun.rotation_euler = (math.radians(50), 0, math.radians(30))
cam_d = bpy.data.cameras.new("Cam"); cam = bpy.data.objects.new("Cam", cam_d)
scene.collection.objects.link(cam); scene.camera = cam
CENTER = Vector((0, 0, 0.44))
cam.location = CENTER + Vector((-1.5, -2.0, 0.35)).normalized() * 2.6 + Vector((0, 0, 0.1))
cam.rotation_euler = (CENTER - cam.location).to_track_quat('-Z', 'Y').to_euler()
for clip, f in [('idle', 0), ('hablar', 6)]:
    arm.animation_data.action = ACTIONS[clip]
    scene.frame_set(f)
    scene.render.filepath = os.path.join(RENDERS, "original_%s_f%02d.png" % (clip, f))
    bpy.ops.render.render(write_still=True)
    print("RENDERED", clip, f)
bpy.ops.wm.save_as_mainfile(filepath=BLEND)
print("SAVED", BLEND)
