"""
Геометрия «сплайн»-дорожек Kenney для физики: треугольники пола и бортиков из GLB.

У сплайн-дорожек (петля, изгибы, повороты, бугры) пол не ложится на сетку клеток, поэтому их
коллайдеры — сетки из самой модели. Каждый треугольник модели относится к полу или к бортику по цвету
атласа под ним (зелёный — пол). Берётся сырая геометрия сетки, без сдвига узла: у сплайн-моделей
Kenney узел сдвинут на 1 м вниз, при отрисовке этот сдвиг обнуляется (Level.tsx, rawGeometry). Результат — src/scene/tiles/track-meshes.ts: треугольники пола
и бортиков в координатах модели (начало — середина торца на входе, дорожка идёт вдоль +z) и клетки,
которые деталь занимает на уровне пола (клетка (0, 0) — первая клетка дорожки после входа).

Запуск (нужен Pillow): python3 scripts/gen-track-meshes.py
"""
import colorsys
import json
import math
import struct
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
MODELS = ROOT / 'public/models/kenney'
OUT = ROOT / 'src/scene/tiles/track-meshes.ts'

# Деталь каталога → модель Kenney.
PIECES = {
    'spline-straight': 'spline-default-straight',
    'spline-curve': 'spline-default-curve',
    'loop': 'spline-default-looping',
    'spline-bump-up': 'spline-default-straight-bump-up',
    'spline-bump-down': 'spline-default-straight-bump-down',
}

COMPONENT = {5126: ('f', 4), 5123: ('H', 2), 5125: ('I', 4), 5121: ('B', 1)}
COUNT = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def load_glb(path: Path):
    data = path.read_bytes()
    json_len = struct.unpack('<I', data[12:16])[0]
    gltf = json.loads(data[20:20 + json_len])
    off = 20 + json_len
    bin_len = struct.unpack('<I', data[off:off + 4])[0]
    binary = data[off + 8:off + 8 + bin_len]

    def accessor(i):
        a = gltf['accessors'][i]
        view = gltf['bufferViews'][a['bufferView']]
        fmt, size = COMPONENT[a['componentType']]
        k = COUNT[a['type']]
        stride = view.get('byteStride', size * k)
        base = view.get('byteOffset', 0) + a.get('byteOffset', 0)
        return [struct.unpack_from('<' + fmt * k, binary, base + i * stride) for i in range(a['count'])]

    tris = []
    for mesh in gltf['meshes']:
        for prim in mesh['primitives']:
            pos = accessor(prim['attributes']['POSITION'])
            uv = accessor(prim['attributes']['TEXCOORD_0'])
            idx = [x[0] for x in accessor(prim['indices'])]
            for t in range(0, len(idx), 3):
                ids = idx[t:t + 3]
                tris.append(([pos[i] for i in ids], [uv[i] for i in ids]))
    return tris


def rails(floor: list) -> list:
    """
    Кромки пола — две ломаные от входа к выходу: рёбра треугольников пола, которые принадлежат только
    одному треугольнику, без торцевых рёбер на входе и выходе. Вдоль них ставятся бортики-боксы.
    """
    key = lambda p: (round(p[0], 3), round(p[1], 3), round(p[2], 3))
    count = {}
    for t in range(0, len(floor), 9):
        pts = [key(floor[t + k:t + k + 3]) for k in (0, 3, 6)]
        for a, b in ((0, 1), (1, 2), (2, 0)):
            e = tuple(sorted((pts[a], pts[b])))
            count[e] = count.get(e, 0) + 1
    boundary = [e for e, n in count.items() if n == 1]
    # Торцы: рёбра поперёк дорожки на входе (z = 0) и на выходе — у обоих концов одинаковая z.
    zs = [p[2] for e in boundary for p in e]
    z0, z1 = min(zs), max(zs)
    sides = [e for e in boundary if not (abs(e[0][2] - e[1][2]) < 1e-3 and (abs(e[0][2] - z0) < 1e-3 or abs(e[0][2] - z1) < 1e-3))]
    # Собираем ломаные по связности.
    nbr = {}
    for a, b in sides:
        nbr.setdefault(a, []).append(b)
        nbr.setdefault(b, []).append(a)
    seen, lines = set(), []
    for start in sorted(nbr, key=lambda p: p[2]):
        if start in seen or len(nbr[start]) != 1:
            continue
        line, cur, prev = [start], start, None
        seen.add(start)
        while True:
            nxt = [q for q in nbr[cur] if q != prev and q not in seen]
            if not nxt:
                break
            prev, cur = cur, nxt[0]
            seen.add(cur)
            line.append(cur)
        if line[0][2] > line[-1][2]:
            line.reverse()
        lines.append([list(p) for p in line])
    return lines


def main() -> None:
    atlas = Image.open(MODELS / 'Textures/colormap.png').convert('RGB')
    w, h = atlas.size

    def is_floor(uvs) -> bool:
        u = sum(p[0] for p in uvs) / 3
        v = sum(p[1] for p in uvs) / 3
        r, g, b = atlas.getpixel((min(w - 1, int(u * w)), min(h - 1, int(v * h))))
        hue, sat, _ = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
        return sat > 0.12 and 80 <= hue * 360 <= 175

    out = {}
    for piece, model in PIECES.items():
        floor, walls, cells = [], [], set()
        for pts, uvs in load_glb(MODELS / f'{model}.glb'):
            flat = [round(c, 4) for p in pts for c in p]
            if is_floor(uvs):
                floor.extend(flat)
                # Клетки, которые занимает деталь: по центрам треугольников пола ниже 1 м (верх петли —
                # воздух над трассой, его не считаем; середины бугров и холмов — считаем).
                cx = sum(p[0] for p in pts) / 3
                cy = sum(p[1] for p in pts) / 3
                cz = sum(p[2] for p in pts) / 3
                if cy < 1.0:
                    cells.add((round(cx), math.floor(cz)))
            else:
                walls.extend(flat)
        out[piece] = {
            'model': model,
            'floor': floor,
            'walls': walls,
            'footprint': sorted(cells),
            # У петли бортики-боксы не нужны: мяч в ней ведётся по окружности (core/loop.ts).
            'rails': [] if piece == 'loop' else rails(floor),
        }
        print(f'{piece}: пол {len(floor) // 9} тр., бортики {len(walls) // 9} тр., клетки {sorted(cells)}')

    lines = [
        '// Сгенерировано scripts/gen-track-meshes.py — не править руками.',
        '/* eslint-disable */',
        'export interface TrackMesh {',
        '  /** Модель Kenney (без .glb). */',
        '  model: string',
        '  /** Треугольники пола: по 9 чисел (x, y, z трёх вершин), координаты модели. */',
        '  floor: readonly number[]',
        '  /** Треугольники бортиков, так же. */',
        '  walls: readonly number[]',
        '  /** Клетки на уровне пола относительно входа: (0, 0) — первая клетка после входа. */',
        '  footprint: readonly (readonly [number, number])[]',
        '  /** Кромки пола (две ломаные от входа к выходу): вдоль них — бортики-боксы. */',
        '  rails: readonly (readonly (readonly [number, number, number])[])[]',
        '}',
        '',
        'export const TRACK_MESHES: Readonly<Record<string, TrackMesh>> = {',
    ]
    for piece, d in out.items():
        lines.append(f'  {json.dumps(piece)}: {{')
        lines.append(f'    model: {json.dumps(d["model"])},')
        lines.append(f'    floor: {json.dumps(d["floor"])},')
        lines.append(f'    walls: {json.dumps(d["walls"])},')
        lines.append(f'    footprint: {json.dumps([list(c) for c in d["footprint"]])},')
        lines.append(f'    rails: {json.dumps(d["rails"])},')
        lines.append('  },')
    lines.append('}')
    OUT.write_text('\n'.join(lines) + '\n')
    print(f'{OUT.relative_to(ROOT)}')


if __name__ == '__main__':
    main()
