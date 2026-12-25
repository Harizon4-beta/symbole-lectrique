import { describe, expect, it } from 'vitest';
import { findRegions, loopArea, profiles } from '../src/core/regions';
import * as S from '../src/core/sketchops';
import { rankGain, setDim, solve } from '../src/core/solver';
import { emptySketch } from '../src/core/defaults';
import type { Sketch } from '../src/core/types';

const area = (s: Sketch) => profiles(s, []).faces.reduce((t, f) => t + loopArea(f.outer) + f.holes.reduce((u, h) => u + loopArea(h), 0), 0);
const st = (s: Sketch) => { const r = solve(s); expect(r.ok).toBe(true); return r.dof; };

describe('outils d’esquisse', () => {
  it('formes : degrés de liberté attendus', () => {
    let s = emptySketch(); S.rectangle(s, [0, 0], [40, 30], 'O'); expect(st(s)).toBe(2);
    s = emptySketch(); S.centerRectangle(s, [0, 0], [20, 10], 'O'); expect(st(s)).toBe(2); expect(area(s)).toBeCloseTo(800, 6);
    s = emptySketch(); S.slot(s, [0, 0], [30, 0], 5, 'O'); expect(st(s)).toBe(3); expect(area(s)).toBeCloseTo(300 + Math.PI * 25, 6);
    s = emptySketch(); S.polygon(s, [0, 0], [10, 0], 6, 'O'); expect(st(s)).toBe(2); expect(area(s)).toBeCloseTo(3 * Math.sqrt(3) / 2 * 100, 6);
    s = emptySketch(); expect(S.arc3(s, [0, 0], [10, 0], [5, 5])).toBeTruthy(); const a = s.ents[0] as any; expect(s.pts[a.o].x).toBeCloseTo(5, 9); expect(s.pts[a.a].x).toBeCloseTo(10, 9);
  });
  it('ajuster : ligne, milieu, cercle', () => {
    const s = emptySketch(); const r = S.rectangle(s, [0, 0], [40, 30]); const c = S.addEnt(s, { t: 'circle', o: S.addPt(s, 40, 15), r: 5 });
    expect(S.trim(s, r.lines[1], [40, 15])).toBe(true); expect(S.trim(s, c, [35, 15])).toBe(true); solve(s); const g = findRegions(s); expect(g.open.length).toBe(0); expect(g.regions.length).toBe(1); expect(area(s)).toBeCloseTo(1200 + Math.PI * 12.5, 4);
    const t = emptySketch(); const l = S.addEnt(t, { t: 'line', a: S.addPt(t, 0, 0), b: S.addPt(t, 10, 0) }); S.trim(t, l, [5, 0]); expect(t.ents.length).toBe(0); expect(Object.keys(t.pts)).toEqual(['O']);
  });
  it('congé et chanfrein d’esquisse gardent les cotes', () => {
    const s = emptySketch(); const r = S.rectangle(s, [0, 0], [40, 30], 'O'); S.addCon(s, 'dis', [r.lines[0]], { v: 40 }); S.addCon(s, 'dis', [r.lines[1]], { v: 30 }); solve(s);
    expect(S.cornerBlend(s, r.corners[2], 5)).toBeNull(); expect(st(s)).toBe(0); expect(area(s)).toBeCloseTo(1200 - 25 + Math.PI * 25 / 4, 4); expect(S.cornerBlend(s, r.corners[1], 3, true)).toBeNull(); expect(area(s)).toBeCloseTo(1200 - 25 + Math.PI * 25 / 4 - 4.5, 4);
    const w = s.cons.find(c => c.k === 'dis' && c.v === 40)!; expect(setDim(s, w.id, 60)).toBe(true); expect(area(s)).toBeCloseTo(1800 - 25 + Math.PI * 25 / 4 - 4.5, 3);
    expect(S.cornerBlend(s, r.corners[3], 500)).toMatch(/trop grand/);
  });
  it('symétrie liée, décalage', () => {
    const s = emptySketch(); const ax = S.addEnt(s, { t: 'line', a: 'O', b: S.addPt(s, 0, 50), c: true }); S.addCon(s, 'ver', [ax]); const c = S.addEnt(s, { t: 'circle', o: S.addPt(s, 20, 10), r: 4 }); const [m] = S.mirrorEnts(s, [c], ax); solve(s); const M = s.ents.find(e => e.id === m) as any; expect(s.pts[M.o].x).toBeCloseTo(-20, 6); S.addCon(s, 'dia', [c], { v: 12 }); solve(s); expect(M.r).toBeCloseTo(6, 6);
    const o = emptySketch(); const r = S.rectangle(o, [0, 0], [40, 30]); expect(S.offsetEnts(o, r.lines[0], 3)).toBeNull(); expect(st(o)).toBeGreaterThan(0); expect(findRegions(o).regions.length).toBe(2); expect(area(o)).toBeCloseTo(46 * 36 - 1200, 6); expect(S.offsetEnts(o, r.lines[0], -40)).toMatch(/trop grand/);
    const q = emptySketch(); const z = S.slot(q, [0, 0], [30, 0], 5); expect(S.offsetEnts(q, z.arcs[0], 2)).toBeNull(); solve(q); expect(area(q)).toBeCloseTo(60 * 2 + Math.PI * (49 - 25), 4);
  });
  it('relations proposées et redondance', () => {
    const s = emptySketch(); const r = S.rectangle(s, [0, 0], [40, 30], 'O'); expect(S.relationOptions(s, [r.lines[0], r.lines[1]]).map(x => x.k)).toContain('equ'); S.addCon(s, 'equ', [r.lines[0], r.lines[1]]); expect(st(s)).toBe(1); expect(rankGain(s, { id: 'z', k: 'par', e: [r.lines[0], r.lines[2]] })).toBe(0);
  });
});
