"""Rebuild the rig from the cleaned parts: generated materials, exploded-view check, armature, skin weights,
four clips, GLB export and pose renders."""
import bpy, bmesh, math, os, json, struct, sys
from mathutils import Vector

sys.path.insert(0, r"C:\code\simiagente-3d\scripts")
import textures_lib as T

CLEAN = r"C:\code\simiagente-3d\source\parts_clean.blend"
OUT_GLB = r"C:\code\simiagente-3d\web\model\head_rigged.glb"
RENDERS = r"C:\code\simiagente-3d\renders\rig_v3"
BLEND = r"C:\code\simiagente-3d\source\head_rigged_v3.blend"
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
os.makedirs(RENDERS, exist_ok=True)

bpy.ops.wm.open_mainfile(filepath=CLEAN)
for o in list(bpy.data.objects):
    if o.type != 'MESH':
        bpy.data.objects.remove(o, do_unlink=True)
parts = {o.name: o for o in bpy.data.objects if o.type == 'MESH'}
print("PARTS", sorted(parts))
T.apply_materials(parts)

# ---------- scene for previews ----------
scene = bpy.context.scene
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 48
scene.render.resolution_x = 640; scene.render.resolution_y = 640
world = bpy.data.worlds.new("World"); scene.world = world; world.use_nodes = True
bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (0.85, 0.85, 0.85, 1); bg.inputs[1].default_value = 1.0
sun_d = bpy.data.lights.new("Sun", type='SUN'); sun_d.energy = 3.0
sun = bpy.data.objects.new("Sun", sun_d); scene.collection.objects.link(sun)
sun.rotation_euler = (math.radians(50), 0, math.radians(30))
cam_d = bpy.data.cameras.new("Cam"); cam = bpy.data.objects.new("Cam", cam_d)
scene.collection.objects.link(cam); scene.camera = cam
CENTER = Vector((0, 0, 0.44))


def aim(d, dist=2.6):
    cam.location = CENTER + Vector(d).normalized() * dist + Vector((0, 0, 0.1))
    cam.rotation_euler = (CENTER - cam.location).to_track_quat('-Z', 'Y').to_euler()


def shot(path):
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


# ---------- exploded check: every part pushed away from the head centre ----------
moved = {}
for name, o in parts.items():
    if name == 'rostro':
        continue
    cen = sum((v.co for v in o.data.vertices), Vector()) / len(o.data.vertices)
    d = cen - CENTER
    d = d.normalized() if d.length > 1e-6 else Vector((0, -1, 0))
    moved[name] = o.location.copy()
    o.location = o.location + d * 0.14
for vname, dv in (("front", (0, -1, 0.25)), ("side", (1, 0, 0.25))):
    aim(dv, 3.0); shot(os.path.join(RENDERS, "explode_%s.png" % vname))
for name, loc in moved.items():
    parts[name].location = loc
print("RENDERED explode")

# ---------- armature ----------
bpy.ops.object.armature_add(location=(0, 0, 0))
arm_obj = bpy.context.object; arm_obj.name = "Rig"; arm_obj.data.name = "RigData"
bpy.context.view_layer.objects.active = arm_obj
bpy.ops.object.mode_set(mode='EDIT')
eb = arm_obj.data.edit_bones
root = eb[0]; root.name = 'root'; root.head = (0, 0, 0); root.tail = (0, 0, 0.1)
BONES = [
    ('head', (0, 0, 0.12), (0, 0, 0.85), 'root'),
    ('jaw', (0, 0.12, 0.26), (0, -0.22, 0.2), 'head'),
    ('brow_L', (-0.18, -0.03, 0.78), (-0.18, -0.03, 0.9), 'head'),
    ('brow_R', (0.18, -0.03, 0.78), (0.18, -0.03, 0.9), 'head'),
    ('eye_L', (-0.10, -0.22, 0.58), (-0.10, -0.22, 0.66), 'head'),
    ('eye_R', (0.10, -0.22, 0.58), (0.10, -0.22, 0.66), 'head'),
    ('ear_L', (-0.34, 0.10, 0.48), (-0.46, 0.10, 0.48), 'head'),
    ('ear_R', (0.34, 0.10, 0.48), (0.46, 0.10, 0.48), 'head'),
    ('mustache', (0, -0.22, 0.30), (0, -0.30, 0.30), 'head'),
    ('nose', (0, -0.33, 0.40), (0, -0.42, 0.40), 'head'),
    ('whisk_L', (-0.30, 0.12, 0.66), (-0.46, 0.18, 0.62), 'head'),
    ('whisk_R', (0.30, 0.12, 0.66), (0.46, 0.18, 0.62), 'head'),
]
for name, h, t, par in BONES:
    b = eb.new(name); b.head = h; b.tail = t; b.parent = eb[par]
bpy.ops.object.mode_set(mode='OBJECT')
for pb in arm_obj.pose.bones:
    pb.rotation_mode = 'XYZ'

# ---------- skinning ----------
RIGID = {'cejas_L': 'brow_L', 'cejas_R': 'brow_R', 'ojo_L': 'eye_L', 'ojo_R': 'eye_R', 'oreja_L': 'ear_L',
         'oreja_R': 'ear_R', 'bigote': 'mustache', 'nariz': 'nose', 'boca': 'jaw',
         'trazo_bigote_L': 'whisk_L', 'trazo_bigote_R': 'whisk_R'}


def jaw_weight(z, y):
    a = min(max((0.33 - z) / 0.15, 0.0), 1.0)
    b = min(max((0.15 - y) / 0.20, 0.0), 1.0)
    return a * b


ATTACH_C = {'brow_L': (-0.18, -0.03, 0.82), 'brow_R': (0.18, -0.03, 0.82),
            'ear_L': (-0.34, 0.10, 0.48), 'ear_R': (0.34, 0.10, 0.48)}


def attach_weight(bone, x, y, z):
    c = ATTACH_C[bone]
    d = ((x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2) ** 0.5
    return max(0.0, 1.0 - d / 0.16) * 0.7


for name, obj in parts.items():
    obj.parent = arm_obj
    mod = obj.modifiers.new("Armature", 'ARMATURE'); mod.object = arm_obj
    if name == 'rostro':
        # skin follows the jaw below the mouth and lightly follows brows and ears, so moving them shows no cracks
        gr = {n: obj.vertex_groups.new(name=n) for n in ('head', 'jaw', 'brow_L', 'brow_R', 'ear_L', 'ear_R')}
        for v in obj.data.vertices:
            x, y, z = v.co
            ws = {'jaw': jaw_weight(z, y)}
            for bone in ('brow_L', 'brow_R', 'ear_L', 'ear_R'):
                ws[bone] = attach_weight(bone, x, y, z)
            for bone, w in ws.items():
                if w > 0: gr[bone].add([v.index], w, 'REPLACE')
            gr['head'].add([v.index], max(0.0, 1.0 - sum(ws.values())), 'REPLACE')
    elif name == 'bigote':
        # lower edge of the mustache moves with the jaw, upper part stays on the head
        hg = obj.vertex_groups.new(name='head'); jg = obj.vertex_groups.new(name='jaw')
        for v in obj.data.vertices:
            wj = jaw_weight(v.co.z, v.co.y)
            if wj > 0: jg.add([v.index], wj, 'REPLACE')
            hg.add([v.index], 1.0 - wj, 'REPLACE')
    else:
        g = obj.vertex_groups.new(name=RIGID[name])
        g.add([v.index for v in obj.data.vertices], 1.0, 'REPLACE')

# ---------- animation clips ----------
def reset_pose():
    for pb in arm_obj.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)


def new_action(name):
    reset_pose()
    if arm_obj.animation_data is None: arm_obj.animation_data_create()
    act = bpy.data.actions.new(name)
    arm_obj.animation_data.action = act
    return act


def K(bone, f, loc=None, rot=None, scl=None):
    pb = arm_obj.pose.bones[bone]
    if loc is not None: pb.location = loc; pb.keyframe_insert('location', frame=f)
    if rot is not None: pb.rotation_euler = rot; pb.keyframe_insert('rotation_euler', frame=f)
    if scl is not None: pb.scale = scl; pb.keyframe_insert('scale', frame=f)


Z = (0, 0, 0); ONE = (1, 1, 1)
# idle: slow head sway, blink, brows breathe
new_action('idle')
K('head', 0, rot=Z); K('head', 24, rot=(0, 0, 0.04)); K('head', 48, rot=Z)
for b in ('eye_L', 'eye_R'):
    K(b, 0, scl=ONE); K(b, 38, scl=ONE); K(b, 40, scl=(1, 0.1, 1)); K(b, 42, scl=ONE); K(b, 48, scl=ONE)
for b in ('brow_L', 'brow_R'):
    K(b, 0, loc=Z); K(b, 24, loc=(0, 0.01, 0)); K(b, 48, loc=Z)

# hablar: jaw opens and closes, slight nod
new_action('hablar')
for f, a in [(0, 0), (6, 0.35), (12, 0.05), (18, 0.35), (24, 0), (30, 0.3), (36, 0.05), (42, 0.35), (48, 0)]:
    K('jaw', f, rot=(a, 0, 0))
for f, a in [(0, 0), (12, 0.03), (24, 0), (36, 0.03), (48, 0)]:
    K('head', f, rot=(a, 0, 0))

# sorpresa: brows up a little, mouth open, eyes wide, ears lift
new_action('sorpresa')
for b in ('brow_L', 'brow_R'):
    K(b, 0, loc=Z); K(b, 8, loc=(0, 0.025, 0)); K(b, 28, loc=(0, 0.025, 0)); K(b, 36, loc=Z)
K('jaw', 0, rot=Z); K('jaw', 8, rot=(0.5, 0, 0)); K('jaw', 28, rot=(0.5, 0, 0)); K('jaw', 36, rot=Z)
for b in ('eye_L', 'eye_R'):
    K(b, 0, scl=ONE); K(b, 8, scl=(1, 1.25, 1)); K(b, 28, scl=(1, 1.25, 1)); K(b, 36, scl=ONE)
K('ear_L', 0, rot=Z); K('ear_L', 8, rot=(0, 0, 0.12)); K('ear_L', 28, rot=(0, 0, 0.12)); K('ear_L', 36, rot=Z)
K('ear_R', 0, rot=Z); K('ear_R', 8, rot=(0, 0, -0.12)); K('ear_R', 28, rot=(0, 0, -0.12)); K('ear_R', 36, rot=Z)

# feliz: squint, head wiggle, ears flap, whiskers twitch
new_action('feliz')
for b in ('eye_L', 'eye_R'):
    K(b, 0, scl=ONE); K(b, 8, scl=(1, 0.5, 1)); K(b, 40, scl=(1, 0.5, 1)); K(b, 48, scl=ONE)
for f, a in [(0, 0), (12, -0.06), (24, 0), (36, 0.06), (48, 0)]:
    K('head', f, rot=(0, 0, a))
for f, a in [(0, 0), (12, 0.1), (24, 0), (36, 0.1), (48, 0)]:
    K('ear_L', f, rot=(0, 0, a)); K('ear_R', f, rot=(0, 0, -a))
for f, a in [(0, 0), (6, 0.15), (12, 0), (18, -0.15), (24, 0), (30, 0.15), (36, 0), (42, -0.15), (48, 0)]:
    K('whisk_L', f, rot=(0, 0, a)); K('whisk_R', f, rot=(0, 0, -a))

ACTIONS = {a.name: a for a in bpy.data.actions}
arm_obj.animation_data.action = ACTIONS['idle']
reset_pose()
print("ACTIONS", list(ACTIONS.keys()))

for obj in parts.values():
    for p in obj.data.polygons: p.use_smooth = True
# ---------- export GLB ----------
bpy.ops.object.select_all(action='DESELECT')
arm_obj.select_set(True)
for obj in parts.values(): obj.select_set(True)
bpy.context.view_layer.objects.active = arm_obj
bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', use_selection=True,
                          export_animations=True, export_animation_mode='ACTIONS', export_apply=False)
with open(OUT_GLB, 'rb') as fh: data = fh.read()
jlen = struct.unpack('<I', data[12:16])[0]
j = json.loads(data[20:20 + jlen])
print("GLB animations", [a.get('name') for a in j.get('animations', [])], "skins", len(j.get('skins', [])),
      "images", len(j.get('images', [])), "materials", [m.get('name') for m in j.get('materials', [])])

# ---------- pose renders ----------
for clip, f in [('idle', 0), ('hablar', 6), ('sorpresa', 8), ('feliz', 12)]:
    arm_obj.animation_data.action = ACTIONS[clip]
    scene.frame_set(f)
    aim((-1.5, -2.0, 0.35), 2.6)
    shot(os.path.join(RENDERS, "rig_%s_f%02d.png" % (clip, f)))
    print("RENDERED", clip, f)
bpy.ops.wm.save_as_mainfile(filepath=BLEND)
print("SAVED", BLEND)
