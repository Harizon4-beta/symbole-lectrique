// Opérations d'édition d'esquisse (fonctions pures sur le modèle, testables sans interface).
import type { DimIn } from './dims';
import { TAU, d2, norm2pi } from './math';
import { at, type Curve, curveOf, der, intersect, paramOf, splits } from './regions';
import { endsOf, entOf, isDim, isPt, pointClusters, ptsOf, skScale, solve } from './solver';
import type { ArcE, CircleE, Con, ConKind, EllipseE, Ent, LineE, Sketch, V2 } from './types';
export { endsOf, ptsOf };

export const P = (sk: Sketch, id: string): V2 => [sk.pts[id].x, sk.pts[id].y];
const nid = (sk: Sketch, p: string) => p + ++sk.n;
export const addPt = (sk: Sketch, x: number, y: number) => { const id = nid(sk, 'p'); sk.pts[id] = { x, y }; return id; };
type NewEnt = { [T in Ent as T['t']]: Omit<T, 'id'> }[Ent['t']];
export const addEnt = (sk: Sketch, e: NewEnt): string => { const id = nid(sk, 'e'); sk.ents.push({ id, ...e } as Ent); return id; };
export const addCon = (sk: Sketch, k: ConKind, e: string[], x: Partial<Con> = {}): string => { const id = nid(sk, 'c'); sk.cons.push({ id, k, e, ...x }); return id; };
export const radiusOf = (sk: Sketch, e: CircleE | ArcE) => e.t === 'circle' ? e.r : d2(...P(sk, e.o), ...P(sk, e.a));

/** Supprime les points orphelins et les contraintes sans objet. */
export function clean(sk: Sketch) {
  const used = new Set(['O', ...sk.ents.flatMap(ptsOf)]), ids = new Set(sk.ents.map(e => e.id));
  sk.cons = sk.cons.filter(c => c.e.every(x => ids.has(x) || x in sk.pts));
  // un point hors entité (sommet virtuel d'un congé) ne vit que s'il est porté par deux lignes et sert à une cote
  for (const id of Object.keys(sk.pts)) {
    if (used.has(id)) continue; const mine = sk.cons.filter(c => c.e.includes(id)); const on = mine.filter(c => c.k === 'on').length;
    if (on < 2 || mine.length === on) { delete sk.pts[id]; sk.cons = sk.cons.filter(c => !c.e.includes(id)); }
  }
}
export function remove(sk: Sketch, ids: string[]) {
  const s = new Set(ids); sk.cons = sk.cons.filter(c => !s.has(c.id)); const hit = (e: Ent) => s.has(e.id); sk.ents = sk.ents.filter(e => !hit(e)); clean(sk);
}

// ---------------------------------------------------------------- formes composées

export function rectangle(sk: Sketch, a: V2, b: V2, pa?: string, pc?: string): { lines: string[]; corners: string[] } {
  const p = [pa ?? addPt(sk, ...a), addPt(sk, b[0], a[1]), pc ?? addPt(sk, ...b), addPt(sk, a[0], b[1])]; const l = p.map((x, i) => addEnt(sk, { t: 'line', a: x, b: p[(i + 1) % 4] })); l.forEach((x, i) => addCon(sk, i % 2 ? 'ver' : 'hor', [x])); return { lines: l, corners: p };
}
export function centerRectangle(sk: Sketch, c: V2, b: V2, pc?: string) {
  const o = pc ?? addPt(sk, ...c); const r = rectangle(sk, [2 * c[0] - b[0], 2 * c[1] - b[1]], b); const d = addEnt(sk, { t: 'line', a: r.corners[0], b: r.corners[2], c: true }); addCon(sk, 'mid', [o, d]); if (!pc) addEnt(sk, { t: 'point', p: o, c: true }); return r;
}
export function slot(sk: Sketch, a: V2, b: V2, r: number, pa?: string, pb?: string) {
  const l = d2(...a, ...b) || 1, n: V2 = [-(b[1] - a[1]) / l * r, (b[0] - a[0]) / l * r]; const oa = pa ?? addPt(sk, ...a), ob = pb ?? addPt(sk, ...b); const a1 = addPt(sk, a[0] + n[0], a[1] + n[1]), a2 = addPt(sk, a[0] - n[0], a[1] - n[1]), b1 = addPt(sk, b[0] + n[0], b[1] + n[1]), b2 = addPt(sk, b[0] - n[0], b[1] - n[1]);
  const m = addEnt(sk, { t: 'line', a: oa, b: ob, c: true }), l1 = addEnt(sk, { t: 'line', a: a1, b: b1 }), l2 = addEnt(sk, { t: 'line', a: a2, b: b2 }), q1 = addEnt(sk, { t: 'arc', o: oa, a: a1, b: a2 }), q2 = addEnt(sk, { t: 'arc', o: ob, a: b2, b: b1 });
  for (const [x, y] of [[l1, q1], [l2, q1], [l1, q2], [l2, q2]]) addCon(sk, 'tan', [x, y]); addCon(sk, 'equ', [q1, q2]); return { axis: m, arcs: [q1, q2] };
}
export function polygon(sk: Sketch, c: V2, v: V2, n: number, pc?: string) {
  const o = pc ?? addPt(sk, ...c), r = d2(...c, ...v), a0 = Math.atan2(v[1] - c[1], v[0] - c[0]); const k = addEnt(sk, { t: 'circle', o, r, c: true }); const p = Array.from({ length: n }, (_, i) => addPt(sk, c[0] + r * Math.cos(a0 + i * TAU / n), c[1] + r * Math.sin(a0 + i * TAU / n))); const l = p.map((x, i) => addEnt(sk, { t: 'line', a: x, b: p[(i + 1) % n] }));
  p.forEach(x => addCon(sk, 'on', [x, k])); for (let i = 1; i < n; i++) addCon(sk, 'equ', [l[0], l[i]]); return { lines: l, circle: k };
}
/** Rectangle incliné : un côté, puis la largeur. */
export function rectangle3(sk: Sketch, a: V2, b: V2, w: V2, pa?: string, pb?: string) {
  const l = d2(...a, ...b) || 1, n: V2 = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l], h = (w[0] - a[0]) * n[0] + (w[1] - a[1]) * n[1]; const p = [pa ?? addPt(sk, ...a), pb ?? addPt(sk, ...b), addPt(sk, b[0] + n[0] * h, b[1] + n[1] * h), addPt(sk, a[0] + n[0] * h, a[1] + n[1] * h)]; const e = p.map((x, i) => addEnt(sk, { t: 'line', a: x, b: p[(i + 1) % 4] })); addCon(sk, 'per', [e[0], e[1]]); addCon(sk, 'par', [e[0], e[2]]); addCon(sk, 'par', [e[1], e[3]]); return { lines: e, corners: p };
}
/** Rectangle incliné centré : centre, milieu d'un côté, puis demi-largeur. */
export function centerRectangle3(sk: Sketch, c: V2, m: V2, w: V2, pc?: string) {
  const l = d2(...c, ...m) || 1, u: V2 = [m[0] - c[0], m[1] - c[1]], n: V2 = [-u[1] / l, u[0] / l], h = Math.abs((w[0] - c[0]) * n[0] + (w[1] - c[1]) * n[1]); const o = pc ?? addPt(sk, ...c); const r = rectangle3(sk, [c[0] - u[0] - n[0] * h, c[1] - u[1] - n[1] * h], [c[0] + u[0] - n[0] * h, c[1] + u[1] - n[1] * h], [c[0] + n[0] * h, c[1] + n[1] * h]); const d = addEnt(sk, { t: 'line', a: r.corners[0], b: r.corners[2], c: true }); addCon(sk, 'mid', [o, d]); if (!pc) addEnt(sk, { t: 'point', p: o, c: true }); return r;
}
export function parallelogram(sk: Sketch, a: V2, b: V2, c: V2, pa?: string, pb?: string, pc?: string) {
  const p = [pa ?? addPt(sk, ...a), pb ?? addPt(sk, ...b), pc ?? addPt(sk, ...c), addPt(sk, a[0] + c[0] - b[0], a[1] + c[1] - b[1])]; const e = p.map((x, i) => addEnt(sk, { t: 'line', a: x, b: p[(i + 1) % 4] })); addCon(sk, 'par', [e[0], e[2]]); addCon(sk, 'par', [e[1], e[3]]); return { lines: e, corners: p };
}
/** Ligne tracée depuis son milieu. */
export function midLine(sk: Sketch, o: V2, b: V2, po?: string, pb?: string) { const m = po ?? addPt(sk, ...o), l = addEnt(sk, { t: 'line', a: addPt(sk, 2 * o[0] - b[0], 2 * o[1] - b[1]), b: pb ?? addPt(sk, ...b) }); addCon(sk, 'mid', [m, l]); if (!po) addEnt(sk, { t: 'point', p: m, c: true }); return l; }
export function centerSlot(sk: Sketch, c: V2, b: V2, r: number, pc?: string, pb?: string) { const o = pc ?? addPt(sk, ...c); const s = slot(sk, [2 * c[0] - b[0], 2 * c[1] - b[1]], b, r, undefined, pb); addCon(sk, 'mid', [o, s.axis]); if (!pc) addEnt(sk, { t: 'point', p: o, c: true }); return s; }
/** Rainure en arc : l'axe va de a vers b en sens trigonométrique autour de o. */
export function arcSlot(sk: Sketch, o: V2, a: V2, b: V2, r: number, po?: string, pa?: string, pb?: string) {
  const R = d2(...o, ...a), k = (p: V2, q: number): V2 => { const l = d2(...o, ...p) || 1; return [o[0] + (p[0] - o[0]) / l * q, o[1] + (p[1] - o[1]) / l * q]; }; const O = po ?? addPt(sk, ...o), A = pa ?? addPt(sk, ...a), B = pb ?? addPt(sk, ...k(b, R)), a1 = addPt(sk, ...k(a, R + r)), a2 = addPt(sk, ...k(a, R - r)), b1 = addPt(sk, ...k(b, R + r)), b2 = addPt(sk, ...k(b, R - r));
  const ax = addEnt(sk, { t: 'arc', o: O, a: A, b: B, c: true }), e1 = addEnt(sk, { t: 'arc', o: O, a: a1, b: b1 }), e2 = addEnt(sk, { t: 'arc', o: O, a: a2, b: b2 }), c1 = addEnt(sk, { t: 'arc', o: A, a: a2, b: a1 }), c2 = addEnt(sk, { t: 'arc', o: B, a: b1, b: b2 }); for (const [x, y] of [[e1, c1], [e2, c1], [e1, c2], [e2, c2]]) addCon(sk, 'tan', [x, y]); return { axis: ax, arcs: [c1, c2] };
}
/** Centre du cercle passant par trois points. */
export function circum(a: V2, b: V2, c: V2): V2 | null {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1])); if (Math.abs(d) < 1e-9) return null; const A = a[0] ** 2 + a[1] ** 2, B = b[0] ** 2 + b[1] ** 2, C = c[0] ** 2 + c[1] ** 2; return [(A * (b[1] - c[1]) + B * (c[1] - a[1]) + C * (a[1] - b[1])) / d, (A * (c[0] - b[0]) + B * (a[0] - c[0]) + C * (b[0] - a[0])) / d];
}
export function arc3(sk: Sketch, a: V2, b: V2, m: V2, pa?: string, pb?: string): string | null {
  const o = circum(a, b, m); if (!o || d2(...o, ...a) > 1e5) return null; const A = Math.atan2(a[1] - o[1], a[0] - o[0]), B = Math.atan2(b[1] - o[1], b[0] - o[0]), M = Math.atan2(m[1] - o[1], m[0] - o[0]); const ccw = norm2pi(M - A) < norm2pi(B - A); const x = pa ?? addPt(sk, ...a), y = pb ?? addPt(sk, ...b); return addEnt(sk, { t: 'arc', o: addPt(sk, ...o), a: ccw ? x : y, b: ccw ? y : x });
}
/** Tangente sortante d'une entité à l'une de ses extrémités. */
export function endTangent(sk: Sketch, e: Ent, pid: string): V2 | null {
  if (e.t === 'line') { const a = P(sk, e.a), b = P(sk, e.b), l = d2(...a, ...b) || 1; return pid === e.b ? [(b[0] - a[0]) / l, (b[1] - a[1]) / l] : pid === e.a ? [(a[0] - b[0]) / l, (a[1] - b[1]) / l] : null; }
  if (e.t === 'arc') { const o = P(sk, e.o), p = P(sk, pid), r = d2(...o, ...p) || 1, s = pid === e.b ? 1 : pid === e.a ? -1 : 0; return s ? [-(p[1] - o[1]) / r * s, (p[0] - o[0]) / r * s] : null; }
  const i = endsOf(e).indexOf(pid), k = i < 0 ? null : curveOf(sk, e); if (!k) return null; const d = der(k, i), l = Math.hypot(...d) || 1, s = i ? 1 : -1; return [d[0] / l * s, d[1] / l * s];
}
/** Géométrie d'un arc partant de `a` tangent à `t` et finissant en `b`. */
export function tangentArc(a: V2, t: V2, b: V2): { o: V2; ccw: boolean } | null { const n: V2 = [-t[1], t[0]], dx = b[0] - a[0], dy = b[1] - a[1], k = dx * n[0] + dy * n[1]; if (Math.abs(k) < 1e-6) return null; const s = (dx * dx + dy * dy) / (2 * k); return { o: [a[0] + n[0] * s, a[1] + n[1] * s], ccw: s > 0 }; }

// ---------------------------------------------------------------- modification

/** Remplace un bout d'entité (0 : début, 1 : fin) par un point neuf. */
function setEnd(sk: Sketch, e: Ent, w: 0 | 1, at: V2): string { const id = addPt(sk, ...at); if (e.t === 'spline') e[w ? 'b' : 'a'] = id; else if (e.t === 'ellipse') e[w ? 'q' : 'p'] = id; else (e as LineE)[w ? 'b' : 'a'] = id; return id; }
const cons = (e: Ent) => (e.c ? { c: true } : {});
/** Retrouve l'entité qui passe par le bout `pt`, pour y laisser le point accroché. */
function pinTo(sk: Sketch, id: string, pt: string, tol: number) {
  const q = P(sk, pt); for (const o of sk.ents) {
    if (o.id === id || o.t === 'point' || ptsOf(o).includes(pt)) continue; const c = curveOf(sk, o); if (!c) continue; const v = paramOf(c, q);
    if (d2(...at(c, c.full ? ((v % 1) + 1) % 1 : Math.min(1, Math.max(0, v))), ...q) < tol * 20) { const end = endsOf(o).find(z => d2(...P(sk, z), ...q) < tol * 20); if (end) addCon(sk, 'coi', [pt, end]); else addCon(sk, 'on', [pt, o.id]); return; }
  }
}
/** Longueur, milieu et égalité n'ont plus de sens une fois l'entité coupée. */
const strip = (sk: Sketch, id: string) => { sk.cons = sk.cons.filter(c => !((c.k === 'equ' || c.k === 'mid' || c.k === 'dis') && c.e.includes(id) && c.e.length <= 2 && (c.k !== 'dis' || c.e.length === 1))); };
/** Un point d'axe ou de centre porte encore des cotes, mais pas la partie disparue. */
const cutters = (sk: Sketch, id: string) => (x: Ent) => x.t !== 'point' && (x.id === id || !x.c || !!x.ext);

/** Ajuste (coupe) la portion d'entité sous le point p. Renvoie false si rien n'a été trouvé. */
export function trim(sk: Sketch, id: string, p: V2): boolean {
  const e = entOf(sk, id); if (!e || e.t === 'point' || e.ext) return false; const tol = Math.max(1e-5, skScale(sk) * 1e-6); const s = splits(sk, cutters(sk, id), tol).find(x => x.k.ent === id); if (!s) return false; const { k, us } = s; let u = paramOf(k, p); if (k.full) u = ((u % 1) + 1) % 1; else u = Math.min(1 - 1e-9, Math.max(1e-9, u));
  if (us.length < (k.full ? 2 : 3)) { remove(sk, [id]); return true; } const pin = (pt: string) => pinTo(sk, id, pt, tol);
  if (k.full) {
    const i = us.findIndex(x => x > u); const hi = i < 0 ? us[0] : us[i], lo = i < 0 ? us[us.length - 1] : i === 0 ? us[us.length - 1] : us[i - 1];
    const a = addPt(sk, ...at(k, hi)), b = addPt(sk, ...at(k, lo)); if (e.t === 'ellipse') { e.p = a; e.q = b; } else if (e.t === 'spline') { e.a = a; e.b = b; } else { const c = e as CircleE; const n: Ent = { id: c.id, t: 'arc', o: c.o, a, b, ...cons(c) }; sk.ents = sk.ents.map(x => x.id === id ? n : x); sk.cons = sk.cons.map(x => x.k === 'dia' && x.e[0] === id && !x.driven ? { ...x, k: 'rad', v: (x.v ?? 0) / 2 } : x); }
    pin(a); pin(b); clean(sk); return true;
  }
  const i = us.findIndex(x => x > u), lo = us[i - 1], hi = us[i]; strip(sk, id);
  if (i === 1) pin(setEnd(sk, e, 0, at(k, hi)));
  else if (i === us.length - 1) pin(setEnd(sk, e, 1, at(k, lo)));
  else {
    const old = endsOf(e)[1], ob = e.t === 'spline' ? e.b : undefined, b = setEnd(sk, e, 1, at(k, lo)), a2 = addPt(sk, ...at(k, hi)); const n = e.t === 'line' ? addEnt(sk, { t: 'line', a: a2, b: old, ...cons(e) }) : e.t === 'arc' ? addEnt(sk, { t: 'arc', o: e.o, a: a2, b: old, ...cons(e) }) : e.t === 'spline' ? addEnt(sk, { t: 'spline', p: e.p.slice(), a: a2, ...(ob ? { b: ob } : {}), ...(e.closed ? { closed: true } : {}), ...cons(e) }) : addEnt(sk, { t: 'ellipse', o: (e as EllipseE).o, a: (e as EllipseE).a, b: (e as EllipseE).b, p: a2, q: old, ...cons(e) }); if (e.t === 'line') addCon(sk, 'col', [id, n]); pin(b); pinTo(sk, n, a2, tol);
  }
  clean(sk); return true;
}

/** Prolonge le bout de ligne ou d'arc le plus proche de p jusqu'à la prochaine entité. */
export function extend(sk: Sketch, id: string, p: V2): string | null {
  const e = entOf(sk, id); if (!e || e.ext || (e.t !== 'line' && e.t !== 'arc')) return 'Seules les lignes et les arcs se prolongent.'; const k = curveOf(sk, e); if (!k) return 'Cet élément est trop court.'; const tol = Math.max(1e-5, skScale(sk) * 1e-6), w = paramOf(k, p) > 0.5 ? 1 : 0, E = w ? k.b : k.a;
  let far: Curve; if (e.t === 'line') { const l = d2(...k.a, ...k.b), s = skScale(sk) * 6 / l, D = w ? [k.b[0] - k.a[0], k.b[1] - k.a[1]] : [k.a[0] - k.b[0], k.a[1] - k.b[1]]; far = { ...k, a: E, b: [E[0] + D[0] * s, E[1] + D[1] * s] }; } else far = { ...k, a: k.b, b: k.a, a0: k.a0 + k.sw, sw: TAU - k.sw };
  let best: V2 | null = null, bd = Infinity; for (const o of sk.ents) { if (o.id === id || !cutters(sk, id)(o)) continue; const c = curveOf(sk, o); if (!c) continue; for (const q of intersect(far, c, tol)) { const u = paramOf(far, q), d = e.t === 'line' || w ? u : 1 - u; if (d2(...q, ...E) > tol * 20 && d > 0 && d < bd) { bd = d; best = q; } } }
  if (!best) return 'Rien à rejoindre de ce côté.'; strip(sk, id); const n = setEnd(sk, e, w, best); pinTo(sk, id, n, tol); clean(sk); return null;
}
/** Coupe une ligne ou un arc en deux au point touché. */
export function splitAt(sk: Sketch, id: string, p: V2): string | null {
  const e = entOf(sk, id); if (!e || e.ext || (e.t !== 'line' && e.t !== 'arc')) return 'Seuls les lignes et les arcs se fractionnent.'; const k = curveOf(sk, e); if (!k) return 'Cet élément est trop court.'; const u = paramOf(k, p); if (u < 0.01 || u > 0.99) return 'Touchez entre les deux extrémités.'; strip(sk, id);
  const old = e.b, m = setEnd(sk, e, 1, at(k, u)); const n = e.t === 'line' ? addEnt(sk, { t: 'line', a: m, b: old, ...cons(e) }) : addEnt(sk, { t: 'arc', o: e.o, a: m, b: old, ...cons(e) }); if (e.t === 'line') addCon(sk, 'col', [id, n]); return null;
}

// ---------------------------------------------------------------- copies, répétitions et déplacements

/** Copie des entités à travers f ; les points partagés le restent. `keep` : points à ne pas dupliquer. */
function copyVia(sk: Sketch, ids: string[], f: (p: V2) => V2, keep: string[] = [], scale = 1): { ents: Map<string, string>; pts: Map<string, string> } {
  const ents = new Map<string, string>(), pts = new Map<string, string>(keep.map(k => [k, k])); const pt = (id: string) => { let q = pts.get(id); if (!q) { q = addPt(sk, ...f(P(sk, id))); pts.set(id, q); } return q; };
  for (const id of ids) { const e = entOf(sk, id); if (!e) continue; const c = cons(e); ents.set(id, e.t === 'line' ? addEnt(sk, { t: 'line', a: pt(e.a), b: pt(e.b), ...c }) : e.t === 'circle' ? addEnt(sk, { t: 'circle', o: pt(e.o), r: e.r * scale, ...c }) : e.t === 'arc' ? addEnt(sk, { t: 'arc', o: pt(e.o), a: pt(e.a), b: pt(e.b), ...c }) : e.t === 'point' ? addEnt(sk, { t: 'point', p: pt(e.p), ...c }) : e.t === 'spline' ? addEnt(sk, { t: 'spline', p: e.p.map(pt), ...(e.closed ? { closed: true } : {}), ...(e.a ? { a: pt(e.a) } : {}), ...(e.b ? { b: pt(e.b) } : {}), ...c }) : addEnt(sk, { t: 'ellipse', o: pt(e.o), a: pt(e.a), b: pt(e.b), ...(e.p && e.q ? { p: pt(e.p), q: pt(e.q) } : {}), ...c })); } return { ents, pts };
}
const real = (sk: Sketch, ids: string[]) => ids.filter(i => entOf(sk, i));
/** Relations entièrement contenues dans la sélection (entités et leurs points). */
const inside = (sk: Sketch, ids: string[]) => { const s = new Set([...ids, ...ids.flatMap(i => ptsOf(entOf(sk, i)!))]); s.delete('O'); return sk.cons.filter(c => c.e.every(x => s.has(x))); };
export interface LinPat { n: number; d: number; a: number; n2: number; d2: number; a2: number; dim: boolean }
/** Répétition linéaire : chaque copie suit l'original et garde le même pas. */
export function linearPattern(sk: Sketch, sel: string[], o: LinPat): string | null {
  const ids = real(sk, sel); if (!ids.length) return 'Sélectionnez les éléments à répéter.'; const n = Math.round(o.n), m = Math.max(1, Math.round(o.n2)); if (n * m < 2) return 'Il faut au moins 2 occurrences.'; if (n * m * ids.length > 400) return 'Trop d’occurrences pour une esquisse : répétez plutôt la fonction 3D.';
  const V = (d: number, a: number): V2 => [d * Math.cos(a * Math.PI / 180), d * Math.sin(a * Math.PI / 180)], v = V(o.d, o.a), w = V(o.d2, o.a2); const ref = ptsOf(entOf(sk, ids[0])!)[0], R = new Map<string, string>([['0,0', ref]]);
  const dims = (q: string, d: V2) => { if (!o.dim) return; const x = Math.abs(d[0]) < 1e-9, y = Math.abs(d[1]) < 1e-9; if (x || y) { addCon(sk, x ? 'ver' : 'hor', [ref, q]); addCon(sk, 'dis', [ref, q], { v: Math.hypot(...d), ax: x ? 'v' : 'h' }); } else { addCon(sk, 'dis', [ref, q], { v: Math.abs(d[0]), ax: 'h' }); addCon(sk, 'dis', [ref, q], { v: Math.abs(d[1]), ax: 'v' }); } };
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
    if (!i && !j) continue; const T: V2 = [v[0] * i + w[0] * j, v[1] * i + w[1] * j], c = copyVia(sk, ids, p => [p[0] + T[0], p[1] + T[1]]), q = c.pts.get(ref)!; R.set(`${i},${j}`, q);
    for (const [a, b] of c.pts) if (a !== ref) addCon(sk, 'vec', [ref, q, a, b]); for (const [a, b] of c.ents) if (entOf(sk, a)!.t === 'circle') addCon(sk, 'equ', [a, b]);
    if (!j && i === 1) dims(q, v); else if (!i && j === 1) dims(q, w); else if (!j) addCon(sk, 'vec', [ref, R.get('1,0')!, R.get(`${i - 1},0`)!, q]); else addCon(sk, 'vec', [ref, R.get('0,1')!, R.get(`${i},${j - 1}`)!, q]);
  } return null;
}
/** Répétition circulaire autour d'un point. */
export function circularPattern(sk: Sketch, sel: string[], c: string, n0: number, angle: number): string | null {
  const ids = real(sk, sel), n = Math.round(n0); if (!ids.length) return 'Sélectionnez les éléments à répéter.'; if (n < 2) return 'Il faut au moins 2 occurrences.'; if (n * ids.length > 400) return 'Trop d’occurrences pour une esquisse : répétez plutôt la fonction 3D.'; const st = Math.abs(angle) > 359.999 ? Math.sign(angle) * 360 / n : angle / (n - 1), O = P(sk, c); const own = [...new Set(ids.flatMap(i => ptsOf(entOf(sk, i)!)))], keep = own.filter(p => d2(...P(sk, p), ...O) < 1e-6);
  for (let i = 1; i < n; i++) { const a = st * i * Math.PI / 180, C = Math.cos(a), S = Math.sin(a), k = copyVia(sk, ids, p => { const x = p[0] - O[0], y = p[1] - O[1]; return [O[0] + x * C - y * S, O[1] + x * S + y * C]; }, keep); for (const [p, q] of k.pts) if (p !== q) addCon(sk, 'rot', [p, q, c], { v: st * i }); for (const [a, b] of k.ents) if (entOf(sk, a)!.t === 'circle') addCon(sk, 'equ', [a, b]); }
  return null;
}
export interface Move { k: 'move' | 'copy' | 'rotate' | 'scale'; v?: V2; o?: V2; a?: number; s?: number }
/** Déplace, copie, pivote ou met à l'échelle des entités. Les relations avec le reste de l'esquisse sont retirées. */
export function moveEnts(sk: Sketch, sel: string[], m: Move): string | null {
  const ids = real(sk, sel); if (!ids.length) return 'Sélectionnez au moins un élément.'; const O = m.o ?? [0, 0], C = Math.cos((m.a ?? 0) * Math.PI / 180), S = Math.sin((m.a ?? 0) * Math.PI / 180), k = m.s ?? 1; if (!(k > 0)) return 'L’échelle doit être positive.';
  const f = (p: V2): V2 => m.k === 'rotate' ? [O[0] + (p[0] - O[0]) * C - (p[1] - O[1]) * S, O[1] + (p[0] - O[0]) * S + (p[1] - O[1]) * C] : m.k === 'scale' ? [O[0] + (p[0] - O[0]) * k, O[1] + (p[1] - O[1]) * k] : [p[0] + m.v![0], p[1] + m.v![1]];
  const ks = inside(sk, ids); if (m.k === 'copy') { const c = copyVia(sk, ids, f), t = (x: string) => c.ents.get(x) ?? c.pts.get(x)!; for (const { id: _, k: kind, e, pos, ...x } of ks) addCon(sk, kind, e.map(t), { ...x, ...(pos ? { pos: f(pos) } : {}) }); return null; }
  if (ids.some(i => entOf(sk, i)!.ext)) return 'Un élément lié au modèle ne peut pas être déplacé.';
  const mine = new Set(ids), other = new Set(sk.ents.filter(e => !mine.has(e.id)).flatMap(ptsOf)); other.add('O'); const pts = new Map<string, string>(); const pt = (id: string) => { let q = pts.get(id); if (!q) { const v = f(P(sk, id)); if (other.has(id)) q = addPt(sk, ...v); else { q = id; sk.pts[id] = { x: v[0], y: v[1] }; } pts.set(id, q); } return q; };
  const turn = m.k === 'rotate' && Math.abs(Math.sin((m.a ?? 0) * Math.PI / 90)) > 1e-9, quarter = m.k === 'rotate' && !turn && Math.abs(S) > 0.5; const keep = new Set(ks.map(c => c.id)), set = new Set([...ids, ...ids.flatMap(i => ptsOf(entOf(sk, i)!))]); set.delete('O');
  for (const i of ids) { const e = entOf(sk, i)!; if (e.t === 'point') e.p = pt(e.p); else { if (e.t === 'spline') e.p = e.p.map(pt); const g = e as any; for (const key of ['o', 'a', 'b', 'p', 'q']) if (typeof g[key] === 'string') g[key] = pt(g[key]); if (e.t === 'circle') e.r *= k; } }
  sk.cons = sk.cons.filter(c => keep.has(c.id) ? !(turn && (c.k === 'hor' || c.k === 'ver' || c.ax)) : !c.e.some(x => set.has(x))); for (const c of sk.cons) if (keep.has(c.id)) { c.e = c.e.map(x => pts.get(x) ?? x); if (c.pos) c.pos = f(c.pos); if (m.k === 'scale' && c.v !== undefined && isDim(c) && c.k !== 'ang') c.v *= k; if (quarter) { if (c.k === 'hor') c.k = 'ver'; else if (c.k === 'ver') c.k = 'hor'; if (c.ax) c.ax = c.ax === 'h' ? 'v' : 'h'; } } clean(sk); return null;
}

/** Congé (ou chanfrein) d'esquisse au sommet commun de deux lignes. */
/** Les deux lignes d'un coin ; les lignes de construction ne comptent que s'il n'y a rien d'autre. */
export function cornerLines(sk: Sketch, pid: string, cl = pointClusters(sk)): LineE[] { const c = cl(pid); const all = sk.ents.filter((e): e is LineE => e.t === 'line' && !e.ext && (cl(e.a) === c || cl(e.b) === c)), real = all.filter(e => !e.c); return real.length === 2 ? real : all; }
export function cornerBlend(sk: Sketch, pid: string, r: number, chamfer = false): string | null {
  const cl = pointClusters(sk), c = cl(pid); const ls = cornerLines(sk, pid, cl); if (ls.length !== 2) return 'Touchez un sommet commun à deux lignes.'; if (!(r > 0)) return 'La valeur doit être positive.';
  const o = P(sk, pid); const far = ls.map(l => P(sk, cl(l.a) === c ? l.b : l.a)); const u = far.map(f => { const l = d2(...o, ...f); return [(f[0] - o[0]) / l, (f[1] - o[1]) / l] as V2; }); const cos = u[0][0] * u[1][0] + u[0][1] * u[1][1], th = Math.acos(Math.max(-1, Math.min(1, cos))); if (th < 0.02 || th > Math.PI - 0.02) return 'Ces deux lignes sont alignées.';
  const t = chamfer ? r : r / Math.tan(th / 2); if (far.some(f => d2(...o, ...f) <= t + 1e-6)) return 'Rayon trop grand pour ces lignes.';
  const save = JSON.stringify(sk); const ps = ls.map((l, i) => { const key = cl(l.a) === c ? 'a' : 'b'; return setEnd(sk, l, key === 'a' ? 0 : 1, [o[0] + u[i][0] * t, o[1] + u[i][1] * t]); });
  // les cotes sur le sommet restent valables grâce à un sommet virtuel
  const keep = sk.cons.some(x => x.k !== 'coi' && x.e.some(y => isPt(sk, y) && cl(y) === c)) || c === cl('O') || sk.ents.some(e => !ls.includes(e as LineE) && ptsOf(e).some(p => cl(p) === c)); sk.cons = sk.cons.filter(x => !(['equ', 'dis', 'mid'].includes(x.k) && !(x.k === 'dis' && x.e.length > 1) && x.e.some(y => ls.some(l => l.id === y)) && x.k !== 'dis')); const lenDims = sk.cons.filter(x => x.k === 'dis' && x.e.length === 1 && ls.some(l => l.id === x.e[0]));
  if (keep || lenDims.length) { for (const l of ls) addCon(sk, 'on', [pid, l.id]); for (const x of lenDims) { const l = ls.find(l => l.id === x.e[0])!; const i = ls.indexOf(l); x.e = [pid, l.a === ps[i] ? l.b : l.a]; } }
  let id: string;
  if (chamfer) { id = addEnt(sk, { t: 'line', a: ps[0], b: ps[1] }); if (keep || lenDims.length) { addCon(sk, 'dis', [pid, ps[0]], { v: r }); addCon(sk, 'dis', [pid, ps[1]], { v: r }); } }
  else { const h = r / Math.sin(th / 2), bx = u[0][0] + u[1][0], by = u[0][1] + u[1][1], bl = Math.hypot(bx, by); const ctr: V2 = [o[0] + bx / bl * h, o[1] + by / bl * h]; const ccw = u[0][0] * u[1][1] - u[0][1] * u[1][0] < 0; id = addEnt(sk, { t: 'arc', o: addPt(sk, ...ctr), a: ccw ? ps[0] : ps[1], b: ccw ? ps[1] : ps[0] }); addCon(sk, 'tan', [ls[0].id, id]); addCon(sk, 'tan', [ls[1].id, id]); addCon(sk, 'rad', [id], { v: r }); }
  clean(sk); if (!solve(sk, { analyse: false }).ok) { Object.assign(sk, JSON.parse(save)); return 'Impossible avec les relations actuelles.'; } return null;
}

/** Copie symétrique par rapport à une ligne, liée par des relations de symétrie. */
export function mirrorEnts(sk: Sketch, ids: string[], axis: string): string[] {
  const l = entOf(sk, axis) as LineE; const a = P(sk, l.a), b = P(sk, l.b), n = d2(...a, ...b) || 1, ux = (b[0] - a[0]) / n, uy = (b[1] - a[1]) / n; const M = (p: V2): V2 => { const s = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy; return [2 * (a[0] + ux * s) - p[0], 2 * (a[1] + uy * s) - p[1]]; };
  const map = new Map<string, string>(); const out: string[] = []; const pt = (id: string) => { let q = map.get(id); if (!q) { const p = P(sk, id), m = M(p); if (d2(...p, ...m) < 1e-6) q = id; else { q = addPt(sk, ...m); addCon(sk, 'sym', [id, q, axis]); } map.set(id, q); } return q; };
  for (const id of ids) { const e = entOf(sk, id); if (!e || id === axis) continue; const c = e.c ? { c: true } : {}; if (e.t === 'line') out.push(addEnt(sk, { t: 'line', a: pt(e.a), b: pt(e.b), ...c })); else if (e.t === 'point') out.push(addEnt(sk, { t: 'point', p: pt(e.p), ...c })); else if (e.t === 'circle') { const k = addEnt(sk, { t: 'circle', o: pt(e.o), r: e.r, ...c }); addCon(sk, 'equ', [id, k]); out.push(k); } else if (e.t === 'spline') out.push(addEnt(sk, { t: 'spline', p: e.p.map(pt), ...(e.closed ? { closed: true } : {}), ...(e.a ? { a: pt(e.a) } : {}), ...(e.b ? { b: pt(e.b) } : {}), ...c })); else if (e.t === 'ellipse') out.push(addEnt(sk, { t: 'ellipse', o: pt(e.o), a: pt(e.a), b: pt(e.b), ...(e.p && e.q ? { p: pt(e.q), q: pt(e.p) } : {}), ...c })); else out.push(addEnt(sk, { t: 'arc', o: pt(e.o), a: pt(e.b), b: pt(e.a), ...c })); }
  return out;
}

// ---------------------------------------------------------------- décalage

type Link = { e: Ent; f: boolean };
/** Chaîne d'entités bout à bout passant par `id` ; `f` : parcourue dans son sens. */
export function chainOf(sk: Sketch, id: string, all = true): { chain: Link[]; closed: boolean } {
  const e0 = entOf(sk, id)!, cl = pointClusters(sk), S = (x: Link, end: boolean) => cl(endsOf(x.e)[end === x.f ? 1 : 0]); const chain: Link[] = [{ e: e0, f: true }]; if (!endsOf(e0).length) return { chain, closed: true }; if (!all) return { chain, closed: false };
  const pool = sk.ents.filter(e => endsOf(e).length && !!e.c === !!e0.c), used = new Set([id]); const nxt = (p: string) => { const c = pool.filter(e => !used.has(e.id) && endsOf(e).some(q => cl(q) === p)); return c.length === 1 ? c[0] : null; };
  for (let n; (n = nxt(S(chain[chain.length - 1], true)));) { used.add(n.id); chain.push({ e: n, f: cl(endsOf(n)[0]) === S(chain[chain.length - 1], true) }); } const closed = chain.length > 1 && S(chain[chain.length - 1], true) === S(chain[0], false); if (!closed) for (let n; (n = nxt(S(chain[0], false)));) { used.add(n.id); chain.unshift({ e: n, f: cl(endsOf(n)[1]) === S(chain[0], false) }); } return { chain, closed };
}
/** Aire signée d'une chaîne fermée, dans son sens de parcours. */
const chainArea = (sk: Sketch, c: Link[]) => { let a = 0; const pts = c.flatMap(({ e, f }) => { const k = curveOf(sk, e); if (!k) return []; const n = k.t === 'line' ? 1 : 24, p = Array.from({ length: n }, (_, i) => at(k, f ? i / n : 1 - i / n)); return p; }); pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; a += (p[0] * q[1] - q[0] * p[1]) / 2; }); return a; };
/** Côté du décalage qui va vers p : 1 à l'extérieur d'un contour fermé (ou à droite d'une chaîne ouverte), -1 de l'autre. */
export function offsetSide(sk: Sketch, id: string, p: V2, all = true): 1 | -1 {
  const { chain, closed } = chainOf(sk, id, all); let best = 1 as 1 | -1, bd = Infinity; const neg = closed && chainArea(sk, chain) < 0;
  for (const { e, f } of chain) { const k = curveOf(sk, e); if (!k) continue; const v = paramOf(k, p), u = k.full ? v : Math.max(0, Math.min(1, v)), q = at(k, u), d = d2(...q, ...p), t = der(k, u), x = (t[0] * (p[1] - q[1]) - t[1] * (p[0] - q[0])) * (f ? 1 : -1); if (d < bd - 1e-9) { bd = d; best = (x < 0) !== neg ? 1 : -1; } } return best;
}
type G = { t: 'l'; p: V2; q: V2 } | { t: 'a'; o: V2; r: number; ccw: boolean; p: V2; q: V2 } | { t: 's'; w: V2[]; p: V2; q: V2 };
/** Copie d'une chaîne à la distance D (vers la droite du sens de parcours). */
function offsetChain(sk: Sketch, chain: Link[], closed: boolean, D: number, dim: boolean): string | { ents: string[]; start: string; end: string } {
  const BIG = 'Décalage trop grand pour ce contour.', e0 = chain[0].e, extra = cons(e0); const curved = (k: Curve, f: boolean): V2[] | null => { // courbe quelconque : points décalés selon la normale
    const kn = k.g?.k === 'spl' ? k.g.s.kn.flatMap((u, i, a) => i ? [(u + a[i - 1]) / 2, u] : [u]) : Array.from({ length: Math.max(5, Math.ceil(k.sw / 0.26)) + 1 }, (_, i, ) => i / Math.max(5, Math.ceil(k.sw / 0.26))); const us = k.full ? kn.slice(0, -1) : kn; for (let i = 0; i <= 60; i++) { const d = der(k, i / 60), c = der(k, i / 60, 2), l = Math.hypot(...d) || 1; if (1 + D * (f ? 1 : -1) * (d[0] * c[1] - d[1] * c[0]) / l ** 3 <= 0.02) return null; }
    const w = us.map(u => { const p = at(k, u), d = der(k, u), l = (Math.hypot(...d) || 1) * (f ? 1 : -1); return [p[0] + d[1] / l * D, p[1] - d[0] / l * D] as V2; }); return f ? w : w.reverse(); };
  if (e0.t === 'circle') { const r = e0.r + D; if (r <= 1e-6) return BIG; const c = addEnt(sk, { t: 'circle', o: e0.o, r, ...extra }); if (dim) addCon(sk, 'dia', [c], { v: 2 * r }); return { ents: [c], start: '', end: '' }; }
  if (closed && chain.length === 1) { const w = curved(curveOf(sk, e0)!, true); if (!w) return BIG; return { ents: [addEnt(sk, { t: 'spline', p: w.map(p => addPt(sk, ...p)), closed: true, ...extra })], start: '', end: '' }; }
  const gs: G[] = [], off: G[] = []; for (const { e, f } of chain) {
    const k = curveOf(sk, e); if (!k) return 'Décalage impossible : un élément est trop court.'; const p = f ? k.a : k.b, q = f ? k.b : k.a; if (e.t === 'line') { const l = d2(...p, ...q), nx = (q[1] - p[1]) / l * D, ny = -(q[0] - p[0]) / l * D; gs.push({ t: 'l', p, q }); off.push({ t: 'l', p: [p[0] + nx, p[1] + ny], q: [q[0] + nx, q[1] + ny] }); continue; }
    if (e.t === 'arc') { const r = k.r + (f ? D : -D); if (r <= 1e-6) return 'Décalage trop grand : un arc disparaîtrait.'; const m = (z: V2): V2 => [k.c[0] + (z[0] - k.c[0]) * r / k.r, k.c[1] + (z[1] - k.c[1]) * r / k.r]; const g: G = { t: 'a', o: k.c, r: k.r, ccw: f, p, q }; gs.push(g); off.push({ ...g, r, p: m(p), q: m(q) }); continue; }
    const w = curved(k, f); if (!w) return BIG; gs.push({ t: 's', w: [], p, q }); off.push({ t: 's', w, p: w[0], q: w[w.length - 1] });
  }
  const LL = (p: V2, q: V2, r: V2, s: V2): V2[] => { const x = q[0] - p[0], y = q[1] - p[1], z = s[0] - r[0], w = s[1] - r[1], den = x * w - y * z; if (Math.abs(den) < 1e-12) return []; const t = ((r[0] - p[0]) * w - (r[1] - p[1]) * z) / den; return [[p[0] + x * t, p[1] + y * t]]; };
  const LC = (p: V2, q: V2, o: V2, r: number): V2[] => { const l = d2(...p, ...q), x = (q[0] - p[0]) / l, y = (q[1] - p[1]) / l, s = (o[0] - p[0]) * x + (o[1] - p[1]) * y, fx = p[0] + x * s, fy = p[1] + y * s, h = d2(fx, fy, ...o); if (h > r) return []; const w = Math.sqrt(r * r - h * h); return [[fx - x * w, fy - y * w], [fx + x * w, fy + y * w]]; };
  const smooth: boolean[] = []; const meet = (a: G, b: G): V2 | null => {
    const gap = d2(...a.q, ...b.p); smooth.push(gap < 1e-5); if (gap < 1e-5) return a.q; const near = (c: V2[]) => c.sort((x, y) => d2(...x, ...a.q) + d2(...x, ...b.p) - d2(...y, ...a.q) - d2(...y, ...b.p))[0] ?? null; if (a.t === 's' || b.t === 's') return gap < Math.abs(D) * 0.02 ? [(a.q[0] + b.p[0]) / 2, (a.q[1] + b.p[1]) / 2] : null;
    if (a.t === 'l' && b.t === 'l') return near(LL(a.p, a.q, b.p, b.q)); if (a.t === 'l' && b.t === 'a') return near(LC(a.p, a.q, b.o, b.r)); if (a.t === 'a' && b.t === 'l') return near(LC(b.p, b.q, a.o, a.r));
    if (a.t === 'a' && b.t === 'a') { const d = d2(...a.o, ...b.o); if (d > a.r + b.r || d < Math.abs(a.r - b.r) || d < 1e-9) return null; const x = (d * d + a.r * a.r - b.r * b.r) / (2 * d), h = Math.sqrt(Math.max(0, a.r * a.r - x * x)), ux = (b.o[0] - a.o[0]) / d, uy = (b.o[1] - a.o[1]) / d; return near([[a.o[0] + ux * x - uy * h, a.o[1] + uy * x + ux * h], [a.o[0] + ux * x + uy * h, a.o[1] + uy * x - ux * h]]); } return null;
  };
  const n = off.length; const J: V2[] = []; for (let i = 0; i < (closed ? n : n - 1); i++) { const a = off[i], b = off[(i + 1) % n], m = meet(a, b); if (!m) return a.t === 's' || b.t === 's' ? 'Décalage impossible : une spline doit être tangente à ses voisines.' : 'Décalage impossible sur ce contour.'; J.push(m); } J.forEach((m, i) => { off[i].q = m; off[(i + 1) % n].p = m; });
  for (let i = 0; i < n; i++) { const g = off[i], o = gs[i]; if (g.t === 'l' && (g.q[0] - g.p[0]) * (o.q[0] - o.p[0]) + (g.q[1] - g.p[1]) * (o.q[1] - o.p[1]) <= 0) return BIG; }
  const ids = J.map(p => addPt(sk, ...p)), start = closed ? ids[n - 1] : addPt(sk, ...off[0].p), end = closed ? '' : addPt(sk, ...off[n - 1].q); const ents: string[] = []; let ref: [string, string] | null = null; const first = off.findIndex(g => g.t === 'l');
  off.forEach((g, i) => { const a = i ? ids[i - 1] : start, b = i < ids.length ? ids[i] : end, e = chain[i].e; ents.push(g.t === 'l' ? addEnt(sk, { t: 'line', a, b, ...extra }) : g.t === 'a' ? addEnt(sk, { t: 'arc', o: (e as ArcE).o, a: g.ccw ? a : b, b: g.ccw ? b : a, ...extra }) : addEnt(sk, { t: 'spline', p: [a, ...g.w.slice(1, -1).map(p => addPt(sk, ...p)), b], ...extra })); });
  if (first >= 0) { ref = [chain[first].e.id, ents[first]]; if (dim) addCon(sk, 'dis', ref, { v: Math.abs(D) }); else addCon(sk, 'par', ref); }
  off.forEach((g, i) => { if (g.t === 's' || i === first) return; const me: [string, string] = [chain[i].e.id, ents[i]]; if (g.t === 'l') addCon(sk, 'par', me); const j = (i + 1) % n, h = (i - 1 + n) % n; const tied = g.t === 'a' && ((smooth[i] && off[j].t !== 's' && (i < n - 1 || closed)) || (smooth[h] && off[h].t !== 's' && (i > 0 || closed))); if (ref && !(tied && first >= 0)) addCon(sk, 'ofs', [...ref, ...me]); else if (!ref) { ref = me; if (dim) addCon(sk, 'rad', [ents[i]], { v: (g as { r: number }).r }); } });
  smooth.forEach((x, i) => { if (x) addCon(sk, 'tan', [ents[i], ents[(i + 1) % n]]); }); return { ents, start, end };
}
export interface OffsetOpt { d: number; both?: boolean; /** chaîne automatique (oui par défaut) */ chain?: boolean; dim?: boolean; /** fermeture des bouts d'un décalage des deux côtés */ cap?: 'none' | 'line' | 'arc' }
/** Décale une chaîne ou un cercle. Renvoie un message en cas d'échec. */
export function offsetEnts(sk: Sketch, id: string, o0: number | OffsetOpt): string | null {
  const o: OffsetOpt = typeof o0 === 'number' ? { d: o0 } : o0, e0 = entOf(sk, id); if (!e0 || e0.t === 'point') return 'Touchez une ligne, un arc, un cercle ou une spline.'; if (Math.abs(o.d) < 1e-9) return 'La distance doit être supérieure à zéro.';
  const { chain, closed } = chainOf(sk, id, o.chain !== false), s = closed && chainArea(sk, chain) < 0 ? -1 : 1; const A = offsetChain(sk, chain, closed, o.d * s, !!o.dim); if (typeof A === 'string') return A; if (!o.both) return null; const B = offsetChain(sk, chain, closed, -o.d * s, !!o.dim); if (typeof B === 'string') return B;
  if (o.cap && o.cap !== 'none' && !closed) capEnds(sk, chain, A, B, o.cap, cons(e0)); return null;
}
function capEnds(sk: Sketch, chain: Link[], A: { start: string; end: string }, B: { start: string; end: string }, cap: 'line' | 'arc', x: { c?: boolean }) {
  const l = chain[chain.length - 1], S = endsOf(chain[0].e)[chain[0].f ? 0 : 1], E = endsOf(l.e)[l.f ? 1 : 0]; // A est à droite : le demi-cercle du départ va de A vers B en sens horaire vu de l'avant
  if (cap === 'line') { addEnt(sk, { t: 'line', a: A.start, b: B.start, ...x }); addEnt(sk, { t: 'line', a: A.end, b: B.end, ...x }); return; } const right = d2(...P(sk, A.start), ...P(sk, S)) > 0 && (() => { const k = curveOf(sk, chain[0].e)!, t = der(k, chain[0].f ? 0 : 1), a = P(sk, A.start), o = P(sk, S); return (t[0] * (a[1] - o[1]) - t[1] * (a[0] - o[0])) * (chain[0].f ? 1 : -1) < 0; })(); const [R, L] = right ? [A, B] : [B, A];
  addEnt(sk, { t: 'arc', o: S, a: L.start, b: R.start, ...x }); addEnt(sk, { t: 'arc', o: E, a: R.end, b: L.end, ...x });
}
/** Profil d'une fonction mince : la chaîne épaissie de d1 à droite et d2 à gauche (extérieur et intérieur pour un contour fermé). */
export function thicken(sk0: Sketch, d1: number, d2_: number): Sketch | string {
  const sk: Sketch = JSON.parse(JSON.stringify(sk0)); sk.cons = []; const real = sk.ents.filter(e => !e.c && e.t !== 'point'), done = new Set<string>(), old = real.map(e => e.id); if (!old.length) return 'L’esquisse est vide.';
  // les coïncidences deviennent des points communs
  const cl = pointClusters(sk0); for (const e of real) { const g = e as any; if (e.t === 'spline') e.p = e.p.map(cl); for (const k of ['a', 'b', 'p', 'q']) if (typeof g[k] === 'string') g[k] = cl(g[k]); }
  for (const e of real) { if (done.has(e.id)) continue; const { chain, closed } = chainOf(sk, e.id); chain.forEach(l => done.add(l.e.id)); const s = closed && chainArea(sk, chain) < 0 ? -1 : 1; const side = (D: number) => { if (Math.abs(D) > 1e-9) return offsetChain(sk, chain, closed, D * s, false); const c = copyVia(sk, chain.map(l => l.e.id), p => p), a = chain[0], b = chain[chain.length - 1]; return { ents: [], start: closed ? '' : c.pts.get(endsOf(a.e)[a.f ? 0 : 1])!, end: closed ? '' : c.pts.get(endsOf(b.e)[b.f ? 1 : 0])! }; }; const A = side(d1), B = side(-d2_); if (typeof A === 'string') return A; if (typeof B === 'string') return B; if (!closed) capEnds(sk, chain, A, B, 'line', {}); }
  sk.cons = []; remove(sk, old); return sk;
}

// ---------------------------------------------------------------- relations possibles

export interface RelOption { k: ConKind; label: string; make: () => Omit<Con, 'id'>[] }
export const REL_LABEL: Record<ConKind, string> = { coi: 'Coïncidente', hor: 'Horizontale', ver: 'Verticale', par: 'Parallèle', per: 'Perpendiculaire', col: 'Colinéaire', tan: 'Tangente', equ: 'Égale', mid: 'Point milieu', on: 'Coïncidente', sym: 'Symétrique', fix: 'Fixe', dis: 'Distance', rad: 'Rayon', dia: 'Diamètre', ang: 'Angle', vec: 'Répétition linéaire', rot: 'Répétition circulaire', ofs: 'Décalage' };

export function relationOptions(sk: Sketch, sel: string[]): RelOption[] {
  const pts = sel.filter(s => isPt(sk, s)), es = sel.map(s => entOf(sk, s)).filter((e): e is Ent => !!e); const pe = es.filter(e => e.t === 'point').map(e => (e as any).p as string); const ps = [...pts, ...pe]; const L = es.filter((e): e is LineE => e.t === 'line'), C = es.filter((e): e is CircleE | ArcE => e.t === 'circle' || e.t === 'arc'); const n = ps.length + L.length + C.length; const o: RelOption[] = [];
  const add = (k: ConKind, make: RelOption['make'], label = REL_LABEL[k]) => o.push({ k, label, make }); const chain = (k: ConKind, ids: string[], extra: Partial<Con> = {}) => () => ids.slice(1).map(x => ({ k, e: [ids[0], x], ...extra }));
  const X = es.filter(e => e.t === 'ellipse' || e.t === 'spline'); if (X.length) {
    const all = ps.length + es.filter(e => e.t !== 'point').length; if (X.length === 1 && ps.length === 1 && all === 2) add('on', () => [{ k: 'on', e: [ps[0], X[0].id] }]); const cl = pointClusters(sk), [a, b] = es; if (es.length === 2 && all === 2 && ((L.length && X[0].t === 'ellipse') || endsOf(a).some(p => endsOf(b).some(q => cl(p) === cl(q))))) add('tan', () => [{ k: 'tan', e: [a.id, b.id] }]); add('fix', () => [{ k: 'fix', e: [...ps, ...es.filter(e => e.t !== 'point').map(e => e.id)] }]); return o;
  }
  if (!n) return o;
  if (L.length === n) { add('hor', () => L.map(l => ({ k: 'hor', e: [l.id] }))); add('ver', () => L.map(l => ({ k: 'ver', e: [l.id] }))); }
  if (L.length === n && n >= 2) { const ids = L.map(l => l.id); add('par', chain('par', ids)); if (n === 2) add('per', chain('per', ids)); add('col', chain('col', ids)); add('equ', chain('equ', ids)); }
  if (ps.length === n && n >= 2) { add('hor', chain('hor', ps)); add('ver', chain('ver', ps)); if (n === 2) add('coi', () => [{ k: 'coi', e: ps }], 'Fusionner'); }
  if (C.length === n && n >= 2) { const ids = C.map(c => c.id); add('coi', chain('coi', C.map(c => c.o)), 'Concentrique'); add('equ', chain('equ', ids)); if (n === 2) { const [a, b] = C.map(c => radiusOf(sk, c)), d = d2(...P(sk, C[0].o), ...P(sk, C[1].o)); add('tan', chain('tan', ids, { s: Math.abs(d - a - b) <= Math.abs(d - Math.abs(a - b)) ? 1 : -1 })); } }
  if (L.length === 1 && C.length === 1 && n === 2) add('tan', () => [{ k: 'tan', e: [L[0].id, C[0].id] }]);
  if (ps.length === 1 && n === 2) { if (L.length) { add('on', () => [{ k: 'on', e: [ps[0], L[0].id] }]); add('mid', () => [{ k: 'mid', e: [ps[0], L[0].id] }]); } else { add('on', () => [{ k: 'on', e: [ps[0], C[0].id] }]); add('coi', () => [{ k: 'coi', e: [ps[0], C[0].o] }], 'Concentrique'); } }
  if (ps.length === 2 && L.length === 1 && n === 3) add('sym', () => [{ k: 'sym', e: [...ps, L[0].id] }]);
  if (C.length === 2 && L.length === 1 && n === 3) add('sym', () => [{ k: 'sym', e: [C[0].o, C[1].o, L[0].id] }, { k: 'equ', e: [C[0].id, C[1].id] }]);
  if (L.length === 3 && n === 3) { const ax = L.find(l => l.c) ?? L[2], [a, b] = L.filter(l => l !== ax); const near = d2(...P(sk, a.a), ...mir(sk, ax, P(sk, b.a))) < d2(...P(sk, a.a), ...mir(sk, ax, P(sk, b.b))); add('sym', () => [{ k: 'sym', e: [a.a, near ? b.a : b.b, ax.id] }, { k: 'sym', e: [a.b, near ? b.b : b.a, ax.id] }]); }
  add('fix', () => [{ k: 'fix', e: [...ps, ...L.map(l => l.id), ...C.map(c => c.id)] }]); return o;
}
const mir = (sk: Sketch, l: LineE, p: V2): V2 => { const a = P(sk, l.a), b = P(sk, l.b), n = d2(...a, ...b) || 1, ux = (b[0] - a[0]) / n, uy = (b[1] - a[1]) / n, s = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy; return [2 * (a[0] + ux * s) - p[0], 2 * (a[1] + uy * s) - p[1]]; };

/** Relations et cotes attachées à une sélection. */
export function relationsOf(sk: Sketch, sel: string[]): Con[] { const ids = new Set(sel); for (const s of sel) { const e = entOf(sk, s); if (e) ptsOf(e).forEach(p => ids.add(p)); } return sk.cons.filter(c => c.e.some(x => ids.has(x))); }

/** Géométrie d'une cote d'esquisse et position par défaut de son texte, à `off` mm de l'élément. */
export function dimShapeOf(sk: Sketch, c: Omit<Con, 'id'>, off: number): { d: DimIn; def: V2 } | null {
  const es = c.e.map(i => entOf(sk, i) ?? null); const foot = (p: V2, l: LineE): V2 => { const a = P(sk, l.a), b = P(sk, l.b), dx = b[0] - a[0], dy = b[1] - a[1], t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1); return [a[0] + dx * t, a[1] + dy * t]; };
  if (c.k === 'dia' || c.k === 'rad') { const e = es[0] as CircleE | ArcE; if (!e) return null; const o = P(sk, e.o), r = radiusOf(sk, e); return { d: { k: c.k, c: o, r }, def: [o[0] + r * 0.7 + off, o[1] + r * 0.7 + off] }; }
  if (c.k === 'ang') { const [a, b] = es as LineE[]; if (!a || !b) return null; const A = P(sk, a.a), B = P(sk, a.b), C = P(sk, b.a), D = P(sk, b.b), [q1, q2] = c.q ?? [1, 1], ux = (B[0] - A[0]) * q1, uy = (B[1] - A[1]) * q1, wx = (D[0] - C[0]) * q2, wy = (D[1] - C[1]) * q2, cr = ux * wy - uy * wx; const t = Math.abs(cr) < 1e-9 ? 0 : ((C[0] - A[0]) * wy - (C[1] - A[1]) * wx) / cr, o: V2 = [A[0] + ux * t, A[1] + uy * t]; const x = Math.atan2(uy, ux), y = Math.atan2(wy, wx), a0 = cr > 0 ? x : y, a1 = a0 + norm2pi((cr > 0 ? y : x) - a0), m = (a0 + a1) / 2, R = off * 2; return { d: { k: 'ang', o, a0, a1 }, def: [o[0] + R * Math.cos(m), o[1] + R * Math.sin(m)] }; }
  let a: V2, b: V2; const cen = (i: number): V2 => es[i] ? P(sk, (es[i] as CircleE).o) : P(sk, c.e[i]); const L = (i: number) => es[i]?.t === 'line' ? es[i] as LineE : null;
  if (c.e.length === 1) { const l = L(0); if (!l) return null; a = P(sk, l.a); b = P(sk, l.b); } else if (L(0) && L(1)) { const l = L(1)!, p = P(sk, l.a), q = P(sk, l.b); a = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; b = foot(a, L(0)!); } else if (L(0) || L(1)) { const l = (L(0) ?? L(1))!; a = cen(L(0) ? 1 : 0); b = foot(a, l); } else { a = cen(0); b = cen(1); }
  const l = d2(...a, ...b) || 1; return { d: { k: c.ax ?? 'lin', a, b }, def: [(a[0] + b[0]) / 2 - (b[1] - a[1]) / l * off, (a[1] + b[1]) / 2 + (b[0] - a[0]) / l * off] };
}
