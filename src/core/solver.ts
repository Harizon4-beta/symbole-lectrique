// Solveur de contraintes d'esquisse : Newton à norme minimale (moindre déplacement),
// jacobienne par différences centrées, analyse des degrés de liberté par élimination.
import { makeSpline, splAt, splNear } from './spline';
import type { ArcE, CircleE, Con, EllipseE, Ent, LineE, Sketch, SplineE, V2 } from './types';

export interface SolveResult { ok: boolean; err: number; dof: number; /** ids (points/entités) encore libres */ free: Set<string>; bad: string[] }

interface Eq { con: string | null; idx: number[]; n: number; f: (X: Float64Array, out: number[]) => void }

export const isPt = (sk: Sketch, id: string) => id in sk.pts;
export const entOf = (sk: Sketch, id: string) => sk.ents.find(e => e.id === id);
/** Points d'une entité ; `endsOf` : seulement ses deux extrémités, s'il y en a. */
export const ptsOf = (e: Ent): string[] => e.t === 'line' ? [e.a, e.b] : e.t === 'circle' ? [e.o] : e.t === 'arc' ? [e.o, e.a, e.b] : e.t === 'ellipse' ? [e.o, e.a, e.b, ...(e.p && e.q ? [e.p, e.q] : [])] : e.t === 'spline' ? [...e.p, ...(e.a ? [e.a] : []), ...(e.b ? [e.b] : [])] : [e.p];
export const endsOf = (e: Ent): string[] => e.t === 'line' || e.t === 'arc' ? [e.a, e.b] : e.t === 'ellipse' ? (e.p && e.q ? [e.p, e.q] : []) : e.t === 'spline' && (!e.closed || (e.a && e.b)) ? [e.a ?? e.p[0], e.b ?? e.p[e.p.length - 1]] : [];
export const DIMS = new Set(['dis', 'rad', 'dia', 'ang']);
export const isDim = (c: Con) => DIMS.has(c.k);

interface Sys { X: Float64Array; fixed: Uint8Array; ptIdx: Map<string, number>; rIdx: Map<string, number>; eqs: Eq[]; scale: number }

/** Regroupe les points liés par coïncidence (ou identiques). */
export function pointClusters(sk: Sketch): (id: string) => string {
  const parent = new Map<string, string>();
  const find = (a: string): string => { let p = parent.get(a) ?? a; while (p !== (parent.get(p) ?? p)) p = parent.get(p)!; return p; };
  for (const c of sk.cons) if (c.k === 'coi' && c.e.length === 2 && isPt(sk, c.e[0]) && isPt(sk, c.e[1])) parent.set(find(c.e[0]), find(c.e[1]));
  return find;
}

export function skScale(sk: Sketch): number {
  let m = 1;
  for (const p of Object.values(sk.pts)) m = Math.max(m, Math.abs(p.x), Math.abs(p.y));
  for (const e of sk.ents) if (e.t === 'circle') m = Math.max(m, e.r);
  return m;
}

function build(sk: Sketch): Sys {
  const ptIdx = new Map<string, number>(), rIdx = new Map<string, number>();
  const ids = Object.keys(sk.pts);
  const nPar = ids.length * 2 + sk.ents.filter(e => e.t === 'circle').length;
  const X = new Float64Array(nPar), fixed = new Uint8Array(nPar);
  let k = 0;
  for (const id of ids) { ptIdx.set(id, k); X[k] = sk.pts[id].x; X[k + 1] = sk.pts[id].y; k += 2; }
  for (const e of sk.ents) if (e.t === 'circle') { rIdx.set(e.id, k); X[k++] = e.r; }
  const fixPt = (id: string) => { const i = ptIdx.get(id); if (i !== undefined) fixed[i] = fixed[i + 1] = 1; };
  const entPts = ptsOf;
  fixPt('O');
  const ents = new Map(sk.ents.map(e => [e.id, e]));
  for (const e of sk.ents) if (e.ext) { entPts(e).forEach(fixPt); if (e.t === 'circle') fixed[rIdx.get(e.id)!] = 1; }
  for (const c of sk.cons) if (c.k === 'fix') for (const id of c.e) {
    if (ptIdx.has(id)) fixPt(id);
    const e = ents.get(id);
    if (e) { entPts(e).forEach(fixPt); if (e.t === 'circle') fixed[rIdx.get(e.id)!] = 1; }
  }
  const scale = skScale(sk);
  const eqs: Eq[] = [];
  const P = (id: string) => ptIdx.get(id)!;
  const eq = (con: string | null, idx: number[], n: number, f: Eq['f']) => eqs.push({ con, idx: [...new Set(idx)], n, f });
  const line = (id: string) => { const l = ents.get(id) as LineE; return [P(l.a), P(l.b)] as const; };
  const li = (id: string) => { const [a, b] = line(id); return [a, a + 1, b, b + 1]; };
  /** rayon d'un cercle ou d'un arc */
  const rad = (id: string): { idx: number[]; r: (X: Float64Array) => number; o: number } => {
    const e = ents.get(id) as CircleE | ArcE; const o = P(e.o);
    if (e.t === 'circle') { const ri = rIdx.get(e.id)!; return { idx: [o, o + 1, ri], r: X => X[ri], o }; }
    const a = P(e.a); return { idx: [o, o + 1, a, a + 1], r: X => Math.hypot(X[a] - X[o], X[a + 1] - X[o + 1]), o };
  };
  /** distance signée point (indice p) / droite (a,b) */
  const pl = (X: Float64Array, p: number, a: number, b: number) => {
    const dx = X[b] - X[a], dy = X[b + 1] - X[a + 1], l = Math.hypot(dx, dy) || 1e-12;
    return ((X[p] - X[a]) * dy - (X[p + 1] - X[a + 1]) * dx) / l;
  };
  const cl = pointClusters(sk); const xy = (ids: string[]) => ids.flatMap(q => [P(q), P(q) + 1]);
  /** écart d'un point (indice p) à une ellipse, à peu près en mm, et gradient de son équation */
  const ell = (X: Float64Array, e: EllipseE, p: number): { r: number; g: V2 } => {
    const o = P(e.o), a = P(e.a), b = P(e.b), ax = X[a] - X[o], ay = X[a + 1] - X[o + 1], A = Math.hypot(ax, ay) || 1e-9, B = Math.hypot(X[b] - X[o], X[b + 1] - X[o + 1]) || 1e-9, dx = X[p] - X[o], dy = X[p + 1] - X[o + 1], u = (dx * ax + dy * ay) / A, v = (dy * ax - dx * ay) / A;
    const gx = u / (A * A), gy = v / (B * B), k = Math.hypot(u / A, v / B); return { r: (k - 1) * k / (Math.hypot(gx, gy) || 1e-9), g: [(gx * ax - gy * ay) / A, (gx * ay + gy * ax) / A] };
  };
  const spl = (X: Float64Array, e: SplineE) => makeSpline(e.p.map(q => { const i = P(q); return [X[i], X[i + 1]] as V2; }), !!e.closed);
  /** direction d'une entité en l'un de ses bouts */
  const endDir = (X: Float64Array, e: Ent, q: string): V2 => {
    const p = P(q); if (e.t === 'line') { const a = P(e.a), b = P(e.b); return [X[b] - X[a], X[b + 1] - X[a + 1]]; } if (e.t === 'spline') { const s = spl(X, e); return splAt(s, q === e.a || q === e.b ? splNear(s, [X[p], X[p + 1]]) : cl(e.p[0]) === cl(q) ? 0 : 1, 1); } if (e.t === 'ellipse') { const g = ell(X, e, p).g; return [-g[1], g[0]]; }
    const o = P((e as ArcE).o); return [X[o + 1] - X[p + 1], X[p] - X[o]];
  };
  const onSpl = (con: string | null, p: number, e: SplineE) => eq(con, [p, p + 1, ...xy(e.p)], 1, (X, r) => { const s = spl(X, e), q: V2 = [X[p], X[p + 1]], u = splNear(s, q), a = splAt(s, u), d = splAt(s, u, 1); r[0] = (d[0] * (q[1] - a[1]) - d[1] * (q[0] - a[0])) / (Math.hypot(...d) || 1e-9); });
  for (const e of sk.ents) if (e.t === 'spline' && !e.ext) for (const q of [e.a, e.b]) if (q) onSpl(null, P(q), e);
  for (const e of sk.ents) if (e.t === 'ellipse' && !e.ext) {
    const o = P(e.o), a = P(e.a), b = P(e.b); eq(null, [o, o + 1, a, a + 1, b, b + 1], 1, (X, r) => { const ux = X[a] - X[o], uy = X[a + 1] - X[o + 1], wx = X[b] - X[o], wy = X[b + 1] - X[o + 1]; r[0] = (ux * wx + uy * wy) / (Math.sqrt(Math.hypot(ux, uy) * Math.hypot(wx, wy)) || 1e-9); });
    for (const q of endsOf(e)) { const p = P(q); eq(null, [...xy([e.o, e.a, e.b]), p, p + 1], 1, (X, r) => { r[0] = ell(X, e, p).r; }); }
  }

  for (const e of sk.ents) if (e.t === 'arc' && !e.ext) {
    const o = P(e.o), a = P(e.a), b = P(e.b);
    eq(null, [o, o + 1, a, a + 1, b, b + 1], 1, (X, r) => { r[0] = Math.hypot(X[a] - X[o], X[a + 1] - X[o + 1]) - Math.hypot(X[b] - X[o], X[b + 1] - X[o + 1]); });
  }
  const known = (id: string) => ptIdx.has(id) || ents.has(id);
  for (const c of sk.cons) {
    if (c.driven || c.k === 'fix' || !c.e.every(known)) continue;
    const [i, j] = c.e; const v = c.v ?? 0;
    const isP = (id: string) => ptIdx.has(id);
    switch (c.k) {
      case 'coi': { const a = isP(i) ? P(i) : P((ents.get(i) as ArcE).o), b = isP(j) ? P(j) : P((ents.get(j) as ArcE).o);
        eq(c.id, [a, a + 1, b, b + 1], 2, (X, r) => { r[0] = X[a] - X[b]; r[1] = X[a + 1] - X[b + 1]; }); break; }
      case 'hor': case 'ver': {
        const [a, b] = c.e.length === 1 ? line(i) : [P(i), P(j)]; const o = c.k === 'hor' ? 1 : 0;
        eq(c.id, [a + o, b + o], 1, (X, r) => { r[0] = X[a + o] - X[b + o]; }); break; }
      case 'par': case 'per': {
        const [a, b] = line(i), [d, e] = line(j);
        eq(c.id, [...li(i), ...li(j)], 1, (X, r) => {
          const ux = X[b] - X[a], uy = X[b + 1] - X[a + 1], wx = X[e] - X[d], wy = X[e + 1] - X[d + 1];
          const s = Math.sqrt(Math.hypot(ux, uy) * Math.hypot(wx, wy)) || 1e-9;
          r[0] = (c.k === 'par' ? ux * wy - uy * wx : ux * wx + uy * wy) / s;
        }); break; }
      case 'col': { const [a, b] = line(i), [d, e] = line(j);
        eq(c.id, [...li(i), ...li(j)], 2, (X, r) => { r[0] = pl(X, d, a, b); r[1] = pl(X, e, a, b); }); break; }
      case 'tan': {
        const e1 = ents.get(i)!, e2 = ents.get(j)!;
        const L = e1.t === 'line' ? e1 : e2.t === 'line' ? e2 : null;
        // extrémité commune : tangence au point de contact, sinon le système serait singulier
        let shared: [number, number] | null = null;
        for (const p of endsOf(e1)) for (const q of endsOf(e2)) if (cl(p) === cl(q)) shared ??= [P(p), P(q)];
        const other = [e1, e2].find(e => e.t === 'ellipse' || e.t === 'spline');
        if (other) {
          if (shared) { const p = endsOf(e1).find(x => P(x) === shared![0])!, q = endsOf(e2).find(x => P(x) === shared![1])!; eq(c.id, xy([...ptsOf(e1), ...ptsOf(e2)]), 1, (X, r) => { const u = endDir(X, e1, p), w = endDir(X, e2, q), m = L ? Math.hypot(...endDir(X, L, p)) : Math.hypot(...u); r[0] = (u[0] * w[1] - u[1] * w[0]) / ((Math.hypot(...u) * Math.hypot(...w)) || 1e-9) * Math.max(1, Math.min(m, 100)); }); }
          else if (L && other.t === 'ellipse') { const [a, b] = line(L.id), o = P(other.o), x = P(other.a), y = P(other.b), sg = Math.sign(pl(X, o, a, b)) || 1; eq(c.id, [...li(L.id), ...xy([other.o, other.a, other.b])], 1, (X, r) => { const d = pl(X, o, a, b); r[0] = d * sg - Math.hypot(pl(X, x, a, b) - d, pl(X, y, a, b) - d); }); }
          break;
        }
        if (L) {
          const C = (L === e1 ? e2 : e1) as CircleE | ArcE; const R = rad(C.id); const [a, b] = line(L.id);
          if (shared) {
            const p = L === e1 ? shared[1] : shared[0];
            eq(c.id, [...li(L.id), R.o, R.o + 1, p, p + 1], 1, (X, r) => {
              const dx = X[b] - X[a], dy = X[b + 1] - X[a + 1], l = Math.hypot(dx, dy) || 1e-9;
              r[0] = (dx * (X[p] - X[R.o]) + dy * (X[p + 1] - X[R.o + 1])) / l;
            });
          } else {
            const sg = Math.sign(pl(X, R.o, a, b)) || 1;
            eq(c.id, [...li(L.id), ...R.idx], 1, (X, r) => { r[0] = pl(X, R.o, a, b) * sg - R.r(X); });
          }
        } else {
          const A = rad(i), B = rad(j);
          if (shared) {
            const p = shared[0];
            eq(c.id, [A.o, A.o + 1, B.o, B.o + 1, p, p + 1], 1, (X, r) => {
              const ux = X[p] - X[A.o], uy = X[p + 1] - X[A.o + 1], wx = X[p] - X[B.o], wy = X[p + 1] - X[B.o + 1];
              r[0] = (ux * wy - uy * wx) / (Math.sqrt(Math.hypot(ux, uy) * Math.hypot(wx, wy)) || 1e-9);
            });
          } else {
            const inner = c.s === -1; const big = Math.sign(A.r(X) - B.r(X)) || 1;
            eq(c.id, [...A.idx, ...B.idx], 1, (X, r) => {
              const d = Math.hypot(X[A.o] - X[B.o], X[A.o + 1] - X[B.o + 1]);
              r[0] = d - (inner ? (A.r(X) - B.r(X)) * big : A.r(X) + B.r(X));
            });
          }
        }
        break; }
      case 'equ': {
        if (ents.get(i)!.t === 'line') { const [a, b] = line(i), [d, e] = line(j);
          eq(c.id, [...li(i), ...li(j)], 1, (X, r) => { r[0] = Math.hypot(X[b] - X[a], X[b + 1] - X[a + 1]) - Math.hypot(X[e] - X[d], X[e + 1] - X[d + 1]); });
        } else { const A = rad(i), B = rad(j); eq(c.id, [...A.idx, ...B.idx], 1, (X, r) => { r[0] = A.r(X) - B.r(X); }); }
        break; }
      case 'mid': { const p = P(i), [a, b] = line(j);
        eq(c.id, [p, p + 1, ...li(j)], 2, (X, r) => { r[0] = X[p] - (X[a] + X[b]) / 2; r[1] = X[p + 1] - (X[a + 1] + X[b + 1]) / 2; }); break; }
      case 'on': { const p = P(i), e = ents.get(j)!;
        if (e.t === 'line') { const [a, b] = line(j); eq(c.id, [p, p + 1, ...li(j)], 1, (X, r) => { r[0] = pl(X, p, a, b); }); }
        else if (e.t === 'ellipse') eq(c.id, [p, p + 1, ...xy([e.o, e.a, e.b])], 1, (X, r) => { r[0] = ell(X, e, p).r; });
        else if (e.t === 'spline') { if (!ptsOf(e).includes(i)) onSpl(c.id, p, e); }
        else if (e.t !== 'point') { const R = rad(j); eq(c.id, [p, p + 1, ...R.idx], 1, (X, r) => { r[0] = Math.hypot(X[p] - X[R.o], X[p + 1] - X[R.o + 1]) - R.r(X); }); }
        break; }
      case 'sym': { const p = P(i), q = P(j), [a, b] = line(c.e[2]);
        eq(c.id, [p, p + 1, q, q + 1, ...li(c.e[2])], 2, (X, r) => {
          const dx = X[b] - X[a], dy = X[b + 1] - X[a + 1], l = Math.hypot(dx, dy) || 1e-9;
          const mx = (X[p] + X[q]) / 2, my = (X[p + 1] + X[q + 1]) / 2;
          r[0] = ((mx - X[a]) * dy - (my - X[a + 1]) * dx) / l;
          r[1] = ((X[q] - X[p]) * dx + (X[q + 1] - X[p + 1]) * dy) / l;
        }); break; }
      case 'vec': { const [a, b, p, q] = c.e.map(P); eq(c.id, xy(c.e), 2, (X, r) => { r[0] = X[q] - X[p] - X[b] + X[a]; r[1] = X[q + 1] - X[p + 1] - X[b + 1] + X[a + 1]; }); break; }
      case 'rot': { const [p, q, o] = c.e.map(P), C = Math.cos(v * Math.PI / 180), S = Math.sin(v * Math.PI / 180); eq(c.id, xy(c.e), 2, (X, r) => { const dx = X[p] - X[o], dy = X[p + 1] - X[o + 1]; r[0] = X[q] - X[o] - dx * C + dy * S; r[1] = X[q + 1] - X[o + 1] - dx * S - dy * C; }); break; }
      case 'ofs': {
        const D = (i: string, j: string): { idx: number[]; f: (X: Float64Array) => number } => { if (ents.get(i)!.t === 'line') { const [a, b] = line(i), [d] = line(j); return { idx: [...li(i), d, d + 1], f: X => pl(X, d, a, b) }; } const A = rad(i), B = rad(j); return { idx: [...A.idx, ...B.idx], f: X => B.r(X) - A.r(X) }; };
        const A = D(c.e[0], c.e[1]), B = D(c.e[2], c.e[3]), s = (Math.sign(A.f(X)) || 1) * (Math.sign(B.f(X)) || 1); eq(c.id, [...A.idx, ...B.idx], 1, (X, r) => { r[0] = A.f(X) - s * B.f(X); }); break; }
      case 'rad': case 'dia': { const R = rad(i); const t = c.k === 'dia' ? v / 2 : v; eq(c.id, R.idx, 1, (X, r) => { r[0] = R.r(X) - t; }); break; }
      case 'dis': {
        const e1 = isP(i) ? null : ents.get(i)!, e2 = j === undefined ? null : isP(j) ? null : ents.get(j)!;
        const cen = (id: string, e: Ent | null) => e ? P((e as CircleE).o) : P(id);
        const isL1 = e1?.t === 'line', isL2 = e2?.t === 'line';
        if (j === undefined || (!isL1 && !isL2)) {
          const [a, b] = j === undefined ? line(i) : [cen(i, e1), cen(j, e2)];
          if (c.ax) { const o = c.ax === 'h' ? 0 : 1; const sg = Math.sign(X[b + o] - X[a + o]) || 1;
            eq(c.id, [a + o, b + o], 1, (X, r) => { r[0] = (X[b + o] - X[a + o]) * sg - v; }); }
          else eq(c.id, [a, a + 1, b, b + 1], 1, (X, r) => { r[0] = Math.hypot(X[b] - X[a], X[b + 1] - X[a + 1]) - v; });
        } else if (isL1 && isL2) {
          const [a, b] = line(i), [d, e] = line(j);
          const sg = Math.sign(pl(X, d, a, b) + pl(X, e, a, b)) || 1;
          eq(c.id, [...li(i), ...li(j)], 2, (X, r) => { r[0] = pl(X, d, a, b) * sg - v; r[1] = pl(X, e, a, b) * sg - v; });
        } else {
          const L = isL1 ? i : j, p = isL1 ? cen(j, e2) : cen(i, e1); const [a, b] = line(L);
          const sg = Math.sign(pl(X, p, a, b)) || 1;
          eq(c.id, [p, p + 1, ...li(L)], 1, (X, r) => { r[0] = pl(X, p, a, b) * sg - v; });
        }
        break; }
      case 'ang': { const [a, b] = line(i), [d, e] = line(j); const [q1, q2] = c.q ?? [1, 1];
        const ang = (X: Float64Array) => {
          const ux = (X[b] - X[a]) * q1, uy = (X[b + 1] - X[a + 1]) * q1, wx = (X[e] - X[d]) * q2, wy = (X[e + 1] - X[d + 1]) * q2;
          return Math.atan2(ux * wy - uy * wx, ux * wx + uy * wy);
        };
        const sg = Math.sign(ang(X)) || 1, t = v * Math.PI / 180 * sg;
        const s = (Math.hypot(X[b] - X[a], X[b + 1] - X[a + 1]) + Math.hypot(X[e] - X[d], X[e + 1] - X[d + 1])) / 2 || 1;
        eq(c.id, [...li(i), ...li(j)], 1, (X, r) => { let q = ang(X) - t; q -= Math.round(q / (2 * Math.PI)) * 2 * Math.PI; r[0] = q * s; }); break; }
    }
  }
  return { X, fixed, ptIdx, rIdx, eqs, scale };
}

function residuals(s: Sys, X: Float64Array): Float64Array {
  let m = 0; for (const e of s.eqs) m += e.n;
  const r = new Float64Array(m); const o: number[] = []; let k = 0;
  for (const e of s.eqs) { e.f(X, o); for (let i = 0; i < e.n; i++) r[k++] = o[i]; }
  return r;
}

/** Jacobienne dense m × n (n = paramètres libres). */
function jacobian(s: Sys, X: Float64Array, col: Int32Array, n: number): { J: Float64Array[]; } {
  const J: Float64Array[] = []; const h = 1e-6 * Math.max(1, s.scale * 0.1); const a: number[] = [], b: number[] = [];
  for (const e of s.eqs) {
    const rows = Array.from({ length: e.n }, () => new Float64Array(n));
    for (const p of e.idx) {
      const c = col[p]; if (c < 0) continue;
      const x = X[p];
      X[p] = x + h; e.f(X, a); X[p] = x - h; e.f(X, b); X[p] = x;
      for (let i = 0; i < e.n; i++) rows[i][c] = (a[i] - b[i]) / (2 * h);
    }
    J.push(...rows);
  }
  return { J };
}

/** Résout (J W Jᵀ) y = b par Cholesky LDLᵀ en ignorant les lignes dépendantes. */
function solveNormal(J: Float64Array[], W: Float64Array, b: Float64Array): Float64Array {
  const m = J.length, n = W.length;
  const A = Array.from({ length: m }, () => new Float64Array(m));
  let mx = 0;
  for (let i = 0; i < m; i++) for (let j = 0; j <= i; j++) {
    let t = 0; const a = J[i], c = J[j]; for (let k = 0; k < n; k++) if (a[k] !== 0) t += a[k] * c[k] * W[k];
    A[i][j] = t; if (i === j) mx = Math.max(mx, t);
  }
  const D = new Float64Array(m), y = new Float64Array(m), eps = 1e-10 * (mx || 1);
  for (let j = 0; j < m; j++) {
    let d = A[j][j]; for (let k = 0; k < j; k++) d -= A[j][k] * A[j][k] * D[k];
    D[j] = d > eps ? d : 0;
    for (let i = j + 1; i < m; i++) {
      if (!D[j]) { A[i][j] = 0; continue; }
      let t = A[i][j]; for (let k = 0; k < j; k++) if (D[k]) t -= A[i][k] * A[j][k] * D[k];
      A[i][j] = t / D[j];
    }
  }
  for (let i = 0; i < m; i++) { let t = b[i]; for (let k = 0; k < i; k++) t -= A[i][k] * y[k]; y[i] = D[i] ? t : 0; }
  for (let i = 0; i < m; i++) y[i] = D[i] ? y[i] / D[i] : 0;
  for (let i = m - 1; i >= 0; i--) { if (!D[i]) { y[i] = 0; continue; } let t = y[i]; for (let k = i + 1; k < m; k++) t -= A[k][i] * y[k]; y[i] = t; }
  return y;
}

const maxAbs = (r: Float64Array) => { let m = 0; for (const v of r) m = Math.max(m, Math.abs(v)); return m; };

/**
 * Résout l'esquisse en place. `heavy` : points (ou cercles) manipulés à la main,
 * que le solveur évite de déplacer. Si la résolution échoue, l'esquisse n'est pas modifiée.
 */
export function solve(sk: Sketch, opts: { heavy?: string[]; analyse?: boolean; force?: boolean } = {}): SolveResult {
  const s = build(sk);
  const col = new Int32Array(s.X.length).fill(-1); const vars: number[] = [];
  for (let i = 0; i < s.X.length; i++) if (!s.fixed[i]) { col[i] = vars.length; vars.push(i); }
  const n = vars.length;
  const W = new Float64Array(n).fill(1);
  for (const id of opts.heavy ?? []) {
    const i = s.ptIdx.get(id), r = s.rIdx.get(id);
    for (const q of i !== undefined ? [i, i + 1] : r !== undefined ? [r] : []) if (col[q] >= 0) W[col[q]] = 1 / 400;
  }
  const X = s.X.slice(); let r = residuals(s, X), err = maxAbs(r);
  const tol = 1e-10 * Math.max(1, s.scale);
  for (let it = 0; it < 60 && err > tol; it++) {
    const { J } = jacobian(s, X, col, n);
    const y = solveNormal(J, W, r);
    const dx = new Float64Array(n);
    for (let i = 0; i < J.length; i++) if (y[i]) for (let k = 0; k < n; k++) dx[k] -= J[i][k] * y[i] * W[k];
    let t = 1, best = err, Xn = X, rn = r;
    const n0 = norm(r);
    for (let ls = 0; ls < 12; ls++, t /= 2) {
      const X2 = X.slice(); for (let k = 0; k < n; k++) X2[vars[k]] += dx[k] * t;
      const r2 = residuals(s, X2);
      if (norm(r2) < n0 * (1 - 1e-4 * t)) { Xn = X2; rn = r2; best = maxAbs(r2); break; }
    }
    if (Xn === X) break;
    X.set(Xn); r = rn; err = best;
  }
  const ok = err < 1e-6 * Math.max(1, s.scale * 0.01) && [...s.rIdx.values()].every(i => X[i] > 0);
  const bad: string[] = [];
  if (!ok) { let k = 0; for (const e of s.eqs) { let w = 0; for (let i = 0; i < e.n; i++) w = Math.max(w, Math.abs(r[k++])); if (w > 1e-5 && e.con) bad.push(e.con); } }
  if (ok || opts.force) {
    for (const [id, i] of s.ptIdx) { sk.pts[id].x = X[i]; sk.pts[id].y = X[i + 1]; }
    for (const e of sk.ents) if (e.t === 'circle') e.r = X[s.rIdx.get(e.id)!];
  }
  let dof = -1; const free = new Set<string>();
  if (opts.analyse !== false) {
    const { J } = jacobian(s, X, col, n);
    const { rank, det } = analyse(J, n);
    dof = n - rank;
    const isFree = (i: number) => col[i] >= 0 && !det[col[i]];
    for (const [id, i] of s.ptIdx) if (isFree(i) || isFree(i + 1)) free.add(id);
    for (const e of sk.ents) {
      const pts = ptsOf(e);
      if (pts.some(p => free.has(p)) || (e.t === 'circle' && isFree(s.rIdx.get(e.id)!))) free.add(e.id);
    }
  }
  return { ok, err, dof, free, bad };
}
const norm = (r: Float64Array) => { let s = 0; for (const v of r) s += v * v; return Math.sqrt(s); };

/** Rang et paramètres entièrement déterminés (ligne nulle dans le noyau). */
function analyse(J: Float64Array[], n: number): { rank: number; det: boolean[] } {
  const R = J.map(r => { const l = norm(r) || 1; return r.map(v => v / l); });
  const pivots: number[] = []; let rank = 0; const used = new Array(n).fill(false);
  for (let i = 0; i < R.length && rank < n; i++) {
    let br = -1, bc = -1, bv = 1e-6;
    for (let a = rank; a < R.length; a++) for (let c = 0; c < n; c++) if (!used[c]) { const v = Math.abs(R[a][c]); if (v > bv) { bv = v; br = a; bc = c; } }
    if (br < 0) break;
    [R[rank], R[br]] = [R[br], R[rank]]; used[bc] = true; pivots.push(bc);
    const p = R[rank], pv = p[bc]; for (let c = 0; c < n; c++) p[c] /= pv;
    for (let a = 0; a < R.length; a++) if (a !== rank) { const f = R[a][bc]; if (f) for (let c = 0; c < n; c++) R[a][c] -= f * p[c]; }
    rank++;
  }
  const det = new Array(n).fill(false);
  for (let k = 0; k < rank; k++) { let z = true; for (let c = 0; c < n; c++) if (!used[c] && Math.abs(R[k][c]) > 1e-5) { z = false; break; } det[pivots[k]] = z; }
  return { rank, det };
}

/** Valeur mesurée d'une cote (mm ou degrés). */
export function measure(sk: Sketch, c: Con): number {
  const s = build({ ...sk, cons: [{ ...c, v: 0, driven: false }] });
  if (c.k === 'ang') {
    const [l1, l2] = c.e.map(id => entOf(sk, id) as LineE); const [q1, q2] = c.q ?? [1, 1]; const p = sk.pts;
    const ux = (p[l1.b].x - p[l1.a].x) * q1, uy = (p[l1.b].y - p[l1.a].y) * q1, wx = (p[l2.b].x - p[l2.a].x) * q2, wy = (p[l2.b].y - p[l2.a].y) * q2;
    return Math.abs(Math.atan2(ux * wy - uy * wx, ux * wx + uy * wy)) * 180 / Math.PI;
  }
  const last = s.eqs[s.eqs.length - 1]; if (!last || last.con !== c.id) return 0;
  const o: number[] = []; last.f(s.X, o); const v = Math.abs(o[0]);
  return c.k === 'dia' ? v * 2 : v;
}

/** Change la valeur d'une cote progressivement pour rester sur la même configuration. */
export function setDim(sk: Sketch, id: string, v: number): boolean {
  const c = sk.cons.find(c => c.id === id); if (!c) return false;
  const save = JSON.stringify(sk); const v0 = c.driven ? v : c.v ?? measure(sk, c);
  const ratio = v0 > 1e-9 && v > 1e-9 ? Math.abs(Math.log(v / v0)) : 1;
  const steps = Math.max(1, Math.min(24, Math.ceil(ratio / 0.25)));
  for (let i = 1; i <= steps; i++) {
    c.v = v0 + (v - v0) * i / steps;
    if (!solve(sk, { analyse: false }).ok && i === steps) { Object.assign(sk, JSON.parse(save)); return false; }
  }
  c.v = v; return true;
}

/** Nombre de degrés de liberté supprimés par l'ajout d'une contrainte (0 = redondante). */
export function rankGain(sk: Sketch, c: Con): number {
  const base = { ...sk, cons: sk.cons.filter(x => x.id !== c.id) };
  const clone = (s: Sketch): Sketch => JSON.parse(JSON.stringify(s));
  return solve(clone(base)).dof - solve(clone({ ...base, cons: [...base.cons, { ...c, driven: false }] }), { force: true }).dof;
}
