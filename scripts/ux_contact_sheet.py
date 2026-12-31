"""Contact sheets for docs/ux-audit. Usage: python scripts/ux_contact_sheet.py docs/ux-audit/after After   (needs Pillow)"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

root, title = Path(sys.argv[1]), sys.argv[2]
try:
    font = ImageFont.truetype("segoeui.ttf", 13)
except OSError:
    font = ImageFont.load_default()
for folder in sorted(p for p in root.iterdir() if p.is_dir()):
    shots = sorted(folder.glob("*.jpg"))
    width, height = map(int, folder.name.split("x"))
    columns = 4 if width > height else 8
    cell = 316 if width > height else 154
    tall = round(cell * height / width)
    rows = -(-len(shots) // columns)
    sheet = Image.new("RGB", (columns * (cell + 10) + 10, rows * (tall + 28) + 34), "#0D1117")
    draw = ImageDraw.Draw(sheet)
    draw.text((10, 8), f"NeuroArena / {title} / {folder.name} / {len(shots)} captures", fill="#E6EDF3", font=font)
    for i, shot in enumerate(shots):
        x, y = 10 + (i % columns) * (cell + 10), 34 + (i // columns) * (tall + 28)
        sheet.paste(Image.open(shot).convert("RGB").resize((cell, tall)), (x, y))
        draw.text((x, y + tall + 4), shot.stem[: cell // 7], fill="#93A1B0", font=font)
    sheet.save(root / f"contact-{folder.name}.jpg", quality=84)
    print(folder.name, len(shots))
