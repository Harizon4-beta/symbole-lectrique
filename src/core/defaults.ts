import type { Doc, Feature, FeatureType, Sketch } from './types';

export const emptySketch = (): Sketch => ({ pts: { O: { x: 0, y: 0 } }, ents: [], cons: [], n: 0 });

const LABEL: Record<FeatureType, string> = {
  sketch: 'Esquisse', extrude: 'Boss.-Extru.', revolve: 'Révolution', sweep: 'Balayage', loft: 'Lissage', fillet: 'Congé', chamfer: 'Chanfrein', shell: 'Coque',
  hole: 'Perçage', linear: 'Répétition linéaire', circular: 'Répétition circulaire', mirror: 'Symétrie', plane: 'Plan', import: 'Importé',
};
const CUT: Partial<Record<FeatureType, string>> = { extrude: 'Enlèv. mat.-Extru.', revolve: 'Enlèv. mat.-Révol.', sweep: 'Enlèv. mat.-Balay.', loft: 'Enlèv. mat.-Lissage' };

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
    linear: { seeds: [], bodies: false, dir: null, count: 3, spacing: 10, reverse: false, dir2: null, count2: 1, spacing2: 10, reverse2: false },
    circular: { seeds: [], bodies: false, axis: null, count: 4, angle: 360, reverse: false },
    mirror: { seeds: [], bodies: false, plane: null },
    plane: { base: null, offset: 10, reverse: false, angle: 0, axis: 'x' },
    import: { blob: '', file: '' },
  };
  return { ...b, ...D[type], ...over } as unknown as Extract<Feature, { type: T }>;
}
export const newDoc = (name: string): Doc => ({ format: 'atelier-cao', version: 1, name, material: 'PLA', color: '#b9c0c8', features: [], rollback: null, planes: true, n: 0 });

/** Perçages métriques ISO : passage (série moyenne), avant-trou de taraudage, tête CHC (lamage), tête fraisée. */
export const HOLES: Record<string, { clear: number; tap: number; cb: [number, number]; cs: number }> = {
  'M2': { clear: 2.4, tap: 1.6, cb: [4.4, 2.3], cs: 4.6 }, 'M2,5': { clear: 2.9, tap: 2.05, cb: [5.5, 2.8], cs: 5.8 }, 'M3': { clear: 3.4, tap: 2.5, cb: [6.5, 3.4], cs: 6.9 },
  'M4': { clear: 4.5, tap: 3.3, cb: [8, 4.4], cs: 9.2 }, 'M5': { clear: 5.5, tap: 4.2, cb: [10, 5.4], cs: 11.5 }, 'M6': { clear: 6.6, tap: 5, cb: [11, 6.4], cs: 13.8 },
  'M8': { clear: 9, tap: 6.8, cb: [15, 8.6], cs: 18.4 }, 'M10': { clear: 11, tap: 8.5, cb: [18, 10.6], cs: 23 }, 'M12': { clear: 13.5, tap: 10.2, cb: [20, 12.6], cs: 27.6 },
};
/** masse volumique en g/cm³ */
export const MATERIALS: Record<string, number> = {
  'PLA': 1.24, 'PETG': 1.27, 'ABS': 1.04, 'ASA': 1.07, 'TPU': 1.21, 'PA (nylon)': 1.14, 'PC': 1.2, 'Résine': 1.15, 'POM': 1.41, 'Aluminium 6060': 2.7, 'Acier S235': 7.85, 'Inox 304': 8.0, 'Laiton': 8.5, 'Contreplaqué': 0.65,
};
