import type { Project } from '../model/types';
import { uid } from '../model/geom';
import { go, init, lad, on, program, rung, sfc, step, tr } from '../plc/build';
import { Builder, pt } from './builder';

const DC = 'bleu' as const;

/** Convoyeur commandé par un S7-1200, programmé en Ladder : marche, défaut, comptage et arrêt en fin de lot. */
export function s7Ladder(): Project {
  const b = new Builder('Convoyeur S7-1200');
  b.folio('Puissance');
  const src = b.s('src-3pnpe', 200, 50, ''), q1 = b.s('q-gv', 200, 170, 'Q1', { label: 'Convoyeur', value: '2,5 à 4 A' }), km = b.s('km-3p', 200, 340, 'KM1'), m = b.s('m-3', 200, 520, 'M1', { label: 'Convoyeur', value: '1,5 kW' });
  b.poles('noir', src, 0, q1, 0).poles('noir', q1, 3, km, 0).poles('noir', km, 3, m, 0).w('vertjaune', [src, 4], [m, 3], [360, 470], [320, 470]);
  const q2 = b.s('q-mt1n', 640, 190, 'Q2', { label: 'Commande', value: '6 A courbe C' }), g1 = b.s('s7-pm1207', 640, 350, 'G1');
  b.w('noir', pt(200, 110), [q2, 0], [640, 110]).w('bleu', [src, 3], [q2, 1], [320, 130], [680, 130]).w('noir', [q2, 2], [g1, 0]).w('bleu', [q2, 3], [g1, 1]).w('vertjaune', pt(360, 320), [g1, 2], [720, 320]);
  const p = b.s('link', 640, 560, '+24V'), n = b.s('link', 720, 560, '0V');
  b.w(DC, [g1, 3], [p, 0]).w(DC, [g1, 5], [n, 0]);

  b.folio('Automate');
  const up = b.s('link', 130, 80, '+24V', { rot: 90 }), low = b.s('link', 130, 700, '0V', { rot: 90 }), a = b.s('s7-1214-dcr', 180, 330, 'A1', { label: 'Automate' });
  b.w(DC, [up, 0], pt(880, 80)).w(DC, [low, 0], pt(960, 700)).w(DC, pt(180, 80), [a, 0]).w(DC, [a, 1], pt(150, 700), [220, 300], [150, 300]).w(DC, pt(220, 300), [a, 5], [380, 300]);
  b.w('vertjaune', [b.s('pe', 260, 280, '', { rot: 180 }), 0], [a, 2]);
  // L'arrêt d'urgence coupe l'alimentation des sorties sans passer par le programme ; son second contact l'en informe.
  const s0 = b.s('au-2', 320, 110, 'S0', { label: 'Arrêt d’urgence' });
  b.w(DC, pt(320, 80), [s0, 0]).w(DC, pt(360, 80), [s0, 2]).w(DC, [s0, 1], [a, 23], [320, 210], [100, 210], [100, 510], [660, 510]).w(DC, [s0, 3], [a, 6], [360, 210], [420, 210]);
  ([['bp-nc', 'S1', 'Arrêt', 480], ['bp-no', 'S2', 'Marche', 590], ['b-opt-no', 'B1', 'Pièce', 740], ['q-aux-no', 'Q1', '', 880]] as const).forEach(([d, t, label, x], i) => {
    const s = b.s(d, x, 110, t, label ? { label } : {}), at = 460 + 40 * i, y = 210 + 20 * i;
    b.w(DC, pt(x, 80), [s, 0]).w(DC, [s, 1], [a, 7 + i], [x, y], [at, y]);
  });
  ([['km-coil', 'KM1', 'Convoyeur'], ['h-green', 'H1', 'En marche'], ['h-lamp', 'H2', 'Défaut']] as const).forEach(([d, t, label], i) => {
    const x = 700 + 130 * i, s = b.s(d, x, 570, t, { label, ...(i ? { params: { lamp: i === 1 ? 'vert' as const : 'rouge' as const } } : {}) }), at = 700 + 40 * i, y = 530 - 20 * i;
    b.w(DC, [a, 24 + i], [s, 0], ...(i ? [[at, y], [x, y]] as [number, number][] : [])).w(DC, [s, 1], pt(x, 700));
  });
  b.p.progs = [program('A1', [lad('Convoyeur',
    rung('[ I0.2 | Q0.0 ] I0.1 I0.0 I0.4 /M10.0 (Q0.0)', 'Marche du convoyeur'),
    rung('Q0.0 (Q0.1)', 'Voyant de marche'),
    rung('[ /I0.0 | /I0.4 ] M0.5 (Q0.2)', 'Défaut : le voyant clignote'),
    rung('Q0.0 I0.3 {CTU C1 5 R=I0.2}', 'Comptage des pièces'),
    rung('C1 {TON T1 2s} (M10.0)', 'Lot terminé : arrêt 2 s après la dernière pièce'),
  )], { 'M10.0': { n: 'Lot_fini', c: 'Lot terminé' }, C1: { n: 'Pieces', c: 'Pièces du lot' } })];
  return b.p;
}

/** Poste de perçage à deux vérins, commandé par un S7-1200 et décrit par un GRAFCET. */
export function s7Grafcet(): Project {
  const b = new Builder('Perçage S7-1200');
  b.folio('Pneumatique');
  const line = 620, air = b.s('pn-src', 80, 640, 'AIR'), z1 = b.s('pn-frls', 140, line, 'Z1', { params: { bar: 6 } });
  b.w('bleu', [air, 0], [z1, 0], [80, line]);
  ([['A2', 'Serrage', 1], ['A3', 'Perçage', 3]] as const).forEach(([tag, label, k], i) => {
    const x = 420 + 380 * i, c = b.s('fl-cyl2s', x, 100, tag, { label, value: 'Ø 32, course 100', params: { marks: [`B${k}`, `B${k + 1}`] }, lx: -130, ly: 58 });
    const r1 = b.s('fl-rdu', x - 20, 220, `Z${2 * k}`, { flip: true }), r2 = b.s('fl-rdu', x + 100, 220, `Z${2 * k + 1}`), v = b.s('pn-52-2ev', x + 20, 400, `V${i + 1}`, { params: { marks: [`YV${k}`, `YV${k + 1}`] } });
    b.w('bleu', [c, 0], [r1, 1], [x, 190], [x - 20, 190]).w('bleu', [c, 1], [r2, 1], [x + 80, 190], [x + 100, 190]).w('bleu', [r1, 0], [v, 0], [x - 20, 370], [x + 20, 370]).w('bleu', [r2, 0], [v, 1], [x + 100, 370], [x + 60, 370]);
    const s1 = b.s('pn-sil', x, 520, `Z${2 * k + 10}`), s2 = b.s('pn-sil', x + 80, 520, `Z${2 * k + 11}`);
    b.w('bleu', [v, 2], [s1, 0], [x + 20, 500], [x, 500]).w('bleu', [v, 4], [s2, 0], [x + 60, 500], [x + 80, 500]);
    if (i) b.w('bleu', pt(460, line), [v, 3], [x + 40, line]); else b.w('bleu', [z1, 1], [v, 3], [x + 40, line]);
  });

  b.folio('Automate');
  const up = b.s('pot-24', 130, 80, '+24V', { rot: 270 }), low = b.s('pot-0', 130, 700, '0V', { rot: 270 }), a = b.s('s7-1212-dcd', 260, 320, 'A1', { label: 'Automate' });
  b.w(DC, [up, 0], pt(1030, 80)).w(DC, [low, 0], pt(1070, 700)).w(DC, pt(260, 80), [a, 0]).w(DC, [a, 1], pt(200, 700), [300, 290], [200, 290]).w(DC, pt(300, 290), [a, 5], [460, 290]);
  b.w('vertjaune', [b.s('pe', 340, 270, '', { rot: 180 }), 0], [a, 2]);
  ([['bp-no', 'S1', 'Départ cycle'], ['b-mag-no', 'B1', 'Desserré'], ['b-mag-no', 'B2', 'Serré'], ['b-mag-no', 'B3', 'Foret haut'], ['b-mag-no', 'B4', 'Foret bas']] as const).forEach(([d, t, label], i) => {
    const x = i ? 510 + 130 * i : 500, s = b.s(d, x, 110, t, { label }), at = 500 + 40 * i, y = 190 + 20 * i;
    b.w(DC, pt(x, 80), [s, 0]).w(DC, [s, 1], [a, 6 + i], ...(i ? [[x, y], [at, y]] as [number, number][] : []));
  });
  // L'arrêt d'urgence coupe l'alimentation des sorties : les vérins restent où ils sont.
  const s0 = b.s('au-nc', 230, 130, 'S0', { label: 'Arrêt d’urgence' });
  b.w(DC, pt(230, 80), [s0, 0]).w(DC, [s0, 1], [a, 17], [230, 480], [660, 480]).w(DC, [a, 18], pt(700, 700));
  // L'opérateur garde ses boutons près de la machine : dans la vue 3D, ils quittent la porte de l'armoire.
  b.f.frames.push({ id: uid(), x: 100, y: 96, w: 430, h: 104, label: '+BB1', box: 'boutons' });
  ([['YV1', 'Serrer'], ['YV2', 'Desserrer'], ['YV3', 'Descendre'], ['YV4', 'Monter']] as const).forEach(([t, label], i) => {
    const x = i ? 650 + 140 * i : 620, s = b.s('y-dist', x, 570, t, { label }), at = 740 + 40 * i, y = i > 2 ? 500 : 520;
    b.w(DC, [a, 19 + i], [s, 0], [at, y], [x, y]).w(DC, [s, 1], pt(x, 700));
  });
  b.p.progs = [program('A1', [sfc('Perçage',
    init(0, [], 'Attente'), tr('I0.0 . I0.1 . I0.3'),
    step(1, [on('Q0.0')], { label: 'Serrage' }), tr('I0.2'),
    step(2, [on('Q0.2')], { label: 'Descente' }), tr('I0.4'),
    step(3, [], { label: 'Fond de perçage' }), tr('1s/X3'),
    step(4, [on('Q0.3')], { label: 'Montée' }), tr('I0.3'),
    step(5, [on('Q0.1')], { label: 'Desserrage' }), tr('I0.1'), go(0),
  )])];
  return b.p;
}
