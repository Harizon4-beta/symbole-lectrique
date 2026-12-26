// Mise en plan : vues en projection européenne (premier dièdre), cotes et cartouche.
import { dimGeometry, type DimIn } from '../core/dims';
import { fmt } from '../core/expr';
import type { DrawDim, Drawing, Prim, ProjView, V2, ViewName } from '../core/types';
import { textWidth } from './pdf';

export type Cmd = ['M' | 'L', number, number] | ['C', number, number, number, number, number, number] | ['Z'];
export type Item =
  | { t: 'path'; d: Cmd[]; w?: number; dash?: number[]; col?: string; fill?: string; dim?: string }
  | { t: 'text'; x: number; y: number; s: string; size: number; anchor?: 'start' | 'middle' | 'end'; rot?: number; bold?: boolean; col?: string; dim?: string };
/** Position d'une vue : papier = (ox + x·s, oy − y·s) */
export interface Place { ox: number; oy: number; s: number }
export interface Sheet { w: number; h: number; items: Item[]; places: Partial<Record<ViewName, Place>>; scale: number }
export type Views = Partial<Record<ViewName, ProjView>>;

const SCALES = [100, 50, 20, 10, 5, 2, 1, 1 / 2, 1 / 5, 1 / 10, 1 / 20, 1 / 50, 1 / 100, 1 / 200];
export const scaleLabel = (s: number) => s >= 1 ? `${fmt(s)}:1` : `1:${fmt(1 / s)}`;
export const VIEW_LABEL: Record<ViewName, string> = { front: 'Vue de face', top: 'Vue de dessus', left: 'Vue de gauche', iso: 'Isométrique' };

function primCmds(p: Prim, T: (v: V2) => V2): Cmd[] {
  if (p.t === 'l') return [['M', ...T(p.a)], ['L', ...T(p.b)]]; if (p.t === 'p') return p.pts.map((q, i) => [i ? 'L' : 'M', ...T(q)] as Cmd); return arcCmds(p.c, p.r, p.a0, p.a1, T);
}
export function arcCmds(c: V2, r: number, a0: number, a1: number, T: (v: V2) => V2): Cmd[] {
  const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 2) - 1e-9)), w = (a1 - a0) / n, k = 4 / 3 * Math.tan(w / 4); const P = (a: number, d = 0): V2 => T([c[0] + r * (Math.cos(a) - d * Math.sin(a)), c[1] + r * (Math.sin(a) + d * Math.cos(a))]);
  const o: Cmd[] = [['M', ...P(a0)]]; for (let i = 0; i < n; i++) { const a = a0 + w * i, b = a + w; o.push(['C', ...P(a, k), ...P(b, -k), ...P(b)]); } if (Math.abs(a1 - a0) > 2 * Math.PI - 1e-9) o.push(['Z']); return o;
}

export function dimInput(d: DrawDim): DimIn {
  const g = d.g; if (d.k === 'dia' || d.k === 'rad') return { k: d.k, c: [g[0], g[1]], r: g[2] }; if (d.k === 'ang') return { k: 'ang', o: [g[0], g[1]], a0: g[2], a1: g[3] }; return { k: d.k, a: [g[0], g[1]], b: [g[2], g[3]] };
}
export function dimText(d: DrawDim): string {
  const g = d.g, n = d.count && d.count > 1 ? `${d.count}× ` : ''; if (d.label) return n + d.label; if (d.k === 'dia') return `${n}Ø${fmt(g[2] * 2, 2)}`; if (d.k === 'rad') return `${n}R${fmt(g[2], 2)}`; if (d.k === 'ang') return `${fmt((g[3] - g[2]) * 180 / Math.PI, 1)}°`;
  return fmt(d.k === 'h' ? Math.abs(g[2] - g[0]) : d.k === 'v' ? Math.abs(g[3] - g[1]) : Math.hypot(g[2] - g[0], g[3] - g[1]), 2);
}

/** Désignation du filetage porté par un cercle, sinon chaîne vide. */
export const tag = (w: ProjView, p: { c: V2; r: number }) => w.threads?.find(t => Math.hypot(t.c[0] - p.c[0], t.c[1] - p.c[1]) < 1e-3 && Math.abs(t.r - p.r) < 1e-3)?.label ?? '';
/** Cotes d'encombrement et diamètres posés automatiquement. */
export function autoDims(v: Views, scale: number, nid: () => string): DrawDim[] {
  const o: DrawDim[] = [], m = 11 / scale; const f = v.front, l = v.left; const add = (d: Omit<DrawDim, 'id' | 'auto'>) => o.push({ ...d, id: nid(), auto: true });
  // points d'attache réels : le plus haut (ou le plus à gauche) sur chaque bord de la vue
  const pts = (w: ProjView): V2[] => w.visible.flatMap(p => p.t === 'l' ? [p.a, p.b] : p.t === 'p' ? p.pts : [0, 1, 2, 3].map(i => i * Math.PI / 2).filter(a => { const q = ((a - p.a0) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI); return q <= p.a1 - p.a0 + 1e-9; }).map(a => [p.c[0] + p.r * Math.cos(a), p.c[1] + p.r * Math.sin(a)] as V2));
  const edge = (w: ProjView, i: 0 | 1, x: number, s: number): V2 => pts(w).filter(q => Math.abs(q[i] - x) < 1e-4).sort((a, b) => s * (b[1 - i] - a[1 - i]))[0] ?? (i ? [w.min[0], x] : [x, w.max[1]]);
  const wide = (n: ViewName, w: ProjView) => add({ view: n, k: 'h', g: [...edge(w, 0, w.min[0], 1), ...edge(w, 0, w.max[0], 1)], at: [(w.min[0] + w.max[0]) / 2, w.max[1] + m] });
  if (f) { wide('front', f); add({ view: 'front', k: 'v', g: [...edge(f, 1, f.min[1], -1), ...edge(f, 1, f.max[1], -1)], at: [f.min[0] - m, (f.min[1] + f.max[1]) / 2] }); }
  if (l) wide('left', l);
  for (const n of ['front', 'top', 'left'] as const) {
    const w = v[n]; if (!w) continue; const by = new Map<string, { c: V2; r: number }[]>();
    for (const p of w.visible) if (p.t === 'c' && p.a1 - p.a0 > 2 * Math.PI - 1e-6) { const k = p.r.toFixed(3) + tag(w, p); const L = by.get(k) ?? []; if (!L.some(q => Math.hypot(q.c[0] - p.c[0], q.c[1] - p.c[1]) < 1e-3)) L.push(p); by.set(k, L); }
    // une étiquette par diamètre, à droite de la vue, réparties de haut en bas sans se chevaucher
    const lab = [...by.values()].sort((a, b) => b[0].r - a[0].r).slice(0, 9).map(L => { const c = L.sort((a, b) => (b.c[0] + b.c[1]) - (a.c[0] + a.c[1]))[0]; return { c, n: L.length, y: c.c[1] + c.r }; }).sort((a, b) => b.y - a.y); const gap = 5.6 / scale; let y = Math.min(w.max[1] + 3 / scale, Math.max((lab[0]?.y ?? 0) + 2 / scale, (w.min[1] + w.max[1] + gap * (lab.length - 1)) / 2));
    for (const l of lab) { const label = tag(w, l.c); add({ view: n, k: 'dia', g: [l.c.c[0], l.c.c[1], l.c.r], at: [w.max[0] + 6 / scale, y], count: l.n, ...(label ? { label } : {}) }); y -= gap; }
  }
  return o;
}

const FRAME = 10, TB = { w: 150, h: 34 };
export const sheetSize = (d: Drawing) => d.format === 'A3' ? [420, 297] : [297, 210];

function bounds(v: Views): { W: number; H: number; D: number } { const f = v.front!, t = v.top!; return { W: f.max[0] - f.min[0], H: f.max[1] - f.min[1], D: t.max[1] - t.min[1] }; }
export function autoScale(d: Drawing, v: Views): number {
  const [w, h] = sheetSize(d), { W, H, D } = bounds(v); const aw = w - 2 * FRAME, ah = h - 2 * FRAME;
  for (const s of SCALES) if ((W + D) * s + 66 <= aw && (H + D) * s + 52 <= ah && D * s <= ah - TB.h - H * s - 40 + TB.h) return s; return SCALES[SCALES.length - 1];
}

export function buildSheet(d: Drawing, v: Views, info: { material: string; mass?: number; color?: string }, sel?: string): Sheet {
  const [w, h] = sheetSize(d); const items: Item[] = []; const { W, H, D } = bounds(v); const scale = d.scale || autoScale(d, v); const s = scale;
  const text = (x: number, y: number, t: string, size: number, o: Partial<Extract<Item, { t: 'text' }>> = {}) => items.push({ t: 'text', x, y, s: t, size, ...o });
  sheetFrame(items, w, h);
  // placement : face en haut à gauche, gauche à droite de la face, dessus en dessous
  const aw = w - 2 * FRAME, ah = h - 2 * FRAME; const usedW = (W + D) * s, usedH = (H + D) * s; const gx = Math.max(24, Math.min(50, (aw - usedW - 36) / 2)), gy = Math.max(16, Math.min(40, (ah - usedH - 30) / 2)); const x0 = FRAME + Math.max(22, (aw - usedW - gx) / 2.4), y0 = FRAME + Math.max(18, (ah - usedH - gy) / 2.2);
  const places: Sheet['places'] = {}; const put = (n: ViewName, x: number, y: number, k = s) => { const q = v[n]; if (q) places[n] = { ox: x - q.min[0] * k, oy: y + q.max[1] * k, s: k }; };
  put('front', x0, y0); put('left', x0 + W * s + gx, y0); put('top', x0, y0 + H * s + gy);
  if (d.iso && v.iso) {
    const q = v.iso, iw = q.max[0] - q.min[0], ih = q.max[1] - q.min[1]; const xa = x0 + W * s + gx * 0.6, xb = w - FRAME - 6, ya = y0 + H * s + gy * 0.5, yb = h - FRAME - TB.h - 8; const k = Math.min(s, (xb - xa) / iw, (yb - ya) / ih);
    if (k > 0 && k > s * 0.12) put('iso', (xa + xb) / 2 - iw * k / 2, (ya + yb) / 2 - ih * k / 2, k);
  }
  for (const n of ['front', 'top', 'left', 'iso'] as const) {
    const pl = places[n], q = v[n]; if (!pl || !q) continue; const T = (p: V2): V2 => [pl.ox + p[0] * pl.s, pl.oy - p[1] * pl.s];
    if (d.hidden && n !== 'iso') for (const p of q.hidden) items.push({ t: 'path', d: primCmds(p, T), w: 0.18, dash: [2, 1] });
    for (const p of q.smooth) items.push({ t: 'path', d: primCmds(p, T), w: 0.15, col: '#666666' }); for (const p of q.visible) items.push({ t: 'path', d: primCmds(p, T), w: 0.5 });
    if (n !== 'iso') { const seen = new Set<string>(); const cs = [...q.visible, ...q.smooth, ...(d.hidden ? q.hidden : [])].filter((p): p is Extract<Prim, { t: 'c' }> => p.t === 'c' && p.a1 - p.a0 > 2 * Math.PI - 1e-6).sort((a, b) => b.r - a.r);
      for (const p of cs) { const k = p.c.map(x => x.toFixed(2)).join(); if (seen.has(k)) continue; seen.add(k); const [x, y] = T(p.c), e = p.r * pl.s + 2.5; for (const [a, b] of [[e, 0], [0, e]]) items.push({ t: 'path', d: [['M', x - a, y - b], ['L', x + a, y + b]], w: 0.13, dash: [4, 0.8, 0.6, 0.8] }); } }
  }
  for (const c of d.dims) {
    const pl = places[c.view]; if (!pl) continue; const T = (p: V2): V2 => [pl.ox + p[0] * pl.s, pl.oy - p[1] * pl.s]; const col = c.id === sel ? '#0a6fd6' : undefined; const g = dimGeometry(dimInput(c), c.at, 1 / pl.s, { arrow: 2.8, gap: 0.8, over: 1.8, lift: 1 });
    for (const [a, b] of g.segs) items.push({ t: 'path', d: [['M', ...T(a)], ['L', ...T(b)]], w: 0.18, col, dim: c.id }); for (const a of g.arcs) items.push({ t: 'path', d: arcCmds(a.c, a.r, a.a0, a.a1, T), w: 0.18, col, dim: c.id });
    for (const a of g.arrows) { const [x, y] = T(a.p), ux = a.d[0], uy = -a.d[1]; items.push({ t: 'path', d: [['M', x, y], ['L', x - ux * 2.8 - uy * 0.5, y - uy * 2.8 + ux * 0.5], ['L', x - ux * 2.8 + uy * 0.5, y - uy * 2.8 - ux * 0.5], ['Z']], fill: col ?? '#000000', dim: c.id }); }
    const [tx, ty] = T(g.text); text(tx, ty, dimText(c), 2.6, { anchor: 'middle', rot: g.rot * 180 / Math.PI, col, dim: c.id });
  }
  const X = titleBlock(items, w, h, { title: d.title, number: d.number, author: d.author, date: d.date, a: ['Matière', info.material], b: ['Tolérances générales', d.tolerance || '—'], scale: scaleLabel(scale), format: d.format, c: ['Masse', info.mass ? (info.mass < 1000 ? `${fmt(info.mass, 1)} g` : `${fmt(info.mass / 1000, 2)} kg`) : '—'], projection: true });
  if (d.note) { text(FRAME + 3, h - FRAME - 7.5, 'Remarques', 1.6, { col: '#555555' }); text(FRAME + 3, h - FRAME - 3.5, d.note, fitText(d.note, 2.4, X - FRAME - 6)); }
  return { w, h, items, places, scale };
}
const fitText = (t: string, size: number, max: number, bold = false) => Math.min(size, max * 0.716 / (textWidth(t, bold) || 1));
export function sheetFrame(items: Item[], w: number, h: number) {
  items.push({ t: 'path', d: [['M', FRAME, FRAME], ['L', w - FRAME, FRAME], ['L', w - FRAME, h - FRAME], ['L', FRAME, h - FRAME], ['Z']], w: 0.7 });
  for (const [x, y, dx, dy] of [[w / 2, FRAME, 0, -5], [w / 2, h - FRAME, 0, 5], [FRAME, h / 2, -5, 0], [w - FRAME, h / 2, 5, 0]]) items.push({ t: 'path', d: [['M', x, y], ['L', x + dx, y + dy]], w: 0.5 });
}
/** Cartouche en bas à droite ; renvoie son bord gauche. `a`, `b`, `c` : libellé et valeur des cases libres. */
export function titleBlock(items: Item[], w: number, h: number, t: { title: string; number: string; author: string; date: string; a: [string, string]; b: [string, string]; c: [string, string]; scale: string; format: string; projection: boolean }): number {
  const X = w - FRAME - TB.w, Y = h - FRAME - TB.h; const line = (x1: number, y1: number, x2: number, y2: number, lw: number) => items.push({ t: 'path', d: [['M', x1, y1], ['L', x2, y2]], w: lw }); const text = (x: number, y: number, s: string, size: number, o: Partial<Extract<Item, { t: 'text' }>> = {}) => items.push({ t: 'text', x, y, s, size, ...o });
  items.push({ t: 'path', d: [['M', X, Y], ['L', X + TB.w, Y], ['L', X + TB.w, Y + TB.h], ['L', X, Y + TB.h], ['Z']], fill: '#ffffff' }, { t: 'path', d: [['M', X, Y + TB.h], ['L', X, Y], ['L', X + TB.w, Y]], w: 0.7 });
  line(X, Y + 17, X + TB.w, Y + 17, 0.35); line(X, Y + 25.5, X + TB.w, Y + 25.5, 0.2); line(X + 98, Y, X + 98, Y + TB.h, 0.35); line(X + 49, Y + 17, X + 49, Y + TB.h, 0.2); line(X + 124, Y + 17, X + 124, Y + TB.h, 0.2);
  const cell = (x: number, y: number, k: string, v: string, max: number) => { text(x + 1.5, y + 2.9, k, 1.5, { col: '#555555' }); text(x + 1.5, y + 7, v, fitText(v, 2.4, max - 3)); };
  text(X + 1.5, Y + 2.9, 'Titre', 1.5, { col: '#555555' }); text(X + 49, Y + 11.5, t.title, fitText(t.title, 4.6, 92, true), { anchor: 'middle', bold: true });
  cell(X, Y + 17, 'Dessiné par', t.author || '—', 49); cell(X + 49, Y + 17, 'Date', t.date || '—', 49); cell(X, Y + 25.5, ...t.a, 49); cell(X + 49, Y + 25.5, ...t.b, 49);
  cell(X + 98, Y + 17, 'Échelle', t.scale, 26); cell(X + 124, Y + 17, 'Format', t.format, 26); cell(X + 98, Y + 25.5, ...t.c, 26); cell(X + 124, Y + 25.5, 'Unité', 'mm', 26);
  text(X + 99.5, Y + 2.9, 'N° de plan', 1.5, { col: '#555555' }); text(X + 99.5, Y + 9, t.number || '—', fitText(t.number || '—', 3, 28)); if (t.projection) symbol(items, X + 131, Y + 8.5); return X;
}
/** Symbole de projection premier dièdre (méthode E). */
function symbol(o: Item[], x: number, y: number) {
  const p = (d: Cmd[], w = 0.3, dash?: number[]) => o.push({ t: 'path', d, w, dash }); const id = (v: V2) => v; p([['M', x - 5, y - 1.6], ['L', x + 3, y - 3.2], ['L', x + 3, y + 3.2], ['L', x - 5, y + 1.6], ['Z']]); p(arcCmds([x + 10, y], 3.2, 0, 2 * Math.PI, id)); p(arcCmds([x + 10, y], 1.6, 0, 2 * Math.PI, id)); p([['M', x - 6.5, y], ['L', x + 14.5, y]], 0.13, [2.5, 0.6, 0.5, 0.6]); p([['M', x + 10, y - 4.4], ['L', x + 10, y + 4.4]], 0.13, [2.5, 0.6, 0.5, 0.6]);
}
/** Écarte les cotes dont la géométrie a disparu. */
export function validDims(dims: DrawDim[], v: Views): DrawDim[] {
  const E = 1e-2; return dims.filter(d => { if (d.auto) return true; const w = v[d.view]; if (!w) return false; const ps = [...w.visible, ...w.smooth, ...w.hidden]; const pts: V2[] = ps.flatMap(p => p.t === 'l' ? [p.a, p.b] : p.t === 'c' ? [p.c, [p.c[0] + p.r * Math.cos(p.a0), p.c[1] + p.r * Math.sin(p.a0)] as V2, [p.c[0] + p.r * Math.cos(p.a1), p.c[1] + p.r * Math.sin(p.a1)] as V2] : [p.pts[0], p.pts[p.pts.length - 1]]); const has = (x: number, y: number) => pts.some(q => Math.hypot(q[0] - x, q[1] - y) < E);
    if (d.k === 'dia' || d.k === 'rad') return ps.some(p => p.t === 'c' && Math.hypot(p.c[0] - d.g[0], p.c[1] - d.g[1]) < E && Math.abs(p.r - d.g[2]) < E); if (d.k === 'ang') return true; return (has(d.g[0], d.g[1]) || onLine(ps, d.g[0], d.g[1])) && (has(d.g[2], d.g[3]) || onLine(ps, d.g[2], d.g[3])); });
}
const onLine = (ps: Prim[], x: number, y: number) => ps.some(p => p.t === 'l' && Math.abs((x - p.a[0]) * (p.b[1] - p.a[1]) - (y - p.a[1]) * (p.b[0] - p.a[0])) / (Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]) || 1) < 1e-2);
