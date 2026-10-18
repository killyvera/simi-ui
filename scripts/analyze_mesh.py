import bpy, bmesh, os
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=r"C:\code\simiagente-3d\source\head_original.glb")
o = [x for x in bpy.data.objects if x.type == 'MESH'][0]
me = o.data
print("UV layers", [u.name for u in me.uv_layers])
print("bbox min", [round(v,3) for v in min((v.co for v in me.vertices), key=lambda c: 0)[:0]] if False else "")
xs=[v.co.x for v in me.vertices]; ys=[v.co.y for v in me.vertices]; zs=[v.co.z for v in me.vertices]
print("bbox x", round(min(xs),3), round(max(xs),3), "y", round(min(ys),3), round(max(ys),3), "z", round(min(zs),3), round(max(zs),3))
print("rot", tuple(round(r,3) for r in o.rotation_euler), "scale", tuple(round(s,3) for s in o.scale))
bm = bmesh.new(); bm.from_mesh(me)
bm.verts.ensure_lookup_table()
seen=set(); comps=[]
for v in bm.verts:
    if v.index in seen: continue
    stack=[v]; seen.add(v.index); comp=[]
    while stack:
        c=stack.pop(); comp.append(c)
        for e in c.link_edges:
            n=e.other_vert(c)
            if n.index not in seen:
                seen.add(n.index); stack.append(n)
    comps.append(comp)
print("connected components:", len(comps), "sizes", sorted([len(c) for c in comps], reverse=True)[:15])
img = bpy.data.images[0]
out = r"C:\code\simiagente-3d\source\texture_original.png"
img.filepath_raw = out; img.file_format = 'PNG'; img.save()
print("texture size", img.size[:], "saved", out)
