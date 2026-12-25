import { describe, expect, it } from 'vitest';
import { planOf, type Plan } from '../src/plan/layout';
import { apply, ears, Mesh, shift, soften } from '../src/plan/mesh';
import { loopsOf, sceneOf, swing, WIRE0 } from '../src/plan/scene';
import type { P3 } from '../src/plan/route';
import { fluides, inside, machine } from './hasard';
import { ALL, BIG, tpl } from './plans';

const sound = (m: Mesh, name: string) => { let bad = 0; const v = m.verts, ix = m.index, e = m.edges; for (let i = 0; i < m.n; i++) for (let k = 0; k < 3; k++) if (!Number.isFinite(v[i * 6 + k])) bad++; for (let i = 0; i < m.m; i++) if (ix[i] >= m.n) bad++; for (let i = 0; i < e.length; i += 5) if (!Number.isFinite(e[i] + e[i + 1] + e[i + 2])) bad++; expect(bad, name).toBe(0); expect(m.m % 3).toBe(0); expect(m.e % 2).toBe(0); };

/** Câbles extérieurs qui passent à travers un coffret ou un appareil de la machine. */
const pierced = (o: Plan): string[] => {
  const s = sceneOf(o), v = s.cables.verts, ix = s.cables.index, out = new Set<string>(), cable = new Map(o.links.cables.map((k) => [s.ids.get(`câble|${k.id}`)!, k]));
  const walls = s.cabs.flatMap((c) => c.c.enc ? [{ name: c.key, own: () => false, lo: [c.m[3] + 6, c.c.base + (c.c.base ? 6 : 46), c.m[11] + 6], hi: [c.m[3] + c.c.w - 6, c.c.base + c.c.h - 6, c.m[11] + c.c.d - 6] }]
    : c.c.items.filter((i) => !i.host).map((i) => { const mine = [i.id, ...c.c.items.filter((q) => q.host === i.id).map((q) => q.id)].map((x) => `~${x}`); return { name: i.tag, own: (a: string, b: string) => mine.includes(a) || mine.includes(b) || (i.look === 'case' && (a === c.key || b === c.key)), lo: [c.m[3] + i.x + 6, c.m[7] - i.y - i.h + 6, c.m[11] + i.z + 6], hi: [c.m[3] + i.x + i.w - 6, c.m[7] - i.y - 6, c.m[11] + i.z + i.d - 6] }; }));
  for (let t = 0; t < ix.length; t += 3) { const k = cable.get(v[ix[t] * 6 + 5]); if (!k) continue; const p = [0, 1, 2].map((n) => Array.from(v.subarray(ix[t + n] * 6, ix[t + n] * 6 + 3))); for (const w of walls) if (!w.own(k.from, k.to) && (inside(p[0], p[1], w.lo, w.hi) || inside(p[1], p[2], w.lo, w.hi) || inside(p[2], p[0], w.lo, w.hi))) out.add(`${k.id} (${k.tag}) à travers ${w.name}`); }
  return [...out];
};

/**
 * Tuyaux mal posés : à travers un coffret, un appareil ou un bornier, devant un bornier, ou dont le passage touche un autre passage.
 * Un tuyau s'arrête dans son propre raccord : on tolère 14 mm dans un appareil.
 */
const hosed = (o: Plan): string[] => {
  const s = sceneOf(o), v = s.cables.verts, ix = s.cables.index, out = new Set<string>(), tris: number[][][] = [];
  for (let t = 0; t < ix.length; t += 3) if (!v[ix[t] * 6 + 5]) tris.push([0, 1, 2].map((n) => Array.from(v.subarray(ix[t + n] * 6, ix[t + n] * 6 + 3))));
  const through = (t: number[][], lo: number[], hi: number[]) => Math.max(inside(t[0], t[1], lo, hi), inside(t[1], t[2], lo, hi), inside(t[2], t[0], lo, hi)), low = (t: number[][], k: number) => Math.min(t[0][k], t[1][k], t[2][k]), top = (t: number[][], k: number) => Math.max(t[0][k], t[1][k], t[2][k]);
  for (const c of s.cabs) {
    const [X, Y, Z] = [c.m[3], c.m[7], c.m[11]], wet = c.c.items.some((i) => /^(vuvg|pilot|ng6|cart|frl|throttle|eject|gauge|press)$/.test(i.look)), cut = c.c.base - 6, spots: { x: number; z: number; r: number }[] = c.c.glands.filter((g) => !g.up).map((g) => ({ x: g.x, z: g.z, r: g.nut * 0.577 })), pts: number[][] = [];
    for (const i of c.c.items) if (i.look !== 'hpu' && i.on !== 'door' && i.on !== 'top' && !i.host) {
      const e = c.c.enc ? 2 : 6, lo = [X + i.x + e, Y - i.y - i.h + e, Z + i.z + e], hi = [X + i.x + i.w - e, Y - i.y - e, Z + i.z + i.d - e], strip = i.look === 'term';
      for (const t of tris) if (low(t, 0) < hi[0] && top(t, 0) > lo[0] && low(t, 1) < hi[1] && top(t, 1) > lo[1]) { if (through(t, lo, hi) > (strip ? 0 : c.c.enc ? 14 : 0)) out.add(`${c.key} : tuyau à travers ${i.tag || i.look}`); if (strip && low(t, 2) > lo[2] && top(t, 2) < Z + c.c.d) out.add(`${c.key} : tuyau devant ${i.tag}`); }
    }
    if (!c.c.enc) continue; if (!wet) for (const t of tris) if (through(t, [X + 6, c.c.base + 46, Z + 6], [X + c.c.w - 6, c.c.base + c.c.h - 6, Z + c.c.d - 6])) out.add(`tuyau à travers ${c.key}`);
    // Section des tuyaux juste sous le coffret : un point par arête coupée, regroupés par tuyau.
    for (const t of tris) for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) if ((a[1] - cut) * (b[1] - cut) < 0) { const k = (cut - a[1]) / (b[1] - a[1]), x = a[0] + k * (b[0] - a[0]) - X, z = a[2] + k * (b[2] - a[2]) - Z; if (x > 0 && x < c.c.w && z > 0 && z < c.c.d) pts.push([x, z]); }
    while (pts.length) { const g = [pts.pop()!]; for (const q of g) for (let k = pts.length - 1; k >= 0; k--) if (Math.hypot(pts[k][0] - q[0], pts[k][1] - q[1]) < 4.2) g.push(...pts.splice(k, 1)); const a = g.map((q) => q[0]), b = g.map((q) => q[1]), r = (Math.max(...a) - Math.min(...a)) * 1.2, hole = { x: (Math.max(...a) + Math.min(...a)) / 2, z: (Math.max(...b) + Math.min(...b)) / 2, r }; if (hole.x - r < 8 || hole.x + r > c.c.w - 8) out.add(`${c.key} : passage hors du fond`); if (spots.some((h) => Math.hypot(h.x - hole.x, h.z - hole.z) < h.r + r)) out.add(`${c.key} : deux passages se touchent`); spots.push(hole); }
  }
  return [...out];
};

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
  it('contourne les coffrets et les appareils avec les câbles et les tuyaux', () => { expect(pierced(o)).toEqual([]); expect(hosed(o)).toEqual([]); });
  it('garde les coffrets côte à côte, sans se toucher', () => { for (let i = 1; i < s.cabs.length; i++) expect(s.cabs[i].box.min[0]).toBeGreaterThan(s.cabs[i - 1].box.max[0]); });
});

describe('chemin de câbles', () => {
  it('passe derrière le bâti de la machine et sous les coffrets muraux', () => {
    const s = sceneOf(planOf(BIG.machine())), f = s.cabs.find((c) => c.key === '~')!, axis = (m: Mesh, k: number, keep = (_y: number) => true) => Array.from({ length: m.n }, (_, i) => i * 6).filter((i) => keep(m.verts[i + 1])).map((i) => m.verts[i + k]);
    // Le pied du bâti, posé au sol, est le seul à dépasser vers l'arrière.
    expect(f.m[11] + Math.min(...axis(f.body.solid, 2, (y) => y < f.c.h - 20))).toBeGreaterThan(Math.max(...axis(s.outside.solid, 2)));
    expect(Math.max(...axis(s.outside.solid, 1))).toBeLessThan(Math.min(...s.cabs.filter((c) => c.c.enc?.kind === 'wall').map((c) => c.c.base)));
  });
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
  it('contourne aussi les pupitres et les moteurs de machines tirées au hasard', () => { for (let i = 1; i <= 60; i++) expect([i, pierced(planOf(machine(i)))]).toEqual([i, []]); });
  it('pose proprement les tuyaux de circuits tirés au hasard', () => { for (let i = 1; i <= 60; i++) { const o = planOf(fluides(i)); expect([i, pierced(o), hosed(o)]).toEqual([i, [], []]); } });
  it('laisse les conduits d’un bâtiment dans les murs', () => { expect(sceneOf(planOf(tpl('building'))).cables.m).toBe(0); });
});
