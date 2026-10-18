"""Close the remaining open skin holes (pinched brow outlines) with Blender's hole fill, then save the cleaned blend."""
import bpy, bmesh, sys
sys.path.insert(0, r"C:\code\simiagente-3d\scripts")
import segment_lib as S

CLEAN = r"C:\code\simiagente-3d\source\parts_clean.blend"
bpy.ops.wm.open_mainfile(filepath=CLEAN)
rostro = bpy.data.objects['rostro']

bm = bmesh.new(); bm.from_mesh(rostro.data); bm.edges.ensure_lookup_table()
open_edges = [e for e in bm.edges if e.is_boundary]
print("OPEN EDGES before", len(open_edges))
if open_edges:
    bmesh.ops.holes_fill(bm, edges=open_edges, sides=0)
bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
bm.to_mesh(rostro.data); rostro.data.update(); bm.free()
S.diagnose(rostro)
bpy.ops.wm.save_as_mainfile(filepath=CLEAN)
print("SAVED", CLEAN)
