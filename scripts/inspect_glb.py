import bpy
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=r"C:\code\simiagente-3d\source\head_original.glb")
print("=== OBJECTS ===")
for o in bpy.data.objects:
    mats = [s.material.name if s.material else None for s in o.material_slots] if o.type == 'MESH' else ''
    print(o.name, o.type, "loc", tuple(round(x,3) for x in o.location), "dim", tuple(round(x,3) for x in o.dimensions), "parent", o.parent.name if o.parent else None, "mats", mats)
    if o.type == 'MESH':
        me = o.data
        print("   verts", len(me.vertices), "faces", len(me.polygons), "vgroups", [g.name for g in o.vertex_groups][:10], "shapekeys", (list(me.shape_keys.key_blocks.keys())[:10] if me.shape_keys else None))
print("=== MATERIALS ===")
for m in bpy.data.materials:
    print(m.name, "users", m.users)
print("=== ACTIONS ===", [a.name for a in bpy.data.actions])
print("=== IMAGES ===", [i.name for i in bpy.data.images])
print("=== SCENE ===", bpy.context.scene.frame_start, bpy.context.scene.frame_end, bpy.context.scene.render.engine)
