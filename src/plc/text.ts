import type { Code, St } from './compile';
import { and, kindOf, not, or, typeOfEx, type Ari, type Cmp, type Ex, type Kind } from './expr';
import { evaluate, even } from './machine';

/** Langage textuel : ce qui change entre le SCL des automates Siemens et le C++ des cartes Arduino. */
export interface Lang {
  /** Lecture d'une variable. */
  v(a: string): string;
  /** Écriture d'un nombre. */
  lit(v: number, t: Kind): string;
  not: string; and: string; or: string;
  cmp: Record<Cmp, string>;
  ari: Record<Ari, string>;
  /** Entier de 16 bits élargi à 32, pour calculer sans déborder. */
  wide(s: string): string;
  real(s: string, from: 'int' | 'dint' | 'time'): string;
  /** Résultat ramené dans un entier de 16 bits, ou dans une valeur de 0 à 255 (`byte`). */
  narrow(s: string, from: 'int' | 'dint' | 'real' | 'time', byte: boolean): string;
  /** Durée tirée d'un entier, en millisecondes. */
  time(s: string): string;
}

const typ = (x: Ex) => typeOfEx(x, true);
/** Fait d'avance les calculs entre nombres écrits : le compilateur les ferait sur 16 bits. */
function solve(x: Ex): Ex {
  if (x.k === 'not') return not(solve(x.x));
  if (x.k === 'and' || x.k === 'or') return (x.k === 'and' ? and : or)(...x.l.map(solve));
  if (x.k !== 'ari' && x.k !== 'cmp') return x;
  const y = { ...x, a: solve(x.a), b: solve(x.b) };
  return y.a.k === 'num' && y.b.k === 'num' ? { k: 'num', v: evaluate(y, () => 0), t: x.k === 'cmp' ? 'bool' : typ(x) } : y;
}
const word = (v: number) => Math.max(-32768, Math.min(32767, even(v)));

/** Écrit des expressions traduites, avec les conversions que le langage demande. */
export function writer(L: Lang) {
  const par = (s: string, own: number, level: number) => (own < level ? `(${s})` : s);
  /** Niveaux : 1 OU, 2 ET, 3 comparaison, 4 somme, 5 produit, 6 signe devant. */
  const ex = (x: Ex, level = 0): string => {
    switch (x.k) {
      case 'num': return x.v < 0 && level > 3 ? `(${L.lit(x.v, x.t)})` : L.lit(x.v, x.t);
      case 'var': return L.v(x.a);
      case 'not': return par(`${L.not}${ex(x.x, 6)}`, 6, level);
      case 'and': return par(x.l.map((y) => ex(y, y.k === 'cmp' ? 4 : 3)).join(` ${L.and} `), 2, level);
      // « a OU b ET c » : les parenthèses ne changent rien au calcul, mais évitent un doute.
      case 'or': return par(x.l.map((y) => ex(y, y.k === 'cmp' || y.k === 'and' ? 4 : 2)).join(` ${L.or} `), 1, level);
      case 'cmp': { const w = typ(x.a) === 'real' || typ(x.b) === 'real' ? real : ex; return par(`${w(x.a, 4)} ${L.cmp[x.f]} ${w(x.b, 4)}`, 3, level); }
      case 'ari': { const own = x.f === '+' || x.f === '-' ? 4 : 5, w = typ(x) === 'real' ? real : wide; return par(`${w(x.a, own)} ${L.ari[x.f]} ${w(x.b, own + 1)}`, own, level); }
      default: throw new Error('Expression non traduite');
    }
  };
  const wide = (x: Ex, level: number): string => (x.k === 'var' ? L.wide(ex(x)) : ex(x, level));
  const real = (x: Ex, level: number): string => {
    if (x.k === 'num') return ex({ k: 'num', v: x.v, t: 'real' }, level);
    const t = typ(x);
    return t === 'real' ? ex(x, level) : L.real(ex(x), t === 'time' ? 'time' : x.k === 'ari' ? 'dint' : 'int');
  };
  /** Valeur à ranger dans un entier de 16 bits. */
  const int = (x: Ex, byte = false): string => {
    if (x.k === 'num') return L.lit(byte ? Math.max(0, Math.min(255, word(x.v))) : word(x.v), 'int');
    const t = typ(x);
    if (x.k === 'var' && t === 'int') return byte ? L.narrow(ex(x), 'int', true) : ex(x);
    return L.narrow(ex(x), t === 'real' ? 'real' : t === 'time' ? 'time' : 'dint', byte);
  };
  return {
    ex: (x: Ex) => ex(solve(x)), int: (x: Ex) => int(solve(x)),
    /** Condition toujours vraie ou toujours fausse ; `undefined` si elle dépend du programme. */
    fixed: (x: Ex) => { const y = solve(x); return y.k === 'num' ? !!y.v : undefined; },
    /** Valeur à ranger dans la variable `to`. */
    value(to: string, e: Ex): string { const x = solve(e), k = to.startsWith('#') ? 'bool' : kindOf(to); return k === 'bool' ? ex(x) : k === 'real' ? real(x, 0) : int(x, to.endsWith(':n')); },
    /** Durée d'une temporisation. */
    time: (e: Ex) => { const x = solve(e); return typ(x) === 'time' ? ex(x) : L.time(int(x)); },
  };
}

/** Coupe un texte long aux espaces, chaque suite étant décalée. */
export function fold(s: string, pad: string, max = 110): string[] {
  const out: string[] = [];
  let line = '';
  // Une parenthèse reste avec ce qui la suit ; on coupe devant un opérateur.
  for (const w of s.split(/ (?=(?:AND|OR|&&|\|\|) )/)) {
    if (line && line.length + w.length + 1 > max) { out.push(line); line = `${pad}${w}`; } else line = line ? `${line} ${w}` : w;
  }
  return line ? [...out, line] : out;
}
/** Toutes les instructions, celles des « si » comprises. */
export function* all(l: St[]): Generator<St> { for (const s of l) { yield s; if (s.k === 'if') yield* all(s.y); } }
export const bodies = (c: Code) => c.blocks.flatMap((b) => [...all(b.body)]);
/** Date du jour, à la française. */
export const today = (d = new Date()) => [d.getDate(), d.getMonth() + 1, d.getFullYear()].map((n) => String(n).padStart(2, '0')).join('/');
/** Noms distincts, sans tenir compte des majuscules. */
export function uniq() {
  const taken = new Set<string>();
  return (n: string) => { let r = n; for (let i = 2; taken.has(r.toUpperCase()); i++) r = `${n}_${i}`; taken.add(r.toUpperCase()); return r; };
}
