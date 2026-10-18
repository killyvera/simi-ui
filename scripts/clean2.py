"""Second cleaning pass: trim nose wings and the mouth interior from the skin, close skin holes,
regenerate the ears as clean domes (the cut ears had a flat skin slab attached), then re-render each part alone."""
import bpy, sys, os, math
import bmesh
from mathutils import Vector

sys.path.insert(0, r"C:\code\simiagente-3d\scripts")
import segment_lib as S

OUT = r"C:\code\simiagente-3d\renders\parts_check\after2"
os.makedirs(OUT, exist_ok=True)
CLEAN_BLEND = r"C:\code\simiagente-3d\source\parts_clean.blend"

MIN_ISLAND = {'bigote': 100, 'boca': 10, 'cejas_L': 20, 'cejas_R': 20, 'nariz': 100, 'ojo_L': 10, 'ojo_R': 10,
              'rostro': 120, 'trazo_bigote_L': 15, 'trazo_bigote_R': 15}


def boundary_loops(bm):
    seen = set(); loops = []
    for e0 in [e for e in bm.edges if e.is_boundary]:
        if e0 in seen: continue
        stack = [e0]; seen.add(e0); comp = []
        while stack:
            e = stack.pop(); comp.append(e)
            for v in e.verts:
                for ne in v.link_edges:
                    if ne.is_boundary and ne not in seen:
                        seen.add(ne); stack.append(ne)
        loops.append(comp)
    return loops


def trim(obj, keep_fn, label):
    bm = bmesh.new(); bm.from_mesh(obj.data); bm.faces.ensure_lookup_table()
    dele = [f for f in bm.faces if not keep_fn(f.calc_center_median())]
    bmesh.ops.delete(bm, geom=dele, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(obj.data); obj.data.update(); bm.free()
    print("TRIM %s: %d faces removed (%s)" % (obj.name, len(dele), label))


def make_ear_mesh(side):
    """Clean outward dome for one ear: half of a sphere, squashed and placed on the side of the head."""
    sx = -1.0 if side == 'L' else 1.0
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * 0.11, v.co.y * 0.12, v.co.z * 0.14))
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.x * sx < 0], context='VERTS')
    for v in bm.verts:
        v.co = v.co + Vector((0.42 * sx, 0.08, 0.48))
    me = bpy.data.meshes.new('oreja_%s_mesh' % side)
    bm.to_mesh(me); bm.free(); me.update()
    return me


def make_mouth_mesh():
    """Clean dark mouth: a flattened sphere that covers the closed mouth opening."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * 0.17, v.co.y * 0.07, v.co.z * 0.11))
    for v in bm.verts:
        v.co = v.co + Vector((0.0, -0.19, 0.225))
    me = bpy.data.meshes.new('boca_mesh')
    bm.to_mesh(me); bm.free(); me.update()
    return me


parts = S.load_and_split()
names = sorted(parts)

trim(parts['nariz'], lambda c: abs(c.x) < 0.16, "nose wings")
trim(parts['rostro'], lambda c: not (abs(c.x) < 0.2 and -0.33 < c.y < -0.12 and 0.1 < c.z < 0.33), "mouth interior")

for name in names:
    if name in ('oreja_L', 'oreja_R'):
        continue
    S.clean_part(parts[name], MIN_ISLAND[name])

bm = bmesh.new(); bm.from_mesh(parts['rostro'].data)
bm.edges.ensure_lookup_table(); bm.faces.ensure_lookup_table()
filled = 0
for loop in boundary_loops(bm):
    verts = {v for e in loop for v in e.verts}
    n = len(verts)
    cx = sum(v.co.x for v in verts) / n; cy = sum(v.co.y for v in verts) / n; cz = sum(v.co.z for v in verts) / n
    is_mouth = False  # the mouth is closed with skin; a clean mouth piece is generated on top
    if not is_mouth:
        bmesh.ops.holes_fill(bm, edges=loop, sides=0); filled += 1
    print("HOLE rostro edges=%d center=(%.2f,%.2f,%.2f) %s" % (len(loop), cx, cy, cz, "keep-mouth" if is_mouth else "filled"))
bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
bm.to_mesh(parts['rostro'].data); parts['rostro'].data.update(); bm.free()
print("FILLED rostro holes", filled)
S.clean_part(parts['rostro'], MIN_ISLAND['rostro'])

old_boca = parts['boca']; old_boca_mesh = old_boca.data
bpy.data.objects.remove(old_boca, do_unlink=True); bpy.data.meshes.remove(old_boca_mesh)
parts['boca'] = bpy.data.objects.new('boca', make_mouth_mesh())
bpy.context.collection.objects.link(parts['boca'])

for side in ('L', 'R'):
    old = parts['oreja_' + side]
    old_mesh = old.data
    bpy.data.objects.remove(old, do_unlink=True)
    bpy.data.meshes.remove(old_mesh)
    obj = bpy.data.objects.new('oreja_' + side, make_ear_mesh(side))
    bpy.context.collection.objects.link(obj)
    parts['oreja_' + side] = obj
    S.diagnose(obj)

PAL = [(0.95, 0.30, 0.30), (0.95, 0.60, 0.20), (0.95, 0.90, 0.25), (0.55, 0.90, 0.30),
       (0.25, 0.85, 0.55), (0.25, 0.80, 0.90), (0.30, 0.45, 0.95), (0.60, 0.35, 0.95),
       (0.90, 0.35, 0.85), (0.55, 0.30, 0.20), (0.95, 0.95, 0.95), (0.15, 0.15, 0.15)]
names = sorted(parts)
for i, name in enumerate(names):
    m = bpy.data.materials.new("chk_" + name); m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*PAL[i % len(PAL)], 1)
    parts[name].data.materials.clear(); parts[name].data.materials.append(m)
for name in names:
    if name not in ('oreja_L', 'oreja_R'):
        S.diagnose(parts[name])
bpy.ops.wm.save_as_mainfile(filepath=CLEAN_BLEND)
print("SAVED", CLEAN_BLEND)

scene = bpy.context.scene
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 24
scene.render.resolution_x = 400; scene.render.resolution_y = 400
world = bpy.data.worlds.new("World"); scene.world = world; world.use_nodes = True
bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (0.8, 0.8, 0.8, 1); bg.inputs[1].default_value = 1.0
sun_d = bpy.data.lights.new("Sun", type='SUN'); sun_d.energy = 3.0
sun = bpy.data.objects.new("Sun", sun_d); scene.collection.objects.link(sun)
sun.rotation_euler = (math.radians(50), 0, math.radians(30))
cam_d = bpy.data.cameras.new("Cam"); cam = bpy.data.objects.new("Cam", cam_d)
scene.collection.objects.link(cam); scene.camera = cam
center = Vector((0, 0, 0.44))
VIEWS = {"front": (0, -1, 0), "side": (1, 0, 0)}


def aim(d):
    cam.location = center + Vector(d) * 2.6 + Vector((0, 0, 0.1))
    cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()


def shot(path):
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


for name in names:
    for other in names:
        parts[other].hide_render = (other != name)
    for vname, d in VIEWS.items():
        aim(d); shot(os.path.join(OUT, "%s_%s.png" % (name, vname)))
    print("RENDERED isolated", name)
for other in names:
    parts[other].hide_render = False
for vname, d in VIEWS.items():
    aim(d); shot(os.path.join(OUT, "all_%s.png" % vname))
print("RENDERED all")
