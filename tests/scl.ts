/**
 * Petit interprète du SCL que l'application écrit, pour vérifier que le fichier fait bien ce que montre la simulation.
 * Il est plus strict que TIA Portal : un mélange de types qui n'est pas permis arrête l'essai.
 */
type T = 'Bool' | 'Int' | 'DInt' | 'Real' | 'Time' | 'Word';
type V = { t: T | 'lit'; v: number };
type Tok = { k: 'id' | 'name' | 'var' | 'abs' | 'num' | 'real' | 'time' | 'op' | 'attr'; s: string; line: number };
const RULES: [Tok['k'] | null, RegExp][] = [
  [null, /^\s+/], [null, /^\/\/[^\n]*/], ['attr', /^\{[^}]*\}/], ['var', /^#"[^"]+"/], ['name', /^"[^"]+"/], ['abs', /^%[IQM][WD]?\d+(\.\d)?/], ['time', /^T#(\d+(D|H|MS|M|S)_?)+/],
  ['real', /^\d+\.\d+(E-?\d+)?/], ['num', /^\d+/], ['id', /^[A-Z_][A-Z_\d]*/i], ['op', /^(:=|=>|<>|<=|>=|[-+*\/=<>():;,.])/],
];
function lex(s: string): Tok[] {
  const out: Tok[] = [];
  let line = 1;
  next: for (let r = s; r;) {
    for (const [k, re] of RULES) { const m = re.exec(r); if (!m) continue; if (k) out.push({ k, s: m[0], line }); line += m[0].split('\n').length - 1; r = r.slice(m[0].length); continue next; }
    throw new Error(`SCL ligne ${line} : ${r.slice(0, 40)}`);
  }
  return out;
}
const ms = (s: string) => [...s.slice(2).matchAll(/(\d+)(D|H|MS|M|S)/g)].reduce((t, [, n, u]) => t + Number(n) * { D: 86400000, H: 3600000, M: 60000, S: 1000, MS: 1 }[u]!, 0);
type Node = (env: Env) => V;
type Do = (env: Env) => void;
interface Box { kind: string; [k: string]: number | string }
interface Env { mem: Map<string, V>; box: Map<string, Box>; now: number }
const SIZE = { Int: 32768, DInt: 2147483648 } as const;
const wrap = (t: T, v: number) => (t === 'Int' ? (v << 16) >> 16 : t === 'DInt' ? v | 0 : t === 'Real' ? Math.fround(v) : v);
const even = (v: number) => { const r = Math.round(v); return Math.abs(v % 1) === 0.5 && r % 2 ? r - 1 : r; };

export class Scl {
  readonly decl = new Map<string, { sec: string; t: string; init?: V }>();
  readonly args: { n: string; out: boolean; a: string; conv: boolean }[] = [];
  readonly blocks: string[] = [];
  private body: Do[] = [];
  private t: Tok[];
  private i = 0;
  readonly env: Env = { mem: new Map(), box: new Map(), now: 0 };
  constructor(src: string) {
    if (!src.startsWith('\ufeff')) throw new Error('Il manque la marque d’encodage');
    if (/[^\r]\n/.test(src)) throw new Error('Fins de ligne');
    this.t = lex(src.slice(1));
    while (this.i < this.t.length) this.block();
    for (const [n, d] of this.decl) if (BOXES[d.t]) this.env.box.set(n, { kind: d.t }); else this.env.mem.set(n, d.init ?? { t: d.t as T, v: 0 });
  }
  /** Un cycle : `read` donne la valeur d'une adresse d'entrée. Rend les sorties écrites. */
  scan(now: number, read: (a: string) => number): Map<string, number> {
    this.env.now = now;
    for (const p of this.args) if (!p.out) this.env.mem.set(p.n, { t: this.decl.get(p.n)!.t as T, v: read(p.a) });
    // Les variables temporaires ne gardent rien d'un cycle à l'autre.
    for (const [n, d] of this.decl) if (d.sec === 'VAR_TEMP') this.env.mem.delete(n);
    for (const f of this.body) f(this.env);
    return new Map(this.args.filter((p) => p.out).map((p) => [p.a, this.env.mem.get(p.n)!.v]));
  }
  value(n: string) { const [b, f] = n.split('.'), x = this.env.box.get(b); return x ? Number(x[f] ?? 0) : this.env.mem.get(b)?.v; }

  private fail(m: string): never { const t = this.t[this.i]; throw new Error(`SCL ligne ${t?.line ?? '?'}, « ${t?.s ?? 'fin'} » : ${m}`); }
  private is(s: string) { return this.t[this.i]?.s === s; }
  private take(s: string) { if (!this.is(s)) return false; this.i++; return true; }
  private need(s: string) { if (!this.take(s)) this.fail(`${s} attendu`); }
  private get(k: Tok['k']) { const t = this.t[this.i]; if (t?.k !== k) this.fail(`${k} attendu`); this.i++; return t.s; }
  private block() {
    const kind = this.get('id'), name = this.get('name').slice(1, -1);
    this.blocks.push(`${kind} ${name}`);
    if (this.take('TITLE')) { this.need('='); this.get('name'); }
    if (this.get('attr') !== "{ S7_Optimized_Access := 'TRUE' }") this.fail('attribut');
    this.need('VERSION'); this.need(':'); this.get('real');
    if (kind === 'FUNCTION_BLOCK') {
      while (/^VAR/.test(this.t[this.i].s)) this.section(this.get('id'));
      this.need('BEGIN');
      this.body = this.list('END_FUNCTION_BLOCK');
    } else if (kind === 'DATA_BLOCK') { this.need('NON_RETAIN'); if (this.get('name') !== `"${this.blocks[0].split(' ')[1]}"`) this.fail('bloc d’instance'); this.need('BEGIN'); this.need('END_DATA_BLOCK'); }
    else {
      this.need('BEGIN');
      if (this.get('name') !== `"${this.blocks[1].split(' ')[1]}"`) this.fail('appel');
      this.need('(');
      while (!this.take(')')) {
        const n = this.get('name').slice(1, -1), d = this.decl.get(n), out = this.is('=>');
        if (!d || (out ? 'VAR_OUTPUT' : 'VAR_INPUT') !== d.sec) this.fail(`paramètre ${n}`);
        if (!out) this.need(':='); else this.i++;
        const conv = this.take('WORD_TO_INT');
        if (conv) this.need('(');
        const a = this.get('abs').slice(1);
        if (conv) this.need(')');
        if ((d!.t === 'Bool') !== a.includes('.') || (!out && d!.t === 'Int') !== conv) this.fail(`type de ${n}`);
        this.args.push({ n, out, a, conv });
        if (!this.is(')')) this.need(',');
      }
      this.need(';'); this.need('END_ORGANIZATION_BLOCK');
      const missing = [...this.decl].filter(([n, d]) => /PUT$/.test(d.sec) && !this.args.some((p) => p.n === n));
      if (missing.length) this.fail(`non raccordés : ${missing.map(([n]) => n)}`);
    }
  }
  private section(sec: string) {
    while (!this.take('END_VAR')) {
      const n = this.get('name').slice(1, -1);
      if ([...this.decl.keys()].some((k) => k.toUpperCase() === n.toUpperCase())) this.fail(`${n} est déclaré deux fois`);
      const at = this.t[this.i].k === 'attr' ? this.get('attr') : '';
      this.need(':');
      const t = this.get('id');
      if (BOXES[t] ? at !== `{InstructionName := '${t}'; LibVersion := '1.0'}` || sec !== 'VAR' : !['Bool', 'Int', 'Real'].includes(t)) this.fail(`type ${t}`);
      const init = this.take(':=') ? this.cast(this.primary()({ mem: new Map(), box: new Map(), now: 0 }), t as T) : undefined;
      this.need(';');
      this.decl.set(n, { sec, t, ...(init ? { init } : {}) });
    }
  }
  private list(end: string): Do[] { const l: Do[] = []; while (!this.take(end)) l.push(this.statement()); return l; }
  private statement(): Do {
    if (this.take('IF')) {
      const c = this.bool(this.expr()); this.need('THEN');
      const y = this.list('END_IF'); this.need(';');
      return (e) => { if (c(e).v) y.forEach((f) => f(e)); };
    }
    const n = this.get('var').slice(2, -1), d = this.decl.get(n) ?? this.fail(`${n} n’est pas déclaré`);
    if (this.take(':=')) {
      if (d.sec === 'VAR_INPUT') this.fail(`${n} est une entrée`);
      const x = this.expr(); this.need(';');
      return (e) => { e.mem.set(n, this.cast(x(e), d.t as T)); };
    }
    const spec = BOXES[d.t] ?? this.fail(`${n} ne s’appelle pas`), args: [string, Node][] = [];
    this.need('(');
    while (!this.take(')')) { const p = this.get('id'), x = (this.need(':='), this.expr()), t = spec.in[p] ?? this.fail(`paramètre ${p}`); args.push([p, (e) => this.cast(x(e), t)]); if (!this.is(')')) this.need(','); }
    this.need(';');
    if (args.length !== Object.keys(spec.in).length) this.fail('paramètres');
    return (e) => { const b = e.box.get(n)!; spec.run(b, Object.fromEntries(args.map(([p, x]) => [p, x(e).v])), e.now); };
  }
  /** Conversions permises : un nombre écrit prend le type voulu, INT devient DINT ou REAL. */
  private cast(x: V, t: T): V {
    if (x.t === t || (x.t === 'lit' && t !== 'Bool' && t !== 'Time' && (t === 'Real' || Math.abs(x.v) <= SIZE[t as 'Int'] - (x.v > 0 ? 1 : 0))) || (x.t === 'Int' && (t === 'DInt' || t === 'Real'))) return { t, v: t === 'Real' ? Math.fround(x.v) : x.v };
    throw new Error(`SCL : ${x.t} ${x.v} ne va pas dans ${t}`);
  }
  private bool(x: Node): Node { return (e) => this.cast(x(e), 'Bool'); }
  private expr(): Node { let a = this.and(); while (this.take('OR')) { const l = this.bool(a), r = this.bool(this.and()); a = (e) => { const x = l(e).v, y = r(e).v; return { t: 'Bool', v: x || y ? 1 : 0 }; }; } return a; }
  private and(): Node { let a = this.equal(); while (this.take('AND')) { const l = this.bool(a), r = this.bool(this.equal()); a = (e) => { const x = l(e).v, y = r(e).v; return { t: 'Bool', v: x && y ? 1 : 0 }; }; } return a; }
  private equal(): Node { return this.binary(['=', '<>'], () => this.binary(['<', '>', '<=', '>='], () => this.binary(['+', '-'], () => this.binary(['*', '/', 'MOD'], () => this.unary())))); }
  private binary(ops: string[], next: () => Node): Node {
    let a = next();
    while (ops.includes(this.t[this.i]?.s)) {
      const f = this.t[this.i++].s, l = a, r = next();
      a = (e) => {
        let x = l(e), y = r(e);
        const t: T = x.t === 'lit' && y.t === 'lit' ? (Math.max(Math.abs(x.v), Math.abs(y.v)) > 32767 ? 'DInt' : 'Int') : x.t === 'lit' ? (y.t as T) : y.t === 'lit' ? x.t : x.t === y.t ? x.t : x.t === 'Real' || y.t === 'Real' ? 'Real' : 'DInt';
        // Un nombre trop grand pour l'autre côté oblige à calculer sur 32 bits.
        const u: T = t === 'Int' && [x, y].some((z) => z.t === 'lit' && Math.abs(z.v) > 32767) ? 'DInt' : t;
        x = this.cast(x, u); y = this.cast(y, u);
        if ('=<>'.includes(f[0])) return { t: 'Bool', v: Number({ '=': x.v === y.v, '<>': x.v !== y.v, '<': x.v < y.v, '>': x.v > y.v, '<=': x.v <= y.v, '>=': x.v >= y.v }[f]) };
        if (u === 'Bool' || u === 'Time') throw new Error(`SCL : ${f} entre ${u}`);
        // L'automate calcule les deux côtés d'un AND : une division par zéro ne doit pas compter, quoi qu'elle donne.
        if ((f === '/' || f === 'MOD') && !y.v) return { t: u, v: 1 };
        return { t: u, v: wrap(u, f === '+' ? x.v + y.v : f === '-' ? x.v - y.v : f === '*' ? (u === 'Real' ? x.v * y.v : Math.imul(x.v, y.v)) : f === '/' ? (u === 'Real' ? x.v / y.v : Math.trunc(x.v / y.v)) : x.v % y.v) };
      };
    }
    return a;
  }
  private unary(): Node {
    if (this.take('NOT')) { const x = this.bool(this.unary()); return (e) => ({ t: 'Bool', v: x(e).v ? 0 : 1 }); }
    if (this.take('-')) { const x = this.primary(); return (e) => { const v = x(e); return { t: v.t, v: -v.v }; }; }
    return this.primary();
  }
  private primary(): Node {
    const t = this.t[this.i++];
    if (!t) this.fail('fin inattendue');
    if (t.s === '(') { const x = this.expr(); this.need(')'); return x; }
    if (t.s === '-') { const x = this.primary(); return (e) => { const v = x(e); return { t: v.t, v: -v.v }; }; }
    if (t.k === 'num') return () => ({ t: 'lit', v: Number(t.s) });
    if (t.k === 'real') return () => ({ t: 'Real', v: Math.fround(Number(t.s)) });
    if (t.k === 'time') return () => ({ t: 'Time', v: ms(t.s) });
    if (t.s === 'TRUE' || t.s === 'FALSE') return () => ({ t: 'Bool', v: t.s === 'TRUE' ? 1 : 0 });
    if (t.k === 'var') {
      const n = t.s.slice(2, -1), d = this.decl.get(n) ?? this.fail(`${n} n’est pas déclaré`), spec = BOXES[d.t];
      if (!spec) return (e) => e.mem.get(n) ?? fresh(n);
      this.need('.');
      const f = this.get('id'), k = spec.out[f] ?? this.fail(`${n}.${f}`);
      return (e) => ({ t: k, v: Number(e.box.get(n)![f] ?? 0) });
    }
    const fn = FUNCS[t.s];
    if (t.k !== 'id' || !fn) { this.i--; this.fail('valeur attendue'); }
    this.need('(');
    const args: Node[] = [];
    fn.p.forEach((p, i) => { if (i) this.need(','); if (p) { this.need(p); this.need(':='); } args.push(this.expr()); });
    this.need(')');
    return (e) => fn.f(args.map((a) => a(e)), (x, k) => this.cast(x, k));
  }
}
const fresh = (n: string): never => { throw new Error(`SCL : ${n} est lue avant d’être écrite`); };
type Fn = { p: string[]; f(a: V[], cast: (x: V, t: T) => V): V };
const conv = (from: T, to: T, f = (v: number) => v): Fn => ({ p: [''], f: ([x], cast) => ({ t: to, v: f(cast(x, from).v) }) });
/** LIMIT, MAX : tous les paramètres prennent le type de celui qui en a un. */
const same = (p: string[], f: (...v: number[]) => number): Fn => ({ p, f: (a, cast) => { const t = a.find((x) => x.t !== 'lit')?.t as T ?? 'Int'; return { t, v: f(...a.map((x) => cast(x, t).v)) }; } });
const FUNCS: Record<string, Fn> = {
  INT_TO_DINT: conv('Int', 'DInt'), INT_TO_REAL: conv('Int', 'Real', Math.fround), DINT_TO_REAL: conv('DInt', 'Real', Math.fround), DINT_TO_TIME: conv('DInt', 'Time'), TIME_TO_DINT: conv('Time', 'DInt'),
  DINT_TO_INT: conv('DInt', 'Int', (v) => { if (v < -32768 || v > 32767) throw new Error('SCL : débordement'); return v; }),
  REAL_TO_INT: conv('Real', 'Int', (v) => { const r = even(v); if (!(r >= -32768 && r <= 32767)) throw new Error('SCL : débordement'); return r; }),
  LIMIT: same(['MN', 'IN', 'MX'], (a, x, b) => Math.max(a, Math.min(b, x))), MAX: same(['IN1', 'IN2'], Math.max),
};
type Run = (b: Box, a: Record<string, number>, now: number) => void;
const timer = (run: Run) => ({ in: { IN: 'Bool', PT: 'Time' } as Record<string, T>, out: { Q: 'Bool', ET: 'Time' } as Record<string, T>, run: ((b, a, now) => { if (a.PT < 0) throw new Error('SCL : durée négative'); run(b, a, now); b.IN = a.IN; }) as Run });
/** Chronogrammes des temporisations et des compteurs CEI, tels que les décrit l'aide de TIA Portal. */
const BOXES: Record<string, { in: Record<string, T>; out: Record<string, T>; run: Run }> = {
  TON_TIME: timer((b, a, now) => { if (!a.IN) { b.ET = 0; b.Q = 0; return; } if (!b.IN) b.st = now; b.ET = Math.min(a.PT, now - Number(b.st)); b.Q = Number(b.ET >= a.PT); }),
  TOF_TIME: timer((b, a, now) => { if (a.IN) { b.Q = 1; b.ET = 0; b.st = -1; return; } if (b.IN) b.st = now; if (!b.Q) return; b.ET = Math.min(a.PT, now - Number(b.st)); if (Number(b.ET) >= a.PT) b.Q = 0; }),
  TP_TIME: timer((b, a, now) => { if (!b.Q && a.IN && !b.IN) { b.Q = 1; b.st = now; } if (b.Q) { b.ET = Math.min(a.PT, now - Number(b.st)); if (Number(b.ET) >= a.PT) b.Q = 0; } else if (!a.IN) b.ET = 0; }),
  CTU_INT: { in: { CU: 'Bool', R: 'Bool', PV: 'Int' }, out: { QU: 'Bool', CV: 'Int' }, run: (b, a) => { if (a.R) b.CV = 0; else if (a.CU && !b.CU && Number(b.CV ?? 0) < 32767) b.CV = Number(b.CV ?? 0) + 1; b.CU = a.CU; b.QU = Number(Number(b.CV ?? 0) >= a.PV); } },
  CTD_INT: { in: { CD: 'Bool', LD: 'Bool', PV: 'Int' }, out: { QD: 'Bool', CV: 'Int' }, run: (b, a) => { if (a.LD) b.CV = a.PV; else if (a.CD && !b.CD && Number(b.CV ?? 0) > -32768) b.CV = Number(b.CV ?? 0) - 1; b.CD = a.CD; b.QD = Number(Number(b.CV ?? 0) <= 0); } },
};
