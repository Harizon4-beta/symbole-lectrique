import type { Project } from '../model/types';
import { Builder, emptyProject, pt } from './builder';
import { s7Grafcet, s7Ladder } from './programs';
import { crossroads, lampSketch, robotSketch } from './sketches';
import { lightUnit, railsDC, safeCoils, safeFeed, stopUnit } from '../symbols/blocks';

export interface Template { id: string; name: string; desc: string; tag: string; folio?: number; make: () => Project }

const N3 = 'noir' as const;

/** Départ commun : arrivée, sectionneur, transformateur de commande 400/24 V. */
function supplyPart(b: Builder, y: number) {
  const src = b.s('src-3ppe', 200, y, '');
  const q1 = b.s('q-sf3', 200, y + 70, 'Q1', { label: 'Sectionneur', value: '25 A aM' });
  b.poles(N3, src, 0, q1, 0);
  return { src, q1 };
}
function control(b: Builder, y1: number, y2: number, yq: number) {
  const q2 = b.s('q-mt2', 860, yq, 'Q2', { value: '1 A courbe D' });
  const t1 = b.s('t-mono', 860, yq + 120, 'T1', { value: '400/24 V 63 VA', params: { usec: 24 } });
  const f2 = b.s('f-1', 860, yq + 230, 'F2', { value: '2 A' });
  const a = b.s('link', 860, yq + 330, '24V~'), c = b.s('link', 900, yq + 330, '0V~', { lx: 30 });
  b.w(N3, pt(200, y1), [q2, 0], [860, y1]).w(N3, pt(240, y2), [q2, 1], [900, y2]);
  b.w('rouge', [q2, 2], [t1, 0]).w('rouge', [q2, 3], [t1, 1]);
  b.w('rouge', [t1, 2], [f2, 0]).w('rouge', [f2, 1], [a, 0]).w('bleu', [t1, 3], [c, 0]);
}

/** Folio de puissance d'un moteur à un sens de marche. */
function onePower(b: Builder, label: string, value: string, f: string) {
  b.folio('Puissance');
  const { src, q1 } = supplyPart(b, 60);
  const km = b.s('km-3p', 200, 290, 'KM1');
  const f1 = b.s('f-th3', 200, 410, 'F1', { value: f });
  const m = b.s('m-3', 200, 560, 'M1', { label, value });
  b.poles(N3, q1, 3, km, 0).poles(N3, km, 3, f1, 0).poles(N3, f1, 3, m, 0).w('vertjaune', [src, 3], [m, 3]);
  control(b, 240, 220, 270);
}

function direct(): Project {
  const b = new Builder('Démarrage direct moteur');
  onePower(b, 'Convoyeur', '2,2 kW', '4 à 6 A');

  b.folio('Commande');
  const p = b.s('link', 130, 80, '24V~', { rot: 90 }), n = b.s('link', 130, 690, '0V~', { rot: 90 });
  b.w('rouge', [p, 0], pt(840, 80)).w('bleu', [n, 0], pt(840, 690));
  const fc = b.s('f-th-nc', 300, 110, 'F1'), au = b.s('au-nc', 300, 200, 'S0', { label: "Arrêt d'urgence" }), s1 = b.s('bp-nc', 300, 290, 'S1', { label: 'Arrêt' });
  const s2 = b.s('bp-no', 300, 390, 'S2', { label: 'Marche' }), k = b.s('k-no', 400, 390, 'KM1', { terms: { 0: '13', 1: '14' } }), c = b.s('km-coil', 300, 560, 'KM1', { label: 'Moteur' });
  b.w('rouge', pt(300, 80), [fc, 0]).w('rouge', [fc, 1], [au, 0]).w('rouge', [au, 1], [s1, 0]).w('rouge', [s1, 1], [s2, 0]);
  b.w('rouge', pt(300, 370), [k, 0], [400, 370]).w('rouge', [k, 1], pt(300, 480), [400, 480]).w('rouge', [s2, 1], [c, 0]).w('bleu', [c, 1], pt(300, 690));
  const k2 = b.s('k-no', 620, 390, 'KM1', { terms: { 0: '23', 1: '24' } }), h1 = b.s('h-green', 620, 560, 'H1', { label: 'En marche', params: { lamp: 'vert' } });
  b.w('rouge', pt(620, 80), [k2, 0]).w('rouge', [k2, 1], [h1, 0]).w('bleu', [h1, 1], pt(620, 690));
  const fo = b.s('f-th-no', 840, 390, 'F1'), h2 = b.s('h-lamp', 840, 560, 'H2', { label: 'Défaut', params: { lamp: 'rouge' } });
  b.w('rouge', pt(840, 80), [fo, 0]).w('rouge', [fo, 1], [h2, 0]).w('bleu', [h2, 1], pt(840, 690));
  return b.p;
}

function reverse(): Project {
  const b = new Builder('Inversion du sens de marche');
  b.folio('Puissance');
  const { src, q1 } = supplyPart(b, 50);
  const k1 = b.s('km-3p', 200, 310, 'KM1', { label: 'Avant' }), k2 = b.s('km-3p', 440, 310, 'KM2', { label: 'Arrière', ly: -30 });
  b.s('km-vm@160', 280, 310, ''); b.poles(N3, q1, 3, k1, 0);
  [280, 260, 240].forEach((y, i) => b.w(N3, pt(200 + 40 * i, y), [k2, i], [440 + 40 * i, y]));
  const f1 = b.s('f-th3', 200, 460, 'F1', { value: '4 à 6 A' }), m = b.s('m-3', 200, 590, 'M1', { label: 'Portail', value: '1,5 kW' });
  b.poles(N3, k1, 3, f1, 0).poles(N3, f1, 3, m, 0).w('vertjaune', [src, 3], [m, 3]);
  b.w(N3, [k2, 3], pt(280, 390), [440, 390]).w(N3, [k2, 4], pt(240, 410), [480, 410]).w(N3, [k2, 5], pt(200, 430), [520, 430]);
  control(b, 220, 200, 260);

  b.folio('Commande');
  const p = b.s('link', 130, 70, '24V~', { rot: 90 }), n = b.s('link', 130, 700, '0V~', { rot: 90 });
  b.w('rouge', [p, 0], pt(940, 70)).w('bleu', [n, 0], pt(940, 700));
  const fc = b.s('f-th-nc', 260, 100, 'F1'), s0 = b.s('bp-nc', 260, 190, 'S0', { label: 'Arrêt' });
  b.w('rouge', pt(260, 70), [fc, 0]).w('rouge', [fc, 1], [s0, 0]);
  const col = (x: number, own: string, other: string, btn: string, label: string) => {
    const s = b.s('bp-no', x, 310, btn, { label }), k = b.s('k-no', x + 100, 310, own, { terms: { 0: '13', 1: '14' } });
    const v = b.s('k-nc', x, 440, other, { terms: { 0: '21', 1: '22' } }), c = b.s('km-coil', x, 570, own, { label });
    b.w('rouge', pt(x, 280), [k, 0], [x + 100, 280]).w('rouge', [k, 1], pt(x, 400), [x + 100, 400]).w('rouge', [s, 1], [v, 0]).w('rouge', [v, 1], [c, 0]).w('bleu', [c, 1], pt(x, 700));
    return s;
  };
  const s1 = col(260, 'KM1', 'KM2', 'S1', 'Avant');
  b.w('rouge', [s0, 1], [s1, 0]);
  const s2 = col(580, 'KM2', 'KM1', 'S2', 'Arrière');
  b.w('rouge', pt(260, 260), [s2, 0], [580, 260]);
  const fo = b.s('f-th-no', 940, 310, 'F1'), h = b.s('h-lamp', 940, 570, 'H1', { label: 'Défaut', params: { lamp: 'rouge' } });
  b.w('rouge', pt(940, 70), [fo, 0]).w('rouge', [fo, 1], [h, 0]).w('bleu', [h, 1], pt(940, 700));
  return b.p;
}

function starDelta(): Project {
  const b = new Builder('Démarrage étoile-triangle');
  b.folio('Puissance');
  const { src, q1 } = supplyPart(b, 50);
  const k1 = b.s('km-3p', 200, 290, 'KM1', { label: 'Ligne' }), k3 = b.s('km-3p', 440, 290, 'KM3', { label: 'Triangle' }), k2 = b.s('km-3p', 640, 290, 'KM2', { label: 'Étoile', ly: -30 });
  b.s('km-vm', 520, 290, '');
  const f1 = b.s('f-th3', 200, 380, 'F1', { value: '9 à 13 A' }), m = b.s('m-6', 200, 480, 'M1', { label: 'Ventilateur', value: '11 kW' });
  b.poles(N3, q1, 3, k1, 0).poles(N3, k1, 3, f1, 0).poles(N3, f1, 3, m, 0).w('vertjaune', [src, 3], [m, 3]);
  [270, 260, 250].forEach((y, i) => b.w(N3, pt(200 + 40 * i, y), [k3, i], [440 + 40 * i, y]));
  // Triangle : L1→W2, L2→U2, L3→V2
  [700, 680, 660].forEach((y, i) => b.w(N3, [k3, 3 + i], [m, 4 + i], [440 + 40 * i, y], [200 + 40 * i, y]));
  // Point étoile en amont de KM2.
  [410, 390, 370].forEach((y, i) => b.w(N3, [k2, 3 + i], pt(440 + 40 * i, y), [640 + 40 * i, y]));
  b.w(N3, [k2, 0], [k2, 2], [640, 270], [720, 270]).w(N3, [k2, 1], pt(680, 270));
  control(b, 220, 200, 240);

  b.folio('Commande');
  const p = b.s('link', 130, 70, '24V~', { rot: 90 }), n = b.s('link', 130, 710, '0V~', { rot: 90 });
  b.w('rouge', [p, 0], pt(1040, 70)).w('bleu', [n, 0], pt(1040, 710));
  const fc = b.s('f-th-nc', 240, 90, 'F1'), s1 = b.s('bp-nc', 240, 170, 'S1', { label: 'Arrêt' }), s2 = b.s('bp-no', 240, 270, 'S2', { label: 'Marche' }), k = b.s('k-no', 330, 270, 'KM1', { terms: { 0: '13', 1: '14' } });
  b.w('rouge', pt(240, 70), [fc, 0]).w('rouge', [fc, 1], [s1, 0]).w('rouge', [s1, 1], [s2, 0]).w('rouge', pt(240, 250), [k, 0], [330, 250]).w('rouge', [k, 1], pt(240, 360), [330, 360]);
  const c1 = b.s('km-coil', 240, 590, 'KM1', { label: 'Ligne' }), kt = b.s('kt-on', 420, 590, 'KT1', { params: { delay: 5 } });
  b.w('rouge', [s2, 1], [c1, 0]).w('bleu', [c1, 1], pt(240, 710));
  b.w('rouge', pt(240, 380), pt(800, 380)).w('rouge', pt(420, 380), [kt, 0]).w('bleu', [kt, 1], pt(420, 710));
  const branch = (x: number, timed: string, terms: Record<number, string>, other: string, own: string, label: string) => {
    const t = b.s(timed, x, 400, 'KT1', { terms }), v = b.s('k-nc', x, 490, other, { terms: { 0: '21', 1: '22' } }), c = b.s('km-coil', x, 590, own, { label });
    b.w('rouge', pt(x, 380), [t, 0]).w('rouge', [t, 1], [v, 0]).w('rouge', [v, 1], [c, 0]).w('bleu', [c, 1], pt(x, 710));
  };
  branch(620, 'kt-nc-on', { 0: '55', 1: '56' }, 'KM3', 'KM2', 'Étoile');
  branch(800, 'kt-no-on', { 0: '67', 1: '68' }, 'KM2', 'KM3', 'Triangle');
  const k3n = b.s('k-no', 1040, 400, 'KM3', { terms: { 0: '33', 1: '34' } }), h = b.s('h-green', 1040, 590, 'H1', { label: 'Régime établi', params: { lamp: 'vert' } });
  b.w('rouge', pt(1040, 70), [k3n, 0]).w('rouge', [k3n, 1], [h, 0]).w('bleu', [h, 1], pt(1040, 710));
  return b.p;
}

function twoWay(): Project {
  const b = new Builder('Éclairage va-et-vient');
  b.folio('Éclairage couloir');
  const src = b.s('src-1pnpe', 400, 50, ''), q = b.s('q-dd2', 400, 130, 'Q1', { label: 'Éclairage', value: '10 A courbe C 30 mA' });
  const s1 = b.s('t-vv', 420, 340, 'S1', { rot: 180, label: 'Entrée' }), s2 = b.s('t-vv', 380, 430, 'S2', { label: 'Palier' }), e = b.s('t-lum', 400, 560, 'E1', { label: 'Couloir', params: { lamp: 'blanc' } });
  b.w('rouge', [src, 0], [q, 0]).w('bleu', [src, 1], [q, 1]).w('rouge', [q, 2], [s1, 2]);
  b.w('noir', [s1, 1], [s2, 0]).w('noir', [s1, 0], [s2, 1]).w('noir', [s2, 2], [e, 0]);
  b.w('bleu', [q, 3], [e, 1], [440, 240], [560, 240], [560, 650], [400, 650]);
  return b.p;
}

function building(): Project {
  const b = new Builder('Tableau tertiaire');
  b.folio('Distribution');
  const src = b.s('src-1pnpe', 200, 50, ''), q0 = b.s('q-id2', 200, 110, 'Q0', { value: '40 A 30 mA type A' });
  b.w('rouge', [src, 0], [q0, 0]).w('bleu', [src, 1], [q0, 1]);
  const qs = [320, 560, 800, 1020].map((x, i) => b.s('q-mt1n', x, 270, `Q${i + 1}`, { label: ['Couloir', 'Prises', 'Eau chaude', 'Bureau'][i], value: ['10 A', '16 A', '20 A', '10 A'][i] }));
  b.w('rouge', [q0, 2], [qs[3], 0], [200, 220], [1020, 220]).w('bleu', [q0, 3], [qs[3], 1], [240, 240], [1060, 240]);
  [0, 1, 2].forEach((i) => b.w('rouge', pt([320, 560, 800][i], 220), [qs[i], 0]).w('bleu', pt([360, 600, 840][i], 240), [qs[i], 1]));
  // Couloir : télérupteur
  const s1 = b.s('t-bp', 260, 400, 'S1', { label: 'Couloir' }), kl = b.s('t-tl', 320, 500, 'KL1'), e1 = b.s('t-lum', 320, 600, 'E1', { params: { lamp: 'blanc' } });
  b.w('rouge', [qs[0], 2], [kl, 0]).w('rouge', pt(320, 380), [s1, 0], [260, 380]).w('noir', [s1, 1], [kl, 2]).w('noir', [kl, 1], [e1, 0]);
  b.w('bleu', [qs[0], 3], [kl, 3], [360, 700], [260, 700]).w('bleu', [e1, 1], pt(320, 700));
  // Prises
  const xs = b.s('t-pc', 560, 450, 'XS1', { label: 'Bureau' });
  b.w('rouge', [qs[1], 2], [xs, 0]).w('bleu', [qs[1], 3], [xs, 1]);
  // Chauffe-eau commandé par horloge
  const h = b.s('t-clock', 740, 400, 'KT1', { label: 'Horloge' }), km = b.s('t-jn', 800, 500, 'KM1'), ce = b.s('t-ce', 800, 610, 'E2', { label: 'Chauffe-eau', value: '2 kW' });
  b.w('rouge', [qs[2], 2], [km, 0]).w('bleu', [qs[2], 3], [km, 1]).w('rouge', pt(800, 380), [h, 0], [740, 380]).w('noir', [h, 1], [km, 4]);
  b.w('bleu', [km, 5], pt(840, 480), [740, 580], [770, 580], [770, 480]).w('noir', [km, 2], [ce, 0]).w('bleu', [km, 3], [ce, 1]);
  b.w('vertjaune', [src, 2], [ce, 2], [280, 200], [880, 200]).w('vertjaune', pt(640, 200), [xs, 2]);
  // Bureau
  const s2 = b.s('t-sa', 1020, 410, 'S2', { label: 'Bureau' }), e3 = b.s('t-fluo', 1020, 520, 'E3', { params: { lamp: 'blanc' } });
  b.w('rouge', [qs[3], 2], [s2, 0]).w('noir', [s2, 1], [e3, 0]).w('bleu', [e3, 1], [qs[3], 3], [1020, 650], [1060, 650]);
  return b.p;
}

function plc(): Project {
  const b = new Builder('Automate 24 V DC');
  b.folio('Entrées et sorties');
  const src = b.s('src-1pnpe', 140, 50, ''), q = b.s('q-mt1n', 140, 120, 'Q1', { value: '6 A' }), g = b.s('g-24', 140, 260, 'G1', { value: '24 V 5 A' });
  b.w('noir', [src, 0], [q, 0]).w('bleu', [src, 1], [q, 1]).w('noir', [q, 2], [g, 0]).w('bleu', [q, 3], [g, 1]).w('vertjaune', [src, 2], [g, 2]);
  const a1 = b.s('a-in', 420, 250, 'A1'), a2 = b.s('a-out', 420, 420, 'A2');
  b.w('bleu', [g, 3], pt(860, 80), [140, 390], [320, 390], [320, 80]);
  b.w('bleu', [g, 4], pt(800, 700), [180, 700]);
  [['bp-no', 'S1', 'Marche'], ['bp-nc', 'S2', 'Arrêt'], ['b-fc-no', 'S3', 'Avancé'], ['b-p-no', 'B1', 'Pression']].forEach(([d, t, l], i) => {
    const x = 420 + 80 * i, s = b.s(d, x, 140, t);
    b.w('bleu', pt(x, 80), [s, 0]).w('bleu', [s, 1], [a1, 2 * i]);
    b.f.texts.push({ id: `t${i}`, x: x + 6, y: 226, s: l, size: 9 });
  });
  b.w('bleu', [a1, 8], pt(800, 700), [740, 230], [800, 230]).w('bleu', pt(860, 80), [a2, 0], [860, 390], [740, 390]);
  [['ka-coil', 'KA1'], ['km-coil', 'KM1'], ['y-ev', 'YV1'], ['h-green', 'H1']].forEach(([d, t], i) => {
    const x = 420 + 80 * i, s = b.s(d, x, 570, t, d === 'h-green' ? { params: { lamp: 'vert' } } : {});
    b.w('bleu', [a2, 1 + 2 * i], [s, 0]).w('bleu', [s, 1], pt(x, 700));
  });
  return b.p;
}

/** Carte UNO R3 : écran, capteur, bouton, LED et relais qui commande une lampe 230 V. */
function arduino(): Project {
  const b = new Builder('Arduino UNO et relais');
  b.folio('Carte et modules');
  const a = b.s('mcu-uno', 360, 200, 'A1'), p1 = b.s('ds-oled', 780, 160, 'P1'), b1 = b.s('sn-dht', 780, 320, 'B1'), k1 = b.s('el-rel1', 780, 460, 'K1', { params: { trig: 'H' } });
  // Barres 5 V et GND
  b.w('rouge', [a, 3], pt(740, 460), [320, 340], [320, 100], [740, 100]).w('noir', pt(720, 160), pt(200, 700), [720, 700]);
  b.w('rouge', pt(740, 180), [p1, 1]).w('rouge', pt(740, 320), [b1, 0]).w('rouge', pt(740, 460), [k1, 0]);
  b.w('noir', pt(720, 160), [p1, 0]).w('noir', [a, 16], pt(720, 260)).w('noir', pt(720, 380), [b1, 3]).w('noir', pt(720, 480), [k1, 1]);
  b.w('vert', [a, 13], [p1, 2]).w('jaune', [a, 14], [p1, 3]).w('vert', [a, 20], [b1, 1]).w('vert', [a, 27], [k1, 2]);
  const r1 = b.s('r-1', 680, 560, 'R1', { value: '220 Ω' }), v1 = b.s('el-led', 680, 630, 'V1', { params: { lamp: 'vert' } }), s1 = b.s('el-tact', 580, 580, 'S1');
  b.w('vert', [a, 28], [s1, 0]).w('noir', [s1, 2], pt(580, 700));
  b.w('vert', [a, 24], [r1, 0], [680, 440]).w('vert', [r1, 1], [v1, 0]).w('noir', [v1, 1], pt(680, 700));
  const rp = b.s('r-pot3', 200, 430, 'RP1', { value: '10 kΩ' });
  b.w('rouge', pt(320, 340), [rp, 0], [200, 340]).w('vert', [rp, 2], [a, 7]).w('noir', [rp, 1], pt(200, 700));
  // Circuit 230 V, sous la place que prend l'image de l'écran en simulation
  const src = b.s('src-1pn', 1020, 270, ''), q = b.s('q-mt1n', 1020, 340, 'Q1', { value: '10 A courbe C' }), e = b.s('t-lum', 1060, 580, 'E1', { rot: 180, params: { lamp: 'blanc' } });
  b.w('noir', [src, 0], [q, 0]).w('bleu', [src, 1], [q, 1]).w('noir', [q, 2], [k1, 4], [1020, 480]).w('bleu', [q, 3], [e, 1]).w('noir', [k1, 3], [e, 0], [980, 460], [980, 610], [1060, 610]);
  b.p.progs = lampSketch();
  return b.p;
}

/** ESP32-C3 : deux moteurs par L298N, capteur de distance, batterie 12 V et convertisseur 5 V. */
function esp32(): Project {
  const b = new Builder('ESP32 et moteurs');
  b.folio('Carte et moteurs');
  const gnd = (x: number, y: number) => b.s('pot-gnd', x, y, '');
  const a = b.s('mcu-c3', 440, 300, 'A1'), u = b.s('el-l298', 780, 340, 'U1'), g2 = b.s('g-buck', 860, 180, 'G2', { flip: true, value: '5 V' });
  b.w('rouge', [g2, 2], [a, 8], [660, 180], [660, 300]).w('noir', [g2, 3], [a, 9], [680, 220], [680, 320]);
  // GPIO2, GPIO8 et GPIO9 servent au démarrage de la carte : les moteurs ne sont pas dessus.
  b.w('vert', [a, 11], [u, 1]).w('vert', [a, 12], [u, 2]).w('vert', [a, 14], [u, 3], [680, 420], [680, 400]).w('vert', [a, 15], [u, 4], [720, 440], [720, 420]);
  // Capteur I2C en 3,3 V et bouton
  const v3 = b.s('link', 300, 320, '3V3', { rot: 180 }), t = b.s('sn-tof', 280, 340, 'B1', { flip: true }), s2 = b.s('el-tact', 420, 480, 'S2', { label: 'Départ' });
  b.s('link', 620, 340, '3V3', { rot: 270 });
  b.w('rouge', [v3, 0], [t, 0], [300, 340]).w('vert', [t, 2], [a, 4]).w('jaune', [t, 3], [a, 3], [400, 400], [400, 360]);
  b.w('noir', [t, 1], [gnd(330, 440), 0], [330, 360]).w('vert', [a, 5], [s2, 0], [420, 400]).w('noir', [s2, 2], [gnd(420, 560), 0]);
  // Moteurs
  const m1 = b.s('ac-dc', 1020, 260, 'M1', { label: 'Gauche' }), m2 = b.s('ac-dc', 1020, 400, 'M2', { label: 'Droite' });
  b.w('noir', [u, 7], [m1, 0], [940, 340], [940, 240], [1020, 240]).w('noir', [u, 8], [m1, 1], [1020, 360]);
  b.w('noir', [u, 9], [m2, 0], [1020, 380]).w('noir', [u, 10], [m2, 1], [960, 400], [960, 480], [1020, 480]);
  // Batterie, fusible et interrupteur
  const s1 = b.s('sa-2', 1120, 480, 'S1'), f1 = b.s('f-1', 1120, 550, 'F1', { value: '5 A' }), g1 = b.s('g-12v', 1120, 630, 'G1');
  b.w('rouge', [g1, 0], [f1, 1]).w('rouge', [f1, 0], [s1, 1]).w('rouge', [s1, 0], [g2, 0], [1120, 180]).w('noir', [g1, 1], [gnd(1120, 700), 0]);
  b.w('rouge', [u, 11], pt(1120, 380), [940, 440], [940, 540], [1050, 540], [1050, 380]).w('noir', [u, 12], [gnd(920, 480), 0], [920, 460]).w('noir', [g2, 1], [gnd(880, 240), 0], [880, 220]);
  b.p.progs = robotSketch();
  return b.p;
}

/** Vérin en cycle aller-retour : le circuit d'air et sa commande par relais, sur le même folio pour les voir vivre ensemble. */
function pneumatic(): Project {
  const b = new Builder('Vérin pneumatique');
  b.folio('Vérin et commande');
  const a1 = b.s('fl-cyl2s', 300, 90, 'A1', { label: 'Poussoir', value: 'Ø 32, course 100', params: { marks: ['B1', 'B2'] }, lx: -120, ly: 58 });
  const z2 = b.s('fl-rdu', 280, 210, 'Z2', { flip: true }), z3 = b.s('fl-rdu', 400, 210, 'Z3');
  b.w('bleu', [a1, 0], [z2, 1], [300, 180], [280, 180]).w('bleu', [a1, 1], [z3, 1], [380, 180], [400, 180]);
  const v1 = b.s('pn-52-ev', 320, 400, 'V1', { params: { marks: ['YV1'] } });
  b.w('bleu', [z2, 0], [v1, 0], [280, 370], [320, 370]).w('bleu', [z3, 0], [v1, 1], [400, 370], [360, 370]);
  const s1 = b.s('pn-sil', 300, 520, 'Z4'), s2 = b.s('pn-sil', 380, 520, 'Z5');
  b.w('bleu', [v1, 2], [s1, 0], [320, 500], [300, 500]).w('bleu', [v1, 4], [s2, 0], [360, 500], [380, 500]);
  const z1 = b.s('pn-frls', 160, 640, 'Z1', { params: { bar: 6 } }), src = b.s('pn-src', 100, 660, 'AIR');
  b.w('bleu', [src, 0], [z1, 0], [100, 640]).w('bleu', [z1, 1], [v1, 3], [340, 640]);

  const p = b.s('pot-24', 620, 80, '+24V', { rot: 270 }), n = b.s('pot-0', 620, 700, '0V', { rot: 270 });
  b.w('bleu', [p, 0], pt(1100, 80)).w('bleu', [n, 0], pt(1100, 700));
  const stop = b.s('bp-nc', 740, 100, 'S2', { label: 'Arrêt' }), go = b.s('bp-no', 740, 200, 'S1', { label: 'Départ cycle' }), in_ = b.s('b-mag-no', 740, 290, 'B1', { label: 'Tige rentrée' });
  const end = b.s('k-nc', 740, 400, 'KA2'), ka1 = b.s('ka-coil', 740, 570, 'KA1', { label: 'Cycle' }), hold = b.s('k-no', 850, 240, 'KA1', { terms: { 0: '13', 1: '14' } });
  b.w('bleu', pt(740, 80), [stop, 0]).w('bleu', [stop, 1], [go, 0]).w('bleu', [go, 1], [in_, 0]).w('bleu', [in_, 1], [end, 0]).w('bleu', [end, 1], [ka1, 0]).w('bleu', [ka1, 1], pt(740, 700));
  b.w('bleu', pt(740, 180), [hold, 0], [850, 180]).w('bleu', [hold, 1], pt(740, 370), [850, 370]);
  const out = b.s('b-mag-no', 960, 400, 'B2', { label: 'Tige sortie' }), ka2 = b.s('ka-coil', 960, 570, 'KA2', { label: 'Retour' });
  b.w('bleu', pt(960, 80), [out, 0]).w('bleu', [out, 1], [ka2, 0]).w('bleu', [ka2, 1], pt(960, 700));
  const k = b.s('k-no', 1100, 400, 'KA1', { terms: { 0: '23', 1: '24' } }), yv = b.s('y-dist', 1100, 570, 'YV1', { label: 'Sortie' });
  b.w('bleu', pt(1100, 80), [k, 0]).w('bleu', [k, 1], [yv, 0]).w('bleu', [yv, 1], pt(1100, 700));
  return b.p;
}

/** Groupe hydraulique, distributeur 4/3 et vérin maintenu en position ; le moteur de la pompe est au second folio. */
function hydraulic(): Project {
  const b = new Builder('Groupe hydraulique');
  b.folio('Hydraulique et commande');
  const a1 = b.s('fl-cyl2', 300, 70, 'A1', { label: 'Bridage', value: 'Ø 50/28, course 100', lx: -120, ly: 50 }), v3 = b.s('fl-pock2', 320, 180, 'V3'), v2 = b.s('hy-43h-ev', 330, 340, 'V2', { params: { marks: ['YV1', 'YV2'] } });
  b.w('noir', [a1, 0], [v3, 2], [300, 160], [320, 160]).w('noir', [a1, 1], [v3, 3], [380, 160], [360, 160]);
  b.w('noir', [v3, 0], [v2, 0], [320, 310], [330, 310]).w('noir', [v3, 1], [v2, 1], [360, 310], [350, 310]);
  // Pression : pompe, limiteur, manomètre ; retour au réservoir par le filtre
  const p1 = b.s('hy-pumpm', 220, 540, 'P1', { value: '6 l/min', params: { marks: ['M1'] } }), v1 = b.s('hy-relief', 430, 520, 'V1', { params: { bar: 100 } }), g = b.s('fl-gauge', 100, 410, 'G1');
  b.w('noir', [p1, 0], [v2, 2], [220, 500], [330, 500]).w('noir', pt(330, 500), [v1, 0], [430, 500]).w('noir', [g, 0], pt(220, 500), [100, 500]);
  const z1 = b.s('hy-filter', 540, 600, 'Z1', { rot: 180 });
  b.w('noir', [v2, 3], [z1, 0], [350, 450], [540, 450]);
  const tank = (x: number, y: number) => b.s('hy-tank', x, y, '');
  b.w('noir', [p1, 1], [tank(220, 670), 0]).w('noir', [v1, 1], [tank(430, 670), 0]).w('noir', [z1, 1], [tank(540, 670), 0]);

  const p = b.s('link', 640, 70, '24V~', { rot: 90 }), n = b.s('link', 640, 710, '0V~', { rot: 90 });
  b.w('rouge', [p, 0], pt(1000, 70)).w('bleu', [n, 0], pt(1100, 710));
  const fc = b.s('f-th-nc', 760, 90, 'F1'), s1 = b.s('bp-nc', 760, 180, 'S1', { label: 'Arrêt' }), s2 = b.s('bp-no', 760, 300, 'S2', { label: 'Marche' }), k = b.s('k-no', 860, 300, 'KM1', { terms: { 0: '13', 1: '14' } }), c = b.s('km-coil', 760, 580, 'KM1', { label: 'Pompe' });
  b.w('rouge', pt(760, 70), [fc, 0]).w('rouge', [fc, 1], [s1, 0]).w('rouge', [s1, 1], [s2, 0]).w('rouge', [s2, 1], [c, 0]).w('bleu', [c, 1], pt(760, 710));
  b.w('rouge', pt(760, 270), [k, 0], [860, 270]).w('rouge', [k, 1], pt(760, 390), [860, 390]);
  // Pas de mouvement sans pompe ; le commutateur interdit de commander les deux bobines à la fois.
  const k2 = b.s('k-no', 1000, 180, 'KM1', { terms: { 0: '23', 1: '24' } }), s3 = b.s('sa-3', 1000, 400, 'S3', { label: 'Vérin' }), y1 = b.s('y-dist', 960, 580, 'YV1', { label: 'Sortie' }), y2 = b.s('y-dist', 1100, 580, 'YV2', { label: 'Rentrée' });
  b.w('rouge', pt(1000, 70), [k2, 0]).w('rouge', [k2, 1], [s3, 0]).w('rouge', pt(1000, 370), [s3, 2], [1040, 370]);
  b.w('rouge', [s3, 1], [y1, 0], [1000, 520], [960, 520]).w('rouge', [s3, 3], [y2, 0], [1040, 520], [1100, 520]).w('bleu', [y1, 1], pt(960, 710)).w('bleu', [y2, 1], pt(1100, 710));

  onePower(b, 'Pompe hydraulique', '1,5 kW', '2,5 à 4 A');
  return b.p;
}

/** Arrêt d'urgence et barrière immatérielle, chacun sur son module Preventa : leurs sorties en série tiennent deux contacteurs. */
function safety(): Project {
  const b = new Builder('Sécurité machine'), B = 'bleu' as const;
  b.folio('Puissance');
  const src = b.s('src-3pnpe', 200, 50, ''), q1 = b.s('q-gv', 200, 160, 'Q1', { label: 'Presse', value: '4 à 6,3 A' }), m = b.s('m-3', 200, 570, 'M1', { label: 'Presse', value: '2,2 kW' });
  const k1 = b.s('km-3p', 200, 310, 'KM1', { label: 'Sécurité 1' }), k2 = b.s('km-3p', 200, 430, 'KM2', { label: 'Sécurité 2' });
  b.poles(N3, src, 0, q1, 0).poles(N3, q1, 3, k1, 0).poles(N3, k1, 3, k2, 0).poles(N3, k2, 3, m, 0).w('vertjaune', [src, 4], [m, 3], [360, 530], [320, 530]);
  const q2 = b.s('q-mt1n', 640, 190, 'Q2', { label: 'Commande', value: '6 A courbe C' }), g1 = b.s('g-24', 640, 350, 'G1', { value: '2,5 A' });
  b.w(N3, pt(200, 110), [q2, 0], [640, 110]).w(B, [src, 3], [q2, 1], [320, 130], [680, 130]).w(N3, [q2, 2], [g1, 0]).w(B, [q2, 3], [g1, 1]).w('vertjaune', pt(360, 320), [g1, 2], [720, 320]);
  b.w(B, [g1, 3], [b.s('link', 640, 540, '+24V'), 0]).w(B, [g1, 4], [b.s('link', 680, 540, '0V'), 0]);

  b.folio("Arrêt d'urgence");
  railsDC(b, -110, 240, -90, 200, true);
  const ks1 = stopUnit(b, 200);
  safeFeed(b, ks1);
  b.w(B, [ks1, 11], [b.s('link', 240, 420, 'AU1'), 0]).w(B, [ks1, 13], [b.s('link', 280, 420, 'AU2'), 0]).shift(420, 90);

  b.folio('Barrière immatérielle');
  railsDC(b, -230, 320, 600, 260, true);
  const ks2 = lightUnit(b, 260, { ks: 'KS2', reset: 'S3', rank: 3 }), h1 = b.s('h-lamp', 600, 530, 'H1', { label: 'Barrière active', params: { lamp: 'vert' } });
  // Sans l'arrêt d'urgence réarmé, rien n'arrive sur 13 et 23.
  b.w(B, [b.s('link', 240, 220, 'AU1', { rot: 180 }), 0], [ks2, 10]).w(B, [b.s('link', 280, 220, 'AU2', { rot: 180 }), 0], [ks2, 12]);
  safeCoils(b, ks2, 420);
  b.w(B, pt(320, 0), [ks2, 14]).w(B, [ks2, 15], [h1, 0], [320, 440], [600, 440]).w(B, [h1, 1], pt(600, 610)).shift(380, 80);
  return b.p;
}

export const TEMPLATES: Template[] = [
  { id: 'direct', name: 'Démarrage direct', desc: 'Moteur triphasé, un sens de marche', tag: 'Industriel', folio: 1, make: direct },
  { id: 'reverse', name: 'Inversion de sens', desc: 'Deux contacteurs verrouillés', tag: 'Industriel', make: reverse },
  { id: 'star', name: 'Étoile-triangle', desc: 'Démarrage temporisé, moteur 6 bornes', tag: 'Industriel', make: starDelta },
  { id: 's7-ladder', name: 'S7-1200 en Ladder', desc: 'Convoyeur, comptage, programme simulé', tag: 'Automate', folio: 1, make: s7Ladder },
  { id: 's7-grafcet', name: 'S7-1200 en GRAFCET', desc: 'Perçage à deux vérins, boîte à boutons, cycle simulé', tag: 'Automate', make: s7Grafcet },
  { id: 'safety', name: 'Sécurité machine', desc: 'Arrêt d’urgence, barrière, modules Preventa', tag: 'Sécurité', folio: 1, make: safety },
  { id: 'plc', name: 'Automate 24 V DC', desc: 'Entrées et sorties TOR', tag: 'Industriel', make: plc },
  { id: 'pneumatic', name: 'Vérin pneumatique', desc: 'Distributeur, capteurs, cycle par relais', tag: 'Pneumatique', make: pneumatic },
  { id: 'hydraulic', name: 'Groupe hydraulique', desc: 'Pompe, distributeur 4/3, vérin', tag: 'Hydraulique', make: hydraulic },
  { id: 'arduino', name: 'Arduino et relais', desc: 'Écran, capteur, lampe 230 V, code simulé', tag: 'Électronique', make: arduino },
  { id: 'lights', name: 'Carrefour à feux', desc: 'Carte UNO, deux feux, code simulé', tag: 'Électronique', make: crossroads },
  { id: 'esp32', name: 'ESP32 et moteurs', desc: 'Robot, capteur de distance, code simulé', tag: 'Électronique', make: esp32 },
  { id: 'twoway', name: 'Va-et-vient', desc: 'Éclairage commandé de deux points', tag: 'Tertiaire', make: twoWay },
  { id: 'building', name: 'Tableau tertiaire', desc: 'Télérupteur, prises, chauffe-eau', tag: 'Tertiaire', make: building },
];
export { emptyProject };
