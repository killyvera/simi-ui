"""Side by side: reference (ChatGPT style), our render, and our render projected over the reference.
The render is scaled and moved so that its face bounding box matches the reference face bounding box
(the reference label under each face is ignored). Run with: C:\miniconda\python.exe -B -I comparar_referencia.py"""
import os
from PIL import Image, ImageDraw, ImageFont, ImageChops

REF_DIR = r"C:\code\simiagente-3d\renders\referencia"
OUR_DIR = r"C:\code\simiagente-3d\renders\v5\expresiones"
OUT = r"C:\code\simiagente-3d\renders\v5\comparacion_referencia.png"
EXPRS = ['neutro', 'feliz', 'triste', 'enojado', 'sorpresa', 'miedo', 'asco', 'pensativo', 'guino']
CELL = 300
LABEL = 28


def face_bbox_ref(im):
    rgb = im.convert('RGB')
    w, h = rgb.size
    crop = rgb.crop((0, 0, w, int(h * 0.80)))
    mask = crop.convert('L').point(lambda p: 255 if p < 235 else 0)
    return mask.getbbox()


def face_bbox_ours(im):
    return im.split()[-1].getbbox()


def fit(im, box_ours, box_ref, ref_size):
    """Scale and place our render so its face box lands on the reference face box."""
    ox0, oy0, ox1, oy1 = box_ours
    rx0, ry0, rx1, ry1 = box_ref
    s = (rx1 - rx0) / max(1, (ox1 - ox0))
    cropped = im.crop(box_ours)
    new = cropped.resize((max(1, int(round((ox1 - ox0) * s))), max(1, int(round((oy1 - oy0) * s)))), Image.LANCZOS)
    layer = Image.new('RGBA', ref_size, (0, 0, 0, 0))
    layer.paste(new, (int(round(rx0)), int(round(ry0))), new)
    return layer


def tile(im, size):
    im = im.convert('RGBA')
    bg = Image.new('RGBA', size, (255, 255, 255, 255))
    im = im.resize(size, Image.LANCZOS)
    return Image.alpha_composite(bg, im)


sheet = Image.new('RGB', (3 * CELL + 20, len(EXPRS) * (CELL + LABEL) + 10), (255, 255, 255))
draw = ImageDraw.Draw(sheet)
try:
    font = ImageFont.truetype("arial.ttf", 18)
except Exception:
    font = ImageFont.load_default()

for r, name in enumerate(EXPRS):
    ref = Image.open(os.path.join(REF_DIR, 'ref_%s.png' % name)).convert('RGB')
    ours = Image.open(os.path.join(OUR_DIR, '%s.png' % name)).convert('RGBA')
    rw, rh = ref.size
    ref_s = ref.resize((CELL, int(rh * CELL / rw)), Image.LANCZOS)
    rb = face_bbox_ref(ref_s)
    ob = face_bbox_ours(ours)
    if rb is None or ob is None:
        print('no bbox for', name)
        continue
    layer = fit(ours, ob, rb, ref_s.size)
    overlay = Image.alpha_composite(ref_s.convert('RGBA'), layer)
    ours_tile = tile(ours, (CELL, CELL))
    ref_tile = ref_s.convert('RGBA')
    y = r * (CELL + LABEL) + LABEL
    draw.text((6, r * (CELL + LABEL) + 4), name.upper(), fill=(0, 0, 0), font=font)
    for c, im in enumerate((ref_tile, ours_tile, overlay)):
        im = im.convert('RGB')
        if im.size != (CELL, CELL):
            canvas = Image.new('RGB', (CELL, CELL), (255, 255, 255))
            canvas.paste(im, (0, (CELL - im.size[1]) // 2))
            im = canvas
        sheet.paste(im, (c * (CELL + 10), y))
sheet.save(OUT)
print('saved', OUT)
