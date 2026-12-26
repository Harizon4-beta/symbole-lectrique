"""Convertit les polices libres en contours compacts pour la fonction « Texte » (src/fonts/*.json).

  npm i --no-save @fontsource/{roboto,oswald,nunito,roboto-slab,playfair-display,pacifico,allerta-stencil}@6.0.0
  pip install fonttools brotli skia-pathops uharfbuzz
  python tools/polices.py

Chaque glyphe : [avance, "M x y L x y Q x y x y C … Z"], chevauchements fusionnés ; k = crénage par paire.
"""
import io, json, pathlib
import pathops, uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.pens.basePen import BasePen

ROOT = pathlib.Path(__file__).resolve().parent.parent
FONTS = {'droite': ('roboto', 400), 'droite-gras': ('roboto', 700), 'etroite': ('oswald', 700), 'arrondie': ('nunito', 800), 'empattement': ('roboto-slab', 700), 'elegante': ('playfair-display', 700), 'manuscrite': ('pacifico', 400), 'pochoir': ('allerta-stencil', 400)}
CHARS = [c for c in range(0x20, 0x17f) if not 0x7f <= c <= 0xa0] + [0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2026, 0x20ac, 0x2122]
KERN = [chr(c) for c in range(0x21, 0x7f)] + ['’']

class Pen(BasePen):
    def __init__(s, gs): super().__init__(gs); s.o = []
    def n(s, *p): return ' '.join(f'{round(v)}' for q in p for v in q)
    def _moveTo(s, p): s.o.append('M' + s.n(p))
    def _lineTo(s, p): s.o.append('L' + s.n(p))
    def _qCurveToOne(s, a, b): s.o.append('Q' + s.n(a, b))
    def _curveToOne(s, a, b, c): s.o.append('C' + s.n(a, b, c))
    def _closePath(s): s.o.append('Z')

for name, (pkg, w) in FONTS.items():
    f = TTFont(ROOT / f'node_modules/@fontsource/{pkg}/files/{pkg}-latin-{w}-normal.woff2'); f.flavor = None; raw = io.BytesIO(); f.save(raw)
    gs, cmap, hmtx, upm = f.getGlyphSet(), f.getBestCmap(), f['hmtx'], f['head'].unitsPerEm; g = {}
    for c in CHARS:
        if c not in cmap: continue
        p = pathops.Path(); gs[cmap[c]].draw(p.getPen(glyphSet=gs)); p.simplify(fix_winding=True, keep_starting_points=False)
        pen = Pen(None); p.draw(pen); g[chr(c)] = [hmtx[cmap[c]][0], ''.join(pen.o)]
    font = hb.Font(hb.Face(raw.getvalue())); font.scale = (upm, upm); k = {}
    def width(s, kern):
        b = hb.Buffer(); b.add_str(s); b.guess_segment_properties(); hb.shape(font, b, {'kern': kern, 'liga': False, 'calt': False, 'clig': False}); return sum(x.x_advance for x in b.glyph_positions)
    for a in KERN:
        for b in KERN:
            if a in g and b in g:
                d = width(a + b, True) - width(a + b, False)
                if abs(d) >= upm / 250: k[a + b] = d
    cap = f['OS/2'].sCapHeight or 0.7 * upm; out = {'upm': upm, 'cap': cap, 'line': round((f['hhea'].ascent - f['hhea'].descent + f['hhea'].lineGap)), 'g': g, 'k': k}
    p = ROOT / f'src/fonts/{name}.json'; p.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':'))); print(name, len(g), 'glyphes', len(k), 'paires', p.stat().st_size // 1024, 'Ko')
