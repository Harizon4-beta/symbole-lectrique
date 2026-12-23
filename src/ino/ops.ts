import { B1, F32, F64, I16, I32, I64, I8, U16, U32, U64, U8, isFloat, isWide } from './types';

/* Instructions du programme traduit, et calculs. Les mêmes calculs servent à l'exécution et aux constantes. */

export type Val = number | bigint;

/** `LIT n` valeur · `CST k` constante · `LOC d` adresse dans le cadre de la fonction. */
export const LIT = 1, CST = 2, LOC = 3, DUP = 4, POP = 5;
/** Mémoire. `GET r`, `PUT r` : adresse sur la pile ; `L` : variable de la fonction ; `G` : adresse fixe ; `PUTK` garde la valeur. */
export const GET = 6, PUT = 7, PUTK = 8, GETL = 9, PUTL = 10, GETG = 11, PUTG = 12, COPY = 13, ZERO = 14;
/** Calculs. `INC r d post` ajoute à l'endroit pointé ; `INCL r off d` à une variable de la fonction, sans garder la valeur. */
export const BIN = 15, UN = 16, CMP = 17, CV = 18, INC = 19, INCL = 20, INDEX = 21;
/** Suite du programme. `BACK` : saut en arrière, où l'exécution peut s'interrompre. */
export const JMP = 22, JZ = 23, JNZ = 24, BACK = 25, SWITCH = 26, CALL = 27, VIA = 28, RET = 29, RETV = 30, NAT = 31, ONCE = 32, STOP = 33;

export const ADD = 0, SUB = 1, MUL = 2, DIV = 3, MOD = 4, AND = 5, OR = 6, XOR = 7, SHL = 8, SHR = 9;
export const ARI: Record<string, number> = { '+': ADD, '-': SUB, '*': MUL, '/': DIV, '%': MOD, '&': AND, '|': OR, '^': XOR, '<<': SHL, '>>': SHR };
export const NEG = 0, INV = 1, NOT = 2;
export const EQ = 0, NE = 1, LT = 2, GT = 3, LE = 4, GE = 5;
export const REL: Record<string, number> = { '==': EQ, '!=': NE, '<': LT, '>': GT, '<=': LE, '>=': GE };

export class DivZero extends Error {}

/** Ramène un résultat dans les limites de son type. */
export function wrap(r: number, v: Val): Val {
  switch (r) {
    case B1: return v == 0 ? 0 : 1;
    case I8: return ((v as number) << 24) >> 24;
    case U8: return (v as number) & 255;
    case I16: return ((v as number) << 16) >> 16;
    case U16: return (v as number) & 65535;
    case I32: return (v as number) | 0;
    case U32: return (v as number) >>> 0;
    case I64: return BigInt.asIntN(64, v as bigint);
    case U64: return BigInt.asUintN(64, v as bigint);
    case F32: return Math.fround(v as number);
    default: return v;
  }
}
export function bin(f: number, r: number, x: Val, y: Val): Val {
  if (isWide(r)) {
    const a = x as bigint, b = y as bigint;
    switch (f) {
      case ADD: return wrap(r, a + b);
      case SUB: return wrap(r, a - b);
      case MUL: return wrap(r, a * b);
      case DIV: if (!b) throw new DivZero(); return wrap(r, a / b);
      case MOD: if (!b) throw new DivZero(); return wrap(r, a % b);
      case AND: return a & b;
      case OR: return a | b;
      case XOR: return a ^ b;
      // Le décalage est un nombre ordinaire.
      case SHL: return Number(y) > 63 ? 0n : wrap(r, a << BigInt(y));
      default: return a >> BigInt(Number(y) > 63 ? 63 : y);
    }
  }
  const a = x as number, b = y as number;
  if (isFloat(r)) switch (f) {
    case ADD: return r === F32 ? Math.fround(a + b) : a + b;
    case SUB: return r === F32 ? Math.fround(a - b) : a - b;
    case MUL: return r === F32 ? Math.fround(a * b) : a * b;
    default: return r === F32 ? Math.fround(a / b) : a / b;
  }
  switch (f) {
    case ADD: return wrap(r, a + b);
    case SUB: return wrap(r, a - b);
    case MUL: return wrap(r, Math.imul(a, b));
    case DIV: if (!b) throw new DivZero(); return wrap(r, Math.trunc(a / b));
    case MOD: if (!b) throw new DivZero(); return wrap(r, a % b);
    case AND: return wrap(r, a & b);
    case OR: return wrap(r, a | b);
    case XOR: return wrap(r, a ^ b);
    case SHL: return b > 31 ? 0 : wrap(r, a << b);
    default: return r === U32 ? (b > 31 ? 0 : a >>> b) : a >> (b > 31 ? 31 : b);
  }
}
export function un(f: number, r: number, v: Val): Val {
  if (f === NOT) return v == 0 ? 1 : 0;
  return wrap(r, f === NEG ? -v : isWide(r) ? ~(v as bigint) : ~(v as number));
}
export function cmp(f: number, a: Val, b: Val): number {
  switch (f) {
    case EQ: return a === b ? 1 : 0;
    case NE: return a !== b ? 1 : 0;
    case LT: return a < b ? 1 : 0;
    case GT: return a > b ? 1 : 0;
    case LE: return a <= b ? 1 : 0;
    default: return a >= b ? 1 : 0;
  }
}
export function cv(from: number, to: number, v: Val): Val {
  if (to === B1) return v == 0 ? 0 : 1;
  if (isWide(from)) {
    if (isWide(to)) return wrap(to, v);
    return isFloat(to) ? wrap(to, Number(v)) : wrap(to, Number(BigInt.asIntN(32, v as bigint)));
  }
  if (isFloat(from) && !isFloat(to)) { v = Math.trunc(v as number); if (!Number.isFinite(v)) v = 0; }
  return isWide(to) ? wrap(to, BigInt(v)) : to === F64 ? v : wrap(to, v);
}
