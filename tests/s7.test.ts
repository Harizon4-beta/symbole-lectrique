import { describe, expect, it } from 'vitest';
import { bom, check, crossRefs, tagFor } from '../src/model/devices';
import { termPositions, uid } from '../src/model/geom';
import { buildNetlist } from '../src/model/netlist';
import type { Project, SymInst } from '../src/model/types';
import { addressed, adrOf, deviceFor, devices, followTags, namesOf, rangesOf, variables, wiring } from '../src/plc/io';
import { init, lad, on, program, rung, sfc, step, tr, go } from '../src/plc/build';
import { Engine } from '../src/sim/engine';
import { fromWord, toWord } from '../src/sim/prog';
import { LIBRARY, LIB_BY_ID } from '../src/symbols/library';
import { TEMPLATES } from '../src/templates';
import { emptyFolio, emptyProject } from '../src/templates/builder';
import { bench } from './bench';

const names = (id: string) => LIB_BY_ID[id].terms.map((t) => t.n).join(' ');
const bits = (l: string, b: number, n: number) => Array.from({ length: n }, (_, i) => `${l}${b + (i >> 3)}.${i % 8}`).join(' ');

describe('S7-1200 : bornes relevées dans les schémas Siemens', () => {
  const POWER = { acr: 'L1 N PE', dcd: 'L+ M PE', dcr: 'L+ M PE' };
  const out = (t: string, n: number, split: number, l = '3') => (t === 'dcd' ? `${l}L+ ${l}M ${bits('Q', 0, n)}` : split < n ? `1L ${bits('Q', 0, n).split(' ').slice(0, split).join(' ')} 2L ${bits('Q', 0, n).split(' ').slice(split).join(' ')}` : `1L ${bits('Q', 0, n)}`);
  for (const t of ['acr', 'dcd', 'dcr'] as const) {
    it(`unités centrales ${t}`, () => {
      expect(names(`s7-1211-${t}`)).toBe(`${POWER[t]} L+ M 1M ${bits('I', 0, 6)} 2M AI0 AI1 ${out(t, 4, 4)} P1`);
      expect(names(`s7-1212-${t}`)).toBe(`${POWER[t]} L+ M 1M ${bits('I', 0, 8)} 2M AI0 AI1 ${out(t, 6, 4)} P1`);
      expect(names(`s7-1214-${t}`)).toBe(`${POWER[t]} L+ M 1M ${bits('I', 0, 14)} 2M AI0 AI1 ${out(t, 10, 5)} P1`);
      expect(names(`s7-1215-${t}`)).toBe(`${POWER[t]} L+ M 1M ${bits('I', 0, 14)} 2M AQ0 AQ1 3M AI0 AI1 ${out(t, 10, 5, '4')} P1 P2`);
    });
  }
  it('modules', () => {
    const q = (b: string) => b;
    expect(names('s7-sm1221-8')).toBe('PE 1M I8.0 I8.1 I8.2 I8.3 2M I8.4 I8.5 I8.6 I8.7');
    expect(names('s7-sm1221-16')).toBe('PE 1M I8.0 I8.1 I8.2 I8.3 2M I8.4 I8.5 I8.6 I8.7 3M I9.0 I9.1 I9.2 I9.3 4M I9.4 I9.5 I9.6 I9.7');
    expect(names('s7-sm1222-8')).toBe('L+ M PE 1L Q8.0 Q8.1 Q8.2 2L Q8.3 Q8.4 Q8.5 Q8.6 Q8.7');
    expect(names('s7-sm1223-8r')).toBe('L+ M PE 1M I8.0 I8.1 I8.2 I8.3 2M I8.4 I8.5 I8.6 I8.7 1L Q8.0 Q8.1 Q8.2 Q8.3 2L Q8.4 Q8.5 Q8.6 Q8.7');
    expect(names('s7-sm1223-8t')).toBe('L+ M PE 1M I8.0 I8.1 I8.2 I8.3 2M I8.4 I8.5 I8.6 I8.7 Q8.0 Q8.1 Q8.2 Q8.3 Q8.4 Q8.5 Q8.6 Q8.7');
    expect(names('s7-sm1223-16r')).toBe(`L+ M PE 1M ${bits('I', 8, 8)} 2M ${bits('I', 9, 8)} 1L Q8.0 Q8.1 Q8.2 Q8.3 2L Q8.4 Q8.5 Q8.6 Q8.7 3L Q9.0 Q9.1 Q9.2 Q9.3 4L Q9.4 Q9.5 Q9.6 Q9.7`);
    expect(names('s7-sm1231-4')).toBe(q('L+ M PE 0+ 0− 1+ 1− 2+ 2− 3+ 3−'));
    expect(names('s7-sm1234')).toBe('L+ M PE 0+ 0− 1+ 1− 2+ 2− 3+ 3− 0M 0 1M 1');
    expect(names('s7-sb1232')).toBe('PE 0 0M');
    expect(names('s7-pm1207')).toBe('L1 N PE L+ L+ M M');
  });
  it('chaque voie a son contact, son commun et une référence', () => {
    for (const d of LIBRARY.filter((x) => x.id.startsWith('s7-') && !x.id.startsWith('s7-p-'))) {
      expect(d.ref, d.id).toMatch(/^6(ES7|EP1|AV2|GK7)/);
      for (const [t, m] of [...(d.sim!.plc!.di ?? []), ...(d.sim!.plc!.ai ?? [])]) expect(d.terms[m].n, `${d.id} ${d.terms[t].n}`).toMatch(/^\dM$|−$/);
      for (const [t, ch] of d.sim!.plc!.dq ?? []) { const c = d.sim!.contacts!.find((x) => x.ch === ch)!; expect(c.b, d.id).toBe(t); expect(d.terms[c.a].n, `${d.id} ${d.terms[t].n}`).toMatch(/^\dL(\+)?$|^L\+$/); }
    }
  });
});

describe('S7-1200 : simulation du câblage', () => {
  const AC = { L1: 'L1', N: 'N', '1M': '0V' };
  it('sans tension sur L1 et N, l’automate est arrêté', () => {
    const b = bench({ A1: ['s7-1214-acr', { ...AC, 'I0.0': 'e', '1L': '+24V', 'Q0.0': 'h' }], S1: ['bp-no', { 13: '+24V', 14: 'e' }], H1: ['h-lamp', { X1: 'h', X2: '0V' }] });
    expect(b.pin('A1', 'I0.0')).toBe('0');
    b.hold('S1');
    expect(b.pin('A1', 'I0.0')).toBe('1');
    b.free('S1');
    b.tap('A1', 'Q0.0');
    expect([b.pin('A1', 'Q0.0'), b.lit('H1')]).toEqual(['1', true]);
    const c = bench({ A1: ['s7-1214-acr', { L1: 'a', N: 'N', '1M': '0V', 'I0.0': '+24V', '1L': '+24V', 'Q0.0': 'h' }], Q1: ['bp-no', { 13: 'L1', 14: 'a' }], H1: ['h-lamp', { X1: 'h', X2: '0V' }] });
    c.tap('A1', 'Q0.0');
    expect([c.pin('A1', 'I0.0'), c.pin('A1', 'Q0.0'), c.lit('H1')]).toEqual(['–', '–', false]);
    c.hold('Q1');
    expect([c.pin('A1', 'I0.0'), c.pin('A1', 'Q0.0'), c.lit('H1')]).toEqual(['1', '1', true]);
  });
  it('l’alimentation capteurs de l’unité centrale suffit aux entrées', () => {
    const b = bench({ A1: ['s7-1214-acr', { L1: 'L1', N: 'N', 'L+': 'p', M: 'm', '1M': 'm', 'I0.3': 'e' }], S1: ['bp-no', { 13: 'p', 14: 'e' }] });
    b.hold('S1');
    expect(b.pin('A1', 'I0.3')).toBe('1');
    expect(b.f.warnings).toEqual([]);
  });
  it('sortie à transistors : 24 V amené par 3L+', () => {
    const b = bench({ A1: ['s7-1212-dcd', { 'L+': '+24V', M: '0V', '3L+': '+24V', '3M': '0V', 'Q0.5': 'k' }], KA1: ['ka-coil', { A1: 'k', A2: '0V' }] });
    b.tap('A1', 'Q0.5');
    expect(b.lit('KA1')).toBe(true);
    // Une sortie reliée au 0 V : court-circuit.
    const c = bench({ A1: ['s7-1212-dcd', { 'L+': '+24V', M: '0V', '3L+': '+24V', '3M': '0V', 'Q0.0': '0V' }] });
    c.tap('A1', 'Q0.0');
    expect(c.f.short?.msg).toMatch(/Court-circuit entre \+24V et 0V|Court-circuit entre 0V et \+24V/);
  });
  it('mauvaise alimentation signalée', () => {
    expect(bench({ A1: ['s7-1214-dcd', { 'L+': 'L1', M: 'N' }] }).f.warnings.join()).toMatch(/A1 est alimenté en 230 V : 28,8 V au maximum/);
    expect(bench({ A1: ['s7-1214-acr', { L1: '+24V', N: '0V' }] }).f.warnings.join()).toMatch(/A1 ne reçoit que 24 V : il lui faut 85 V/);
    expect(bench({ A1: ['s7-1214-dcd', { 'L+': '0V', M: '+24V' }] }).f.warnings.join()).toMatch(/A1 : alimentation inversée/);
    expect(bench({ A1: ['s7-1214-acr', { L1: 'L2', N: 'N' }] }).f.warnings).toEqual([]);
    expect(bench({ A1: ['s7-1214-acr', { ...AC, 'I0.0': 'L1' }] }).f.warnings.join()).toMatch(/230 V sur l'entrée I0.0, prévue pour 24 V/);
  });
  it('analogique : 0-10 V, 4-20 mA, sorties', () => {
    const b = bench({ A1: ['s7-1214-dcd', { 'L+': '+24V', M: '0V', '2M': '0V', AI0: 's' }], B1: ['b-ana', { '1 BN': '+24V', '3 BU': '0V', '4 BK': 's' }] });
    expect(b.pin('A1', 'AI0')).toBe('5 V');
    b.tap('B1');
    expect(b.pin('A1', 'AI0')).toBe('7,5 V');
    const c = bench({ A2: ['s7-sm1231-4', { 'L+': '+24V', M: '0V', '0+': 's', '0−': '0V' }, { params: { ai: 'I4' } }], B1: ['b-ma', { '+': '+24V', '−': 's' }] });
    expect(c.pin('A2', '0+')).toBe('12 mA');
    c.tap('B1'); c.tap('B1');
    expect(c.pin('A2', '0+')).toBe('20 mA');
    c.tap('B1');
    expect(c.pin('A2', '0+')).toBe('4 mA');
    // Une entrée en tension reçoit les 24 V d'un transmetteur en courant.
    expect(bench({ A2: ['s7-sm1231-4', { 'L+': '+24V', M: '0V', '0+': 's', '0−': '0V' }], B1: ['b-ma', { '+': '+24V', '−': 's' }] }).f.warnings.join()).toMatch(/A2 : 24 V sur l'entrée 0\+, 10 V au maximum/);
    const d = bench({ A1: ['s7-1215-acr', { L1: 'L1', N: 'N', '2M': 'm', AQ0: 'q' }], R1: ['r-1', { 1: 'q', 2: 'm' }, { value: '500 Ω' }], P1: ['p-volt', { 1: 'q', 2: 'm' }] });
    d.tap('A1', 'AQ0'); d.tap('A1', 'AQ0');
    expect([d.pin('A1', 'AQ0'), d.f.readings.get('P1')]).toEqual(['10 mA', '5.0 V']);
    const e = bench({ A3: ['s7-sm1234', { 'L+': '+24V', M: '0V', '0M': 'm', 0: 'q' }], P1: ['p-volt', { 1: 'q', 2: 'm' }] });
    e.tap('A3', '0');
    expect([e.pin('A3', '0'), e.f.readings.get('P1')]).toEqual(['2,5 V', '2.5 V']);
  });
  it('mots analogiques', () => {
    expect([0, 5, 10, 11.75, 12, -1].map((v) => toWord(v, 'U', false))).toEqual([0, 13824, 27648, 32486, 32767, 0]);
    expect([-10, -5, -12].map((v) => toWord(v, 'U', true))).toEqual([-27648, -13824, -32768]);
    expect([0.004, 0.012, 0.02, 0.001].map((v) => toWord(v, 'I4', true))).toEqual([0, 13824, 27648, 32767]);
    expect([0, 0.01, 0.02].map((v) => toWord(v, 'I', true))).toEqual([0, 13824, 27648]);
    expect([fromWord(13824, 'U'), fromWord(13824, 'I'), fromWord(13824, 'I4'), fromWord(-27648, 'U')]).toEqual([5, 0.01, 0.012, -10]);
  });
  it('un capteur de pression pneumatique transmet sa mesure', () => {
    const b = bench({ A1: ['s7-1214-dcd', { 'L+': '+24V', M: '0V', '2M': '0V', AI0: 's' }], 'B5/a': ['b-ana', { '1 BN': '+24V', '3 BU': '0V', '4 BK': 's' }], 'B5/p': ['fl-pt', { 1: 'AIR' }] });
    b.e.step(500);
    expect(b.pin('A1', 'AI0')).toBe('6 V');
  });
});

describe('S7-1200 : programme exécuté avec le câblage', () => {
  const wired = (progs: Project['progs']) => {
    const b = bench({
      A1: ['s7-1214-acr', { L1: 'L1', N: 'N', 'L+': 'p', M: 'm', '1M': 'm', '2M': 'm', 'I0.0': 'e0', 'I0.1': 'e1', 'I0.2': 'e2', AI0: 's', '1L': 'L1', 'Q0.0': 'k', 'Q0.1': 'h' }],
      S1: ['bp-nc', { 21: 'p', 22: 'e0' }], S2: ['bp-no', { 13: 'p', 14: 'e1' }], F1: ['f-th-nc', { 95: 'p', 96: 'e2' }], B1: ['b-ana', { '1 BN': 'p', '3 BU': 'm', '4 BK': 's' }],
      KM1: ['km-coil', { A1: 'k', A2: 'N' }], H1: ['h-lamp', { X1: 'h', X2: 'N' }],
    });
    const e = new Engine({ ...b.p, progs });
    const lit = (k: string) => (e.frame.lit.get(k) ?? 0) > 0;
    return { e, lit, wait: (ms: number) => { for (let i = 0; i < ms / 50; i++) e.step(e.now + 50); }, tap: (k: string) => { e.press(k); e.release(k); } };
  };
  const main = lad('Main', rung('I0.0 I0.2 [ I0.1 | Q0.0 ] (Q0.0)'), rung('Q0.0 {TON T1 1s} (Q0.1)'));
  it('marche, arrêt, temporisation', () => {
    const b = wired([program('A1', [main])]);
    b.wait(100);
    expect([b.lit('KM1'), b.lit('H1')]).toEqual([false, false]);
    b.tap('S2');
    expect(b.lit('KM1')).toBe(true);
    b.wait(900);
    expect(b.lit('H1')).toBe(false);
    b.wait(200);
    expect(b.lit('H1')).toBe(true);
    b.tap('S1');
    expect([b.lit('KM1'), b.lit('H1')]).toEqual([false, false]);
    // Le programme commande les sorties : le doigt ne les change plus.
    b.e.press('A1', LIB_BY_ID['s7-1214-acr'].terms.findIndex((t) => t.n === 'Q0.0'));
    expect(b.lit('KM1')).toBe(false);
  });
  it('mesure analogique et suivi du programme', () => {
    const prog = program('A1', [lad('Main', rung('{SCALE IW64 0 10 MD100}'), rung('{IF MD100 >= 6} (Q0.0)'))]), b = wired([prog]);
    b.wait(50);
    const live = b.e.frame.progs.get(prog.id)!;
    expect([live.run, Math.round(live.get('MD100') * 100) / 100, b.lit('KM1')]).toEqual([true, 5, false]);
    b.tap('B1');
    b.wait(50);
    expect([Math.round(live.get('MD100') * 100) / 100, b.lit('KM1')]).toEqual([7.5, true]);
  });
  it('GRAFCET, et entrée non raccordée réglée au doigt', () => {
    const prog = program('A1', [sfc('G1', init(0), tr('I0.1'), step(1, [on('Q0.0')]), tr('I1.0'), go(0))]), b = wired([prog]);
    b.wait(50); b.tap('S2');
    expect(b.lit('KM1')).toBe(true);
    const h = b.e.handle(prog.id, 'I1.0')!;
    expect(h.id).toBe('A1');
    b.e.press(h.id, h.ch); b.wait(50);
    expect(b.lit('KM1')).toBe(false);
    expect(b.e.handle(prog.id, 'I0.1')).toEqual({ id: 'S2', ch: 0 });
    // Couper la situation : le programme repart de l'étape initiale.
    b.e.reset(); b.wait(50);
    expect([b.lit('KM1'), b.e.frame.progs.get(prog.id)!.get('X0')]).toEqual([false, 1]);
  });
});

describe('S7-1200 : adresses, repères et contrôle', () => {
  const place = (p: Project, def: string, more: Partial<SymInst> = {}): Project => {
    const d = LIB_BY_ID[def], s = addressed(p, { id: uid(), def, x: 300, y: 300 + 200 * p.folios[0].syms.length, rot: 0, tag: tagFor(p, d), ...more }, d);
    return { ...p, folios: [{ ...p.folios[0], syms: [...p.folios[0].syms, s] }] };
  };
  const empty = (): Project => ({ ...emptyProject('essai'), folios: [emptyFolio('1')] }), adrs = (p: Project) => p.folios[0].syms.map((s) => { const d = LIB_BY_ID[s.def]; return d.params?.includes('adr') ? adrOf({ s, def: d }) : '-'; });
  it('les modules prennent les adresses que propose TIA Portal', () => {
    let p = empty();
    for (const d of ['s7-1214-acr', 's7-sm1223-8r', 's7-sm1231-4', 's7-sm1221-16', 's7-sb1232', 's7-sm1234']) p = place(p, d);
    expect(adrs(p)).toEqual(['-', 8, 112, 16, 80, 144]);
    const m = p.folios[0].syms[3], d = LIB_BY_ID[m.def];
    expect(rangesOf(m, d)).toEqual(['I16.0 à I17.7']);
    expect(termPositions(d, m).map((t) => t.n).slice(0, 4)).toEqual(['PE', '1M', 'I16.0', 'I16.1']);
    expect(rangesOf(p.folios[0].syms[5], LIB_BY_ID['s7-sm1234'])).toEqual(['IW144 à IW150', 'QW144 à QW146']);
    let q = empty();
    for (const x of ['a-cpu', 'a-in', 'a-in', 'a-out', 'a-out', 'a-in']) q = place(q, x);
    expect(adrs(q)).toEqual(['-', 0, 1, 0, 1, 2]);
    expect(check(q).filter((i) => /adresse|deux fois/.test(i.msg))).toEqual([]);
  });
  it('un seul automate : unité centrale et modules', () => {
    let p = empty();
    for (const d of ['s7-1214-acr', 's7-sm1223-8r']) p = place(p, d);
    const l = devices(p);
    expect(l.map((d) => [d.tag, d.kind, d.syms.length, d.points.length])).toEqual([['A1', 's7', 2, 14 + 10 + 2 + 16]]);
    expect(deviceFor(l, 'A2')).toBe(l[0]);
    // Deux unités centrales : un module suit celle de sa fiche.
    p = place(p, 's7-1211-dcd');
    p = place(p, 's7-sm1221-8', { params: { cpu: 'A3' } });
    expect(devices(p).map((d) => d.syms.map((x) => x.s.tag))).toEqual([['A1', 'A2'], ['A3', 'A4']]);
    // Renommer l'unité centrale : son programme et ses modules suivent.
    const progs = [program('A3', []), program('A1', [])], now = { ...p, progs, folios: [{ ...p.folios[0], syms: p.folios[0].syms.map((s) => (s.tag === 'A3' ? { ...s, tag: 'API2' } : s)) }] };
    const r = followTags({ ...p, progs }, now);
    expect(r.progs!.map((g) => g.dev)).toEqual(['API2', 'A1']);
    expect(devices(r).map((d) => d.syms.map((x) => x.s.tag))).toEqual([['A1', 'A2'], ['API2', 'A4']]);
  });
  it('unité centrale répartie sur plusieurs folios', () => {
    let p = empty();
    for (const d of ['s7-p-di0', 's7-p-di1', 's7-p-rl', 's7-p-ac', 's7-p-ai']) p = place(p, d);
    expect(p.folios[0].syms.map((s) => s.tag)).toEqual(['A1', 'A1', 'A1', 'A1', 'A1']);
    const [d] = devices(p);
    expect([d.tag, d.name, d.points.length]).toEqual(['A1', 'S7-1200', 8 + 6 + 10 + 2]);
    expect(check(p).filter((i) => /utilisé|deux fois|aucun/.test(i.msg))).toEqual([]);
    expect([...crossRefs(p).contacts.values()][0].map((x) => x.split(' : ')[0])).toEqual(['I0.0…I0.7', 'I1.0…I1.5', 'Q0.0…Q1.1', 'AI0-AI1']);
    expect(bom(p).map((l) => [l.qty, l.name])).toEqual([[1, 'CPU : alimentation 230 V AC']]);
    // Les deux bornes 1M n'en font qu'une.
    const b = bench({ 'A1/ac': ['s7-p-ac', { L1: 'L1', N: 'N', 'L+': 'p', M: 'm' }], 'A1/a': ['s7-p-di0', { '1M': 'm', 'I0.0': 'p' }], 'A1/b': ['s7-p-di1', { 'I1.0': 'p' }] });
    expect([b.pin('A1/a', 'I0.0'), b.pin('A1/b', 'I1.0')]).toEqual(['1', '1']);
    expect(check(b.p).filter((i) => /commun/.test(i.msg))).toEqual([]);
  });
  it('signale un commun oublié, une adresse en double, un module seul', () => {
    const msgs = (p: Project) => check(p, buildNetlist(p)).map((i) => i.msg).join('\n');
    expect(msgs(bench({ A1: ['s7-1214-acr', { L1: 'L1', N: 'N', 'I0.0': '+24V', 'Q0.6': 'h' }], H1: ['h-lamp', { X1: 'h', X2: 'N' }] }).p)).toMatch(/A1 : communs 1M, 2L non raccordés/);
    expect(msgs(bench({ A1: ['s7-1214-dcd', { 'L+': '+24V', M: '0V', '3L+': '+24V', 'Q0.0': 'h' }], H1: ['h-lamp', { X1: 'h', X2: '0V' }] }).p)).toMatch(/A1 : commun 3M non raccordé/);
    expect(msgs(bench({ A1: ['s7-1214-acr', { L1: 'L1', N: 'N' }], A2: ['s7-sm1221-8', { '1M': '0V', 'I8.0': '+24V' }], A3: ['s7-sm1221-8', { '1M': '0V', 'I8.0': '+24V' }] }).p)).toMatch(/A2 et A3 : adresses I8.0 à I8.7 utilisées deux fois/);
    expect(msgs(bench({ A2: ['s7-sm1221-8', { '1M': '0V', 'I8.0': '+24V' }] }).p)).toMatch(/A2 : aucune unité centrale S7-1200/);
  });
  it('les variables portent le nom de ce qui est raccordé', () => {
    const p = TEMPLATES.find((t) => t.id === 'plc')!.make(), [d] = devices(p), v = variables(d, {}, wiring(buildNetlist(p), d)), n = namesOf(v);
    expect(['I0.0', 'I0.2', 'I0.4', 'I0.6', 'Q0.0', 'Q0.2', 'Q0.4', 'Q0.6'].map((a) => n.name(a))).toEqual(['S1', 'S2', 'S3', 'B1', 'KA1', 'KM1', 'YV1', 'H1']);
    expect(v.filter((x) => x.wired?.nc).map((x) => x.n)).toEqual(['S2']);
    const b = bench({ A1: ['s7-1214-dcd', { 'L+': '+24V', M: '0V', '2M': '0V', AI0: 's' }], A2: ['s7-sm1231-4', { 'L+': '+24V', M: '0V', '0+': 'i', '0−': '0V' }], B1: ['b-ana', { '1 BN': '+24V', '3 BU': '0V', '4 BK': 's' }], B2: ['b-ma', { '+': '+24V', '−': 'i' }] });
    const [e] = devices(b.p), m = namesOf(variables(e, {}, wiring(buildNetlist(b.p), e)));
    expect([m.name('IW64'), m.name('IW96')]).toEqual(['B1', 'B2']);
  });
});
