import type { Plc, Prim, Sim, SymbolDef, Term } from '../model/types';
import { textWidth } from '../model/geom';
import { C, cNO, P, R, shelf, T, type Extra } from './dsl';

/**
 * SIMATIC S7-1200 : unités centrales, modules d'extension et accessoires. Bornes et communs relevés dans les
 * schémas de raccordement du manuel système Siemens.
 */
const { add, group, defs } = shelf('elec');
export const S7: SymbolDef[] = defs;
export const S7_CPU = 'S7-1200 : unités centrales', S7_MOD = 'S7-1200 : modules et accessoires', S7_PART = 'S7-1200 en plusieurs folios';

/** Bornes voisines, réunies sous une légende. */
type Group = [caption: string, pins: string];
interface Card {
  /** Nom et sous-titre, au milieu de l'appareil. */
  title: string; line?: string;
  /** Connecteurs du haut et du bas ; `null` laisse un emplacement vide. */
  top: (Group | null)[]; low?: (Group | null)[];
  /** Ports réseau, en bas à gauche. */
  ports?: string;
  led?: string;
}
interface Io { di?: Record<string, string>; dq?: Record<string, string>; ai?: [string, string][]; aq?: [string, string, boolean?][] }
type Pin = (name: string, nth?: number) => number;

/** `n` adresses à partir de `I0.0`. */
const bits = (l: string, from: string, n: number) => { const [b, i] = from.split('.').map(Number); return Array.from({ length: n }, (_, k) => `${l}${b + ((i + k) >> 3)}.${(i + k) % 8}`).join(' '); };

/**
 * Appareil vu de face : connecteurs en haut et en bas, une borne tous les 40 u. `need` : nombre de bornes d'alimentation, en tête, à raccorder.
 */
function card(id: string, name: string, c: Card, need: number, io: Io, sim: (p: Pin) => Partial<Sim>, x: Extra = {}) {
  const row = (g: (Group | null)[] = []) => {
    let i = 0;
    const pins: { n: string; i: number }[] = [], caps: { s: string; a: number; b: number }[] = [];
    for (const e of g) {
      if (!e) { i++; continue; }
      const l = e[1].split(' '), a = i;
      for (const n of l) pins.push({ n, i: i++ });
      if (e[0]) caps.push({ s: e[0], a, b: i - 1 });
    }
    return { pins, caps, n: i };
  };
  const up = row(c.top), low = row(c.low), ports = (c.ports ?? '').split(' ').filter(Boolean);
  const n = Math.max(up.n, low.n + (ports.length ? ports.length + 1 : 0)), W = (n - 1) * 40, off = (n - low.n) * 40, deep = low.n > 0 || ports.length > 0, H = deep ? 140 : 100, y0 = up.n ? 20 : 46, y1 = deep ? 120 : 94;
  const terms: Term[] = [
    ...up.pins.map((p, i) => ({ x: p.i * 40, y: 0, n: p.n, dir: 'N' as const, hide: true, ...(i < need ? {} : { opt: true }) })),
    ...low.pins.map((p) => ({ x: off + p.i * 40, y: H, n: p.n, dir: 'S' as const, hide: true, opt: true })),
    ...ports.map((p, i) => ({ x: i * 40, y: H, n: p, dir: 'S' as const, hide: true, opt: true })),
  ];
  const names = terms.map((t) => t.n);
  const at: Pin = (m, nth = 0) => {
    const i = names.reduce<number[]>((a, q, j) => (q === m ? [...a, j] : a), [])[nth];
    if (i === undefined) throw new Error(`${id} : borne ${m} absente`);
    return i;
  };
  const list = (r?: Record<string, string>) => Object.entries(r ?? {}).flatMap(([m, l]) => l.split(' ').map((q): [number, number] => [at(q), at(m)]));
  const di = list(io.di), dq = list(io.dq), more = sim(at);
  const plc: Plc = {
    ...more.plc, ...(di.length ? { di } : {}), ...(dq.length ? { dq: dq.map(([t], ch) => [t, ch] as [number, number]) } : {}),
    ...(io.ai ? { ai: io.ai.map(([a, m]) => [at(a), at(m)] as [number, number]) } : {}), ...(io.aq ? { aq: io.aq.map(([a, m, ma]) => ({ t: at(a), m: at(m), ...(ma ? { ma } : {}) })) } : {}),
  };
  const mid = W / 2, tw = Math.max(textWidth(c.title, 12), textWidth(c.line ?? '', 10)), inside = W > tw + 190, ym = 66;
  const cap = (g: { s: string; a: number; b: number }, x0: number, y: number, dy: number): Prim[] => {
    const a = x0 + g.a * 40, b = x0 + g.b * 40;
    return [...(b > a ? [P(`M${a - 8} ${y - dy * 3}V${y}H${b + 8}v${-dy * 3}`, { w: 0.8 })] : []), T((a + b) / 2, y + (dy > 0 ? 9.5 : -3.5), g.s, 8.5)];
  };
  return add(id, name, 'A', [
    R(-16, y0, W + 32, y1 - y0, { rx: 3 }),
    P([...up.pins.map((p) => `M${p.i * 40} 0V20`), ...low.pins.map((p) => `M${off + p.i * 40} ${y1}V${H}`), ...ports.map((_, i) => `M${i * 40} ${y1}V${H}`)].join('')),
    ...up.pins.map((p, i) => T(p.i * 40, 32, p.n, 9, { pin: i })),
    ...low.pins.map((p, i) => T(off + p.i * 40, y1 - 5, p.n, 9, { pin: up.pins.length + i })),
    ...up.caps.flatMap((g) => cap(g, 0, 39, 1)), ...low.caps.flatMap((g) => cap(g, off, y1 - 17, -1)),
    ...ports.flatMap((p, i) => [R(i * 40 - 9, y1 - 16, 18, 13, { w: 1.2 }), P(`M${i * 40 - 4} ${y1 - 3}v-4h8v4`, { w: 1 }), T(i * 40, y1 - 20, p, 8.5, { pin: up.pins.length + low.pins.length + i })]),
    ...(ports.length ? [T(ports.length * 40 - 26, y1 - 6, 'PROFINET', 8, { anchor: 'start' })] : []),
    T(mid, c.line ? ym : ym + 6, c.title, 12, { bold: true }), ...(c.line ? [T(mid, ym + 13, c.line, 10)] : []),
    ...(c.led ? [C(-4, ym - 1, 3, { fill: 'lamp', w: 1.2 }), T(4, ym + 2.2, c.led, 8.5, { anchor: 'start' })] : []),
  ], terms, {
    keys: 'siemens simatic s7 1200 automate api plc', ...x, ...(inside ? { tagBox: { x: mid - tw / 2 - 10, y: ym - 14, w: tw + 20, h: 32 } } : {}),
    defaults: { lamp: 'vert', ...x.defaults },
    sim: {
      ...(dq.length ? { by: 'multi' as const } : {}), ...more, plc,
      contacts: [...dq.map(([t, m], ch) => cNO(m, t, { ch })), ...(more.contacts ?? [])],
      loads: [...di.map(([t, m]) => ({ a: t, b: m, z: 6000 })), ...(more.loads ?? [])],
    },
  });
}

/** Façade simplifiée pour la bibliothèque. */
const face = (a: string, b: string, w = 96): Prim[] => [
  R(0, 0, w, 78, { rx: 3 }), P(`M0 15H${w}M0 63H${w}`, { w: 1.2 }), P(Array.from({ length: Math.floor((w - 8) / 8) }, (_, i) => `M${8 + i * 8} 5v5M${8 + i * 8} 68v5`).join(''), { w: 1.4 }),
  T(w / 2, 40, a, w > 60 ? 17 : 13, { bold: true }), T(w / 2, 54, b, w > 60 ? 12 : 10),
];

/* ───────────────────────── Unités centrales ───────────────────────── */
group(S7_CPU);
const POWER = { ac: { p: 0, m: 1, min: 85, max: 264, ac: true }, dc: { p: 0, m: 1, min: 20.4, max: 28.8 } } as const;
/** Alimentation d'une UC : le réseau ou le 24 V, et la sortie 24 V pour les capteurs. */
const feed = (ac: boolean): Pick<Sim, 'feed' | 'rails' | 'contacts' | 'loads'> => (ac
  ? { feed: POWER.ac, rails: [{ prim: [0, 1], p: 3, m: 4, v: 24, dc: true, min: 85, ac: true }], loads: [{ a: 0, b: 1, z: 2000 }] }
  : { feed: POWER.dc, contacts: [{ a: 0, b: 3, ch: -1, z: 0.5 }, { a: 1, b: 4, ch: -1 }], loads: [{ a: 0, b: 1, z: 100 }] });
const supplyPins = (ac: boolean): Group[] => [[ac ? 'Alim. 230 V AC' : 'Alim. 24 V DC', ac ? 'L1 N PE' : 'L+ M PE'], ['24 V capteurs', 'L+ M']];

const CPUS = [
  { n: '1211C', di: 6, dq: 4, ref: '211', q: 'E', rl: [4] }, { n: '1212C', di: 8, dq: 6, ref: '212', q: 'E', rl: [4, 2] },
  { n: '1214C', di: 14, dq: 10, ref: '214', q: 'G', rl: [5, 5] }, { n: '1215C', di: 14, dq: 10, ref: '215', q: 'G', rl: [5, 5] },
];
const TYPES = [{ id: 'acr', t: 'AC/DC/Relais', ac: true, relay: true, c: 'B' }, { id: 'dcd', t: 'DC/DC/DC', ac: false, relay: false, c: 'A' }, { id: 'dcr', t: 'DC/DC/Relais', ac: false, relay: true, c: 'H' }];
const span = (l: string, n: number) => `${l}0.0 à ${l}${(n - 1) >> 3}.${(n - 1) % 8}`;
for (const u of CPUS) for (const k of TYPES) {
  const big = u.n === '1215C', q = bits('Q', '0.0', u.dq).split(' ');
  const relays = Object.fromEntries(u.rl.map((len, i) => [`${i + 1}L`, q.slice(i ? u.rl[0] : 0, (i ? u.rl[0] : 0) + len).join(' ')]));
  const [lp, lm] = big ? ['4L+', '4M'] : ['3L+', '3M'];
  card(`s7-${u.n.slice(0, 4)}-${k.id}`, `CPU ${u.n} ${k.t}`, {
    title: `SIMATIC S7-1200  CPU ${u.n}`, line: `${k.t} · 6ES7 ${u.ref}-1${k.c}${u.q}40-0XB0`, led: 'RUN', ports: big ? 'P1 P2' : 'P1',
    top: [...supplyPins(k.ac), ['Entrées TOR 24 V DC, DI a', `1M ${bits('I', '0.0', Math.min(8, u.di))}`], ...(u.di > 8 ? [['DI b', bits('I', '1.0', u.di - 8)] as Group] : []), null,
      ...(big ? [['AQ 0-20 mA', '2M AQ0 AQ1'], ['AI 0-10 V', '3M AI0 AI1']] as Group[] : [['AI 0-10 V', '2M AI0 AI1'] as Group])],
    low: k.relay ? Object.entries(relays).map(([m, l]): Group => ['Sorties relais 2 A', `${m} ${l}`]) : [['Sorties transistor 24 V DC 0,5 A', `${lp} ${lm} ${q.join(' ')}`]],
  }, 3, {
    di: { '1M': bits('I', '0.0', u.di) }, dq: k.relay ? relays : { [lp]: q.join(' ') },
    ai: ['AI0', 'AI1'].map((a) => [a, big ? '3M' : '2M']), ...(big ? { aq: [['AQ0', '2M', true], ['AQ1', '2M', true]] as [string, string, boolean][] } : {}),
  }, () => ({ ...feed(k.ac), plc: { cpu: true } }), {
    keys: `siemens simatic s7 1200 s7-1200 automate programmable industriel api plc tia portal cpu ${u.n} profinet ${k.ac ? '230v' : '24v'} ${k.relay ? 'relais rly' : 'transistor'} entrées ${span('i', u.di)} sorties ${span('q', u.dq)}`,
    ref: `6ES7 ${u.ref}-1${k.c}${u.q}40-0XB0`, thumb: face(u.n, k.t),
  });
}

/* ───────────────────────── Modules ───────────────────────── */
group(S7_MOD);
/** Module à droite de la CPU. `adr` : premier octet, celui que TIA Portal propose au premier emplacement. */
const module = (id: string, name: string, ref: string, c: Omit<Card, 'title' | 'led'>, need: number, io: Io, adr: number, fed: boolean, short: string, keys: string, x: Extra = {}) => {
  const [a, ...b] = name.split(' ').slice(0, 2).join(' ').split('|');
  return card(id, `Module ${name}`, { ...c, title: id === 's7-sb1232' ? name : `S7-1200  ${name}`, line: `6ES7 ${ref}-0XB0`, ...(fed ? { led: 'DIAG' } : {}) }, need, io,
    () => ({ plc: {}, ...(fed ? { feed: POWER.dc, loads: [{ a: 0, b: 1, z: 200 }] } : {}) }), {
      ...x, keys: `siemens simatic s7 1200 s7-1200 module extension carte ${keys}`, ref: `6ES7 ${ref}-0XB0`, params: ['adr', ...(x.params ?? [])], defaults: { adr, ...x.defaults }, thumb: face([a, ...b].join(' ').replace(/^S[MB] /, ''), short, 58),
    });
};
const DI = 'Entrées 24 V DC', RL = 'Relais 2 A';
module('s7-sm1221-8', 'SM 1221 DI 8 × 24 V DC', '221-1BF32', { top: [['', 'PE'], [DI, `1M ${bits('I', '8.0', 4)}`], [DI, `2M ${bits('I', '8.4', 4)}`]] }, 0,
  { di: { '1M': bits('I', '8.0', 4), '2M': bits('I', '8.4', 4) } }, 8, false, 'DI 8', 'entrées tor sm1221 8 di');
module('s7-sm1221-16', 'SM 1221 DI 16 × 24 V DC', '221-1BH32', { top: [['', 'PE'] as Group, ...[0, 1, 2, 3].map((i): Group => [DI, `${i + 1}M ${bits('I', `${8 + (i >> 1)}.${(i % 2) * 4}`, 4)}`])] }, 0,
  { di: Object.fromEntries([0, 1, 2, 3].map((i) => [`${i + 1}M`, bits('I', `${8 + (i >> 1)}.${(i % 2) * 4}`, 4)])) }, 8, false, 'DI 16', 'entrées tor sm1221 16 di');
module('s7-sm1222-8', 'SM 1222 DQ 8 × Relais', '222-1HF32', { top: [['24 V DC', 'L+ M PE']], low: [[RL, `1L ${bits('Q', '8.0', 3)}`], [RL, `2L ${bits('Q', '8.3', 5)}`]] }, 2,
  { dq: { '1L': bits('Q', '8.0', 3), '2L': bits('Q', '8.3', 5) } }, 8, true, 'DQ 8', 'sorties relais tor sm1222 8 dq do');
module('s7-sm1223-8r', 'SM 1223 DI 8 / DQ 8 Relais', '223-1PH32', {
  top: [['24 V DC', 'L+ M PE'], null, [DI, `1M ${bits('I', '8.0', 4)}`], [DI, `2M ${bits('I', '8.4', 4)}`]], low: [[RL, `1L ${bits('Q', '8.0', 4)}`], [RL, `2L ${bits('Q', '8.4', 4)}`]],
}, 2, { di: { '1M': bits('I', '8.0', 4), '2M': bits('I', '8.4', 4) }, dq: { '1L': bits('Q', '8.0', 4), '2L': bits('Q', '8.4', 4) } }, 8, true, 'DI 8 DQ 8', 'entrées sorties relais tor sm1223 mixte');
module('s7-sm1223-8t', 'SM 1223 DI 8 / DQ 8 × 24 V DC', '223-1BH32', {
  top: [['24 V DC', 'L+ M PE'], null, [DI, `1M ${bits('I', '8.0', 4)}`], [DI, `2M ${bits('I', '8.4', 4)}`]], low: [['Sorties transistor 24 V DC 0,5 A', bits('Q', '8.0', 8)]],
}, 2, { di: { '1M': bits('I', '8.0', 4), '2M': bits('I', '8.4', 4) }, dq: { 'L+': bits('Q', '8.0', 8) } }, 8, true, 'DI 8 DQ 8', 'entrées sorties transistor tor sm1223 mixte');
module('s7-sm1223-16r', 'SM 1223 DI 16 / DQ 16 Relais', '223-1PL32', {
  top: [['24 V DC', 'L+ M PE'], null, [DI, `1M ${bits('I', '8.0', 8)}`], [DI, `2M ${bits('I', '9.0', 8)}`]], low: [0, 1, 2, 3].map((i): Group => [RL, `${i + 1}L ${bits('Q', `${8 + (i >> 1)}.${(i % 2) * 4}`, 4)}`]),
}, 2, { di: { '1M': bits('I', '8.0', 8), '2M': bits('I', '9.0', 8) }, dq: Object.fromEntries([0, 1, 2, 3].map((i) => [`${i + 1}L`, bits('Q', `${8 + (i >> 1)}.${(i % 2) * 4}`, 4)])) }, 8, true, 'DI 16 DQ 16', 'entrées sorties relais tor sm1223 mixte');
const pairs = [0, 1, 2, 3].map((i): [string, string] => [`${i}+`, `${i}−`]), AI = 'Entrées analogiques ±10 V ou 0-20 mA';
module('s7-sm1231-4', 'SM 1231 AI 4', '231-4HD32', { top: [['24 V DC', 'L+ M PE'], null, [AI, pairs.flat().join(' ')]] }, 2, { ai: pairs }, 96, true, 'AI 4', 'entrées analogiques sm1231 4-20 ma 0-10 v', { params: ['ai'], defaults: { ai: 'U' } });
module('s7-sm1234', 'SM 1234 AI 4 / AQ 2', '234-4HE32', { top: [['24 V DC', 'L+ M PE'], null, [AI, pairs.flat().join(' ')]], low: [['Sorties analogiques', '0M 0 1M 1']] }, 2,
  { ai: pairs, aq: [['0', '0M'], ['1', '1M']] }, 96, true, 'AI 4 AQ 2', 'entrées sorties analogiques sm1234 4-20 ma 0-10 v', { params: ['ai', 'aq'], defaults: { ai: 'U', aq: 'U' } });
module('s7-sb1232', 'SB 1232 AQ 1', '232-4HA30', { top: [['Sortie analogique', 'PE 0 0M']] }, 0, { aq: [['0', '0M']] }, 80, false, 'AQ 1', 'signal board carte sortie analogique sb1232 0-10 v consigne', { params: ['aq'], defaults: { aq: 'U' } });
/** Appareil sans entrée ni sortie : il s'alimente, c'est tout. */
const helper = (id: string, name: string, title: string, ref: string, c: Omit<Card, 'title' | 'line'>, sim: Partial<Sim>, f: [string, string, number], keys: string, x: Extra = {}) =>
  card(id, name, { ...c, title, line: ref }, 3, {}, () => sim, { keys: `siemens simatic s7 1200 ${keys}`, ref, thumb: face(...f), ...x });
helper('s7-pm1207', 'Alimentation PM 1207, 24 V 2,5 A', 'PM 1207', '6EP1332-1SH71', { top: [['230 V AC', 'L1 N PE']], low: [['24 V DC 2,5 A', 'L+ L+ M M']] }, {
  feed: POWER.ac, sec: { prim: [0, 1], p: 3, m: 5, v: 24, dc: true, min: 85, ac: true }, contacts: [{ a: 3, b: 4, ch: -1 }, { a: 5, b: 6, ch: -1 }], loads: [{ a: 0, b: 1, z: 800 }],
}, ['PM', '1207', 58], 'alimentation 24v continu pm1207');
helper('s7-ktp700', 'Pupitre KTP700 Basic', 'KTP700 Basic PN', '6AV2 123-2GB03-0AX0', { top: [['24 V DC', 'L+ M PE']], ports: 'P1', led: '' }, { feed: { ...POWER.dc, min: 19.2 }, loads: [{ a: 0, b: 1, z: 100 }] }, ['KTP700', 'IHM', 110], 'ihm hmi pupitre écran tactile supervision wincc profinet');
helper('s7-csm1277', 'Commutateur CSM 1277, 4 ports', 'CSM 1277', '6GK7 277-1AA10-0AA0', { top: [['24 V DC', 'L+ M PE']], ports: 'P1 P2 P3 P4' }, { feed: { ...POWER.dc, min: 19.2 }, loads: [{ a: 0, b: 1, z: 400 }] }, ['CSM', '1277', 58], 'switch réseau ethernet profinet rj45 csm1277');

/* ───────────────────────── Une CPU répartie sur plusieurs folios ───────────────────────── */
group(S7_PART);
/** Partie d'une CPU : même repère que son alimentation, qui porte la référence. */
const part = (id: string, name: string, c: Omit<Card, 'title'>, io: Io, face1: [string, string], keys: string, sim: Partial<Sim> = {}, head = false) =>
  card(id, name, { ...c, title: 'SIMATIC S7-1200' }, head ? 3 : 0, io, () => ({ ...sim, plc: { ...sim.plc, part: true } }), {
    keys: `siemens simatic s7 1200 s7-1200 cpu folio éclaté partie ${keys}`, thumb: face(...face1, head ? 58 : 96), ...(head ? {} : { family: 'slave' as const, linkTo: ['s7-p-ac', 's7-p-dc'] }),
  });
for (const ac of [true, false]) part(ac ? 's7-p-ac' : 's7-p-dc', `CPU : alimentation ${ac ? '230 V AC' : '24 V DC'}`, { line: ac ? 'CPU AC/DC/Relais' : 'CPU DC/DC', top: supplyPins(ac), ports: 'P1', led: 'RUN' }, {}, ['CPU', ac ? '230 V AC' : '24 V DC'], 'alimentation profinet', { ...feed(ac), plc: { cpu: true } }, true);
part('s7-p-di0', 'CPU : entrées I0.0 à I0.7', { line: 'Entrées TOR, DI a', top: [[DI, `1M ${bits('I', '0.0', 8)}`]] }, { di: { '1M': bits('I', '0.0', 8) } }, ['DI a', 'I0.0 à I0.7'], 'entrées tor');
part('s7-p-di1', 'CPU : entrées I1.0 à I1.5', { line: 'Entrées TOR, DI b', top: [[DI, `1M ${bits('I', '1.0', 6)}`]] }, { di: { '1M': bits('I', '1.0', 6) } }, ['DI b', 'I1.0 à I1.5'], 'entrées tor');
part('s7-p-rl', 'CPU : sorties relais Q0.0 à Q1.1', { line: 'Sorties relais, DQ', top: [], low: [[RL, `1L ${bits('Q', '0.0', 5)}`], [RL, `2L ${bits('Q', '0.5', 5)}`]] }, { dq: { '1L': bits('Q', '0.0', 5), '2L': bits('Q', '0.5', 5) } }, ['DQ', 'Relais'], 'sorties relais 1214c 1215c');
part('s7-p-rl2', 'CPU 1212C : sorties relais Q0.0 à Q0.5', { line: 'Sorties relais, DQ', top: [], low: [[RL, `1L ${bits('Q', '0.0', 4)}`], [RL, `2L ${bits('Q', '0.4', 2)}`]] }, { dq: { '1L': bits('Q', '0.0', 4), '2L': bits('Q', '0.4', 2) } }, ['DQ', '1212C'], 'sorties relais');
part('s7-p-dq', 'CPU : sorties transistor Q0.0 à Q1.1', { line: 'Sorties transistor, DQ', top: [], low: [['Sorties transistor 24 V DC 0,5 A', `3L+ 3M ${bits('Q', '0.0', 10)}`]] }, { dq: { '3L+': bits('Q', '0.0', 10) } }, ['DQ', '24 V DC'], 'sorties transistor');
part('s7-p-ai', 'CPU 1211C à 1214C : entrées analogiques', { line: 'AI', top: [['0-10 V', '2M AI0 AI1']] }, { ai: [['AI0', '2M'], ['AI1', '2M']] }, ['AI', '0-10 V'], 'entrées analogiques');
part('s7-p-an', 'CPU 1215C : entrées et sorties analogiques', { line: 'AI et AQ', top: [['AQ 0-20 mA', '2M AQ0 AQ1'], ['AI 0-10 V', '3M AI0 AI1']] }, { ai: [['AI0', '3M'], ['AI1', '3M']], aq: [['AQ0', '2M', true], ['AQ1', '2M', true]] }, ['AI AQ', '1215C'], 'entrées sorties analogiques 1215c');
