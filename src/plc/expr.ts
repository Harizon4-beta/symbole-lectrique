/** Variables, nombres et expressions des programmes : lecture de l'écriture usuelle du GRAFCET, contrôle des types et remise en forme. */

export type Kind = 'bool' | 'int' | 'real' | 'time';
export type Cmp = '=' | '<>' | '<' | '>' | '<=' | '>=';
export type Ari = '+' | '-' | '*' | '/' | 'mod';
export type Ex =
  | { k: 'num'; v: number; t: Kind }
  | { k: 'var'; a: string }
  | { k: 'not'; x: Ex }
  | { k: 'and' | 'or'; l: Ex[] }
  | { k: 'cmp'; f: Cmp; a: Ex; b: Ex }
  | { k: 'ari'; f: Ari; a: Ex; b: Ex }
  /** Front montant ou descendant. */
  | { k: 'edge'; up: boolean; x: Ex }
  /** `t1/x/t2` : vrai `on` ms après la montée de `x`, et jusqu'à `off` ms après sa descente. */
  | { k: 'late'; x: Ex; on: number; off: number };

export const YES: Ex = { k: 'num', v: 1, t: 'bool' }, NO: Ex = { k: 'num', v: 0, t: 'bool' };
export const num = (v: number, t: Kind = 'int'): Ex => ({ k: 'num', v, t });
export const ref = (a: string): Ex => ({ k: 'var', a });
export const not = (x: Ex): Ex => (x.k === 'not' ? x.x : x.k === 'num' ? (x.v ? NO : YES) : { k: 'not', x });
const isNum = (x: Ex, v: number) => x.k === 'num' && x.t === 'bool' && x.v === v;
const join = (k: 'and' | 'or', l: Ex[]): Ex => {
  const zero = k === 'and' ? 0 : 1, flat = l.flatMap((x) => (x.k === k ? x.l : [x])).filter((x) => !isNum(x, 1 - zero));
  if (flat.some((x) => isNum(x, zero))) return zero ? YES : NO;
  return flat.length > 1 ? { k, l: flat } : flat[0] ?? (zero ? NO : YES);
};
export const and = (...l: Ex[]) => join('and', l);
export const or = (...l: Ex[]) => join('or', l);

/* ── Adresses ── */
const BIT = /^([IQM])(\d+)\.([0-7])$/, WORD = /^([IQM])W(\d+)$/, REAL = /^MD(\d+)$/, INST = /^([TCX])(\d+)(?:\.(Q|ET|CV|T))?$/, PIN = /^(D\d+|A\d+|GPIO\d+|SDA|SCL)$/;
/**
 * Écriture normale d'une adresse : I0.0, Q0.1, M10.0, IW64, MW100, MD200, T1, C1, X2, D13, A0, GPIO4. Les écritures %I0.0, E0.0 et A0.0 sont reconnues.
 * `undefined` : ce n'est pas une adresse.
 */
export function address(s: string): string | undefined {
  const t = s.trim().replace(/^%/, '').toUpperCase();
  const m = /^([IEQAM])(\d+)\.([0-7])$/.exec(t) ?? /^([IEQAM])(W|D)(\d+)$/.exec(t);
  if (m) {
    const l = { E: 'I', A: 'Q' }[m[1]] ?? m[1];
    if (/\d/.test(m[2])) return Number(m[2]) < 1024 || l === 'M' ? `${l}${Number(m[2])}.${m[3]}` : undefined;
    return m[2] === 'D' && l !== 'M' ? undefined : `${l}${m[2]}${Number(m[3])}`;
  }
  const i = INST.exec(t);
  if (i) {
    const [, l, n, q] = i, a = `${l}${Number(n)}`;
    if (!q || (q === 'Q' && l !== 'X')) return a;
    return { T: 'ET', C: 'CV', X: 'T' }[l] === q ? `${a}.${q}` : undefined;
  }
  return PIN.test(t) ? t.replace(/\d+$/, (d) => String(Number(d))) : undefined;
}
/** Nature d'une adresse. `num` : elle est lue là où un nombre est attendu (entrée analogique, valeur d'un compteur). */
export function kindOf(a: string, num = false): Kind {
  if (/\.(ET|T)$/.test(a)) return 'time';
  if (/\.CV$|:n$/.test(a) || WORD.test(a)) return 'int';
  if (REAL.test(a)) return 'real';
  return num && (/^C\d+$/.test(a) || PIN.test(a)) ? 'int' : 'bool';
}
/** Une broche lue ou écrite comme un nombre s'écrit `A0:n` dans un programme traduit, un compteur `C1.CV`. */
export const numeric = (x: Ex): Ex => mapVars(x, (a) => (PIN.test(a) ? `${a}:n` : /^C\d+$/.test(a) ? `${a}.CV` : a));
export const isPin = (a: string) => PIN.test(a);
export const isBit = (a: string) => BIT.test(a);
export const isWord = (a: string) => WORD.test(a) || REAL.test(a);
/** Zone d'une adresse : I, Q, M, T, C, X ou broche. */
export const zoneOf = (a: string): 'I' | 'Q' | 'M' | 'T' | 'C' | 'X' | 'pin' | undefined => {
  const m = BIT.exec(a) ?? WORD.exec(a);
  if (m) return m[1] as 'I';
  if (REAL.test(a)) return 'M';
  const i = INST.exec(a);
  return i ? (i[1] as 'T') : PIN.test(a) ? 'pin' : undefined;
};

/* ── Nombres et durées ── */
const UNIT: Record<string, number> = { ms: 1, s: 1000, sec: 1000, mn: 60000, min: 60000, m: 60000, h: 3600000, d: 86400000, j: 86400000 };
const DUR = String.raw`(?:\d+(?:[.,]\d+)?\s*(?:ms|min|mn|sec|s|m|h|d|j)(?![\p{L}_])\s*)+`;
const TIME = new RegExp(`^(?:T#)?(${DUR})$`, 'iu');
/** Durée en ms : « 3s », « 1,5 s », « 1min30s », « T#500ms ». */
export function duration(s: string): number | undefined {
  const m = TIME.exec(s.trim());
  if (!m) return undefined;
  let t = 0;
  for (const [, n, u] of m[1].matchAll(/(\d+(?:[.,]\d+)?)\s*(ms|min|mn|sec|s|m|h|d|j)/gi)) t += Number(n.replace(',', '.')) * UNIT[u.toLowerCase()];
  return Math.round(t);
}
const fr = (n: number) => String(Number(n.toFixed(6))).replace('.', ',');
/** Écriture d'une durée : 3000 → « 3s », 90000 → « 1min30s », 1500 → « 1,5s ». */
export function durText(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms % 1000) return ms < 60000 ? `${fr(ms / 1000)}s` : `${durText(ms - (ms % 1000))}${ms % 1000}ms`;
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = (ms % 60000) / 1000;
  return `${h ? `${h}h` : ''}${m ? `${m}min` : ''}${s ? `${s}s` : ''}`;
}

/* ── Lecture ── */
export interface Names {
  /** Adresse désignée par un nom. */
  find(name: string): string | undefined;
  /** Nom d'une adresse, s'il en a un. */
  name(a: string): string | undefined;
}
export const NO_NAMES: Names = { find: () => undefined, name: () => undefined };
export interface Parsed { x?: Ex; err?: string }
type Tok = { t: 'op'; s: string } | { t: 'num'; v: number; k: Kind } | { t: 'var'; a: string } | { t: 'bad'; s: string };

/** `null` : rien à retenir ; `undefined` : la règle ne convient pas, la suivante essaie. */
const RULES: [RegExp, (m: RegExpExecArray, n: Names) => Tok | Tok[] | null | undefined][] = [
  [/^\s+/, () => null],
  // Ancienne écriture des temporisations : t/X2/3s.
  [new RegExp(`^t\\s*/\\s*X?(\\d+)\\s*/\\s*(${DUR})`, 'iu'), (m) => [{ t: 'num', v: duration(m[2])!, k: 'time' }, { t: 'op', s: '/' }, { t: 'var', a: `X${Number(m[1])}` }]],
  [new RegExp(`^(?:T#)?${DUR}`, 'iu'), (m) => ({ t: 'num', v: duration(m[0])!, k: 'time' })],
  [/^%?[IEQAM]\d+\.[0-7](?!\d)/i, (m) => { const a = address(m[0]); return a ? { t: 'var', a } : { t: 'bad', s: m[0] }; }],
  [/^(?:T\d+\.ET|T\d+\.Q|C\d+\.CV|C\d+\.Q|X\d+\.T)(?![\p{L}\d_])/iu, (m) => ({ t: 'var', a: address(m[0])! })],
  // Tempo.ET : durée écoulée d'une temporisation qui porte un nom.
  [/^[\p{L}_][\p{L}\d_]*\.(?:ET|CV|T|Q)(?![\p{L}\d_])/iu, (m, n) => { const [b, q] = m[0].split('.'), a = n.find(b), i = a && address(`${a}.${q}`); return i ? { t: 'var', a: i } : undefined; }],
  [/^\d+[.,]\d+/, (m) => ({ t: 'num', v: Number(m[0].replace(',', '.')), k: 'real' })],
  [/^\d+(?![\p{L}_])/u, (m) => ({ t: 'num', v: Number(m[0]), k: 'int' })],
  [/^%?[\p{L}_][\p{L}\d_]*/u, (m, n) => {
    const w = m[0].toUpperCase(), op = { ET: '.', AND: '.', OU: '+', OR: '+', NON: '!', NOT: '!', MOD: 'mod', FM: '↑', FD: '↓' }[w];
    if (op) return { t: 'op', s: op };
    if (w === 'VRAI' || w === 'TRUE') return { t: 'num', v: 1, k: 'bool' };
    if (w === 'FAUX' || w === 'FALSE') return { t: 'num', v: 0, k: 'bool' };
    const a = n.find(m[0]) ?? address(m[0]);
    return a ? { t: 'var', a } : { t: 'bad', s: m[0] };
  }],
  [/^(>=|<=|<>|!=|==|&&|\|\||[≥≤≠<>=.·*&|+\-/!¬()[\]↑↓])/, (m) => ({ t: 'op', s: { '≥': '>=', '≤': '<=', '≠': '<>', '!=': '<>', '==': '=', '&&': '.', '·': '.', '&': '.', '||': '+', '|': '+', '¬': '!' }[m[0]] ?? m[0] })],
];
function tokens(s: string, n: Names): Tok[] {
  const out: Tok[] = [];
  next: for (let r = s; r;) {
    for (const [re, f] of RULES) {
      const m = re.exec(r), t = m && f(m, n);
      if (!m || t === undefined) continue;
      if (t) out.push(...(Array.isArray(t) ? t : [t]));
      r = r.slice(m[0].length);
      continue next;
    }
    out.push({ t: 'bad', s: r[0] });
    r = r.slice(1);
  }
  return out;
}

class Fault extends Error {}
const CMPS = ['=', '<>', '<', '>', '<=', '>='];
/** Le nombre attendu change le sens d'une broche ou d'un compteur : `D3`, `C1`. */
const typeOf = (x: Ex, asNum = false): Kind => (x.k === 'num' ? x.t : x.k === 'var' ? kindOf(x.a, asNum)
  : x.k === 'ari' ? [typeOf(x.a, true), typeOf(x.b, true)].reduce((a, b) => (a === 'time' || b === 'time' ? 'time' : a === 'real' || b === 'real' ? 'real' : 'int')) : 'bool');
export const typeOfEx = typeOf;

class Reader {
  i = 0;
  constructor(private t: Tok[]) {}
  private peek(s: string) { const t = this.t[this.i]; return t?.t === 'op' && t.s === s; }
  private take(s: string) { if (this.peek(s)) { this.i++; return true; } return false; }
  private need(s: string, msg: string) { if (!this.take(s)) throw new Fault(msg); }
  private isTime(i = this.i) { const t = this.t[i]; return t?.t === 'num' && t.k === 'time'; }
  end() { return this.i >= this.t.length; }
  bool(x: Ex): Ex {
    if (typeOf(x) === 'bool') return x;
    // « =1 » et « 1 » : toujours vrai.
    if (x.k === 'num' && (x.v === 0 || x.v === 1) && x.t === 'int') return x.v ? YES : NO;
    throw new Fault(x.k === 'var' ? `${x.a} est un nombre : comparez-le, par exemple [${x.a} >= 10]` : x.k === 'num' && x.t === 'time' ? 'Une durée s’écrit avec une étape : 3s/X2' : 'Condition attendue, pas un nombre');
  }
  or(): Ex { const l = [this.and()]; while (this.take('+')) l.push(this.and()); return l.length > 1 ? or(...l.map((x) => this.bool(x))) : l[0]; }
  and(): Ex { const l = [this.unary()]; while (this.take('.') || this.take('*')) l.push(this.unary()); return l.length > 1 ? and(...l.map((x) => this.bool(x))) : l[0]; }
  unary(): Ex {
    if (this.take('/') || this.take('!')) return not(this.bool(this.unary()));
    if (this.take('↑')) return { k: 'edge', up: true, x: this.bool(this.unary()) };
    if (this.take('↓')) return { k: 'edge', up: false, x: this.bool(this.unary()) };
    return this.primary();
  }
  primary(): Ex {
    if (this.take('=')) return this.bool(this.value());
    if (this.take('[')) {
      const a = this.sum(), x = this.compare(a, () => this.sum()) ?? a;
      this.need(']', 'Il manque un crochet fermant ]');
      return this.bool(x);
    }
    // t1/x/t2
    if (this.isTime()) {
      const on = (this.t[this.i++] as { v: number }).v;
      const cmp = this.compare(num(on, 'time'), () => this.value());
      if (cmp) return cmp;
      if (!this.take('/')) return num(on, 'time');
      const x = this.bool(this.atom());
      return this.late(x, on);
    }
    if (this.peek('(')) return this.late(this.atom(), 0);
    const a = this.value();
    const c = this.compare(a, () => this.value());
    return c ?? this.late(a, 0);
  }
  /** Retard à la retombée, après une variable. */
  private late(x: Ex, on: number): Ex {
    let off = 0;
    if (this.peek('/') && this.isTime(this.i + 1)) { off = (this.t[this.i + 1] as { v: number }).v; this.i += 2; this.bool(x); }
    return on || off ? { k: 'late', x, on, off } : x;
  }
  private atom(): Ex { if (!this.take('(')) return this.value(); const x = this.or(); this.need(')', 'Il manque une parenthèse fermante )'); return x; }
  private compare(a: Ex, next: () => Ex): Ex | undefined {
    const t = this.t[this.i];
    if (t?.t !== 'op' || !CMPS.includes(t.s)) return undefined;
    this.i++;
    const b = next(), ta = typeOf(a, true), tb = typeOf(b, true);
    for (const [x, k] of [[a, ta], [b, tb]] as const) if (k === 'bool') throw new Fault(x.k === 'var' ? `${x.a} est un bit : il ne se compare pas` : 'Un nombre est attendu de chaque côté');
    if ((ta === 'time') !== (tb === 'time')) throw new Fault('Une durée se compare à une durée : X2.T >= 3s');
    return { k: 'cmp', f: t.s as Cmp, a, b };
  }
  sum(): Ex { let a = this.term(); for (;;) { const f = this.take('+') ? '+' : this.take('-') ? '-' : null; if (!f) return a; a = this.ari(f, a, this.term()); } }
  private term(): Ex { let a = this.factor(); for (;;) { const f = this.take('*') ? '*' : this.take('/') ? '/' : this.take('mod') ? 'mod' : null; if (!f) return a; a = this.ari(f, a, this.factor()); } }
  private factor(): Ex {
    if (this.take('(')) { const x = this.sum(); this.need(')', 'Il manque une parenthèse fermante )'); return x; }
    return this.value();
  }
  private ari(f: Ari, a: Ex, b: Ex): Ex {
    for (const x of [a, b]) if (typeOf(x, true) === 'bool') throw new Fault(x.k === 'var' ? `${x.a} est un bit : il n’entre pas dans un calcul` : 'Un calcul porte sur des nombres');
    if (f === '/' && b.k === 'num' && !b.v) throw new Fault('Division par zéro');
    if (f === 'mod' && [a, b].some((x) => typeOf(x, true) === 'real')) throw new Fault('Le reste (mod) se calcule entre nombres entiers');
    if ([a, b].some((x) => typeOf(x, true) === 'time')) throw new Fault('Une durée n’entre pas dans un calcul');
    return { k: 'ari', f, a, b };
  }
  value(): Ex {
    const neg = this.take('-'), t = this.t[this.i];
    if (!t) throw new Fault('L’expression n’est pas terminée');
    if (t.t === 'bad') throw new Fault(/^[\p{L}_]/u.test(t.s) ? `« ${t.s} » n’est pas une variable du programme` : `Caractère inattendu : ${t.s}`);
    if (t.t === 'op') throw new Fault(this.i ? `Une variable est attendue avant « ${t.s} »` : `L’expression ne peut pas commencer par « ${t.s} »`);
    this.i++;
    if (t.t === 'num') return num(neg ? -t.v : t.v, t.k);
    if (neg) throw new Fault('Le signe − se place devant un nombre');
    return ref(t.a);
  }
  rest() {
    const t = this.t[this.i];
    if (t?.t === 'bad') return /^[\p{L}_]/u.test(t.s) ? `« ${t.s} » n’est pas une variable du programme` : `Caractère inattendu : ${t.s}`;
    if (t?.t === 'op') return t.s === ')' ? 'Parenthèse fermante en trop' : t.s === ']' ? 'Crochet fermant en trop' : t.s === '-' ? 'Mettez le calcul entre crochets : [C1 - 1 >= 3]' : `« ${t.s} » inattendu`;
    return 'Il manque un signe entre deux variables : . pour ET, + pour OU';
  }
}
const read = (s: string, n: Names, f: (r: Reader) => Ex): Parsed => {
  const r = new Reader(tokens(s, n));
  try {
    const x = f(r);
    return r.end() ? { x } : { err: r.rest() };
  } catch (e) { if (e instanceof Fault) return { err: e.message }; throw e; }
};
/** Condition : réceptivité, condition d'action. Vide : `undefined` sans erreur. */
export const parseCond = (s: string, n: Names = NO_NAMES): Parsed => (s.trim() ? read(s, n, (r) => r.bool(r.or())) : {});
/** Nombre, variable numérique ou calcul. */
export const parseNum = (s: string, n: Names = NO_NAMES): Parsed => {
  if (!s.trim()) return {};
  const p = read(s, n, (r) => r.sum());
  if (p.x && typeOf(p.x, true) === 'bool') return { err: p.x.k === 'var' ? `${p.x.a} est un bit, un nombre est attendu` : 'Un nombre est attendu' };
  return p;
};

/* ── Écriture ── */
/** Nom d'une variable, ou son adresse. La durée écoulée de T1, nommée Tempo, s'écrit Tempo.ET. */
export function nameOf(a: string, n: Names): string {
  const m = /^([TCX]\d+)(\.\w+)$/.exec(a), base = m && n.name(m[1]);
  return n.name(a) ?? (base ? `${base}${m[2]}` : a);
}
const WRITE = { and: 2, or: 1 };
/** Écriture normale d'une expression, avec les noms des variables ou leurs adresses. */
export function write(x: Ex, n: Names = NO_NAMES, level = 0): string {
  const w = (y: Ex, l: number) => write(y, n, l);
  switch (x.k) {
    case 'num': return x.t === 'bool' && x.v && !level ? '=1' : x.t === 'time' ? durText(x.v) : x.t === 'real' ? (Number.isInteger(x.v) ? `${x.v},0` : fr(x.v)) : String(x.v);
    case 'var': return nameOf(x.a, n);
    case 'not': return `/${w(x.x, 3)}`;
    case 'edge': return `${x.up ? '↑' : '↓'}${w(x.x, 3)}`;
    case 'and': case 'or': { const s = x.l.map((y) => w(y, WRITE[x.k] + 1)).join(x.k === 'and' ? ' . ' : ' + '); return level > WRITE[x.k] ? `(${s})` : s; }
    case 'cmp': return `[${w(x.a, 0)} ${x.f} ${w(x.b, 0)}]`;
    case 'ari': {
      const p = x.f === '+' || x.f === '-' ? 4 : 5, s = `${w(x.a, p)} ${x.f} ${w(x.b, p + 1)}`;
      return level > p ? `(${s})` : s;
    }
    case 'late': return `${x.on ? `${durText(x.on)}/` : ''}${w(x.x, 3)}${x.off ? `/${durText(x.off)}` : ''}`;
  }
}
/** Variables citées, sans doublon. */
export function varsOf(x: Ex, out = new Set<string>()): Set<string> {
  switch (x.k) {
    case 'var': out.add(x.a); break;
    case 'not': case 'edge': case 'late': varsOf(x.x, out); break;
    case 'and': case 'or': x.l.forEach((y) => varsOf(y, out)); break;
    case 'cmp': case 'ari': varsOf(x.a, out); varsOf(x.b, out);
  }
  return out;
}
/** Remplace des variables. */
export function mapVars(x: Ex, f: (a: string) => string): Ex {
  switch (x.k) {
    case 'num': return x;
    case 'var': return { k: 'var', a: f(x.a) };
    case 'not': case 'edge': case 'late': return { ...x, x: mapVars(x.x, f) };
    case 'and': case 'or': return { ...x, l: x.l.map((y) => mapVars(y, f)) };
    default: return { ...x, a: mapVars(x.a, f), b: mapVars(x.b, f) };
  }
}
/** Réécrit une saisie avec les adresses des variables ; inchangée si elle ne se lit pas. */
export const normal = (s: string, n: Names, parse = parseCond) => { const p = parse(s, n); return p.x ? write(p.x) : s.trim(); };
/** Texte à l'écran d'une expression enregistrée. */
export const shown = (s: string, n: Names, parse = parseCond) => { const p = parse(s, n); return p.x ? write(p.x, n) : s; };
