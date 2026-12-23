import type { Tok } from './lex';

/* ── Types du C++ ── */
/** Façon de ranger un nombre en mémoire. L'ordre sert aux conversions : les entiers d'abord, du plus petit au plus grand. */
export const B1 = 0, I8 = 1, U8 = 2, I16 = 3, U16 = 4, I32 = 5, U32 = 6, I64 = 7, U64 = 8, F32 = 9, F64 = 10;
export const SIZE = [1, 1, 1, 2, 2, 4, 4, 8, 8, 4, 8];
export const isFloat = (r: number) => r >= F32, isWide = (r: number) => r === I64 || r === U64, isUnsigned = (r: number) => r === B1 || (r < F32 && r % 2 === 0);

interface Base { cst?: boolean }
export interface Void extends Base { k: 'void' }
/** `n` : nom du type tel que le C++ le distingue ; `rank` : son rang dans les conversions ; `en` : énumération. */
export interface Num extends Base { k: 'num'; n: string; r: number; rank: number; en?: Enum }
export interface Ptr extends Base { k: 'ptr'; to: T }
/** Référence : `int &x`. */
export interface Ref extends Base { k: 'ref'; to: T }
/** `n` : nombre de cases, -1 tant qu'il n'est pas connu ; `dim` : ce qui le donne. */
export interface Arr extends Base { k: 'arr'; of: T; n: number; dim?: Ex }
export interface FnT extends Base { k: 'fn'; ret: T; args: T[]; rest?: boolean }
/** `n` : type que choisit un modèle de fonction (template <typename T>). */
export interface Auto extends Base { k: 'auto'; n?: string }
export interface Field { n: string; t: T; off: number; init?: Init; p: Tok; priv?: boolean }
/** Structure ou classe. Une bibliothèque simulée est une classe dont les fonctions sans corps sont écrites en TypeScript. */
export interface Rec extends Base {
  k: 'rec'; n: string; p: Tok; lib: boolean; union: boolean; fields: Field[]; fns: Fn[]; base?: T; size: number; align: number; done: boolean; statics: VarDecl[];
  /** Constantes d'une énumération écrite dans la classe. */
  enums: Enum[];
  /** La version non constante d'un même type, pour le reconnaître. */
  me?: Rec;
}
export type T = Void | Num | Ptr | Ref | Arr | FnT | Auto | Rec;
/** `fixed` : son type est écrit, comme dans « enum Mode : uint8_t ». */
export interface Enum { n: string; scoped: boolean; fixed: boolean; t: Num; l: { n: string; x?: Ex; p: Tok; v?: number }[]; p: Tok }

export interface Param { n: string; t: T; def?: Ex; p: Tok }
export interface Fn {
  n: string; ret: T; ps: Param[]; rest: boolean; body?: St; p: Tok; rec?: Rec; stat: boolean; expl: boolean; lib: boolean; priv?: boolean;
  /** Fonction membre constante, supprimée (= delete), ou anonyme avec des variables capturées. */
  cst?: boolean; gone?: boolean; cap?: Tok;
  /** Initialisation des membres d'un constructeur. */
  inits: { n: string; l: Ex[]; p: Tok }[];
  /** Numéro de la fonction dans le code, et rang de la fonction interne qui la réalise. */
  id: number; nat?: number; end?: Tok;
  /** Modèle de fonction : ses types à choisir, ce qui en écrit une version, et celles déjà écrites. */
  tps?: string[]; make?: (l: T[]) => Fn; made?: { l: T[]; f: Fn }[];
  /** Fonction anonyme : variables de la fonction qui l'entoure, qu'elle ne peut pas lire. */
  sees?: Set<string>;
}

/* ── Expressions, instructions ── */
export type Ex = { p: Tok } & (
  { k: 'num'; v: number | bigint; t: Num } | { k: 'str'; v: string; flash?: boolean } | { k: 'id'; n: string; glob?: boolean } | { k: 'scope'; c: string; n: string; t: T } | { k: 'this' } | { k: 'nil' }
  | { k: 'un'; f: string; x: Ex } | { k: 'post'; f: string; x: Ex } | { k: 'bin'; f: string; a: Ex; b: Ex } | { k: 'set'; f: string; a: Ex; b: Ex } | { k: 'if'; c: Ex; a: Ex; b: Ex }
  | { k: 'call'; f: Ex; l: Ex[]; given?: T[] } | { k: 'idx'; x: Ex; i: Ex } | { k: 'dot'; x: Ex; n: string; arrow: boolean }
  | { k: 'cast'; t: T; x: Ex } | { k: 'make'; t: T; l: Ex[] } | { k: 'size'; t?: T; x?: Ex } | { k: 'new'; t: T; n?: Ex; l: Ex[] } | { k: 'del'; x: Ex }
  | { k: 'list'; l: { n?: string; x: Ex }[]; end: Tok } | { k: 'fn'; f: Fn });
/** `= x`, `(a, b)` ou `{ … }`. */
export type Init = { k: 'eq'; x: Ex } | { k: 'args'; l: Ex[] };
/** `flash` : rangée en mémoire programme (PROGMEM). */
export interface VarDecl { n: string; t: T; init?: Init; stat: boolean; ext: boolean; flash?: boolean; p: Tok }
export type St = { p: Tok } & (
  { k: 'ex'; x?: Ex } | { k: 'block'; l: St[]; end: Tok } | { k: 'var'; l: VarDecl[] } | { k: 'rec'; r: Rec } | { k: 'enum'; e: Enum }
  | { k: 'if'; c: Ex; y: St; n?: St } | { k: 'while'; c: Ex; b: St } | { k: 'do'; b: St; c: Ex } | { k: 'for'; i?: St; c?: Ex; s?: Ex; b: St } | { k: 'each'; d: VarDecl; x: Ex; b: St }
  | { k: 'switch'; x: Ex; b: St } | { k: 'case'; x?: Ex; to?: Ex } | { k: 'break' } | { k: 'continue' } | { k: 'return'; x?: Ex });
export type Item = { k: 'var'; d: VarDecl } | { k: 'fn'; f: Fn } | { k: 'rec'; r: Rec } | { k: 'enum'; e: Enum };

/* ── Carte visée ── */
export interface Target {
  /** Taille d'un `int`, d'un pointeur et d'un `double`, en octets. */
  int: number; ptr: number; dbl: number;
  /** Un `char` va-t-il de -128 à 127 ? */
  signed: boolean;
  /** Mémoire vive, en octets. */
  ram: number;
  esp: boolean;
}
const AVR: Target = { int: 2, ptr: 2, dbl: 4, signed: true, ram: 2048, esp: false }, ESP: Target = { int: 4, ptr: 4, dbl: 8, signed: false, ram: 327680, esp: true };
export const targetOf = (esp: boolean) => (esp ? ESP : AVR);

/** Types de base pour une carte. */
export function numbers(g: Target) {
  const mk = (n: string, r: number, rank: number): Num => ({ k: 'num', n, r, rank }), i = g.int === 2;
  return {
    bool: mk('bool', B1, 0), char: mk('char', g.signed ? I8 : U8, 1), schar: mk('signed char', I8, 1), uchar: mk('unsigned char', U8, 1), short: mk('short', I16, 2), ushort: mk('unsigned short', U16, 2),
    int: mk('int', i ? I16 : I32, 3), uint: mk('unsigned int', i ? U16 : U32, 3), long: mk('long', I32, 4), ulong: mk('unsigned long', U32, 4), llong: mk('long long', I64, 5), ullong: mk('unsigned long long', U64, 5),
    float: mk('float', F32, 6), double: mk('double', g.dbl === 4 ? F32 : F64, 7),
  };
}
export type Nums = ReturnType<typeof numbers>;

export const VOID: Void = { k: 'void' };
export const ptr = (to: T): Ptr => ({ k: 'ptr', to });
export const constant = <X extends T>(t: X): X => (t.cst ? t : t.k === 'rec' ? { ...t, cst: true, me: t.me ?? t } : { ...t, cst: true });
export const recOf = (t: Rec): Rec => t.me ?? t;

export function same(a: T, b: T): boolean {
  if (a.k !== b.k) return false;
  switch (a.k) {
    case 'num': return a.en ? a.en === (b as Num).en : !(b as Num).en && a.n === (b as Num).n;
    case 'ptr': return same(a.to, (b as Ptr).to);
    case 'ref': return same(a.to, (b as Ref).to);
    case 'arr': return a.n === (b as Arr).n && same(a.of, (b as Arr).of);
    case 'rec': return recOf(a) === recOf(b as Rec);
    case 'fn': return same(a.ret, (b as FnT).ret) && a.args.length === (b as FnT).args.length && a.args.every((x, i) => same(x, (b as FnT).args[i]));
    default: return true;
  }
}
/** Un type tel qu'on l'écrit. */
export function show(t: T): string {
  const c = t.cst && t.k !== 'ref' ? 'const ' : '';
  switch (t.k) {
    case 'num': return c + (t.en ? t.en.n || 'enum' : t.n);
    case 'ptr': return t.to.k === 'fn' ? `${show(t.to.ret)} (*)(${t.to.args.map(show).join(', ')})` : `${show(t.to)}*`;
    case 'ref': return `${show(t.to)}&`;
    case 'arr': return `${show(t.of)}[${t.n >= 0 ? t.n : ''}]`;
    case 'rec': return c + (t.n || 'struct');
    case 'fn': return `${show(t.ret)} (${t.args.map(show).join(', ')})`;
    case 'auto': return c + (t.n ?? 'auto');
    default: return t.k;
  }
}
/** Signature d'une fonction, pour les messages. */
export const sign = (f: Fn) => `${f.rec && f.n !== f.rec.n ? `${f.rec.n}::` : ''}${f.n}(${[...f.ps.map((p) => `${show(p.t)}${p.n ? ` ${p.n}` : ''}`), ...(f.rest ? ['…'] : [])].join(', ')})`;
/** Table que l'on interroge avec un nom écrit par l'utilisateur : « toString » n'y trouve rien d'autre que ce qu'elle contient. */
export const dict = <V>(o: Record<string, V>): Partial<Record<string, V>> => Object.assign(Object.create(null), o);
