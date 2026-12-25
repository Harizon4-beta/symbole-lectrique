import type { Program } from '../plc/types';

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
  /** Trait interrompu, ou mixte (`mix`) pour l'enveloppe d'un ensemble. */
  dash?: boolean | 'mix';
  w?: number;
  fill?: 'ink' | 'paper' | 'lamp' | `#${string}`;
  nostroke?: boolean;
  /** Partie mobile (tiroir, tige de vérin) : déplacement vers la droite, en u, quand elle est à fond. */
  mv?: number;
  /** Avec `mv` : abscisse qui ne bouge pas. Le tracé (commandes M, L, H et V) s'allonge ou se comprime : ressort, conduite de pilotage. */
  fix?: number;
}
export type Prim =
  | ({ k: 'p'; d: string; x?: number; y?: number } & PrimBase)
  | ({ k: 'c'; x: number; y: number; r: number } & PrimBase)
  | ({ k: 'r'; x: number; y: number; w2: number; h: number; rx?: number } & PrimBase)
  /** `turn` : le texte suit l'orientation du symbole au lieu de rester horizontal ; `pin` : nom de cette borne, s'il a été modifié, ou un seul de ses mots (`word`). */
  | ({ k: 't'; x: number; y: number; s: string; size: number; bold?: boolean; anchor?: 'start' | 'middle' | 'end'; turn?: boolean; pin?: number; word?: number } & PrimBase);

export interface Term {
  x: number; y: number; n: string; dir: Dir; hide?: boolean;
  /** Borne facultative : laissée libre, elle n'est pas signalée par la vérification. */
  opt?: boolean;
  /** Orifice hydraulique ou pneumatique : ligne principale, ou pilotage et drain (trait interrompu). */
  fl?: 'main' | 'pilot';
}

export type Actuation =
  | 'push'      // impulsion : actif tant que l'on appuie
  | 'toggle'    // bistable : change d'état à chaque appui
  | 'breaker'   // organe de protection : fermé au lancement de la simulation
  | 'pos3'      // commutateur 3 positions
  | 'multi'     // sorties indépendantes (automate)
  | 'thermal'   // relais thermique : un appui simule le déclenchement
  | 'drive'     // variateur, démarreur : obéit à son bornier de commande s'il est dessiné, sinon comme 'breaker'
  | 'level'     // réglage par crans : potentiomètre, capteur analogique
  | 'pad'       // touches présentées à l'écran, actives tant qu'on les tient : clavier, manette, codeur
  | 'gpio'      // carte à microcontrôleur : chaque broche se règle au doigt
  | 'slave';    // suit l'appareil portant le même repère

export type CoilType = 'coil' | 'latch' | 'min' | 'blink';
export type LoadRole =
  | 'coil' | 'lamp' | 'motor3' | 'motor6' | 'motor2v' | 'motor1' | 'motordc'
  | 'load' | 'sound' | 'volt' | 'amp' | 'outlet' | 'input' | 'passive'
  | 'led' | 'servo' | 'stepper' | 'bldc';

/** `rel` : relais de sortie d'un variateur ou d'un démarreur (1 : prêt et sans défaut, 2 : en marche, rampe terminée). */
export interface SimContact {
  a: number; b: number; nc?: boolean; pos?: number; ch?: number; delay?: 'on' | 'off'; rel?: 1 | 2;
  /** Résistance du contact fermé, en ohms : une sortie `a` reliée à une alimentation `b`, sans les confondre. */
  z?: number;
  /** Entrées qui le ferment toutes ensemble : numéro de `gates` à partir de 1, négatif si l'entrée doit être inactive. */
  when?: number[];
}
/**
 * Source isolée entre `p` et `m`, active si son entrée `prim` reçoit au moins `min` volts (15 à défaut), ou `drop` volts de plus que sa sortie ;
 * `usb` : ou par le port USB ; `when` : entrées de `gates` qui l'autorisent.
 */
export interface Source {
  prim: [number, number]; p: number; m: number; v: number; dc?: boolean; min?: number; drop?: number; usb?: boolean; when?: number[];
  /** `min` se compare à une tension alternative. */
  ac?: boolean;
  /** Tension réglée par le cran de l'appareil, de 0 à `v`. */
  lvl?: boolean;
}
/** Entrée électronique : active quand V(a) − V(b) atteint `on` volts. `low` : couple lu si le module se déclenche au niveau bas. */
export interface Gate { a: number; b: number; on: number; low?: [number, number] }
export interface Sim {
  /** Potentiels imposés par rapport à la terre. */
  src?: { t: number; v: number; ph: number; dc?: boolean }[];
  /** Secondaire isolé, actif si le primaire est alimenté. */
  sec?: Source;
  /** Sorties d'alimentation d'une carte ou d'un module. */
  rails?: Source[];
  contacts?: SimContact[];
  by?: Actuation;
  coil?: { a: number; b: number; type: CoilType };
  /** `vf` : seuil d'une diode ; `trig` : charge présente seulement pour ce niveau de déclenchement. */
  loads?: { a: number; b: number; z: number; diode?: boolean; vf?: number; trig?: Trigger }[];
  role?: LoadRole;
  /** Tension à partir de laquelle le récepteur ou la bobine réagit, si elle diffère du cas industriel. */
  min?: number;
  gates?: Gate[];
  /** Alimentation d'un module électronique ou d'un automate : bornes et tensions admises. */
  feed?: { p: number; m: number; min: number; max: number; ac?: boolean };
  plc?: Plc;
  /** Transmetteur 4-20 mA à 2 fils : il fixe le courant qui le traverse, de `p` vers `m`, tant qu'il lui reste `u` volts. */
  loop?: { p: number; m: number; u: number };
  /** Tensions à ne pas dépasser entre `t` et `m`. */
  limits?: { t: number; m: number; max: number }[];
  /** Entrées qui attendent des impulsions ou une liaison de données : STEP, signal d'un servomoteur… */
  pulse?: number[];
  /** Impulsions transmises d'une entrée vers des sorties. À défaut, elles passent par les contacts que l'entrée commande. */
  beats?: { from: number; to: number[] }[];
  /** La valeur saisie (« 4,7 kΩ ») règle la résistance. */
  ohm?: boolean;
  /** Broches d'un microcontrôleur. `hi`, `lo` : alimentation des sorties ; `max` : tension admise ; `ain` : celles qui ne sont que des entrées analogiques. */
  gpio?: { pins: number[]; ain?: number[]; hi: number; lo: number; max: number };
  /** Crans d'un réglage ('level') : nombre ou noms (en pour cent à défaut), et cran de départ. */
  steps?: number | string[];
  start?: number;
  /** Touches ('pad'), rangée par rangée, numérotées à partir de 1 ; une case vide n'en est pas une. `play` : positions que la touche d'un codeur fait défiler. */
  pad?: string[][];
  play?: Record<number, number[]>;
  fluid?: Fluid;
  /** Liaison par nom : les symboles de même repère sont au même potentiel. */
  link?: boolean;
  /** Renvoi de folio : départ, ou arrivée d'un départ de même repère. */
  jump?: 'out' | 'in';
  /** Bornier de commande d'un variateur ou d'un démarreur : ordres de marche, chacun entre une entrée et le commun. */
  drive?: { fwd: [number, number]; rev?: [number, number] };
  /** Verrouillage mécanique : les deux points du symbole posés sur les contacteurs liés. */
  lock?: [Pt, Pt];
  safe?: Safe;
  light?: Light;
}

/** Module de sécurité : ses contacts sont ceux de deux relais internes en série. */
export interface Safe {
  /** Voies surveillées : borne qui émet et borne qui reçoit. Sans voie, l'arrêt d'urgence coupe l'alimentation du module. */
  ch: [out: number, back: number][];
  /** 0 V auquel se comparent les sorties statiques (OSSD) raccordées aux voies. À défaut, le module n'accepte que des contacts. */
  ref?: number;
  /** La deuxième voie est au 0 V : un contact entre les deux voies coupe le module. */
  neg?: boolean;
  /** Boucles de départ ; `edge` : départ surveillé, au relâchement du bouton. */
  go: { a: number; b: number; edge?: boolean }[];
}
/** Barrière immatérielle, dont l'émetteur et le récepteur portent le même repère. `set` : bornes de réglage, au 24 V ou au 0 V ; `edm` : borne de réarmement et de contrôle des contacteurs. */
export interface Light { is: 'tx' | 'rx'; set?: [number, number]; edm?: number }

/** Automate programmable ou module d'entrées-sorties. Les adresses TOR se lisent dans le nom des bornes : I0.0, Q0.3. */
export interface Plc {
  /** Unité centrale : elle porte le programme. Les modules se rattachent à elle. */
  cpu?: boolean;
  /** Partie d'une unité centrale répartie sur plusieurs folios : même repère que son alimentation. */
  part?: boolean;
  /** Entrées TOR : borne et commun. */
  di?: [t: number, m: number][];
  /** Sorties TOR : borne et voie (`ch`) dans `contacts`. */
  dq?: [t: number, ch: number][];
  /** Entrées analogiques : borne et commun. */
  ai?: [t: number, m: number][];
  /** Sorties analogiques ; `ma` : 0-20 mA seulement. */
  aq?: { t: number; m: number; ma?: boolean }[];
}

/**
 * Passage entre deux orifices. `pos` : position du tiroir qui l'ouvre ; `one` : de `a` vers `b` seulement ; `slow` : étranglé ;
 * `pilot` : orifice dont la pression ouvre le passage.
 */
export interface FluidPath { a: number; b: number; pos?: number; one?: boolean; slow?: boolean; pilot?: number }
/** Commande d'un côté de distributeur : électroaimant (numéro de `marks`) ou pression à un orifice. */
export interface FluidDrive { sol?: number; pilot?: number }
export interface Fluid {
  /** Fluide, quand l'appareil n'en admet qu'un. */
  kind?: 'air' | 'oil';
  paths?: FluidPath[];
  /**
   * Source de pression à l'orifice `t`. `in` : aspiration, à relier au réservoir ; `mot` : numéro de `marks` du moteur qui l'entraîne ; `fixed` : pompe à cylindrée fixe,
   * à protéger par un limiteur ; `spin` : machine tournante ; `vac` : elle fait le vide, `from` : si cet orifice est sous pression.
   */
  src?: { t: number; in?: number; mot?: number; fixed?: boolean; spin?: boolean; vac?: boolean; from?: number };
  /** Orifices au réservoir ou à l'air libre. */
  sink?: number[];
  /** Orifices d'échappement : à l'air libre tant qu'ils ne sont pas raccordés. */
  vent?: number[];
  /**
   * Distributeur. Position 1 : commande `l`, à gauche ; position 2 (ou 0 s'il n'en a que deux) : commande `r`, à droite.
   * `three` : trois positions ; `hold` : garde la dernière ; `roller` : suit le capteur de même repère ; `delay` : pilotage temporisé. Sans commande, le doigt l'actionne.
   */
  valve?: { l?: FluidDrive; r?: FluidDrive; three?: boolean; hold?: boolean; roller?: boolean; delay?: boolean };
  /** Trois orifices : deux entrées et une sortie (OU, ET), ou alimentation, sortie et échappement (échappement rapide). */
  auto?: { is: 'or' | 'and' | 'quick'; t: [number, number, number] };
  /**
   * Appareil de pression réglé en bar, de `a` vers `b`. limit : s'ouvre au-dessus, `b` s'y oppose ; seq : s'ouvre au-dessus, `b` ne s'y oppose pas ;
   * reduce : maintient `b` à la valeur réglée, `spill` : excédent évacué par cet orifice, -1 à l'air libre. `sol` : seulement si cet électroaimant est alimenté.
   */
  set?: { is: 'limit' | 'seq' | 'reduce'; a: number; b: number; spill?: number; sol?: number };
  /** Vérin : `a` fait sortir la tige, `b` la rentre. `ends` : numéros de `marks` des capteurs rentré et sorti ; `spring` : ressort ou charge ; `even` : sections égales ; `turn` : course angulaire en degrés. */
  cyl?: { a?: number; b?: number; ends?: [number, number]; spring?: 'back' | 'out'; even?: boolean; turn?: number };
  /** Moteur entre deux orifices. */
  motor?: { a: number; b: number; both?: boolean };
  /** Réserve de pression : accumulateur, réservoir d'air. */
  store?: number;
  /** Mesure à l'orifice `t`, ou entre `t` et `d`. `sw` : contact électrique de même repère, au-dessus de la valeur réglée ; `cup` : ventouse. */
  read?: { t: number; d?: number; sw?: boolean; cup?: boolean };
  /** Mots affichés à l'arrêt et en marche, ou tige rentrée et tige sortie. */
  info?: [string, string];
}

export type Family = 'main' | 'slave' | 'potential' | 'none';
/** Niveau logique qui déclenche un module à relais. */
export type Trigger = 'L' | 'H';
/** Repère porté par un organe du symbole : bobine de distributeur, capteur de fin de course, moteur de pompe. */
export interface Mark { x: number; y: number; pre: string; name: string; anchor?: 'start' | 'middle' | 'end'; mv?: number }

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
  /** Référence du fabricant, quand le symbole représente un modèle précis. */
  ref?: string;
  /** Repère imposé à la pose (L1, N, PE…). */
  tag?: string;
  /** Paramètres proposés dans la fiche. */
  params?: ('delay' | 'un' | 'lamp' | 'usec' | 'trig' | 'usb' | 'bar' | 'adr' | 'ai' | 'aq' | 'edge')[];
  defaults?: SymParams;
  tagSide?: 'left' | 'right' | 'top';
  /** Zone près de laquelle s'écrit le repère, quand ce n'est pas l'encombrement du symbole. */
  tagBox?: { x: number; y: number; w: number; h: number };
  /** Préfixes d'appareils auxquels un contact esclave peut être lié. */
  linkTo?: string[];
  /** Organes repérés séparément, liés aux symboles électriques de même repère. */
  marks?: Mark[];
  /** Conseils de raccordement, un par ligne, affichés dans la fiche. */
  note?: string;
  /** Dessin simplifié pour la bibliothèque, quand le symbole est trop détaillé pour une vignette. */
  thumb?: Prim[];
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

/** Voie analogique : tension (±10 V ou 0-10 V), 0-20 mA ou 4-20 mA. */
export type Range = 'U' | 'I' | 'I4';
export type LampColor = 'rouge' | 'vert' | 'jaune' | 'bleu' | 'blanc' | 'orange';
export interface SymParams {
  delay?: number; un?: number; lamp?: LampColor; usec?: number;
  trig?: Trigger;
  /** Carte alimentée par son port USB. */
  usb?: boolean;
  /** Pression réglée ou fournie, en bar. */
  bar?: number;
  /** Repères des organes de `SymbolDef.marks`, dans le même ordre. */
  marks?: string[];
  /** Module d'automate : premier octet de ses adresses, gamme de ses voies analogiques, et repère de l'unité centrale s'il y en a plusieurs. */
  adr?: number; ai?: Range; aq?: Range; cpu?: string;
  /** Module de sécurité à sélecteur : départ surveillé. */
  edge?: boolean;
}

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
  /** Emplacement imposé dans l'implantation : sur la platine, en façade, ou hors du coffret. */
  place?: 'in' | 'door' | 'out';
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

/** `dash` : trait interrompu, pour une conduite de pilotage ou de drain. */
export interface Wire { id: string; pts: Pt[]; color: WireColor; section?: string; num?: string; grp?: string; dash?: boolean }
export interface TextItem { id: string; x: number; y: number; s: string; size: number; bold?: boolean; color?: string }
/** Genre de coffret que représente un cadre : son contenu quitte l'armoire principale. Absent : simple cadre de repérage. */
export type BoxKind = 'coffret' | 'pupitre' | 'boutons' | 'jonction' | 'pneu' | 'hydrau';
export interface Frame { id: string; x: number; y: number; w: number; h: number; label: string; box?: BoxKind }

export interface Folio { id: string; title: string; syms: SymInst[]; wires: Wire[]; texts: TextItem[]; frames: Frame[] }

export type Format = 'A4' | 'A3';
/** Réglages de l'implantation : marque de l'appareillage électrique et, par coffret, taille imposée. */
export interface PlanOpts { brand?: 'schneider' | 'legrand'; size?: Record<string, string>; /** `false` : l'implantation n'est pas jointe au dossier PDF */ pdf?: boolean }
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
  /** Programmes des automates et des cartes. */
  progs?: Program[];
  plan?: PlanOpts;
  created: number;
  updated: number;
}
