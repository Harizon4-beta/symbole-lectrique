// Tracé des cotes, commun à l'esquisse (px → mm) et à la mise en plan (mm papier → mm modèle).
import type { V2 } from './types';

export type DimIn =
  | { k: 'lin' | 'h' | 'v'; a: V2; b: V2 }
  | { k: 'dia' | 'rad'; c: V2; r: number }
  /** angle balayé de a0 à a1 dans le sens trigonométrique */
  | { k: 'ang'; o: V2; a0: number; a1: number };
export interface DimOut { segs: [V2, V2][]; arcs: { c: V2; r: number; a0: number; a1: number }[]; arrows: { p: V2; d: V2 }[]; text: V2; rot: number }

/** Direction de mesure selon l'endroit où l'on pose la cote (comme SolidWorks). */
export function dimAxis(a: V2, b: V2, at: V2): 'h' | 'v' | 'lin' {
  if (Math.abs(a[0] - b[0]) < 1e-6) return 'v'; if (Math.abs(a[1] - b[1]) < 1e-6) return 'h';
  const inX = at[0] > Math.min(a[0], b[0]) && at[0] < Math.max(a[0], b[0]), inY = at[1] > Math.min(a[1], b[1]) && at[1] < Math.max(a[1], b[1]);
  return inX && !inY ? 'h' : inY && !inX ? 'v' : 'lin';
}

/** `u` : longueur modèle d'une unité écran (px ou mm papier). `s` : tailles en unités écran. */
export function dimGeometry(d: DimIn, at: V2, u: number, s = { arrow: 9, gap: 4, over: 6, lift: 8 }): DimOut {
  const o: DimOut = { segs: [], arcs: [], arrows: [], text: at, rot: 0 }; const A = s.arrow * u;
  if ('b' in d) {
    const L = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) || 1; let e: V2 = d.k === 'h' ? [1, 0] : d.k === 'v' ? [0, 1] : [(d.b[0] - d.a[0]) / L, (d.b[1] - d.a[1]) / L];
    if (e[0] < -1e-9 || (Math.abs(e[0]) < 1e-9 && e[1] < 0)) e = [-e[0], -e[1]];
    const n: V2 = [-e[1], e[0]]; const D = (p: V2, q: V2) => p[0] * q[0] + p[1] * q[1];
    const t = D(at, n); let sa = D(d.a, e), sb = D(d.b, e), ta = D(d.a, n), tb = D(d.b, n); if (sa > sb) { [sa, sb] = [sb, sa]; [ta, tb] = [tb, ta]; }
    const P = (x: number, y: number): V2 => [e[0] * x + n[0] * y, e[1] * x + n[1] * y]; const st = D(at, e);
    for (const [x, y] of [[sa, ta], [sb, tb]]) { const g = Math.sign(t - y) || 1; if (Math.abs(t - y) > s.gap * u) o.segs.push([P(x, y + g * s.gap * u), P(x, t + g * s.over * u)]); }
    const small = sb - sa < A * 3.2; let lo = Math.min(sa, st), hi = Math.max(sb, st);
    if (small) { lo = Math.min(lo, sa - A * 1.8); hi = Math.max(hi, sb + A * 1.8); }
    o.segs.push([P(lo, t), P(hi, t)]); o.arrows.push({ p: P(sa, t), d: small ? e : [-e[0], -e[1]] }, { p: P(sb, t), d: small ? [-e[0], -e[1]] : e });
    o.rot = Math.atan2(e[1], e[0]); o.text = P(st, t + s.lift * u); return o;
  }
  if (d.k === 'ang') {
    const r = Math.max(A * 1.5, Math.hypot(at[0] - d.o[0], at[1] - d.o[1])); let a = Math.atan2(at[1] - d.o[1], at[0] - d.o[0]); while (a < d.a0) a += 2 * Math.PI; const out = a > d.a1;
    const P = (t: number): V2 => [d.o[0] + r * Math.cos(t), d.o[1] + r * Math.sin(t)]; o.arcs.push({ c: d.o, r, a0: d.a0, a1: out ? (a - d.a1 < d.a0 + 2 * Math.PI - a ? a : d.a1) : d.a1 }); if (out && a - d.a1 >= d.a0 + 2 * Math.PI - a) o.arcs[0].a0 = a - 2 * Math.PI;
    for (const t of [d.a0, d.a1]) o.segs.push([d.o, [d.o[0] + (r + s.over * u) * Math.cos(t), d.o[1] + (r + s.over * u) * Math.sin(t)]]);
    const p0 = P(d.a0), p1 = P(d.a1); o.arrows.push({ p: p0, d: [Math.sin(d.a0), -Math.cos(d.a0)] }, { p: p1, d: [-Math.sin(d.a1), Math.cos(d.a1)] }); o.text = [at[0], at[1] + s.lift * u]; return o;
  }
  const dx = at[0] - d.c[0], dy = at[1] - d.c[1], l = Math.hypot(dx, dy) || 1e-9, e: V2 = l < 1e-8 ? [1, 0] : [dx / l, dy / l]; const rim = (k: number): V2 => [d.c[0] + e[0] * d.r * k, d.c[1] + e[1] * d.r * k]; const side = e[0] >= 0 ? 1 : -1;
  if (l < d.r * 0.98) {
    if (d.k === 'dia') { o.segs.push([rim(-1), rim(1)]); o.arrows.push({ p: rim(-1), d: [-e[0], -e[1]] }); } else o.segs.push([d.c, rim(1)]);
    o.arrows.push({ p: rim(1), d: e }); o.text = [at[0], at[1] + s.lift * u];
  } else {
    o.segs.push([d.k === 'rad' ? d.c : rim(1), at], [at, [at[0] + side * 3 * A, at[1]]]); o.arrows.push({ p: rim(1), d: [-e[0], -e[1]] }); o.text = [at[0] + side * 1.5 * A, at[1] + s.lift * u];
  }
  return o;
}
