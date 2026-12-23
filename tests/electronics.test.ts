import { describe, expect, it } from 'vitest';
import font from '../src/assets/draw-500.ttf?inline';
import { build } from '../src/ino/sketch';
import type { Project, SymbolDef } from '../src/model/types';
import { devices } from '../src/plc/io';
import { modelOf } from '../src/sim/card';
import { Engine, ohms } from '../src/sim/engine';
import { LIBRARY, LIB_BY_ID, sectionsOf } from '../src/symbols/library';
import { TEMPLATES } from '../src/templates';
import { bench } from './bench';

/** Noms des bornes d'un côté, de haut en bas, tels qu'on les lit sur le schéma. */
const side = (d: SymbolDef, dir: 'W' | 'E') => d.terms.filter((t) => t.dir === dir).sort((a, b) => a.y - b.y).map((t) => t.n).join(' ');

describe('brochages des cartes', () => {
  // Relevés dans les documents d'Arduino et d'Espressif, dans l'ordre physique des broches.
  const boards: [string, string, string][] = [
    ['mcu-uno', 'IOREF RESET 3V3 5V GND GND VIN A0 A1 A2 A3 A4 A5', 'SCL SDA AREF GND D13 D12 D11 D10 D9 D8 D7 D6 D5 D4 D3 D2 D1 D0'],
    ['mcu-nano', 'D13 3V3 AREF A0 A1 A2 A3 A4 A5 A6 A7 5V RST GND VIN', 'D12 D11 D10 D9 D8 D7 D6 D5 D4 D3 D2 GND RST D0 D1'],
    ['mcu-c3', 'GPIO5 GPIO6 GPIO7 GPIO8 GPIO9 GPIO10 GPIO20 GPIO21', '5V GND 3V3 GPIO4 GPIO3 GPIO2 GPIO1 GPIO0'],
    ['mcu-s3', '3V3 3V3 RST GPIO4 GPIO5 GPIO6 GPIO7 GPIO15 GPIO16 GPIO17 GPIO18 GPIO8 GPIO3 GPIO46 GPIO9 GPIO10 GPIO11 GPIO12 GPIO13 GPIO14 5V GND',
      'GND GPIO43 GPIO44 GPIO1 GPIO2 GPIO42 GPIO41 GPIO40 GPIO39 GPIO38 GPIO37 GPIO36 GPIO35 GPIO0 GPIO45 GPIO48 GPIO47 GPIO21 GPIO20 GPIO19 GND GND'],
    ['mcu-s3m', 'GPIO43 GPIO44 GPIO1 GPIO2 GPIO3 GPIO4 GPIO5 GPIO6 GPIO7', '5V GND 3V3 GPIO13 GPIO12 GPIO11 GPIO10 GPIO9 GPIO8'],
  ];
  for (const [id, w, e] of boards) it(LIB_BY_ID[id].name, () => { expect(side(LIB_BY_ID[id], 'W')).toBe(w); expect(side(LIB_BY_ID[id], 'E')).toBe(e); });
  it('sorties PWM repérées par ~ comme sur les cartes', () => {
    for (const [id, pre] of [['mcu-uno', ''], ['mcu-nano', 'D']]) {
      const pwm = LIB_BY_ID[id].prims.flatMap((p) => (p.k === 't' && p.s.startsWith('~') ? [p.s.slice(1)] : [])).sort();
      expect(pwm).toEqual(['3', '5', '6', '9', '10', '11'].map((n) => pre + n).sort());
    }
  });
  it('le nom imprimé à côté de chaque broche est le sien', () => {
    for (const d of LIBRARY) for (const p of d.prims) if (p.k === 't' && p.pin !== undefined) {
      const t = d.terms[p.pin];
      if (d.cat === 'electro') expect(p.y - 3.2, `${d.id} ${p.s}`).toBeCloseTo(t.y, 6); else expect(p.x, `${d.id} ${p.s}`).toBe(t.x);
      if (!d.id.startsWith('mcu-')) continue;
      const seen = p.s.replace('~', ''), num = /\d+$/.exec(t.n)?.[0], serial = { TX: '43', RX: '44' }[seen];
      expect(num && t.n !== '3V3' ? serial ?? /\d+/.exec(seen)?.[0] : seen, `${d.id} ${p.s}`).toBe(num && t.n !== '3V3' ? num : t.n);
    }
  });
});

describe('dessins', () => {
  it('tous les caractères existent dans la police du dessin', () => {
    // Table des caractères (cmap) de la police embarquée.
    const raw = atob(font.split(',')[1]), b = new DataView(Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer), has = new Set<number>();
    const u16 = (i: number) => b.getUint16(i), u32 = (i: number) => b.getUint32(i), add = (from: number, to: number) => { for (let c = from; c <= to; c++) has.add(c); };
    const cmap = u32(Array.from({ length: u16(4) }, (_, i) => 12 + i * 16).find((i) => raw.slice(i, i + 4) === 'cmap')! + 8);
    for (let i = 0; i < u16(cmap + 2); i++) {
      const at = cmap + u32(cmap + 8 + i * 8), n = u16(at + 6) / 2;
      if (u16(at) === 4) for (let k = 0; k < n - 1; k++) add(u16(at + 16 + 2 * n + 2 * k), u16(at + 14 + 2 * k));
      else if (u16(at) === 12) for (let k = 0; k < u32(at + 12); k++) add(u32(at + 16 + 12 * k), u32(at + 20 + 12 * k));
    }
    expect(has.size).toBeGreaterThan(400);
    for (const d of LIBRARY) {
      const all = [...d.prims, ...(d.thumb ?? [])].flatMap((p) => (p.k === 't' ? [p.s] : [])).concat(d.terms.map((t) => t.n), d.tag ?? '', d.prefix, (d.marks ?? []).map((m) => m.pre));
      for (const s of all) for (const c of s) expect(has.has(c.codePointAt(0)!), `${d.id} : « ${c} » de « ${s} »`).toBe(true);
    }
  });
  it('chaque rubrique est remplie, et les symboles partagés existent', () => {
    for (const c of ['electro', 'fluid']) for (const s of sectionsOf(c)) {
      expect(s.defs.length, s.name).toBeGreaterThan(0);
      expect(s.defs.every(Boolean), s.name).toBe(true);
      expect(new Set(s.defs.map((d) => d.id)).size).toBe(s.defs.length);
    }
    const names = sectionsOf('electro').flatMap((s) => s.defs.map((d) => d.id));
    for (const id of ['bp-no', 'sa-2', 'sa-3', 'r-pot3', 'u-var']) expect(names).toContain(id);
    // Ce qui, au schéma électrique, correspond à un distributeur, un vérin ou une pompe est à portée de main.
    const last = sectionsOf('fluid').at(-1)!;
    expect(last.name).toMatch(/^Au schéma électrique/);
    expect(last.defs.every((d) => d.cat !== 'fluid')).toBe(true);
  });
});

describe('valeurs de résistance', () => {
  it('lit les écritures courantes et ignore le reste', () => {
    const ok: [string, number][] = [['220', 220], ['220 Ω', 220], ['220 ohms', 220], ['4,7 kΩ', 4700], ['4.7k', 4700], ['4k7', 4700], ['10K', 10000], ['1M', 1e6], ['2R2', 2.2], ['330 Ω 1/4 W', 330], ['10 kΩ, 1 %', 10000], ['10 k ajustable', 10000], ['220 1/4 W', 220]];
    for (const [s, v] of ok) expect(ohms(s), s).toBeCloseTo(v, 6);
    for (const s of ['', undefined, '100 W', '24 V', 'rouge', '10 A courbe C', '1/4 W', '100 kW', '5 %', '0']) expect(ohms(s), String(s)).toBeUndefined();
  });
});

describe('carte Arduino ou ESP32', () => {
  const led = (v: string, board = 'mcu-uno', pin = 'D13') => bench({ A1: [board, { [pin]: 'a', GND: 'm' }], R1: ['r-1', { 1: 'a', 2: 'b' }, { value: v }], V1: ['el-led', { A: 'b', K: 'm' }] });
  it('allume une LED avec sa résistance, puis l’éteint', () => {
    for (const [board, pin] of [['mcu-uno', 'D13'], ['mcu-nano', 'D2'], ['mcu-c3', 'GPIO8'], ['mcu-s3', 'GPIO4'], ['mcu-s3m', 'GPIO5']]) {
      const b = led('220 Ω', board, pin);
      expect(b.lit('V1'), board).toBe(false);
      b.tap('A1', pin);
      expect(b.lit('V1'), board).toBe(true);
      expect(b.pin('A1', pin)).toBe('1');
      expect(b.f.warnings, board).toEqual([]);
      b.tap('A1', pin);
      expect(b.lit('V1'), board).toBe(false);
      expect(b.pin('A1', pin)).toBe('0');
    }
  });
  it('signale une LED sans résistance', () => {
    const b = bench({ A1: ['mcu-uno', { D13: 'a', GND: 'm' }], V1: ['el-led', { A: 'a', K: 'm' }] });
    b.tap('A1', 'D13');
    expect(b.f.warnings.join()).toMatch(/V1 : \d+ mA, c'est trop pour une LED/);
  });
  it('une LED à l’envers reste éteinte', () => {
    const b = bench({ A1: ['mcu-uno', { D13: 'a', GND: 'm' }], R1: ['r-1', { 1: 'a', 2: 'b' }, { value: '220' }], V1: ['el-led', { A: 'm', K: 'b' }] });
    b.tap('A1', 'D13');
    expect(b.lit('V1')).toBe(false);
  });
  it('lit un bouton relié au GND grâce au rappel interne', () => {
    const b = bench({ A1: ['mcu-uno', { D2: 'a', GND: 'm' }], S1: ['el-tact', { 1: 'a', 3: 'm' }] });
    expect(b.pin('A1', 'D2')).toBe('1');
    b.hold('S1');
    expect(b.pin('A1', 'D2')).toBe('0');
    b.free('S1');
    expect(b.pin('A1', 'D2')).toBe('1');
  });
  it('lit un bouton relié au 5 V avec sa résistance de rappel', () => {
    const b = bench({ A1: ['mcu-uno', { D2: 'a', '5V': 'v', GND: 'm' }], S1: ['bp-no', { 0: 'v', 1: 'a' }], R1: ['r-1', { 1: 'a', 2: 'm' }, { value: '10k' }] });
    expect(b.pin('A1', 'D2')).toBe('0');
    b.hold('S1');
    expect(b.pin('A1', 'D2')).toBe('1');
    expect(b.f.warnings).toEqual([]);
  });
  it('lit un potentiomètre cran par cran', () => {
    const b = bench({ A1: ['mcu-uno', { A0: 'c', '5V': 'v', GND: 'm' }], RP1: ['r-pot3', { 1: 'v', 2: 'c', 3: 'm' }, { value: '10 kΩ' }] });
    const read: (string | undefined)[] = [b.pin('A1', 'A0')];
    for (let i = 0; i < 4; i++) { b.tap('RP1'); read.push(b.pin('A1', 'A0')); }
    expect(read).toEqual(['2,5 V', '3,8 V', '1', '0', '1,3 V']);
    expect(b.f.readings.get('RP1')).toBe('25 %');
  });
  it('les commutateurs 2 et 3 positions donnent le bon niveau', () => {
    const b = bench({ A1: ['mcu-c3', { GPIO0: 'a', GPIO1: 'b', GND: 'm' }], S1: ['el-3pos', { 1: 'a', 2: 'm', 3: 'b' }], S2: ['el-slide', {}] });
    const seen = [0, 1, 2].map(() => { const r = [b.pin('A1', 'GPIO0'), b.pin('A1', 'GPIO1')].join(); b.tap('S1'); return r; });
    expect(seen).toEqual(['1,1', '0,1', '1,0']);
    const c = bench({ A1: ['mcu-c3', { GPIO0: 'a', GPIO1: 'b', GND: 'm' }], S1: ['sa-3', { 13: 'a', 14: 'm', 23: 'b', 24: 'm' }] });
    c.tap('S1');
    expect([c.pin('A1', 'GPIO0'), c.pin('A1', 'GPIO1')]).toEqual(['0', '1']);
    const d = bench({ A1: ['mcu-c3', { GPIO0: 'a', '3V3': 'v', GND: 'm' }], S1: ['el-slide', { 1: 'm', 2: 'a', 3: 'v' }] });
    expect(d.pin('A1', 'GPIO0')).toBe('0');
    d.tap('S1');
    expect(d.pin('A1', 'GPIO0')).toBe('1');
  });
  it('signale 5 V sur une broche d’ESP32, pas sur une Uno', () => {
    for (const [board, pin, bad] of [['mcu-c3', 'GPIO4', true], ['mcu-s3', 'GPIO4', true], ['mcu-uno', 'D4', false]] as const) {
      const b = bench({ A1: [board, { [pin]: '+5V', GND: 'GND' }] });
      expect(b.f.warnings.some((w) => /5 V sur la broche .*3,6 V au maximum/.test(w)), board).toBe(bad);
    }
  });
  it('signale un moteur branché directement sur une broche', () => {
    const b = bench({ A1: ['mcu-uno', { D9: 'a', GND: 'm' }], M1: ['ac-dc', { '+': 'a', '−': 'm' }] });
    b.tap('A1', 'D9');
    expect(b.f.warnings.join()).toMatch(/sur la broche D9, 40 mA au maximum\. Passez par un transistor ou un relais/);
  });
  it('alimentation : USB à défaut, sinon celle qui est raccordée', () => {
    const usb = bench({ A1: ['mcu-uno', { '5V': 'v', GND: 'm' }], P1: ['p-volt', { 1: 'v', 2: 'm' }] });
    expect(usb.f.readings.get('P1')).toBe('5.0 V');
    const vin = bench({ A1: ['mcu-uno', { VIN: 'b', GND: 'm', '5V': 'v' }], S1: ['sa-2', { 0: '+12V', 1: 'b' }], P1: ['p-volt', { 1: 'v', 2: 'm' }], X1: ['x-sec', { 0: 'm', 1: 'GND' }] });
    expect(vin.f.readings.get('P1')).toBe('0.0 V');
    vin.tap('S1');
    expect(vin.f.readings.get('P1')).toBe('5.0 V');
    const three = bench({ A1: ['mcu-s3', { '3V3': 'v', GND: 'm' }], P1: ['p-volt', { 1: 'v', 2: 'm' }] });
    expect(three.f.readings.get('P1')).toBe('3.3 V');
    const off = bench({ A1: ['mcu-c3', { '3V3': 'v', GND: 'm' }, { params: { usb: false } }], P1: ['p-volt', { 1: 'v', 2: 'm' }] });
    expect(off.f.readings.get('P1')).toBe('0.0 V');
  });
  it('signale une tension d’alimentation trop haute', () => {
    expect(bench({ A1: ['mcu-uno', { VIN: '+24V', GND: 'GND' }] }).f.warnings.join()).toMatch(/A1 : 24 V sur la borne VIN, 20 V au maximum/);
    expect(bench({ A1: ['mcu-c3', { '5V': '+12V', GND: 'GND' }] }).f.warnings.join()).toMatch(/A1 : 12 V sur la borne 5V, 5,5 V au maximum/);
    expect(bench({ A1: ['mcu-s3m', { '3V3': '+5V', GND: 'GND' }] }).f.warnings.join()).toMatch(/A1 : 5 V sur la borne 3V3, 3,6 V au maximum/);
  });
  it('5V relié au GND : court-circuit', () => {
    expect(bench({ A1: ['mcu-uno', { '5V': 'x', GND: 'x' }] }).f.short?.msg).toBe('Court-circuit entre 5V et GND de A1');
  });
});

describe('capteurs', () => {
  const read = (def: string, v: string, out: string, board: [string, string, string] = ['mcu-uno', 'D2', '5V']) =>
    bench({ A1: [board[0], { [board[1]]: 's', [board[2]]: 'v', GND: 'm' }], B1: [def, { [v]: 'v', GND: 'm', [out]: 's' }] });
  it('tout ou rien : niveau au repos puis en détection', () => {
    for (const [def, v, out, rest, act] of [['sn-pir', 'VCC', 'OUT', '0', '1'], ['sn-ir', 'VCC', 'OUT', '1', '0'], ['sn-hall', 'VCC', 'OUT', '1', '0'], ['sn-vib', 'VCC', 'DO', '0', '1'], ['sn-tilt', 'VCC', 'OUT', '0', '1'], ['sn-flow', 'VCC', 'OUT', '0', '1']]) {
      const b = read(def, v, out);
      expect(b.f.warnings, def).toEqual([]);
      expect(b.pin('A1', 'D2'), def).toBe(rest);
      b.tap('B1');
      expect(b.pin('A1', 'D2'), def).toBe(act);
    }
  });
  it('analogiques : la tension suit le réglage, la sortie à seuil bascule', () => {
    for (const def of ['sn-ldr', 'sn-gas', 'sn-fire', 'sn-rain', 'sn-line']) {
      const b = bench({ A1: ['mcu-uno', { A0: 's', D2: 'd', '5V': 'v', GND: 'm' }], B1: [def, { VCC: 'v', GND: 'm', AO: 's', DO: 'd' }] });
      for (let i = 0; i < 4 && b.f.readings.get('B1') !== '100 %'; i++) b.tap('B1');
      expect([b.pin('A1', 'A0'), b.pin('A1', 'D2')], def).toEqual(['1', '0']);
      b.tap('B1');
      expect([b.pin('A1', 'A0'), b.pin('A1', 'D2')], def).toEqual(['0', '1']);
      expect(b.f.warnings, def).toEqual([]);
    }
  });
  it('codeur incrémental : la voie B suit la voie A, dans l’ordre d’un tour', () => {
    const b = bench({ A1: ['mcu-uno', { D2: 'a', D3: 'b', '5V': 'v', GND: 'm' }], B1: ['sn-coder', { 'V+': 'v', '0V': 'm', A: 'a', B: 'b' }] });
    const at = () => `${b.pin('A1', 'D2')}${b.pin('A1', 'D3')}`, turn = [at()];
    for (let i = 0; i < 4; i++) { b.tap('B1'); turn.push(at()); }
    expect(turn).toEqual(['00', '10', '11', '01', '00']);
    expect(b.f.warnings).toEqual([]);
    // Alimenté en 24 V, il se branche sur un automate, pas sur une carte.
    expect(bench({ B1: ['sn-coder', { 'V+': '+24V', '0V': '0V' }] }).f.warnings).toEqual([]);
    const bad = bench({ A1: ['mcu-uno', { D2: 'a', '5V': '+5V', GND: 'GND' }], B1: ['sn-coder', { 'V+': '+24V', '0V': 'GND', A: 'a' }] });
    b.tap('B1'); bad.tap('B1');
    expect(bad.f.warnings.join()).toMatch(/D2.*24 V|24 V.*D2/);
  });
  it('fourche optique : la sortie bascule quand un objet coupe le faisceau', () => {
    const b = read('sn-fork', 'VCC', 'DO');
    const rest = b.pin('A1', 'D2'); b.tap('B1');
    expect([rest, b.pin('A1', 'D2')]).toEqual(['0', '1']);
    expect(b.f.warnings).toEqual([]);
  });
  it('modules à bus : bonne tension acceptée, mauvaise signalée', () => {
    const cases: [string, string, string, string | null][] = [
      ['sn-sr04', 'VCC', '+5V', null], ['sn-sr04', 'VCC', '+3V3', 'ne reçoit que 3,3 V : il lui faut 4,5 V'], ['co-nrf', 'VCC', '+3V3', null], ['co-nrf', 'VCC', '+5V', 'est alimenté en 5 V : 3,6 V au maximum'],
      ['co-rfid', '3V3', '+5V', 'est alimenté en 5 V : 3,6 V au maximum'], ['sn-dht', 'VCC', '+3V3', null], ['ds-oled', 'VCC', '+3V3', null], ['ds-lcd', 'VCC', '+12V', 'est alimenté en 12 V : 5,5 V au maximum'], ['co-mp3', 'VCC', '+5V', null],
      ['sn-color', 'VIN', '+3V3', null], ['sn-color', 'VIN', '+5V', null], ['sn-gps', 'VCC', '+5V', null], ['sn-gps', 'VCC', '+12V', 'est alimenté en 12 V : 5,5 V au maximum'], ['sn-fork', 'VCC', '+12V', 'est alimenté en 12 V : 5,5 V au maximum'],
    ];
    for (const [def, v, net, msg] of cases) {
      const w = bench({ U1: [def, { [v]: net, GND: 'GND' }] }).f.warnings;
      if (msg) expect(w.join(), def).toContain(msg); else expect(w, def).toEqual([]);
    }
    expect(bench({ U1: ['sn-dht', { VCC: 'GND', GND: '+5V' }] }).f.warnings.join()).toContain('alimentation inversée');
  });
  it('un DHT22 et un écran I2C sur une carte ne perturbent rien', () => {
    const b = bench({ A1: ['mcu-uno', { '5V': 'v', GND: 'm', A4: 'sda', A5: 'scl', D2: 'd' }], B1: ['sn-dht', { VCC: 'v', GND: 'm', DATA: 'd' }], P1: ['ds-lcd', { VCC: 'v', GND: 'm', SDA: 'sda', SCL: 'scl' }] });
    expect(b.f.warnings).toEqual([]);
    expect(b.lit('P1') && b.lit('B1')).toBe(true);
  });
  it('photorésistance et thermistance en pont diviseur', () => {
    for (const def of ['r-ldr', 'r-ntc']) {
      const b = bench({ A1: ['mcu-uno', { A0: 's', '5V': 'v', GND: 'm' }], R1: [def, { 1: 'v', 2: 's' }], R2: ['r-1', { 1: 's', 2: 'm' }, { value: '10 kΩ' }] });
      const u = () => { const s = b.pin('A1', 'A0')!; return s === '1' ? 5 : s === '0' ? 0 : Number(s.replace(' V', '').replace(',', '.')); };
      const seen: number[] = [u()];
      for (let i = 0; i < 4; i++) { b.tap('R1'); seen.push(u()); }
      const sorted = [...seen].sort((x, y) => x - y);
      expect(sorted[4] - sorted[0], def).toBeGreaterThan(3);
    }
  });
});

describe('préactionneurs', () => {
  it('module 8 relais : chaque entrée ne commande que son relais', () => {
    const inputs = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`IN${i + 1}`, `i${i + 1}`])), pins = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`D${i + 2}`, `i${i + 1}`]));
    const b = bench({ A1: ['mcu-uno', { ...pins, '5V': 'v', GND: 'm' }], K1: ['el-rel8', { VCC: 'v', GND: 'm', ...inputs, COM8: 'L1', NO8: 'a', NC1: 'b', COM1: 'L1' }], E1: ['h-lamp', { 0: 'a', 1: 'N' }], E2: ['h-lamp', { 0: 'b', 1: 'N' }] });
    expect([b.on('K1'), b.lit('E1'), b.lit('E2')]).toEqual([0, false, true]);
    for (let i = 0; i < 8; i++) {
      b.tap('A1', `D${i + 2}`); b.tap('A1', `D${i + 2}`);
      expect(b.on('K1'), `IN${i + 1}`).toBe(2 ** (i + 1) - 1);
    }
    expect([b.lit('E1'), b.lit('E2')]).toEqual([true, false]);
    expect(b.f.warnings).toEqual([]);
  });
  it('module relais : niveau bas par défaut, haut si on le règle, et ne coupe que sa voie', () => {
    const rel = (trig?: 'L' | 'H') => bench({
      A1: ['mcu-uno', { D7: 'i1', D8: 'i2', '5V': 'v', GND: 'm' }], K1: ['el-rel2', { VCC: 'v', GND: 'm', IN1: 'i1', IN2: 'i2', COM1: 'L1', NO1: 'a', NC1: 'b' }, trig ? { params: { trig } } : {}],
      E1: ['h-lamp', { 0: 'a', 1: 'N' }], E2: ['h-lamp', { 0: 'b', 1: 'N' }],
    });
    const lamps = (b: ReturnType<typeof rel>) => [b.lit('E1'), b.lit('E2')];
    const low = rel();
    expect(lamps(low)).toEqual([false, true]);
    low.tap('A1', 'D7');
    expect(lamps(low)).toEqual([false, true]);
    low.tap('A1', 'D7');
    expect(lamps(low)).toEqual([true, false]);
    expect(low.on('K1')).toBe(1);
    low.tap('A1', 'D8'); low.tap('A1', 'D8');
    expect(low.on('K1')).toBe(3);
    const high = rel('H');
    expect(lamps(high)).toEqual([false, true]);
    high.tap('A1', 'D7');
    expect(lamps(high)).toEqual([true, false]);
    high.tap('A1', 'D7');
    expect(lamps(high)).toEqual([false, true]);
    expect(high.f.warnings).toEqual([]);
  });
  it('module relais sans alimentation : rien ne colle', () => {
    const b = bench({ A1: ['mcu-uno', { D7: 'i', GND: 'm' }], K1: ['el-rel1', { GND: 'm', IN: 'i', COM: 'L1', NO: 'a' }], E1: ['h-lamp', { 0: 'a', 1: 'N' }] });
    b.tap('A1', 'D7'); b.tap('A1', 'D7');
    expect(b.lit('E1')).toBe(false);
  });
  it('relais statiques', () => {
    const b = bench({ A1: ['mcu-uno', { D7: 'i', '5V': 'v', GND: 'm' }], K1: ['el-ssr', { 'DC+': 'v', 'DC−': 'm', CH1: 'i', L: 'L1', T: 'a' }, { params: { trig: 'H' } }], E1: ['h-lamp', { 0: 'a', 1: 'N' }] });
    expect(b.lit('E1')).toBe(false);
    b.tap('A1', 'D7');
    expect(b.lit('E1')).toBe(true);
    // Relais statique industriel, commandé directement en 3,3 V.
    const c = bench({ A1: ['mcu-c3', { GPIO4: 'i', GND: 'm' }], KS1: ['k-ssr', { '1/L1': 'L1', '2/T1': 'a', 'A1+': 'i', 'A2−': 'm' }], E1: ['h-lamp', { 0: 'a', 1: 'N' }] });
    c.tap('A1', 'GPIO4');
    expect(c.lit('E1')).toBe(true);
  });
  it('relais 5 V par transistor, avec diode de roue libre', () => {
    const b = bench({
      A1: ['mcu-uno', { D7: 'i', '5V': 'v', GND: 'm' }], R1: ['r-1', { 1: 'i', 2: 'b' }, { value: '1k' }], V1: ['q-npn', { B: 'b', C: 'c', E: 'm' }], KA1: ['el-k5', { A1: 'v', A2: 'c', COM: 'L1', NO: 'a' }],
      V2: ['d-1', { A: 'c', K: 'v' }], E1: ['h-lamp', { 0: 'a', 1: 'N' }],
    });
    expect(b.lit('E1')).toBe(false);
    b.tap('A1', 'D7');
    expect(b.lit('E1')).toBe(true);
    expect(b.f.warnings).toEqual([]);
    b.tap('A1', 'D7');
    expect(b.lit('E1')).toBe(false);
  });
  it('transistors et optocoupleurs commandés à 1 ou à 0', () => {
    const load = { M1: ['ac-dc', { '+': 'p', '−': 'n' }] as [string, Record<string, string>] };
    const low = (def: string, nets: Record<string, string>, extra: Record<string, [string, Record<string, string>, object?]> = {}) => bench({ A1: ['mcu-uno', { D3: 'i', GND: 'GND' }], V1: [def, nets], ...load, ...extra, X9: ['x-sec', { 0: '+12V', 1: 'p' }] });
    for (const b of [low('q-nmos', { G: 'i', D: 'n', S: 'GND' }), low('el-mos', { SIG: 'i', GND: 'GND', VIN: '+12V', 'V+': 'p', 'V−': 'n' }), low('q-npn', { B: 'b', C: 'n', E: 'GND' }, { R1: ['r-1', { 1: 'i', 2: 'b' }, { value: '1k' }] })]) {
      expect(b.dir('M1')).toBeUndefined();
      b.tap('A1', 'D3');
      expect(b.dir('M1')).toBe(1);
      b.tap('A1', 'D3');
      expect(b.dir('M1')).toBeUndefined();
      expect(b.f.short).toBeNull();
    }
    // Canal P et PNP : conduisent quand la commande est à 0.
    for (const [def, nets, r] of [['q-pmos', { G: 'i', S: 'v', D: 'p' }, false], ['q-pnp', { B: 'b', E: 'v', C: 'p' }, true]] as const) {
      const b = bench({ A1: ['mcu-uno', { D3: 'i', '5V': 'v', GND: 'm' }], V1: [def, nets], M1: ['ac-dc', { '+': 'p', '−': 'm' }], ...(r ? { R1: ['r-1', { 1: 'i', 2: 'b' }, { value: '470' }] as [string, Record<string, string>, object] } : {}) });
      b.tap('A1', 'D3');
      expect(b.dir('M1'), def).toBeUndefined();
      b.tap('A1', 'D3');
      expect(b.dir('M1'), def).toBe(1);
    }
    const opto = bench({ A1: ['mcu-c3', { GPIO4: 'i', GND: 'm' }], R1: ['r-1', { 1: 'i', 2: 'a' }, { value: '220' }], U1: ['u-opto', { A: 'a', K: 'm', C: '+24V', E: 'e' }], H1: ['h-lamp', { 0: 'e', 1: '0V' }] });
    opto.tap('A1', 'GPIO4');
    expect(opto.lit('H1')).toBe(true);
    const tri = bench({ A1: ['mcu-uno', { D4: 'i', GND: 'm' }], R1: ['r-1', { 1: 'i', 2: 'a' }, { value: '330' }], U1: ['u-opt-t', { A: 'a', K: 'm', T2: 'L1', T1: 't' }], E1: ['h-lamp', { 0: 't', 1: 'N' }] });
    expect(tri.lit('E1')).toBe(false);
    tri.tap('A1', 'D4');
    expect(tri.lit('E1')).toBe(true);
  });
  it('gradateur secteur : obéit aux impulsions de la carte', () => {
    const b = bench({ A1: ['mcu-uno', { D3: 'p', D2: 'z', '5V': 'v', GND: 'm' }], U1: ['el-dim', { VCC: 'v', GND: 'm', 'Z-C': 'z', PSM: 'p', 'AC-L': 'L1', 'AC-N': 'N', L: 'a', N: 'b' }], E1: ['h-lamp', { 0: 'a', 1: 'b' }] });
    expect(b.lit('E1')).toBe(false);
    b.tap('A1', 'D3');
    expect(b.pin('A1', 'D3')).toBe('~');
    expect(b.lit('E1')).toBe(true);
    b.tap('A1', 'D3');
    expect(b.lit('E1')).toBe(false);
    expect(b.f.warnings).toEqual([]);
  });
  it('variateur DC à potentiomètre : arrêt au minimum', () => {
    const b = bench({ U1: ['el-pwm', { 'V+': '+12V', 'V−': 'GND', 'M+': 'a', 'M−': 'b' }], M1: ['ac-dc', { '+': 'a', '−': 'b' }] });
    expect(b.dir('M1')).toBe(1);
    b.tap('U1'); b.tap('U1'); b.tap('U1');
    expect(b.f.readings.get('U1')).toBe('0 %');
    expect(b.dir('M1')).toBeUndefined();
  });
  it('convertisseur 0-10 V relié à un variateur de fréquence', () => {
    const b = bench({ A1: ['mcu-uno', { D9: 'p', GND: 'm' }], U1: ['el-010', { PWM: 'p', GND: 'm', VCC: '+24V', 'GND#1': '0V', VOUT: 'c', 'GND#2': 'k' }], P1: ['p-volt', { 1: 'c', 2: 'k' }] });
    expect(b.f.readings.get('P1')).toBe('0.0 V');
    b.tap('A1', 'D9');
    expect(b.f.readings.get('P1')).toBe('5.0 V');
    expect(b.f.warnings).toEqual([]);
  });
});

describe('drivers de moteur', () => {
  it('L298N : deux sens, freinage et arrêt', () => {
    const b = bench({ A1: ['mcu-uno', { D8: 'a', D9: 'b', GND: 'GND' }], U1: ['el-l298', { IN1: 'a', IN2: 'b', '12V': '+12V', GND: 'GND', OUT1: 'x', OUT2: 'y' }], M1: ['ac-dc', { '+': 'x', '−': 'y' }] });
    expect(b.dir('M1')).toBeUndefined();
    b.tap('A1', 'D8');
    expect(b.dir('M1')).toBe(1);
    b.tap('A1', 'D9');
    expect(b.dir('M1')).toBeUndefined();
    b.tap('A1', 'D8');
    expect(b.dir('M1')).toBe(-1);
    expect(b.f.short).toBeNull();
    expect(b.f.warnings).toEqual([]);
  });
  it('TB6612FNG et BTS7960', () => {
    const tb = bench({
      A1: ['mcu-c3', { GPIO0: 'a', GPIO1: 'b', '3V3': 'v', GND: 'GND' }], U1: ['el-tb66', { PWMA: 'v', AIN1: 'a', AIN2: 'b', STBY: 'v', VCC: 'v', VM: '+12V', GND: 'GND', AO1: 'x', AO2: 'y' }], M1: ['ac-dc', { '+': 'x', '−': 'y' }],
    });
    tb.tap('A1', 'GPIO0');
    expect(tb.dir('M1')).toBe(1);
    tb.tap('A1', 'GPIO0'); tb.tap('A1', 'GPIO1');
    expect(tb.dir('M1')).toBe(-1);
    const bts = bench({
      A1: ['mcu-uno', { D5: 'a', D6: 'b', '5V': 'v', GND: 'GND' }], U1: ['el-bts', { RPWM: 'a', LPWM: 'b', R_EN: 'v', L_EN: 'v', VCC: 'v', GND: 'GND', 'B+': '+12V', 'B−': 'GND', 'M+': 'x', 'M−': 'y' }], M1: ['ac-dc', { '+': 'x', '−': 'y' }],
    });
    bts.tap('A1', 'D5');
    expect(bts.dir('M1')).toBe(1);
    bts.tap('A1', 'D5'); bts.tap('A1', 'D6');
    expect(bts.dir('M1')).toBe(-1);
    for (const x of [tb, bts]) { expect(x.f.warnings).toEqual([]); expect(x.f.short).toBeNull(); }
  });
  it('pas à pas : maintien, rotation dans les deux sens', () => {
    const nets = { A: 'a1', a: 'a2', B: 'b1', b: 'b2' };
    const M1: [string, Record<string, string>] = ['ac-step', { 'A+': nets.A, 'A−': nets.a, 'B+': nets.B, 'B−': nets.b }];
    const board = (v: string): [string, Record<string, string>] => ['mcu-uno', { D2: 'step', D3: 'dir', [v]: 'v', GND: 'GND' }];
    const boards = {
      a4988: bench({ A1: board('5V'), U1: ['el-a4988', { RST: 'j', SLP: 'j', STEP: 'step', DIR: 'dir', VMOT: '+12V', GND: 'GND', VDD: 'v', 'GND#1': 'GND', '1A': nets.A, '1B': nets.a, '2A': nets.B, '2B': nets.b }], M1 }),
      drv: bench({ A1: board('5V'), U1: ['el-drv88', { RST: 'v', SLP: 'v', STEP: 'step', DIR: 'dir', VMOT: '+12V', GND: 'GND', 'GND#1': 'GND', A1: nets.A, A2: nets.a, B1: nets.B, B2: nets.b }], M1 }),
      tb6600: bench({ A1: board('5V'), U1: ['el-tb6600', { 'PUL+': 'step', 'PUL−': 'GND', 'DIR+': 'dir', 'DIR−': 'GND', VCC: '+24V', GND: 'GND', 'A+': nets.A, 'A−': nets.a, 'B+': nets.B, 'B−': nets.b }], M1 }),
    };
    for (const [k, b] of Object.entries(boards)) {
      expect(b.dir('M1'), k).toBe(0);
      expect(b.f.motors.get('M1')?.info, k).toBe('Maintien');
      b.tap('A1', 'D2');
      const d = b.dir('M1');
      expect(Math.abs(d ?? 0), k).toBe(1);
      b.tap('A1', 'D3');
      expect(b.dir('M1'), k).toBe(-d!);
      b.tap('A1', 'D2');
      expect(b.dir('M1'), k).toBe(0);
      expect(b.f.warnings, k).toEqual([]);
      expect(b.f.short, k).toBeNull();
    }
  });
  it('28BYJ-48 sur ULN2003 : une seule touche lance la séquence', () => {
    const b = bench({
      A1: ['mcu-uno', { D8: '1', D9: '2', D10: '3', D11: '4', '5V': 'v', GND: 'm' }], U1: ['el-uln', { IN1: '1', IN2: '2', IN3: '3', IN4: '4', '−': 'm', '+': 'v', A: 'a', B: 'b', C: 'c', D: 'd', COM: 'k' }],
      M1: ['ac-28', { A: 'a', B: 'b', C: 'c', D: 'd', COM: 'k' }],
    });
    expect(b.dir('M1')).toBeUndefined();
    b.tap('A1', 'D8');
    expect(b.dir('M1')).toBe(1);
    expect(['D8', 'D9', 'D10', 'D11'].map((n) => b.pin('A1', n))).toEqual(['~', '~', '~', '~']);
    b.tap('A1', 'D9');
    expect(b.dir('M1')).toBeUndefined();
    expect(b.f.warnings).toEqual([]);
  });
  it('servomoteur, moteur brushless et PCA9685', () => {
    const s = bench({ A1: ['mcu-uno', { D9: 's', '5V': 'v', GND: 'm' }], M1: ['ac-servo', { SIG: 's', 'V+': 'v', GND: 'm' }] });
    expect(s.f.readings.has('M1')).toBe(false);
    s.tap('A1', 'D9');
    expect(s.f.readings.get('M1')).toBe('Angle réglé');
    expect(s.on('M1')).toBe(1);
    const e = bench({ A1: ['mcu-uno', { D9: 's', GND: 'GND' }], U1: ['el-esc', { SIG: 's', GND: 'GND', 'BAT+': '+12V', 'BAT−': 'GND', A: 'a', B: 'b', C: 'c' }], M1: ['ac-bldc', { A: 'a', B: 'b', C: 'c' }] });
    expect(e.dir('M1')).toBeUndefined();
    e.tap('A1', 'D9');
    const d = e.dir('M1');
    expect(Math.abs(d ?? 0)).toBe(1);
    const r = bench({ A1: ['mcu-uno', { D9: 's', GND: 'GND' }], U1: ['el-esc', { SIG: 's', GND: 'GND', 'BAT+': '+12V', 'BAT−': 'GND', A: 'b', B: 'a', C: 'c' }], M1: ['ac-bldc', { A: 'a', B: 'b', C: 'c' }] });
    r.tap('A1', 'D9');
    expect(r.dir('M1')).toBe(-d!);
    const p = bench({ A1: ['mcu-uno', { A4: 'sda', A5: 'scl', '5V': 'v', GND: 'm' }], U1: ['el-pca', { SDA: 'sda', SCL: 'scl', VCC: 'v', GND: 'm', 'V+': 'v', S3: 's' }], M1: ['ac-servo', { SIG: 's', 'V+': 'v', GND: 'm' }] });
    p.tap('A1', 'A4');
    expect(p.f.readings.get('M1')).toBe('Angle réglé');
  });
  it('ruban adressable : les données passent d’un ruban au suivant', () => {
    const b = bench({ A1: ['mcu-uno', { D6: 's', '5V': 'v', GND: 'm' }], E1: ['el-neo', { DIN: 's', '5V': 'v', GND: 'm', DOUT: 'd' }], E2: ['el-neo', { DIN: 'd', '5V': 'v', GND: 'm' }] });
    expect([b.on('E1'), b.on('E2')]).toEqual([0, 0]);
    b.tap('A1', 'D6');
    expect([b.on('E1'), b.on('E2')]).toEqual([1, 1]);
  });
});

describe('alimentations et adaptation', () => {
  it('régulateurs et convertisseurs', () => {
    const out = (def: string, vin: string, i: [string, string], o: [string, string], more = {}) => {
      const b = bench({ G1: [def, { [i[0]]: vin, [i[1]]: vin === 'L1' ? 'N' : 'GND', [o[0]]: 'x', ...(o[1] === i[1] ? {} : { [o[1]]: 'y' }) }, more], P1: ['p-volt', { 1: 'x', 2: o[1] === i[1] ? 'GND' : 'y' }] });
      expect(b.f.short).toBeNull();
      return { v: b.f.readings.get('P1'), w: b.f.warnings.join() };
    };
    expect(out('g-78', '+12V', ['IN', 'GND'], ['OUT', 'GND']).v).toBe('5.0 V');
    expect(out('g-78', '+5V', ['IN', 'GND'], ['OUT', 'GND']).v).toBe('0.0 V');
    expect(out('g-1117', '+5V', ['IN', 'GND'], ['OUT', 'GND']).v).toBe('3.3 V');
    expect(out('g-1117', '+24V', ['IN', 'GND'], ['OUT', 'GND']).w).toContain('24 V sur la borne IN, 15 V au maximum');
    expect(out('g-buck', '+24V', ['IN+', 'IN−'], ['OUT+', 'OUT−']).v).toBe('5.0 V');
    expect(out('g-buck', '+5V', ['IN+', 'IN−'], ['OUT+', 'OUT−']).v).toBe('0.0 V');
    expect(out('g-boost', '+5V', ['VIN+', 'VIN−'], ['VOUT+', 'VOUT−']).v).toBe('12 V');
    expect(out('g-hlk', 'L1', ['L', 'N'], ['+Vo', '−Vo']).v).toBe('5.0 V');
  });
  it('pile, bloc USB et chargeur de batterie', () => {
    expect(bench({ G1: ['g-9v', { '+': 'x', '−': 'y' }], P1: ['p-volt', { 1: 'x', 2: 'y' }] }).f.readings.get('P1')).toBe('9.0 V');
    expect(bench({ G1: ['g-usb', { VBUS: 'x', GND: 'y' }], P1: ['p-volt', { 1: 'x', 2: 'y' }] }).f.readings.get('P1')).toBe('5.0 V');
    const tp = bench({ G1: ['g-lipo', { '+': 'b', '−': 'c' }], G2: ['g-tp', { 'B+': 'b', 'B−': 'c', 'OUT+': 'x', 'OUT−': 'y' }], P1: ['p-volt', { 1: 'x', 2: 'y' }] });
    expect(tp.f.readings.get('P1')).toBe('3.7 V');
    expect(tp.f.warnings).toEqual([]);
  });
  it('convertisseur de niveaux : 3,3 V d’un côté, 5 V de l’autre', () => {
    const b = bench({
      A1: ['mcu-c3', { GPIO4: 'l', '3V3': 'lv', '5V': 'hv', GND: 'm' }], U1: ['g-lvl', { LV: 'lv', HV: 'hv', GND: 'm', LV1: 'l', HV1: 'h' }], P1: ['p-volt', { 1: 'h', 2: 'm' }], P2: ['p-volt', { 1: 'l', 2: 'm' }],
    });
    b.tap('A1', 'GPIO4');
    expect([b.f.readings.get('P2'), b.f.readings.get('P1')]).toEqual(['3.3 V', '5.0 V']);
    b.tap('A1', 'GPIO4');
    expect(Number.parseFloat(b.f.readings.get('P1')!)).toBeLessThan(0.3);
    expect(b.f.warnings).toEqual([]);
  });
  it('LED RVB, feu tricolore et afficheur : chaque segment à part', () => {
    const b = bench({ A1: ['mcu-uno', { D2: 'a', D3: 'b', D4: 'c', GND: 'm' }], H1: ['el-feu', { R: 'a', Y: 'b', G: 'c', GND: 'm' }] });
    b.tap('A1', 'D2'); expect(b.on('H1')).toBe(1);
    b.tap('A1', 'D4'); expect(b.on('H1')).toBe(5);
    expect(b.f.warnings).toEqual([]);
  });
});

describe('modèles électroniques', () => {
  /** `bare` : la carte sans son croquis, ses broches commandées au doigt. */
  const load = (id: string, bare = false) => {
    const { progs, ...rest } = TEMPLATES.find((t) => t.id === id)!.make(), p: Project = bare ? rest : { ...rest, progs }, e = new Engine(p), by = (tag: string) => p.folios[0].syms.find((s) => s.tag === tag)!;
    const pin = (tag: string, name: string) => { const s = by(tag); e.press(s.id, LIB_BY_ID[s.def].terms.findIndex((t) => t.n === name)); e.release(s.id); };
    let now = 0;
    /** Laisse tourner le croquis. */
    const run = (ms: number) => { for (const end = now + ms; now < end;) e.step(now = Math.min(end, now + 50)); return e.frame; };
    const lit = (tag: string) => (e.frame.lit.get(by(tag).id) ?? 0) > 0, dir = (tag: string) => e.frame.motors.get(by(tag).id)?.dir, live = () => [...e.frame.progs.values()][0].code!;
    return { p, e, by, pin, run, lit, dir, live, tap: (tag: string) => { e.press(by(tag).id); run(100); e.release(by(tag).id); run(100); } };
  };
  it('Arduino : la LED, puis la lampe 230 V par le relais', () => {
    const { e, lit, pin } = load('arduino', true);
    expect([lit('P1'), lit('B1'), lit('V1'), lit('E1')]).toEqual([true, true, false, false]);
    pin('A1', 'D6');
    expect([lit('V1'), lit('E1')]).toEqual([true, false]);
    pin('A1', 'D3');
    expect([lit('V1'), lit('E1')]).toEqual([true, true]);
    expect(e.frame.warnings).toEqual([]);
  });
  it('ESP32 : alimenté par la batterie, deux moteurs dans les deux sens', () => {
    const { e, by, pin, dir } = load('esp32', true);
    expect(dir('M1')).toBeUndefined();
    e.press(by('S1').id);
    pin('A1', 'GPIO4');
    expect(dir('M1')).toBe(1);
    pin('A1', 'GPIO4'); pin('A1', 'GPIO3');
    expect(dir('M1')).toBe(-1);
    pin('A1', 'GPIO1');
    expect(dir('M2')).toBe(1);
    expect(e.frame.warnings).toEqual([]);
    expect(e.frame.short).toBeNull();
  });
  it('leurs croquis se compilent sans remarque', () => {
    for (const t of TEMPLATES) { const p = t.make(), d = devices(p); for (const g of p.progs ?? []) for (const x of g.parts) if (x.k === 'code') expect(build(x.text, modelOf(d.find((y) => y.tag === g.dev))), t.id).toMatchObject({ errors: [], notes: [], missing: [] }); }
  });
  it('croquis Arduino : S1 commande la lampe, l’alerte suit le réglage, l’écran montre tout', () => {
    const { e, by, run, lit, tap, live } = load('arduino');
    run(3000); expect(lit('E1')).toBe(false);
    tap('S1'); expect(lit('E1')).toBe(true); expect(live().serial!.text).toMatch(/20\.0 °C {3}50 %[^]*Lampe allumée/);
    const seen = e.frame.screens.get(by('P1').id)!; expect(seen.k === 'dots' && seen.bits.some((x) => x)).toBe(true);
    expect(lit('V1')).toBe(false); for (let i = 0; i < 12 && !lit('V1'); i++) { tap('RP1'); run(100); } expect(lit('V1')).toBe(true);
    tap('S1'); expect(lit('E1')).toBe(false);
    expect([e.frame.warnings, live().hints, live().fault]).toEqual([[], [], undefined]);
  });
  it('croquis du carrefour : jamais deux voies ouvertes, et le piéton raccourcit l’attente', () => {
    const { e, run, tap, live, by } = load('lights'), lights = () => ['H1', 'H2'].map((t) => ['R', 'O', 'V'].filter((_, i) => (e.frame.on.get(by(t).id) ?? 0) & (1 << i)).join('')).join(' '), seen: string[] = [];
    for (let i = 0; i < 270; i++) { run(100); const l = lights(); if (l !== seen[seen.length - 1]) seen.push(l); }
    expect(seen).toEqual(['V R', 'O R', 'R R', 'R V', 'R O', 'R R', 'V R']); expect(live().serial!.text.replace(/\r/g, '')).toBe('Phase 2\nPhase 3\nPhase 4\nPhase 5\nPhase 6\nPhase 1\n');
    tap('S1'); run(1500); expect(live().serial!.text).toMatch(/Demande de passage\r?\nPhase 2/);
    expect([e.frame.warnings, live().hints, live().fault]).toEqual([[], [], undefined]);
  });
  it('croquis ESP32 : le robot avance, puis recule et tourne devant un obstacle', () => {
    const { e, by, run, dir, tap, live } = load('esp32');
    e.press(by('S1').id); run(1500); expect([dir('M1'), dir('M2')]).toEqual([undefined, undefined]);
    tap('S2'); run(300); expect([dir('M1'), dir('M2')]).toEqual([1, 1]);
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) { if (i % 8 === 0 && dir('M1') === 1 && dir('M2') === 1) tap('B1'); run(100); seen.add(`${dir('M1')} ${dir('M2')}`); }
    expect([...seen]).toEqual(expect.arrayContaining(['1 1', '-1 -1', '1 -1']));
    for (let i = 0; i < 4 && dir('M1'); i++) { tap('S2'); run(300); } expect(dir('M1')).toBeUndefined();
    expect([e.frame.warnings, live().hints, live().fault]).toEqual([[], [], undefined]);
  });
});
