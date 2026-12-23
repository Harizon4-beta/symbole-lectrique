import type { Prim, Sim, SimContact, SymbolDef, Term } from '../model/types';
import { textWidth } from '../model/geom';
import { analog, bladeNO, bot, box, C, cNC, cNO, D, linkNO, opt, P, R, shelf, shift, T, term, tip, top, type Extra } from './dsl';

/**
 * Cartes, capteurs, modules et composants électroniques. Brochages relevés dans les documents
 * des fabricants (Arduino, Espressif) et dans les bibliothèques KiCad ; pour les modules, le nom
 * des broches fait foi : leur ordre change d'un fabricant à l'autre.
 */
const { add, group, defs } = shelf('electro');
export const ELECTRONICS: SymbolDef[] = defs;

const ROW = 20, LEAD = 20;
type Pins = (name: string, nth?: number) => number;
interface Face { w?: string; e?: string; glyph?: Prim[]; /** largeur minimale du boîtier */ wide?: number; /** encombrement du dessin central */ room?: number; more?: Prim[] }

/**
 * Module : boîtier, titre et broches nommées sur les côtés. `w`, `e` : noms de haut en bas, séparés par des espaces ;
 * « - » laisse un emplacement vide, « ? » marque une broche facultative, « D3=~3 » donne le nom puis ce qui est imprimé sur la carte.
 */
function mod(id: string, name: string, prefix: string, title: string, f: Face, sim?: (p: Pins) => Sim, x: Extra = {}) {
  const side = (s = '') => s.split(' ').filter(Boolean).flatMap((t, i) => {
    if (t === '-') return [];
    const free = t.endsWith('?'), [n, l = n] = (free ? t.slice(0, -1) : t).split('=');
    return [{ y: i * ROW, n, l: l.replace(/_/g, ' '), free }];
  });
  const w = side(f.w), e = side(f.e), rows = Math.max(...[...w, ...e].map((p) => p.y / ROW)) + 1;
  const wide = (l: typeof w) => Math.max(0, ...l.map((p) => textWidth(p.l, 9)));
  const mid = f.glyph ? f.room ?? 40 : e.length ? 16 : 0;
  const W = Math.ceil(Math.max(f.wide ?? 50, textWidth(title, 10) + 40, wide(w) + wide(e) + mid + 12) / 10) * 10, x1 = LEAD + W;
  const names = [...w, ...e].map((p) => p.n);
  const pins: Pins = (n, nth = 0) => {
    const i = names.reduce<number[]>((a, m, j) => (m === n ? [...a, j] : a), [])[nth];
    if (i === undefined) throw new Error(`${id} : broche ${n} absente`);
    return i;
  };
  const s = sim?.(pins), end = (rows - 1) * ROW + 14;
  const terms: Term[] = [...w.map((p) => ({ ...term(0, p.y, p.n, 'W', true), ...(p.free ? { opt: true } : {}) })), ...e.map((p) => ({ ...term(x1 + LEAD, p.y, p.n, 'E', true), ...(p.free ? { opt: true } : {}) }))];
  const gx = (LEAD + 5 + wide(w) + x1 - 5 - wide(e)) / 2;
  return add(id, name, prefix, [
    P([...w.map((p) => `M0 ${p.y}H${LEAD}`), ...e.map((p) => `M${x1} ${p.y}h${LEAD}`)].join('')),
    R(LEAD, -32, W, end + 32, { rx: 3 }), P(`M${LEAD} -13H${x1}`, { w: 1 }),
    T(LEAD + W / 2, -19, title, 10, { bold: true, turn: true }),
    ...w.map((p, i) => T(LEAD + 5, p.y + 3.2, p.l, 9, { anchor: 'start', turn: true, pin: i })),
    ...e.map((p, i) => T(x1 - 5, p.y + 3.2, p.l, 9, { anchor: 'end', turn: true, pin: w.length + i })),
    ...(s?.feed ? [C(x1 - 9, -22.5, 3, { fill: 'lamp', w: 1.2 })] : []),
    ...(s?.by === 'toggle' || s?.by === 'push' ? [C(LEAD + 9, -22.5, 3, { w: 1.2, st: 'off' }), C(LEAD + 9, -22.5, 3, { w: 1.2, st: 'on', fill: '#e0202b' })] : []),
    ...shift(f.glyph ?? [], gx, (rows - 1) * (ROW / 2) + 0.5), ...(f.more ?? []),
  ], terms, { tagSide: 'top', ...(s ? { sim: s } : {}), defaults: { lamp: 'vert', ...x.defaults }, ...Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'defaults')) });
}

/** Alimentation d'un module : bornes, tensions admises, et ce qu'il consomme. */
const fed = (p: number, m: number, min: number, max: number, z = 500) => ({ feed: { p, m, min, max }, loads: [{ a: p, b: m, z }] });
/** Sortie logique : au 1 ou au 0 quand le capteur détecte. */
const logic = (out: number, v: number, g: number, high: boolean): SimContact[] => (high ? [cNO(out, v, { z: 100 }), cNC(out, g, { z: 1000 })] : [cNO(out, g, { z: 100 }), cNC(out, v, { z: 1000 })]);
/** Bornes reliées dans l'appareil. */
const tie = (...t: number[]): SimContact[] => t.slice(1).map((b) => ({ a: t[0], b, ch: -1 }));
/** Témoin d'activité : allume les traits `st: 'on'` du dessin quand l'entrée est active. */
const sign = (t: number, when = [1]): SimContact => ({ a: t, b: t, ch: 0, when });

/* Dessins des modules, centrés sur 0,0 */
const w1 = { w: 1.2 }, ink = { fill: 'ink' as const, w: 0.5 };
const G = {
  sonar: [C(-10, 0, 8.5), C(-10, 0, 4.5, w1), C(10, 0, 8.5), C(10, 0, 4.5, w1)],
  dome: [P('M-12 8a12 12 0 0 1 24 0Z'), P('M-7 8a7 7 0 0 1 14 0M0 -4V8', w1), P('M-15 12H15')],
  bounce: [C(-10, 8, 4), C(-10, -8, 4), P('M-6 -7L11 -1M11 1L-4 6', w1), tip(-5, 6.4, -17, 6, 5), P('M13 -11V11', { w: 2.4 })],
  laser: [C(-10, 0, 4), P('M-5 0H9M-5 -4L6 -9M-5 4L6 9', w1), tip(11, 0, 1, 0, 6)],
  temp: [P('M-3 5V-11a3 3 0 0 1 6 0V5a6.5 6.5 0 1 1-6 0Z'), C(0, 10, 3, ink), P('M0 9V-5', { w: 2 })],
  tempHum: [...shift([P('M-3 5V-11a3 3 0 0 1 6 0V5a6.5 6.5 0 1 1-6 0Z'), C(0, 10, 3, ink), P('M0 9V-5', { w: 2 })], -9, 0), P('M9 -9C12.5 -3 15 0 15 3.5a6 6 0 0 1-12 0C3 0 5.5 -3 9 -9Z')],
  rain: [P('M-9 1a6 6 0 0 1 1 -11a8 8 0 0 1 15 2a5 5 0 0 1 1 9Z'), P('M-6 5l-2 7M0 5l-2 7M6 5l-2 7', w1)],
  soil: [P('M-6 -14H6V2L0 14L-6 2Z'), P('M-14 -4H-6M6 -4H14', w1), P('M-2 -9V3M2 -9V3', w1)],
  sun: [C(0, 0, 5.5), P('M0 -9V-13M0 9V13M-9 0H-13M9 0H13M-6.5 -6.5L-9 -9M6.5 6.5L9 9M6.5 -6.5L9 -9M-6.5 6.5L-9 9', w1)],
  gas: [P('M-9 5a5.5 5.5 0 0 1 1 -10a8 8 0 0 1 15 2a4.5 4.5 0 0 1 1 8Z'), C(-4, 11, 1.4, ink), C(2, 10, 1.4, ink), C(6, 13, 1.4, ink)],
  flame: [P('M0 -14C2 -7 9 -4 9 4a9 9 0 0 1-18 0C-9 0-6-1-5-5C-3-3-2-3-2-5C-2-9-2-11 0-14Z'), P('M0 3c3 3 3 5 0 8c-3-3-3-5 0-8Z', w1)],
  mic: [R(-4.5, -13, 9, 16, { rx: 4.5 }), P('M-8 -2a8 8 0 0 0 16 0M0 6V12M-5 12H5', w1)],
  hall: [P('M-10 -12V2a10 10 0 0 0 20 0V-12H4V2a4 4 0 0 1-8 0V-12Z'), P('M-10 -7h6M4 -7h6', w1)],
  axes: [P('M-4 4V-12M-4 4H12M-4 4L-12 11'), tip(-4, -14, 0, -1, 6), tip(14, 4, 1, 0, 6), tip(-13.5, 12.3, -8, 7, 6)],
  scale: [P('M-13 -8H13M-9 -8a9 9 0 0 0 18 0M0 1V10M-8 10H8', {})],
  amp: [P('M-14 0a7 7 0 0 1 14 0a7 7 0 0 0 14 0')],
  sine: [C(0, 0, 13), P('M-8 0a4 4 0 0 1 8 0a4 4 0 0 0 8 0')],
  flow: [C(0, 0, 12), P('M0 0V-9M0 0L7.8 4.5M0 0L-7.8 4.5', { w: 2.2 }), C(0, 0, 2.4, ink)],
  couple: [P('M-13 -8L0 0L-13 8'), C(2, 0, 2.4, ink), P('M4.5 0H13', w1)],
  fork: [P('M-13 12V-12H-5V4H5V-12H13V12Z'), D('M-5 -6H5')],
  disc: [C(0, 0, 13), C(0, 0, 3, ink), P('M0 -13V-8M0 13V8M-13 0H-8M13 0H8M-9.2 -9.2L-5.7 -5.7M9.2 9.2L5.7 5.7M9.2 -9.2L5.7 -5.7M-9.2 9.2L-5.7 5.7')],
  rgb: [C(0, -5, 7), C(-5.5, 4.5, 7), C(5.5, 4.5, 7)],
  pin: [P('M0 14C-7 5-9 1-9 -4a9 9 0 0 1 18 0C9 1 7 5 0 14Z'), C(0, -4, 3.2, w1)],
  shake: [R(-6, -9, 12, 18, { rx: 2 }), P('M-10 -6v12M-14 -3v6M10 -6v12M14 -3v6', w1)],
  tilt: [P('M-11 7L7 -11L11 -7L-7 11Z'), C(-4, 4, 2.6, ink)],
  heart: [P('M0 11C-14 1-12-10-5-10C-2-10 0-7 0-5C0-7 2-10 5-10C12-10 14 1 0 11Z'), P('M-12 0H-4l2 -5l3 9l2 -4H12', w1)],
  clock: [C(0, 0, 12), P('M0 -8V0L6 4')],
  touch: [P('M-3 3V-8a3 3 0 0 1 6 0V0l6 2a3 3 0 0 1 2 3l-1 8H-5l-6-8a2.5 2.5 0 0 1 4 -2Z'), P('M-7 -8a7 7 0 0 1 14 0', w1)],
  knob: [C(0, 0, 11), C(0, 0, 4, w1), P('M0 -4V-11'), P('M-14 -9a17 17 0 0 1 28 0', w1), tip(15, -6.5, 5, 9, 5)],
  stick: [C(0, 0, 12), C(0, 0, 6, ink), P('M0 -16v2M0 16v-2M-16 0h2M16 0h-2')],
  keys: [-9, -3, 3, 9].flatMap((y) => [-9, -3, 3, 9].map((x) => R(x - 2.2, y - 2.2, 4.4, 4.4, { w: 1, rx: 1 }))),
  lcd: [R(-18, -9, 36, 18, { rx: 1.5 }), P('M-13 -3h3M-8 -3h3M-3 -3h3M2 -3h3M7 -3h3M-13 3h3M-8 3h3M-3 3h3', { w: 2.2 })],
  tft: [R(-14, -11, 28, 22, { rx: 2 }), P('M-14 7L-5 -2L1 4L6 0L14 7', w1), C(7, -5, 2, w1)],
  digits: [R(-18, -9, 36, 18, { rx: 1.5 }), T(0, 4.6, '88:88', 13, { bold: true, turn: true })],
  blue: [P('M-6 -7L6 6L0 12V-12L6 -6L-6 7')],
  waves: [C(0, 8, 2.4, ink), P('M-5 2.5a7.5 7.5 0 0 1 10 0M-9 -2.5a13.5 13.5 0 0 1 18 0M-13 -7.5a19.5 19.5 0 0 1 26 0')],
  tag: [R(-14, -9, 28, 18, { rx: 2 }), P('M-3 5a7 7 0 0 1 0 -10M2 5a7 7 0 0 0 0 -10', w1), C(-9, 0, 2, ink)],
  card: [P('M-9 -13H5L9 -8V13H-9Z'), P('M-5 -9v5M-1 -9v5M3 -9v5', w1)],
  link: [R(-14, -6, 9, 12, { rx: 1 }), R(5, -6, 9, 12, { rx: 1 }), P('M-5 -2H5M-5 2H5', w1)],
  remote: [R(-7, -13, 10, 26, { rx: 2 }), C(-2, -8, 1.6, ink), P('M-4 -2h0.1M0 -2h0.1M-4 3h0.1M0 3h0.1M-4 8h0.1M0 8h0.1', { w: 2.4 }), P('M7 -11a5 5 0 0 1 4 4M7 -7a2 2 0 0 1 1.5 1.5', w1)],
  note: [C(-6, 8, 3.4, ink), C(6, 5, 3.4, ink), P('M-2.7 8V-9L9.3 -12V5M-2.7 -4L9.3 -7')],
  down: [P('M-14 -7H-5V7H5V-1H14')],
  up: [P('M-14 7H-5V-1H5V-7H14')],
  shift: [P('M-14 8V-2H-4V8M4 8V-10H14V8')],
} satisfies Record<string, Prim[]>;

/* ───────────────────────── Cartes ───────────────────────── */
group('Cartes à microcontrôleur');
/** Contour simplifié d'une carte pour la bibliothèque, port USB en haut ou en bas. */
const face = (w: number, h: number, a: string, b: string, pins: number, low = false): Prim[] => [
  R(-w / 2, 0, w, h, { rx: 4 }), R(-9, low ? h - 9 : -5, 18, 14, { fill: 'paper', w: 1.4 }),
  ...Array.from({ length: pins }, (_, i) => 14 + (i * (h - 28)) / (pins - 1)).flatMap((y) => [C(-w / 2 + 5, y, 1.8, ink), C(w / 2 - 5, y, 1.8, ink)]),
  T(0, h / 2, a, 14, { bold: true }), T(0, h / 2 + 16, b, 14, { bold: true }),
];
/** Prise USB d'une carte, pour retrouver l'orientation de la vraie. */
const usb = (w: number, y: number): Prim[] => [R(LEAD + w / 2 - 12, y - 5, 24, 10, { fill: 'paper', w: 1.4, rx: 1.5 }), T(LEAD + w / 2, y + 2.7, 'USB', 7.5, { bold: true, turn: true })];
const io = (p: Pins, l: string) => l.split(' ').map((n) => p(n));
const chip = (n: string): Prim[] => { const w = textWidth(n, 9) + 14; return [R(-w / 2, -13, w, 26, { rx: 2 }), T(0, 3.3, n, 9, { bold: true, turn: true })]; };
const usbPort: Extra['params'] = ['usb'];

mod('mcu-uno', 'Arduino UNO R3', 'A', 'ARDUINO UNO R3', {
  w: '- - - - IOREF? RESET? 3V3? 5V? GND? GND? VIN? - - A0? A1? A2? A3? A4? A5?',
  e: 'SCL? SDA? AREF? GND? D13=13? D12=12? D11=~11? D10=~10? D9=~9? D8=8? - D7=7? D6=~6? D5=~5? D4=4? D3=~3? D2=2? D1=1_TX? D0=0_RX?',
  wide: 160, glyph: chip('ATmega328P'), more: usb(160, -37),
}, (p) => ({
  by: 'gpio',
  gpio: { pins: io(p, 'D0 D1 D2 D3 D4 D5 D6 D7 D8 D9 D10 D11 D12 D13 A0 A1 A2 A3 A4 A5 SDA SCL'), hi: p('5V'), lo: p('GND'), max: 5.5 },
  rails: [{ prim: [p('VIN'), p('GND')], p: p('5V'), m: p('GND'), v: 5, min: 6.5, usb: true }, { prim: [p('5V'), p('GND')], p: p('3V3'), m: p('GND'), v: 3.3, min: 4 }],
  contacts: [...tie(p('GND'), p('GND', 1), p('GND', 2)), ...tie(p('5V'), p('IOREF')), ...tie(p('A4'), p('SDA')), ...tie(p('A5'), p('SCL'))],
  loads: [{ a: p('5V'), b: p('GND'), z: 120 }, { a: p('RESET'), b: p('5V'), z: 10000 }],
  limits: [{ t: p('VIN'), m: p('GND'), max: 20 }, { t: p('5V'), m: p('GND'), max: 5.5 }, { t: p('3V3'), m: p('GND'), max: 3.6 }],
}), { keys: 'arduino uno r3 atmega328 carte microcontrôleur programmable', params: usbPort, thumb: face(76, 104, 'UNO', 'R3', 10) });

mod('mcu-nano', 'Arduino Nano', 'A', 'ARDUINO NANO', {
  w: 'D13? 3V3? AREF? A0? A1? A2? A3? A4=A4_SDA? A5=A5_SCL? A6? A7? 5V? RST? GND? VIN?',
  e: 'D12? D11=~D11? D10=~D10? D9=~D9? D8? D7? D6=~D6? D5=~D5? D4? D3=~D3? D2? GND? RST? D0=D0_RX? D1=D1_TX?',
  wide: 140, glyph: chip('ATmega328P'), more: usb(140, -37),
}, (p) => ({
  by: 'gpio',
  gpio: { pins: io(p, 'D0 D1 D2 D3 D4 D5 D6 D7 D8 D9 D10 D11 D12 D13 A0 A1 A2 A3 A4 A5'), ain: io(p, 'A6 A7'), hi: p('5V'), lo: p('GND'), max: 5.5 },
  rails: [{ prim: [p('VIN'), p('GND')], p: p('5V'), m: p('GND'), v: 5, min: 6.5, usb: true }, { prim: [p('5V'), p('GND')], p: p('3V3'), m: p('GND'), v: 3.3, min: 4 }],
  contacts: [...tie(p('GND'), p('GND', 1)), ...tie(p('RST'), p('RST', 1))],
  loads: [{ a: p('5V'), b: p('GND'), z: 250 }, { a: p('RST'), b: p('5V'), z: 1000 }],
  limits: [{ t: p('VIN'), m: p('GND'), max: 20 }, { t: p('5V'), m: p('GND'), max: 5.5 }, { t: p('3V3'), m: p('GND'), max: 3.6 }],
}), { keys: 'arduino nano v3 atmega328 carte microcontrôleur programmable', params: usbPort, thumb: face(56, 104, 'NANO', 'V3', 12) });

/** Carte ESP32 : 3,3 V tiré du 5 V, broches limitées à 3,3 V. */
const esp = (p: Pins, pins: string, ties: number[][] = []): Sim => ({
  by: 'gpio', gpio: { pins: io(p, pins), hi: p('3V3'), lo: p('GND'), max: 3.6 },
  rails: [{ prim: [-1, -1], p: p('5V'), m: p('GND'), v: 5, usb: true }, { prim: [p('5V'), p('GND')], p: p('3V3'), m: p('GND'), v: 3.3, min: 3.6 }],
  ...(ties.length ? { contacts: ties.flatMap((t) => tie(...t)) } : {}),
  loads: [{ a: p('3V3'), b: p('GND'), z: 60 }],
  limits: [{ t: p('5V'), m: p('GND'), max: 5.5 }, { t: p('3V3'), m: p('GND'), max: 3.6 }],
});
mod('mcu-c3', 'ESP32-C3 SuperMini', 'A', 'ESP32-C3 SuperMini', {
  w: 'GPIO5=5_MISO? GPIO6=6_MOSI? GPIO7=7_SS? GPIO8=8_SDA? GPIO9=9_SCL? GPIO10=10? GPIO20=20_RX? GPIO21=21_TX?',
  e: '5V? GND? 3V3? GPIO4=4_SCK? GPIO3=3? GPIO2=2? GPIO1=1? GPIO0=0?', wide: 140, glyph: chip('ESP32-C3'), more: usb(140, -37),
}, (p) => esp(p, 'GPIO0 GPIO1 GPIO2 GPIO3 GPIO4 GPIO5 GPIO6 GPIO7 GPIO8 GPIO9 GPIO10 GPIO20 GPIO21'),
{ keys: 'esp32 c3 supermini super mini wifi bluetooth carte microcontrôleur', params: usbPort, thumb: face(62, 84, 'ESP32', 'C3', 8) });

mod('mcu-s3', 'ESP32-S3 DevKitC-1', 'A', 'ESP32-S3 DevKitC-1', {
  w: '3V3? 3V3? RST? GPIO4=4? GPIO5=5? GPIO6=6? GPIO7=7? GPIO15=15? GPIO16=16? GPIO17=17? GPIO18=18? GPIO8=8_SDA? GPIO3=3? GPIO46=46? GPIO9=9_SCL? GPIO10=10_SS? GPIO11=11_MOSI? GPIO12=12_SCK? GPIO13=13_MISO? GPIO14=14? 5V? GND?',
  e: 'GND? GPIO43=43_TX? GPIO44=44_RX? GPIO1=1? GPIO2=2? GPIO42=42? GPIO41=41? GPIO40=40? GPIO39=39? GPIO38=38_LED? GPIO37=37? GPIO36=36? GPIO35=35? GPIO0=0_BOOT? GPIO45=45? GPIO48=48? GPIO47=47? GPIO21=21? GPIO20=20_D+? GPIO19=19_D−? GND? GND?',
  wide: 160, glyph: chip('ESP32-S3'), more: usb(160, 439),
}, (p) => ({
  ...esp(p, 'GPIO0 GPIO1 GPIO2 GPIO3 GPIO4 GPIO5 GPIO6 GPIO7 GPIO8 GPIO9 GPIO10 GPIO11 GPIO12 GPIO13 GPIO14 GPIO15 GPIO16 GPIO17 GPIO18 GPIO19 GPIO20 GPIO21 GPIO35 GPIO36 GPIO37 GPIO38 GPIO39 GPIO40 GPIO41 GPIO42 GPIO43 GPIO44 GPIO45 GPIO46 GPIO47 GPIO48',
    [[p('GND'), p('GND', 1), p('GND', 2), p('GND', 3)], [p('3V3'), p('3V3', 1)]]),
}), { keys: 'esp32 s3 devkitc wroom wifi bluetooth carte microcontrôleur', params: usbPort, thumb: face(62, 108, 'ESP32', 'S3', 14, true) });

mod('mcu-s3m', 'ESP32-S3 SuperMini', 'A', 'ESP32-S3 SuperMini', {
  w: 'GPIO43=TX? GPIO44=RX? GPIO1=1? GPIO2=2? GPIO3=3? GPIO4=4? GPIO5=5? GPIO6=6? GPIO7=7?',
  e: '5V? GND? 3V3? GPIO13=13? GPIO12=12? GPIO11=11? GPIO10=10? GPIO9=9? GPIO8=8?', wide: 140, glyph: chip('ESP32-S3'), more: usb(140, -37),
}, (p) => esp(p, 'GPIO1 GPIO2 GPIO3 GPIO4 GPIO5 GPIO6 GPIO7 GPIO8 GPIO9 GPIO10 GPIO11 GPIO12 GPIO13 GPIO43 GPIO44'),
{ keys: 'esp32 s3 supermini super mini wifi bluetooth carte microcontrôleur', params: usbPort, thumb: face(62, 88, 'S3', 'mini', 9) });

/* ───────────────────────── Commande ───────────────────────── */
group('Boutons et commutateurs');
const push = P('M-10 21h-6v16h6');
add('el-tact', 'Bouton tactile 4 broches', 'S', [P('M0 0V12H40V0M20 12V20M20 40V48M0 60V48H40V60'), C(20, 12, 2.2, ink), C(20, 48, 2.2, ink), ...bladeNO(20), push, ...linkNO(-16, 20)],
  [top(0, '1'), opt(top(40, '2')), bot(0, '3'), opt(bot(40, '4'))], {
    keys: 'bouton poussoir touche tact switch 6x6 marche', sim: { contacts: [...tie(0, 1), ...tie(2, 3), cNO(0, 2)], by: 'push' },
  });
add('el-slide', 'Interrupteur à glissière (2 positions)', 'S', [P('M0 0V20M40 0V20M20 40V60'), P('M20 40L3 19', { st: 'off' }), P('M20 40L37 19', { st: 'on' }), box(-28, 24, 12, 10), P('M-22 24v-5', w1), D('M-16 29H11')],
  [opt(top(0, '1')), opt(top(40, '3')), bot(20, '2')], { keys: 'inverseur commutateur glissière bouton 2 positions spdt marche arrêt', sim: { contacts: [cNC(0, 2), cNO(1, 2)], by: 'toggle' } });
add('el-3pos', 'Inverseur 3 positions (I-0-II)', 'S', [P('M0 0V20M40 0V20M20 40V60'), P('M20 40V17', { st: 'off' }), P('M20 40L3 19', { st: 'on', pos: 1 }), P('M20 40L37 19', { st: 'on', pos: 2 }), P('M-26 37h6V21h6'), D('M-20 29H12'), T(11, 21, 'I', 8), T(20, 14, '0', 8), T(29, 21, 'II', 8)],
  [opt(top(0, '1')), opt(top(40, '3')), bot(20, '2')], { keys: 'commutateur inverseur bouton 3 positions on off on levier sens', sim: { contacts: [cNO(0, 2, { pos: 1 }), cNO(1, 2, { pos: 2 })], by: 'pos3' } });
add('el-dip', 'Interrupteurs DIP × 4', 'S', [box(-14, 14, 148, 32), ...[0, 1, 2, 3].flatMap((i) => [P(`M${i * 40} 0V20M${i * 40} 40V60`), ...bladeNO(i * 40, 0, { pos: i })])],
  [0, 1, 2, 3].map((i) => opt(top(i * 40, String(i + 1)))).concat([0, 1, 2, 3].map((i) => opt(bot(i * 40, String(8 - i))))), {
    keys: 'dip switch micro interrupteurs adresse configuration', sim: { contacts: [0, 1, 2, 3].map((i) => cNO(i, 4 + i, { ch: i })), by: 'multi' },
  });
group('Potentiomètres et saisie');
mod('el-enc', 'Encodeur rotatif (KY-040)', 'S', 'Encodeur', { w: 'CLK DT SW? VCC GND', glyph: G.knob }, (p) => ({
  // Un cran vers la droite : CLK passe à 0 avant DT, puis revient à 1 avant lui.
  feed: { p: p('VCC'), m: p('GND'), min: 3, max: 5.5 }, by: 'pad', pad: [['↺', 'Appui', '↻']], play: { 1: [3, 2, 1], 2: [4], 3: [1, 2, 3] },
  loads: [{ a: p('CLK'), b: p('VCC'), z: 10000 }, { a: p('DT'), b: p('VCC'), z: 10000 }],
  contacts: [cNO(p('CLK'), p('GND'), { pos: 1 }), cNO(p('CLK'), p('GND'), { pos: 2 }), cNO(p('DT'), p('GND'), { pos: 2 }), cNO(p('DT'), p('GND'), { pos: 3 }), cNO(p('SW'), p('GND'), { pos: 4 })],
}), { keys: 'encodeur rotatif codeur incrémental bouton ky-040 menu' });
mod('el-joy', 'Joystick analogique (KY-023)', 'S', 'Joystick', { w: 'GND +5V VRX VRY SW?', glyph: G.stick }, (p) => ({
  feed: { p: p('+5V'), m: p('GND'), min: 3, max: 5.5 }, by: 'pad', pad: [['', '↑', ''], ['←', 'Appui', '→'], ['', '↓', '']],
  contacts: [...analog(p('VRX'), p('+5V'), p('GND'), [0.5, 0.5, 0.5, 0.5, 0, 0.5, 1, 0.5, 0.5, 0.5]), ...analog(p('VRY'), p('+5V'), p('GND'), [0.5, 0.5, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 1, 0.5]), cNO(p('SW'), p('GND'), { pos: 5 })],
}), { keys: 'manette joystick deux 2 axes potentiomètre ky-023' });
mod('el-pad', 'Clavier matriciel 4 × 4', 'S', 'Clavier 4 × 4', { w: 'R1 R2 R3 R4 C1 C2 C3 C4', glyph: G.keys }, (p) => ({
  by: 'pad', pad: ['123A', '456B', '789C', '*0#D'].map((r) => [...r]), contacts: Array.from({ length: 16 }, (_, i) => cNO(p(`R${(i >> 2) + 1}`), p(`C${(i & 3) + 1}`), { pos: i + 1 })),
}), { keys: 'clavier matrice keypad code digicode' });
mod('el-touch', 'Touche tactile (TTP223)', 'S', 'Touche', { w: 'GND I/O VCC', glyph: G.touch }, (p) => ({
  ...fed(p('VCC'), p('GND'), 2, 5.5, 5000), by: 'push', contacts: logic(p('I/O'), p('VCC'), p('GND'), true),
}), { keys: 'bouton capacitif tactile effleurement ttp223' });

/* ───────────────────────── Capteurs ───────────────────────── */
/** Capteur tout ou rien : un appui simule la détection. */
const detect = (id: string, name: string, title: string, w: string, v: string, out: string, high: boolean, min: number, max: number, glyph: Prim[], keys: string) =>
  mod(id, name, 'B', title, { w, glyph }, (p) => ({ ...fed(p(v), p('GND'), min, max, 1000), by: 'toggle', contacts: logic(p(out), p(v), p('GND'), high) }), { keys: `capteur ${keys}` });
/** Capteur analogique, avec une sortie à seuil si le module en a une (à 0 au-delà du seuil). */
const gauge = (id: string, name: string, title: string, w: string, out: string, glyph: Prim[], keys: string, x: { do?: string; min?: number; max?: number; part?: number[]; steps?: string[]; start?: number; z?: number } = {}) =>
  mod(id, name, 'B', title, { w, glyph }, (p) => ({
    ...fed(p('VCC'), p('GND'), x.min ?? 3.3, x.max ?? 5.5, x.z ?? 1000), by: 'level', ...(x.steps ? { steps: x.steps } : {}), ...(x.start === undefined ? {} : { start: x.start }),
    contacts: [...analog(p(out), p('VCC'), p('GND'), x.part), ...(x.do ? [0, 1, 2, 3, 4].map((pos): SimContact => ({ a: p(x.do!), b: p(pos > 2 ? 'GND' : 'VCC'), z: pos > 2 ? 100 : 1000, pos })) : [])],
  }), { keys: `capteur analogique ${keys}` });
/** Capteur ou module à liaison de données : la simulation vérifie son alimentation. */
const bus = (id: string, name: string, prefix: string, title: string, f: Face, v: string, min: number, max: number, keys: string, x: { z?: number; pull?: string[]; steps?: string[]; start?: number; sim?: (p: Pins) => Partial<Sim> } = {}) =>
  mod(id, name, prefix, title, f, (p) => {
    const more = x.sim?.(p) ?? {}, b = fed(p(v), p('GND'), min, max, x.z ?? 500);
    return { ...b, ...(x.steps ? { by: 'level', steps: x.steps, start: x.start ?? 0 } : {}), ...more, loads: [...b.loads, ...(x.pull ?? []).map((n) => ({ a: p(n), b: p(v), z: 4700 })), ...(more.loads ?? [])] };
  }, { keys });

group('Capteurs : présence et distance');
bus('sn-sr04', 'Capteur à ultrasons (HC-SR04)', 'B', 'HC-SR04', { w: 'VCC TRIG ECHO GND', glyph: G.sonar, room: 48 }, 'VCC', 4.5, 5.5, 'capteur distance ultrason télémètre niveau hc-sr04', { steps: ['5 cm', '15 cm', '40 cm', '100 cm', '250 cm', 'Rien devant'], start: 2 });
bus('sn-tof', 'Capteur de distance laser (VL53L0X)', 'B', 'VL53L0X', { w: 'VIN GND SCL SDA GPIO1? XSHUT?', glyph: G.laser }, 'VIN', 2.6, 5.5, 'capteur distance tof temps de vol i2c télémètre', { pull: ['SCL', 'SDA'], steps: ['50 mm', '150 mm', '400 mm', '1000 mm', 'Rien devant'], start: 2 });
detect('sn-pir', 'Détecteur de mouvement PIR (HC-SR501)', 'PIR', 'VCC OUT GND', 'VCC', 'OUT', true, 4.5, 20, G.dome, 'mouvement présence infrarouge hc-sr501');
detect('sn-ir', "Détecteur d'obstacle infrarouge (FC-51)", 'Obstacle IR', 'VCC GND OUT', 'VCC', 'OUT', false, 3, 5.5, G.bounce, 'obstacle proximité infrarouge fc-51');
gauge('sn-line', 'Suiveur de ligne (TCRT5000)', 'Suivi ligne', 'VCC GND DO AO', 'AO', G.bounce, 'ligne réflexion infrarouge tcrt5000 robot', { do: 'DO', min: 3 });
detect('sn-hall', 'Capteur magnétique à effet Hall (A3144)', 'Effet Hall', 'VCC GND OUT', 'VCC', 'OUT', false, 4.5, 24, G.hall, 'aimant magnétique hall a3144 vitesse ky-003');
detect('sn-fork', 'Fourche optique (LM393)', 'Fourche', 'VCC GND DO AO?', 'VCC', 'DO', true, 3.3, 5.5, G.fork, 'fourche optique vitesse roue codeuse fente passage barrière tachymètre lm393');
// Quatre états par cran : la voie B suit la voie A d'un quart de période.
mod('sn-coder', 'Codeur incrémental (A, B, Z)', 'B', 'Codeur', { w: 'V+ 0V A B Z?', glyph: G.disc }, (p) => ({
  ...fed(p('V+'), p('0V'), 4.5, 30, 500), by: 'level', steps: ['A 0, B 0', 'A 1, B 0', 'A 1, B 1', 'A 0, B 1'], start: 0,
  contacts: [0, 1, 2, 3].flatMap((pos): SimContact[] => [{ a: p('A'), b: p(pos === 1 || pos === 2 ? 'V+' : '0V'), z: 100, pos }, { a: p('B'), b: p(pos > 1 ? 'V+' : '0V'), z: 100, pos }]),
}), { keys: 'capteur codeur encodeur incrémental rotatif angle position vitesse impulsions arbre top zéro 5 v 24 v lpd3806' });

group("Capteurs : ambiance");
bus('sn-dht', 'Température et humidité (DHT22, DHT11)', 'B', 'DHT22', { w: 'VCC DATA NC? GND', glyph: G.tempHum }, 'VCC', 3.3, 5.5, 'capteur température humidité hygrométrie dht11 dht22 am2302', { z: 3000, steps: ['5 °C · 80 %', '20 °C · 50 %', '28 °C · 65 %', '35 °C · 30 %', '−5 °C · 90 %'], start: 1 });
bus('sn-ds18', 'Sonde de température (DS18B20)', 'B', 'DS18B20', { w: 'GND DQ VDD', glyph: G.temp }, 'VDD', 3, 5.5, 'capteur température sonde étanche onewire ds18b20', { z: 3000, steps: ['−5 °C', '4 °C', '20 °C', '37 °C', '60 °C', '90 °C'], start: 2 });
gauge('sn-lm35', 'Température analogique (LM35)', 'LM35', 'VCC=+VS VOUT GND', 'VOUT', G.temp, 'température lm35 10 mv', { min: 4, max: 30, part: [0.02, 0.05, 0.08, 0.12, 0.2], steps: ['10 °C', '25 °C', '40 °C', '60 °C', '100 °C'], start: 1, z: 80000 });
gauge('sn-ntc', 'Module thermistance (NTC)', 'NTC', 'GND VCC OUT', 'OUT', G.temp, 'température thermistance ntc ctn', { min: 3 });
bus('sn-bme', 'Température, pression, humidité (BME280)', 'B', 'BME280', { w: 'VIN GND SCL SDA', glyph: G.tempHum }, 'VIN', 3.3, 5.5, 'capteur température pression humidité altitude i2c bmp280 bme280', { z: 5000, pull: ['SCL', 'SDA'], steps: ['5 °C · 1025 hPa · 40 %', '20 °C · 1013 hPa · 50 %', '28 °C · 1000 hPa · 70 %', '−5 °C · 980 hPa · 85 %'], start: 1 });
gauge('sn-ldr', 'Module photorésistance', 'Lumière', 'VCC GND DO? AO?', 'AO', G.sun, 'lumière luminosité photorésistance ldr crépusculaire', { do: 'DO', min: 3 });
bus('sn-lux', 'Luxmètre numérique (BH1750)', 'B', 'BH1750', { w: 'VCC GND SCL SDA ADDR?', glyph: G.sun }, 'VCC', 3, 5.5, 'capteur lumière luminosité lux i2c bh1750', { z: 5000, pull: ['SCL', 'SDA'], steps: ['1 lx', '50 lx', '300 lx', '1000 lx', '20000 lx'], start: 2 });
gauge('sn-gas', 'Gaz et fumée (série MQ)', 'Gaz MQ', 'VCC GND DO=DOUT? AO=AOUT?', 'AO', G.gas, 'gaz fumée alcool co mq-2 mq-3 mq-7 mq-135', { do: 'DO', min: 4.5, z: 35, start: 0 });
gauge('sn-fire', 'Détecteur de flamme', 'Flamme', 'VCC GND DO=DOUT? AO=AOUT?', 'AO', G.flame, 'flamme feu incendie infrarouge', { do: 'DO', min: 3, start: 0 });
gauge('sn-mic', 'Détecteur de son (KY-037)', 'Son', 'AO=AOUT? GND VCC DO=DOUT?', 'AO', G.mic, 'son bruit microphone clap ky-037 ky-038', { do: 'DO', min: 3, start: 0 });
gauge('sn-rain', "Détecteur de pluie ou d'eau", 'Pluie', 'VCC GND DO? AO?', 'AO', G.rain, 'pluie eau fuite inondation niveau yl-83', { do: 'DO', min: 3, start: 0 });
gauge('sn-soil', "Humidité du sol", 'Sol', 'GND VCC AOUT', 'AOUT', G.soil, 'humidité sol terre plante arrosage capacitif', { min: 3.3, z: 1000 });

group('Capteurs : mesure');
mod('sn-div', 'Mesure de tension 0-25 V', 'B', 'Tension 25 V', { w: 'S - −', e: 'VCC - GND', glyph: [T(0, 4, 'V', 14, { bold: true })], room: 24 }, (p) => ({
  contacts: tie(p('−'), p('GND')), loads: [{ a: p('VCC'), b: p('S'), z: 30000 }, { a: p('S'), b: p('GND'), z: 7500 }],
}), { keys: 'capteur tension diviseur batterie voltmètre 25 v' });
mod('sn-acs', 'Mesure de courant (ACS712)', 'B', 'ACS712', { w: 'VCC OUT GND', e: 'IP+ - IP−', glyph: G.amp, room: 46 }, (p) => ({
  ...fed(p('VCC'), p('GND'), 4.5, 5.5), contacts: tie(p('IP+'), p('IP−')), loads: [{ a: p('VCC'), b: p('GND'), z: 500 }, { a: p('VCC'), b: p('OUT'), z: 1000 }, { a: p('OUT'), b: p('GND'), z: 1000 }],
}), { keys: 'capteur courant intensité ampère effet hall acs712' });
mod('sn-zmpt', 'Mesure de tension secteur (ZMPT101B)', 'B', 'ZMPT101B', { w: 'VCC OUT GND GND?', e: 'L - - N', glyph: G.sine }, (p) => ({
  ...fed(p('VCC'), p('GND'), 4.5, 5.5), contacts: tie(p('GND'), p('GND', 1)), loads: [{ a: p('VCC'), b: p('GND'), z: 500 }, { a: p('VCC'), b: p('OUT'), z: 1000 }, { a: p('OUT'), b: p('GND'), z: 1000 }, { a: p('L'), b: p('N'), z: 82000 }],
}), { keys: 'capteur tension alternatif 230 v secteur transformateur zmpt101b' });
mod('sn-pzem', 'Compteur d’énergie (PZEM-004T)', 'B', 'PZEM-004T', { w: '5V RX TX GND', e: 'L N CT CT', glyph: [T(0, 3.5, 'kWh', 11, { bold: true })], room: 34 }, (p) => ({
  ...fed(p('5V'), p('GND'), 4.5, 5.5), loads: [{ a: p('5V'), b: p('GND'), z: 500 }, { a: p('L'), b: p('N'), z: 100000 }, { a: p('CT'), b: p('CT', 1), z: 10 }],
}), { keys: 'capteur énergie puissance tension courant modbus pzem' });
bus('sn-ina', 'Courant et tension DC (INA219)', 'B', 'INA219', { w: 'VCC GND SCL SDA', e: 'VIN+ - VIN−', glyph: G.amp, room: 32 }, 'VCC', 3, 5.5, 'capteur courant tension puissance continu i2c ina219', { z: 5000, pull: ['SCL', 'SDA'], sim: (p) => ({ contacts: [{ a: p('VIN+'), b: p('VIN−'), ch: -1, z: 0.1 }] }) });
mod('sn-load', 'Cellule de charge (jauge)', 'B', 'Cellule', { w: 'E+ E− A− A+', glyph: G.scale }, (p) => ({
  by: 'level', steps: ['0 g', '100 g', '500 g', '1000 g', '5000 g'], start: 0,
  loads: [[p('E+'), p('A+')], [p('E+'), p('A−')], [p('E−'), p('A+')], [p('E−'), p('A−')]].map(([a, b]) => ({ a, b, z: 1000 })),
}), { keys: 'capteur poids balance jauge de contrainte pesage force' });
bus('sn-hx', 'Amplificateur de pesage (HX711)', 'B', 'HX711', { w: 'E+ E− A− A+ B−? B+?', e: 'GND DT SCK VCC', glyph: [P('M-9 -11L9 0L-9 11Z')], room: 26 }, 'VCC', 2.7, 5.5, 'capteur poids balance convertisseur hx711 cellule de charge', { sim: (p) => ({ loads: [{ a: p('E+'), b: p('VCC'), z: 10 }], contacts: tie(p('E−'), p('GND')) }) });
bus('sn-mpu', 'Accéléromètre et gyroscope (MPU6050)', 'B', 'MPU6050', { w: 'VCC GND SCL SDA XDA? XCL? AD0? INT?', glyph: G.axes }, 'VCC', 3, 5.5, 'capteur accélération inclinaison gyroscope i2c mpu6050', { pull: ['SCL', 'SDA'], steps: ['X 0° · Y 0°', 'X 30° · Y 0°', 'X −30° · Y 0°', 'X 0° · Y 45°', 'X 0° · Y −45°'] });
bus('sn-tc', 'Thermocouple K (MAX6675)', 'B', 'MAX6675', { w: 'GND VCC SCK CS SO', e: 'T− T+', glyph: G.couple, room: 34 }, 'VCC', 3, 5.5, 'capteur température four thermocouple spi max6675 max31855', { steps: ['20 °C', '100 °C', '250 °C', '600 °C', '1000 °C', 'Coupé'] });
mod('sn-flow', "Débitmètre d'eau (YF-S201)", 'B', 'Débit', { w: 'VCC GND OUT', glyph: G.flow }, (p) => ({ ...fed(p('VCC'), p('GND'), 4.5, 24, 1000), by: 'toggle', contacts: logic(p('OUT'), p('VCC'), p('GND'), true) }), { keys: 'capteur débit eau impulsions turbine yf-s201' });
detect('sn-vib', 'Détecteur de vibration (SW-420)', 'Vibration', 'VCC GND DO', 'VCC', 'DO', true, 3.3, 5.5, G.shake, 'vibration choc sw-420');
detect('sn-tilt', "Détecteur d'inclinaison", 'Inclinaison', 'GND VCC OUT', 'VCC', 'OUT', true, 3, 5.5, G.tilt, 'inclinaison bille basculement');
gauge('sn-heart', 'Pouls (fréquence cardiaque)', 'Pouls', 'GND VCC OUT', 'OUT', G.heart, 'pouls coeur cardiaque santé', { min: 3 });
bus('sn-color', 'Capteur de couleur (TCS34725)', 'B', 'TCS34725', { w: 'VIN GND 3V3? SCL SDA INT? LED?', glyph: G.rgb }, 'VIN', 3.3, 5.5, 'capteur couleur lumière rvb rgb tri i2c tcs34725', { z: 5000, pull: ['SCL', 'SDA'], steps: ['Rouge', 'Vert', 'Bleu', 'Jaune', 'Blanc', 'Noir'] });
bus('sn-gps', 'Récepteur GPS (NEO-6M)', 'B', 'GPS', { w: 'VCC RX TX GND PPS?', glyph: G.pin }, 'VCC', 3, 5.5, 'capteur position localisation satellite vitesse heure série neo-6m neo-7m neo-8m', { z: 100 });
bus('sn-rtc', 'Horloge temps réel (DS3231, DS1307)', 'B', 'Horloge RTC', { w: 'GND VCC SDA SCL SQW?', glyph: G.clock }, 'VCC', 3.3, 5.5, 'horloge heure date rtc i2c ds3231 ds1307', { pull: ['SDA', 'SCL'] });
bus('sn-ads', 'Convertisseur analogique (ADS1115)', 'B', 'ADS1115', { w: 'VDD GND SCL SDA ADDR? ALRT?', e: 'A0? A1? A2? A3?', glyph: [P('M-11 -9H2L11 0L2 9H-11Z'), T(-3, 3.5, 'A/N', 9)], room: 32 }, 'VDD', 2, 5.5, 'convertisseur analogique numérique 16 bits i2c ads1115', { z: 5000, pull: ['SCL', 'SDA'] });

/* ───────────────────────── Préactionneurs ───────────────────────── */
group('Préactionneurs : relais');
/** Module à relais optocouplé : un cavalier choisit le niveau qui l'enclenche. */
const relays = (n: number) => {
  const many = n > 1, k = (i: number, s: string) => (many ? `${s}${i + 1}` : s), idx = Array.from({ length: n }, (_, i) => i);
  const w = ['VCC', 'GND', ...idx.map((i) => k(i, 'IN'))], e = idx.flatMap((i) => [k(i, 'NO'), k(i, 'COM'), k(i, 'NC')]);
  const mid = (3 * n - 1) * 10, y = (i: number, j: number) => (3 * i + j) * ROW - mid;
  const glyph = idx.flatMap((i): Prim[] => [
    P(`M25 ${y(i, 0)}H10M25 ${y(i, 2)}H10M25 ${y(i, 1)}H-12`), P(`M-12 ${y(i, 1)}L11 ${y(i, 2) - 1}`, { st: 'off', pos: i }), P(`M-12 ${y(i, 1)}L11 ${y(i, 0) + 1}`, { st: 'on', pos: i }),
    C(-25, (i + 2) * ROW - mid, 3, { w: 1.2, st: 'off', pos: i }), C(-25, (i + 2) * ROW - mid, 3, { w: 1.2, st: 'on', pos: i, fill: '#e0202b' }),
  ]);
  mod(`el-rel${n}`, many ? `Module ${n} relais` : 'Module relais', 'K', many ? `${n} relais` : 'Relais', { w: w.join(' '), e: e.map((x) => (/^COM/.test(x) ? x : `${x}?`)).join(' '), glyph, room: 58 }, (p) => ({
    feed: { p: p('VCC'), m: p('GND'), min: 4.5, max: 5.5 },
    gates: idx.map((i) => ({ a: p(k(i, 'IN')), b: p('GND'), on: 2, low: [p('VCC'), p(k(i, 'IN'))] })),
    loads: [{ a: p('VCC'), b: p('GND'), z: 1000 }, ...idx.flatMap((i) => [{ a: p('VCC'), b: p(k(i, 'IN')), z: 2000, trig: 'L' as const }, { a: p(k(i, 'IN')), b: p('GND'), z: 2000, trig: 'H' as const }])],
    contacts: idx.flatMap((i) => [cNO(p(k(i, 'NO')), p(k(i, 'COM')), { when: [i + 1], ch: i }), cNC(p(k(i, 'NC')), p(k(i, 'COM')), { when: [i + 1] })]),
  }), { keys: `relais module ${n} voie${many ? 's' : ''} 5 v optocoupleur jqc3f srd interface puissance`, params: ['trig'], defaults: { trig: 'L' } });
};
relays(1); relays(2); relays(4); relays(8);
mod('el-ssr', 'Module relais statique (G3MB-202P)', 'K', 'Relais statique', { w: 'DC+ DC− CH1', e: 'L - T', glyph: [P('M-9 -9L9 0V-9L-9 0ZM-9 9L0 0L9 9Z', w1), P('M0 -14V-5M0 5V14')], room: 30 }, (p) => ({
  feed: { p: p('DC+'), m: p('DC−'), min: 4.5, max: 5.5 }, gates: [{ a: p('CH1'), b: p('DC−'), on: 2, low: [p('DC+'), p('CH1')] }],
  loads: [{ a: p('DC+'), b: p('DC−'), z: 1000 }, { a: p('DC+'), b: p('CH1'), z: 2000, trig: 'L' }, { a: p('CH1'), b: p('DC−'), z: 2000, trig: 'H' }], contacts: [cNO(p('L'), p('T'), { when: [1], ch: 0 })],
}), { keys: 'relais statique ssr module triac silencieux g3mb 230 v', params: ['trig'], defaults: { trig: 'L' } });
add('el-k5', 'Relais 5 V (bobine et inverseur)', 'KA', [P('M-60 0V20M-60 40V60'), box(-78, 20, 36, 20), D('M-42 30H32'), P('M0 0V20H25M40 0V20M40 40V60'), P('M40 40L22 17', { st: 'off' }), P('M40 40V20', { st: 'on' })],
  [opt(top(0, 'NC')), opt(top(40, 'NO')), bot(40, 'COM'), top(-60, 'A1'), bot(-60, 'A2')], {
    keys: 'relais miniature circuit imprimé srd-05vdc songle', params: ['un'], defaults: { un: 5 },
    sim: { contacts: [cNC(0, 2), cNO(1, 2)], by: 'slave', coil: { a: 3, b: 4, type: 'coil' }, loads: [{ a: 3, b: 4, z: 70 }], role: 'coil' },
  });

group('Préactionneurs : transistors et gradateurs');
const chan = (st: 'on' | 'off'): Prim => P('M4 0H12', { st, w: st === 'on' ? 3 : 1 });
mod('el-mos', 'Module MOSFET (IRF520)', 'U', 'MOSFET', { w: 'SIG VCC? GND', e: 'VIN GND V+ V−', glyph: [P('M-10 0H-3M-3 -7V7', { w: 2 }), P('M1 -8v4M1 -2v4M1 4v4', { w: 2 }), P('M1 -6H9V-12M1 6H9V12', w1), chan('on')], room: 32 }, (p) => ({
  gates: [{ a: p('SIG'), b: p('GND'), on: 2.8 }], loads: [{ a: p('SIG'), b: p('GND'), z: 10000 }],
  contacts: [cNO(p('V−'), p('GND'), { when: [1], ch: 0 }), ...tie(p('GND'), p('GND', 1)), ...tie(p('VIN'), p('V+'))],
  limits: [{ t: p('VIN'), m: p('GND'), max: 24 }],
}), { keys: 'mosfet transistor module commande puissance continu pwm irf520 ruban led' });
mod('el-uln', 'Driver ULN2003 (moteur 28BYJ-48)', 'U', 'ULN2003', { w: 'IN1 IN2 IN3 IN4 − +', e: 'A B C D COM=+5V', glyph: [P('M-10 -10V10L8 0ZM11 0H16'), C(10, 0, 2, w1)], room: 32 }, (p) => ({
  feed: { p: p('+'), m: p('−'), min: 5, max: 12 }, gates: [1, 2, 3, 4].map((i) => ({ a: p(`IN${i}`), b: p('−'), on: 2 })),
  loads: [1, 2, 3, 4].map((i) => ({ a: p(`IN${i}`), b: p('−'), z: 10000 })), contacts: [...['A', 'B', 'C', 'D'].map((n, i) => cNO(p(n), p('−'), { when: [i + 1], z: 4 })), ...tie(p('+'), p('COM'))],
}), { keys: 'driver darlington pas à pas uln2003 28byj-48' });
mod('el-dim', 'Gradateur secteur (triac)', 'U', 'Gradateur AC', { w: 'VCC GND Z-C PSM', e: 'AC-L=L_IN AC-N=N_IN L=L_OUT N=N_OUT', glyph: [P('M-14 0a7 7 0 0 1 7 -7V0H0a7 7 0 0 0 7 7V0H14')], room: 34 }, (p) => ({
  ...fed(p('VCC'), p('GND'), 3, 5.5), pulse: [p('PSM')], gates: [{ a: p('PSM'), b: p('GND'), on: 2 }], loads: [{ a: p('VCC'), b: p('GND'), z: 500 }, { a: p('PSM'), b: p('GND'), z: 10000 }, { a: p('Z-C'), b: p('VCC'), z: 10000 }],
  contacts: [cNO(p('L'), p('AC-L'), { when: [1], ch: 0 }), ...tie(p('AC-N'), p('N'))],
}), { keys: 'gradateur variateur lumière dimmer triac robotdyn 230 v pwm' });
mod('el-pwm', 'Variateur de vitesse DC (PWM)', 'U', 'Variateur DC', { w: 'V+ - V−', e: 'M+ - M−', glyph: G.knob, room: 40 }, (p) => ({
  by: 'level', start: 2, contacts: [cNO(p('M−'), p('V−')), ...tie(p('V+'), p('M+'))], limits: [{ t: p('V+'), m: p('V−'), max: 40 }],
}), { keys: 'variateur moteur continu pwm potentiomètre vitesse 12 v 24 v régulateur' });
mod('el-010', 'Convertisseur PWM vers 0-10 V', 'U', 'PWM / 0-10 V', { w: 'PWM GND', e: 'VCC GND VOUT GND', glyph: [P('M-15 5V-5H-10V5H-6V-5H-1V5'), P('M3 6L15 -6')], room: 40 }, (p) => ({
  feed: { p: p('VCC'), m: p('GND'), min: 12, max: 30 }, pulse: [p('PWM')], gates: [{ a: p('PWM'), b: p('GND'), on: 2 }], rails: [{ prim: [p('VCC'), p('GND')], p: p('VOUT'), m: p('GND'), v: 5, min: 11, when: [1] }],
  loads: [{ a: p('VCC'), b: p('GND'), z: 2000 }, { a: p('PWM'), b: p('GND'), z: 10000 }, { a: p('VOUT'), b: p('GND'), z: 10000 }], contacts: [sign(p('GND')), ...tie(p('GND'), p('GND', 1), p('GND', 2))],
}), { keys: 'convertisseur pwm tension 0-10 v consigne variateur de fréquence analogique' });

group('Préactionneurs : drivers de moteur');
/** Demi-pont : la sortie est reliée au plus ou au moins de la puissance selon l'entrée. */
const half = (out: number, hi: number, lo: number, up: number[], down: number[], z = 0.5): SimContact[] => [{ a: out, b: hi, z, when: up }, { a: out, b: lo, z, when: down }];
const HB: Prim[] = [P('M-11 -12H11M-11 12H11M-11 -12V12M11 -12V12M-11 0H-6M6 0H11'), C(0, 0, 6), T(0, 3.2, 'M', 8, { bold: true })];
mod('el-l298', 'Driver double pont L298N', 'U', 'L298N', { w: 'ENA? IN1 IN2 IN3? IN4? ENB? - 5V?', e: 'OUT1 OUT2 OUT3? OUT4? - 12V GND', glyph: HB, room: 34 }, (p) => ({
  feed: { p: p('12V'), m: p('GND'), min: 5, max: 35 }, gates: ['ENA', 'IN1', 'IN2', 'ENB', 'IN3', 'IN4'].map((n) => ({ a: p(n), b: p('GND'), on: 2.3 })),
  loads: [{ a: p('5V'), b: p('GND'), z: 500 }, ...['ENA', 'ENB'].map((n) => ({ a: p('5V'), b: p(n), z: 10000 })), ...['IN1', 'IN2', 'IN3', 'IN4'].map((n) => ({ a: p(n), b: p('GND'), z: 10000 }))],
  rails: [{ prim: [p('12V'), p('GND')], p: p('5V'), m: p('GND'), v: 5, min: 7 }],
  contacts: [[1, 1, 2], [2, 1, 3], [3, 4, 5], [4, 4, 6]].flatMap(([o, en, i]) => half(p(`OUT${o}`), p('12V'), p('GND'), [en, i], [en, -i], 1.5)),
}), { keys: 'driver pont en h double moteur continu pas à pas l298n deux sens' });
mod('el-tb66', 'Driver double pont TB6612FNG', 'U', 'TB6612FNG', { w: 'PWMA AIN2 AIN1 STBY BIN1? BIN2? PWMB? GND', e: 'VM VCC GND? AO1 AO2 BO2? BO1? GND?', glyph: HB, room: 34 }, (p) => ({
  feed: { p: p('VCC'), m: p('GND'), min: 2.7, max: 5.5 }, limits: [{ t: p('VM'), m: p('GND'), max: 13.5 }],
  gates: ['STBY', 'PWMA', 'AIN1', 'AIN2', 'PWMB', 'BIN1', 'BIN2'].map((n) => ({ a: p(n), b: p('GND'), on: 1.9 })), loads: [{ a: p('VCC'), b: p('GND'), z: 2000 }, ...['STBY', 'PWMA', 'AIN1', 'AIN2', 'PWMB', 'BIN1', 'BIN2'].map((n) => ({ a: p(n), b: p('GND'), z: 200000 }))],
  contacts: [...tie(p('GND'), p('GND', 1), p('GND', 2)), ...[['AO1', 2, 3, 4], ['AO2', 2, 4, 3], ['BO1', 5, 6, 7], ['BO2', 5, 7, 6]].flatMap(([o, w, i, j]) => half(p(o as string), p('VM'), p('GND'), [1, w as number, i as number, -j], [1, w as number, -i, j as number]))],
}), { keys: 'driver pont en h double moteur continu tb6612 deux sens' });
mod('el-bts', 'Driver de puissance BTS7960 (43 A)', 'U', 'BTS7960', { w: 'RPWM LPWM R_EN=R_EN L_EN=L_EN R_IS=R_IS? L_IS=L_IS? VCC GND', e: 'B+ - B− - M+ - M−', glyph: HB, room: 34 }, (p) => ({
  feed: { p: p('VCC'), m: p('GND'), min: 4.5, max: 5.5 }, limits: [{ t: p('B+'), m: p('B−'), max: 27 }], gates: ['RPWM', 'LPWM', 'R_EN', 'L_EN'].map((n) => ({ a: p(n), b: p('GND'), on: 2 })),
  loads: [{ a: p('VCC'), b: p('GND'), z: 1000 }, ...['RPWM', 'LPWM', 'R_EN', 'L_EN'].map((n) => ({ a: p(n), b: p('GND'), z: 10000 }))],
  contacts: [...tie(p('GND'), p('B−')), ...half(p('M+'), p('B+'), p('B−'), [3, 1], [3, -1], 0.05), ...half(p('M−'), p('B+'), p('B−'), [4, 2], [4, -2], 0.05)],
}), { keys: 'driver pont en h puissance moteur continu ibt-2 bts7960 43 a deux sens' });
/** Commande d'un moteur pas à pas : bobines alimentées, sens inversé par la seconde (`dir`). */
const coils = (hi: number, lo: number, c: [number, number, number, number], on: number[], dir: number): SimContact[] => [
  { a: c[0], b: hi, z: 0.5, when: on }, { a: c[1], b: lo, z: 0.5, when: on }, ...half(c[2], hi, lo, [...on, dir], [...on, -dir]), ...half(c[3], hi, lo, [...on, -dir], [...on, dir]),
];
const STEPPER: Prim[] = [P('M-13 8H-7V3H-1V-2H5V-7H11'), tip(15, -7, 1, 0, 6)];
mod('el-a4988', 'Driver pas à pas A4988', 'U', 'A4988', { w: 'EN? MS1? MS2? MS3? RST SLP STEP DIR', e: 'VMOT GND 2B 2A 1A 1B VDD GND', glyph: STEPPER, room: 36 }, (p) => ({
  feed: { p: p('VDD'), m: p('GND'), min: 3, max: 5.5 }, limits: [{ t: p('VMOT'), m: p('GND'), max: 35 }], pulse: [p('STEP')], beats: [{ from: p('STEP'), to: [p('1A'), p('1B'), p('2A'), p('2B')] }],
  gates: [{ a: p('EN'), b: p('GND'), on: 2 }, { a: p('RST'), b: p('GND'), on: 2 }, { a: p('SLP'), b: p('GND'), on: 2 }, { a: p('DIR'), b: p('GND'), on: 2 }, { a: p('VMOT'), b: p('GND'), on: 7.5 }],
  loads: [{ a: p('VDD'), b: p('GND'), z: 1000 }, { a: p('SLP'), b: p('VDD'), z: 100000 }, { a: p('EN'), b: p('GND'), z: 100000 }, { a: p('RST'), b: p('GND'), z: 2000000 }, { a: p('DIR'), b: p('GND'), z: 100000 }, { a: p('STEP'), b: p('GND'), z: 100000 }],
  contacts: [...tie(p('GND'), p('GND', 1)), ...coils(p('VMOT'), p('GND'), [p('1A'), p('1B'), p('2A'), p('2B')], [-1, 2, 3, 5], 4)],
}), { keys: 'driver moteur pas à pas stepper a4988 imprimante 3d cnc micropas' });
mod('el-drv88', 'Driver pas à pas DRV8825', 'U', 'DRV8825', { w: 'EN? M0? M1? M2? RST SLP STEP DIR', e: 'VMOT GND B2 B1 A1 A2 FLT? GND', glyph: STEPPER, room: 36 }, (p) => ({
  feed: { p: p('VMOT'), m: p('GND'), min: 8.2, max: 45 }, pulse: [p('STEP')], beats: [{ from: p('STEP'), to: [p('A1'), p('A2'), p('B1'), p('B2')] }],
  gates: ['EN', 'RST', 'SLP', 'DIR'].map((n) => ({ a: p(n), b: p('GND'), on: 2 })), loads: ['EN', 'RST', 'SLP', 'DIR', 'STEP'].map((n) => ({ a: p(n), b: p('GND'), z: 100000 })),
  contacts: [...tie(p('GND'), p('GND', 1)), ...coils(p('VMOT'), p('GND'), [p('A1'), p('A2'), p('B1'), p('B2')], [-1, 2, 3], 4)],
}), { keys: 'driver moteur pas à pas stepper drv8825 imprimante 3d cnc micropas' });
mod('el-tb6600', 'Driver pas à pas TB6600 (4 A)', 'U', 'TB6600', { w: 'PUL+ PUL− DIR+ DIR− ENA+? ENA−?', e: 'A+ A− B+ B− VCC GND', glyph: STEPPER, room: 36 }, (p) => ({
  feed: { p: p('VCC'), m: p('GND'), min: 9, max: 42 }, pulse: [p('PUL+'), p('PUL−')], beats: ['PUL+', 'PUL−'].map((n) => ({ from: p(n), to: [p('A+'), p('A−'), p('B+'), p('B−')] })),
  gates: [{ a: p('ENA+'), b: p('ENA−'), on: 2 }, { a: p('DIR+'), b: p('DIR−'), on: 2 }], loads: ['PUL', 'DIR', 'ENA'].map((n) => ({ a: p(`${n}+`), b: p(`${n}−`), z: 330 })),
  contacts: coils(p('VCC'), p('GND'), [p('A+'), p('A−'), p('B+'), p('B−')], [-1], 2),
}), { keys: 'driver moteur pas à pas stepper tb6600 nema 17 23 cnc' });
bus('el-pca', 'Driver 16 servomoteurs (PCA9685)', 'U', 'PCA9685', { w: 'GND OE? SCL SDA VCC V+', e: Array.from({ length: 16 }, (_, i) => `S${i}=${i}?`).join(' '), glyph: [P('M-15 6V-6H-9V6H-3V-6H0V6H9V-6H12V6H15')], room: 38 }, 'VCC', 3, 5.5, 'driver servomoteurs pwm 16 voies i2c pca9685', {
  sim: (p) => {
    const out = Array.from({ length: 16 }, (_, i) => p(`S${i}`));
    return { pulse: [p('SDA')], beats: [{ from: p('SDA'), to: out }], gates: [{ a: p('SDA'), b: p('GND'), on: 2 }], contacts: out.map((o) => ({ a: o, b: p('VCC'), z: 220, when: [1] })), loads: out.map((o) => ({ a: o, b: p('GND'), z: 1e6 })) };
  },
});
mod('el-esc', 'Contrôleur de moteur brushless (ESC)', 'U', 'ESC', { w: 'BAT+ BAT− - SIG +5V=BEC_5V? GND', e: 'A - B - C', glyph: [P('M-14 5V-5H-8V5H-2V-5'), T(8, 4, '3~', 12)], room: 38 }, (p) => ({
  feed: { p: p('BAT+'), m: p('BAT−'), min: 6, max: 26 }, pulse: [p('SIG')], gates: [{ a: p('SIG'), b: p('GND'), on: 2 }], rails: [{ prim: [p('BAT+'), p('BAT−')], p: p('+5V'), m: p('GND'), v: 5, min: 6 }],
  loads: [{ a: p('SIG'), b: p('GND'), z: 10000 }], contacts: [...tie(p('BAT−'), p('GND')), { a: p('A'), b: p('BAT+'), z: 0.05, when: [1] }, { a: p('B'), b: p('BAT−'), z: 0.05, when: [1] }],
}), { keys: 'esc variateur brushless contrôleur moteur sans balais drone' });

/* ───────────────────────── Actionneurs ───────────────────────── */
group('Actionneurs');
const mot = (id: string, name: string, z: number, extra: Prim[], keys: string, min?: number) =>
  add(id, name, 'M', [P('M0 0V13M0 47V60'), C(0, 30, 17), T(0, 30, 'M', 13, { bold: true }), P('M-6 37H6M-6 40h2M-1 40h2M4 40h2', w1), ...extra], [top(0, '+'), bot(0, '−')], { keys: `moteur continu ${keys}`, sim: { loads: [{ a: 0, b: 1, z }], role: 'motordc', ...(min ? { min } : {}) } });
mot('ac-dc', 'Moteur à courant continu 3-24 V', 25, [], 'réducteur robot 6 v 12 v');
mot('ac-fan', 'Ventilateur DC', 80, [P('M22 30c5 -9 9 -9 10 -4s-4 6 -10 4c6 9 3 12 -1 11s-4 -7 1 -11', w1)], 'ventilateur refroidissement 5 v 12 v 24 v', 4);
mot('ac-pump', 'Pompe DC 12 V', 20, [P('M22 22H34M28 16L34 22L28 28', w1)], 'pompe eau arrosage 12 v', 5);
mod('ac-servo', 'Servomoteur', 'M', 'Servo', { w: 'SIG=Signal V+ GND', glyph: [C(-3, 0, 11), P('M-3 0L12 -9', { w: 3.4, st: 'off' }), P('M-3 0L12 9', { w: 3.4, st: 'on' }), C(-3, 0, 2.4, ink)] }, (p) => ({
  ...fed(p('V+'), p('GND'), 4.5, 7.4, 100), pulse: [p('SIG')], role: 'servo', gates: [{ a: p('SIG'), b: p('GND'), on: 2 }], contacts: [sign(p('GND'))],
}), { keys: 'servomoteur servo sg90 mg996 angle robot orange rouge marron' });
add('ac-step', 'Moteur pas à pas bipolaire (NEMA 17)', 'M', [P('M0 0V20M40 0V20M0 80V100M40 80V100'), box(-14, 20, 108, 60), C(70, 50, 17), T(70, 54.5, 'M', 13, { bold: true }), P('M0 20V26a4 4 0 0 1 0 8a4 4 0 0 1 0 8V46H-4M0 80V74a4 4 0 0 0 0 -8a4 4 0 0 0 0 -8V54H-4', { w: 1.4 }), P('M40 20V26a4 4 0 0 0 0 8a4 4 0 0 0 0 8V46M40 80V74a4 4 0 0 1 0 -8a4 4 0 0 1 0 -8V54', { w: 1.4 }), P('M-4 46V54M40 46V54', { w: 1.4 })],
  [top(0, 'A+'), top(40, 'B+'), bot(0, 'A−', 100), bot(40, 'B−', 100)], { keys: 'moteur pas à pas stepper nema 17 23 bipolaire cnc imprimante', sim: { loads: [{ a: 0, b: 2, z: 20 }, { a: 1, b: 3, z: 20 }], role: 'stepper' } });
mod('ac-28', 'Moteur pas à pas 28BYJ-48', 'M', '28BYJ-48', { w: 'A=Bleu B=Rose C=Jaune D=Orange COM=Rouge', glyph: [C(0, 0, 15), T(0, 4.5, 'M', 13, { bold: true })], room: 42 }, (p) => ({
  loads: ['A', 'B', 'C', 'D'].map((n) => ({ a: p('COM'), b: p(n), z: 50 })), role: 'stepper',
}), { keys: 'moteur pas à pas unipolaire 28byj-48 5 v uln2003' });
add('ac-bldc', 'Moteur brushless', 'M', [P('M0 0V20M40 0V14M80 0V20M0 20L20 32M80 20L60 32'), C(40, 40, 26), T(40, 40, 'M', 15, { bold: true }), T(40, 54, '3~', 11)], [top(0, 'A'), top(40, 'B'), top(80, 'C')], {
  keys: 'moteur sans balais brushless bldc drone esc', sim: { loads: [0, 1, 2].map((a) => ({ a, b: -1, z: 2 })), role: 'bldc' },
});
const act = (id: string, name: string, prefix: string, prims: Prim[], role: 'load' | 'sound', min: number, z: number, keys: string) =>
  add(id, name, prefix, [P('M0 0V20M0 40V60'), ...prims], [top(0, '+'), bot(0, '−')], { keys, sim: { loads: [{ a: 0, b: 1, z }], role, min } });
act('ac-valve', 'Électrovanne DC 12 V', 'YV', [box(-20, 20, 40, 20), P('M-20 40L20 20', w1), P('M20 30H30M30 22V38L46 22V38Z')], 'load', 8, 30, 'électrovanne vanne eau solénoïde 12 v 24 v');
act('ac-lock', 'Gâche ou électroaimant DC', 'YA', [box(-20, 20, 40, 20), P('M20 30h10M30 24h10v12H30z')], 'load', 4, 20, 'gâche verrou solénoïde électroaimant ventouse 5 v 12 v');
act('ac-heat', 'Élément chauffant DC', 'E', [box(-7, 20, 14, 20), P('M-7 24H7M-7 28H7M-7 32H7M-7 36H7', w1)], 'load', 4, 5, 'cartouche chauffante peltier résistance chauffage 12 v');
act('ac-buz', 'Buzzer actif', 'H', [P('M0 20H16M0 40H16M26 16V44a14 14 0 0 1 0-28')], 'sound', 2.5, 200, 'buzzer bip sonore alarme 3 v 5 v 12 v actif');
mod('ac-spk', 'Haut-parleur ou buzzer passif', 'H', 'Haut-parleur', { w: '+ −', glyph: [P('M-10 -4H-5L2 -10V10L-5 4H-10Z'), P('M6 -5a7 7 0 0 1 0 10M9 -9a12 12 0 0 1 0 18', { w: 1.4, st: 'on' })], room: 36 }, (p) => ({
  pulse: [p('+')], gates: [{ a: p('+'), b: p('−'), on: 2 }], loads: [{ a: p('+'), b: p('−'), z: 1000 }], contacts: [sign(p('−'))], role: 'sound', min: 2,
}), { keys: 'haut parleur buzzer passif son mélodie tone' });

group('Éclairage et témoins');
const RED = '#ff3b30', GREEN = '#22b84a', BLUE = '#2f7bff', AMBER = '#ffb300', ray = P('M12 26l9-5M12 33l9-5', w1);
const rays = [ray, tip(22, 20.5, 9, -5, 5), tip(22, 27.5, 9, -5, 5)];
add('el-led', 'LED', 'V', [P('M0 0V60M-9 38H9'), P('M-9 21H9L0 38Z', { fill: 'lamp' }), ...rays], [top(0, 'A'), bot(0, 'K')], {
  keys: 'diode électroluminescente voyant témoin led rouge verte', params: ['lamp'], defaults: { lamp: 'rouge' }, sim: { loads: [{ a: 0, b: 1, z: 30, diode: true, vf: 1.8 }], role: 'led' },
});
const dots = (c: string[], y: number[]): Prim[] => c.flatMap((f, i) => [C(0, y[i], 5.5, { w: 1.4, st: 'off', pos: i }), C(0, y[i], 5.5, { w: 1.4, st: 'on', pos: i, fill: f as `#${string}` })]);
mod('el-rgb', 'LED RVB (cathode commune)', 'V', 'LED RVB', { w: 'R −=− G=V B', glyph: dots([RED, GREEN, BLUE], [-16, 0, 16]), room: 24 }, (p) => ({
  role: 'led', loads: [{ a: p('R'), b: p('−'), z: 30, diode: true, vf: 1.9 }, { a: p('G'), b: p('−'), z: 30, diode: true, vf: 2.8 }, { a: p('B'), b: p('−'), z: 30, diode: true, vf: 2.8 }],
}), { keys: 'led rgb rvb couleur tricolore' });
mod('el-feu', 'Feu tricolore (module LED)', 'H', 'Feu', { w: 'R Y=J G=V GND', glyph: dots([RED, AMBER, GREEN], [-16, 0, 16]), room: 24 }, (p) => ({
  role: 'led', loads: ['R', 'Y', 'G'].map((n, i) => ({ a: p(n), b: p('GND'), z: 330, diode: true, vf: [1.9, 2, 2.8][i] })),
}), { keys: 'feu tricolore circulation led module rouge jaune vert' });
const SEG = ['M-7 -17H7', 'M8 -16V-1', 'M8 1V16', 'M-7 17H7', 'M-8 1V16', 'M-8 -16V-1', 'M-7 0H7', 'M13 17h0.1'];
mod('el-7seg', 'Afficheur 7 segments (cathode commune)', 'P', '7 segments', { w: 'A=a B=b C=c D=d E=e F=f G=g DP=dp? COM', glyph: SEG.flatMap((d, i) => [P(d, { w: 1.1, st: 'off', pos: i }), { ...P(d, { w: 4, st: 'on', pos: i }) }]), room: 44 }, (p) => ({
  role: 'led', loads: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP'].map((n) => ({ a: p(n), b: p('COM'), z: 30, diode: true, vf: 1.8 })),
}), { keys: 'afficheur 7 segments chiffre led' });
act('el-strip', 'Ruban LED 12 V', 'E', [R(-12, 20, 24, 20, { rx: 2 }), ...[-6, 0, 6].map((x) => R(x - 2, 28, 4, 4, { fill: 'ink' }))], 'load', 7, 24, 'ruban led bande éclairage 12 v 24 v');
mod('el-neo', 'Ruban LED adressable (WS2812B)', 'E', 'WS2812B', { w: '5V DIN GND', e: '5V? DOUT? GND?', glyph: [...[RED, GREEN, BLUE].map((f, i) => R(-14 + i * 10, -4, 8, 8, { st: 'on', fill: f as `#${string}`, w: 1.2 })), ...[0, 1, 2].map((i) => R(-14 + i * 10, -4, 8, 8, { st: 'off', w: 1.2 }))], room: 36 }, (p) => ({
  ...fed(p('5V'), p('GND'), 4, 5.5, 50), pulse: [p('DIN')], beats: [{ from: p('DIN'), to: [p('DOUT')] }], gates: [{ a: p('DIN'), b: p('GND'), on: 2.7 }],
  contacts: [{ a: p('DOUT'), b: p('5V'), z: 100, ch: 0, when: [1] }, ...tie(p('5V'), p('5V', 1)), ...tie(p('GND'), p('GND', 1))],
}), { keys: 'ruban led rgb adressable neopixel ws2812 ws2812b' });

/* ───────────────────────── Affichage et communication ───────────────────────── */
group('Affichage');
bus('ds-lcd', 'Écran LCD 16 × 2 I2C', 'P', 'LCD 16 × 2 I2C', { w: 'GND VCC SDA SCL', glyph: G.lcd, room: 46 }, 'VCC', 4.5, 5.5, 'écran afficheur lcd 1602 2004 i2c texte', { z: 200, pull: ['SDA', 'SCL'] });
bus('ds-oled', 'Écran OLED I2C (SSD1306)', 'P', 'OLED 0,96"', { w: 'GND VCC SCL SDA', glyph: [R(-17, -11, 34, 22, { rx: 1.5, w: 2.6 }), P('M-11 -5H3M-11 0H9M-11 5H-1', { w: 1.6 })], room: 44 }, 'VCC', 3, 5.5, 'écran afficheur oled ssd1306 sh1106 i2c graphique', { z: 250, pull: ['SDA', 'SCL'] });
bus('ds-tft', 'Écran TFT couleur SPI (ILI9341)', 'P', 'TFT SPI', { w: 'VCC GND CS RST=RESET DC MOSI SCK LED? MISO?', glyph: G.tft, room: 38 }, 'VCC', 3, 5.5, 'écran afficheur tft couleur spi ili9341 st7735 tactile', { z: 100 });
bus('ds-tm', 'Afficheur 4 chiffres (TM1637)', 'P', 'TM1637', { w: 'CLK DIO VCC GND', glyph: G.digits, room: 46 }, 'VCC', 3.3, 5.5, 'afficheur 4 chiffres horloge tm1637 7 segments', { z: 250 });
group('Communication et stockage');
bus('co-bt', 'Bluetooth série (HC-05)', 'A', 'HC-05', { w: 'EN=EN/KEY? VCC GND TXD RXD STATE?', glyph: G.blue }, 'VCC', 3.6, 6, 'bluetooth série hc-05 hc-06 sans fil', { z: 150 });
bus('co-nrf', 'Radio 2,4 GHz (nRF24L01)', 'A', 'nRF24L01', { w: 'GND VCC CE CSN SCK MOSI MISO IRQ?', glyph: G.waves }, 'VCC', 1.9, 3.6, 'radio sans fil 2,4 ghz spi nrf24l01');
bus('co-rfid', 'Lecteur RFID (RC522)', 'A', 'RC522', { w: 'SDA SCK MOSI MISO IRQ? GND RST 3V3=3.3V', glyph: G.tag, room: 46 }, '3V3', 2.5, 3.6, 'badge rfid nfc carte lecteur rc522 mfrc522 accès', { steps: ['Pas de badge', 'Badge 1', 'Badge 2', 'Badge 3'] });
bus('co-sd', 'Lecteur de carte micro SD', 'A', 'micro SD', { w: 'GND VCC MISO MOSI SCK CS', glyph: G.card }, 'VCC', 3.3, 5.5, 'carte sd mémoire enregistreur stockage spi');
bus('co-485', 'Interface RS-485 (MAX485)', 'A', 'RS-485', { w: 'RO RE DE DI', e: 'VCC B A GND', glyph: G.link, room: 42 }, 'VCC', 4.5, 5.5, 'rs485 rs-485 modbus max485 automate variateur bus');
bus('co-can', 'Interface CAN (MCP2515)', 'A', 'CAN', { w: 'INT? SCK SI SO CS GND VCC', e: 'CANH=H - CANL=L', glyph: G.link, room: 34 }, 'VCC', 4.5, 5.5, 'bus can mcp2515 automobile tja1050');
bus('co-ir', 'Récepteur infrarouge (télécommande)', 'B', 'Récepteur IR', { w: 'OUT GND VCC', glyph: G.remote, room: 32 }, 'VCC', 2.7, 5.5, 'infrarouge télécommande récepteur ky-022 vs1838b', { z: 5000, sim: () => ({ by: 'pad', pad: [['CH−', 'CH', 'CH+'], ['|◂◂', '▸▸|', '▸||'], ['−', '+', 'EQ'], ['0', '100+', '200+'], ['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9']] }) });
bus('co-mp3', 'Lecteur audio (DFPlayer Mini)', 'A', 'DFPlayer Mini', { w: 'VCC RX TX DAC_R? DAC_L? SPK_1=SPK1 GND SPK_2=SPK2', e: 'BUSY? USB−? USB+? ADKEY_2=ADKEY2? ADKEY_1=ADKEY1? IO_2=IO2? GND? IO_1=IO1?', glyph: G.note, room: 34 }, 'VCC', 3.2, 5.5, 'son audio mp3 lecteur dfplayer haut parleur', { sim: (p) => ({ contacts: tie(p('GND'), p('GND', 1)) }) });

/* ───────────────────────── Alimentations ───────────────────────── */
group('Alimentations et convertisseurs');
const potential = (id: string, name: string, tag: string, v: number, keys: string) =>
  add(id, name, tag, [C(0, 0, 3), P('M0 3V20')], [{ ...bot(0, '', 20), hide: true }], { family: 'potential', tag, tagSide: 'top', keys: `potentiel alimentation ${keys}`, sim: { src: [{ t: 0, v, ph: 0, dc: true }], link: true } });
potential('pot-5', '+5 V DC', '+5V', 5, 'usb continu 5v');
potential('pot-33', '+3,3 V DC', '+3V3', 3.3, 'continu 3.3v 3v3');
potential('pot-12', '+12 V DC', '+12V', 12, 'continu 12v');
add('pot-gnd', 'Masse (GND)', 'GND', [P('M0 0V14M-9 14H9L0 25Z')], [{ ...top(0, ''), hide: true }], { family: 'potential', tag: 'GND', keys: 'masse gnd 0v commun', sim: { src: [{ t: 0, v: 0, ph: 0, dc: true }], link: true } });
const cell = (id: string, name: string, v: number, keys: string) => add(id, name, 'G', [P('M0 0V24M0 34V60M-12 24H12'), P('M-6 29H6', { w: 3 }), P('M-12 34H12M-6 39H6', { w: 1 })], [top(0, '+'), bot(0, '−')], {
  keys: `batterie pile accumulateur ${keys}`, sim: { sec: { prim: [-1, -1], p: 0, m: 1, v, dc: true } }, params: ['usec'], defaults: { usec: v },
});
cell('g-9v', 'Pile 9 V', 9, '6lr61 9v');
cell('g-lipo', 'Accu Li-ion 3,7 V', 3.7, 'lipo 18650 3.7v lithium');
cell('g-12v', 'Batterie 12 V', 12, '12v plomb voiture solaire');
/** Convertisseur continu : une seule masse pour l'entrée et la sortie. */
const reg = (id: string, name: string, title: string, f: Face, i: [string, string], o: [string, string], v: number, x: { drop?: number; min?: number; max: number }, keys: string) =>
  mod(id, name, 'G', title, f, (p) => ({
    sec: { prim: [p(i[0]), p(i[1])], p: p(o[0]), m: p(o[1]), v, dc: true, ...(x.drop === undefined ? {} : { drop: x.drop }), ...(x.min ? { min: x.min } : {}) },
    loads: [{ a: p(i[0]), b: p(i[1]), z: 1000 }], ...(i[1] === o[1] ? {} : { contacts: tie(p(i[1]), p(o[1])) }), limits: [{ t: p(i[0]), m: p(i[1]), max: x.max }],
  }), { keys: `alimentation convertisseur ${keys}`, params: ['usec'], defaults: { usec: v } });
reg('g-buck', 'Convertisseur abaisseur (LM2596)', 'LM2596', { w: 'IN+ - IN−', e: 'OUT+ - OUT−', glyph: G.down, room: 38 }, ['IN+', 'IN−'], ['OUT+', 'OUT−'], 5, { drop: 1.5, max: 40 }, 'abaisseur buck step-down step down régulateur lm2596 mp1584');
reg('g-boost', 'Convertisseur élévateur (MT3608)', 'MT3608', { w: 'VIN+ - VIN−', e: 'VOUT+ - VOUT−', glyph: G.up, room: 38 }, ['VIN+', 'VIN−'], ['VOUT+', 'VOUT−'], 12, { min: 2, max: 24 }, 'élévateur boost step-up step up mt3608');
reg('g-78', 'Régulateur 5 V (LM7805)', '7805', { w: 'IN - GND', e: 'OUT', glyph: [T(0, 4, '5 V', 11, { bold: true })], room: 28 }, ['IN', 'GND'], ['OUT', 'GND'], 5, { drop: 2, max: 35 }, 'régulateur linéaire 7805 7812 l7805 to-220');
reg('g-1117', 'Régulateur 3,3 V (AMS1117)', 'AMS1117', { w: 'IN - GND', e: 'OUT', glyph: [T(0, 4, '3,3 V', 11, { bold: true })], room: 34 }, ['IN', 'GND'], ['OUT', 'GND'], 3.3, { drop: 1.1, max: 15 }, 'régulateur linéaire 3.3v ams1117 lm1117');
mod('g-hlk', 'Module 230 V~ / 5 V DC (HLK-PM01)', 'G', 'HLK-PM01', { w: 'L - N', e: '+Vo - −Vo', glyph: [T(-9, 0, '~', 16), T(9, 11, '=', 16), P('M-12 12L12 -12', w1)], room: 34 }, (p) => ({
  sec: { prim: [p('L'), p('N')], p: p('+Vo'), m: p('−Vo'), v: 5, dc: true }, loads: [{ a: p('L'), b: p('N'), z: 20000 }],
}), { keys: 'alimentation secteur 230 v 5 v hi-link hlk-pm01 circuit imprimé', params: ['usec'], defaults: { usec: 5 } });
mod('g-usb', 'Alimentation USB 5 V', 'G', 'USB 5 V', { e: 'VBUS GND', glyph: [R(-11, -6, 22, 12, { rx: 2 }), P('M-6 0H6', { w: 3 })], room: 34 }, (p) => ({
  sec: { prim: [-1, -1], p: p('VBUS'), m: p('GND'), v: 5, dc: true },
}), { keys: 'alimentation chargeur usb 5 v prise micro usb-c' });
mod('g-tp', 'Chargeur Li-ion (TP4056)', 'G', 'TP4056', { w: 'IN+ - - IN−', e: 'OUT+ B+ B− OUT−', glyph: [P('M-4 -11L-9 1H-1L-4 11L8 -3H0L4 -11Z')], room: 32 }, (p) => ({
  feed: { p: p('IN+'), m: p('IN−'), min: 4.5, max: 6 }, rails: [{ prim: [p('IN+'), p('IN−')], p: p('B+'), m: p('B−'), v: 4.2, min: 4.4 }], loads: [{ a: p('IN+'), b: p('IN−'), z: 1000 }],
  contacts: [...tie(p('B+'), p('OUT+')), ...tie(p('B−'), p('OUT−'), p('IN−'))],
}), { keys: 'chargeur batterie lithium li-ion tp4056 18650' });
mod('g-lvl', 'Convertisseur de niveaux 3,3 V / 5 V', 'U', '3,3 V / 5 V', { w: 'LV1? LV2? LV GND LV3? LV4?', e: 'HV1? HV2? HV GND? HV3? HV4?', glyph: G.shift, room: 40 }, (p) => ({
  gates: [1, 2, 3, 4].map((i) => ({ a: p('LV'), b: p(`LV${i}`), on: 1.5 })), beats: [1, 2, 3, 4].flatMap((i) => [{ from: p(`LV${i}`), to: [p(`HV${i}`)] }, { from: p(`HV${i}`), to: [p(`LV${i}`)] }]),
  loads: [1, 2, 3, 4].flatMap((i) => [{ a: p('LV'), b: p(`LV${i}`), z: 10000 }, { a: p('HV'), b: p(`HV${i}`), z: 10000 }, { a: p(`LV${i}`), b: p(`HV${i}`), z: 1, diode: true, vf: 0.65 }]),
  contacts: [...tie(p('GND'), p('GND', 1)), ...[1, 2, 3, 4].map((i) => cNO(p(`LV${i}`), p(`HV${i}`), { when: [i] }))],
}), { keys: 'adaptateur niveau logique 3.3v 5v bidirectionnel level shifter i2c' });

/* ───────────────────────── Composants ───────────────────────── */
group('Transistors et circuits intégrés');
/** Seuil d'une jonction, avec le courant minimal qui la commande : un simple rappel d'entrée n'y suffit pas. */
const junction = (a: number, b: number, vf: number, z: number, i: number) => ({ gates: [{ a, b, on: vf + z * i }], loads: [{ a, b, z, diode: true, vf }] });
/** Transistor bipolaire : conduit à partir de 20 µA dans sa base. */
const bjt = (id: string, name: string, npn: boolean, keys: string) =>
  add(id, name, 'V', [P('M-40 30H-13M0 0V14L-13 25M-13 35L0 46V60'), P('M-13 19V41', { w: 3 }), C(-6, 30, 18, { w: 1.2 }), npn ? tip(-1.5, 44.7, 13, 11, 7) : tip(-12, 24.2, -13, 11, 7)],
    npn ? [top(0, 'C'), term(-40, 30, 'B', 'W'), bot(0, 'E')] : [bot(0, 'C'), term(-40, 30, 'B', 'W'), top(0, 'E')], {
      keys: `transistor bipolaire ${keys}`, sim: npn
        ? { ...junction(1, 2, 0.65, 10, 2e-5), contacts: [cNO(0, 2, { when: [1], ch: 0 })] }
        : { ...junction(2, 1, 0.65, 10, 2e-5), contacts: [cNO(2, 0, { when: [1], ch: 0 })] },
    });
bjt('q-npn', 'Transistor NPN', true, 'npn bc547 bc337 2n2222 2n3904 s8050 tip120');
bjt('q-pnp', 'Transistor PNP', false, 'pnp bc557 bc327 2n2907 2n3906 tip125');
/** MOSFET à enrichissement : passant quand la tension de grille dépasse le seuil. */
const fet = (id: string, name: string, n: boolean, keys: string) =>
  add(id, name, 'V', [P(`M-40 ${n ? 40 : 20}H-19M-19 20V40`), P('M-13 18V24M-13 27V33M-13 36V42', { w: 2.6 }), P(n ? 'M-13 21H0V0M-13 39H0V60M-13 30H0V39' : 'M-13 21H0V0M-13 39H0V60M-13 30H0V21'), n ? tip(-12, 30, -1, 0, 7) : tip(-3, 30, 1, 0, 7), C(-8, 30, 19, { w: 1.2 })],
    n ? [top(0, 'D'), term(-40, 40, 'G', 'W'), bot(0, 'S')] : [bot(0, 'D'), term(-40, 20, 'G', 'W'), top(0, 'S')], {
      keys: `transistor mosfet ${keys}`, sim: n
        ? { gates: [{ a: 1, b: 2, on: 2.5 }], loads: [{ a: 1, b: 2, z: 1e5 }, { a: 2, b: 0, z: 0.1, diode: true, vf: 0.7 }], contacts: [cNO(0, 2, { when: [1], ch: 0 })] }
        : { gates: [{ a: 2, b: 1, on: 2.5 }], loads: [{ a: 2, b: 1, z: 1e5 }, { a: 0, b: 2, z: 0.1, diode: true, vf: 0.7 }], contacts: [cNO(0, 2, { when: [1], ch: 0 })] },
    });
fet('q-nmos', 'Transistor MOSFET canal N', true, 'canal n irlz44n irf540n 2n7000 ao3400');
fet('q-pmos', 'Transistor MOSFET canal P', false, 'canal p irf9540n ao3401');
add('u-opto', 'Optocoupleur (PC817)', 'U', [box(-14, 14, 88, 32), P('M0 0V60M-8 24H8L0 36ZM-8 36H8'), P('M12 27h12M12 33h12', w1), tip(27, 27, 1, 0, 6), tip(27, 33, 1, 0, 6), P('M60 0V18L44 26M44 34L60 42V60'), P('M44 20V40', { w: 3 }), tip(57.5, 40.8, 2, 1, 7)],
  [top(0, 'A'), bot(0, 'K'), top(60, 'C'), bot(60, 'E')], { keys: 'optocoupleur isolation galvanique pc817 4n35 24 v interface', sim: { ...junction(0, 1, 1.1, 20, 5e-4), contacts: [cNO(2, 3, { when: [1], ch: 0 })] } });
add('u-opt-t', 'Optotriac (MOC3021)', 'U', [box(-14, 14, 88, 32), P('M0 0V60M-8 24H8L0 36ZM-8 36H8'), P('M12 27h12M12 33h12', w1), tip(27, 27, 1, 0, 6), tip(27, 33, 1, 0, 6), P('M60 0V22M60 38V60M46 22H74M46 38H74'), P('M46 38L53 22L60 38ZM60 22L67 38L74 22Z', w1)],
  [top(0, 'A'), bot(0, 'K'), top(60, 'T2'), bot(60, 'T1')], { keys: 'optocoupleur triac moc3021 moc3041 230 v', sim: { ...junction(0, 1, 1.1, 20, 3e-3), contacts: [cNO(2, 3, { when: [1], ch: 0 })] } });
add('q-triac', 'Triac', 'V', [P('M0 0V20M0 40V60M-16 20H16M-16 40H16M8 40L16 50H40'), P('M-16 40L-8 20L0 40ZM0 20L8 40L16 20Z', { w: 1.4 })], [top(0, 'T2'), bot(0, 'T1'), term(40, 50, 'G', 'E')], {
  keys: 'triac bt136 bt139 bta16 230 v gradateur', sim: { gates: [{ a: 2, b: 1, on: 0.7 }], loads: [{ a: 2, b: 1, z: 200 }], contacts: [cNO(0, 1, { when: [1], ch: 0 })] },
});
add('q-scr', 'Thyristor', 'V', [P('M0 0V60M-9 21H9L0 38ZM-9 38H9M3 38L12 50H40')], [top(0, 'A'), bot(0, 'K'), term(40, 50, 'G', 'E')], {
  keys: 'thyristor scr tic106 redressement', sim: { gates: [{ a: 2, b: 1, on: 0.7 }], loads: [{ a: 2, b: 1, z: 200 }], contacts: [cNO(0, 1, { when: [1], ch: 0 })] },
});
add('u-aop', 'Amplificateur opérationnel', 'U', [P('M0 0H20M0 40H20M20 -20V60L80 20ZM80 20H100M50 -20V0M50 60V40'), T(29, 4, '−', 12), T(29, 44, '+', 12)], [term(0, 0, 'IN−', 'W', true), term(0, 40, 'IN+', 'W', true), term(100, 20, 'OUT', 'E', true), opt(top(50, 'V+', -20)), opt(bot(50, 'V−', 60))], {
  keys: 'ampli op aop comparateur lm358 lm393 tl072 lm741', tagSide: 'top',
});
mod('u-555', 'Temporisateur NE555', 'U', 'NE555', { w: 'GND TRIG=2_TRIG OUT=3_OUT RESET=4_RESET', e: 'VCC=VCC_8 DISCH=DISCH_7 THRES=THRES_6 CTRL=CTRL_5?', room: 20, glyph: [] }, (p) => fed(p('VCC'), p('GND'), 4.5, 16, 2000), { keys: 'timer temporisateur oscillateur ne555 circuit intégré' });
defs[defs.length - 1].prims = defs[defs.length - 1].prims.map((q) => (q.k === 't' && q.s === 'GND' ? { ...q, s: '1 GND' } : q));

group('Diodes et composants passifs');
const two = (id: string, name: string, prefix: string, prims: Prim[], t: [string, string], keys: string, sim?: Sim, x: Extra = {}) => add(id, name, prefix, prims, [top(0, t[0]), bot(0, t[1])], { keys, ...(sim ? { sim } : {}), ...x });
two('d-zen', 'Diode Zener', 'V', [P('M0 0V60M-9 21H9L0 38ZM-9 38H9V33')], ['A', 'K'], 'zener régulation protection 5,1 v', { loads: [{ a: 0, b: 1, z: 1, diode: true, vf: 0.7 }, { a: 1, b: 0, z: 5, diode: true, vf: 5.1 }], role: 'passive' });
two('d-sch', 'Diode Schottky', 'V', [P('M0 0V60M-9 21H9L0 38ZM-9 43H-5V38H5V33H9')], ['A', 'K'], 'schottky roue libre 1n5819 sr560', { loads: [{ a: 0, b: 1, z: 0.1, diode: true, vf: 0.3 }], role: 'passive' });
two('d-pho', 'Photodiode', 'V', [P('M0 0V60M-9 21H9L0 38ZM-9 38H9'), P('M21 17l-8 5M21 25l-8 5', w1), tip(11, 23.2, -8, 5, 5), tip(11, 31.2, -8, 5, 5)], ['A', 'K'], 'photodiode lumière infrarouge', { loads: [{ a: 0, b: 1, z: 1, diode: true, vf: 0.6 }], role: 'passive' });
const res = [P('M0 0V16M0 44V60'), R(-6, 16, 12, 28)];
const vary = (z: number[]): SimContact[] => z.map((r, pos) => ({ a: 0, b: 1, z: r, pos }));
two('r-ldr', 'Photorésistance (LDR)', 'R', [...res, P('M22 12l-9 6M22 22l-9 6', w1), tip(11, 19.3, -9, 6, 5), tip(11, 29.3, -9, 6, 5)], ['1', '2'], 'photorésistance lumière ldr gl5528 crépusculaire', { contacts: vary([200000, 50000, 10000, 3000, 500]), by: 'level', steps: ['Nuit', 'Sombre', 'Intérieur', 'Clair', 'Plein jour'] });
two('r-ntc', 'Thermistance (CTN)', 'R', [...res, P('M-16 46H-10L10 14', w1), T(-19, 40, 't°', 9)], ['1', '2'], 'thermistance ntc ctn température 10k', { contacts: vary([32650, 10000, 3600, 1480, 680]), by: 'level', steps: ['0 °C', '25 °C', '50 °C', '75 °C', '100 °C'], start: 1 });
two('c-pol', 'Condensateur polarisé', 'C', [P('M0 0V26M0 33V60'), R(-12, 26, 24, 5), P('M-12 35H12', { w: 4 })], ['+', '−'], 'condensateur chimique électrolytique filtrage découplage');
two('x-qz', 'Quartz', 'Y', [P('M0 0V20M0 40V60M-10 20H10M-10 40H10'), R(-10, 25, 20, 10)], ['1', '2'], 'quartz oscillateur horloge 16 mhz cristal');
