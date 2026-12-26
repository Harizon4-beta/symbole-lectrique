// Modèle de document : tout est du JSON pur (annuler/rétablir = instantanés).
import type { FontId } from './text';

export type V3 = [number, number, number];
export type V2 = [number, number];

/** Repère de plan : origine + axes orthonormés directs. */
export interface Frame { o: V3; x: V3; y: V3; z: V3 }

// ---------------------------------------------------------------- esquisse

export interface Pt { x: number; y: number }

/** Lien vers la géométrie du modèle (arête ou sommet projeté dans l'esquisse). */
export interface Ext { edge?: EdgeRef; vertex?: VertexRef; lost?: boolean }

export interface LineE { id: string; t: 'line'; a: string; b: string; c?: boolean; ext?: Ext }
export interface CircleE { id: string; t: 'circle'; o: string; r: number; c?: boolean; ext?: Ext }
/** Arc parcouru dans le sens trigonométrique de a vers b. */
export interface ArcE { id: string; t: 'arc'; o: string; a: string; b: string; c?: boolean; ext?: Ext }
export interface PointE { id: string; t: 'point'; p: string; c?: boolean; ext?: Ext }
/** Ellipse : centre, bout du grand axe, bout du petit axe ; portion parcourue en sens trigonométrique de p vers q si elle est ajustée. */
export interface EllipseE { id: string; t: 'ellipse'; o: string; a: string; b: string; p?: string; q?: string; c?: boolean; ext?: Ext }
/** Spline passant par une suite de points ; `a`, `b` : bouts posés sur la courbe quand elle est ajustée. */
export interface SplineE { id: string; t: 'spline'; p: string[]; closed?: boolean; a?: string; b?: string; c?: boolean; ext?: Ext }
export type Ent = LineE | CircleE | ArcE | PointE | EllipseE | SplineE;

export type ConKind =
  | 'coi' | 'hor' | 'ver' | 'par' | 'per' | 'col' | 'tan' | 'equ' | 'mid' | 'on' | 'sym' | 'fix'
  /** répétitions et décalages : [p0, q0, p, q] même vecteur ; [p, q, centre] rotation de v degrés ; [e1, d1, e2, d2] même distance */
  | 'vec' | 'rot' | 'ofs'
  | 'dis' | 'rad' | 'dia' | 'ang';

export interface Con {
  id: string;
  k: ConKind;
  /** ids de points ou d'entités concernés */
  e: string[];
  /** valeur (mm ou degrés) pour les cotes */
  v?: number;
  /** direction de mesure d'une cote de distance */
  ax?: 'h' | 'v';
  /** cote pilotée (affichée, ne contraint pas) */
  driven?: boolean;
  /** position du texte de la cote */
  pos?: V2;
  /** sens retenu de chaque droite pour une cote angulaire */
  q?: V2;
  /** tangence intérieure (-1) ou extérieure (1) entre deux cercles */
  s?: number;
}

export interface Sketch { pts: Record<string, Pt>; ents: Ent[]; cons: Con[]; n: number }

// ---------------------------------------------------------------- références topologiques

export interface FaceRef { n: string; p: V3; t?: string }
export interface EdgeRef { f: [string, string]; m: V3; t?: string }
export interface VertexRef { f: string[]; m: V3 }

export type StdPlane = 'front' | 'top' | 'right';
export type PlaneRef =
  | { k: 'std'; p: StdPlane }
  | { k: 'feat'; id: string }
  | { k: 'face'; ref: FaceRef };

/** Direction ou axe : arête, face (cylindre / plan) ou axe global. */
export type AxisRef =
  | { k: 'std'; p: 'x' | 'y' | 'z' }
  | { k: 'edge'; ref: EdgeRef }
  | { k: 'face'; ref: FaceRef }
  | { k: 'line'; sketch: string; ent: string }
  | { k: 'feat'; id: string };

// ---------------------------------------------------------------- fonctions

export interface RegionSel { k: string; p: V2 }
export type Op = 'boss' | 'cut';
export type EndCond = 'blind' | 'mid' | 'through' | 'both' | 'upto';

interface FBase { id: string; name: string; suppressed?: boolean; hidden?: boolean }

export interface FSketch extends FBase { type: 'sketch'; plane: PlaneRef; sk: Sketch }
/** Fonction mince : le tracé, ouvert ou fermé, reçoit une épaisseur (d'un côté, au milieu, ou t1 et t2). */
export interface Thin { side: 'one' | 'mid' | 'two'; t1: number; t2: number; flip: boolean }
export interface FExtrude extends FBase {
  type: 'extrude'; op: Op; sketch: string; end: EndCond; depth: number; reverse: boolean;
  upto?: FaceRef; dir2: boolean; depth2: number; draft: number; draftOut: boolean;
  merge: boolean; regions: RegionSel[]; thin?: Thin | null;
}
export interface FRevolve extends FBase {
  type: 'revolve'; op: Op; sketch: string; axis: AxisRef | null; angle: number; mid: boolean; reverse: boolean;
  merge: boolean; regions: RegionSel[]; thin?: Thin | null;
}
/** `path` : esquisse ou hélice ; `dia` : profil circulaire, sans esquisse de profil. */
export interface FSweep extends FBase { type: 'sweep'; op: Op; sketch: string; path: string; merge: boolean; regions: RegionSel[]; round?: boolean; dia?: number }
export interface FLoft extends FBase { type: 'loft'; op: Op; sketches: string[]; ruled: boolean; merge: boolean }
export interface FFillet extends FBase { type: 'fillet'; radius: number; edges: EdgeRef[]; faces: FaceRef[] }
export interface FChamfer extends FBase {
  type: 'chamfer'; mode: 'equal' | 'da' | 'dd'; dist: number; dist2: number; angle: number; flip: boolean; edges: EdgeRef[]; faces: FaceRef[];
}
export interface FShell extends FBase { type: 'shell'; thickness: number; outward: boolean; faces: FaceRef[] }
export interface FHole extends FBase {
  type: 'hole'; sketch: string; kind: 'simple' | 'cbore' | 'csink'; preset: string; usage: 'clear' | 'tap' | 'custom';
  dia: number; end: 'blind' | 'through'; depth: number; reverse: boolean;
  cbDia: number; cbDepth: number; csDia: number; csAngle: number;
}
/** Filetage métrique réellement modélisé, sur une ou plusieurs faces cylindriques (vis ou taraudage, reconnu tout seul). */
export interface FThread extends FBase {
  type: 'thread'; faces: FaceRef[]; size: string; dia: number; pitch: number;
  end: 'full' | 'blind'; length: number; flip: boolean; left: boolean;
  /** jeu au diamètre pour l'impression 3D */
  gap: number; chamfer: boolean;
}
/** Texte gravé ou en relief sur un plan ou une face plane. */
export interface FText extends FBase {
  type: 'text'; op: Op; plane: PlaneRef | null; text: string; font: FontId; size: number; depth: number;
  /** position du point d'ancrage dans le repère du plan, et orientation en degrés */
  x: number; y: number; angle: number; align: 'left' | 'center' | 'right'; spacing: number; mirror: boolean; merge: boolean;
}
export interface FLinear extends FBase {
  type: 'linear'; seeds: string[]; bodies: boolean;
  dir: AxisRef | null; count: number; spacing: number; reverse: boolean;
  dir2: AxisRef | null; count2: number; spacing2: number; reverse2: boolean;
}
export interface FCircular extends FBase {
  type: 'circular'; seeds: string[]; bodies: boolean; axis: AxisRef | null; count: number; angle: number; reverse: boolean;
}
export interface FMirror extends FBase { type: 'mirror'; seeds: string[]; bodies: boolean; plane: PlaneRef | null }
export interface FPlane extends FBase {
  type: 'plane'; base: PlaneRef | null; offset: number; reverse: boolean; angle: number; axis: 'x' | 'y';
}
/** Axe de référence : arête, cylindre ou ligne ; intersection de deux plans ; deux points. */
export interface FAxis extends FBase { type: 'axis'; kind: 'one' | 'planes' | 'points'; axis: AxisRef | null; p1: PlaneRef | null; p2: PlaneRef | null; verts: VertexRef[] }
/** Hélice sur le cercle d'une esquisse ; deux des trois valeurs (pas, tours, hauteur) la définissent. */
export interface FHelix extends FBase { type: 'helix'; sketch: string; by: 'pt' | 'ht' | 'hp'; pitch: number; turns: number; height: number; start: number; cw: boolean; reverse: boolean; taper: number; taperOut: boolean }
/** Dépouille des faces par rapport à un plan neutre. */
export interface FDraft extends FBase { type: 'draft'; neutral: PlaneRef | null; faces: FaceRef[]; angle: number; reverse: boolean }
export interface FScale extends FBase { type: 'scale'; about: 'centroid' | 'origin'; factor: number }
/** Les corps sont désignés par l'une de leurs faces. */
export interface FCombine extends FBase { type: 'combine'; mode: 'add' | 'sub' | 'common'; main: FaceRef | null; bodiesRef: FaceRef[] }
export interface FMove extends FBase { type: 'move'; bodiesRef: FaceRef[]; dx: number; dy: number; dz: number; axis: AxisRef | null; angle: number; copy: boolean }
export interface FDelBody extends FBase { type: 'delbody'; bodiesRef: FaceRef[]; keep: boolean }
export interface FSplit extends FBase { type: 'split'; plane: PlaneRef | null; keep: 'both' | 'front' | 'back' }
/** Répétition pilotée par les points d'une esquisse. */
export interface FSkPat extends FBase { type: 'skpat'; seeds: string[]; bodies: boolean; sketch: string; from: 'centroid' | 'origin' }
export interface FImport extends FBase { type: 'import'; blob: string; file: string }

export type Feature =
  | FSketch | FExtrude | FRevolve | FSweep | FLoft | FFillet | FChamfer | FShell | FHole | FThread | FText
  | FLinear | FCircular | FMirror | FPlane | FImport
  | FAxis | FHelix | FDraft | FScale | FCombine | FMove | FDelBody | FSplit | FSkPat;
export type FeatureType = Feature['type'];

// ---------------------------------------------------------------- mise en plan

export type ViewName = 'front' | 'top' | 'left' | 'iso';
export interface DrawDim {
  id: string; view: ViewName; k: 'lin' | 'h' | 'v' | 'dia' | 'rad' | 'ang';
  /** géométrie mesurée, en mm modèle dans le repère de la vue */
  g: number[];
  /** position du texte en mm modèle dans le repère de la vue */
  at: V2;
  auto?: boolean;
  count?: number;
  /** désignation qui remplace le diamètre (filetage) */
  label?: string;
}
export interface Drawing {
  format: 'A4' | 'A3'; scale: number; hidden: boolean; iso: boolean;
  title: string; author: string; number: string; date: string; note: string; tolerance: string;
  dims: DrawDim[];
  /** empreinte de la géométrie et mise en page pour lesquelles les cotes automatiques ont été posées */
  geo?: string;
}

export interface Doc {
  format: 'atelier-cao'; version: 1;
  name: string; material: string; color: string;
  features: Feature[];
  /** nombre de fonctions actives (barre de reprise) ; null = toutes */
  rollback: number | null;
  /** affichage des plans de base */
  planes: boolean;
  n: number;
  drawing?: Drawing;
}

// ---------------------------------------------------------------- résultats de reconstruction

export interface FaceMeta {
  n: string; t: 'plane' | 'cyl' | 'cone' | 'sphere' | 'torus' | 'other';
  p: V3; solid: number; area: number;
  nrm?: V3; ax?: V3; o?: V3; r?: number;
  /** cylindre creux (alésage) */
  inner?: boolean;
}
export interface EdgeMeta {
  f: [string, string]; t: 'line' | 'circle' | 'other'; m: V3; l: number; solid: number;
  p0: V3; p1: V3; c?: V3; ax?: V3; r?: number; closed: boolean; smooth: boolean;
}
export interface VertexMeta { f: string[]; m: V3 }

export interface MeshData {
  key: string;
  pos: Float32Array; nrm: Float32Array; idx: Uint32Array;
  /** [début, nombre] d'indices par face */
  groups: Uint32Array; faces: FaceMeta[];
  /** polylignes concaténées, [début, nombre de points] par arête */
  epos: Float32Array; egroups: Uint32Array; edges: EdgeMeta[];
  verts: VertexMeta[];
  solids: number; size: number; min: V3; max: V3;
}

export interface FeatResult {
  id: string; error?: string; warning?: string;
  frame?: Frame; sk?: Sketch; axis?: { o: V3; d: V3 };
  /** tracé d'une hélice, et milieu utile d'un axe de référence */
  curve?: V3[];
  /** encombrement du texte autour de son point d'ancrage */
  box?: [V2, V2];
}
export interface RebuildResult {
  feats: FeatResult[];
  key: string;
  mesh?: MeshData;
  /** aperçu : volume outil de la fonction en cours d'édition et état précédent */
  tool?: { op: Op; mesh: MeshData } | null;
  prevKey?: string; prevMesh?: MeshData;
  ms: number;
}

export interface MassProps { volume: number; area: number; c: V3; min: V3; max: V3; solids: number }

/** Primitive 2D d'une vue projetée (mm modèle). */
export type Prim =
  | { t: 'l'; a: V2; b: V2 }
  | { t: 'c'; c: V2; r: number; a0: number; a1: number }
  | { t: 'p'; pts: V2[] };
export interface ProjView { visible: Prim[]; smooth: Prim[]; hidden: Prim[]; min: V2; max: V2; /** cercles filetés vus en bout */ threads?: { c: V2; r: number; label: string }[] }
