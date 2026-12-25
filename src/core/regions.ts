// Arrangement plan d'une esquisse : intersections, segments, contours fermés et régions.
import { TAU, d2, norm2pi, sweep } from './math';
import { skScale } from './solver';
import type { Ent, RegionSel, Sketch, V2 } from './types';

/** Portion de courbe orientée. Pour un arc, `a0`→`a1` dans le sens `ccw`. */
export interface Seg {
  ent: string; t: 'line' | 'arc';
  p: V2; q: V2;
  c?: V2; r?: number; a0?: number; a1?: number; ccw?: boolean;
}
export type Loop = Seg[];
export interface Region { key: string; outer: Loop; holes: Loop[]; area: number; depth: number; inside: V2; fill: boolean }
export interface Regions { regions: Region[]; open: V2[]; crossed: boolean }

interface Curve { ent: string; t: 'line' | 'arc'; a: V2; b: V2; c: V2; r: number; a0: number; sw: number; full: boolean }

export function curveOf(sk: Sketch, e: Ent): Curve | null {
  const P = (id: string): V2 => [sk.pts[id].x, sk.pts[id].y];
  if (e.t === 'line') { const a = P(e.a), b = P(e.b); return d2(...a, ...b) < 1e-9 ? null : { ent: e.id, t: 'line', a, b, c: [0, 0], r: 0, a0: 0, sw: 0, full: false }; }
  if (e.t === 'circle') { const c = P(e.o); const p: V2 = [c[0] + e.r, c[1]]; return { ent: e.id, t: 'arc', a: p, b: p, c, r: e.r, a0: 0, sw: TAU, full: true }; }
  if (e.t === 'arc') {
    const c = P(e.o), a = P(e.a), b = P(e.b), r = d2(...c, ...a); if (r < 1e-9) return null;
    const a0 = Math.atan2(a[1] - c[1], a[0] - c[0]), a1 = Math.atan2(b[1] - c[1], b[0] - c[0]);
    return { ent: e.id, t: 'arc', a, b, c, r, a0, sw: sweep(a0, a1), full: false };
  }
  return null;
}
/** point au paramètre u ∈ [0,1] */
export const at = (k: Curve, u: number): V2 => k.t === 'line'
  ? [k.a[0] + (k.b[0] - k.a[0]) * u, k.a[1] + (k.b[1] - k.a[1]) * u]
  : [k.c[0] + k.r * Math.cos(k.a0 + k.sw * u), k.c[1] + k.r * Math.sin(k.a0 + k.sw * u)];
/** paramètre du point (supposé sur la courbe porteuse) */
export function paramOf(k: Curve, p: V2): number {
  if (k.t === 'line') { const dx = k.b[0] - k.a[0], dy = k.b[1] - k.a[1]; return ((p[0] - k.a[0]) * dx + (p[1] - k.a[1]) * dy) / (dx * dx + dy * dy); }
  const a = norm2pi(Math.atan2(p[1] - k.c[1], p[0] - k.c[0]) - k.a0); let u = a / k.sw;
  if (u > 1 && (TAU - a) * k.r < (a - k.sw) * k.r) u = (a - TAU) / k.sw;
  return u;
}

/** Points d'intersection des courbes porteuses, limités aux deux courbes (tolérance). */
export function intersect(A: Curve, B: Curve, tol: number): V2[] {
  const out: V2[] = [];
  const on = (k: Curve, p: V2) => { if (k.full) return true; const u = paramOf(k, p); const L = k.t === 'line' ? d2(...k.a, ...k.b) : k.sw * k.r; return u * L > -tol && (u - 1) * L < tol; };
  const push = (p: V2) => { if (on(A, p) && on(B, p)) out.push(p); };
  if (A.t === 'line' && B.t === 'line') {
    const rx = A.b[0] - A.a[0], ry = A.b[1] - A.a[1], sx = B.b[0] - B.a[0], sy = B.b[1] - B.a[1];
    const den = rx * sy - ry * sx, la = Math.hypot(rx, ry), lb = Math.hypot(sx, sy);
    if (Math.abs(den) < 1e-9 * la * lb) {
      const off = Math.abs((B.a[0] - A.a[0]) * ry - (B.a[1] - A.a[1]) * rx) / la;
      if (off < tol) { [B.a, B.b].forEach(push); [A.a, A.b].forEach(push); }
    } else { const u = ((B.a[0] - A.a[0]) * sy - (B.a[1] - A.a[1]) * sx) / den; push([A.a[0] + rx * u, A.a[1] + ry * u]); }
    return out;
  }
  if (A.t === 'line' || B.t === 'line') {
    const [L, C] = A.t === 'line' ? [A, B] : [B, A];
    const dx = L.b[0] - L.a[0], dy = L.b[1] - L.a[1], l = Math.hypot(dx, dy), ux = dx / l, uy = dy / l;
    const s = (C.c[0] - L.a[0]) * ux + (C.c[1] - L.a[1]) * uy; const fx = L.a[0] + ux * s, fy = L.a[1] + uy * s;
    const h = d2(fx, fy, ...C.c);
    if (Math.abs(h - C.r) < tol) push([fx, fy]);
    else if (h < C.r) { const w = Math.sqrt(C.r * C.r - h * h); push([fx - ux * w, fy - uy * w]); push([fx + ux * w, fy + uy * w]); }
    return out;
  }
  const d = d2(...A.c, ...B.c);
  if (d < tol) { if (Math.abs(A.r - B.r) < tol) [A, B].forEach(k => { if (!k.full) { push(k.a); push(k.b); } }); return out; }
  const ux = (B.c[0] - A.c[0]) / d, uy = (B.c[1] - A.c[1]) / d;
  if (Math.abs(d - A.r - B.r) < tol || Math.abs(d - Math.abs(A.r - B.r)) < tol) {
    const s = Math.abs(d - A.r - B.r) < tol ? 1 : A.r > B.r ? 1 : -1; push([A.c[0] + ux * A.r * s, A.c[1] + uy * A.r * s]); return out;
  }
  if (d > A.r + B.r || d < Math.abs(A.r - B.r)) return out;
  const a = (d * d + A.r * A.r - B.r * B.r) / (2 * d), h = Math.sqrt(Math.max(0, A.r * A.r - a * a));
  push([A.c[0] + ux * a - uy * h, A.c[1] + uy * a + ux * h]); push([A.c[0] + ux * a + uy * h, A.c[1] + uy * a - ux * h]);
  return out;
}

/** Découpe chaque entité à ses intersections. Paramètres croissants, extrémités comprises. */
export function splits(sk: Sketch, filter: (e: Ent) => boolean, tol: number): { k: Curve; us: number[] }[] {
  const ks = sk.ents.filter(filter).map(e => curveOf(sk, e)).filter((k): k is Curve => !!k);
  const cut = ks.map(() => [] as number[]);
  for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) for (const p of intersect(ks[i], ks[j], tol)) {
    cut[i].push(paramOf(ks[i], p)); cut[j].push(paramOf(ks[j], p));
  }
  return ks.map((k, i) => {
    const L = k.t === 'line' ? d2(...k.a, ...k.b) : k.sw * k.r; const e = tol / L;
    const us = cut[i].map(u => k.full ? ((u % 1) + 1) % 1 : u).sort((a, b) => a - b);
    const o: number[] = k.full ? [] : [0];
    for (const u of us) if (k.full ? (!o.length || u - o[o.length - 1] > e) : (u > e && u < 1 - e && u - o[o.length - 1] > e)) o.push(u);
    if (k.full) { if (o.length > 1 && o[0] + 1 - o[o.length - 1] < e) o.pop(); } else o.push(1);
    return { k, us: o };
  });
}

interface Half { seg: Seg; from: number; to: number; ang: number; cur: number; twin: number; next: number; loop: number }

const segOf = (k: Curve, u0: number, u1: number): Seg => k.t === 'line'
  ? { ent: k.ent, t: 'line', p: at(k, u0), q: at(k, u1) }
  : { ent: k.ent, t: 'arc', p: at(k, u0), q: at(k, u1), c: k.c, r: k.r, a0: k.a0 + k.sw * u0, a1: k.a0 + k.sw * u1, ccw: true };
const rev = (s: Seg): Seg => s.t === 'line' ? { ...s, p: s.q, q: s.p } : { ...s, p: s.q, q: s.p, a0: s.a1, a1: s.a0, ccw: !s.ccw };

/** Aire signée d'un contour. */
export function loopArea(l: Loop): number {
  let s = 0;
  for (const g of l) { s += (g.p[0] * g.q[1] - g.q[0] * g.p[1]) / 2; if (g.t === 'arc') { const w = g.a1! - g.a0!; s += g.r! * g.r! * (w - Math.sin(w)) / 2; } }
  return s;
}
/** Discrétise un contour. */
export function loopPoints(l: Loop, da = 0.12): V2[] {
  const o: V2[] = [];
  for (const g of l) {
    if (g.t === 'line') { o.push(g.p); continue; }
    const w = g.a1! - g.a0!, n = Math.max(2, Math.ceil(Math.abs(w) / da));
    for (let i = 0; i < n; i++) { const a = g.a0! + w * i / n; o.push([g.c![0] + g.r! * Math.cos(a), g.c![1] + g.r! * Math.sin(a)]); }
  }
  return o;
}
export function inPoly(p: V2, poly: V2[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
export const inRegion = (p: V2, r: Region) => inPoly(p, loopPoints(r.outer)) && !r.holes.some(h => inPoly(p, loopPoints(h)));

/** Fusionne les segments consécutifs d'une même entité. */
function mergeLoop(l: Loop, tol: number): Loop {
  if (l.length < 2) return l;
  const o: Loop = [];
  const join = (a: Seg, b: Seg): Seg | null => {
    if (a.ent !== b.ent || a.t !== b.t || d2(...a.q, ...b.p) > tol * 10) return null;
    if (a.t === 'line') return ((a.q[0] - a.p[0]) * (b.q[0] - b.p[0]) + (a.q[1] - a.p[1]) * (b.q[1] - b.p[1])) > 0 ? { ...a, q: b.q } : null;
    return a.ccw === b.ccw ? { ...a, q: b.q, a1: a.a1! + (b.a1! - b.a0!) } : null;
  };
  for (const g of l) { const m = o.length ? join(o[o.length - 1], g) : null; if (m) o[o.length - 1] = m; else o.push(g); }
  if (o.length > 1) { const m = join(o[o.length - 1], o[0]); if (m) { o.pop(); o[0] = m; } }
  return o;
}

interface Arr { hs: Half[]; loops: { hs: number[]; area: number; comp: number; region: number }[]; regions: Region[]; order: number[][]; open: V2[]; crossed: boolean; tol: number }

function arrange(sk: Sketch): Arr {
  const tol = Math.max(1e-5, skScale(sk) * 1e-6);
  const nodes: V2[] = [];
  const node = (p: V2) => { for (let i = 0; i < nodes.length; i++) if (d2(...nodes[i], ...p) < tol * 4) return i; nodes.push(p); return nodes.length - 1; };
  let segs: { s: Seg; a: number; b: number }[] = [];
  for (const { k, us } of splits(sk, e => !e.c && e.t !== 'point', tol)) {
    const list = k.full ? (us.length ? us.map((u, i) => [u, i + 1 < us.length ? us[i + 1] : us[0] + 1]) : [[0, 1]]) : us.slice(1).map((u, i) => [us[i], u]);
    for (const [u0, u1] of list) {
      const s = segOf(k, u0, u1), a = node(s.p), b = node(s.q); if (a === b && s.t === 'line') continue;
      const m = at(k, (u0 + u1) / 2);
      if (segs.some(o => ((o.a === a && o.b === b) || (o.a === b && o.b === a)) && o.s.t === s.t && d2(...mid(o.s), ...m) < tol * 10)) continue; // superposé
      segs.push({ s, a, b });
    }
  }
  // élague les branches ouvertes
  const open: V2[] = [];
  for (let again = true, first = true; again; first = false) {
    const deg = new Map<number, number>(); for (const g of segs) { deg.set(g.a, (deg.get(g.a) ?? 0) + 1); deg.set(g.b, (deg.get(g.b) ?? 0) + 1); }
    if (first) for (const [n, d] of deg) if (d === 1) open.push(nodes[n]);
    const keep = segs.filter(g => deg.get(g.a)! > 1 && deg.get(g.b)! > 1); again = keep.length < segs.length; segs = keep;
  }
  const hs: Half[] = [];
  const tan = (s: Seg): [number, number] => {
    if (s.t === 'line') return [Math.atan2(s.q[1] - s.p[1], s.q[0] - s.p[0]), 0];
    const g = s.ccw ? 1 : -1; return [Math.atan2(g * Math.cos(s.a0!), -g * Math.sin(s.a0!)), g / s.r!];
  };
  for (const g of segs) {
    const [a1, c1] = tan(g.s), r = rev(g.s), [a2, c2] = tan(r); const i = hs.length;
    hs.push({ seg: g.s, from: g.a, to: g.b, ang: a1, cur: c1, twin: i + 1, next: -1, loop: -1 }, { seg: r, from: g.b, to: g.a, ang: a2, cur: c2, twin: i, next: -1, loop: -1 });
  }
  const order: number[][] = nodes.map(() => []);
  hs.forEach((h, i) => order[h.from].push(i));
  let crossed = false;
  for (const o of order) {
    if (o.length > 2) crossed = true;
    if (!o.length) continue;
    const base = hs[o[0]].ang;
    const key = (i: number) => { let a = norm2pi(hs[i].ang - base); if (a > TAU - 1e-7) a = 0; return a; };
    o.sort((i, j) => { const d = key(i) - key(j); return Math.abs(d) > 1e-7 ? d : hs[i].cur - hs[j].cur; });
  }
  hs.forEach(h => { const o = order[h.to], i = o.indexOf(h.twin); h.next = o[(i - 1 + o.length) % o.length]; });
  // composantes connexes
  const comp = nodes.map((_, i) => i); const find = (i: number): number => comp[i] === i ? i : (comp[i] = find(comp[i]));
  for (const g of segs) comp[find(g.a)] = find(g.b);
  const loops: Arr['loops'] = [];
  hs.forEach((h, i) => {
    if (h.loop >= 0) return; const l: number[] = []; let j = i;
    do { hs[j].loop = loops.length; l.push(j); j = hs[j].next; } while (j !== i && l.length <= hs.length);
    loops.push({ hs: l, area: loopArea(l.map(k => hs[k].seg)), comp: find(h.from), region: -1 });
  });
  const regions: Region[] = [];
  const polys: V2[][] = [];
  loops.forEach(l => {
    if (l.area <= tol * tol) return; const outer = l.hs.map(k => hs[k].seg);
    l.region = regions.length; regions.push({ key: '', outer: mergeLoop(outer, tol), holes: [], area: l.area, depth: 0, inside: [0, 0], fill: true }); polys.push(loopPoints(outer, 0.05));
  });
  const regComp = new Map<number, number>(); loops.forEach(l => { if (l.region >= 0) regComp.set(l.region, l.comp); });
  const parent = new Map<number, number>(); // composante -> région qui la contient
  loops.forEach(l => {
    if (l.region >= 0 || l.area > 0) return;
    const p = mid(hs[l.hs[0]].seg); let best = -1;
    regions.forEach((r, i) => { if (regComp.get(i) !== l.comp && inPoly(p, polys[i]) && (best < 0 || loops.find(x => x.region === i)!.area < loops.find(x => x.region === best)!.area)) best = i; void r; });
    parent.set(l.comp, best); l.region = best;
    if (best >= 0) { const s = mergeLoop(l.hs.map(k => hs[k].seg), tol); regions[best].holes.push(s); regions[best].area += l.area; }
  });
  const depth = (c: number): number => { const p = parent.get(c) ?? -1; return p < 0 ? 0 : 1 + depth(regComp.get(p)!); };
  regions.forEach((r, i) => {
    r.depth = depth(regComp.get(i)!); r.fill = r.depth % 2 === 0;
    r.key = [...new Set([...r.outer, ...r.holes.flat()].map(s => s.ent))].sort().join('+');
    r.inside = insidePoint(polys[i], r.holes.map(h => loopPoints(h, 0.05)));
  });
  return { hs, loops, regions, order, open, crossed, tol };
}
const mid = (s: Seg): V2 => { if (s.t === 'line') return [(s.p[0] + s.q[0]) / 2, (s.p[1] + s.q[1]) / 2]; const a = (s.a0! + s.a1!) / 2; return [s.c![0] + s.r! * Math.cos(a), s.c![1] + s.r! * Math.sin(a)]; };

/** Point intérieur : milieu du plus long tronçon d'un balayage horizontal. */
function insidePoint(outer: V2[], holes: V2[][]): V2 {
  let y0 = Infinity, y1 = -Infinity; for (const p of outer) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  let best: V2 = outer[0], bw = -1;
  for (const f of [0.5, 0.37, 0.63, 0.21, 0.79, 0.08, 0.92]) {
    const y = y0 + (y1 - y0) * f; const xs: number[] = [];
    for (const poly of [outer, ...holes]) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1])); }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) { const w = Math.min(xs[i + 1] - xs[i], (y1 - y0) * 4); if (w > bw * 1.2) { bw = w; best = [(xs[i] + xs[i + 1]) / 2, y]; } }
  }
  return best;
}

export function findRegions(sk: Sketch): Regions { const a = arrange(sk); return { regions: a.regions, open: a.open, crossed: a.crossed }; }

/** Indices des régions retenues : sélection explicite, sinon remplissage par défaut. */
export function pickRegions(rs: Region[], sel: RegionSel[]): number[] {
  if (!sel.length) return rs.map((r, i) => r.fill ? i : -1).filter(i => i >= 0);
  const out = new Set<number>();
  for (const s of sel) {
    const c = rs.map((r, i) => ({ i, r })).filter(o => o.r.key === s.k);
    if (c.length) out.add(c.sort((a, b) => d2(...a.r.inside, ...s.p) - d2(...b.r.inside, ...s.p))[0].i);
    else { const i = rs.findIndex(r => inRegion(s.p, r)); if (i >= 0) out.add(i); }
  }
  return [...out];
}

/** Contours (extérieur + trous) des profils retenus, régions adjacentes réunies. */
export function profiles(sk: Sketch, sel: RegionSel[]): { faces: { outer: Loop; holes: Loop[] }[]; open: V2[]; crossed: boolean } {
  const A = arrange(sk); const on = new Set(pickRegions(A.regions, sel));
  const inSel = (h: Half) => on.has(A.loops[h.loop].region);
  const kept = A.hs.map(h => inSel(h) && !inSel(A.hs[h.twin]));
  const seen = new Set<number>(); const outs: { l: Loop; a: number; holes: Loop[]; poly: V2[] }[] = [], ins: Loop[] = [];
  A.hs.forEach((_, i) => {
    if (!kept[i] || seen.has(i)) return; const l: Loop = []; let j = i;
    do {
      seen.add(j); l.push(A.hs[j].seg); const o = A.order[A.hs[j].to]; let k = o.indexOf(A.hs[j].twin), n = 0;
      do { k = (k - 1 + o.length) % o.length; } while (!kept[o[k]] && ++n < o.length);
      j = o[k];
    } while (j !== i && !seen.has(j));
    const m = mergeLoop(l, A.tol), a = loopArea(m); if (a > 0) outs.push({ l: m, a, holes: [], poly: loopPoints(m, 0.05) }); else ins.push(m);
  });
  for (const h of ins) { const p = mid(h[0]); const c = outs.filter(o => inPoly(p, o.poly)).sort((a, b) => a.a - b.a)[0]; c?.holes.push(h); }
  return { faces: outs.map(o => ({ outer: o.l, holes: o.holes })), open: A.open, crossed: A.crossed };
}
