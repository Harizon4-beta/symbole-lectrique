// Filetage métrique ISO : outil construit exactement (surfaces réglées hélicoïdales cousues).
// L'intersection de ces surfaces avec un plan ou un cône coaxial est une droite dans leur espace
// de paramètres : l'outil est donc coupé net sans aucune opération booléenne.
import type { Frame, V2, V3 } from '../core/types';
import { add, mul } from '../core/math';
import { CadError, type Shape, ShapeMap, ax2, faceGeom, getOC, k, list, plnOf, pnt, range, sub, volume, type Body } from './occ';

const TAU = 2 * Math.PI, SPAN = TAU / 12, T30 = Math.tan(Math.PI / 6);

export interface ThreadGeom {
  /** axe : o = extrémité d'entrée, z = vers l'intérieur du filetage */
  f: Frame; inner: boolean; left: boolean;
  /** rayon nominal, pas, jeu au rayon, longueur */
  r: number; p: number; gap: number; len: number;
  /** rayon de la surface existante */
  body: number;
  /** rayons des chanfreins (45°) à l'entrée et à la sortie, absents = sans chanfrein */
  rc?: number; rc2?: number;
}
/** Profil d'un pas (rayon, z) et rayons extrêmes de la surface filetée. */
/** Filetage en représentation simplifiée (mise en plan) : trait fort `r`, trait fin `thin`, rayon du chanfrein à chaque bout. */
export interface ThreadMark { o: V3; z: V3; len: number; whole: boolean; /** rayon du cylindre fileté */ body: number; r: number; thin: number; inner: boolean; free: [boolean, boolean]; ch: [number | undefined, number | undefined]; label: string }

export function threadProfile(g: Pick<ThreadGeom, 'inner' | 'r' | 'p' | 'gap' | 'body'>): { pr: V2[]; crest: number; root: number; cut: number } {
  const { p } = g; // demi-largeur du plein à un rayon donné, filet théorique à 60°
  if (!g.inner) {
    const nom = g.r - g.gap, root = nom - 0.61343 * p, crest = Math.min(nom, g.body - 0.005); const w = p / 8 + 2 * (nom - crest) * T30, fl = (crest - root) * T30;
    return { pr: [[crest, 0], [crest, w], [root, w + fl], [root, p - fl]], crest, root, cut: (nom - crest) / (0.61343 * p) };
  }
  const root = g.r + g.gap, min = root - 0.54127 * p, crest = Math.max(min, g.body + 0.005); const w = p / 4 + 2 * (crest - min) * T30, fl = (root - crest) * T30;
  return { pr: [[crest, 0], [crest, w], [root, w + fl], [root, p - fl]], crest, root, cut: (crest - min) / (0.54127 * p) };
}

/** Surface réglée : u = angle, v ∈ [0,1] de (ra, za) à (rb, zb), avance `p` par tour (quintique C2, écart < 1e-5 mm). */
function helicoid(f: Frame, s: number, ra: number, za: number, rb: number, zb: number, p: number, u0: number, u1: number): any {
  const oc = getOC(); const n0 = Math.floor(u0 / SPAN - 1e-9), n = Math.max(1, Math.ceil(u1 / SPAN + 1e-9) - n0); const l = SPAN / 5, q = SPAN * SPAN / 20; const U: V3[] = [];
  for (let i = 0; i < n; i++) {
    const a = (n0 + i) * SPAN, b = a + SPAN, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b); if (!i) U.push([ca, sa, a]);
    U.push([ca - l * sa, sa + l * ca, a + l], [ca - 2 * l * sa - q * ca, sa + 2 * l * ca - q * sa, a + 2 * l], [cb + 2 * l * sb - q * cb, sb - 2 * l * cb - q * sb, b - 2 * l], [cb + l * sb, sb - l * cb, b - l], [cb, sb, b]);
  }
  const W = (x: number, y: number, z: number) => pnt(add(add(add(f.o, mul(f.x, x)), mul(f.y, s * y)), mul(f.z, z)));
  const P = k(new oc.NCollection_Array2_gp_Pnt(1, U.length, 1, 2)); U.forEach(([x, y, a], i) => { P.SetValue(i + 1, 1, W(ra * x, ra * y, p * a / TAU + za)); P.SetValue(i + 1, 2, W(rb * x, rb * y, p * a / TAU + zb)); });
  const uk = k(new oc.NCollection_Array1_double(1, n + 1)), um = k(new oc.NCollection_Array1_int(1, n + 1)); for (let i = 0; i <= n; i++) { uk.SetValue(i + 1, (n0 + i) * SPAN); um.SetValue(i + 1, i === 0 || i === n ? 6 : 5); }
  const vk = k(new oc.NCollection_Array1_double(1, 2)), vm = k(new oc.NCollection_Array1_int(1, 2)); vk.SetValue(1, 0); vk.SetValue(2, 1); vm.SetValue(1, 2); vm.SetValue(2, 2);
  const S = k(new oc.Geom_BSplineSurface(P, uk, vk, um, vm, 5, 1, false, false)); for (let i = 2; i <= n; i++) S.RemoveUKnot(i, 3, 1e-6); return S;
}
/** Découpe un polygone (u, v) en tranches d'un tour ; chaque côté garde son étiquette. */
export function slices(q: V2[], phase: number): { p: V2; tag: number }[][] {
  type E = { p: V2; tag: number }; // tag : côté qui part de ce sommet (-1 = trait de coupe)
  const clip = (poly: E[], at: number, keep: 1 | -1): E[] => {
    const out: E[] = []; poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length], da = (a.p[0] - at) * keep, db = (b.p[0] - at) * keep; if (da >= 0) out.push(db < 0 && da === 0 ? { p: a.p, tag: -1 } : a); if ((da > 0 && db < 0) || (da < 0 && db > 0)) { const t = da / (da - db); out.push({ p: [at, a.p[1] + (b.p[1] - a.p[1]) * t], tag: db < 0 ? -1 : a.tag }); } });
    return out;
  };
  const poly = q.map((p, tag) => ({ p, tag })); const us = q.map(p => p[0]), lo = Math.min(...us), hi = Math.max(...us); const out: E[][] = [];
  for (let i = Math.floor((lo - phase) / TAU); phase + i * TAU < hi; i++) { let c = clip(clip(poly, phase + i * TAU, 1), phase + (i + 1) * TAU, -1); c = c.filter((a, j) => { const b = c[(j + 1) % c.length]; return Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]) > 1e-9; }); if (c.length > 2) out.push(c); }
  return out;
}
/** Polygone entier, avec un sommet de plus là où un côté passe un trait de coupe. */
function notches(q: V2[], phase: number): { p: V2; tag: number }[] {
  return q.flatMap((a, tag) => { const b = q[(tag + 1) % q.length], o = [{ p: a, tag }]; const lo = Math.min(a[0], b[0]), hi = Math.max(a[0], b[0]); if (a[1] === 0 && b[1] === 0) return o; const cuts: number[] = []; for (let i = Math.ceil((lo - phase) / TAU); phase + i * TAU < hi; i++) { const at = phase + i * TAU; if (at > lo + 1e-9 && at < hi - 1e-9) cuts.push(at); } if (b[0] < a[0]) cuts.reverse(); return [...o, ...cuts.map(at => ({ p: [at, a[1] + (b[1] - a[1]) * (at - a[0]) / (b[0] - a[0])] as V2, tag }))]; });
}
/** Faces d'une surface réglée limitées par un polygone de l'espace (u, v) ; arêtes rangées par côté. */
function patch(S: (u0: number, u1: number) => any, q: V2[], phase: number, whole = false): { f: Shape[]; e: Shape[][] } {
  const oc = getOC(); const r = { f: [] as Shape[], e: q.map(() => [] as Shape[]) };
  for (const c of whole ? [notches(q, phase)] : slices(q, phase)) {
    const us = c.map(x => x.p[0]), s = S(Math.min(...us), Math.max(...us)); const w = k(new oc.BRepBuilderAPI_MakeWire());
    c.forEach((a, i) => { const p = a.p, t = c[(i + 1) % c.length].p, l = Math.hypot(t[0] - p[0], t[1] - p[1]); const L = k(new oc.Geom2d_Line(k(new oc.gp_Pnt2d(p[0], p[1])), k(new oc.gp_Dir2d((t[0] - p[0]) / l, (t[1] - p[1]) / l)))); const x = k(k(new oc.BRepBuilderAPI_MakeEdge(L, s, 0, l)).Edge()); oc.BRepLib.BuildCurves3d(x); w.Add(x); if (a.tag >= 0) r.e[a.tag].push(x); });
    const mf = k(new oc.BRepBuilderAPI_MakeFace(s, k(w.Wire()), true)); if (!mf.IsDone()) throw new CadError(BAD); r.f.push(k(mf.Face()));
  }
  return r;
}
/** Angle de coupe le plus éloigné possible des sommets, pour éviter les faces minuscules. */
function phaseOf(us: number[]): number { const m = us.map(u => ((u % TAU) + TAU) % TAU).sort((a, b) => a - b); let best = 0, gap = -1; m.forEach((a, i) => { const b = i + 1 < m.length ? m[i + 1] : m[0] + TAU; if (b - a > gap) { gap = b - a; best = (a + b) / 2; } }); return best; }
const BAD = 'Filetage impossible avec ces dimensions.';
const area = (f: Shape) => faceGeom(f).area;
const ok = (s: Shape): boolean => k(new (getOC().BRepCheck_Analyzer)(s, true, false, false)).IsValid();

/** Volume à enlever : bague autour d'une vis, ou âme d'un taraudage. */
export function threadTool(g: ThreadGeom, id: string): Body {
  const oc = getOC(); const { pr, crest } = threadProfile(g), { f, p, len } = g; const s = g.left ? -1 : 1; const names: [Shape, string][] = []; const faces: Shape[] = []; const push = (x: Shape, n: string) => { faces.push(x); names.push([x, `${id}:${n}`]); };
  // entrée : plan z = 0, ou cône r = rc ± z ; dans les deux cas z est affine en r
  const sg = g.inner ? -1 : 1; const zin = (r: number) => g.rc === undefined ? 0 : (r - g.rc) * sg, zout = (r: number) => g.rc2 === undefined ? len : len - (r - g.rc2) * sg;
  if (zout(crest) - zin(crest) < p * 0.25) throw new CadError('Le filetage est trop court pour ce pas : réduisez le pas ou décochez les chanfreins.');
  const start: Shape[] = [], end: Shape[] = [];
  const st = pr.map((a, i) => { const b: V2 = i < 3 ? pr[i + 1] : [pr[0][0], p]; const u = (z: number, o: number) => (z - o) / p * TAU; return { a, b, c: [u(zin(a[0]), a[1]), u(zout(a[0]), a[1]), u(zout(b[0]), b[1]), u(zin(b[0]), b[1])] }; });
  const phase = phaseOf(st.flatMap(x => x.c));
  st.forEach(({ a, b, c }, i) => {
    const x = patch((u0, u1) => helicoid(f, s, a[0], a[1], b[0], b[1], p, u0, u1), [[c[0], 0], [c[1], 0], [c[2], 1], [c[3], 1]], phase); x.f.forEach(y => push(y, ['crest', 'fa', 'root', 'fb'][i])); end.push(...x.e[1]); start.push(...x.e[3]);
  });
  // cône entre le bord du filet et le cercle d'extrémité : une face sous le fond du filet, une autre pour le reste du tour
  const cone = (rc: number, z0: number, z: (r: number) => number, i0: 0 | 1, i1: 2 | 3): Shape[] => {
    const w = (r: number) => (r - rc) / (crest - rc); const P = (i: number, off = 0): V2[] => { const x = st[i]; return [[x.c[i0] + off, w(x.a[0])], [x.c[i1] + off, w(x.b[0])]]; }; const close = (q: V2[]): V2[] => [...q, [q[q.length - 1][0], 0], [q[0][0], 0]];
    return [close(P(2)), close([P(3)[0], ...P(0, -TAU), P(1, -TAU)[0], P(1, -TAU)[1]])].flatMap(q => { const us = q.map(x => x[0]); const y = patch(() => helicoid(f, s, rc, z0, crest, z(crest), 0, Math.min(...us), Math.max(...us)), q, phase, true); push(y.f[0], 'cone'); return y.e[q.length - 2]; });
  };
  const R = g.inner ? 0 : g.body + 0.05; const at = (z: number): Frame => ({ ...f, o: add(f.o, mul(f.z, z)) });
  const cap = (es: Shape[], z: number, n: string) => {
    const mw = k(new oc.BRepBuilderAPI_MakeWire()); mw.Add(list(es)); if (!mw.IsDone()) throw new CadError(BAD); const w = k(mw.Wire()), pl = plnOf(at(z)); const disc = k(k(new oc.BRepBuilderAPI_MakeFace(pl, w, true)).Face()); if (!R) { push(disc, n); return; }
    const circ = k(k(new oc.BRepBuilderAPI_MakeWire(k(k(new oc.BRepBuilderAPI_MakeEdge(k(new oc.gp_Circ(ax2(at(z).o, f.z, f.x), R)))).Edge()))).Wire()); const want = Math.PI * R * R - area(disc);
    for (const h of [w, k(w.Reversed())]) { const mf = k(new oc.BRepBuilderAPI_MakeFace(pl, circ, true)); mf.Add(k(oc.TopoDS.Wire(h))); const x = k(mf.Face()); if (Math.abs(area(x) - want) < 1e-5 * want && ok(x)) { push(x, n); return; } }
    throw new CadError(BAD);
  };
  cap(g.rc === undefined ? start : cone(g.rc, 0, zin, 0, 3), 0, 'start'); cap(g.rc2 === undefined ? end : cone(g.rc2, len, zout, 1, 2), len, 'end');
  if (R) { const cy = k(new oc.BRepPrimAPI_MakeCylinder(ax2(f.o, f.z, f.x), R, len)); for (const x of sub(k(cy.Shape()), 'FACE')) if (faceGeom(x).t === 'cyl') push(x, 'out'); }
  const sw = k(new oc.BRepBuilderAPI_Sewing(1e-4, true, true, true, false)); for (const x of faces) sw.Add(x); sw.Perform(range());
  const sh = sub(k(sw.SewedShape()), 'SHELL');  if (sh.length !== 1 || sw.NbFreeEdges()) throw new CadError(BAD);
  const so = k(k(new oc.BRepBuilderAPI_MakeSolid(k(oc.TopoDS.Shell(sh[0])))).Solid()); oc.BRepLib.OrientClosedSolid(so); if (volume(so) < 0) so.Reverse(); if (!ok(so)) throw new CadError(BAD);
  const nm = new ShapeMap<string>(); for (const [x, n] of names) nm.set(sw.IsModifiedSubShape(x) ? k(sw.ModifiedSubShape(x)) : x, n);
  const present = new ShapeMap<string>(); for (const x of sub(so, 'FACE')) present.set(x, nm.get(x) ?? `${id}:x`); return { solids: [so], names: present };
}
