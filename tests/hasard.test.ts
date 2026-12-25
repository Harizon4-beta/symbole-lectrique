import { describe, expect, it } from 'vitest';
import type { Project } from '../src/model/types';
import { planOf } from '../src/plan/layout';
import { cableRows, wireRows } from '../src/plan/lists';
import { checks } from '../src/plan/rules';
import { faults, fluides, logement, machine } from './hasard';

describe('implantation de schémas tirés au hasard', () => {
  const lot = (make: (n: number) => Project, from: number, n: number) => { for (let i = from; i < from + n; i++) { const o = planOf(make(i)); expect([i, faults(o)]).toEqual([i, []]); for (const l of [...checks(o).map((c) => c.text), ...wireRows(o).flat(), ...cableRows(o).flat()]) expect(l).not.toMatch(/undefined|NaN|\[object/); } };
  for (const k of [0, 1, 2]) it(`machines, lot ${k + 1}`, () => lot(machine, 1 + k * 60, 60));
  for (const k of [0, 1]) it(`logements, lot ${k + 1}`, () => lot(logement, 1 + k * 120, 120));
  it('circuits d’air et d’huile', () => lot(fluides, 1, 90));
  it('voit un fil ou un appareil manquant', () => {
    const o = planOf(machine(1)), c = o.cabs[0], less = (i: number) => faults({ ...o, cabs: [{ ...c, strands: c.strands.filter((_, k) => k !== i) }, ...o.cabs.slice(1)] });
    expect(c.strands.length).toBeGreaterThan(5); c.strands.forEach((s, i) => expect(less(i).length, `${s.a.tag}:${s.a.n} → ${s.b.tag}:${s.b.n}`).toBeGreaterThan(0));
    const i = c.items.findIndex((q) => q.look === 'contactor'); expect(i).toBeGreaterThanOrEqual(0); expect(faults({ ...o, cabs: [{ ...c, items: c.items.filter((_, k) => k !== i) }, ...o.cabs.slice(1)] }).join()).toMatch(/placé 0 fois/);
    expect(c.glands.length).toBeGreaterThan(1); expect(faults({ ...o, cabs: [{ ...c, glands: c.glands.map((g) => ({ ...g, x: c.glands[0].x + 5, z: c.glands[0].z })) }, ...o.cabs.slice(1)] }).join()).toMatch(/se touchent/);
  });
});
