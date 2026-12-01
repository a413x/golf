"""
Карта цветов городского оформления: перекрашенная копия атласа Kenney Minigolf Kit.

Модели Kenney красятся одним атласом `colormap.png` с цветными полосами-градиентами. Для города
полосы перекрашиваются по оттенку, градиент светлоты внутри полосы сохраняется:
  зелёный газон            → светло-серое покрытие дорожки;
  оранжевый/красный бортик → жёлтый;
  коричневое дерево        → тёмно-серый;
  персиковый (стены, домик мельницы) → светлый бетон.
Остальные цвета (синий, фиолетовый, белый, серые) не меняются.

Запуск (нужен Pillow): python3 scripts/gen-city-colormap.py
"""
import colorsys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'public/models/kenney/Textures/colormap.png'
OUT = ROOT / 'public/models/kenney/Textures/colormap-city.png'

# Целевые цвета: (оттенок 0..1, насыщенность, множитель светлоты).
ASPHALT = (0.58, 0.05, 1.08)
YELLOW = (0.13, 0.85, 1.0)
DARK = (0.6, 0.08, 0.55)
CONCRETE = (0.6, 0.05, 0.92)


def recolor(r: int, g: int, b: int) -> tuple[int, int, int]:
    h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    deg = h * 360
    if s < 0.12:
        return r, g, b
    if 80 <= deg <= 175:
        target = ASPHALT
    elif (deg < 40 or deg > 340) and s > 0.45 and v > 0.55:
        target = YELLOW
    elif deg < 45 and v <= 0.55:
        target = DARK
    elif deg < 45 and s <= 0.45:
        target = CONCRETE
    else:
        return r, g, b
    th, ts, tv = target
    nr, ng, nb = colorsys.hsv_to_rgb(th, ts, min(1.0, v * tv))
    return round(nr * 255), round(ng * 255), round(nb * 255)


def main() -> None:
    src = Image.open(SRC).convert('RGBA')
    out = Image.new('RGBA', src.size)
    px, dst = src.load(), out.load()
    for y in range(src.height):
        for x in range(src.width):
            r, g, b, a = px[x, y]
            dst[x, y] = (*recolor(r, g, b), a)
    out.save(OUT)
    print(f'{OUT.relative_to(ROOT)}: {src.width}×{src.height}')


if __name__ == '__main__':
    main()
