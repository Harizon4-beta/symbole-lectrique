import { describe, expect, it } from 'vitest';
import { lad, program, rung } from '../src/plc/build';
import { contextOf } from '../src/plc/context';
import { Machine } from '../src/plc/machine';
import { realText, sclText, tagTable, timeText } from '../src/plc/scl';
import type { Part, Program } from '../src/plc/types';
import { s7Grafcet, s7Ladder } from '../src/templates/programs';
import { dice, randomParts, S7 } from './random';
import { Scl } from './scl';

/** Contexte d'un programme posé sur le S7-1200 du modèle « Convoyeur ». */
const ctx = (parts: Part[], vars: Program['vars'] = {}) => { const p = s7Ladder(); p.progs = [program('A1', parts, vars)]; return contextOf(p, p.progs[0]); };
/** Fait tourner côte à côte la simulation et le fichier exporté, avec les mêmes entrées. */
function compare(c: ReturnType<typeof ctx>, seed: number, scans = 400) {
  const text = sclText(c, c.p.name, 'variables.xml'), s = new Scl(text), m = new Machine(c.code), d = dice(seed), own = (a: string) => c.names.name(a) ?? a.replace('.', '_');
  const ins = s.args.filter((p) => !p.out), mem = [...new Set(c.vars.map((v) => v.a))].filter((a) => /^M/.test(a) && !/^M[01]\./.test(a) && s.decl.has(own(a))), x = c.code.locals.filter((l) => /^X\d+$/.test(l.n)).map((l) => l.n), now = new Map(ins.map((p) => [p.a, 0]));
  for (let i = 1; i <= scans; i++) {
    for (const p of ins) if (d.p(0.08)) now.set(p.a, p.conv ? d.of([0, 1, 5, 13824, 27648, 32767, -4000]) : 1 - now.get(p.a)!);
    for (const [a, v] of now) m.set(a, v);
    const out = s.scan(i * 10, (a) => now.get(a)!);
    m.scan(i * 10);
    // Au-delà des plus grands réels, chaque machine fait à sa façon.
    if (!Number.isFinite(m.get('MD200'))) break;
    const want = [...[...out.keys()].map((a) => [a, m.get(a)]), ...[...mem, ...x].map((a) => [a, m.get(a)])], got = [...out, ...mem.map((a) => [a, s.value(own(a))]), ...x.map((a) => [a, s.value(a)])];
    const bad = want.flatMap(([a, v], k) => (Object.is(got[k][1], v) || got[k][1] === v ? [] : [`${a} : ${got[k][1]} au lieu de ${v}`]));
    if (bad.length) throw new Error(`programme ${seed}, cycle ${i} : ${bad.join(', ')}\n${text}`);
  }
  return s;
}

describe('export SCL', () => {
  it('durées et nombres', () => {
    expect([0, 1, 500, 1500, 90000, 86400000, 93784005].map(timeText)).toEqual(['T#0MS', 'T#1MS', 'T#500MS', 'T#1S_500MS', 'T#1M_30S', 'T#1D', 'T#1D_2H_3M_4S_5MS']);
    expect([1, 2.5, -0.1, 27648, 1e-7, 1.5e21].map(realText)).toEqual(['1.0', '2.5', '-0.1', '27648.0', '1.0E-7', '1.5E21']);
  });
  it('les modèles exportés font ce que montre la simulation', () => {
    for (const p of [s7Ladder(), s7Grafcet()]) {
      const c = contextOf(p, p.progs![0]);
      c.code.blocks.forEach((b) => b.body.forEach((s) => { if (s.k === 'let' && JSON.stringify(s.x).includes('M0.5')) s.x = { k: 'var', a: 'M10.0' }; }));
      const s = compare(c, 7, 3000);
      expect(s.blocks).toEqual(['FUNCTION_BLOCK Programme_A1', 'DATA_BLOCK Programme_A1_DB', 'ORGANIZATION_BLOCK Main']);
    }
  });
  it('programmes au hasard : même résultat, cycle après cycle', () => {
    for (let i = 1; i <= 150; i++) compare(ctx(randomParts(dice(i), S7)), i, 250);
  });
  it('cadences, premier cycle et bits constants', () => {
    const s = new Scl(sclText(ctx([lad('Main', rung('M0.5 (Q0.0)'), rung('M1.0 {CALC MW100 + 1 MW100}'), rung('M1.2 (Q0.1)'), rung('M1.3 (Q0.2)'))]), 'x', 'y'));
    let edges = 0, was = 1;
    for (let i = 1; i <= 1000; i++) { const o = s.scan(i * 10, () => 0); if (i === 1) expect([...o.values()]).toEqual([1, 1, 0]); if (o.get('Q0.0') !== was) { edges++; was = o.get('Q0.0')!; } }
    expect(edges).toBeGreaterThan(17); expect(edges).toBeLessThan(21);
    expect(s.value('MW100')).toBe(1);
  });
  it('noms accentués, réservés ou presque identiques', () => {
    const c = ctx([lad('Main', rung('I1.0 I1.1 (Q0.5)'), rung('M10.0 (Q0.6)'), rung('{TON T1 1s}'))], { 'I1.0': { n: 'Départ_été' }, 'I1.1': { n: 'Temps_X1' }, 'Q0.5': { n: 'Begin' }, 'Q0.6': { n: 'Courant_1' }, 'M10.0': { n: 'départ' }, T1: { n: 'Tempo', c: 'Une\ndurée' } });
    const s = new Scl(sclText(c, 'Projet\n« x »', 'v.xml'));
    expect([...s.decl.keys()]).toEqual(['Départ_été', 'Temps_X1', 'Begin', 'Courant_1', 'départ', 'Tempo']);
    expect([...s.scan(10, () => 1).entries()]).toEqual([['Q0.5', 1], ['Q0.6', 0]]);
  });
  it('table des variables : une ligne par entrée et par sortie utile', () => {
    const p = s7Ladder(), t = tagTable(contextOf(p, p.progs![0]));
    expect(t.split('\r\n').slice(0, 2)).toEqual(["<?xml version='1.0' encoding='utf-8'?>", "<Tagtable name='A1'>"]);
    expect([...t.matchAll(/ <Tag type='(\w+)' hmiVisible='True' hmiWriteable='True' hmiAccessible='True' retain='False' remark='[^'<>&"]*' addr='(%[\w.]+)'>([^<>&'"]+)<\/Tag>\r\n/g)].map(([, k, a, n]) => `${a} ${k} ${n}`)).toEqual(['%I0.0 Bool S0', '%I0.1 Bool S1', '%I0.2 Bool S2', '%I0.3 Bool B1', '%I0.4 Bool Q1', '%Q0.0 Bool KM1', '%Q0.1 Bool H1', '%Q0.2 Bool H2']);
  });
});
