// Pièces d'essai de la macro SolidWorks : elles couvrent chaque fonction et les cas qui demandent un traitement à part.
import fs from 'node:fs';
import { emptySketch, newFeature } from '../../src/core/defaults';
import * as S from '../../src/core/sketchops';
import { solve } from '../../src/core/solver';
import type { EdgeMeta, FaceMeta, Feature, PlaneRef, Sketch } from '../../src/core/types';
import type { Engine } from '../../src/kernel/engine';
import { B, bracket, sk } from './build';

/** Pièce en cours : ajoute des fonctions et retrouve ses faces et arêtes. */
class Part {
  f: Feature[] = []; constructor(public E: Engine) {}
  add(...x: Feature[]) { this.f.push(...x); return this; }
  x(type: any, id: string, o: any = {}) { this.f.push(newFeature(type, id, o.name ?? id, o)); return this; }
  s(id: string, b: B | Sketch, plane?: PlaneRef) { this.f.push(sk(id, b instanceof B ? b.s : b, plane)); return this; }
  get mesh() { const r = this.E.rebuild(this.f); const bad = r.feats.find(q => q.error); if (bad) throw new Error(`${bad.id} : ${bad.error}`); return r.mesh!; }
  faces(q: (m: FaceMeta) => boolean) { return this.mesh.faces.filter(q).map(m => ({ n: m.n, p: m.p, t: m.t })); }
  on(q: (m: FaceMeta) => boolean): PlaneRef { return { k: 'face', ref: this.faces(q)[0] }; }
  up(y: number) { return this.on(m => m.t === 'plane' && m.nrm![1] > 0.99 && Math.abs(m.p[1] - y) < 1e-6); }
  edges(q: (m: EdgeMeta) => boolean) { return this.mesh.edges.filter(q).map(e => ({ f: e.f, m: e.m, t: e.t })); }
}
const box = (E: Engine, w: number, d: number, h: number) => new Part(E).s('S1', new B().rect(-w / 2, -d / 2, w, d)).x('extrude', 'E1', { sketch: 'S1', depth: h });
const std = (p: 'front' | 'top' | 'right'): PlaneRef => ({ k: 'std', p }); const ax = (p: 'x' | 'y' | 'z') => ({ k: 'std', p });

export const PARTS: Record<string, (E: Engine) => Feature[]> = {
  exemple: () => JSON.parse(fs.readFileSync(new URL('../../src/core/example.json', import.meta.url), 'utf8')).features,
  equerre: E => bracket(E),
  /** vis à tête six pans avec filetage et chanfrein d'entrée */
  vis: E => {
    const hex = new B(); const p = Array.from({ length: 6 }, (_, i) => hex.p(6.5 / Math.cos(Math.PI / 6) * Math.cos(i * Math.PI / 3), 6.5 / Math.cos(Math.PI / 6) * Math.sin(i * Math.PI / 3))); p.forEach((a, i) => hex.e({ t: 'line', a, b: p[(i + 1) % 6] }));
    const P = new Part(E).s('S1', hex).x('extrude', 'E1', { sketch: 'S1', depth: 5.3, name: 'Tête' }).s('S2', new B().circ(0, 0, 4)).x('extrude', 'E2', { sketch: 'S2', depth: 30, reverse: true, name: 'Tige' });
    return P.x('thread', 'T', { name: 'Filetage1', faces: P.faces(m => m.t === 'cyl'), size: 'M8', dia: 8, pitch: 1.25, end: 'blind', length: 20 }).f;
  },
  /** taraudages répétés, puis symétrie du taraudage */
  taraudages: E => {
    const P = box(E, 80, 40, 10); P.s('S2', new B().pt(-30, 10), P.up(10)).x('hole', 'H', { sketch: 'S2', dia: 5, usage: 'tap', name: 'Perçage M6' });
    P.x('thread', 'T', { name: 'Taraudage', faces: P.faces(m => m.t === 'cyl'), size: 'M6', dia: 6, pitch: 1 }).x('linear', 'L', { seeds: ['H', 'T'], dir: ax('x'), count: 3, spacing: 20 }); return P.x('mirror', 'M', { seeds: ['L', 'H', 'T'], plane: std('front') }).f;
  },
  plaque: E => { const P = box(E, 90, 30, 5); return P.x('text', 'T', { name: 'Texte1', plane: P.up(5), text: 'Été 2025 & Co', font: 'droite-gras', size: 8, depth: 0.8, op: 'cut', angle: 5, x: 3 }).f; },
  relief: E => { const P = box(E, 90, 30, 5); return P.x('text', 'T', { name: 'Texte1', plane: P.up(5), text: 'Expo\nn°8', font: 'manuscrite', size: 7, depth: 1, op: 'boss' }).f; },
  /** trous borgnes : pointe de foret, lamage, fraisure, deux perçages sur la même esquisse, répétition circulaire */
  percages: E => {
    const P = new Part(E).s('S1', new B().circ(0, 0, 40)).x('extrude', 'E1', { sketch: 'S1', depth: 20 }); P.s('S2', new B().pt(28, 0), P.up(20)).x('hole', 'H1', { sketch: 'S2', kind: 'cbore', dia: 5, cbDia: 10, cbDepth: 5, end: 'blind', depth: 12 });
    P.x('circular', 'C', { seeds: ['H1'], axis: { k: 'face', ref: P.faces(m => m.t === 'cyl' && Math.abs(m.r! - 40) < 1e-6)[0] }, count: 5 }); P.s('S3', new B().pt(0, 8).pt(0, -8), P.up(20)).x('hole', 'H2', { sketch: 'S3', kind: 'csink', dia: 4, csDia: 9, csAngle: 90, end: 'blind', depth: 9 });
    P.s('S4', new B().pt(10, 0).pt(-10, 0), P.up(20)).x('hole', 'H3', { sketch: 'S4', dia: 3 }); return P.x('hole', 'H4', { sketch: 'S4', dia: 6, end: 'blind', depth: 3 }).f;
  },
  /** esquisse très contrainte sur le plan de dessus, angle, égalité, symétrie, tangences */
  cotes: () => {
    const s = emptySketch(); const O = 'O'; const p = [[-20, -10], [20, -10], [20, 10], [-20, 10]].map(q => S.addPt(s, q[0], q[1])); const L = p.map((a, i) => S.addEnt(s, { t: 'line', a, b: p[(i + 1) % 4] })); const ax1 = S.addEnt(s, { t: 'line', a: S.addPt(s, 0, -15), b: S.addPt(s, 0, 15), c: true });
    S.addCon(s, 'hor', [L[0]]); S.addCon(s, 'ver', [L[1]]); S.addCon(s, 'par', [L[0], L[2]]); S.addCon(s, 'per', [L[0], L[3]]); S.addCon(s, 'ver', [ax1]); S.addCon(s, 'on', [O, ax1]); S.addCon(s, 'sym', [p[0], p[1], ax1]); S.addCon(s, 'dis', [L[0]], { v: 40 }); S.addCon(s, 'dis', [L[1]], { v: 20 }); S.addCon(s, 'dis', [O, L[0]], { v: 10 });
    const c1 = S.addEnt(s, { t: 'circle', o: S.addPt(s, -10, 0), r: 4 }), c2 = S.addEnt(s, { t: 'circle', o: S.addPt(s, 10, 0), r: 4 }); S.addCon(s, 'equ', [c1, c2]); S.addCon(s, 'dia', [c1], { v: 8 }); const o1 = (s.ents.find(e => e.id === c1) as any).o, o2 = (s.ents.find(e => e.id === c2) as any).o; S.addCon(s, 'hor', [o1, O]); S.addCon(s, 'sym', [o1, o2, ax1]); S.addCon(s, 'dis', [o1, o2], { v: 20, ax: 'h' });
    const r = solve(s); if (!r.ok) throw new Error('esquisse'); const t = emptySketch(); const q = [[0, 0], [30, 0], [15, 20]].map(z => S.addPt(t, z[0], z[1])); const M = q.map((a, i) => S.addEnt(t, { t: 'line', a, b: q[(i + 1) % 3] })); S.addCon(t, 'coi', [q[0], O]); S.addCon(t, 'hor', [M[0]]); S.addCon(t, 'dis', [M[0]], { v: 30 }); S.addCon(t, 'ang', [M[0], M[2]], { v: 60, q: [1, -1] }); S.addCon(t, 'ang', [M[0], M[1]], { v: 45, q: [-1, 1] }); if (!solve(t).ok) throw new Error('triangle');
    return [sk('S1', s), newFeature('extrude', 'E1', 'Boss.-Extru.1', { sketch: 'S1', depth: 6 }), sk('S2', t, std('right')), newFeature('extrude', 'E2', 'Boss.-Extru.2', { sketch: 'S2', depth: 8, end: 'mid' })];
  },
  /** congé, trois sortes de chanfrein, coque */
  finitions: E => {
    const P = box(E, 60, 40, 25); const v = (x: number, z: number) => P.edges(e => e.t === 'line' && Math.abs(e.m[1] - 12.5) < 1e-6 && Math.abs(e.m[0] - x) < 1e-6 && Math.abs(e.m[2] - z) < 1e-6);
    P.x('fillet', 'F', { radius: 6, edges: v(30, 20) }); P.x('chamfer', 'C1', { mode: 'dd', dist: 3, dist2: 6, edges: v(-30, 20) }); P.x('chamfer', 'C2', { mode: 'da', dist: 5, angle: 30, edges: v(-30, -20) }); P.x('chamfer', 'C3', { dist: 2, edges: v(30, -20) }); return P.x('shell', 'K', { thickness: 2, faces: P.faces(m => m.t === 'plane' && m.nrm![1] > 0.99) }).f;
  },
  revolutions: E => {
    const b = new B().rect(5, 0, 10, 20); const a = b.e({ t: 'line', a: b.p(0, -5), b: b.p(0, 25), c: true }); const P = new Part(E).s('S1', b, std('front')).x('revolve', 'R1', { sketch: 'S1', axis: { k: 'line', sketch: 'S1', ent: a } }).s('S2', new B().rect(14, 5, 6, 6), std('front')).x('revolve', 'R2', { sketch: 'S2', axis: ax('y'), angle: 90, mid: true });
    return P.s('S3', new B().rect(13, 15, 4, 3), std('front')).x('revolve', 'R3', { sketch: 'S3', op: 'cut', axis: ax('y'), angle: 120, reverse: true }).f;
  },
  /** plan décalé, plan incliné, balayage, lissages */
  surfaces: E => {
    const p = new B(); const a = p.p(0, 0), b = p.p(0, 30), c = p.p(10, 40), d = p.p(40, 40); p.e({ t: 'line', a, b }); p.e({ t: 'arc', o: p.p(10, 30), a: c, b }); p.e({ t: 'line', a: c, b: d }); const P = new Part(E).s('S1', new B().circ(0, 0, 4)).s('S2', p, std('front')).x('sweep', 'W', { sketch: 'S1', path: 'S2' });
    P.x('plane', 'P1', { base: std('top'), offset: 15, reverse: true }).s('S3', new B().rect(-12, -12, 24, 24), { k: 'feat', id: 'P1' }).s('S4', new B().circ(0, 0, 4)).x('loft', 'L', { sketches: ['S3', 'S4'] });
    P.x('plane', 'P2', { base: std('top'), offset: 40, angle: 30, axis: 'x' }); return P.s('S5', new B().rect(20, -30, 10, 60), { k: 'feat', id: 'P2' }).x('extrude', 'E9', { sketch: 'S5', depth: 3 }).f;
  },
  /** conditions de fin et dépouilles */
  extrusions: E => {
    const P = box(E, 60, 40, 10); P.s('S2', new B().rect(-25, -15, 12, 12), P.up(10)).x('extrude', 'E2', { sketch: 'S2', depth: 12, draft: 8 }); const top = P.faces(m => m.t === 'plane' && m.nrm![1] > 0.99 && Math.abs(m.p[1] - 22) < 1e-6)[0];
    P.s('S3', new B().rect(5, -15, 10, 10)).x('extrude', 'E3', { sketch: 'S3', end: 'upto', upto: top }); P.s('S4', new B().circ(0, 5, 3), std('front')).x('extrude', 'E4', { sketch: 'S4', op: 'cut', end: 'both' }); P.s('S5', new B().circ(20, 5, 4), std('front')).x('extrude', 'E5', { sketch: 'S5', end: 'mid', depth: 60, draft: 3 });
    return P.s('S6', new B().circ(-20, 10, 4)).x('extrude', 'E6', { sketch: 'S6', depth: 14, dir2: true, depth2: 5 }).f;
  },
  /** contours choisis dans une esquisse qui se croise, corps séparés, symétrie de corps, répétition dans deux directions */
  contours: E => {
    const P = new Part(E).s('S1', new B().rect(0, 0, 30, 20).rect(20, 10, 30, 20)).x('extrude', 'E1', { sketch: 'S1', depth: 5 }); P.x('extrude', 'E2', { sketch: 'S1', depth: 9, regions: [{ k: '', p: [25, 15] }] });
    P.s('S2', new B().rect(4, 4, 3, 3)).x('extrude', 'E3', { sketch: 'S2', op: 'cut', end: 'through', reverse: true }).x('linear', 'L', { seeds: ['E3'], dir: ax('x'), count: 3, spacing: 6, dir2: ax('z'), count2: 2, spacing2: 5, reverse2: true }); return P.x('mirror', 'M', { bodies: true, plane: std('right') }).f;
  },
  /** ellipse, ellipse et spline ajustées, spline fermée */
  courbes: E => {
    const s = emptySketch(); const el = S.addEnt(s, { t: 'ellipse', o: 'O', a: S.addPt(s, 0, 30), b: S.addPt(s, -18, 0) }), l = S.addEnt(s, { t: 'line', a: S.addPt(s, -40, 5), b: S.addPt(s, 40, 5) }); S.trim(s, el, [0, -18 * 0 - 30]); void l; S.trim(s, l, [-35, 5]); S.trim(s, l, [35, 5]); solve(s);
    const w = emptySketch(); S.addEnt(w, { t: 'spline', p: [[-6, 8], [0, 14], [7, 9], [1, 6]].map(q => S.addPt(w, q[0], q[1] + 6)), closed: true });
    const u = emptySketch(); const sp = S.addEnt(u, { t: 'spline', p: [[-30, 0], [-12, 9], [6, -4], [30, 6]].map(q => S.addPt(u, q[0], q[1])) }), a = S.addEnt(u, { t: 'line', a: S.addPt(u, -20, 20), b: S.addPt(u, -20, -20) }), b = S.addEnt(u, { t: 'line', a: S.addPt(u, 20, 20), b: S.addPt(u, 20, -20) }), c = S.addEnt(u, { t: 'line', a: u.ents.find(e => e.id === a)! && (u.ents.find(e => e.id === a) as any).b, b: (u.ents.find(e => e.id === b) as any).b }); void c;
    S.trim(u, sp, [-29, 0.6]); S.trim(u, sp, [29, 5.7]); S.trim(u, a, [-20, 19]); S.trim(u, b, [20, 19]); solve(u);
    return new Part(E).s('S1', s).x('extrude', 'E1', { sketch: 'S1', depth: 12 }).s('S2', w).x('extrude', 'E2', { sketch: 'S2', op: 'cut', end: 'through', reverse: true }).s('S3', u, std('top')).x('extrude', 'E3', { sketch: 'S3', depth: 5 }).f;
  },
  /** hélice, balayage à profil circulaire, hélice conique, échelle */
  ressort: E => new Part(E).s('S1', new B().circ(3, 2, 10), std('top')).x('helix', 'H1', { sketch: 'S1', pitch: 6, turns: 3.5, start: 30, cw: true }).x('sweep', 'W1', { round: true, dia: 2.5, path: 'H1' })
    .s('S2', new B().circ(40, 0, 6)).x('helix', 'H2', { sketch: 'S2', by: 'hp', pitch: 5, height: 15, taper: 10, taperOut: true, reverse: true }).x('sweep', 'W2', { round: true, dia: 2, path: 'H2', merge: false }).x('scale', 'K', { factor: 0.5, about: 'origin' }).f,
  /** corps multiples : déplacer, copier, combiner, soustraire, fractionner, supprimer */
  corps: E => {
    const P = box(E, 40, 30, 10); P.s('S2', new B().rect(15, -5, 20, 10)).x('extrude', 'E2', { sketch: 'S2', depth: 6, merge: false }); const top = (x: number) => P.faces(m => m.t === 'plane' && m.nrm![1] > 0.99 && Math.abs(m.p[0] - x) < 8).slice(0, 1), low = () => P.faces(m => m.t === 'plane' && m.nrm![1] > 0.99).sort((a, b) => a.p[1] - b.p[1]);
    void top; P.x('move', 'M1', { bodiesRef: [low()[0]], dx: 0, dy: 2, dz: 3, axis: ax('y'), angle: 30, copy: true }); P.x('combine', 'C1', { mode: 'sub', main: low()[2], bodiesRef: [low()[1]] }); P.x('combine', 'C2', { mode: 'add', bodiesRef: low().slice(0, 2) });
    P.s('S3', new B().rect(60, 0, 10, 10)).x('extrude', 'E3', { sketch: 'S3', depth: 8, merge: false }).x('split', 'F1', { plane: std('right') }); P.x('delbody', 'D1', { bodiesRef: P.faces(m => m.t === 'plane' && m.nrm![0] > 0.99 && Math.abs(m.p[0] - 70) < 1e-6) }); return P.x('split', 'F2', { plane: std('front'), keep: 'back' }).f;
  },
  /** dépouille, axes de référence, répétition par esquisse, parois minces */
  reperes: E => {
    const P = box(E, 60, 40, 12); P.x('draft', 'D', { neutral: P.up(12), faces: P.faces(m => m.t === 'plane' && Math.abs(m.nrm![1]) < 0.01), angle: 5 }); P.x('axis', 'X1', { kind: 'planes', p1: std('front'), p2: std('right') });
    P.s('S2', new B().circ(20, 0, 2), P.up(12)).x('extrude', 'E2', { sketch: 'S2', depth: 5 }).x('circular', 'C', { seeds: ['E2'], axis: { k: 'feat', id: 'X1' }, count: 3, angle: 90 }).s('S3', new B().pt(20, 12).pt(-20, 12).pt(-20, -12), P.up(12)).x('skpat', 'R', { seeds: ['E2'], sketch: 'S3' });
    const s = emptySketch(); const a = S.addPt(s, -10, -14), b = S.addPt(s, -10, -4), c = S.addPt(s, 6, -4); S.addEnt(s, { t: 'line', a, b }); S.addEnt(s, { t: 'line', a: b, b: c }); return P.s('S4', s, P.up(12)).x('extrude', 'E3', { sketch: 'S4', depth: 8, thin: { side: 'mid', t1: 2, t2: 2, flip: false } }).f;
  },
};
