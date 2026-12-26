// Relevé de surface : aires et périmètres des contours fermés d'une esquisse, plan coté et DXF.
import { dimGeometry, type DimIn } from '../core/dims';
import { fmt } from '../core/expr';
import { d2 } from '../core/math';
import { at, curveOf, findRegions, inPoly, loopPoints, type Loop, type Region, sampleU, type Seg } from '../core/regions';
import { dimShapeOf, P, radiusOf } from '../core/sketchops';
import { entOf, isDim, measure } from '../core/solver';
import type { Sketch, V2 } from '../core/types';
import { arcCmds, type Cmd, type Item, sheetFrame, type Sheet, scaleLabel, titleBlock } from './sheet';

export interface Zone { n: number; area: number; perim: number; at: V2; room: number; region: Region }
export interface Survey { zones: Zone[]; area: number; perim: number; open: V2[]; crossed: boolean }

const cvLen = (g: Seg) => { const n = 200; let t = 0, a: V2 = g.p; for (let i = 1; i <= n; i++) { const b = at(g.k!, g.u0! + (g.u1! - g.u0!) * i / n); t += d2(...a, ...b); a = b; } return t; };
const segLen = (l: Loop) => l.reduce((t, g) => t + (g.t === 'line' ? d2(...g.p, ...g.q) : g.t === 'cv' ? cvLen(g) : g.r! * Math.abs(g.a1! - g.a0!)), 0);
/** Point le plus éloigné des bords, pour y écrire l'aire ; renvoie aussi la place disponible. */
function pole(r: Region): { at: V2; room: number } {
  const L = [r.outer, ...r.holes].map(l => loopPoints(l, 0.2)); const xs = L[0].map(p => p[0]), ys = L[0].map(p => p[1]); let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); const inside = (p: V2) => inPoly(p, L[0]) && !L.slice(1).some(h => inPoly(p, h));
  const gap = (p: V2) => { let m = Infinity; for (const l of L) for (let i = 0, j = l.length - 1; i < l.length; j = i++) { const a = l[j], b = l[i], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); m = Math.min(m, Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1])); } return m; };
  let at = r.inside, room = gap(at); for (let k = 0; k < 4; k++) { const w = x1 - x0, h = y1 - y0; for (let i = 0; i <= 16; i++) for (let j = 0; j <= 16; j++) { const p: V2 = [x0 + w * i / 16, y0 + h * j / 16]; if (!inside(p)) continue; const g = gap(p); if (g > room * 1.0001) { room = g; at = p; } } x0 = at[0] - w / 8; x1 = at[0] + w / 8; y0 = at[1] - h / 8; y1 = at[1] + h / 8; }
  return { at, room };
}
export function survey(sk: Sketch): Survey {
  const R = findRegions(sk); const zones = R.regions.filter(r => r.fill).map(r => ({ area: r.area, perim: segLen(r.outer) + r.holes.reduce((t, h) => t + segLen(h), 0), ...pole(r), region: r })).sort((a, b) => b.area - a.area).map((z, i) => ({ ...z, n: i + 1 }));
  return { zones, area: zones.reduce((t, z) => t + z.area, 0), perim: zones.reduce((t, z) => t + z.perim, 0), open: R.open, crossed: R.crossed };
}
export const fmtArea = (a: number) => a >= 1e5 ? `${fmt(a / 1e6, a >= 1e7 ? 2 : 3)} m²` : a >= 1e4 ? `${fmt(a / 100, 2)} cm²` : `${fmt(a, 2)} mm²`;
export const fmtLen = (l: number) => l >= 1000 ? `${fmt(l / 1000, 3)} m` : `${fmt(l, 2)} mm`;

const SCALES = [10, 5, 2, 1, 1 / 2, 1 / 5, 1 / 10, 1 / 20, 1 / 25, 1 / 50, 1 / 75, 1 / 100, 1 / 200, 1 / 500, 1 / 1000];
export interface SurveyInfo { title: string; author: string; date: string; format: 'A4' | 'A3'; /** coter aussi les côtés sans cote */ all: boolean }

export function surveySheet(sk: Sketch, o: SurveyInfo): Sheet {
  const S = survey(sk), [w, h] = o.format === 'A3' ? [420, 297] : [297, 210]; const items: Item[] = []; sheetFrame(items, w, h);
  // géométrie
  const curves: { d: V2[]; cons: boolean; arc?: { c: V2; r: number; a0: number; a1: number }; line?: [V2, V2] }[] = [];
  for (const e of sk.ents) {
    if (e.t === 'point' || e.ext) continue; if (e.t === 'line') { const l: [V2, V2] = [P(sk, e.a), P(sk, e.b)]; curves.push({ d: l, cons: !!e.c, line: l }); continue; }
    if (e.t === 'ellipse' || e.t === 'spline') { const k = curveOf(sk, e); if (k) curves.push({ d: sampleU(k, 0, 1, 0.08).map(u => at(k, u)), cons: !!e.c }); continue; }
    const c = P(sk, e.o), r = radiusOf(sk, e); let a0 = 0, a1 = 2 * Math.PI; if (e.t === 'arc') { const a = P(sk, e.a), b = P(sk, e.b); a0 = Math.atan2(a[1] - c[1], a[0] - c[0]); a1 = Math.atan2(b[1] - c[1], b[0] - c[0]); while (a1 <= a0 + 1e-9) a1 += 2 * Math.PI; } const n = Math.max(8, Math.ceil((a1 - a0) / 0.15)); curves.push({ d: Array.from({ length: n + 1 }, (_, i) => [c[0] + r * Math.cos(a0 + (a1 - a0) * i / n), c[1] + r * Math.sin(a0 + (a1 - a0) * i / n)] as V2), cons: !!e.c, arc: { c, r, a0, a1 } });
  }
  const pts = curves.filter(c => !c.cons).flatMap(c => c.d); if (!pts.length) pts.push([0, 0], [100, 100]); const min = [0, 1].map(i => Math.min(...pts.map(p => p[i]))), max = [0, 1].map(i => Math.max(...pts.map(p => p[i]))); const W = max[0] - min[0] || 1, H = max[1] - min[1] || 1;
  const table = S.zones.length > 1 ? Math.min(S.zones.length, 14) * 5 + 12 : 0; const top = 24, left = 26, aw = w - 2 * left, ah = h - top - 10 - 34 - 16; const scale = SCALES.find(k => W * k <= aw && H * k <= ah) ?? Math.min(aw / W, ah / H); const ox = w / 2 - (min[0] + W / 2) * scale, oy = top + (ah + H * scale) / 2 + min[1] * scale; const T = (p: V2): V2 => [ox + p[0] * scale, oy - p[1] * scale];
  for (const z of S.zones) { const d: Cmd[] = []; for (const l of [z.region.outer, ...z.region.holes]) { loopPoints(l, 0.1).forEach((p, i) => d.push([i ? 'L' : 'M', ...T(p)] as Cmd)); d.push(['Z']); } items.push({ t: 'path', d, fill: '#eef4fb' }); }
  for (const c of curves) items.push({ t: 'path', d: c.line ? [['M', ...T(c.line[0])], ['L', ...T(c.line[1])]] : !c.arc ? c.d.map((p, i) => [i ? 'L' : 'M', ...T(p)] as Cmd) : arcCmds(c.arc!.c, c.arc!.r, c.arc!.a0, c.arc!.a1, T), w: c.cons ? 0.18 : 0.6, ...(c.cons ? { dash: [4, 0.8, 0.6, 0.8] } : {}) });
  // cotes de l'esquisse, puis côtés restants
  const u = 1 / scale; const dims: { d: DimIn; at: V2; t: string }[] = []; const done: V2[] = []; const vec = (a: V2, b: V2): V2 => { let x = b[0] - a[0], y = b[1] - a[1]; if (x < -1e-9 || (Math.abs(x) < 1e-9 && y < 0)) { x = -x; y = -y; } return [x, y]; };
  const outward = (a: V2, b: V2, k: number): V2 => { const m: V2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], l = d2(...a, ...b) || 1, n: V2 = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l], e = Math.max(W, H) * 1e-3; const inn = (s: number) => S.zones.some(z => { const q: V2 = [m[0] + n[0] * e * s, m[1] + n[1] * e * s]; return inPoly(q, loopPoints(z.region.outer)) && !z.region.holes.some(x => inPoly(q, loopPoints(x))); }); const s = inn(1) && !inn(-1) ? -1 : 1; return [m[0] + n[0] * k * s, m[1] + n[1] * k * s]; };
  for (const c of sk.cons) { if (!isDim(c)) continue; const q = dimShapeOf(sk, c, 8 * u); if (!q) continue; const v = c.driven ? measure(sk, c) : c.v!; let at = c.pos ?? q.def; if ('b' in q.d) { const a = q.d.a, b = q.d.b; if (q.d.k === 'lin' || Math.abs(a[0] - b[0]) < 1e-6 || Math.abs(a[1] - b[1]) < 1e-6) { done.push(vec(a, b)); at = outward(a, b, 9 * u); } } dims.push({ d: q.d, at, t: c.k === 'ang' ? `${fmt(v, 1)}°` : `${c.k === 'dia' ? 'Ø' : c.k === 'rad' ? 'R' : ''}${fmt(v, 2)}` }); }
  if (o.all) for (const c of curves) if (c.line && !c.cons) { const [a, b] = c.line, v = vec(a, b), l = Math.hypot(...v); if (l * scale < 4 || done.some(q => Math.hypot(q[0] - v[0], q[1] - v[1]) < Math.max(1e-3, l * 1e-6))) continue; done.push(v); dims.push({ d: { k: 'lin', a, b }, at: outward(a, b, 9 * u), t: fmt(l, 1) }); }
  for (const x of dims) {
    const g = dimGeometry(x.d, x.at, u, { arrow: 2.8, gap: 0.8, over: 1.8, lift: 1 }); for (const [a, b] of g.segs) items.push({ t: 'path', d: [['M', ...T(a)], ['L', ...T(b)]], w: 0.18 }); for (const a of g.arcs) items.push({ t: 'path', d: arcCmds(a.c, a.r, a.a0, a.a1, T), w: 0.18 });
    for (const a of g.arrows) { const [px, py] = T(a.p), ux = a.d[0], uy = -a.d[1]; items.push({ t: 'path', d: [['M', px, py], ['L', px - ux * 2.8 - uy * 0.5, py - uy * 2.8 + ux * 0.5], ['L', px - ux * 2.8 + uy * 0.5, py - uy * 2.8 - ux * 0.5], ['Z']], fill: '#000000' }); }
    const [tx, ty] = T(g.text); items.push({ t: 'text', x: tx, y: ty, s: x.t, size: 2.5, anchor: 'middle', rot: g.rot * 180 / Math.PI });
  }
  for (const z of S.zones) { const [x, y] = T(z.at), room = z.room * scale, big = room > 9; if (room < 2.2) continue; const s = fmtArea(z.area); if (S.zones.length > 1) items.push({ t: 'text', x, y: y - (big ? 4.4 : 0.4), s: `Zone ${z.n}`, size: big ? 2.6 : 1.6, anchor: 'middle', col: '#33506e' }); items.push({ t: 'text', x, y: y + (big ? 1.4 : 2), s, size: big ? 3.6 : 1.6, anchor: 'middle', bold: true, col: '#1b3a5c' }); }
  // tableau des zones
  if (table) { const X = 13, rows = S.zones.slice(0, 14), Y = h - 13 - rows.length * 5; const put = (x: number, y: number, s: string, a: 'start' | 'end', bold = false) => items.push({ t: 'text', x, y, s, size: 2.1, anchor: a, bold }); items.push({ t: 'path', d: [['M', X, Y - 6], ['L', X + 84, Y - 6], ['L', X + 84, h - 12], ['L', X, h - 12], ['Z']], w: 0.25, fill: '#ffffff' }); put(X + 2, Y - 2, 'Zone', 'start', true); put(X + 50, Y - 2, 'Surface', 'end', true); put(X + 82, Y - 2, 'Périmètre', 'end', true); rows.forEach((z, i) => { const y = Y + i * 5; items.push({ t: 'path', d: [['M', X, y - 0.5], ['L', X + 84, y - 0.5]], w: 0.13 }); put(X + 2, y + 3.2, String(z.n), 'start'); put(X + 50, y + 3.2, fmtArea(z.area), 'end'); put(X + 82, y + 3.2, fmtLen(z.perim), 'end'); }); }
  titleBlock(items, w, h, { title: o.title, number: '', author: o.author, date: o.date, a: ['Surface totale', fmtArea(S.area)], b: ['Périmètre', S.zones.length === 1 ? fmtLen(S.perim) : `${S.zones.length} zones`], scale: scaleLabel(scale), format: o.format, c: ['Zones', String(S.zones.length)], projection: false });
  return { w, h, items, places: {}, scale };
}

/** DXF R12 en millimètres : lisible par SolidWorks (Fichier > Ouvrir) comme esquisse 2D. */
export function toDXF(sk: Sketch): Uint8Array {
  const o: string[] = []; const g = (c: number, v: string | number) => { o.push(String(c), typeof v === 'number' && !Number.isInteger(v) ? v.toFixed(6) : String(v)); }; const layer = (n: string, col: number, lt: string) => { g(0, 'LAYER'); g(2, n); g(70, 0); g(62, col); g(6, lt); };
  g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(9, '$INSUNITS'); g(70, 4); g(0, 'ENDSEC'); g(0, 'SECTION'); g(2, 'TABLES'); g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 1); g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid line'); g(72, 65); g(73, 0); g(40, 0); g(0, 'ENDTAB'); g(0, 'TABLE'); g(2, 'LAYER'); g(70, 2); layer('CONTOUR', 7, 'CONTINUOUS'); layer('CONSTRUCTION', 8, 'CONTINUOUS'); g(0, 'ENDTAB'); g(0, 'ENDSEC'); g(0, 'SECTION'); g(2, 'ENTITIES');
  for (const e of sk.ents) {
    if (e.ext && e.c) continue; const L = e.c ? 'CONSTRUCTION' : 'CONTOUR'; const xy = (i: number, p: V2) => { g(10 + i, p[0]); g(20 + i, p[1]); g(30 + i, 0); };
    if (e.t === 'line') { g(0, 'LINE'); g(8, L); xy(0, P(sk, e.a)); xy(1, P(sk, e.b)); } else if (e.t === 'point') { g(0, 'POINT'); g(8, L); xy(0, P(sk, e.p)); }
    else if (e.t === 'ellipse' || e.t === 'spline') { const k = curveOf(sk, e); if (!k) continue; const p = sampleU(k, 0, 1, 0.05).map(u => at(k, u)); if (k.full) p.pop(); g(0, 'POLYLINE'); g(8, L); g(66, 1); xy(0, [0, 0]); g(70, k.full ? 1 : 0); for (const q of p) { g(0, 'VERTEX'); g(8, L); xy(0, q); } g(0, 'SEQEND'); g(8, L); }
    else { const c = P(sk, e.o), r = radiusOf(sk, e); g(0, e.t === 'circle' ? 'CIRCLE' : 'ARC'); g(8, L); xy(0, c); g(40, r); if (e.t === 'arc') { const deg = (p: V2) => (Math.atan2(p[1] - c[1], p[0] - c[0]) * 180 / Math.PI + 360) % 360; g(50, deg(P(sk, e.a))); g(51, deg(P(sk, e.b))); } }
  }
  g(0, 'ENDSEC'); g(0, 'EOF'); return new TextEncoder().encode(o.join('\r\n') + '\r\n');
}
/** Esquisse mesurable : au moins un trait réel. */
export const surveyable = (sk: Sketch) => sk.ents.some(e => !e.c && !e.ext && e.t !== 'point' && !!entOf(sk, e.id));
