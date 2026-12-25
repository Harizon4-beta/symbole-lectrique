import { fr, rows, type Brand } from './catalog';

/** Enveloppes : `wall` coffret mural, `floor` armoire au sol, `mod` tableau modulaire, `desk` pupitre, `buttons` boîte à boutons, `junction` boîte de dérivation. */
export type EncKind = 'wall' | 'floor' | 'mod' | 'desk' | 'buttons' | 'junction';
export interface Enclosure {
  /** Identité gardée dans le projet quand la taille est imposée : genre et dimensions. */
  id: string; ref: string; brand?: Brand; range: string; name: string; kind: EncKind;
  /** Largeur, hauteur, profondeur hors tout, puis largeur et hauteur utiles de la platine. */
  w: number; h: number; d: number; pw: number; ph: number;
  /** Référence de la platine quand elle se commande à part. */
  plate?: string;
  /** Tableau modulaire : rangées et modules par rangée ; boîte à boutons : nombre de perçages. */
  rows?: number; mods?: number; holes?: number;
  near?: boolean; guess?: boolean;
}
/** Boîte à boutons : l'opérateur en voit le couvercle, elle se montre donc fermée. */
export const isPad = (c: { enc?: Enclosure }) => c.enc?.kind === 'buttons';
const LIST: Enclosure[] = [];
const add = (e: Omit<Enclosure, 'id' | 'name'> & { name?: string }) => LIST.push({ ...e, id: `${e.brand ?? ''}:${e.kind}:${e.w}x${e.h}x${e.d}`, name: `${e.name ?? e.range} ${fr(e.h)} × ${fr(e.w)} × ${fr(e.d)} mm (h × l × p)` });

// Schneider Spacial CRN et S3D : la platine mesure 50 mm de moins que le coffret.
for (const [ref, h, w, d, m, g] of rows('NSYCRN33150P 300 300 150|NSYCRN325200P 300 250 200|NSYCRN43200P 400 300 200|NSYCRN54200P 500 400 200|NSYCRN54250 500 400 250 NSYMM54|NSYCRN64200P 600 400 200|NSYCRN65200P 600 500 200|NSYCRN66250 600 600 250 NSYMM66|NSYCRN75250 700 500 250 NSYMM75|NSYCRN86250 800 600 250 NSYMM86|NSYS3D8630 800 600 300 NSYMM86 ?|NSYS3D10630 1000 600 300 NSYMM106 ?|NSYS3D10830 1000 800 300 NSYMM108 ?|NSYCRNG128300 1200 800 300 NSYMM128'))
  add({ ref, brand: 'schneider', range: /S3D/.test(ref) ? 'Spacial S3D' : 'Spacial CRN', kind: 'wall', w: +w, h: +h, d: +d, pw: +w - 50, ph: +h - 50, ...(m ? { plate: m } : {}), ...(g ? { guess: true } : {}) });
// Legrand Atlantic : la platine mesure 44 mm de moins que le coffret.
for (const [ref, h, w, d] of rows('035530 300 300 200|035505 300 300 160|035500 300 200 160|035502 400 300 200|035531 400 400 200|035503 500 400 200|035507 500 400 250|035504 600 400 200|035508 600 400 250|035532 500 500 250|035510 600 600 250|035512 700 500 250|035522 700 500 300|035514 800 600 250|035523 800 600 300|035517 1000 600 250|035526 1000 600 300|035524 800 800 300|035518 1000 800 250|035527 1000 800 300|035591 1000 1000 300|035592 1200 800 300|035593 1200 1000 300|035595 1400 1000 300|035598 1400 800 400'))
  add({ ref, brand: 'legrand', range: 'Atlantic', kind: 'wall', w: +w, h: +h, d: +d, pw: +w - 44, ph: +h - 44 });
// Armoires au sol : dimensions courantes, références à confirmer.
for (const [h, w, d] of rows('1800 600 400|1800 800 400|2000 800 400|2000 1000 400|2000 1200 400|2000 800 600|2000 1000 600|2000 1200 600')) {
  add({ ref: `NSYSF${+h / 100}${+w / 100}${+d / 10}`, brand: 'schneider', range: 'Spacial SF', name: 'Armoire Spacial SF', kind: 'floor', w: +w, h: +h, d: +d, pw: +w - 100, ph: +h - 200, near: true, guess: true });
  add({ ref: '', brand: 'legrand', range: 'Altis', name: 'Armoire Altis', kind: 'floor', w: +w, h: +h, d: +d, pw: +w - 100, ph: +h - 200, near: true });
}
// Tableaux modulaires : hauteur par rangée 150 mm (18 modules) ou 125 mm (13 modules).
for (const [ref, n, h, g] of rows('PRA20118 1 300 ?|PRA20218 2 450|PRA20318 3 600|PRA20418 4 750 ?')) add({ ref, brand: 'schneider', range: 'Pragma', name: `Coffret Pragma 18 modules, ${n} rangée${+n > 1 ? 's' : ''}`, kind: 'mod', w: 426, h: +h, d: 125, pw: 324, ph: +n * 150, rows: +n, mods: 18, ...(g ? { near: true, guess: true } : {}) });
for (const [ref, n, h] of rows('401211 1 246|401212 2 371|401213 3 496|401214 4 621')) add({ ref, brand: 'legrand', range: 'Drivia 13', name: `Coffret Drivia 13 modules, ${n} rangée${+n > 1 ? 's' : ''}`, kind: 'mod', w: 250, h: +h, d: 99.5, pw: 231.4, ph: +n * 125, rows: +n, mods: 13 });
for (const [ref, n, h] of rows('020003 3 600|020004 4 750|020005 5 900|020006 6 1050')) add({ ref, brand: 'legrand', range: 'XL³ 160', name: `Coffret XL³ 160 24 modules, ${n} rangées`, kind: 'mod', w: 575, h: +h, d: 147, pw: 427.2, ph: +n * 150, rows: +n, mods: 24 });
for (const n of [3, 4, 5, 6]) add({ ref: '', brand: 'schneider', range: 'Pragma', name: `Coffret Pragma 24 modules, ${n} rangées`, kind: 'mod', w: 550, h: 150 + n * 150, d: 148, pw: 432, ph: n * 150, rows: n, mods: 24, near: true });
// Boîtes à boutons Ø 22.
for (const [n, h] of [[1, 68], [2, 106], [3, 136], [4, 166], [5, 196]]) add({ ref: `XALD0${n}`, brand: 'schneider', range: 'Harmony XALD', name: `Boîte à boutons vide, ${n} perçage${n > 1 ? 's' : ''}`, kind: 'buttons', w: 68, h, d: 53, pw: 68, ph: h, holes: n });
for (const [n, h] of [[1, 74], [2, 107], [3, 140], [4, 173], [5, 206]]) add({ ref: `02420${n === 1 ? 0 : n}`, brand: 'legrand', range: 'Osmoz', name: `Boîte à boutons vide, ${n} perçage${n > 1 ? 's' : ''}`, kind: 'buttons', w: 74, h, d: 47.9, pw: 74, ph: h, holes: n });
// Boîtes de dérivation Plexo, seules vérifiées ; elles servent aux deux marques.
for (const [ref, w, h, d] of rows('092022 121 121 54|092042 175 130 81|092052 200 160 94|092062 240 190 94|092082 332 262 132')) add({ ref, brand: 'legrand', range: 'Plexo', name: 'Boîte Plexo IP55', kind: 'junction', w: +w, h: +h, d: +d, pw: +w - 20, ph: +h - 20 });
// Pupitres : le dessus incliné porte les commandes. Aucune référence vérifiée.
for (const w of [600, 800, 1000, 1200, 1600]) add({ ref: '', range: 'Pupitre', name: 'Pupitre acier à dessus incliné', kind: 'desk', w, h: 1000, d: 500, pw: w - 100, ph: 560, near: true });

/** Enveloppes d'un genre, celles de la marque choisie d'abord ; à défaut, toutes. */
export function enclosures(kind: EncKind, brand: Brand): Enclosure[] { const l = LIST.filter((e) => e.kind === kind), own = l.filter((e) => e.brand === brand); return own.length ? own : l; }
export const encById = (id?: string) => (id ? LIST.find((e) => e.id === id) : undefined);
/** Dégagement sous la porte : la platine est à 20 mm du fond, le rail et l'appareil devant elle. */
export const BACK = 20, RAIL = 7.5;
