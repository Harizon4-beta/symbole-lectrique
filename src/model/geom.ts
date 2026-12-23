import type { Dir, Prim, Pt, Rot, SymbolDef, SymInst, TextItem } from './types';
import { STEP } from './types';

export const snap = (v: number, s = STEP) => Math.round(v / s) * s;
export const same = (a: Pt, b: Pt) => a.x === b.x && a.y === b.y;
export const uid = () => Math.random().toString(36).slice(2, 10);

export interface Box { x: number; y: number; w: number; h: number }
export const boxOf = (pts: Pt[]): Box => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
  }
  return pts.length ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: 0, h: 0 };
};
export const unionBox = (bs: Box[]): Box =>
  boxOf(bs.flatMap((b) => [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y + b.h }]));
export const inBox = (p: Pt, b: Box, m = 0) =>
  p.x >= b.x - m && p.x <= b.x + b.w + m && p.y >= b.y - m && p.y <= b.y + b.h + m;
export const hitBoxes = (a: Box, b: Box) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

/** Points extrêmes d'un arc SVG (paramétrage central de la norme SVG). */
function arcPoints(x1: number, y1: number, rx: number, ry: number, phiDeg: number, fa: number, fs: number, x2: number, y2: number): Pt[] {
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return [{ x: x2, y: y2 }];
  const phi = (phiDeg * Math.PI) / 180, c = Math.cos(phi), s = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = c * dx + s * dy, y1p = -s * dx + c * dy;
  rx = Math.abs(rx); ry = Math.abs(ry);
  const l = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const k = (fa === fs ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (k * rx * y1p) / ry, cyp = (-k * ry * x1p) / rx;
  const cx = c * cxp - s * cyp + (x1 + x2) / 2, cy = s * cxp + c * cyp + (y1 + y2) / 2;
  const a1 = Math.atan2((y1p - cyp) / ry, (x1p - cxp) / rx);
  let da = Math.atan2((-y1p - cyp) / ry, (-x1p - cxp) / rx) - a1;
  if (fs && da < 0) da += 2 * Math.PI;
  if (!fs && da > 0) da -= 2 * Math.PI;
  const out: Pt[] = [];
  for (let i = 1; i <= 16; i++) {
    const t = a1 + (da * i) / 16;
    out.push({ x: cx + rx * Math.cos(t) * c - ry * Math.sin(t) * s, y: cy + rx * Math.cos(t) * s + ry * Math.sin(t) * c });
  }
  return out;
}

const ARGC: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, Q: 4, A: 7, Z: 0 };

/** Points représentatifs d'un tracé SVG, suffisants pour calculer son encombrement. */
export function pathPoints(d: string): Pt[] {
  const tok = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
  const out: Pt[] = [];
  let x = 0, y = 0, sx = 0, sy = 0, i = 0, cmd = 'M';
  while (i < tok.length) {
    if (/[a-zA-Z]/.test(tok[i])) cmd = tok[i++];
    const C = cmd.toUpperCase(), rel = cmd !== C;
    if (C === 'Z') { x = sx; y = sy; continue; }
    const n = ARGC[C];
    if (n === undefined || i + n > tok.length) break;
    const a = tok.slice(i, i + n).map(Number);
    i += n;
    const ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === 'H') { x = a[0] + ox; out.push({ x, y }); }
    else if (C === 'V') { y = a[0] + oy; out.push({ x, y }); }
    else if (C === 'A') {
      const nx = a[5] + ox, ny = a[6] + oy;
      out.push(...arcPoints(x, y, a[0], a[1], a[2], a[3], a[4], nx, ny));
      x = nx; y = ny;
    } else {
      const x0 = x, y0 = y;
      const p: Pt[] = [];
      for (let j = 0; j < n; j += 2) p.push({ x: a[j] + ox, y: a[j + 1] + oy });
      const e = p[p.length - 1];
      if (C === 'C' || C === 'Q') {
        for (let t = 0.125; t < 1; t += 0.125) {
          const u = 1 - t;
          out.push(C === 'C'
            ? { x: u ** 3 * x0 + 3 * u * u * t * p[0].x + 3 * u * t * t * p[1].x + t ** 3 * e.x, y: u ** 3 * y0 + 3 * u * u * t * p[0].y + 3 * u * t * t * p[1].y + t ** 3 * e.y }
            : { x: u * u * x0 + 2 * u * t * p[0].x + t * t * e.x, y: u * u * y0 + 2 * u * t * p[0].y + t * t * e.y });
        }
      }
      x = e.x; y = e.y;
      out.push(e);
      if (C === 'M') { sx = x; sy = y; cmd = rel ? 'l' : 'L'; }
    }
  }
  return out;
}

export const textWidth = (s: string, size: number) => s.length * size * 0.5;

export const textBox = (t: TextItem): Box => ({ x: t.x, y: t.y - t.size * 0.8, w: Math.max(10, t.s.length * t.size * 0.48), h: t.size });

export function primPoints(p: Prim): Pt[] {
  switch (p.k) {
    case 'p': return pathPoints(p.d).map((q) => ({ x: q.x + (p.x ?? 0), y: q.y + (p.y ?? 0) }));
    case 'c': return [{ x: p.x - p.r, y: p.y - p.r }, { x: p.x + p.r, y: p.y + p.r }];
    case 'r': return [{ x: p.x, y: p.y }, { x: p.x + p.w2, y: p.y + p.h }];
    case 't': {
      const w = textWidth(p.s, p.size), a = p.anchor ?? 'middle';
      const x0 = a === 'middle' ? p.x - w / 2 : a === 'end' ? p.x - w : p.x;
      return [{ x: x0, y: p.y - p.size * 0.75 }, { x: x0 + w, y: p.y + p.size * 0.1 }];
    }
  }
}

const boxCache = new WeakMap<SymbolDef, Box>();
export function defBox(def: SymbolDef): Box {
  let b = boxCache.get(def);
  if (!b) {
    b = boxOf([...def.prims.filter((p) => p.st !== 'on').flatMap(primPoints), ...def.terms]);
    boxCache.set(def, b);
  }
  return b;
}

const DIRS: Dir[] = ['N', 'E', 'S', 'W'];
export type Placed = Pick<SymInst, 'x' | 'y' | 'rot' | 'flip'>;

export function tf(s: Placed, p: Pt): Pt {
  const x = s.flip ? -p.x : p.x, y = p.y;
  switch (s.rot) {
    case 90: return { x: s.x - y, y: s.y + x };
    case 180: return { x: s.x - x, y: s.y - y };
    case 270: return { x: s.x + y, y: s.y - x };
    default: return { x: s.x + x, y: s.y + y };
  }
}
export function tfDir(s: Placed, d: Dir): Dir {
  const f = s.flip ? (d === 'E' ? 'W' : d === 'W' ? 'E' : d) : d;
  return DIRS[(DIRS.indexOf(f) + s.rot / 90) % 4];
}
export const tfAttr = (s: Placed) =>
  `translate(${s.x} ${s.y})${s.rot ? ` rotate(${s.rot})` : ''}${s.flip ? ' scale(-1 1)' : ''}`;

export function symBox(def: SymbolDef, s: Placed): Box {
  const b = defBox(def);
  return boxOf([tf(s, { x: b.x, y: b.y }), tf(s, { x: b.x + b.w, y: b.y + b.h })]);
}

/** Nom d'une borne : celui que l'on a saisi, sinon celui du symbole. Les adresses d'un module d'automate (I8.0…) partent de son premier octet. */
export function termName(def: SymbolDef, s: Pick<SymInst, 'terms' | 'params'>, i: number): string {
  const n = s.terms?.[i] ?? def.terms[i].n, by = s.params?.adr === undefined || s.terms?.[i] ? 0 : s.params.adr - (def.defaults?.adr ?? 0);
  return by ? n.replace(/^([IQ])(\d+)(?=\.\d$)/, (_, l: string, b: string) => `${l}${Number(b) + by}`) : n;
}
/** Bornes dont le nom n'est pas celui du symbole. */
export const termNames = (def: SymbolDef, s: SymInst): SymInst['terms'] => (s.params?.adr === undefined ? s.terms : Object.fromEntries(def.terms.map((_, i) => [i, termName(def, s, i)])));
export interface TermPos extends Pt { i: number; dir: Dir; n: string }
export const termPositions = (def: SymbolDef, s: SymInst): TermPos[] =>
  def.terms.map((t, i) => ({ i, ...tf(s, t), dir: tfDir(s, t.dir), n: termName(def, s, i) }));

/** Tourne ou retourne un symbole autour de son centre, en restant sur la grille. */
export function reorient(def: SymbolDef, s: SymInst, rot: Rot, flip: boolean): SymInst {
  const b = symBox(def, s), c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const n: SymInst = { ...s, rot, flip };
  const nb = symBox(def, n);
  return { ...n, x: snap(n.x + c.x - (nb.x + nb.w / 2)), y: snap(n.y + c.y - (nb.y + nb.h / 2)), lx: undefined, ly: undefined };
}

export function distToSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
export const onSeg = (p: Pt, a: Pt, b: Pt) =>
  (a.x === b.x && p.x === a.x && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y)) ||
  (a.y === b.y && p.y === a.y && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x)) ||
  (a.x !== b.x && a.y !== b.y && distToSeg(p, a, b) < 0.01);
