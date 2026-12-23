import { describe, expect, it } from 'vitest';
import { both, either, go, init, lad, on, put, rst, rung, set, sfc, step, tr } from '../src/plc/build';
import { compile, flat } from '../src/plc/compile';
import { Machine } from '../src/plc/machine';
import type { Part, SfcPart } from '../src/plc/types';

/** Banc d'essai : on règle les entrées, on laisse passer le temps par cycles de 10 ms. */
function run(...parts: Part[]) {
  const code = compile({ parts }), m = new Machine(code);
  let t = 0;
  const b = {
    code, m,
    in(v: Record<string, number>) { for (const [a, x] of Object.entries(v)) m.set(a, x); return b; },
    go(ms = 10) { for (const end = t + ms; t < end;) { t += 10; m.scan(t); } return b; },
    /** Appui bref. */
    tap(a: string) { return b.in({ [a]: 1 }).go(20).in({ [a]: 0 }).go(20); },
    get: (a: string) => m.get(a),
    steps: () => code.locals.filter((l) => /^X\d+$/.test(l.n) && m.get(l.n)).map((l) => Number(l.n.slice(1))),
  };
  return b.go();
}
const msgs = (...parts: Part[]) => compile({ parts }).faults.map((f) => f.msg);

describe('Ladder', () => {
  it('marche-arrêt avec auto-maintien', () => {
    const b = run(lad('Main', rung('I0.1 [ I0.0 | Q0.0 ] /I0.2 (Q0.0)')));
    expect(b.code.faults).toEqual([]);
    b.in({ 'I0.1': 1 }).go();
    expect(b.get('Q0.0')).toBe(0);
    expect(b.tap('I0.0').get('Q0.0')).toBe(1);
    expect(b.in({ 'I0.1': 0 }).go().get('Q0.0')).toBe(0);
    b.in({ 'I0.1': 1 }).tap('I0.0');
    expect(b.tap('I0.2').get('Q0.0')).toBe(0);
  });
  it('branches imbriquées, inversion et bobine inversée', () => {
    const b = run(lad('Main', rung('[ I0.0 [ I0.1 | I0.2 ] | I0.3 ! ] (Q0.0) (/Q0.1)')));
    const f = (a: number, c: number, d: number, e: number) => { b.in({ 'I0.0': a, 'I0.1': c, 'I0.2': d, 'I0.3': e }).go(); return [b.get('Q0.0'), b.get('Q0.1')]; };
    for (let i = 0; i < 16; i++) { const [a, c, d, e] = [i & 1, (i >> 1) & 1, (i >> 2) & 1, (i >> 3) & 1], q = (a && (c || d)) || !e ? 1 : 0; expect(f(a, c, d, e), String(i)).toEqual([q, 1 - q]); }
  });
  it('toutes les branches sont exécutées : bobines en parallèle', () => {
    const b = run(lad('Main', rung('I0.0 [ (Q0.0) | I0.1 (Q0.1) | {TON T1 100ms} (Q0.2) ]')));
    b.in({ 'I0.0': 1 }).go(50);
    expect([b.get('Q0.0'), b.get('Q0.1'), b.get('Q0.2')]).toEqual([1, 0, 0]);
    b.in({ 'I0.1': 1 }).go(100);
    expect([b.get('Q0.0'), b.get('Q0.1'), b.get('Q0.2')]).toEqual([1, 1, 1]);
  });
  it('mise à 1, mise à 0 et fronts', () => {
    const b = run(lad('Main', rung('↑I0.0 (S Q0.0)'), rung('↓I0.1 (R Q0.0)'), rung('↑I0.0 {CALC MW100 + 1 MW100}')));
    b.in({ 'I0.0': 1 }).go(200);
    expect([b.get('Q0.0'), b.get('MW100')]).toEqual([1, 1]);
    b.in({ 'I0.0': 0, 'I0.1': 1 }).go(50);
    expect(b.get('Q0.0')).toBe(1);
    expect(b.in({ 'I0.1': 0 }).go().get('Q0.0')).toBe(0);
    expect(b.tap('I0.0').tap('I0.0').get('MW100')).toBe(3);
  });
  it('temporisations TON, TOF et TP', () => {
    const b = run(lad('Main', rung('I0.0 {TON T1 1s} (Q0.0)'), rung('I0.0 {TOF T2 1s} (Q0.1)'), rung('I0.0 {TP T3 1s} (Q0.2)'))), q = () => [b.get('Q0.0'), b.get('Q0.1'), b.get('Q0.2')].join('');
    expect(q()).toBe('000');
    expect((b.in({ 'I0.0': 1 }).go(), q())).toBe('011');
    expect((b.go(980), q())).toBe('011');
    expect(b.get('T1.ET')).toBe(980);
    expect((b.go(30), q())).toBe('110');
    expect((b.in({ 'I0.0': 0 }).go(), q())).toBe('010');
    expect((b.go(980), q())).toBe('010');
    expect((b.go(30), q())).toBe('000');
    // TP garde sa durée même si l'entrée retombe, et ne se relance pas pendant l'impulsion.
    b.tap('I0.0').go(500);
    expect(b.get('Q0.2')).toBe(1);
    b.tap('I0.0').go(450);
    expect(b.get('Q0.2')).toBe(0);
    // TON repart de zéro à chaque coupure.
    b.in({ 'I0.0': 1 }).go(600).in({ 'I0.0': 0 }).go().in({ 'I0.0': 1 }).go(600);
    expect(b.get('Q0.0')).toBe(0);
  });
  it('compteurs', () => {
    const b = run(lad('Main', rung('I0.0 {CTU C1 3 R=I0.1} (Q0.0)'), rung('I0.0 {CTD C2 2 R=I0.1} (Q0.1)'), rung('{IF C1 >= 2} (Q0.2)')));
    b.tap('I0.1');
    expect([b.get('C1.CV'), b.get('C2.CV'), b.get('Q0.1')]).toEqual([0, 2, 0]);
    b.tap('I0.0').tap('I0.0');
    expect([b.get('Q0.0'), b.get('Q0.1'), b.get('Q0.2'), b.get('C1.CV')]).toEqual([0, 1, 1, 2]);
    b.tap('I0.0');
    expect(b.get('Q0.0')).toBe(1);
    b.tap('I0.1');
    expect([b.get('Q0.0'), b.get('C1.CV'), b.get('C2.CV')]).toEqual([0, 0, 2]);
  });
  it('nombres : transfert, calcul, mise à l’échelle, limites', () => {
    const b = run(lad('Main', rung('{SCALE IW64 0 100 MD200}'), rung('{SCALE IW64 0 100 MW100}'), rung('{CALC IW64 * 2 MW102}'), rung('{CALC IW64 / 1000 MW104}'), rung('{MOVE 2,5 MW106}'), rung('{MOVE 3,5 MW108}'), rung('I0.0 {CALC MW100 / MW110 MW112}'), rung('{CALC IW64 mod 1000 MW114}')));
    expect(b.code.faults).toEqual([]);
    b.in({ IW64: 13824, 'I0.0': 1, MW112: 7 }).go();
    expect([b.get('MD200'), b.get('MW100'), b.get('MW102'), b.get('MW104'), b.get('MW106'), b.get('MW108'), b.get('MW114')]).toEqual([50, 50, 27648, 13, 2, 4, 824]);
    // Un diviseur nul laisse l'ancien résultat.
    expect(b.get('MW112')).toBe(7);
    b.in({ IW64: 27648 }).go();
    expect(b.get('MW102')).toBe(32767);
  });
  it('bits système et cadences', () => {
    const b = run(lad('Main', rung('M1.0 {CALC MW100 + 1 MW100}'), rung('M1.2 (Q0.0)'), rung('M0.5 (Q0.1)')));
    b.go(100);
    expect([b.get('MW100'), b.get('Q0.0'), b.get('Q0.1')]).toEqual([1, 1, 1]);
    b.go(500);
    expect(b.get('Q0.1')).toBe(0);
    b.go(500);
    expect(b.get('Q0.1')).toBe(1);
  });
  it('signale ce qui manque, sans exécuter la ligne', () => {
    expect(msgs(lad('Main', rung('I0.0')))[0]).toMatch(/sans bobine/);
    expect(msgs(lad('Main', rung('I0.0 (I0.1)')))[0]).toMatch(/est une entrée/);
    expect(msgs(lad('Main', rung('I0.0 {TON T1 5}')))[0]).toMatch(/Durée/);
    expect(msgs(lad('Main', rung('I0.0 {TON T1 5s}'), rung('I0.1 {TON T1 5s}')))[0]).toMatch(/déjà utilisée/);
    expect(msgs(lad('Main', rung('T4 (Q0.0)')))[0]).toMatch(/T4 n’existe pas/);
    expect(msgs(lad('Main', rung('X4 (Q0.0)')))[0]).toMatch(/étape X4/);
    expect(msgs(lad('Main', rung('IW64 (Q0.0)')))[0]).toMatch(/pas un bit/);
    const b = run(lad('Main', rung('I0.0 [ (Q0.0) | (I0.1) ]')));
    expect(b.in({ 'I0.0': 1 }).go().get('Q0.0')).toBe(0);
  });
});

describe('GRAFCET', () => {
  const cycle = sfc('G1', init(0), tr('I0.0'), step(1, [on('Q0.0')]), tr('I0.1'), step(2, [on('Q0.1')]), tr('2s/X2'), go(0));
  it('suit la séquence et ses renvois', () => {
    const b = run(cycle);
    expect(b.code.faults).toEqual([]);
    expect(b.steps()).toEqual([0]);
    b.tap('I0.1');
    expect(b.steps()).toEqual([0]);
    b.tap('I0.0');
    expect([b.steps(), b.get('Q0.0')]).toEqual([[1], 1]);
    b.tap('I0.1');
    expect([b.steps(), b.get('Q0.0'), b.get('Q0.1')]).toEqual([[2], 0, 1]);
    b.go(1900);
    expect(b.steps()).toEqual([2]);
    b.go(120);
    expect([b.steps(), b.get('Q0.1')]).toEqual([[0], 0]);
  });
  it('une seule évolution par cycle, même si la réceptivité reste vraie', () => {
    const b = run(sfc('G1', init(0), tr('I0.0'), step(1), tr('I0.0'), step(2), tr('I0.0'), step(3), tr('I0.1'), go(0)));
    b.in({ 'I0.0': 1 }).go();
    expect(b.steps()).toEqual([1]);
    b.go();
    expect(b.steps()).toEqual([2]);
    b.go(50);
    expect(b.steps()).toEqual([3]);
  });
  it('choix de séquence, avec reprise et saut', () => {
    const b = run(sfc('G1', init(0), either([tr('I0.0 . /I0.1'), step(1), tr('I0.2')], [tr('I0.1 . /I0.0'), step(2), tr('I0.2')], [tr('I0.3'), go(5)]), step(4), tr('I0.4'), step(5), tr('I0.5'), go(0)));
    expect(b.code.faults).toEqual([]);
    b.tap('I0.1');
    expect(b.steps()).toEqual([2]);
    b.tap('I0.2');
    expect(b.steps()).toEqual([4]);
    b.tap('I0.4').tap('I0.5').tap('I0.3');
    expect(b.steps()).toEqual([5]);
    // Deux réceptivités vraies ensemble : les deux branches partent (règle 4 du GRAFCET).
    const c = run(sfc('G1', init(0), either([tr('I0.0'), step(1), tr('I0.2'), go(0)], [tr('I0.0'), step(2), tr('I0.2'), go(0)])));
    expect(c.tap('I0.0').steps()).toEqual([1, 2]);
  });
  it('séquences simultanées', () => {
    const b = run(sfc('G1', init(0), tr('I0.0'), both([step(1), tr('I0.1'), step(2)], [step(3), tr('I0.2'), step(4)]), tr('=1'), step(5), tr('I0.3'), go(0)));
    expect(b.code.faults).toEqual([]);
    b.tap('I0.0');
    expect(b.steps()).toEqual([1, 3]);
    b.tap('I0.1');
    expect(b.steps()).toEqual([2, 3]);
    b.tap('I0.2').go(50);
    expect(b.steps()).toEqual([5]);
    expect(b.tap('I0.3').steps()).toEqual([0]);
  });
  it('une étape à la fois activée et désactivée reste active', () => {
    const b = run(sfc('G1', init(0), either([tr('↑I0.0'), go(0)], [tr('I0.1'), step(1), tr('I0.0'), go(0)])));
    expect(b.tap('I0.0').steps()).toEqual([0]);
  });
  it('actions : conditionnelle, retardée, mémorisée, à la désactivation, compteur', () => {
    const b = run(sfc('G1', init(0, [put('C1', '0')]), tr('I0.0'), step(1, [on('Q0.0', 'I0.1'), on('Q0.1', '1s/X1'), on('Q0.2', '/1s/X1'), set('Q0.3'), put('C1', 'C1 + 1'), rst('Q0.4'), set('Q0.5', true)]), tr('I0.2'), either([tr('[C1 < 3]'), go(1)], [tr('[C1 >= 3]'), go(0)]).k === 'or' ? step(2, [rst('Q0.3')]) : step(2), either([tr('[C1 < 3]'), go(1)], [tr('[C1 >= 3]'), go(0)])));
    expect(b.code.faults).toEqual([]);
    b.tap('I0.0');
    expect([b.get('Q0.0'), b.get('Q0.1'), b.get('Q0.2'), b.get('Q0.3'), b.get('Q0.5'), b.get('C1.CV')]).toEqual([0, 0, 1, 1, 0, 1]);
    b.in({ 'I0.1': 1 }).go(1000);
    expect([b.get('Q0.0'), b.get('Q0.1'), b.get('Q0.2')]).toEqual([1, 1, 0]);
    b.in({ 'I0.2': 1 }).go().in({ 'I0.2': 0 });
    expect([b.steps(), b.get('Q0.3'), b.get('Q0.5')]).toEqual([[2], 0, 1]);
    b.go();
    expect([b.steps(), b.get('C1.CV')]).toEqual([[1], 2]);
    b.tap('I0.2').tap('I0.2').go(50);
    expect([b.steps(), b.get('C1.CV')]).toEqual([[0], 0]);
  });
  it('une sortie commandée par plusieurs GRAFCET suit les deux', () => {
    const b = run(sfc('G1', init(0), tr('I0.0'), step(1, [on('Q0.0')]), tr('/I0.0'), go(0)), sfc('G2', init(10), tr('I0.1'), step(11, [on('Q0.0')]), tr('/I0.1'), go(10)));
    b.in({ 'I0.0': 1 }).go(30);
    expect(b.get('Q0.0')).toBe(1);
    b.in({ 'I0.0': 0, 'I0.1': 1 }).go(30);
    expect(b.get('Q0.0')).toBe(1);
    b.in({ 'I0.1': 0 }).go(30);
    expect(b.get('Q0.0')).toBe(0);
  });
  it('forçage : un arrêt d’urgence remet la production à son étape initiale', () => {
    const prod = sfc('Production', init(0), tr('I0.0'), step(1, [on('Q0.0')]), tr('I0.1'), go(0)) as SfcPart;
    const safe = sfc('Sécurité', init(10), tr('/I0.7'), step(11, [{ k: 'force', v: prod.id, x: 'INIT' }]), tr('I0.7'), go(10));
    const b = run(safe, prod);
    expect(b.code.faults).toEqual([]);
    b.in({ 'I0.7': 1 }).go().tap('I0.0');
    expect([b.steps(), b.get('Q0.0')]).toEqual([[10, 1], 1]);
    b.in({ 'I0.7': 0 }).go(20);
    expect([b.steps(), b.get('Q0.0')]).toEqual([[11, 0], 0]);
    b.in({ 'I0.0': 1 }).go(50);
    expect(b.steps()).toEqual([11, 0]);
  });
  it('le Ladder lit les étapes et le GRAFCET ses mémoires', () => {
    const b = run(cycle, lad('Sorties', rung('X1 M0.5 (Q0.7)'), rung('[ X1 | X2 ] (M10.0)')));
    b.tap('I0.0');
    expect([b.get('Q0.7'), b.get('M10.0')]).toEqual([1, 1]);
    expect(b.go(500).get('Q0.7')).toBe(0);
  });
  it('signale les défauts de structure', () => {
    expect(msgs(sfc('G1', step(0), tr('I0.0'), go(0)))[0]).toMatch(/Aucune étape initiale/);
    expect(msgs(sfc('G1', init(0), tr('I0.0'), go(7)))[0]).toMatch(/étape 7, qui n’existe pas/);
    expect(msgs(sfc('G1', init(0), tr('I0.0')))[0]).toMatch(/ne mène nulle part/);
    expect(msgs(sfc('G1', init(0), tr(''), go(0)))[0]).toMatch(/Réceptivité à compléter/);
    expect(msgs(sfc('G1', init(0), tr('S1'), go(0)))[0]).toMatch(/« S1 »/);
    expect(msgs(sfc('G1', init(0), tr('I0.0'), step(0), tr('I0.1'), go(0)))[0]).toMatch(/Deux étapes/);
    expect(flat((sfc('G1', init(0), step(1)) as SfcPart).seq).faults[0].msg).toMatch(/transition avant/);
  });
});
