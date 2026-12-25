import { range, rows, fr, num, type Color, type Look, type Part, type Product } from './catalog';

/** Suite du catalogue : pneumatique Festo, hydraulique Bosch Rexroth, moteurs, appareillage du tertiaire et cartes électroniques. */

// ————— Festo : distributeurs —————
/** Tailles VUVG : pas sur le terminal, hauteur, longueur, raccordement. */
const VUVG: Record<string, [number, number, number, string]> = { L10: [10.2, 32.5, 86.5, 'M5'], L14: [14.4, 34.8, 107, 'G1/8'], L18: [18.3, 43.1, 129.4, 'G1/4'] };
/** Fonction : code, désignation, puis numéros d'article des tailles L10, L14 et L18. */
const VALVES: Record<string, string> = {
  'pn-52-ev': 'M52-MT|5/2 monostable|574351 574371 574429', 'pn-42-ev': 'M52-MT|5/2 monostable|574351 574371 574429', 'pn-52-2ev': 'B52|5/2 bistable|566458 566500 574430',
  'pn-53f-ev': 'P53C|5/3 centre fermé|566459 566501 574431', 'pn-53e-ev': 'P53E|5/3 centre à l’échappement|566460 566502 574432', 'pn-53p-ev': 'P53U|5/3 centre sous pression|566461 566503 574433',
  'pn-32-ev': 'T32C-MT|2 × 3/2 NF|574348 574368 574425', 'pn-22-ev': 'T32C-MT|2 × 3/2 NF|574348 574368 574425', 'pn-32-evno': 'T32U-MT|2 × 3/2 NO|574349 574369 574426', 'pn-22-evno': 'T32U-MT|2 × 3/2 NO|574349 574369 574426', 'pn-32-2ev': 'B52|5/2 bistable|566458 566500 574430',
};
range('vuvg', 'festo', 'VUVG', `${Object.keys(VALVES).join(' ')} y-dist`, 'plate', 'vuvg', (def) => { const [c, f, ids] = (VALVES[def] ?? VALVES['pn-52-ev']).split('|'); return ['L14', 'L10', 'L18'].map((t) => { const [w, h, l, g] = VUVG[t], id = ids.split(' ')[['L10', 'L14', 'L18'].indexOf(t)]; return {
  ref: id, name: `Électrodistributeur ${f} VUVG-${t}-${c}, 24 V DC`, w, h: l, d: h, u: [21.6, 26.4, 'dc'], n: c === 'B52' || c.startsWith('P53') || c.startsWith('T32') ? 2 : 1, loss: 1, opts: [['Raccordement', g]],
}; }); });
/** Appareils connus par leur code de gamme, sans numéro d'article vérifié. */
const typed = (list: string, w: number, h: number, d: number, more: Partial<Product> = {}): Part[] => list.split('|').map((r) => { const [ref, name] = r.split(':'); return { ref, name, w, h, d, near: true, guess: !!ref, ...more }; });
range('fluidic-pil', 'festo', 'Distributeurs à commande pneumatique', 'pn-32-pil pn-32-pilno pn-32-2p pn-52-pil pn-52-2p pn-53f-2p pn-tempo', 'plate', 'pilot', (def) => typed(`:Distributeur ${def.startsWith('pn-32') ? '3/2' : def.startsWith('pn-53') ? '5/3' : def === 'pn-tempo' ? 'temporisé 3/2' : '5/2'} à commande pneumatique G1/8`, 26, 90, 40));
range('fluidic-man', 'festo', 'Distributeurs manuels', 'pn-32-bp pn-32-bpno pn-32-lev pn-52-bp pn-52-lev pn-53f-lev', 'door', 'manual', (def) => typed(`:Distributeur ${def.startsWith('pn-32') ? '3/2' : def.startsWith('pn-53') ? '5/3' : '5/2'} à ${def.endsWith('lev') ? 'levier' : 'poussoir'}`, 30, 30, 60, { col: 'noir' }));
range('fluidic-ped', 'festo', 'Distributeurs à pédale', 'pn-32-ped pn-52-ped', 'field', 'pedal', () => typed(':Distributeur à pédale', 110, 90, 200));
range('fluidic-gal', 'festo', 'Distributeurs à galet', 'pn-32-gal pn-32-galno', 'field', 'limit', () => typed(':Distributeur 3/2 à levier à galet', 25, 70, 30));
// ————— Festo : traitement de l'air, vérins, vide —————
range('ms4', 'festo', 'MS4', 'pn-frl pn-frls pn-regg pn-filter pn-filterd pn-filtera pn-reg pn-lub pn-coal pn-sep pn-dry', 'plate', 'frl', (def) => (def === 'pn-frl' || def === 'pn-frls'
  ? [{ ref: '542295', name: 'Unité de conditionnement MSB4-1/4:C3J1F3M1-WP : vanne manuelle, filtre-régulateur, vanne électrique', w: 160.8, h: 201, d: 87, near: true, n: 3 }, { ref: '529152', name: 'Filtre-régulateur MS4-LFR-1/4-D7-CRM-AS', w: 40, h: 209, d: 58.5, n: 1 }].map((x) => ({ ...x, opts: [['Ensemble', x.n === 3 ? 'Complet' : 'Filtre-régulateur seul'] as [string, string]] }))
  : /reg|filter/.test(def) ? [{ ref: '529152', name: 'Filtre-régulateur MS4-LFR-1/4-D7-CRM-AS', w: 40, h: 209, d: 58.5, n: 1 }] : [{ ref: '', name: 'Module de traitement de l’air, taille MS4', w: 40, h: 190, d: 60, near: true, n: 1 }]));
range('ms4v', 'festo', 'MS4', 'pn-soft pn-lock', 'plate', 'frl', (def) => (def === 'pn-lock' ? [{ ref: '541258', name: 'Vanne d’arrêt manuelle cadenassable MS4-EM1-1/4', w: 40, h: 140, d: 68, near: true, n: 1 }]
  : [{ ref: '542558', name: 'Vanne de mise en pression progressive électrique MS4-DE-1/4-10V24', o: 'Électrique' }, { ref: '529531', name: 'Vanne de mise en pression progressive MS4-DL-1/4', o: 'Pneumatique' }].map(({ o, ...x }) => ({ ...x, w: 40, h: 140, d: 68, near: true, n: 1, opts: [['Commande', o] as [string, string]] }))));
/** Vérins ISO 15552 : alésage, côté du profilé, longueur sans la course, tige. */
const ISO15552 = rows('32 47 94 12|40 54 105 16|50 65 106 20|63 75 121 20|80 93 128 25|100 110 138 25|125 134 160 32').map((r) => r.map(Number));
const STROKES = [25, 50, 80, 100, 125, 160, 200, 250, 320, 400, 500];
const bores = (list: number[][], f: (r: number[], s: number) => Part): Part[] => list.flatMap((r) => STROKES.map((s) => ({ ...f(r, s), bore: r[0], stroke: s, value: `Ø ${r[0]}, course ${s}`, opts: [['Alésage', `Ø ${r[0]}`], ['Course', `${s} mm`]] as [string, string][] })));
range('dsbc', 'festo', 'DSBC', 'fl-cyl2 fl-cyl2s fl-cyl2c fl-cyl2a fl-cyl2d', 'field', 'cyl', () => bores(ISO15552, ([b, e, l, rod], s) => ({ ref: `DSBC-${b}-${s}-PPVA-N3`, name: `Vérin double effet ISO 15552 Ø ${b}, course ${s} mm`, w: l + s + 24 + rod, h: e, d: e, n: rod, near: true })));
range('dsnu', 'festo', 'DSNU', 'fl-cyl1 fl-cyl1s fl-cyl1o', 'field', 'cyl', () => bores(rows('16 24 60 6|20 32 75 8|25 34 80 10|32 38 90 12').map((r) => r.map(Number)), ([b, e, l, rod], s) => ({ ref: '', name: `Vérin rond simple effet Ø ${b}, course ${s} mm (type ESNU)`, w: l + s + 24, h: e, d: e, n: rod, near: true })));
range('pn-act', 'festo', 'Actionneurs pneumatiques', 'pn-rodless pn-grip pn-bell pn-rot pn-mot pn-mot2 pn-cup pn-cups pn-ejec pn-vpump', 'field', 'rodless', (def) => {
  const [name, w, h, d, look] = ({ 'pn-rodless': ['Vérin sans tige', 420, 60, 60, 'rodless'], 'pn-grip': ['Pince pneumatique', 60, 90, 45, 'grip'], 'pn-bell': ['Vérin à soufflet', 145, 100, 145, 'cup'], 'pn-rot': ['Vérin rotatif', 80, 90, 60, 'rotary'], 'pn-mot': ['Moteur pneumatique, un sens', 60, 60, 160, 'motor'], 'pn-mot2': ['Moteur pneumatique, deux sens', 60, 60, 160, 'motor'], 'pn-cup': ['Ventouse', 40, 60, 40, 'cup'], 'pn-cups': ['Ventouse à compensateur', 40, 90, 40, 'cup'], 'pn-ejec': ['Générateur de vide', 20, 60, 80, 'eject'], 'pn-vpump': ['Pompe à vide et son moteur', 300, 260, 220, 'comp'] } as Record<string, [string, number, number, number, Look]>)[def];
  return [{ ref: '', name, w, h, d, look, near: true }];
});
range('pn-small', 'festo', 'Accessoires pneumatiques', 'pn-or pn-and pn-qev pn-sil pn-relief fl-thr fl-orif fl-rdu fl-rdua fl-check fl-checks fl-pock fl-pock2 fl-ball fl-qc fl-hose fl-gauge fl-gauged fl-flow fl-meter fl-test', 'field', 'throttle', (def) => {
  const [name, w, h, d, look] = ({
    'pn-or': ['Sélecteur de circuit (OU)', 40, 30, 20], 'pn-and': ['Sélecteur à deux pressions (ET)', 40, 30, 20], 'pn-qev': ['Soupape d’échappement rapide', 45, 40, 25], 'pn-sil': ['Silencieux', 20, 45, 20], 'pn-relief': ['Soupape de sécurité', 25, 60, 25], 'fl-hose': ['Flexible', 300, 30, 30, 'hose'],
    'fl-gauge': ['Manomètre', 40, 40, 30, 'gauge'], 'fl-gauged': ['Manomètre différentiel', 63, 63, 40, 'gauge'], 'fl-meter': ['Débitmètre', 60, 80, 50, 'gauge'], 'fl-flow': ['Indicateur de débit', 40, 60, 40, 'gauge'], 'fl-ball': ['Robinet d’arrêt', 60, 60, 40, 'manual'],
  } as Record<string, [string, number, number, number, Look?]>)[def] ?? [({ 'fl-thr': 'Étrangleur réglable', 'fl-orif': 'Étranglement fixe', 'fl-rdu': 'Réducteur de débit unidirectionnel, à l’échappement', 'fl-rdua': 'Réducteur de débit unidirectionnel, à l’admission', 'fl-check': 'Clapet anti-retour', 'fl-checks': 'Clapet anti-retour à ressort', 'fl-pock': 'Clapet anti-retour piloté', 'fl-pock2': 'Double clapet piloté', 'fl-qc': 'Raccord rapide', 'fl-test': 'Prise de pression' } as Record<string, string>)[def], 22, 40, 22];
  return [{ ref: '', name: String(name), w: Number(w), h: Number(h), d: Number(d), ...(look ? { look } : {}), near: true }];
});
range('smt', 'festo', 'Détecteurs de vérin', 'b-mag-no', 'field', 'm18', () => [{ ref: '', name: 'Détecteur magnétique pour vérin, rainure en T (type SMT-8M)', w: 6, h: 35, d: 5, near: true, col: 'noir' }]);
range('pn-comp', undefined, 'Air comprimé', 'pn-comp pn-tank', 'field', 'comp', (def) => [def === 'pn-tank' ? { ref: '', name: 'Réservoir d’air', w: 500, h: 300, d: 300, look: 'tank', near: true } : { ref: '', name: 'Compresseur à pistons sur cuve', w: 700, h: 600, d: 380, near: true }]);

// ————— Bosch Rexroth —————
/** Distributeurs à commande directe taille 6 : tiroir, désignation, bobines. */
const WE6: Record<string, [string, string, number]> = {
  'hy-42-ev': ['D6X', '4/2 à rappel par ressort', 1], 'hy-42-2ev': ['D6X/OF', '4/2 à impulsions, à verrouillage', 2], 'hy-32-ev': ['C6X', '4/2 utilisé en 3/2', 1], 'hy-22-ev': ['D6X', '4/2 utilisé en 2/2', 1], 'hy-22-evno': ['D6X', '4/2 utilisé en 2/2 NO', 1],
  'hy-43e-ev': ['E6X', '4/3 centre fermé', 2], 'hy-43h-ev': ['H6X', '4/3 centre ouvert', 2], 'hy-43g-ev': ['G6X', '4/3 centre tandem', 2], 'hy-43j-ev': ['J6X', '4/3 centre flottant', 2],
};
range('we6', 'rexroth', 'WE 6', Object.keys(WE6).join(' '), 'plate', 'ng6', (def) => { const [t, s, n] = WE6[def]; return [{ ref: `4WE6${t}${t.includes('/') ? '' : '/'}EG24N9K4`, name: `Distributeur ${s} taille 6, 24 V DC, 350 bar`, w: n === 2 ? 214 : 151, h: 92, d: 46, u: [21.6, 26.4, 'dc'], n, loss: 30 * n, near: true, value: 'Taille 6' }]; });
range('wem', 'rexroth', 'Distributeurs taille 6', 'hy-43e-pil hy-43-prop hy-42-lev hy-43e-lev hy-43g-lev hy-43e-2p', 'plate', 'ng6', (def) => { const [ref, name, n] = ({ 'hy-43e-pil': ['', 'Distributeur 4/3 électro-hydraulique centre fermé (type 4WEH)', 2], 'hy-43-prop': ['', 'Distributeur proportionnel 4/3 (type 4WRA)', 2], 'hy-42-lev': ['', 'Distributeur 4/2 à levier (type 4WMM)', 0], 'hy-43e-lev': ['', 'Distributeur 4/3 centre fermé à levier (type 4WMM)', 0], 'hy-43g-lev': ['', 'Distributeur 4/3 centre tandem à levier (type 4WMM)', 0], 'hy-43e-2p': ['', 'Distributeur 4/3 à commande hydraulique (type 4WH)', 0] } as Record<string, [string, string, number]>)[def]; return [{ ref, name, w: 214, h: 92, d: 46, n, loss: 30 * n, near: true }]; });
range('dbds', 'rexroth', 'DBDS', 'hy-relief hy-reliefp hy-reliefe', 'plate', 'cart', (def) => (def === 'hy-relief' ? [{ ref: 'R900423727', name: 'Limiteur de pression DBDS 6 K1X/50, à visser', w: 32, h: 72, d: 32, near: true, opts: [['Taille', '6'] as [string, string]] }, { ref: 'R900424153', name: 'Limiteur de pression DBDS 10 K1X/50, à visser', w: 36, h: 90, d: 36, near: true, opts: [['Taille', '10'] as [string, string]] }] : [{ ref: '', name: def === 'hy-reliefe' ? 'Limiteur de pression proportionnel (type DBE)' : 'Limiteur de pression piloté (type DB)', w: 80, h: 120, d: 80, near: true }]));
range('z2', 'rexroth', 'Valves en plaque intermédiaire taille 6', 'hy-cb hy-seq hy-red hy-red3 hy-fc2 hy-fc3 hy-div', 'plate', 'ng6', (def) => { const [ref, name] = ({ 'hy-cb': ['', 'Valve d’équilibrage'], 'hy-seq': ['', 'Soupape de séquence (type ZDZ)'], 'hy-red': ['', 'Réducteur de pression (type ZDR 6)'], 'hy-red3': ['', 'Réducteur de pression 3 voies (type 3DR)'], 'hy-fc2': ['', 'Régulateur de débit 2 voies (type 2FRM 6)'], 'hy-fc3': ['', 'Régulateur de débit 3 voies (type 3FRM)'], 'hy-div': ['', 'Diviseur de débit'] } as Record<string, [string, string]>)[def] ?? ['R900347504', 'Double clapet anti-retour piloté Z2S 6-1-6X/V']; return [{ ref, name, w: 120, h: 46, d: 46, n: 0, near: true }]; });
/** Centrales ABSKG : bac, largeur, hauteur du bac, profondeur, hauteur totale avec le moteur. */
const HPU = rows('20 521 256 291 585|40 515 323 415 706|60 620 375 480 777').map((r) => r.map(Number));
range('abskg', 'rexroth', 'ABSKG', 'hy-unit hy-pumpm hy-pumpvm hy-pump hy-pumpv', 'field', 'hpu', (def) => (/unit|pumpm|pumpvm/.test(def) ? HPU.map(([l, w, t, d, h]) => ({ ref: `ABSKG-${l}`, name: `Centrale hydraulique modulaire ABSKG, bac de ${l} l`, w, h, d, n: t, guess: true, opts: [['Réservoir', `${l} l`]] as [string, string][] })) : [{ ref: '', name: def === 'hy-pump' ? 'Pompe à engrenage extérieur (type AZPF)' : 'Pompe à pistons à cylindrée variable (type A10VSO)', w: 90, h: 130, d: 160, look: 'pump' as Look, near: true }]));
range('hy-small', 'rexroth', 'Accessoires hydrauliques', 'hy-acc hy-accm hy-accp hy-hand hy-filter hy-filterb hy-cool hy-coolf hy-heat hy-breath fl-level fl-ls fl-temp', 'field', 'case', (def) => {
  const [name, w, h, d, look] = ({ 'hy-acc': ['Accumulateur à vessie', 120, 500, 120, 'acc'], 'hy-accm': ['Accumulateur à membrane', 130, 170, 130, 'acc'], 'hy-accp': ['Accumulateur à piston', 90, 500, 90, 'acc'], 'hy-hand': ['Pompe à main', 90, 400, 120, 'manual'], 'hy-filter': ['Filtre', 100, 230, 100, 'tank'], 'hy-filterb': ['Filtre à indicateur de colmatage', 100, 250, 100, 'tank'], 'hy-cool': ['Échangeur eau-huile', 400, 120, 120, 'tank'], 'hy-coolf': ['Aéroréfrigérant à moteur', 420, 420, 260, 'fan'], 'hy-heat': ['Thermoplongeur', 60, 60, 300, 'probe'], 'hy-breath': ['Filtre reniflard', 60, 80, 60, 'tank'], 'fl-level': ['Indicateur de niveau', 40, 130, 35, 'gauge'], 'fl-ls': ['Contacteur de niveau', 60, 220, 60, 'probe'], 'fl-temp': ['Thermomètre', 63, 63, 40, 'gauge'] } as Record<string, [string, number, number, number, Look]>)[def];
  return [{ ref: '', name, w, h, d, look, near: true }];
});
/** Appareils communs à l'air et à l'huile, ici sur un circuit d'huile. */
range('hy-line', 'rexroth', 'Appareillage hydraulique en ligne', 'fl-pock2 fl-pock fl-thr fl-orif fl-rdu fl-rdua fl-check fl-checks fl-ball fl-qc fl-test fl-gauge fl-gauged fl-hose fl-flow fl-meter', 'field', 'throttle', (def) => {
  if (def === 'fl-pock2') return [{ ref: 'R900347504', name: 'Double clapet anti-retour piloté Z2S 6-1-6X/V, en plaque intermédiaire', w: 120, h: 46, d: 46, n: 0, look: 'ng6', mount: 'plate', near: true }];
  const [name, w, h, d, look] = ({ 'fl-pock': ['Clapet anti-retour piloté (type SV)', 45, 90, 45], 'fl-thr': ['Étrangleur réglable (type MG)', 35, 90, 35], 'fl-orif': ['Étranglement fixe', 25, 60, 25], 'fl-rdu': ['Étrangleur-clapet (type MK)', 35, 90, 35], 'fl-rdua': ['Étrangleur-clapet (type MK)', 35, 90, 35], 'fl-check': ['Clapet anti-retour (type S)', 30, 70, 30], 'fl-checks': ['Clapet anti-retour à ressort (type S)', 30, 70, 30],
    'fl-ball': ['Robinet d’arrêt haute pression', 80, 90, 50, 'manual'], 'fl-qc': ['Raccord rapide à clapets', 30, 90, 30], 'fl-test': ['Prise de pression', 20, 50, 20], 'fl-gauge': ['Manomètre à glycérine Ø 63', 63, 63, 40, 'gauge'], 'fl-gauged': ['Manomètre différentiel', 63, 63, 40, 'gauge'], 'fl-hose': ['Flexible haute pression', 400, 40, 40, 'hose'], 'fl-flow': ['Indicateur de débit', 60, 80, 60, 'gauge'], 'fl-meter': ['Débitmètre', 70, 90, 60, 'gauge'] } as Record<string, [string, number, number, number, Look?]>)[def];
  return [{ ref: '', name, w, h, d, near: true, ...(look ? { look } : {}) }];
});
/** Vérins à tirants : alésage, tige, côté, longueur sans la course. */
range('cdt3', 'rexroth', 'CDT3', 'fl-cyl2 fl-cyl2s fl-cyl2c fl-cyl2a fl-cyl2d hy-plg hy-tel1 hy-tel2', 'field', 'cyl', (def) => (def.startsWith('hy-') ? [{ ref: '', name: def === 'hy-plg' ? 'Vérin plongeur simple effet' : 'Vérin télescopique', w: 400, h: 90, d: 90, n: 45, near: true }] : bores(rows('32 45 130 18|40 63 153 22|50 75 159 28|63 90 168 36|80 115 190 45|100 130 203 56').map((r) => r.map(Number)), ([b, e, l, rod], s) => ({ ref: '', name: `Vérin à tirants CDT3 Ø ${b}/${rod}, course ${s} mm, 160 bar`, w: l + s, h: e, d: e, n: rod, near: true }))));
range('hy-mot', 'rexroth', 'Moteurs hydrauliques', 'hy-mot hy-mot2 hy-motv hy-rot', 'field', 'pump', (def) => [{ ref: '', name: def === 'hy-rot' ? 'Vérin rotatif hydraulique' : def === 'hy-motv' ? 'Moteur à pistons à cylindrée variable' : 'Moteur hydraulique à engrenage (type AZMF)', w: 90, h: 130, d: 160, near: true }]);

// ————— Moteurs et récepteurs —————
/** Moteurs asynchrones 4 pôles B3 : puissance, hauteur d'axe (CEI 60072-1), longueur et diamètre courants. */
export const MOTORS = rows('0.06 56 190 110|0.09 56 190 110|0.12 63 215 123|0.18 63 215 123|0.25 71 245 139|0.37 71 245 139|0.55 80 280 156|0.75 80 280 156|1.1 90 310 174|1.5 90 335 174|2.2 100 370 195|3 100 370 195|4 112 390 219|5.5 132 460 258|7.5 132 500 258|11 160 600 310|15 160 645 310|18.5 180 680 348|22 180 720 348|30 200 770 385|37 225 820 425|45 225 845 425|55 250 910 470|75 280 985 530').map((r) => r.map(Number));
range('m-3', undefined, 'Moteur asynchrone triphasé', 'm-3 m-6 m-dah m-pump', 'field', 'motor', (def) => MOTORS.map(([kw, ha, l, dia]) => ({ ref: '', name: `${def === 'm-pump' ? 'Pompe à moteur' : def === 'm-dah' ? 'Moteur à deux vitesses' : 'Moteur asynchrone'} triphasé ${fr(kw)} kW, hauteur d’axe ${ha}`, w: def === 'm-pump' ? l * 1.45 : l, h: ha + dia / 2 + 40, d: dia, look: def === 'm-pump' ? 'pump' : 'motor', kw, n: ha, value: `${fr(kw)} kW`, near: true, opts: [['Puissance', `${fr(kw)} kW`]] as [string, string][] })));
range('m-1', undefined, 'Moteur monophasé', 'm-1 m-dc', 'field', 'motor', (def) => MOTORS.slice(2, 11).map(([kw, ha, l, dia]) => ({ ref: '', name: `Moteur ${def === 'm-dc' ? 'à courant continu' : 'monophasé'} ${fr(kw)} kW, hauteur d’axe ${ha}`, w: l, h: ha + dia / 2 + 40, d: dia, kw, n: ha, value: `${fr(kw)} kW`, near: true, opts: [['Puissance', `${fr(kw)} kW`]] as [string, string][] })));
/** Appareils sans marque imposée : symboles, désignation, cotes, forme, couleur. */
const plain = (id: string, group: string, list: string) => range(id, undefined, group, list.trim().split('\n').map((l) => l.trim().split('|')[0]).join(' '), 'field', 'case', (def) => { const r = list.trim().split('\n').map((l) => l.trim().split('|')).find((x) => x[0].split(' ').includes(def))!, [w, h, d] = r[2].split('×').map(num); return [{ ref: '', name: r[1], w, h, d, look: r[3] as Look, ...(r[4] ? { col: r[4] as Color } : {}), ...(r[5] ? { mount: r[5] as Product['mount'] } : {}), near: true }]; });
plain('act', 'Actionneurs', `
y-ev|Électrovanne|60×110×80|coil
y-brk|Frein électromagnétique|120×120×60|rotary
y-lock ac-lock|Gâche ou électroaimant|40×90×35|coil
e-r|Résistance chauffante|300×40×40|heater
e-r3|Résistance triphasée|500×90×90|heater
ac-valve|Électrovanne 12 V|50×70×45|coil`);
plain('sens', 'Capteurs et sécurité', `
b-t-no b-t-nc|Thermostat|70×110×55|probe
b-n-no b-n-nc|Contacteur de niveau|60×220×60|probe
b-d-no|Contrôleur de débit|60×110×60|probe
b-pt|Sonde à résistance PT100|30×160×30|probe
b-tc|Thermocouple|30×160×30|probe
sec-door|Interrupteur de sécurité à languette|52×110×33|safety
sec-rope|Interrupteur d’arrêt d’urgence à câble|80×200×70|rope
bp-foot|Pédale|110×90×180|pedal
bp-pull|Bouton tirette Ø 22|30×30×57|push|noir|door
b-set|Potentiomètre de consigne Ø 22|30×30×57|dial|noir|door
h-gyro|Gyrophare|90×120×90|beacon|orange
h-col|Colonne lumineuse 3 feux Ø 70|70×330×70|tower
h-siren h-horn|Avertisseur sonore|100×100×80|horn
h-bell|Sonnerie|80×80×60|bell
h-buzz|Ronfleur Ø 22|30×30×57|lamp|noir|door`);
plain('elec', 'Divers', `
t-tri|Transformateur triphasé|240×220×140|transfo||plate
g-bat|Batterie|150×95×65|case|noir|plate
x-plug|Connecteur industriel, fiche et prise|60×90×60|sock
p-volt|Voltmètre de tableau|72×72×60|panel||door
p-amp|Ampèremètre de tableau|72×72×60|panel||door
p-hour|Compteur horaire|48×48×40|panel||door
p-kwh|Compteur d’énergie|72×90×65|meter||din
p-tc|Transformateur d’intensité|45×65×35|case|noir|plate
a-in a-out|Module d’automate|45×100×75|plc||din
g-hlk|Module 230 V AC / 5 V DC|34×20×15|pcb|noir|board
v-bridge|Pont redresseur|29×29×11|part|noir|board
r-1 r-pot r-pot3 r-ldr r-ntc|Résistance ou potentiomètre|10×6×6|part|bleu|board
c-1 c-pol|Condensateur|8×12×8|part|noir|board
l-1|Self|15×12×12|part|noir|board
d-1 d-zen d-sch d-pho|Diode|8×4×4|part|noir|board
d-led el-led el-rgb|LED Ø 5|5×9×5|part|rouge|board
x-qz|Quartz|11×5×4|part|gris|board
q-npn q-pnp q-nmos q-pmos q-triac q-scr|Transistor, triac ou thyristor|10×16×5|part|noir|board
u-opto u-opt-t u-aop u-555|Circuit intégré DIP|10×8×5|part|noir|board`);

// ————— Tertiaire : Legrand et Schneider —————
const wall = (ref: string, name: string, more: Partial<Product> = {}): Part => ({ ref, name, w: 80, h: 80, d: 36, ...more });
range('dooxie', 'legrand', 'dooxie', 't-sa t-vv t-da t-perm t-bp a-sa a-vv a-da a-bp t-pc a-pc a-pcc', 'field', 'wall', (def) => (/pc/.test(def) ? [wall('600335', 'Prise 2P+T 16 A Surface', { n: 9, opts: [['Modèle', 'Surface']] }), wall('600337', 'Prise 2P+T 16 A à puits', { n: 9, opts: [['Modèle', 'À puits']] })] : def.endsWith('da') ? [wall('600002', 'Double interrupteur ou va-et-vient 10 A', { n: 2 })] : def.endsWith('perm') ? [wall('600037', 'Permutateur 10 A', { n: 1 })] : def.endsWith('bp') ? [wall('600004', 'Poussoir 6 A', { n: 1 })] : [wall('600001', 'Interrupteur ou va-et-vient 10 A', { n: 1 })]));
range('odace', 'schneider', 'Odace', 't-sa t-vv t-da t-bp a-sa a-vv a-da a-bp t-pc a-pc a-pcc', 'field', 'wall', (def) => (/pc/.test(def) ? [wall('S520059', 'Prise 2P+T 16 A', { n: 9 })] : def.endsWith('da') ? [wall('S520214', 'Double interrupteur ou va-et-vient 10 A', { n: 2 })] : def.endsWith('bp') ? [wall('S520206', 'Poussoir 10 A', { n: 1 })] : [wall('S520204', 'Interrupteur ou va-et-vient 10 A', { n: 1 })]).map((x) => ({ ...x, near: true })));
range('p17', 'legrand', 'P17, Plexo', 't-pc20 t-pc32 t-pc3 a-pc32', 'field', 'sock', (def) => (def === 't-pc20' ? [{ ref: '055703', name: 'Prise 2P+T 20 A étanche IP44', w: 84, h: 77, d: 35, a: 20, col: 'gris' }] : def === 't-pc3' ? [{ ref: '555159', name: 'Socle P17 3P+N+T 16 A 400 V IP44', w: 93, h: 131, d: 139, a: 16, col: 'rouge', opts: [['Calibre', '16 A']] }, { ref: '555259', name: 'Socle P17 3P+N+T 32 A 400 V IP44', w: 113, h: 156, d: 161, a: 32, col: 'rouge', opts: [['Calibre', '32 A']] }] : [{ ref: '555254', name: 'Socle P17 2P+T 32 A 230 V IP44', w: 113, h: 174, d: 156, a: 32, col: 'bleu' }]));
range('eco1', 'legrand', 'Détecteur ECO1', 't-det a-det', 'field', 'photo', () => [{ ref: '048898', name: 'Détecteur de mouvement IP55 en saillie', w: 74, h: 74, d: 60, near: true, col: 'blanc' }]);
plain('tert', 'Appareils du tertiaire', `
t-crep|Interrupteur crépusculaire|70×90×45|photo|gris
t-lum a-lum a-app a-spot|Luminaire|250×250×90|light
t-fluo a-flu|Réglette LED|1200×70×80|tube
t-baes a-baes|Bloc autonome d’éclairage de sécurité|250×110×50|light|vert
t-pc20 t-pc32 t-pc3 a-pc32|Socle de prise|93×131×139|sock
t-perm|Permutateur|80×80×36|wall
a-rj a-tv|Prise de communication|80×80×36|wall
t-ce|Chauffe-eau|530×1000×540|tank|blanc
t-rad|Convecteur|740×450×110|heater|blanc
t-vmc a-vmc|Groupe de ventilation|300×300×250|fan
t-vr|Volet roulant motorisé|1000×200×200|tube|gris
t-app|Appareil électroménager|600×850×600|case|blanc
t-clim|Climatisation, unité extérieure|800×550×300|fan
a-tab|Tableau électrique|250×371×100|case|blanc
a-box|Boîte de dérivation|94×94×52|case|gris
a-mot|Moteur|310×200×174|motor`);

// ————— Électronique : cartes et modules —————
plain('elecm', 'Cartes et modules', `
mcu-uno|Arduino UNO R3|68.6×53.4×15|pcb|bleu|board
mcu-nano|Arduino Nano|18×45×8|pcb|bleu|board
mcu-c3|ESP32-C3 SuperMini|18×22.5×5|pcb|noir|board
mcu-s3|ESP32-S3 DevKitC-1|28×69×10|pcb|noir|board
mcu-s3m|ESP32-S3 SuperMini|18×23.5×5|pcb|noir|board
el-tact|Bouton tactile|12×12×8|part|noir|board
el-slide el-3pos|Interrupteur à glissière|12×6×10|part|noir|board
el-dip|Interrupteurs DIP × 4|12×10×8|part|bleu|board
el-enc|Encodeur KY-040|19×26×20|pcb|noir|board
el-joy|Joystick KY-023|26×34×32|pcb|noir|board
el-pad|Clavier matriciel 4 × 4|69×77×6|pcb|noir|board
el-touch|Touche tactile TTP223|15×11×3|pcb|bleu|board
sn-sr04|Capteur à ultrasons HC-SR04|45×20×15|pcb|bleu|board
sn-tof|Capteur VL53L0X|25×11×4|pcb|bleu|board
sn-pir|Détecteur PIR HC-SR501|32×24×25|pcb|blanc|board
sn-ir sn-line sn-hall sn-fork sn-ldr sn-ntc sn-fire sn-mic sn-rain sn-soil sn-vib sn-tilt sn-heart sn-color sn-lux sn-bme sn-mpu sn-ina sn-ads sn-rtc sn-hx sn-tc sn-div sn-acs|Module capteur|32×14×10|pcb|bleu|board
sn-coder|Codeur incrémental Ø 39|39×39×35|rotary
sn-dht|Capteur DHT22|15×25×8|pcb|blanc|board
sn-ds18|Sonde DS18B20 inox|6×50×6|probe
sn-lm35|Capteur LM35|5×5×4|part|noir|board
sn-gas|Capteur de gaz MQ|32×22×27|pcb|gris|board
sn-zmpt|Module ZMPT101B|50×19×22|pcb|bleu|board
sn-pzem|Compteur PZEM-004T|74×31×20|pcb|bleu|board
sn-load|Cellule de charge|80×13×13|case|gris
sn-flow|Débitmètre YF-S201|63×36×35|case|noir
sn-gps|Récepteur GPS NEO-6M|36×25×8|pcb|bleu|board
el-rel1|Module relais|26×50×19|pcb|bleu|board
el-rel2|Module 2 relais|38×50×19|pcb|bleu|board
el-rel4|Module 4 relais|75×55×19|pcb|bleu|board
el-rel8|Module 8 relais|138×55×19|pcb|bleu|board
el-ssr|Module relais statique G3MB-202P|25×34×25|pcb|bleu|board
el-k5|Relais 5 V|19×15×15|part|bleu|board
el-mos|Module MOSFET IRF520|34×26×20|pcb|rouge|board
el-uln|Driver ULN2003|35×32×11|pcb|vert|board
el-dim|Gradateur à triac|50×35×25|pcb|vert|board
el-pwm|Variateur PWM DC|60×45×28|pcb|bleu|board
el-010|Convertisseur PWM vers 0-10 V|32×25×12|pcb|vert|board
el-l298|Driver L298N|43×43×27|pcb|rouge|board
el-tb66|Driver TB6612FNG|20×20×4|pcb|rouge|board
el-bts|Driver BTS7960|50×50×43|pcb|bleu|board
el-a4988 el-drv88|Driver pas à pas|15×20×11|pcb|rouge|board
el-tb6600|Driver pas à pas TB6600|56×96×33|case|noir|plate
el-pca|Driver PCA9685|62×25×10|pcb|bleu|board
el-esc|Contrôleur brushless|28×55×12|case|noir|board
ac-dc ac-bldc|Moteur DC|60×30×30|motor
ac-fan|Ventilateur|60×60×25|fan
ac-pump|Pompe 12 V|90×60×45|pump
ac-servo|Servomoteur|40×40×20|case|noir
ac-step|Moteur NEMA 17|64×42×42|motor
ac-28|Moteur 28BYJ-48|28×28×19|motor
ac-heat|Élément chauffant|40×40×4|case|orange
ac-buz ac-spk|Buzzer|12×12×10|part|noir|board
el-feu|Feu tricolore|21×56×11|pcb|noir|board
el-7seg|Afficheur 7 segments|13×19×8|part|noir|board
el-strip el-neo|Ruban LED|500×10×3|tube
ds-lcd|Écran LCD 16 × 2 I2C|80×36×20|hmi|vert|door
ds-oled|Écran OLED 0,96″|27×27×4|hmi|noir|door
ds-tft|Écran TFT ILI9341|50×86×10|hmi|noir|door
ds-tm|Afficheur TM1637|42×24×12|hmi|noir|door
co-bt co-nrf co-ir|Module radio|16×37×7|pcb|bleu|board
co-rfid|Lecteur RFID RC522|40×60×8|pcb|bleu|board
co-sd co-485 co-can co-mp3|Module de communication|42×24×12|pcb|bleu|board
g-9v|Pile 9 V|26×48×17|case|noir|plate
g-lipo|Accu Li-ion|34×50×6|case|gris|plate
g-12v|Batterie 12 V|150×95×65|case|noir|plate
g-buck g-boost g-tp g-usb g-lvl|Convertisseur|43×21×14|pcb|bleu|board
g-78 g-1117|Régulateur|10×16×5|part|noir|board`);
