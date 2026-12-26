// Édition interactive d'une esquisse : outils, accrochage, cotation, affichage.
import { dimAxis, dimGeometry } from '../core/dims';
import { fmt } from '../core/expr';
import { TAU, d2, norm2pi, sweep, toLocal, toWorld } from '../core/math';
import { at as curveAt, curveOf, findRegions, intersect, loopPoints, paramOf, type Region, sampleU } from '../core/regions';
import * as S from '../core/sketchops';
import { entOf, isDim, isPt, measure, pointClusters, rankGain, setDim, solve, type SolveResult } from '../core/solver';
import type { CircleE, Con, EdgeMeta, Ent, Frame, LineE, Sketch, V2, V3 } from '../core/types';
import { projectEdge } from '../core/project';
import type { PInfo } from './gestures';
import type { Viewer } from './viewer';

export type SkTool = ShapeTool | 'select' | 'point' | 'trim' | 'extend' | 'split' | 'fillet' | 'chamfer' | 'offset' | 'mirror' | 'linpat' | 'circpat' | 'move' | 'copy' | 'rotate' | 'scale' | 'convert' | 'dim';
type ShapeTool = 'line' | 'cline' | 'mline' | 'rect' | 'crect' | 'rect3' | 'crect3' | 'para' | 'circle' | 'circle3' | 'arc3' | 'arct' | 'arcc' | 'slot' | 'cslot' | 'aslot' | 'poly' | 'spline' | 'ellipse';
const HINT: Record<SkTool, string | string[]> = {
  select: 'Touchez pour sélectionner, glissez un point pour le déplacer', line: 'Touchez les points successifs, ou glissez pour une seule ligne', cline: 'Ligne de construction : touchez deux points', mline: 'Touchez le milieu, puis une extrémité',
  rect: 'Glissez d’un coin à l’autre', crect: 'Glissez du centre vers un coin', rect3: ['Touchez un premier coin', 'Touchez l’autre bout du côté', 'Touchez pour la largeur'], crect3: ['Touchez le centre', 'Touchez le milieu d’un côté', 'Touchez pour la largeur'], para: ['Touchez un premier coin', 'Touchez le deuxième coin', 'Touchez le troisième coin'],
  circle: 'Glissez du centre vers le bord', circle3: ['Touchez un premier point du cercle', 'Touchez un deuxième point', 'Touchez un troisième point'], arc3: ['Touchez le début de l’arc', 'Touchez la fin de l’arc', 'Touchez un point de l’arc'], arct: 'Partez de l’extrémité d’une ligne ou d’un arc', arcc: ['Touchez le centre de l’arc', 'Touchez le début de l’arc', 'Touchez la fin : l’arc va du côté du doigt'],
  slot: ['Touchez le centre d’un bout', 'Touchez le centre de l’autre bout', 'Touchez pour la largeur'], cslot: ['Touchez le centre de la rainure', 'Touchez le centre d’un bout', 'Touchez pour la largeur'], aslot: ['Touchez le centre de l’arc', 'Touchez un bout de la rainure', 'Touchez l’autre bout', 'Touchez pour la largeur'],
  poly: 'Glissez du centre vers un sommet', spline: 'Touchez les points de passage. Double appui pour finir, ou touchez le premier point pour fermer', ellipse: ['Touchez le centre', 'Touchez le bout du premier axe', 'Touchez pour l’autre axe'], point: 'Touchez pour placer un point',
  trim: 'Touchez ou balayez les portions à supprimer', extend: 'Touchez une ligne ou un arc, près du bout à prolonger', split: 'Touchez une ligne ou un arc à l’endroit de la coupure', fillet: 'Touchez un sommet commun à deux lignes', chamfer: 'Touchez un sommet commun à deux lignes',
  offset: 'Touchez un contour, puis le côté où le décaler', mirror: 'Sélectionnez les éléments et l’axe de symétrie', linpat: 'Sélectionnez les éléments à répéter', circpat: 'Sélectionnez les éléments à répéter, puis touchez le point central', move: 'Sélectionnez les éléments, puis faites-les glisser', copy: 'Sélectionnez les éléments, puis faites glisser la copie', rotate: 'Sélectionnez les éléments, puis touchez le point fixe', scale: 'Sélectionnez les éléments, puis touchez le point fixe',
  convert: 'Touchez les arêtes ou les faces du modèle à projeter', dim: 'Touchez un ou deux éléments, puis l’emplacement de la cote',
};
/** Outils qui agissent sur une sélection, avec des réglages et une validation. */
export const PARAM: SkTool[] = ['linpat', 'circpat', 'move', 'copy', 'rotate', 'scale'];
type Made = { ents?: string[]; err?: string };
/** Une forme : nombre de points, ceux qui deviennent des points d'esquisse, et ceux qui s'alignent sur le précédent. */
interface Shape { n: number; own: number[]; hv?: number[]; mk: (sk: Sketch, p: V2[], id: (string | undefined)[], o: Opt) => Made; info?: (p: V2[], o: Opt) => string[] }
const wid = (p: V2, a: V2, b: V2) => Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / (d2(...a, ...b) || 1);
const len = (p: V2[]) => [fmt(d2(...p[0], ...p[1]), 2)], size = (p: V2[]) => p.length < 3 ? len(p) : [`${fmt(d2(...p[0], ...p[1]), 2)} × ${fmt(wid(p[2], p[0], p[1]), 2)}`], seg = (p: V2[]) => { const a = p[p.length - 2], b = p[p.length - 1]; return [fmt(d2(...a, ...b), 2), `${fmt(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI, 1)}°`]; };
const line = (sk: Sketch, p: V2[], id: (string | undefined)[], c: boolean): Made => ({ ents: [S.addEnt(sk, { t: 'line', a: id[0] ?? S.addPt(sk, ...p[0]), b: id[1] ?? S.addPt(sk, ...p[1]), ...(c ? { c } : {}) })] });
const NULL = 'Largeur nulle.', LINED = 'Ces trois points sont alignés.';
const SHAPES: Record<ShapeTool, Shape> = {
  line: { n: 2, own: [0, 1], hv: [1], mk: (sk, p, id) => line(sk, p, id, false), info: seg }, cline: { n: 2, own: [0, 1], hv: [1], mk: (sk, p, id) => line(sk, p, id, true), info: seg }, mline: { n: 2, own: [0, 1], hv: [1], mk: (sk, p, id) => ({ ents: [S.midLine(sk, p[0], p[1], id[0], id[1])] }), info: p => [fmt(2 * d2(...p[0], ...p[1]), 2)] },
  rect: { n: 2, own: [0, 1], mk: (sk, p, id) => { S.rectangle(sk, p[0], p[1], id[0], id[1]); return {}; }, info: ([a, b]) => [`${fmt(Math.abs(b[0] - a[0]), 2)} × ${fmt(Math.abs(b[1] - a[1]), 2)}`] }, crect: { n: 2, own: [0], mk: (sk, p, id) => { S.centerRectangle(sk, p[0], p[1], id[0]); return {}; }, info: ([a, b]) => [`${fmt(2 * Math.abs(b[0] - a[0]), 2)} × ${fmt(2 * Math.abs(b[1] - a[1]), 2)}`] },
  rect3: { n: 3, own: [0, 1], hv: [1], mk: (sk, p, id) => wid(p[2], p[0], p[1]) < 1e-3 ? { err: NULL } : { ents: [S.rectangle3(sk, p[0], p[1], p[2], id[0], id[1]).lines[0]] }, info: size }, crect3: { n: 3, own: [0], hv: [1], mk: (sk, p, id) => { if (wid(p[2], p[0], p[1]) < 1e-3) return { err: NULL }; S.centerRectangle3(sk, p[0], p[1], p[2], id[0]); return {}; }, info: p => p.length < 3 ? len(p) : [`${fmt(2 * d2(...p[0], ...p[1]), 2)} × ${fmt(2 * wid(p[2], p[0], p[1]), 2)}`] },
  para: { n: 3, own: [0, 1, 2], hv: [1], mk: (sk, p, id) => wid(p[2], p[0], p[1]) < 1e-3 ? { err: LINED } : { ents: [S.parallelogram(sk, p[0], p[1], p[2], ...(id as [string])).lines[0]] }, info: seg },
  circle: { n: 2, own: [0], mk: (sk, p, id) => ({ ents: [S.addEnt(sk, { t: 'circle', o: id[0] ?? S.addPt(sk, ...p[0]), r: d2(...p[0], ...p[1]) })] }), info: p => [`Ø${fmt(2 * d2(...p[0], ...p[1]), 2)}`] },
  circle3: { n: 3, own: [], mk: (sk, p) => { const o = S.circum(p[0], p[1], p[2]); return o ? { ents: [S.addEnt(sk, { t: 'circle', o: S.addPt(sk, ...o), r: d2(...o, ...p[0]) })] } : { err: LINED }; }, info: p => { const o = p.length > 2 ? S.circum(p[0], p[1], p[2]) : null; return o ? [`Ø${fmt(2 * d2(...o, ...p[0]), 2)}`] : []; } },
  arc3: { n: 3, own: [0, 1], mk: (sk, p, id) => S.arc3(sk, p[0], p[1], p[2], id[0], id[1]) ? {} : { err: LINED }, info: p => { const o = p.length > 2 ? S.circum(p[0], p[1], p[2]) : null; return o ? [`R${fmt(d2(...o, ...p[0]), 2)}`] : len(p); } },
  arct: { n: 2, own: [1], mk: () => ({}) },
  arcc: { n: 3, own: [0, 1], hv: [1], mk: (sk, p, id, o) => { const r = d2(...p[0], ...p[1]), w = Math.atan2(p[2][1] - p[0][1], p[2][0] - p[0][0]), O = id[0] ?? S.addPt(sk, ...p[0]), A = id[1] ?? S.addPt(sk, ...p[1]), B = S.addPt(sk, p[0][0] + r * Math.cos(w), p[0][1] + r * Math.sin(w)); return { ents: [S.addEnt(sk, { t: 'arc', o: O, a: o.ccw ? A : B, b: o.ccw ? B : A })] }; }, info: p => [`R${fmt(d2(...p[0], ...p[1]), 2)}`] },
  slot: { n: 3, own: [0, 1], hv: [1], mk: (sk, p, id) => { const r = wid(p[2], p[0], p[1]); return r < 1e-3 ? { err: NULL } : { ents: [S.slot(sk, p[0], p[1], r, id[0], id[1]).axis] }; }, info: p => p.length < 3 ? len(p) : [`largeur ${fmt(2 * wid(p[2], p[0], p[1]), 2)}`] },
  cslot: { n: 3, own: [0, 1], hv: [1], mk: (sk, p, id) => { const r = wid(p[2], p[0], p[1]); return r < 1e-3 ? { err: NULL } : { ents: [S.centerSlot(sk, p[0], p[1], r, id[0], id[1]).axis] }; }, info: p => p.length < 3 ? [fmt(2 * d2(...p[0], ...p[1]), 2)] : [`largeur ${fmt(2 * wid(p[2], p[0], p[1]), 2)}`] },
  aslot: { n: 4, own: [0, 1], mk: (sk, p, id, o) => { const R = d2(...p[0], ...p[1]), r = Math.abs(d2(...p[0], ...p[3]) - R); if (r < 1e-3 || r >= R) return { err: r >= R ? 'Rainure trop large pour ce rayon.' : NULL }; if (o.ccw) S.arcSlot(sk, p[0], p[1], p[2], r, id[0], id[1]); else { const w = Math.atan2(p[2][1] - p[0][1], p[2][0] - p[0][0]); S.arcSlot(sk, p[0], [p[0][0] + R * Math.cos(w), p[0][1] + R * Math.sin(w)], p[1], r, id[0], undefined, id[1]); } return {}; }, info: p => p.length < 4 ? [`R${fmt(d2(...p[0], ...p[1]), 2)}`] : [`largeur ${fmt(2 * Math.abs(d2(...p[0], ...p[3]) - d2(...p[0], ...p[1])), 2)}`] },
  poly: { n: 2, own: [0], mk: (sk, p, id, o) => ({ ents: S.polygon(sk, p[0], p[1], Math.round(Math.max(3, Math.min(60, o.sides))), id[0]).lines }), info: p => [`R${fmt(d2(...p[0], ...p[1]), 2)}`] },
  spline: { n: 500, own: Array.from({ length: 500 }, (_, i) => i), mk: (sk, p, id, o) => ({ ents: [S.addEnt(sk, { t: 'spline', p: p.map((q, i) => id[i] ?? S.addPt(sk, ...q)), ...(o.close ? { closed: true } : {}) })] }) },
  ellipse: { n: 3, own: [0, 1], hv: [1], mk: (sk, p, id) => { const l = d2(...p[0], ...p[1]), h = wid(p[2], p[0], p[1]); if (h < 1e-3) return { err: NULL }; const o = id[0] ?? S.addPt(sk, ...p[0]), a = id[1] ?? S.addPt(sk, ...p[1]), b = S.addPt(sk, p[0][0] - (p[1][1] - p[0][1]) * h / l, p[0][1] + (p[1][0] - p[0][0]) * h / l); return { ents: [S.addEnt(sk, { t: 'ellipse', o, a, b })] }; }, info: p => p.length < 3 ? [fmt(2 * d2(...p[0], ...p[1]), 2)] : [`${fmt(2 * d2(...p[0], ...p[1]), 2)} × ${fmt(2 * wid(p[2], p[0], p[1]), 2)}`] },
};
const shapeOf = (t: SkTool): Shape | undefined => (SHAPES as Partial<Record<SkTool, Shape>>)[t];
interface Opt { sides: number; fillet: number; chamfer: number; offset: number; offFlip: boolean; offBoth: boolean; offChain: boolean; offDim: boolean; offCap: 'none' | 'line' | 'arc'; ccw: boolean; close: boolean; n: number; d: number; a: number; n2: number; d2: number; a2: number; patDim: boolean; cn: number; ca: number; dx: number; dy: number; turn: number; factor: number; center: string }
interface Snap { p: V2; pid?: string; on?: string; mid?: string; model?: { edge?: number; vertex?: number }; hv?: 'hor' | 'ver'; guide?: V2[]; label?: string }

/** Ce que l'esquisseur attend de l'application. */
export interface SketchHost {
  viewer: Viewer; sketchData(): Sketch | null; commit(): void; changed(): void; toast(m: string): void;
  askDim(title: string, value: number, unit: string, done: (v: number) => void, driven?: boolean, remove?: () => void): void; snapGrid(): boolean; showRelations(): boolean;
}

export class Sketcher {
  tool: SkTool = 'select'; sel: string[] = []; status: SolveResult = { ok: true, err: 0, dof: 0, free: new Set(), bad: [] }; regions: Region[] = []; open: V2[] = [];
  opt: Opt = { sides: 6, fillet: 5, chamfer: 2, offset: 2, offFlip: false, offBoth: false, offChain: true, offDim: true, offCap: 'none', ccw: true, close: false, n: 3, d: 20, a: 0, n2: 1, d2: 20, a2: 90, patDim: true, cn: 6, ca: 360, dx: 0, dy: 0, turn: 90, factor: 2, center: 'O' }; penSeen = false; private hoverP: V2 | null = null;
  /** points déjà posés de la forme en cours */
  private pl: Snap[] = []; private cur: Snap | null = null; private fresh = false; private ghost: { key: string; sk: Sketch | null; err: string } = { key: '', sk: null, err: '' };
  /** contour choisi pour un décalage */
  offId: string | null = null;
  private drag: { ids: string[]; ent?: string; mv?: boolean; from: V2; orig: Record<string, V2>; r?: number; label?: string; done?: boolean; save: string } | null = null;
  picks: string[] = []; private labels: { id: string; x: number; y: number; w: number; h: number }[] = []; private marks: { id: string; x: number; y: number }[] = []; private modelE: { i: number; m: EdgeMeta; sk: Sketch; id: string }[] = []; private modelV: { i: number; p: V2 }[] = [];

  constructor(private host: SketchHost, public frame: Frame) { this.loadModel(); this.refresh(); }
  get sk(): Sketch { return this.host.sketchData()!; }
  get v() { return this.host.viewer; }
  /** Arêtes du modèle contenues dans le plan d'esquisse : accrochables. */
  loadModel() {
    this.modelE = []; this.modelV = []; const m = this.v.mesh; if (!m) return; const flat = (p: V3) => Math.abs(toLocal(this.frame, p)[2]) < 1e-5;
    m.edges.forEach((e, i) => { if (![e.p0, e.p1, e.m].every(flat)) return; const t = this.tempOf(e); if (t) this.modelE.push({ i, m: e, ...t }); }); m.verts.forEach((v, i) => { const q = toLocal(this.frame, v.m); if (Math.abs(q[2]) < 1e-5) this.modelV.push({ i, p: [q[0], q[1]] }); });
  }
  private tempOf(e: EdgeMeta): { sk: Sketch; id: string } | null { const sk: Sketch = { pts: { O: { x: 0, y: 0 } }, ents: [], cons: [], n: 0 }; const id = this.shell(sk, e); return id && projectEdge(sk, id, e, this.frame) ? { sk, id } : null; }
  private shell(sk: Sketch, e: EdgeMeta): string | null { const p = () => S.addPt(sk, 0, 0); return e.t === 'line' ? S.addEnt(sk, { t: 'line', a: p(), b: p() }) : e.t === 'circle' ? (e.closed ? S.addEnt(sk, { t: 'circle', o: p(), r: 1 }) : S.addEnt(sk, { t: 'arc', o: p(), a: p(), b: p() })) : null; }

  refresh() { const sk = this.host.sketchData(); if (!sk) return; this.status = solve(JSON.parse(JSON.stringify(sk))); const r = findRegions(sk); this.regions = r.regions; this.open = r.open; this.sel = this.sel.filter(s => isPt(sk, s) || entOf(sk, s) || sk.cons.some(c => c.id === s)); this.picks = this.picks.filter(s => isPt(sk, s) || entOf(sk, s)); this.v.draw(); this.host.changed(); }
  setTool(t: SkTool) {
    this.reset(); const ents = this.sel.filter(s => entOf(this.sk, s)); this.tool = t; this.sel = t === 'select' ? this.sel : t === 'mirror' || PARAM.includes(t) ? ents : []; if (t === 'offset' && ents.length && entOf(this.sk, ents[0])!.t !== 'point') this.offId = ents[0];
    if (t === 'move' || t === 'copy') this.opt.dx = this.opt.dy = 0; this.opt.center = 'O'; this.v.draw(); this.host.changed();
  }
  reset() { this.pl = []; this.cur = null; this.picks = []; this.drag = null; this.hoverP = null; this.offId = null; }
  get hint(): string { const h = HINT[this.tool]; return typeof h === 'string' ? h : h[Math.min(this.pl.length, h.length - 1)]; }
  /** nombre de points posés de la forme en cours */
  get placed() { return this.pl.length; }
  /** Vrai si une saisie en cours a été abandonnée. */
  escape(): boolean {
    if (this.tool === 'spline' && this.pl.length > 1) { this.finish(false); return true; } if (this.pl.length || this.picks.length || this.offId) { this.reset(); this.v.draw(); this.host.changed(); return true; } if (this.tool !== 'select') { this.sel = []; this.setTool('select'); return true; } if (this.sel.length) { this.sel = []; this.v.draw(); this.host.changed(); return true; } return false;
  }
  /** Entrée : valide ce qui peut l'être. */
  enter(): boolean { if (this.tool === 'spline' && this.pl.length > 1) { this.finish(false); return true; } if (this.tool === 'offset' && this.offId) { this.applyOffset(); return true; } if (PARAM.includes(this.tool) && this.sel.length) { this.applyParam(); return true; } return false; }

  /** Applique une modification ; annulée si l'esquisse devient impossible à résoudre. */
  edit(f: (sk: Sketch) => string | null | void, msg = 'Impossible avec les relations actuelles.'): boolean {
    const sk = this.sk, save = JSON.stringify(sk); const back = () => { const o = JSON.parse(save); sk.pts = o.pts; sk.ents = o.ents; sk.cons = o.cons; sk.n = o.n; };
    try { const e = f(sk); if (e) { back(); this.host.toast(e); this.refresh(); return false; } } catch (e) { back(); console.error(e); this.host.toast('Opération impossible sur cette géométrie.'); this.refresh(); return false; }
    if (!solve(sk, { analyse: false }).ok) { back(); this.host.toast(msg); this.refresh(); return false; } this.host.commit(); this.refresh(); return true;
  }
  /** Relation automatique : ignorée si redondante ou incompatible. */
  private auto(sk: Sketch, k: Con['k'], e: string[], x: Partial<Con> = {}) { const c: Con = { id: 'tmp', k, e, ...x }; if (rankGain(sk, c) <= 0) return; const id = S.addCon(sk, k, e, x); const save = JSON.stringify(sk.pts); if (!solve(sk, { analyse: false }).ok) { sk.cons = sk.cons.filter(q => q.id !== id); sk.pts = JSON.parse(save); } }

  // ---- références au modèle
  /** Entité liée à une arête du modèle (créée au besoin, en construction). */
  private linkEdge(sk: Sketch, i: number, c = true): string | null {
    const m = this.v.mesh!.edges[i]; const same = sk.ents.find(e => e.ext?.edge && e.ext.edge.f.join() === m.f.join() && d2(...(e.ext.edge.m.slice(0, 2) as V2), m.m[0], m.m[1]) + Math.abs(e.ext.edge.m[2] - m.m[2]) < 1e-6); if (same) { if (!c) delete same.c; return same.id; }
    const id = this.shell(sk, m); if (!id) return null; if (!projectEdge(sk, id, m, this.frame)) { S.remove(sk, [id]); return null; } const e = entOf(sk, id)!; if (e.t === 'line' && d2(...S.P(sk, e.a), ...S.P(sk, e.b)) < 1e-6) { S.remove(sk, [id]); return null; } e.ext = { edge: { f: m.f, m: m.m, t: m.t } }; if (c) e.c = true; return id;
  }
  private linkVertex(sk: Sketch, i: number): string { const m = this.v.mesh!.verts[i]; const s = sk.ents.find(e => e.t === 'point' && e.ext?.vertex && e.ext.vertex.m.every((x, k) => Math.abs(x - m.m[k]) < 1e-6)); if (s) return (s as any).p; const q = toLocal(this.frame, m.m), p = S.addPt(sk, q[0], q[1]); S.addEnt(sk, { t: 'point', p, c: true, ext: { vertex: { f: m.f, m: m.m } } }); return p; }
  /** Retire les références créées mais jamais utilisées. */
  static tidy(sk: Sketch) { for (const e of [...sk.ents]) if (e.ext && e.c) { const ids = new Set([e.id, ...S.ptsOf(e)]); if (!sk.cons.some(c => c.e.some(x => ids.has(x))) && !sk.ents.some(o => o !== e && S.ptsOf(o).some(p => ids.has(p)))) S.remove(sk, [e.id]); } }

  // ---- recherche sous le doigt
  private mm(tol: number) { return tol / this.v.zoom; }
  private to(p: PInfo): V2 | null { return this.v.onPlane(this.frame, p.x, p.y); }
  distTo(sk: Sketch, e: Ent, p: V2): number { if (e.t === 'point') return d2(...S.P(sk, e.p), ...p); const k = curveOf(sk, e); if (!k) return Infinity; if (k.t === 'line') return d2(...curveAt(k, Math.max(0, Math.min(1, paramOf(k, p)))), ...p); const u = paramOf(k, p); if (k.t === 'cv') return d2(...curveAt(k, k.full ? u : Math.max(0, Math.min(1, u))), ...p); return k.full || (u >= 0 && u <= 1) ? Math.abs(d2(...k.c, ...p) - k.r) : Math.min(d2(...k.a, ...p), d2(...k.b, ...p)); }
  /** Point ou entité proche ; les points sont prioritaires. */
  hit(p: V2, tol: number, o: { pts?: boolean; ents?: boolean; not?: string } = {}): string | null {
    const sk = this.sk, t = this.mm(tol); let b = t, r: string | null = null; if (o.pts !== false) for (const id in sk.pts) { const d = d2(...S.P(sk, id), ...p) - (id === 'O' ? t * 0.05 : 0); if (d < b) { b = d; r = id; } } if (r) { const e = sk.ents.find(e => e.t === 'point' && e.p === r && !e.ext); return e && o.ents !== false ? e.id : r; }
    if (o.ents !== false) { b = t * 0.9; for (const e of sk.ents) { if (e.t === 'point' || e.id === o.not) continue; const d = this.distTo(sk, e, p) + (e.ext && e.c ? t * 0.1 : 0); if (d < b) { b = d; r = e.id; } } } return r;
  }
  private hitModel(p: V2, tol: number): { edge?: number; vertex?: number } | null { const t = this.mm(tol); const v = this.modelV.filter(v => d2(...v.p, ...p) < t).sort((a, b) => d2(...a.p, ...p) - d2(...b.p, ...p))[0]; if (v) return { vertex: v.i }; const e = this.modelE.map(e => ({ e, d: this.distTo(e.sk, entOf(e.sk, e.id)!, p) })).filter(x => x.d < t * 0.8).sort((a, b) => a.d - b.d)[0]; return e ? { edge: e.e.i } : null; }

  snap(p: V2, tol: number, o: { from?: V2 | null; line?: boolean; not?: string } = {}): Snap {
    const sk = this.sk, t = this.mm(tol); let pid: string | null = null, b = t; for (const id in sk.pts) { const d = d2(...S.P(sk, id), ...p); if (d < b && id !== o.not) { b = d; pid = id; } } if (pid) return { p: S.P(sk, pid), pid, label: pid === 'O' ? 'Origine' : 'Point' };
    const hm = this.hitModel(p, tol); if (hm?.vertex !== undefined) return { p: this.modelV.find(v => v.i === hm.vertex)!.p, model: hm, label: 'Sommet' };
    for (const e of sk.ents) if (e.t === 'line') { const a = S.P(sk, e.a), c = S.P(sk, e.b), m: V2 = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2]; if (d2(...m, ...p) < t * 0.8) return { p: m, mid: e.id, label: 'Milieu' }; }
    const from = o.from; const g = this.grid(); let q: V2 = this.host.snapGrid() ? [Math.round(p[0] / g) * g, Math.round(p[1] / g) * g] : p; const s: Snap = { p: q };
    if (from && o.line) { const dx = p[0] - from[0], dy = p[1] - from[1], w = Math.max(t * 0.55, Math.hypot(dx, dy) * 0.045); if (Math.abs(dy) < w && Math.abs(dx) > t) { s.hv = 'hor'; q = [q[0], from[1]]; } else if (Math.abs(dx) < w && Math.abs(dy) > t) { s.hv = 'ver'; q = [from[0], q[1]]; } }
    // alignement avec un point existant (guide pointillé, sans relation)
    for (const i of [0, 1] as const) { if ((s.hv === 'hor' && i === 1) || (s.hv === 'ver' && i === 0)) continue; let bd = t * 0.45, bp: V2 | null = null; for (const id in sk.pts) { const c = S.P(sk, id), d = Math.abs(c[i] - p[i]); if (d < bd && id !== o.not) { bd = d; bp = c; } } if (bp) { q = i ? [q[0], bp[1]] : [bp[0], q[1]]; (s.guide ??= []).push(bp); } }
    s.p = q; const id = this.hit(p, tol * 0.8, { pts: false, not: o.not }); const near = id ? { sk, e: entOf(sk, id)! } : hm?.edge !== undefined ? (() => { const m = this.modelE.find(e => e.i === hm.edge)!; return { sk: m.sk, e: entOf(m.sk, m.id)! }; })() : null;
    if (near) { const k = curveOf(near.sk, near.e); if (k) { let w: V2 | null = null; if (s.hv && from) { const far = 1e5, ln = { ...k, t: 'line' as const, a: s.hv === 'hor' ? [-far, from[1]] as V2 : [from[0], -far] as V2, b: s.hv === 'hor' ? [far, from[1]] as V2 : [from[0], far] as V2, full: false }; const c = this.cross(ln, k).filter(z => d2(...z, ...p) < t * 1.6).sort((x, y) => d2(...x, ...p) - d2(...y, ...p))[0]; if (c) w = c; else delete s.hv; } if (!w) { const u = paramOf(k, p); w = curveAt(k, k.full ? ((u % 1) + 1) % 1 : Math.max(0, Math.min(1, u))); } s.p = w; delete s.guide; if (id) s.on = id; else s.model = hm!; s.label = 'Sur l’élément'; } }
    return s;
  }
  private cross(a: any, b: any): V2[] { return intersect(a, b, 1e-6); }
  /** pas de grille : 1-2-5 × 10ⁿ, au moins 9 px */
  grid(): number { const m = 9 / this.v.zoom, e = 10 ** Math.floor(Math.log10(m)); for (const k of [1, 2, 5, 10]) if (k * e >= m) return k * e; return e * 10; }
  /** Transforme un accrochage en point d'esquisse, avec ses relations. */
  private take(sk: Sketch, s: Snap): { id: string; after: () => void } {
    if (s.pid) return { id: s.pid, after: () => {} }; if (s.model?.vertex !== undefined) return { id: this.linkVertex(sk, s.model.vertex), after: () => {} }; const id = S.addPt(sk, ...s.p); return { id, after: () => { if (s.mid) this.auto(sk, 'mid', [id, s.mid]); else if (s.on) this.auto(sk, 'on', [id, s.on]); else if (s.model?.edge !== undefined) { const e = this.linkEdge(sk, s.model.edge); if (e) this.auto(sk, 'on', [id, e]); } } };
  }

  // ---- gestes
  down(p: PInfo): boolean {
    if (p.type === 'pen') this.penSeen = true; const q = this.to(p); if (!q) return false; const finger = p.type === 'touch' && this.penSeen;
    if (this.tool === 'select' || this.tool === 'dim') {
      const L = this.labelAt(p); if (L) { this.drag = { ids: [], label: L, from: q, orig: {}, save: JSON.stringify(this.sk) }; return true; } if (this.tool === 'dim') return false;
      const id = this.hit(q, p.tol); if (!id) return false; const sk = this.sk, e = entOf(sk, id); if (e?.ext || id === 'O') return false; const ids = e ? (e.t === 'circle' ? [] : S.ptsOf(e)) : [id]; const cl = pointClusters(sk); const all = Object.keys(sk.pts).filter(x => ids.some(y => cl(y) === cl(x)));
      this.drag = { ids: all, ent: e?.t === 'circle' ? id : undefined, from: q, orig: Object.fromEntries(all.map(i => [i, S.P(sk, i)])), r: e?.t === 'circle' ? e.r : undefined, save: JSON.stringify(sk) }; return true;
    }
    if ((this.tool === 'move' || this.tool === 'copy') && this.sel.length) { const id = this.hit(q, p.tol); if (id && (this.sel.includes(id) || this.ownPts().has(id))) { this.drag = { ids: [], mv: true, from: this.snap(q, p.tol).p, orig: {}, save: '' }; return true; } }
    if (finger) return false; if (this.tool === 'trim') { this.cur = { p: q }; return true; }
    if (shapeOf(this.tool)) { if (!this.pl.length) { const s = this.snap(q, p.tol); this.fresh = true; if (this.tool === 'arct' && !this.tangentAt(this.sk, s)) { this.host.toast('Partez de l’extrémité d’une ligne ou d’un arc.'); return true; } this.pl = [s]; } else this.fresh = false; this.cur = this.snapCur(q, p.tol); this.v.draw(); return true; } return false;
  }
  private ownPts() { const sk = this.sk; return new Set(this.sel.flatMap(i => { const e = entOf(sk, i); return e ? S.ptsOf(e) : [i]; })); }
  private snapCur(q: V2, tol: number): Snap {
    const n = this.pl.length, s = this.snap(q, tol, { from: this.pl[n - 1]?.p, line: !!shapeOf(this.tool)?.hv?.includes(n) }); const T = this.tool;
    if (T === 'spline' && n > 2 && d2(...this.pl[0].p, ...q) < this.mm(tol)) return { p: this.pl[0].p, label: 'Fermer la spline' };
    // un arc par centre part du côté où va le doigt, et garde ce sens tant qu'il ne repasse pas par son début
    if ((T === 'arcc' || T === 'aslot') && n === 2) { const [o, a] = this.pl, w = (x: V2) => Math.atan2(x[1] - o.p[1], x[0] - o.p[0]), d = norm2pi(w(s.p) - w(a.p)); if (d < 0.5) this.opt.ccw = true; else if (d > TAU - 0.5) this.opt.ccw = false; else if (this.fresh2) this.opt.ccw = d < Math.PI; if (d >= 0.5 && d <= TAU - 0.5) this.fresh2 = false; } else this.fresh2 = true; return s;
  }
  private fresh2 = true;
  move(p: PInfo) {
    const q = this.to(p); if (!q) return; const d = this.drag;
    if (d) {
      if (d.mv) { const s = this.snap(q, p.tol, { not: [...this.ownPts()][0] }).p, r = (x: number) => Math.round(x * 100) / 100; this.opt.dx = r(s[0] - d.from[0]); this.opt.dy = r(s[1] - d.from[1]); d.done = true; this.v.draw(); this.host.changed(); return; }
      const sk = this.sk; if (d.label) { const c = sk.cons.find(c => c.id === d.label)!; c.pos = q; d.done = true; this.v.draw(); return; } d.done = true; const o = JSON.parse(d.save) as Sketch; sk.pts = o.pts; sk.ents = o.ents; const dx = q[0] - d.from[0], dy = q[1] - d.from[1];
      if (d.ent) (entOf(sk, d.ent) as CircleE).r = Math.max(1e-3, d2(...S.P(sk, (entOf(sk, d.ent) as CircleE).o), ...q)); else for (const i of d.ids) if (i !== 'O') { sk.pts[i].x = d.orig[i][0] + dx; sk.pts[i].y = d.orig[i][1] + dy; }
      const heavy = d.ent ? [d.ent] : d.ids; if (!solve(sk, { heavy, analyse: false }).ok) { const w = JSON.parse(d.save) as Sketch; sk.pts = w.pts; sk.ents = w.ents; } this.v.draw(); return;
    }
    if (this.tool === 'trim' && this.cur) { const id = this.hit(q, p.tol * 0.45, { pts: false }); if (id && !entOf(this.sk, id)?.ext) this.edit(sk => { S.trim(sk, id, q); }); this.cur = { p: q }; return; }
    if (this.pl.length) { this.cur = this.snapCur(q, p.tol); this.v.draw(); }
  }
  cancel() { if (this.drag?.done && !this.drag.mv) { Object.assign(this.sk, JSON.parse(this.drag.save)); } this.drag = null; if (this.fresh) this.pl = []; this.cur = null; this.fresh = false; this.v.draw(); }
  up(p: PInfo, moved: boolean) {
    const d = this.drag; if (d) { this.drag = null; if (d.mv) { this.host.changed(); return; } if (moved && d.done) { this.host.commit(); this.refresh(); } return; }
    if (!shapeOf(this.tool) || !this.pl.length) return; const q = this.to(p); if (!q) return; this.cur = this.snapCur(q, p.tol); this.swallow = !moved; if (this.fresh && !moved) { this.v.draw(); this.host.changed(); return; } this.place(this.cur, this.fresh);
  }
  /** l'appui qui vient de poser un point ne doit pas aussi compter comme un toucher (un glisser n'en produit pas) */
  private swallow = false;
  /** Point suivant de la forme ; le dernier la crée. */
  private place(s: Snap, dragged: boolean) {
    const T = this.tool, sh = shapeOf(T)!, a = this.pl[this.pl.length - 1]; if (T === 'spline' && this.pl.length > 2 && s.p === this.pl[0].p) { this.finish(true); return; }
    if (d2(...a.p, ...s.p) * this.v.zoom < 6 && !(T === 'aslot' && this.pl.length === 3) || ((T === 'rect' || T === 'crect') && Math.min(Math.abs(s.p[0] - a.p[0]), Math.abs(s.p[1] - a.p[1])) * this.v.zoom < 5)) return;
    this.pl.push(s); this.fresh = false; if (this.pl.length < sh.n) { this.host.changed(); this.v.draw(); return; } this.build(dragged);
  }
  /** Termine une spline. */
  finish(close: boolean) { if (this.pl.length < (close ? 3 : 2)) { this.reset(); this.v.draw(); this.host.changed(); return; } this.opt.close = close; this.build(false); this.opt.close = false; }
  private build(dragged: boolean) {
    const T = this.tool, sh = shapeOf(T)!, P = this.pl, a = P[0], s = P[P.length - 1]; let next: Snap | null = null;
    const ok = this.edit(sk => {
      if (T === 'arct') { const pr = this.tangentAt(sk, a); if (!pr) return 'Partez de l’extrémité d’une ligne ou d’un arc.'; const g = S.tangentArc(a.p, pr.t, s.p); if (!g) return 'Cet arc serait une ligne droite.'; const B = this.take(sk, s); const id = S.addEnt(sk, { t: 'arc', o: S.addPt(sk, ...g.o), a: g.ccw ? a.pid! : B.id, b: g.ccw ? B.id : a.pid! }); S.addCon(sk, 'tan', [pr.ent, id]); B.after(); if (!dragged && !s.pid) next = { p: s.p, pid: B.id }; return; }
      const K = P.map((x, i) => sh.own.includes(i) ? this.take(sk, x) : null); if ((T === 'line' || T === 'cline') && K[0]!.id === K[1]!.id) return; const r = sh.mk(sk, P.map(x => x.p), K.map(x => x?.id), this.opt); if (r.err) return r.err; K.forEach(x => x?.after()); const e0 = r.ents?.[0];
      if (T === 'line' || T === 'cline') { const u = S.P(sk, K[0]!.id), w = S.P(sk, K[1]!.id), dx = Math.abs(w[0] - u[0]), dy = Math.abs(w[1] - u[1]); const hv = s.hv ?? (dy < dx * 0.012 ? 'hor' : dx < dy * 0.012 ? 'ver' : null); if (hv) this.auto(sk, hv, [e0!]); if (!dragged && T === 'line' && !s.pid) next = { p: S.P(sk, K[1]!.id), pid: K[1]!.id }; }
      else if (T === 'circle') { if (s.pid) this.auto(sk, 'on', [s.pid, e0!]); else if (s.on && entOf(sk, s.on)?.t === 'line') this.auto(sk, 'tan', [s.on, e0!]); }
      else if (T === 'circle3') for (const x of P) { if (x.pid) this.auto(sk, 'on', [x.pid, e0!]); else if (x.on && entOf(sk, x.on)?.t === 'line' && wid((entOf(sk, e0!) as CircleE) && S.P(sk, (entOf(sk, e0!) as CircleE).o), S.P(sk, (entOf(sk, x.on) as LineE).a), S.P(sk, (entOf(sk, x.on) as LineE).b)) * 1.02 > (entOf(sk, e0!) as CircleE).r) this.auto(sk, 'tan', [x.on, e0!]); }
      else if (T === 'poly') { const h = Math.abs(Math.sin(Math.atan2(s.p[1] - a.p[1], s.p[0] - a.p[0]) * 2)) < 1e-6; if (h) { const flat = (k: 'x' | 'y') => r.ents!.find(l => { const e = entOf(sk, l) as LineE; return Math.abs(sk.pts[e.a][k] - sk.pts[e.b][k]) < 1e-6; }); const L = flat('y'), V = flat('x'); if (L) this.auto(sk, 'hor', [L]); else if (V) this.auto(sk, 'ver', [V]); } }
      else if (T === 'ellipse') { if (P[1].hv) this.auto(sk, P[1].hv, [K[0]!.id, K[1]!.id]); } else if (P[1].hv && e0) this.auto(sk, P[1].hv, [e0]);
    });
    this.pl = ok && next ? [next] : []; this.cur = null; this.fresh = false; this.v.draw(); this.host.changed();
  }
  private tangentAt(sk: Sketch, s: Snap): { ent: string; t: V2 } | null { if (!s.pid) return null; const cl = pointClusters(sk); for (const e of [...sk.ents].reverse()) for (const p of S.ptsOf(e)) if (cl(p) === cl(s.pid)) { const t = S.endTangent(sk, e, p); if (t) return { ent: e.id, t }; } return null; }

  tap(p: PInfo, dbl: boolean) {
    if (this.swallow) { this.swallow = false; if (!dbl || !this.pl.length) return; } const q = this.to(p); if (!q) return; const T = this.tool; if (dbl && T === 'spline' && this.pl.length > 1) { this.finish(false); return; } if (dbl && this.pl.length && (T === 'line' || T === 'arct')) { this.reset(); this.v.draw(); this.host.changed(); return; }
    if (T === 'dim') { this.dimTap(p, q); return; }
    if (T === 'select') { const L = this.labelAt(p); if (L) { if (dbl || (this.sel.length === 1 && this.sel[0] === L)) { this.sel = [L]; this.editDim(L); } else this.sel = this.sel.includes(L) ? this.sel.filter(x => x !== L) : this.sel.some(x => this.sk.cons.some(c => c.id === x)) ? [...this.sel, L] : [L]; this.v.draw(); this.host.changed(); return; } const m = this.marks.find(m => Math.hypot(m.x - p.x, m.y - p.y) < 13); let id = m ? m.id : this.hit(q, p.tol); if (!id) { const h = this.hitModel(q, p.tol * 0.8); if (h) { const sk = this.sk; id = h.vertex !== undefined ? this.linkVertex(sk, h.vertex) : this.linkEdge(sk, h.edge!); } } if (!id) this.sel = []; else this.sel = this.sel.includes(id) ? this.sel.filter(x => x !== id) : [...this.sel, id]; this.v.draw(); this.host.changed(); return; }
    if (T === 'point') { const s = this.snap(q, p.tol); if (s.pid && this.sk.ents.some(e => e.t === 'point' && e.p === s.pid)) return; this.edit(sk => { const A = this.take(sk, s); S.addEnt(sk, { t: 'point', p: A.id }); A.after(); }); return; }
    if (T === 'trim') { const id = this.hit(q, p.tol, { pts: false }); this.cur = null; if (id) this.edit(sk => { if (!S.trim(sk, id, q)) return 'Cet élément vient du modèle : supprimez-le plutôt.'; }); return; }
    if (T === 'extend' || T === 'split') { const id = this.hit(q, p.tol, { pts: false }) ?? this.endNear(q, p.tol); if (id) this.edit(sk => T === 'extend' ? S.extend(sk, id, q) : S.splitAt(sk, id, q)); return; }
    if (T === 'fillet' || T === 'chamfer') { const sk = this.sk; const c = Object.keys(sk.pts).map(id => ({ id, d: d2(...S.P(sk, id), ...q) })).filter(x => x.d < this.mm(p.tol * 1.4)).sort((a, b) => a.d - b.d); const cl = pointClusters(sk); const ok = c.find(x => S.cornerLines(sk, x.id, cl).length === 2); if (!ok) { this.host.toast('Touchez un sommet commun à deux lignes.'); return; } this.edit(s => S.cornerBlend(s, ok.id, T === 'fillet' ? this.opt.fillet : this.opt.chamfer, T === 'chamfer')); return; }
    if (T === 'offset') {
      const id = this.hit(q, p.tol, { pts: false }), cur = this.offId; const inChain = id && cur && S.chainOf(this.sk, cur, this.opt.offChain).chain.some(l => l.e.id === id); if (id && !inChain) { this.offId = id; this.opt.offFlip = false; this.v.draw(); this.host.changed(); return; } if (!cur) { this.host.toast('Touchez d’abord le contour à décaler.'); return; }
      if (!id) { this.opt.offFlip = S.offsetSide(this.sk, cur, q, this.opt.offChain) < 0; this.applyOffset(); } return;
    }
    if (PARAM.includes(T)) { const id = this.hit(q, p.tol); if (!id) return; if (isPt(this.sk, id) || (entOf(this.sk, id)!.t === 'point' && this.sel.length && ['circpat', 'rotate', 'scale'].includes(T))) { if (['circpat', 'rotate', 'scale'].includes(T)) { const e = entOf(this.sk, id); this.opt.center = e?.t === 'point' ? e.p : id; } } else this.sel = this.sel.includes(id) ? this.sel.filter(x => x !== id) : [...this.sel, id]; this.v.draw(); this.host.changed(); return; }
    if (T === 'mirror') { const id = this.hit(q, p.tol); if (id && entOf(this.sk, id)) { this.sel = this.sel.includes(id) ? this.sel.filter(x => x !== id) : [...this.sel, id]; this.v.draw(); this.host.changed(); } return; }
    if (T === 'convert') { const h = this.v.pick(p.x, p.y, { edge: true, face: true }, p.tol); if (!h) return; const m = this.v.mesh!; const list = h.k === 'edge' ? [h.i] : h.k === 'face' ? m.edges.map((e, i) => e.f.includes(m.faces[h.i].n) && e.solid === m.faces[h.i].solid ? i : -1).filter(i => i >= 0) : []; let n = 0; this.edit(sk => { for (const i of list) if (this.linkEdge(sk, i, false)) n++; if (!n) return 'Ces arêtes ne peuvent pas être projetées (seules lignes et cercles parallèles au plan sont acceptés).'; }); }
  }
  /** Ligne ou arc dont un bout est sous le doigt. */
  private endNear(q: V2, tol: number): string | null { const sk = this.sk, t = this.mm(tol); return sk.ents.filter(e => !e.ext).map(e => ({ e, d: Math.min(Infinity, ...S.endsOf(e).map(p => d2(...S.P(sk, p), ...q))) })).filter(x => x.d < t).sort((a, b) => a.d - b.d)[0]?.e.id ?? null; }
  private offOpt(): S.OffsetOpt { const o = this.opt, d = Math.abs(o.offset); return { d: (o.offset < 0) !== o.offFlip ? -d : d, both: o.offBoth, chain: o.offChain, dim: o.offDim, cap: o.offBoth ? o.offCap : 'none' }; }
  applyOffset() { const id = this.offId; if (!id) { this.host.toast('Touchez d’abord le contour à décaler.'); return; } if (this.edit(s => S.offsetEnts(s, id, this.offOpt()))) { this.offId = null; this.host.changed(); this.v.draw(); } }
  /** Opération réglée dans le panneau : sert à l'aperçu et à la validation. */
  private paramOp(sk: Sketch): string | null {
    const o = this.opt, T = this.tool, ids = this.sel.filter(i => entOf(sk, i)), c = sk.pts[o.center] ? o.center : 'O', C = S.P(sk, c);
    if (T === 'linpat') return S.linearPattern(sk, ids, { n: o.n, d: o.d, a: o.a, n2: o.n2, d2: o.d2, a2: o.a2, dim: o.patDim }); if (T === 'circpat') return S.circularPattern(sk, ids, c, o.cn, o.ca); if (T === 'rotate') return S.moveEnts(sk, ids, { k: 'rotate', o: C, a: o.turn }); if (T === 'scale') return S.moveEnts(sk, ids, { k: 'scale', o: C, s: o.factor });
    if (Math.hypot(o.dx, o.dy) < 1e-9) return 'Indiquez un déplacement, ou faites glisser la sélection.'; return S.moveEnts(sk, ids, { k: T as 'move' | 'copy', v: [o.dx, o.dy] });
  }
  applyParam() { if (!this.sel.length) { this.host.toast('Sélectionnez d’abord des éléments.'); return; } if (this.edit(sk => this.paramOp(sk))) { this.sel = []; this.setTool('select'); } }
  mirrorNow(axis: string) { const ids = this.sel.filter(s => s !== axis); if (!ids.length) { this.host.toast('Sélectionnez au moins un élément à symétriser.'); return; } if (this.edit(sk => { S.mirrorEnts(sk, ids, axis); })) { this.sel = []; this.setTool('select'); } }
  hover(p: PInfo | null) {
    if (!p) { if (this.hoverP) { this.hoverP = null; this.v.draw(); } return; } if (p.type === 'pen') this.penSeen = true; const q = this.to(p); if (!q) return; this.hoverP = q;
    if (shapeOf(this.tool)) { const on = this.pl.length > 0; this.cur = on ? this.snapCur(q, p.tol) : null; this.hoverSnap = on ? null : this.snap(q, p.tol); this.hoverId = null; } else { this.hoverId = this.hit(q, p.tol); this.hoverSnap = null; } this.v.draw();
  }
  private hoverId: string | null = null; private hoverSnap: Snap | null = null;

  // ---- relations et cotes
  addRelation(o: S.RelOption) {
    const list = o.make(); const sk0 = this.sk; if (o.k !== 'fix' && list.every(c => rankGain(sk0, { ...c, id: 'tmp' }) <= 0)) { const t: Sketch = JSON.parse(JSON.stringify(sk0)); list.forEach(c => S.addCon(t, c.k, c.e, c)); if (solve(t, { analyse: false }).ok) { this.host.toast('Relation déjà vérifiée par les autres.'); return; } }
    if (this.edit(sk => { for (const c of list) S.addCon(sk, c.k, c.e, { s: c.s }); }, 'Relation impossible : elle contredit les cotes ou relations existantes.')) { this.sel = []; this.host.changed(); this.v.draw(); }
  }
  toggleConstruction() { const ids = new Set(this.sel); this.edit(sk => { for (const e of sk.ents) if (ids.has(e.id)) { if (e.c) delete e.c; else e.c = true; } }); }
   /** Suppr : efface la sélection, cotes et relations comprises. */
  removeSel() { const ids = this.sel.slice(); const sk = this.sk; for (const s of this.sel) if (isPt(sk, s)) { const cl = pointClusters(sk); for (const e of sk.ents) if (S.ptsOf(e).some(p => cl(p) === cl(s)) && s !== 'O') ids.push(e.id); } this.sel = []; this.edit(k => S.remove(k, ids)); }
  /** Bascule une cote entre pilotante et pilotée. */
  drive(id: string) { this.edit(sk => { const c = sk.cons.find(c => c.id === id)!; if (!c.driven) { c.v = measure(sk, c); c.driven = true; return; } delete c.driven; c.v = measure(sk, c); const rest: Sketch = { ...sk, cons: sk.cons.filter(x => x.id !== id) }; if (rankGain(rest, c) <= 0) return 'Cette dimension est déjà imposée par les autres cotes ou relations.'; }); }
  removeCon(id: string) { this.sel = this.sel.filter(s => s !== id); this.edit(sk => { sk.cons = sk.cons.filter(c => c.id !== id); }); }
  editDim(id: string) { const c = this.sk.cons.find(c => c.id === id); if (!c) return; const u = c.k === 'ang' ? '°' : 'mm'; this.host.askDim(c.k === 'dia' ? 'Diamètre' : c.k === 'rad' ? 'Rayon' : c.k === 'ang' ? 'Angle' : 'Distance', c.driven ? measure(this.sk, c) : c.v!, u, v => { if (v <= 0 && c.k !== 'dis') { this.host.toast('La valeur doit être positive.'); return; } if (v < 0) { this.host.toast('La valeur doit être positive.'); return; } this.edit(sk => setDim(sk, id, v) ? null : 'Cette valeur rend l’esquisse impossible à résoudre.'); }, c.driven, () => this.removeCon(id)); }

  private dimTap(p: PInfo, q: V2) {
    const L = !this.picks.length ? this.labelAt(p) : null; if (L) { this.sel = [L]; this.v.draw(); this.host.changed(); this.editDim(L); return; } this.sel = []; const sk = this.sk;
    if (this.picks.length < 2) { let id = this.hit(q, p.tol); const e = id ? entOf(sk, id) : null; if (e?.t === 'point') id = e.p; if (!id) { const h = this.hitModel(q, p.tol * 0.8); if (h) id = h.vertex !== undefined ? this.linkVertex(sk, h.vertex) : this.linkEdge(sk, h.edge!); } if (id && !this.picks.includes(id) && this.dimFor([...this.picks, id], q)) { this.picks.push(id); this.hoverP = q; this.v.draw(); this.host.changed(); return; } if (id && !this.picks.length) return; }
    if (!this.picks.length) return; const c = this.dimFor(this.picks, q); if (!c) { this.reset(); this.v.draw(); return; } this.picks = []; let nid = '', driven = false;
    if (this.edit(s => { const full: Con = { ...c, id: 'tmp', v: measure(s, { ...c, id: 'tmp' }), pos: q }; driven = rankGain(s, full) <= 0; nid = S.addCon(s, full.k, full.e, { v: full.v, ax: full.ax, q: full.q, pos: q, ...(driven ? { driven: true } : {}) }); })) { if (driven) { this.sel = [nid]; this.host.toast('Cote pilotée (entre parenthèses) : cette dimension est déjà imposée. Suppr pour l’effacer.'); } else this.editDim(nid); } this.host.changed();
  }
  /** Cote correspondant à la sélection et à l'emplacement visé. */
  private dimFor(ids0: string[], at: V2): Omit<Con, 'id'> | null {
    const sk = this.sk, ids = ids0.length > 1 ? ids0.map(i => { const e = entOf(sk, i); return e?.t === 'ellipse' ? e.o : i; }) : ids0; if (ids.some(i => entOf(sk, i)?.t === 'spline')) return null; const es = ids.map(i => entOf(sk, i) ?? null); if (ids.length === 1) { const e = es[0]; if (!e) return { k: 'dis', e: ids }; if (e.t === 'ellipse') { const o = S.P(sk, e.o), g = (i: string) => { const p = S.P(sk, i); return Math.abs((p[0] - o[0]) * (at[1] - o[1]) - (p[1] - o[1]) * (at[0] - o[0])) / (d2(...p, ...o) || 1); }; return { k: 'dis', e: [e.o, g(e.a) <= g(e.b) ? e.a : e.b] }; } if (e.t === 'line') { const k = dimAxis(S.P(sk, e.a), S.P(sk, e.b), at); return { k: 'dis', e: ids, ...(k === 'lin' ? {} : { ax: k }) }; } return e.t === 'circle' ? { k: 'dia', e: ids } : e.t === 'arc' ? { k: 'rad', e: ids } : null; }
    const [a, b] = es; const isL = (e: Ent | null): e is LineE => e?.t === 'line';
    if (isL(a) && isL(b)) { const A = S.P(sk, a.a), B = S.P(sk, a.b), C = S.P(sk, b.a), D = S.P(sk, b.b), ux = B[0] - A[0], uy = B[1] - A[1], wx = D[0] - C[0], wy = D[1] - C[1], cr = ux * wy - uy * wx; if (Math.abs(cr) < 1e-4 * Math.hypot(ux, uy) * Math.hypot(wx, wy)) return { k: 'dis', e: ids }; const t = ((C[0] - A[0]) * wy - (C[1] - A[1]) * wx) / cr, o: V2 = [A[0] + ux * t, A[1] + uy * t], px = at[0] - o[0], py = at[1] - o[1]; return { k: 'ang', e: ids, q: [Math.sign((px * wy - py * wx) / cr) || 1, Math.sign((ux * py - uy * px) / cr) || 1] }; }
    if (isL(a) || isL(b)) return { k: 'dis', e: ids }; const c = (i: number): V2 => es[i] ? S.P(sk, (es[i] as CircleE).o) : S.P(sk, ids[i]); if (d2(...c(0), ...c(1)) < 1e-9) return null; const k = dimAxis(c(0), c(1), at); return { k: 'dis', e: ids, ...(k === 'lin' ? {} : { ax: k }) };
  }
  dimShape(c: Omit<Con, 'id'>) { return S.dimShapeOf(this.sk, c, 26 / this.v.zoom); }
  private labelAt(p: PInfo): string | null { const m = p.type === 'touch' ? 9 : 3; return this.labels.find(l => Math.abs(p.x - l.x) < l.w / 2 + m && Math.abs(p.y - l.y) < l.h / 2 + m)?.id ?? null; }

  // ---------------------------------------------------------------- affichage
  private S(p: V2): V2 { const q = this.v.project(toWorld(this.frame, p[0], p[1])); return [q[0], q[1]]; }
  private poly(c: CanvasRenderingContext2D, pts: V2[]) { pts.forEach((p, i) => { const q = this.S(p); i ? c.lineTo(...q) : c.moveTo(...q); }); }
  static curve(sk: Sketch, e: Ent, zoom: number): V2[] { if (e.t === 'line') return [S.P(sk, e.a), S.P(sk, e.b)]; if (e.t === 'point') return []; if (e.t === 'ellipse' || e.t === 'spline') { const k = curveOf(sk, e); return k ? sampleU(k, 0, 1, Math.max(0.02, Math.min(0.15, 2.2 / Math.sqrt(Math.max(1, (k.L ?? 1) * zoom))))).map(u => curveAt(k, u)) : []; } const o = S.P(sk, e.o), r = S.radiusOf(sk, e); let a0 = 0, w = TAU; if (e.t === 'arc') { const a = S.P(sk, e.a), b = S.P(sk, e.b); a0 = Math.atan2(a[1] - o[1], a[0] - o[0]); w = sweep(a0, Math.atan2(b[1] - o[1], b[0] - o[0])); } const n = Math.max(8, Math.min(180, Math.ceil(w * Math.sqrt(r * zoom) * 0.9))); return Array.from({ length: n + 1 }, (_, i) => [o[0] + r * Math.cos(a0 + w * i / n), o[1] + r * Math.sin(a0 + w * i / n)] as V2); }

  draw(c: CanvasRenderingContext2D) {
    const sk = this.host.sketchData(); if (!sk) return; const z = this.v.zoom, st = this.status; c.save(); c.lineJoin = c.lineCap = 'round'; if (this.host.snapGrid()) this.drawGrid(c);
    c.fillStyle = 'rgba(64,132,214,.13)'; for (const r of this.regions) { if (!r.fill || this.drag) continue; c.beginPath(); this.poly(c, loopPoints(r.outer)); c.closePath(); for (const h of r.holes) { this.poly(c, loopPoints(h)); c.closePath(); } c.fill('evenodd'); }
    const col = (id: string) => this.sel.includes(id) || this.picks.includes(id) || id === this.offId ? '#0a8f8f' : id === this.hoverId ? '#e07b12' : st.free.has(id) ? '#1a56e0' : '#111418';
    // axes d'origine
    const O = this.S([0, 0]); c.lineWidth = 1.5; for (const [v, k] of [[[24, 0], '#d23b2f'], [[0, 24], '#2c9a45']] as const) { const e = this.S([v[0] / z, v[1] / z]); c.strokeStyle = k; c.beginPath(); c.moveTo(...O); c.lineTo(...e); c.stroke(); }
    for (const e of sk.ents) { if (e.t === 'point') continue; const on = this.sel.includes(e.id) || this.picks.includes(e.id) || e.id === this.hoverId || e.id === this.offId; c.strokeStyle = e.ext?.lost ? '#b8860b' : e.ext && e.c && !on ? '#8a4fbf' : col(e.id); c.lineWidth = on ? 3.4 : e.c ? 1.4 : 2.2; c.setLineDash(e.c ? [10, 4, 2, 4] : []); c.beginPath(); this.poly(c, Sketcher.curve(sk, e, z)); c.stroke(); } c.setLineDash([]);
    const pe = new Set(sk.ents.filter(e => e.t === 'point').map(e => (e as any).p)); const cen = new Set(sk.ents.filter(e => e.t === 'circle' || e.t === 'arc' || e.t === 'ellipse').map(e => (e as CircleE).o));
    for (const id in sk.pts) { const q = this.S(S.P(sk, id)); const pt = sk.ents.find(e => e.t === 'point' && e.p === id); const on = this.sel.includes(id) || this.picks.includes(id) || id === this.hoverId || (pt && (this.sel.includes(pt.id) || pt.id === this.hoverId)); c.fillStyle = c.strokeStyle = on ? '#0a8f8f' : id === 'O' ? '#d23b2f' : col(id); c.lineWidth = 1.6; const r = on ? 5.5 : 3.4; if (pe.has(id) && id !== 'O') { c.beginPath(); c.moveTo(q[0] - 6, q[1]); c.lineTo(q[0] + 6, q[1]); c.moveTo(q[0], q[1] - 6); c.lineTo(q[0], q[1] + 6); c.stroke(); if (!on) continue; } c.beginPath(); if (cen.has(id) || id === 'O') c.arc(q[0], q[1], r, 0, TAU); else c.rect(q[0] - r, q[1] - r, 2 * r, 2 * r); c.fill(); }
    if (!this.drag && this.tool !== 'dim') { c.strokeStyle = '#d23b2f'; c.lineWidth = 1.6; for (const p of this.open) { const q = this.S(p); c.beginPath(); c.arc(q[0], q[1], 7, 0, TAU); c.stroke(); } }
    this.marks = []; if (this.host.showRelations()) this.drawMarks(c, sk); this.labels = []; for (const k of sk.cons) if (isDim(k)) this.drawDim(c, k, this.sel.includes(k.id) ? '#0a8f8f' : k.driven ? '#7b828a' : st.bad.includes(k.id) ? '#c62828' : '#2b3036');
    if (this.tool === 'dim' && this.picks.length) { const at = this.hoverP ?? [0, 0]; const d = this.dimFor(this.picks, at); if (d) this.drawDim(c, { ...d, id: '?', v: measure(sk, { ...d, id: '?' }), pos: at }, '#0a8f8f', false); }
    this.drawGhost(c, sk); c.restore();
  }
  private drawGrid(c: CanvasRenderingContext2D) {
    const g = this.grid() * 5, z = this.v.zoom; if (g * z < 12) return; const q = [[0, 0], [this.v.w, 0], [this.v.w, this.v.h], [0, this.v.h]].map(([x, y]) => this.v.onPlane(this.frame, x, y)); if (q.some(p => !p)) return; const xs = q.map(p => p![0]), ys = q.map(p => p![1]); const x0 = Math.floor(Math.min(...xs) / g), x1 = Math.ceil(Math.max(...xs) / g), y0 = Math.floor(Math.min(...ys) / g), y1 = Math.ceil(Math.max(...ys) / g); if (x1 - x0 > 160 || y1 - y0 > 160) return;
    c.lineWidth = 1; c.strokeStyle = 'rgba(70,95,125,.13)'; c.beginPath(); for (let x = x0; x <= x1; x++) { c.moveTo(...this.S([x * g, y0 * g])); c.lineTo(...this.S([x * g, y1 * g])); } for (let y = y0; y <= y1; y++) { c.moveTo(...this.S([x0 * g, y * g])); c.lineTo(...this.S([x1 * g, y * g])); } c.stroke();
  }
  private drawMarks(c: CanvasRenderingContext2D, sk: Sketch) {
    const G: Partial<Record<Con['k'], string>> = { hor: '—', ver: '|', par: '//', per: '⊥', tan: 'T', equ: '=', mid: 'M', sym: '⋈', fix: '⚓', col: '⋯', on: '∈' }; const n = new Map<string, number>(); c.font = '700 11px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const k of sk.cons) { const g = G[k.k]; if (!g || k.e.some(x => entOf(sk, x)?.ext && k.k === 'on')) continue; for (const id of k.k === 'sym' ? k.e.slice(0, 2) : k.k === 'on' || k.k === 'mid' ? k.e.slice(0, 1) : k.e) { const e = entOf(sk, id); let p: V2; if (e) { if (e.t === 'point') p = S.P(sk, e.p); else { const u = curveOf(sk, e); if (!u) continue; p = curveAt(u, e.t === 'circle' ? 0.125 : 0.5); } } else if (sk.pts[id]) p = S.P(sk, id); else continue; const q = this.S(p), i = n.get(id) ?? 0; n.set(id, i + 1); const x = q[0] + 13 + i * 18, y = q[1] + 13; const on = this.sel.includes(k.id); c.fillStyle = on ? '#0a8f8f' : 'rgba(226,240,222,.95)'; c.strokeStyle = on ? '#0a8f8f' : '#6a9a5b'; c.lineWidth = 1; c.beginPath(); c.roundRect(x - 8, y - 8, 16, 16, 3); c.fill(); c.stroke(); c.fillStyle = on ? '#fff' : '#33691e'; c.fillText(g, x, y + 0.5); this.marks.push({ id: k.id, x, y }); } }
  }
  private drawDim(c: CanvasRenderingContext2D, k: Con, col: string, reg = true) {
    const s = this.dimShape(k); if (!s) return; const at = k.pos ?? s.def, g = dimGeometry(s.d, at, 1 / this.v.zoom); c.strokeStyle = c.fillStyle = col; c.lineWidth = 1.1; c.beginPath(); for (const [a, b] of g.segs) { c.moveTo(...this.S(a)); c.lineTo(...this.S(b)); } c.stroke();
    for (const a of g.arcs) { c.beginPath(); const n = 40; this.poly(c, Array.from({ length: n + 1 }, (_, i) => { const t = a.a0 + (a.a1 - a.a0) * i / n; return [a.c[0] + a.r * Math.cos(t), a.c[1] + a.r * Math.sin(t)] as V2; })); c.stroke(); }
    const u = 1 / this.v.zoom; for (const a of g.arrows) { const [dx, dy] = a.d; c.beginPath(); this.poly(c, [a.p, [a.p[0] - dx * 9 * u - dy * 2.6 * u, a.p[1] - dy * 9 * u + dx * 2.6 * u], [a.p[0] - dx * 9 * u + dy * 2.6 * u, a.p[1] - dy * 9 * u - dx * 2.6 * u]]); c.fill(); }
    const v = k.driven || k.v === undefined ? measure(this.sk, k) : k.v; let t = k.k === 'dia' ? `Ø${fmt(v)}` : k.k === 'rad' ? `R${fmt(v)}` : k.k === 'ang' ? `${fmt(v)}°` : fmt(v); if (k.driven) t = `(${t})`; const q = this.S(g.text); c.font = '600 14px system-ui, sans-serif'; const w = c.measureText(t).width + 8; c.fillStyle = 'rgba(255,255,255,.86)'; c.beginPath(); c.roundRect(q[0] - w / 2, q[1] - 9, w, 18, 4); c.fill(); c.fillStyle = col; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, q[0], q[1] + 0.5); if (reg) this.labels.push({ id: k.id, x: q[0], y: q[1], w, h: 18 });
  }
  /** Forme en cours de tracé, accrochages et valeurs. */
  private drawGhost(c: CanvasRenderingContext2D, sk: Sketch) {
    const s = this.cur ?? this.hoverSnap, T = this.tool, sh = shapeOf(T); c.strokeStyle = '#e07b12'; c.lineWidth = 2; const info: string[] = []; const show = (k: Sketch, only?: (e: Ent) => boolean) => { for (const e of k.ents) if (e.t !== 'point' && (!only || only(e))) { c.setLineDash(e.c ? [10, 4, 2, 4] : []); c.beginPath(); this.poly(c, Sketcher.curve(k, e, this.v.zoom)); c.stroke(); } c.setLineDash([]); };
    if (sh) for (const a of this.pl) { const q = this.S(a.p); c.fillStyle = '#e07b12'; c.beginPath(); c.arc(q[0], q[1], 4, 0, TAU); c.fill(); }
    if (sh && this.pl.length && this.cur) {
      const pts = [...this.pl.map(x => x.p), this.cur.p], g: Sketch = { pts: { O: { x: 0, y: 0 } }, ents: [], cons: [], n: 0 }; const shut = T === 'spline' && this.pl.length > 2 && this.cur.p === this.pl[0].p; if (shut) pts.pop(); const last = pts.length > 1 && d2(...pts[pts.length - 1], ...pts[pts.length - 2]) * this.v.zoom < 1;
      if (T === 'arct') { const a = pts[0], b = pts[1], t = this.tangentAt(sk, this.pl[0]), o = t && S.tangentArc(a, t.t, b); if (o) { S.addEnt(g, { t: 'arc', o: S.addPt(g, ...o.o), a: S.addPt(g, ...(o.ccw ? a : b)), b: S.addPt(g, ...(o.ccw ? b : a)) }); info.push(`R${fmt(d2(...o.o, ...a), 2)}`); } }
      else if (T === 'spline') { if (last) pts.pop(); if (pts.length > 1) S.addEnt(g, { t: 'spline', p: pts.map(p => S.addPt(g, ...p)), ...(shut ? { closed: true } : {}) }); }
      else if (pts.length === sh.n && !last) { sh.mk(g, pts, [], this.opt); } else if (!last) { if (T === 'aslot' && pts.length === 3) SHAPES.arcc.mk(g, pts, [], this.opt); else pts.slice(1).forEach((p, i) => S.addEnt(g, { t: 'line', a: S.addPt(g, ...pts[i]), b: S.addPt(g, ...p) })); }
      show(g); if (sh.info && !last) info.push(...sh.info(pts, this.opt));
    }
    if ((T === 'offset' && this.offId) || (PARAM.includes(T) && this.sel.length)) {
      const o = this.opt; const key = JSON.stringify([T, this.offId, this.sel, o, sk.n, sk.pts]); if (key !== this.ghost.key) { const g: Sketch = JSON.parse(JSON.stringify(sk)); g.cons = PARAM.includes(T) ? [] : g.cons; let err = ''; try { err = (T === 'offset' ? S.offsetEnts(g, this.offId!, this.offOpt()) : this.paramOp(g)) ?? ''; } catch { err = 'Opération impossible sur cette géométrie.'; } this.ghost = { key, sk: err ? null : g, err }; }
      const g = this.ghost.sk; if (g) { const old = new Set(sk.ents.map(e => e.id)), mv = ['move', 'rotate', 'scale'].includes(T); show(g, e => mv ? this.sel.includes(e.id) : !old.has(e.id)); }
      if (['circpat', 'rotate', 'scale'].includes(T) && sk.pts[o.center]) { const q = this.S(S.P(sk, o.center)); c.strokeStyle = '#c62828'; c.lineWidth = 2; c.beginPath(); c.arc(q[0], q[1], 8, 0, TAU); c.moveTo(q[0] - 13, q[1]); c.lineTo(q[0] + 13, q[1]); c.moveTo(q[0], q[1] - 13); c.lineTo(q[0], q[1] + 13); c.stroke(); }
    }
    if (s) {
      const q = this.S(s.p); if (s.guide) { c.strokeStyle = 'rgba(26,86,224,.55)'; c.lineWidth = 1; c.setLineDash([4, 4]); for (const g of s.guide) { c.beginPath(); c.moveTo(...this.S(g)); c.lineTo(...q); c.stroke(); } c.setLineDash([]); }
      if (s.pid || s.mid || s.on || s.model) { c.strokeStyle = '#e0a800'; c.lineWidth = 2.5; c.beginPath(); c.arc(q[0], q[1], 9, 0, TAU); c.stroke(); } if (s.hv && this.cur && sh) info.push(s.hv === 'hor' ? '— Horizontale' : '| Verticale'); if (s.label) info.push(s.label);
      if (info.length) { const t = info.join('   '); c.font = '600 13px system-ui, sans-serif'; const w = c.measureText(t).width + 14; const x = Math.min(this.v.w - w - 4, q[0] + 18), y = Math.max(24, q[1] - 46); c.fillStyle = 'rgba(28,34,41,.9)'; c.beginPath(); c.roundRect(x, y - 13, w, 26, 5); c.fill(); c.fillStyle = '#fff'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(t, x + 7, y + 0.5); }
    }
  }
}
