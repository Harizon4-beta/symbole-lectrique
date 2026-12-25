import type { Frame, PlaneRef, StdPlane, V2, V3 } from './types';

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const unit = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export const STD: Record<StdPlane, Frame> = {
  front: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] },
  top: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, -1], z: [0, 1, 0] },
  right: { o: [0, 0, 0], x: [0, 0, -1], y: [0, 1, 0], z: [1, 0, 0] },
};
export const STD_NAMES: Record<StdPlane, string> = { front: 'Plan de face', top: 'Plan de dessus', right: 'Plan de droite' };

/** Repère d'un plan de normale n passant par p ; l'origine est la projection de l'origine de la pièce. */
export function frameFromNormal(p: V3, n0: V3): Frame {
  const n = unit(n0);
  const clean = (v: V3): V3 => v.map(c => (Math.abs(c) < 1e-12 ? 0 : c)) as V3;
  let x: V3, y: V3;
  if (Math.abs(n[1]) > 0.9999) { x = [1, 0, 0]; y = unit(cross(n, x)); x = unit(cross(y, n)); }
  else { y = unit(sub([0, 1, 0], mul(n, n[1]))); x = unit(cross(y, n)); }
  return { o: clean(mul(n, dot(p, n))), x: clean(x), y: clean(y), z: clean(n) };
}
export const toWorld = (f: Frame, x: number, y: number, z = 0): V3 => [
  f.o[0] + f.x[0] * x + f.y[0] * y + f.z[0] * z,
  f.o[1] + f.x[1] * x + f.y[1] * y + f.z[1] * z,
  f.o[2] + f.x[2] * x + f.y[2] * y + f.z[2] * z,
];
export const toLocal = (f: Frame, p: V3): V3 => { const d = sub(p, f.o); return [dot(d, f.x), dot(d, f.y), dot(d, f.z)]; };

export const samePlane = (a: PlaneRef, b: PlaneRef) => JSON.stringify(a) === JSON.stringify(b);

// ---- 2D
export const d2 = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);
export const TAU = Math.PI * 2;
/** ramène dans [0, 2π[ */
export const norm2pi = (a: number) => { a %= TAU; if (a < 0) a += TAU; return a >= TAU - 1e-15 ? 0 : a; };
/** balayage trigonométrique de a0 vers a1, dans ]0, 2π] */
export const sweep = (a0: number, a1: number) => { const s = norm2pi(a1 - a0); return s < 1e-12 ? TAU : s; };
export const rot2 = (v: V2, a: number): V2 => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
