// Décompose la pièce en étapes que SolidWorks sait refaire, et rejoue chacune avec le moteur de l'application :
// la macro connaît ainsi le volume et le centre de gravité attendus après chaque fonction.
import { add, dist, dot, mul, sub as vsub, toLocal, toWorld } from '../core/math';
import type { AxisSel, PlaneSel, RawCurve, Recipe, Step, StepBody } from '../core/recipe';
import { helixDims } from '../core/defaults';
import { profiles, type Loop } from '../core/regions';
import { thicken } from '../core/sketchops';
import { endsOf, ptsOf } from '../core/solver';
import { type Contour, flat, fontOf, layoutText } from '../core/text';
import type { AxisRef, EdgeRef, Ent, FaceRef, Feature, FeatResult, FExtrude, FHole, Frame, Op, PlaneRef, PointE, RegionSel, Sketch, V2, V3 } from '../core/types';
import { type Body, bbox, CadError, compound, describe, fuseAll, getOC, k, pnt, readP, type Shape, type Topo } from './occ';
import type { ThreadMark } from './thread';

export interface RTool { op: Op; body: Body; marks?: ThreadMark[] }
export interface RState { key: string; body: Body; bodyKey: string; out: FeatResult; tools?: RTool[] }
/** Ce que la recette demande au moteur ; `run` remplace les filetages par leur version lisse. */
export interface Host {
  topo(r: RState): Topo; findFace(r: RState, ref: FaceRef): number; findEdge(r: RState, ref: EdgeRef): number; facePoint(r: RState, i: number): V3;
  axis(r: RState, done: Map<string, RState>, a: AxisRef): { o: V3; d: V3 }; plane(r: RState, done: Map<string, RState>, p: PlaneRef): Frame;
  run(F: Feature, prev: RState, done: Map<string, RState>, key: string): RState;
}

const RAD = Math.PI / 180;
const same = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;
const blank = (): Sketch => ({ pts: { O: { x: 0, y: 0 } }, ents: [], cons: [], n: 0 });

/** Esquisse ne contenant que les contours fermés donnés. */
function loopSketch(from: Sketch, faces: { outer: Loop; holes: Loop[] }[]): Sketch {
  const s = blank(); const pt = (q: V2) => { const id = `p${++s.n}`; s.pts[id] = { x: q[0], y: q[1] }; return id; }; const id = () => `e${++s.n}`;
  // ellipse ou spline d'origine, limitée à la portion a → b
  const curve = (g: Loop[0], a: string, b: string): Ent => { const e = from.ents.find(x => x.id === g.ent)!, P = (i: string) => pt([from.pts[i].x, from.pts[i].y]); return e.t === 'ellipse' ? { id: id(), t: 'ellipse', o: P(e.o), a: P(e.a), b: P(e.b), ...(a ? { p: a, q: b } : {}) } : { id: id(), t: 'spline', p: (e as Extract<Ent, { t: 'spline' }>).p.map(P), ...((e as any).closed ? { closed: true } : {}), ...(a ? { a, b } : {}) }; };
  for (const l of faces.flatMap(f => [f.outer, ...f.holes])) {
    if (l.length === 1 && l[0].t === 'arc') { s.ents.push({ id: id(), t: 'circle', o: pt(l[0].c!), r: l[0].r! }); continue; }
    if (l.length === 1 && l[0].t === 'cv') { s.ents.push(curve(l[0], '', '')); continue; }
    const v = l.map(g => pt(g.p));
    l.forEach((g, i) => { const a = v[i], b = v[(i + 1) % v.length]; s.ents.push(g.t === 'cv' ? curve(g, g.u1! > g.u0! ? a : b, g.u1! > g.u0! ? b : a) : g.t === 'line' ? { id: id(), t: 'line', a, b } : { id: id(), t: 'arc', o: pt(g.c!), a: g.ccw ? a : b, b: g.ccw ? b : a }); });
  }
  return s;
}
/** Le profil retenu est-il l'esquisse entière, sans choix de contours ni croisement ? */
function wholeSketch(sk: Sketch, regions: RegionSel[]): boolean {
  const real = sk.ents.filter(e => !e.c && e.t !== 'point'), p = profiles(sk, regions); if (p.open.length || p.crossed) return false;
  const seg = p.faces.flatMap(f => [f.outer, ...f.holes]).flat(); if (seg.length !== real.length) return false; const P = (id: string): V2 => [sk.pts[id].x, sk.pts[id].y];
  return real.every(e => seg.some(g => {
    if (g.ent !== e.id) return false; const [a, b] = endsOf(e); if (!a) return same(g.p, g.q);
    return (same(g.p, P(a)) && same(g.q, P(b))) || (same(g.p, P(b)) && same(g.q, P(a)));
  }));
}
/** Arcs passant par des points de la courbe, à `tol` près ; droite si la flèche est négligeable. */
function arcs(p: V2[], n: number, tol: number): { c: RawCurve[]; err: number } {
  const out: RawCurve[] = []; let err = 0;
  for (let i = 0; i < n; i++) {
    const w = p.slice(i * 8, i * 8 + 9), a = w[0], m = w[4], b = w[8], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9; const off = (x: V2) => Math.abs((x[0] - a[0]) * (b[1] - a[1]) - (x[1] - a[1]) * (b[0] - a[0])) / l;
    if (off(m) < tol / 4) { out.push([a, b]); err = Math.max(err, ...w.map(off)); continue; }
    const D = 2 * (a[0] * (m[1] - b[1]) + m[0] * (b[1] - a[1]) + b[0] * (a[1] - m[1])), A = a[0] ** 2 + a[1] ** 2, M = m[0] ** 2 + m[1] ** 2, B = b[0] ** 2 + b[1] ** 2;
    const c: V2 = [(A * (m[1] - b[1]) + M * (b[1] - a[1]) + B * (a[1] - m[1])) / D, (A * (b[0] - m[0]) + M * (a[0] - b[0]) + B * (m[0] - a[0])) / D], r = Math.hypot(a[0] - c[0], a[1] - c[1]);
    out.push([a, b, m]); err = Math.max(err, ...w.map(x => Math.abs(Math.hypot(x[0] - c[0], x[1] - c[1]) - r)));
  }
  return { c: out, err };
}
/** Contour de lettre en droites et arcs. */
function rawContour(c: Contour, tol: number): RawCurve[] {
  const out: RawCurve[] = []; let q = c.p;
  for (const s of c.s) {
    if (s.t === 'L') out.push([q, s.p]); else for (let n = 1; ; n *= 2) { const a = arcs(flat({ p: q, s: [s] }, n * 8), n, tol); if (a.err <= tol || n >= 8) { out.push(...a.c); break; } }
    q = s.p;
  }
  return out;
}

/** Lettres qui se chevauchent (écriture liée) : contour extérieur de leur réunion, car SolidWorks refuse des contours qui se croisent. */
function joinedOutline(tool: Body, f: Frame, tol: number): RawCurve[] | null {
  const oc = getOC(); if (tool.solids.length < 2) return null; const u = fuseAll({ solids: [], names: tool.names }, tool); if (u.solids.length >= tool.solids.length) return null;
  const T = describe(u), base = T.faces.map(x => x.m.t === 'plane' && Math.abs(dot(x.m.nrm!, f.z)) > 0.999999 && Math.abs(dot(vsub(x.m.p, f.o), f.z)) < 1e-6); const flat2 = (p: V3): V2 => { const q = toLocal(f, p); return [q[0], q[1]]; };
  return T.edges.filter(e => base[e.faces[0]] !== (e.faces[1] >= 0 && base[e.faces[1]])).flatMap(e => {
    if (e.m.t === 'line') return [[flat2(e.m.p0), flat2(e.m.p1)] as RawCurve]; const c = k(new oc.BRepAdaptor_Curve(e.s)), a = c.FirstParameter(), b = c.LastParameter();
    for (let n = 1; ; n *= 2) { const r = arcs(Array.from({ length: n * 8 + 1 }, (_, i) => flat2(readP(k(c.EvalD0(a + (b - a) * i / (n * 8)))))), n, tol); if (r.err <= tol || n >= 16) return r.c; }
  });
}

export function buildRecipe(H: Host, feats: Feature[], orig: RState[], empty: RState): Recipe {
  const oc = getOC(); const steps: Step[] = [], notes: string[] = []; const done = new Map<string, RState>(); let cur = empty, lastBody = empty.body, serial = 0;
  /** étapes « volume » issues de chaque fonction (pour les répétitions), et esquisse de contour propre à une fonction */
  const made = new Map<string, string[]>(), profile = new Map<string, string>();

  const push = (id: string, name: string, s: StepBody, soft = false) => {
    let vol = 0, com: V3 = [0, 0, 0]; if (cur.body.solids.length) { const g = k(new oc.GProp_GProps()); oc.BRepGProp.VolumeProperties(compound(cur.body.solids), g, false, false, false); vol = g.Mass(); com = readP(k(g.CentreOfMass())); }
    const wit = s.k === 'move' || s.k === 'split' ? H.topo(cur).faces.map((_, i) => i).filter((_, i, a) => i % Math.max(1, Math.ceil(a.length / 8)) === 0).map(i => H.facePoint(cur, i)) : undefined;
    steps.push({ ...s, id, name, vol, com, solids: cur.body.solids.length, ...(soft ? { soft } : {}), ...(wit ? { wit } : {}) });
  };
  const run = (F: Feature, set = true): RState => { const r = H.run(F, cur, done, `sw:${serial++}`); if (r.out.error) throw new CadError(r.out.error); if (set) { done.set(F.id, r); cur = r; } return r; };
  // une référence est prise sur la pièce d'origine, puis retrouvée par sa position dans la pièce rejouée
  const nearest = (list: { s: Shape }[], p: V3): number => {
    const v = k(k(new oc.BRepBuilderAPI_MakeVertex(pnt(p))).Vertex()); let best = 1e-3, at = -1;
    list.forEach((f, i) => { const x = k(new oc.BRepExtrema_DistShapeShape(v, f.s)); if (x.IsDone() && x.Value() < best) { best = x.Value(); at = i; } });
    if (at < 0) throw new CadError('la géométrie choisie n’existe pas dans la version sans filets'); return at;
  };
  /** profil contenant une spline : SolidWorks la trace à très peu près */
  const curvy = (...ids: string[]) => ids.some(id => done.get(id)?.out.sk?.ents.some(e => e.t === 'spline' && !e.c));
  const faceRef = (p: V3): FaceRef => { const m = H.topo(cur).faces[nearest(H.topo(cur).faces, p)].m; return { n: m.n, p: m.p, t: m.t }; };
  const edgeRef = (p: V3): EdgeRef => { const m = H.topo(cur).edges[nearest(H.topo(cur).edges, p)].m; return { f: m.f, m: m.m, t: m.t }; };
  const cutStep = (o: Partial<FExtrude> & { id: string; sketch: string }, name: string, from = 0): Extract<StepBody, { k: 'extrude' }> => {
    if (!from) run({ name, type: 'extrude', op: 'cut', end: 'blind', depth: 1, reverse: false, dir2: false, depth2: 0, draft: 0, draftOut: false, merge: true, upto: null, regions: [], ...o } as unknown as Feature);
    return { k: 'extrude', op: 'cut', sketch: o.sketch, end: o.end ?? 'blind', d1: o.depth ?? 0, d2: 0, draft: o.draft ?? 0, draftOut: false, from, merge: true };
  };

  /** Chanfreins d'entrée et filetage cosmétique : la tige ou le trou restent lisses, comme dans une bibliothèque SolidWorks. */
  const thread = (F: Feature, marks: ThreadMark[]) => marks.forEach((m, i) => {
    const no = marks.length > 1 ? ` ${i + 1}` : '';
    const by = () => notes.push(`${F.name} : ajoutez le filetage ${m.label} à la main.`); if (Math.abs(m.body - m.r) > 0.02) { by(); return; }
    /** arête circulaire du cylindre, au bout demandé */
    const rim = (t: number) => H.topo(cur).edges.find(e => { if (e.m.t !== 'circle' || Math.abs(e.m.r! - m.body) > 1e-3) return false; const d = vsub(e.m.c!, m.o), h = dot(d, m.z); return Math.abs(h - t) < 1e-3 && dist(d, mul(m.z, h)) < 1e-3; });
    let start = 0;
    m.ch.forEach((c, j) => {
      const e = c === undefined ? undefined : rim(j ? m.len : 0), d = c === undefined ? 0 : Math.abs(c - m.body); if (!e || d < 1e-3) return; const id = `${F.id}~c${i}${j}`, p = e.m.m;
      run({ id, name: '', type: 'chamfer', mode: 'equal', dist: d, dist2: d, angle: 45, flip: false, edges: [edgeRef(p)], faces: [] } as unknown as Feature); push(id, `${F.name} - chanfrein${no}${j ? ' bis' : ''}`, { k: 'chamfer', mode: 'equal', d1: d, d2: d, angle: 45, edges: [p] }); if (!j) start = d;
    });
    const e = rim(start) ?? H.topo(cur).edges.filter(x => x.m.t === 'circle' && Math.abs(x.m.r! - m.body) < 1e-3).map(x => ({ x, h: dot(vsub(x.m.c!, m.o), m.z), d: vsub(x.m.c!, m.o) })).filter(q => q.h > -1e-3 && q.h < m.len && dist(q.d, mul(m.z, q.h)) < 1e-3).sort((a, b) => a.h - b.h)[0]?.x; if (!e) { by(); return; }
    push(`${F.id}~t${i}`, `${F.name}${no} ${m.label}`, { k: 'thread', edge: e.m.m, dia: 2 * m.thin, len: m.len - dot(vsub(e.m.c!, m.o), m.z), whole: m.whole, label: m.label });
  });

  /** un point sur une face de chaque corps */
  const solidPoints = (r: RState): V3[] => { const T = H.topo(r).faces; return r.body.solids.map((_, i) => H.facePoint(r, T.findIndex(f => f.m.solid === i))); };
  feats.forEach((F, i) => {
    const prev = orig[i - 1] ?? empty, me = orig[i]; if (F.suppressed) { notes.push(`${F.name} : fonction supprimée, non reprise.`); return; } if (!me || me.out.error) { notes.push(`${F.name} : en erreur sur la tablette, non reprise.`); return; }
    const faceAt = (r: FaceRef): V3 => { const j = H.findFace(prev, r); if (j < 0) throw new CadError('une face choisie n’existe plus'); return H.facePoint(prev, j); };
    const edgeAt = (r: EdgeRef): V3 => { const j = H.findEdge(prev, r); if (j < 0) throw new CadError('une arête choisie n’existe plus'); return H.topo(prev).edges[j].m.m; };
    const plane = (p: PlaneRef): [PlaneSel, PlaneRef] => { if (p.k !== 'face') return [p, p]; const at = faceAt(p.ref); return [{ k: 'face', at }, { k: 'face', ref: faceRef(at) }]; };
    const axis = (a: AxisRef): [AxisSel, AxisRef] => {
      const g = H.axis(prev, done, a); if (a.k === 'std') return [{ ...g, k: 'std', p: a.p }, a];
      if (a.k === 'edge') { const at = edgeAt(a.ref); return [{ ...g, k: H.topo(prev).edges[H.findEdge(prev, a.ref)].m.t === 'line' ? 'edge' : 'free', at }, { k: 'edge', ref: edgeRef(at) }]; }
      if (a.k === 'face') { const at = faceAt(a.ref); return [{ ...g, k: H.topo(prev).faces[H.findFace(prev, a.ref)].m.t === 'cyl' ? 'face' : 'free', at }, { k: 'face', ref: faceRef(at) }]; }
      if (a.k === 'feat') return [{ ...g, k: 'feat', id: a.id, at: g.o }, a];
      const s = done.get(a.sketch)!.out, e = s.sk!.ents.find(x => x.id === a.ent) as Extract<Ent, { t: 'line' }>, p = s.sk!.pts[e.a], q = s.sk!.pts[e.b]; return [{ ...g, k: 'line', sketch: a.sketch, ent: a.ent, at: toWorld(s.frame!, (p.x + q.x) / 2, (p.y + q.y) / 2) }, a];
    };
    /** un point de face par corps désigné */
    const bodies = (l: FaceRef[]): V3[] => l.map(faceAt);
    const prof = (s: string) => profile.get(`${s}>${F.id}`) ?? s;

    try {
      switch (F.type) {
        case 'sketch': sketch(F); break;
        case 'plane': { const [base, ref] = plane(F.base!); const r = run({ ...F, base: ref }); push(F.id, F.name, { k: 'plane', base, offset: F.reverse ? -F.offset : F.offset, flat: !F.angle, frame: r.out.frame! }); break; }
        case 'extrude': {
          const s = prof(F.sketch), upto = F.end === 'upto' && F.upto ? faceAt(F.upto) : undefined; run({ ...F, sketch: s, regions: [], thin: null, ...(upto ? { upto: faceRef(upto) } : {}) }); made.set(F.id, [F.id]);
          push(F.id, F.name, { k: 'extrude', op: F.op, sketch: s, end: F.end, d1: F.depth, d2: F.dir2 && F.end !== 'mid' && F.end !== 'both' ? Math.abs(F.depth2) : 0, ...(upto ? { upto } : {}), draft: F.draft, draftOut: F.draftOut, from: 0, merge: F.merge }, curvy(s)); break;
        }
        case 'revolve': { const s = prof(F.sketch), [sel, ref] = axis(F.axis!); run({ ...F, sketch: s, regions: [], thin: null, axis: ref }); made.set(F.id, [F.id]); push(F.id, F.name, { k: 'revolve', op: F.op, sketch: s, axis: sel, angle: F.angle, mid: F.mid, merge: F.merge }, curvy(s)); break; }
        case 'sweep': { const s = prof(F.sketch); run({ ...F, sketch: s, regions: [] }); made.set(F.id, [F.id]); push(F.id, F.name, { k: 'sweep', op: F.op, sketch: F.round ? '' : s, path: F.path!, merge: F.merge, ...(F.round ? { dia: F.dia } : {}) }, true); break; }
        case 'loft': {
          const L = F.sketches.map(prof), parts = F.ruled ? L.slice(1).map((s, j) => [L[j], s]) : [L]; const tools: RTool[] = [];
          parts.forEach((p, j) => { const id = j ? `${F.id}~${j}` : F.id; tools.push(...run({ ...F, id, sketches: p, merge: F.merge || j > 0 }).tools ?? []); push(id, j ? `${F.name} (${j + 1})` : F.name, { k: 'loft', op: F.op, sketches: p, merge: F.merge || j > 0 }, true); made.set(F.id, [...made.get(F.id) ?? [], id]); });
          done.set(F.id, { ...cur, tools }); break;
        }
        case 'hole': hole(F); break;
        case 'text': {
          const [sel, ref] = plane(F.plane!), r = run({ ...F, plane: ref }), c = Math.cos(F.angle * RAD), s = Math.sin(F.angle * RAD); const T = (p: V2): V2 => [F.x + p[0] * c - p[1] * s, F.y + p[0] * s + p[1] * c];
          const tol = Math.max(0.002, F.size * 5e-4), raw = joinedOutline(r.tools![0].body, r.out.frame!, tol) ?? layoutText(fontOf(F.font)!, F).shapes.flatMap(x => [x.outer, ...x.holes]).flatMap(w => rawContour(w, tol)).map(a => a.map(T) as RawCurve); const now = cur; cur = steps.length ? { ...cur, body: lastBody } : empty;
          push(`${F.id}~s`, `${F.name} - lettres`, { k: 'sketch', plane: sel, frame: r.out.frame!, raw }); cur = now; made.set(F.id, [F.id]);
          push(F.id, F.name, { k: 'extrude', op: F.op, sketch: `${F.id}~s`, end: 'blind', d1: F.depth, d2: 0, draft: 0, draftOut: false, from: 0, merge: F.merge }, true); notes.push(`${F.name} : les lettres deviennent des contours d’esquisse. Pour changer les mots, modifiez le texte sur la tablette.`); break;
        }
        case 'thread': { const r = run({ ...F, faces: F.faces.map(x => faceRef(faceAt(x))) }, false); thread(F, r.tools?.flatMap(t => t.marks ?? []) ?? []); done.set(F.id, { ...cur, tools: r.tools }); notes.push(`${F.name} : repris en filetage cosmétique. Pour imprimer les filets en 3D, exportez le 3MF depuis la tablette.`); break; }
        case 'fillet': case 'chamfer': {
          const T = H.topo(prev), at = F.edges.map(edgeAt); for (const x of F.faces) { const j = H.findFace(prev, x); T.edges.forEach(e => { if (e.faces.includes(j) && !e.m.smooth) at.push(e.m.m); }); } const edges = at.filter((p, a) => at.findIndex(q => dist(p, q) < 1e-6) === a);
          run({ ...F, edges: edges.map(edgeRef), faces: [] }); push(F.id, F.name, F.type === 'fillet' ? { k: 'fillet', r: F.radius, edges } : { k: 'chamfer', mode: F.mode, d1: F.dist, d2: F.dist2, angle: F.angle, edges }); break;
        }
        case 'shell': { const faces = F.faces.map(faceAt); run({ ...F, faces: faces.map(faceRef) }); push(F.id, F.name, { k: 'shell', t: F.thickness, outward: F.outward, faces }); break; }
        case 'linear': case 'circular': case 'mirror': {
          let G = F as Feature, body: StepBody; const o = { seeds: F.bodies ? [] : F.seeds.flatMap(s => made.get(s) ?? []), bodies: F.bodies };
          if (F.type === 'linear') { const [a, ra] = axis(F.dir!), two = F.dir2 && F.count2 > 1 ? axis(F.dir2) : null; G = { ...F, dir: ra, dir2: two?.[1] ?? null }; body = { k: 'linear', ...o, a, n: Math.round(F.count), s: F.spacing, ...(two ? { b: two[0] } : {}), n2: two ? Math.round(F.count2) : 1, s2: F.spacing2 }; }
          else if (F.type === 'circular') { const [a, ra] = axis(F.axis!), n = Math.round(F.count); G = { ...F, axis: ra }; body = { k: 'circular', ...o, axis: a, n, angle: Math.abs(F.angle) > 359.999 ? 360 : Math.abs(F.angle) }; }
          else { const [p, rp] = plane(F.plane!); G = { ...F, plane: rp }; body = { k: 'mirror', ...o, plane: p }; }
          // SolidWorks ne répète pas un filetage cosmétique : les filetages des occurrences sont refaits un à un
          const only = (marks: boolean) => new Map([...done].map(([id, r]) => [id, F.seeds.includes(id) ? { ...r, tools: r.tools?.filter(t => !!t.marks === marks) } : r])); const has = (m: boolean) => !F.bodies && F.seeds.some(s => done.get(s)?.tools?.some(t => !!t.marks === m)); const tools: RTool[] = [], from = cur;
          const again = (m: boolean) => { const r = H.run(G, from, only(m), `sw:${serial++}`); if (r.out.error) throw new CadError(r.out.error); tools.push(...r.tools ?? []); return r; }; const marks = has(true) ? again(true).tools?.flatMap(t => t.marks ?? []) ?? [] : [];
          if (F.bodies || has(false)) { cur = again(false); push(F.id, F.name, body); made.set(F.id, [F.id]); } thread(F, marks); done.set(F.id, { ...cur, out: { id: F.id }, tools }); break;
        }
        case 'axis': {
          const g = me.out.axis!; let body: StepBody;
          if (F.kind === 'planes') { const [a, ra] = plane(F.p1!), [b, rb] = plane(F.p2!); run({ ...F, p1: ra, p2: rb }); body = { k: 'axis', from: 'planes', a, b, ...g }; }
          else if (F.kind === 'points') { const T = H.topo(prev), at = F.verts.map(v => T.verts.map(x => x.m.m).sort((p, q) => dist(p, v.m) - dist(q, v.m))[0]); run({ ...F, verts: at.map(m => ({ ...F.verts[0], m })) }); body = { k: 'axis', from: 'points', u: at[0], v: at[1], ...g }; }
          else { const [a, ra] = axis(F.axis!); run({ ...F, axis: ra }); body = a.k === 'line' || a.k === 'free' || a.k === 'feat' ? { k: 'axis', from: 'points', u: g.o, v: add(g.o, g.d), ...g } : a.k === 'std' ? { k: 'axis', from: 'std', p: a.p, ...g } : { k: 'axis', from: a.k, at: a.at, ...g }; }
          push(F.id, F.name, body); break;
        }
        case 'helix': { const r = run(F), c = r.out.curve!; push(F.id, F.name, { k: 'helix', sketch: F.sketch, ...helixDims(F), start: F.start, cw: F.cw, reverse: F.reverse, taper: F.taper, taperOut: F.taperOut, marks: [c[0], c[7], c[c.length - 8], c[c.length - 1]] }); break; }
        case 'draft': { const [neutral, ref] = plane(F.neutral!), faces = F.faces.map(faceAt); run({ ...F, neutral: ref, faces: faces.map(faceRef) }); push(F.id, F.name, { k: 'draft', neutral, faces, angle: F.angle, reverse: F.reverse }); break; }
        case 'scale': run(F); push(F.id, F.name, { k: 'scale', about: F.about, f: F.factor }); break;
        case 'combine': { const main = F.mode === 'sub' ? bodies([F.main!])[0] : undefined, l = bodies(F.bodiesRef); run({ ...F, main: main ? faceRef(main) : null, bodiesRef: l.map(faceRef) }); push(F.id, F.name, { k: 'combine', mode: F.mode, ...(main ? { main } : {}), bodies: l }); break; }
        case 'move': { const pick = bodies(F.bodiesRef), turn = Math.abs(F.angle) > 1e-9 && F.axis ? axis(F.axis) : null; const all = pick.length ? pick : solidPoints(prev); run({ ...F, bodiesRef: pick.map(faceRef), axis: turn?.[1] ?? null }); push(F.id, F.name, { k: 'move', bodies: all, t: [F.dx, F.dy, F.dz], o: turn?.[0].o ?? [0, 0, 0], d: turn?.[0].d ?? [0, 1, 0], angle: turn ? F.angle : 0, copy: F.copy }); break; }
        case 'delbody': { const l = bodies(F.bodiesRef); run({ ...F, bodiesRef: l.map(faceRef) }); push(F.id, F.name, { k: 'delbody', bodies: l, keep: F.keep }); break; }
        case 'split': { const [p, ref] = plane(F.plane!); const f = H.plane(prev, done, F.plane!), z = F.keep === 'front' ? -1 : 1; run({ ...F, plane: ref }); push(F.id, F.name, { k: 'split', plane: p, o: f.o, d: mul(f.z, z), drop: F.keep !== 'both' }); break; }
        case 'skpat': { const from = cur, only = new Map([...done].map(([id, r]) => [id, F.seeds.includes(id) ? { ...r, tools: r.tools?.filter(t => !t.marks) } : r])); if (F.bodies) throw new CadError('répétition de corps par esquisse, à refaire à la main'); const r = H.run(F, from, only, `sw:${serial++}`); if (r.out.error) throw new CadError(r.out.error); cur = r; done.set(F.id, r); made.set(F.id, [F.id]); push(F.id, F.name, { k: 'skpat', seeds: F.seeds.flatMap(s => made.get(s) ?? []), sketch: F.sketch, origin: F.from === 'origin' }); break; }
        case 'import': throw new CadError('corps importé');
      }
    } catch (e) {
      if (F.type === 'import') throw new CadError('Cette pièce part d’un fichier STEP importé : une macro ne peut pas en recréer l’historique. Utilisez l’export STEP.');
      notes.push(`${F.name} : non reprise (${(e as Error).message}).`);
    }
    lastBody = cur.body;

    function sketch(F: Extract<Feature, { type: 'sketch' }>) {
      const [sel, ref] = plane(F.plane!); const sk: Sketch = JSON.parse(JSON.stringify(me.out.sk ?? F.sk));
      // la géométrie projetée du modèle est figée à sa place
      for (const e of sk.ents) if (e.ext) { delete e.ext; sk.cons.push({ id: `x${e.id}`, k: 'fix', e: e.t === 'circle' ? [e.o, e.id] : ptsOf(e) }); }
      const add1 = (id: string, name: string, s: Sketch, r: PlaneRef) => { const x = run({ id, name, type: 'sketch', plane: r, sk: s } as unknown as Feature); push(id, name, { k: 'sketch', plane: sel, frame: x.out.frame!, sk: x.out.sk! }); return x.out.sk!; };
      const users = feats.slice(i + 1).filter(f => !f.suppressed), holes = users.filter((f): f is FHole => f.type === 'hole' && f.sketch === F.id), pts = sk.ents.filter((e): e is PointE => e.t === 'point' && !e.c);
      // esquisse de position d'un seul perçage : les cercles sont ajoutés sur les points, qui restent modifiables
      const own = holes.length === 1 && pts.length > 0 && !sk.ents.some(e => e.t !== 'point' && !e.c);
      if (own) pts.forEach((p, j) => { sk.ents.push({ id: `h${j}`, t: 'circle', o: p.p, r: holes[0].dia / 2 }); sk.cons.push(j ? { id: `hc${j}`, k: 'equ', e: ['h0', `h${j}`] } : { id: 'hc0', k: 'dia', e: ['h0'], v: holes[0].dia }); });
      const solved = add1(F.id, F.name, sk, ref); const at = pts.length ? pts.map(p => p.p) : sk.ents.flatMap(e => e.t === 'circle' && !e.c ? [e.o] : []);
      const circles = (r: number): Sketch => { const s = blank(); at.forEach((p, j) => { s.pts[`p${j}`] = { ...solved.pts[p] }; s.ents.push({ id: `e${j}`, t: 'circle', o: `p${j}`, r }); }); return s; };
      for (const h of holes) {
        if (!own) { add1(`${h.id}~s`, `${h.name} - esquisse perçage`, circles(h.dia / 2), ref); profile.set(`${F.id}>${h.id}`, `${h.id}~s`); }
        if (h.kind === 'cbore') add1(`${h.id}~cbs`, `${h.name} - esquisse lamage`, circles(h.cbDia / 2), ref); if (h.kind === 'csink') add1(`${h.id}~css`, `${h.name} - esquisse fraisure`, circles(h.csDia / 2), ref);
        if (h.end === 'blind') add1(`${h.id}~tps`, `${h.name} - esquisse pointe`, circles(h.dia / 2), ref);
      }
      for (const f of users) if ((f.type === 'extrude' || f.type === 'revolve') && f.sketch === F.id && f.thin) {
        const t = f.thin, [a, b] = t.side === 'one' ? [t.t1, 0] : t.side === 'mid' ? [t.t1 / 2, t.t1 / 2] : [t.t1, t.t2], x = t.flip ? thicken(solved, b, a) : thicken(solved, a, b); if (typeof x === 'string') continue;
        add1(`${F.id}~${f.id}`, `${F.name} - paroi`, x, ref); profile.set(`${F.id}>${f.id}`, `${F.id}~${f.id}`); notes.push(`${f.name} : la fonction mince est reprise avec sa paroi déjà dessinée, dans l’esquisse « ${F.name} - paroi ».`);
      }
      for (const f of users) {
        if ((f.type === 'extrude' || f.type === 'revolve') && f.thin) continue;
        const r = (f.type === 'extrude' || f.type === 'revolve' || f.type === 'sweep') && f.sketch === F.id ? f.regions : f.type === 'loft' && f.sketches.includes(F.id) ? [] : null; if (!r || wholeSketch(solved, r)) continue;
        const p = profiles(solved, r); if (p.faces.length) { add1(`${F.id}~${f.id}`, `${F.name} - contour`, loopSketch(solved, p.faces), ref); profile.set(`${F.id}>${f.id}`, `${F.id}~${f.id}`); }
      }
    }
    function hole(F: FHole) {
      const s = prof(F.sketch), before = cur, reverse = F.reverse, ids = [F.id]; const full = H.run(F, before, done, `sw:${serial++}`); if (full.out.error) throw new CadError(full.out.error);
      push(F.id, F.name, cutStep({ id: F.id, sketch: s, reverse, ...(F.end === 'through' ? { end: 'through' } : { depth: F.depth }) }, F.name));
      if (F.kind === 'cbore') { const id = `${F.id}~cb`; push(id, `${F.name} - lamage`, cutStep({ id, sketch: `${F.id}~cbs`, reverse, depth: F.cbDepth }, '')); ids.push(id); }
      if (F.kind === 'csink') { const id = `${F.id}~cs`, draft = F.csAngle / 2; push(id, `${F.name} - fraisure`, cutStep({ id, sketch: `${F.id}~css`, reverse, depth: (F.csDia - F.dia) / 2 / Math.tan(draft * RAD), draft }, '')); ids.push(id); }
      // pointe de foret à 118°, tronquée à un cheveu du sommet : SolidWorks refuse un cône qui se termine en un point
      if (F.end === 'blind') { const id = `${F.id}~tip`; cur = full; push(id, `${F.name} - pointe`, { ...cutStep({ id, sketch: `${F.id}~tps`, reverse, depth: F.dia / 2 / Math.tan(59 * RAD) * 0.995, draft: 59 }, '', F.depth) }); ids.push(id); }
      cur = full; done.set(F.id, full); made.set(F.id, ids);
    }
  });
  const bb = bbox(cur.body.solids); return { steps, notes, size: bb ? dist(bb.min, bb.max) : 0 };
}
