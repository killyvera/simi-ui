"""Experiment bench for the 'oval' shape key: regenerate it in memory with another profile and an optional smoothing of its
displacement field, then measure all the viewer poses (flipped faces, creases). Usage:
blender -b -P exp_oval.py -- profile min_ancho smooth_passes x_fin caida [fade]
  profile: sqrt (current), para (1-u^2), cos (cos^2), smooth passes: Laplacian passes on the delta field"""
import math, sys
src = open(r"C:\code\simiagente-3d\scripts\exp_pulido.py", encoding="utf-8").read()
head = src.split("rows = []")[0].replace("passes, alpha, x_in, x_out, z_lo, z_hi = int(P[0]), P[1], P[2], P[3], P[4], P[5]", "passes, alpha, x_in, x_out, z_lo, z_hi = 0, 0.5, 0.04, 0.2, 0.1, 0.32")
tail_run = src.split("rows = []")[1]
a = sys.argv[sys.argv.index('--') + 1:]
profile, min_a, sm_passes, x_fin, caida = a[0], float(a[1]), int(a[2]), float(a[3]), float(a[4])
fade = float(a[5]) if len(a) > 5 else 0.08
c0 = float(a[6]) if len(a) > 6 else 0.3
exec(compile(head.replace("P = [float(a) for a in args] if args else [0, 0.5, 0.04, 0.2, 0.1, 0.32]", "P = [0, .5, .04, .2, .1, .32]"), "head", "exec"))
# ---- regenerate the oval key
reset(); arm.animation_data.action = bpy.data.actions['idle']; bpy.context.scene.frame_set(0)
arm.pose.bones['jaw'].rotation_mode = 'XYZ'; arm.pose.bones['jaw'].rotation_euler = (0.45, 0, 0); bpy.context.view_layer.update()
posed, _ = cn()
cav = {i for i, m in enumerate(me.materials) if m and m.name == 'cavidad'}
cav_v = {v for p in me.polygons if p.material_index in cav for v in p.vertices}
zs = [posed[v].z for v in cav_v if posed[v].y < -0.15]
z_up, z_low = max(zs), min(zs); zc, hh = (z_up + z_low) / 2, (z_up - z_low) / 2
sk = keys['oval']; basis = keys['Basis']
delta = [Vector((0, 0, 0)) for _ in me.vertices]
for i, v in enumerate(me.vertices):
    Pp = posed[i]
    mx = 1 - sstep((abs(Pp.x) - x_fin) / caida); mz = 1 - sstep((abs(Pp.z - zc) - hh) / fade); my = 1 - sstep((Pp.y + 0.08) / 0.04)
    m = mx * mz * my
    if m <= 0: continue
    t = max(-1, min(1, (Pp.z - zc) / hh))
    u = (t - c0) / (1 - c0) if t > c0 else (t - c0) / (1 + c0)
    if profile == 'sqrt': s = math.sqrt(max(0, 1 - u * u))
    elif profile == 'para': s = 1 - u * u
    else: s = math.cos(u * math.pi / 2) ** 2
    g = min_a + (1 - min_a) * s
    delta[i] = Vector((-basis.data[i].co.x * m * (1 - g), 0, 0))
if sm_passes:
    nb = [set() for _ in me.vertices]
    for p in me.polygons:
        for x in p.vertices:
            for y in p.vertices:
                if x != y: nb[x].add(y)
    pos = {}
    for i, v in enumerate(me.vertices): pos.setdefault((round(v.co.x, 4), round(v.co.y, 4), round(v.co.z, 4)), []).append(i)
    for grp in pos.values():
        for x in grp:
            for y in grp:
                if x != y: nb[x].add(y)
    # opposite sides of the opening do not average with each other (upper and lower wall are separate surfaces) near the middle
    side = [(posed[i].z >= zc) for i in range(len(posed))]
    def ok(i, j): return not (abs(posed[i].x) < 0.075 and posed[i].y < -0.08 and abs(posed[i].z - zc) < hh + 0.02 and side[i] != side[j])
    for _ in range(sm_passes):
        new = []
        for i in range(len(delta)):
            ns = [j for j in nb[i] if ok(i, j)]
            if not ns: new.append(delta[i]); continue
            avg = sum((delta[j] for j in ns), Vector()) / len(ns)
            new.append(delta[i] * 0.4 + avg * 0.6)
        delta = new
for i in range(len(delta)): sk.data[i].co = basis.data[i].co + delta[i]
exec(compile("rows = []" + tail_run, "tail", "exec"))
print("OVALEXP %s min=%.2f smooth=%d x=%.2f/%.2f fade=%.2f -> flipped %d, crease mean %.2f, worst %.0f c0=%.2f" % (profile, min_a, sm_passes, x_fin, caida, fade, tf, tc, wc, c0))

def maxpose(label, jaw, lipy, cory, oval):
    reset(); arm.animation_data.action = bpy.data.actions['idle']; bpy.context.scene.frame_set(0); bpy.context.view_layer.update()
    arm.pose.bones['jaw'].rotation_mode = 'XYZ'; arm.pose.bones['jaw'].rotation_euler = (jaw, 0, 0)
    arm.pose.bones['lip_U'].location.y += lipy
    for c in ('corner_L', 'corner_R'): arm.pose.bones[c].location.y += cory
    keys['oval'].value = oval; keys['cerrar'].value = max(0, 1 - jaw / 0.04)
    bpy.context.view_layer.update(); return metrics(label)
mp = maxpose('max', 0.5, 0.04, 0.04, 1.0)
print("   MAXPOSE flipped %d crease %.1f worst %.0f" % (mp[1], mp[2], mp[3]))
