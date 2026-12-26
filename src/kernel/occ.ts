// Couche fine au-dessus d'OpenCascade (WASM) : mémoire, topologie nommée, maillage.
import { cross, dist, frameFromNormal, unit } from '../core/math';
import type { EdgeMeta, FaceMeta, Frame, MeshData, V3, VertexMeta } from '../core/types';

export type OC = any;
export type Shape = any;

/** Erreur destinée à l'utilisateur. */
export class CadError extends Error {}

let oc: OC;
export const setOC = (o: OC) => { oc = o; };
export const getOC = () => oc;

// ---- mémoire : tout objet passé à k() est libéré par freeArena(), sauf ceux conservés
let arena = new Set<any>();
export function k<T>(o: T): T { if (o && typeof (o as any).delete === 'function') arena.add(o); return o; }
export function release(o: any) { arena.delete(o); return o; }
export function freeArena(keep: Set<any>) {
  for (const o of arena) if (!keep.has(o)) { try { o.delete(); } catch { /* déjà libéré */ } }
  arena = new Set([...arena].filter(o => keep.has(o)));
}
export const heapMB = () => oc.wasmMemory.buffer.byteLength / 1048576;

export function errText(e: any): string {
  if (e instanceof CadError) return e.message;
  try { if (e && e.constructor?.name === 'Exception') { const m = oc.getExceptionMessage(e); return Array.isArray(m) ? m.join(' : ') : String(m); } } catch { /* rien */ }
  return e?.message ?? String(e);
}

export const pnt = (p: V3) => k(new oc.gp_Pnt(p[0], p[1], p[2]));
export const dir = (p: V3) => k(new oc.gp_Dir(p[0], p[1], p[2]));
export const vec = (p: V3) => k(new oc.gp_Vec(p[0], p[1], p[2]));
export const ax1 = (o: V3, d: V3) => k(new oc.gp_Ax1(pnt(o), dir(d)));
export const ax2 = (o: V3, z: V3, x: V3) => k(new oc.gp_Ax2(pnt(o), dir(z), dir(x)));
export const plnOf = (f: Frame) => k(new oc.gp_Pln(k(new oc.gp_Ax3(pnt(f.o), dir(f.z), dir(f.x)))));
const xyz = (p: any): V3 => { const r: V3 = [p.X(), p.Y(), p.Z()]; p.delete(); return r; };
export const readP = xyz;
export const range = () => k(new oc.Message_ProgressRange());

export function list(shapes: Shape[]) { const l = k(new oc.NCollection_List_TopoDS_Shape()); for (const s of shapes) l.Append(s); return l; }
export function unlist(l: any): Shape[] {
  k(l); const o: Shape[] = []; let n = l.Extent();
  while (n-- > 0) { o.push(k(l.First())); l.RemoveFirst(); }
  return o;
}

export function sub(s: Shape, type: 'FACE' | 'EDGE' | 'VERTEX' | 'SOLID' | 'SHELL' | 'WIRE'): Shape[] {
  const ex = new oc.TopExp_Explorer(s, 'TopAbs_' + type); const o: Shape[] = [];
  for (; ex.More(); ex.Next()) o.push(k(ex.Current()));
  ex.delete(); return o;
}
const hash = (s: Shape): number => oc.ReplicadShapeHasher.HashCode(s, 2147483647);

/** Dictionnaire indexé par forme (identité IsSame). */
export class ShapeMap<T> {
  private b = new Map<number, [Shape, T][]>(); items: [Shape, T][] = [];
  get(s: Shape): T | undefined { for (const e of this.b.get(hash(s)) ?? []) if (e[0].IsSame(s)) return e[1]; return undefined; }
  set(s: Shape, v: T) {
    const h = hash(s); let l = this.b.get(h); if (!l) this.b.set(h, l = []);
    for (const e of l) if (e[0].IsSame(s)) { e[1] = v; return; }
    const e: [Shape, T] = [s, v]; l.push(e); this.items.push(e);
  }
  has(s: Shape) { return this.get(s) !== undefined; }
}

/** Ensemble de solides dont chaque face porte un nom stable. */
export interface Body { solids: Shape[]; names: ShapeMap<string> }
export const emptyBody = (): Body => ({ solids: [], names: new ShapeMap() });

export function compound(shapes: Shape[]): Shape {
  const c = k(new oc.TopoDS_Compound()); const b = k(new oc.TopoDS_Builder()); b.MakeCompound(c);
  for (const s of shapes) b.Add(c, s);
  return c;
}

/** Noms des faces du résultat d'après l'historique de l'opération. */
export function carryNames(op: any, sources: Body[], result: Shape, extra?: (names: ShapeMap<string>) => void): ShapeMap<string> {
  const names = new ShapeMap<string>();
  const present = new ShapeMap<true>(); for (const f of sub(result, 'FACE')) present.set(f, true);
  const put = (f: Shape, n: string) => { if (present.has(f) && !names.has(f)) names.set(f, n); };
  for (const b of sources) for (const s of b.solids) for (const f of sub(s, 'FACE')) {
    const n = b.names.get(f); if (n === undefined) continue;
    const m = unlist(op.Modified(f));
    if (m.length) m.forEach(x => put(x, n)); else put(f, n);
  }
  extra?.(names);
  return names;
}
/** Complète les noms manquants (ordre d'exploration). */
export function fillNames(b: Body, prefix: string) {
  let i = 0; for (const s of b.solids) for (const f of sub(s, 'FACE')) { if (!b.names.has(f)) b.names.set(f, `${prefix}:u${i}`); i++; }
  return b;
}

export function volume(s: Shape): number { const g = new oc.GProp_GProps(); oc.BRepGProp.VolumeProperties(s, g, false, false, false); const v = g.Mass(); g.delete(); return v; }

export function bbox(shapes: Shape[]): { min: V3; max: V3 } | null {
  if (!shapes.length) return null;
  const b = new oc.Bnd_Box(); for (const s of shapes) oc.BRepBndLib.AddOptimal(s, b, false, false);
  const r = { min: xyz(b.CornerMin()), max: xyz(b.CornerMax()) }; b.delete(); return r;
}
const apart = (a: ReturnType<typeof bbox>, b: ReturnType<typeof bbox>, e = 1e-4) => !a || !b || [0, 1, 2].some(i => a.min[i] > b.max[i] + e || b.min[i] > a.max[i] + e);

function boolean(kind: 'Fuse' | 'Cut' | 'Common', a: Body, t: Body): Body {
  const op = k(new oc['BRepAlgoAPI_' + kind]());
  op.SetArguments(list(a.solids)); op.SetTools(list(t.solids)); op.SetRunParallel(false); op.Build(range());
  if (!op.IsDone() || op.HasErrors()) throw new CadError('L’opération entre les volumes a échoué.');
  op.SimplifyResult(true, true, 1e-6);
  const r = k(op.Shape());
  return { solids: sub(r, 'SOLID'), names: carryNames(op, [a, t], r) };
}

/** Ajoute de la matière. Seuls les corps touchés fusionnent ; les autres restent distincts. */
export function fuse(body: Body, tool: Body, merge = true): Body {
  const all = (n: Body[]) => { const m = new ShapeMap<string>(); for (const b of n) for (const s of b.solids) for (const f of sub(s, 'FACE')) { const x = b.names.get(f); if (x !== undefined) m.set(f, x); } return m; };
  let cur = tool;
  if (tool.solids.length > 1) { // réunit d'abord les volumes outils entre eux
    cur = { solids: [tool.solids[0]], names: tool.names };
    for (const s of tool.solids.slice(1)) {
      const one: Body = { solids: [s], names: tool.names };
      cur = apart(bbox(cur.solids), bbox([s])) ? { solids: [...cur.solids, s], names: all([cur, one]) } : boolean('Fuse', cur, one);
    }
  }
  if (!merge) return { solids: [...body.solids, ...cur.solids], names: all([body, cur]) };
  const rest: Shape[] = [];
  for (const s of body.solids) {
    const one: Body = { solids: [s], names: body.names };
    if (apart(bbox([s]), bbox(cur.solids))) { rest.push(s); continue; }
    const r = boolean('Fuse', one, cur);
    if (r.solids.length < 1 + cur.solids.length) cur = r; else rest.push(s);
  }
  return { solids: [...rest, ...cur.solids], names: all([{ solids: rest, names: body.names }, cur]) };
}

/** Ajoute de nombreux petits volumes d'un coup (lettres d'un texte), même s'ils se chevauchent. */
export function fuseAll(body: Body, tool: Body): Body {
  const tb = bbox(tool.solids); const near = body.solids.filter(s => !apart(bbox([s]), tb)), far = body.solids.filter(s => !near.includes(s)); const src: Body = near.length ? { solids: near, names: body.names } : { solids: tool.solids.slice(0, 1), names: tool.names };
  const rest = near.length ? tool : { solids: tool.solids.slice(1), names: tool.names }; const r = rest.solids.length ? boolean('Fuse', src, rest) : src; const names = new ShapeMap<string>(); for (const b of [{ solids: far, names: body.names }, r]) for (const s of b.solids) for (const f of sub(s, 'FACE')) { const n = b.names.get(f); if (n !== undefined) names.set(f, n); } return { solids: [...far, ...r.solids], names };
}

export function cut(body: Body, tool: Body): { body: Body; changed: boolean } {
  const solids: Shape[] = [], names = new ShapeMap<string>(); let changed = false; const tb = bbox(tool.solids);
  const keep = (b: Body) => { for (const s of b.solids) { solids.push(s); for (const f of sub(s, 'FACE')) { const n = b.names.get(f); if (n !== undefined) names.set(f, n); } } };
  for (const s of body.solids) {
    const one: Body = { solids: [s], names: body.names };
    if (apart(bbox([s]), tb)) { keep(one); continue; }
    const r = boolean('Cut', one, tool); const v0 = volume(s), v1 = r.solids.reduce((t, x) => t + volume(x), 0);
    if (v0 - v1 > 1e-9 * Math.max(1, v0)) { changed = true; keep(r); } else keep(one);
  }
  return { body: { solids, names }, changed };
}
export const common = (a: Body, b: Body) => boolean('Common', a, b);

export function transform(b: Body, trsf: any, prefix: string): Body {
  const names = new ShapeMap<string>();
  const solids = b.solids.map(s => {
    const t = k(new oc.BRepBuilderAPI_Transform(s, trsf, true, false)); const r = k(t.Shape());
    for (const f of sub(s, 'FACE')) { const n = b.names.get(f); if (n !== undefined) names.set(k(t.ModifiedShape(f)), prefix + n); }
    return k(oc.TopoDS.Solid(r));
  });
  return { solids, names };
}
export const translation = (v: V3) => { const t = k(new oc.gp_Trsf()); t.SetTranslation(vec(v)); return t; };
export const rotation = (o: V3, d: V3, a: number) => { const t = k(new oc.gp_Trsf()); t.SetRotation(ax1(o, d), a); return t; };
export const scaling = (o: V3, s: number) => { const t = k(new oc.gp_Trsf()); t.SetScale(pnt(o), s); return t; };
export const mirroring = (f: Frame) => { const t = k(new oc.gp_Trsf()); t.SetMirror(ax2(f.o, f.z, f.x)); return t; };

// ---------------------------------------------------------------- topologie décrite

export interface Topo {
  faces: { s: Shape; m: FaceMeta }[];
  edges: { s: Shape; m: EdgeMeta; faces: [number, number] }[];
  verts: { s: Shape; m: VertexMeta }[];
}

export function edgeGeom(e: Shape): Omit<EdgeMeta, 'f' | 'solid' | 'smooth'> {
  const c = new oc.BRepAdaptor_Curve(k(oc.TopoDS.Edge(e))); const a = c.FirstParameter(), b = c.LastParameter();
  const p0 = xyz(c.EvalD0(a)), p1 = xyz(c.EvalD0(b)), m = xyz(c.EvalD0((a + b) / 2)); const ty = c.GetType();
  const closed = dist(p0, p1) < 1e-6; let r: ReturnType<typeof edgeGeom>;
  if (ty === 'GeomAbs_Line') r = { t: 'line', m, l: dist(p0, p1), p0, p1, closed: false };
  else if (ty === 'GeomAbs_Circle') {
    const q = c.Circle(), x = q.Axis(), d = x.Direction();
    r = { t: 'circle', m, l: q.Radius() * (b - a), p0, p1, c: xyz(q.Location()), ax: xyz(d), r: q.Radius(), closed }; x.delete(); q.delete();
  } else { const g = new oc.GProp_GProps(); oc.BRepGProp.LinearProperties(e, g, false, false); r = { t: 'other', m, l: g.Mass(), p0, p1, closed }; g.delete(); }
  c.delete(); return r;
}

export function faceGeom(f: Shape): Omit<FaceMeta, 'n' | 'solid'> {
  const F = k(oc.TopoDS.Face(f)); const s = new oc.BRepAdaptor_Surface(F, true); const ty = s.GetType() as string;
  const g = new oc.GProp_GProps(); oc.BRepGProp.SurfaceProperties(f, g, false, false);
  const o: Omit<FaceMeta, 'n' | 'solid'> = { t: 'other', p: xyz(g.CentreOfMass()), area: g.Mass() }; g.delete();
  if (ty === 'GeomAbs_Plane') {
    o.t = 'plane'; const d = s.EvalD1(0, 0); const n = unit(cross(xyz(d.D1U), xyz(d.D1V))); d.Point.delete();
    o.nrm = f.Orientation() === 'TopAbs_REVERSED' ? [-n[0], -n[1], -n[2]] : n;
  } else if (ty === 'GeomAbs_Cylinder') {
    o.t = 'cyl'; const c = s.Cylinder(), a = c.Axis(); o.o = xyz(c.Location()); o.ax = xyz(a.Direction()); o.r = c.Radius(); a.delete(); c.delete();
    const u = (s.FirstUParameter() + s.LastUParameter()) / 2, v = (s.FirstVParameter() + s.LastVParameter()) / 2; const d = s.EvalD1(u, v), n = cross(xyz(d.D1U), xyz(d.D1V)), q = xyz(d.Point); const w = (f.Orientation() === 'TopAbs_REVERSED' ? -1 : 1) * (n[0] * (q[0] - o.o[0]) + n[1] * (q[1] - o.o[1]) + n[2] * (q[2] - o.o[2])); o.inner = w < 0;
  } else if (ty === 'GeomAbs_Cone') o.t = 'cone';
  else if (ty === 'GeomAbs_Sphere') { o.t = 'sphere'; const c = s.Sphere(); o.o = xyz(c.Location()); o.r = c.Radius(); c.delete(); }
  else if (ty === 'GeomAbs_Torus') o.t = 'torus';
  s.delete(); return o;
}

export function describe(b: Body): Topo {
  const t: Topo = { faces: [], edges: [], verts: [] };
  b.solids.forEach((s, si) => {
    oc.BRepLib.EncodeRegularity(s, 1e-3);
    const em = new ShapeMap<number>(), vm = new ShapeMap<number>();
    for (const f of sub(s, 'FACE')) {
      const fi = t.faces.length; const n = b.names.get(f) ?? '?'; t.faces.push({ s: f, m: { n, solid: si, ...faceGeom(f) } });
      for (const e of sub(f, 'EDGE')) {
        const E = k(oc.TopoDS.Edge(e)); if (oc.BRep_Tool.Degenerated(E)) continue;
        const i = em.get(e);
        if (i === undefined) { em.set(e, t.edges.length); t.edges.push({ s: E, faces: [fi, -1], m: { ...edgeGeom(e), f: [n, n], solid: si, smooth: false } }); }
        else { const r = t.edges[i]; if (r.faces[1] < 0) { r.faces[1] = fi; r.m.f = [t.faces[r.faces[0]].m.n, n].sort() as [string, string]; } }
      }
      for (const v of sub(f, 'VERTEX')) {
        const i = vm.get(v);
        if (i === undefined) { vm.set(v, t.verts.length); t.verts.push({ s: v, m: { f: [n], m: xyz(oc.BRep_Tool.Pnt(k(oc.TopoDS.Vertex(v)))) } }); }
        else if (!t.verts[i].m.f.includes(n)) t.verts[i].m.f.push(n);
      }
    }
  });
  // couture d'un cylindre : même face des deux côtés → non affichée
  t.edges = t.edges.filter(e => e.faces[0] !== e.faces[1]);
  for (const e of t.edges) if (e.faces[1] >= 0) {
    const c = oc.BRep_Tool.Continuity(e.s, k(oc.TopoDS.Face(t.faces[e.faces[0]].s)), k(oc.TopoDS.Face(t.faces[e.faces[1]].s)));
    e.m.smooth = c !== 'GeomAbs_C0';
  }
  const deg = new ShapeMap<number>(); for (const e of t.edges) for (const v of sub(e.s, 'VERTEX')) deg.set(v, (deg.get(v) ?? 0) + (e.m.closed ? 0 : 1));
  t.verts = t.verts.filter(v => (deg.get(v.s) ?? 0) > 0); t.verts.forEach(v => v.m.f.sort());
  return t;
}

export function edgePoints(e: Shape, m: Pick<EdgeMeta, 't' | 'l' | 'r' | 'p0' | 'p1'>, defl: number, ang: number): number[] {
  if (m.t === 'line') return [...m.p0, ...m.p1];
  const c = new oc.BRepAdaptor_Curve(e); const o: number[] = [];
  if (m.t === 'circle') {
    const a = c.FirstParameter(), b = c.LastParameter(), n = Math.max(3, Math.ceil((b - a) / Math.min(ang, 0.15)));
    for (let i = 0; i <= n; i++) o.push(...xyz(c.EvalD0(a + (b - a) * i / n)));
  } else { const g = new oc.GCPnts_TangentialDeflection(c, c.FirstParameter(), c.LastParameter(), ang, defl, 3, 1e-9, 1e-7); for (let i = 1; i <= g.NbPoints(); i++) o.push(...xyz(g.Value(i))); g.delete(); }
  c.delete(); return o;
}

export function meshOf(b: Body, t: Topo, key: string, defl?: number, ang = 0.2): MeshData {
  const bb = bbox(b.solids) ?? { min: [0, 0, 0] as V3, max: [0, 0, 0] as V3 }; const size = dist(bb.min, bb.max) || 1; const d = defl ?? Math.max(0.005, size / 1500);
  const faces = t.faces.map(f => f.m); const groups = new Uint32Array(faces.length * 2);
  let pos: Float32Array = new Float32Array(), nrm: Float32Array = pos, idx: Uint32Array = new Uint32Array();
  if (b.solids.length) {
    if (defl) for (const s of b.solids) oc.BRepTools.Clean(s, true);
    const x = oc.ReplicadMeshExtractor.extract(compound(b.solids), d, ang, false); const H = oc.wasmMemory.buffer;
    pos = new Float32Array(H, x.getVerticesPtr(), x.getVerticesSize()).slice(); nrm = new Float32Array(H, x.getNormalsPtr(), x.getNormalsSize()).slice();
    idx = new Uint32Array(H, x.getTrianglesPtr(), x.getTrianglesSize()).slice(); const g = new Int32Array(H, x.getFaceGroupsPtr(), x.getFaceGroupsSize());
    // les groupes suivent l'ordre d'exploration ; vérification par empreinte
    for (let i = 0; i * 3 < g.length; i++) {
      let j = i; if (hash(t.faces[i]?.s ?? t.faces[0].s) !== g[i * 3 + 2]) j = t.faces.findIndex(f => hash(f.s) === g[i * 3 + 2]);
      if (j >= 0) { groups[j * 2] = g[i * 3]; groups[j * 2 + 1] = g[i * 3 + 1]; }
    }
    x.delete();
  }
  const ep: number[] = [], eg = new Uint32Array(t.edges.length * 2);
  t.edges.forEach((e, i) => { const p = edgePoints(e.s, e.m, d, ang); eg[i * 2] = ep.length / 3; eg[i * 2 + 1] = p.length / 3; for (const v of p) ep.push(v); });
  return { key, pos, nrm, idx, groups, faces, epos: new Float32Array(ep), egroups: eg, edges: t.edges.map(e => e.m), verts: t.verts.map(v => v.m), solids: b.solids.length, size, min: bb.min, max: bb.max };
}

export const faceFrame = (m: FaceMeta): Frame => { if (!m.nrm) throw new CadError('Sélectionnez une face plane.'); return frameFromNormal(m.p, m.nrm); };
