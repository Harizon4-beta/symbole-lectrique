import { describe, expect, it } from 'vitest';
import { bom, check, crossRefs, tagFor } from '../src/model/devices';
import { planBlock } from '../src/model/insert';
import type { Project, SymInst } from '../src/model/types';
import { Engine } from '../src/sim/engine';
import { getDef } from '../src/symbols/registry';
import { LIBRARY } from '../src/symbols/library';
import { emptyFolio, emptyProject } from '../src/templates/builder';
import { bench } from './bench';

const V = { A1: '+24V', A2: '0V' };
/** Sortie 13-14 d'un module vers une lampe H1. */
const LAMP = { H1: ['h-lamp', { X1: 'OUT', X2: '0V' }] } as const;
const lamp = (): [string, Record<string, string>] => [LAMP.H1[0], { ...LAMP.H1[1] }];
const OUT = { 13: '+24V', 14: 'OUT' };
type Bench = ReturnType<typeof bench>;
const note = (b: Bench, k: string) => b.f.readings.get(k);
/** Appui complet sur un bouton. */
const push = (b: Bench, k: string) => { b.hold(k); return b.free(k); };

describe('modules Preventa à contacts', () => {
  const af = (go: Record<string, string>, more: Record<string, string> = {}) => bench({
    KS1: ['xps-af', { ...V, S11: 'a', S12: 'b', S21: 'c', S22: 'd', ...OUT, ...go, ...more }],
    S1: ['au-2', { 11: 'a', 12: 'b', 21: 'c', 22: 'd' }], S2: ['bp-no', { 13: 'p', 14: 'q' }], H1: lamp(),
  });
  it('XPSAF : le départ surveillé se fait au relâchement du bouton', () => {
    const b = af({ S33: 'p', S34: 'q' });
    expect(note(b, 'KS1')).toBe('À réarmer');
    b.hold('S2');
    expect(b.lit('H1')).toBe(false);
    b.free('S2');
    expect(b.lit('H1')).toBe(true);
    expect(note(b, 'KS1')).toBe('Sorties fermées');
    b.tap('S1');
    expect(b.lit('H1')).toBe(false);
    expect(note(b, 'KS1')).toBe('Voies ouvertes');
    push(b, 'S2');
    expect(b.lit('H1')).toBe(false);
    b.tap('S1');
    expect(b.lit('H1')).toBe(false);
    push(b, 'S2');
    expect(b.lit('H1')).toBe(true);
    expect(b.f.warnings).toEqual([]);
  });
  it('XPSAF : sur S39, le départ est immédiat, et automatique avec un pont', () => {
    const b = af({ S33: 'p', S39: 'q' });
    b.hold('S2');
    expect(b.lit('H1')).toBe(true);
    const auto = af({ S33: 'p', S39: 'p' });
    expect(auto.lit('H1')).toBe(true);
    auto.tap('S1');
    expect(auto.lit('H1')).toBe(false);
    auto.tap('S1');
    expect(auto.lit('H1')).toBe(true);
  });
  it('XPSAF : un contact entre les deux voies coupe le module', () => {
    const b = af({ S33: 'p', S39: 'p' }, { S21: 'a', S22: 'd' });
    expect(b.lit('H1')).toBe(false);
    expect(note(b, 'KS1')).toBe('Voies en contact');
    expect(b.f.warnings.join()).toContain('les deux voies se touchent');
  });
  it('une seule voie qui s’ouvre verrouille le module', () => {
    const b = bench({
      KS1: ['xps-uaf', { ...V, S11: 'a', S12: 'b', S21: 'c', S22: 'd', Y1: 'p', Y2: 'p', ...OUT }],
      S1: ['bp-nc', { 0: 'a', 1: 'b' }], S3: ['au-nc', { 0: 'c', 1: 'd' }], H1: lamp(),
    });
    expect(b.lit('H1')).toBe(true);
    b.tap('S3');
    expect(b.lit('H1')).toBe(false);
    expect(b.f.warnings.join()).toContain("la voie 1 ne s'est pas ouverte");
    b.tap('S3');
    expect(b.lit('H1')).toBe(false);
    expect(note(b, 'KS1')).toBe('Voie 1 non ouverte');
    // L'autre voie s'ouvre à son tour : le module peut repartir.
    b.hold('S1');
    b.free('S1');
    expect(b.lit('H1')).toBe(true);
    expect(b.f.warnings).toEqual([]);
  });
  it('un contacteur resté collé interdit le réarmement', () => {
    const b = bench({
      KS1: ['xps-uaf', { ...V, S11: 'a', S12: 'b', S21: 'c', S22: 'd', Y1: 'p', Y2: 'q', ...OUT }],
      S1: ['au-2', { 11: 'a', 12: 'b', 21: 'c', 22: 'd' }], KA1: ['au-nc', { 0: 'p', 1: 'q' }], H1: lamp(),
    });
    expect(b.lit('H1')).toBe(true);
    // Le contact de contrôle s'ouvre : les sorties restent fermées, mais ne se refermeront pas.
    b.tap('KA1');
    expect(b.lit('H1')).toBe(true);
    b.tap('S1'); b.tap('S1');
    expect(b.lit('H1')).toBe(false);
    expect(note(b, 'KS1')).toBe('À réarmer');
    b.tap('KA1');
    expect(b.lit('H1')).toBe(true);
  });
  it('XPSAC : l’arrêt d’urgence coupe son alimentation', () => {
    const b = bench({
      KS1: ['xps-ac', { A1: 'a', A2: '0V', Y1: 'p', Y2: 'p', ...OUT, Y43: '+24V', Y44: 'SIG' }], S1: ['au-nc', { 0: '+24V', 1: 'a' }], H1: lamp(), H2: ['h-lamp', { X1: 'SIG', X2: '0V' }],
    });
    expect([b.lit('KS1'), b.lit('H1'), b.lit('H2')]).toEqual([true, true, true]);
    b.tap('S1');
    expect([b.lit('KS1'), b.lit('H1'), b.lit('H2')]).toEqual([false, false, false]);
    expect(note(b, 'KS1')).toBe('Hors tension');
  });
  it('sortie de signalisation 41-42 : fermée quand la sécurité est ouverte', () => {
    const b = bench({
      KS1: ['sec-rel', { ...V, S11: 'a', S12: 'b', S21: 'c', S22: 'd', S33: 'p', S34: 'p', ...OUT, 41: '+24V', 42: 'SIG' }],
      S1: ['sec-door', { 11: 'a', 12: 'b', 21: 'c', 22: 'd' }], H1: lamp(), H2: ['h-lamp', { X1: 'SIG', X2: '0V' }],
    });
    expect([b.lit('H1'), b.lit('H2')]).toEqual([true, false]);
    b.tap('S1');
    expect([b.lit('H1'), b.lit('H2')]).toEqual([false, true]);
  });
  it('une tension trop forte est signalée', () => {
    const b = bench({ KS1: ['xps-uaf', { A1: 'L1', A2: 'N', S11: 'a', S12: 'a', S21: 'b', S22: 'b', Y1: 'p', Y2: 'p' }] });
    expect(b.f.warnings.join()).toMatch(/KS1 est alimenté en 230 V : 28,8 V au maximum/);
  });
});

describe('barrières immatérielles', () => {
  const pair = (ks: string, on: Record<string, string>, tx: Record<string, string> = { '+24V': '+24V', '0V': '0V' }) => bench({
    'B1/e': ['bi-e', tx], B1: ['bi-r', { '+24V': '+24V', '0V': '0V', OSSD1: 'o1', OSSD2: 'o2' }], KS1: [ks, { ...V, S12: 'o1', S22: 'o2', ...OUT, ...on }], H1: lamp(),
  });
  it.each([['xps-afl', { S33: 'p', S39: 'p' }], ['xps-uaf', { Y1: 'p', Y2: 'p', B2: '0V' }], ['sec-rel', { S33: 'p', S34: 'p' }]] as [string, Record<string, string>][])('%s : le faisceau coupé ouvre les sorties', (ks, on) => {
    const b = pair(ks, on);
    expect(b.lit('H1')).toBe(true);
    expect(note(b, 'B1')).toBe('Faisceau libre');
    b.tap('B1');
    expect(b.lit('H1')).toBe(false);
    expect(note(b, 'B1')).toBe('Faisceau coupé');
    // L'émetteur et le récepteur montrent le même faisceau ; on peut toucher l'un ou l'autre.
    expect([b.on('B1'), b.on('B1/e')]).toEqual([1, 1]);
    b.tap('B1/e');
    expect(b.lit('H1')).toBe(true);
    expect(b.f.warnings).toEqual([]);
  });
  it('sans son émetteur alimenté, le récepteur coupe ses sorties', () => {
    const b = pair('xps-uaf', { Y1: 'p', Y2: 'p', B2: '0V' }, { '+24V': '+24V' });
    expect(note(b, 'B1')).toBe('Émetteur éteint');
    expect(b.lit('H1')).toBe(false);
  });
  it('le XPSUAF a besoin de B2, et le XPSAF n’accepte pas les sorties statiques', () => {
    const b = pair('xps-uaf', { Y1: 'p', Y2: 'p' });
    expect(b.lit('H1')).toBe(false);
    expect(check(b.p).map((i) => i.msg).join()).toContain('KS1 : reliez B2 au 0 V de la barrière B1');
    const f = pair('xps-af', { S33: 'p', S39: 'p' });
    expect(f.lit('H1')).toBe(false);
    expect(f.f.warnings.join()).toContain('XPSAFL ou XPSUAF');
    expect(check(f.p).map((i) => i.msg).join()).toContain('pas les sorties statiques');
  });
  const xusl = (rx: Record<string, string>, more: Parameters<typeof bench>[0] = {}, tx: Record<string, string> = {}) => bench({
    'B1/e': ['xusl-e', { '1 +24V': '+24V', '3 0V': '0V', ...tx }], B1: ['xusl-r', { '2 +24V': '+24V', '7 0V': '0V', '1 OSSD1': 'OUT', ...rx }], H1: lamp(), ...more,
  });
  const AUTO = { '4 CONF_A': '+24V', '6 CONF_B': '0V' }, MANUAL = { '4 CONF_A': '0V', '6 CONF_B': '+24V' };
  it('XUSL : réarmement automatique, avec contrôle des contacteurs', () => {
    const b = xusl({ ...AUTO, '5 K1_K2': 'edm' }, { KA1: ['au-nc', { 0: '+24V', 1: 'edm' }] });
    expect(b.lit('H1')).toBe(true);
    b.tap('KA1');
    expect(b.lit('H1')).toBe(true);
    b.tap('B1'); b.tap('B1');
    expect(b.lit('H1')).toBe(false);
    expect(note(b, 'B1')).toBe('K1_K2 sans 24 V');
    b.tap('KA1');
    expect(b.lit('H1')).toBe(true);
  });
  it('XUSL : réarmement manuel à l’appui sur le bouton', () => {
    const b = xusl({ ...MANUAL, '5 K1_K2': 'edm' }, { S2: ['bp-no', { 13: '+24V', 14: 'edm' }] });
    expect(b.lit('H1')).toBe(false);
    expect(note(b, 'B1')).toBe('À réarmer');
    b.hold('S2');
    expect(b.lit('H1')).toBe(true);
    b.free('S2');
    expect(b.lit('H1')).toBe(true);
    b.tap('B1'); b.tap('B1');
    expect(b.lit('H1')).toBe(false);
    push(b, 'S2');
    expect(b.lit('H1')).toBe(true);
  });
  it('XUSL : combinaisons interdites et mode test', () => {
    const bad = xusl({ '4 CONF_A': '+24V', '6 CONF_B': '+24V', '5 K1_K2': '+24V' });
    expect([bad.lit('H1'), note(bad, 'B1')]).toEqual([false, 'Réglage à revoir']);
    expect(bad.f.warnings).toEqual(["B1 : CONF_A et CONF_B au 24 V, combinaison interdite. Mettez l'une au 24 V et l'autre au 0 V."]);
    const test = xusl({ ...AUTO, '5 K1_K2': '+24V' }, {}, { '2 CONF_0': '0V', '4 CONF_1': '0V' });
    expect([test.lit('H1'), note(test, 'B1')]).toEqual([false, 'Émetteur éteint']);
    expect(test.f.warnings.join()).toContain("l'émetteur est en test");
    const long = xusl({ ...AUTO, '5 K1_K2': '+24V' }, {}, { '2 CONF_0': '0V', '4 CONF_1': '+24V' });
    expect(long.lit('H1')).toBe(true);
    expect(long.f.warnings).toEqual([]);
  });
});

describe('repères, contrôle et nomenclature', () => {
  const project = (...folios: [def: string, tag: string][][]): Project => ({
    ...emptyProject('essai'), folios: folios.map((l, i) => { const f = emptyFolio(`F${i + 1}`); f.syms = l.map(([def, tag], j): SymInst => ({ id: `${i}-${j}`, def, tag, x: 200 + 300 * j, y: 200, rot: 0 })); return f; }),
  });
  it('un émetteur et un récepteur posés l’un après l’autre prennent le même repère', () => {
    expect(tagFor(project([['bi-r', 'B4']]), getDef(project([]), 'bi-e'))).toBe('B4');
    expect(tagFor(project([['xusl-e', 'B2']]), getDef(project([]), 'xusl-r'))).toBe('B2');
    // Une paire complète n'attend plus rien.
    expect(tagFor(project([['bi-e', 'B1'], ['bi-r', 'B1']]), getDef(project([]), 'bi-e'))).toBe('B2');
    expect(tagFor(project([['b-opt-no', 'B1']]), getDef(project([]), 'bi-r'))).toBe('B2');
  });
  it('un récepteur sans émetteur est signalé, et la paire ne compte que pour un article', () => {
    expect(check(project([['bi-r', 'B1']])).some((i) => /sans son émetteur/.test(i.msg))).toBe(true);
    const p = project([['bi-e', 'B1'], ['bi-r', 'B1']], [['xusl-e', 'B2']], [['xusl-r', 'B2'], ['xps-uaf', 'KS1']]);
    expect(check(p).some((i) => /émetteur/.test(i.msg))).toBe(false);
    expect(bom(p).map((l) => [l.tags.join(), l.name, l.ref, l.qty])).toEqual([
      ['B1', 'Barrière immatérielle : émetteur et récepteur', '', 1], ['B2', 'XUSL : émetteur et récepteur', '', 1], ['KS1', 'Preventa XPSUAF13AP', 'XPSUAF13AP', 1],
    ]);
    // Renvois entre folios, pas entre deux voisins.
    const refs = crossRefs(p);
    expect(refs.coil.get('0-0')).toBeUndefined();
    expect(refs.coil.get('1-0')).toMatch(/^\(3-/);
    expect(refs.contacts.get('2-0')).toEqual([expect.stringMatching(/^Émetteur : 2-/)]);
  });
  it('les bornes de chaque module sont celles de sa notice', () => {
    const t = (id: string) => LIBRARY.find((d) => d.id === id)!.terms.map((x) => x.n).join(' ');
    expect(t('xps-af')).toBe('A1 S11 S12 S21 S22 A2 S33 S34 S39 13 14 23 24 33 34');
    expect(t('xps-afl')).toBe('A1 S11 S12 S11 S22 A2 S33 S34 S39 13 14 23 24 33 34');
    expect(t('xps-uaf')).toBe('A1 S11 S12 S21 S22 A2 B2 Y1 Y2 Z1 13 14 23 24 33 34');
    expect(t('xps-ac')).toBe('A1 A2 PE Y1 Y2 13 14 23 24 33 34 Y43 Y44');
    expect(t('xusl-e')).toBe('1 +24V 2 CONF_0 4 CONF_1 3 0V 5 FE');
    expect(t('xusl-r')).toBe('2 +24V 4 CONF_A 5 K1_K2 1 OSSD1 3 OSSD2 6 CONF_B 7 0V 8 FE');
  });
});

describe('circuits prêts à poser', () => {
  const run = (...blocks: string[]) => {
    const p = blocks.reduce((q, b) => planBlock(q, b, 0).p, emptyProject('essai')), e = new Engine(p);
    const id = (tag: string, def?: string) => p.folios.flatMap((f) => f.syms).find((s) => s.tag === tag && (!def || s.def === def))!.id;
    return { p, e, id, push: (tag: string) => { e.press(id(tag)); e.release(id(tag)); }, motor: () => e.frame.motors.get(id('M1'))?.dir, tap: (tag: string, def?: string) => { e.press(id(tag, def)); e.release(id(tag, def)); } };
  };
  it('arrêt d’urgence : le moteur ne repart qu’après réarmement', () => {
    const r = run('p-safe', 'c-safe');
    expect(check(r.p)).toEqual([]);
    expect(r.p.folios).toHaveLength(1);
    expect(r.motor()).toBeUndefined();
    r.push('S2');
    expect(r.motor()).toBe(1);
    r.tap('S1');
    expect(r.motor()).toBeUndefined();
    r.tap('S1');
    expect(r.motor()).toBeUndefined();
    r.push('S2');
    expect(r.motor()).toBe(1);
    expect(r.e.frame.warnings).toEqual([]);
  });
  it('barrière immatérielle : une main dans le faisceau arrête le moteur', () => {
    const r = run('p-safe', 'c-light');
    expect(check(r.p)).toEqual([]);
    r.push('S1');
    expect(r.motor()).toBe(1);
    r.tap('B1', 'bi-r');
    expect(r.motor()).toBeUndefined();
    r.tap('B1', 'bi-r');
    expect(r.motor()).toBeUndefined();
    r.push('S1');
    expect(r.motor()).toBe(1);
  });
});
