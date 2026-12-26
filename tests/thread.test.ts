import { beforeAll, describe, expect, it } from 'vitest';
import { newFeature, threadFor } from '../src/core/defaults';
import type { Feature } from '../src/core/types';
import type { Engine } from '../src/kernel/engine';
import { slices, threadProfile } from '../src/kernel/thread';
import { B, makeEngine, meshVol, sk, watertight } from './helpers/build';

let E: Engine; beforeAll(async () => { E = await makeEngine(); });
const ok = (f: Feature[]) => { const r = E.rebuild(f); expect(r.feats.filter(x => x.error || x.warning).map(x => `${x.id}: ${x.error ?? x.warning}`)).toEqual([]); return r; };
const ref = (r: any, t: (f: any) => boolean) => { const f = r.mesh.faces.find(t); if (!f) throw new Error('face absente : ' + r.mesh.faces.map((x: any) => x.n + '/' + x.t).join(' ')); return { n: f.n, p: f.p, t: f.t }; };
const PI = Math.PI;
/** aire d'une section : la même à toute hauteur, par symétrie hélicoïdale */
const section = (g: Parameters<typeof threadProfile>[0]) => { const { pr } = threadProfile(g); let a = 0; pr.forEach((p, i) => { const q = i < 3 ? pr[i + 1] : [pr[0][0], g.p]; a += (q[1] - p[1]) * (p[0] ** 2 + p[0] * q[0] + q[0] ** 2) / 3; }); return PI * a / g.p; };

const bolt = (d: number, L: number): Feature[] => [sk('S1', new B().circ(0, 0, d / 2).s), newFeature('extrude', 'E1', 'tige', { sketch: 'S1', depth: L }), sk('S2', new B().circ(0, 0, d).s), newFeature('extrude', 'E2', 'tête', { sketch: 'S2', depth: 5, reverse: true })];

describe('filetage', () => {
  it('découpe des surfaces par tour', () => { const q = slices([[0, 0], [20, 0], [22, 1], [2, 1]], 1); expect(q.length).toBe(5); const area = q.reduce((t, c) => t + Math.abs(c.reduce((s, a, i) => { const b = c[(i + 1) % c.length].p; return s + a.p[0] * b[1] - b[0] * a.p[1]; }, 0)) / 2, 0); expect(area).toBeCloseTo(20, 9); });
  it('taille proposée d’après le cylindre', () => { expect(threadFor(8, false)).toBe('M8'); expect(threadFor(5, true)).toBe('M6'); expect(threadFor(4.2, true)).toBe('M5'); expect(threadFor(5.9, false)).toBe('M6'); });
  it('vis M6 : volume exact, maillage étanche, tête intacte', () => {
    const f = bolt(6, 20); let r = ok(f); f.push(newFeature('thread', 'T', 't', { faces: [ref(r, x => x.t === 'cyl' && Math.abs(x.r - 3) < 1e-6)], size: 'M6', dia: 6, pitch: 1, chamfer: false })); r = ok(f);
    const want = PI * 36 * 5 + 20 * section({ inner: false, r: 3, p: 1, gap: 0.1, body: 3 }); expect(E.mass().solids).toBe(1); expect(Math.abs(E.mass().volume - want) / want).toBeLessThan(2e-4); const m = E.exportMesh(0.01, 0.1); expect(watertight(m)).toBe(0); expect(Math.abs(meshVol(m) - want) / want).toBeLessThan(2e-3); expect(m.max[1]).toBeCloseTo(20, 4); expect(m.min[1]).toBeCloseTo(-5, 4);
    (f[4] as any).chamfer = true; ok(f); expect(E.mass().volume).toBeLessThan(want - 1); (f[4] as any).left = true; ok(f); const st = new TextDecoder().decode(E.exportStep('vis')); expect(st).toMatch(/B_SPLINE_SURFACE/);
  });
  it('longueur partielle depuis le bout libre ; chanfrein et congé existants', () => {
    const f = bolt(10, 40); let r = ok(f); const rim = r.mesh!.edges.find(e => e.t === 'circle' && Math.abs(e.m[1] - 40) < 1e-6)!; f.push(newFeature('chamfer', 'C', 'c', { dist: 1, edges: [{ f: rim.f, m: rim.m, t: rim.t }] })); r = ok(f); const v0 = E.mass().volume;
    f.push(newFeature('thread', 'T', 't', { faces: [ref(r, x => x.t === 'cyl' && Math.abs(x.r - 5) < 1e-6)], size: 'M10', dia: 10, pitch: 1.5, end: 'blind', length: 15 })); r = ok(f); const per = PI * 25 - section({ inner: false, r: 5, p: 1.5, gap: 0.1, body: 5 }); expect(v0 - E.mass().volume).toBeGreaterThan(per * 13); expect(v0 - E.mass().volume).toBeLessThan(per * 15); expect(r.mesh!.faces.some(x => x.t === 'cyl' && Math.abs(x.r! - 5) < 1e-6)).toBe(true); expect(watertight(E.exportMesh(0.02, 0.15))).toBe(0);
    f[4] = newFeature('fillet', 'C', 'c', { radius: 1, edges: [{ f: rim.f, m: rim.m, t: rim.t }] }); ok(f); expect(watertight(E.exportMesh(0.02, 0.15))).toBe(0);
  });
  it('écrou M8 et plaque à plusieurs taraudages', () => {
    const f: Feature[] = [sk('S1', new B().circ(0, 0, 8).circ(0, 0, 3.4).s), newFeature('extrude', 'E1', 'écrou', { sketch: 'S1', depth: 7 })]; let r = ok(f); f.push(newFeature('thread', 'T', 't', { faces: [ref(r, x => x.t === 'cyl' && x.inner)], size: 'M8', dia: 8, pitch: 1.25, chamfer: false })); r = ok(f);
    const want = 7 * (PI * 64 - section({ inner: true, r: 4, p: 1.25, gap: 0.1, body: 3.4 })); expect(Math.abs(E.mass().volume - want) / want).toBeLessThan(3e-4); (f[2] as any).chamfer = true; ok(f); expect(watertight(E.exportMesh(0.02, 0.15))).toBe(0); expect(E.mass().volume).toBeLessThan(want);
    const g: Feature[] = [sk('S1', new B().rect(0, 0, 40, 20).s), newFeature('extrude', 'E1', 'p', { sketch: 'S1', depth: 8 })]; r = ok(g); g.push(sk('S2', new B().pt(10, 10).pt(30, 10).s, { k: 'face', ref: ref(r, x => x.n === 'E1:end') }), newFeature('hole', 'H', 'h', { sketch: 'S2', dia: 5, usage: 'tap', preset: 'M6' })); r = ok(g); const v0 = E.mass().volume;
    g.push(newFeature('thread', 'T', 't', { faces: r.mesh!.faces.filter(x => x.t === 'cyl').map(x => ({ n: x.n, p: x.p, t: x.t })), size: 'M6', dia: 6, pitch: 1 })); ok(g); expect(E.mass().volume).toBeLessThan(v0 - 60); expect(watertight(E.exportMesh(0.02, 0.15))).toBe(0);
    // trou borgne : le filet s'arrête au fond du cylindre, la pointe du foret reste
    (g[3] as any).end = 'blind'; (g[3] as any).depth = 6; ok(g); expect(watertight(E.exportMesh(0.02, 0.15))).toBe(0);
    g.push(newFeature('mirror', 'M', 'm', { seeds: ['H', 'T'], plane: { k: 'std', p: 'front' } })); expect(E.rebuild(g).feats.at(-1)!.error).toBeUndefined();
  });
  it('refuse clairement les cas impossibles', () => {
    const f = bolt(6, 20); const r = ok(f); const t = newFeature('thread', 'T', 't', { faces: [ref(r, x => x.t === 'cyl' && Math.abs(x.r - 3) < 1e-6)], size: 'M10', dia: 10, pitch: 1.5 }); f.push(t); const e = () => E.rebuild(f).feats[4]; expect(e().error).toMatch(/trop petit/); Object.assign(t, { dia: 4, pitch: 0.7 }); expect(e().error).toMatch(/trop gros/); Object.assign(t, { dia: 6, pitch: 1, faces: [ref(r, x => x.t === 'plane')] }); expect(e().error).toMatch(/cylindrique/); t.faces = []; expect(e().error).toMatch(/Sélectionnez/);
  });
});
