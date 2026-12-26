import { describe, expect, it } from 'vitest';
import { emptySketch } from '../src/core/defaults';
import { at, curveOf, findRegions, intersect, loopArea, loopPoints, paramOf } from '../src/core/regions';
import * as S from '../src/core/sketchops';
import { entOf, solve } from '../src/core/solver';
import { makeSpline, splAt, splNear, splPoles } from '../src/core/spline';
import type { LineE, Sketch, V2 } from '../src/core/types';

const line = (s: Sketch, a: V2, b: V2, x = {}) => S.addEnt(s, { t: 'line', a: S.addPt(s, ...a), b: S.addPt(s, ...b), ...x });
const spline = (s: Sketch, p: V2[], closed = false) => S.addEnt(s, { t: 'spline', p: p.map(q => S.addPt(s, ...q)), ...(closed ? { closed } : {}) });
const area = (s: Sketch) => findRegions(s).regions.filter(r => r.fill).reduce((t, r) => t + r.area, 0);
const poly = (p: V2[]) => p.reduce((t, a, i) => { const b = p[(i + 1) % p.length]; return t + (a[0] * b[1] - b[0] * a[1]) / 2; }, 0);
/** point d'une B-spline cubique par de Boor */
const boor = (q: ReturnType<typeof splPoles>, u: number): V2 => { const U = q.knots.flatMap((k, i) => Array(q.mults[i]).fill(k)) as number[]; let k = 3; while (k < q.poles.length - 1 && U[k + 1] <= u) k++; const d = [0, 1, 2, 3].map(j => q.poles[j + k - 3].slice() as V2); for (let r = 1; r <= 3; r++) for (let j = 3; j >= r; j--) { const a = (u - U[j + k - 3]) / (U[j + 1 + k - r] - U[j + k - 3]); d[j] = [d[j - 1][0] * (1 - a) + d[j][0] * a, d[j - 1][1] * (1 - a) + d[j][1] * a]; } return d[3]; };

describe('splines et ellipses', () => {
  it('passe par les points, avec une courbure continue', () => {
    const p: V2[] = [[0, 0], [10, 8], [22, -3], [30, 5], [41, 0]]; for (const closed of [false, true]) {
      const s = makeSpline(p, closed); s.kn.forEach((u, i) => { const q = splAt(s, u); expect(Math.hypot(q[0] - s.p[i][0], q[1] - s.p[i][1])).toBeLessThan(1e-9); });
      for (const u of s.kn.slice(1, -1)) for (const o of [1, 2] as const) { const a = splAt(s, u - 1e-9, o), b = splAt(s, u + 1e-9, o); expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(1e-3); }
      if (closed) { const a = splAt(s, 1e-12, 2), b = splAt(s, 1 - 1e-12, 2); expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(1e-4); }
      const q = splPoles(s); for (const u of [0, 0.1, 0.33, 0.5, 0.77, 0.999]) { const a = boor(q, u), b = splAt(s, u); expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(1e-9); }
      expect(splNear(s, splAt(s, 0.37))).toBeCloseTo(0.37, 6);
    }
  });
  it('mesure et découpe les régions', () => {
    const s = emptySketch(); const e = S.addEnt(s, { t: 'ellipse', o: S.addPt(s, 5, 3), a: S.addPt(s, 25, 3), b: S.addPt(s, 5, 13) }); expect(area(s)).toBeCloseTo(Math.PI * 200, 6); expect(solve(s).dof).toBe(5);
    line(s, [-30, 3], [40, 3]); const r = findRegions(s).regions; expect(r.length).toBe(2); r.forEach(x => expect(x.area).toBeCloseTo(Math.PI * 100, 5));
    expect(S.trim(s, e, [5, -7])).toBe(true); expect(findRegions(s).regions.length).toBe(1); expect(area(s)).toBeCloseTo(Math.PI * 100, 5); expect(solve(s).ok).toBe(true); expect(area(s)).toBeCloseTo(Math.PI * 100, 5);
    const c = emptySketch(); const id = spline(c, [[0, 0], [20, 0], [20, 15], [0, 15]], true); const a = area(c); expect(a).toBeCloseTo(poly(loopPoints(findRegions(c).regions[0].outer, 0.001)), 0); line(c, [10, -20], [10, 40]); const h = findRegions(c).regions; expect(h.length).toBe(2); expect(h[0].area + h[1].area).toBeCloseTo(a, 6); expect(h[0].area).toBeCloseTo(a / 2, 4);
    S.trim(c, id, [22, 7]); const t = findRegions(c).regions; expect(t.length).toBe(1); expect(t[0].area).toBeCloseTo(a / 2, 4); expect(solve(c).ok).toBe(true);
  });
  it('trouve les croisements avec toutes les courbes', () => {
    const s = emptySketch(); const a = spline(s, [[-20, 0], [-10, 10], [0, 0], [10, -10], [20, 0]]), l = line(s, [-30, 0], [30, 0]), c = S.addEnt(s, { t: 'circle', o: S.addPt(s, 0, 0), r: 9 }), e = S.addEnt(s, { t: 'ellipse', o: 'O', a: S.addPt(s, 15, 0), b: S.addPt(s, 0, 6) });
    const k = (i: string) => curveOf(s, entOf(s, i)!)!; expect(intersect(k(a), k(l), 1e-5).length).toBe(3); expect(intersect(k(a), k(c), 1e-5).length).toBe(2); expect(intersect(k(e), k(c), 1e-5).length).toBe(4); expect(intersect(k(e), k(a), 1e-5).length).toBeGreaterThanOrEqual(2);
    for (const [x, y] of [[a, c], [e, c], [e, a]]) for (const p of intersect(k(x), k(y), 1e-5)) for (const z of [k(x), k(y)]) { const q = at(z, paramOf(z, p)); expect(Math.hypot(q[0] - p[0], q[1] - p[1])).toBeLessThan(1e-5); }
  });
  it('garde la forme d’une spline ajustée', () => {
    const s = emptySketch(); const p: V2[] = [[0, 0], [15, 12], [30, -4], [50, 10]]; const id = spline(s, p), ref = curveOf(s, entOf(s, id)!)!; line(s, [22, -30], [22, 30]); line(s, [40, -30], [40, 30]); expect(S.trim(s, id, [30, -4])).toBe(true); const sp = s.ents.filter(e => e.t === 'spline'); expect(sp.length).toBe(2); expect(solve(s).ok).toBe(true);
    for (const e of sp) { const k = curveOf(s, e)!; for (let i = 0; i <= 20; i++) { const q = at(k, i / 20), w = at(ref, paramOf(ref, q)); expect(Math.hypot(q[0] - w[0], q[1] - w[1])).toBeLessThan(1e-6); } } expect(s.cons.filter(c => c.k === 'on').length).toBe(2);
  });
  it('résout point sur courbe et tangences', () => {
    const s = emptySketch(); const e = S.addEnt(s, { t: 'ellipse', o: 'O', a: S.addPt(s, 20, 0), b: S.addPt(s, 0, 10) }), p = S.addPt(s, 9, 9), l = line(s, [-20, 14], [20, 16]); S.addCon(s, 'on', [p, e]); S.addCon(s, 'tan', [l, e]); expect(solve(s).ok).toBe(true); const g = entOf(s, e) as any, A = S.P(s, g.a), k = curveOf(s, entOf(s, e)!)!; const q = at(k, paramOf(k, S.P(s, p))); expect(Math.hypot(q[0] - s.pts[p].x, q[1] - s.pts[p].y)).toBeLessThan(1e-6); expect(A.length).toBe(2); expect(intersect(k, curveOf(s, entOf(s, l)!)!, 1e-3).length).toBeLessThanOrEqual(2);
    const t = emptySketch(); const a = S.addPt(t, 0, 0), m = line(t, [-20, 0], [0, 0]); S.addCon(t, 'hor', [m]); const c = S.addEnt(t, { t: 'spline', p: [a, S.addPt(t, 10, 6), S.addPt(t, 25, 8)] }); S.addCon(t, 'coi', [(entOf(t, m) as LineE).b, a]); S.addCon(t, 'tan', [m, c]); expect(S.relationOptions(t, [m, c]).map(o => o.k)).toContain('tan'); expect(solve(t).ok).toBe(true); const d = S.endTangent(t, entOf(t, c)!, a)!; expect(Math.abs(d[1])).toBeLessThan(1e-6);
  });
});

describe('outils d’esquisse', () => {
  it('prolonge et fractionne', () => {
    const s = emptySketch(); const a = line(s, [0, 0], [10, 0]), w = line(s, [30, -10], [30, 10]); line(s, [50, -10], [50, 10]); expect(S.extend(s, a, [9, 0])).toBeNull(); const l = entOf(s, a) as LineE; expect(S.P(s, l.b)[0]).toBeCloseTo(30, 6); expect(s.cons.some(c => c.k === 'on' && c.e[1] === w)).toBe(true); expect(S.extend(s, a, [1, 0])).toBe('Rien à rejoindre de ce côté.');
    const o = S.addPt(s, 0, 0), r = S.addEnt(s, { t: 'arc', o, a: S.addPt(s, 60, 0), b: S.addPt(s, 60 * Math.cos(0.1), 60 * Math.sin(0.1)) }); line(s, [0, 20], [0, 80]); expect(S.extend(s, r, [60 * Math.cos(0.1), 60 * Math.sin(0.1)])).toBeNull(); expect(S.P(s, (entOf(s, r) as any).b)[1]).toBeCloseTo(60, 5);
    expect(S.splitAt(s, w, [30, 4])).toBeNull(); expect(s.ents.filter(e => e.t === 'line').length).toBe(5); expect(solve(s).ok).toBe(true);
  });
  it('dessine rectangles inclinés, parallélogramme et rainures', () => {
    const n = (f: (s: Sketch) => void, d: number, a: number) => { const s = emptySketch(); f(s); const r = solve(s); expect(r.ok).toBe(true); expect(r.dof).toBe(d); expect(area(s)).toBeCloseTo(a, 5); };
    n(s => S.rectangle3(s, [0, 0], [30, 40], [-8, 6]), 5, 500); n(s => S.centerRectangle3(s, [0, 0], [30, 40], [-8, 6]), 5, 100 * 20); n(s => S.parallelogram(s, [0, 0], [30, 0], [40, 20]), 6, 600); n(s => S.centerSlot(s, [5, 5], [25, 5], 5), 5, 40 * 10 + Math.PI * 25);
    n(s => S.arcSlot(s, [0, 0], [30, 0], [0, 30], 5), 6, Math.PI * (35 ** 2 - 25 ** 2) / 4 + Math.PI * 25); n(s => { const c = S.circum([10, 0], [0, 10], [-10, 0])!; S.addEnt(s, { t: 'circle', o: S.addPt(s, ...c), r: 10 }); }, 3, Math.PI * 100);
  });
  it('répète en ligne et en cercle, avec un pas modifiable', () => {
    const s = emptySketch(); const c = S.addEnt(s, { t: 'circle', o: 'O', r: 2 }); expect(S.linearPattern(s, [c], { n: 3, d: 10, a: 0, n2: 2, d2: 8, a2: 90, dim: true })).toBeNull(); expect(s.ents.length).toBe(6); let r = solve(s); expect(r.ok).toBe(true); expect(r.dof).toBe(1);
    const k = s.cons.find(q => q.k === 'dis' && q.ax === 'h')!; k.v = 15; expect(solve(s).ok).toBe(true); expect(Math.max(...Object.values(s.pts).map(p => p.x))).toBeCloseTo(30, 6); s.cons.push({ id: 'z', k: 'dia', e: [c], v: 6 }); expect(solve(s).dof).toBe(0); expect(area(s)).toBeCloseTo(6 * Math.PI * 9, 5);
    const t = emptySketch(); const z = S.slot(t, [20, 0], [30, 0], 3); const n0 = t.ents.length, d0 = solve(t).dof; expect(S.circularPattern(t, t.ents.map(e => e.id), 'O', 5, 360)).toBeNull(); expect(t.ents.length).toBe(n0 * 5); r = solve(t); expect(r.ok).toBe(true); expect(r.dof).toBe(d0); expect(findRegions(t).regions.length).toBe(5); expect(z.arcs.length).toBe(2);
  });
  it('déplace, copie, pivote et met à l’échelle', () => {
    const s = emptySketch(); const r = S.rectangle(s, [0, 0], [20, 10]); S.addCon(s, 'dis', [r.lines[0]], { v: 20 }); S.addCon(s, 'coi', [r.corners[0], 'O']); expect(S.moveEnts(s, r.lines, { k: 'move', v: [5, 7] })).toBeNull(); expect(solve(s).ok).toBe(true); expect(Math.min(...s.ents.flatMap(e => S.ptsOf(e)).map(p => s.pts[p].x))).toBeCloseTo(5, 6);
    expect(S.moveEnts(s, r.lines, { k: 'rotate', o: [5, 7], a: 90 })).toBeNull(); let q = solve(s); expect(q.ok).toBe(true); expect(q.dof).toBe(3); expect(area(s)).toBeCloseTo(200, 6); expect(S.moveEnts(s, r.lines, { k: 'rotate', o: [5, 7], a: 30 })).toBeNull(); expect(solve(s).ok).toBe(true);
    expect(S.moveEnts(s, r.lines, { k: 'scale', o: [0, 0], s: 2 })).toBeNull(); expect(solve(s).ok).toBe(true); expect(area(s)).toBeCloseTo(800, 5); expect(s.cons.find(c => c.k === 'dis')!.v).toBe(40); expect(S.moveEnts(s, r.lines, { k: 'copy', v: [500, 0] })).toBeNull(); q = solve(s); expect(q.ok).toBe(true); expect(s.ents.length).toBe(8); expect(area(s)).toBeCloseTo(1600, 5); expect(new Set(s.cons.map(c => c.id)).size).toBe(s.cons.length);
  });
  it('décale avec une seule cote, des deux côtés, et épaissit', () => {
    const s = emptySketch(); const r = S.rectangle(s, [0, 0], [40, 30]); const d0 = solve(s).dof; expect(S.offsetSide(s, r.lines[0], [20, -5])).toBe(1); expect(S.offsetSide(s, r.lines[0], [20, 5])).toBe(-1); expect(S.offsetEnts(s, r.lines[0], { d: 3, dim: true })).toBeNull(); let q = solve(s); expect(q.ok).toBe(true); expect(q.dof).toBe(d0); const c = s.cons.find(x => x.k === 'dis')!; c.v = 5; expect(solve(s).ok).toBe(true); const box = (l: string[]) => { const p = l.flatMap(i => S.ptsOf(entOf(s, i)!)).map(i => s.pts[i]); return Math.max(...p.map(q => q.x)) - Math.min(...p.map(q => q.x)); }; expect(box(s.ents.slice(4).map(e => e.id)) - box(r.lines)).toBeCloseTo(10, 6);
    const o = emptySketch(); const z = S.slot(o, [0, 0], [30, 0], 5); const d1 = solve(o).dof; expect(S.offsetEnts(o, z.arcs[0], { d: 2, dim: true, both: true })).toBeNull(); q = solve(o); expect(q.ok).toBe(true); expect(q.dof).toBe(d1);
    const t = emptySketch(); const a = S.addPt(t, 0, 0), b = S.addPt(t, 40, 0), e = S.addPt(t, 40, 30); S.addEnt(t, { t: 'line', a, b }); S.addEnt(t, { t: 'line', a: b, b: e }); expect(S.offsetEnts(t, t.ents[0].id, { d: 2, both: true, cap: 'arc' })).toBeNull(); S.remove(t, t.ents.slice(0, 2).map(x => x.id)); expect(area(t)).toBeCloseTo(42 * 4 + 28 * 4 + Math.PI * 4, 5);
    const w = emptySketch(); const p = [[0, 0], [40, 0], [40, 30]].map(x => S.addPt(w, x[0], x[1])); S.addEnt(w, { t: 'line', a: p[0], b: p[1] }); S.addEnt(w, { t: 'line', a: p[1], b: p[2] }); let h = S.thicken(w, 2, 0) as Sketch; expect(area(h)).toBeCloseTo(42 * 2 + 30 * 2, 6); h = S.thicken(w, 1, 1) as Sketch; expect(area(h)).toBeCloseTo(41 * 2 + 29 * 2, 6);
    const g = emptySketch(); S.addEnt(g, { t: 'circle', o: 'O', r: 10 }); expect(area(S.thicken(g, 2, 0) as Sketch)).toBeCloseTo(Math.PI * 44, 6); const u = emptySketch(); spline(u, [[0, 0], [20, 10], [45, 0]]); const th = S.thicken(u, 1, 1) as Sketch; expect(findRegions(th).regions.length).toBe(1); expect(Math.abs(area(th) / 2 - 50.4)).toBeLessThan(2); const v = emptySketch(); S.addEnt(v, { t: 'ellipse', o: 'O', a: S.addPt(v, 20, 0), b: S.addPt(v, 0, 12) }); expect(S.offsetEnts(v, v.ents[0].id, { d: 2 })).toBeNull(); expect(v.ents.length).toBe(2); expect(findRegions(v).regions.length).toBe(2);
  });
  it('symétrise ellipse ajustée et spline', () => {
    const s = emptySketch(); const ax = line(s, [0, -20], [0, 20], { c: true }); spline(s, [[5, 0], [12, 9], [20, 2]]); S.addEnt(s, { t: 'ellipse', o: S.addPt(s, 30, 0), a: S.addPt(s, 40, 0), b: S.addPt(s, 30, 5), p: S.addPt(s, 40, 0), q: S.addPt(s, 30, 5) }); const ids = s.ents.slice(1).map(e => e.id); S.mirrorEnts(s, ids, ax); expect(solve(s).ok).toBe(true); const k = curveOf(s, s.ents[4])!, m = at(k, 0.5); expect(m[0]).toBeCloseTo(-(30 + 10 * Math.SQRT1_2), 5); expect(m[1]).toBeCloseTo(5 * Math.SQRT1_2, 5); expect(loopArea([])).toBe(0);
  });
});
