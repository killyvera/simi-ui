"""Diagnostic: vertical gap of the mouth opening in the idle pose and in the closed-lips pose."""
import bpy
bpy.ops.wm.open_mainfile(filepath=r"C:\code\simiagente-3d\source\dr_simi_v5.blend")
arm = bpy.data.objects['Rig']
face = bpy.data.objects['cabeza_3']
cav = {i for i, m in enumerate(face.data.materials) if m and m.name == 'cavidad'}
def gap(label, action):
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
    arm.animation_data.action = bpy.data.actions[action] if action else None
    bpy.context.scene.frame_set(0); bpy.context.view_layer.update()
    ev = face.evaluated_get(bpy.context.evaluated_depsgraph_get()); me = ev.to_mesh()
    vs = {v for p in me.polygons if p.material_index in cav for v in p.vertices}
    zs = [me.vertices[v].co.z for v in vs if me.vertices[v].co.y < -0.19]
    front = [me.vertices[v].co for v in vs if me.vertices[v].co.y < -0.19 and abs(me.vertices[v].co.x) < 0.02]
    print("GAP %-10s front cavity verts %d z %.4f..%.4f  centre column z %.4f..%.4f" % (label, len(zs), min(zs), max(zs), min(c.z for c in front), max(c.z for c in front)))
    ev.to_mesh_clear()
gap('rest', None); gap('idle', 'idle'); gap('cerrada', 'boca_cerrada'); gap('v_mbp', 'v_mbp')
