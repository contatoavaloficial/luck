"""Converte as capturas de scripts/telas-pagina-inicial.mjs em public/landing/*.webp.

Uso: python3 scripts/telas-pagina-inicial-webp.py <pasta-das-capturas>   (precisa do Pillow)
giro.webp é uma grade de 6 x 4 com as 24 fotos da camisa (LandingDemos.jsx, SpinShirt).
"""
import sys
from pathlib import Path

from PIL import Image

src = Path(sys.argv[1])
out = Path(__file__).resolve().parent.parent / "public/landing"
out.mkdir(parents=True, exist_ok=True)

for name in ["editor", "aprovacoes", "producao", "inicio", "vitrine-celular", "vitrine-modelo-celular"]:
    image = Image.open(src / f"{name}.png").convert("RGB")
    if "celular" in name:
        image = image.resize((585, round(image.height * 585 / image.width)), Image.LANCZOS)
    image.save(out / f"{name}.webp", quality=82, method=6)

frames = [Image.open(src / f"giro-{i:02d}.png").convert("RGBA") for i in range(24)]
boxes = [f.getchannel("A").point(lambda a: 255 if a > 200 else 0).getbbox() for f in frames]
left, top = min(b[0] for b in boxes), min(b[1] for b in boxes)
right, bottom = max(b[2] for b in boxes), max(b[3] for b in boxes)
side = int(max(right - left, bottom - top) * 1.08)
x, y = (left + right - side) // 2, (top + bottom - side) // 2
CELL = 340
sheet = Image.new("RGBA", (CELL * 6, CELL * 4))
for i, frame in enumerate(frames):
    sheet.paste(frame.crop((x, y, x + side, y + side)).resize((CELL, CELL), Image.LANCZOS), (i % 6 * CELL, i // 6 * CELL))
sheet.save(out / "giro.webp", quality=80, method=6)
