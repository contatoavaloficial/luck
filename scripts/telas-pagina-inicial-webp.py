"""Converte as capturas de scripts/telas-pagina-inicial.mjs e scripts/camisas-pagina-inicial.mjs em public/landing/*.webp.

Uso: python3 scripts/telas-pagina-inicial-webp.py <pasta-das-capturas>   (precisa do Pillow)
giro.webp é uma grade de 6 x 4 com as 24 fotos da camisa (LandingDemos.jsx, SpinShirt).
"""
import sys
from pathlib import Path

from PIL import Image

src = Path(sys.argv[1])
out = Path(__file__).resolve().parent.parent / "public/landing"
out.mkdir(parents=True, exist_ok=True)

for name in ["projeto", "aprovacoes", "vitrine-computador", "vitrine-modelo-celular"]:
    if not (src / f"{name}.png").exists():
        continue
    image = Image.open(src / f"{name}.png").convert("RGB")
    width = 585 if "celular" in name else min(1920, image.width)
    if image.width != width:
        image = image.resize((width, round(image.height * width / image.width)), Image.LANCZOS)
    image.save(out / f"{name}.webp", quality=80, method=6)

# Camisas recortadas (scripts/camisas-pagina-inicial.mjs), em quadrado e sem a luz do piso
for path in sorted(src.glob("camisa-*.png")):
    image = Image.open(path).convert("RGBA")
    solid = image.getchannel("A").point(lambda a: 255 if a > 200 else 0)
    left, top, right, bottom = solid.getbbox()
    side = int(max(right - left, bottom - top) * 1.06)
    x, y = (left + right - side) // 2, (top + bottom - side) // 2
    image.putalpha(image.getchannel("A").point(lambda a: 0 if a < 90 else a))
    image.crop((x, y, x + side, y + side)).resize((900, 900), Image.LANCZOS).save(out / f"{path.stem}.webp", quality=82, method=6)

if not (src / "giro-00.png").exists():
    sys.exit()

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
