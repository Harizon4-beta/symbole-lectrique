import { describe, expect, it } from 'vitest';
import { planOf } from '../src/plan/layout';
import { apply, ears, Mesh, shift, soften } from '../src/plan/mesh';
import { loopsOf, sceneOf, swing, WIRE0 } from '../src/plan/scene';
import type { P3 } from '../src/plan/route';
import { ALL, BIG, tpl } from './plans';

const sound = (m: Mesh, name: string) => { let bad = 0; const v = m.verts, ix = m.index, e = m.edges; for (let i = 0; i < m.n; i++) for (let k = 0; k < 3; k++) if (!Number.isFinite(v[i * 6 + k])) bad++; for (let i = 0; i < m.m; i++) if (ix[i] >= m.n) bad++; for (let i = 0; i < e.length; i += 5) if (!Number.isFinite(e[i] + e[i + 1] + e[i + 2])) bad++; expect(bad, name).toBe(0); expect(m.m % 3).toBe(0); expect(m.e % 2).toBe(0); };

describe('maillage', () => {
  it('découpe un contour en triangles, même rentrant', () => {
    for (const p of [[[0, 0], [10, 0], [10, 10], [0, 10]], [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]], [[0, 10], [4, 10], [4, 4], [10, 4], [10, 0], [0, 0]], [[0, 0], [6, 2], [12, 0], [10, 6], [12, 12], [6, 10], [0, 12], [2, 6]]] as [number, number][][]) {
      const area = Math.abs(p.reduce((n, q, i) => { const r = p[(i + 1) % p.length]; return n + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2, t = ears(p); let sum = 0;
      for (let i = 0; i < t.length; i += 3) { const [a, b, c] = [p[t[i]], p[t[i + 1]], p[t[i + 2]]]; sum += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; }
      expect(t.length).toBe((p.length - 2) * 3); expect(sum).toBeCloseTo(area, 6);
    }
  });
  it('adoucit les coudes sans déplacer les bouts', () => {
    const p: P3[] = [[0, 0, 0], [0, 100, 0], [0, 100, 0], [80, 100, 0], [80, 100, 50]], q = soften(p, 10);
    expect(q[0]).toEqual(p[0]); expect(q[q.length - 1]).toEqual(p[4]); expect(q.length).toBe(8); expect(soften([[1, 1, 1], [1, 1, 1]], 5)).toHaveLength(1);
  });
  it('grandit autant qu’il le faut et garde les numéros', () => {
    const m = new Mesh(); for (let i = 0; i < 900; i++) { m.id = i; m.box(shift(i, 0, 0), 0, 0, 0, 8, 8, 8, '#123456'); } m.tube(shift(0, 0, 0), [[0, 0, 0], [0, 50, 0], [0, 50, 40]], 3, '#0a0', '#ff0'); m.rod(shift(0, 0, 0), 'x', 0, 0, 0, 5, 9, '#fff', 0); sound(m, 'boîtes');
    expect(m.verts[899 * 24 * 6 + 5]).toBe(899); expect(m.verts[899 * 24 * 6]).toBeGreaterThanOrEqual(899);
  });
});

describe.each(ALL)('scène 3D : %s', (_, make) => {
  const o = planOf(make()), s = sceneOf(o), all = [...o.cabs, ...(o.field ? [o.field] : [])];
  it('ne contient que des formes valables', () => {
    for (const c of s.cabs) for (const [k, m] of Object.entries({ caisse: c.body.solid, vitres: c.body.glass, couvercles: c.cover, fils: c.wires, porte: c.door.solid, voyants: c.door.glass, 'fils de porte': c.doorWires, boucles: loopsOf(c, 0), 'boucles, porte ouverte': loopsOf(c, 1.98) })) sound(m, `${c.key} ${k}`);
    sound(s.outside.solid, 'dehors'); sound(s.outside.glass, 'dehors'); sound(s.cables, 'câbles');
    for (const l of [...s.outside.labels, ...s.cabs.flatMap((c) => [...c.body.labels, ...c.door.labels])]) expect(l.s && Number.isFinite(l.x + l.y + l.z + l.fs + l.m.reduce((a, b) => a + b, 0)) && l.fs > 0, l.s).toBe(true);
    for (const k of [0, 1, 2]) expect(s.box.max[k]).toBeGreaterThan(s.box.min[k]);
  });
  it('donne un numéro à chaque appareil et à chaque fil', () => {
    expect(s.picks).toHaveLength(all.reduce((n, c) => n + c.items.length, 0)); expect(s.picks.length).toBeLessThan(WIRE0); expect(s.strands).toBe(all.reduce((n, c) => n + c.strands.length, 0));
    for (const q of s.picks) { const id = s.ids.get(q.item.id)!; expect(id).toBeGreaterThan(0); for (const x of q.item.ids) expect(s.ids.has(x)).toBe(true); }
  });
  it('garde les coffrets côte à côte, sans se toucher', () => { for (let i = 1; i < s.cabs.length; i++) expect(s.cabs[i].box.min[0]).toBeGreaterThan(s.cabs[i - 1].box.max[0]); });
});

describe('porte et nappes', () => {
  const c = sceneOf(planOf(tpl('direct'))).cabs[0];
  it('ouvre la porte vers l’extérieur, autour des charnières', () => {
    const w = c.c.w, h = c.hinge, free: P3 = [w, 100, h.z]; expect(apply(swing(h, 0), ...free)).toEqual(free); const p = apply(swing(h, 1), ...free); expect(p[2]).toBeGreaterThan(h.z + w * 0.7); expect(Math.hypot(p[0] - h.x, p[2] - h.z)).toBeCloseTo(w, 6); expect(apply(swing(h, 1.98), h.x, 0, h.z)).toEqual([h.x, 0, h.z].map((v) => expect.closeTo(v, 6)));
  });
  it('relie toujours la platine à la porte', () => {
    expect(c.loops.length).toBeGreaterThan(1);
    for (const t of [0, 0.9, 1.98]) { const m = loopsOf(c, t), near = (p: P3) => { let d = Infinity; for (let i = 0; i < m.n; i++) d = Math.min(d, Math.hypot(m.verts[i * 6] - p[0], m.verts[i * 6 + 1] - p[1], m.verts[i * 6 + 2] - p[2])); return d; }; for (const l of c.loops) { expect(near(l.a)).toBeLessThan(l.r + 0.01); expect(near(apply(swing(c.hinge, t), ...l.b))).toBeLessThan(l.r + 0.01); } }
  });
});

describe('machine', () => {
  const o = planOf(BIG.machine()), s = sceneOf(o);
  it('tire les câbles et les tuyaux hors des coffrets', () => { expect(o.links.cables.length).toBeGreaterThan(5); expect(o.links.pipes.length).toBeGreaterThan(5); expect(s.cables.m).toBeGreaterThan(3000); expect(s.outside.labels.filter((l) => /^W\d+$/.test(l.s)).length).toBeGreaterThanOrEqual(o.links.cables.length - 1); });
  it('laisse les conduits d’un bâtiment dans les murs', () => { expect(sceneOf(planOf(tpl('building'))).cables.m).toBe(0); });
});
