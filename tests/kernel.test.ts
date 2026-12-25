import fs from 'node:fs';
import init from 'replicad-opencascadejs';
import { beforeAll, describe, expect, it } from 'vitest';
import { newFeature } from '../src/core/defaults';
import type { Ent, Feature, Sketch } from '../src/core/types';
import { Engine } from '../src/kernel/engine';

let E: Engine;
beforeAll(async () => {
  const wasmBinary = fs.readFileSync(new URL('../node_modules/replicad-opencascadejs/dist/replicad_single.wasm', import.meta.url));
  E = new Engine(await init({ wasmBinary, print: () => {}, printErr: () => {} } as any));
});
export class B {
  s: Sketch = { pts: { O: { x: 0, y: 0 } }, ents: [], cons: [], n: 0 };
  p(x: number, y: number) { const id = 'p' + ++this.s.n; this.s.pts[id] = { x, y }; return id; }
  e(e: any) { const id = 'e' + ++this.s.n; this.s.ents.push({ id, ...e } as Ent); return id; }
  rect(x: number, y: number, w: number, h: number) { const q = [this.p(x, y), this.p(x + w, y), this.p(x + w, y + h), this.p(x, y + h)]; q.forEach((a, i) => this.e({ t: 'line', a, b: q[(i + 1) % 4] })); return this; }
  circ(x: number, y: number, r: number) { this.e({ t: 'circle', o: this.p(x, y), r }); return this; }
  pt(x: number, y: number) { this.e({ t: 'point', p: this.p(x, y) }); return this; }
}
const sk = (id: string, s: Sketch, plane: any = { k: 'std', p: 'top' }) => newFeature('sketch', id, id, { sk: s, plane });
const run = (f: Feature[]) => { const r = E.rebuild(f); return r; };
const ok = (f: Feature[]) => { const r = run(f); expect(r.feats.filter(x => x.error || x.warning).map(x => `${x.id}: ${x.error ?? x.warning}`)).toEqual([]); return r; };
const faceRef = (r: any, t: (f: any) => boolean) => { const f = r.mesh.faces.find(t); return { n: f.n, p: f.p, t: f.t }; };
const PI = Math.PI;

describe('noyau', () => {
  it('extrusion, enlèvement sur face, congé qui suit la modification', () => {
    const f: Feature[] = [sk('S1', new B().rect(0, 0, 40, 30).s), newFeature('extrude', 'E1', 'b', { sketch: 'S1', depth: 10 })];
    let r = ok(f); expect(E.mass().volume).toBeCloseTo(12000, 6); expect(r.mesh!.faces.length).toBe(6); expect(r.mesh!.edges.length).toBe(12); expect(r.mesh!.verts.length).toBe(8);
    expect(r.mesh!.max).toEqual([expect.closeTo(40, 5), expect.closeTo(10, 5), expect.closeTo(0, 5)]);
    const top = faceRef(r, x => x.n === 'E1:end'); expect(top.p[1]).toBeCloseTo(10, 6);
    f.push(sk('S2', new B().circ(20, 15, 5).s, { k: 'face', ref: top }), newFeature('extrude', 'E2', 'c', { op: 'cut', sketch: 'S2', end: 'through' }));
    r = ok(f); expect(E.mass().volume).toBeCloseTo(12000 - PI * 250, 4);
    const rim = r.mesh!.edges.find(e => e.t === 'circle' && Math.abs(e.m[1] - 10) < 1e-6)!;
    f.push(newFeature('fillet', 'F1', 'f', { radius: 1, edges: [{ f: rim.f, m: rim.m, t: rim.t }] })); ok(f); const v1 = E.mass().volume; expect(v1).toBeLessThan(12000 - PI * 250);
    // on change la hauteur : l'esquisse, le perçage et le congé suivent
    (f[1] as any).depth = 25; r = ok(f); expect(E.mass().volume - (30000 - PI * 25 * 25)).toBeCloseTo(v1 - (12000 - PI * 250), 4);
  });
  it('corps séparés, fusion, coque, chanfrein', () => {
    const f: Feature[] = [sk('S1', new B().rect(0, 0, 20, 20).rect(50, 0, 10, 10).s), newFeature('extrude', 'E1', 'b', { sketch: 'S1', depth: 10 })];
    let r = ok(f); expect(r.mesh!.solids).toBe(2);
    f.push(sk('S2', new B().rect(10, 0, 45, 5).s), newFeature('extrude', 'E2', 'b2', { sketch: 'S2', depth: 10 })); r = ok(f); expect(r.mesh!.solids).toBe(1);
    const g: Feature[] = [sk('S1', new B().rect(0, 0, 40, 30).s), newFeature('extrude', 'E1', 'b', { sketch: 'S1', depth: 10 })]; r = ok(g);
    g.push(newFeature('shell', 'H', 'h', { thickness: 2, faces: [faceRef(r, x => x.n === 'E1:end')] })); r = ok(g); expect(E.mass().volume).toBeCloseTo(12000 - 36 * 26 * 8, 4); expect(r.mesh!.faces.length).toBe(11);
    const e = r.mesh!.edges.find(e => e.t === 'line' && Math.abs(e.m[1] - 5) < 1e-6 && Math.abs(e.l - 10) < 1e-6)!; g.push(newFeature('chamfer', 'C', 'c', { dist: 1, edges: [{ f: e.f, m: e.m }] })); ok(g); expect(E.mass().volume).toBeCloseTo(12000 - 36 * 26 * 8 - 5, 4);
  });
  it('révolution complète et partielle', () => {
    const b = new B().rect(5, 0, 10, 20); const ax = b.e({ t: 'line', a: b.p(0, 0), b: b.p(0, 20), c: true }); const s = sk('S1', b.s, { k: 'std', p: 'front' });
    ok([s, newFeature('revolve', 'R', 'r', { sketch: 'S1', axis: { k: 'line', sketch: 'S1', ent: ax } })]); expect(E.mass().volume).toBeCloseTo(PI * (225 - 25) * 20, 3);
    const r = ok([s, newFeature('revolve', 'R', 'r', { sketch: 'S1', angle: 90, mid: true, axis: { k: 'line', sketch: 'S1', ent: ax } })]); expect(E.mass().volume).toBeCloseTo(PI * 200 * 5, 3); expect(r.mesh!.max[2]).toBeCloseTo(15 * Math.SQRT1_2, 3); expect(r.mesh!.min[2]).toBeCloseTo(-15 * Math.SQRT1_2, 3);
  });
  it('perçages lamés + répétitions linéaire et circulaire, symétrie', () => {
    const f: Feature[] = [sk('S1', new B().circ(0, 0, 40).s), newFeature('extrude', 'E1', 'b', { sketch: 'S1', depth: 12 })]; let r = ok(f); const top = faceRef(r, x => x.n === 'E1:end');
    f.push(sk('S2', new B().pt(30, 0).s, { k: 'face', ref: top }), newFeature('hole', 'P', 'p', { sketch: 'S2', kind: 'cbore', dia: 5, cbDia: 10, cbDepth: 5 })); ok(f); const one = PI * (25 * 5 + 6.25 * 7), base = PI * 1600 * 12; expect(E.mass().volume).toBeCloseTo(base - one, 3);
    f.push(newFeature('circular', 'C', 'c', { seeds: ['P'], axis: { k: 'face', ref: faceRef(r, x => x.t === 'cyl') }, count: 6 })); r = ok(f); expect(E.mass().volume).toBeCloseTo(base - 6 * one, 3); expect(r.mesh!.solids).toBe(1);
    const g: Feature[] = [sk('S1', new B().rect(0, 0, 100, 20).s), newFeature('extrude', 'E1', 'b', { sketch: 'S1', depth: 5 }), sk('S2', new B().circ(10, 10, 3).s), newFeature('extrude', 'E2', 'c', { op: 'cut', sketch: 'S2', end: 'through', reverse: true }),
      newFeature('linear', 'L', 'l', { seeds: ['E2'], dir: { k: 'std', p: 'x' }, count: 5, spacing: 15 }), newFeature('mirror', 'M', 'm', { bodies: true, plane: { k: 'std', p: 'right' } })]; ok(g); expect(E.mass().volume).toBeCloseTo(2 * (10000 - 5 * PI * 45), 3); expect(E.mass().solids).toBe(1);
  });
  it('balayage coudé, lissage, dépouille, plan décalé', () => {
    const p = new B(); const a = p.p(0, 0), b = p.p(0, 30), c = p.p(40, 30); p.e({ t: 'line', a, b }); p.e({ t: 'line', a: b, b: c });
    ok([sk('S1', new B().circ(0, 0, 3).s, { k: 'std', p: 'top' }), sk('S2', p.s, { k: 'std', p: 'front' }), newFeature('sweep', 'W', 'w', { sketch: 'S1', path: 'S2' })]); expect(E.mass().volume).toBeCloseTo(PI * 9 * 70, 1);
    ok([sk('S1', new B().rect(-10, -10, 20, 20).s), newFeature('plane', 'P', 'p', { base: { k: 'std', p: 'top' }, offset: 30 }), sk('S2', new B().rect(-5, -5, 10, 10).s, { k: 'feat', id: 'P' }), newFeature('loft', 'L', 'l', { sketches: ['S1', 'S2'], ruled: true })]); expect(E.mass().volume).toBeCloseTo(30 / 3 * (400 + 100 + 200), 3);
    ok([sk('S1', new B().rect(-10, -10, 20, 20).s), newFeature('extrude', 'E', 'e', { sketch: 'S1', depth: 10, draft: 45 / 4.5 })]); const h = 10 - 10 * Math.tan(10 * PI / 180); expect(E.mass().volume).toBeCloseTo(10 / 3 * (400 + 4 * h * h + 40 * h), 3);
  });
  it('messages d’erreur utiles', () => {
    const o = new B(); o.e({ t: 'line', a: o.p(0, 0), b: o.p(10, 0) }); expect(run([sk('S1', o.s), newFeature('extrude', 'E', 'e', { sketch: 'S1' })]).feats[1].error).toMatch(/ouvert/);
    const f: Feature[] = [sk('S1', new B().rect(0, 0, 10, 10).s), newFeature('extrude', 'E', 'e', { sketch: 'S1', depth: 5 })]; const r = ok(f); const e = r.mesh!.edges[0]; f.push(newFeature('fillet', 'F', 'f', { radius: 50, edges: [{ f: e.f, m: e.m }] })); const q = run(f); expect(q.feats[2].error).toMatch(/Congé impossible/); expect(E.mass().volume).toBeCloseTo(500, 6);
  });
  it('STEP aller-retour puis fonctions sur la pièce importée ; mesure ; projection', () => {
    const f: Feature[] = [sk('S1', new B().rect(0, 0, 40, 30).circ(20, 15, 5).s), newFeature('extrude', 'E1', 'b', { sketch: 'S1', depth: 10 })]; ok(f); const st = E.exportStep('Pièce été'); const txt = new TextDecoder().decode(st); expect(txt).toMatch(/MANIFOLD_SOLID_BREP/); expect(txt).toMatch(/SI_UNIT\(\.MILLI\.,\.METRE\.\)/);
    const v = E.project(['front', 'top', 'left', 'iso']); expect(v.top!.visible.some(p => p.t === 'c' && Math.abs(p.r - 5) < 1e-6)).toBe(true); expect(v.front!.hidden.length).toBeGreaterThanOrEqual(2); expect(v.front!.max[0] - v.front!.min[0]).toBeCloseTo(40, 4); const polys = v.iso!.visible.filter(p => p.t === 'p') as any[]; expect(polys.length).toBeGreaterThan(0); for (const p of polys) expect(p.pts.length).toBeLessThan(120);
    E.setBlob('x', st); const g: Feature[] = [newFeature('import', 'I', 'i', { blob: 'x', file: 'a.step' })]; const r = ok(g); expect(E.mass().volume).toBeCloseTo(12000 - PI * 250, 4);
    const c = r.mesh!.faces.find(x => x.t === 'cyl')!, l = r.mesh!.faces.find(x => x.t === 'plane' && x.nrm![0] < -0.9)!; expect(E.distance({ k: 'face', ref: c }, { k: 'face', ref: l }).d).toBeCloseTo(15, 5);
    const t = r.mesh!.faces.find(x => x.t === 'plane' && x.nrm![1] > 0.9)!; g.push(sk('S9', new B().rect(2, 2, 5, 5).s, { k: 'face', ref: t }), newFeature('extrude', 'E9', 'z', { sketch: 'S9', depth: 3 })); ok(g); expect(E.mass().volume).toBeCloseTo(12000 - PI * 250 + 75, 4);
  });
  it('mémoire stable sur 60 reconstructions', () => {
    const f: Feature[] = [sk('S1', new B().rect(0, 0, 40, 30).circ(20, 15, 5).s), newFeature('extrude', 'E1', 'b', { sketch: 'S1', depth: 10 })]; const r = ok(f); const e = r.mesh!.edges.filter(e => e.t === 'line' && Math.abs(e.l - 10) < 1e-6).map(e => ({ f: e.f, m: e.m })); f.push(newFeature('fillet', 'F', 'f', { radius: 3, edges: e }));
    const h0 = E.heap(); let ms = 0; for (let i = 0; i < 60; i++) { (f[1] as any).depth = 10 + i * 0.5; ms += ok(f).ms; } console.log('tas', h0, '→', E.heap(), 'Mo ;', (ms / 60).toFixed(1), 'ms/reconstruction'); expect(E.heap() - h0).toBeLessThan(120);
  });
});
