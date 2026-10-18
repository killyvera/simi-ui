"""Clean every part, close the skin holes left by the cut-outs, re-render each part alone and save the cleaned blend."""
import bpy, sys, os, math
import bmesh
from mathutils import Vector

sys.path.insert(0, r"C:\code\simiagente-3d\scripts")
import segment_lib as S

STAGE = "after"
OUT = os.path.join(r"C:\code\simiagente-3d\renders\parts_check", STAGE)
os.makedirs(OUT, exist_ok=True)
CLEAN_BLEND = r"C:\code\simiagente-3d\source\parts_clean.blend"

# smallest island (in faces) that is kept as a real piece of each part; smaller islands are stray fragments
MIN_ISLAND = {'bigote': 30, 'boca': 10, 'cejas_L': 20, 'cejas_R': 20, 'nariz': 40, 'ojo_L': 10, 'ojo_R': 10,
              'oreja_L': 30, 'oreja_R': 30, 'rostro': 40, 'trazo_bigote_L': 15, 'trazo_bigote_R': 15}


def boundary_loops(bm):
    """Groups of connected open-boundary edges (each group is one hole)."""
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


parts = S.load_and_split()
names = sorted(parts)
for name in names:
    S.clean_part(parts[name], MIN_ISLAND[name])

# close the skin where brows, eyes, nose and ears were cut out; keep the mouth open (the boca piece sits there)
bm = bmesh.new(); bm.from_mesh(parts['rostro'].data)
bm.edges.ensure_lookup_table(); bm.faces.ensure_lookup_table()
filled = 0
for loop in boundary_loops(bm):
    verts = {v for e in loop for v in e.verts}
    n = len(verts)
    cx = sum(v.co.x for v in verts) / n; cy = sum(v.co.y for v in verts) / n; cz = sum(v.co.z for v in verts) / n
    is_mouth = abs(cx) < 0.2 and cy < -0.1 and cz < 0.35
    print("HOLE rostro edges=%d center=(%.2f,%.2f,%.2f) %s" % (len(loop), cx, cy, cz, "keep-mouth" if is_mouth else "fill"))
    if not is_mouth:
        bmesh.ops.holes_fill(bm, edges=loop, sides=0); filled += 1
bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
bm.to_mesh(parts['rostro'].data); parts['rostro'].data.update(); bm.free()
print("FILLED rostro holes", filled)

PAL = [(0.95, 0.30, 0.30), (0.95, 0.60, 0.20), (0.95, 0.90, 0.25), (0.55, 0.90, 0.30),
       (0.25, 0.85, 0.55), (0.25, 0.80, 0.90), (0.30, 0.45, 0.95), (0.60, 0.35, 0.95),
       (0.90, 0.35, 0.85), (0.55, 0.30, 0.20), (0.95, 0.95, 0.95), (0.15, 0.15, 0.15)]
for i, name in enumerate(names):
    m = bpy.data.materials.new("chk_" + name); m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*PAL[i % len(PAL)], 1)
    parts[name].data.materials.clear(); parts[name].data.materials.append(m)
for name in names:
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
