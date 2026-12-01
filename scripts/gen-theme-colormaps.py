"""
Карты цветов тем оформления: перекрашенные копии атласа Kenney Minigolf Kit.

Модели Kenney красятся одним атласом `colormap.png` с цветными полосами-градиентами. Для темы
полосы перекрашиваются по оттенку, градиент светлоты внутри полосы сохраняется. Остальные цвета
(синий, фиолетовый, белый, серые) не меняются.

  город  (colormap-city.png):  газон → светлый бетон, бортики → жёлтый,
                               дерево → тёмно-серый, персиковый → бетон;
  Египет (colormap-egypt.png): газон → песок, бортики → охристый песчаник,
                               дерево → тёмный красноватый песчаник, персиковый → известняк.

Запуск (нужен Pillow): python3 scripts/gen-theme-colormaps.py
"""
import colorsys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
TEXTURES = ROOT / 'public/models/kenney/Textures'
SRC = TEXTURES / 'colormap.png'

# Целевые цвета по классам полос: (оттенок 0..1, насыщенность, множитель светлоты).
THEMES = {
    'city': {
        'lawn': (0.58, 0.05, 1.08),
        'wall': (0.13, 0.85, 1.0),
        'wood': (0.6, 0.08, 0.55),
        'peach': (0.6, 0.05, 0.92),
    },
    'egypt': {
        'lawn': (0.115, 0.3, 1.3),
        'wall': (0.085, 0.5, 0.92),
        'wood': (0.055, 0.55, 0.85),
        'peach': (0.12, 0.16, 1.0),
    },
}


def classify(h: float, s: float, v: float) -> str | None:
    """Класс полосы атласа Kenney по цвету пикселя."""
    deg = h * 360
    if s < 0.12:
        return None
    if 80 <= deg <= 175:
        return 'lawn'
    if (deg < 40 or deg > 340) and s > 0.45 and v > 0.55:
        return 'wall'
    if deg < 45 and v <= 0.55:
        return 'wood'
    if deg < 45 and s <= 0.45:
        return 'peach'
    return None


def recolor(rgb: tuple[int, int, int], targets: dict) -> tuple[int, int, int]:
    r, g, b = rgb
    h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    kind = classify(h, s, v)
    if kind is None:
        return r, g, b
    th, ts, tv = targets[kind]
    nr, ng, nb = colorsys.hsv_to_rgb(th, ts, min(1.0, v * tv))
    return round(nr * 255), round(ng * 255), round(nb * 255)


def main() -> None:
    src = Image.open(SRC).convert('RGBA')
    px = src.load()
    for theme, targets in THEMES.items():
        out = Image.new('RGBA', src.size)
        dst = out.load()
        for y in range(src.height):
            for x in range(src.width):
                r, g, b, a = px[x, y]
                dst[x, y] = (*recolor((r, g, b), targets), a)
        path = TEXTURES / f'colormap-{theme}.png'
        out.save(path)
        print(f'{path.relative_to(ROOT)}: {src.width}×{src.height}')


if __name__ == '__main__':
    main()
