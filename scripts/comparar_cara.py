"""Layer 1 check: the face only, next to the blueprint and projected over it.
The face render uses the same camera as the full render, so the transform that aligns the full render to the
blueprint (face bounding box) is applied to the face-only render too. Run with C:\\miniconda\\python.exe -B -I"""
import os
from PIL import Image, ImageDraw, ImageFont

REF_DIR = r"C:\code\simiagente-3d\renders\referencia"
FULL_DIR = r"C:\code\simiagente-3d\renders\v5\expresiones"
FACE_DIR = r"C:\code\simiagente-3d\renders\v5\cara"
OUT = r"C:\code\simiagente-3d\renders\v5\capa1_cara_vs_blueprint.png"
EXPRS = ['neutro', 'feliz', 'triste', 'enojado', 'sorpresa', 'miedo', 'asco', 'pensativo', 'guino']
CELL = 300
LABEL = 28


def face_bbox_ref(im):
    rgb = im.convert('RGB')
    w, h = rgb.size
    crop = rgb.crop((0, 0, w, int(h * 0.80)))
    mask = crop.convert('L').point(lambda p: 255 if p < 235 else 0)
    return mask.getbbox()


def alpha_bbox(im):
    return im.split()[-1].getbbox()


def place(layer_src, src_box, ref_box, ref_size):
    """Scale src (cropped to src_box) so src_box lands on ref_box."""
    ox0, oy0, ox1, oy1 = src_box
    rx0, ry0, rx1, ry1 = ref_box
    s = (rx1 - rx0) / max(1, (ox1 - ox0))
    cropped = layer_src.crop(src_box)
    new = cropped.resize((max(1, round((ox1 - ox0) * s)), max(1, round((oy1 - oy0) * s))), Image.LANCZOS)
    layer = Image.new('RGBA', ref_size, (0, 0, 0, 0))
    layer.paste(new, (round(rx0), round(ry0)), new)
    return layer


def on_white(im, size):
    bg = Image.new('RGBA', size, (255, 255, 255, 255))
    return Image.alpha_composite(bg, im.convert('RGBA').resize(size, Image.LANCZOS))


sheet = Image.new('RGB', (3 * CELL + 20, len(EXPRS) * (CELL + LABEL) + 10), (255, 255, 255))
draw = ImageDraw.Draw(sheet)
try:
    font = ImageFont.truetype("arial.ttf", 18)
except Exception:
    font = ImageFont.load_default()

for r, name in enumerate(EXPRS):
    ref = Image.open(os.path.join(REF_DIR, 'ref_%s.png' % name)).convert('RGB')
    rw, rh = ref.size
    ref_s = ref.resize((CELL, int(rh * CELL / rw)), Image.LANCZOS).convert('RGBA')
    full = Image.open(os.path.join(FULL_DIR, name + '.png')).convert('RGBA')
    face = Image.open(os.path.join(FACE_DIR, name + '.png')).convert('RGBA')
    rb = face_bbox_ref(ref_s.convert('RGB'))
    fb = alpha_bbox(full)
    if rb is None or fb is None:
        print('no bbox for', name)
        continue
    layer = place(face, fb, rb, ref_s.size)          # same transform as the full render
    overlay = Image.alpha_composite(ref_s, Image.alpha_composite(
        Image.new('RGBA', ref_s.size, (0, 0, 0, 0)), layer))
    tint = Image.new('RGBA', ref_s.size, (0, 0, 0, 0))
    layer_half = layer.copy(); layer_half.putalpha(layer.split()[-1].point(lambda a: a // 2))
    overlay = Image.alpha_composite(ref_s, layer_half)
    cell_face = on_white(place(face, fb, (0, 0, CELL, CELL), (CELL, CELL)), (CELL, CELL))
    y = r * (CELL + LABEL) + LABEL
    draw.text((6, r * (CELL + LABEL) + 4), name.upper(), fill=(0, 0, 0), font=font)
    for c, im in enumerate((ref_s, cell_face, overlay)):
        im = im.convert('RGB')
        if im.size != (CELL, CELL):
            canvas = Image.new('RGB', (CELL, CELL), (255, 255, 255))
            canvas.paste(im, (0, (CELL - im.size[1]) // 2))
            im = canvas
        sheet.paste(im, (c * (CELL + 10), y))
sheet.save(OUT)
print('saved', OUT)
