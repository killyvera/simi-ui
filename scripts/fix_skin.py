"""Fix the skin: drop inward-facing stray faces, close the remaining cut-out holes with fans
(brows, eyes, nose, mouth), recalc normals and drop tiny islands. Overwrites source/parts_clean.blend."""
import bpy, bmesh, sys, os, math
from mathutils import Vector

sys.path.insert(0, r"C:\code\simiagente-3d\scripts")
import segment_lib as S

CLEAN = r"C:\code\simiagente-3d\source\parts_clean.blend"
HEAD = Vector((0, 0, 0.44))

bpy.ops.wm.open_mainfile(filepath=CLEAN)
rostro = bpy.data.objects['rostro']

bm = bmesh.new(); bm.from_mesh(rostro.data); bm.faces.ensure_lookup_table()
inward = [f for f in bm.faces if f.normal.dot(f.calc_center_median() - HEAD) < 0]
print("INWARD faces", len(inward), "of", len(bm.faces))
bmesh.ops.delete(bm, geom=inward, context='FACES')
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
bm.edges.ensure_lookup_table()


def boundary_groups(bm):
    seen = set(); groups = []
    for e0 in [e for e in bm.edges if e.is_boundary]:
        if e0 in seen: continue
        stack = [e0]; seen.add(e0); comp = []
        while stack:
            e = stack.pop(); comp.append(e)
            for v in e.verts:
                for ne in v.link_edges:
                    if ne.is_boundary and ne not in seen:
                        seen.add(ne); stack.append(ne)
        groups.append(comp)
    return groups


def ordered_loop(group):
    adj = {}
    for e in group:
        a, b = e.verts
        adj.setdefault(a, []).append(b); adj.setdefault(b, []).append(a)
    if any(len(n) != 2 for n in adj.values()):
        return None
    start = next(iter(adj)); order = [start]; prev = None; cur = start
    while True:
        nxt = [n for n in adj[cur] if n is not prev]
        if not nxt: return None
        nxt = nxt[0]
        if nxt is start: break
        order.append(nxt); prev, cur = cur, nxt
        if len(order) > len(adj): return None
    return order if len(order) == len(adj) else None


closed = 0; skipped = 0
for group in boundary_groups(bm):
    order = ordered_loop(group)
    if order is None or len(order) < 3:
        skipped += 1; continue
    c = sum((v.co for v in order), Vector()) / len(order)
    cv = bm.verts.new(c)
    for i in range(len(order)):
        a = order[i]; b = order[(i + 1) % len(order)]
        try:
            bm.faces.new((cv, a, b))
        except ValueError:
            pass
    closed += 1
bm.faces.ensure_lookup_table()
bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
bm.to_mesh(rostro.data); rostro.data.update(); bm.free()
print("FAN-CLOSED loops", closed, "skipped (pinched)", skipped)

S.clean_part(rostro, 120)
S.diagnose(rostro)
bpy.ops.wm.save_as_mainfile(filepath=CLEAN)
print("SAVED", CLEAN)
