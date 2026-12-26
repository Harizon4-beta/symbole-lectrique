// Opérations d'édition d'esquisse (fonctions pures sur le modèle, testables sans interface).
import type { DimIn } from './dims';
import { TAU, d2, norm2pi } from './math';
import { at, curveOf, paramOf, splits } from './regions';
import { entOf, isPt, pointClusters, skScale, solve } from './solver';
import type { ArcE, CircleE, Con, ConKind, Ent, LineE, Sketch, V2 } from './types';

export const P = (sk: Sketch, id: string): V2 => [sk.pts[id].x, sk.pts[id].y];
const nid = (sk: Sketch, p: string) => p + ++sk.n;
export const addPt = (sk: Sketch, x: number, y: number) => { const id = nid(sk, 'p'); sk.pts[id] = { x, y }; return id; };
type NewEnt = { [T in Ent as T['t']]: Omit<T, 'id'> }[Ent['t']];
export const addEnt = (sk: Sketch, e: NewEnt): string => { const id = nid(sk, 'e'); sk.ents.push({ id, ...e } as Ent); return id; };
export const addCon = (sk: Sketch, k: ConKind, e: string[], x: Partial<Con> = {}): string => { const id = nid(sk, 'c'); sk.cons.push({ id, k, e, ...x }); return id; };
export const ptsOf = (e: Ent): string[] => e.t === 'line' ? [e.a, e.b] : e.t === 'circle' ? [e.o] : e.t === 'arc' ? [e.o, e.a, e.b] : [e.p];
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
  if (e.t === 'arc') { const o = P(sk, e.o), p = P(sk, pid), r = d2(...o, ...p) || 1, s = pid === e.b ? 1 : pid === e.a ? -1 : 0; return s ? [-(p[1] - o[1]) / r * s, (p[0] - o[0]) / r * s] : null; } return null;
}
/** Géométrie d'un arc partant de `a` tangent à `t` et finissant en `b`. */
export function tangentArc(a: V2, t: V2, b: V2): { o: V2; ccw: boolean } | null { const n: V2 = [-t[1], t[0]], dx = b[0] - a[0], dy = b[1] - a[1], k = dx * n[0] + dy * n[1]; if (Math.abs(k) < 1e-6) return null; const s = (dx * dx + dy * dy) / (2 * k); return { o: [a[0] + n[0] * s, a[1] + n[1] * s], ccw: s > 0 }; }

// ---------------------------------------------------------------- modification

/** Sépare une extrémité partagée : `e` reçoit un point neuf à la même position. */
function detach(sk: Sketch, e: Ent, key: 'a' | 'b', at: V2): string { const id = addPt(sk, ...at); (e as any)[key] = id; return id; }

/** Ajuste (coupe) la portion d'entité sous le point p. Renvoie false si rien n'a été trouvé. */
export function trim(sk: Sketch, id: string, p: V2): boolean {
  const e = entOf(sk, id); if (!e || e.t === 'point' || e.ext) return false; const tol = Math.max(1e-5, skScale(sk) * 1e-6); const s = splits(sk, x => x.t !== 'point' && (x.id === id || !x.c || !!x.ext), tol).find(x => x.k.ent === id); if (!s) return false; const { k, us } = s; let u = paramOf(k, p); if (k.full) u = ((u % 1) + 1) % 1; else u = Math.min(1 - 1e-9, Math.max(1e-9, u));
  if (us.length < (k.full ? 2 : 3)) { remove(sk, [id]); return true; }
  // retrouve l'entité qui coupe, pour y laisser le point accroché
  const pin = (pt: string, w: number) => { const q = at(k, w); for (const o of sk.ents) { if (o.id === id || o.t === 'point') continue; const c = curveOf(sk, o); if (!c) continue; const v = paramOf(c, q); if (d2(...at(c, c.full ? ((v % 1) + 1) % 1 : Math.min(1, Math.max(0, v))), ...q) < tol * 20) { const end = ptsOf(o).find(z => z !== (o as any).o && d2(...P(sk, z), ...q) < tol * 20); if (end) addCon(sk, 'coi', [pt, end]); else addCon(sk, 'on', [pt, o.id]); return; } } };
  if (k.full) {
    let i = us.findIndex(x => x > u); const hi = i < 0 ? us[0] : us[i], lo = i < 0 ? us[us.length - 1] : i === 0 ? us[us.length - 1] : us[i - 1]; const c = e as CircleE; const a = addPt(sk, ...at(k, hi)), b = addPt(sk, ...at(k, lo)); const n: Ent = { id: c.id, t: 'arc', o: c.o, a, b, ...(c.c ? { c: true } : {}) };
    sk.ents = sk.ents.map(x => x.id === id ? n : x); sk.cons = sk.cons.map(x => x.k === 'dia' && x.e[0] === id && !x.driven ? { ...x, k: 'rad', v: (x.v ?? 0) / 2 } : x); pin(a, hi); pin(b, lo); clean(sk); return true;
  }
  const i = us.findIndex(x => x > u), lo = us[i - 1], hi = us[i]; const L = e as LineE | ArcE; const strip = () => { sk.cons = sk.cons.filter(c => !((c.k === 'equ' || c.k === 'mid' || c.k === 'dis') && c.e.includes(id) && c.e.length <= 2 && (c.k !== 'dis' || c.e.length === 1))); };
  if (i === 1) { strip(); const a = detach(sk, L, 'a', at(k, hi)); pin(a, hi); }
  else if (i === us.length - 1) { strip(); const b = detach(sk, L, 'b', at(k, lo)); pin(b, lo); }
  else { strip(); const old = L.b; const b = detach(sk, L, 'b', at(k, lo)), a2 = addPt(sk, ...at(k, hi)); const n = L.t === 'line' ? addEnt(sk, { t: 'line', a: a2, b: old, ...(L.c ? { c: true } : {}) }) : addEnt(sk, { t: 'arc', o: L.o, a: a2, b: old, ...(L.c ? { c: true } : {}) }); if (L.t === 'line') addCon(sk, 'col', [id, n]); pin(b, lo); pin(a2, hi); }
  clean(sk); return true;
}

/** Congé (ou chanfrein) d'esquisse au sommet commun de deux lignes. */
/** Les deux lignes d'un coin ; les lignes de construction ne comptent que s'il n'y a rien d'autre. */
export function cornerLines(sk: Sketch, pid: string, cl = pointClusters(sk)): LineE[] { const c = cl(pid); const all = sk.ents.filter((e): e is LineE => e.t === 'line' && !e.ext && (cl(e.a) === c || cl(e.b) === c)), real = all.filter(e => !e.c); return real.length === 2 ? real : all; }
export function cornerBlend(sk: Sketch, pid: string, r: number, chamfer = false): string | null {
  const cl = pointClusters(sk), c = cl(pid); const ls = cornerLines(sk, pid, cl); if (ls.length !== 2) return 'Touchez un sommet commun à deux lignes.'; if (!(r > 0)) return 'La valeur doit être positive.';
  const o = P(sk, pid); const far = ls.map(l => P(sk, cl(l.a) === c ? l.b : l.a)); const u = far.map(f => { const l = d2(...o, ...f); return [(f[0] - o[0]) / l, (f[1] - o[1]) / l] as V2; }); const cos = u[0][0] * u[1][0] + u[0][1] * u[1][1], th = Math.acos(Math.max(-1, Math.min(1, cos))); if (th < 0.02 || th > Math.PI - 0.02) return 'Ces deux lignes sont alignées.';
  const t = chamfer ? r : r / Math.tan(th / 2); if (far.some(f => d2(...o, ...f) <= t + 1e-6)) return 'Rayon trop grand pour ces lignes.';
  const save = JSON.stringify(sk); const ps = ls.map((l, i) => { const key = cl(l.a) === c ? 'a' : 'b'; return detach(sk, l, key, [o[0] + u[i][0] * t, o[1] + u[i][1] * t]); });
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
  for (const id of ids) { const e = entOf(sk, id); if (!e || id === axis) continue; const c = e.c ? { c: true } : {}; if (e.t === 'line') out.push(addEnt(sk, { t: 'line', a: pt(e.a), b: pt(e.b), ...c })); else if (e.t === 'point') out.push(addEnt(sk, { t: 'point', p: pt(e.p), ...c })); else if (e.t === 'circle') { const k = addEnt(sk, { t: 'circle', o: pt(e.o), r: e.r, ...c }); addCon(sk, 'equ', [id, k]); out.push(k); } else out.push(addEnt(sk, { t: 'arc', o: pt(e.o), a: pt(e.b), b: pt(e.a), ...c })); }
  return out;
}

/** Décale une chaîne de lignes/arcs ou un cercle. Renvoie un message en cas d'échec. */
export function offsetEnts(sk: Sketch, id: string, dist: number): string | null {
  const e0 = entOf(sk, id); if (!e0 || e0.t === 'point') return 'Touchez une ligne, un arc ou un cercle.'; if (e0.t === 'circle') { if (e0.r + dist <= 0) return 'Décalage trop grand.'; const c = addEnt(sk, { t: 'circle', o: e0.o, r: e0.r + dist }); void c; return null; }
  const cl = pointClusters(sk); const pool = sk.ents.filter((e): e is LineE | ArcE => (e.t === 'line' || e.t === 'arc') && !!e.c === !!e0.c); const chain: { e: LineE | ArcE; f: boolean }[] = [{ e: e0 as LineE | ArcE, f: true }]; const used = new Set([id]); const S = (x: { e: LineE | ArcE; f: boolean }, end: boolean) => cl((end === x.f) ? x.e.b : x.e.a);
  const nxt = (p: string) => { const c = pool.filter(e => !used.has(e.id) && (cl(e.a) === p || cl(e.b) === p)); return c.length === 1 ? c[0] : null; };
  for (let n; (n = nxt(S(chain[chain.length - 1], true)));) { used.add(n.id); chain.push({ e: n, f: cl(n.a) === S(chain[chain.length - 1], true) }); } const closed = chain.length > 1 && S(chain[chain.length - 1], true) === S(chain[0], false); if (!closed) for (let n; (n = nxt(S(chain[0], false)));) { used.add(n.id); chain.unshift({ e: n, f: cl(n.b) === S(chain[0], false) }); }
  // décalage à droite du sens de parcours (vers l'extérieur pour un contour trigonométrique)
  type G = { t: 'l'; p: V2; q: V2 } | { t: 'a'; o: V2; r: number; ccw: boolean; p: V2; q: V2 }; let area = 0; const gs: (G | null)[] = chain.map(({ e, f }) => { const a = P(sk, f ? e.a : e.b), b = P(sk, f ? e.b : e.a); area += (a[0] * b[1] - b[0] * a[1]) / 2; return e.t === 'line' ? { t: 'l', p: a, q: b } : { t: 'a', o: P(sk, e.o), r: radiusOf(sk, e), ccw: f, p: a, q: b }; }); const D = closed && area < 0 ? -dist : dist;
  const off = gs.map(g => { if (!g) return null; if (g.t === 'l') { const l = d2(...g.p, ...g.q), nx = (g.q[1] - g.p[1]) / l * D, ny = -(g.q[0] - g.p[0]) / l * D; return { ...g, p: [g.p[0] + nx, g.p[1] + ny] as V2, q: [g.q[0] + nx, g.q[1] + ny] as V2 }; } const r = g.r + (g.ccw ? D : -D); if (r <= 1e-6) return null; const k = r / g.r; const m = (p: V2): V2 => [g.o[0] + (p[0] - g.o[0]) * k, g.o[1] + (p[1] - g.o[1]) * k]; return { ...g, r, p: m(g.p), q: m(g.q) }; }); if (off.some(g => !g)) return 'Décalage trop grand : un arc disparaîtrait.'; const G = off as G[];
  const meet = (a: G, b: G): V2 | null => { if (d2(...a.q, ...b.p) < 1e-6) return a.q; const near = (c: V2[]) => c.sort((x, y) => d2(...x, ...a.q) + d2(...x, ...b.p) - d2(...y, ...a.q) - d2(...y, ...b.p))[0] ?? null; const LL = (p: V2, q: V2, r: V2, s: V2): V2[] => { const x = q[0] - p[0], y = q[1] - p[1], z = s[0] - r[0], w = s[1] - r[1], den = x * w - y * z; if (Math.abs(den) < 1e-12) return []; const t = ((r[0] - p[0]) * w - (r[1] - p[1]) * z) / den; return [[p[0] + x * t, p[1] + y * t]]; }; const LC = (p: V2, q: V2, o: V2, r: number): V2[] => { const l = d2(...p, ...q), x = (q[0] - p[0]) / l, y = (q[1] - p[1]) / l, s = (o[0] - p[0]) * x + (o[1] - p[1]) * y, fx = p[0] + x * s, fy = p[1] + y * s, h = d2(fx, fy, ...o); if (h > r) return []; const w = Math.sqrt(r * r - h * h); return [[fx - x * w, fy - y * w], [fx + x * w, fy + y * w]]; };
    if (a.t === 'l' && b.t === 'l') return near(LL(a.p, a.q, b.p, b.q)); if (a.t === 'l' && b.t === 'a') return near(LC(a.p, a.q, b.o, b.r)); if (a.t === 'a' && b.t === 'l') return near(LC(b.p, b.q, a.o, a.r)); if (a.t === 'a' && b.t === 'a') { const d = d2(...a.o, ...b.o); if (d > a.r + b.r || d < Math.abs(a.r - b.r) || d < 1e-9) return null; const x = (d * d + a.r * a.r - b.r * b.r) / (2 * d), h = Math.sqrt(Math.max(0, a.r * a.r - x * x)), ux = (b.o[0] - a.o[0]) / d, uy = (b.o[1] - a.o[1]) / d; return near([[a.o[0] + ux * x - uy * h, a.o[1] + uy * x + ux * h], [a.o[0] + ux * x + uy * h, a.o[1] + uy * x - ux * h]]); } return null; };
  const n = G.length; const J: (V2 | null)[] = []; for (let i = 0; i < (closed ? n : n - 1); i++) { const m = meet(G[i], G[(i + 1) % n]); if (!m) return 'Décalage impossible sur ce contour.'; J.push(m); } for (let i = 0; i < J.length; i++) { G[i].q = J[i]!; G[(i + 1) % n].p = J[i]!; }
  for (let i = 0; i < n; i++) { const g = G[i], o = gs[i]!; if (g.t === 'l' && (g.q[0] - g.p[0]) * (o.q[0] - o.p[0]) + (g.q[1] - g.p[1]) * (o.q[1] - o.p[1]) <= 0) return 'Décalage trop grand pour ce contour.'; }
  const ids = J.map(p => addPt(sk, ...p!)); const start = closed ? ids[n - 1] : addPt(sk, ...G[0].p), end = closed ? '' : addPt(sk, ...G[n - 1].q); const extra = e0.c ? { c: true } : {}; const news: string[] = [];
  G.forEach((g, i) => { const a = i ? ids[i - 1] : start, b = i < ids.length ? ids[i] : end; if (g.t === 'l') { const k = addEnt(sk, { t: 'line', a, b, ...extra }); addCon(sk, 'par', [chain[i].e.id, k]); news.push(k); } else { const e = chain[i].e as ArcE; news.push(addEnt(sk, { t: 'arc', o: e.o, a: g.ccw ? a : b, b: g.ccw ? b : a, ...extra })); } });
  return null;
}

// ---------------------------------------------------------------- relations possibles

export interface RelOption { k: ConKind; label: string; make: () => Omit<Con, 'id'>[] }
export const REL_LABEL: Record<ConKind, string> = { coi: 'Coïncidente', hor: 'Horizontale', ver: 'Verticale', par: 'Parallèle', per: 'Perpendiculaire', col: 'Colinéaire', tan: 'Tangente', equ: 'Égale', mid: 'Point milieu', on: 'Coïncidente', sym: 'Symétrique', fix: 'Fixe', dis: 'Distance', rad: 'Rayon', dia: 'Diamètre', ang: 'Angle' };

export function relationOptions(sk: Sketch, sel: string[]): RelOption[] {
  const pts = sel.filter(s => isPt(sk, s)), es = sel.map(s => entOf(sk, s)).filter((e): e is Ent => !!e); const pe = es.filter(e => e.t === 'point').map(e => (e as any).p as string); const ps = [...pts, ...pe]; const L = es.filter((e): e is LineE => e.t === 'line'), C = es.filter((e): e is CircleE | ArcE => e.t === 'circle' || e.t === 'arc'); const n = ps.length + L.length + C.length; const o: RelOption[] = [];
  const add = (k: ConKind, make: RelOption['make'], label = REL_LABEL[k]) => o.push({ k, label, make }); const chain = (k: ConKind, ids: string[], extra: Partial<Con> = {}) => () => ids.slice(1).map(x => ({ k, e: [ids[0], x], ...extra }));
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
