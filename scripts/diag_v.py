"""V shape of the lower rim of the mouth in the expressions: height of the rim at x = 0, +-0.03 and +-0.06. A round (U) rim is flat around
the centre (the three first within 2-3 mm); a V falls linearly towards the centre. depth = mean(z at +-0.03) - z(0), in millimetres."""
import math
src = open(r"C:\code\simiagente-3d\scripts\exp_pulido.py", encoding="utf-8").read()
head = src.split("rows = []")[0].replace("P = [float(a) for a in args] if args else [0, 0.5, 0.04, 0.2, 0.1, 0.32]", "P = [0, .5, .04, .2, .1, .32]")
exec(compile(head, "h", "exec"))
cav = {i for i, m in enumerate(me.materials) if m and m.name in ('cavidad', 'boca')}
ef = {}
for p in me.polygons:
    for e in p.edge_keys: ef.setdefault(e, []).append(p.material_index in cav)
bverts = set()
for e, fl in ef.items():
    if len(fl) == 2 and fl[0] != fl[1]: bverts.update(e)
def lowz(c, x0):
    zmid = sum(c[v].z for v in bverts) / len(bverts)
    vs = [v for v in bverts if c[v].z < zmid and abs(c[v].x - x0) < 0.012]
    return min(c[v].z for v in vs) if vs else None
def report(label, c):
    z0, zl, zr, z6l, z6r = lowz(c, 0), lowz(c, -0.03), lowz(c, 0.03), lowz(c, -0.06), lowz(c, 0.06)
    if None in (z0, zl, zr): print("VDEPTH %-16s n/a" % label); return
    print("VDEPTH %-16s depth %.1f mm | z(0) %.3f z(+-.03) %.3f z(+-.06) %.3f" % (label, ((zl + zr) / 2 - z0) * 1000, z0, (zl + zr) / 2, ((z6l or 0) + (z6r or 0)) / 2))
for nm in ['feliz', 'sorpresa', 'miedo', 'asco', 'enojado', 'boca_larga']:
    reset(); arm.animation_data.action = bpy.data.actions[nm]; bpy.context.scene.frame_set(24); bpy.context.view_layer.update()
    a = max(0, arm.pose.bones['jaw'].matrix_basis.to_euler('XYZ').x); sx = arm.pose.bones['mouth'].scale.x
    keyvals(a, sx); bpy.context.view_layer.update(); c, n = cn(); report(nm, c)
for nm in ['aa', 'ee']:
    a, sx, op, rnd, arc = VIS[nm]; reset(); arm.animation_data.action = None
    for lb in CLOSED: arm.pose.bones[lb].location = CLOSED[lb] * (1 - op)
    arm.pose.bones['jaw'].rotation_mode = 'XYZ'; arm.pose.bones['jaw'].rotation_euler = (a, 0, 0)
    keyvals(a, sx, rnd, arc); bpy.context.view_layer.update(); c, n = cn(); report('v_' + nm, c)
