"""Outlier vertices: in each pose the displacement of every vertex of the face against the mean displacement of its welded neighbours
(uniform Laplacian of the displacement). The biggest ones are listed with their rest position and bone weights, to fix the weights
of a vertex that jumps away from its surroundings."""
import math, sys
src = open(r"C:\code\simiagente-3d\scripts\exp_pulido.py", encoding="utf-8").read()
head = src.split("rows = []")[0].replace("P = [float(a) for a in args] if args else [0, 0.5, 0.04, 0.2, 0.1, 0.32]", "P = [0, .5, .04, .2, .1, .32]")
exec(compile(head, "h", "exec"))
names = [g.name for g in face.vertex_groups]
key = lambda c: (round(c.x, 4), round(c.y, 4), round(c.z, 4))
nb = {}
for p in me.polygons:
    for a in p.vertices:
        for b in p.vertices:
            if a != b: nb.setdefault(key(rest_c[a]), set()).add(key(rest_c[b]))
first = {}
for i, c in enumerate(rest_c): first.setdefault(key(c), i)
poses = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['sorpresa', 'miedo', 'feliz']
for nm in poses:
    reset(); arm.animation_data.action = bpy.data.actions[nm]; bpy.context.scene.frame_set(24); bpy.context.view_layer.update()
    a = max(0, arm.pose.bones['jaw'].matrix_basis.to_euler('XYZ').x); sx = arm.pose.bones['mouth'].scale.x
    keyvals(a, sx); bpy.context.view_layer.update(); c, n = cn()
    disp = {key(rest_c[i]): c[i] - rest_c[i] for i in range(len(c))}
    rows = []
    for k, ns in nb.items():
        if k[1] > -0.17: continue                 # the back of the cavity is where the upper and the lower wall meet: it has to stretch
        m = sum((disp[o] for o in ns), Vector()) / len(ns)
        rows.append(((disp[k] - m).length * 1000, k))
    rows.sort(reverse=True)
    print("ATIPICO", nm, [(round(r, 1), k) for r, k in rows[:6]])
    for r, k in rows[:3]:
        i = first[k]; w = {names[g.group]: round(g.weight, 2) for g in me.vertices[i].groups}
        print("   v%d %s w=%s" % (i, k, w))
