import type { Code, Local, St } from './compile';
import { kindOf, typeOfEx, type Ex, type Kind } from './expr';

/** Temporisation ou compteur : entrée au cycle précédent, sortie, durée écoulée ou valeur. */
interface Inst { on: boolean; q: boolean; n: number; t0: number; run: boolean }
/** Octets système et de cadence, à activer dans les propriétés de l'automate : MB0 (cadences) et MB1 (premier cycle, toujours 1). */
export const CLOCK: Record<string, number> = { 'M0.0': 100, 'M0.1': 200, 'M0.2': 400, 'M0.3': 500, 'M0.4': 800, 'M0.5': 1000, 'M0.6': 1600, 'M0.7': 2000 };
export const FIRST = 'M1.0', ALWAYS = 'M1.2', NEVER = 'M1.3';
export const isSystem = (a: string) => a in CLOCK || a === FIRST || a === ALWAYS || a === NEVER;

/** Arrondi au plus proche, au pair en cas d'égalité : comme REAL_TO_INT et lrintf. */
export const even = (v: number) => { const r = Math.round(v); return Math.abs(v % 1) === 0.5 && r % 2 ? r - 1 : r; };
const word = (v: number) => (Number.isNaN(v) ? 0 : Math.max(-32768, Math.min(32767, even(v))));

/** Valeur d'une expression traduite, `get` donnant celle des variables. */
export function evaluate(x: Ex, get: (a: string) => number): number {
  const ev = (y: Ex) => evaluate(y, get);
  switch (x.k) {
    case 'num': return x.t === 'real' ? Math.fround(x.v) : x.v;
    case 'var': return get(x.a);
    case 'not': return ev(x.x) ? 0 : 1;
    case 'and': return x.l.every(ev) ? 1 : 0;
    case 'or': return x.l.some(ev) ? 1 : 0;
    case 'cmp': {
      const real = typeOfEx(x.a, true) === 'real' || typeOfEx(x.b, true) === 'real', f = (v: number) => (real ? Math.fround(v) : v), a = f(ev(x.a)), b = f(ev(x.b));
      return Number({ '=': a === b, '<>': a !== b, '<': a < b, '>': a > b, '<=': a <= b, '>=': a >= b }[x.f]);
    }
    case 'ari': {
      // Un grand entier perd des chiffres en devenant un réel de 32 bits : l'automate et la carte arrondissent avant de calculer.
      const real = typeOfEx(x, true) === 'real', f = (v: number) => (real ? Math.fround(v) : v), a = f(ev(x.a)), b = f(ev(x.b));
      if (real) return Math.fround({ '+': a + b, '-': a - b, '*': a * b, '/': a / b, mod: 0 }[x.f]);
      return { '+': (a + b) | 0, '-': (a - b) | 0, '*': Math.imul(a, b), '/': b ? Math.trunc(a / b) : 0, mod: b ? a % b : 0 }[x.f];
    }
    default: throw new Error('Expression non traduite');
  }
}
/** Exécute un programme traduit, cycle après cycle. */
export class Machine {
  private mem = new Map<string, number>();
  private inst = new Map<string, Inst>();
  private kinds = new Map<string, Local['t']>();
  private now = 0;
  private start = 0;
  private first = true;
  constructor(readonly code: Code) { this.reset(); }

  /** Mise sous tension : mémoires à zéro, étapes initiales actives. */
  reset() {
    this.mem.clear(); this.inst.clear(); this.first = true;
    for (const l of this.code.locals) { this.kinds.set(l.n, l.t); if (l.init) this.mem.set(l.t === 'int' ? `${l.n}.CV` : l.n, l.init); }
  }
  private of(n: string) { let i = this.inst.get(n); if (!i) { i = { on: false, q: false, n: 0, t0: 0, run: false }; this.inst.set(n, i); } return i; }

  get(a: string): number {
    if (a in CLOCK) return Math.floor((2 * (this.now - this.start)) / CLOCK[a]) % 2 ? 0 : 1;
    if (a === FIRST) return this.first ? 1 : 0;
    if (a === ALWAYS) return 1;
    if (a === NEVER) return 0;
    const m = /^([TCX]\d+|#[dx]\d+)(\.\w+)?$/.exec(a);
    if (m) {
      const [, b, part] = m;
      if (part === '.T') return this.of(`#x${b.slice(1)}`).n;
      const k = this.kinds.get(b);
      if (k && k !== 'int' && k !== 'bool') { const i = this.of(b); return part ? i.n : i.q ? 1 : 0; }
    }
    return this.mem.get(a) ?? 0;
  }
  set(a: string, v: number) { this.mem.set(a, v); }

  /** Un cycle, à l'instant `now` (ms). */
  scan(now: number) {
    if (this.first) this.start = now;
    this.now = now;
    for (const b of this.code.blocks) this.run(b.body);
    this.first = false;
  }
  private run(body: St[]) {
    for (const s of body) switch (s.k) {
      case 'let': this.store(s.to, this.ev(s.x)); break;
      case 'if': if (this.ev(s.c)) this.run(s.y); break;
      case 'tim': this.time(this.of(s.t), s.op, !!this.ev(s.x), Math.max(0, this.ev(s.pt))); break;
      case 'cnt': this.count(this.of(s.c), s.op === 'ctu', !!this.ev(s.x), !!this.ev(s.r), this.ev(s.pv)); break;
    }
  }
  private store(a: string, v: number) {
    const k: Kind = a.startsWith('#') ? 'bool' : kindOf(a);
    this.mem.set(a, k === 'bool' ? (v ? 1 : 0) : k === 'real' ? Math.fround(v) : /^(D|A|GPIO)\d+:n$/.test(a) ? Math.max(0, Math.min(255, word(v))) : word(v));
  }
  private time(i: Inst, op: 'ton' | 'tof' | 'tp', x: boolean, pt: number) {
    const t = this.now;
    if (op === 'ton') {
      if (!x) { i.run = false; i.n = 0; } else if (!i.run) { i.run = true; i.t0 = t; i.n = 0; } else i.n = Math.min(t - i.t0, pt);
      i.q = x && i.n >= pt;
    } else if (op === 'tof') {
      if (x) { i.q = true; i.run = false; i.n = 0; } else if (i.q) {
        if (!i.run) { i.run = true; i.t0 = t; }
        i.n = Math.min(t - i.t0, pt);
        if (i.n >= pt) { i.q = false; i.run = false; }
      }
    } else {
      if (x && !i.on && !i.run) { i.run = true; i.t0 = t; }
      if (i.run) { i.n = Math.min(t - i.t0, pt); if (i.n >= pt) i.run = false; } else if (!x) i.n = 0;
      i.q = i.run;
    }
    i.on = x;
  }
  private count(i: Inst, up: boolean, x: boolean, r: boolean, pv: number) {
    if (r) i.n = up ? 0 : word(pv); else if (x && !i.on) i.n = up ? Math.min(32767, i.n + 1) : Math.max(-32768, i.n - 1);
    i.on = x;
    i.q = up ? i.n >= pv : i.n <= 0;
  }

  private read = (a: string) => this.get(a);
  private ev(x: Ex) { return evaluate(x, this.read); }
}
