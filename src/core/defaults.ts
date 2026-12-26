import type { Doc, Feature, FeatureType, Sketch } from './types';

export const emptySketch = (): Sketch => ({ pts: { O: { x: 0, y: 0 } }, ents: [], cons: [], n: 0 });

const LABEL: Record<FeatureType, string> = {
  sketch: 'Esquisse', extrude: 'Boss.-Extru.', revolve: 'Révolution', sweep: 'Balayage', loft: 'Lissage', fillet: 'Congé', chamfer: 'Chanfrein', shell: 'Coque',
  hole: 'Perçage', thread: 'Filetage', text: 'Texte en relief', linear: 'Répétition linéaire', circular: 'Répétition circulaire', mirror: 'Symétrie', plane: 'Plan', import: 'Importé',
  axis: 'Axe', helix: 'Hélice/Spirale', draft: 'Dépouille', scale: 'Échelle', combine: 'Combiner', move: 'Corps-Déplacer/Copier', delbody: 'Corps-Supprimer/Conserver', split: 'Fractionner', skpat: 'Répétition pilotée par esquisse',
};
const CUT: Partial<Record<FeatureType, string>> = { extrude: 'Enlèv. mat.-Extru.', revolve: 'Enlèv. mat.-Révol.', sweep: 'Enlèv. mat.-Balay.', loft: 'Enlèv. mat.-Lissage', text: 'Texte gravé' };

export function featureName(doc: Doc, type: FeatureType, cut = false): string {
  const base = (cut && CUT[type]) || LABEL[type]; let n = 1; while (doc.features.some(f => f.name === base + n)) n++; return base + n;
}
/** Valeurs initiales de chaque fonction. */
export function newFeature<T extends FeatureType>(type: T, id: string, name: string, over: Partial<Extract<Feature, { type: T }>> = {}): Extract<Feature, { type: T }> {
  const b = { id, name, type }; const D: Record<FeatureType, object> = {
    sketch: { plane: { k: 'std', p: 'front' }, sk: emptySketch() },
    extrude: { op: 'boss', sketch: '', end: 'blind', depth: 10, reverse: false, dir2: false, depth2: 10, draft: 0, draftOut: false, merge: true, regions: [] },
    revolve: { op: 'boss', sketch: '', axis: null, angle: 360, mid: false, reverse: false, merge: true, regions: [] },
    sweep: { op: 'boss', sketch: '', path: '', merge: true, regions: [] },
    loft: { op: 'boss', sketches: [], ruled: false, merge: true },
    fillet: { radius: 2, edges: [], faces: [] },
    chamfer: { mode: 'equal', dist: 1, dist2: 1, angle: 45, flip: false, edges: [], faces: [] },
    shell: { thickness: 2, outward: false, faces: [] },
    hole: { sketch: '', kind: 'simple', preset: 'M5', usage: 'clear', dia: 5.5, end: 'through', depth: 10, reverse: false, cbDia: 10, cbDepth: 5.4, csDia: 11.2, csAngle: 90 },
    thread: { faces: [], size: 'M6', dia: 6, pitch: 1, end: 'full', length: 10, flip: false, left: false, gap: 0.2, chamfer: true },
    text: { op: 'cut', plane: null, text: 'Texte', font: 'droite-gras', size: 8, depth: 0.6, x: 0, y: 0, angle: 0, align: 'center', spacing: 0, mirror: false, merge: true },
    linear: { seeds: [], bodies: false, dir: null, count: 3, spacing: 10, reverse: false, dir2: null, count2: 1, spacing2: 10, reverse2: false },
    circular: { seeds: [], bodies: false, axis: null, count: 4, angle: 360, reverse: false },
    mirror: { seeds: [], bodies: false, plane: null },
    plane: { base: null, offset: 10, reverse: false, angle: 0, axis: 'x' },
    import: { blob: '', file: '' },
    axis: { kind: 'one', axis: null, p1: null, p2: null, verts: [] },
    helix: { sketch: '', by: 'pt', pitch: 5, turns: 5, height: 25, start: 0, cw: false, reverse: false, taper: 0, taperOut: false },
    draft: { neutral: null, faces: [], angle: 3, reverse: false },
    scale: { about: 'centroid', factor: 1.02 },
    combine: { mode: 'add', main: null, bodiesRef: [] },
    move: { bodiesRef: [], dx: 0, dy: 0, dz: 0, axis: null, angle: 0, copy: false },
    delbody: { bodiesRef: [], keep: false },
    split: { plane: null, keep: 'both' },
    skpat: { seeds: [], bodies: false, sketch: '', from: 'centroid' },
  };
  return { ...b, ...D[type], ...over } as unknown as Extract<Feature, { type: T }>;
}
/** Pas, nombre de tours et hauteur d'une hélice, d'après les deux valeurs choisies. */
export const helixDims = (f: { by: 'pt' | 'ht' | 'hp'; pitch: number; turns: number; height: number }) => f.by === 'pt' ? { pitch: f.pitch, turns: f.turns, height: f.pitch * f.turns } : f.by === 'ht' ? { pitch: f.height / f.turns, turns: f.turns, height: f.height } : { pitch: f.pitch, turns: f.height / f.pitch, height: f.height };
export const newDoc = (name: string): Doc => ({ format: 'atelier-cao', version: 1, name, material: 'PLA', color: '#b9c0c8', features: [], rollback: null, planes: true, n: 0 });

/** Perçages métriques ISO : passage (série moyenne), avant-trou de taraudage, tête CHC (lamage), tête fraisée. */
export const HOLES: Record<string, { clear: number; tap: number; cb: [number, number]; cs: number }> = {
  'M2': { clear: 2.4, tap: 1.6, cb: [4.4, 2.3], cs: 4.6 }, 'M2,5': { clear: 2.9, tap: 2.05, cb: [5.5, 2.8], cs: 5.8 }, 'M3': { clear: 3.4, tap: 2.5, cb: [6.5, 3.4], cs: 6.9 },
  'M4': { clear: 4.5, tap: 3.3, cb: [8, 4.4], cs: 9.2 }, 'M5': { clear: 5.5, tap: 4.2, cb: [10, 5.4], cs: 11.5 }, 'M6': { clear: 6.6, tap: 5, cb: [11, 6.4], cs: 13.8 },
  'M8': { clear: 9, tap: 6.8, cb: [15, 8.6], cs: 18.4 }, 'M10': { clear: 11, tap: 8.5, cb: [18, 10.6], cs: 23 }, 'M12': { clear: 13.5, tap: 10.2, cb: [20, 12.6], cs: 27.6 },
};
/** Filetages ISO à pas gros : diamètre nominal et pas. */
export const THREADS: Record<string, [number, number]> = {
  'M2': [2, 0.4], 'M2,5': [2.5, 0.45], 'M3': [3, 0.5], 'M4': [4, 0.7], 'M5': [5, 0.8], 'M6': [6, 1], 'M8': [8, 1.25], 'M10': [10, 1.5], 'M12': [12, 1.75], 'M14': [14, 2], 'M16': [16, 2], 'M20': [20, 2.5], 'M24': [24, 3], 'M30': [30, 3.5], 'M36': [36, 4],
};
/** Taille la plus proche d'un cylindre existant : tige au diamètre nominal, trou au diamètre d'avant-trou. */
export function threadFor(dia: number, inner: boolean): string {
  let b = 'M6', e = Infinity; for (const [k, [d, p]] of Object.entries(THREADS)) { const x = Math.abs(dia - (inner ? d - p : d)); if (x < e - 1e-9) { e = x; b = k; } } return b;
}
/** masse volumique en g/cm³ */
export const MATERIALS: Record<string, number> = {
  'PLA': 1.24, 'PETG': 1.27, 'ABS': 1.04, 'ASA': 1.07, 'TPU': 1.21, 'PA (nylon)': 1.14, 'PC': 1.2, 'Résine': 1.15, 'POM': 1.41, 'Aluminium 6060': 2.7, 'Acier S235': 7.85, 'Inox 304': 8.0, 'Laiton': 8.5, 'Contreplaqué': 0.65,
};
