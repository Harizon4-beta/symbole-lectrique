// État de l'application : document, historique, commandes, sélection, échanges avec le moteur.
import { strToU8 } from 'fflate';
import { useEffect, useState } from 'preact/hooks';
import { emptySketch, featureName, MATERIALS, newDoc, newFeature, threadFor, THREADS } from '../core/defaults';
import { STD, STD_NAMES, dist, dot, frameFromNormal, toLocal, toWorld } from '../core/math';
import { inRegion, findRegions, pickRegions } from '../core/regions';
import type { AxisRef, Doc, Drawing, EdgeRef, FExtrude, FImport, FRevolve, FSketch, FaceRef, Feature, FeatureType, Frame, MassProps, MeshData, Op, PlaneRef, RebuildResult, Sketch, StdPlane, V2, V3, VertexRef, ViewName } from '../core/types';
import { to3MF, toSTL } from '../export/mesh';
import { surveyable, surveySheet, toDXF } from '../export/survey';
import { autoDims, autoScale, buildSheet, validDims, type Views } from '../export/sheet';
import { toPDF } from '../export/pdf';
import { macroNote, macroText } from '../export/swmacro';
import { Kernel } from '../kernel/client';
import { packProject, safeName, saveFile, unpackProject } from '../platform/files';
import { getDoc, listDocs, loadPrefs, putDoc, savePrefs, type Prefs, type Saved } from '../platform/storage';
import { bindGestures, type PInfo } from '../view/gestures';
import { Sketcher, type SkTool } from '../view/sketcher';
import { VIEWS, Viewer, viewQuat, type Hit, type PickFilter, type PlaneItem, type Style } from '../view/viewer';

export type Sel = { k: 'face'; ref: FaceRef } | { k: 'edge'; ref: EdgeRef } | { k: 'vertex'; ref: VertexRef } | { k: 'plane'; id: string } | { k: 'feature'; id: string };
export type DrawPick = { t: 'pt'; p: V2 } | { t: 'line'; a: V2; b: V2 } | { t: 'circ'; c: V2; r: number; full: boolean };
export type Tab = 'features' | 'sketch' | 'evaluate' | 'output';
export interface Cmd { f: Feature; isNew: boolean; index: number; field: string; final: boolean; err?: string; /** premier aperçu déjà cadré */ framed?: boolean }
export interface Ask { title: string; value: number; unit: string; done: (v: number) => void; note?: string; at?: { x: number; y: number }; int?: boolean; min?: number; max?: number; /** efface la cote éditée */ remove?: () => void }
export interface Menu { x: number; y: number; title?: string; items: { label: string; icon?: string; act: () => void; danger?: boolean; off?: boolean; on?: boolean }[] }
type Dialog = { k: 'export' } | { k: 'help' } | { k: 'mass'; m: MassProps } | { k: 'material' } | { k: 'survey'; id: string } | { k: 'macro'; where: string; note: string; notes: string[] } | { k: 'rename'; id: string | null } | { k: 'confirm'; title: string; text: string; ok: string; act: () => void };

/** Champs de sélection de chaque fonction : ce que chaque zone accepte. */
export const ACCEPT: Record<string, PickFilter & { sketch?: boolean; feature?: boolean; line?: boolean; region?: boolean }> = {
  sketch: { sketch: true }, path: { sketch: true }, sketches: { sketch: true }, regions: { region: true }, upto: { face: true }, edges: { edge: true, face: true }, faces: { face: true }, plane: { face: true, plane: true }, base: { face: true, plane: true }, dir: { edge: true, face: true, line: true }, dir2: { edge: true, face: true, line: true }, axis: { edge: true, face: true, line: true }, neutral: { face: true, plane: true }, p1: { face: true, plane: true }, p2: { face: true, plane: true }, verts: { vertex: true }, main: { face: true }, bodiesRef: { face: true }, seeds: { feature: true, face: true },
};

/** Fonctions qui créent ou enlèvent de la matière : elles se répètent. */
export const SEEDS: FeatureType[] = ['extrude', 'revolve', 'sweep', 'loft', 'hole', 'thread', 'text', 'linear', 'circular', 'mirror', 'skpat'];
export const absorbedBy = (doc: Doc, id: string): Feature | undefined => doc.features.find(f => uses(f).includes(id));
export const uses = (f: Feature): string[] => { switch (f.type) { case 'extrude': case 'revolve': case 'hole': case 'helix': case 'skpat': return [f.sketch]; case 'sweep': return f.round ? [f.path] : [f.sketch, f.path]; case 'loft': return f.sketches; default: return []; } };
export const isAngle = (k: string) => k === 'ang';

class App {
  prefs: Prefs = loadPrefs(); kernel = new Kernel(); viewer!: Viewer; screen: 'home' | 'part' | 'drawing' = 'home'; loading = 0; fatal = '';
  doc: Doc | null = null; docId = ''; blobs = new Map<string, Uint8Array>(); private past: string[] = []; private future: string[] = []; private snap = '';
  res: RebuildResult | null = null; display: MeshData | null = null; busy = false; slow = false; private meshes = new Map<string, MeshData>(); private want = false; private seq = 0;
  tab: Tab = 'features'; sel: Sel[] = []; hover: Hit | null = null; cmd: Cmd | null = null; sketch: Sketcher | null = null; sketchId = ''; private sketchEntry = ''; private sketchNew = false; after: { type: FeatureType; op?: Op } | null = null; pickPlane = false;
  measure: { sel: Sel[]; text: string[] } | null = null; section: { p: StdPlane; d: number; flip: boolean } | null = null; style: Style = 'edges'; menu: Menu | null = null; ask: Ask | null = null; dialog: Dialog | null = null; toastMsg = ''; private toastT = 0; panel = true; /** menu d'orientation ouvert par la barre d'espace */ orient = false; recent: Saved[] = []; ctxBar: { x: number; y: number } | null = null; exporting = ''; dr: { views: Views; mass?: number; sel: string; tool: 'select' | 'dim'; picks: { v: ViewName; p: DrawPick }[] } | null = null; private thumb = '';
  private subs = new Set<() => void>(); private saveT = 0; private handle: { a: V2; b: V2; dir: V3; o: V3 } | null = null; private dragging = false;

  // ---- rendu
  sub(f: () => void) { this.subs.add(f); return () => { this.subs.delete(f); }; }
  private q = false; notify() { if (this.q) return; this.q = true; queueMicrotask(() => { this.q = false; for (const f of this.subs) f(); }); }
  set(p: Partial<App>) { Object.assign(this, p); this.notify(); }
  toast(m: string) { this.toastMsg = m; clearTimeout(this.toastT); this.toastT = window.setTimeout(() => { this.toastMsg = ''; this.notify(); }, 4200); this.notify(); }
  pref(p: Partial<Prefs>) { Object.assign(this.prefs, p); savePrefs(this.prefs); this.viewer?.draw(); this.notify(); }

  async boot() { listDocs().then(l => this.set({ recent: l })).catch(() => {}); try { await this.kernel.start(p => { this.loading = p; this.notify(); }); this.loading = 1; if (this.doc) this.rebuild(); this.notify(); } catch (e) { console.error(e); this.fatal = (e as Error).message; this.notify(); } }
  mount(el: HTMLElement) {
    this.viewer = new Viewer(el); this.viewer.overlay = c => { if (!this.sketch) this.drawSketches(c); this.sketch?.draw(c); this.drawHandle(c); this.drawText(c); };
    this.viewer.extra = () => { const o: V3[] = []; const add = (f: Frame, sk: Sketch) => { for (const [k, p] of Object.entries(sk.pts)) if (k !== 'O') o.push(toWorld(f, p.x, p.y)); for (const e of sk.ents) if (e.t === 'circle') for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) o.push(toWorld(f, sk.pts[e.o].x + x * e.r, sk.pts[e.o].y + y * e.r)); if (f === this.sketch?.frame) for (const c of sk.cons) if (c.pos) o.push(toWorld(f, ...c.pos)); }; const s = this.sketch, k = this.sketchData(); if (s && k) add(s.frame, k); else { for (const x of this.shownSketches()) add(x.frame, x.sk); if (this.doc) for (const x of this.refs()) if (x.f.type === 'helix') o.push(...x.pts.filter((_, i) => i % 6 === 0)); } return o; };
    bindGestures(el, this.viewer, { nav: () => this.sketch ? 'pan' : 'rotate', down: p => this.down(p), move: p => this.move(p), up: (p, m) => { if (this.dragging) { this.dragging = false; this.dropText(); return; } this.sketch?.up(p, m); }, cancel: () => { this.dragging = false; this.txt = null; this.viewer.shiftTool([0, 0, 0]); this.sketch?.cancel(); }, tap: (p, d) => this.tap(p, d), hover: p => this.onHover(p), long: p => this.long(p) });
  }

  // ---- documents
  async newPart() { const n = this.recent.map(r => /^Pièce(\d+)$/.exec(r.name)?.[1]).filter(Boolean).map(Number); this.load(newDoc('Pièce' + (Math.max(0, ...n) + 1)), new Map(), crypto.randomUUID()); }
  /** Relevé sur le terrain : esquisse vue de dessus, à l'échelle d'une pièce de bâtiment. */
  newSurvey() { const n = this.recent.map(r => /^Relevé(\d+)$/.exec(r.name)?.[1]).filter(Boolean).map(Number); this.load(newDoc('Relevé' + (Math.max(0, ...n) + 1)), new Map(), crypto.randomUUID()); requestAnimationFrame(async () => { await this.idle(); this.first = false; this.span = 2600; this.beginSketch({ k: 'std', p: 'top' }); this.span = 45; }); }
  private span = 45;
  load(doc: Doc, blobs: Map<string, Uint8Array>, id: string) {
    this.doc = doc; this.blobs = blobs; this.docId = id; this.past = []; this.future = []; this.snap = JSON.stringify(doc); this.kernel.setBlobs(blobs); this.meshes.clear(); this.res = null; this.sel = []; this.cmd = null; this.sketch = null; this.measure = null; this.section = null; this.pickPlane = false; this.after = null; this.tab = 'features'; this.screen = 'part'; this.dialog = null; this.first = true; this.dr = null; this.thumb = ''; this.display = null; this.notify();
    requestAnimationFrame(() => { this.viewer.setClip(null); this.viewer.setLook(this.style, doc.color); this.viewer.setMesh(null); this.syncPlanes(); this.viewer.goTo(VIEWS.iso.q, undefined, 0); this.rebuild(); });
  }
  private first = false;
  async openSaved(id: string) { const s = await getDoc(id); if (s) { this.load(s.doc, new Map(Object.entries(s.blobs)), s.id); this.thumb = s.thumb; } }
  async openExample() { const { default: d } = await import('../core/example.json'); this.load(JSON.parse(JSON.stringify(d)) as Doc, new Map(), crypto.randomUUID()); this.dirty(); }
  async importFile(name: string, data: Uint8Array) {
    const ext = name.split('.').pop()?.toLowerCase() ?? ''; const head = new TextDecoder().decode(data.slice(0, 64));
    if (ext === 'sldprt' || ext === 'sldasm' || ext === 'slddrw') { this.dialog = { k: 'confirm', title: 'Fichier SolidWorks natif', text: 'Le format .SLDPRT est fermé : seul SolidWorks peut le lire. Dans SolidWorks, faites Fichier > Enregistrer sous > STEP AP214 (*.step), puis ouvrez ce fichier .step ici.', ok: 'Compris', act: () => {} }; this.notify(); return; }
    if (data[0] === 0x50 && data[1] === 0x4b && !head.startsWith('ISO-10303')) { try { const { doc, blobs } = unpackProject(data); await this.leave(); this.load(doc, blobs, crypto.randomUUID()); this.dirty(); } catch (e) { this.toast((e as Error).message); } return; }
    if (!head.includes('ISO-10303-21')) { this.toast(ext === 'stl' || ext === '3mf' ? 'Un maillage (STL/3MF) ne peut pas redevenir une pièce modifiable. Utilisez un fichier STEP.' : 'Format non reconnu : ouvrez un fichier .step, .stp ou .atelier.'); return; }
    const d = newDoc(name.replace(/\.[^.]+$/, '')); await this.leave(); this.load(d, new Map(), crypto.randomUUID()); const blob = 'b' + ++d.n; this.blobs.set(blob, data); const f = newFeature('import', this.nid(), featureName(d, 'import'), { blob, file: name }) as FImport; d.features.splice(this.end(), 0, f); if (d.rollback !== null) d.rollback++; d.planes = false; this.first = true; this.commit(); this.rebuild();
  }
  /** Termine et enregistre la pièce ouverte avant d'en changer. */
  private async leave() { if (!this.doc) return; if (this.sketch) this.exitSketch(true); this.cmd = null; await this.save(); }
  async home() { await this.leave(); this.recent = await listDocs().catch(() => []); this.viewer.setMesh(null); this.set({ screen: 'home', doc: null, ctxBar: null, menu: null }); }
  private dirty() { clearTimeout(this.saveT); this.saveT = window.setTimeout(() => this.save(), 700); }
  async save() { clearTimeout(this.saveT); const d = this.doc; if (!d || (!d.features.length && !this.past.length)) return; if (this.screen === 'part' && !this.sketch && !this.cmd && this.display?.solids) this.thumb = this.viewer.thumb(); try { await putDoc({ id: this.docId, name: d.name, modified: Date.now(), doc: JSON.parse(JSON.stringify(d)), blobs: Object.fromEntries(this.blobs), thumb: this.thumb }); } catch (e) { console.error(e); this.toast('Enregistrement automatique impossible : exportez votre projet.'); } }

  // ---- historique
  nid() { return 'f' + ++this.doc!.n; }
  commit() { const s = JSON.stringify(this.doc); if (s === this.snap) return; this.past.push(this.snap); if (this.past.length > 200) this.past.shift(); this.snap = s; this.future = []; this.dirty(); this.notify(); }
  get canUndo() { return !!this.past.length; } get canRedo() { return !!this.future.length; }
  undo() { if (this.cmd) { this.cancelCmd(); return; } this.travel(this.past, this.future); } redo() { if (!this.cmd) this.travel(this.future, this.past); }
  private travel(a: string[], b: string[]) { const s = a.pop(); if (s === undefined) return; b.push(this.snap); this.snap = s; this.doc = JSON.parse(s); this.sel = []; this.dirty(); if (this.sketch) { if (!this.sketchData()) { this.sketch = null; this.tab = 'features'; this.rebuild(); } else { this.sketch.reset(); this.sketch.refresh(); } } else this.rebuild(); this.viewer.setLook(this.style, this.doc!.color); this.syncPlanes(); if (this.screen === 'drawing') this.refreshDrawing(); this.notify(); }

  // ---- reconstruction
  get active(): Feature[] { const d = this.doc!; return d.rollback === null ? d.features : d.features.slice(0, d.rollback); }
  private end() { return this.doc!.rollback ?? this.doc!.features.length; }
  /** Liste à calculer : pendant une édition, l'arbre s'arrête à la fonction éditée. */
  private plan(): { list: Feature[]; preview?: string } { const d = this.doc!; if (this.cmd) return { list: [...d.features.slice(0, this.cmd.index), this.cmd.f], preview: this.cmd.f.id }; if (this.sketch) return { list: d.features.slice(0, d.features.findIndex(f => f.id === this.sketchId) + 1), preview: this.sketchId }; return { list: this.active }; }
  rebuild() { this.want = true; this.pump(); }
  private async pump() {
    if (this.busy || !this.want || !this.doc || this.loading < 1) return; this.want = false; this.busy = true; const my = ++this.seq; const slow = window.setTimeout(() => { this.slow = true; this.notify(); }, 1200); this.notify();
    try {
      const { list, preview } = this.plan(); const r = await this.kernel.rebuild(JSON.parse(JSON.stringify(list)), { preview, known: [...this.meshes.keys()], draft: !!this.cmd && !this.cmd.final }); if (r.mesh) this.meshes.set(r.key, r.mesh); if (r.prevMesh) this.meshes.set(r.prevKey!, r.prevMesh); while (this.meshes.size > 10) this.meshes.delete(this.meshes.keys().next().value!);
      if (my === this.seq && this.doc) { this.res = r; this.show(); if (r.heap > 1600 && Date.now() - this.lastRestart > 60000) { this.lastRestart = Date.now(); this.want = true; await this.kernel.restart(); } }
    } catch (e) { this.toast((e as Error).message); } finally { clearTimeout(slow); this.busy = false; this.slow = false; this.notify(); if (this.want) this.pump(); }
  }
  private lastRestart = 0;
  /** Attend la fin des calculs en cours. */
  async idle() { while (this.busy || this.want) await new Promise(r => setTimeout(r, 30)); }
  async interrupt() { this.want = false; await this.kernel.restart(); if (this.cmd) this.toast('Calcul interrompu. Modifiez les valeurs ou annulez la fonction.'); }
  private show() {
    const r = this.res!, v = this.viewer; const cur = this.meshes.get(r.key) ?? null; const c = this.cmd; const mine = r.feats[r.feats.length - 1];
    if (c) {
      const prev = this.meshes.get(r.prevKey ?? r.key) ?? cur; c.err = mine?.error ?? mine?.warning; const m = c.final ? cur : prev; this.display = m; v.ghost = false; v.setMesh(m); if (c.final || mine?.error) v.setTool(null); else if (r.tool) { v.setTool({ mesh: r.tool.mesh, cut: r.tool.op === 'cut', top: c.f.type === 'text' }); if (c.isNew && !c.framed && !prev?.solids) { c.framed = true; const { min: a, max: b } = r.tool.mesh; v.goTo(null, [0, 1, 2, 3, 4, 5, 6, 7].map(i => [i & 1 ? a[0] : b[0], i & 2 ? a[1] : b[1], i & 4 ? a[2] : b[2]] as V3)); } } else if (cur && ['fillet', 'chamfer', 'shell'].includes(c.f.type)) { const F = cur.faces.map((f, i) => f.n.startsWith(c.f.id + ':') ? i : -1).filter(i => i >= 0); v.setTool(F.length ? { mesh: cur, faces: F, cut: c.f.type === 'shell' } : null); } else if (cur && prev && !mine?.error && this.bodyPreview(c.f, cur, prev)) { /* aperçu posé */ } else { v.setTool(null); const hx = c.f.type === 'helix' && !c.framed && mine?.curve; if (hx) { c.framed = true; v.goTo(null, [...hx, ...(prev?.solids ? v.bounds() : [])]); } }
    } else { this.display = cur; v.setTool(null); v.setMesh(cur); }
    if (this.sketch) { this.sketch.loadModel(); }
    if (this.first) { this.first = false; if (cur?.solids) v.goTo(null); } this.applyClip(); this.syncPlanes(); this.marks(); if (this.measure) this.runMeasure();
  }
  /** Aperçu des fonctions qui agissent sur des corps entiers. */
  private bodyPreview(f: Feature, cur: MeshData, prev: MeshData): boolean {
    const v = this.viewer; if (['draft', 'scale', 'move', 'combine'].includes(f.type)) { if (cur === prev) return false; const key = (x: MeshData['faces'][0]) => x.n + x.p.map(c => c.toFixed(3)) + x.area.toFixed(3), had = new Set(prev.faces.map(key)), F = cur.faces.map((x, i) => had.has(key(x)) ? -1 : i).filter(i => i >= 0); v.setTool({ mesh: cur, faces: f.type === 'draft' || f.type === 'move' ? F : undefined }); return true; }
    if (f.type === 'delbody') { const pick = new Set(f.bodiesRef.map(r => prev.faces[this.findFace(r)]?.solid)), F = prev.faces.map((x, i) => pick.has(x.solid) !== f.keep ? i : -1).filter(i => i >= 0); v.setTool(F.length ? { mesh: prev, faces: F, cut: true } : null); return true; }
    if (f.type === 'split') { v.setTool({ mesh: cur, faces: cur.faces.map((x, i) => x.solid % 2 ? i : -1).filter(i => i >= 0) }); return true; } return false;
  }
  featRes(id: string) { return this.res?.feats.find(f => f.id === id); }
  frameOf(p: PlaneRef): Frame | null { if (p.k === 'std') return STD[p.p]; if (p.k === 'feat') return this.featRes(p.id)?.frame ?? null; const i = this.findFace(p.ref); const m = this.display?.faces[i]; if (!m?.nrm) return null; return frameFromNormal(m.p, m.nrm); }

  // ---- correspondance référence → maillage affiché
  findFace(r: FaceRef) { const F = this.display?.faces ?? []; let b = -1, d = Infinity; F.forEach((f, i) => { if (f.n === r.n) { const x = dist(f.p, r.p); if (x < d) { d = x; b = i; } } }); return b; }
  findEdge(r: EdgeRef) { const E = this.display?.edges ?? []; let b = -1, d = Infinity; const k = [...r.f].sort().join('|'); E.forEach((e, i) => { if ([...e.f].sort().join('|') === k) { const x = dist(e.m, r.m); if (x < d) { d = x; b = i; } } }); return b; }
  findVertex(r: VertexRef) { const V = this.display?.verts ?? []; let b = -1, d = Infinity; V.forEach((e, i) => { const x = dist(e.m, r.m); if (x < d) { d = x; b = i; } }); return d < 1e-2 ? b : -1; }
  refOf(h: Hit): Sel { const m = this.display!; if (h.k === 'face') { const f = m.faces[h.i]; return { k: 'face', ref: { n: f.n, p: f.p, t: f.t } }; } if (h.k === 'edge') { const e = m.edges[h.i]; return { k: 'edge', ref: { f: e.f, m: e.m, t: e.t } }; } if (h.k === 'vertex') { const v = m.verts[h.i]; return { k: 'vertex', ref: { f: v.f, m: v.m } }; } return { k: 'plane', id: h.id }; }
  /** Fonction à l'origine d'une face. */
  owner(n: string): Feature | undefined { const id = n.split(':')[0].split('.')[0].split('/')[0]; return this.doc?.features.find(f => f.id === id); }
  labelOf(s: Sel): string { if (s.k === 'plane') return this.planeName(s.id); if (s.k === 'feature') return this.doc?.features.find(f => f.id === s.id)?.name ?? '?'; if (s.k === 'vertex') return 'Sommet'; if (s.k === 'edge') { const e = this.display?.edges[this.findEdge(s.ref)]; return e ? (e.t === 'circle' ? 'Arête circulaire' : e.t === 'line' ? 'Arête' : 'Arête courbe') : 'Arête introuvable'; } const f = this.display?.faces[this.findFace(s.ref)]; return f ? (f.t === 'plane' ? 'Face plane' : f.t === 'cyl' ? 'Face cylindrique' : 'Face') : 'Face introuvable'; }
  planeName(id: string) { return STD_NAMES[id as StdPlane] ?? this.doc?.features.find(f => f.id === id)?.name ?? 'Plan'; }
  planeRef(id: string): PlaneRef { return id in STD ? { k: 'std', p: id as StdPlane } : { k: 'feat', id }; }
  marks() {
    const g = { faces: [] as number[], edges: [] as number[], verts: [] as number[] }; const add = (s: Sel) => { if (s.k === 'face') g.faces.push(this.findFace(s.ref)); else if (s.k === 'edge') g.edges.push(this.findEdge(s.ref)); else if (s.k === 'vertex') g.verts.push(this.findVertex(s.ref)); else if (s.k === 'feature') this.display?.faces.forEach((f, i) => { if (this.owner(f.n)?.id === s.id) g.faces.push(i); }); };
    for (const s of this.measure ? this.measure.sel : this.cmd ? this.cmdSel() : this.sel) add(s); let h = null; if (this.hover) { const x = this.hover; h = { faces: x.k === 'face' ? [x.i] : [], edges: x.k === 'edge' ? [x.i] : [], verts: x.k === 'vertex' ? [x.i] : [] }; } const c = this.cmd?.f.type; const soft = !this.cmd?.final && this.viewer.hasTool && (c === 'text' || c === 'thread'); this.viewer.setMarks([soft ? { ...g, opacity: 0.16 } : g], h);
  }
  cmdSel(): Sel[] { const f = this.cmd!.f as any; const o: Sel[] = []; const F = (r?: FaceRef | null) => r && o.push({ k: 'face', ref: r }), A = (a?: AxisRef | null) => { if (a?.k === 'edge') o.push({ k: 'edge', ref: a.ref }); if (a?.k === 'face') o.push({ k: 'face', ref: a.ref }); }, P = (p?: PlaneRef | null) => { if (p?.k === 'face') F(p.ref); }; for (const r of f.faces ?? []) F(r); for (const r of f.edges ?? []) o.push({ k: 'edge', ref: r }); F(f.end === 'upto' ? f.upto : null); A(f.dir); A(f.dir2); A(f.axis?.k ? f.axis : null); P(f.plane); P(f.base); P(f.neutral); P(f.p1); P(f.p2); for (const v of f.verts ?? []) o.push({ k: 'vertex', ref: v }); for (const r of [f.main, ...f.bodiesRef ?? []]) if (r) { const M = this.display?.faces ?? [], b = M[this.findFace(r)]?.solid; for (const m of M) if (m.solid === b) F({ n: m.n, p: m.p, t: m.t }); } for (const id of f.seeds ?? []) o.push({ k: 'feature', id }); return o; }
  syncPlanes() {
    const d = this.doc; if (!d) return; const m = this.display; const half = Math.max(35, m?.solids ? Math.max(...[0, 1, 2].flatMap(i => [Math.abs(m.min[i]), Math.abs(m.max[i])])) * 1.15 : 50); const it: PlaneItem[] = []; const need = this.pickPlane || (this.cmd && ACCEPT[this.cmd.field]?.plane); 
    if (!this.sketch && (need || (d.planes && !this.cmd))) for (const k of ['front', 'top', 'right'] as const) it.push({ id: k, name: STD_NAMES[k], frame: STD[k], half });
    if (!this.sketch) for (const f of this.plan().list) if (f.type === 'plane' && (need || !f.hidden || f.id === this.cmd?.f.id)) { const fr = this.featRes(f.id)?.frame; if (fr) it.push({ id: f.id, name: f.name, frame: fr, half: half * 0.8 }); }
    const s = this.sel.flatMap(s => s.k === 'plane' ? [s.id] : s.k === 'feature' ? [s.id] : []); const c = this.cmd?.f as any; for (const p of [c?.plane, c?.base, c?.neutral, c?.p1, c?.p2]) if (p?.k === 'std') s.push(p.p); else if (p?.k === 'feat') s.push(p.id); this.viewer.setPlanes(it, s, this.hover?.k === 'plane' ? this.hover.id : '');
  }

  // ---- gestes
  private filter(): PickFilter { if (this.pickPlane) return { face: true, plane: true }; if (this.cmd) { const a = ACCEPT[this.cmd.field]; return a ? { face: a.face, edge: a.edge, vertex: a.vertex, plane: a.plane } : {}; } if (this.measure) return { face: true, edge: true, vertex: true }; return { face: true, edge: true, vertex: true, plane: true }; }
  private down(p: PInfo): boolean { this.ctxBar = null; if (this.orient) this.set({ orient: false }); if (this.menu) { this.menu = null; this.notify(); } if (this.handle && Math.hypot(p.x - this.handle.b[0], p.y - this.handle.b[1]) < (p.type === 'touch' ? 34 : 20)) { this.dragging = true; return true; } if (this.grabText(p)) { this.dragging = true; return true; } return this.sketch?.down(p) ?? false; }
  private move(p: PInfo) { if (this.dragging) { if (this.txt) this.dragText(p); else this.dragHandle(p); } else this.sketch?.move(p); }
  private onHover(p: PInfo | null) { if (this.sketch) { this.sketch.hover(p); return; } const h = p ? this.viewer.pick(p.x, p.y, this.filter(), p.tol) : null; const same = h?.k === this.hover?.k && (h as any)?.i === (this.hover as any)?.i && (h as any)?.id === (this.hover as any)?.id; this.hover = h; if (!same) { this.marks(); if (this.viewer.planes.length) this.syncPlanes(); } }
  private triad(p: PInfo) { return Math.hypot(p.x - 46, p.y - (this.viewer.h - 46)) < 40; }
  private lastX = 0;
  private tap(p: PInfo, dbl: boolean) {
    this.lastX = p.x; this.hover = null; if (this.triad(p)) { const V = this.viewer; const c = [['right', [1, 0, 0]], ['top', [0, 1, 0]], ['front', [0, 0, 1]]] as [string, V3][]; let b = 24, k = ''; for (const [n, d] of c) { const o = V.project([0, 0, 0]), q = V.project(d); const x = 46 + (q[0] - o[0]) / V.zoom * 34, y = V.h - 46 + (q[1] - o[1]) / V.zoom * 34, e = Math.hypot(x - p.x, y - p.y); if (e < b) { b = e; k = n; } } if (!this.sketch) V.goTo(VIEWS[k || 'iso'].q); return; }
    if (this.sketch) { this.sketch.tap(p, dbl); return; } const h = this.viewer.pick(p.x, p.y, this.filter(), p.tol);
    if (this.cmd) { this.cmdTap(p, h); return; } if (this.pickPlane) { if (h) this.planePicked(h); return; }
    if (this.measure) { if (h) { const s = this.refOf(h), m = this.measure.sel, j = JSON.stringify(s); this.measure.sel = m.some(x => JSON.stringify(x) === j) ? m.filter(x => JSON.stringify(x) !== j) : m.length > 1 ? [s] : [...m, s]; } else this.measure.sel = []; this.marks(); this.runMeasure(); return; }
    if (!h) { const s = this.sketchAt(p) ?? this.refAt(p, 'axis') ?? this.refAt(p, 'helix'); this.sel = s ? [{ k: 'feature', id: s }] : []; if (dbl && !s) this.viewer.goTo(null); this.marks(); this.syncPlanes(); this.notify(); return; }
    const s = this.refOf(h); const id = JSON.stringify(s); this.sel = p.add ? (this.sel.some(x => JSON.stringify(x) === id) ? this.sel.filter(x => JSON.stringify(x) !== id) : [...this.sel, s]) : [s]; this.ctxBar = { x: p.x, y: p.y }; if (dbl && s.k === 'face') { const f = this.owner(s.ref.n); if (f && f.type !== 'import') { this.edit(f.id); return; } } this.marks(); this.syncPlanes(); this.notify();
  }
  private long(p: PInfo) { if (this.cmd || this.pickPlane) return; if (this.sketch) { const k = this.sketch; if (k.escape()) return; return; } const h = this.viewer.pick(p.x, p.y, { face: true, edge: true, plane: true }, p.tol); if (!h) return; const s = this.refOf(h); this.sel = [s]; this.marks(); const f = s.k === 'face' ? this.owner(s.ref.n) : s.k === 'plane' && !(s.id in STD) ? this.doc!.features.find(f => f.id === s.id) : undefined; if (f) this.featMenu(f, p.x, p.y); else { this.ctxBar = { x: p.x, y: p.y }; this.notify(); } }
  /** Esquisse visible sous le doigt. */
  private sketchAt(p: PInfo): string | null { for (const { f, frame, sk } of this.shownSketches()) { const q = this.viewer.onPlane(frame, p.x, p.y); if (!q) continue; for (const e of sk.ents) { const pts = e.t === 'point' ? [[sk.pts[e.p].x, sk.pts[e.p].y] as V2] : Sketcher.curve(sk, e, this.viewer.zoom); for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[i + 1] ?? a, dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l)) : 0; if (Math.hypot(a[0] + dx * t - q[0], a[1] + dy * t - q[1]) * this.viewer.zoom < p.tol) return f.id; } } } return null; }
  shownSketches(): { f: FSketch; frame: Frame; sk: Sketch }[] { const d = this.doc; if (!d || this.screen !== 'part') return []; const c = this.cmd?.f; const act = c ? uses(c) : []; const pick = this.cmd && ((ACCEPT[this.cmd.field]?.sketch || ACCEPT[this.cmd.field]?.line)); return this.plan().list.filter((f): f is FSketch => f.type === 'sketch').filter(f => act.includes(f.id) || (pick && !absorbedBy(d, f.id)) || (f.hidden === undefined ? !absorbedBy(d, f.id) : !f.hidden)).flatMap(f => { const r = this.featRes(f.id); return r?.frame && r.sk ? [{ f, frame: r.frame, sk: r.sk }] : []; }); }
  private drawSketches(c: CanvasRenderingContext2D) {
    if (this.screen !== 'part') return; const v = this.viewer; c.save(); c.lineCap = c.lineJoin = 'round';
    for (const { f, frame, sk } of this.shownSketches()) {
      const on = this.sel.some(s => s.k === 'feature' && s.id === f.id) || (this.cmd && uses(this.cmd.f).includes(f.id)); const T = (p: V2): V2 => { const q = v.project(toWorld(frame, p[0], p[1])); return [q[0], q[1]]; };
      for (const e of sk.ents) { if (e.ext && e.c) continue; if (e.t === 'point') { const q = T([sk.pts[e.p].x, sk.pts[e.p].y]); c.strokeStyle = on ? '#2f7fe6' : '#5f6871'; c.lineWidth = 1.8; c.beginPath(); c.moveTo(q[0] - 6, q[1]); c.lineTo(q[0] + 6, q[1]); c.moveTo(q[0], q[1] - 6); c.lineTo(q[0], q[1] + 6); c.stroke(); continue; } const a = this.cmd?.f as FRevolve | undefined; const ax = a?.type === 'revolve' && a.axis?.k === 'line' && a.axis.ent === e.id && a.axis.sketch === f.id; c.strokeStyle = ax ? '#c2408f' : on ? '#2f7fe6' : '#5f6871'; c.lineWidth = ax ? 3 : on ? 2.4 : 1.6; c.setLineDash(e.c ? [10, 4, 2, 4] : []); c.beginPath(); Sketcher.curve(sk, e, v.zoom).forEach((p, i) => { const q = T(p); i ? c.lineTo(...q) : c.moveTo(...q); }); c.stroke(); } c.setLineDash([]);
    } this.drawRefs(c); c.restore();
  }
  /** Axes de référence et hélices visibles : points à relier, dans l'espace. */
  private refs(): { f: Feature; pts: V3[] }[] {
    const d = this.doc!, m = this.display, R = m?.solids ? Math.hypot(...[0, 1, 2].map(i => m.max[i] - m.min[i])) * 0.62 : 45, C = m?.solids ? [0, 1, 2].map(i => (m.min[i] + m.max[i]) / 2) as V3 : [0, 0, 0] as V3; const act = this.cmd ? uses(this.cmd.f) : [];
    return this.plan().list.flatMap((f): { f: Feature; pts: V3[] }[] => { const r = this.featRes(f.id); if (f.type === 'axis' && r?.axis && (!f.hidden || f.id === this.cmd?.f.id)) { const { o, d: u } = r.axis, t = dot([C[0] - o[0], C[1] - o[1], C[2] - o[2]], u); return [{ f, pts: [t - R, t + R].map(k => [o[0] + u[0] * k, o[1] + u[1] * k, o[2] + u[2] * k] as V3) }]; } if (f.type === 'helix' && r?.curve && (f.id === this.cmd?.f.id || act.includes(f.id) || (f.hidden === undefined ? !absorbedBy(d, f.id) : !f.hidden))) return [{ f, pts: r.curve }]; return []; });
  }
  private drawRefs(c: CanvasRenderingContext2D) {
    const v = this.viewer, act = this.cmd ? uses(this.cmd.f) : []; for (const { f, pts } of this.refs()) { const on = this.sel.some(s => s.k === 'feature' && s.id === f.id) || f.id === this.cmd?.f.id || act.includes(f.id); c.strokeStyle = on ? '#2f7fe6' : f.type === 'axis' ? '#8a6d1c' : '#5f6871'; c.lineWidth = on ? 2.4 : 1.6; c.setLineDash(f.type === 'axis' ? [12, 4, 2, 4] : []); c.beginPath(); pts.forEach((p, i) => { const q = v.project(p); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); c.stroke(); } c.setLineDash([]);
  }
  private refAt(p: PInfo, type: FeatureType): string | null { const v = this.viewer; for (const { f, pts } of this.refs()) { if (f.type !== type) continue; const q = pts.map(x => v.project(x)); for (let i = 1; i < q.length; i++) { const a = q[i - 1], b = q[i], dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / l)); if (Math.hypot(a[0] + dx * t - p.x, a[1] + dy * t - p.y) < p.tol) return f.id; } } return null; }

  // ---- poignée de profondeur
  private drawHandle(c: CanvasRenderingContext2D) {
    this.handle = null; const f = this.cmd?.f; if (f?.type !== 'extrude' || (f.end !== 'blind' && f.end !== 'mid')) return; const r = this.featRes(f.sketch); if (!r?.frame || !r.sk) return; const P = Object.entries(r.sk.pts).filter(([k]) => k !== 'O').map(([, p]) => p); if (!P.length) return; const cx = (Math.min(...P.map(p => p.x)) + Math.max(...P.map(p => p.x))) / 2, cy = (Math.min(...P.map(p => p.y)) + Math.max(...P.map(p => p.y))) / 2; const s = (f.op === 'cut' ? -1 : 1) * (f.reverse ? -1 : 1), d = f.end === 'mid' ? f.depth / 2 : f.depth; const o = toWorld(r.frame, cx, cy), dir = r.frame.z.map(x => x * s) as V3; const a = this.viewer.project(o), b0 = this.viewer.project([o[0] + dir[0] * d, o[1] + dir[1] * d, o[2] + dir[2] * d]); const u = this.viewer.project([o[0] + dir[0], o[1] + dir[1], o[2] + dir[2]]); let ux = u[0] - a[0], uy = u[1] - a[1]; const l = Math.hypot(ux, uy); if (l < this.viewer.zoom * 0.08) return; ux /= l; uy /= l; const b: V2 = [b0[0] + ux * 26, b0[1] + uy * 26]; this.handle = { a: [a[0], a[1]], b, dir, o };
    c.save(); c.strokeStyle = '#7a6200'; c.lineWidth = 7; c.lineCap = 'round'; c.beginPath(); c.moveTo(b0[0], b0[1]); c.lineTo(b[0], b[1]); c.stroke(); c.strokeStyle = '#f5d33a'; c.lineWidth = 4; c.stroke(); c.fillStyle = this.dragging ? '#ffb300' : '#f5d33a'; c.strokeStyle = '#7a6200'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(b[0] + ux * 16, b[1] + uy * 16); c.lineTo(b[0] - uy * 10, b[1] + ux * 10); c.lineTo(b[0] + uy * 10, b[1] - ux * 10); c.closePath(); c.fill(); c.stroke(); c.restore();
  }
  private dragHandle(p: PInfo) { const h = this.handle, f = this.cmd?.f; if (!h || f?.type !== 'extrude') return; const v = this.viewer, a = v.project(h.o), u = v.project([h.o[0] + h.dir[0], h.o[1] + h.dir[1], h.o[2] + h.dir[2]]), ux = u[0] - a[0], uy = u[1] - a[1], l2 = ux * ux + uy * uy, l = Math.sqrt(l2); let d = ((p.x - ux / l * 26 - a[0]) * ux + (p.y - uy / l * 26 - a[1]) * uy) / l2; const px = 1 / l; const step = px > 2 ? 10 : px > 0.8 ? 5 : px > 0.2 ? 1 : px > 0.08 ? 0.5 : 0.1; if (f.end === 'mid') d = Math.abs(d * 2); d = Math.round(d / step) * step; const rev = d < 0; d = Math.max(step, +Math.abs(d).toFixed(3)); this.patch(rev ? { depth: d, reverse: !f.reverse } : { depth: d }); }

  // ---- texte déplacé au doigt
  private txt: { p0: V2; x: number; y: number; nx: number; ny: number; snap: [boolean, boolean] } | null = null;
  private textFrame() { const f = this.cmd?.f; if (f?.type !== 'text') return null; const r = this.featRes(f.id); if (!r?.frame || !r.box || r.error) return null; return { f, frame: r.frame, box: r.box }; }
  /** Centre de la face qui porte le texte, dans le repère de la face. */
  private textHome(f: { plane: PlaneRef | null }, frame: Frame): V2 { if (f.plane?.k !== 'face') return [0, 0]; const m = this.display?.faces[this.findFace(f.plane.ref)]; const q = toLocal(frame, m?.p ?? f.plane.ref.p); return [q[0], q[1]]; }
  private grabText(p: PInfo): boolean { const t = this.textFrame(); if (!t) return false; const q = this.viewer.onPlane(t.frame, p.x, p.y); if (!q) return false; const a = -t.f.angle * Math.PI / 180, dx = q[0] - t.f.x, dy = q[1] - t.f.y, u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a), m = (p.type === 'touch' ? 16 : 6) / this.viewer.zoom; if (u < t.box[0][0] - m || u > t.box[1][0] + m || v < t.box[0][1] - m || v > t.box[1][1] + m) return false; this.txt = { p0: q, x: t.f.x, y: t.f.y, nx: t.f.x, ny: t.f.y, snap: [false, false] }; return true; }
  private dragText(p: PInfo) { const t = this.textFrame(), d = this.txt; if (!t || !d) return; const q = this.viewer.onPlane(t.frame, p.x, p.y); if (!q) return; const px = 1 / this.viewer.zoom, st = px > 0.8 ? 5 : px > 0.15 ? 1 : px > 0.05 ? 0.5 : 0.1, h = this.textHome(t.f, t.frame); const one = (v: number, c: number): [number, boolean] => Math.abs(v - c) < 9 * px ? [+c.toFixed(4), true] : [+(Math.round(v / st) * st).toFixed(3), false]; const [x, sx] = one(d.x + q[0] - d.p0[0], h[0]), [y, sy] = one(d.y + q[1] - d.p0[1], h[1]); d.nx = x; d.ny = y; d.snap = [sx, sy]; const a = toWorld(t.frame, d.x, d.y), b = toWorld(t.frame, x, y); this.viewer.shiftTool([b[0] - a[0], b[1] - a[1], b[2] - a[2]]); }
  private dropText() { const d = this.txt; this.txt = null; if (d && (d.nx !== d.x || d.ny !== d.y)) this.patch({ x: d.nx, y: d.ny }); else this.viewer.draw(); }
  centerText() { const t = this.textFrame(); if (t) { const h = this.textHome(t.f, t.frame); this.patch({ x: +h[0].toFixed(4) || 0, y: +h[1].toFixed(4) || 0 }); } }
  private drawText(c: CanvasRenderingContext2D) {
    const t = this.textFrame(); if (!t || this.cmd!.final) return; const d = this.txt, x = d?.nx ?? t.f.x, y = d?.ny ?? t.f.y, a = t.f.angle * Math.PI / 180, V = this.viewer, m = 7 / V.zoom; const P = (u: number, v: number): V2 => { const q = V.project(toWorld(t.frame, x + u * Math.cos(a) - v * Math.sin(a), y + u * Math.sin(a) + v * Math.cos(a))); return [q[0], q[1]]; };
    const [[x0, y0], [x1, y1]] = t.box; c.save(); c.strokeStyle = '#2f7fe6'; c.lineWidth = 1.6; c.setLineDash([6, 4]); c.beginPath(); [[x0 - m, y0 - m], [x1 + m, y0 - m], [x1 + m, y1 + m], [x0 - m, y1 + m]].forEach(([u, v], i) => { const q = P(u, v); i ? c.lineTo(...q) : c.moveTo(...q); }); c.closePath(); c.stroke();
    if (d) { const h = this.textHome(t.f, t.frame), L = 4e3 / V.zoom, W = (u: number, v: number): V2 => { const q = V.project(toWorld(t.frame, u, v)); return [q[0], q[1]]; }; c.setLineDash([]); c.strokeStyle = '#c2408f'; c.lineWidth = 1.2; c.beginPath(); if (d.snap[0]) { c.moveTo(...W(h[0], h[1] - L)); c.lineTo(...W(h[0], h[1] + L)); } if (d.snap[1]) { c.moveTo(...W(h[0] - L, h[1])); c.lineTo(...W(h[0] + L, h[1])); } c.stroke(); }
    c.restore();
  }

  // ---- commandes (PropertyManager)
  patch(p: Record<string, any>) { if (!this.cmd) return; Object.assign(this.cmd.f, p); this.rebuild(); this.viewer.draw(); this.syncPlanes(); this.notify(); }
  focus(field: string) { if (!this.cmd) return; this.cmd.field = this.cmd.field === field ? '' : field; this.syncPlanes(); this.viewer.draw(); this.notify(); }
  private lastSketch(): string { const d = this.doc!; const s = this.sel.find(s => s.k === 'feature' && d.features.find(f => f.id === s.id)?.type === 'sketch'); if (s) return (s as any).id; const l = this.active.filter(f => f.type === 'sketch' && !f.suppressed && !absorbedBy(d, f.id)); return l.length ? l[l.length - 1].id : ''; }

  last: { type: FeatureType; op: Op } | null = null;
  /** Entrée : relance la dernière commande, comme dans SolidWorks. */
  again() { if (this.last && !this.cmd && !this.sketch) this.start(this.last.type, this.last.op); }
  /** Lance une fonction ; demande d'abord un plan s'il manque une esquisse. */
  start(type: FeatureType, op: Op = 'boss') {
    if (!this.doc) return; if (this.cmd) { this.toast('Terminez ou annulez d’abord la fonction en cours.'); return; } this.ctxBar = null; this.measure = null; this.last = { type, op }; const needs = ['extrude', 'revolve', 'hole', 'helix'].includes(type);
    if (this.sketch) { const id = this.sketchId; if (type === 'sketch') { this.exitSketch(true); return; } if (!this.exitSketch(true) && needs) return; if (needs) { this.open(type, op, id); return; } }
    if (type === 'sketch') { this.after = null; this.beginSketch(); return; } if (needs) { const s = this.lastSketch(); if (!s) { this.after = { type, op }; this.beginSketch(); return; } this.open(type, op, s); return; } this.open(type, op, '');
  }
  private open(type: FeatureType, op: Op, sketch: string) {
    const d = this.doc!; const over: any = {}; let field = ''; const faces = this.sel.flatMap(s => s.k === 'face' ? [s.ref] : []), edges = this.sel.flatMap(s => s.k === 'edge' ? [s.ref] : []); const planes = this.sel.flatMap((s): PlaneRef[] => s.k === 'plane' ? [this.planeRef(s.id)] : s.k === 'face' && s.ref.t === 'plane' ? [{ k: 'face', ref: s.ref }] : []); const seeds = this.sel.flatMap(s => s.k === 'feature' ? [s.id] : []).filter(id => SEEDS.includes(d.features.find(f => f.id === id)!.type)); const body = !!this.display?.solids;
    if (type === 'extrude') { Object.assign(over, { op, sketch }); if (op === 'cut') { over.end = 'through'; } } if (type === 'revolve') { Object.assign(over, { op, sketch }); const sk = this.sketchOf(sketch)?.sk ?? this.featRes(sketch)?.sk; const l = sk?.ents.filter(e => e.t === 'line' && e.c && !e.ext) ?? []; if (l.length === 1) over.axis = { k: 'line', sketch, ent: l[0].id }; field = l.length === 1 ? '' : 'axis'; }
    if (type === 'hole') Object.assign(over, { sketch }); if (type === 'sweep' || type === 'loft') { over.op = op; const s = this.active.filter(f => f.type === 'sketch' && !absorbedBy(d, f.id)).map(f => f.id); if (type === 'sweep') { const hx = this.active.filter(f => f.type === 'helix' && !absorbedBy(d, f.id)).pop()?.id, lone = s.length === 1 && !hx && !findRegions(this.sketchOf(s[0])!.sk).regions.length; if (hx || lone) Object.assign(over, { sketch: hx ? s[0] ?? '' : '', path: hx ?? s[0], round: !s[0] || lone }); else { over.sketch = s[0] ?? ''; over.path = s[1] ?? ''; field = !s[0] ? 'sketch' : !s[1] ? 'path' : ''; } } else { over.sketches = s; field = 'sketches'; } if (s.length < 2 && !over.path) this.toast(type === 'sweep' ? 'Il faut deux esquisses : le profil et la trajectoire.' : 'Il faut au moins deux esquisses sur des plans différents.'); }
    if (['fillet', 'chamfer', 'shell', 'thread', 'linear', 'circular', 'mirror', 'draft', 'scale', 'combine', 'move', 'delbody', 'split', 'skpat'].includes(type) && !body) { this.toast('Créez d’abord un volume (Bossage extrudé).'); return; }
    if (type === 'fillet' || type === 'chamfer') { over.edges = edges; over.faces = faces; field = 'edges'; } if (type === 'shell') { over.faces = faces; field = 'faces'; } if (type === 'mirror') { over.seeds = seeds; over.plane = planes[0] ?? null; field = over.plane ? 'seeds' : 'plane'; if (!seeds.length) over.bodies = true; } if (type === 'linear' || type === 'circular') { over.seeds = seeds; const a: AxisRef | null = edges[0] ? { k: 'edge', ref: edges[0] } : null; if (type === 'linear') over.dir = a; else over.axis = a; field = a ? 'seeds' : type === 'linear' ? 'dir' : 'axis'; } if (type === 'plane') { over.base = planes[0] ?? null; field = planes[0] ? '' : 'base'; }
    if (type === 'thread') { over.faces = faces.filter(r => this.cylOf(r)); if (over.faces.length) Object.assign(over, this.threadGuess(over.faces[0])); field = 'faces'; if (faces.length && !over.faces.length) this.toast('Choisissez une face cylindrique : tige ou trou.'); }
    if (type === 'text') { over.op = body ? op : 'boss'; over.plane = planes[0] ?? null; if (planes[0]) Object.assign(over, this.textAt(planes[0])); field = planes[0] ? '' : 'plane'; op = over.op; }
    const bodies = faces.filter((r, i) => faces.findIndex(q => this.solidOf(q) === this.solidOf(r)) === i); if ((type === 'combine' || type === 'delbody') && (this.display?.solids ?? 0) < 2) { this.toast('La pièce n’a qu’un seul corps. Décochez « Fusionner le résultat » dans une fonction, ou utilisez « Fractionner ».'); return; }
    if ((type === 'extrude' || type === 'revolve') && sketch) { const k = this.sketchOf(sketch)?.sk; if (k && !findRegions(k).regions.length && k.ents.some(e => !e.c && e.t !== 'point')) { over.thin = { side: 'one', t1: 2, t2: 2, flip: false }; this.toast('Contour ouvert : extrusion en fonction mince.'.replace('extrusion', type === 'revolve' ? 'révolution' : 'extrusion')); } }
    if (type === 'helix') over.sketch = sketch; if (type === 'draft') { over.neutral = planes[0] ?? null; over.faces = planes[0] ? faces.slice(1) : []; field = planes[0] ? 'faces' : 'neutral'; } if (type === 'combine' || type === 'move' || type === 'delbody') { over.bodiesRef = bodies; field = 'bodiesRef'; } if (type === 'split') { over.plane = planes[0] ?? null; field = planes[0] ? '' : 'plane'; }
    if (type === 'skpat') { const s = this.active.filter(f => f.type === 'sketch' && !f.suppressed && !absorbedBy(d, f.id) && this.sketchOf(f.id)!.sk.ents.some(e => e.t === 'point' && !e.c)).pop(); over.seeds = seeds; over.sketch = s?.id ?? ''; field = s ? 'seeds' : 'sketch'; if (!s) this.toast('Il faut une esquisse avec des points : un par occurrence.'); }
    if (type === 'axis') { const verts = this.sel.flatMap(s => s.k === 'vertex' ? [s.ref] : []); if (planes.length > 1) Object.assign(over, { kind: 'planes', p1: planes[0], p2: planes[1] }); else if (verts.length > 1) Object.assign(over, { kind: 'points', verts: verts.slice(0, 2) }); else { over.axis = edges[0] ? { k: 'edge', ref: edges[0] } : faces[0] && this.cylOf(faces[0]) ? { k: 'face', ref: faces[0] } : null; field = over.axis ? '' : 'axis'; } }
    const f = newFeature(type, this.nid(), featureName(d, type, op === 'cut' && 'op' in over), over); this.cmd = { f, isNew: true, index: this.end(), field, final: false }; this.sel = []; this.panel = true; this.section && this.applyClip(); this.rebuild(); this.marks(); this.syncPlanes(); this.notify();
  }
  private solidOf(r: FaceRef) { return this.display?.faces[this.findFace(r)]?.solid ?? -1; }
  private cylOf(r: FaceRef) { const m = this.display?.faces[this.findFace(r)]; return m?.t === 'cyl' ? m : null; }
  /** Taille de filet la plus proche du cylindre touché. */
  private threadGuess(r: FaceRef) { const m = this.cylOf(r); if (!m) return {}; const size = threadFor(m.r! * 2, !!m.inner), [dia, pitch] = THREADS[size]; return { size, dia, pitch }; }
  private textAt(p: PlaneRef): { x: number; y: number } { const fr = this.frameOf(p); if (!fr) return { x: 0, y: 0 }; const h = this.textHome({ plane: p }, fr); return { x: +h[0].toFixed(4) || 0, y: +h[1].toFixed(4) || 0 }; }
  edit(id: string) { const d = this.doc!; if (this.cmd) { this.toast('Terminez d’abord la fonction en cours.'); return; } const i = d.features.findIndex(f => f.id === id); if (i < 0) return; const f = d.features[i]; if (f.type === 'sketch') { this.editSketch(id); return; } if (f.type === 'import') { this.toast('Une pièce importée n’a pas de paramètres : ajoutez des fonctions par-dessus.'); return; } if (this.sketch) this.exitSketch(true); this.ctxBar = null; this.menu = null; this.sel = []; this.cmd = { f: JSON.parse(JSON.stringify(f)), isNew: false, index: i, field: '', final: false }; this.panel = true; this.rebuild(); this.notify(); }
  okCmd() {
    const c = this.cmd, d = this.doc!; if (!c) return; const r = this.featRes(c.f.id); if (this.busy || this.want) { this.pendingOk = true; const t = () => { if (!this.pendingOk) return; if (this.busy || this.want) setTimeout(t, 60); else { this.pendingOk = false; this.okCmd(); } }; setTimeout(t, 60); return; }
    if (r?.error) { this.toast(r.error); return; } if (c.isNew) { d.features.splice(c.index, 0, c.f); if (d.rollback !== null) d.rollback++; } else d.features[c.index] = c.f; if (r?.warning) this.toast(r.warning); const flat = ['sketch', 'plane', 'axis', 'helix']; const first = c.isNew && !flat.includes(c.f.type) && !d.features.slice(0, c.index).some(f => !flat.includes(f.type)); if (first) d.planes = false; this.cmd = null; this.viewer.setTool(null); this.commit(); this.rebuild(); if (first) this.first = true; this.syncPlanes(); this.notify();
  }
  private pendingOk = false;
  cancelCmd() { if (!this.cmd) return; this.pendingOk = false; this.cmd = null; this.viewer.setTool(null); this.rebuild(); this.syncPlanes(); this.marks(); this.notify(); }
  private cmdTap(p: PInfo, h: Hit | null) {
    const c = this.cmd!, k = c.field, a = ACCEPT[k]; if (!a) return; if (a.sketch) { const near = { ...p, tol: p.tol * 1.3 }, s = (k === 'path' ? this.refAt(near, 'helix') : null) ?? this.sketchAt(near); if (s) this.cmdPick({ k: 'feature', id: s }); return; }
    if (a.region) { const id = (c.f as FExtrude).sketch, r = this.featRes(id); if (!r?.frame || !r.sk) return; const q = this.viewer.onPlane(r.frame, p.x, p.y); if (!q) return; this.toggleRegion(r.sk, q); return; }
    if (a.line) { const l = this.lineAt(p); if (l) { this.patch({ [k]: l }); this.advance(); return; } const x = this.refAt(p, 'axis'); if (x && x !== c.f.id) { this.cmdPick({ k: 'feature', id: x }); return; } } if (h) this.cmdPick(this.refOf(h));
  }
  private toggleRegion(sk: Sketch, q: V2) { const f = this.cmd!.f as FExtrude; const R = findRegions(sk).regions; const i = R.findIndex(r => inRegion(q, r)); if (i < 0) return; const on = new Set(f.regions.length ? pickRegions(R, f.regions) : []); on.has(i) ? on.delete(i) : on.add(i); this.patch({ regions: [...on].map(j => ({ k: R[j].key, p: R[j].inside })) }); }
  private lineAt(p: PInfo): AxisRef | null { for (const { f, frame, sk } of this.shownSketches()) { const q = this.viewer.onPlane(frame, p.x, p.y); if (!q) continue; for (const e of sk.ents) if (e.t === 'line') { const a = sk.pts[e.a], b = sk.pts[e.b], dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((q[0] - a.x) * dx + (q[1] - a.y) * dy) / l)); if (Math.hypot(a.x + dx * t - q[0], a.y + dy * t - q[1]) * this.viewer.zoom < p.tol) return { k: 'line', sketch: f.id, ent: e.id }; } } return null; }
  /** Range un élément choisi dans la zone de sélection active. */
  cmdPick(s: Sel) {
    const c = this.cmd!; const f = c.f as any, k = c.field; const toggle = (list: any[], x: any, key = (q: any) => JSON.stringify(q)) => list.some(q => key(q) === key(x)) ? list.filter(q => key(q) !== key(x)) : [...list, x]; const er = (q: any) => q.f.join('|') + q.m.map((v: number) => v.toFixed(4)).join(), fr = (q: any) => q.n + q.p.map((v: number) => v.toFixed(4)).join(); const idx = (id: string) => this.doc!.features.findIndex(f => f.id === id);
    switch (k) {
      case 'edges': if (s.k === 'edge') this.patch({ edges: toggle(f.edges, s.ref, er) }); else if (s.k === 'face') this.patch({ faces: toggle(f.faces, s.ref, fr) }); break; case 'faces': if (s.k === 'face') { if (f.type === 'thread' && !this.cylOf(s.ref)) { this.toast('Choisissez une face cylindrique : tige ou trou.'); break; } this.patch({ faces: toggle(f.faces, s.ref, fr), ...(f.type === 'thread' && !f.faces.length ? this.threadGuess(s.ref) : {}) }); } break;
      case 'upto': if (s.k === 'face') { this.patch({ upto: s.ref }); this.advance(); } break; case 'verts': if (s.k === 'vertex') this.patch({ verts: toggle(f.verts, s.ref, q => q.m.map((v: number) => v.toFixed(4)).join()).slice(-2) }); break; case 'main': if (s.k === 'face') { this.patch({ main: s.ref }); this.advance(); } break; case 'bodiesRef': if (s.k === 'face') { const b = this.solidOf(s.ref); this.patch({ bodiesRef: toggle(f.bodiesRef, s.ref, q => String(q === s.ref ? b : this.solidOf(q))) }); } break;
      case 'sketch': case 'path': if (s.k === 'feature' && (this.isSketch(s.id) || (k === 'path' && this.doc!.features[idx(s.id)]?.type === 'helix'))) { this.patch({ [k]: s.id }); this.advance(); } break; case 'sketches': if (s.k === 'feature' && this.isSketch(s.id)) this.patch({ sketches: toggle(f.sketches, s.id) }); break;
      case 'dir': case 'dir2': case 'axis': if (s.k === 'edge' || s.k === 'face') { this.patch({ [k]: { k: s.k, ref: s.ref } }); this.advance(); } else if (s.k === 'feature' && this.doc!.features[idx(s.id)]?.type === 'axis' && s.id !== f.id) { this.patch({ [k]: { k: 'feat', id: s.id } }); this.advance(); } break;
      case 'plane': case 'base': case 'neutral': case 'p1': case 'p2': if (s.k === 'plane') { this.patch({ [k]: this.planeRef(s.id), ...(f.type === 'text' ? { x: 0, y: 0 } : {}) }); this.advance(); } else if (s.k === 'face') { if (s.ref.t !== 'plane') { this.toast('Choisissez une face plane.'); break; } const pr: PlaneRef = { k: 'face', ref: s.ref }; this.patch({ [k]: pr, ...(f.type === 'text' ? this.textAt(pr) : {}) }); this.advance(); } else if (s.k === 'feature' && this.doc!.features[idx(s.id)]?.type === 'plane') { this.patch({ [k]: { k: 'feat', id: s.id } }); this.advance(); } break;
      case 'seeds': { const o = s.k === 'face' ? this.owner(s.ref.n) : s.k === 'feature' ? this.doc!.features[idx(s.id)] : undefined; if (!o || idx(o.id) >= c.index) break; if (!SEEDS.includes(o.type)) { this.toast(['sketch', 'plane', 'axis', 'helix'].includes(o.type) ? 'Choisissez une fonction qui crée ou enlève de la matière.' : 'Cette fonction ne se répète pas seule : cochez « Répéter le corps ».'); break; } this.patch({ seeds: toggle(f.seeds, o.id), bodies: false }); break; }
    } this.marks();
  }
  private isSketch(id: string) { return this.doc!.features.find(f => f.id === id)?.type === 'sketch'; }
  /** Passe à la prochaine zone obligatoire encore vide. */
  advance() { const c = this.cmd!, f = c.f as any; const order: Partial<Record<FeatureType, string[]>> = { sweep: ['sketch', 'path'], linear: ['dir', 'seeds'], circular: ['axis', 'seeds'], mirror: ['plane', 'seeds'], text: ['plane'], draft: ['neutral', 'faces'], split: ['plane'], skpat: ['sketch', 'seeds'], axis: f.kind === 'planes' ? ['p1', 'p2'] : f.kind === 'points' ? ['verts'] : ['axis'], combine: f.mode === 'sub' ? ['main', 'bodiesRef'] : ['bodiesRef'] }; const n = order[f.type as FeatureType]?.filter(k => !(f.round && k === 'sketch')).find(k => { const v = f[k]; return k === 'seeds' ? !f.bodies && !v.length : Array.isArray(v) ? v.length < (k === 'verts' ? 2 : 1) : !v; }); c.field = n ?? ''; this.syncPlanes(); this.viewer.draw(); this.notify(); }

  // ---- esquisse
  beginSketch(plane?: PlaneRef) {
    if (!plane) { const s = this.sel.find(s => s.k === 'plane' || (s.k === 'face' && s.ref.t === 'plane') || (s.k === 'feature' && this.doc!.features.find(f => f.id === s.id)?.type === 'plane')); if (!s) { this.pickPlane = true; this.sel = []; this.ctxBar = null; this.syncPlanes(); this.marks(); if (!this.display?.solids) this.viewer.goTo(VIEWS.iso.q); this.notify(); return; } plane = s.k === 'plane' ? this.planeRef(s.id) : s.k === 'face' ? { k: 'face', ref: s.ref } : { k: 'feat', id: (s as any).id }; }
    const d = this.doc!, frame = this.frameOf(plane); if (!frame) { this.toast('Choisissez un plan ou une face plane.'); return; } this.pickPlane = false; const f = newFeature('sketch', this.nid(), featureName(d, 'sketch'), { plane, sk: emptySketch() }); const entry = this.snap; d.features.splice(this.end(), 0, f); if (d.rollback !== null) d.rollback++; this.enterSketch(f.id, frame, true, entry);
  }
  planePicked(h: Hit | { k: 'planeId'; id: string }) { if (h.k === 'planeId') { this.beginSketch(this.planeRef(h.id)); return; } const s = this.refOf(h); if (s.k === 'face' && s.ref.t !== 'plane') { this.toast('Choisissez une face plane.'); return; } this.sel = [s]; this.beginSketch(); }
  editSketch(id: string) { if (this.sketch) this.exitSketch(true); const r = this.featRes(id); const f = this.sketchOf(id); if (!f) return; const fr = r?.frame ?? (f.plane.k === 'std' ? STD[f.plane.p] : null); if (!fr) { this.toast(r?.error ?? 'Le plan de cette esquisse est introuvable. Utilisez « Changer de plan ».'); return; } if (r?.sk) f.sk = JSON.parse(JSON.stringify(r.sk)); this.enterSketch(id, fr, false, this.snap); }
  private enterSketch(id: string, frame: Frame, isNew: boolean, entry: string) {
    this.sketchId = id; this.sketchNew = isNew; this.sketchEntry = entry; this.sel = []; this.ctxBar = null; this.menu = null; this.hover = null; this.measure = null; this.tab = 'sketch'; const f = this.sketchOf(id)!; this.sketch = new Sketcher({ viewer: this.viewer, sketchData: () => this.sketchOf(this.sketchId)?.sk ?? null, commit: () => this.commit(), changed: () => this.notify(), toast: m => this.toast(m), askDim: (title, value, unit, done, dr, remove) => { if (dr) { this.toast('Cote pilotée : sa valeur dépend des autres cotes. Suppr ou la corbeille l’efface.'); return; } const w = innerWidth, x = this.lastX + (w - this.viewer.w); this.ask = { title, value, unit, done: v => { done(v); this.keepInView(); }, remove, at: { x: x < w * 0.6 ? w - 390 : Math.max(8, x - 460), y: innerHeight / 2 - 150 } }; this.notify(); }, snapGrid: () => this.prefs.grid, showRelations: () => this.prefs.relations }, frame);
    this.commit(); this.viewer.ghost = true; this.rebuild(); this.syncPlanes(); this.marks(); const P = Object.values(f.sk.pts); const pts: V3[] = P.length > 1 ? P.map(p => toWorld(frame, p.x, p.y)) : []; const m = this.display; if (m?.solids) for (const i of [0, 1]) for (const j of [0, 1]) for (const k of [0, 1]) pts.push([[m.min, m.max][i][0], [m.min, m.max][j][1], [m.min, m.max][k][2]]); if (!pts.length) pts.push(toWorld(frame, -this.span, -this.span * 0.667), toWorld(frame, this.span, this.span * 0.667)); this.viewer.goTo(viewQuat(frame.z, frame.y), pts); if (isNew) this.sketch.setTool('line'); this.notify();
  }
  /** Recadre si une cote a poussé l'esquisse hors de l'écran. */
  private keepInView() { const s = this.sketch, k = this.sketchData(), v = this.viewer; if (s && k && Object.values(k.pts).some(p => { const q = v.project(toWorld(s.frame, p.x, p.y)); return q[0] < 0 || q[0] > v.w - 80 || q[1] < 52 || q[1] > v.h; })) v.goTo(null); }
  sketchOf(id: string) { return this.doc?.features.find((f): f is FSketch => f.id === id && f.type === 'sketch'); }
  sketchData(): Sketch | null { return this.sketchOf(this.sketchId)?.sk ?? null; }
  /** Quitte l'esquisse. Renvoie false si elle était vide (supprimée). */
  exitSketch(keep: boolean): boolean {
    const id = this.sketchId, sk = this.sketchData(); if (!this.sketch) return true; let ok = true; if (keep && sk) { Sketcher.tidy(sk); if (!sk.ents.length && this.sketchNew) { ok = false; keep = false; } else this.commit(); } if (!keep) { const cur = this.snap; if (cur !== this.sketchEntry) { this.past.push(cur); this.snap = this.sketchEntry; this.doc = JSON.parse(this.sketchEntry); this.future = []; this.dirty(); } }
    this.sketch = null; this.ask = null; this.tab = 'features'; this.viewer.ghost = false; this.rebuild(); this.syncPlanes(); const a = this.after; this.after = null; if (ok && keep && a) { this.open(a.type, a.op ?? 'boss', id); } else if (ok && keep) this.sel = [{ k: 'feature', id }]; const fr = this.featRes(id)?.frame; if (fr) this.viewer.goTo(VIEWS.iso.q, this.isoPts(sk, fr)); this.notify(); return ok;
  }
  private isoPts(sk: Sketch | null, f: Frame): V3[] | undefined { const o = this.display?.solids ? this.viewer.bounds() : []; if (sk) { for (const p of Object.values(sk.pts)) o.push(toWorld(f, p.x, p.y)); for (const e of sk.ents) for (const [x, y] of e.t === 'point' ? [] : Sketcher.curve(sk, e, 1)) o.push(toWorld(f, x, y)); } return o.length > 1 ? o : undefined; }
  skTool(t: SkTool) { if (!this.sketch) { this.toast('Ouvrez d’abord une esquisse : touchez « Esquisse » puis un plan.'); return; } this.sketch.setTool(t); }
  /** Suppr, au clavier comme au doigt : cote, relation, élément d'esquisse ou fonction. */
  erase() { if (this.sketch) { if (this.sketch.sel.length) this.sketch.removeSel(); else this.toast('Touchez d’abord la cote ou l’élément à supprimer.'); } else if (!this.cmd && this.sel[0]?.k === 'feature') this.remove(this.sel[0].id, true); }

  // ---- arbre
  toggle(id: string, k: 'suppressed' | 'hidden') { const f = this.doc!.features.find(f => f.id === id)!; if (k === 'hidden') { const vis = f.type === 'sketch' || f.type === 'helix' ? (f.hidden === undefined ? !absorbedBy(this.doc!, id) : !f.hidden) : !f.hidden; f.hidden = vis; } else f.suppressed = !f.suppressed; this.commit(); if (k === 'suppressed') this.rebuild(); else { this.syncPlanes(); this.viewer.draw(); } this.notify(); }
  dependents(id: string): Feature[] { const d = this.doc!; const out = new Set<string>([id]); for (const f of d.features) { const j = JSON.stringify(f); if (f.id !== id && [...out].some(x => j.includes(`"${x}"`) || j.includes(`"${x}:`) || j.includes(`"${x}.`))) out.add(f.id); } out.delete(id); return d.features.filter(f => out.has(f.id)); }
  remove(id: string, withSketch = false) { const d = this.doc!, f = d.features.find(f => f.id === id)!; const dep = this.dependents(id).filter(x => uses(x).includes(id) || JSON.stringify(x).includes(`"seeds":[`) && JSON.stringify((x as any).seeds ?? []).includes(id) || JSON.stringify(x).includes(`"k":"feat","id":"${id}"`)); const kill = new Set([id, ...dep.map(x => x.id)]); if (withSketch) for (const s of uses(f)) if (s && !d.features.some(x => !kill.has(x.id) && uses(x).includes(s))) kill.add(s); const go = () => { const n = d.rollback === null ? 0 : d.features.slice(0, d.rollback).filter(f => kill.has(f.id)).length; d.features = d.features.filter(f => !kill.has(f.id)); if (d.rollback !== null) { d.rollback -= n; if (d.rollback >= d.features.length) d.rollback = null; } this.sel = []; this.ctxBar = null; this.commit(); this.rebuild(); this.syncPlanes(); this.notify(); }; if (dep.length) { this.dialog = { k: 'confirm', title: `Supprimer ${f.name} ?`, text: `Ces éléments en dépendent et seront supprimés aussi : ${dep.map(x => x.name).join(', ')}.`, ok: 'Supprimer', act: go }; this.notify(); } else go(); }
  rollTo(n: number | null) { const d = this.doc!; d.rollback = n === null || n >= d.features.length ? null : Math.max(0, n); this.sel = []; this.commit(); this.rebuild(); this.syncPlanes(); }
  shift(id: string, dir: -1 | 1) { const d = this.doc!, i = d.features.findIndex(f => f.id === id), j = i + dir; if (j < 0 || j >= d.features.length) return; const [a, b] = dir < 0 ? [d.features[j], d.features[i]] : [d.features[i], d.features[j]]; if (JSON.stringify(b).includes(`"${a.id}"`) || JSON.stringify(b).includes(`"${a.id}:`)) { this.toast(`${b.name} dépend de ${a.name} : ordre impossible.`); return; } d.features.splice(j, 0, d.features.splice(i, 1)[0]); this.commit(); this.rebuild(); }
  rename(id: string | null, name: string) { name = name.trim(); if (!name) return; if (id === null) this.doc!.name = name; else { const f = this.doc!.features.find(f => f.id === id); if (f) f.name = name; } this.commit(); this.notify(); }
  featMenu(f: Feature, x: number, y: number) {
    const d = this.doc!, i = d.features.indexOf(f), sk = f.type === 'sketch', s = uses(f).filter(Boolean); const vis = sk || f.type === 'helix' ? (f.hidden === undefined ? !absorbedBy(d, f.id) : !f.hidden) : !f.hidden; const it: Menu['items'] = [];
    if (sk) it.push({ label: 'Éditer l’esquisse', icon: 'sketch', act: () => this.edit(f.id) }); else if (f.type !== 'import') it.push({ label: 'Éditer la fonction', icon: 'edit', act: () => this.edit(f.id) }); for (const q of s) { const g = d.features.find(f => f.id === q); if (g) it.push({ label: s.length > 1 ? `Éditer ${g.name}` : 'Éditer l’esquisse', icon: 'sketch', act: () => this.edit(q) }); }
    if (sk || f.type === 'plane' || f.type === 'axis' || f.type === 'helix') it.push({ label: vis ? 'Cacher' : 'Montrer', icon: vis ? 'hide' : 'eye', act: () => this.toggle(f.id, 'hidden') }); if (sk) it.push({ label: 'Bossage extrudé', icon: 'extrude', act: () => { this.sel = [{ k: 'feature', id: f.id }]; this.start('extrude'); } }, { label: 'Changer de plan…', icon: 'plane', act: () => this.replane(f.id) });
    it.push({ label: f.suppressed ? 'Réactiver' : 'Désactiver (garder dans l’arbre)', icon: 'suppress', act: () => this.toggle(f.id, 'suppressed') }, { label: 'Reprise avant', icon: 'rollback', act: () => this.rollTo(i) }); if (d.rollback !== null) it.push({ label: 'Reprise à la fin', icon: 'rollend', act: () => this.rollTo(null) }); it.push({ label: 'Monter', icon: 'up', act: () => this.shift(f.id, -1), off: i === 0 }, { label: 'Descendre', icon: 'down', act: () => this.shift(f.id, 1), off: i === d.features.length - 1 }, { label: 'Renommer…', icon: 'rename', act: () => this.set({ dialog: { k: 'rename', id: f.id } }) }, { label: 'Supprimer', icon: 'trash', danger: true, act: () => this.remove(f.id, !sk) }); this.menu = { x, y, title: f.name, items: it }; this.ctxBar = null; this.notify();
  }
  /** Reporte une esquisse sur un autre plan ou une autre face. */
  replaneId = ''; replane(id: string) { this.replaneId = id; const f = this.sketchOf(id)!; this.cmd = { f: JSON.parse(JSON.stringify(f)), isNew: false, index: this.doc!.features.indexOf(f), field: 'plane', final: false }; this.rebuild(); this.syncPlanes(); this.notify(); }

  // ---- évaluer
  startMeasure() { if (this.sketch) this.exitSketch(true); if (this.cmd) return; this.measure = this.measure ? null : { sel: [], text: [] }; this.sel = []; this.ctxBar = null; this.marks(); this.notify(); }
  private async runMeasure() {
    const M = this.measure; if (!M) return; const m = this.display; const f = (x: number, d = 3) => x.toFixed(d).replace(/\.?0+$/, '').replace('.', ','); const out: string[] = []; const one = (s: Sel) => { if (!m) return; if (s.k === 'edge') { const e = m.edges[this.findEdge(s.ref)]; if (e?.t === 'circle') out.push(`Diamètre : ${f(2 * e.r!)} mm`, `Longueur : ${f(e.l)} mm`); else if (e) out.push(`Longueur : ${f(e.l)} mm`); } else if (s.k === 'face') { const q = m.faces[this.findFace(s.ref)]; if (q) { if (q.t === 'cyl') out.push(`Diamètre : ${f(2 * q.r!)} mm`); if (q.t === 'sphere') out.push(`Rayon : ${f(q.r!)} mm`); out.push(`Aire : ${f(q.area, 2)} mm²`); } } else if (s.k === 'vertex') out.push(`X ${f(s.ref.m[0])}   Y ${f(s.ref.m[1])}   Z ${f(s.ref.m[2])}`); };
    if (M.sel.length === 1) one(M.sel[0]); if (M.sel.length === 2 && m) {
      const [a, b] = M.sel as [any, any]; try { const r = await this.kernel.distance(a, b); out.push(`Distance minimale : ${f(r.d)} mm`); if (r.d > 1e-6) out.push(`ΔX ${f(Math.abs(r.p[0] - r.q[0]))}   ΔY ${f(Math.abs(r.p[1] - r.q[1]))}   ΔZ ${f(Math.abs(r.p[2] - r.q[2]))}`); } catch (e) { out.push((e as Error).message); }
      const info = (s: Sel) => { if (s.k === 'face') { const q = m.faces[this.findFace(s.ref)]; return q?.t === 'plane' ? { n: q.nrm! } : q?.t === 'cyl' ? { ax: q.ax!, o: q.o! } : null; } if (s.k === 'edge') { const e = m.edges[this.findEdge(s.ref)]; if (e?.t === 'line') { const l = dist(e.p0, e.p1); return { ax: [0, 1, 2].map(i => (e.p1[i] - e.p0[i]) / l) as V3 }; } if (e?.t === 'circle') return { ax: e.ax!, o: e.c! }; } return null; }; const A = info(a) as any, B = info(b) as any; const deg = (x: number) => Math.acos(Math.min(1, Math.abs(x))) * 180 / Math.PI; if (A?.o && B?.o) { const d = [0, 1, 2].map(i => B.o[i] - A.o[i]) as V3; const t = dot(d, A.ax); if (Math.abs(Math.abs(dot(A.ax, B.ax)) - 1) < 1e-6) out.push(`Entraxe : ${f(Math.sqrt(Math.max(0, dot(d, d) - t * t)))} mm`); } else if (A && B) { const v = A.n && B.n ? deg(dot(A.n, B.n)) : A.ax && B.ax ? deg(dot(A.ax, B.ax)) : 90 - deg(dot(A.n ?? A.ax, B.ax ?? B.n)); out.push(`Angle : ${f(v, 2)}°`); }
    } if (this.measure === M) { M.text = out; this.notify(); }
  }
  async massProps() { if (this.cmd) { this.toast('Terminez d’abord la fonction en cours.'); return; } if (this.sketch) this.exitSketch(true); try { await this.idle(); this.dialog = { k: 'mass', m: await this.kernel.mass() }; this.notify(); } catch (e) { this.toast((e as Error).message); } }
  /** Relevé de l'esquisse ouverte, sélectionnée, ou de la dernière esquisse mesurable. */
  async openSurvey() {
    if (this.cmd) { this.toast('Terminez d’abord la fonction en cours.'); return; } const cur = this.sketch ? this.sketchId : ''; if (cur) this.exitSketch(true); await this.idle(); const L = (this.doc?.features ?? []).filter((f): f is FSketch => f.type === 'sketch' && surveyable(this.surveySk(f.id)!)); const sel = this.sel.flatMap(s => s.k === 'feature' ? [s.id] : []);
    const f = L.find(x => x.id === cur) ?? L.find(x => sel.includes(x.id)) ?? L[L.length - 1]; if (!f) { this.toast('Dessinez d’abord le contour à mesurer dans une esquisse.'); return; } this.dialog = { k: 'survey', id: f.id }; this.notify();
  }
  surveySk(id: string): Sketch | undefined { return this.featRes(id)?.sk ?? this.sketchOf(id)?.sk; }
  surveySheet(id: string, all: boolean, format: 'A4' | 'A3') { return surveySheet(this.surveySk(id)!, { title: this.doc!.name, author: this.prefs.author, date: new Date().toLocaleDateString('fr-FR'), format, all }); }
  async exportSurvey(id: string, kind: 'pdf' | 'dxf', all: boolean, format: 'A4' | 'A3', share = false) { try { const n = safeName(this.doc!.name); const w = await saveFile(`${n}.${kind}`, kind === 'pdf' ? toPDF(this.surveySheet(id, all, format), this.doc!.name) : toDXF(this.surveySk(id)!), share); if (w && !share) this.toast(`Enregistré : ${w}`); } catch (e) { this.toast((e as Error).message); } }
  setSection(s: App['section']) { this.section = s; this.applyClip(); this.notify(); }
  private applyClip() { const s = this.section; if (!s || !this.display?.solids || this.sketch) { this.viewer.setClip(null); return; } const z = STD[s.p].z, k = s.flip ? 1 : -1; this.viewer.setClip({ n: z.map(x => x * k) as V3, d: s.d * k }); }
  sectionRange(p: StdPlane): [number, number] { const m = this.display; if (!m) return [-50, 50]; const i = p === 'front' ? 2 : p === 'top' ? 1 : 0; return [m.min[i], m.max[i]]; }
  setStyle(s: Style) { this.style = s; this.viewer.setLook(s, this.doc!.color); this.notify(); }
  setMaterial(m: string, color?: string) { this.doc!.material = m; if (color) this.doc!.color = color; this.viewer.setLook(this.style, this.doc!.color); this.commit(); this.notify(); }
  density() { return MATERIALS[this.doc!.material] ?? 1; }

  // ---- mise en plan
  async openDrawing() {
    if (this.cmd) { this.toast('Terminez d’abord la fonction en cours (✓ ou ✗).'); return; } if (this.sketch) this.exitSketch(true); await this.idle(); if (!this.display?.solids) { this.toast('Créez d’abord un volume : la mise en plan représente la pièce finie.'); return; }
    await this.save(); this.screen = 'drawing'; this.menu = this.ctxBar = this.dialog = null; this.notify(); await this.refreshDrawing();
  }
  closeDrawing() { this.dr = null; this.screen = 'part'; this.notify(); }
  /** Recalcule les vues ; les cotes automatiques sont reposées si la pièce a changé. */
  async refreshDrawing() {
    await this.idle(); const d = this.doc; if (!d) return; try {
      const views = await this.kernel.project(['front', 'top', 'left', 'iso']), m = await this.kernel.mass(); if (this.screen !== 'drawing' || this.doc !== d) return;
      d.drawing ??= { format: 'A4', scale: 0, hidden: true, iso: true, title: d.name, author: this.prefs.author, number: '', date: new Date().toLocaleDateString('fr-FR'), note: '', tolerance: 'ISO 2768-m', dims: [] };
      this.dr = { views, mass: m.volume / 1000 * this.density(), sel: '', tool: 'select', picks: [] }; this.layoutDims(); this.commit(); this.notify();
    } catch (e) { this.toast((e as Error).message); this.closeDrawing(); }
  }
  private layoutDims() {
    const w = this.doc!.drawing!, v = this.dr!.views; const s = w.scale || autoScale(w, v), geo = this.res?.key ?? '', key = geo + '@' + s; if (w.geo === key) return; const id = (x: { view: string; k: string; g: number[] }) => x.view + x.k + x.g.map(q => q.toFixed(2)).join(); const same = w.geo?.split('@')[0] === geo, had = new Set(w.dims.filter(x => x.auto).map(id)); const manual = validDims(w.dims.filter(x => !x.auto), v), taken = new Set(manual.map(id)); const n = w.dims.length - had.size - manual.length; if (n > 0) this.toast(`${n} cote${n > 1 ? 's' : ''} retirée${n > 1 ? 's' : ''} : la géométrie mesurée a disparu.`);
    w.dims = [...autoDims(v, s, () => 'd' + ++this.doc!.n).filter(x => !taken.has(id(x)) && (!same || had.has(id(x)))), ...manual]; w.geo = key;
  }
  drawingPatch(p: Partial<Drawing>) { Object.assign(this.doc!.drawing!, p); if (p.author !== undefined) this.pref({ author: p.author }); this.layoutDims(); this.commit(); this.notify(); }
  sheet() { const d = this.doc!; return buildSheet(d.drawing!, this.dr!.views, { material: d.material, mass: this.dr!.mass }, this.dr!.sel); }
  async exportPDF(share: boolean) {
    if (this.screen !== 'drawing') { await this.openDrawing(); if (!this.dr) return; this.toast('Vérifiez la mise en plan, puis touchez « Enregistrer en PDF ».'); return; } try { this.dr!.sel = ''; const w = await saveFile(`${safeName(this.doc!.name)}.pdf`, toPDF(this.sheet(), this.doc!.name), share); if (w && !share) this.toast(`Enregistré : ${w}`); this.notify(); } catch (e) { this.toast((e as Error).message); }
  }

  /** Touche « Retour » : ferme l'élément le plus récent ; false s'il n'y a plus rien à fermer. */
  back(): boolean {
    if (this.orient) this.orient = false; else if (this.ask) this.ask = null; else if (this.menu) this.menu = null; else if (this.dialog) this.dialog = null; else if (this.ctxBar) this.ctxBar = null; else if (this.pickPlane) { this.pickPlane = false; this.after = null; this.syncPlanes(); } else if (this.cmd) this.cancelCmd(); else if (this.sketch) { if (!this.sketch.escape()) this.exitSketch(true); } else if (this.measure) this.startMeasure(); else if (this.section) this.setSection(null); else if (this.screen === 'drawing') this.closeDrawing(); else if (this.sel.length) { this.sel = []; this.marks(); this.syncPlanes(); } else if (this.screen === 'part') this.home(); else return false; this.notify(); return true;
  }

  // ---- exports
  async export(kind: 'step' | 'stl' | '3mf' | 'atelier' | 'macro', share: boolean) {
    if (this.exporting || !this.doc) return; if (this.cmd) { this.toast('Terminez d’abord la fonction en cours (✓ ou ✗).'); return; } if (this.sketch) this.exitSketch(true); const n = safeName(this.doc.name); this.exporting = kind; this.notify(); const q = { draft: [0.1, 0.35], normal: [0.03, 0.17], fine: [0.008, 0.08] }[this.prefs.quality];
    try { if (this.doc.rollback !== null && kind !== 'atelier') this.toast('Attention : la barre de reprise est active, seules les fonctions situées avant sont exportées.'); let d: Uint8Array; if (kind !== 'atelier') await this.idle(); let done: Dialog | null = null; if (kind === 'macro') { const r = await this.kernel.recipe(); d = strToU8(macroText(this.doc.name, r)); done = { k: 'macro', where: '', note: macroNote(r), notes: r.notes }; } else if (kind === 'step') d = await this.kernel.exportStep(this.doc.name); else if (kind === 'atelier') d = packProject(this.doc, this.blobs); else { const m = await this.kernel.exportMesh(q[0], q[1]); d = kind === 'stl' ? toSTL(m, this.prefs.zUp) : to3MF(m, this.doc.name, this.doc.color, this.prefs.zUp); } const w = await saveFile(kind === 'macro' ? `${n} - macro SolidWorks.txt` : `${n}.${kind}`, d, share); if (done && (w || share)) this.set({ dialog: { ...done, where: share ? '' : w } as Dialog }); else if (w && !share) this.toast(`Enregistré : ${w}`); } catch (e) { this.toast((e as Error).message); } finally { this.exporting = ''; this.notify(); }
  }
}

export const app = new App();
export function useApp(): App { const [, f] = useState(0); useEffect(() => app.sub(() => f(x => x + 1)), []); return app; }
