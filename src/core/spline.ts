// Spline cubique passant par des points : courbure continue, extrémités naturelles, ou boucle fermée.
import type { V2 } from './types';

export interface Spl { /** nœuds, de 0 à 1 */ kn: number[]; p: V2[]; /** dérivées secondes */ m: V2[]; closed: boolean }

/** Paramètre proportionnel à la longueur des cordes. Pour une boucle, le premier point est répété à la fin. */
export function makeSpline(pts: V2[], closed = false): Spl {
  const p = closed ? [...pts, pts[0]] : pts, n = p.length - 1; const h: number[] = []; let L = 0; for (let i = 0; i < n; i++) { const d = Math.max(1e-9, Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1])); h.push(d); L += d; }
  const kn = [0]; for (let i = 0; i < n; i++) { h[i] /= L; kn.push(i === n - 1 ? 1 : kn[i] + h[i]); }
  const m: V2[] = p.map(() => [0, 0]); if (n < 2) return { kn, p, m, closed };
  const rhs = (i: number, l: number, k: 0 | 1) => 6 * ((p[i + 1][k] - p[i][k]) / h[i] - (p[i][k] - p[l][k]) / h[(i - 1 + n) % n]);
  if (closed) { // système cyclique : matrice bordée, par élimination
    const A = Array.from({ length: n }, (_, i) => { const r = new Float64Array(n + 2); const l = (i - 1 + n) % n; r[l] += h[l]; r[i] += 2 * (h[l] + h[i]); r[(i + 1) % n] += h[i]; r[n] = rhs(i, l, 0); r[n + 1] = rhs(i, l, 1); return r; });
    for (let c = 0; c < n; c++) for (let r = c + 1; r < n; r++) { const f = A[r][c] / A[c][c]; if (f) for (let j = c; j < n + 2; j++) A[r][j] -= f * A[c][j]; }
    for (let c = n - 1; c >= 0; c--) for (const k of [0, 1] as const) { let t = A[c][n + k]; for (let j = c + 1; j < n; j++) t -= A[c][j] * m[j][k]; m[c][k] = t / A[c][c]; }
    m[n] = [m[0][0], m[0][1]];
  } else {
    const c = new Float64Array(n), d: V2[] = Array.from({ length: n }, () => [0, 0]);
    for (let i = 1; i < n; i++) { const w = 2 * (h[i - 1] + h[i]) - h[i - 1] * c[i - 1]; c[i] = h[i] / w; for (const k of [0, 1] as const) d[i][k] = (rhs(i, i - 1, k) - h[i - 1] * d[i - 1][k]) / w; }
    for (let i = n - 1; i > 0; i--) for (const k of [0, 1] as const) m[i][k] = d[i][k] - c[i] * m[i + 1][k];
  }
  return { kn, p, m, closed };
}
const span = (s: Spl, u: number) => { const n = s.kn.length - 1; let a = 0, b = n - 1; while (a < b) { const c = (a + b + 1) >> 1; if (s.kn[c] <= u) a = c; else b = c - 1; } return a; };
export const wrap = (s: Spl, u: number) => s.closed ? (u < 0 || u > 1 ? ((u % 1) + 1) % 1 : u) : Math.max(0, Math.min(1, u));
/** Point (o = 0) ou dérivée d'ordre 1 ou 2. */
export function splAt(s: Spl, u0: number, o: 0 | 1 | 2 = 0): V2 {
  const u = wrap(s, u0), i = span(s, u), h = s.kn[i + 1] - s.kn[i], a = s.kn[i + 1] - u, b = u - s.kn[i]; const f = (k: 0 | 1) => { const M = s.m[i][k], N = s.m[i + 1][k], y = s.p[i][k], z = s.p[i + 1][k]; return o === 0 ? (M * a * a * a + N * b * b * b) / (6 * h) + (y / h - M * h / 6) * a + (z / h - N * h / 6) * b : o === 1 ? (N * b * b - M * a * a) / (2 * h) + (z - y) / h - (N - M) * h / 6 : (M * a + N * b) / h; };
  return [f(0), f(1)];
}
/** Paramètre du point de la courbe le plus proche. */
export function splNear(s: Spl, p: V2): number {
  const K = 12; let bu = 0, bd = Infinity; for (let i = 0; i + 1 < s.kn.length; i++) for (let j = 0; j <= K; j++) { const u = s.kn[i] + (s.kn[i + 1] - s.kn[i]) * j / K, q = splAt(s, u), d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; bu = u; } }
  for (let n = 0; n < 12; n++) { const q = splAt(s, bu), t = splAt(s, bu, 1), c = splAt(s, bu, 2), dx = q[0] - p[0], dy = q[1] - p[1]; const g = dx * t[0] + dy * t[1], e = t[0] * t[0] + t[1] * t[1], H = e + dx * c[0] + dy * c[1]; const w = wrap(s, bu - g / (H > e * 0.2 ? H : e || 1)); const r = splAt(s, w), d = Math.hypot(r[0] - p[0], r[1] - p[1]); if (d > bd + 1e-12) break; const stop = Math.abs(w - bu) < 1e-14; bu = w; bd = d; if (stop) break; } return bu;
}
/** Pôles et nœuds de la même courbe écrite en B-spline cubique. */
export function splPoles(s: Spl): { poles: V2[]; knots: number[]; mults: number[] } {
  const n = s.kn.length - 1, U = [0, 0, 0, ...s.kn, 1, 1, 1]; const poles: V2[] = [];
  for (let i = 0; i < n + 3; i++) {
    const g = Math.max(0, Math.min(n - 1, i - 2)), t0 = s.kn[g], t1 = s.kn[g + 1], h = t1 - t0; const D = (u: number): V2 => { const y = s.p[g], z = s.p[g + 1], a = t1 - u, b = u - t0, f = (k: 0 | 1) => (s.m[g + 1][k] * b * b - s.m[g][k] * a * a) / (2 * h) + (z[k] - y[k]) / h - (s.m[g + 1][k] - s.m[g][k]) * h / 6; return [f(0), f(1)]; };
    const d0 = D(t0), d1 = D(t1); let b: V2[] = [s.p[g], [s.p[g][0] + d0[0] * h / 3, s.p[g][1] + d0[1] * h / 3], [s.p[g + 1][0] - d1[0] * h / 3, s.p[g + 1][1] - d1[1] * h / 3], s.p[g + 1]];
    for (const u of [U[i + 1], U[i + 2], U[i + 3]]) { const w = (u - t0) / h; b = b.slice(1).map((q, j) => [b[j][0] + (q[0] - b[j][0]) * w, b[j][1] + (q[1] - b[j][1]) * w] as V2); } poles.push(b[0]);
  }
  return { poles, knots: s.kn.slice(), mults: s.kn.map((_, i) => i === 0 || i === n ? 4 : 1) };
}
/** Portion exacte entre deux paramètres (v peut dépasser 1 sur une boucle), ramenée sur 0..1. */
export function splSub(s: Spl, u: number, v: number): Spl {
  const w = v - u || 1e-9, all = s.closed ? [...s.kn, ...s.kn.slice(1).map(k => k + 1)] : s.kn; const kn = [u, ...all.filter(k => k > u + 1e-7 && k < v - 1e-7), v]; return { kn: kn.map(k => (k - u) / w), p: kn.map(k => splAt(s, k)), m: kn.map(k => { const d = splAt(s, k, 2); return [d[0] * w * w, d[1] * w * w] as V2; }), closed: false };
}
export const splReverse = (s: Spl): Spl => ({ kn: s.kn.map(k => 1 - k).reverse(), p: s.p.slice().reverse(), m: s.m.slice().reverse(), closed: s.closed });
