"""Shared helpers: split the original Tripo head into named parts, diagnose and clean them.
Used by check_parts.py (inspection renders) and the rig build scripts.
"""
import bpy
import bmesh
from collections import Counter

SRC = r"C:\code\simiagente-3d\source\head_original.glb"


def cls(c):
    """Classify a texture colour sample into a coarse class."""
    r, g, b = c
    L = 0.3 * r + 0.59 * g + 0.11 * b
    if L < 0.25: return 'dark'
    if min(r, g, b) > 0.75: return 'white'
    if r > 0.55 and g < 0.35 and b < 0.35: return 'red'
    return 'orange'


def label_face(c, x, y, z):
    """Name the element a face belongs to, from its texture class and position in the head."""
    ax = abs(x); side = 'L' if x < 0 else 'R'
    if c == 'white':
        if z > 0.6 and ax > 0.04: return 'cejas_' + side
        return 'bigote'
    if c == 'dark':
        if y > 0.0 and ax > 0.25: return 'trazo_bigote_' + side
        if y < -0.15 and 0.45 < z < 0.7 and 0.03 < ax < 0.2: return 'ojo_' + side
        if y < -0.25 and ax < 0.25 and 0.25 < z < 0.42: return 'nariz'
        if y < 0 and z < 0.4: return 'boca'
        return 'trazo_bigote_' + side
    if c == 'red':
        return 'boca' if z < 0.4 else 'rostro'
    if ax > 0.33 and -0.1 < y < 0.35 and 0.33 < z < 0.67: return 'oreja_' + side
    if y < -0.33 and ax < 0.16 and 0.3 < z < 0.55: return 'nariz'
    return 'rostro'


def load_and_split():
    """Import the original GLB, label every face and return {part_name: object}."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SRC)
    src = [x for x in bpy.data.objects if x.type == 'MESH'][0]
    me = src.data
    img = bpy.data.images[0]
    W, H = img.size
    px = img.pixels[:]
    uvl = me.uv_layers.active.data

    def sample(u, v):
        x = min(max(int(u * W), 0), W - 1); y = min(max(int(v * H), 0), H - 1)
        i = (y * W + x) * 4
        return px[i], px[i + 1], px[i + 2]

    labels = []
    for p in me.polygons:
        us = [uvl[li].uv for li in p.loop_indices]
        u = sum(q.x for q in us) / len(us); v = sum(q.y for q in us) / len(us)
        labels.append(label_face(cls(sample(u, v)), p.center.x, p.center.y, p.center.z))

    groups = {}
    for i, lab in enumerate(labels):
        groups.setdefault(lab, []).append(i)

    parts = {}
    for name, idxs in sorted(groups.items()):
        obj = src.copy(); obj.data = me.copy(); obj.name = name
        bpy.context.collection.objects.link(obj)
        keep = set(idxs)
        bm = bmesh.new(); bm.from_mesh(obj.data); bm.faces.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keep], context='FACES')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        bm.to_mesh(obj.data); bm.free()
        obj.data.name = name + "_mesh"
        parts[name] = obj
    bpy.data.objects.remove(src, do_unlink=True)
    bpy.data.meshes.remove(me)
    print("LABEL COUNTS", {k: len(v) for k, v in groups.items()})
    return parts


def islands(bm):
    """Edge-connected face islands of a bmesh."""
    seen = set(); out = []
    for f0 in bm.faces:
        if f0 in seen: continue
        stack = [f0]; seen.add(f0); comp = []
        while stack:
            f = stack.pop(); comp.append(f)
            for e in f.edges:
                for nf in e.link_faces:
                    if nf not in seen:
                        seen.add(nf); stack.append(nf)
        out.append(comp)
    return out


def diagnose(obj):
    bm = bmesh.new(); bm.from_mesh(obj.data); bm.faces.ensure_lookup_table()
    n_faces = len(bm.faces); n_verts = len(bm.verts)
    deg = sum(1 for f in bm.faces if f.calc_area() < 1e-9)
    keys = Counter(frozenset(f.verts) for f in bm.faces)
    dup = sum(c - 1 for c in keys.values() if c > 1)
    loose = sum(1 for v in bm.verts if not v.link_faces)
    open_edges = sum(1 for e in bm.edges if e.is_boundary)
    nonmanifold = sum(1 for e in bm.edges if len(e.link_faces) > 2)
    isl = sorted((len(c) for c in islands(bm)), reverse=True)
    bm.free()
    print("DIAG %-17s faces=%5d verts=%5d islands=%3d top=%s degenerate=%d duplicate=%d loose_verts=%d open_edges=%d nonmanifold=%d"
          % (obj.name, n_faces, n_verts, len(isl), isl[:6], deg, dup, loose, open_edges, nonmanifold))


def clean_part(obj, min_island_faces=12):
    """Merge doubles, drop degenerate and duplicate faces, drop tiny stray islands, recalc normals."""
    bm = bmesh.new(); bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    n0 = len(bm.faces)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    deg = [f for f in bm.faces if f.calc_area() < 1e-9]
    bmesh.ops.delete(bm, geom=deg, context='FACES')
    seen = set(); dup = []
    for f in bm.faces:
        key = frozenset(f.verts)
        if key in seen: dup.append(f)
        else: seen.add(key)
    bmesh.ops.delete(bm, geom=dup, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    keep = set()
    for comp in islands(bm):
        if len(comp) >= min_island_faces: keep.update(comp)
    stray = [f for f in bm.faces if f not in keep]
    bmesh.ops.delete(bm, geom=stray, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(obj.data); obj.data.update(); bm.free()
    print("CLEAN %-17s faces %5d -> %5d (degenerate %d, duplicate %d, stray islands %d)"
          % (obj.name, n0, n0 - len(deg) - len(dup) - len(stray), len(deg), len(dup), len(stray)))
