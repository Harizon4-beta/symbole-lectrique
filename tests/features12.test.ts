import { beforeAll, describe, expect, it } from 'vitest';
import { newFeature } from '../src/core/defaults';
import type { Feature, V3 } from '../src/core/types';
import type { Engine } from '../src/kernel/engine';
import { B, makeEngine, meshVol, sk, watertight } from './helpers/build';

let E: Engine; beforeAll(async () => { E = await makeEngine(); }, 60000);
const run = (f: Feature[]) => { const r = E.rebuild(f); const bad = r.feats.find(x => x.error); if (bad) throw new Error(`${bad.id}: ${bad.error}`); return r; };
const err = (f: Feature[]) => E.rebuild(f).feats.find(x => x.error)?.error;
const vol = (f: Feature[], solids = 1) => { const r = run(f), v = E.mass().volume, m = r.mesh!; expect(m.solids).toBe(solids); expect(watertight(m)).toBe(0); expect(Math.abs(meshVol(m) - v) / v).toBeLessThan(0.02); return v; };
const cx = () => E.mass().c[0];
const face = (f: Feature[], n: V3, d: number, near?: V3) => { const m = run(f).mesh!.faces.filter(x => x.t === 'plane' && x.nrm!.every((c, i) => Math.abs(c - n[i]) < 1e-6) && Math.abs(x.p[0] * n[0] + x.p[1] * n[1] + x.p[2] * n[2] - d) < 1e-6).sort((a, b) => near ? Math.hypot(...a.p.map((c, i) => c - near[i])) - Math.hypot(...b.p.map((c, i) => c - near[i])) : 0)[0]; return { n: m.n, p: m.p }; };
const box = (id: string, x: number, y: number, w: number, h: number, d: number, more = {}) => [sk(id, new B().rect(x, y, w, h).s), newFeature('extrude', id + 'e', id, { sketch: id, depth: d, ...more })];
const ell = () => { const b = new B(); b.e({ t: 'ellipse', o: b.p(0, 0), a: b.p(20, 0), b: b.p(0, 10) }); return b; };

describe('courbes dans le noyau', () => {
  it('extrude ellipse, ellipse haute et portion d’ellipse', () => {
    expect(vol([sk('A', ell().s), newFeature('extrude', 'X', 'X', { sketch: 'A', depth: 5 })])).toBeCloseTo(Math.PI * 1000, 2);
    const t = new B(); t.e({ t: 'ellipse', o: t.p(5, 5), a: t.p(11, 13), b: t.p(5 - 16, 5 + 12) }); expect(vol([sk('A', t.s), newFeature('extrude', 'X', 'X', { sketch: 'A', depth: 5 })])).toBeCloseTo(Math.PI * 200 * 5, 2);
    const h = new B(); const p = h.p(20, 0), q = h.p(-20, 0); h.e({ t: 'ellipse', o: h.p(0, 0), a: h.p(20, 0), b: h.p(0, 10), p, q }); h.e({ t: 'line', a: q, b: p }); expect(vol([sk('A', h.s), newFeature('extrude', 'X', 'X', { sketch: 'A', depth: 5 })])).toBeCloseTo(Math.PI * 500, 2);
    const v = new B(); const a = v.p(0, 10), b = v.p(0, -10); v.e({ t: 'ellipse', o: v.p(0, 0), a: v.p(6, 0), b: v.p(0, 10), p: a, q: b }); v.e({ t: 'line', a, b }); expect(vol([sk('A', v.s), newFeature('extrude', 'X', 'X', { sketch: 'A', depth: 5 })])).toBeCloseTo(Math.PI * 30 * 5, 2);
  });
  it('extrude splines ouvertes, fermées et ajustées', () => {
    const b = new B(); const a = b.p(0, 0), z = b.p(40, 0); b.e({ t: 'spline', p: [z, b.p(30, 14), b.p(12, 9), a] }); b.e({ t: 'line', a, b: z }); const v = vol([sk('A', b.s), newFeature('extrude', 'X', 'X', { sketch: 'A', depth: 5 })]); expect(v).toBeGreaterThan(1500); expect(v).toBeLessThan(2600);
    const c = new B(); c.e({ t: 'spline', closed: true, p: [c.p(0, 0), c.p(20, -5), c.p(25, 15), c.p(5, 20)] }); expect(vol([sk('A', c.s), newFeature('extrude', 'X', 'X', { sketch: 'A', depth: 5 })])).toBeGreaterThan(1500);
    const g = [sk('A', c.s), newFeature('extrude', 'X', 'X', { sketch: 'A', depth: 5 }), sk('C', ell().s), newFeature('extrude', 'Y', 'Y', { sketch: 'C', op: 'cut', end: 'through' })]; expect(vol(g)).toBeGreaterThan(500);
    const r = new B(); const p = r.p(0, 0), q = r.p(0, 30); r.e({ t: 'spline', p: [p, r.p(12, 8), r.p(6, 20), q] }); const ax = r.e({ t: 'line', a: q, b: p }); expect(vol([sk('A', r.s, { k: 'std', p: 'front' }), newFeature('revolve', 'R', 'R', { sketch: 'A', axis: { k: 'line', sketch: 'A', ent: ax } })])).toBeGreaterThan(3000);
    const w = new B(); w.e({ t: 'spline', p: [w.p(0, 0), w.p(20, 15), w.p(45, 5)] }); const s = new B().circ(0, 0, 3); expect(vol([sk('P', w.s, { k: 'std', p: 'front' }), sk('S', s.s, { k: 'std', p: 'right' }), newFeature('sweep', 'W', 'W', { sketch: 'S', path: 'P' })])).toBeGreaterThan(900);
  });
});
describe('fonctions ajoutées', () => {
  it('fait des fonctions minces', () => {
    const b = new B(); const p = [[0, 0], [40, 0], [40, 30]].map(q => b.p(q[0], q[1])); b.e({ t: 'line', a: p[0], b: p[1] }); b.e({ t: 'line', a: p[1], b: p[2] }); const f = (thin: any) => [sk('A', b.s), newFeature('extrude', 'X', 'X', { sketch: 'A', depth: 10, thin })];
    expect(vol(f({ side: 'mid', t1: 2, t2: 0, flip: false }))).toBeCloseTo((82 + 58) * 10, 3); expect(vol(f({ side: 'one', t1: 2, t2: 0, flip: false }))).toBeCloseTo((84 + 60) * 10, 3); expect(vol(f({ side: 'one', t1: 2, t2: 0, flip: true }))).toBeCloseTo((80 + 56) * 10, 3); expect(vol(f({ side: 'two', t1: 2, t2: 1, flip: false }))).toBeGreaterThan(2000);
    expect(err([sk('A', b.s), newFeature('extrude', 'X', 'X', { sketch: 'A', depth: 10 })])).toContain('Fonction mince');
    const r = [sk('A', new B().rect(0, 0, 40, 30).s), newFeature('extrude', 'X', 'X', { sketch: 'A', depth: 10, thin: { side: 'one', t1: 2, t2: 0, flip: true } })]; expect(vol(r)).toBeCloseTo((1200 - 36 * 26) * 10, 3);
  });
  it('trace des hélices et balaie dessus', () => {
    const c = new B().circ(0, 0, 15), h = newFeature('helix', 'H', 'H', { sketch: 'C', by: 'pt', pitch: 6, turns: 4 }); const o = run([sk('C', c.s), h]).feats[1]; expect(o.curve!.length).toBeGreaterThan(100); const e = o.curve![o.curve!.length - 1]; expect(Math.hypot(...o.curve![0].map((x, i) => x - e[i]))).toBeCloseTo(24, 6);
    const L = 4 * Math.hypot(2 * Math.PI * 15, 6); expect(Math.abs(vol([sk('C', c.s), h, newFeature('sweep', 'S', 'S', { path: 'H', round: true, dia: 3 })]) / (Math.PI * 2.25 * L) - 1)).toBeLessThan(0.01);
    const p = new B().rect(13, -1, 4, 2); expect(Math.abs(vol([sk('C', c.s), { ...h, start: 0 } as Feature, sk('P', p.s, { k: 'std', p: 'front' }), newFeature('sweep', 'S', 'S', { sketch: 'P', path: 'H' })]) / (8 * L) - 1)).toBeLessThan(0.02);
    expect(vol([sk('C', c.s), newFeature('helix', 'H', 'H', { sketch: 'C', by: 'hp', pitch: 8, height: 32, taper: 8, taperOut: true, cw: true }), newFeature('sweep', 'S', 'S', { path: 'H', round: true, dia: 3 })])).toBeGreaterThan(2000);
  });
  it('dépouille, met à l’échelle', () => {
    const f = box('A', 0, 0, 40, 30, 20), side = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]] as V3[]; const faces = side.map(n => face(f, n, n[0] === 1 ? 40 : n[2] === -1 ? 30 : 0)); const t = Math.tan(5 * Math.PI / 180), fr = (s: number) => { let v = 0; for (let i = 0; i < 2000; i++) { const z = (i + 0.5) / 100, k = 2 * z * t * s; v += (40 + k) * (30 + k) / 100; } return v; };
    const d = newFeature('draft', 'D', 'D', { neutral: { k: 'std', p: 'top' }, faces, angle: 5 }); expect(vol([...f, d])).toBeCloseTo(fr(-1), 1); expect(vol([...f, { ...d, reverse: true } as Feature])).toBeCloseTo(fr(1), 1); expect(run([...f, d]).mesh!.faces.length).toBe(6);
    const s = newFeature('scale', 'S', 'S', { factor: 1.1 }); expect(vol([...f, s])).toBeCloseTo(24000 * 1.331, 2); run([...f, s]); expect(cx()).toBeCloseTo(20, 5); run([...f, { ...s, about: 'origin' } as Feature]); expect(cx()).toBeCloseTo(22, 5);
  });
  it('combine, déplace, supprime et fractionne des corps', () => {
    const f = [...box('A', 0, 0, 40, 30, 20), ...box('B', 30, 10, 30, 10, 10, { merge: false })]; expect(run(f).mesh!.solids).toBe(2); const a = face(f, [-1, 0, 0], 0), b = face(f, [1, 0, 0], 60); const c = (mode: string, m: any = null, r: any[] = [a, b]) => newFeature('combine', 'K', 'K', { mode, main: m, bodiesRef: r } as any);
    expect(vol([...f, c('add')])).toBeCloseTo(24000 + 2000, 3); expect(vol([...f, c('common')])).toBeCloseTo(1000, 3); expect(vol([...f, c('sub', a, [b])])).toBeCloseTo(23000, 3); expect(err([...f, c('add', null, [a])])).toContain('deux corps');
    expect(vol([...f, newFeature('delbody', 'D', 'D', { bodiesRef: [a] })])).toBeCloseTo(3000, 3); expect(vol([...f, newFeature('delbody', 'D', 'D', { bodiesRef: [a], keep: true })])).toBeCloseTo(24000, 3);
    expect(vol([...f, newFeature('move', 'M', 'M', { bodiesRef: [b], dx: 50 })], 2)).toBeCloseTo(27000, 3); expect(vol([...f, newFeature('move', 'M', 'M', { bodiesRef: [b], dx: 50, copy: true })], 3)).toBeCloseTo(30000, 3); run([...f, newFeature('move', 'M', 'M', { bodiesRef: [], axis: { k: 'std', p: 'y' }, angle: 90 })]); expect(E.mass().volume).toBeCloseTo(27000, 3);
    const s = newFeature('split', 'Z', 'Z', { plane: { k: 'std', p: 'right' } }); expect(err([...f, s])).toContain('ne coupe'); const g = [...box('A', -10, 0, 40, 30, 20), s]; expect(vol(g, 2)).toBeCloseTo(24000, 3); expect(vol([g[0], g[1], { ...s, keep: 'front' } as Feature])).toBeCloseTo(18000, 3); expect(vol([g[0], g[1], { ...s, keep: 'back' } as Feature])).toBeCloseTo(6000, 3);
  });
  it('utilise des axes de référence et des points d’esquisse', () => {
    const f = box('A', 0, 0, 40, 30, 10), axes = [newFeature('axis', 'X1', 'X1', { kind: 'planes', p1: { k: 'std', p: 'front' }, p2: { k: 'std', p: 'right' } })]; const o = run([...f, ...axes]).feats[2].axis!; expect(Math.abs(o.d[1])).toBeCloseTo(1, 9);
    const g = [...f, ...axes, newFeature('circular', 'C', 'C', { bodies: true, axis: { k: 'feat', id: 'X1' }, count: 4 })]; expect(vol(g)).toBeCloseTo(48000, 2);
    const vs = run(f).mesh!.verts.filter(v => Math.abs(v.m[0]) < 1e-6 && Math.abs(v.m[2]) < 1e-6).map(v => ({ m: v.m, f: v.f })); expect(vs.length).toBe(2); expect(Math.abs(run([...f, newFeature('axis', 'X2', 'X2', { kind: 'points', verts: vs as any })]).feats[2].axis!.d[1])).toBeCloseTo(1, 9);
    const h = [...f, sk('H', new B().circ(5, 5, 2).s), newFeature('extrude', 'T', 'T', { sketch: 'H', op: 'cut', end: 'through', reverse: true }), sk('Q', new B().pt(5, 5).pt(20, 8).pt(33, 22).s), newFeature('skpat', 'R', 'R', { seeds: ['T'], sketch: 'Q' })]; expect(vol(h)).toBeCloseTo(12000 - 3 * Math.PI * 40, 2);
  });
});
