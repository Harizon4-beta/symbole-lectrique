import { memo, useEffect, useRef, useState } from 'react';
import type { Screen } from '../ino/board';
import { FONT } from '../ino/font';
import { symBox, termPositions, type Box } from '../model/geom';
import type { SymInst, SymbolDef } from '../model/types';

/* Écrans des modules pendant la simulation, dessinés à côté de leur symbole. Unités du folio. */

/** Côté d'un point, en unités du folio. */
const DOT = { lcd: 2, dots: 1.5 }, PAD = 8, LED = 15;
/** Un écran TFT garde ses proportions, son grand côté mesure toujours la même longueur. */
const pixScale = (s: Screen & { k: 'pix' }) => 210 / Math.max(s.w, s.h);

export function screenSize(s: Screen): { w: number; h: number } {
  switch (s.k) {
    case 'lcd': return { w: (s.cols * 6 - 1) * DOT.lcd + 2 * PAD + 4, h: (s.rows * 9 - 1) * DOT.lcd + 2 * PAD + 4 };
    case 'dots': return { w: s.w * DOT.dots + 2 * PAD, h: s.h * DOT.dots + 2 * PAD };
    case 'pix': { const k = pixScale(s), t = s.rot & 1; return { w: (t ? s.h : s.w) * k + 2 * PAD, h: (t ? s.w : s.h) * k + 2 * PAD }; }
    case 'digits': return { w: s.segs.length * 30 + 2 * PAD + 6, h: 44 + 2 * PAD };
    case 'leds': return { w: Math.min(16, Math.max(1, s.rgb.length)) * LED + PAD, h: Math.ceil(Math.max(1, s.rgb.length) / 16) * LED + PAD };
  }
}

/** Place de l'écran sur le folio : à droite du symbole, sauf si des fils en partent ou si le bord est trop près ; alors au-dessus, sinon en dessous. */
export function screenAt(s: Screen, d: SymbolDef, at: SymInst, width: number): Box {
  const z = screenSize(s), b = symBox(d, at), up = b.x + b.w + 14 + z.w > width - 12 || termPositions(d, at).some((t) => t.dir === 'E'), over = b.y - z.h - 26;
  return up ? { ...z, x: Math.max(12, Math.min(width - z.w - 12, b.x + b.w / 2 - z.w / 2)), y: over < 12 ? b.y + b.h + 12 : over } : { ...z, x: b.x + b.w + 14, y: Math.max(12, b.y + b.h / 2 - z.h / 2) };
}

/** Caractère d'un écran LCD : ses colonnes, le bit 0 en haut. Les huit premiers sont dessinés par le croquis, rangée par rangée. */
function glyph(c: number, cg: number[]): number[] {
  if (c < 16) return [16, 8, 4, 2, 1].map((b) => cg.slice((c & 7) * 8, (c & 7) * 8 + 8).reduce((a, r, y) => a | (r & b ? 1 << y : 0), 0));
  if (c === 0xff) return [255, 255, 255, 255, 255];
  const odd: Record<number, number[]> = { 0x5c: [0x15, 0x16, 0x7c, 0x16, 0x15], 0x7e: [0x08, 0x08, 0x2a, 0x1c, 0x08], 0x7f: [0x08, 0x1c, 0x2a, 0x08, 0x08], 0xdf: [0x00, 0x07, 0x05, 0x07, 0x00] };
  return odd[c] ?? (c >= 32 && c < 127 ? [...FONT.subarray(c * 5, c * 5 + 5)] : c < 0xa1 ? [0, 0, 0, 0, 0] : [0x7f, 0x41, 0x41, 0x41, 0x7f]);
}
/** Points d'une image, en traits horizontaux : le tracé reste court. */
function runs(w: number, h: number, on: (x: number, y: number) => boolean, x0 = 0, y0 = 0): string {
  let d = '';
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!on(x, y)) continue;
    let n = 1;
    while (x + n < w && on(x + n, y)) n++;
    d += `M${x0 + x} ${y0 + y + 0.5}h${n}`;
    x += n;
  }
  return d;
}

/** Écran à caractères ou à points : l'image change rarement, elle n'est refaite que si le croquis en envoie une autre. */
const Drawn = memo(function Drawn({ s }: { s: Exclude<Screen, { k: 'pix' }> }) {
  const { w, h } = screenSize(s);
  if (s.k === 'lcd') {
    let d = '', cells = '';
    for (let i = 0; i < s.cells.length; i++) {
      const x = (i % s.cols) * 6, y = Math.floor(i / s.cols) * 9, g = glyph(s.cells[i], s.cg);
      cells += `M${x} ${y}h5v8h-5z`;
      if (s.cells[i] !== 32) d += runs(5, 8, (a, b) => !!((g[a] >> b) & 1), x, y);
      if (i === s.cursor) d += `M${x} ${y + 7.5}h5`;
    }
    return (
      <>
        <rect width={w} height={h} rx={5} fill="#15171c" />
        <rect x={5} y={5} width={w - 10} height={h - 10} rx={2} fill={s.light ? '#2446d8' : '#1a2a5e'} />
        <g transform={`translate(${PAD + 2} ${PAD + 2}) scale(${DOT.lcd})`}>
          <path d={cells} fill={s.light ? '#3155ea' : '#1e3069'} />
          <path d={d} stroke={s.light ? '#fff' : '#4a5c9c'} strokeWidth={0.9} />
        </g>
      </>
    );
  }
  if (s.k === 'dots') {
    const lit = (x: number, y: number) => !!((s.bits[x + (y >> 3) * s.w] >> (y & 7)) & 1) !== s.invert;
    return (
      <>
        <rect width={w} height={h} rx={5} fill="#15171c" />
        <rect x={PAD - 3} y={PAD - 3} width={w - 2 * PAD + 6} height={h - 2 * PAD + 6} rx={1.5} fill="#000" />
        <path transform={`translate(${PAD} ${PAD}) scale(${DOT.dots})`} d={runs(s.w, s.h, lit)} stroke="#9fe4ff" strokeWidth={1.02} />
      </>
    );
  }
  if (s.k === 'digits') {
    // Segments a à g d'un chiffre de 20 × 36, puis les deux points du milieu.
    const SEG = ['M3 0H17L14 4H6Z', 'M20 3V17L18 18L16 14V6Z', 'M20 19V33L16 30V22L18 18Z', 'M3 36H17L14 32H6Z', 'M0 19V33L4 30V22L2 18Z', 'M0 3V17L2 18L4 14V6Z', 'M4 16H16L18 18L16 20H4L2 18Z'];
    const on = '#ff3b30', off = '#3a1512', k = 0.4 + 0.6 * (s.bright / 8);
    return (
      <>
        <rect width={w} height={h} rx={5} fill="#15171c" />
        {s.segs.map((v, i) => (
          <g key={i} transform={`translate(${PAD + 6 + i * 30} ${PAD + 4}) skewX(-5)`}>
            {SEG.map((d, b) => <path key={b} d={d} fill={s.bright && (v >> b) & 1 ? on : off} opacity={s.bright && (v >> b) & 1 ? k : 1} />)}
          </g>
        ))}
        {s.segs.length === 4 && [14, 26].map((y) => <circle key={y} cx={PAD + 6 + 53} cy={PAD + y + 2} r={2.6} fill={s.bright && s.segs[1] & 128 ? on : off} opacity={s.bright && s.segs[1] & 128 ? k : 1} />)}
      </>
    );
  }
  return (
    <>
      <rect width={w} height={h} rx={5} fill="#15171c" />
      {s.rgb.map((c, i) => <circle key={i} cx={PAD / 2 + LED * ((i % 16) + 0.5)} cy={PAD / 2 + LED * (Math.floor(i / 16) + 0.5)} r={5.4} fill={c === '#000000' ? '#3a4150' : c} />)}
    </>
  );
});

/** Image d'un écran TFT, tournée comme le croquis l'a demandé. */
function paint(s: Screen & { k: 'pix' }): string {
  const turned = s.rot & 1, W = turned ? s.h : s.w, H = turned ? s.w : s.h, c = document.createElement('canvas'), g = (c.width = W, c.height = H, c.getContext('2d'))!;
  const img = g.createImageData(W, H), out = new Uint32Array(img.data.buffer);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    const v = s.px[s.rot === 0 ? y * s.w + x : s.rot === 1 ? x * s.w + s.w - 1 - y : s.rot === 2 ? (s.h - 1 - y) * s.w + s.w - 1 - x : (s.h - 1 - x) * s.w + y], r = v >> 11, q = (v >> 5) & 63, b = v & 31;
    out[i] = 0xff000000 | (((b << 3) | (b >> 2)) << 16) | (((q << 2) | (q >> 4)) << 8) | ((r << 3) | (r >> 2));
  }
  g.putImageData(img, 0, 0);
  return c.toDataURL();
}
/** Écran TFT, redessiné au plus six fois par seconde ; la dernière image envoyée finit toujours par s'afficher. */
function Pixels({ s }: { s: Screen & { k: 'pix' } }) {
  const [url, setUrl] = useState(''), last = useRef({ n: -1, t: -Infinity }), { w, h } = screenSize(s);
  useEffect(() => {
    if (last.current.n === s.n) return;
    const draw = () => { last.current = { n: s.n, t: performance.now() }; setUrl(paint(s)); }, wait = last.current.t + 160 - performance.now();
    if (wait <= 0) { draw(); return; }
    const t = setTimeout(draw, wait);
    return () => clearTimeout(t);
  }, [s]);
  return (
    <>
      <rect width={w} height={h} rx={5} fill="#15171c" />
      {url && <image x={PAD} y={PAD} width={w - 2 * PAD} height={h - 2 * PAD} href={url} preserveAspectRatio="none" />}
    </>
  );
}

export const ScreenView = ({ s }: { s: Screen }) => (s.k === 'pix' ? <Pixels s={s} /> : <Drawn s={s} />);
