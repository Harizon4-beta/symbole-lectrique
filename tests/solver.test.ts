import { describe, expect, it } from 'vitest';
import { measure, rankGain, setDim, solve } from '../src/core/solver';
import type { Con, Sketch } from '../src/core/types';

const rect = (): Sketch => ({
  pts: { O: { x: 0, y: 0 }, p1: { x: 1, y: 2 }, p2: { x: 38, y: 2.4 }, p3: { x: 39, y: 21 }, p4: { x: 0.5, y: 20 } },
  ents: [{ id: 'l1', t: 'line', a: 'p1', b: 'p2' }, { id: 'l2', t: 'line', a: 'p2', b: 'p3' }, { id: 'l3', t: 'line', a: 'p3', b: 'p4' }, { id: 'l4', t: 'line', a: 'p4', b: 'p1' }],
  cons: [{ id: 'c1', k: 'hor', e: ['l1'] }, { id: 'c2', k: 'ver', e: ['l2'] }, { id: 'c3', k: 'hor', e: ['l3'] }, { id: 'c4', k: 'ver', e: ['l4'] }], n: 10,
});
const D = (id: string, e: string[], v: number, x: Partial<Con> = {}): Con => ({ id, k: 'dis', e, v, ...x });

describe('solveur', () => {
  it('rectangle : ddl 4 → 0 et cotes exactes', () => {
    const s = rect(); expect(solve(s).dof).toBe(4);
    s.cons.push(D('d1', ['l1'], 40), D('d2', ['l2'], 25)); expect(solve(s).dof).toBe(2);
    s.cons.push({ id: 'c5', k: 'coi', e: ['p1', 'O'] });
    const r = solve(s); expect(r).toMatchObject({ ok: true, dof: 0 }); expect(r.free.size).toBe(0);
    expect(s.pts.p3.x).toBeCloseTo(40, 8); expect(s.pts.p3.y).toBeCloseTo(25, 8);
    expect(setDim(s, 'd1', 400)).toBe(true); expect(s.pts.p3.x).toBeCloseTo(400, 6);
    expect(rankGain(s, D('d3', ['l3'], 400))).toBe(0);
  });
  it('conflit détecté et esquisse inchangée', () => {
    const s = rect(); s.cons.push(D('d1', ['l1'], 40)); solve(s); const b = JSON.stringify(s.pts);
    s.cons.push(D('d9', ['l3'], 55)); const r = solve(s); expect(r.ok).toBe(false); expect(r.bad.length).toBeGreaterThan(0); expect(JSON.stringify(s.pts)).toBe(b);
  });
  it('indique quelles entités restent libres', () => {
    const s = rect(); s.cons.push({ id: 'c5', k: 'coi', e: ['p1', 'O'] }, D('d1', ['l1'], 40));
    const r = solve(s); expect(r.dof).toBe(1); expect(r.free.has('l1')).toBe(false); expect(r.free.has('l3')).toBe(true);
  });
  it('rainure : tangences aux extrémités, 0 ddl', () => {
    const s: Sketch = { n: 1, pts: { O: { x: 0, y: 0 }, a: { x: 0, y: 5 }, b: { x: 30, y: 5.2 }, c: { x: 30.3, y: -5 }, d: { x: 0, y: -4.8 }, m: { x: 30, y: 0.2 }, n: { x: 0.1, y: 0 } },
      ents: [{ id: 'l1', t: 'line', a: 'a', b: 'b' }, { id: 'l2', t: 'line', a: 'd', b: 'c' }, { id: 'a1', t: 'arc', o: 'm', a: 'c', b: 'b' }, { id: 'a2', t: 'arc', o: 'n', a: 'a', b: 'd' }],
      cons: [{ id: 't1', k: 'tan', e: ['l1', 'a1'] }, { id: 't2', k: 'tan', e: ['l2', 'a1'] }, { id: 't3', k: 'tan', e: ['l1', 'a2'] }, { id: 't4', k: 'tan', e: ['l2', 'a2'] },
        { id: 'o', k: 'coi', e: ['n', 'O'] }, { id: 'h', k: 'hor', e: ['l1'] }, { id: 'pp', k: 'par', e: ['l1', 'l2'] }, D('L', ['n', 'm'], 40), { id: 'R', k: 'rad', e: ['a1'], v: 6 }] };
    const r = solve(s); expect(r.ok).toBe(true); expect(r.dof).toBe(0);
    expect(s.pts.m.x).toBeCloseTo(40, 6); expect(s.pts.b.y).toBeCloseTo(6, 6); expect(s.pts.d.y).toBeCloseTo(-6, 6);
  });
  it('cercle tangent à deux droites + angle + symétrie', () => {
    const s: Sketch = { n: 1, pts: { O: { x: 0, y: 0 }, a: { x: 30, y: 1 }, b: { x: 18, y: 22 }, c: { x: 20, y: 9 } },
      ents: [{ id: 'l1', t: 'line', a: 'O', b: 'a' }, { id: 'l2', t: 'line', a: 'O', b: 'b' }, { id: 'k', t: 'circle', o: 'c', r: 6 }],
      cons: [{ id: 'h', k: 'hor', e: ['l1'] }, D('d', ['l1'], 30), D('e', ['l2'], 30), { id: 'g', k: 'ang', e: ['l1', 'l2'], v: 60 }, { id: 't', k: 'tan', e: ['l1', 'k'] }, { id: 'u', k: 'tan', e: ['k', 'l2'] }, { id: 'r', k: 'dia', e: ['k'], v: 10 }] };
    const r = solve(s); expect(r).toMatchObject({ ok: true, dof: 0 });
    expect(s.pts.c.x).toBeCloseTo(5 / Math.tan(Math.PI / 6), 6); expect(s.pts.c.y).toBeCloseTo(5, 6);
    expect(measure(s, { id: 'x', k: 'ang', e: ['l1', 'l2'] })).toBeCloseTo(60, 6);
  });
  it('glisser un point respecte les cotes', () => {
    const s = rect(); s.cons.push(D('d1', ['l1'], 40), D('d2', ['l2'], 25)); solve(s);
    s.pts.p3.x += 100; s.pts.p3.y += 50; expect(solve(s, { heavy: ['p3'] }).ok).toBe(true);
    expect(s.pts.p3.x - s.pts.p4.x).toBeCloseTo(40, 6); expect(s.pts.p3.x).toBeGreaterThan(130);
  });
});
