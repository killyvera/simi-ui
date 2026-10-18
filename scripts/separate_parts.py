import bpy, bmesh, math
from mathutils import Vector
from collections import Counter

SRC = r"C:\code\simiagente-3d\source\head_original.glb"
RENDERS = r"C:\code\simiagente-3d\renders\parts"
BLEND = r"C:\code\simiagente-3d\source\parts.blend"

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
src = [x for x in bpy.data.objects if x.type == 'MESH'][0]
me = src.data
img = bpy.data.images[0]
W, H = img.size
px = img.pixels[:]
uvl = me.uv_layers.active.data

def sample(u, v):
    x = min(max(int(u * W), 0), W - 1); y = min(max(int(v * H), 0), H - 1)
    i = (y * W + x) * 4
    return px[i], px[i + 1], px[i + 2]

def cls(c):
    r, g, b = c
    L = 0.3 * r + 0.59 * g + 0.11 * b
    if L < 0.25: return 'dark'
    if min(r, g, b) > 0.75: return 'white'
    if r > 0.55 and g < 0.35 and b < 0.35: return 'red'
    return 'orange'

def label_face(c, x, y, z):
    ax = abs(x); side = 'L' if x < 0 else 'R'
    if c == 'white':
        if z > 0.6 and ax > 0.04: return 'cejas_' + side
        return 'bigote'
    if c == 'dark':
        if y > 0.0 and ax > 0.25: return 'trazo_bigote_' + side
        if y < -0.15 and 0.45 < z < 0.7 and 0.03 < ax < 0.2: return 'ojo_' + side
        if y < -0.25 and ax < 0.25 and 0.25 < z < 0.42: return 'nariz'
        if y < 0 and z < 0.4: return 'boca'
        return 'trazo_bigote_' + side
    if c == 'red':
        return 'boca'
    # orange: skin, nose and ears
    if ax > 0.33 and -0.1 < y < 0.35 and 0.33 < z < 0.67: return 'oreja_' + side
    if y < -0.33 and ax < 0.16 and 0.3 < z < 0.55: return 'nariz'
    return 'rostro'

uv_faces = []
labels = []
for i, p in enumerate(me.polygons):
    us = [uvl[li].uv for li in p.loop_indices]
    u = sum(q.x for q in us) / len(us); v = sum(q.y for q in us) / len(us)
    c = cls(sample(u, v))
    labels.append(label_face(c, p.center.x, p.center.y, p.center.z))

print("LABEL COUNTS", dict(Counter(labels)))

groups = {}
for i, lab in enumerate(labels):
    groups.setdefault(lab, []).append(i)

orig_mat = me.materials[0] if len(me.materials) else None
parts = []
for name, idxs in sorted(groups.items()):
    obj = src.copy()
    obj.data = me.copy()
    obj.name = name
    bpy.context.collection.objects.link(obj)
    keep = set(idxs)
    bm = bmesh.new(); bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    dele = [f for f in bm.faces if f.index not in keep]
    bmesh.ops.delete(bm, geom=dele, context='FACES')
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bm.to_mesh(obj.data); bm.free()
    obj.data.name = name + "_mesh"
    parts.append(obj)
    xs = [v.co.x for v in obj.data.vertices]; ys = [v.co.y for v in obj.data.vertices]; zs = [v.co.z for v in obj.data.vertices]
    print("PART %-18s faces=%5d verts=%5d x[%.2f,%.2f] y[%.2f,%.2f] z[%.2f,%.2f]" % (name, len(obj.data.polygons), len(obj.data.vertices), min(xs), max(xs), min(ys), max(ys), min(zs), max(zs)))

bpy.data.objects.remove(src, do_unlink=True)

# debug colours per part for a readable preview
palette = {
    'rostro': (0.95, 0.75, 0.55), 'nariz': (0.95, 0.35, 0.15), 'oreja_L': (0.2, 0.7, 0.3), 'oreja_R': (0.2, 0.7, 0.3),
    'ojo_L': (0.05, 0.05, 0.6), 'ojo_R': (0.05, 0.05, 0.6), 'cejas_L': (0.9, 0.9, 0.1), 'cejas_R': (0.9, 0.9, 0.1),
    'bigote': (0.9, 0.2, 0.9), 'trazo_bigote_L': (0.1, 0.9, 0.9), 'trazo_bigote_R': (0.1, 0.9, 0.9), 'boca': (0.8, 0.0, 0.0),
}
for obj in parts:
    m = bpy.data.materials.new("dbg_" + obj.name)
    m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*palette.get(obj.name, (0.5, 0.5, 0.5)), 1)
    obj.data.materials.clear(); obj.data.materials.append(m)

scene = bpy.context.scene
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 48
scene.render.resolution_x = 640; scene.render.resolution_y = 640
world = bpy.data.worlds.new("World"); scene.world = world; world.use_nodes = True
bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (0.85, 0.85, 0.85, 1); bg.inputs[1].default_value = 1.0
sun_data = bpy.data.lights.new("Sun", type='SUN'); sun_data.energy = 3.0
sun = bpy.data.objects.new("Sun", sun_data); scene.collection.objects.link(sun); sun.rotation_euler = (math.radians(50), 0, math.radians(30))
cam_data = bpy.data.cameras.new("Cam"); cam = bpy.data.objects.new("Cam", cam_data); scene.collection.objects.link(cam); scene.camera = cam
center = Vector((0, 0, 0.44))
for name, d in [("front", (0, -1, 0)), ("side", (1, 0, 0))]:
    cam.location = center + Vector(d) * 2.6 + Vector((0, 0, 0.1))
    cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = RENDERS + "\\" + name + ".png"
    bpy.ops.render.render(write_still=True)
    print("RENDERED", name)
bpy.ops.wm.save_as_mainfile(filepath=BLEND)
print("SAVED", BLEND)
