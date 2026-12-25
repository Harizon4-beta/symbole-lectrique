import type { Prim, SimContact, SymbolDef, Term } from '../model/types';
import { defBox } from '../model/geom';
import {
  analog, bar, bladeNO, bot, box, C, cNC, cNO, cross, D, diamond, fuseOnBlade, linkNC, linkNO, moon, NC, NO, numIn, numOut, opt, P, PH_IN, PH_OUT,
  poles, polesSim, R, T, term, tip, top, xs, zig, type Extra,
} from './dsl';
import { ELECTRONICS } from './electronics';
import { FLUID } from './fluid';
import { S7, S7_CPU, S7_MOD, S7_PART } from './s7';
import { SAFETY } from './safety';

export interface Category { id: string; name: string; hint: string; color: string; icon: string }

export const CATEGORIES: Category[] = [
  { id: 'alim', name: 'Alimentation', hint: 'Réseau, bornes, renvois', color: '#d95f00', icon: 't-mono' },
  { id: 'prot', name: 'Protection', hint: 'Disjoncteurs, fusibles', color: '#e0202b', icon: 'q-mt3' },
  { id: 'pre', name: 'Préactionneurs', hint: 'Contacteurs, relais', color: '#7d2ae8', icon: 'km-3p' },
  { id: 'cmd', name: 'Commande', hint: 'Boutons, commutateurs', color: '#0a8f5b', icon: 'bp-no' },
  { id: 'capt', name: 'Capteurs', hint: 'Détection, mesure', color: '#0b84c6', icon: 'b-ind-no' },
  { id: 'secu', name: 'Sécurité machine', hint: 'Preventa, barrières', color: '#8a6100', icon: 'xps-uaf' },
  { id: 'act', name: 'Actionneurs', hint: 'Moteurs, vannes, vérins', color: '#3f4ad8', icon: 'm-3' },
  { id: 'sig', name: 'Signalisation', hint: 'Voyants, sonores', color: '#a87400', icon: 'h-lamp' },
  { id: 'tert', name: 'Tertiaire', hint: 'Éclairage, prises', color: '#d6336c', icon: 't-vv' },
  { id: 'elec', name: 'Automate et mesure', hint: 'S7-1200, mesure', color: '#5b6472', icon: 's7-p-ac' },
  { id: 'electro', name: 'Électronique', hint: 'Arduino, ESP32, modules', color: '#00695c', icon: 'mcu-uno' },
  { id: 'fluid', name: 'Hydraulique / Pneumatique', hint: 'Vérins, pompes, vannes', color: '#0d47a1', icon: 'fl-cyl2' },
  { id: 'plan', name: 'Implantation', hint: 'Plan architectural', color: '#00897b', icon: 'a-pc' },
];

const defs: SymbolDef[] = [];
let cat = '';
let sub = '';
const add = (id: string, name: string, prefix: string, prims: Prim[], terms: Term[], x: Extra = {}) =>
  defs.push({ id, name, cat, sub, prefix, family: 'main', prims, terms, ...x });
const group = (c: string, s: string) => { cat = c; sub = s; };

const V = 230;
const PH = [0, -120, 120];

/* ───────────────────────── Alimentation ───────────────────────── */
group('alim', 'Réseau et potentiels');
const arrival = (id: string, name: string, names: string[], keys: string) =>
  add(id, name, 'X', names.flatMap((n, i) => [C(i * 40, 14, 3), P(`M${i * 40} 17V40`), T(i * 40, 7, n, 10, { bold: true })]),
    names.map((n, i) => ({ ...bot(i * 40, n, 40), hide: true })), {
      family: 'none', keys: `arrivée réseau alimentation secteur ${keys}`,
      sim: { src: names.map((n, i) => ({ t: i, v: n[0] === 'L' ? V : 0, ph: n[0] === 'L' ? PH[+n[1] - 1 || 0] : 0 })) },
    });
arrival('src-3p', 'Arrivée 3 phases', ['L1', 'L2', 'L3'], 'triphasé 400');
arrival('src-3ppe', 'Arrivée 3 phases + PE', ['L1', 'L2', 'L3', 'PE'], 'triphasé 400 terre');
arrival('src-3pnpe', 'Arrivée 3P + N + PE', ['L1', 'L2', 'L3', 'N', 'PE'], 'triphasé neutre terre 400');
arrival('src-1pn', 'Arrivée phase + neutre', ['L', 'N'], 'monophasé 230');
arrival('src-1pnpe', 'Arrivée phase + neutre + PE', ['L', 'N', 'PE'], 'monophasé 230 terre');
const potential = (id: string, name: string, tag: string, v: number, ph: number, dc = false, keys = '') =>
  add(id, name, tag, [C(0, 0, 3), P('M0 3V20')], [{ ...bot(0, '', 20), hide: true }], {
    family: 'potential', tag, tagSide: 'top', keys: `potentiel phase ${keys}`, sim: { src: [{ t: 0, v, ph, dc }], link: true },
  });
potential('pot-l1', 'Phase L1', 'L1', V, 0);
potential('pot-l2', 'Phase L2', 'L2', V, -120);
potential('pot-l3', 'Phase L3', 'L3', V, 120);
potential('pot-n', 'Neutre N', 'N', 0, 0, false, 'neutre');
potential('pot-24', '+24 V DC', '+24V', 24, 0, true, '24v continu');
potential('pot-0', '0 V DC', '0V', 0, 0, true, 'masse commun continu');
add('pe', 'Terre (PE)', 'PE', [P('M0 0V18M-12 18H12M-8 23H8M-4 28H4')], [{ ...top(0, 'PE'), hide: true }], {
  family: 'potential', tag: 'PE', keys: 'terre masse protection', sim: { src: [{ t: 0, v: 0, ph: 0 }], link: true },
});
add('link', 'Renvoi de potentiel', 'P', [P('M0 0V10M-8 10H8V22L0 30L-8 22Z')], [{ ...top(0, ''), hide: true }], {
  family: 'potential', keys: 'renvoi folio report liaison suite flèche', sim: { link: true },
});

group('alim', 'Renvois de folio');
// La pointe suit le circuit : le fil s'arrête au départ et reprend à l'arrivée de même repère.
add('rv-out', 'Renvoi de folio : départ', 'RF', [P('M0 0V8M-9 8H9V24L0 34L-9 24Z'), tip(0, 28, 0, 1, 14)], [{ ...top(0, ''), hide: true }], {
  family: 'potential', keys: 'renvois folios report liaison suite flèche page départ vers', sim: { link: true, jump: 'out' },
});
add('rv-in', 'Renvoi de folio : arrivée', 'RF', [P('M-9 0H9V16L0 26L-9 16ZM0 26V40'), tip(0, 20, 0, 1, 14)], [{ ...bot(0, '', 40), hide: true }], {
  family: 'potential', keys: 'renvois folios report liaison suite flèche page arrivée venant provenance', sim: { link: true, jump: 'in' },
});

group('alim', 'Transformateurs et sources');
const supply = (id: string, name: string, prefix: string, inner: Prim[], out: string[], v: number, dc: boolean, keys: string) =>
  add(id, name, prefix, [P('M0 0V20M40 0V20M80 0V20M0 80V100M40 80V100'), box(-14, 20, 108, 60), ...inner],
    [top(0, 'L'), top(40, 'N'), top(80, 'PE'), bot(0, out[0], 100), bot(40, out[1], 100)], {
      keys, sim: { sec: { prim: [0, 1], p: 3, m: 4, v, dc }, loads: [{ a: 0, b: 1, z: 800 }], role: 'passive' }, params: ['usec'], defaults: { usec: v },
    });
supply('g-24', 'Alimentation 24 V DC', 'G', [P('M-14 80L94 20'), T(14, 42, '~', 18), T(68, 72, '=', 18)], ['+', '−'], 24, true, 'alimentation continu 24v redresseur découpage');
add('t-mono', 'Transformateur de commande', 'T', [
  P('M0 0V22a5 5 0 0 0 10 0a5 5 0 0 0 10 0a5 5 0 0 0 10 0a5 5 0 0 0 10 0V0'),
  P('M-2 35H42', { w: 2 }),
  P('M0 70V48a5 5 0 0 1 10 0a5 5 0 0 1 10 0a5 5 0 0 1 10 0a5 5 0 0 1 10 0V70'),
], [top(0, '1'), top(40, '2'), bot(0, '3', 70), bot(40, '4', 70)], {
  keys: 'transfo 400/230 230/24 primaire secondaire', params: ['usec'], defaults: { usec: 24 },
  sim: { sec: { prim: [0, 1], p: 2, m: 3, v: 24 }, loads: [{ a: 0, b: 1, z: 800 }], role: 'passive' },
});
add('t-tri', 'Transformateur triphasé', 'T', [
  P('M0 0V16L22 26M40 0V22M80 0V16L58 26'), C(40, 40, 18), C(40, 64, 18), P('M22 78L0 88V100M40 82V100M58 78L80 88V100'),
  P('M34 30h12l-6 9z'), P('M40 60v8M40 68l-6 5M40 68l6 5'),
], [top(0, '1U'), top(40, '1V'), top(80, '1W'), bot(0, '2U', 100), bot(40, '2V', 100), bot(80, '2W', 100)], { keys: 'transfo triphasé triangle étoile', family: 'main' });
add('g-bat', 'Batterie', 'G', [P('M0 0V24M0 34V60M-12 24H12'), P('M-6 29H6', { w: 3 }), P('M-12 34H12M-6 39H6', { w: 1 }), T(-14, 18, '+', 11)], [top(0, '+'), bot(0, '−')], {
  keys: 'accumulateur pile source continu', sim: { sec: { prim: [-1, -1], p: 0, m: 1, v: 24, dc: true } }, params: ['usec'], defaults: { usec: 24 },
});

group('alim', 'Bornes et liaisons');
add('x-1', 'Borne', 'X', [P('M0 0V6M0 14V20'), C(0, 10, 4)], [{ ...top(0, '1'), hide: true }, { ...bot(0, '1', 20), hide: true }], {
  keys: 'bornier connexion', sim: { contacts: [cNC(0, 1)] },
});
add('x-3', 'Bornes × 3', 'X', xs(3).flatMap((x) => [P(`M${x} 0V6M${x} 14V20`), C(x, 10, 4)]), [...xs(3).map((x, i) => top(x, String(i + 1))), ...xs(3).map((x, i) => ({ ...bot(x, '', 20), hide: true, n: String(i + 1) }))].map((t) => ({ ...t, hide: true })), {
  keys: 'bornier triphasé', sim: { contacts: [cNC(0, 3), cNC(1, 4), cNC(2, 5)] },
});
add('x-pe', 'Borne de terre', 'X', [P('M0 0V6M0 14V20'), C(0, 10, 4), P('M4 10H14M14 4V16M18 6V14M22 8V12')], [{ ...top(0, 'PE'), hide: true }, { ...bot(0, 'PE', 20), hide: true }], {
  keys: 'bornier pe', sim: { contacts: [cNC(0, 1)] },
});
add('x-sec', 'Borne sectionnable', 'X', [P('M0 0V14M0 46V60'), C(0, 18, 4), C(0, 42, 4), P('M0 38L-10 22', { st: 'off' }), P('M0 38V22', { st: 'on' })], [top(0, '1'), bot(0, '1')], {
  keys: 'bornier couteau', sim: { contacts: [cNO(0, 1)], by: 'breaker' },
});
add('x-plug', 'Connecteur (fiche + prise)', 'X', [P('M0 0V22M-7 22a7 7 0 0 0 14 0M0 60V29'), R(-2, 28, 4, 12, { fill: 'ink' })], [top(0, '1'), bot(0, '1')], {
  keys: 'fiche prise connecteur mâle femelle', sim: { contacts: [cNC(0, 1)] },
});

/* ───────────────────────── Protection ───────────────────────── */
group('prot', 'Disjoncteurs');
const handle = (x = -30): Prim => P(`M${x} 23v12M${x} 29h4`);
const mechLink = (n: number, from = -26) => D(`M${from} 29H${(n - 1) * 40 - 6}`);
const mtPole = (x: number): Prim[] => [P(`M${x} 0V20`), cross(x), ...bladeNO(x), P(`M${x} 40V46h8v9h-8v2a5 5 0 0 1 0 10V80`)];
const magPole = (x: number): Prim[] => [P(`M${x} 0V20`), cross(x), ...bladeNO(x), P(`M${x} 40V54a6 6 0 0 1 0 12V80`)];
const nPole = (x: number): Prim[] => [P(`M${x} 0V20`), ...bladeNO(x), P(`M${x} 40V80`)];
const breaker = (id: string, name: string, pole: (x: number) => Prim[], n: number, neutral: boolean, keys: string, a?: string[], b?: string[]) =>
  add(id, name, 'Q', [...xs(n).flatMap((x, i) => (neutral && i === n - 1 ? nPole(x) : pole(x))), handle(), mechLink(n)],
    poles(n, 80, a ?? numIn(n, neutral), b ?? numOut(n, neutral)), { keys: `disjoncteur ${keys}`, sim: { contacts: polesSim(n), by: 'breaker' } });
breaker('q-mt1', 'Disjoncteur 1P', mtPole, 1, false, 'magnétothermique unipolaire');
breaker('q-mt1n', 'Disjoncteur 1P + N', mtPole, 2, true, 'magnétothermique phase neutre tertiaire');
breaker('q-mt2', 'Disjoncteur 2P', mtPole, 2, false, 'magnétothermique bipolaire commande');
breaker('q-mt3', 'Disjoncteur 3P', mtPole, 3, false, 'magnétothermique tripolaire', PH_IN, PH_OUT);
breaker('q-mt4', 'Disjoncteur 3P + N', mtPole, 4, true, 'magnétothermique tétrapolaire', [...PH_IN.slice(0, 3), 'N'], [...PH_OUT.slice(0, 3), 'N']);
breaker('q-mag3', 'Disjoncteur magnétique 3P', magPole, 3, false, 'magnétique seul am gv2-l', PH_IN, PH_OUT);
add('q-gv', 'Disjoncteur-moteur magnéto-thermique', 'Q', [
  ...xs(3).flatMap((x) => [P(`M${x} 0V20`), cross(x), ...bladeNO(x), P(`M${x} 40V48`), P(zig(x, 50) + `M${x} 48v2M${x} 60v4`), T(x, 77, 'I>', 9), P(`M${x} 82V100`)]),
  box(-14, 46, 108, 36), P('M-14 64H94M26 46V82M66 46V82', { w: 1 }), handle(), mechLink(3), D('M-20 29V64H-14'),
], poles(3, 100, PH_IN, PH_OUT), { keys: 'gv2 magnétothermique moteur protection', sim: { contacts: polesSim(3), by: 'breaker' } });

group('prot', 'Différentiels');
const torus = (n: number, y: number): Prim[] => [P(`M-8 ${y - 5}H${(n - 1) * 40 + 8}a5 5 0 0 1 0 10H-8a5 5 0 0 1 0-10Z`), D(`M-13 ${y}H-22V29`)];
const rcd = (id: string, name: string, n: number, mt: boolean, a: string[], b: string[]) => {
  const h = mt ? 100 : 80;
  add(id, name, 'Q', [
    ...xs(n).flatMap((x, i) => [P(`M${x} 0V20`), ...(mt ? (i < n - 1 ? [cross(x)] : []) : [C(x, 16.5, 3.5)]), ...bladeNO(x),
      mt && i < n - 1 ? P(`M${x} 40V46h8v9h-8v2a5 5 0 0 1 0 10V100`) : P(`M${x} 40V${h}`)]),
    ...torus(n, mt ? 82 : 58), handle(), mechLink(n), T(-28, (mt ? 82 : 58) + 4, 'IΔ', 10, { anchor: 'end' }),
  ], poles(n, h, a, b), { keys: `différentiel ddr 30 ma ${mt ? 'disjoncteur' : 'interrupteur'} id`, sim: { contacts: polesSim(n), by: 'breaker' } });
};
rcd('q-id2', 'Interrupteur différentiel 2P', 2, false, ['1', 'N'], ['2', 'N']);
rcd('q-id4', 'Interrupteur différentiel 4P', 4, false, ['1', '3', '5', 'N'], ['2', '4', '6', 'N']);
rcd('q-dd2', 'Disjoncteur différentiel 1P + N', 2, true, ['1', 'N'], ['2', 'N']);
rcd('q-dd4', 'Disjoncteur différentiel 3P + N', 4, true, ['1', '3', '5', 'N'], ['2', '4', '6', 'N']);

group('prot', 'Sectionnement');
const sect = (id: string, name: string, n: number, kind: 'sect' | 'inter' | 'fuse', keys: string) =>
  add(id, name, 'Q', [
    ...xs(n).flatMap((x) => [P(`M${x} 0V20M${x} 40V60`), bar(x, kind === 'inter' ? 16 : 20), ...(kind === 'inter' ? [C(x, 20, 3.2, { fill: 'paper' })] : []), ...bladeNO(x), ...(kind === 'fuse' ? fuseOnBlade(x) : [])]),
    handle(), mechLink(n),
  ], poles(n, 60, n === 1 ? ['1'] : PH_IN, n === 1 ? ['2'] : PH_OUT), { keys, sim: { contacts: polesSim(n), by: 'breaker' } });
sect('q-is3', 'Interrupteur-sectionneur 3P', 3, 'inter', 'interrupteur général coupure cadenassable');
sect('q-is4', 'Interrupteur-sectionneur 4P', 4, 'inter', 'interrupteur général coupure tétrapolaire');
sect('q-s3', 'Sectionneur 3P', 3, 'sect', 'sectionneur isolement');
sect('q-sf3', 'Sectionneur porte-fusibles 3P', 3, 'fuse', 'sectionneur fusible am gg');

group('prot', 'Fusibles et surtension');
const fuse = (x: number): Prim[] => [P(`M${x} 0V60`), R(x - 5, 18, 10, 24)];
add('f-1', 'Fusible', 'F', fuse(0), [top(0, '1'), bot(0, '2')], { keys: 'cartouche am gg', sim: { contacts: [cNO(0, 1)], by: 'breaker' } });
add('f-3', 'Fusibles 3P', 'F', xs(3).flatMap(fuse), poles(3, 60, ['1', '3', '5'], ['2', '4', '6']), { keys: 'cartouche am gg triphasé', sim: { contacts: polesSim(3), by: 'breaker' } });
add('f-pf', 'Porte-fusible 1P', 'F', [P('M0 0V20M0 40V60'), bar(0), ...bladeNO(0), ...fuseOnBlade(0)], [top(0, '1'), bot(0, '2')], { keys: 'porte fusible sectionnable', sim: { contacts: [cNO(0, 1)], by: 'breaker' } });
add('f-pa', 'Parafoudre', 'F', [P('M0 0V16M0 44V60'), R(-7, 16, 14, 28), P('M-4 20h8l-4 12z', { fill: 'ink' }), P('M0 32V44')], [top(0, 'L'), bot(0, 'PE')], { keys: 'foudre surtension' });

group('prot', 'Relais thermique');
add('f-th3', 'Relais thermique 3P', 'F', [...xs(3).map((x) => P(`M${x} 0V24h8v12h-8V60`)), box(-12, 16, 104, 28)], poles(3, 60, PH_IN, PH_OUT), {
  keys: 'surcharge moteur lrd', sim: { contacts: xs(3).map((_, i) => cNC(i, 3 + i, { ch: -1 })), by: 'thermal' },
});
const thermAct = (x: number): Prim => P(`M${x} 18v6h8v10h-8v6`);
add('f-th-nc', 'Contact thermique NC (95-96)', 'F', [...NC(), thermAct(-34), ...linkNC(-26)], [top(0, '95'), bot(0, '96')], {
  family: 'slave', linkTo: ['f-th3'], keys: 'relais thermique ouverture défaut', sim: { contacts: [cNC(0, 1)], by: 'slave' },
});
add('f-th-no', 'Contact thermique NO (97-98)', 'F', [...NO(), thermAct(-40), ...linkNO(-32)], [top(0, '97'), bot(0, '98')], {
  family: 'slave', linkTo: ['f-th3'], keys: 'relais thermique fermeture défaut', sim: { contacts: [cNO(0, 1)], by: 'slave' },
});
add('q-aux-no', 'Contact auxiliaire de disjoncteur NO', 'Q', [...NO(), cross(-30, 29), ...linkNO(-25)], [top(0, '13'), bot(0, '14')], {
  family: 'slave', linkTo: ['Q'], keys: 'auxiliaire disjoncteur of sd', sim: { contacts: [cNO(0, 1)], by: 'slave' },
});
add('q-aux-nc', 'Contact auxiliaire de disjoncteur NC', 'Q', [...NC(), cross(-24, 29), ...linkNC(-19)], [top(0, '21'), bot(0, '22')], {
  family: 'slave', linkTo: ['Q'], keys: 'auxiliaire disjoncteur of sd', sim: { contacts: [cNC(0, 1)], by: 'slave' },
});

/* ───────────────────────── Préactionneurs ───────────────────────── */
group('pre', 'Contacteurs de puissance');
const kmPoles = (id: string, name: string, n: number, keys: string) =>
  add(id, name, 'KM', [...xs(n).flatMap((x) => [...NO(x), moon(x)]), ...(n > 1 ? [D(`M-6 29H${(n - 1) * 40 - 6}`)] : [])],
    poles(n, 60, n < 3 ? numIn(n) : PH_IN, n < 3 ? numOut(n) : [...PH_OUT.slice(0, 3), '8/N']), {
      family: 'slave', linkTo: ['KM'], keys: `contacteur pôles puissance ${keys}`, sim: { contacts: polesSim(n), by: 'slave' },
    });
kmPoles('km-3p', 'Contacteur 3 pôles', 3, 'tripolaire moteur lc1');
kmPoles('km-4p', 'Contacteur 4 pôles', 4, 'tétrapolaire');
kmPoles('km-2p', 'Contacteur 2 pôles', 2, 'bipolaire');
kmPoles('km-1p', 'Contacteur 1 pôle', 1, 'unipolaire');
/** Se pose entre deux contacteurs, dans le prolongement du trait qui relie leurs pôles. `w` : longueur du symbole. */
const lock = (w: number): [Prim[], Extra] => [[D(`M-6 29H${w / 2 - 15}`), P(`M${w / 2 - 14} 24h16l-8 13z`), D(`M${w / 2 + 3} 29H${w - 6}`)], {
  family: 'none', keys: 'interverrouillage inverseur deux contacteurs sens étoile triangle', sim: { lock: [{ x: -6, y: 29 }, { x: w - 6, y: 29 }] },
}];
const [lockPrims, lockExtra] = lock(120);
add('km-vm', 'Verrouillage mécanique', '', lockPrims, [], lockExtra);

group('pre', 'Bobines');
const coilBody = (l = -20): Prim[] => [P('M0 0V20M0 40V60'), box(l, 20, 20 - l, 20)];
const coil = (id: string, name: string, prefix: string, extra: Prim[], keys: string, type: 'coil' | 'latch' | 'min' | 'blink' = 'coil', params: SymbolDef['params'] = ['un'], defaults = {}) =>
  add(id, name, prefix, [...coilBody(), ...extra], [top(0, 'A1'), bot(0, 'A2')], {
    keys: `bobine relais ${keys}`, params, defaults, tagSide: 'left', sim: { coil: { a: 0, b: 1, type }, loads: [{ a: 0, b: 1, z: 2000 }], role: 'coil' },
  });
coil('km-coil', 'Bobine de contacteur', 'KM', [], 'contacteur km');
coil('ka-coil', 'Bobine de relais auxiliaire', 'KA', [], 'relais auxiliaire ka');
coil('kt-on', 'Relais temporisé au travail', 'KT', [box(-32, 20, 12, 20), P('M-32 20l12 20M-20 20l-12 20')], 'temporisation travail retard enclenchement', 'coil', ['delay', 'un'], { delay: 5 });
coil('kt-off', 'Relais temporisé au repos', 'KT', [R(-32, 20, 12, 20, { fill: 'ink' })], 'temporisation repos retard déclenchement', 'coil', ['delay', 'un'], { delay: 5 });
coil('ka-blink', 'Relais clignotant', 'KC', [box(-34, 20, 14, 20), P('M-32 34h3v-8h4v8h3')], 'clignoteur', 'blink', ['un']);
coil('k-latch', 'Télérupteur (bobine)', 'KL', [P('M-11 34H0V26H11')], 'télérupteur bistable impulsion', 'latch', ['un']);
coil('k-mech', 'Bobine à accrochage mécanique', 'KM', [box(-34, 20, 14, 20), P('M-20 20L-34 30L-20 40')], 'verrouillage accrochage rémanence', 'latch', ['un']);

group('pre', 'Contacts auxiliaires');
const aux = (id: string, name: string, prims: Prim[], terms: Term[], contacts: ReturnType<typeof cNO>[], keys: string, linkTo = ['KM', 'KA', 'KT', 'KC', 'KL'], prefix = 'KM') =>
  add(id, name, prefix, prims, terms, { family: 'slave', linkTo, keys: `contact auxiliaire ${keys}`, sim: { contacts, by: 'slave' } });
aux('k-no', 'Contact NO (à fermeture)', NO(), [top(0, '13'), bot(0, '14')], [cNO(0, 1)], 'fermeture auto-maintien f');
aux('k-nc', 'Contact NC (à ouverture)', NC(), [top(0, '21'), bot(0, '22')], [cNC(0, 1)], 'ouverture verrouillage nf o');
aux('k-co', 'Contact inverseur', [
  P('M0 0V20H25M40 0V20M40 40V60'), P('M40 40L22 17', { st: 'off' }), P('M40 40V20', { st: 'on' }),
], [top(0, '12'), top(40, '14'), bot(40, '11')], [cNC(0, 2), cNO(1, 2)], 'inverseur oc commun', ['KA', 'KM', 'KT'], 'KA');

group('pre', 'Contacts temporisés');
const paraOn = (x: number): Prim => P(`M${x + 8} 19a10 10 0 0 0 0 20M${x - 1} 27H-6M${x - 1} 31H-5`);
const paraOff = (x: number): Prim => P(`M${x - 6} 19a10 10 0 0 1 0 20M${x + 4} 27H-6M${x + 4} 31H-5`);
const timed = (id: string, name: string, nc: boolean, on: boolean, keys: string) =>
  aux(id, name, [...(nc ? NC() : NO()), on ? paraOn(-30) : paraOff(-30), ...(nc ? [P('M-6 27H5M-5 31H4')] : [])], [top(0, nc ? '55' : '67'), bot(0, nc ? '56' : '68')],
    [nc ? cNC(0, 1, { delay: on ? 'on' : 'off' }) : cNO(0, 1, { delay: on ? 'on' : 'off' })], keys, ['KT', 'KA', 'KM'], 'KT');
timed('kt-no-on', 'NO temporisé au travail', false, true, 'fermeture retardée temporisé');
timed('kt-nc-on', 'NC temporisé au travail', true, true, 'ouverture retardée temporisé');
timed('kt-no-off', 'NO temporisé au repos', false, false, 'ouverture retardée relâchement temporisé');
timed('kt-nc-off', 'NC temporisé au repos', true, false, 'fermeture retardée relâchement temporisé');

group('pre', 'Appareils complets');
const fullLink = (from: number, to: number): Prim => D(`M${from} 30H${to}`);
add('km-full', 'Contacteur 3P + bobine', 'KM', [P('M-60 0V20M-60 40V60'), box(-78, 20, 36, 20), fullLink(-42, 74), ...xs(3).flatMap((x) => [...NO(x), moon(x)])],
  [...poles(3, 60, PH_IN, PH_OUT), top(-60, 'A1'), bot(-60, 'A2')], {
    keys: 'contacteur complet', params: ['un'], sim: { contacts: polesSim(3), by: 'slave', coil: { a: 6, b: 7, type: 'coil' }, loads: [{ a: 6, b: 7, z: 2000 }], role: 'coil' },
  });
add('ka-full', 'Relais 1 inverseur + bobine', 'KA', [P('M-60 0V20M-60 40V60'), box(-78, 20, 36, 20), fullLink(-42, 32), P('M0 0V20H25M40 0V20M40 40V60'), P('M40 40L22 17', { st: 'off' }), P('M40 40V20', { st: 'on' })],
  [top(0, '12'), top(40, '14'), bot(40, '11'), top(-60, 'A1'), bot(-60, 'A2')], {
    keys: 'relais interface complet', params: ['un'], sim: { contacts: [cNC(0, 2), cNO(1, 2)], by: 'slave', coil: { a: 3, b: 4, type: 'coil' }, loads: [{ a: 3, b: 4, z: 2000 }], role: 'coil' },
  });
const run = (pos: number, order: number[]): SimContact[] => order.map((o, i) => cNO(i, 3 + o, { pos }));
const drive = (id: string, name: string, inner: Prim[], contacts: SimContact[], keys: string) =>
  add(id, name, 'U', [...xs(3).map((x) => P(`M${x} 0V20M${x} 80V100`)), box(-16, 20, 112, 60), P('M96 50H110'), ...inner],
    [...poles(3, 100, ['L1', 'L2', 'L3'], ['U', 'V', 'W']), term(110, 50, 'PE', 'E')], { keys, sim: { contacts, by: 'drive' } });
drive('u-var', 'Variateur de vitesse', [P('M-16 80L96 20'), T(14, 44, '3~', 13), T(66, 72, '3~ f', 13)], [...run(1, [0, 1, 2]), ...run(2, [1, 0, 2])], 'variateur fréquence altivar convertisseur puissance');
drive('u-soft', 'Démarreur progressif', [P('M10 68H26L54 34H70'), T(12, 40, '3~', 12)], run(1, [0, 1, 2]), 'démarreur ralentisseur softstarter altistart puissance');
add('k-ssr', 'Relais statique', 'KS', [P('M-60 0V20M-60 40V60M0 0V20M0 40V60'), box(-78, 14, 96, 32), P('M-68 24h16M-68 24l8 12l8-12M-68 36h16'), P('M-44 26l8 0M-44 32l8 0', { w: 1 }), P('M-8 24h16M-8 24l8 14l8-14M-8 38h16', { w: 1.4 }), P('M0 20v4M0 38v2')],
  [top(0, '1/L1'), bot(0, '2/T1'), top(-60, 'A1+'), bot(-60, 'A2−')], {
    keys: 'ssr statique triac', params: ['un'], sim: { contacts: [cNO(0, 1)], by: 'slave', coil: { a: 2, b: 3, type: 'coil' }, loads: [{ a: 2, b: 3, z: 2000 }], role: 'coil', min: 3 },
  });

group('pre', 'Variateur et démarreur : commande');
/** Alimentation interne 24 V d'un bornier de commande, entre les bornes p et m. */
const inner24 = (p: number, m: number) => ({ prim: [-1, -1] as [number, number], p, m, v: 24, dc: true });
add('u-var-c', 'Bornier de commande de variateur', 'U', [
  ...xs(6).map((x) => P(`M${x} 0V20`)), box(-20, 20, 240, 44), T(0, 36, 'Avant', 9), T(40, 36, 'Arrière', 9), T(160, 36, 'Vitesse', 9), T(100, 57, 'Commande du variateur', 10),
], [top(0, 'LI1'), opt(top(40, 'LI2')), top(80, '+24'), opt(top(120, '+10')), opt(top(160, 'AI1')), opt(top(200, 'COM'))], {
  family: 'slave', linkTo: ['u-var'], keys: 'variateur entrées logiques consigne vitesse altivar li1 li2 ai1 com 24v marche avant arrière',
  sim: {
    drive: { fwd: [0, 5], rev: [1, 5] }, sec: inner24(2, 5), role: 'passive',
    loads: [{ a: 0, b: 5, z: 4000 }, { a: 1, b: 5, z: 4000 }, { a: 2, b: 3, z: 140 }, { a: 3, b: 5, z: 100 }, { a: 4, b: 5, z: 30000 }],
  },
});
add('u-soft-c', 'Bornier de commande de démarreur', 'U', [...xs(3).map((x) => P(`M${x} 0V20`)), box(-20, 20, 120, 44), T(0, 36, 'Marche', 9), T(40, 57, 'Commande démarreur', 10)],
  [top(0, 'RUN'), top(40, '+24'), opt(top(80, 'COM'))], {
    family: 'slave', linkTo: ['u-soft'], keys: 'démarreur progressif ordre marche run stop altistart rampe', params: ['delay'], defaults: { delay: 5 },
    sim: { drive: { fwd: [0, 2] }, sec: inner24(1, 2), role: 'passive', loads: [{ a: 0, b: 2, z: 4000 }] },
  });
const relay = (id: string, name: string, nc: boolean, rel: 1 | 2, a: string, keys: string) =>
  add(id, name, 'U', [...(nc ? NC() : NO()), T(-24, 33, `R${rel}`, 11)], [top(0, a), bot(0, `R${rel}C`)], {
    family: 'slave', linkTo: ['u-var', 'u-soft'], keys: `relais sortie variateur démarreur progressif ${keys}`, sim: { contacts: [nc ? cNC(0, 1, { rel }) : cNO(0, 1, { rel })], by: 'slave' },
  });
relay('u-r1', 'Relais R1 : prêt, sans défaut (NO)', false, 1, 'R1A', 'défaut r1a r1c');
relay('u-r1b', 'Relais R1 : défaut (NC)', true, 1, 'R1B', 'défaut r1b r1c');
relay('u-r2', 'Relais R2 : en marche, fin de démarrage', false, 2, 'R2A', 'bypass by-pass r2a r2c');

/* ───────────────────────── Commande ───────────────────────── */
group('cmd', 'Boutons-poussoirs');
const push = P('M-30 21h-6v16h6');
const mush = P('M-32 19a10 10 0 0 0 0 20z');
const latchTooth = P('M-24 29l4 6l4-6', { w: 1 });
const ctl = (id: string, name: string, nc: boolean, actr: Prim[], from: number, by: 'push' | 'toggle', keys: string, extra: Extra = {}, terms?: [string, string]) =>
  add(id, name, 'S', [...(nc ? NC() : NO()), ...actr, ...(nc ? linkNC(from) : linkNO(from))], [top(0, terms?.[0] ?? (nc ? '21' : '13')), bot(0, terms?.[1] ?? (nc ? '22' : '14'))], {
    keys, sim: { contacts: [nc ? cNC(0, 1) : cNO(0, 1)], by }, ...extra,
  });
ctl('bp-no', 'Bouton-poussoir NO', false, [push], -36, 'push', 'bp marche poussoir fermeture');
ctl('bp-nc', 'Bouton-poussoir NC', true, [push], -36, 'push', 'bp arrêt poussoir ouverture nf');
add('bp-2', 'Bouton-poussoir NO + NC', 'S', [...NC(0), ...NO(40), push, D('M-36 29H34')], [top(0, '21'), bot(0, '22'), top(40, '13'), bot(40, '14')], {
  keys: 'bp double contact poussoir', sim: { contacts: [cNC(0, 1), cNO(2, 3)], by: 'push' },
});
ctl('bp-foot', 'Pédale', false, [P('M-40 24l8 12L-24 22')], -28, 'push', 'pied pédale');
ctl('bp-pull', 'Bouton tirette', false, [P('M-36 23v12M-36 29h4M-28 23l6 6l-6 6', { w: 1.4 })], -22, 'toggle', 'tirette tirer');
group('cmd', "Arrêt d'urgence");
ctl('au-nc', "Arrêt d'urgence NC", true, [mush, latchTooth], -32, 'toggle', 'au coup de poing urgence accrochage');
add('au-2', "Arrêt d'urgence double NC", 'S', [...NC(0), ...NC(40), mush, latchTooth, D('M-32 29H45')], [top(0, '11'), bot(0, '12'), top(40, '21'), bot(40, '22')], {
  keys: 'au coup de poing urgence double canal catégorie 4', sim: { contacts: [cNC(0, 1), cNC(2, 3)], by: 'toggle' },
});
ctl('au-no', "Arrêt d'urgence NO (signalisation)", false, [mush, latchTooth], -32, 'toggle', 'au coup de poing urgence');
ctl('bp-mush', 'Coup de poing à impulsion NC', true, [mush], -32, 'push', 'coup de poing sans accrochage');
group('cmd', 'Commutateurs et interrupteurs');
const rotary = P('M-44 37h6V21h6');
ctl('sa-2', 'Commutateur 2 positions', false, [rotary, latchTooth], -38, 'toggle', 'sélecteur bouton tournant 2 positions auto manu marche arrêt 0 1');
ctl('sa-2nc', 'Commutateur 2 positions NC', true, [rotary, latchTooth], -38, 'toggle', 'sélecteur tournant 0 1 ouverture');
add('sa-3', 'Commutateur 3 positions 1-0-2', 'S', [
  ...NO(0, 0, { pos: 1 }), ...NO(40, 0, { pos: 2 }), rotary, D('M-38 29H34'), P('M-24 29l4 6l4-6M-16 29l4 6l4-6', { w: 1 }), T(-28, 17, '1', 8), T(-18, 17, '0', 8), T(-8, 11, '2', 8),
], [top(0, '13'), bot(0, '14'), top(40, '23'), bot(40, '24')], { keys: 'sélecteur bouton tournant 3 positions auto arrêt manu', sim: { contacts: [cNO(0, 1, { pos: 1 }), cNO(2, 3, { pos: 2 })], by: 'pos3' } });
ctl('sa-key', 'Commutateur à clé', false, [C(-40, 24, 4), P('M-42 28l-2 11h8l-2-11', { w: 1.2 }), latchTooth], -37, 'toggle', 'clef sélecteur clé');
ctl('sa-man', 'Interrupteur à commande manuelle', false, [P('M-36 22v14'), latchTooth], -36, 'toggle', 'interrupteur manuel levier');
ctl('bp-lum', 'Bouton lumineux NO', false, [push, C(-46, 29, 7), P('M-51 24l10 10M-41 24l-10 10', { w: 1 })], -36, 'push', 'bp voyant lumineux');

/* ───────────────────────── Capteurs ───────────────────────── */
group('capt', 'Position mécanique');
add('b-fc-no', 'Fin de course NO', 'S', [...NO(), P('M-10.4 20L-18 24L-3 34.2', { st: 'off' }), P('M0 23L-10 26L0 36', { st: 'on' })], [top(0, '13'), bot(0, '14')], {
  keys: 'interrupteur de position capteur mécanique', sim: { contacts: [cNO(0, 1)], by: 'toggle' },
});
add('b-fc-nc', 'Fin de course NC', 'S', [...NC(), P('M8.4 21L-1 25L2.2 35', { st: 'off' }), P('M16 26.4L6 27L6 35', { st: 'on' })], [top(0, '21'), bot(0, '22')], {
  keys: 'interrupteur de position capteur mécanique', sim: { contacts: [cNC(0, 1)], by: 'toggle' },
});
ctl('b-cam-no', 'Interrupteur à galet NO', false, [C(-34, 29, 5), P('M-39 21v16')], -29, 'toggle', 'galet came position fin de course');
group('capt', 'Proximité (contact)');
const prox = (id: string, name: string, nc: boolean, extra: Prim[], keys: string) =>
  add(id, name, 'B', [...(nc ? NC() : NO()), diamond(-36, 29), ...extra, ...(nc ? linkNC(-26) : linkNO(-26))], [top(0, nc ? '21' : '13'), bot(0, nc ? '22' : '14')], {
    keys: `détecteur proximité ${keys}`, sim: { contacts: [nc ? cNC(0, 1) : cNO(0, 1)], by: 'toggle' },
  });
const FE = [T(-55, 32, 'Fe', 9)];
const CAPA = [P('M-60 26h12M-60 32h12M-54 20v6M-54 32v6')];
const MAGN = [P('M-50 21h-9v16h9v-5h-4v-6h4z')];
const OPTI = [P('M-64 20l10 5M-64 29l10 5'), P('M-54 25l-5-.2l2.4-4zM-54 34l-5-.2l2.4-4z', { fill: 'ink', w: 0.5 })];
const ULTRA = [P('M-51 23a9 9 0 0 0 0 12M-56 20a14 14 0 0 0 0 18')];
prox('b-ind-no', 'Détecteur inductif NO', false, FE, 'inductif métal');
prox('b-ind-nc', 'Détecteur inductif NC', true, FE, 'inductif métal');
prox('b-cap-no', 'Détecteur capacitif NO', false, CAPA, 'capacitif');
prox('b-cap-nc', 'Détecteur capacitif NC', true, CAPA, 'capacitif');
prox('b-opt-no', 'Détecteur photoélectrique NO', false, OPTI, 'optique cellule barrage réflex lumière');
prox('b-opt-nc', 'Détecteur photoélectrique NC', true, OPTI, 'optique cellule barrage réflex lumière');
prox('b-mag-no', 'Détecteur magnétique (ILS) NO', false, MAGN, 'magnétique ils reed vérin aimant');
prox('b-us-no', 'Détecteur à ultrasons NO', false, ULTRA, 'ultrason');
group('capt', 'Détecteurs 3 fils (bloc)');
const block3 = (id: string, name: string, extra: Prim[], keys: string) =>
  add(id, name, 'B', [P('M0 0V20M0 70V90M40 70V90'), box(-14, 20, 68, 50), diamond(6, 45), ...extra, P('M44 30V36M44 52V62M44 52L36 38', { w: 1.2, st: 'off' }), P('M44 30V62', { w: 1.2, st: 'on' })],
    [top(0, '1 BN'), bot(0, '3 BU', 90), bot(40, '4 BK', 90)], {
      keys: `pnp 3 fils ${keys}`, sim: { contacts: [cNO(0, 2)], by: 'toggle', loads: [{ a: 0, b: 1, z: 20000 }], role: 'passive' },
    });
block3('b-ind-3', 'Inductif PNP 3 fils', [T(24, 49, 'Fe', 9)], 'inductif détecteur proximité');
block3('b-cap-3', 'Capacitif PNP 3 fils', [P('M20 42h9M20 47h9M24.5 37v5M24.5 47v5', { w: 1.2 })], 'capacitif détecteur');
block3('b-opt-3', 'Photoélectrique PNP 3 fils', [P('M20 38l9 4M20 46l9 4', { w: 1.2 })], 'optique cellule détecteur');
group('capt', 'Grandeurs physiques');
const phys = (id: string, name: string, nc: boolean, actr: Prim[], from: number, keys: string) =>
  add(id, name, 'B', [...(nc ? NC() : NO()), ...actr, ...(nc ? linkNC(from) : linkNO(from))], [top(0, nc ? '21' : '13'), bot(0, nc ? '22' : '14')], {
    keys, sim: { contacts: [nc ? cNC(0, 1) : cNO(0, 1)], by: 'toggle' },
  });
const boxed = (s: string) => [box(-42, 21, 16, 16), T(-34, 33, s, 11)];
phys('b-p-no', 'Pressostat NO', false, boxed('P'), -26, 'pression pressostat air');
phys('b-p-nc', 'Pressostat NC', true, boxed('P'), -26, 'pression pressostat air');
phys('b-t-no', 'Thermostat NO', false, boxed('θ'), -26, 'température thermostat');
phys('b-t-nc', 'Thermostat NC', true, boxed('θ'), -26, 'température thermostat chauffage');
const level = [P('M-46 30a9 4 0 0 0 18 0a9 4 0 0 0 -18 0M-37 26V20')];
phys('b-n-no', 'Contact de niveau NO', false, level, -28, 'niveau flotteur poire cuve');
phys('b-n-nc', 'Contact de niveau NC', true, level, -28, 'niveau flotteur poire cuve');
phys('b-d-no', 'Contact de débit NO', false, [P('M-28 20h-14v16h14M-42 28h10M-36 25l4 3l-4 3', { w: 1.4 })], -28, 'débit fluide palette');
add('b-pt', 'Sonde PT100', 'B', [P('M0 0V60'), R(-5, 16, 10, 28), P('M-16 44h6L10 16', { w: 1.2 }), T(-12, 26, 'θ', 9)], [top(0, '1'), bot(0, '2')], { keys: 'température sonde résistance pt100', sim: { loads: [{ a: 0, b: 1, z: 110 }], role: 'passive' } });
/** Transmetteur : grandeur mesurée, puis signal normalisé, de part et d'autre de la diagonale. */
const meterBox = (x: number, y: number, s: string) => [box(x, y, 68, 50), P(`M${x} ${y + 50}L${x + 68} ${y}`, { w: 1.4 }), T(x + 15, y + 19, 'x', 13), T(x + 43, y + 43, s, 9)];
add('b-tc', 'Thermocouple', 'B', [P('M0 60V34L20 10L40 34V60'), C(20, 10, 2.5, { fill: 'ink' }), T(-7, 46, '+', 10), T(48, 46, '−', 10)], [bot(0, '+'), bot(40, '−')], { keys: 'température thermocouple k j' });
group('capt', 'Capteurs analogiques');
add('b-ana', 'Capteur analogique 0-10 V, 3 fils', 'B', [P('M0 0V20M0 70V90M40 70V90'), ...meterBox(-14, 20, '0-10 V')], [top(0, '1 BN'), bot(0, '3 BU', 90), bot(40, '4 BK', 90)], {
  keys: 'transmetteur mesure niveau pression température distance position débit ultrason laser sortie tension automate',
  sim: { feed: { p: 0, m: 1, min: 14, max: 30 }, rails: [{ prim: [0, 1], p: 2, m: 1, v: 10, dc: true, min: 13, lvl: true }], loads: [{ a: 0, b: 1, z: 2400 }], by: 'level' },
});
add('b-ma', 'Transmetteur 4-20 mA, 2 fils', 'B', [P('M20 0V20M20 70V90'), ...meterBox(-14, 20, '4-20 mA')], [top(20, '+'), bot(20, '−', 90)], {
  keys: 'capteur analogique boucle de courant mesure niveau pression température débit pt100 automate', sim: { loop: { p: 0, m: 1, u: 10 }, by: 'level' },
});
add('b-set', 'Potentiomètre de consigne 0-10 V, alimenté en 24 V', 'RP', [P('M0 0V20M0 70V90M40 70V90'), box(-14, 20, 68, 50), P('M-6 58H18'), R(-6, 54, 24, 8, { fill: 'paper' }), P('M6 40V50'), P('M6 53l-3.5-7h7z', { fill: 'ink', w: 0.5 }), T(34, 40, '0-10 V', 9)], [top(0, '1'), bot(0, '3', 90), bot(40, '2', 90)], {
  keys: 'consigne réglage bouton rotatif analogique automate vitesse variateur', sim: { feed: { p: 0, m: 1, min: 14, max: 30 }, rails: [{ prim: [0, 1], p: 2, m: 1, v: 10, dc: true, min: 13, lvl: true }], loads: [{ a: 0, b: 1, z: 2400 }], by: 'level' },
});

/* ───────────────────────── Actionneurs ───────────────────────── */
group('act', 'Moteurs');
const mTop = 'M0 0V30L20.2 42.2M40 0V34M80 0V30L59.8 42.2';
add('m-3', 'Moteur triphasé', 'M', [P(mTop), C(40, 62, 28), T(40, 63, 'M', 15, { bold: true }), T(40, 78, '3~', 12), P('M68 62H120V0')],
  [top(0, 'U'), top(40, 'V'), top(80, 'W'), top(120, 'PE')], {
    keys: 'moteur asynchrone triphasé cage', sim: { loads: [{ a: 0, b: -1, z: 20 }, { a: 1, b: -1, z: 20 }, { a: 2, b: -1, z: 20 }], role: 'motor3' },
  });
add('m-6', 'Moteur triphasé 6 bornes (Y/Δ)', 'M', [P('M0 0V38L20.2 50.2M40 0V42M80 0V38L59.8 50.2M0 140V102L20.2 89.8M40 140V98M80 140V102L59.8 89.8'), C(40, 70, 28), T(40, 71, 'M', 15, { bold: true }), T(40, 86, '3~', 12), P('M68 70H120V0')],
  [top(0, 'U1'), top(40, 'V1'), top(80, 'W1'), top(120, 'PE'), bot(0, 'W2', 140), bot(40, 'U2', 140), bot(80, 'V2', 140)], {
    keys: 'moteur étoile triangle couplage 6 bornes', sim: { loads: [{ a: 0, b: 5, z: 20 }, { a: 1, b: 6, z: 20 }, { a: 2, b: 4, z: 20 }], role: 'motor6' },
  });
add('m-dah', 'Moteur 2 vitesses (Dahlander)', 'M', [P('M0 0V38L20.2 50.2M40 0V42M80 0V38L59.8 50.2M0 140V102L20.2 89.8M40 140V98M80 140V102L59.8 89.8'), C(40, 70, 28), T(40, 69, 'M', 15, { bold: true }), T(40, 84, '3~ 2v', 11), P('M68 70H120V0')],
  [top(0, '1U'), top(40, '1V'), top(80, '1W'), top(120, 'PE'), bot(0, '2U', 140), bot(40, '2V', 140), bot(80, '2W', 140)], {
    keys: 'moteur deux vitesses dahlander', sim: { loads: [{ a: 0, b: -1, z: 30 }, { a: 1, b: -1, z: 30 }, { a: 2, b: -1, z: 30 }, { a: 4, b: -2, z: 20 }, { a: 5, b: -2, z: 20 }, { a: 6, b: -2, z: 20 }], role: 'motor2v' },
  });
add('m-1', 'Moteur monophasé', 'M', [P('M0 0V31M40 0V31'), C(20, 48, 26), T(20, 49, 'M', 15, { bold: true }), T(20, 64, '1~', 12), P('M46 48H80V0')], [top(0, 'L'), top(40, 'N'), top(80, 'PE')], {
  keys: 'moteur monophasé ventilateur', sim: { loads: [{ a: 0, b: 1, z: 60 }], role: 'motor1' },
});
add('m-dc', 'Moteur à courant continu', 'M', [P('M0 0V10M0 70V80'), R(-7, 10, 14, 7), R(-7, 63, 14, 7), C(0, 40, 24, { fill: 'paper' }), T(0, 41, 'M', 15, { bold: true }), P('M-7 49h14M-7 53h3M-2 53h4M4 53h3', { w: 1.2 })], [top(0, '+'), bot(0, '−', 80)], {
  keys: 'moteur continu cc dc', sim: { loads: [{ a: 0, b: 1, z: 10 }], role: 'motordc' },
});
add('m-pump', 'Pompe triphasée', 'M', [P(mTop), C(40, 62, 28), P('M22 84L40 34L58 84'), T(40, 80, '3~', 11), P('M68 62H120V0')], [top(0, 'U'), top(40, 'V'), top(80, 'W'), top(120, 'PE')], {
  keys: 'pompe relevage circulateur moteur', sim: { loads: [{ a: 0, b: -1, z: 20 }, { a: 1, b: -1, z: 20 }, { a: 2, b: -1, z: 20 }], role: 'motor3' },
});
group('act', 'Électrovannes et électroaimants');
const load2 = (id: string, name: string, prefix: string, prims: Prim[], role: 'load' | 'sound', keys: string, z = 400, t: [string, string] = ['A1', 'A2']) =>
  add(id, name, prefix, [P('M0 0V20M0 40V60'), ...prims], [top(0, t[0]), bot(0, t[1])], { keys, sim: { loads: [{ a: 0, b: 1, z }], role } });
load2('y-ev', 'Électrovanne', 'YV', [box(-20, 20, 40, 20), P('M-20 40L20 20', { w: 1.2 }), P('M20 30h10M38 20v20M30 20h16L30 40h16z')], 'load', 'vanne eau gaz solénoïde');
load2('y-dist', 'Distributeur électropneumatique', 'YV', [box(-20, 20, 40, 20), P('M-20 40L20 20', { w: 1.2 }), P('M20 20h40v20H20M40 20v20M25 38V24M35 22V36M45 38L55 22M55 38L45 22', { w: 1.2 }), P('M25 22l-2.4 5h4.8zM35 38l-2.4-5h4.8z', { fill: 'ink', w: 0.5 })], 'load', 'pneumatique vérin distributeur 5/2 4/2 préactionneur');
load2('y-brk', 'Frein électromagnétique', 'YB', [box(-20, 20, 40, 20), P('M20 30h8M28 16v28h6V16z')], 'load', 'frein moteur manque courant');
load2('y-lock', 'Gâche / électroaimant', 'YA', [box(-20, 20, 40, 20), P('M20 30h12M32 24h10v12H32z')], 'load', 'gâche verrou aimant ventouse porte');
group('act', 'Chauffage');
load2('e-r', 'Résistance chauffante', 'E', [box(-7, 20, 14, 20), P('M-7 24H7M-7 28H7M-7 32H7M-7 36H7', { w: 1.2 })], 'load', 'chauffage four thermoplongeur', 60, ['1', '2']);
add('e-r3', 'Résistance triphasée', 'E', [...xs(3).flatMap((x) => [P(`M${x} 0V20M${x} 50V60`), box(x - 7, 20, 14, 30), P(`M${x - 7} 26h14M${x - 7} 32h14M${x - 7} 38h14M${x - 7} 44h14`, { w: 1.2 })]), P('M0 60H80')], [top(0, 'U'), top(40, 'V'), top(80, 'W')], {
  keys: 'chauffage four batterie étoile', sim: { loads: [{ a: 0, b: -1, z: 60 }, { a: 1, b: -1, z: 60 }, { a: 2, b: -1, z: 60 }], role: 'load' },
});

/* ───────────────────────── Signalisation ───────────────────────── */
group('sig', 'Voyants');
const lamp = (id: string, name: string, extra: Prim[], keys: string, color: 'rouge' | 'vert' | 'blanc' | 'orange' = 'rouge') =>
  add(id, name, 'H', [P('M0 0V18M0 42V60'), C(0, 30, 12, { fill: 'lamp' }), P('M-8.5 21.5l17 17M8.5 21.5l-17 17'), ...extra], [top(0, 'X1'), bot(0, 'X2')], {
    keys: `voyant lampe témoin ${keys}`, params: ['lamp'], defaults: { lamp: color }, sim: { loads: [{ a: 0, b: 1, z: 1500 }], role: 'lamp' },
  });
lamp('h-lamp', 'Voyant', [], 'led signalisation rouge vert');
lamp('h-green', 'Voyant vert', [], 'marche', 'vert');
lamp('h-white', 'Voyant blanc', [], 'sous tension présence', 'blanc');
lamp('h-blink', 'Voyant clignotant', [P('M16 40h4v-9h6v9h4', { w: 1.2 })], 'clignotant défaut', 'orange');
lamp('h-gyro', 'Gyrophare', [P('M17 22a14 14 0 0 1 0 16M17 38l4.6-1.4M17 38l-.4-4.8', { w: 1.2 })], 'gyrophare feu rotatif balise', 'orange');
add('h-col', 'Colonne lumineuse 3 feux', 'H', [
  ...xs(3).flatMap((x) => [P(`M${x} 0V18`), C(x, 30, 12, { fill: 'lamp' }), P(`M${x - 8.5} 21.5l17 17M${x + 8.5} 21.5l-17 17M${x} 42V50`)]), P('M0 50H80M40 50V70'), D('M-18 12H98V46H-18Z'),
], [top(0, 'RD'), top(40, 'OG'), top(80, 'GN'), bot(40, '0V', 70)], { keys: 'balise colonne verrine', params: ['lamp'], defaults: { lamp: 'orange' }, sim: { loads: [0, 1, 2].map((a) => ({ a, b: 3, z: 1500 })), role: 'lamp' } });
group('sig', 'Avertisseurs sonores');
load2('h-bell', 'Sonnerie', 'H', [P('M0 20H14M0 40H14M14 16V44a14 14 0 0 0 0-28')], 'sound', 'sonnette timbre cloche', 400, ['1', '2']);
load2('h-buzz', 'Ronfleur (buzzer)', 'H', [P('M0 20H16M0 40H16M26 16V44a14 14 0 0 1 0-28')], 'sound', 'buzzer vibreur', 400, ['1', '2']);
load2('h-siren', 'Sirène', 'H', [P('M0 20H14M0 40H14M14 14V46L32 30Z')], 'sound', 'alarme sirène', 400, ['1', '2']);
load2('h-horn', 'Avertisseur (klaxon)', 'H', [box(-7, 20, 14, 20), P('M7 26L28 16V44L7 34')], 'sound', 'klaxon trompe', 400, ['1', '2']);
group('sig', 'Comptage');
load2('p-hour', 'Compteur horaire', 'P', [box(-14, 20, 28, 20), T(0, 34, 'h', 13)], 'load', 'horamètre heures', 4000, ['1', '2']);

/* ───────────────────────── Tertiaire ───────────────────────── */
group('tert', 'Appareillage de commande');
const man = P('M-32 22v14');
ctl('t-sa', 'Interrupteur simple allumage', false, [man], -32, 'toggle', 'interrupteur va lumière', {}, ['L', '1']);
add('t-da', 'Interrupteur double allumage', 'S', [P('M0 0V14H40V20M0 14V20M0 40V60M40 40V60'), ...bladeNO(0, 0, { pos: 0 }), ...bladeNO(40, 0, { pos: 1 }), man, D('M-32 29H-6')], [top(0, 'L'), bot(0, '1'), bot(40, '2')], {
  keys: 'interrupteur double lumière', sim: { contacts: [cNO(0, 1, { ch: 0 }), cNO(0, 2, { ch: 1 })], by: 'multi' },
});
add('t-vv', 'Va-et-vient', 'S', [P('M0 0V20M40 0V20M20 40V60'), P('M20 40L3 19', { st: 'off' }), P('M20 40L37 19', { st: 'on' }), P('M-14 22v14'), D('M-14 29H11')], [top(0, '1'), top(40, '2'), bot(20, 'L')], {
  keys: 'va et vient inverseur navette lumière', sim: { contacts: [cNC(0, 2), cNO(1, 2)], by: 'toggle' },
});
add('t-perm', 'Permutateur', 'S', [P('M0 0V16M40 0V16M0 44V60M40 44V60'), P('M0 44L3 17M40 44L43 17', { st: 'off' }), P('M0 44L37 17M40 44L3 17', { st: 'on' }), P('M-18 22v14'), D('M-18 29H40')], [top(0, '1'), top(40, '2'), bot(0, '3'), bot(40, '4')], {
  keys: 'permutateur 3 points va-et-vient', sim: { contacts: [cNC(0, 2), cNC(1, 3), cNO(0, 3), cNO(1, 2)], by: 'toggle' },
});
ctl('t-bp', 'Poussoir', false, [push], -36, 'push', 'bouton poussoir télérupteur minuterie lumière', {}, ['L', '1']);
add('t-det', 'Détecteur de mouvement', 'B', [P('M0 0V20M40 0V20M0 70V90'), box(-14, 20, 68, 50), P('M22 54a8 8 0 0 1 0-16M17 58a14 14 0 0 1 0-24', { w: 1.2 }), T(42, 50, 'PIR', 10), P('M0 30V36M0 52V62M0 52L-8 38', { w: 1.2, st: 'off' }), P('M0 30V62', { w: 1.2, st: 'on' })], [top(0, 'L'), top(40, 'N'), bot(0, "L'", 90)], {
  keys: 'détecteur présence mouvement pir infrarouge', sim: { contacts: [cNO(0, 2)], by: 'toggle', loads: [{ a: 0, b: 1, z: 20000 }], role: 'passive' },
});
add('t-crep', 'Interrupteur crépusculaire', 'B', [...NO(), box(-42, 21, 16, 16), P('M-56 18l10 6M-56 27l10 6', { w: 1.2 }), P('M-46 24l-5-.4l2.4-4zM-46 33l-5-.4l2.4-4z', { fill: 'ink', w: 0.5 }), ...linkNO(-26)], [top(0, 'L'), bot(0, '1')], { keys: 'crépusculaire lumière jour nuit', sim: { contacts: [cNO(0, 1)], by: 'toggle' } });
add('t-clock', 'Interrupteur horaire', 'KT', [...NO(), C(-34, 29, 9), P('M-34 23V29H-29', { w: 1.2 }), ...linkNO(-25)], [top(0, '1'), bot(0, '2')], { keys: 'horloge programmateur horaire', sim: { contacts: [cNO(0, 1)], by: 'toggle' } });
group('tert', 'Modulaire');
const modular = (id: string, name: string, prefix: string, extra: Prim[], type: 'latch' | 'min' | 'coil', keys: string, x: Extra = {}) =>
  add(id, name, prefix, [P('M-60 0V20M-60 40V60'), box(-78, 20, 36, 20), ...extra, fullLink(-42, -6), ...NO(0)], [top(0, '1'), bot(0, '2'), top(-60, 'A1'), bot(-60, 'A2')], {
    keys, sim: { contacts: [cNO(0, 1)], by: 'slave', coil: { a: 2, b: 3, type }, loads: [{ a: 2, b: 3, z: 2000 }], role: 'coil' }, params: ['un'], ...x,
  });
modular('t-tl', 'Télérupteur', 'KL', [P('M-71 34H-60V26H-49')], 'latch', 'télérupteur bobine contact lumière');
modular('t-min', 'Minuterie', 'KT', [C(-60, 30, 7), P('M-60 26V30H-56', { w: 1.2 })], 'min', 'minuterie cage escalier', { params: ['delay', 'un'], defaults: { delay: 10 } });
add('t-jn', 'Contacteur jour/nuit', 'KM', [P('M-60 0V20M-60 40V60'), box(-78, 20, 36, 20), T(-60, 34, 'HC', 10), fullLink(-42, 34), ...xs(2).flatMap((x) => [...NO(x), moon(x)])], [top(0, '1'), top(40, '3'), bot(0, '2'), bot(40, '4'), top(-60, 'A1'), bot(-60, 'A2')], {
  keys: 'heures creuses jour nuit chauffe-eau contacteur', params: ['un'], sim: { contacts: [cNO(0, 2), cNO(1, 3)], by: 'slave', coil: { a: 4, b: 5, type: 'coil' }, loads: [{ a: 4, b: 5, z: 2000 }], role: 'coil' },
});
group('tert', 'Éclairage');
lamp('t-lum', 'Point lumineux', [], 'lampe plafonnier dcl lumière', 'blanc');
defs[defs.length - 1].prefix = 'E'; defs[defs.length - 1].terms = [top(0, 'L'), bot(0, 'N')];
add('t-fluo', 'Luminaire linéaire (LED / fluo)', 'E', [P('M0 0V20M0 80V100'), R(-8, 20, 16, 60, { fill: 'lamp' }), P('M0 26V74M-4 26H4M-4 74H4', { w: 1.2 })], [top(0, 'L'), bot(0, 'N', 100)], {
  keys: 'fluorescent réglette tube led luminaire', defaults: { lamp: 'blanc' }, sim: { loads: [{ a: 0, b: 1, z: 1500 }], role: 'lamp' },
});
lamp('t-baes', 'Bloc de secours (BAES)', [P('M-17 13H17V47H-17Z')], 'issue de secours éclairage sécurité baes', 'vert');
defs[defs.length - 1].prefix = 'E'; defs[defs.length - 1].terms = [top(0, 'L'), bot(0, 'N')];
group('tert', 'Prises');
const socket = (id: string, name: string, label: string, keys: string) =>
  add(id, name, 'XS', [P('M0 0V22M40 0V22M80 0V44H52'), R(-12, 22, 64, 44, { rx: 6 }), C(20, 44, 18), C(12, 46, 2.4, { fill: 'ink' }), C(28, 46, 2.4, { fill: 'ink' }), C(20, 34, 2.4), ...(label ? [T(56, 62, label, 9, { anchor: 'start' })] : [])], [top(0, 'L'), top(40, 'N'), top(80, 'PE')], {
    keys: `prise de courant pc ${keys}`, sim: { loads: [{ a: 0, b: 1, z: 1e7 }], role: 'outlet' },
  });
socket('t-pc', 'Prise 2P + T 16 A', '16 A', '16a');
socket('t-pc20', 'Prise 2P + T 20 A', '20 A', '20a spécialisée');
socket('t-pc32', 'Prise 2P + T 32 A', '32 A', '32a plaque cuisson');
add('t-pc3', 'Prise 3P + N + T', 'XS', [...xs(4).map((x) => P(`M${x} 0V24`)), P('M160 0V44H132'), R(-12, 24, 144, 40, { rx: 6 }), ...xs(4).map((x) => C(x, 44, 6)), T(60, 60, '', 8)], [top(0, 'L1'), top(40, 'L2'), top(80, 'L3'), top(120, 'N'), top(160, 'PE')], {
  keys: 'prise triphasée industrielle tétrapolaire cee', sim: { loads: [{ a: 0, b: 1, z: 1e7 }, { a: 1, b: 2, z: 1e7 }], role: 'outlet' },
});
group('tert', 'Appareils');
const appliance = (id: string, name: string, prefix: string, glyph: Prim[], keys: string, z = 60, role: 'load' | 'motor1' = 'load') =>
  add(id, name, prefix, [P('M0 0V20M40 0V20M80 0V43H54'), box(-14, 20, 68, 46), ...glyph], [top(0, 'L'), top(40, 'N'), top(80, 'PE')], { keys, sim: { loads: [{ a: 0, b: 1, z }], role } });
appliance('t-ce', 'Chauffe-eau', 'E', [R(4, 26, 32, 34, { rx: 8 }), P('M12 52l4-6l4 6l4-6l4 6', { w: 1.2 })], 'chauffe eau ballon cumulus ecs');
appliance('t-rad', 'Convecteur / radiateur', 'E', [P('M4 30v26M12 30v26M20 30v26M28 30v26M36 30v26', { w: 1.4 })], 'chauffage radiateur convecteur');
appliance('t-vmc', 'Ventilation (VMC)', 'M', [C(20, 43, 17), P('M20 43C12 30 20 28 24 32S24 40 20 43C34 38 36 46 31 49S23 47 20 43C22 57 14 57 12 53S16 45 20 43', { w: 1.2 })], 'vmc ventilateur extracteur', 200, 'motor1');
appliance('t-vr', 'Volet roulant', 'M', [P('M4 28H36V58H4ZM4 34H36M4 40H36M4 46H36', { w: 1.2 }), P('M20 50v5M17 53l3 3l3-3', { w: 1.2 })], 'store volet roulant', 200, 'motor1');
appliance('t-app', 'Appareil électroménager', 'E', [R(4, 26, 32, 34, { rx: 3 }), C(20, 44, 10), P('M8 31h8', { w: 1.2 })], 'lave-linge lave-vaisselle four appareil');
appliance('t-clim', 'Climatisation / PAC', 'E', [P('M20 28V58M7 35.5L33 50.5M33 35.5L7 50.5M16 30l4 4l4-4M16 56l4-4l4 4', { w: 1.2 })], 'climatiseur pompe à chaleur split');

/* ───────────────────────── Automate et mesure ───────────────────────── */
group('elec', 'Automate programmable');
add('a-cpu', 'Automate (alimentation / UC)', 'A', [P('M0 0V20M40 0V20M80 0V20'), box(-16, 20, 152, 60), T(60, 48, 'API', 15, { bold: true }), T(60, 64, 'Unité centrale', 10)], [top(0, '24V'), top(40, '0V'), top(80, 'PE')], {
  keys: 'api plc automate cpu alimentation', sim: { loads: [{ a: 0, b: 1, z: 200 }], role: 'input', plc: { cpu: true } },
});
const io = xs(8);
add('a-in', 'Entrées automate 8 TOR', 'A', [...io.map((x) => P(`M${x} 0V20`)), P('M320 0V20'), box(-16, 20, 352, 44), T(152, 56, 'Entrées TOR 24 V DC', 10), ...io.map((x, i) => T(x, 34, `I0.${i}`, 9, { pin: i })), T(320, 34, '0V', 9, { pin: 8 })], [...io.map((x, i) => ({ ...top(x, `I0.${i}`), hide: true })), { ...top(320, '0V'), hide: true }], {
  keys: 'api plc carte entrées input tor', params: ['adr'], defaults: { adr: 0 }, sim: { loads: io.map((_, i) => ({ a: i, b: 8, z: 4000 })), role: 'input', plc: { di: io.map((_, i) => [i, 8]) } },
});
add('a-out', 'Sorties automate 8 relais', 'A', [
  P('M320 0V20'), ...io.map((x) => P(`M${x} 60V80`)), box(-16, 20, 352, 40), T(152, 34, 'Sorties TOR', 10), ...io.map((x, i) => T(x, 55, `Q0.${i}`, 9, { pin: i + 1 })), T(320, 34, 'L+', 9, { pin: 0 }),
], [{ ...top(320, 'L+'), hide: true }, ...io.map((x, i) => ({ ...bot(x, `Q0.${i}`, 80), hide: true }))], {
  keys: 'api plc carte sorties output relais tor', params: ['adr'], defaults: { adr: 0 }, sim: { contacts: io.map((_, i) => cNO(0, i + 1, { ch: i })), by: 'multi', plc: { dq: io.map((_, i) => [i + 1, i]) } },
});
group('elec', 'Mesure');
const meter = (id: string, name: string, l: string, role: 'volt' | 'amp', z: number, keys: string) =>
  add(id, name, 'P', [P('M0 0V16M0 44V60'), C(0, 30, 14), T(0, 35, l, 14)], [top(0, '1'), bot(0, '2')], { keys, sim: { loads: [{ a: 0, b: 1, z }], role } });
meter('p-volt', 'Voltmètre', 'V', 'volt', 1e7, 'tension mesure');
meter('p-amp', 'Ampèremètre', 'A', 'amp', 0.01, 'courant intensité mesure');
add('p-kwh', "Compteur d'énergie", 'P', [P('M0 0V20M40 0V20M0 66V80M40 66V80'), box(-14, 20, 68, 46), P('M-14 32H54', { w: 1.2 }), T(20, 54, 'kWh', 14)], [top(0, '1'), top(40, 'N'), bot(0, '2', 80), bot(40, 'N', 80)], {
  keys: 'compteur énergie consommation linky', sim: { contacts: [cNC(0, 2), cNC(1, 3)] },
});
add('p-tc', "Transformateur d'intensité", 'T', [P('M0 0V60'), C(0, 30, 10), P('M10 30H40M18 24l4 12M24 24l4 12', { w: 1.2 })], [top(0, 'P1'), bot(0, 'P2'), term(40, 30, 'S1', 'E')], { keys: 'ti tc intensité tore', sim: { contacts: [cNC(0, 1)] } });
group('elec', 'Composants');
const comp = (id: string, name: string, prefix: string, prims: Prim[], keys: string, sim?: SymbolDef['sim'], t: [string, string] = ['1', '2']) =>
  add(id, name, prefix, prims, [top(0, t[0]), bot(0, t[1])], { keys, sim });
comp('r-1', 'Résistance', 'R', [P('M0 0V16M0 44V60'), R(-6, 16, 12, 28)], 'résistance ohm', { loads: [{ a: 0, b: 1, z: 500 }], role: 'passive', ohm: true });
add('r-pot3', 'Potentiomètre', 'RP', [P('M0 0V16M0 44V60M30 30H12'), R(-6, 16, 12, 28), P('M7 30l8-4v8z', { fill: 'ink', w: 0.5 })], [top(0, '1'), bot(0, '3'), term(30, 30, '2', 'E')], {
  keys: 'réglage consigne vitesse variateur curseur bouton rotatif linéaire glissière 10 k', sim: { contacts: analog(2, 0, 1), by: 'level', ohm: true },
});
comp('r-pot', 'Résistance réglable', 'R', [P('M0 0V16M0 44V60'), R(-6, 16, 12, 28), P('M-22 44L20 18M20 18l-7 1M20 18l-3 6', { w: 1.2 })], 'rhéostat réglage variable potentiomètre', { contacts: [1, 125, 250, 375, 500].map((z, pos) => ({ a: 0, b: 1, z, pos })), by: 'level', ohm: true });
comp('c-1', 'Condensateur', 'C', [P('M0 0V27M0 33V60M-12 27H12M-12 33H12')], 'capacité condensateur compensation');
comp('d-1', 'Diode', 'V', [P('M0 0V60M-9 21H9L0 38ZM-9 38H9')], 'diode roue libre redressement', { loads: [{ a: 0, b: 1, z: 0.1, diode: true }], role: 'passive' }, ['A', 'K']);
comp('d-led', 'LED', 'V', [P('M0 0V60M-9 21H9L0 38ZM-9 38H9'), P('M12 26l9-5M12 33l9-5', { w: 1.2 }), P('M21 21l-5 .2l2.4 4zM21 28l-5 .2l2.4 4z', { fill: 'ink', w: 0.5 })], 'diode électroluminescente', { loads: [{ a: 0, b: 1, z: 1500, diode: true }], role: 'passive' }, ['A', 'K']);
comp('l-1', 'Self / inductance', 'L', [P('M0 0V14a4 4 0 0 1 0 8a4 4 0 0 1 0 8a4 4 0 0 1 0 8a4 4 0 0 1 0 8V60')], 'bobine self inductance', { loads: [{ a: 0, b: 1, z: 5 }], role: 'passive' });
add('v-bridge', 'Pont redresseur', 'V', [P('M0 0V20M40 0V20M0 80V100M40 80V100'), box(-14, 20, 68, 60), P('M20 26L44 50L20 74L-4 50Z'), P('M13 50h12M25 43v14M13 43v14l12-7z', { w: 1.2 })], [top(0, '~'), top(40, '~'), bot(0, '+', 100), bot(40, '−', 100)], {
  keys: 'pont diodes graetz redressement', sim: { sec: { prim: [0, 1], p: 2, m: 3, v: 24, dc: true }, loads: [{ a: 0, b: 1, z: 2000 }], role: 'passive' }, params: ['usec'], defaults: { usec: 24 },
});

/* ───────────────────────── Implantation (plan) ───────────────────────── */
group('plan', 'Commande');
const plan = (id: string, name: string, prefix: string, prims: Prim[], keys: string) =>
  add(id, name, prefix, prims, [], { family: 'main', keys: `architectural implantation plan ${keys}` });
const sw = (tail: Prim[]): Prim[] => [C(0, 0, 7), P('M5 -5L24 -24'), ...tail];
plan('a-sa', 'Interrupteur', 'S', sw([P('M24 -24l7 7')]), 'simple allumage');
plan('a-da', 'Interrupteur double', 'S', sw([P('M24 -24l7 7M18 -18l7 7')]), 'double allumage');
plan('a-vv', 'Va-et-vient', 'S', sw([P('M24 -24l7 7M-5 5L-24 24l-7-7')]), 'va-et-vient');
plan('a-bp', 'Poussoir', 'S', [C(0, 0, 10), C(0, 0, 5)], 'bouton poussoir');
plan('a-det', 'Détecteur', 'B', [P('M-12 12V-12H12V12ZM-6 6a12 12 0 0 1 12 -12M-6 0a6 6 0 0 1 6 -6')], 'mouvement présence');
group('plan', 'Prises');
const pc = (extra: Prim[] = []): Prim[] => [P('M0 24V12M-12 0a12 12 0 0 0 24 0M-12 12H12'), ...extra];
plan('a-pc', 'Prise 2P + T', 'XS', pc(), 'prise courant');
plan('a-pcc', 'Prise commandée', 'XS', pc([P('M8 10L22 24')]), 'prise commandée');
plan('a-pc32', 'Prise spécialisée', 'XS', pc([T(20, 8, '32 A', 9, { anchor: 'start' })]), 'prise 32a 20a');
plan('a-rj', 'Prise RJ45', 'XD', [P('M0 24V10M-12 10V-8H12V10Z'), T(0, 5, 'RJ', 10)], 'réseau communication informatique');
plan('a-tv', 'Prise TV', 'XD', [P('M0 24V10M-12 10V-8H12V10Z'), T(0, 5, 'TV', 10)], 'télévision antenne');
group('plan', 'Éclairage et appareils');
plan('a-lum', 'Point lumineux', 'E', [P('M-10 -10L10 10M10 -10L-10 10')], 'dcl plafonnier lampe');
plan('a-app', 'Applique murale', 'E', [P('M-10 -10L10 10M10 -10L-10 10M-12 14H12')], 'applique');
plan('a-flu', 'Luminaire linéaire', 'E', [P('M-30 0H30M-30 -6V6M30 -6V6')], 'fluo led réglette');
plan('a-spot', 'Spot encastré', 'E', [C(0, 0, 10), P('M-7 -7L7 7M7 -7L-7 7')], 'spot encastré');
plan('a-baes', 'Bloc de secours', 'E', [P('M-14 -10H14V10H-14ZM-14 -10L14 10M14 -10L-14 10')], 'baes issue secours');
plan('a-tab', 'Tableau électrique', 'TB', [P('M-20 -10H20V10H-20Z'), P('M-20 10L20 -10V10Z', { fill: 'ink' })], 'tgbt tableau divisionnaire coffret');
plan('a-box', 'Boîte de dérivation', 'XB', [C(0, 0, 8), C(0, 0, 2.5, { fill: 'ink' })], 'dérivation raccordement');
plan('a-mot', 'Moteur', 'M', [C(0, 0, 14), T(0, 5, 'M', 14, { bold: true })], 'moteur');
plan('a-vmc', 'VMC', 'M', [C(0, 0, 14), P('M0 0a6 6 0 0 1 0-12M0 0a6 6 0 0 1 0 12M0 0a6 6 0 0 0 12 0M0 0a6 6 0 0 0 -12 0', { w: 1.2 })], 'ventilation');

export const LIBRARY: SymbolDef[] = [...defs, ...SAFETY, ...S7, ...ELECTRONICS, ...FLUID];
export const LIB_BY_ID: Record<string, SymbolDef> = Object.fromEntries(LIBRARY.map((d) => [d.id, d]));

/** Symboles d'une autre catégorie présentés aussi dans une rubrique : avant, puis après les siens. */
const SHARED: Record<string, [string[], string[]?]> = {
  "Arrêts d'urgence et protecteurs": [['au-2', 'au-nc']],
  'Boutons et commutateurs': [['bp-no', 'bp-nc', 'sa-2', 'sa-3', 'sa-key', 'au-nc']],
  'Potentiomètres et saisie': [['r-pot3', 'r-pot']],
  'Préactionneurs : relais': [[], ['k-ssr']],
  'Préactionneurs : transistors et gradateurs': [[], ['u-var', 'u-var-c']],
  'Diodes et composants passifs': [['r-1', 'c-1', 'l-1', 'd-1', 'v-bridge']],
};
/** Rubriques entières empruntées à d'autres catégories : ce qui, au schéma électrique, porte le repère d'un distributeur, d'un vérin ou d'une pompe. */
const BORROWED: Record<string, [string, string[]][]> = {
  fluid: [['Au schéma électrique : bobines, capteurs, moteurs', ['y-dist', 'y-ev', 'b-mag-no', 'b-fc-no', 'b-fc-nc', 'b-p-no', 'b-p-nc', 'b-n-no', 'b-n-nc', 'm-3', 'm-1', 'm-pump']]],
};
/** Rubriques placées en tête de leur catégorie. */
const FIRST = [S7_CPU, S7_MOD, S7_PART];
/** Rubriques d'une catégorie, dans l'ordre de la bibliothèque. `wide` : dessins surtout en largeur. */
export function sectionsOf(id: string): { name: string; defs: SymbolDef[]; wide: boolean }[] {
  const own = LIBRARY.filter((d) => d.cat === id), pick = (l: string[]) => l.map((x) => LIB_BY_ID[x]);
  const wide = (l: SymbolDef[]) => l.filter((d) => { const b = defBox(d); return b.w > b.h * 1.6; }).length * 2 > l.length;
  return [
    ...[...new Set([...FIRST.filter((n) => own.some((d) => d.sub === n)), ...own.map((d) => d.sub!)])].map((name): [string, SymbolDef[]] => {
      const [before = [], after = []] = SHARED[name] ?? [];
      return [name, [...pick(before), ...own.filter((d) => d.sub === name), ...pick(after)]];
    }),
    ...(BORROWED[id] ?? []).map(([name, l]): [string, SymbolDef[]] => [name, pick(l)]),
  ].map(([name, defs]) => ({ name, defs, wide: wide(defs) }));
}

const cut = new Map<string, SymbolDef>();
/** Verrouillage mécanique à la longueur voulue : `km-vm@160`. */
export function lockOf(id: string): SymbolDef | undefined {
  const w = Number(/^km-vm@(\d+)$/.exec(id)?.[1]);
  if (!w) return undefined;
  if (!cut.has(id)) { const [prims, x] = lock(w); cut.set(id, { ...LIB_BY_ID['km-vm'], id, prims, ...x }); }
  return cut.get(id);
}
