"""Close the seams of every group object: weld the vertices that were only duplicated at the seams,
then cap each open boundary with a hole fill, so no piece shows a hole when it is pulled apart.
Input: source/head_grupos.blend (lossless split). Output: source/head_grupos_cerrado.blend + previews."""
import bpy, bmesh, os, math
from collections import Counter
from mathutils import Vector

IN_BLEND = r"C:\code\simiagente-3d\source\head_grupos.blend"
OUT_BLEND = r"C:\code\simiagente-3d\source\head_grupos_cerrado.blend"
OUT_GLB = r"C:\code\simiagente-3d\source\head_grupos_cerrado.glb"
RENDERS = r"C:\code\simiagente-3d\renders\grupos_cerrado"
os.makedirs(RENDERS, exist_ok=True)

bpy.ops.wm.open_mainfile(filepath=IN_BLEND)
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
print("OBJECTS", len(meshes))

tot_before = Counter(); tot_after = Counter()
for o in meshes:
    bm = bmesh.new(); bm.from_mesh(o.data)
    bm.verts.ensure_lookup_table(); bm.edges.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    open0 = sum(1 for e in bm.edges if e.is_boundary)
    v0 = len(bm.verts)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-6)
    open1 = sum(1 for e in bm.edges if e.is_boundary)
    bm.edges.ensure_lookup_table()
    edges = [e for e in bm.edges if e.is_boundary]
    filled = 0
    if edges:
        res = bmesh.ops.holes_fill(bm, edges=edges, sides=0)
        filled = len(res.get('faces', []))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    open2 = sum(1 for e in bm.edges if e.is_boundary)
    bm.to_mesh(o.data); o.data.update(); bm.free()
    print("CLOSE %-14s verts %5d -> %5d  open edges %5d -> %5d (welded) -> %4d (capped, %d new faces)" % (
        o.name, v0, len(o.data.vertices), open0, open1, open2, filled))
    tot_before['open'] += open0; tot_after['open'] += open2
    tot_before['faces'] += len(o.data.polygons)

bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', use_selection=True, export_apply=False)
print("TOTAL open edges before %d after %d" % (tot_before['open'], tot_after['open']))

# ---------- previews ----------
scene = bpy.context.scene
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 32
scene.render.resolution_x = 560; scene.render.resolution_y = 560
if scene.world is None: scene.world = bpy.data.worlds.new("World")
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (0.55, 0.56, 0.58, 1); bg.inputs[1].default_value = 1.0
sun_d = bpy.data.lights.new("Sun", type='SUN'); sun_d.energy = 3.0
sun = bpy.data.objects.new("Sun", sun_d); scene.collection.objects.link(sun)
sun.rotation_euler = (math.radians(50), 0, math.radians(30))
cam_d = bpy.data.cameras.new("Cam"); cam = bpy.data.objects.new("Cam", cam_d); scene.collection.objects.link(cam); scene.camera = cam
CENTER = Vector((0, 0, 0.44))


def aim(d, dist):
    cam.location = CENTER + Vector(d).normalized() * dist + Vector((0, 0, 0.1))
    cam.rotation_euler = (CENTER - cam.location).to_track_quat('-Z', 'Y').to_euler()


base = {}
for o in meshes:
    cen = sum((v.co for v in o.data.vertices), Vector()) / max(1, len(o.data.vertices))
    d = cen - CENTER
    base[o.name] = d.normalized() * 0.12 if (o.name != 'cabeza' and d.length > 1e-6) else Vector((0, 0, 0))
for o in meshes:
    o.location = base[o.name]
for vname, dv in (("explode_front", (0, -1, 0.25)), ("explode_side", (1, 0, 0.25))):
    aim(dv, 3.2)
    scene.render.filepath = os.path.join(RENDERS, vname + ".png")
    bpy.ops.render.render(write_still=True)
for o in meshes:
    o.location = Vector((0, 0, 0))
aim((0, -1, 0.12), 1.9)
scene.render.filepath = os.path.join(RENDERS, "assembled_front.png")
bpy.ops.render.render(write_still=True)
print("RENDERED cerrado")
