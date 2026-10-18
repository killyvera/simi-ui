"""Generated textures and materials for the head parts. Replaces the original Tripo texture.
Images are generated with numpy, saved to source/textures and packed into the blend so the GLB export embeds them.
"""
import bpy, os, math
import numpy as np

TEX_DIR = r"C:\code\simiagente-3d\source\textures"


def _blur(a, passes):
    out = a.copy()
    for _ in range(passes):
        out = (out + np.roll(out, 1, 0) + np.roll(out, -1, 0) + np.roll(out, 1, 1) + np.roll(out, -1, 1)) / 5.0
    return out


def _norm(a):
    return (a - a.min()) / (a.max() - a.min() + 1e-9)


def _blocks(size, cell, rng):
    small = rng.random((size // cell, size // cell))
    return np.repeat(np.repeat(small, cell, axis=0), cell, axis=1)


def _save(name, rgb):
    """rgb: (H, W, 3) float array in 0..1 -> saved PNG, packed Blender image."""
    os.makedirs(TEX_DIR, exist_ok=True)
    h, w = rgb.shape[:2]
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(rgb, 0, 1)
    img = bpy.data.images.new(name, width=w, height=h, alpha=True)
    img.pixels.foreach_set(rgba.ravel())
    img.update()
    path = os.path.join(TEX_DIR, name + ".png")
    img.filepath_raw = path; img.file_format = 'PNG'; img.save()
    img.pack()
    return img


def skin_image(size=1024):
    rng = np.random.default_rng(7)
    mottle = _norm(_blur(_blocks(size, 128, rng), 6))
    grain = _norm(_blur(_blocks(size, 16, rng), 2))
    base = np.array([0.95, 0.70, 0.52])
    shade = 0.92 + 0.10 * mottle + 0.04 * grain
    rgb = base[None, None, :] * shade[..., None]
    rgb[..., 0] += 0.02 * (mottle - 0.5)
    return _save("skin", rgb)


def hair_image(size=512):
    rng = np.random.default_rng(11)
    rows = np.repeat(rng.random((size, 1)), size, axis=1)
    fiber = _norm(_blur(0.6 * rows + 0.4 * rng.random((size, size)), 1))
    base = np.array([0.93, 0.90, 0.85])
    shade = 0.88 + 0.12 * fiber
    return _save("hair", base[None, None, :] * shade[..., None])


def eye_image(size=256):
    y, x = np.mgrid[0:size, 0:size] / size
    r = np.sqrt((x - 0.5) ** 2 + (y - 0.5) ** 2)
    rgb = np.zeros((size, size, 3))
    rgb[:] = (0.05, 0.04, 0.05)
    rgb[(r > 0.20) & (r <= 0.40)] = (0.26, 0.15, 0.08)
    rgb[(r > 0.34) & (r <= 0.40)] = (0.12, 0.07, 0.04)
    rgb[(r > 0.40) & (r <= 0.50)] = (0.02, 0.02, 0.02)
    hl = np.sqrt((x - 0.62) ** 2 + (y - 0.62) ** 2) < 0.09
    rgb[hl] = (1.0, 1.0, 1.0)
    return _save("eye", rgb)


def make_mat(name, rough, color=None, image=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = rough
    if image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = image
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = (*color, 1)
    return m


def uv_unwrap(obj):
    """Smart UV projection, so every part gets its own clean UV layout for the generated images."""
    if not obj.data.uv_layers:
        obj.data.uv_layers.new(name="UVMap")
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.01)
    bpy.ops.object.mode_set(mode='OBJECT')


def apply_materials(parts):
    """Remove the original Tripo texture and give every part its own generated material."""
    imgs = {'skin': skin_image(), 'hair': hair_image(), 'eye': eye_image()}
    skin = make_mat("piel", 0.55, image=imgs['skin'])
    eye = make_mat("ojo", 0.2, image=imgs['eye'])
    hair = make_mat("pelo", 0.6, image=imgs['hair'])
    mouth = make_mat("boca", 0.4, color=(0.42, 0.07, 0.09))
    whisker = make_mat("trazo_bigote", 0.35, color=(0.10, 0.10, 0.10))
    mats = {
        'rostro': skin, 'nariz': skin, 'oreja_L': skin, 'oreja_R': skin,
        'ojo_L': eye, 'ojo_R': eye,
        'bigote': hair, 'cejas_L': hair, 'cejas_R': hair,
        'boca': mouth,
        'trazo_bigote_L': whisker, 'trazo_bigote_R': whisker,
    }
    for name, obj in parts.items():
        uv_unwrap(obj)
        obj.data.materials.clear()
        obj.data.materials.append(mats[name])
    # drop the original Tripo texture and any leftover check materials
    for img in list(bpy.data.images):
        if img.name.startswith('tripo_'):
            bpy.data.images.remove(img)
    for m in list(bpy.data.materials):
        if m.users == 0:
            bpy.data.materials.remove(m)
    print("MATERIALS", sorted(set(m.name for m in mats.values())))
