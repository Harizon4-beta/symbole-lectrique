import type { Prim, SimContact, SymbolDef, Term } from '../model/types';
import { textWidth } from '../model/geom';
import { bot, C, cNC, cNO, D, NC, P, R, shelf, T, tip, top, type Extra } from './dsl';

/**
 * Sécurité machine : modules Preventa de Schneider Electric et barrières immatérielles. Bornes relevées dans les notices
 * des modules XPS et des barrières XUSL.
 */
const { add, group, defs } = shelf('secu');
export const SAFETY: SymbolDef[] = defs;

type Group = [caption: string, pins: string];
interface Module {
  title: string; line: string;
  /** Bornes d'entrée, en haut et en bas ; « ? » : facultative. */
  up: Group[]; low: Group[];
  /** Sorties : à fermeture, à ouverture (`nc`), statique (`st`). */
  out: { n: string; is?: 'nc' | 'st' }[];
  /** Tension d'alimentation admise. */
  un?: [number, number];
  /** Voies, 0 V des sorties statiques et boucles de départ, par nom de borne. */
  ch: [string, string][]; ref?: string; neg?: boolean; go: { t: string; edge?: boolean }[];
  /** Bornes alimentées par le module : au +, et au 0 V. */
  hot: string; cold?: string;
}
const Y1 = 140, Y2 = 160;

/** Module à relais : bornes d'entrée à gauche, contacts des relais K1 et K2 à droite. */
function module(id: string, name: string, m: Module, x: Extra) {
  const row = (g: Group[]) => { let i = 0; const pins: { n: string; x: number; free: boolean }[] = [], caps: { s: string; a: number; b: number }[] = []; for (const [s, l] of g) { const a = i; for (const n of l.split(' ')) pins.push({ n: n.replace('?', ''), x: 40 * i++, free: n.endsWith('?') }); if (s) caps.push({ s, a: 40 * a, b: 40 * (i - 1) }); } return { pins, caps }; };
  const up = row(m.up), low = row(m.low), left = 40 * Math.max(up.pins.length, low.pins.length) - 40, x0 = left + 80, W = x0 + 40 * (m.out.length - 1), xk = x0 - 40;
  const outs = m.out.map((o, i) => { const [a, b] = o.n.split('-'); return { ...o, a, b, x: x0 + 40 * i }; });
  const terms: Term[] = [
    ...up.pins.map((p) => ({ ...top(p.x, p.n), hide: true, ...(p.free ? { opt: true } : {}) })), ...low.pins.map((p) => ({ ...bot(p.x, p.n, Y2), hide: true, ...(p.free ? { opt: true } : {}) })),
    ...outs.flatMap((o) => [{ ...top(o.x, o.a), hide: true, opt: true }, { ...bot(o.x, o.b, Y2), hide: true, opt: true }]),
  ];
  const at = (s: string) => { const [n, nth = '0'] = s.split('#'), i = terms.reduce<number[]>((l, t, j) => (t.n === n ? [...l, j] : l), [])[Number(nth)]; if (i === undefined) throw new Error(`${id} : borne ${s} absente`); return i; };
  const pair = (s: string): [number, number] => { const [a, b] = s.split('-'); return [at(a), at(b)]; };
  const cap = (c: { s: string; a: number; b: number }, y: number, dy: number): Prim[] => [...(c.b > c.a ? [P(`M${c.a - 8} ${y - dy * 3}V${y}H${c.b + 8}v${-dy * 3}`, { w: 0.8 })] : []), T((c.a + c.b) / 2, y + (dy > 0 ? 9.5 : -3.5), c.s, 8.5)];
  const blade = (px: number, y: number): Prim[] => [P(`M${px} ${y + 18}L${px - 10} ${y + 1}`, { st: 'off' }), P(`M${px} ${y + 18}V${y}`, { st: 'on' })];
  const path = (o: (typeof outs)[number]): Prim[] => (o.is === 'st'
    ? [P(`M${o.x} 38V66M${o.x} 90V124`), R(o.x - 9, 66, 18, 24), P(`M${o.x - 5} 73h10l-5 9zM${o.x - 5} 82h10`, { w: 1.2 })]
    : o.is === 'nc' ? [P(`M${o.x} 38V48H${o.x + 10}M${o.x} 66V124`), P(`M${o.x} 66L${o.x + 11} 43`, { st: 'off' }), P(`M${o.x} 66L${o.x + 18} 50`, { st: 'on' })]
      : [P(`M${o.x} 38V48M${o.x} 66V86M${o.x} 104V124`), ...blade(o.x, 48), ...blade(o.x, 86)]);
  const last = outs.filter((o) => !o.is).pop()!.x, coil = (y: number, s: string, to = last): Prim[] => [R(xk - 12, y - 7, 24, 14, { st: 'off' }), R(xk - 12, y - 7, 24, 14, { st: 'on', fill: '#a9e5c5' }), T(xk, y + 3.2, s, 9), D(`M${xk + 12} ${y}H${to - 6}`)];
  // Le repère s'écrit à gauche du titre : on lui garde sa place.
  const tw = Math.max(textWidth(m.title, 13), textWidth(m.line, 9.5)), mid = Math.max(left / 2, 38 + tw / 2);
  const hot = m.hot.split(' '), cold = m.cold?.split(' ') ?? [], z = { ch: -1, z: 470 }, p = at('A1'), n = at('A2'), ref = m.ref ? at(m.ref) : undefined;
  const contacts: SimContact[] = [
    ...outs.map((o) => (o.is === 'nc' ? cNC : cNO)(at(o.a), at(o.b))),
    ...hot.map((s) => cNO(at(s), p, z)), ...cold.map((s) => cNO(at(s), n, z)),
  ];
  return add(id, name, 'KS', [
    R(-16, 20, W + 32, Y1 - 20, { rx: 3 }), P([...up.pins.map((q) => `M${q.x} 0V20`), ...low.pins.map((q) => `M${q.x} ${Y1}V${Y2}`), ...outs.map((o) => `M${o.x} 0V20M${o.x} ${Y1}V${Y2}`)].join('')),
    ...terms.map((t, i) => T(t.x, t.y ? Y1 - 5 : 32, t.n, 9, { pin: i })),
    ...up.caps.flatMap((c) => cap(c, 39, 1)), ...low.caps.flatMap((c) => cap(c, Y1 - 17, -1)),
    T(mid, 80, m.title, 13, { bold: true }), T(mid, 93, m.line, 9.5), C(0, 46, 3, { fill: 'lamp', w: 1.2 }),
    ...coil(57, 'K1', outs.find((o) => o.is === 'nc')?.x), ...coil(95, 'K2'), ...outs.flatMap(path),
  ], terms, {
    tagBox: { x: mid - tw / 2 - 8, y: 66, w: tw + 16, h: 32 }, ...x,
    keys: `sécurité machine safety relais arrêt urgence protecteur ${x.keys ?? ''}`, defaults: { lamp: 'vert', ...x.defaults },
    sim: {
      contacts, feed: { p, m: n, min: m.un?.[0] ?? 20.4, max: m.un?.[1] ?? 26.4, ac: true }, role: 'passive',
      loads: [{ a: p, b: n, z: 240 }, ...[...m.ch.map(([, b]) => b).slice(0, m.neg ? 1 : undefined), ...m.go.map((g) => g.t.split('-')[1])].map((s) => ({ a: at(s), b: ref !== undefined && m.ch.some(([, b]) => b === s) ? ref : n, z: 4700 }))],
      safe: { ch: m.ch.map(([a, b]) => [at(a), at(b)]), ...(ref !== undefined ? { ref } : {}), ...(m.neg ? { neg: true } : {}), go: m.go.map((g) => { const [a, b] = pair(g.t); return { a, b, ...(g.edge ? { edge: true } : {}) }; }) },
    },
  });
}

/** Façade pour la bibliothèque. */
const face = (a: string, b = 'XPS'): Prim[] => [
  R(0, 0, 58, 84, { rx: 3 }), P('M0 16H58M0 68H58', { w: 1.2 }), P(Array.from({ length: 6 }, (_, i) => `M${9 + i * 8} 5v6M${9 + i * 8} 73v6`).join(''), { w: 1.4 }),
  ...(a ? [T(29, 40, b, 13, { bold: true }), T(29, 56, a, 13, { bold: true })] : [T(29, 47, b, 14, { bold: true })]),
];
const OUT = [{ n: '13-14' }, { n: '23-24' }, { n: '33-34' }], CONTACTS2: [string, string][] = [['S11', 'S12'], ['S21', 'S22']];
const LOOP = 'Contacteurs : placez leurs contacts à ouverture en série avec le bouton de départ. Le module ne repart que s’ils sont retombés.';
const OLD = 'Arrêté par Schneider, remplacé par le XPSUAF13AP.', GO = 'Départ entre S33 et S34 : au relâchement du bouton. Entre S33 et S39 : dès l’appui, ou automatique avec un pont.';

group('Modules de sécurité Preventa');
module('xps-uaf', 'Preventa XPSUAF13AP', {
  title: 'XPSUAF13AP', line: 'Preventa · 24 V AC/DC', up: [['', 'A1'], ['Voie 1', 'S11? S12'], ['Voie 2', 'S21? S22']], low: [['', 'A2'], ['', 'B2?'], ['Départ', 'Y1 Y2'], ['', 'Z1?']], out: OUT, un: [19.2, 28.8],
  ch: CONTACTS2, ref: 'B2', go: [{ t: 'Y1-Y2' }], hot: 'S11 S21 Y1',
}, {
  ref: 'XPSUAF13AP', keys: 'schneider harmony xpsu xps uaf universal barrière immatérielle ossd catégorie 4 ple préventa préventat', thumb: face('UAF'), params: ['edge'],
  note: `Arrêt d’urgence ou protecteur : un contact entre S11 et S12, l’autre entre S21 et S22.\nBarrière immatérielle : OSSD1 sur S12, OSSD2 sur S22, et B2 au 0 V de la barrière.\nDépart : bouton entre Y1 et Y2. Un pont donne un départ automatique.\n${LOOP}`,
});
module('xps-af', 'Preventa XPSAF5130', {
  title: 'XPSAF5130', line: 'Preventa · 24 V AC/DC', up: [['', 'A1'], ['Voie 1', 'S11 S12'], ['Voie 2', 'S21 S22']], low: [['', 'A2'], ['Départ', 'S33 S34? S39?']], out: OUT,
  ch: CONTACTS2, neg: true, go: [{ t: 'S33-S34', edge: true }, { t: 'S33-S39' }], hot: 'S11 S33', cold: 'S21',
}, {
  ref: 'XPSAF5130', keys: 'schneider xps af 2 canaux catégorie 4 ple interrupteur préventa préventat', thumb: face('AF'),
  note: `${OLD}\nArrêt d’urgence ou protecteur : un contact entre S11 et S12, l’autre entre S21 et S22.\n${GO}\n${LOOP}`,
});
module('xps-afl', 'Preventa XPSAFL5130 (barrières)', {
  title: 'XPSAFL5130', line: 'Preventa · 24 V AC/DC', up: [['', 'A1'], ['Voie 1', 'S11? S12'], ['Voie 2', 'S11? S22']], low: [['', 'A2'], ['Départ', 'S33 S34? S39?']], out: OUT,
  ch: [['S11', 'S12'], ['S11#1', 'S22']], ref: 'A2', go: [{ t: 'S33-S34', edge: true }, { t: 'S33-S39' }], hot: 'S11 S11#1 S33',
}, {
  ref: 'XPSAFL5130', keys: 'schneider xps afl barrière immatérielle ossd catégorie 4 ple préventa préventat', thumb: face('AFL'),
  note: `${OLD}\nBarrière immatérielle : OSSD1 sur S12, OSSD2 sur S22, et A2 au 0 V de la barrière.\nArrêt d’urgence : contacts entre S11 et S12, et entre S11 et S22.\n${GO}\n${LOOP}`,
});
module('xps-ac', 'Preventa XPSAC5121', {
  title: 'XPSAC5121', line: 'Preventa · 24 V AC/DC', up: [['', 'A1']], low: [['', 'A2'], ['', 'PE?'], ['Départ', 'Y1 Y2']], out: [...OUT, { n: 'Y43-Y44', is: 'st' }],
  ch: [], go: [{ t: 'Y1-Y2' }], hot: 'Y1',
}, {
  ref: 'XPSAC5121', keys: 'schneider xps ac arrêt urgence préventa préventat', thumb: face('AC'),
  note: `Ancien modèle, arrêté par Schneider.\nArrêt d’urgence : ses contacts coupent l’alimentation du module, sur A1 et sur A2.\nDépart : bouton entre Y1 et Y2. Un pont donne un départ automatique.\nY43-Y44 : sortie statique, pour la signalisation seulement.\n${LOOP}`,
});
group('Module de sécurité, autre marque');
module('sec-rel', 'Module de sécurité (générique)', {
  title: 'Module de sécurité', line: '2 voies · 24 V AC/DC', up: [['', 'A1'], ['Voie 1', 'S11? S12'], ['Voie 2', 'S21? S22']], low: [['', 'A2'], ['Départ', 'S33 S34']], out: [...OUT, { n: '41-42', is: 'nc' }],
  ch: CONTACTS2, ref: 'A2', go: [{ t: 'S33-S34' }], hot: 'S11 S21 S33',
}, {
  keys: 'pilz pnoz sick siemens 3sk allen bradley relais sécurité au', thumb: face('', 'SÉCU'), params: ['edge'],
  note: `Adaptez le nom des bornes à votre modèle.\nVoies : contacts entre S11 et S12, et entre S21 et S22 ; ou sorties statiques d’une barrière sur S12 et S22.\n${LOOP}`,
});

/* ───────────────────────── Barrières immatérielles ───────────────────────── */
const YS = [50, 65, 80, 95, 110];
/** Faisceaux d'un émetteur (vers la droite, depuis `x`) ou d'un récepteur (jusqu'à `x`), et l'obstacle qui les coupe. */
const beams = (x: number, out: boolean): Prim[] => {
  const a = out ? x : x - 36, b = a + 36, bar = a + 18;
  return [
    ...YS.flatMap((y): Prim[] => [P(`M${a} ${y}H${b - 5}`, { st: 'off', dash: true, w: 1.2 }), { ...tip(b, y, 1, 0, 7), st: 'off' }, P(`M${a} ${y}H${bar - 4}`, { st: 'on', dash: true, w: 1.2 })]),
    P(`M${bar} 40V120`, { st: 'on', w: 5 }),
  ];
};
const led = (x: number, y: number, out: boolean): Prim[] => [P(`M${x} ${y - 14}V${y - 7}M${x - 7} ${y - 7}h14L${x} ${y + 6}ZM${x - 7} ${y + 6}h14M${x} ${y + 6}V${y + 14}`, { w: 1.4 }), ...[-5, 2].flatMap((d) => (out ? [P(`M${x + 10} ${y + d}l9 -5`, { w: 1.1 }), tip(x + 20, y + d - 5.6, 9, -5, 5)] : [P(`M${x - 20} ${y + d - 6}l8 4.4`, { w: 1.1 }), tip(x - 10.5, y + d - 0.8, 9, 5, 5)]))];
/** Vignettes : la colonne et ses faisceaux, avec le connecteur M12 pour les XUSL. */
const column = (out: boolean, m12: boolean): Prim[] => {
  const x = out ? 0 : 44, a = out ? 18 : 0;
  return [R(x, 0, 18, 84, { rx: 3 }), T(x + 9, 47, out ? 'E' : 'R', 14, { bold: true }), ...[14, 33, 52, 71].flatMap((y): Prim[] => [P(`M${a} ${y}H${a + 34}`, { w: 1.6 }), tip(a + 43, y, 1, 0, 10)]), ...(m12 ? [P(`M${x + 9} 84v6`), C(x + 9, 96, 6)] : [])];
};
interface Pins { up: string; low: string }
/** `l` : bornes « numéro nom », le numéro de broche s'écrit au-dessus du nom. */
function curtain(id: string, name: string, w: number, title: string, line: string, pins: Pins, out: boolean, sim: (at: (n: string) => number) => SymbolDef['sim'], x: Extra) {
  const list = (s: string, y: number): Term[] => s.split(' ').map((n, i): Term => { const free = n.endsWith('?'), t = n.replace('?', '').replace('_', ' ').replace('~', '_'); return { x: 40 * i, y, n: t, dir: y ? 'S' : 'N', hide: true, ...(free ? { opt: true } : {}) }; });
  const terms = [...list(pins.up, 0), ...list(pins.low, Y2)], at = (n: string) => { const i = terms.findIndex((t) => t.n.split(' ').pop() === n); if (i < 0) throw new Error(`${id} : borne ${n} absente`); return i; };
  const mid = (w - 32) / 2;
  const names = terms.flatMap((t, i): Prim[] => {
    const [a, b] = t.n.split(' ');
    return b ? [T(t.x, t.y ? Y1 - 4 : 30, a, 8.5, { pin: i, word: 0 }), T(t.x, t.y ? Y1 - 14 : 40, b, 8.5, { pin: i, word: 1 })] : [T(t.x, t.y ? Y1 - 5 : 32, a, 9, { pin: i })];
  });
  return add(id, name, 'B', [
    R(-16, 20, w, Y1 - 20, { rx: 3 }), P(terms.map((t) => `M${t.x} ${t.y ? Y1 : 0}v20`).join('')), ...names, ...beams(out ? w - 16 : -16, out),
    ...led(out ? w - 46 : 14, 80, out), T(out ? mid - 14 : mid + 14, line ? 78 : 84, title, 11, { bold: true }), ...(line ? [T(out ? mid - 14 : mid + 14, 91, line, 9)] : []), C(w - 25, 27, 3, { fill: 'lamp', w: 1.2 }),
  ], terms, { thumb: column(out, id.startsWith('xusl')), ...x, keys: `sécurité machine barrière immatérielle barrage rideau lumineux espe aopd ${x.keys ?? ''}`, defaults: { lamp: 'vert' }, sim: { by: 'toggle', role: 'passive', ...sim(at) } });
}
const V24 = { min: 19.2, max: 28.8 }, RX = ['bi-r', 'xusl-r'];
/** Sorties statiques : du +24 V quand le faisceau est libre. */
const ossd = (at: (n: string) => number, p: string) => ['OSSD1', 'OSSD2'].map((n) => cNO(at(n), at(p), { z: 10 }));

group('Barrières immatérielles');
curtain('bi-e', 'Barrière immatérielle : émetteur', 112, 'Émetteur', '', { up: '+24V', low: '0V PE?' }, true, (at) => ({ feed: { p: at('+24V'), m: at('0V'), ...V24 }, loads: [{ a: at('+24V'), b: at('0V'), z: 300 }], light: { is: 'tx' } }), {
  family: 'slave', linkTo: RX, note: 'L’émetteur et le récepteur d’une même barrière portent le même repère.',
});
curtain('bi-r', 'Barrière immatérielle : récepteur', 152, 'Récepteur', '2 OSSD', { up: '+24V', low: 'OSSD1 OSSD2 PE? 0V' }, false, (at) => ({ feed: { p: at('+24V'), m: at('0V'), ...V24 }, loads: [{ a: at('+24V'), b: at('0V'), z: 300 }], contacts: ossd(at, '+24V'), light: { is: 'rx' } }), {
  keys: 'ossd', note: 'Ses deux sorties statiques (OSSD) donnent du 24 V tant que rien ne coupe le faisceau.\nReliez-les à un module de sécurité qui les accepte : XPSUAF ou XPSAFL.\nEn simulation, touchez l’émetteur ou le récepteur pour couper le faisceau.',
});
group('Barrières XUSL2E et XUSL4E, brochage M12');
curtain('xusl-e', 'XUSL : émetteur, M12 5 broches', 122, 'Émetteur', 'XUSL', { up: '1_+24V 2_CONF~0? 4_CONF~1?', low: '3_0V 5_FE?' }, true, (at) => ({ feed: { p: at('+24V'), m: at('0V'), ...V24 }, loads: [{ a: at('+24V'), b: at('0V'), z: 300 }, { a: at('CONF_0'), b: at('0V'), z: 10000 }, { a: at('CONF_1'), b: at('0V'), z: 10000 }], light: { is: 'tx', set: [at('CONF_0'), at('CONF_1')] } }), {
  family: 'slave', linkTo: RX, keys: 'schneider telemecanique preventa xusl2e xusl4e', note: 'CONF_0 et CONF_1 règlent la portée : l’une au 24 V, l’autre au 0 V.\nLes deux au 0 V : émetteur en test, sans faisceau.\nLes deux au 24 V : combinaison interdite.',
});
curtain('xusl-r', 'XUSL : récepteur, M12 8 broches', 192, 'Récepteur', 'XUSL', { up: '2_+24V 4_CONF~A? 5_K1~K2?', low: '1_OSSD1 3_OSSD2 6_CONF~B? 7_0V 8_FE?' }, false, (at) => ({
  feed: { p: at('+24V'), m: at('0V'), ...V24 }, contacts: ossd(at, '+24V'),
  loads: [{ a: at('+24V'), b: at('0V'), z: 300 }, ...['CONF_A', 'CONF_B', 'K1_K2'].map((n) => ({ a: at(n), b: at('0V'), z: 10000 }))], light: { is: 'rx', set: [at('CONF_A'), at('CONF_B')], edm: at('K1_K2') },
}), {
  keys: 'schneider telemecanique preventa xusl2e xusl4e ossd', note: 'Réarmement automatique : CONF_A au 24 V, CONF_B au 0 V, K1_K2 au 24 V.\nRéarmement manuel : CONF_A au 0 V, CONF_B au 24 V, K1_K2 au 24 V à travers le bouton.\nContacteurs commandés en direct : ajoutez leurs contacts à ouverture en série sur K1_K2.\nAvec un module XPS, réglez la barrière en automatique.',
});

/* ───────────────────────── Protecteurs ───────────────────────── */
group("Arrêts d'urgence et protecteurs");
/** Flèche cerclée : manœuvre positive d'ouverture. */
const positive = (x: number): Prim[] => [C(x, 6, 4.5, { w: 1 }), P(`M${x - 7} 6h11M${x + 1} 3.5l3 2.5l-3 2.5`, { w: 1 })];
const two = (id: string, name: string, actr: Prim[], from: number, keys: string, note?: string) =>
  add(id, name, 'S', [...NC(0), ...NC(40), ...actr, D(`M${from} 29H45`), ...positive(-14)], [top(0, '11'), bot(0, '12'), top(40, '21'), bot(40, '22')], { keys: `sécurité machine 2 canaux ${keys}`, sim: { contacts: [cNC(0, 1), cNC(2, 3)], by: 'toggle' }, ...(note ? { note } : {}) });
two('sec-door', 'Interrupteur de sécurité à languette', [R(-44, 20, 12, 18), P('M-52 29H-44M-52 22v14h-6v-14z', { w: 1.4 })], -32, 'porte protecteur mobile carter xcs languette clé pêne', 'Contacts fermés quand le protecteur est fermé. En simulation, touchez-le pour ouvrir le protecteur.');
two('sec-rope', 'Interrupteur à câble', [C(-36, 29, 4), P('M-40 29H-62M-62 24v10', { w: 1.4 })], -32, 'câble tirage arrêt urgence convoyeur xy2');
