"""Spikes in the rim of the mouth: the largest second difference of the height of the boundary between the cavity and the skin along x
(a vertex that sits above or below the line of its neighbours), in the viewer poses. Millimetres; below ~1.5 it is not visible."""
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
def spikes(c):
    zmid = sum(c[v].z for v in bverts) / len(bverts); out = {}
    for lab, sel in (('lower', lambda v: c[v].z < zmid), ('upper', lambda v: c[v].z >= zmid)):
        vs = sorted([v for v in bverts if sel(v) and abs(c[v].x) < 0.06], key=lambda v: c[v].x)
        # one value per x: collapse duplicates
        xs, zs = [], []
        for v in vs:
            if xs and abs(c[v].x - xs[-1]) < 0.002: zs[-1] = (zs[-1] + c[v].z) / 2
            else: xs.append(c[v].x); zs.append(c[v].z)
        worst = 0.0; at = 0
        for i in range(1, len(zs) - 1):
            t = (xs[i] - xs[i - 1]) / max(1e-6, xs[i + 1] - xs[i - 1])
            d = abs(zs[i] - (zs[i - 1] * (1 - t) + zs[i + 1] * t)) * 1000
            if d > worst: worst, at = d, xs[i]
        out[lab] = (worst, at)
    return out
for nm, (a, sx, op, rnd, arc) in VIS.items():
    if nm in ('rest', 'fv', 'ltd', 'ss'): continue
    reset(); arm.animation_data.action = None
    for lb in CLOSED: arm.pose.bones[lb].location = CLOSED[lb] * (1 - op)
    arm.pose.bones['jaw'].rotation_mode = 'XYZ'; arm.pose.bones['jaw'].rotation_euler = (a, 0, 0)
    keyvals(a, sx, rnd, arc); bpy.context.view_layer.update(); c, n = cn(); s = spikes(c)
    print("PICO %-3s lower %.1f mm at x=%+.3f | upper %.1f mm at x=%+.3f" % (nm, s['lower'][0], s['lower'][1], s['upper'][0], s['upper'][1]))
