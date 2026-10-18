"""Split the ORIGINAL head into separate objects by connected groups, without cutting or moving any face.
A group is a set of islands that touch each other (vertices within 0.0005); islands that touch nothing are their
own group. Because a group is a whole set of islands, splitting it off creates no new open edges:
the integrity check at the end compares faces, vertices, positions and open edges before and after."""
import bpy, bmesh, os, sys, math
from collections import Counter
from mathutils import Vector
from mathutils.kdtree import KDTree

sys.path.insert(0, r"C:\code\simiagente-3d\scripts")
import segment_lib as S

OUT_BLEND = r"C:\code\simiagente-3d\source\head_grupos.blend"
OUT_GLB = r"C:\code\simiagente-3d\source\head_grupos.glb"
RENDERS = r"C:\code\simiagente-3d\renders\grupos"
os.makedirs(RENDERS, exist_ok=True)
EPS = 0.0005

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=S.SRC)
src = [o for o in bpy.data.objects if o.type == 'MESH'][0]
me = src.data
NV, NF = len(me.vertices), len(me.polygons)
img = bpy.data.images[0]
W, H = img.size
px = img.pixels[:]
uvl = me.uv_layers.active.data


def sample(u, v):
    x = min(max(int(u * W), 0), W - 1); y = min(max(int(v * H), 0), H - 1)
    i = (y * W + x) * 4
    return px[i], px[i + 1], px[i + 2]


face_lab = []
for p in me.polygons:
    us = [uvl[li].uv for li in p.loop_indices]
    u = sum(q.x for q in us) / len(us); v = sum(q.y for q in us) / len(us)
    face_lab.append(S.label_face(S.cls(sample(u, v)), p.center.x, p.center.y, p.center.z))

# ---------- original integrity reference ----------
_ec = Counter()
for p in me.polygons:
    for k in range(len(p.vertices)):
        _ec[tuple(sorted((p.vertices[k], p.vertices[(k + 1) % len(p.vertices)])))] += 1
ref_open = sum(1 for c in _ec.values() if c == 1)
print("ORIGINAL open edges", ref_open)
ref_co = [v.co.copy() for v in me.vertices]

# ---------- 1. islands by edge connectivity ----------
bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
island = [-1] * NV
n_isl = 0
for v0 in bm.verts:
    if island[v0.index] >= 0: continue
    stack = [v0]; island[v0.index] = n_isl
    while stack:
        c = stack.pop()
        for e in c.link_edges:
            o = e.other_vert(c)
            if island[o.index] < 0:
                island[o.index] = n_isl; stack.append(o)
    n_isl += 1
bm.free()

# ---------- 2. groups: islands that touch within EPS ----------
parent = list(range(n_isl))


def find(a):
    while parent[a] != a:
        parent[a] = parent[parent[a]]; a = parent[a]
    return a


kd = KDTree(NV)
for i, co in enumerate(ref_co):
    kd.insert(co, i)
kd.balance()
for i, co in enumerate(ref_co):
    for (_c, j, dist) in kd.find_range(co, EPS):
        a, b = find(island[i]), find(island[j])
        if a != b:
            parent[a] = b
vert_group_root = [find(island[i]) for i in range(NV)]
roots = sorted(set(vert_group_root))
gid_of_root = {r: k for k, r in enumerate(roots)}
vert_group = [gid_of_root[r] for r in vert_group_root]
face_group = [vert_group[p.vertices[0]] for p in me.polygons]
G = len(roots)

# ---------- 3. name every group from its content and position ----------
names = {}
info = []
for g in range(G):
    fl = [face_lab[i] for i in range(NF) if face_group[i] == g]
    labs = Counter(fl)
    cen = sum((ref_co[i] for i in range(NV) if vert_group[i] == g), Vector()) / max(1, sum(1 for x in vert_group if x == g))
    dom = labs.most_common(1)[0][0] if labs else 'vacio'
    # an eye is a small island that sits in the skin: name it by the eye even if the skin faces outnumber it
    for eye in ('ojo_L', 'ojo_R'):
        if labs.get(eye, 0) > 0.2 * len(fl):
            dom = eye
    info.append((g, dom, cen, len(fl)))
    print("GROUPDBG", g, dom, len(fl), labs.most_common(5), "centre", round(cen.x, 2), round(cen.y, 2), round(cen.z, 2))
side = lambda c: 'L' if c.x < 0 else 'R'
used = Counter()
for g, dom, cen, nf in info:
    base = {'rostro': 'cabeza', 'bigote': 'bigote', 'cejas_L': 'cejas', 'cejas_R': 'cejas',
            'oreja_L': 'oreja', 'oreja_R': 'oreja', 'nariz': 'nariz', 'ojo_L': 'ojo', 'ojo_R': 'ojo',
            'trazo_bigote_L': 'cabello', 'trazo_bigote_R': 'cabello', 'boca': 'cabeza'}.get(dom, dom)
    if base == 'cabeza':
        nm = 'cabeza'
    elif base == 'nariz':
        nm = 'nariz'
    elif base == 'bigote':
        nm = 'bigote_' + side(cen)
    else:
        nm = base + '_' + side(cen)
    used[nm] += 1
    names[g] = nm
# number the repeated names (strands are sorted from top to bottom)
seen = Counter()
for g in sorted(names, key=lambda k: -info[k][2].z):
    nm = names[g]
    if used[nm] > 1:
        seen[nm] += 1
        names[g] = "%s_%d" % (nm, seen[nm])
print("GROUPS", G, sorted(names.values()))

# ---------- 4. one object per group: the faces of that group only (no cut, no move) ----------
objs = {}
for g in range(G):
    keep = {i for i in range(NF) if face_group[i] == g}
    obj = src.copy(); obj.data = me.copy(); obj.name = names[g]
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new(); bm.from_mesh(obj.data); bm.faces.ensure_lookup_table(); bm.verts.ensure_lookup_table()
    lay = bm.verts.layers.int.new('orig')
    for v in bm.verts:
        v[lay] = v.index
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keep], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    origs = [v[lay] for v in bm.verts]
    bm.to_mesh(obj.data); bm.free(); obj.data.update()
    obj.data.name = names[g] + "_mesh"
    objs[names[g]] = (obj, origs)
bpy.data.objects.remove(src, do_unlink=True)
bpy.data.meshes.remove(me)

# ---------- 5. integrity: nothing lost, nothing moved, no new open edges ----------
tot_v = sum(len(o.data.vertices) for o, _ in objs.values())
tot_f = sum(len(o.data.polygons) for o, _ in objs.values())
moved = 0; open_after = 0
for name, (o, origs) in objs.items():
    for k, v in enumerate(o.data.vertices):
        if (v.co - ref_co[origs[k]]).length > 1e-7: moved += 1
    m = o.data
    edge_count = Counter()
    for p in m.polygons:
        for k in range(len(p.vertices)):
            a, b = p.vertices[k], p.vertices[(k + 1) % len(p.vertices)]
            edge_count[tuple(sorted((a, b)))] += 1
    open_after += sum(1 for c in edge_count.values() if c == 1)
print("INTEGRITY verts %d (orig %d)  faces %d (orig %d)  moved %d  open edges %d" % (tot_v, NV, tot_f, NF, moved, open_after))
for name in sorted(objs):
    o = objs[name][0]
    print("OBJ %-14s faces=%5d verts=%5d" % (name, len(o.data.polygons), len(o.data.vertices)))

# ---------- 6. save + exploded preview on a gray background ----------
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', use_selection=True, export_apply=False)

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
offset = {}
for name, (o, origs) in objs.items():
    cen = sum((o.data.vertices[k].co for k in range(len(o.data.vertices))), Vector()) / max(1, len(o.data.vertices))
    d = cen - CENTER
    offset[name] = (d.normalized() * 0.12) if name != 'cabeza' and d.length > 1e-6 else Vector((0, 0, 0))


def aim(d, dist):
    cam.location = CENTER + Vector(d).normalized() * dist + Vector((0, 0, 0.1))
    cam.rotation_euler = (CENTER - cam.location).to_track_quat('-Z', 'Y').to_euler()


for name, (o, _) in objs.items():
    o.location = offset[name]
for vname, dv in (("explode_front", (0, -1, 0.25)), ("explode_side", (1, 0, 0.25))):
    aim(dv, 3.2)
    scene.render.filepath = os.path.join(RENDERS, vname + ".png")
    bpy.ops.render.render(write_still=True)
for name, (o, _) in objs.items():
    o.location = Vector((0, 0, 0))
aim((0, -1, 0.12), 1.9)
scene.render.filepath = os.path.join(RENDERS, "assembled_front.png")
bpy.ops.render.render(write_still=True)
print("RENDERED grupos")
