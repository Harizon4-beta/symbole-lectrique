import type { Tok } from './lex';
import { ADD, BACK, BIN, CALL, CMP, COPY, CST, CV, DUP, GET, GETG, GETL, INC, INCL, INDEX, JMP, JNZ, JZ, LIT, LOC, NAT, NOT, ONCE, POP, PUT, PUTG, PUTK, PUTL, RET, RETV, STOP, SWITCH, UN, VIA, ZERO, DIV, LT, MOD, MUL, bin, cmp, cv, un, type Val } from './ops';
import { B1, F32, F64, isFloat, isWide, U16, U32, type Fn, type FnT } from './types';

/**
 * Expression prête à être traduite : les types sont résolus, les conversions explicites. `r` : façon de ranger la valeur.
 * `rmw` : relit une case, calcule, et la réécrit ; `old` y désigne l'ancienne valeur. `rep` : construit chaque case d'un tableau d'objets.
 */
export type X = (
  | { o: 'num'; v: Val } | { o: 'loc'; off: number } | { o: 'fn'; f: Fn } | { o: 'old' }
  | { o: 'ld'; r: number; a: X } | { o: 'st'; r: number; a: X; v: X } | { o: 'cp'; a: X; b: X; n: number } | { o: 'zero'; a: X; n: X }
  | { o: 'un'; f: number; r: number; x: X } | { o: 'bin'; f: number; r: number; a: X; b: X } | { o: 'cmp'; f: number; a: X; b: X } | { o: 'cv'; from: number; to: number; x: X }
  | { o: 'inc'; r: number; a: X; d: Val; post: boolean } | { o: 'rmw'; r: number; a: X; x: X } | { o: 'idx'; a: X; i: X; n: number; size: number; name: string }
  | { o: 'if'; c: X; a: X; b: X } | { o: 'and' | 'or'; a: X; b: X } | { o: 'seq'; l: X[] }
  | { o: 'call'; f: Fn; l: X[] } | { o: 'via'; x: X; l: X[]; t: FnT } | { o: 'rep'; a: X; n: X; size: number; f: X; i: number }
) & { p?: Tok };

export const num = (v: Val): X => ({ o: 'num', v });
/** Adresse décalée de `d` octets. */
export function shift(a: X, d: number, r = U16): X {
  if (!d) return a;
  if (a.o === 'num') return num((a.v as number) + d);
  if (a.o === 'loc') return { o: 'loc', off: a.off + d };
  if (a.o === 'bin' && a.f === ADD && a.b.o === 'num' && a.r === r) return { ...a, b: num((a.b.v as number) + d) };
  return { o: 'bin', f: ADD, r, a, b: num(d) };
}
/** Un nom, une adresse fixe : peut se calculer plusieurs fois sans rien changer. */
export const steady = (x: X): boolean => x.o === 'num' || x.o === 'loc' || (x.o === 'ld' && steady(x.a)) || (x.o === 'bin' && steady(x.a) && steady(x.b));
/** L'expression laisse-t-elle une valeur ? */
export function gives(x: X): boolean {
  switch (x.o) {
    case 'call': return x.f.ret.k !== 'void';
    case 'via': return x.t.ret.k !== 'void';
    case 'zero': case 'rep': return false;
    case 'if': return gives(x.a) && gives(x.b);
    case 'seq': return !!x.l.length && gives(x.l[x.l.length - 1]);
    default: return true;
  }
}

/* Calculs sur des constantes, faits tout de suite. */
export const cvt = (from: number, to: number, x: X): X => (from === to ? x : x.o === 'num' ? num(cv(from, to, x.v)) : to === B1 && (x.o === 'cmp' || x.o === 'and' || x.o === 'or' || (x.o === 'un' && x.f === NOT)) ? x : { o: 'cv', from, to, x, p: x.p });
export const una = (f: number, r: number, x: X): X => (x.o === 'num' ? num(un(f, r, x.v)) : { o: 'un', f, r, x });
export const two = (f: number, r: number, a: X, b: X, p?: Tok): X => (a.o === 'num' && b.o === 'num' && !((f === DIV || f === MOD) && b.v == 0 && !isFloat(r)) ? num(bin(f, r, a.v, b.v)) : { o: 'bin', f, r, a, b, p });
export const rel = (f: number, a: X, b: X): X => (a.o === 'num' && b.o === 'num' ? num(cmp(f, a.v, b.v)) : { o: 'cmp', f, a, b });

export interface Label { at: number; refs: number[] }
/** Fonction traduite : son début, la taille de son cadre, et la place de ses paramètres (`r` < 0 : objet de `n` octets, à recopier). */
export interface Entry { name: string; pc: number; frame: number; args: { off: number; r: number; n: number }[]; line: number; lib: boolean }

export class Gen {
  readonly code: number[] = [];
  readonly lines: number[] = [];
  readonly consts: unknown[] = [];
  line = 0;
  /** Donne à une fonction son numéro, et demande sa traduction. */
  use: (f: Fn) => number = () => 0;
  /** Rang d'une fonction interne, ou -1. */
  native: (f: Fn) => number = () => -1;

  put(...n: number[]) { for (const x of n) { this.code.push(x); this.lines.push(this.line); } }
  cst(v: unknown) { let i = typeof v === 'object' ? -1 : this.consts.findIndex((x) => Object.is(x, v)); if (i < 0) i = this.consts.push(v) - 1; this.put(CST, i); }
  lit(v: Val) { if (typeof v === 'number' && Number.isInteger(v) && Math.abs(v) < 2 ** 31 && !Object.is(v, -0)) this.put(LIT, v); else this.cst(v); }
  label(): Label { return { at: -1, refs: [] }; }
  here(l: Label) { l.at = this.code.length; for (const r of l.refs) this.code[r] = l.at; }
  to(op: number, l: Label) { if (l.at < 0) l.refs.push(this.code.length + 1); this.put(op === JMP && l.at >= 0 ? BACK : op, l.at); }

  /** Saute à `l` si `x` vaut `on`. */
  branch(x: X, on: boolean, l: Label) {
    if (x.o === 'num') { if ((x.v != 0) === on) this.to(JMP, l); return; }
    if (x.o === 'un' && x.f === NOT) { this.branch(x.x, !on, l); return; }
    if (x.o === 'cv' && x.to === B1 && !isFloat(x.from)) { this.branch(x.x, on, l); return; }
    if (x.o === 'and' || x.o === 'or') {
      if ((x.o === 'or') === on) { this.branch(x.a, on, l); this.branch(x.b, on, l); return; }
      const skip = this.label();
      this.branch(x.a, !on, skip); this.branch(x.b, on, l); this.here(skip);
      return;
    }
    this.emit(x);
    if (l.at >= 0) { const s = this.label(); this.to(on ? JZ : JNZ, s); this.to(JMP, l); this.here(s); } else this.to(on ? JNZ : JZ, l);
  }

  /** Traduit une expression. `want` : sa valeur sert-elle ? */
  emit(x: X, want = true) {
    const up = this.line;
    if (x.p && !x.p.f) this.line = x.p.line;
    this.node(x, want);
    this.line = up;
  }
  private node(x: X, want: boolean) {
    switch (x.o) {
      case 'num': if (want) this.lit(x.v); return;
      case 'loc': if (want) this.put(LOC, x.off); return;
      case 'fn': if (want) this.put(LIT, this.use(x.f) + 1); return;
      case 'old': return; // déjà sur la pile
      case 'ld':
        if (x.a.o === 'loc') this.put(GETL, x.r, x.a.off); else if (x.a.o === 'num') this.put(GETG, x.r, x.a.v as number); else { this.emit(x.a); this.put(GET, x.r); }
        break;
      case 'st':
        if (x.a.o === 'loc' || x.a.o === 'num') { this.emit(x.v); if (want) this.put(DUP); if (x.a.o === 'loc') this.put(PUTL, x.r, x.a.off); else this.put(PUTG, x.r, x.a.v as number); return; }
        this.emit(x.a); this.emit(x.v); this.put(want ? PUTK : PUT, x.r);
        return;
      case 'cp': this.emit(x.a); this.emit(x.b); this.put(COPY, x.n); break;
      case 'zero': this.emit(x.a); this.emit(x.n); this.put(ZERO); return;
      case 'un': if (!want) { this.emit(x.x, false); return; } this.emit(x.x); this.put(UN, x.f, x.r); return;
      case 'bin': this.emit(x.a); this.emit(x.b); this.put(BIN, x.f, x.r); break;
      case 'cmp': this.emit(x.a); this.emit(x.b); this.put(CMP, x.f); break;
      case 'cv': if (!want) { this.emit(x.x, false); return; } this.emit(x.x); this.put(CV, x.from, x.to); return;
      case 'inc':
        if (!want && x.a.o === 'loc' && typeof x.d === 'number' && !isWide(x.r)) { this.put(INCL, x.r, x.a.off, x.d); return; }
        this.emit(x.a); this.lit(x.d); this.put(INC, x.r, x.post ? 1 : 0);
        break;
      case 'rmw': this.emit(x.a); this.put(DUP, GET, x.r); this.emit(x.x); this.put(want ? PUTK : PUT, x.r); return;
      case 'idx': this.emit(x.a); this.emit(x.i); this.put(INDEX, x.n, x.size, this.name(x.name)); break;
      case 'and': case 'or': {
        const no = this.label(), end = this.label(), or = x.o === 'or';
        if (!want) { this.branch(x.a, or, end); this.emit(x.b, false); this.here(end); return; }
        this.branch(x, false, no);
        this.put(LIT, 1); this.to(JMP, end); this.here(no); this.put(LIT, 0); this.here(end);
        return;
      }
      case 'if': {
        const no = this.label(), end = this.label(), w = want && gives(x);
        this.branch(x.c, false, no);
        this.emit(x.a, w); this.to(JMP, end); this.here(no); this.emit(x.b, w); this.here(end);
        return;
      }
      case 'seq': x.l.forEach((y, i) => this.emit(y, want && i === x.l.length - 1)); return;
      case 'call': {
        for (const y of x.l) this.emit(y);
        this.go(x.f, x.l.length, gives(x));
        if (!gives(x)) return;
        break;
      }
      case 'via': for (const y of x.l) this.emit(y); this.emit(x.x); this.put(VIA, x.l.length); if (!gives(x)) return; break;
      case 'rep': {
        // for (i = 0; i < n; i++) f(a + i * taille)
        const i = { o: 'loc', off: x.i } as X, top = this.label(), end = this.label(), r = U32;
        this.emit({ o: 'st', r, a: i, v: num(0) }, false);
        this.here(top);
        this.branch({ o: 'cmp', f: LT, a: { o: 'ld', r, a: i }, b: x.n }, false, end);
        this.emit({ o: 'bin', f: ADD, r, a: x.a, b: { o: 'bin', f: MUL, r, a: { o: 'ld', r, a: i }, b: num(x.size) } });
        if (x.f.o === 'call') { for (const y of x.f.l) this.emit(y); this.go(x.f.f, x.f.l.length + 1, false); }
        this.put(INCL, r, x.i, 1);
        this.to(JMP, top);
        this.here(end);
        return;
      }
    }
    if (!want) this.put(POP);
  }
  /** Appelle une fonction, dont les `n` valeurs sont sur la pile. */
  private go(f: Fn, n: number, value: boolean) { const k = this.native(f); if (k < 0) { this.put(CALL, this.use(f)); return; } this.put(NAT, k, n, value ? 1 : 0); if (value && f.ret.k === 'num' && f.ret.r === F32) this.put(CV, F64, F32); }
  /** Rang d'un texte, pour un message à l'exécution. */
  name(s: string) { const i = this.consts.indexOf(s); return i < 0 ? this.consts.push(s) - 1 : i; }
  ret(value: boolean) { this.put(value ? RETV : RET); }
  switch(m: Map<Val, Label>, other: Label): () => void {
    const t = new Map<number, number>(), k = this.consts.push({ t, other: 0 }) - 1;
    this.put(SWITCH, k);
    return () => { for (const [v, l] of m) t.set(Number(v), l.at); (this.consts[k] as { other: number }).other = other.at; };
  }
  once(a: number, l: Label) { l.refs.push(this.code.length + 2); this.put(ONCE, a, -1); }
  stop() { this.put(STOP); }
}
