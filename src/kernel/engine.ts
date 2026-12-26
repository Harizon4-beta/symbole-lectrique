// Reconstruction de l'arbre de création : chaque fonction part du corps précédent.
import { helixDims } from '../core/defaults';
import { fmt } from '../core/expr';
import { type Contour, layoutText, loadFont, fontOf } from '../core/text';
import { STD, add, cross, dist, dot, frameFromNormal, mul, sub as vsub, toLocal, toWorld, unit } from '../core/math';
import { projectEdge } from '../core/project';
import { curveOf, der, loopPoints, profiles, rev, segOf, type Loop, type Seg } from '../core/regions';
import { thicken } from '../core/sketchops';
import { splPoles, splReverse, splSub } from '../core/spline';
import { solve } from '../core/solver';
import type { Recipe } from '../core/recipe';
import type {
  AxisRef, EdgeRef, Ext, FAxis, FChamfer, FCircular, FCombine, FDraft, FExtrude, FFillet, FHelix, FHole, FImport, FLinear, FLoft, FMirror, FMove, FRevolve, FScale, FShell, FSkPat, FSplit, FSweep, FText, FThread, Thin,
  FaceRef, FeatResult, Feature, Frame, MassProps, MeshData, Op, PlaneRef, Prim, ProjView, RebuildResult, Sketch, V2, V3, VertexRef, ViewName,
} from '../core/types';
import {
  type Body, CadError, type OC, type Shape, ShapeMap, type Topo, ax1, ax2, bbox, carryNames, common, compound, cut, describe, dir, edgeGeom, emptyBody, errText,
  faceFrame, fillNames, freeArena, fuse, fuseAll, getOC, heapMB, k, list, meshOf, mirroring, plnOf, pnt, range, readP, rotation, scaling, setOC, sub, transform, translation, unlist, vec, volume,
} from './occ';
import { buildRecipe } from './recipe';
import { threadProfile, threadTool, type ThreadGeom, type ThreadMark } from './thread';

interface Tool { op: Op; body: Body; marks?: ThreadMark[] }
interface Res { key: string; body: Body; bodyKey: string; out: FeatResult; tools?: Tool[] }

const RAD = Math.PI / 180;

export class Engine {
  private cache: Res[] = [];
  private feats: Feature[] = []; private feats0: Feature[] = [];
  private topos = new Map<string, Topo>();
  private meshes = new Map<string, MeshData>();
  private blobs = new Map<string, Uint8Array>();
  private bodies = new Map<string, Body>();
  private lastBody: { key: string; body: Body } = { key: '0', body: emptyBody() };

  constructor(oc: OC) { setOC(oc); this.bodies.set('0', emptyBody()); }

  /** Charge les polices des textes avant la reconstruction. */
  async prepare(features: Feature[]) { for (const f of features) if (f.type === 'text') await loadFont(f.font); }
  setBlob(id: string, data: Uint8Array) { this.blobs.set(id, data); }
  hasBlob(id: string) { return this.blobs.has(id); }
  heap() { return heapMB(); }

  // ---- références

  private topo(r: { bodyKey: string; body: Body }): Topo {
    let t = this.topos.get(r.bodyKey); if (!t) { t = describe(r.body); this.topos.set(r.bodyKey, t); } return t;
  }
  private findFace(r: Res, ref: FaceRef): number {
    const F = this.topo(r).faces; let best = -1, bd = Infinity;
    F.forEach((f, i) => { if (f.m.n === ref.n) { const d = dist(f.m.p, ref.p); if (d < bd) { bd = d; best = i; } } });
    if (best < 0) F.forEach((f, i) => { const d = dist(f.m.p, ref.p); if ((!ref.t || ref.t === f.m.t) && d < 1e-3 && d < bd) { bd = d; best = i; } });
    return best;
  }
  private findEdge(r: Res, ref: EdgeRef): number {
    const E = this.topo(r).edges; let best = -1, bd = Infinity; const [a, b] = [...ref.f].sort();
    E.forEach((e, i) => { const [x, y] = [...e.m.f].sort(); if (x === a && y === b) { const d = dist(e.m.m, ref.m) + (ref.t && ref.t !== e.m.t ? 1e3 : 0); if (d < bd) { bd = d; best = i; } } });
    if (best < 0) E.forEach((e, i) => { const d = dist(e.m.m, ref.m); if ((!ref.t || ref.t === e.m.t) && d < 1e-3 && d < bd) { bd = d; best = i; } });
    return best;
  }
  private findVertex(r: Res, ref: VertexRef): number {
    const V = this.topo(r).verts; let best = -1, bd = Infinity; const n = [...ref.f].sort().join('|');
    V.forEach((v, i) => { if (v.m.f.join('|') === n) { const d = dist(v.m.m, ref.m); if (d < bd) { bd = d; best = i; } } });
    if (best < 0) V.forEach((v, i) => { const d = dist(v.m.m, ref.m); if (d < 1e-3 && d < bd) { bd = d; best = i; } });
    return best;
  }
  private face(r: Res, ref: FaceRef) { const i = this.findFace(r, ref); if (i < 0) throw new CadError('Une face sélectionnée n’existe plus.'); return this.topo(r).faces[i]; }
  private edge(r: Res, ref: EdgeRef) { const i = this.findEdge(r, ref); if (i < 0) throw new CadError('Une arête sélectionnée n’existe plus.'); return this.topo(r).edges[i]; }

  private plane(r: Res, done: Map<string, Res>, p: PlaneRef | null): Frame {
    if (!p) throw new CadError('Sélectionnez un plan ou une face plane.');
    if (p.k === 'std') return STD[p.p];
    if (p.k === 'feat') { const f = done.get(p.id)?.out.frame; if (!f) throw new CadError('Le plan de référence est introuvable.'); return f; }
    return faceFrame(this.face(r, p.ref).m);
  }
  private axis(r: Res, done: Map<string, Res>, a: AxisRef | null): { o: V3; d: V3 } {
    if (!a) throw new CadError('Sélectionnez une direction ou un axe.');
    if (a.k === 'std') return { o: [0, 0, 0], d: a.p === 'x' ? [1, 0, 0] : a.p === 'y' ? [0, 1, 0] : [0, 0, 1] };
    if (a.k === 'edge') { const m = this.edge(r, a.ref).m; if (m.t === 'line') return { o: m.p0, d: unit(vsub(m.p1, m.p0)) }; if (m.t === 'circle') return { o: m.c!, d: m.ax! }; throw new CadError('Cette arête ne définit pas d’axe.'); }
    if (a.k === 'face') { const m = this.face(r, a.ref).m; if (m.t === 'plane') return { o: m.p, d: m.nrm! }; if (m.t === 'cyl') return { o: m.o!, d: m.ax! }; throw new CadError('Cette face ne définit pas d’axe.'); }
    if (a.k === 'feat') { const x = done.get(a.id)?.out.axis; if (!x) throw new CadError('L’axe de référence est introuvable.'); return x; }
    const s = done.get(a.sketch); const e = s?.out.sk?.ents.find(x => x.id === a.ent); if (!s?.out.frame || !e || e.t !== 'line') throw new CadError('La ligne d’axe est introuvable.');
    const P = s.out.sk!.pts, p = toWorld(s.out.frame, P[e.a].x, P[e.a].y), q = toWorld(s.out.frame, P[e.b].x, P[e.b].y);
    return { o: p, d: unit(vsub(q, p)) };
  }
  private sketch(done: Map<string, Res>, id: string): { sk: Sketch; f: Frame } {
    const s = done.get(id)?.out; if (!s?.sk || !s.frame) throw new CadError('L’esquisse de cette fonction est introuvable ou en erreur.'); return { sk: s.sk, f: s.frame };
  }

  /** Profil d'une extrusion ou d'une révolution, épaissi pour une fonction mince. */
  private solidSketch(F: { sketch: string; thin?: Thin | null; regions: any[] }, done: Map<string, Res>): { sk: Sketch; f: Frame; regions: any[] } {
    const { sk, f } = this.sketch(done, F.sketch); const t = F.thin; if (!t) return { sk, f, regions: F.regions }; if (!(t.t1 > 0) || (t.side === 'two' && !(t.t2 >= 0))) throw new CadError('L’épaisseur doit être supérieure à zéro.');
    const [a, b] = t.side === 'one' ? [t.t1, 0] : t.side === 'mid' ? [t.t1 / 2, t.t1 / 2] : [t.t1, t.t2]; const r = t.flip ? thicken(sk, b, a) : thicken(sk, a, b); if (typeof r === 'string') throw new CadError(`Fonction mince impossible : ${r[0].toLowerCase()}${r.slice(1)}`); return { sk: r, f, regions: [] };
  }

  // ---- construction

  /** Arête portée par une ellipse ou une spline, du sommet a vers b (ou bouclée). */
  private curveEdge(s: Seg, f: Frame, a: Shape | null, b: Shape | null): any {
    const oc = getOC(), G = s.k!.g!, u0 = s.u0!, u1 = s.u1!, fwd = u1 > u0;
    if (G.k === 'ell') {
      const big = G.A >= G.B, x: V2 = big ? G.x : [-G.x[1], G.x[0]], X = vsub(toWorld(f, ...x), f.o); const el = k(new oc.gp_Elips(ax2(toWorld(f, ...G.c), fwd ? f.z : mul(f.z, -1), X), Math.max(G.A, G.B), Math.min(G.A, G.B)));
      return k(a && b ? new oc.BRepBuilderAPI_MakeEdge(el, a, b) : new oc.BRepBuilderAPI_MakeEdge(el));
    }
    let S = a && b ? splSub(G.s, Math.min(u0, u1), Math.max(u0, u1)) : G.s; if (!fwd) S = splReverse(S); const q = splPoles(S), n = q.poles.length; const P = k(new oc.NCollection_Array1_gp_Pnt(1, n)), K = k(new oc.NCollection_Array1_double(1, q.knots.length)), M = k(new oc.NCollection_Array1_int(1, q.knots.length));
    q.poles.forEach((p, i) => P.SetValue(i + 1, pnt(toWorld(f, ...p)))); q.knots.forEach((v, i) => { K.SetValue(i + 1, v); M.SetValue(i + 1, q.mults[i]); }); const c = k(new oc.Geom_BSplineCurve(P, K, M, 3, false)); return k(a && b ? new oc.BRepBuilderAPI_MakeEdge(c, a, b, 0, 1) : new oc.BRepBuilderAPI_MakeEdge(c));
  }
  /** Fil OCC à partir d'un contour ; mémorise l'entité d'origine de chaque arête. */
  private wire(l: Loop, f: Frame, src: { e: Shape; ent: string }[], closed = true): Shape {
    const oc = getOC(); const w = k(new oc.BRepBuilderAPI_MakeWire()); const P = (p: V2) => pnt(toWorld(f, p[0], p[1]));
    const verts = l.map(s => k(new oc.BRepBuilderAPI_MakeVertex(P(s.p))).Vertex()); if (!closed) verts.push(k(new oc.BRepBuilderAPI_MakeVertex(P(l[l.length - 1].q))).Vertex());
    verts.forEach(k);
    l.forEach((s, i) => {
      const a = verts[i], b = closed ? verts[(i + 1) % l.length] : verts[i + 1]; let me: any;
      if (s.t === 'line') me = k(new oc.BRepBuilderAPI_MakeEdge(a, b)); else if (s.t === 'cv') me = l.length === 1 && closed ? this.curveEdge(s, f, null, null) : this.curveEdge(s, f, a, b);
      else {
        const c = k(new oc.gp_Circ(ax2(toWorld(f, s.c![0], s.c![1]), s.ccw ? f.z : mul(f.z, -1), f.x), s.r!));
        me = l.length === 1 && closed ? k(new oc.BRepBuilderAPI_MakeEdge(c)) : k(new oc.BRepBuilderAPI_MakeEdge(c, a, b));
      }
      if (!me.IsDone()) throw new CadError('Un élément de l’esquisse est dégénéré (longueur nulle ?).');
      w.Add(k(me.Edge())); src.push({ e: k(w.Edge()), ent: s.ent });
    });
    if (!w.IsDone()) throw new CadError('Le contour de l’esquisse n’a pas pu être fermé.');
    return k(w.Wire());
  }
  private faces(sk: Sketch, f: Frame, regions: { k: string; p: V2 }[]): { face: Shape; outer: Shape; holes: Shape[]; src: { e: Shape; ent: string }[] }[] {
    const oc = getOC(); const p = profiles(sk, regions);
    if (!p.faces.length) throw new CadError(p.open.length ? 'Le contour de l’esquisse est ouvert : fermez-le, ou cochez « Fonction mince ».' : 'L’esquisse ne contient pas de contour fermé.');
    return p.faces.map(q => {
      const src: { e: Shape; ent: string }[] = []; const outer = this.wire(q.outer, f, src), holes = q.holes.map(h => this.wire(h, f, src));
      const mf = k(new oc.BRepBuilderAPI_MakeFace(plnOf(f), outer, true)); for (const h of holes) mf.Add(h);
      if (!mf.IsDone()) throw new CadError('Impossible de créer la face du profil.');
      return { face: k(mf.Face()), outer, holes, src };
    });
  }
  /** Nomme les faces d'un volume balayé (prisme, révolution). */
  private sweepNames(id: string, mk: any, src: { e: Shape; ent: string }[], solid: Shape): Body {
    const names = new ShapeMap<string>();
    for (const s of src) for (const g of unlist(mk.Generated(s.e))) names.set(g, `${id}:s${s.ent}`);
    const first = k(mk.FirstShape()), last = k(mk.LastShape());
    if (!first.IsNull()) for (const x of sub(first, 'FACE')) if (!names.has(x)) names.set(x, `${id}:start`);
    if (!last.IsNull()) for (const x of sub(last, 'FACE')) if (!names.has(x)) names.set(x, `${id}:end`);
    const solids = sub(solid, 'SOLID'); return fillNames({ solids, names }, id);
  }
  private join(parts: Body[]): Body { const names = new ShapeMap<string>(); for (const p of parts) for (const [s, n] of p.names.items) names.set(s, n); return { solids: parts.flatMap(p => p.solids), names }; }

  /** Étendue du corps le long d'une direction, depuis un point. */
  private extent(body: Body, o: V3, d: V3): [number, number] {
    const b = bbox(body.solids); if (!b) return [0, 0]; let a = Infinity, c = -Infinity;
    for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) { const v = dot(vsub([x, y, z], o), d); a = Math.min(a, v); c = Math.max(c, v); }
    return [a, c];
  }

  private extrudeTool(F: FExtrude, prev: Res, done: Map<string, Res>): Body {
    const oc = getOC(); const { sk, f, regions } = this.solidSketch(F, done); const fs = this.faces(sk, f, regions);
    const s = (F.op === 'cut' ? -1 : 1) * (F.reverse ? -1 : 1); const d = mul(f.z, s);
    const [lo, hi] = this.extent(prev.body, f.o, d); const m = Math.max(1, (hi - lo) * 0.02);
    let from = 0, to = F.depth;
    if (F.end === 'mid') { from = -F.depth / 2; to = F.depth / 2; }
    else if (F.end === 'through' || F.end === 'both') {
      if (!prev.body.solids.length) throw new CadError('« À travers tout » nécessite un corps existant.');
      to = hi + m; if (F.end === 'both') from = lo - m;
      if (to <= 1e-6) throw new CadError('Aucune matière dans cette direction : inversez la direction.');
    } else if (F.end === 'upto') {
      if (!F.upto) throw new CadError('Sélectionnez la face « Jusqu’à la surface ».'); const t = this.face(prev, F.upto).m;
      if (!t.nrm || Math.abs(Math.abs(dot(t.nrm, d)) - 1) > 1e-6) throw new CadError('« Jusqu’à la surface » accepte ici une face plane parallèle à l’esquisse.');
      to = dot(vsub(t.p, f.o), d); if (Math.abs(to) < 1e-6) throw new CadError('La surface choisie est confondue avec l’esquisse.');
    }
    if (F.dir2 && (F.end === 'blind' || F.end === 'through' || F.end === 'upto')) from = -Math.abs(F.depth2);
    if (Math.abs(to - from) < 1e-6) throw new CadError('La profondeur doit être supérieure à zéro.');
    return this.join(fs.map(q => {
      const base = Math.abs(from) > 1e-9 ? translation(mul(d, from)) : null; let face = q.face, src = q.src;
      if (base) { const t = k(new oc.BRepBuilderAPI_Transform(q.face, base, true, false)); face = k(t.Shape()); src = q.src.map(x => ({ ent: x.ent, e: k(t.ModifiedShape(x.e)) })); }
      const mk = k(new oc.BRepPrimAPI_MakePrism(face, vec(mul(d, to - from)), false, true)); mk.Build(range());
      let b = this.sweepNames(F.id, mk, src, k(mk.Shape()));
      if (F.draft > 1e-6) {
        const neutral = plnOf({ ...f, z: d, y: cross(d, f.x) });
        const dr = k(new oc.BRepOffsetAPI_DraftAngle(b.solids[0]));
        for (const [x, n] of b.names.items) if (n.startsWith(`${F.id}:s`) && n !== `${F.id}:start`) dr.Add(k(oc.TopoDS.Face(x)), dir(d), (F.draftOut ? -1 : 1) * F.draft * RAD, neutral, true);
        dr.Build(range()); if (!dr.IsDone()) throw new CadError('La dépouille est impossible avec cet angle.');
        const r = k(dr.Shape()); const names = new ShapeMap<string>(); for (const [x, n] of b.names.items) names.set(k(dr.ModifiedShape(x)), n); b = fillNames({ solids: sub(r, 'SOLID'), names }, F.id);
      }
      for (const x of b.solids) if (volume(x) < 0) x.Reverse();
      return b;
    }));
  }

  private revolveTool(F: FRevolve, prev: Res, done: Map<string, Res>): Body {
    const oc = getOC(); const { sk, f, regions } = this.solidSketch(F, done); const a = this.axis(prev, done, F.axis);
    if (Math.abs(dot(a.d, f.z)) > 1e-6 || Math.abs(toLocal(f, a.o)[2]) > 1e-6) throw new CadError('L’axe doit être dans le plan de l’esquisse.');
    if (!(F.angle > 0 && F.angle <= 360)) throw new CadError('L’angle doit être compris entre 0 et 360°.');
    const full = F.angle > 359.999, d = F.reverse ? mul(a.d, -1) : a.d;
    // le profil ne doit pas traverser l'axe
    const o2 = toLocal(f, a.o), dx = dot(a.d, f.x), dy = dot(a.d, f.y); let mn = 0, mx = 0;
    for (const q of profiles(sk, regions).faces) for (const p of loopPoints(q.outer, 0.1)) { const v = (p[0] - o2[0]) * dy - (p[1] - o2[1]) * dx; mn = Math.min(mn, v); mx = Math.max(mx, v); }
    if (mn < -1e-5 && mx > 1e-5) throw new CadError('Le profil coupe l’axe de révolution : gardez-le d’un seul côté.');
    return this.join(this.faces(sk, f, regions).map(q => {
      const mk = full ? k(new oc.BRepPrimAPI_MakeRevol(q.face, ax1(a.o, d), false)) : k(new oc.BRepPrimAPI_MakeRevol(q.face, ax1(a.o, d), F.angle * RAD, false)); mk.Build(range());
      let b = this.sweepNames(F.id, mk, q.src, k(mk.Shape()));
      if (F.mid && !full) b = transform(b, rotation(a.o, d, -F.angle * RAD / 2), '');
      for (const x of b.solids) if (volume(x) < 0) x.Reverse();
      return b;
    }));
  }

  /** Fil de trajectoire : entités non-construction mises bout à bout. */
  private path(sk: Sketch, f: Frame): { w: Shape; src: { e: Shape; ent: string }[]; corners: boolean; start: V3; tan: V3 } {
    const segs: Loop = [];
    const rest = sk.ents.filter(e => !e.c && e.t !== 'point').flatMap(e => { const c = curveOf(sk, e); return c ? [segOf(c, 0, 1)] : []; });
    if (!rest.length) throw new CadError('La trajectoire est vide.');
    const near = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-4;
    const ends = rest.flatMap(s => [s.p, s.q]); let i0 = rest.findIndex(s => ends.filter(e => near(e, s.p)).length === 1), flip = false;
    if (i0 < 0) { i0 = rest.findIndex(s => ends.filter(e => near(e, s.q)).length === 1); flip = i0 >= 0; if (i0 < 0) i0 = 0; }
    let cur = rest.splice(i0, 1)[0]; if (flip) cur = rev(cur); segs.push(cur);
    while (rest.length) { const i = rest.findIndex(s => near(s.p, cur.q) || near(s.q, cur.q)); if (i < 0) throw new CadError('La trajectoire doit être une seule ligne continue.'); const n = rest.splice(i, 1)[0]; cur = near(n.p, cur.q) ? n : rev(n); segs.push(cur); }
    const tg = (s: Loop[0], end: boolean): V2 => { if (s.t === 'cv') { const d = der(s.k!, end ? s.u1! : s.u0!), l = Math.hypot(...d) * (s.u1! > s.u0! ? 1 : -1) || 1; return [d[0] / l, d[1] / l]; } if (s.t === 'line') { const l = Math.hypot(s.q[0] - s.p[0], s.q[1] - s.p[1]); return [(s.q[0] - s.p[0]) / l, (s.q[1] - s.p[1]) / l]; } const a = end ? s.a1! : s.a0!, g = s.ccw ? 1 : -1; return [-Math.sin(a) * g, Math.cos(a) * g]; };
    let corners = false; for (let i = 1; i < segs.length; i++) { const a = tg(segs[i - 1], true), b = tg(segs[i], false); if (a[0] * b[0] + a[1] * b[1] < 0.9999) corners = true; }
    const closed = near(segs[0].p, segs[segs.length - 1].q); const src: { e: Shape; ent: string }[] = []; const t0 = tg(segs[0], false);
    return { w: this.wire(segs, f, src, closed), src, corners, start: toWorld(f, ...segs[0].p), tan: vsub(toWorld(f, ...t0), f.o) };
  }

  private sweepTool(F: FSweep, done: Map<string, Res>): Body {
    const oc = getOC(); if (!F.path) throw new CadError('Sélectionnez l’esquisse de la trajectoire.'); const hx = this.feats0.find((x): x is FHelix => x.id === F.path && x.type === 'helix'); const pa = hx ? null : this.sketch(done, F.path); const up = hx ? this.helix(hx, done) : null;
    const path = up ?? this.path(pa!.sk, pa!.f);
    let fs: ReturnType<Engine['faces']>, sk: Sketch, f: Frame; if (F.round) { // profil circulaire, posé au départ de la trajectoire
      if (!((F.dia ?? 0) > 0)) throw new CadError('Le diamètre doit être supérieur à zéro.'); const z = unit(path.tan), x = frameFromNormal(path.start, z); f = { ...x, o: path.start }; sk = { pts: { O: { x: 0, y: 0 } }, ents: [{ id: 'wall', t: 'circle', o: 'O', r: F.dia! / 2 }], cons: [], n: 0 }; fs = this.faces(sk, f, []);
    } else { ({ sk, f } = this.sketch(done, F.sketch)); fs = this.faces(sk, f, F.regions); }
    if (Math.abs(dot(path.tan, f.z)) < 0.05) throw new CadError('Le profil doit être (à peu près) perpendiculaire au départ de la trajectoire.');
    const shell = (w: Shape, src: { e: Shape; ent: string }[]): Body => {
      const mk = k(new oc.BRepOffsetAPI_MakePipeShell(path.w)); if (up) mk.SetMode(dir(up.axis)); else mk.SetMode(false); if (path.corners) mk.SetTransitionMode('BRepBuilderAPI_RightCorner');
      mk.Add(w, false, false); if (!mk.IsReady()) throw new CadError('Balayage impossible avec ce profil.'); mk.Build(range()); if (!mk.IsDone() || !mk.MakeSolid()) throw new CadError('Le balayage a échoué : vérifiez les rayons de la trajectoire.');
      const r = k(mk.Shape()); const names = new ShapeMap<string>(); for (const s of src) unlist(mk.Generated(s.e)).forEach(g => { for (const x of g.ShapeType() === 'TopAbs_FACE' ? [g] : sub(g, 'FACE')) names.set(x, `${F.id}:s${s.ent}`); });
      const solids = sub(r, 'SOLID'); for (const x of solids) if (volume(x) < 0) x.Reverse(); return fillNames({ solids, names }, F.id);
    };
    return this.join(fs.map(q => { let b = shell(q.outer, q.src); for (const h of q.holes) b = cut(b, shell(h, q.src)).body; return b; }));
  }

  /** Hélice posée sur le cercle d'une esquisse, tracée sur son cylindre (ou son cône). */
  private helix(F: FHelix, done: Map<string, Res>, pts = false): { w: Shape; src: { e: Shape; ent: string }[]; corners: boolean; start: V3; tan: V3; axis: V3; pts: V3[] } {
    const oc = getOC(), { sk, f } = this.sketch(done, F.sketch), c = sk.ents.find(e => e.t === 'circle' && !e.c) ?? sk.ents.find(e => e.t === 'circle'); if (c?.t !== 'circle') throw new CadError('L’esquisse de l’hélice doit contenir un cercle.');
    const { pitch, turns, height } = helixDims(F); if (!(pitch > 0) || !(turns > 0) || !isFinite(height)) throw new CadError('Le pas, les tours et la hauteur doivent être positifs.'); if (turns > 200) throw new CadError('Trop de tours (200 au maximum).');
    const z = F.reverse ? mul(f.z, -1) : f.z, o = toWorld(f, sk.pts[c.o].x, sk.pts[c.o].y), a0 = F.start * RAD, x = add(mul(f.x, Math.cos(a0)), mul(f.y, Math.sin(a0))), y = cross(z, x), sg = F.cw === F.reverse ? 1 : -1, al = (F.taperOut ? 1 : -1) * F.taper * RAD, k1 = Math.tan(al); if (c.r + height * k1 < 1e-3) throw new CadError('Le cône se referme avant la fin : réduisez son angle ou la hauteur.');
    const at = (t: number): V3 => { const h = height * t, r = c.r + h * k1, w = sg * 2 * Math.PI * turns * t; return add(add(o, mul(z, h)), add(mul(x, r * Math.cos(w)), mul(y, r * Math.sin(w)))); }; const n = Math.min(4000, Math.ceil(turns * 48)); const P = pts ? Array.from({ length: n + 1 }, (_, i) => at(i / n)) : [];
    const tan = add(add(mul(z, height), mul(x, height * k1)), mul(y, c.r * sg * 2 * Math.PI * turns)); if (pts) return { w: null, src: [], corners: false, start: at(0), tan: unit(tan), axis: z, pts: P };
    const a3 = k(new oc.gp_Ax3(pnt(o), dir(z), dir(x))), S = k(Math.abs(al) < 1e-9 ? new oc.Geom_CylindricalSurface(a3, c.r) : new oc.Geom_ConicalSurface(a3, al, c.r)); const mw = k(new oc.BRepBuilderAPI_MakeWire()), src: { e: Shape; ent: string }[] = []; const V = height / Math.cos(al), U = sg * 2 * Math.PI * turns, L = Math.hypot(U, V), ln = k(new oc.Geom2d_Line(k(new oc.gp_Pnt2d(0, 0)), k(new oc.gp_Dir2d(U, V))));
    const me = k(new oc.BRepBuilderAPI_MakeEdge(ln, S, 0, L)); if (!me.IsDone()) throw new CadError('L’hélice n’a pas pu être créée.'); mw.Add(k(me.Edge())); const w = k(mw.Wire()); oc.BRepLib.BuildCurves3d(w); return { w, src, corners: false, start: at(0), tan: unit(tan), axis: z, pts: P };
  }

  private loftTool(F: FLoft, done: Map<string, Res>): Body {
    const oc = getOC(); if (F.sketches.length < 2) throw new CadError('Sélectionnez au moins deux esquisses de profil.');
    const mk = k(new oc.BRepOffsetAPI_ThruSections(true, F.ruled, 1e-6)); mk.CheckCompatibility(true); const src: { e: Shape; ent: string }[] = [];
    for (const id of F.sketches) { const { sk, f } = this.sketch(done, id); const q = this.faces(sk, f, []); if (q.length !== 1) throw new CadError('Chaque profil de lissage doit contenir un seul contour fermé.'); if (!src.length) src.push(...q[0].src); mk.AddWire(k(oc.TopoDS.Wire(q[0].outer))); }
    mk.Build(range()); if (!mk.IsDone()) throw new CadError('Le lissage a échoué.');
    const r = k(mk.Shape()); const names = new ShapeMap<string>();
    for (const s of src) { try { unlist(mk.Generated(s.e)).forEach(g => { if (g.ShapeType() === 'TopAbs_FACE') names.set(g, `${F.id}:s${s.ent}`); }); } catch { /* noms par défaut */ } }
    for (const [sh, n] of [[mk.FirstShape(), 'start'], [mk.LastShape(), 'end']] as const) { k(sh); if (!sh.IsNull()) for (const x of sub(sh, 'FACE')) names.set(x, `${F.id}:${n}`); }
    const solids = sub(r, 'SOLID'); for (const x of solids) if (volume(x) < 0) x.Reverse(); return fillNames({ solids, names }, F.id);
  }

  private holeTool(F: FHole, prev: Res, done: Map<string, Res>): Body {
    const oc = getOC(); const { sk, f } = this.sketch(done, F.sketch); if (!prev.body.solids.length) throw new CadError('Un perçage nécessite un corps existant.');
    let at: { id: string; p: V2 }[] = sk.ents.filter(e => e.t === 'point' && !e.c && !e.ext).map(e => ({ id: e.id, p: [sk.pts[(e as any).p].x, sk.pts[(e as any).p].y] as V2 }));
    if (!at.length) at = sk.ents.filter(e => e.t === 'circle' && !e.c).map(e => ({ id: e.id, p: [sk.pts[(e as any).o].x, sk.pts[(e as any).o].y] as V2 }));
    if (!at.length) throw new CadError('L’esquisse de position doit contenir au moins un point.');
    const d = mul(f.z, F.reverse ? 1 : -1); const [, hi] = this.extent(prev.body, f.o, d); const thru = F.end === 'through'; const L = thru ? Math.max(hi, 0) + 1 : F.depth; const r = F.dia / 2;
    if (!(r > 0) || !(L > 0)) throw new CadError('Diamètre et profondeur doivent être positifs.');
    // profil (r, z) du trou, z vers l'intérieur
    const pr: [V2, string][] = [[[0, 0], 'top']];
    if (F.kind === 'cbore') { if (F.cbDia <= F.dia) throw new CadError('Le lamage doit être plus large que le perçage.'); if (F.cbDepth >= L) throw new CadError('Le lamage est plus profond que le trou.'); pr.push([[F.cbDia / 2, 0], 'cbw'], [[F.cbDia / 2, F.cbDepth], 'cbf'], [[r, F.cbDepth], 'wall']); }
    else if (F.kind === 'csink') { const h = (F.csDia / 2 - r) / Math.tan(F.csAngle * RAD / 2); if (!(h > 0)) throw new CadError('La fraisure doit être plus large que le perçage.'); if (h >= L) throw new CadError('La fraisure est plus profonde que le trou.'); pr.push([[F.csDia / 2, 0], 'cs'], [[r, h], 'wall']); }
    else pr.push([[r, 0], 'wall']);
    pr.push([[r, L], thru ? 'end' : 'tip']); pr.push([[0, thru ? L : L + r / Math.tan(59 * RAD)], 'axis']);
    const x: V3 = f.x;
    return this.join(at.map(c => {
      const o = toWorld(f, c.p[0], c.p[1]); const W = (p: V2) => pnt(add(add(o, mul(x, p[0])), mul(d, p[1])));
      const w = k(new oc.BRepBuilderAPI_MakeWire()); const src: { e: Shape; ent: string }[] = [];
      pr.forEach(([p, n], i) => { const q = pr[(i + 1) % pr.length][0]; w.Add(k(k(new oc.BRepBuilderAPI_MakeEdge(W(p), W(q))).Edge())); src.push({ e: k(w.Edge()), ent: `${c.id}.${n}` }); });
      const face = k(k(new oc.BRepBuilderAPI_MakeFace(k(w.Wire()), true)).Face()); const mk = k(new oc.BRepPrimAPI_MakeRevol(face, ax1(o, d), false)); mk.Build(range());
      const names = new ShapeMap<string>(); for (const s of src) for (const g of unlist(mk.Generated(s.e))) names.set(g, `${F.id}:h${s.ent}`);
      const solids = sub(k(mk.Shape()), 'SOLID'); for (const s of solids) if (volume(s) < 0) s.Reverse(); return fillNames({ solids, names }, F.id);
    }));
  }

  /** Étendue et extrémités libres de chaque cylindre à fileter. */
  private threadSites(F: FThread, prev: Res): { o: V3; ax: V3; r: number; inner: boolean; ends: { t: number; free: boolean; re?: number; dz?: number }[] }[] {
    const T = this.topo(prev), seen = new Set<number>(); const out: ReturnType<Engine['threadSites']> = [];
    for (const ref of F.faces) {
      const i = this.findFace(prev, ref); if (i < 0) throw new CadError('Une face à fileter n’existe plus.'); if (seen.has(i)) continue; const m = T.faces[i].m; if (m.t !== 'cyl') throw new CadError('Le filetage se pose sur une face cylindrique : tige ou trou.');
      const at = (p: V3) => dot(vsub(p, m.o!), m.ax!); const off = (p: V3) => { const d = vsub(p, m.o!), t = dot(d, m.ax!); return Math.hypot(...vsub(d, mul(m.ax!, t))); };
      const span = (fi: number): [number, number] => { let a = Infinity, b = -Infinity; for (const e of T.edges) if (e.faces.includes(fi)) for (const p of [e.m.p0, e.m.p1, e.m.m]) { a = Math.min(a, at(p)); b = Math.max(b, at(p)); } return [a, b]; };
      // un cylindre importé est souvent coupé en deux moitiés
      const same = T.faces.map((_, j) => j).filter(j => { const q = T.faces[j].m; return q.t === 'cyl' && q.solid === m.solid && q.inner === m.inner && Math.abs(q.r! - m.r!) < 1e-5 && Math.abs(Math.abs(dot(q.ax!, m.ax!)) - 1) < 1e-9 && off(q.o!) < 1e-5; }); const [a0, b0] = span(i); const group = same.filter(j => { const [a, b] = span(j); return a < b0 - 1e-6 && b > a0 + 1e-6; }); group.forEach(j => seen.add(j));
      const sp = group.map(span), lo = Math.min(...sp.map(x => x[0])), hi = Math.max(...sp.map(x => x[1])); if (!(hi - lo > 1e-6) || group.reduce((t, j) => t + T.faces[j].m.area, 0) < 0.6 * 2 * Math.PI * m.r! * (hi - lo)) throw new CadError('Le filetage demande un cylindre complet, pas un arrondi.');
      const sg = m.inner ? -1 : 1; const end = (t: number, dir: 1 | -1) => {
        const near = (faces: number[], t: number, r: number) => { for (const e of T.edges) { const j = e.faces.findIndex(x => faces.includes(x)); if (j < 0 || e.m.t !== 'circle' || Math.abs(at(e.m.c!) - t) > 1e-5 || Math.abs(e.m.r! - r) > 1e-4 || off(e.m.c!) > 1e-4) continue; const n = e.faces[1 - j]; if (n >= 0 && !faces.includes(n)) return n; } return -1; };
        const flat = (fi: number) => T.faces[fi].m.t === 'plane' && dot(T.faces[fi].m.nrm!, m.ax!) * dir > 0.99; const n = near(group, t, m.r!); if (n < 0) return { t, free: false }; if (T.faces[n].m.t === 'plane') return { t, free: flat(n) };
        // chanfrein ou congé déjà présent : le filetage le traverse
        const [a, b] = span(n), far = dir > 0 ? b : a, dz = (far - t) * dir; let re = -1; for (const e of T.edges) if (e.faces.includes(n) && e.m.t === 'circle' && Math.abs(at(e.m.c!) - far) < 1e-5) re = e.m.r!; if (re < 0.2 || dz < 1e-6 || (re - m.r!) * sg > -1e-6) return { t, free: false }; const q = near([n], far, re); return q >= 0 && flat(q) ? { t: far, free: true, re, dz } : { t, free: false };
      };
      out.push({ o: m.o!, ax: m.ax!, r: m.r!, inner: !!m.inner, ends: [end(lo, -1), end(hi, 1)] });
    }
    return out;
  }
  /** `marks` fourni : représentation simplifiée pour la mise en plan (tige ou trou lisse, chanfreins). */
  private threadBody(F: FThread, prev: Res, out: FeatResult, marks?: ThreadMark[]): Body {
    if (!F.faces.length) throw new CadError('Sélectionnez la ou les faces cylindriques à fileter.'); if (!(F.dia > 0) || !(F.pitch > 0) || F.pitch > F.dia / 2) throw new CadError('Le pas doit être positif et plus petit que la moitié du diamètre.');
    const nom = fmt(F.dia); return this.join(this.threadSites(F, prev).map((s, i) => {
      const [a, b] = s.ends; let rev = !a.free && b.free; if (F.flip) rev = !rev; const e = rev ? b : a, x = rev ? a : b; const z = mul(s.ax, rev ? -1 : 1), full = Math.abs(b.t - a.t); const len = F.end === 'full' ? full : Math.min(F.length, full); if (!(len > 0)) throw new CadError('La longueur filetée doit être supérieure à zéro.'); const whole = len > full - 1e-6;
      const g: ThreadGeom = { f: { ...frameFromNormal(s.o, z), o: add(s.o, mul(s.ax, e.t)) }, inner: s.inner, left: F.left, r: F.dia / 2, p: F.pitch, gap: Math.max(F.gap, 0.02) / 2, len: whole ? full : len, body: s.r }; const q = threadProfile(g), big = fmt(s.r * 2);
      if (s.inner && s.r >= q.root - 0.02) throw new CadError(`Le trou Ø${big} est trop grand pour un taraudage M${nom}.`); if (!s.inner && s.r <= q.root + 0.02) throw new CadError(`Le cylindre Ø${big} est trop petit pour un filetage M${nom}.`);
      if (!s.inner && s.r > F.dia / 2 + F.pitch) throw new CadError(`Le cylindre Ø${big} est trop gros pour un filetage M${nom} : il serait réduit à Ø${nom}.`); if (s.inner && s.r < F.dia / 2 - 2.5 * F.pitch) throw new CadError(`Le trou Ø${big} est trop petit pour un taraudage M${nom}.`);
      if (q.root <= 0.1 || (!s.inner && q.root < q.crest * 0.35)) throw new CadError('Le pas est trop grand pour ce diamètre.'); if (q.cut > 0.3) out.warning = s.inner ? `Le trou Ø${big} est un peu grand pour M${nom} : filets peu profonds.` : `Le cylindre Ø${big} est un peu petit pour M${nom} : filets peu profonds.`;
      const cone = (n: typeof e) => { if (!n.free || (!F.chamfer && n.re === undefined)) return undefined; let c = s.inner ? q.root + 0.12 * F.pitch : q.root - 0.12 * F.pitch; if (n.re !== undefined) c = s.inner ? Math.max(c, n.re + 0.02, s.r + n.dz! + 0.02) : Math.min(c, n.re - 0.02, s.r - n.dz! - 0.02); return s.inner ? c : Math.max(c, 0.05); };
      g.rc = cone(e); if (whole) g.rc2 = cone(x); const depth = Math.abs((g.rc ?? q.crest) - q.crest) + Math.abs((g.rc2 ?? q.crest) - q.crest); if (depth > g.len - F.pitch / 4 && g.rc2 !== undefined && x.re === undefined) g.rc2 = undefined;
      if (!marks) return threadTool(g, `${F.id}:${i}`);
      const maj = F.dia / 2, r = s.inner ? Math.max(s.r, maj - 0.54127 * F.pitch) : Math.min(s.r, maj), thin = s.inner ? maj : maj - 0.61343 * F.pitch; const L = g.len, R = s.inner ? 0 : s.r + 0.05, ch: ThreadMark['ch'] = [e.re === undefined ? g.rc : undefined, whole && x.re === undefined ? g.rc2 : undefined];
      marks.push({ o: g.f.o, z, len: L, whole, body: s.r, r, thin, inner: s.inner, free: [e.free, whole && x.free], ch: [g.rc, g.rc2], label: `M${nom}×${fmt(F.pitch)}${F.left ? ' à gauche' : ''}` });
      const poly = (pts: V2[]): Body => { const oc = getOC(); const W = ([a, b]: V2) => pnt(add(add(g.f.o, mul(g.f.x, a)), mul(z, b))); const w = k(new oc.BRepBuilderAPI_MakeWire()); pts.forEach((p, j) => w.Add(k(k(new oc.BRepBuilderAPI_MakeEdge(W(p), W(pts[(j + 1) % pts.length]))).Edge()))); const mk = k(new oc.BRepPrimAPI_MakeRevol(k(k(new oc.BRepBuilderAPI_MakeFace(k(w.Wire()), true)).Face()), ax1(g.f.o, z), false)); mk.Build(range()); const solids = sub(k(mk.Shape()), 'SOLID'); for (const y of solids) if (volume(y) < 0) y.Reverse(); return fillNames({ solids, names: new ShapeMap() }, `${F.id}:${i}`); };
      const parts: Body[] = []; if (Math.abs(r - s.r) > 1e-4) parts.push(poly([[r, e.free ? -0.05 : 0], [r, whole && x.free ? L + 0.05 : L], [R, whole && x.free ? L + 0.05 : L], [R, e.free ? -0.05 : 0]]));
      const c45 = s.inner ? 1 : -1; for (const j of [0, 1] as const) { const c = ch[j]; if (c === undefined || (c - r) * c45 < 1e-4) continue; const t = (v: number) => j ? L - v : v, h = (c - r) * c45; parts.push(poly(s.inner ? [[c + 0.05, t(-0.05)], [0, t(-0.05)], [0, t(h)], [r, t(h)]] : [[c - 0.05, t(-0.05)], [R, t(-0.05)], [R, t(h + R - r)]])); }
      return this.join(parts);
    }));
  }

  /** Fil fermé d'un contour de lettre (droites et courbes de Bézier exactes). */
  private glyphWire(c: Contour, f: Frame): { w: Shape; e: Shape[] } {
    const oc = getOC(); const W = (p: V2) => pnt(toWorld(f, p[0], p[1])); const V = [c.p, ...c.s.slice(0, -1).map(s => s.p)].map(p => k(k(new oc.BRepBuilderAPI_MakeVertex(W(p))).Vertex())); let q = c.p; const mw = k(new oc.BRepBuilderAPI_MakeWire()); const e: Shape[] = [];
    c.s.forEach((s, i) => { const a = V[i], b = V[(i + 1) % V.length]; let me: any; if (s.t === 'L') me = new oc.BRepBuilderAPI_MakeEdge(a, b); else { const ps = s.t === 'Q' ? [q, s.a, s.p] : [q, s.a, s.b, s.p]; const A = k(new oc.NCollection_Array1_gp_Pnt(1, ps.length)); ps.forEach((p, j) => A.SetValue(j + 1, W(p))); me = new oc.BRepBuilderAPI_MakeEdge(k(new oc.Geom_BezierCurve(A)), a, b); } k(me); if (!me.IsDone()) throw new CadError('Une lettre est trop petite pour être créée.'); mw.Add(k(me.Edge())); e.push(k(mw.Edge())); q = s.p; });
    if (!mw.IsDone()) throw new CadError('Une lettre n’a pas pu être créée.'); return { w: k(mw.Wire()), e };
  }
  private textTool(F: FText, prev: Res, done: Map<string, Res>, out: FeatResult): Body {
    const oc = getOC(); const b = this.plane(prev, done, F.plane); const ca = Math.cos(F.angle * RAD), sa = Math.sin(F.angle * RAD); const f: Frame = { o: toWorld(b, F.x, F.y), x: add(mul(b.x, ca), mul(b.y, sa)), y: add(mul(b.y, ca), mul(b.x, -sa)), z: b.z }; out.frame = b;
    const font = fontOf(F.font); if (!font) throw new CadError('La police n’est pas chargée.'); if (!(F.size > 0) || !(F.depth > 0)) throw new CadError('La hauteur et la profondeur doivent être positives.'); if (!F.text.trim()) throw new CadError('Tapez le texte à créer.');
    const L = layoutText(font, F); if (!L.shapes.length) throw new CadError('Tapez le texte à créer.'); if (L.missing.length) out.warning = `Absent de cette police : ${L.missing.join(' ')}`; out.box = [L.min, L.max]; const v = vec(mul(f.z, F.op === 'cut' ? -F.depth : F.depth));
    return this.join(L.shapes.map(s => {
      const o = this.glyphWire(s.outer, f), hs = s.holes.map(h => this.glyphWire(h, f)); const area = (x: Shape) => { const g = k(new oc.GProp_GProps()); oc.BRepGProp.SurfaceProperties(x, g, false, false); return Math.abs(g.Mass()); };
      const pl = plnOf(f); const face = (w: Shape) => k(k(new oc.BRepBuilderAPI_MakeFace(pl, w, true)).Face()); let fc = face(o.w); const want = area(fc) - hs.reduce((t, h) => t + area(face(h.w)), 0); // les trous doivent tourner à l'inverse du contour
      if (hs.length) for (const rev of [true, false]) { const mf = k(new oc.BRepBuilderAPI_MakeFace(face(o.w))); for (const h of hs) mf.Add(k(oc.TopoDS.Wire(rev ? k(h.w.Reversed()) : h.w))); const x = k(mf.Face()); if (Math.abs(area(x) - want) < 1e-6 * Math.max(1, want)) { fc = x; break; } }
      const mk = k(new oc.BRepPrimAPI_MakePrism(fc, v, false, true)); mk.Build(range()); const r = this.sweepNames(F.id, mk, [o, ...hs].flatMap(w => w.e.map(e => ({ e, ent: `${s.glyph}` }))), k(mk.Shape())); for (const x of r.solids) if (volume(x) < 0) x.Reverse(); return r;
    }));
  }

  private apply(prev: Res, t: Tool, merge: boolean, out: FeatResult): Body {
    if (t.op === 'boss') return fuse(prev.body, t.body, merge);
    if (!prev.body.solids.length) throw new CadError('Il n’y a pas de matière à enlever.');
    const r = cut(prev.body, t.body); if (!r.body.solids.length) throw new CadError('Cette fonction supprimerait toute la pièce.');
    if (!r.changed) out.warning = 'Cette fonction n’enlève pas de matière : vérifiez la direction.';
    return r.body;
  }

  private blend(F: FFillet | FChamfer, prev: Res): Body {
    const oc = getOC(); const T = this.topo(prev); const idx = new Set<number>(); let lost = 0;
    for (const r of F.edges) { const i = this.findEdge(prev, r); if (i < 0) lost++; else idx.add(i); }
    for (const r of F.faces) { const fi = this.findFace(prev, r); if (fi < 0) { lost++; continue; } T.edges.forEach((e, i) => { if (e.faces.includes(fi) && !e.m.smooth) idx.add(i); }); }
    if (!idx.size) throw new CadError(lost ? 'Les arêtes sélectionnées n’existent plus.' : 'Sélectionnez des arêtes ou des faces.');
    const fil = F.type === 'fillet'; if (fil ? !(F.radius > 0) : !(F.dist > 0)) throw new CadError('La valeur doit être supérieure à zéro.');
    const parts: Body[] = [];
    prev.body.solids.forEach((s, si) => {
      const mine = [...idx].filter(i => T.edges[i].m.solid === si); const one: Body = { solids: [s], names: prev.body.names };
      if (!mine.length) { parts.push({ solids: [s], names: this.namesIn(s, prev.body) }); return; }
      const mk = k(fil ? new oc.BRepFilletAPI_MakeFillet(s, 'ChFi3d_Rational') : new oc.BRepFilletAPI_MakeChamfer(s));
      for (const i of mine) {
        const e = T.edges[i]; if (mk.Contour(e.s) > 0) continue;
        if (fil) mk.Add(F.radius, e.s);
        else if (F.mode === 'equal') mk.Add(F.dist, e.s);
        else { const fc = k(oc.TopoDS.Face(T.faces[e.faces[F.flip ? 1 : 0]].s)); if (F.mode === 'da') mk.AddDA(F.dist, F.angle * RAD, e.s, fc); else mk.Add(F.dist, F.dist2, e.s, fc); }
      }
      try { mk.Build(range()); } catch { /* traité ci-dessous */ }
      if (!mk.IsDone()) throw new CadError(fil ? 'Congé impossible : rayon trop grand pour cette géométrie.' : 'Chanfrein impossible : distance trop grande pour cette géométrie.');
      const r = k(mk.Shape());
      const names = carryNames(mk, [one], r, nm => { for (const i of T.edges.map((_, i) => i).filter(i => T.edges[i].m.solid === si)) { const e = T.edges[i]; for (const g of unlist(mk.Generated(e.s))) if (g.ShapeType() === 'TopAbs_FACE' && !nm.has(g)) nm.set(g, `${F.id}:(${[...e.m.f].sort().join('|')})`); } });
      const solids = sub(r, 'SOLID'); if (!solids.length || !(volume(solids[0]) > 0)) throw new CadError(fil ? 'Congé impossible avec ce rayon.' : 'Chanfrein impossible avec cette distance.');
      if (!k(new oc.BRepCheck_Analyzer(r, true, false, false)).IsValid()) throw new CadError(fil ? 'Congé impossible : la géométrie obtenue serait invalide. Réduisez le rayon.' : 'Chanfrein impossible : réduisez la distance.');
      parts.push(fillNames({ solids, names }, F.id));
    });
    const b = this.join(parts); if (lost) (b as any).lost = lost; return b;
  }
  private namesIn(s: Shape, b: Body) { const m = new ShapeMap<string>(); for (const f of sub(s, 'FACE')) { const n = b.names.get(f); if (n !== undefined) m.set(f, n); } return m; }

  private shellBody(F: FShell, prev: Res): Body {
    const oc = getOC(); const T = this.topo(prev); if (!F.faces.length) throw new CadError('Sélectionnez la ou les faces à ouvrir.'); if (!(F.thickness > 0)) throw new CadError('L’épaisseur doit être supérieure à zéro.');
    const open = F.faces.map(r => { const i = this.findFace(prev, r); if (i < 0) throw new CadError('Une face à ouvrir n’existe plus.'); return i; });
    const parts: Body[] = prev.body.solids.map((s, si) => {
      const mine = open.filter(i => T.faces[i].m.solid === si); const one: Body = { solids: [s], names: this.namesIn(s, prev.body) }; if (!mine.length) return one;
      for (const join of ['GeomAbs_Intersection', 'GeomAbs_Arc']) try {
        const mk = k(new oc.BRepOffsetAPI_MakeThickSolid()); mk.MakeThickSolidByJoin(s, list(mine.map(i => T.faces[i].s)), F.outward ? F.thickness : -F.thickness, 1e-3, 'BRepOffset_Skin', false, false, join, false); mk.Build(range());
        if (!mk.IsDone()) continue; const r = k(mk.Shape()); const solids = sub(r, 'SOLID'); if (!solids.length) continue; for (const x of solids) if (volume(x) < 0) x.Reverse();
        const v0 = volume(s), v1 = solids.reduce((t, x) => t + volume(x), 0); if (!(v1 > 0) || (!F.outward && v1 >= v0 * 0.99999)) continue; if (!k(new oc.BRepCheck_Analyzer(r, true, false, false)).IsValid()) continue;
        const names = carryNames(mk, [one], r, nm => { for (const [f, n] of one.names.items) for (const g of unlist(mk.Generated(f))) if (g.ShapeType() === 'TopAbs_FACE' && !nm.has(g)) nm.set(g, `${F.id}:i(${n})`); });
        return fillNames({ solids, names }, F.id);
      } catch (e) { if (e instanceof CadError) throw e; }
      throw new CadError('Coque impossible ici : réduisez l’épaisseur, ou placez la coque avant les congés et les perçages dans l’arbre.');
    });
    return this.join(parts);
  }

  /** Rang des corps désignés par des faces. */
  private solidsOf(prev: Res, refs: FaceRef[]): number[] { const T = this.topo(prev); return [...new Set(refs.map(r => { const i = this.findFace(prev, r); if (i < 0) throw new CadError('Un corps sélectionné n’existe plus.'); return T.faces[i].m.solid; }))]; }
  private one(b: Body, i: number): Body { return { solids: [b.solids[i]], names: this.namesIn(b.solids[i], b) }; }

  private draftBody(F: FDraft, prev: Res, done: Map<string, Res>): Body {
    const oc = getOC(), T = this.topo(prev), n = this.plane(prev, done, F.neutral); if (!F.faces.length) throw new CadError('Sélectionnez les faces à dépouiller.'); if (!(F.angle > 0 && F.angle < 80)) throw new CadError('L’angle doit être compris entre 0 et 80°.');
    const idx = F.faces.map(r => { const i = this.findFace(prev, r); if (i < 0) throw new CadError('Une face à dépouiller n’existe plus.'); return i; }), pull = F.reverse ? mul(n.z, -1) : n.z, z = dir(pull), neutral = plnOf({ ...n, z: pull, y: cross(pull, n.x) });
    return this.join(prev.body.solids.map((s, si) => {
      const mine = idx.filter(i => T.faces[i].m.solid === si), one = this.one(prev.body, si); if (!mine.length) return one; const mk = k(new oc.BRepOffsetAPI_DraftAngle(s)); for (const i of mine) { mk.Add(k(oc.TopoDS.Face(T.faces[i].s)), z, F.angle * RAD, neutral, true); if (!mk.AddDone()) throw new CadError('Une des faces ne peut pas être dépouillée : choisissez des faces planes ou cylindriques qui montent depuis le plan neutre.'); }
      try { mk.Build(range()); } catch { /* traité ci-dessous */ } if (!mk.IsDone()) throw new CadError('La dépouille est impossible avec cet angle.'); const r = k(mk.Shape()), solids = sub(r, 'SOLID'); if (!solids.length || !k(new oc.BRepCheck_Analyzer(r, true, false, false)).IsValid()) throw new CadError('La dépouille donnerait une géométrie invalide : réduisez l’angle.');
      const names = new ShapeMap<string>(); for (const [x, m] of one.names.items) { const y = k(mk.ModifiedShape(x)); if (!names.has(y)) names.set(y, m); } return fillNames({ solids, names }, F.id);
    }));
  }
  private scaleBody(F: FScale, prev: Res): Body {
    if (!prev.body.solids.length) throw new CadError('Aucun corps à mettre à l’échelle.'); if (!(F.factor > 0)) throw new CadError('Le facteur doit être positif.'); const oc = getOC(); let c: V3 = [0, 0, 0]; if (F.about === 'centroid') { const g = k(new oc.GProp_GProps()); oc.BRepGProp.VolumeProperties(compound(prev.body.solids), g, false, false, false); c = readP(g.CentreOfMass()); } return transform(prev.body, scaling(c, F.factor), '');
  }
  private combineBody(F: FCombine, prev: Res): Body {
    const B = prev.body, pick = this.solidsOf(prev, F.bodiesRef), main = F.mode === 'sub' ? this.solidsOf(prev, F.main ? [F.main] : [])[0] : pick[0]; const tools = pick.filter(i => i !== main); if (F.mode === 'sub' && main === undefined) throw new CadError('Sélectionnez le corps principal.'); if (!tools.length) throw new CadError(B.solids.length < 2 ? 'La pièce n’a qu’un seul corps : décochez « Fusionner le résultat » pour en créer plusieurs.' : F.mode === 'sub' ? 'Sélectionnez les corps à soustraire.' : 'Sélectionnez au moins deux corps.');
    let cur = this.one(B, main); if (F.mode === 'sub') { const r = cut(cur, this.join(tools.map(i => this.one(B, i)))); if (!r.changed) throw new CadError('Ces corps ne se touchent pas.'); if (!r.body.solids.length) throw new CadError('Il ne resterait rien du corps principal.'); cur = r.body; }
    else for (const i of tools) { const t = this.one(B, i); if (F.mode === 'add') { const r = fuse(cur, t); if (r.solids.length > cur.solids.length) throw new CadError('Ces corps ne se touchent pas.'); cur = r; } else { cur = common(cur, t); if (!cur.solids.length) throw new CadError('Ces corps n’ont pas de volume commun.'); } }
    return this.join([...B.solids.map((_, i) => i).filter(i => i !== main && !tools.includes(i)).map(i => this.one(B, i)), cur]);
  }
  private moveBody(F: FMove, prev: Res, done: Map<string, Res>): Body {
    const B = prev.body; if (!B.solids.length) throw new CadError('Aucun corps à déplacer.'); const pick = F.bodiesRef.length ? this.solidsOf(prev, F.bodiesRef) : B.solids.map((_, i) => i), v: V3 = [F.dx, F.dy, F.dz]; const turn = Math.abs(F.angle) > 1e-9; if (turn && !F.axis) throw new CadError('Sélectionnez l’axe de rotation.');
    if (Math.hypot(...v) < 1e-9 && !turn) { if (F.copy) throw new CadError('Indiquez un déplacement : la copie serait confondue avec l’original.'); return B; } const move = (b: Body, p: string) => { if (turn) { const a = this.axis(prev, done, F.axis); b = transform(b, rotation(a.o, a.d, F.angle * RAD), ''); } return transform(b, translation(v), p); };
    const rest = B.solids.map((_, i) => i).filter(i => F.copy || !pick.includes(i)).map(i => this.one(B, i)); return this.join([...rest, ...pick.map(i => move(this.one(B, i), F.copy ? `${F.id}.1/` : ''))]);
  }
  private splitBody(F: FSplit, prev: Res, done: Map<string, Res>): Body {
    const oc = getOC(), f = this.plane(prev, done, F.plane), B = prev.body, bb = bbox(B.solids); if (!bb) throw new CadError('Aucun corps à fractionner.'); const c = toLocal(f, mul(add(bb.min, bb.max), 0.5)), R = dist(bb.min, bb.max) + Math.abs(c[2]) + 1;
    const half = (s: 1 | -1, name: string): Body => { const q: V2[] = [[-R, -R], [R, -R], [R, R], [-R, R]]; const w = k(new oc.BRepBuilderAPI_MakeWire()); q.forEach((p, i) => { const n = q[(i + 1) % 4]; w.Add(k(k(new oc.BRepBuilderAPI_MakeEdge(pnt(toWorld(f, c[0] + p[0], c[1] + p[1])), pnt(toWorld(f, c[0] + n[0], c[1] + n[1])))).Edge())); }); const mk = k(new oc.BRepPrimAPI_MakePrism(k(k(new oc.BRepBuilderAPI_MakeFace(plnOf(f), k(w.Wire()), true)).Face()), vec(mul(f.z, s * R)), false, true)); mk.Build(range()); const solids = sub(k(mk.Shape()), 'SOLID'); for (const x of solids) if (volume(x) < 0) x.Reverse(); const names = new ShapeMap<string>(); for (const x of sub(k(mk.FirstShape()), 'FACE')) names.set(x, `${F.id}:${name}`); return fillNames({ solids, names }, `${F.id}:${name}`); };
    const front = half(1, 'back'), back = half(-1, 'front'); const out: Body[] = []; let hit = false; B.solids.forEach((_, i) => { const o = this.one(B, i), a = cut(o, back), b = cut(o, front); if (a.changed && b.changed && a.body.solids.length && b.body.solids.length) hit = true; else { const side = a.changed ? 'back' : 'front'; if (F.keep === 'both' || F.keep === side) out.push(o); return; } if (F.keep !== 'back') out.push(a.body); if (F.keep !== 'front') out.push(b.body); });
    if (!hit) throw new CadError('Le plan ne coupe aucun corps.'); return this.join(out);
  }
  private axisOf(F: FAxis, prev: Res, done: Map<string, Res>): { o: V3; d: V3 } {
    if (F.kind === 'one') return this.axis(prev, done, F.axis); if (F.kind === 'points') { if (F.verts.length < 2) throw new CadError('Sélectionnez deux sommets.'); const [a, b] = F.verts.map(v => { const i = this.findVertex(prev, v); if (i < 0) throw new CadError('Un sommet sélectionné n’existe plus.'); return this.topo(prev).verts[i].m.m; }); if (dist(a, b) < 1e-6) throw new CadError('Les deux sommets sont confondus.'); return { o: a, d: unit(vsub(b, a)) }; }
    if (!F.p1 || !F.p2) throw new CadError('Sélectionnez deux plans ou faces planes.'); const a = this.plane(prev, done, F.p1), b = this.plane(prev, done, F.p2), d = cross(a.z, b.z), l = Math.hypot(...d); if (l < 1e-6) throw new CadError('Ces deux plans sont parallèles.'); const pa = dot(a.o, a.z), pb = dot(b.o, b.z); return { o: mul(add(mul(cross(b.z, d), pa), mul(cross(d, a.z), pb)), 1 / (l * l)), d: mul(d, 1 / l) };
  }

  private seeds(F: FLinear | FCircular | FMirror | FSkPat, prev: Res, done: Map<string, Res>): Tool[] {
    if (F.bodies) { if (!prev.body.solids.length) throw new CadError('Aucun corps à répéter.'); return [{ op: 'boss', body: { solids: prev.body.solids, names: this.join(prev.body.solids.map(s => ({ solids: [s], names: this.namesIn(s, prev.body) }))).names } }]; }
    if (!F.seeds.length) throw new CadError('Sélectionnez les fonctions à répéter.');
    return F.seeds.flatMap(id => { const r = done.get(id); if (!r) throw new CadError('Une fonction à répéter est introuvable.'); if (!r.tools) throw new CadError('Les congés, chanfreins et coques ne se répètent pas seuls : répétez le corps entier.'); return r.tools; });
  }
  private replicate(F: FLinear | FCircular | FMirror | FSkPat, prev: Res, done: Map<string, Res>, trs: any[], out: FeatResult): { body: Body; tools: Tool[] } {
    const seeds = this.seeds(F, prev, done); const tools: Tool[] = []; let cur = prev.body;
    trs.forEach((t, i) => { for (const s of seeds) tools.push({ op: s.op, body: transform(s.body, t, `${F.id}.${i + 1}/`), marks: s.marks?.map(m => { const T = (p: V3) => readP(k(pnt(p).Transformed(t))), o = T(m.o); return { ...m, o, z: vsub(T(add(m.o, m.z)), o) }; }) }); });
    for (const op of ['boss', 'cut'] as const) { const ts = tools.filter(t => t.op === op); if (ts.length) cur = this.apply({ ...prev, body: cur }, { op, body: this.join(ts.map(t => t.body)) }, true, out); }
    return { body: cur, tools };
  }

  private importBody(F: FImport): Body {
    const oc = getOC(); const data = this.blobs.get(F.blob); if (!data) throw new CadError('Le fichier importé est manquant.');
    oc.FS.writeFile('/in.step', data); const r = k(new oc.STEPControl_Reader()); const st = r.ReadFile('/in.step'); oc.FS.unlink('/in.step');
    if (st !== 'IFSelect_RetDone') throw new CadError('Ce fichier STEP est illisible.'); r.TransferRoots(range()); const s = k(r.OneShape()); if (s.IsNull()) throw new CadError('Ce fichier STEP ne contient pas de géométrie.');
    let solids = sub(s, 'SOLID');
    if (!solids.length) { const sw = k(new oc.BRepBuilderAPI_Sewing(1e-3)); sw.Add(s); sw.Perform(range()); for (const sh of sub(k(sw.SewedShape()), 'SHELL')) { const fx = k(new oc.ShapeFix_Solid()); solids.push(k(fx.SolidFromShell(k(oc.TopoDS.Shell(sh))))); } }
    solids = solids.filter(x => Math.abs(volume(x)) > 1e-9); for (const x of solids) if (volume(x) < 0) x.Reverse();
    if (!solids.length) throw new CadError('Ce fichier STEP ne contient aucun volume.');
    return fillNames({ solids, names: new ShapeMap() }, F.id);
  }

  private run(F: Feature, prev: Res, done: Map<string, Res>, key: string, draft = false, plain = false): Res {
    const out: FeatResult = { id: F.id }; const same = (o: Partial<Res> = {}): Res => ({ key, body: prev.body, bodyKey: prev.bodyKey, out, ...o }); const next = (body: Body, tools?: Tool[]): Res => ({ key, body, bodyKey: key, out, tools });
    if (F.suppressed) return same();
    try {
      switch (F.type) {
        case 'sketch': {
          const f = this.plane(prev, done, F.plane); const sk: Sketch = JSON.parse(JSON.stringify(F.sk)); out.frame = f; let lost = 0;
          for (const e of sk.ents) if (e.ext) { const x: Ext = e.ext; let ok = false; if (x.edge) { const i = this.findEdge(prev, x.edge); ok = i >= 0 && projectEdge(sk, e.id, this.topo(prev).edges[i].m, f); } else if (x.vertex && e.t === 'point') { const i = this.findVertex(prev, x.vertex); if (i >= 0) { const q = toLocal(f, this.topo(prev).verts[i].m.m); sk.pts[e.p] = { x: q[0], y: q[1] }; ok = true; } } if (!ok) lost++; if (ok) delete x.lost; else x.lost = true; }
          const r = solve(sk, { analyse: false }); if (!r.ok) out.warning = 'Esquisse sur-contrainte : certaines relations sont incompatibles.'; else if (lost) out.warning = 'Des références du modèle n’existent plus (géométrie conservée à sa dernière position).';
          out.sk = sk; return same(); }
        case 'plane': { const b = this.plane(prev, done, F.base); let f: Frame = { ...b, o: add(b.o, mul(b.z, F.reverse ? -F.offset : F.offset)) };
          if (F.angle) { const a = F.axis === 'x' ? f.x : f.y, t = F.angle * RAD, R = (v: V3): V3 => add(add(mul(v, Math.cos(t)), mul(cross(a, v), Math.sin(t))), mul(a, dot(a, v) * (1 - Math.cos(t)))); f = { o: f.o, x: R(f.x), y: R(f.y), z: R(f.z) }; }
          out.frame = f; return same(); }
        case 'extrude': case 'revolve': case 'sweep': case 'loft': {
          const body = F.type === 'extrude' ? this.extrudeTool(F, prev, done) : F.type === 'revolve' ? this.revolveTool(F, prev, done) : F.type === 'sweep' ? this.sweepTool(F, done) : this.loftTool(F, done);
          const t: Tool = { op: F.op, body }; const r = same({ tools: [t] }); const b = this.apply(prev, t, F.merge, out); return { ...r, body: b, bodyKey: key }; }
        case 'hole': { const t: Tool = { op: 'cut', body: this.holeTool(F, prev, done) }; return next(this.apply(prev, t, true, out), [t]); }
        case 'text': { const t: Tool = { op: F.op, body: this.textTool(F, prev, done, out) }; if (F.op === 'cut' && !prev.body.solids.length) throw new CadError('Il n’y a pas de matière à graver.'); if (draft) return same({ tools: [t] }); const w = out.warning; const b = F.op === 'boss' && F.merge ? fuseAll(prev.body, t.body) : this.apply(prev, t, F.merge, out); if (F.op === 'cut' && !out.warning) out.warning = w; return next(b, [t]); }
        case 'thread': { const marks: ThreadMark[] | undefined = plain ? [] : undefined; const t: Tool = { op: 'cut', body: this.threadBody(F, prev, out, marks), marks }; if (plain && !t.body.solids.length) return same({ tools: [t] }); if (draft) return same({ tools: [t] }); return next(this.apply(prev, t, true, out), [t]); }
        case 'fillet': case 'chamfer': { const b = this.blend(F, prev); if ((b as any).lost) out.warning = `${(b as any).lost} arête(s) sélectionnée(s) n’existe(nt) plus.`; return next(b); }
        case 'shell': return next(this.shellBody(F, prev));
        case 'linear': {
          const a = this.axis(prev, done, F.dir); const d = mul(a.d, F.reverse ? -1 : 1); const b = F.dir2 && F.count2 > 1 ? this.axis(prev, done, F.dir2) : null; const e = b ? mul(b.d, F.reverse2 ? -1 : 1) : null; out.axis = { o: a.o, d };
          const trs: any[] = []; const n = Math.round(F.count), m = b ? Math.round(F.count2) : 1; if (n * m < 2) throw new CadError('Il faut au moins 2 occurrences.'); if (n * m > 500) throw new CadError('Trop d’occurrences (500 au maximum).');
          for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) if (i || j) trs.push(translation(add(mul(d, i * F.spacing), e ? mul(e, j * F.spacing2) : [0, 0, 0])));
          const r = this.replicate(F, prev, done, trs, out); return next(r.body, r.tools); }
        case 'circular': {
          const a = this.axis(prev, done, F.axis); out.axis = a; const n = Math.round(F.count); if (n < 2) throw new CadError('Il faut au moins 2 occurrences.'); if (n > 360) throw new CadError('Trop d’occurrences (360 au maximum).');
          const full = Math.abs(F.angle) > 359.999; const st = (F.reverse ? -1 : 1) * F.angle * RAD / (full ? n : n - 1);
          const r = this.replicate(F, prev, done, Array.from({ length: n - 1 }, (_, i) => rotation(a.o, a.d, st * (i + 1))), out); return next(r.body, r.tools); }
        case 'mirror': { const f = this.plane(prev, done, F.plane); const r = this.replicate(F, prev, done, [mirroring(f)], out); return next(r.body, r.tools); }
        case 'axis': out.axis = this.axisOf(F, prev, done); return same();
        case 'helix': out.curve = this.helix(F, done, true).pts; return same();
        case 'draft': return next(this.draftBody(F, prev, done));
        case 'scale': return next(this.scaleBody(F, prev));
        case 'combine': return next(this.combineBody(F, prev));
        case 'move': return next(this.moveBody(F, prev, done));
        case 'delbody': { const pick = this.solidsOf(prev, F.bodiesRef); if (!pick.length) throw new CadError('Sélectionnez les corps à supprimer ou à conserver.'); const left = prev.body.solids.map((_, i) => i).filter(i => pick.includes(i) === F.keep); if (!left.length) throw new CadError('Il ne resterait plus aucun corps.'); return next(this.join(left.map(i => this.one(prev.body, i)))); }
        case 'split': return next(this.splitBody(F, prev, done));
        case 'skpat': {
          const { sk, f } = this.sketch(done, F.sketch), P = sk.ents.filter(e => e.t === 'point' && !e.c && !e.ext).map(e => toWorld(f, sk.pts[(e as any).p].x, sk.pts[(e as any).p].y)); if (!P.length) throw new CadError('L’esquisse doit contenir des points : un par occurrence.'); if (P.length > 500) throw new CadError('Trop d’occurrences (500 au maximum).');
          let c = toWorld(f, 0, 0); if (F.from === 'centroid') { const oc = getOC(), g = k(new oc.GProp_GProps()); oc.BRepGProp.VolumeProperties(compound(this.seeds(F, prev, done)[0].body.solids), g, false, false, false); c = readP(g.CentreOfMass()); } const vs = P.map(p => { const v = vsub(p, c); return vsub(v, mul(f.z, dot(v, f.z))); }).filter(v => Math.hypot(...v) > 1e-6); if (!vs.length) throw new CadError('Les points sont tous sur l’original.'); const r = this.replicate(F, prev, done, vs.map(translation), out); return next(r.body, r.tools); }
        case 'import': { const b = this.importBody(F); const t: Tool = { op: 'boss', body: b }; return next(fuse(prev.body, b, false), [t]); }
      }
    } catch (e) { out.error = errText(e); return same(); }
  }

  rebuild(features: Feature[], opt: { preview?: string; known?: string[]; draft?: boolean } = {}): RebuildResult {
    this.feats0 = features; const t0 = performance.now(); const known = new Set(opt.known ?? []); const done = new Map<string, Res>(); const list: Res[] = [];
    let prev: Res = { key: '0', body: this.bodies.get('0')!, bodyKey: '0', out: { id: '' } }; let before: Res | null = null, chain = '0';
    for (const F of features) {
      const { name: _n, hidden: _h, ...rest } = F as any; const draft = !!opt.draft && F.id === opt.preview && (F.type === 'thread' || F.type === 'text'); chain = hashStr(chain + JSON.stringify(rest) + (draft ? '~' : '')); const c = this.cache[list.length]; if (F.id === opt.preview) before = prev;
      const r = c && c.key === chain ? c : this.cache.find(x => x.key === chain) ?? this.run(F, prev, done, chain, draft); list.push(r); if (!F.suppressed) done.set(F.id, r); prev = r;
    }
    this.cache = list; this.feats = features; this.lastBody = { key: prev.bodyKey, body: prev.body };
    const mesh = (r: { bodyKey: string; body: Body }): MeshData => { let m = this.meshes.get(r.bodyKey); if (!m) { m = meshOf(r.body, this.topo(r), r.bodyKey); this.meshes.set(r.bodyKey, m); } return m; };
    const res: RebuildResult = { feats: list.map(r => r.out), key: prev.bodyKey, ms: 0 };
    if (!known.has(prev.bodyKey)) res.mesh = mesh(prev);
    if (opt.preview && before) {
      const me = done.get(opt.preview); res.prevKey = before.bodyKey; if (!known.has(before.bodyKey) && before.bodyKey !== prev.bodyKey) res.prevMesh = mesh(before);
      const t = me?.tools; res.tool = t?.length ? { op: t[0].op, mesh: (() => { const b = this.join(t.map(x => x.body)); return meshOf(b, describe(b), 'tool'); })() } : null;
    }
    this.sweep(new Set([prev.bodyKey, before?.bodyKey ?? '0'])); res.ms = performance.now() - t0; return res;
  }

  /** Libère la mémoire WASM des étapes qui ne sont plus dans l'arbre. */
  private sweep(meshKeys: Set<string>) {
    const live = new Set<string>(this.cache.map(r => r.bodyKey)); live.add('0'); for (const x of [...this.topos.keys()]) if (!live.has(x)) this.topos.delete(x); for (const x of [...this.meshes.keys()]) if (!meshKeys.has(x)) this.meshes.delete(x);
    const keep = new Set<any>(); const hold = (b: Body) => { b.solids.forEach(s => keep.add(s)); for (const [s] of b.names.items) keep.add(s); };
    for (const r of this.cache) { hold(r.body); r.tools?.forEach(t => hold(t.body)); } hold(this.bodies.get('0')!);
    for (const t of this.topos.values()) { t.faces.forEach(f => keep.add(f.s)); t.edges.forEach(e => keep.add(e.s)); t.verts.forEach(v => keep.add(v.s)); }
    freeArena(keep);
  }
  private tidy<T>(f: () => T): T { try { return f(); } catch (e) { throw new CadError(errText(e)); } finally { this.sweep(new Set(this.meshes.keys())); } }

  // ---- sorties

  exportStep(name: string): Uint8Array {
    return this.tidy(() => {
      const oc = getOC(); const b = this.lastBody.body; if (!b.solids.length) throw new CadError('La pièce ne contient aucun volume.');
      const w = k(new oc.STEPControl_Writer()); oc.Interface_Static.SetCVal('write.step.product.name', name.replace(/[^\x20-\x7e]/g, '_').replace(/'/g, '_')); oc.Interface_Static.SetCVal('write.step.unit', 'MM');
      for (const s of b.solids) if (w.Transfer(s, 'STEPControl_ManifoldSolidBrep', true, range()) !== 'IFSelect_RetDone') throw new CadError('Échec de la conversion STEP.');
      if (w.Write('/out.step') !== 'IFSelect_RetDone') throw new CadError('Échec de l’écriture STEP.'); const d = oc.FS.readFile('/out.step') as Uint8Array; oc.FS.unlink('/out.step'); return d.slice();
    });
  }
  exportMesh(defl: number, ang: number): MeshData { return this.tidy(() => { const b = this.lastBody.body; if (!b.solids.length) throw new CadError('La pièce ne contient aucun volume.'); return meshOf(b, this.topo({ bodyKey: this.lastBody.key, body: b }), 'export', defl, ang); }); }

  mass(): MassProps {
    return this.tidy(() => { const oc = getOC(); const s = this.lastBody.body.solids; if (!s.length) throw new CadError('La pièce ne contient aucun volume.'); const c = compound(s), v = k(new oc.GProp_GProps()), a = k(new oc.GProp_GProps());
      oc.BRepGProp.VolumeProperties(c, v, false, false, false); oc.BRepGProp.SurfaceProperties(c, a, false, false); const b = bbox(s)!; return { volume: v.Mass(), area: a.Mass(), c: readP(v.CentreOfMass()), min: b.min, max: b.max, solids: s.length }; });
  }

  /** Distance minimale entre deux éléments sélectionnés. */
  distance(a: { k: 'face' | 'edge' | 'vertex'; ref: any }, b: { k: 'face' | 'edge' | 'vertex'; ref: any }): { d: number; p: V3; q: V3 } {
    return this.tidy(() => { const oc = getOC(); const r: Res = { key: '', body: this.lastBody.body, bodyKey: this.lastBody.key, out: { id: '' } }; const T = this.topo(r);
      const get = (x: typeof a) => { const i = x.k === 'face' ? this.findFace(r, x.ref) : x.k === 'edge' ? this.findEdge(r, x.ref) : this.findVertex(r, x.ref); if (i < 0) throw new CadError('Élément introuvable.'); return x.k === 'face' ? T.faces[i].s : x.k === 'edge' ? T.edges[i].s : T.verts[i].s; };
      const x = k(new oc.BRepExtrema_DistShapeShape(get(a), get(b))); if (!x.IsDone()) throw new CadError('Mesure impossible.'); return { d: x.Value(), p: readP(x.PointOnShape1(1)), q: readP(x.PointOnShape2(1)) }; });
  }

  /** Pièce avec filetages simplifiés (ISO 6410), pour la mise en plan. */
  private simplified(): { solids: Shape[]; marks: ThreadMark[] } {
    const F = this.feats; if (!F.some((f, i) => f.type === 'thread' && !f.suppressed && this.cache[i] && !this.cache[i].out.error)) return { solids: this.lastBody.body.solids, marks: [] };
    const done = new Map<string, Res>(), marks: ThreadMark[] = []; let prev: Res = { key: '0', body: this.bodies.get('0')!, bodyKey: '0', out: { id: '' } }, own = false;
    F.forEach((f, i) => { own ||= f.type === 'thread'; const r = own ? this.run(f, prev, done, `plan:${i}:${this.cache[i].key}`, false, true) : this.cache[i]; if (!f.suppressed) { done.set(f.id, r); if (!r.out.error) for (const t of r.tools ?? []) if (t.marks) marks.push(...t.marks); } prev = r; });
    return { solids: prev.body.solids, marks };
  }

  /** Étapes à refaire dans SolidWorks, avec le volume attendu après chacune. */
  recipe(): Recipe {
    return this.tidy(() => {
      if (!this.lastBody.body.solids.length) throw new CadError('La pièce ne contient aucun volume.');
      return buildRecipe({
        topo: r => this.topo(r), findFace: (r, x) => this.findFace(r, x), findEdge: (r, x) => this.findEdge(r, x), axis: (r, done, a) => this.axis(r, done, a), plane: (r, done, p) => this.plane(r, done, p), run: (F, prev, done, key) => this.run(F, prev, done, key, false, true),
        /** un point vraiment sur la face (son centre peut tomber dans un trou), au milieu du plus grand triangle du maillage */
        facePoint: (r, i) => {
          const m = this.meshes.get(r.bodyKey) ?? meshOf(r.body, this.topo(r), r.bodyKey), P = (j: number): V3 => [m.pos[m.idx[j] * 3], m.pos[m.idx[j] * 3 + 1], m.pos[m.idx[j] * 3 + 2]]; this.meshes.set(r.bodyKey, m); let best = -1, c: V3 = this.topo(r).faces[i].m.p;
          for (let j = m.groups[i * 2], n = j + m.groups[i * 2 + 1]; j < n; j += 3) { const [a, b, d] = [P(j), P(j + 1), P(j + 2)], s = Math.hypot(...cross(vsub(b, a), vsub(d, a))); if (s > best) { best = s; c = mul(add(add(a, b), d), 1 / 3); } }
          const oc = getOC(), x = k(new oc.BRepExtrema_DistShapeShape(k(k(new oc.BRepBuilderAPI_MakeVertex(pnt(c))).Vertex()), this.topo(r).faces[i].s)); return x.IsDone() ? readP(k(x.PointOnShape2(1))) : c;
        },
      }, this.feats, this.cache, { key: '0', body: this.bodies.get('0')!, bodyKey: '0', out: { id: '' } });
    });
  }

  /** Vues projetées avec arêtes cachées (pour la mise en plan). */
  project(views: ViewName[]): Partial<Record<ViewName, ProjView>> {
    return this.tidy(() => {
      const oc = getOC(); if (!this.lastBody.body.solids.length) throw new CadError('La pièce ne contient aucun volume.'); const { solids: s, marks } = this.simplified(); const i = Math.SQRT1_2;
      const dirs: Record<ViewName, [V3, V3]> = { front: [[0, 0, 1], [1, 0, 0]], top: [[0, 1, 0], [1, 0, 0]], left: [[-1, 0, 0], [0, 0, 1]], iso: [[1, 1, 1], [i, 0, -i]] }; const out: Partial<Record<ViewName, ProjView>> = {};
      for (const v of views) {
        const a = k(new oc.HLRBRep_Algo()); for (const x of s) a.Add(x, 0); a.Projector(k(new oc.HLRAlgo_Projector(ax2([0, 0, 0], dirs[v][0], dirs[v][1])))); a.Update(); a.Hide(); const h = k(new oc.HLRBRep_HLRToShape(a));
        const get = (names: string[]): Prim[] => { const o: Prim[] = []; for (const n of names) { const c = k(h[n]()); if (!c || c.IsNull()) continue; oc.BRepLib.BuildCurves3d(c); for (const e of sub(c, 'EDGE')) { const p = prim(e); if (p) o.push(p); } } return dedupe(o); };
        const r: ProjView = { visible: get(['VCompound', 'OutLineVCompound']), smooth: get(['Rg1LineVCompound']), hidden: get(['HCompound', 'OutLineHCompound']), min: [Infinity, Infinity], max: [-Infinity, -Infinity] };
        if (v !== 'iso') for (const m of marks) threadLines(m, r, dirs[v][0], dirs[v][1]);
        for (const p of [...r.visible, ...r.smooth]) for (const q of primPts(p)) { r.min = [Math.min(r.min[0], q[0]), Math.min(r.min[1], q[1])]; r.max = [Math.max(r.max[0], q[0]), Math.max(r.max[1], q[1])]; }
        out[v] = r;
      }
      return out;
    });
  }
}

/** Trait fin conventionnel d'un filetage : deux génératrices de profil, trois quarts de cercle en bout. */
function threadLines(m: ThreadMark, w: ProjView, d: V3, x: V3) {
  const y: V3 = [d[1] * x[2] - d[2] * x[1], d[2] * x[0] - d[0] * x[2], d[0] * x[1] - d[1] * x[0]]; const T = (p: V3): V2 => [dot(p, x), dot(p, y)]; const at = (t: number) => add(m.o, mul(m.z, t)); const c = dot(m.z, d);
  if (Math.abs(c) > 0.9999) {
    const C = T(m.o), near = m.free[c < 0 ? 0 : 1], q = Math.PI / 2; (near ? w.smooth : w.hidden).push({ t: 'c', c: C, r: m.thin, a0: q + 0.12, a1: 2 * Math.PI + 0.12 }); (w.threads ??= []).push({ c: C, r: m.r, label: m.label });
    const ch = (p: Prim) => p.t === 'c' && Math.hypot(p.c[0] - C[0], p.c[1] - C[1]) < 1e-3 && m.ch.some(r => r !== undefined && Math.abs(r - p.r) < 1e-3); w.visible = w.visible.filter(p => !ch(p)); w.hidden = w.hidden.filter(p => !ch(p)); return;
  }
  if (Math.abs(c) > 1e-4) return; const a = T(at(0)), b = T(at(m.len)), l = Math.hypot(b[0] - a[0], b[1] - a[1]), n: V2 = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; const P = (p: V2, k: number): V2 => [p[0] + n[0] * k, p[1] + n[1] * k]; const cut = (i: 0 | 1) => { const r = m.ch[i]; return r === undefined ? 0 : Math.max(0, m.inner ? r - m.thin : m.thin - r); };
  const u: V2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; const A: V2 = [a[0] + u[0] * cut(0), a[1] + u[1] * cut(0)], B: V2 = [b[0] - u[0] * cut(1), b[1] - u[1] * cut(1)]; const to = m.inner ? w.hidden : w.smooth;
  for (const s of [1, -1]) to.push({ t: 'l', a: P(A, m.thin * s), b: P(B, m.thin * s) }); if (!m.whole) (m.inner ? w.hidden : w.visible).push({ t: 'l', a: P(b, Math.max(m.r, m.thin)), b: P(b, -Math.max(m.r, m.thin)) });
}

function prim(e: Shape): Prim | null {
  const g = edgeGeom(e); const T = (p: V3): V2 => [p[0], p[1]]; const oc = getOC();
  if (g.t === 'line') return g.l < 1e-6 ? null : { t: 'l', a: T(g.p0), b: T(g.p1) };
  if (g.t === 'circle' && Math.abs(Math.abs(g.ax![2]) - 1) < 1e-6) {
    const c = T(g.c!), s = g.ax![2] > 0; const A = (p: V3) => Math.atan2(p[1] - c[1], p[0] - c[0]); if (g.closed) return { t: 'c', c, r: g.r!, a0: 0, a1: 2 * Math.PI };
    const a0 = A(s ? g.p0 : g.p1); let a1 = A(s ? g.p1 : g.p0); while (a1 <= a0) a1 += 2 * Math.PI; return { t: 'c', c, r: g.r!, a0, a1 };
  }
  const c = new oc.BRepAdaptor_Curve(k(oc.TopoDS.Edge(e))); const q = new oc.GCPnts_TangentialDeflection(c, c.FirstParameter(), c.LastParameter(), 0.08, 0.02, 3, 1e-9, 1e-7); const pts: V2[] = []; for (let i = 1; i <= q.NbPoints(); i++) { const p = readP(q.Value(i)); pts.push([p[0], p[1]]); } q.delete(); c.delete();
  // les cercles vus de biais arrivent parfois sous forme de splines : reconnaît cercles et droites
  const fit = fitCircle(pts); if (fit) return fit; const a = pts[0], b = pts[pts.length - 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (l > 1e-6 && pts.every(p => Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / l < 1e-4)) return { t: 'l', a, b };
  return pts.length > 1 && g.l > 1e-6 ? { t: 'p', pts } : null;
}
function fitCircle(p: V2[]): Prim | null {
  if (p.length < 5) return null; const closed = Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 1e-5; const a = p[0], b = p[Math.floor(p.length / 3)], c = p[Math.floor(2 * p.length / 3)];
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1])); if (Math.abs(d) < 1e-9) return null; const A = a[0] ** 2 + a[1] ** 2, B = b[0] ** 2 + b[1] ** 2, C = c[0] ** 2 + c[1] ** 2;
  const o: V2 = [(A * (b[1] - c[1]) + B * (c[1] - a[1]) + C * (a[1] - b[1])) / d, (A * (c[0] - b[0]) + B * (a[0] - c[0]) + C * (b[0] - a[0])) / d]; const r = Math.hypot(a[0] - o[0], a[1] - o[1]); if (r > 1e4 || !p.every(q => Math.abs(Math.hypot(q[0] - o[0], q[1] - o[1]) - r) < 1e-4 * Math.max(1, r))) return null;
  if (closed) return { t: 'c', c: o, r, a0: 0, a1: 2 * Math.PI }; const w = (q: V2) => Math.atan2(q[1] - o[1], q[0] - o[0]); const ccw = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0; const s = ccw ? a : p[p.length - 1], e = ccw ? p[p.length - 1] : a; const a0 = w(s); let a1 = w(e); while (a1 <= a0) a1 += 2 * Math.PI; return { t: 'c', c: o, r, a0, a1 };
}
export function primPts(p: Prim): V2[] {
  if (p.t === 'l') return [p.a, p.b]; if (p.t === 'p') return p.pts; const n = Math.max(4, Math.ceil((p.a1 - p.a0) / 0.1));
  return Array.from({ length: n + 1 }, (_, i) => { const a = p.a0 + (p.a1 - p.a0) * i / n; return [p.c[0] + p.r * Math.cos(a), p.c[1] + p.r * Math.sin(a)] as V2; });
}
function dedupe(ps: Prim[]): Prim[] {
  const seen = new Set<string>(); const q = (v: number) => Math.round(v * 1e4); return ps.filter(p => { const s = p.t === 'l' ? [p.a, p.b].map(x => x.map(q).join()).sort().join(';') : p.t === 'c' ? `c${p.c.map(q)}${q(p.r)}${q(p.a0)}${q(p.a1)}` : [p.pts[0], p.pts[p.pts.length - 1]].map(x => x.map(q).join()).sort().join(';') + p.pts.length; if (seen.has(s)) return false; seen.add(s); return true; });
}

/** Empreinte 2 × 32 bits (cyrb53). */
export function hashStr(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return (b >>> 0).toString(36) + (a >>> 0).toString(36);
}
