import { describe, expect, it } from 'vitest';
import { LIBRARY, LIB_BY_ID } from '../src/symbols/library';
import { BRANDS, FAMILIES } from '../src/plan/catalog';
import { byRef, familiesFor, fits, propose, refOf, type House } from '../src/plan/choose';
import { findRef, partList, rangesOf, sibling, stateOf } from '../src/plan/parts';
import { motorAmps, parseValue } from '../src/plan/need';
import { TEMPLATES } from '../src/templates';
import { Builder } from '../src/templates/builder';

const all = FAMILIES.flatMap((f) => f.defs.flatMap((def) => f.make(def).map((x) => ({ f, def, x }))));
const ref = (def: string, need = {}, house: House = 'schneider') => propose(def, need, house)?.ref;
const AC24 = { v: 24, dc: false }, DC24 = { v: 24, dc: true }, AC230 = { v: 230, dc: false };

describe('catalogue par marque', () => {
  it('propose un article pour chaque symbole de la bibliothèque', () => {
    const parts = LIBRARY.filter((d) => d.family !== 'potential' && d.family !== 'none' && d.family !== 'slave' && !/^s7-p-/.test(d.id));
    expect(parts.filter((d) => !propose(d.id, {}, 'schneider')).map((d) => d.id)).toEqual([]);
    expect(FAMILIES.flatMap((f) => f.defs).filter((d) => !LIB_BY_ID[d])).toEqual([]);
  });
  it('donne des cotes plausibles et des textes complets', () => {
    for (const { x, def } of all) {
      expect(x.w > 0 && x.h > 0 && x.d > 0 && x.w <= 1700 && x.h <= 1100, `${def} ${x.ref}`).toBe(true);
      expect(JSON.stringify(x), def).not.toMatch(/undefined|NaN|null/);
      expect(x.name.length, def).toBeGreaterThan(3);
    }
  });
  it('n’emploie une référence que pour un seul article, sous sa marque', () => {
    const seen = new Map<string, string>(), twice: string[] = [];
    for (const { x, f } of all) if (x.ref) { const k = `${x.brand} ${x.ref}`, v = `${x.w}×${x.h}×${x.d} ${x.a ?? ''} ${x.u ?? ''}`; if (/^(ic60-vigi|vario)$/.test(f.id)) continue; if (seen.has(k) && seen.get(k) !== v) twice.push(`${k} : ${seen.get(k)} / ${v}`); seen.set(k, v); }
    expect(twice).toEqual([]);
    expect(all.filter(({ x }) => x.ref && !x.brand).map(({ x }) => x.ref)).toEqual([]);
    for (const { x } of all) if (x.brand === 'legrand' && x.ref) expect(x.ref, x.name).toMatch(/^\d{6}[A-Z]?$/);
    for (const { x } of all) if (x.brand === 'siemens' && x.ref) expect(x.ref, x.name).toMatch(/^6[A-Z]{2}\d/);
  });
  it('couvre les cinq marques demandées', () => {
    for (const b of Object.keys(BRANDS) as (keyof typeof BRANDS)[]) expect(rangesOf(b).length, b).toBeGreaterThan(1);
    for (const [def, b] of [['km-coil', 'schneider'], ['km-coil', 'legrand'], ['q-mt3', 'legrand'], ['s7-1214-dcr', 'siemens'], ['pn-52-ev', 'festo'], ['hy-43e-ev', 'rexroth']]) expect(familiesFor(def).some((f) => f.brand === b), `${def} ${b}`).toBe(true);
  });
});

describe('choix du matériel', () => {
  it('lit les valeurs écrites sur le schéma', () => {
    expect(parseValue('4 à 6,3 A')).toEqual({ lo: 4, hi: 6.3 });
    expect(parseValue('10 A courbe D')).toEqual({ a: 10, curve: 'D' });
    expect(parseValue('C16')).toEqual({ a: 16, curve: 'C' });
    expect(parseValue('40 A 30 mA type A')).toEqual({ a: 40, ma: 30, type: 'A' });
    expect(parseValue('400/24 V 63 VA')).toEqual({ va: 63, out: 24 });
    expect(parseValue('24 V 5 A')).toEqual({ a: 5, out: 24 });
    expect(parseValue('1,5 kW')).toEqual({ kw: 1.5 });
    expect(parseValue('370 W')).toEqual({ kw: 0.37 });
    expect(parseValue('Ø 32, course 100')).toEqual({ bore: 32, stroke: 100 });
    expect(parseValue('Ø 50/28, course 100')).toEqual({ bore: 50, stroke: 100 });
    expect(parseValue('25 A aM')).toEqual({ a: 25 });
    expect(parseValue('2,5 mm²')).toEqual({ mm2: 2.5 });
    expect(parseValue('Pompe 2')).toEqual({});
  });
  it('suit la tension de la bobine et le courant du moteur', () => {
    expect(ref('km-coil', { u: AC24, load: motorAmps(4) })).toBe('LC1D09B7');
    expect(ref('km-coil', { u: DC24, load: motorAmps(5.5) })).toBe('LC1D12BD');
    expect(ref('km-coil', { u: AC230, load: motorAmps(11) })).toBe('LC1D25P7');
    expect(ref('q-gv', { load: motorAmps(1.5) })).toBe('GV2ME08');
    expect(ref('f-th3', { lo: 9, hi: 13 })).toBe('LRD16');
    expect(ref('q-mt2', { a: 1, curve: 'D' })).toBe('A9F75201');
    expect(ref('q-mt2', { a: 1, curve: 'D' }, 'legrand')).toBe('408008');
    expect(ref('h-lamp', { u: DC24, col: 'rouge' })).toBe('XB4BVB4');
  });
  it('se rabat sur une autre marque quand la première n’a rien', () => {
    expect(propose('u-var', { kw: 1.5 }, 'legrand')?.brand).toBe('schneider');
    expect(propose('ka-coil', { u: DC24 }, 'legrand')?.brand).toBe('schneider');
    expect(propose('t-vv', {}, 'legrand')?.brand).toBe('legrand');
  });
  it('dimensionne chaque appareil des modèles', () => {
    for (const t of TEMPLATES) for (const f of fits(t.make())) {
      const { product: x, need: n } = f, id = `${t.id} ${f.g.m.s.tag} ${x.ref}`;
      expect(x.w > 0 && x.name.length > 3, id).toBe(true);
      if (x.u && n.u) expect(n.u.v >= x.u[0] * 0.95 && n.u.v <= x.u[1] * 1.05 && (x.u[2] === 'uc' || (x.u[2] === 'dc') === n.u.dc), `${id} ${JSON.stringify(n.u)} ${x.u}`).toBe(true);
      if (x.look === 'contactor' && n.load) expect(x.a!, id).toBeGreaterThanOrEqual(n.load);
      if (x.lo !== undefined && n.load) expect(x.hi!, id).toBeGreaterThanOrEqual(n.load * 0.98);
    }
  });
  it('reprend la référence saisie, connue ou non du catalogue', () => {
    const b = new Builder('Essai').folio('Commande'), a = b.s('km-coil', 200, 200, 'KM1', { ref: 'lc1 d18 bd' }), c = b.s('km-coil', 400, 200, 'KM2', { ref: 'ABC-123' });
    b.s('km-3p', 600, 200, 'KM1');
    const l = fits(b.p), of = (id: string) => l.find((f) => f.g.m.s.id === id)!;
    expect(l).toHaveLength(2);
    expect([of(a).product.ref, of(a).auto, of(a).own]).toEqual(['LC1D18BD', false, undefined]);
    expect([refOf(of(c)), of(c).auto, of(c).product.look]).toEqual(['ABC-123', false, 'contactor']);
    const lines = partList(b.p);
    expect(lines.map((x) => [x.tags.join(), x.maker, x.ref, stateOf(x)])).toEqual([['KM1', 'Schneider Electric', 'LC1D18BD', 'Choisie'], ['KM2', '', 'ABC-123', 'Choisie']]);
  });
  it('retrouve un article par sa référence et passe à l’article voisin', () => {
    expect(findRef('lc1d09').length).toBeGreaterThan(2);
    expect(findRef('LC1-D09 B7')[0].x.ref).toBe('LC1D09B7');
    expect(findRef('moteur')).toEqual([]);
    const f = familiesFor('q-mt2').find((x) => x.brand === 'schneider')!, now = byRef('q-mt2', 'A9F75201')!, list = f.make('q-mt2');
    const next = sibling(list, now, now.opts.findIndex(([, v]) => v === '1 A'), '10 A');
    expect([next.a, next.curve]).toEqual([10, 'D']);
  });
});
