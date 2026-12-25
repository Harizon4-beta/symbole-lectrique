import fs from 'node:fs';
import { expect, test } from 'vitest';
import { emptySketch, newDoc, newFeature, HOLES } from '../src/core/defaults';
import * as S from '../src/core/sketchops';
import { solve } from '../src/core/solver';
import type { Doc, FaceRef, Feature, PlaneRef, Sketch } from '../src/core/types';
import { makeEngine } from './helpers/build';

/** Pièce d'exemple livrée avec l'application ; régénérée avec WRITE=1. */
test('la pièce d’exemple se reconstruit sans erreur et ses esquisses sont totalement contraintes', async () => {
  const E = await makeEngine(); const file = new URL('../src/core/example.json', import.meta.url);
  if (process.env.WRITE) {
    const d: Doc = newDoc('Support percé'); const L: Feature[] = d.features; const id = () => 'f' + ++d.n; let r = E.rebuild(L); const run = () => { r = E.rebuild(L); };
    const face = (y: number): PlaneRef => { const m = r.mesh!.faces.find(f => f.t === 'plane' && f.nrm![1] > 0.99 && Math.abs(f.p[1] - y) < 1e-6)!; return { k: 'face', ref: { n: m.n, p: m.p, t: m.t } as FaceRef }; };
    const edges = (f: (e: NonNullable<typeof r.mesh>['edges'][0]) => boolean) => r.mesh!.edges.filter(f).map(e => ({ f: e.f, m: e.m, t: e.t })); const sketch = (name: string, plane: PlaneRef, make: (s: Sketch) => void) => { const s = emptySketch(); make(s); expect(solve(s).ok).toBe(true); const i = id(); L.push(newFeature('sketch', i, name, { plane, sk: s })); return i; };
    const a = sketch('Esquisse1', { k: 'std', p: 'top' }, s => { S.centerRectangle(s, [0, 0], [40, 25], 'O'); const l = s.ents.filter(e => e.t === 'line' && !e.c) as any[]; const h = l.find(e => Math.abs(s.pts[e.a].y - s.pts[e.b].y) < 1e-9 && s.pts[e.a].y < 0), v = l.find(e => Math.abs(s.pts[e.a].x - s.pts[e.b].x) < 1e-9 && s.pts[e.a].x > 0); S.addCon(s, 'dis', [h.id], { v: 80, pos: [0, -34] }); S.addCon(s, 'dis', [v.id], { v: 50, pos: [50, 0] }); });
    L.push(newFeature('extrude', id(), 'Boss.-Extru.1', { sketch: a, depth: 10 })); run(); L.push(newFeature('fillet', id(), 'Congé1', { radius: 8, edges: edges(e => e.t === 'line' && Math.abs(e.p0[1] - e.p1[1]) > 5) })); run();
    const circ = (dia: number, at: number) => (s: Sketch) => { const c = S.addEnt(s, { t: 'circle', o: 'O', r: dia / 2 }); S.addCon(s, 'dia', [c], { v: dia, pos: [at, at] }); };
    const b = sketch('Esquisse2', face(10), circ(30, 19)); L.push(newFeature('extrude', id(), 'Boss.-Extru.2', { sketch: b, depth: 25 })); run(); const c = sketch('Esquisse3', face(35), circ(16, 15)); L.push(newFeature('extrude', id(), 'Enlèv. mat.-Extru.1', { op: 'cut', sketch: c, end: 'through' })); run();
    const p = sketch('Esquisse4', face(10), s => { const q = S.addPt(s, 30, 15); S.addEnt(s, { t: 'point', p: q }); S.addCon(s, 'dis', ['O', q], { v: 30, ax: 'h', pos: [15, 30] }); S.addCon(s, 'dis', ['O', q], { v: 15, ax: 'v', pos: [46, 8] }); }); const M = HOLES.M5; const h = id(); L.push(newFeature('hole', h, 'Perçage1', { sketch: p, kind: 'cbore', preset: 'M5', dia: M.clear, cbDia: M.cb[0], cbDepth: M.cb[1] })); run();
    L.push(newFeature('linear', id(), 'Répétition linéaire1', { seeds: [h], dir: { k: 'std', p: 'x' }, reverse: true, count: 2, spacing: 60, dir2: { k: 'std', p: 'z' }, count2: 2, spacing2: 30, reverse2: false })); run();
    L.push(newFeature('fillet', id(), 'Congé2', { radius: 3, edges: edges(e => e.t === 'circle' && Math.abs(e.m[1] - 10) < 1e-6 && Math.abs(e.r! - 15) < 1e-6) })); run(); L.push(newFeature('chamfer', id(), 'Chanfrein1', { dist: 1, edges: edges(e => e.t === 'circle' && Math.abs(e.m[1] - 35) < 1e-6) }));
    d.material = 'PETG'; d.color = '#3a7bbf'; d.planes = false; fs.writeFileSync(file, JSON.stringify(d));
  }
  const d = JSON.parse(fs.readFileSync(file, 'utf8')) as Doc; const r = E.rebuild(d.features); expect(r.feats.filter(f => f.error || f.warning)).toEqual([]);
  for (const f of d.features) if (f.type === 'sketch') expect(solve(JSON.parse(JSON.stringify(f.sk))).dof).toBe(0); expect(r.mesh!.solids).toBe(1); const m = E.mass(); console.log(m.volume);
  expect(r.mesh!.faces.filter(f => f.t === 'cyl' && Math.abs(f.r! - 2.75) < 1e-6).length).toBe(4); expect(m.max[0] - m.min[0]).toBeCloseTo(80, 4); expect(m.max[1] - m.min[1]).toBeCloseTo(35, 4);
});
