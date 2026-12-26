// Mise en plan des filetages : représentation simplifiée, rapide, sans toucher à la pièce réelle.
import { expect, it } from 'vitest';
import { newFeature } from '../src/core/defaults';
import { autoDims, dimText } from '../src/export/sheet';
import type { ProjView } from '../src/core/types';
import { B, makeEngine, sk } from './helpers/build';

const arcs = (w: ProjView, k: 'smooth' | 'hidden' | 'visible') => w[k].flatMap(p => p.t === 'c' ? [[+p.r.toFixed(3), +(p.a1 - p.a0).toFixed(2)]] : []);
it('vis M8 : trait fin, cote M8×1,25, pas de cercle de chanfrein', async () => {
  const E = await makeEngine(); const f: any[] = [sk('S1', new B().circ(0, 0, 4).s), newFeature('extrude', 'E1', 'b', { sketch: 'S1', depth: 20 }), sk('S2', new B().circ(0, 0, 7).s), newFeature('extrude', 'E2', 'b', { sketch: 'S2', depth: 5, reverse: true })];
  let r = E.rebuild(f); const c = r.mesh!.faces.find(x => x.t === 'cyl' && Math.abs(x.r! - 4) < 1e-6)!; f.push(newFeature('thread', 'T', 't', { faces: [{ n: c.n, p: c.p, t: c.t }], dia: 8, pitch: 1.25, size: 'M8' })); r = E.rebuild(f); expect(r.feats[4].error).toBeUndefined(); const v0 = E.mass().volume;
  const t0 = performance.now(); const v = E.project(['front', 'top', 'left', 'iso']); expect(performance.now() - t0).toBeLessThan(4000); expect(E.mass().volume).toBeCloseTo(v0, 6);
  expect(v.front!.smooth.filter(p => p.t === 'l' && Math.abs(Math.abs(p.a[0]) - (4 - 0.61343 * 1.25)) < 1e-6)).toHaveLength(2); expect(arcs(v.top!, 'smooth')).toContainEqual([+(4 - 0.61343 * 1.25).toFixed(3), 4.71]); expect(arcs(v.top!, 'visible').map(a => a[0]).sort()).toEqual([4, 7]);
  expect(v.front!.max[1]).toBeCloseTo(20, 5); let n = 0; expect(autoDims(v, 1, () => 'd' + n++).filter(d => d.k === 'dia').map(dimText).sort()).toEqual(['M8×1,25', 'Ø14']);
});
it('taraudages répétés dans une plaque', async () => {
  const E = await makeEngine(); const f: any[] = [sk('S1', new B().rect(-20, -10, 40, 20).s), newFeature('extrude', 'E1', 'b', { sketch: 'S1', depth: 8 }), sk('S2', new B().circ(-10, 0, 2.5).s), newFeature('extrude', 'E2', 'c', { op: 'cut', sketch: 'S2', end: 'both' })];
  let r = E.rebuild(f); const c = r.mesh!.faces.find(x => x.t === 'cyl')!; f.push(newFeature('thread', 'T', 't', { faces: [{ n: c.n, p: c.p, t: c.t }], dia: 6, pitch: 1, size: 'M6' })); f.push(newFeature('mirror', 'M', 'm', { plane: { k: 'std', p: 'right' }, seeds: ['E2', 'T'] })); r = E.rebuild(f); expect(r.feats.map(x => x.error)).toEqual(Array(6).fill(undefined));
  const v = E.project(['front', 'top', 'left']); expect(v.top!.threads).toHaveLength(2); expect(arcs(v.top!, 'smooth').filter(a => a[0] === 3)).toHaveLength(2); expect(v.front!.hidden.filter(p => p.t === 'l' && Math.abs(p.a[0] - p.b[0]) < 1e-9 && [7, 13].some(x => Math.abs(Math.abs(p.a[0]) - x) < 1e-6))).toHaveLength(4);
  let n = 0; expect(autoDims(v, 1, () => 'd' + n++).filter(d => d.k === 'dia').map(dimText)).toContain('2× M6×1');
});
