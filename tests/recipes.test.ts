import { describe, expect, it } from 'vitest';
import { bench } from './bench';
import type { Model } from '../src/ino/board';
import { body, fresh, insert, mask } from '../src/ino/insert';
import { RECIPES } from '../src/ino/recipes';
import { build } from '../src/ino/sketch';
import { buildNetlist } from '../src/model/netlist';
import { devices, type Device } from '../src/plc/io';
import { add, around, starter, use } from '../src/plc/starter';

type Parts = Parameters<typeof bench>[0];
const BOARD: Record<Model, string> = { uno: 'mcu-uno', nano: 'mcu-nano', c3: 'mcu-c3', s3: 'mcu-s3', s3m: 'mcu-s3m' };
const MODELS = Object.keys(BOARD) as Model[];
const clean = (text: string, model: Model) => { const r = build(text, model); return [...r.errors, ...r.notes, ...r.missing]; };
/** Appareil d'une carte seule. */
const alone = (model: Model): Device => devices(bench({ A1: [BOARD[model], {}] }).p)[0];
const empty = (model: Model) => starter('Essai', alone(model), model, { mods: [], lines: [] });
/** Croquis de départ d'un montage, puis son exécution. */
const base = (parts: Parts, model: Model) => { const { p } = bench(parts), d = devices(p).find((x) => x.tag === 'A1')!; return starter('Essai', d, model, around(buildNetlist(p), d)); };
const go = (parts: Parts, model: Model, ms: number, act?: (b: ReturnType<typeof bench>) => void) => {
  const text = base(parts, model), b = bench(parts, text);
  expect(clean(text, model)).toEqual([]);
  b.run(ms); act?.(b);
  expect(b.code.fault).toBeUndefined();
  return { text, b, said: b.said, hints: b.code.hints.map((h) => h.msg) };
};

describe('Morceaux de code', () => {
  it.each(MODELS)('chacun se compile seul, puis tous ensemble, sur %s', (model) => {
    const one = empty(model);
    let all = one;
    expect(clean(one, model)).toEqual([]);
    for (const r of RECIPES) {
      expect(clean(insert(one, r.make(use(one, model, []))).text, model), r.id).toEqual([]);
      all = insert(all, r.make(use(all, model, []))).text;
    }
    expect(clean(all, model)).toEqual([]);
    // Un morceau de plus ne recopie ni une bibliothèque ni une initialisation.
    expect(new Set(all.match(/^#include.*/gm)).size).toBe(all.match(/^#include.*/gm)!.length);
    expect(all.match(/Serial\.begin\(/g)).toHaveLength(1);
  });
  it('aucun ne met un moteur ou un relais en mouvement de lui-même', () => {
    for (const r of RECIPES.filter((q) => q.g === 'Moteurs et sorties' && !['sortie', 'gradation', 'son'].includes(r_(q)))) for (const l of r.make(use('', 'uno', [])).loop ?? []) if (!/\.run\(\)/.test(l)) expect(l, r.id).toMatch(/^\/\//);
  });
});
const r_ = (q: { id: string }) => q.id;

/* Un module raccordé : symbole, bornes de signal, reste du câblage, bornes analogiques. */
const I = ['SDA', 'SCL'], V = { VCC: '+5V', GND: 'GND' }, VIN = { VIN: '+5V', GND: 'GND' };
const WIRED: [name: string, def: string, sig: string[], rest: Record<string, string>, says: RegExp | string, analog?: string[]][] = [
  ['ultrasons', 'sn-sr04', ['TRIG', 'ECHO'], V, /Distance : 39\.99 cm/], ['laser', 'sn-tof', I, VIN, /Distance : 400 mm/], ['DHT', 'sn-dht', ['DATA'], V, /Température : 20\.0 °C {3}Humidité : 50 %/],
  ['BME280', 'sn-bme', I, VIN, /Température : 20\.00 °C\nHumidité : 50\.00 %\nPression : 1013\.00 hPa/], ['BH1750', 'sn-lux', I, V, /Lumière : 300\.00 lx/], ['INA219', 'sn-ina', I, V, /Tension : 0\.00 V\nCourant : 0\.00 mA/],
  ['MPU6050', 'sn-mpu', I, V, /X 0\.00 {3}Y 0\.00 {3}Z 9\.81 m\/s²/], ['MAX6675', 'sn-tc', ['SCK', 'CS', 'SO'], V, /Température : 20\.00 °C/], ['TCS34725', 'sn-color', I, VIN, /R 847 {3}V 176 {3}B 153/], ['horloge', 'sn-rtc', I, V, /\d\d\/\d\d\/20\d\d \d\d:\d\d:\d\d/],
  ['ADS1115', 'sn-ads', I, { VDD: '+5V', GND: 'GND', A0: '+3V3' }, /Voie A0 : 3\.300 V/], ['GPS', 'sn-gps', ['TX', 'RX'], V, /Recherche des satellites/], ['débitmètre', 'sn-flow', ['OUT'], V, /Débit : 0\.00 L\/min/],
  ['joystick', 'el-joy', ['SW'], { '+5V': '+5V', GND: 'GND' }, /X : (508|3079) {3}Y : (508|3079)/, ['VRX', 'VRY']], ['LCD', 'ds-lcd', I, V, 'lcd'], ['OLED', 'ds-oled', I, V, 'dots'], ['TM1637', 'ds-tm', ['CLK', 'DIO'], V, 'digits'], ['ruban', 'el-neo', ['DIN'], { '5V': '+5V', GND: 'GND' }, 'leds'],
  ['clavier', 'el-pad', ['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3', 'C4'], {}, ''], ['encodeur', 'el-enc', ['CLK', 'DT', 'SW'], V, ''], ['LED RVB', 'el-rgb', ['R', 'G', 'B'], { '−': 'GND' }, ''], ['feu', 'el-feu', ['R', 'Y', 'G'], { GND: 'GND' }, ''],
  ['7 segments', 'el-7seg', [...'ABCDEFG'], { COM: 'GND' }, ''], ['relais', 'el-rel4', ['IN1', 'IN2', 'IN3', 'IN4'], V, ''], ['servo', 'ac-servo', ['SIG'], { 'V+': '+5V', GND: 'GND' }, ''], ['infrarouge', 'co-ir', ['OUT'], V, ''], ['Bluetooth', 'co-bt', ['TXD', 'RXD'], V, ''],
  ['RS-485', 'co-485', ['RO', 'DI', 'DE'], V, ''], ['PCA9685', 'el-pca', I, { VCC: '+5V', GND: 'GND', 'V+': '+5V' }, ''],
];
describe('Base du câblage', () => {
  for (const model of ['uno', 'c3'] as const) it.each(WIRED)(`un module, ${model} : %s`, (_, def, sig, rest, says, analog = []) => {
    const pins = model === 'uno' ? ['D3', 'D5', 'D6', 'D9', 'D10', 'D11', 'D2', 'D4'] : ['GPIO3', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO10', 'GPIO20', 'GPIO21'], an = model === 'uno' ? ['A0', 'A1'] : ['GPIO0', 'GPIO1'], bus: Record<string, string> = model === 'uno' ? { SDA: 'sda', SCL: 'scl' } : { GPIO8: 'sda', GPIO9: 'scl' };
    const board: Record<string, string> = sig === I ? { ...bus } : {}, nets: Record<string, string> = { ...rest, ...(sig === I ? { SDA: 'sda', SCL: 'scl' } : {}) };
    if (sig !== I) sig.forEach((t, i) => { board[pins[i]] = nets[t] = `w${t}`; });
    analog.forEach((t, i) => { board[an[i]] = nets[t] = `w${t}`; });
    const r = go({ A1: [BOARD[model], board], B1: [def, nets] }, model, 2600);
    // L'écho d'un HC-SR04 sort du 5 V : trop pour un ESP32.
    if (model === 'c3' && def === 'sn-sr04') expect(r.hints).toEqual([expect.stringContaining('diviseur de tension')]); else expect(r.hints).toEqual([]);
    expect(r.text).toContain('// B1 : ');
    // Les broches du croquis sont celles du schéma.
    if (sig !== I) for (const [i] of sig.entries()) expect(r.text).toMatch(new RegExp(`\\b${pins[i].replace(/\D/g, '')}\\b`));
    if (typeof says !== 'string') expect(r.said).toMatch(says); else if (says) expect(r.b.f.screens.get('B1')?.k).toBe(says);
  });
  it('sonde DS18B20 avec sa résistance de rappel', () => {
    expect(go({ A1: ['mcu-uno', { D2: 'dq' }], B1: ['sn-ds18', { VDD: '+5V', GND: 'GND', DQ: 'dq' }], R1: ['r-1', { 1: 'dq', 2: '+5V' }, { value: '4,7 kΩ' }] }, 'uno', 2500).said).toMatch(/Température : 20\.00 °C/);
  });
  it('carte sans rien autour : la LED de la carte clignote, ou le moniteur série parle', () => {
    expect(empty('uno')).toContain('const int led = 13;'); expect(empty('c3')).toContain('const int led = 8;'); expect(empty('s3')).toContain('Serial.println("Bonjour");');
    const b = bench({ A1: ['mcu-uno', {}] }, empty('uno')), seen = new Set<unknown>();
    for (let i = 0; i < 24; i++) { b.run(50); seen.add(b.pin('A1', 'D13')); }
    expect(seen.size).toBe(2);
  });
  const PARTS: Parts = {
    A1: ['mcu-uno', { D2: 'bp', D3: 'ar', D4: 'led', D5: 'inv', D6: 'rel', D7: 'buz', D9: 'pir', D12: 'sw', A0: 'pot', A1: 'ldr', '5V': '+5V', GND: 'GND' }],
    S1: ['el-tact', { 1: 'bp', 3: 'GND' }, { label: 'Marche' }], S2: ['bp-nc', { 21: 'ar', 22: 'GND' }, { label: 'Arrêt' }], S3: ['sa-2', { 13: 'sw', 14: '+5V' }],
    R1: ['r-1', { 1: 'led', 2: 'x' }, { value: '330 Ω' }], H1: ['el-led', { A: 'x', K: 'GND' }, { label: 'En service' }], R2: ['r-1', { 1: 'y', 2: '+5V' }, { value: '330 Ω' }], H2: ['el-led', { A: 'y', K: 'inv' }],
    K1: ['el-rel1', { VCC: '+5V', GND: 'GND', IN: 'rel' }, { label: 'Pompe' }], P1: ['ac-buz', { '+': 'buz', '−': 'GND' }], B2: ['sn-pir', { VCC: '+5V', GND: 'GND', OUT: 'pir' }],
    RV1: ['r-pot3', { 1: '+5V', 2: 'pot', 3: 'GND' }], R3: ['r-1', { 1: 'ldr', 2: 'GND' }, { value: '10 kΩ' }], B3: ['r-ldr', { 1: 'ldr', 2: '+5V' }],
  };
  it('boutons, capteurs et sorties : chacun sa broche, son sens et sa résistance de rappel', () => {
    const r = go(PARTS, 'uno', 700, (b) => { expect(b.lit('H1')).toBe(false); b.hold('S1'); b.run(200); expect(b.lit('H1')).toBe(true); b.free('S1'); b.run(200); expect(b.lit('H1')).toBe(false); }), has = (s: string) => expect(r.text).toContain(s);
    has('const int bouton_S1 = 2;            // Marche, actif à LOW'); has('const int bouton_S2 = 3;            // Arrêt, actif à HIGH'); has('const int led_H1 = 4;               // En service'); has('const int potentiometre_RV1 = A0;'); has('const int mesure_B3 = A1;');
    has('pinMode(bouton_S1, INPUT_PULLUP);'); has('pinMode(bouton_S2, INPUT_PULLUP);'); has('pinMode(capteur_B2, INPUT);'); has('pinMode(contact_S3, INPUT);   // prévoyez 10 kΩ entre cette broche et GND');
    has('digitalWrite(led_H2, HIGH);   // au repos'); has('digitalWrite(relais_K1, HIGH);   // au repos'); has('// K1, Pompe : module relais');
    expect(r.b.lit('H2')).toBe(false); expect(r.b.on('K1')).toBe(0);
    expect(r.said).toMatch(/^RV1 : 511 {3}B3 : 511 {3}S2 : 0 {3}B2 : 0 {3}S3 : 0$/m);
  });
  it('ajoute ensuite un module sans changer ce qui est écrit', () => {
    const { p } = bench(PARTS), d = devices(p)[0], near = around(buildNetlist(p), d), was = 'const int relais = 6;\nvoid setup() {\n  // ici }\n  Serial.begin(9600);\n}\nvoid loop() { faire(); }\nvoid faire() {}\n', now = add(was, 'uno', near.lines.map((l) => l.a), near.mods.find((m) => m.s.tag === 'K1')!).text;
    expect(clean(now, 'uno')).toEqual([]);
    for (const l of ['const int relais = 6;', '  // ici }', 'void faire() {}', 'const int relais_K1 = 6;']) expect(now.split('\n')).toContain(l);
    expect([...fresh(was, now)].length).toBeGreaterThan(5);
  });
});

describe('Insertion', () => {
  const P = { inc: ['Wire.h', 'DHT.h'], decl: ['int a = 0;'], setup: ['Wire.begin();', 'a = 1;'], loop: ['a++;'], fns: ['int f() { return 1; }'] };
  const to = (s: string, p = P) => insert(s, p).text;
  it('dans un croquis vide, écrit setup() et loop()', () => { expect(to('')).toBe('#include <Wire.h>\n#include <DHT.h>\n\nint a = 0;\n\nvoid setup() {\n  Wire.begin();\n  a = 1;\n}\n\nvoid loop() {\n  a++;\n}\n\nint f() { return 1; }\n'); });
  it('après les bibliothèques, avant setup(), à la fin des fonctions', () => {
    expect(to('// Mon croquis\n#include <DHT.h>\n\nint b;\n\n// Départ\nvoid setup() {\n  b = 2;\n}\n\nvoid loop() {\n  b++;\n}\n')).toBe('// Mon croquis\n#include <DHT.h>\n#include <Wire.h>\n\nint b;\n\nint a = 0;\n\n// Départ\nvoid setup() {\n  b = 2;\n  Wire.begin();\n  a = 1;\n}\n\nvoid loop() {\n  b++;\n\n  a++;\n}\n\nint f() { return 1; }\n');
  });
  it('fonctions sur une ligne, accolades dans un texte ou un commentaire', () => {
    const t = to('void setup() { Serial.println("}"); } void loop() { /* } */ int x = \'}\'; }\n');
    expect(t).toBe('#include <Wire.h>\n#include <DHT.h>\n\nint a = 0;\n\nvoid setup() { Serial.println("}");\n  Wire.begin();\n  a = 1;\n} void loop() { /* } */ int x = \'}\';\n\n  a++;\n}\n\nint f() { return 1; }\n');
    expect(to('int k = 0; void setup() { k = 1; }\nvoid loop() {}')).toContain('int k = 0; \nint a = 0;\n\nvoid setup() { k = 1;\n  Wire.begin();\n  a = 1;\n}\nvoid loop() {\n  a++;\n}');
  });
  it('ne répète pas une bibliothèque ni un Wire.begin()', () => {
    const t = to(to('#include <Wire.h>\nvoid setup() {\n  Wire.begin(4, 5);\n}\nvoid loop() {\n}\n'), { ...P, decl: [], fns: [] });
    expect(t.match(/#include <Wire\.h>/g)).toHaveLength(1); expect(t.match(/#include <DHT\.h>/g)).toHaveLength(1); expect(t.match(/Wire\.begin/g)).toHaveLength(1);
  });
  it('ouvre la liaison série au début de setup(), une seule fois', () => {
    const s = insert('void setup() {\n  int x;\n}\nvoid loop() {}\n', { loop: ['Serial.println(1);'] }, 115200).text;
    expect(s).toContain('void setup() {\n  Serial.begin(115200);\n  int x;'); expect(insert(s, { loop: ['Serial.println(2);'] }).text.match(/Serial\.begin/g)).toHaveLength(1);
  });
  it('montre l’endroit de l’ajout', () => { const r = insert('void setup() {\n}\nvoid loop() {\n  a();\n}\n', P); expect(r.text.slice(r.at).trimStart().startsWith('a++;')).toBe(true); });
  it('repère les fonctions malgré les commentaires', () => {
    const s = '// void setup() {\nvoid setup ( void )\n{\n  if (1) { }\n}', b = body(mask(s), 'setup')!;
    expect(s[b.open]).toBe('{'); expect(b.close).toBe(s.length - 1); expect(body(mask(s), 'loop')).toBeUndefined(); expect(mask(s)).toHaveLength(s.length);
  });
});
