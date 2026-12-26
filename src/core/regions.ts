// Arrangement plan d'une esquisse : intersections, segments, contours fermés et régions.
import { TAU, d2, norm2pi, sweep } from './math';
import { skScale } from './solver';
import { makeSpline, splAt, splNear, splSub, type Spl } from './spline';
import type { Ent, RegionSel, Sketch, V2 } from './types';

/** Ellipse (repère x, y et demi-axes) ou spline. */
export type Geo = { k: 'ell'; c: V2; x: V2; A: number; B: number } | { k: 'spl'; s: Spl };
/** Portion de courbe orientée. Pour un arc, `a0`→`a1` dans le sens `ccw` ; pour une autre courbe, `u0`→`u1` sur `k`. */
export interface Seg {
  ent: string; t: 'line' | 'arc' | 'cv';
  p: V2; q: V2;
  c?: V2; r?: number; a0?: number; a1?: number; ccw?: boolean;
  k?: Curve; u0?: number; u1?: number;
}
export type Loop = Seg[];
export interface Region { key: string; outer: Loop; holes: Loop[]; area: number; depth: number; inside: V2; fill: boolean }
export interface Regions { regions: Region[]; open: V2[]; crossed: boolean }

export interface Curve { ent: string; t: 'line' | 'arc' | 'cv'; a: V2; b: V2; c: V2; r: number; a0: number; sw: number; full: boolean; g?: Geo; /** longueur approchée */ L?: number }

export function curveOf(sk: Sketch, e: Ent): Curve | null {
  const P = (id: string): V2 => [sk.pts[id].x, sk.pts[id].y];
  if (e.t === 'line') { const a = P(e.a), b = P(e.b); return d2(...a, ...b) < 1e-9 ? null : { ent: e.id, t: 'line', a, b, c: [0, 0], r: 0, a0: 0, sw: 0, full: false }; }
  if (e.t === 'circle') { const c = P(e.o); const p: V2 = [c[0] + e.r, c[1]]; return { ent: e.id, t: 'arc', a: p, b: p, c, r: e.r, a0: 0, sw: TAU, full: true }; }
  if (e.t === 'arc') {
    const c = P(e.o), a = P(e.a), b = P(e.b), r = d2(...c, ...a); if (r < 1e-9) return null;
    const a0 = Math.atan2(a[1] - c[1], a[0] - c[0]), a1 = Math.atan2(b[1] - c[1], b[0] - c[0]);
    return { ent: e.id, t: 'arc', a, b, c, r, a0, sw: sweep(a0, a1), full: false };
  }
  if (e.t === 'ellipse') {
    const c = P(e.o), a = P(e.a), b = P(e.b), A = d2(...c, ...a), B = d2(...c, ...b); if (A < 1e-9 || B < 1e-9) return null; const x: V2 = [(a[0] - c[0]) / A, (a[1] - c[1]) / A], g: Geo = { k: 'ell', c, x, A, B };
    const an = (p: V2) => { const dx = p[0] - c[0], dy = p[1] - c[1]; return Math.atan2((dy * x[0] - dx * x[1]) / B, (dx * x[0] + dy * x[1]) / A); };
    return size(e.p && e.q ? { ent: e.id, t: 'cv', a: P(e.p), b: P(e.q), c, r: 0, a0: an(P(e.p)), sw: sweep(an(P(e.p)), an(P(e.q))), full: false, g } : { ent: e.id, t: 'cv', a, b: a, c, r: 0, a0: 0, sw: TAU, full: true, g });
  }
  if (e.t === 'spline') { const p = e.p.map(P); if (p.length < 2 || p.every(q => d2(...q, ...p[0]) < 1e-9)) return null; let s = makeSpline(p, !!e.closed); const cut = !!e.a || !!e.b; if (cut) { const u = e.a ? splNear(s, P(e.a)) : 0; let v = e.b ? splNear(s, P(e.b)) : 1; if (v <= u + 1e-9) { if (!e.closed) return null; v += 1; } s = splSub(s, u, v); } const full = !!e.closed && !cut; return size({ ent: e.id, t: 'cv', a: s.p[0], b: s.p[s.p.length - 1], c: [0, 0], r: 0, a0: 0, sw: 1, full, g: { k: 'spl', s } }); }
  return null;
}
const size = (k: Curve): Curve => { let L = 0, q = at(k, 0); for (let i = 1; i <= 48; i++) { const p = at(k, i / 48); L += d2(...p, ...q); q = p; } k.L = L; return k; };
export const isSpline = (k: Curve) => k.g?.k === 'spl';
/** point au paramètre u ∈ [0,1] */
export const at = (k: Curve, u: number): V2 => {
  if (k.t === 'line') return [k.a[0] + (k.b[0] - k.a[0]) * u, k.a[1] + (k.b[1] - k.a[1]) * u]; const w = k.a0 + k.sw * u; if (k.t === 'arc') return [k.c[0] + k.r * Math.cos(w), k.c[1] + k.r * Math.sin(w)];
  const g = k.g!; if (g.k === 'spl') return splAt(g.s, u); const x = g.A * Math.cos(w), y = g.B * Math.sin(w); return [g.c[0] + x * g.x[0] - y * g.x[1], g.c[1] + x * g.x[1] + y * g.x[0]];
};
/** dérivée d'ordre 1 ou 2 par rapport à u */
export const der = (k: Curve, u: number, o: 1 | 2 = 1): V2 => {
  if (k.t === 'line') return o === 1 ? [k.b[0] - k.a[0], k.b[1] - k.a[1]] : [0, 0]; const w = k.a0 + k.sw * u, c = o === 1 ? -Math.sin(w) * k.sw : -Math.cos(w) * k.sw * k.sw, s = o === 1 ? Math.cos(w) * k.sw : -Math.sin(w) * k.sw * k.sw; if (k.t === 'arc') return [k.r * c, k.r * s];
  const g = k.g!; if (g.k === 'spl') return splAt(g.s, u, o); return [g.A * c * g.x[0] - g.B * s * g.x[1], g.A * c * g.x[1] + g.B * s * g.x[0]];
};
export const lengthOf = (k: Curve) => k.t === 'line' ? d2(...k.a, ...k.b) : k.t === 'arc' ? k.sw * k.r : k.L!;
/** Paramètres d'un tracé fidèle entre u0 et u1 : `da` = angle maximal entre deux cordes. */
export function sampleU(k: Curve, u0: number, u1: number, da = 0.12): number[] {
  const n = k.t === 'line' ? 1 : isSpline(k) ? 0 : Math.max(2, Math.ceil(Math.abs(u1 - u0) * k.sw / da)); if (n) return Array.from({ length: n + 1 }, (_, i) => u0 + (u1 - u0) * i / n);
  const s = (k.g as { s: Spl }).s, lo = Math.min(u0, u1), hi = Math.max(u0, u1), c = [lo, ...s.kn.filter(x => x > lo + 1e-9 && x < hi - 1e-9), hi], o = [lo], m = Math.max(4, Math.min(24, Math.ceil(1.2 / da))); for (let i = 1; i < c.length; i++) for (let j = 1; j <= m; j++) o.push(c[i - 1] + (c[i] - c[i - 1]) * j / m); return u0 <= u1 ? o : o.reverse();
}
/** paramètre du point (supposé sur la courbe porteuse) */
export function paramOf(k: Curve, p: V2): number {
  if (k.t === 'line') { const dx = k.b[0] - k.a[0], dy = k.b[1] - k.a[1]; return ((p[0] - k.a[0]) * dx + (p[1] - k.a[1]) * dy) / (dx * dx + dy * dy); }
  if (k.g?.k === 'spl') return splNear(k.g.s, p); let w = Math.atan2(p[1] - k.c[1], p[0] - k.c[0]);
  if (k.g?.k === 'ell') { // point de l'ellipse le plus proche, par Newton
    const g = k.g, dx = p[0] - g.c[0], dy = p[1] - g.c[1], X = dx * g.x[0] + dy * g.x[1], Y = dy * g.x[0] - dx * g.x[1]; w = Math.atan2(Y / g.B, X / g.A); const f = (t: number) => Math.hypot(g.A * Math.cos(t) - X, g.B * Math.sin(t) - Y); let b = f(w);
    for (let n = 0; n < 20; n++) { const C = Math.cos(w), S = Math.sin(w), ex = g.A * C - X, ey = g.B * S - Y; const d1 = -ex * g.A * S + ey * g.B * C, sp = g.A * g.A * S * S + g.B * g.B * C * C, H = sp - ex * g.A * C - ey * g.B * S; const t = w - d1 / (H > sp * 0.2 ? H : sp), v = f(t); if (v > b + 1e-12) break; const stop = Math.abs(t - w) < 1e-14; w = t; b = v; if (stop) break; }
  }
  const a = norm2pi(w - k.a0); let u = a / k.sw;
  if (u > 1 && TAU - a < a - k.sw) u = (a - TAU) / k.sw;
  return u;
}
/** Croisements de deux courbes quelconques : polylignes, puis Newton. */
function meet(A: Curve, B: Curve, tol: number, on: (k: Curve, p: V2) => boolean): V2[] {
  const out: V2[] = []; const put = (p: V2) => { if (!out.some(q => d2(...q, ...p) < tol * 8)) out.push(p); };
  for (const [a, b] of [[A, B], [B, A]]) if (!a.full) for (const p of [a.a, a.b]) if (on(b, p) && d2(...at(b, paramOf(b, p)), ...p) < tol) put(p);
  const ua = sampleU(A, 0, 1, 0.08), ub = sampleU(B, 0, 1, 0.08), pa = ua.map(u => at(A, u)), pb = ub.map(u => at(B, u)); const box = (p: V2[]) => [Math.min(...p.map(q => q[0])), Math.min(...p.map(q => q[1])), Math.max(...p.map(q => q[0])), Math.max(...p.map(q => q[1]))], x = box(pa), y = box(pb), m = (lengthOf(A) + lengthOf(B)) * 0.01; if (x[0] > y[2] + m || y[0] > x[2] + m || x[1] > y[3] + m || y[1] > x[3] + m) return out;
  const solve = (u: number, v: number) => { for (let n = 0; n < 24; n++) { const p = at(A, u), q = at(B, v), s = der(A, u), t = der(B, v), ex = q[0] - p[0], ey = q[1] - p[1], den = s[0] * t[1] - s[1] * t[0]; if (Math.hypot(ex, ey) < tol * 1e-3) break; if (Math.abs(den) < 1e-12 * Math.hypot(...s) * Math.hypot(...t)) return; const lim = (z: number) => Math.max(-0.1, Math.min(0.1, z)); u += lim((ex * t[1] - ey * t[0]) / den); v += lim((ex * s[1] - ey * s[0]) / den); if (!A.full) u = Math.max(0, Math.min(1, u)); if (!B.full) v = Math.max(0, Math.min(1, v)); } const p = at(A, u); if (d2(...p, ...at(B, v)) < tol) put(p); };
  for (let i = 0; i + 1 < pa.length; i++) for (let j = 0; j + 1 < pb.length; j++) {
    const [p, q, r, s] = [pa[i], pa[i + 1], pb[j], pb[j + 1]], e = (d2(...p, ...q) + d2(...r, ...s)) * 0.05; if (Math.max(p[0], q[0]) < Math.min(r[0], s[0]) - e || Math.max(r[0], s[0]) < Math.min(p[0], q[0]) - e || Math.max(p[1], q[1]) < Math.min(r[1], s[1]) - e || Math.max(r[1], s[1]) < Math.min(p[1], q[1]) - e) continue;
    const ax = q[0] - p[0], ay = q[1] - p[1], bx = s[0] - r[0], by = s[1] - r[1], den = ax * by - ay * bx; const f = Math.abs(den) < 1e-14 ? 0.5 : ((r[0] - p[0]) * by - (r[1] - p[1]) * bx) / den, g = Math.abs(den) < 1e-14 ? 0.5 : ((r[0] - p[0]) * ay - (r[1] - p[1]) * ax) / den; if (f < -0.6 || f > 1.6 || g < -0.6 || g > 1.6) continue;
    const cl = (z: number) => Math.max(0, Math.min(1, z)); solve(ua[i] + (ua[i + 1] - ua[i]) * cl(f), ub[j] + (ub[j + 1] - ub[j]) * cl(g));
  }
  return out;
}

/** Points d'intersection des courbes porteuses, limités aux deux courbes (tolérance). */
export function intersect(A: Curve, B: Curve, tol: number): V2[] {
  const out: V2[] = [];
  const on = (k: Curve, p: V2) => { if (k.full) return true; const u = paramOf(k, p); const L = lengthOf(k); return u * L > -tol && (u - 1) * L < tol; };
  const push = (p: V2) => { if (on(A, p) && on(B, p)) out.push(p); };
  if (A.t === 'cv' || B.t === 'cv') return meet(A, B, tol, on);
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
    const e = tol / lengthOf(k);
    const us = cut[i].map(u => k.full ? ((u % 1) + 1) % 1 : u).sort((a, b) => a - b);
    const o: number[] = k.full ? [] : [0];
    for (const u of us) if (k.full ? (!o.length || u - o[o.length - 1] > e) : (u > e && u < 1 - e && u - o[o.length - 1] > e)) o.push(u);
    if (k.full) { if (o.length > 1 && o[0] + 1 - o[o.length - 1] < e) o.pop(); } else o.push(1);
    return { k, us: o };
  });
}

interface Half { seg: Seg; from: number; to: number; ang: number; cur: number; twin: number; next: number; loop: number }

export const segOf = (k: Curve, u0: number, u1: number): Seg => k.t === 'cv' ? { ent: k.ent, t: 'cv', p: at(k, u0), q: at(k, u1), k, u0, u1 } : k.t === 'line'
  ? { ent: k.ent, t: 'line', p: at(k, u0), q: at(k, u1) }
  : { ent: k.ent, t: 'arc', p: at(k, u0), q: at(k, u1), c: k.c, r: k.r, a0: k.a0 + k.sw * u0, a1: k.a0 + k.sw * u1, ccw: true };
export const rev = (s: Seg): Seg => s.t === 'cv' ? { ...s, p: s.q, q: s.p, u0: s.u1, u1: s.u0 } : s.t === 'line' ? { ...s, p: s.q, q: s.p } : { ...s, p: s.q, q: s.p, a0: s.a1, a1: s.a0, ccw: !s.ccw };

/** Aire signée d'un contour. */
export function loopArea(l: Loop): number {
  let s = 0;
  for (const g of l) if (g.t === 'cv') s += sector(g); else { s += (g.p[0] * g.q[1] - g.q[0] * g.p[1]) / 2; if (g.t === 'arc') { const w = g.a1! - g.a0!; s += g.r! * g.r! * (w - Math.sin(w)) / 2; } }
  return s;
}
/** ½∫(x dy − y dx) le long d'une portion d'ellipse ou de spline (exact). */
function sector(g: Seg): number {
  const G = g.k!.g!, u0 = g.u0!, u1 = g.u1!; if (G.k === 'ell') return (G.c[0] * (g.q[1] - g.p[1]) - G.c[1] * (g.q[0] - g.p[0]) + G.A * G.B * g.k!.sw * (u1 - u0)) / 2;
  const lo = Math.min(u0, u1), hi = Math.max(u0, u1), c = [lo, ...G.s.kn.filter(x => x > lo && x < hi), hi]; let s = 0; for (let i = 1; i < c.length; i++) { const m = (c[i] + c[i - 1]) / 2, h = (c[i] - c[i - 1]) / 2; for (const [x, w] of [[-0.7745966692414834, 5 / 9], [0, 8 / 9], [0.7745966692414834, 5 / 9]]) { const p = at(g.k!, m + h * x), d = der(g.k!, m + h * x); s += w * h * (p[0] * d[1] - p[1] * d[0]) / 2; } } return u0 <= u1 ? s : -s;
}
/** Discrétise un contour. */
export function loopPoints(l: Loop, da = 0.12): V2[] {
  const o: V2[] = [];
  for (const g of l) {
    if (g.t === 'line') { o.push(g.p); continue; } if (g.t === 'cv') { sampleU(g.k!, g.u0!, g.u1!, da).slice(0, -1).forEach(u => o.push(at(g.k!, u))); continue; }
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
    if (a.t === 'cv') { if (a.k !== b.k || (a.u1! > a.u0!) !== (b.u1! > b.u0!)) return null; const u1 = a.u1! + b.u1! - b.u0!; return isSpline(a.k!) && (Math.max(a.u0!, u1) > 1 + 1e-9 || Math.min(a.u0!, u1) < -1e-9) ? null : { ...a, q: b.q, u1 }; }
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
    if (k.full && isSpline(k) && us.length && us[0] > 1e-9) us.unshift(0); // une spline fermée garde son point de départ comme sommet
    const list = k.full ? (us.length ? us.map((u, i) => [u, i + 1 < us.length ? us[i + 1] : us[0] + 1]) : [[0, 1]]) : us.slice(1).map((u, i) => [us[i], u]);
    for (const [u0, u1] of list) {
      const s = segOf(k, u0, u1), a = node(s.p), b = node(s.q); if (a === b && (s.t === 'line' || Math.abs(u1 - u0) * lengthOf(k) < tol * 8)) continue;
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
    if (s.t === 'cv') { const f = s.u1! > s.u0! ? 1 : -1, d = der(s.k!, s.u0!), c = der(s.k!, s.u0!, 2), l = Math.hypot(...d) || 1; return [Math.atan2(d[1] * f, d[0] * f), f * (d[0] * c[1] - d[1] * c[0]) / l ** 3]; }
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
export const mid = (s: Seg): V2 => { if (s.t === 'cv') return at(s.k!, (s.u0! + s.u1!) / 2); if (s.t === 'line') return [(s.p[0] + s.q[0]) / 2, (s.p[1] + s.q[1]) / 2]; const a = (s.a0! + s.a1!) / 2; return [s.c![0] + s.r! * Math.cos(a), s.c![1] + s.r! * Math.sin(a)]; };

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
