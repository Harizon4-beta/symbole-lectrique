// Recette de la pièce pour SolidWorks : suite d'étapes simples, repérées par des points de l'espace plutôt que par des noms.
import type { Frame, Op, Sketch, StdPlane, V2, V3 } from './types';

export type PlaneSel = { k: 'std'; p: StdPlane } | { k: 'feat'; id: string } | { k: 'face'; at: V3 };
/** Axe : `o`, `d` donnent toujours sa position ; le reste dit sur quoi l'appuyer (`free` : rien d'utilisable). */
export type AxisSel = { o: V3; d: V3 } & ({ k: 'std'; p: 'x' | 'y' | 'z' } | { k: 'edge' | 'face' | 'free'; at: V3 } | { k: 'line'; sketch: string; ent: string; at: V3 });
/** Tracé sans relations (texte) : droite [a, b], ou arc [a, b, point de passage]. */
export type RawCurve = [V2, V2] | [V2, V2, V2];
export type StepBody =
  | { k: 'sketch'; plane: PlaneSel; frame: Frame; sk?: Sketch; raw?: RawCurve[] }
  | { k: 'extrude'; op: Op; sketch: string; end: 'blind' | 'mid' | 'through' | 'both' | 'upto'; d1: number; d2: number; upto?: V3; draft: number; draftOut: boolean; from: number; merge: boolean }
  | { k: 'revolve'; op: Op; sketch: string; axis: AxisSel; angle: number; mid: boolean; merge: boolean }
  | { k: 'sweep'; op: Op; sketch: string; path: string; merge: boolean }
  | { k: 'loft'; op: Op; sketches: string[]; merge: boolean }
  | { k: 'fillet'; r: number; edges: V3[] }
  | { k: 'chamfer'; mode: 'equal' | 'da' | 'dd'; d1: number; d2: number; angle: number; edges: V3[] }
  | { k: 'shell'; t: number; outward: boolean; faces: V3[] }
  | { k: 'linear'; seeds: string[]; bodies: boolean; a: AxisSel; n: number; s: number; b?: AxisSel; n2: number; s2: number }
  | { k: 'circular'; seeds: string[]; bodies: boolean; axis: AxisSel; n: number; angle: number }
  | { k: 'mirror'; seeds: string[]; bodies: boolean; plane: PlaneSel }
  | { k: 'plane'; base: PlaneSel; offset: number; flat: boolean; frame: Frame }
  | { k: 'thread'; edge: V3; dia: number; len: number; whole: boolean; label: string };
/** `vol`, `com` : état attendu de la pièce après l'étape ; `soft` : surface approchée, écart admis plus large. */
export type Step = StepBody & { id: string; name: string; vol: number; com: V3; soft?: boolean };
export interface Recipe { steps: Step[]; notes: string[]; size: number }
