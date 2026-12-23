import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bench } from './bench';
import { build } from '../src/ino/sketch';
import type { Project } from '../src/model/types';
import { go, init, lad, on, program, rung, sfc, step, tr } from '../src/plc/build';
import { contextOf } from '../src/plc/context';
import { devices } from '../src/plc/io';
import type { CodePart } from '../src/plc/types';
import { hold, openProject, redo, settle, undo, useApp } from '../src/store/app';
import { addPart, openPart, patchCode, starterOf, toCode } from '../src/store/prog';

const now = (): Project => useApp.getState().project!, part = () => now().progs![0].parts[0] as CodePart, text = () => part().text;
const type = (s: string, apart?: boolean) => patchCode(now().progs![0].id, part().id, s, apart);
const PARTS: Parameters<typeof bench>[0] = { A1: ['mcu-uno', { D2: 'bp', D4: 'led', '5V': '+5V', GND: 'GND' }], S1: ['el-tact', { 1: 'bp', 3: 'GND' }], H1: ['el-led', { A: 'led', K: 'GND' }] };
beforeEach(() => { vi.useFakeTimers(); openProject(bench(PARTS, '').p); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('croquis dans le projet', () => {
  it('ce qui est tapé d’affilée s’annule d’un coup', () => {
    type('a'); vi.advanceTimersByTime(3000); type('ab'); vi.advanceTimersByTime(3000); type('abc');
    vi.advanceTimersByTime(20000); type('abcd');
    undo(); expect(text()).toBe('abc'); undo(); expect(text()).toBe(''); redo(); expect(text()).toBe('abc'); redo(); expect(text()).toBe('abcd');
  });
  it('un ajout, un collage : chacun son annulation', () => {
    type('a'); type('ab', true); type('abc'); type('abcd');
    undo(); expect(text()).toBe('ab'); undo(); expect(text()).toBe('a'); undo(); expect(text()).toBe('');
  });
  it('une frappe ne se mêle pas à une autre modification', () => {
    type('a'); useApp.setState({ project: { ...now(), name: 'Autre' } }); type('ab');
    undo(); expect([text(), now().name]).toEqual(['a', 'Autre']);
  });
  it('la frappe en attente est enregistrée avant d’annuler, et une seule fois', () => {
    type('un'); vi.advanceTimersByTime(20000);
    hold(() => type('deux')); undo(); expect(text()).toBe('un'); redo(); expect(text()).toBe('deux');
    const f = vi.fn(); hold(f); settle(); settle(); expect(f).toHaveBeenCalledTimes(1);
  });
  it('un nouveau programme part du câblage, et recommence quand on le demande', () => {
    openProject(bench(PARTS).p); expect(now().progs).toBeUndefined();
    addPart(devices(now()).find((d) => d.tag === 'A1')!, 'code');
    expect(text()).toContain('const int bouton_S1 = 2;'); expect(build(text(), 'uno').errors).toEqual([]);
    expect(starterOf(now(), devices(now())[0])).toBe(text());
  });
  it('Ladder et GRAFCET deviennent un croquis, et reviennent en annulant', () => {
    const p = { ...now(), progs: [program('A1', [sfc('Cycle', init(0), tr('D2'), step(1, [on('D13')]), tr('5s/X1'), go(0)), lad('Voyants', rung('/D13 M0.5 (D4)'))])] };
    openProject(p); openPart(p.progs[0].id, p.progs[0].parts[0].id); toCode(p.progs[0].id);
    expect(now().progs![0].parts).toHaveLength(1); expect(part().k).toBe('code'); expect(build(text(), 'uno')).toMatchObject({ errors: [], notes: [], missing: [] }); expect(useApp.getState().view?.part).toBe(part().id);
    undo(); expect(now().progs![0].parts.map((x) => x.k)).toEqual(['sfc', 'lad']); expect(useApp.getState().view?.part).toBe(now().progs![0].parts[0].id);
    redo(); expect(useApp.getState().view?.part).toBe(part().id);
  });
  it('un programme en défaut ne se convertit pas', () => {
    const p = { ...now(), progs: [program('A1', [lad('Voyants', rung('D2 (D44)'))])] };
    openProject(p); toCode(p.progs[0].id); expect(now().progs![0].parts[0].k).toBe('lad'); expect(useApp.getState().toast?.msg).toMatch(/Corrigez/);
  });
});

describe('contrôle d’un croquis', () => {
  const says = (code: string) => { const { p } = bench(PARTS, code); return contextOf(p, p.progs![0]).issues.map((x) => `${x.level} ${x.id} ${x.msg}`); };
  it('défauts situés à la ligne et à la colonne', () => {
    expect(says('void setup() {}\nvoid loop() {\n  digitalWrit(4, HIGH);\n}')).toEqual([expect.stringMatching(/^error L3:3 Ligne 3 : .*digitalWrite/)]);
    expect(says('')).toEqual(['warn  Le croquis est vide.']); expect(says('void setup() {}\nvoid loop() {}')).toEqual([]);
    expect(says('int a\nint b;\nvoid setup() {}\nvoid loop() {}')[0]).toMatch(/L1:/);
    expect(says('void setup() {}\nvoid loop() {\n  int x = 1;\n  dig\n  x = 2;\n}')[0]).toMatch(/L4:3 Ligne 4 : L’instruction « dig » n’est pas finie/);
  });
  it('une bibliothèque inconnue n’empêche pas d’exporter', () => { expect(says('#include <WiFi.h>\nvoid setup() { WiFi.begin("a"); }\nvoid loop() {}')).toEqual([expect.stringMatching(/^warn L1:\d+ La bibliothèque WiFi\.h n’est pas simulée/)]); });
});

describe('moniteur', () => {
  it('module Bluetooth : sa liaison a son propre terminal', () => {
    const b = bench({ A1: ['mcu-uno', { D10: 'a', D11: 'b', '5V': '+5V', GND: 'GND' }], B1: ['co-bt', { VCC: '+5V', GND: 'GND', TXD: 'a', RXD: 'b' }] }, `#include <SoftwareSerial.h>
SoftwareSerial bt(10, 11);
void setup() { Serial.begin(9600); bt.begin(9600); bt.println("pret"); }
void loop() { if (bt.available()) { String s = bt.readStringUntil('\\n'); Serial.println("telephone : " + s); bt.println(s.length()); } }`);
    b.run(200);
    const [l] = b.code.links;
    expect([l.name, l.baud, l.text.replace(/\r/g, '')]).toEqual(['B1', 9600, 'pret\n']);
    b.code.send('Allumer é\n', l.id); b.run(1200);
    expect(b.said).toBe('telephone : Allumer é\n'); expect(b.code.links[0].text.replace(/\r/g, '')).toBe('pret\n10\n');
  });
  it('un conseil n’est donné qu’une fois par ligne, même si la valeur change', () => {
    const b = bench(PARTS, 'void setup() {}\nvoid loop() {\n  for (int i = 0; i < 9; i++) analogWrite(7, i * 20);\n  delay(20);\n}'); b.run(500);
    expect(b.code.hints.map((h) => h.line)).toEqual([3]);
  });
});
