/** Programmes d'automate et de carte : Ladder, GRAFCET et code Arduino. Ils font partie du projet et suivent l'appareil par son repère. */

/** Élément d'une ligne de Ladder. Ce que désignent `v`, `a`, `b`, `c` et `f` dépend de l'élément : voir `OPS` dans ladder.ts. */
export type LadOp = 'no' | 'nc' | 'p' | 'n' | 'not' | 'cmp' | 'out' | 'nout' | 'set' | 'rst' | 'ton' | 'tof' | 'tp' | 'ctu' | 'ctd' | 'mov' | 'calc' | 'scale';
export interface LadItem { k: 'it'; id: string; op: LadOp; v?: string; a?: string; b?: string; c?: string; f?: string }
/** Éléments à la suite. */
export interface LadSer { k: 'ser'; id: string; n: LadNode[] }
/** Branches en parallèle, réunies à leurs deux bouts. */
export interface LadPar { k: 'par'; id: string; n: LadSer[] }
export type LadNode = LadItem | LadPar;
export interface Rung { id: string; title?: string; net: LadSer }

/**
 * Action d'une étape. on : tant que l'étape est active ; set, rst : mise à 1 ou à 0, gardée ensuite ; let : affectation d'un nombre (`x`) ;
 * force : impose la situation `x` au GRAFCET `v` ; txt : texte libre, sans effet. `off` : à la désactivation de l'étape plutôt qu'à son activation.
 */
export interface SfcAction { id: string; k: 'on' | 'set' | 'rst' | 'let' | 'force' | 'txt'; v?: string; x?: string; /** condition d'une action continue */ if?: string; off?: boolean }
export interface SfcStep { k: 'step'; id: string; n: number; init?: boolean; label?: string; acts: SfcAction[] }
/** `c` : réceptivité. */
export interface SfcTr { k: 'tr'; id: string; c: string; label?: string }
/** Choix de séquence : chaque branche commence par une transition, et finit par une transition ou un renvoi. */
export interface SfcOr { k: 'or'; id: string; b: SfcSeq[] }
/** Séquences simultanées : chaque branche commence et finit par une étape. */
export interface SfcAnd { k: 'and'; id: string; b: SfcSeq[] }
/** Renvoi à l'étape `to`. */
export interface SfcGo { k: 'go'; id: string; to: number }
export type SfcNode = SfcStep | SfcTr | SfcOr | SfcAnd | SfcGo;
export type SfcSeq = SfcNode[];

interface PartBase { id: string; name: string }
export interface LadPart extends PartBase { k: 'lad'; rungs: Rung[] }
export interface SfcPart extends PartBase { k: 'sfc'; seq: SfcSeq }
export interface CodePart extends PartBase { k: 'code'; text: string }
export type Part = LadPart | SfcPart | CodePart;

/** Ce que l'utilisateur précise sur une variable : à défaut, son nom et sa désignation viennent du câblage. */
export interface PlcVar { n?: string; c?: string; /** entrée d'une carte avec sa résistance de rappel interne, lue à l'envers : appuyé = 1 */ up?: boolean }
export interface Program {
  id: string;
  /** Repère de l'automate ou de la carte. */
  dev: string;
  /** Exécutées dans l'ordre à chaque cycle. */
  parts: Part[];
  vars: Record<string, PlcVar>;
}
