/** Unité de dessin : 1 u = 0,25 mm. Le pas de grille est de 10 u (2,5 mm). */
export const STEP = 10;

export type Pt = { x: number; y: number };
export type Rot = 0 | 90 | 180 | 270;
export type Dir = 'N' | 'S' | 'E' | 'W';

/** Primitive graphique d'un symbole. `st` : visible seulement au repos ('off') ou actionné ('on'). */
export interface PrimBase {
  st?: 'off' | 'on';
  /** Pour les commutateurs : position concernée (avec st). */
  pos?: number;
  dash?: boolean;
  w?: number;
  fill?: 'ink' | 'paper' | 'lamp';
  nostroke?: boolean;
}
export type Prim =
  | ({ k: 'p'; d: string; x?: number; y?: number } & PrimBase)
  | ({ k: 'c'; x: number; y: number; r: number } & PrimBase)
  | ({ k: 'r'; x: number; y: number; w2: number; h: number; rx?: number } & PrimBase)
  | ({ k: 't'; x: number; y: number; s: string; size: number; bold?: boolean; anchor?: 'start' | 'middle' | 'end' } & PrimBase);

export interface Term {
  x: number; y: number; n: string; dir: Dir; hide?: boolean;
  /** Borne facultative : laissée libre, elle n'est pas signalée par la vérification. */
  opt?: boolean;
}

export type Actuation =
  | 'push'      // impulsion : actif tant que l'on appuie
  | 'toggle'    // bistable : change d'état à chaque appui
  | 'breaker'   // organe de protection : fermé au lancement de la simulation
  | 'pos3'      // commutateur 3 positions
  | 'multi'     // sorties indépendantes (automate)
  | 'thermal'   // relais thermique : un appui simule le déclenchement
  | 'drive'     // variateur, démarreur : obéit à son bornier de commande s'il est dessiné, sinon comme 'breaker'
  | 'slave';    // suit l'appareil portant le même repère

export type CoilType = 'coil' | 'latch' | 'min' | 'blink';
export type LoadRole =
  | 'coil' | 'lamp' | 'motor3' | 'motor6' | 'motor2v' | 'motor1' | 'motordc'
  | 'load' | 'sound' | 'volt' | 'amp' | 'outlet' | 'input' | 'passive';

/** `rel` : relais de sortie d'un variateur ou d'un démarreur (1 : prêt et sans défaut, 2 : en marche, rampe terminée). */
export interface SimContact { a: number; b: number; nc?: boolean; pos?: number; ch?: number; delay?: 'on' | 'off'; rel?: 1 | 2 }
export interface Sim {
  /** Potentiels imposés par rapport à la terre. */
  src?: { t: number; v: number; ph: number; dc?: boolean }[];
  /** Secondaire isolé, actif si le primaire est alimenté. */
  sec?: { prim: [number, number]; p: number; m: number; v: number; dc?: boolean };
  contacts?: SimContact[];
  by?: Actuation;
  coil?: { a: number; b: number; type: CoilType };
  loads?: { a: number; b: number; z: number; diode?: boolean }[];
  role?: LoadRole;
  /** Liaison par nom : les symboles de même repère sont au même potentiel. */
  link?: boolean;
  /** Bornier de commande d'un variateur ou d'un démarreur : ordres de marche, chacun entre une entrée et le commun. */
  drive?: { fwd: [number, number]; rev?: [number, number] };
  /** Verrouillage mécanique : les deux points du symbole posés sur les contacteurs liés. */
  lock?: [Pt, Pt];
}

export type Family = 'main' | 'slave' | 'potential' | 'none';

export interface SymbolDef {
  id: string;
  name: string;
  cat: string;
  sub?: string;
  prefix: string;
  /** main : porte le repère ; slave : suit un appareil ; potential : nom de potentiel. */
  family: Family;
  prims: Prim[];
  terms: Term[];
  sim?: Sim;
  /** Mots-clés de recherche supplémentaires. */
  keys?: string;
  /** Repère imposé à la pose (L1, N, PE…). */
  tag?: string;
  /** Paramètres proposés dans la fiche. */
  params?: ('delay' | 'un' | 'lamp' | 'usec')[];
  defaults?: SymParams;
  tagSide?: 'left' | 'right' | 'top';
  /** Préfixes d'appareils auxquels un contact esclave peut être lié. */
  linkTo?: string[];
  custom?: boolean;
  /** Comportement choisi dans le créateur de symboles. */
  kind?: string;
  /** Formes éditables du créateur de symboles. */
  shapes?: Shape[];
  updated?: number;
}

export type Shape =
  | { id: string; t: 'line'; x1: number; y1: number; x2: number; y2: number; dash?: boolean }
  | { id: string; t: 'rect'; x: number; y: number; w: number; h: number; dash?: boolean; solid?: boolean }
  | { id: string; t: 'circle'; x: number; y: number; r: number; dash?: boolean; solid?: boolean }
  | { id: string; t: 'arc'; x1: number; y1: number; x2: number; y2: number; mx: number; my: number; dash?: boolean }
  | { id: string; t: 'text'; x: number; y: number; s: string; size: number }
  | { id: string; t: 'prim'; x: number; y: number; prim: Prim }
  | { id: string; t: 'term'; x: number; y: number; n: string; dir: Dir };

export type LampColor = 'rouge' | 'vert' | 'jaune' | 'bleu' | 'blanc' | 'orange';
export interface SymParams { delay?: number; un?: number; lamp?: LampColor; usec?: number }

export interface SymInst {
  id: string;
  def: string;
  x: number;
  y: number;
  rot: Rot;
  flip?: boolean;
  tag: string;
  /** Désignation libre : « Marche convoyeur »… */
  label?: string;
  /** Calibre / valeur : « 10 A courbe C »… */
  value?: string;
  /** Référence fabricant. */
  ref?: string;
  /** Repères de bornes modifiés. */
  terms?: Record<number, string>;
  params?: SymParams;
  /** Décalage manuel de l'étiquette. */
  lx?: number;
  ly?: number;
  /** Bloc posé d'un seul tenant auquel appartient le symbole. */
  grp?: string;
  /** Fonction dans le bloc (`bloc:repère d'origine`), pour associer puissance et commande. */
  role?: string;
}

export type WireColor = 'rouge' | 'bleu' | 'noir' | 'vertjaune' | 'vert' | 'jaune' | 'marron' | 'gris' | 'orange' | 'violet';

export interface Wire { id: string; pts: Pt[]; color: WireColor; section?: string; num?: string; grp?: string }
export interface TextItem { id: string; x: number; y: number; s: string; size: number; bold?: boolean; color?: string }
export interface Frame { id: string; x: number; y: number; w: number; h: number; label: string }

export interface Folio { id: string; title: string; syms: SymInst[]; wires: Wire[]; texts: TextItem[]; frames: Frame[] }

export type Format = 'A4' | 'A3';
export interface ProjectMeta { client: string; author: string; company: string; number: string; date: string; rev: string }
export interface Project {
  v: 1;
  id: string;
  name: string;
  format: Format;
  meta: ProjectMeta;
  opts: { nums: boolean; refs: boolean; terms: boolean };
  folios: Folio[];
  /** Copie des symboles personnalisés utilisés, pour que le fichier soit autonome. */
  custom: Record<string, SymbolDef>;
  created: number;
  updated: number;
}
