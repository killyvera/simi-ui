"""Pose-by-pose quality of the face mesh around the mouth, emulating the viewer (web/index.html): jaw angle, lips between the closed
pose of the idle clip and the rest pose (VIS.open), and the shape keys oval, pucker, wide, cerrar, arco with the viewer's formulas.
Reports flipped faces, stretched edges and creases (angle between the normals of neighbouring faces) with positions."""
import bpy, math, sys
from mathutils import Vector
bpy.ops.wm.open_mainfile(filepath=r"C:\code\simiagente-3d\source\dr_simi_v5.blend")
arm = bpy.data.objects['Rig']; face = bpy.data.objects['cabeza_3']
keys = face.data.shape_keys.key_blocks
# the viewer's VIS (jaw rad, mouth scale x, open fraction, round, arc)
VIS = {
    'rest': dict(jaw=0.0, sx=1.0, open=0, round=0, arc=0), 'mbp': dict(jaw=0.0, sx=1.0, open=0, round=0, arc=0),
    'aa': dict(jaw=0.21, sx=1.08, open=1, round=0, arc=0), 'ee': dict(jaw=0.10, sx=1.16, open=1, round=0, arc=0),
    'oo': dict(jaw=0.11, sx=0.60, open=1, round=0.5, arc=1), 'uu': dict(jaw=0.07, sx=0.45, open=1, round=0, arc=0),
    'fv': dict(jaw=0.06, sx=1.20, open=0.6, round=0, arc=0), 'ltd': dict(jaw=0.07, sx=1.20, open=0.7, round=0, arc=0),
    'ss': dict(jaw=0.08, sx=1.30, open=0.7, round=0, arc=0),
}
VIS['oo_noarc'] = dict(VIS['oo'], arc=0); VIS['oo_noround'] = dict(VIS['oo'], round=0); VIS['oo_plain'] = dict(VIS['oo'], arc=0, round=0)
VIS['oo_nopuck'] = dict(VIS['oo'], sx=1.0)
VIS['oo_jaw0'] = dict(VIS['oo'], jaw=0.0, round=0, arc=0)
def reset():
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
    for k in keys:
        if k.name != 'Basis': k.value = 0
reset(); arm.animation_data.action = bpy.data.actions['idle']; bpy.context.scene.frame_set(0); bpy.context.view_layer.update()
CLOSED = {pb.name: pb.location.copy() for pb in arm.pose.bones if pb.name.startswith('lip_')}
LIPS = list(CLOSED)
def coords_normals():
    ev = face.evaluated_get(bpy.context.evaluated_depsgraph_get()); me = ev.to_mesh()
    c = [v.co.copy() for v in me.vertices]; n = [p.normal.copy() for p in me.polygons]
    ev.to_mesh_clear(); return c, n
def pose(name):
    v = VIS[name]; reset(); arm.animation_data.action = None
    for lb in LIPS: arm.pose.bones[lb].location = CLOSED[lb] * (1 - v['open'])
    arm.pose.bones['jaw'].rotation_mode = 'XYZ'; arm.pose.bones['jaw'].rotation_euler = (v['jaw'], 0, 0)
    a = v['jaw']
    pu = min(1, max(0, 1 - v['sx']) / 0.45); wi = min(1, max(0, v['sx'] - 1) / 0.3)
    keys['oval'].value = max(min(1, a / 0.45), v['round']); keys['arco'].value = v['arc']
    keys['pucker'].value = pu; keys['wide'].value = wi; keys['cerrar'].value = max(0, 1 - a / 0.04)
    bpy.context.view_layer.update()
    return coords_normals()
reset(); arm.animation_data.action = None
for lb in LIPS: arm.pose.bones[lb].location = CLOSED[lb]
bpy.context.view_layer.update(); rest_c, rest_n = coords_normals()
polys = [p.vertices[:] for p in face.data.polygons]
edge_faces = {}
for fi, vs in enumerate(polys):
    for i in range(len(vs)):
        e = tuple(sorted((vs[i], vs[(i + 1) % len(vs)]))); edge_faces.setdefault(e, []).append(fi)
def inreg(c): return abs(c.x) < 0.2 and -0.32 < c.y < -0.05 and 0.08 < c.z < 0.34
names = (sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []) or list(VIS)
for nm in names:
    c, n = pose(nm)
    flips = [(round(n[f].dot(rest_n[f]), 2), tuple(round(x, 3) for x in (sum((rest_c[v] for v in polys[f]), Vector()) / 3))) for f in range(len(polys))
             if inreg(rest_c[polys[f][0]]) and n[f].dot(rest_n[f]) < 0.0]
    creases = []
    for e, fs in edge_faces.items():
        if len(fs) == 2 and inreg(rest_c[e[0]]):
            ang = math.degrees(n[fs[0]].angle(n[fs[1]], 0.0))
            ang0 = math.degrees(rest_n[fs[0]].angle(rest_n[fs[1]], 0.0))
            creases.append((ang - ang0, tuple(round(x, 3) for x in ((c[e[0]] + c[e[1]]) * 0.5))))
    creases.sort(reverse=True)
    mean_cr = sum(max(0, x[0]) for x in creases) / max(1, len(creases))
    print("VISEMA %-5s flipped %2d | crease mean +%.1f deg, worst %s | " % (nm, len(flips), mean_cr, [(round(x[0]), x[1]) for x in creases[:3]]), "flips at", flips[:3])
