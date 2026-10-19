"""Experiment bench: polish the skin weights around the mouth in memory (Laplacian passes on every bone weight) and measure the
quality of all the viewer poses (visemes and expressions): flipped faces and creases between neighbouring faces.
Usage: blender -b -P exp_pulido.py -- passes alpha x_in x_out z_lo z_hi    (passes 0 = no polish)"""
import bpy, math, sys
from mathutils import Vector
bpy.ops.wm.open_mainfile(filepath=r"C:\code\simiagente-3d\source\dr_simi_v5.blend")
arm = bpy.data.objects['Rig']; face = bpy.data.objects['cabeza_3']; me = face.data
keys = me.shape_keys.key_blocks
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
P = [float(a) for a in args] if args else [0, 0.5, 0.04, 0.2, 0.1, 0.32]
passes, alpha, x_in, x_out, z_lo, z_hi = int(P[0]), P[1], P[2], P[3], P[4], P[5]
def sstep(t):
    t = max(0.0, min(1.0, t)); return t * t * (3 - 2 * t)
# ---- polish the weights in memory
if passes > 0:
    names = [g.name for g in face.vertex_groups]
    W = [{g.group: g.weight for g in v.groups} for v in me.vertices]
    nb = [set() for _ in me.vertices]
    for p in me.polygons:
        for a in p.vertices:
            for b in p.vertices:
                if a != b: nb[a].add(b)
    # weld neighbours of coincident vertices
    pos = {}
    for i, v in enumerate(me.vertices): pos.setdefault((round(v.co.x, 4), round(v.co.y, 4), round(v.co.z, 4)), []).append(i)
    for grp in pos.values():
        for a in grp:
            for b in grp:
                if a != b: nb[a].add(b)
    mask = []
    for v in me.vertices:
        c = v.co
        mx = sstep((abs(c.x) - x_in) / 0.03) * (1 - sstep((abs(c.x) - x_out) / 0.04))
        mz = sstep((c.z - z_lo) / 0.03) * (1 - sstep((c.z - z_hi) / 0.03))
        my = 1 - sstep((c.y + 0.10) / 0.04)
        mask.append(mx * mz * my)
    for _ in range(passes):
        new = []
        for i in range(len(W)):
            m = mask[i] * alpha
            if m <= 0 or not nb[i]: new.append(W[i]); continue
            acc = {}
            for j in nb[i]:
                for g, w in W[j].items(): acc[g] = acc.get(g, 0) + w / len(nb[i])
            keysg = set(W[i]) | set(acc)
            new.append({g: (1 - m) * W[i].get(g, 0) + m * acc.get(g, 0) for g in keysg})
        W = new
    for vg in face.vertex_groups:
        vg.remove(list(range(len(me.vertices))))
    for i, w in enumerate(W):
        tot = sum(w.values()) or 1
        for g, val in w.items():
            if val / tot > 1e-4: face.vertex_groups[g].add([i], val / tot if tot > 1.0 else val, 'REPLACE')
def reset():
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
    for k in keys:
        if k.name != 'Basis': k.value = 0
reset(); arm.animation_data.action = bpy.data.actions['idle']; bpy.context.scene.frame_set(0); bpy.context.view_layer.update()
CLOSED = {pb.name: pb.location.copy() for pb in arm.pose.bones if pb.name.startswith('lip_')}
def cn():
    ev = face.evaluated_get(bpy.context.evaluated_depsgraph_get()); m = ev.to_mesh()
    c = [v.co.copy() for v in m.vertices]; n = [p.normal.copy() for p in m.polygons]; ev.to_mesh_clear(); return c, n
reset(); arm.animation_data.action = None
for lb in CLOSED: arm.pose.bones[lb].location = CLOSED[lb]
bpy.context.view_layer.update(); rest_c, rest_n = cn()
polys = [p.vertices[:] for p in me.polygons]; edge_faces = {}
for fi, vs in enumerate(polys):
    for i in range(len(vs)):
        edge_faces.setdefault(tuple(sorted((vs[i], vs[(i + 1) % len(vs)]))), []).append(fi)
def inreg(c): return abs(c.x) < 0.2 and -0.32 < c.y < -0.05 and 0.08 < c.z < 0.34
VIS = {'rest': (0, 1, 0, 0, 0), 'aa': (.21, 1.08, 1, 0, 0), 'ee': (.10, 1.16, 1, 0, 0), 'oo': (.11, .6, 1, .5, 1), 'uu': (.07, .45, 1, 0, 0),
       'fv': (.06, 1.2, .6, 0, 0), 'ltd': (.07, 1.2, .7, 0, 0), 'ss': (.08, 1.3, .7, 0, 0)}
EXPR = ['feliz', 'triste', 'enojado', 'sorpresa', 'miedo', 'asco', 'pensativo', 'guino', 'boca_o', 'boca_larga', 'boca_corta', 'sonrisa_cerrada']
def keyvals(a, sx, rnd=0, arc=0):
    keys['oval'].value = max(min(1, a / 0.45), rnd); keys['arco'].value = arc
    keys['pucker'].value = min(1, max(0, 1 - sx) / 0.45); keys['wide'].value = min(1, max(0, sx - 1) / 0.3)
    keys['cerrar'].value = max(0, 1 - a / 0.04)
    _pu = min(1, max(0, 1 - sx) / 0.45); _op = min(1, a / 0.45)
    if 'abierto' in keys: keys['abierto'].value = _op * (1 - _pu); keys['abierto_pu'].value = _op * _pu
def metrics(label):
    c, n = cn()
    fl = [f for f in range(len(polys)) if inreg(rest_c[polys[f][0]]) and rest_c[polys[f][0]].y < -0.19 and n[f].dot(rest_n[f]) < 0]   # only the visible front faces
    cr = []
    for e, fs in edge_faces.items():
        if len(fs) == 2 and inreg(rest_c[e[0]]) and rest_c[e[0]].y < -0.19:
            cr.append(math.degrees(n[fs[0]].angle(n[fs[1]], 0)) - math.degrees(rest_n[fs[0]].angle(rest_n[fs[1]], 0)))
    cr.sort(reverse=True); mean = sum(max(0, x) for x in cr) / len(cr)
    return label, len(fl), mean, cr[0]
rows = []
for nm, (a, sx, op, rnd, arc) in VIS.items():
    reset(); arm.animation_data.action = None
    for lb in CLOSED: arm.pose.bones[lb].location = CLOSED[lb] * (1 - op)
    arm.pose.bones['jaw'].rotation_mode = 'XYZ'; arm.pose.bones['jaw'].rotation_euler = (a, 0, 0)
    keyvals(a, sx, rnd, arc); bpy.context.view_layer.update(); rows.append(metrics('v_' + nm))
for nm in EXPR:
    reset(); arm.animation_data.action = bpy.data.actions[nm]; bpy.context.scene.frame_set(24); bpy.context.view_layer.update()
    jb = arm.pose.bones['jaw']; a = max(0, jb.matrix_basis.to_euler('XYZ').x); sx = arm.pose.bones['mouth'].scale.x
    keyvals(a, sx); bpy.context.view_layer.update(); rows.append(metrics(nm))
tf = sum(r[1] for r in rows); tc = sum(r[2] for r in rows) / len(rows); wc = max(r[3] for r in rows)
print("PULIDO passes=%d alpha=%.2f x=%.2f..%.2f z=%.2f..%.2f -> flipped total %d, crease mean %.2f, worst %.0f" % (passes, alpha, x_in, x_out, z_lo, z_hi, tf, tc, wc))
if '--detalle' in sys.argv or len(args) == 0:
    for r in rows: print("   %-16s flipped %2d crease mean %.1f worst %.0f" % r)
