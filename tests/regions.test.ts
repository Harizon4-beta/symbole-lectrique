import { describe, expect, it } from 'vitest';
import { findRegions, loopArea, profiles } from '../src/core/regions';
import type { Ent, Sketch } from '../src/core/types';

class B { s: Sketch = { pts: { O: { x: 0, y: 0 } }, ents: [], cons: [], n: 0 };
  p(x: number, y: number) { const id = 'p' + ++this.s.n; this.s.pts[id] = { x, y }; return id; }
  e(e: any) { const id = 'e' + ++this.s.n; this.s.ents.push({ id, ...e } as Ent); return id; }
  rect(x: number, y: number, w: number, h: number) { const q = [this.p(x, y), this.p(x + w, y), this.p(x + w, y + h), this.p(x, y + h)]; return q.map((a, i) => this.e({ t: 'line', a, b: q[(i + 1) % 4] })); }
  circ(x: number, y: number, r: number) { return this.e({ t: 'circle', o: this.p(x, y), r }); } }
const total = (s: Sketch, sel: any[] = []) => profiles(s, sel).faces.reduce((t, f) => t + loopArea(f.outer) + f.holes.reduce((u, h) => u + loopArea(h), 0), 0);

describe('régions', () => {
  it('rectangle percé : trou soustrait', () => { const b = new B(); b.rect(0, 0, 40, 30); b.circ(20, 15, 5); b.circ(20, 15, 2);
    expect(findRegions(b.s).regions.length).toBe(3); expect(total(b.s)).toBeCloseTo(1200 - Math.PI * 25 + Math.PI * 4, 6);
    const p = profiles(b.s, []); expect(p.faces.length).toBe(2); expect(p.faces.find(f => f.holes.length)!.holes[0].length).toBe(1); });
  it('formes qui se croisent : union, segments fusionnés', () => { const b = new B(); b.rect(0, 0, 40, 30); b.circ(40, 15, 5);
    const r = findRegions(b.s); expect(r.crossed).toBe(true); expect(r.regions.length).toBe(3);
    expect(total(b.s)).toBeCloseTo(1200 + Math.PI * 25 / 2, 6);
    const right = r.regions.find(x => x.inside[0] > 40)!; expect(total(b.s, [{ k: right.key, p: right.inside }])).toBeCloseTo(Math.PI * 12.5, 6); });
  it('jonction en T, ligne intérieure, contour ouvert', () => { const b = new B(); b.rect(0, 0, 40, 30); b.e({ t: 'line', a: b.p(10, 0), b: b.p(10, 30) }); b.e({ t: 'line', a: b.p(50, 0), b: b.p(60, 3) });
    const r = findRegions(b.s); expect(r.regions.length).toBe(2); expect(r.open.length).toBe(2);
    const p = profiles(b.s, []); expect(p.faces.length).toBe(1); expect(p.faces[0].outer.length).toBe(4); expect(total(b.s)).toBeCloseTo(1200, 6);
    const l = r.regions.find(x => x.inside[0] < 10)!; expect(total(b.s, [{ k: l.key, p: l.inside }])).toBeCloseTo(300, 6); });
  it('arcs tangents (oblong) et cercles tangents', () => { const b = new B(); const a = b.p(0, 5), c = b.p(30, 5), d = b.p(30, -5), e = b.p(0, -5);
    b.e({ t: 'line', a, b: c }); b.e({ t: 'line', a: d, b: e }); b.e({ t: 'arc', o: b.p(30, 0), a: d, b: c }); b.e({ t: 'arc', o: b.p(0, 0), a, b: e });
    expect(total(b.s)).toBeCloseTo(300 + Math.PI * 25, 6); const k = new B(); k.circ(0, 0, 10); k.circ(5, 0, 5); expect(findRegions(k.s).regions.length).toBe(2); });
  it('régions adjacentes sélectionnées : arête commune supprimée', () => { const b = new B(); b.rect(0, 0, 40, 30); b.circ(20, 15, 5); b.e({ t: 'line', a: b.p(0, 15), b: b.p(40, 15) });
    const r = findRegions(b.s); expect(r.regions.length).toBe(4); const sel = r.regions.map(x => ({ k: x.key, p: x.inside })); expect(total(b.s, sel)).toBeCloseTo(1200, 6);
    expect(profiles(b.s, sel).faces).toHaveLength(1); });
});
