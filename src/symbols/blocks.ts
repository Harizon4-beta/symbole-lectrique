import type { Folio, Prim, Project, SymbolDef } from '../model/types';
import { crossRefs, type Refs } from '../model/devices';
import { boxOf, unionBox, type Box } from '../model/geom';
import { fullBox } from '../render/SymbolG';
import { Builder, pt } from '../templates/builder';
import { box, C, D, P, T } from './dsl';
import { getDef } from './registry';

/**
 * Blocs tout faits. Un même `kind` relie un ensemble de puissance (`p-…`) à sa commande (`c-…`) :
 * les repères communs aux deux (Q1, KM1…) désignent le même appareil et suivent ensemble à la pose.
 */
export interface Block {
  id: string; cat: 'ens' | 'bcmd'; kind: string; name: string; hint: string; keys: string; make: (b: Builder) => void;
  /** Commande en 24 V continu, qui porte ses propres potentiels. */
  dc?: boolean;
}

/** Pictogramme de catégorie. */
const pict = (id: string, prims: Prim[]): SymbolDef => ({ id, name: '', cat: '', prefix: '', family: 'none', prims, terms: [] });
export const BLOCK_CATS = [
  {
    id: 'ens' as const, name: 'Ensembles', hint: 'Départs moteur', color: '#4a148c',
    note: 'Puissance prête à poser, de l’arrivée au moteur. Touchez un ensemble pour le poser, ou glissez-le sur le folio.',
    icon: pict('i-ens', [P('M4 0V14M22 0V14M40 0V14M4 30L-5 13M22 30L13 13M40 30L31 13M4 30V36L11 43M22 30V38M40 30V36L33 43'), D('M0 22H35'), C(22, 53, 15), T(22, 59, 'M', 16, { bold: true })]),
  },
  {
    id: 'bcmd' as const, name: 'Blocs commande', hint: 'Prêts à relier', color: '#00616e',
    note: 'Circuits de commande des ensembles. Posés après l’ensemble, ils reprennent ses repères : Q1, KM1…',
    icon: pict('i-cmd', [P('M-8 0H56M-8 68H56M8 0V12M8 30L-1 13M8 30V40M8 54V68'), box(-3, 40, 22, 14), P('M42 0V12M42 30L33 13M42 30V39M42 55V68'), C(42, 47, 8), P('M36.3 41.3l11.4 11.4M47.7 41.3l-11.4 11.4')]),
  },
];

const N3 = 'noir' as const, R = 'rouge' as const, B = 'bleu' as const, PE = 'vertjaune' as const;

/* ───────────────────────── Puissance ───────────────────────── */

/** Arrivée et disjoncteur magnéto-thermique, communs à tous les départs moteur. */
function feeder(b: Builder) {
  const src = b.s('src-3ppe', 0, 0, ''), q = b.s('q-gv', 0, 70, 'Q1');
  b.poles(N3, src, 0, q, 0);
  return { src, q };
}

function direct(b: Builder) {
  const { src, q } = feeder(b);
  const k = b.s('km-3p', 0, 220, 'KM1', { label: 'Marche' }), m = b.s('m-3', 0, 340, 'M1');
  b.poles(N3, q, 3, k, 0).poles(N3, k, 3, m, 0).w(PE, [src, 3], [m, 3]);
}

function reverse(b: Builder) {
  const { src, q } = feeder(b);
  const k1 = b.s('km-3p', 0, 270, 'KM1', { label: 'Avant' }), k2 = b.s('km-3p', 200, 270, 'KM2', { label: 'Arrière', ly: -30 }), m = b.s('m-3', 0, 430, 'M1');
  b.s('km-vm', 80, 270, '');
  b.poles(N3, q, 3, k1, 0).poles(N3, k1, 3, m, 0);
  [240, 220, 200].forEach((y, i) => b.w(N3, pt(40 * i, y), [k2, i], [200 + 40 * i, y]));
  // L1 et L3 sont permutées à la sortie de KM2.
  [350, 370, 390].forEach((y, i) => b.w(N3, [k2, 3 + i], pt(80 - 40 * i, y), [200 + 40 * i, y]));
  b.w(PE, [src, 3], [m, 3], [120, 60], [330, 60], [330, 410], [120, 410]);
}

function star(b: Builder) {
  const { src, q } = feeder(b);
  const k1 = b.s('km-3p', 0, 290, 'KM1', { label: 'Ligne' }), k2 = b.s('km-3p', 200, 290, 'KM2', { label: 'Étoile' });
  const k3 = b.s('km-3p', 400, 290, 'KM3', { label: 'Triangle', ly: -30 }), m = b.s('m-6', 0, 430, 'M1');
  b.s('km-vm', 280, 290, '');
  b.poles(N3, q, 3, k1, 0).poles(N3, k1, 3, m, 0).w(PE, [src, 3], [m, 3]);
  [240, 220, 200].forEach((y, i) => b.w(N3, pt(40 * i, y), [k3, i], [400 + 40 * i, y]));
  // Point étoile en amont de KM2.
  b.w(N3, [k2, 0], [k2, 2], [200, 270], [280, 270]).w(N3, [k2, 1], pt(240, 270));
  // Couplage triangle : L1 sur W2, L2 sur U2, L3 sur V2.
  [630, 610, 590].forEach((y, i) => b.w(N3, [k2, 3 + i], [m, 4 + i], [200 + 40 * i, y], [40 * i, y]));
  [370, 390, 410].forEach((y, i) => b.w(N3, [k3, 3 + i], pt(200 + 40 * i, y), [400 + 40 * i, y]));
}

function drive(b: Builder) {
  const { src, q } = feeder(b);
  const k = b.s('km-3p', 0, 210, 'KM1', { label: 'Ligne' }), u = b.s('u-var', 0, 320, 'U1'), m = b.s('m-3', 0, 490, 'M1');
  b.poles(N3, q, 3, k, 0).poles(N3, k, 3, u, 0).poles(N3, u, 3, m, 0).w(PE, [src, 3], [m, 3]).w(PE, [u, 6], pt(120, 370));
}

function soft(b: Builder) {
  const { src, q } = feeder(b);
  const k1 = b.s('km-3p', 0, 200, 'KM1', { label: 'Ligne' }), u = b.s('u-soft', 0, 360, 'U1'), k2 = b.s('km-3p', 220, 380, 'KM2', { label: 'By-pass' }), m = b.s('m-3', 0, 560, 'M1');
  b.poles(N3, q, 3, k1, 0).poles(N3, k1, 3, u, 0).poles(N3, u, 3, m, 0).w(PE, [src, 3], [m, 3]).w(PE, [u, 6], pt(120, 410));
  [330, 310, 290].forEach((y, i) => b.w(N3, pt(40 * i, y), [k2, i], [220 + 40 * i, y]));
  [490, 510, 530].forEach((y, i) => b.w(N3, [k2, 3 + i], pt(40 * i, y), [220 + 40 * i, y]));
}

/* ───────────────────────── Commande ───────────────────────── */

const X = 80, HOLD = 160;
/** Barres 24 V~ et 0 V~ sur toute la largeur du bloc. */
function rails(b: Builder, w: number, h: number) {
  const p = b.s('link', 0, 0, '24V~', { rot: 90 }), n = b.s('link', 0, h, '0V~', { rot: 90 });
  b.w(R, [p, 0], pt(w, 0)).w(B, [n, 0], pt(w, h));
}
const no = (b: Builder, x: number, y: number, tag: string, r: number) => b.s('k-no', x, y, tag, { terms: { 0: `${r}3`, 1: `${r}4` } });
const nc = (b: Builder, x: number, y: number, tag: string, r = 2) => b.s('k-nc', x, y, tag, { terms: { 0: `${r}1`, 1: `${r}2` } });

/** Contact du disjoncteur puis bouton d'arrêt, sur la première colonne. */
function safety(b: Builder) {
  const q = b.s('q-aux-no', X, 20, 'Q1'), s = b.s('bp-nc', X, 100, 'S1', { label: 'Arrêt' });
  b.w(R, pt(X, 0), [q, 0]).w(R, [q, 1], [s, 0]);
  return s;
}
/** Bouton de marche doublé par le contact d'auto-maintien, entre y et y + 100. */
function start(b: Builder, x: number, y: number, tag: string, label: string, km: string) {
  const s = b.s('bp-no', x, y + 20, tag, { label }), k = no(b, x + HOLD - X, y + 20, km, 1);
  b.w(R, pt(x, y), [k, 0], [x + HOLD - X, y]).w(R, [k, 1], pt(x, y + 100), [x + HOLD - X, y + 100]);
  return s;
}
function lamp(b: Builder, x: number, y: number, h: number, from: string, tag: string, label: string, color: 'vert' | 'rouge' | 'blanc' | 'jaune') {
  const l = b.s('h-lamp', x, y, tag, { label, params: { lamp: color } });
  b.w(R, pt(x, 0), [from, 0]).w(R, [from, 1], [l, 0]).w(B, [l, 1], pt(x, h));
}
const fault = (b: Builder, x: number, y: number, h: number, tag: string) => lamp(b, x, y, h, b.s('q-aux-nc', x, 220, 'Q1'), tag, 'Défaut', 'rouge');

function cDirect(b: Builder) {
  const h = 460;
  rails(b, 390, h);
  const s1 = safety(b), s2 = start(b, X, 200, 'S2', 'Marche', 'KM1'), c = b.s('km-coil', X, 360, 'KM1', { label: 'Marche' });
  b.w(R, [s1, 1], [s2, 0]).w(R, [s2, 1], [c, 0]).w(B, [c, 1], pt(X, h));
  lamp(b, 290, 360, h, no(b, 290, 220, 'KM1', 2), 'H1', 'Marche', 'vert');
  fault(b, 390, 360, h, 'H2');
}

function cReverse(b: Builder) {
  const h = 510;
  rails(b, 700, h);
  const s1 = safety(b);
  const way = (x: number, btn: string, label: string, own: string, other: string) => {
    // Verrouillage électrique : la bobine d'un sens est coupée par le contact NC de l'autre.
    const s = start(b, x, 200, btn, label, own), v = nc(b, x, 320, other), c = b.s('km-coil', x, 410, own, { label });
    b.w(R, [s, 1], [v, 0]).w(R, [v, 1], [c, 0]).w(B, [c, 1], pt(x, h));
    return s;
  };
  const s2 = way(X, 'S2', 'Avant', 'KM1', 'KM2'), s3 = way(300, 'S3', 'Arrière', 'KM2', 'KM1');
  b.w(R, [s1, 1], [s2, 0]).w(R, pt(X, 180), [s3, 0], [300, 180]);
  lamp(b, 500, 410, h, no(b, 500, 220, 'KM1', 2), 'H1', 'Avant', 'vert');
  lamp(b, 600, 410, h, no(b, 600, 220, 'KM2', 2), 'H2', 'Arrière', 'blanc');
  fault(b, 700, 410, h, 'H3');
}

function cStar(b: Builder) {
  const h = 620;
  rails(b, 820, h);
  const s1 = safety(b), s2 = start(b, X, 200, 'S2', 'Marche', 'KM1');
  b.w(R, [s1, 1], [s2, 0]);
  // KM2 (étoile) se ferme d'abord et autorise KM1 ; après la temporisation, KM3 (triangle) le remplace.
  const t1 = b.s('kt-nc-on', X, 340, 'KT1'), v1 = nc(b, X, 430, 'KM3'), c2 = b.s('km-coil', X, 520, 'KM2', { label: 'Étoile' });
  b.w(R, [s2, 1], [t1, 0]).w(R, [t1, 1], [v1, 0]).w(R, [v1, 1], [c2, 0]).w(B, [c2, 1], pt(X, h));
  const a = no(b, 260, 340, 'KM2', 1), k = no(b, 340, 340, 'KM1', 2), c1 = b.s('km-coil', 260, 520, 'KM1', { label: 'Ligne' }), kt = b.s('kt-on', 420, 520, 'KT1', { params: { delay: 5 } });
  const t3 = b.s('kt-no-on', 590, 340, 'KT1'), v3 = nc(b, 590, 430, 'KM2'), c3 = b.s('km-coil', 590, 520, 'KM3', { label: 'Triangle' });
  b.w(R, pt(X, 320), [t3, 0], [590, 320]).w(R, pt(260, 320), [a, 0]).w(R, pt(340, 320), [k, 0]);
  b.w(R, [a, 1], [c1, 0]).w(R, [k, 1], pt(340, 420)).w(R, pt(260, 420), [kt, 0], [420, 420]).w(B, [c1, 1], pt(260, h)).w(B, [kt, 1], pt(420, h));
  b.w(R, [t3, 1], [v3, 0]).w(R, [v3, 1], [c3, 0]).w(B, [c3, 1], pt(590, h));
  lamp(b, 730, 520, h, no(b, 730, 220, 'KM1', 3), 'H1', 'Marche', 'vert');
  fault(b, 820, 520, h, 'H2');
}

/** Contacteur de ligne maintenu tant que l'appareil électronique est prêt (relais R1). */
function line(b: Builder, h: number) {
  const s1 = safety(b), s2 = b.s('bp-no', X, 220, 'S2', { label: 'Marche' }), k = no(b, HOLD, 220, 'KM1', 1), r = b.s('u-r1', HOLD, 310, 'U1'), c = b.s('km-coil', X, 430, 'KM1', { label: 'Ligne' });
  b.w(R, [s1, 1], [s2, 0]).w(R, pt(X, 200), [k, 0], [HOLD, 200]).w(R, [k, 1], [r, 0]).w(R, [r, 1], pt(X, 390), [HOLD, 390]);
  b.w(R, [s2, 1], [c, 0]).w(B, [c, 1], pt(X, h));
}

function cDrive(b: Builder) {
  const h = 530;
  rails(b, 390, h);
  line(b, h);
  lamp(b, 290, 430, h, b.s('u-r2', 290, 220, 'U1'), 'H1', 'Marche', 'vert');
  fault(b, 390, 430, h, 'H2');
  // Bornier du variateur : sens de marche par commutateur, vitesse par potentiomètre.
  const u = b.s('u-var-c', 560, 400, 'U1'), s = b.s('sa-3', 560, 200, 'SA1', { label: 'Avant 0 Arrière' });
  const r = b.s('r-pot3', 690, 270, 'RP1', { rot: 270, flip: true, label: 'Vitesse', value: '2,2 kΩ' });
  b.w(B, [s, 1], [u, 0]).w(B, [s, 3], [u, 1]).w(B, [u, 2], [s, 0], [640, 170], [560, 170]).w(B, pt(600, 170), [s, 2]);
  b.w(B, [u, 3], [r, 0], [680, 270]).w(B, [u, 5], [r, 1], [760, 270]).w(B, [r, 2], [u, 4]);
}

function cSoft(b: Builder) {
  const h = 530;
  rails(b, 610, h);
  line(b, h);
  // Le by-pass se ferme quand la rampe est terminée (relais R2).
  const r = b.s('u-r2', 270, 220, 'U1'), c = b.s('km-coil', 270, 430, 'KM2', { label: 'By-pass' });
  b.w(R, pt(X, 180), [r, 0], [270, 180]).w(R, [r, 1], [c, 0]).w(B, [c, 1], pt(270, h));
  lamp(b, 410, 430, h, no(b, 410, 220, 'KM1', 2), 'H1', 'Marche', 'vert');
  lamp(b, 510, 430, h, no(b, 510, 220, 'KM2', 1), 'H2', 'Régime', 'blanc');
  fault(b, 610, 430, h, 'H3');
  const u = b.s('u-soft-c', 740, 400, 'U1', { params: { delay: 5 } }), k = no(b, 740, 260, 'KM1', 3);
  b.w(B, [k, 1], [u, 0]).w(B, [k, 0], [u, 1], [740, 230], [780, 230]);
}

/* ───────────────────────── Sécurité ───────────────────────── */

/** Deux contacteurs en série : si l'un reste collé, l'autre coupe. */
function safePower(b: Builder) {
  const { src, q } = feeder(b);
  const k1 = b.s('km-3p', 0, 210, 'KM1', { label: 'Sécurité 1' }), k2 = b.s('km-3p', 0, 320, 'KM2', { label: 'Sécurité 2' }), m = b.s('m-3', 0, 440, 'M1');
  b.poles(N3, q, 3, k1, 0).poles(N3, k1, 3, k2, 0).poles(N3, k2, 3, m, 0).w(PE, [src, 3], [m, 3]);
}
/** Appareils d'une fonction de sécurité : module, bouton de réarmement, rang des contacts de contrôle. */
export interface Guarding { ks: string; reset: string; rank: number }
const LOW = 160, UNIT: Guarding = { ks: 'KS1', reset: 'S2', rank: 2 };
/** Barre +24 V en haut, barre 0 V à 190 sous le module. `y` : bornes du haut du module ; `named` : renvois vers une alimentation dessinée ailleurs. */
export function railsDC(b: Builder, x0: number, x1: number, x2: number, y: number, named = false) {
  const at = (def: string, h: number, tag: string) => b.s(named ? 'link' : def, x0, h, tag, { rot: named ? 90 : 270 }), h = y + LOW + 190, p = at('pot-24', 0, '+24V'), n = at('pot-0', h, '0V');
  b.w(R, [p, 0], pt(x1, 0)).w(B, [n, 0], pt(x2, h));
}
/** Boucle de départ du XPSUAF, de Y1 à Y2 : contacts à ouverture des deux contacteurs, puis bouton de réarmement. */
function restart(b: Builder, ks: string, y: number, { reset, rank }: Guarding) {
  const v1 = nc(b, 80, y + 20, 'KM1', rank), v2 = nc(b, 80, y + 90, 'KM2', rank), s = b.s('bp-no', 200, y + 50, reset, { label: 'Réarmement' });
  b.w(R, [ks, 7], [v1, 0]).w(R, [v1, 1], [v2, 0]).w(R, [v2, 1], [s, 1], [80, y + 160], [200, y + 160]).w(R, [s, 0], [ks, 8], [200, y + 30], [120, y + 30]);
}
/** Fusible en amont des sorties 13-14 et 23-24. */
export function safeFeed(b: Builder, ks: string) {
  const f = b.s('f-1', 240, 20, 'F1', { lx: 46 });
  b.w(R, pt(240, 0), [f, 0]).w(R, [f, 1], [ks, 10]).w(R, pt(240, 100), [ks, 12], [280, 100]);
}
/** Bobines des deux contacteurs, sur les sorties 13-14 et 23-24. `y` : bornes du bas du module. */
export function safeCoils(b: Builder, ks: string, y: number) {
  const h = y + 190;
  ([[11, 240, 280, 60], [13, 280, 420, 40]] as const).forEach(([i, x, at, d], n) => {
    const k = b.s('km-coil', at, y + 110, `KM${n + 1}`, { label: `Sécurité ${n + 1}` });
    b.w(R, [ks, i], [k, 0], [x, y + d], [at, y + d]).w(B, [k, 1], pt(at, h));
  });
}
/** Arrêt d'urgence à deux voies sur un XPSUAF : S11-S12 passe par le premier contact, S21-S22 par le second. */
export function stopUnit(b: Builder, y: number, g = UNIT) {
  const low = y + LOW, ks = b.s('xps-uaf', 0, y, g.ks, { params: { edge: true } }), s1 = b.s('au-2', 80, y - 120, 'S1', { label: 'Arrêt d’urgence' });
  b.w(R, pt(-90, 0), [ks, 0], [-90, y - 10], [0, y - 10]).w(B, [ks, 5], pt(-90, low + 190), [0, low + 20], [-90, low + 20]);
  b.w(R, [ks, 1], [s1, 0], [40, y - 30], [-60, y - 30], [-60, y - 140], [80, y - 140]).w(R, [s1, 1], [ks, 2]).w(R, [ks, 3], [s1, 3]).w(R, [s1, 2], [ks, 4], [120, y - 140], [160, y - 140]);
  restart(b, ks, low, g);
  return ks;
}
/** Barrière immatérielle à deux sorties statiques sur un XPSUAF. */
export function lightUnit(b: Builder, y: number, g = UNIT) {
  const low = y + LOW, tx = b.s('bi-e', -140, y - 230, 'B1'), rx = b.s('bi-r', 80, y - 230, 'B1'), ks = b.s('xps-uaf', 0, y, g.ks, { params: { edge: true } });
  b.w(R, pt(-140, 0), [tx, 0]).w(R, pt(80, 0), [rx, 0]).w(R, [rx, 1], [ks, 2]).w(R, [rx, 2], [ks, 4], [120, y - 20], [160, y - 20]);
  for (const [s, i, x, def, c] of [[tx, 1, -140, 'link', B], [tx, 2, -100, 'pe', PE], [rx, 3, 160, 'pe', PE], [rx, 4, 200, 'link', B]] as const) b.w(c, [s, i], [b.s(def, x, y - 60, def === 'pe' ? '' : '0V'), 0]);
  b.w(R, pt(-210, 0), [ks, 0], [-210, y - 10], [0, y - 10]).w(B, [ks, 5], pt(-60, low + 190), [0, low + 20], [-60, low + 20]).w(B, [ks, 6], pt(0, low + 20), [40, low + 20]);
  restart(b, ks, low, g);
  return ks;
}
function cStop(b: Builder) {
  railsDC(b, -110, 240, 420, 200);
  const ks = stopUnit(b, 200);
  safeFeed(b, ks);
  safeCoils(b, ks, 200 + LOW);
}
function cLight(b: Builder) {
  railsDC(b, -230, 240, 420, 260);
  const ks = lightUnit(b, 260, { ...UNIT, reset: 'S1' });
  safeFeed(b, ks);
  safeCoils(b, ks, 260 + LOW);
}

/** Transformateur protégé au primaire et au secondaire, qui alimente les barres 24 V~ et 0 V~. */
function supply(b: Builder) {
  const l1 = b.s('pot-l1', 0, 0, 'L1'), l2 = b.s('pot-l2', 40, 0, 'L2'), q = b.s('q-mt2', 0, 50, 'Q1', { label: 'Commande' });
  const t = b.s('t-mono', 0, 170, 'T1', { value: '400/24 V', params: { usec: 24 } }), f = b.s('f-1', 0, 280, 'F1');
  const p = b.s('link', 0, 380, '24V~'), n = b.s('link', 40, 380, '0V~');
  b.w(N3, [l1, 0], [q, 0]).w(N3, [l2, 0], [q, 1]).w(R, [q, 2], [t, 0]).w(R, [q, 3], [t, 1]).w(R, [t, 2], [f, 0]).w(R, [f, 1], [p, 0]).w(B, [t, 3], [n, 0]);
}

export const SUPPLY = 'c-24v';
export const BLOCKS: Block[] = [
  { id: 'p-reverse', cat: 'ens', kind: 'reverse', name: '2 sens de marche', hint: 'Verrouillage mécanique', keys: 'deux inverseur inversion moteur', make: reverse },
  { id: 'p-star', cat: 'ens', kind: 'star', name: 'Étoile-triangle', hint: 'Verrouillage mécanique', keys: 'démarrage y d moteur 6 bornes', make: star },
  { id: 'p-drive', cat: 'ens', kind: 'drive', name: 'Variateur de vitesse', hint: 'Avec contacteur de ligne', keys: 'fréquence altivar moteur', make: drive },
  { id: 'p-soft', cat: 'ens', kind: 'soft', name: 'Démarreur progressif', hint: 'Avec by-pass', keys: 'ralentisseur altistart moteur bypass', make: soft },
  { id: 'p-direct', cat: 'ens', kind: 'direct', name: 'Démarrage direct', hint: '1 sens de marche', keys: 'un moteur', make: direct },
  { id: 'p-safe', cat: 'ens', kind: 'safe', name: 'Départ sécurisé', hint: '2 contacteurs en série', keys: 'sécurité machine arrêt urgence barrière preventa redondance moteur', make: safePower },
  { id: 'c-reverse', cat: 'bcmd', kind: 'reverse', name: 'Commande 2 sens de marche', hint: 'Verrouillage électrique', keys: 'deux inverseur inversion', make: cReverse },
  { id: 'c-star', cat: 'bcmd', kind: 'star', name: 'Commande étoile-triangle', hint: 'Passage temporisé', keys: 'démarrage y d', make: cStar },
  { id: 'c-drive', cat: 'bcmd', kind: 'drive', name: 'Commande variateur', hint: 'Avant, arrière et consigne de vitesse', keys: 'fréquence altivar bornier', make: cDrive },
  { id: 'c-soft', cat: 'bcmd', kind: 'soft', name: 'Commande démarreur progressif', hint: 'By-pass en fin de rampe', keys: 'ralentisseur altistart bypass bornier', make: cSoft },
  { id: 'c-direct', cat: 'bcmd', kind: 'direct', name: 'Commande démarrage direct', hint: 'Marche, arrêt, auto-maintien', keys: '1 sens', make: cDirect },
  { id: 'c-safe', cat: 'bcmd', kind: 'safe', name: "Arrêt d'urgence et Preventa", hint: 'XPSUAF, 2 voies, réarmement', keys: 'sécurité machine module xps au contacteurs', make: cStop, dc: true },
  { id: 'c-light', cat: 'bcmd', kind: 'safe', name: 'Barrière immatérielle et Preventa', hint: 'Émetteur, récepteur, XPSUAF', keys: 'sécurité machine module xps ossd rideau contacteurs', make: cLight, dc: true },
  { id: SUPPLY, cat: 'bcmd', kind: 'supply', name: 'Alimentation 24 V~', hint: 'Transformateur 400/24 V protégé', keys: 'transfo barres potentiel', make: supply },
];
export const blockOf = (id: string) => BLOCKS.find((b) => b.id === id);

/** Le bloc complémentaire : la commande d'un ensemble, ou l'ensemble d'une commande. */
export const partnerOf = (b: Block) => BLOCKS.find((x) => x.kind === b.kind && x.cat !== b.cat);

/** Encombrement de chaque élément d'un folio, étiquettes et renvois compris. */
export const contentBoxes = (p: Project, f: Folio, refs: Refs): Box[] => [
  ...f.syms.map((s) => fullBox(getDef(p, s.def), s, refs.contacts.get(s.id), refs.coil.get(s.id))),
  ...f.wires.flatMap((w) => w.pts.slice(1).map((q, i) => boxOf([w.pts[i], q]))),
];

/** `box` : place à réserver, renvois compris ; `view` : dessin seul, pour les vignettes. */
export interface Drawn { block: Block; p: Project; f: Folio; box: Box; view: Box }
const cache = new Map<string, Drawn>();
/** Dessin d'un bloc, avec ses repères d'origine. */
export function drawn(id: string): Drawn {
  let d = cache.get(id);
  if (!d) {
    const block = blockOf(id)!, other = partnerOf(block), b = new Builder(block.name).folio(block.name), f = b.f;
    block.make(b);
    // La place des renvois est réservée comme si le bloc complémentaire était déjà posé.
    if (other) other.make(b.folio(other.name));
    const size = (refs: Refs) => unionBox(contentBoxes(b.p, f, refs));
    d = { block, p: { ...b.p, folios: [f] }, f, box: size(crossRefs(b.p)), view: size({ coil: new Map(), contacts: new Map() }) };
    cache.set(id, d);
  }
  return d;
}
