import { faultAt, Fault, type Note, type Tok } from './lex';
import { cvt, Gen, gives, num, rel, shift, steady, two, una, type Entry, type Label, type X } from './gen';
import { ADD, ARI, DIV, INV, JMP, MOD, MUL, NEG, NOT, REL, SHL, SHR, SUB, bin, type Val } from './ops';
import { absent, nearest, renewed } from './parse';
import {
  B1, constant, isFloat, isUnsigned, isWide, ptr, recOf, same, show, sign, SIZE, U16, U32, VOID,
  type Arr, type Enum, type Ex, type Fn, type FnT, type Init, type Item, type Num, type Nums, type Ptr, type Rec, type St, type T, type Target, type VarDecl,
} from './types';

/**
 * Valeur d'une expression. `lv` : `x` donne l'adresse d'un objet ; sinon sa valeur, ou l'adresse d'un objet passager.
 * `c` : valeur connue d'une constante ; `lit` : texte littéral ; `fns` : fonctions de ce nom, avec l'objet `self` ; `list` : liste entre accolades.
 */
interface V { t: T; lv: boolean; x: X; p: Tok; c?: Val; lit?: string; nil?: boolean; fns?: Fn[]; self?: V; list?: Ex & { k: 'list' }; s?: Var; raw?: boolean }
interface Var { k: 'var'; n: string; t: T; loc: boolean; a: number; p: Tok; c?: Val; set: boolean; loop: number; flash?: boolean }
type Sym = Var | { k: 'fn'; l: Fn[] } | { k: 'cst'; t: Num; v: Val };
/** Bloc en cours : ses noms, et ses objets à détruire en sortant. */
interface Scope { m: Map<string, Sym>; objs: { a: X; f: Fn }[]; at: number }
interface Loop { brk: Label; cont?: Label; depth: number }
/** Variable du croquis, à montrer pendant la simulation. */
export interface Global { n: string; t: T; a: number }
export interface Built { code: Int32Array; lines: Int32Array; consts: unknown[]; fns: Entry[]; globals: Global[]; image: [number, Uint8Array][]; map: Plan; used: number; target: Target; names: Map<string, number> }
/** Plan de la mémoire : variables puis tas, pile, constantes. */
export interface Plan { size: number; ram: number; heap: number; heapEnd: number; stack: number; stackEnd: number; rom: number }
const AVR_MAP = { size: 0x10000, ram: 0x100, heapEnd: 0x900, stack: 0x900, stackEnd: 0x1100, rom: 0x1100 }, ESP_MAP = { size: 0xa0000, ram: 0x1000, heapEnd: 0x40000, stack: 0x40000, stackEnd: 0x44000, rom: 0x44000 };

const plain = (t: T): T => { if (!t.cst) return t; if (t.k === 'rec') return recOf(t); const { cst: _, ...r } = t; return r as T; };
const isNum = (t: T): t is Num => t.k === 'num';
const many = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`;
const RANGE: Record<number, [number, number]> = { 1: [-128, 127], 2: [0, 255], 3: [-32768, 32767], 4: [0, 65535], 5: [-2147483648, 2147483647], 6: [0, 4294967295] };
/** Objets des bibliothèques, pour annoncer celle qui manque. */
const AUTO = 'auto';
/** Fin de la mémoire, gardée pour les textes que prête c_str(). */
export const LENT = 4096;

export class Checker {
  readonly gen = new Gen();
  readonly errors: Note[] = [];
  readonly notes: Note[] = [];
  private glob = new Map<string, Sym>();
  private scopes: Scope[] = [];
  private fn?: Fn;
  /** Place prise dans le cadre de la fonction, et place maximale. */
  private frame = 0;
  private max = 0;
  private loops: Loop[] = [];
  private queue: Fn[] = [];
  private entries: Entry[] = [];
  private globals: Global[] = [];
  private seen = new Set<string>();
  private lits = new Map<string, number>();
  private makers = new Map<Rec, Fn>();
  private mem: Uint8Array;
  private view: DataView;
  private map: Plan;
  private ram: number;
  private rom: number;
  /** Façon de ranger une adresse. */
  private pr: number;
  private nul: V['t'];

  constructor(readonly num: Nums, readonly g: Target, private native: (f: Fn, more: boolean) => number, private macros: Iterable<string>, private lost: string[] = []) {
    this.map = { ...(g.esp ? ESP_MAP : AVR_MAP), heap: 0 };
    this.mem = new Uint8Array(this.map.size);
    this.view = new DataView(this.mem.buffer);
    this.ram = this.map.ram; this.rom = this.map.rom;
    this.pr = g.ptr === 2 ? U16 : U32;
    this.nul = ptr(VOID);
    this.gen.use = (f) => this.use(f);
    this.gen.native = (f) => (f.body ? -1 : this.bound(f));
  }

  /* ── Messages ── */
  private note(p: Tok, msg: string) { if (!p.f && !this.notes.some((n) => n.line === p.line && n.msg === msg)) this.notes.push({ msg, line: p.line, col: p.col, len: p.len }); }
  /** Exécute `f` ; une erreur est retenue, et le contrôle continue après elle. */
  private safe(f: () => void) {
    const top = this.scopes.length;
    try { f(); } catch (e) {
      if (!(e instanceof Fault)) throw e;
      if (e.msg && this.errors.length < 20 && !this.errors.some((x) => x.line === e.line && x.col === e.col)) this.errors.push({ msg: e.msg, line: e.line, col: e.col, len: e.len });
      this.scopes.length = top;
    }
  }

  /* ── Tailles et places ── */
  private repr(t: T): number { return t.k === 'num' ? t.r : this.pr; }
  size(t: T, p?: Tok): number {
    switch (t.k) {
      case 'num': return SIZE[t.r];
      case 'arr': return t.n < 0 ? 0 : t.n * this.size(t.of, p);
      case 'rec': { const r = recOf(t); if (!r.done && p) throw faultAt(p, `« ${r.n} » n’est pas encore décrit à cet endroit`); return r.size; }
      case 'void': case 'auto': if (p) throw faultAt(p, 'Une variable ne peut pas être de type void'); return 1;
      default: return this.g.ptr;
    }
  }
  private align(t: T): number { return this.g.ptr === 2 ? 1 : t.k === 'arr' ? this.align(t.of) : t.k === 'rec' ? recOf(t).align : Math.min(8, this.size(t)); }
  private up(n: number, a: number) { return Math.ceil(n / a) * a; }
  /** Place dans le cadre de la fonction. */
  private slot(t: T, p?: Tok): number { const n = Math.max(1, this.size(t, p)), a = this.up(this.frame, this.align(t)); this.frame = a + n; this.max = Math.max(this.max, this.frame); return a; }
  private temp(t: T): X { return { o: 'loc', off: this.slot(t) }; }
  /** Place fixe, pour une variable globale ou un texte. */
  private fixed(n: number, al: number, rom: boolean, p: Tok): number {
    const a = this.up(rom ? this.rom : this.ram, al), end = rom ? this.map.size - LENT : this.map.heapEnd;
    if (a + n > end) throw faultAt(p, rom ? 'Ce croquis contient trop de données' : `Plus assez de mémoire pour les variables : cette carte n’a que ${many(this.g.ram, 'octet')}`);
    if (rom) this.rom = a + n; else this.ram = a + n;
    return a;
  }
  /** Adresse d'un texte littéral, terminé par un octet nul. */
  private text(s: string, flash: boolean, p: Tok): number {
    const rom = flash || this.g.esp, k = `${rom ? 'f' : 'r'}${s}`, was = this.lits.get(k);
    if (was !== undefined) return was;
    const a = this.fixed(s.length + 1, 1, rom, p);
    for (let i = 0; i < s.length; i++) this.mem[a + i] = s.charCodeAt(i);
    this.lits.set(k, a);
    return a;
  }

  /* ── Types ── */
  /** Calcule les dimensions des tableaux écrites dans un type. */
  private fix(t: T) {
    switch (t.k) {
      case 'arr': if (t.n < 0 && t.dim) t.n = this.dim(t.dim); this.fix(t.of); break;
      case 'ptr': case 'ref': this.fix(t.to); break;
      case 'fn': this.fix(t.ret); t.args.forEach((x) => this.fix(x)); break;
      default:
    }
  }
  private dim(e: Ex): number {
    const v = this.rv(this.ex(e));
    if (!isNum(v.t) || isFloat(v.t.r)) throw faultAt(e.p, 'La taille d’un tableau est un nombre entier');
    if (v.x.o !== 'num') throw faultAt(e.p, 'La taille d’un tableau doit être connue d’avance : un nombre, ou une constante (const int)');
    const n = Number(v.x.v);
    if (n < 0) throw faultAt(e.p, 'La taille d’un tableau ne peut pas être négative');
    return n;
  }
  private layout(r: Rec) {
    let at = 0, al = 1;
    const max = this.g.ptr === 2 ? 1 : 8;
    if (r.base) { const b = recOf(r.base as Rec); if (!b.done) throw faultAt(r.p, `« ${b.n} » n’est pas encore décrit`); at = b.size; al = b.align; }
    for (const e of r.enums) this.enumerate(e);
    for (const f of r.fields) {
      this.fix(f.t);
      if (f.t.k === 'ref') throw faultAt(f.p, 'Une référence dans une structure : l’application ne sait pas l’exécuter');
      if (f.t.k === 'arr' && f.t.n < 0) throw faultAt(f.p, 'Il manque la taille de ce tableau');
      const a = Math.min(max, this.align(f.t)), n = this.size(f.t, f.p);
      f.off = r.union ? 0 : this.up(at, a);
      at = r.union ? Math.max(at, n) : f.off + n;
      al = Math.max(al, a);
    }
    r.align = al; r.size = Math.max(1, this.up(at, al));
    for (const f of r.fns) this.signature(f);
  }
  private signature(f: Fn) { this.fix(f.ret); for (const q of f.ps) this.fix(q.t); }
  private enumerate(e: Enum) {
    let v = 0;
    for (const x of e.l) {
      if (x.x) { const c = this.rv(this.ex(x.x)); if (c.x.o !== 'num' || !isNum(c.t) || isFloat(c.t.r)) throw faultAt(x.x.p, 'Il faut un nombre entier'); v = Number(c.x.v); }
      x.v = v++;
      const s: Sym = { k: 'cst', t: e.t, v: x.v };
      if (!e.scoped && !this.owner(e)) this.define(x.n, s, x.p);
    }
    if (!e.fixed && e.l.some((x) => x.v! > RANGE[this.num.int.r][1] || x.v! < RANGE[this.num.int.r][0])) e.t.r = this.num.long.r;
  }
  private owner(e: Enum): boolean { return this.recs.some((r) => r.enums.includes(e)); }
  private recs: Rec[] = [];

  /* ── Noms ── */
  private define(n: string, s: Sym, p: Tok) {
    const m = this.scopes.length ? this.scopes[this.scopes.length - 1].m : this.glob, was = m.get(n);
    if (was && !p.f && (was.k !== 'fn' || s.k !== 'fn')) {
      const q = was.k === 'var' ? was.p : undefined;
      // Un nom d'une bibliothèque peut être repris par le croquis.
      if (this.scopes.length || (q ? !q.f : was.k === 'fn' && was.l.some((f) => !f.lib))) throw faultAt(p, `« ${n} » existe déjà${q ? ` : déclaré ligne ${q.line}` : ''}. Choisissez un autre nom`);
    }
    m.set(n, s);
  }
  private local(n: string): Sym | undefined { for (let i = this.scopes.length - 1; i >= 0; i--) { const s = this.scopes[i].m.get(n); if (s) return s; } return undefined; }
  private varOf(s: Var, p: Tok): V {
    const a: X = s.loc ? { o: 'loc', off: s.a } : num(s.a);
    return s.t.k === 'ref' ? { t: s.t.to, lv: true, x: { o: 'ld', r: this.pr, a }, p, s } : { t: s.t, lv: true, x: a, p, c: s.c, s };
  }
  private symOf(s: Sym, p: Tok): V {
    if (s.k === 'cst') return { t: s.t, lv: false, x: num(isWide(s.t.r) ? BigInt(s.v) : s.v), p };
    if (s.k === 'fn') return { t: VOID, lv: false, x: num(0), p, fns: s.l };
    if (!s.loc && !s.p.f && !p.f && !s.n.includes('::') && (s.p.line > p.line || (s.p.line === p.line && s.p.col > p.col))) throw faultAt(p, `« ${s.n} » n’est déclaré que plus bas, ligne ${s.p.line} : déplacez sa déclaration avant cette ligne`);
    return this.varOf(s, p);
  }
  private self(p: Tok): V | undefined { const r = this.fn?.rec; return r && !this.fn!.stat ? { t: this.fn!.cst ? constant(r) : r, lv: true, x: { o: 'ld', r: this.pr, a: { o: 'loc', off: 0 } }, p } : undefined; }
  private name(n: string, p: Tok, call = false, glob = false): V {
    const l = glob ? undefined : this.local(n);
    if (l) return this.symOf(l, p);
    const r = glob ? undefined : this.fn?.rec;
    if (r) { const o = this.self(p) ?? { t: r, lv: false, x: num(0), p, raw: true }, m = this.member(o, n, p); if (m) return m; }
    const s = this.glob.get(n);
    if (s) return this.symOf(s, p);
    if (/^B[01]{1,8}$/.test(n)) return { t: this.num.int, lv: false, x: num(parseInt(n.slice(1), 2)), p };
    throw this.unknown(n, p, call);
  }
  private unknown(n: string, p: Tok, call: boolean): Fault {
    if (this.seen.has(n)) return faultAt(p, '');
    this.seen.add(n);
    const all = new Set<string>([...this.scopes.flatMap((s) => [...s.m.keys()]), ...(this.fn?.rec ? [...this.fn.rec.fields, ...this.fn.rec.fns].map((f) => f.n) : []), ...[...this.glob.keys(), ...this.macros].filter((k) => !k.startsWith('_') && !k.includes('::'))]);
    if (this.fn?.sees?.has(n)) return faultAt(p, `« ${n} » appartient à la fonction qui entoure celle-ci : l’application ne sait pas la lui transmettre. Déclarez « ${n} » en haut du croquis`);
    const near = nearest(n, [...all].filter((k) => { const s = this.local(k) ?? this.glob.get(k); return !s || !call || s.k === 'fn'; })) ?? nearest(n, all);
    const no = near && near.toLowerCase() === n.toLowerCase() ? undefined : absent(n, this.g.esp, near ? [] : this.lost), hint = near ? `. Vouliez-vous écrire « ${near} » ?` : '';
    if (no) return faultAt(p, no);
    return faultAt(p, call ? `La fonction « ${n} » n’existe pas${hint || ' : écrivez-la, ou ajoutez la bibliothèque (#include) qui l’apporte'}` : `« ${n} » n’est pas déclaré${hint || ' : ajoutez par exemple « int ' + n + ' = 0; » avant de l’utiliser'}`);
  }
  /** Membre d'un objet, cherché aussi dans la classe dont il hérite. */
  private member(o: V, n: string, p: Tok): V | undefined {
    const cst = !!o.t.cst;
    for (let r: Rec | undefined = recOf(o.t as Rec); r; r = r.base && recOf(r.base as Rec)) {
      const f = this.field(r, n);
      if (f) {
        if (f.priv && this.fn?.rec !== r && !this.fn?.lib) throw faultAt(p, `« ${n} » est privé : seules les fonctions de « ${r.n} » peuvent l’utiliser`);
        if (o.raw) throw faultAt(p, `« ${n} » appartient à un objet : une fonction statique ne peut pas l’utiliser`);
        return { t: cst ? constant(f.t) : f.t, lv: true, x: shift(o.x, f.off, this.pr), p, s: o.s };
      }
      const l = r.fns.filter((x) => x.n === n && n !== r!.n);
      if (l.length) return { t: VOID, lv: false, x: num(0), p, fns: l, self: o };
      const s = this.glob.get(`${r.n}::${n}`);
      if (s) return this.symOf(s, p);
      for (const e of r.enums) { const c = !e.scoped && e.l.find((x) => x.n === n); if (c) return { t: e.t, lv: false, x: num(c.v ?? 0), p }; }
    }
    return undefined;
  }
  private field(r: Rec, n: string): { t: T; off: number; priv?: boolean } | undefined {
    for (const f of r.fields) {
      if (f.n === n) return f;
      if (!f.n && f.t.k === 'rec') { const x = this.field(recOf(f.t), n); if (x) return { ...x, off: x.off + f.off }; }
    }
    return undefined;
  }
  private methods(t: T, n: string): Fn[] { for (let r: Rec | undefined = t.k === 'rec' ? recOf(t) : undefined; r; r = r.base && recOf(r.base as Rec)) { const l = r.fns.filter((f) => f.n === n); if (l.length) return l; } return []; }
  private derived(a: T, b: T): boolean { for (let r: Rec | undefined = a.k === 'rec' ? recOf(a) : undefined; r; r = r.base && recOf(r.base as Rec)) if (b.k === 'rec' && r === recOf(b)) return true; return false; }

  /* ── Conversions ── */
  /** Valeur d'une expression : lit la variable, ou prend l'adresse du tableau. */
  private rv(v: V): V {
    if (v.list) throw faultAt(v.p, 'Une liste entre accolades n’est pas attendue ici');
    if (v.fns) { if (v.self) throw faultAt(v.p, `Il manque des parenthèses après « ${v.fns[0].n} »`); return { t: ptr(this.fnT(v.fns[0])), lv: false, x: { o: 'fn', f: v.fns[0] }, p: v.p, fns: v.fns.length > 1 ? v.fns : undefined }; }
    if (!v.lv) return v;
    switch (v.t.k) {
      case 'arr': return { t: ptr(v.t.of), lv: false, x: v.x, p: v.p, lit: v.lit, s: v.s };
      case 'num': case 'ptr':
        if (v.c !== undefined) return { t: plain(v.t), lv: false, x: num(v.c), p: v.p };
        if (v.s?.flash && !this.g.esp) this.note(v.p, `« ${v.s.n} » est rangé en mémoire programme (PROGMEM) : sur cette carte, il se lit avec pgm_read_byte(&…), pgm_read_word(&…)`);
        if (v.s && v.s.loc && !v.s.set && v.s.loop === this.loops.length && v.x.o === 'loc' && v.s.t === v.t) { v.s.set = true; this.note(v.p, `« ${v.s.n} » est utilisé avant d’avoir reçu une valeur`); }
        return { t: plain(v.t), lv: false, x: { o: 'ld', r: this.repr(v.t), a: v.x, p: v.p }, p: v.p };
      case 'fn': return { t: ptr(v.t), lv: false, x: v.x, p: v.p };
      default: return { ...v, lv: false };
    }
  }
  private fnT(f: Fn): FnT { return { k: 'fn', ret: f.ret, args: f.ps.map((q) => q.t), rest: f.rest }; }
  private cannot(a: T, b: T, p: Tok, v?: V): Fault {
    const s = (t: T) => `« ${show(t)} »`;
    if (a.k === 'void') return faultAt(p, 'Cette fonction ne renvoie aucune valeur (void)');
    if (b.k === 'num' && a.k === 'ptr') return faultAt(p, isNum(a.to) && a.to.r <= 2 ? (this.num.char.r === b.r && b.n === 'char' ? 'Un texte entre guillemets ne tient pas dans un « char » : pour un seul caractère, utilisez des apostrophes, \'A\'' : `Un texte n’est pas un nombre : ${s(b)} attendu${v?.lit === undefined ? '. Pour le convertir, utilisez atoi(…)' : ''}`) : `Une adresse n’est pas un nombre : ${s(b)} attendu`);
    if (b.k === 'num' && a.k === 'rec') return faultAt(p, a.n === 'String' || a.n === 'StringSumHelper' ? `Un String n’est pas un nombre : utilisez .toInt() ou .toFloat()` : `${s(a)} ne se transforme pas en ${s(b)}`);
    if (b.k === 'ptr' && a.k === 'rec' && a.n.startsWith('String')) return faultAt(p, 'Il faut un texte de type char* : ajoutez .c_str() après ce String');
    if (b.k === 'ptr' && a.k === 'ptr' && same(plain(a.to), plain(b.to))) return faultAt(p, `Ce texte ou ces données sont constants : il faut « const ${show(plain(b.to))}* »`);
    if (b.k === 'ptr' && isNum(b.to) && b.to.r <= 2 && a.k === 'num') return faultAt(p, `Il faut un texte, et non un nombre ${s(a)}`);
    if (b.k === 'rec' && b.n === 'String') return faultAt(p, `${s(a).replace(/^./, (c) => c)} ne devient pas un String tout seul : écrivez String(…)`);
    return faultAt(p, `Il faut ${s(b)}, et non ${s(a)}`);
  }
  /** Difficulté à transformer `v` en `t`, pour choisir entre plusieurs fonctions du même nom ; `Infinity` : impossible. */
  private cost(v: V, t: T, own = true): number {
    if (t.k === 'ref') {
      const to = t.to, c = !!to.cst;
      if (v.list) return c ? this.cost(v, plain(to), own) : Infinity;
      if (v.fns) return Infinity;
      if (same(v.t, to) || this.derived(v.t, to)) return (!v.lv && !c) || (v.t.cst && !c) ? Infinity : (same(v.t, to) ? 0 : 1.5) + (!v.t.cst === !c ? 0 : 0.1);
      return c ? this.cost(v, plain(to), own) : Infinity;
    }
    if (v.list) return t.k === 'rec' ? (this.aggregate(t) ? 2 : Math.min(...recOf(t).fns.filter((f) => f.n === t.n && f.ps.length >= v.list!.l.length).map(() => 2), Infinity)) : v.list.l.length <= 1 && t.k === 'num' ? 1 : Infinity;
    if (v.fns) return t.k === 'ptr' && t.to.k === 'fn' && !v.self && v.fns.some((f) => same(this.fnT(f), t.to)) ? 0 : Infinity;
    if (t.k === 'rec') {
      if (v.t.k === 'rec' && (same(v.t, t) || this.derived(v.t, t))) return same(v.t, t) ? 0 : 1.5;
      if (!own) return Infinity;
      const l = this.converters(t).map((f) => this.cost(v, f.ps[0].t, false));
      return 3 + Math.min(...l, Infinity) / 10;
    }
    const a = v.t.k === 'arr' ? ptr(v.t.of) : v.t;
    if (a.k === 'rec') { if (!own) return Infinity; const op = this.outOf(a, t, false); return op ? 3 + this.cost({ t: op.ret, lv: false, x: num(0), p: v.p }, t, false) / 10 : Infinity; }
    if (t.k === 'num') {
      if (a.k === 'ptr') return v.nil ? 2.8 : t.r === B1 ? 2.9 : Infinity;
      if (a.k !== 'num') return Infinity;
      if (same(a, t)) return 0;
      if (t.en || (a.en?.scoped)) return Infinity;
      if (this.promote(a) !== a && same(this.promote(a), t)) return 1;
      return a.n === 'float' && t.n === 'double' ? 1 : 2;
    }
    if (t.k === 'ptr') {
      if (v.nil || (a.k === 'num' && v.x.o === 'num' && v.x.v == 0 && !a.en && v.p.k === 'num')) return 2.5;
      if (a.k !== 'ptr') return Infinity;
      const loose = a.to.cst && !t.to.cst ? (v.lit !== undefined ? 0.5 : Infinity) : !a.to.cst && t.to.cst ? 0.1 : 0;
      if (same(plain(a.to), plain(t.to))) return loose;
      if (t.to.k === 'void') return 2 + loose;
      return this.derived(a.to, t.to) ? 1.5 + loose : Infinity;
    }
    return Infinity;
  }
  /** Constructeurs qui transforment une valeur en objet sans qu'on l'écrive. */
  private converters(t: Rec): Fn[] { const r = recOf(t); return r.fns.filter((f: Fn) => f.n === r.n && !f.expl && !f.gone && f.ps.length >= 1 && f.ps.slice(1).every((q) => q.def) && !(f.ps[0].t.k === 'ref' && this.derived(f.ps[0].t.to, r))); }
  /** Opérateur de conversion d'un objet vers `t`. */
  private outOf(a: Rec, t: T, expl: boolean): Fn | undefined {
    let near: Fn | undefined;
    for (let r: Rec | undefined = recOf(a); r; r = r.base && recOf(r.base as Rec)) for (const f of r.fns) if (f.n.startsWith('operator ') && (expl || !f.expl)) { if (same(plain(f.ret), plain(t))) return f; if (f.ret.k === 'num' && t.k === 'num') near ??= f; }
    return near;
  }
  /** Transforme `v` en `t`, comme pour donner une valeur à une variable. Un objet est rendu par son adresse. */
  private conv(v: V, t: T, p = v.p): V {
    if (t.k === 'ref') return this.bind(v, t.to, p);
    if (t.k === 'rec') {
      if (v.list) { const a = this.temp(t), l: X[] = []; this.fill(a, t, v.list, false, l); return { t, lv: false, x: { o: 'seq', l: [...l, a] }, p }; }
      if (v.t.k === 'rec' && this.derived(v.t, t)) return { t, lv: false, x: v.x, p };
      if (v.fns) throw this.rv(v), this.cannot(this.rv(v).t, t, p);
      const l = this.converters(t).filter((f) => this.cost(v, f.ps[0].t, false) < Infinity);
      if (!l.length) throw this.cannot(this.rv(v).t, t, p, v);
      const a = this.temp(t);
      return { t, lv: false, x: { o: 'seq', l: [this.ctorCall(a, recOf(t), [v], p, l), a] }, p };
    }
    if (v.list) {
      if (v.list.l.length > 1) throw faultAt(p, 'Une seule valeur est attendue ici');
      return v.list.l.length ? this.conv(this.ex(v.list.l[0].x), t) : { t, lv: false, x: num(isWide(this.repr(t)) ? 0n : 0), p };
    }
    if (v.fns && t.k === 'ptr' && t.to.k === 'fn') {
      const f = v.fns.find((x) => same(this.fnT(x), t.to));
      if (!f || v.self) throw faultAt(p, `« ${v.fns[0].n} » ne convient pas : il faut une fonction de la forme ${show(t.to)}`);
      return { t, lv: false, x: { o: 'fn', f }, p };
    }
    const a = this.rv(v);
    if (a.t.k === 'rec') {
      const op = this.outOf(a.t, t, false);
      if (!op) throw this.cannot(a.t, t, p, v);
      return this.conv(this.invoke(op, v, [], p), t, p);
    }
    if (this.cost(v.fns ? a : v, t) === Infinity) throw a.t.k === 'num' && t.k === 'num' ? (t.en ? faultAt(p, `Il faut une valeur de « ${show(t)} »${a.t.en ? '' : `, et non un nombre : écrivez (${show(t)})…`}`) : faultAt(p, `« ${show(a.t)} » ne devient pas un nombre tout seul : écrivez (int)…`)) : this.cannot(a.t, t, p, v);
    return this.turn(a, t, p);
  }
  /** Conversion de valeurs simples, déjà jugée possible. */
  private turn(a: V, t: T, p: Tok): V {
    if (t.k === 'num' && a.t.k === 'num') { this.fits(a, t, p); return { t: plain(t), lv: false, x: cvt(a.t.r, t.r, a.x), p }; }
    if (t.k === 'num' && a.t.k === 'ptr') return { t: plain(t), lv: false, x: a.nil ? num(isWide(t.r) ? 0n : 0) : cvt(this.pr, t.r, a.x), p };
    if (t.k === 'ptr' && a.t.k === 'num') return { t, lv: false, x: cvt(a.t.r, this.pr, a.x), p };
    return { t, lv: false, x: a.x, p, lit: a.lit };
  }
  /** Une constante trop grande pour sa variable est presque toujours une erreur. */
  private fits(a: V, t: Num, p: Tok) {
    if (a.x.o !== 'num' || p.f || !isNum(a.t) || t.r === B1) return;
    const v = a.x.v, R = RANGE[t.r];
    if (isFloat(a.t.r)) { if (!isFloat(t.r) && v != Math.trunc(v as number)) this.note(p, `${v} perd sa partie décimale : « ${show(t)} » ne garde que des nombres entiers`); return; }
    if (!R || a.t.en || (v >= R[0] && v <= R[1])) return;
    // Mettre -1 dans une variable non signée est une habitude admise ; un caractère accentué aussi.
    if (v < 0 && isUnsigned(t.r) && Number(v) >= -R[1] - 1 && (Number(v) === -1 || a.t.n === 'char')) return;
    if (t.n === 'char' && v >= 0 && v <= 255) return;
    this.note(p, `${v} ne tient pas dans « ${show(t)} », qui va de ${R[0]} à ${R[1]} : la valeur devient ${cvt(a.t.r, t.r, a.x).o === 'num' ? (cvt(a.t.r, t.r, a.x) as { v: Val }).v : ''}`);
  }
  /** Référence : adresse de la variable, ou d'une copie passagère si la référence est constante. */
  private bind(v: V, to: T, p: Tok): V {
    if (!v.list && !v.fns && v.lv && (same(v.t, to) || this.derived(v.t, to))) {
      if (v.t.cst && !to.cst) throw faultAt(p, 'Cette valeur est constante : la fonction pourrait la modifier');
      if (v.s) v.s.set = true;
      return { ...v, t: ptr(to), lv: false };
    }
    if (!to.cst) { if (!v.list && !v.fns && this.derived(v.t, to)) return { ...v, t: ptr(to), lv: false }; throw faultAt(p, v.list || v.fns || !v.lv ? 'Il faut une variable à cet endroit, et non une valeur' : `Il faut une variable de type « ${show(to)} », et non « ${show(v.t)} »`); }
    const t = plain(to);
    if (to.k === 'arr') throw this.cannot(v.t, to, p);
    const c = this.conv(v, t, p);
    if (t.k === 'rec') return { ...c, t: ptr(to) };
    const a = this.temp(t);
    return { t: ptr(to), lv: false, x: { o: 'seq', l: [{ o: 'st', r: this.repr(t), a, v: c.x }, a] }, p };
  }
  /** Condition : vrai si la valeur n'est pas nulle. */
  private truth(v: V): X {
    if (v.fns && !v.self) { this.note(v.p, `« ${v.fns[0].n} » est une fonction : ajoutez des parenthèses pour l’appeler`); return num(1); }
    const a = this.rv(v);
    if (a.t.k === 'num') return cvt(a.t.r, B1, a.x);
    if (a.t.k === 'ptr') return a.nil ? num(0) : cvt(this.pr, B1, a.x);
    if (a.t.k === 'rec') { const op = this.outOf(a.t, this.num.bool, true); if (op) return this.truth(this.invoke(op, v, [], v.p)); throw faultAt(v.p, a.t.n === 'String' ? 'Un String n’est ni vrai ni faux : comparez-le, ou regardez sa longueur avec .length()' : `« ${show(a.t)} » n’est ni vrai ni faux`); }
    throw faultAt(v.p, 'Cette fonction ne renvoie aucune valeur (void) : elle ne peut pas servir de condition');
  }
  /** Les petits entiers se calculent en int. */
  private promote(t: Num): Num {
    const n = this.num;
    if (t.en) return t.en.scoped ? t : SIZE[t.r] < SIZE[n.int.r] || t.r === n.int.r ? n.int : t.r === n.uint.r ? n.uint : t.r === n.long.r ? n.long : n.ulong;
    if (t.rank >= n.int.rank) return t;
    return SIZE[t.r] < SIZE[n.int.r] || t.r === n.int.r ? n.int : n.uint;
  }
  /** Type commun de deux nombres. */
  private common(x: Num, y: Num): Num {
    const n = this.num;
    if (x.rank >= n.float.rank || y.rank >= n.float.rank) return x.rank >= y.rank ? x : y;
    const a = this.promote(x), b = this.promote(y);
    if (a.n === b.n) return a;
    const ua = isUnsigned(a.r), ub = isUnsigned(b.r);
    if (ua === ub) return a.rank >= b.rank ? a : b;
    const u = ua ? a : b, s = ua ? b : a;
    if (u.rank >= s.rank) return u;
    if (SIZE[s.r] > SIZE[u.r]) return s;
    return s.n === 'long' ? n.ulong : n.ullong;
  }

  /* ── Appels ── */
  private bound(f: Fn): number { const s = f.rec ? f.rec.fns.filter((x) => x.n === f.n && !x.body) : (this.glob.get(f.n) as { l: Fn[] } | undefined)?.l.filter((x) => !x.body) ?? []; return (f.nat ??= this.native(f, s.length > 1)); }
  private use(f: Fn): number {
    if (f.id < 0) { f.id = this.entries.length; this.entries.push({ name: f.rec && f.n !== f.rec.n ? `${f.rec.n}::${f.n}` : f.n, pc: -1, frame: 0, args: [], line: f.p.line, lib: f.lib }); this.queue.push(f); }
    return f.id;
  }
  /** Modèles de fonctions : remplacés par leur version pour ces valeurs. */
  private versions(l: Fn[], args: V[], given?: T[]): Fn[] { return l.some((f) => f.make) ? l.flatMap((f) => (f.make ? this.version(f, args, given) ?? [] : [f])) : l; }
  private version(f: Fn, args: V[], given: T[] = []): Fn | undefined {
    if (args.length > f.ps.length || args.length < f.ps.filter((q) => !q.def).length) return undefined;
    const m = new Map<string, T>(), free = (t: T): boolean => (t.k === 'auto' ? !!t.n : t.k === 'ptr' || t.k === 'ref' ? free(t.to) : t.k === 'arr' && free(t.of));
    f.tps!.forEach((n, i) => { if (given[i]) m.set(n, given[i]); });
    const fit = (q: T, a: T): boolean => {
      if (q.k === 'ptr') return a.k === 'ptr' && fit(q.to, a.to);
      if (q.k === 'arr') return a.k === 'arr' && fit(q.of, a.of);
      if (q.k !== 'auto') return true;
      const t = q.cst ? plain(a) : a, was = m.get(q.n!);
      if (!was) m.set(q.n!, t);
      return !was || !!given.length || same(was, t);
    };
    for (const [i, a] of args.entries()) {
      const q = f.ps[i].t;
      if (!free(q)) continue;
      if (a.list) return undefined;
      const t: T = a.fns ? ptr(this.fnT(a.fns[0])) : a.t;
      if (!(q.k === 'ref' ? fit(q.to, t) : fit(q, t.k === 'arr' ? ptr(t.of) : plain(t)))) return undefined;
    }
    const l = f.tps!.map((n) => m.get(n));
    if (l.some((t) => !t || t.k === 'void')) return undefined;
    const known = (f.made ??= []).find((x) => x.l.every((t, i) => same(t, l[i]!) && !t.cst === !l[i]!.cst));
    if (known) return known.f;
    const g = f.make!(l as T[]);
    this.signature(g);
    f.made.push({ l: l as T[], f: g });
    return g;
  }
  private pick(from: Fn[], args: V[], p: Tok, n: string, self?: V, given?: T[]): Fn {
    const l = this.versions(from, args, given);
    if (!l.length) throw faultAt(p, `« ${n} » n’accepte pas ces valeurs (${args.map((a) => (a.list ? '{…}' : show(plain(a.t)))).join(', ')}) : ${this.forms(from)}`);
    const ok = l.filter((f) => !f.gone && args.length >= f.ps.filter((q) => !q.def).length && (f.rest || args.length <= f.ps.length));
    if (!ok.length) {
      const f = l[0], need = f.ps.filter((q) => !q.def).length, c = f.n === f.rec?.n, now = this.g.esp && f.lib && !f.rec && renewed(n);
      if (now) throw faultAt(p, `« ${n} » a changé avec la version 3 des cartes ESP32 : écrivez ${now}`);
      if (l.length === 1) throw faultAt(p, `« ${n} » ${c ? 'se crée avec' : 'attend'} ${f.ps.length === 0 ? 'zéro valeur : les parenthèses restent vides' : `${need < f.ps.length ? `de ${need} à ${f.ps.length} valeurs` : many(need, 'valeur')}, ${sign(f).replace(/^[^(]*/, '')}`}. Il y en a ${args.length}`);
      throw faultAt(p, `« ${n} » n’accepte pas ${args.length ? many(args.length, 'valeur') : 'des parenthèses vides'} : ${this.forms(l)}`);
    }
    const costs = ok.map((f) => [...(self && !f.stat && f.n !== f.rec?.n ? [self.t.cst && !f.cst ? Infinity : !self.t.cst === !f.cst ? 0 : 0.1] : []), ...args.map((a, i) => (i < f.ps.length ? this.cost(a, f.ps[i].t) : 4))]);
    const can = ok.map((f, i) => ({ f, c: costs[i] })).filter((x) => x.c.every((y) => y < Infinity));
    if (!can.length) {
      if (self?.t.cst && ok.every((f) => !f.cst && !f.stat)) throw faultAt(p, `« ${n} » modifie l’objet, qui est constant ici`);
      // Une seule possibilité : le message dit précisément quelle valeur ne convient pas.
      const f = ok.length === 1 ? ok[0] : undefined;
      if (f) args.forEach((a, i) => { if (i < f.ps.length) this.conv(a, f.ps[i].t); });
      args.forEach((a) => { if (!a.list) this.rv(a); });
      throw faultAt(p, `« ${n} » n’accepte pas (${args.map((a) => (a.list ? '{…}' : a.lit !== undefined ? 'texte' : show(plain(a.t)))).join(', ')}) : ${this.forms(l)}`);
    }
    const beats = (a: number[], b: number[]) => a.every((x, i) => x <= b[i]) && a.some((x, i) => x < b[i]);
    const best = can.filter((a) => can.every((b) => a === b || beats(a.c, b.c)));
    if (best.length) return best[0].f;
    const top = can.filter((a) => !can.some((b) => beats(b.c, a.c))), own = top.filter((x) => from.includes(x.f));
    // À égalité, une fonction ordinaire passe avant un modèle.
    if (own.length === 1) return own[0].f;
    if (top[0].f.lib && !top[0].f.rec) return top[0].f;
    throw faultAt(p, `« ${n} » existe en plusieurs versions qui conviennent toutes (${args.map((a) => show(plain(a.t))).join(', ')}) : précisez le type, par exemple avec (int)`);
  }
  private forms(l: Fn[]) { const s = [...new Set(l.map((f) => `(${f.ps.map((q) => show(q.t.k === 'ref' ? plain(q.t.to) : q.t) + (q.n ? ` ${q.n}` : '')).join(', ')})`))]; return s.slice(0, 4).join(' ou ') + (s.length > 4 ? '…' : ''); }
  /** Valeurs passées à une fonction, avec celles par défaut. */
  private pass(f: Fn, args: V[], p: Tok): X[] {
    const l = f.ps.map((q, i) => {
      if (i < args.length) return this.param(args[i], q.t);
      // Une valeur par défaut ne voit pas les variables de la fonction qui appelle.
      const s = this.scopes, was = this.fn;
      this.scopes = []; this.fn = f.rec ? { ...f, stat: true } : undefined;
      try { const v = this.ex(q.def!); return this.param(v.p.k === 'num' ? v : { ...v, p }, q.t); } finally { this.scopes = s; this.fn = was; }
    });
    for (const a of args.slice(f.ps.length)) l.push(this.extra(a));
    return l;
  }
  private param(a: V, t: T): X {
    const v = this.conv(a, t);
    // Un objet passé par valeur : sa classe peut avoir écrit sa propre façon de se copier.
    if (t.k === 'rec' && a.lv) { const c = this.copier(t); if (c) { const b = this.temp(t); return { o: 'seq', l: [this.ctorCall(b, recOf(t), [a], a.p, [c]), b] }; } }
    return v.x;
  }
  private copier(t: Rec): Fn | undefined { const r = recOf(t); return r.fns.find((f) => f.n === r.n && f.ps.length === 1 && f.ps[0].t.k === 'ref' && same(f.ps[0].t.to, r) && !!f.body); }
  /** Valeur passée à une fonction qui en accepte un nombre quelconque, comme printf. */
  private extra(a: V): X {
    const v = this.rv(a);
    if (v.t.k === 'rec') throw faultAt(a.p, v.t.n.startsWith('String') ? 'Ajoutez .c_str() après ce String' : 'Cette valeur ne peut pas être affichée ainsi');
    if (v.t.k === 'void') throw this.cannot(v.t, this.num.int, a.p);
    return v.t.k === 'num' ? cvt(v.t.r, v.t.n === 'float' ? this.num.double.r : this.promote(v.t).r, v.x) : v.x;
  }
  private result(f: { ret: T }, x: X, p: Tok): V {
    if (f.ret.k === 'ref') return { t: f.ret.to, lv: true, x, p };
    if (f.ret.k === 'rec') { const a = this.temp(f.ret); return { t: f.ret, lv: false, x: { o: 'cp', a, b: x, n: this.size(f.ret), p }, p }; }
    return { t: plain(f.ret), lv: false, x, p };
  }
  private invoke(f: Fn, self: V | undefined, args: V[], p: Tok): V {
    if (!f.body && !f.lib) throw faultAt(p, `« ${f.n} » est annoncée, mais jamais écrite`);
    if (f.priv && this.fn?.rec !== f.rec && !this.fn?.lib) throw faultAt(p, `« ${f.n} » est privée : seules les fonctions de « ${f.rec!.n} » peuvent l’appeler`);
    if (f.ret.k === 'auto') this.deduce(f);
    if (f.lib && !p.f) this.advise(f, args, p);
    const l = this.pass(f, args, p);
    if (f.rec && !f.stat) { if (!self || self.raw) throw faultAt(p, `« ${f.n} » s’appelle sur un objet`); if (self.s) self.s.set = true; l.unshift(self.x); }
    return this.result(f, { o: 'call', f, l, p }, p);
  }
  /** Constructeur `r(args)` sur la place `a`. */
  private ctorCall(a: X, r: Rec, args: V[], p: Tok, l = r.fns.filter((f) => f.n === r.n)): X {
    const f = this.pick(l, args, p, r.n);
    if (f.priv && this.fn?.rec !== r) throw faultAt(p, `« ${r.n} » ne peut pas se créer ainsi : son constructeur est privé`);
    if (f.lib && !p.f) this.advise(f, args, p);
    return { o: 'call', f, l: [a, ...this.pass(f, args, p)], p };
  }
  /** Conseils sur l'emploi d'une fonction de la carte ou d'une bibliothèque. */
  private advise(f: Fn, args: V[], p: Tok) {
    const n = f.rec ? `${f.rec.n}.${f.n}` : f.n, c = (i: number) => { const v = args[i]; if (!v || v.list || v.fns) return undefined; const x = v.lv ? (v.c === undefined ? undefined : v.c) : v.x.o === 'num' ? v.x.v : undefined; return x === undefined ? undefined : Number(x); };
    if (f.rest) { const i = f.ps.length - 1; if (args[i]?.lit !== undefined) this.format(args[i].lit!, args.slice(i + 1), p); }
    if (n === 'analogWrite' && (c(1) ?? 0) > 255) this.note(args[1].p, `analogWrite accepte de 0 à 255 : ${c(1)} est trop grand`);
    if (n === 'digitalWrite' && (c(1) ?? 0) > 1) this.note(args[1].p, 'digitalWrite n’accepte que HIGH ou LOW. Pour une valeur de 0 à 255, utilisez analogWrite');
    if (n === 'pinMode' && args[1]?.t.k === 'num' && args[1].p.v === 'HIGH') this.note(args[1].p, 'pinMode attend INPUT, OUTPUT ou INPUT_PULLUP');
    if (n === 'delay' && (c(0) ?? 0) < 0) this.note(args[0].p, 'Une durée ne peut pas être négative : elle deviendrait énorme');
  }
  /** Compare un format de printf aux valeurs données. */
  private format(s: string, args: V[], p: Tok) {
    let i = 0;
    for (const m of s.matchAll(/%[-+ #0]*(\*|\d+)?(?:\.(\*|\d+))?(hh|h|ll|l|z|t|j)?([a-zA-Z%])/g)) {
      if (m[4] === '%') continue;
      if ((m[1] === '*' || m[2] === '*') && !this.g.esp) { this.note(p, `Sur cette carte, « ${m[0]} » ne s’affiche pas : écrivez la largeur en chiffres`); return; }
      if (m[1] === '*') i++;
      if (m[2] === '*') i++;
      const a = args[i++];
      if (!a) { this.note(p, `Il manque une valeur pour « ${m[0]} »`); return; }
      const v = this.rv(a), t = v.t, w = /[diuxXoc]/.test(m[4]), f = /[feEgG]/.test(m[4]);
      if (f && !this.g.esp) { this.note(a.p, 'Sur cette carte, %f affiche « ? » : convertissez d’abord avec dtostrf(…), ou utilisez Serial.print(valeur, 2)'); continue; }
      if (w && t.k === 'ptr') this.note(a.p, `« ${m[0]} » attend un nombre : pour un texte, écrivez %s`);
      else if (w && t.k === 'num' && isFloat(t.r)) this.note(a.p, `« ${m[0]} » attend un entier : ${this.g.esp ? 'pour un nombre à virgule, écrivez %f' : 'convertissez avec (int)'}`);
      else if (f && t.k === 'num' && !isFloat(t.r)) this.note(a.p, `« ${m[0]} » attend un nombre à virgule : pour un entier, écrivez %d`);
      else if (m[4] === 's' && t.k !== 'ptr') this.note(a.p, '« %s » attend un texte : pour un entier, écrivez %d');
      else if (w && t.k === 'num') { const big = SIZE[this.promote(t).r], got = m[3] === 'll' ? 8 : m[3] === 'l' ? 4 : this.g.int; if (big > got) this.note(a.p, `« ${m[0]} » attend un int : pour « ${show(t)} », écrivez %${big > 4 ? 'll' : 'l'}${m[4]}`); else if (big < got) this.note(a.p, `« ${m[0]} » attend un ${got === 8 ? 'long long' : 'long'} : écrivez %${m[4]}`); }
    }
    if (i < args.length) this.note(args[i].p, 'Cette valeur n’est pas affichée : il manque un % dans le texte');
  }

  /* ── Construction des objets ── */
  /** Structure simple, sans constructeur : une liste entre accolades la remplit champ par champ. */
  private aggregate(t: Rec) { const r = recOf(t); return !r.fns.some((f) => f.n === r.n) && !r.base; }
  /** Faut-il exécuter quelque chose pour créer cet objet ? */
  private active(t: T): boolean { if (t.k === 'arr') return this.active(t.of); if (t.k !== 'rec') return false; const r = recOf(t); return r.fns.some((f) => f.n === r.n) || (!!r.base && this.active(r.base)) || r.fields.some((f) => f.init || this.active(f.t)); }
  /** Constructeur sans valeur, écrit ou déduit des champs. */
  private maker(r: Rec): Fn {
    let f = this.makers.get(r);
    if (!f) this.makers.set(r, f = { n: r.n, ret: VOID, ps: [], rest: false, p: r.p, rec: r, stat: false, expl: false, lib: r.lib, inits: [], id: -1, body: { k: 'block', l: [], p: r.p, end: r.p } });
    return f;
  }
  /** Crée un objet sans valeur donnée. */
  private build(a: X, t: T, p: Tok, out: X[]) {
    if (!this.active(t)) return;
    if (t.k === 'arr') { const n = this.count(t), c: X[] = []; this.build(num(0), n.of, p, c); const f = c[0] as X & { o: 'call' }; out.push({ o: 'rep', a, n: num(n.n), size: this.size(n.of), f: { ...f, l: f.l.slice(1) }, i: this.slot(this.num.ulong) }); return; }
    const r = recOf(t as Rec);
    out.push(r.fns.some((f) => f.n === r.n) ? this.ctorCall(a, r, [], p) : { o: 'call', f: this.maker(r), l: [a], p });
  }
  /** Tableau à plusieurs dimensions, vu comme une seule suite de cases. */
  private count(t: Arr): { of: T; n: number } { return t.of.k === 'arr' ? { of: this.count(t.of).of, n: t.n * this.count(t.of).n } : { of: t.of, n: t.n }; }

  /** Donne sa première valeur à la place `a`. `stat` : place fixe, déjà à zéro. */
  private fill(a: X, t: T, e: Ex | undefined, stat: boolean, out: X[]) {
    if (!e) { this.build(a, t, this.fn?.p ?? { k: 'end', v: '', line: 1, col: 1, len: 1, f: 0, sp: false, bol: false }, out); return; }
    const p = e.p;
    if (t.k === 'arr') {
      const ch = isNum(t.of) && t.of.r > B1 && SIZE[t.of.r] === 1, one = e.k === 'list' && e.l.length === 1 && e.l[0].x.k === 'str' ? e.l[0].x : e;
      if (one.k === 'str' && ch) {
        if (t.n < 0) t.n = one.v.length + 1;
        if (one.v.length + 1 > t.n) throw faultAt(p, `Ce texte est trop long : ${many(one.v.length, 'caractère')} et un zéro final, pour un tableau de ${many(t.n, 'case')}`);
        if (stat && a.o === 'num') { for (let i = 0; i < one.v.length; i++) this.mem[(a.v as number) + i] = one.v.charCodeAt(i); return; }
        const n = one.v.length + 1;
        if (n < t.n) out.push({ o: 'zero', a: shift(a, n, this.pr), n: num(t.n - n) });
        out.push({ o: 'cp', a, b: num(this.text(one.v, !!one.flash || !!this.g.esp, p)), n });
        return;
      }
      if (e.k !== 'list') throw faultAt(p, 'Un tableau se remplit avec une liste entre accolades : { 1, 2, 3 }');
      const flat = t.of.k === 'arr' && e.l.every((x) => x.x.k !== 'list' && x.x.k !== 'str'), of = flat ? this.count(t).of : t.of;
      if (t.n < 0) t.n = flat ? Math.ceil(e.l.length / this.count(t.of as Arr).n) : e.l.length;
      const total = flat ? this.count(t).n : t.n, size = this.size(of, p);
      if (e.l.length > total) throw faultAt(e.l[total].x.p, `Il y a trop de valeurs : ce tableau n’a que ${many(total, 'case')}`);
      if (!stat && e.l.length * size < this.size(t) + 1 && !this.active(of)) out.push({ o: 'zero', a, n: num(this.size(t)) });
      e.l.forEach((x, i) => this.fill(shift(a, i * size, this.pr), of, x.x, stat, out));
      if (e.l.length < total && this.active(of)) for (let i = e.l.length; i < total; i++) this.build(shift(a, i * size, this.pr), of, p, out);
      return;
    }
    if (t.k === 'rec') {
      const r = recOf(t);
      if (e.k === 'list' && this.aggregate(r)) {
        const fs = r.fields, by = e.l.some((x) => x.n);
        if (!by && e.l.length > (r.union ? 1 : fs.length)) throw faultAt(e.l[fs.length].x.p, `Il y a trop de valeurs : « ${r.n} » n’a que ${many(fs.length, 'champ')}`);
        const done = new Set<unknown>();
        if (!stat) out.push({ o: 'zero', a, n: num(this.size(r)) });
        e.l.forEach((x, i) => { const f = x.n ? fs.find((q) => q.n === x.n) : fs[i]; if (!f) throw faultAt(x.x.p, `« ${r.n} » n’a pas de champ « ${x.n} »`); done.add(f); this.fill(shift(a, f.off, this.pr), f.t, x.x, true && stat, out); });
        for (const f of fs) if (!done.has(f)) this.init(shift(a, f.off, this.pr), f.t, f.init, stat, out, p);
        return;
      }
      if (e.k === 'list') { this.create(a, r, e.l.map((x) => this.ex(x.x)), p, out); return; }
      const v = this.ex(e);
      // « Truc t = Truc(3); » crée l'objet directement à sa place.
      if (!v.lv && v.t.k === 'rec' && same(v.t, r) && v.x.o === 'seq' && v.x.l.length === 2 && v.x.l[0].o === 'call' && v.x.l[0].l[0] === v.x.l[1]) { const c = v.x.l[0]; out.push({ ...c, l: [a, ...c.l.slice(1)] }); return; }
      const c = this.conv(v, r), k = v.lv ? this.copier(r) : undefined;
      out.push(k ? this.ctorCall(a, r, [v], p, [k]) : { o: 'cp', a, b: c.x, n: this.size(r), p });
      return;
    }
    const v = this.conv(e.k === 'list' ? this.listOf(e) : this.ex(e), t), r = this.repr(t);
    if (stat && a.o === 'num' && v.x.o === 'num') { this.store(r, a.v as number, v.x.v); return; }
    out.push({ o: 'st', r, a, v: v.x, p });
  }
  /** Objet créé avec les valeurs `args`. */
  private create(a: X, r: Rec, args: V[], p: Tok, out: X[]) {
    if (!args.length) { if (!this.active(r)) out.push({ o: 'zero', a, n: num(this.size(r)) }); else this.build(a, r, p, out); return; }
    if (args.length === 1 && !args[0].list && !args[0].fns && this.derived(args[0].t, r) && !this.copier(r)) { out.push({ o: 'cp', a, b: this.conv(args[0], r).x, n: this.size(r), p }); return; }
    if (!r.fns.some((f) => f.n === r.n)) throw faultAt(p, `« ${r.n} » n’a pas de constructeur : utilisez des accolades { }`);
    out.push(this.ctorCall(a, r, args, p));
  }
  private init(a: X, t: T, i: Init | undefined, stat: boolean, out: X[], p: Tok) {
    if (!i) { if (this.active(t)) this.build(a, t, p, out); return; }
    if (i.k === 'eq') { this.fill(a, t, i.x, stat, out); return; }
    if (t.k === 'rec') { this.create(a, recOf(t), i.l.map((x) => this.ex(x)), p, out); return; }
    if (i.l.length > 1) throw faultAt(p, 'Une seule valeur est attendue ici');
    if (i.l.length) this.fill(a, t, i.l[0], stat, out); else if (!stat) out.push({ o: 'zero', a, n: num(this.size(t)) });
  }
  private store(r: number, a: number, v: Val) {
    const d = this.view, n = v as number;
    switch (SIZE[r]) {
      case 1: d.setUint8(a, n); break;
      case 2: d.setUint16(a, n, true); break;
      case 4: if (isFloat(r)) d.setFloat32(a, n, true); else d.setUint32(a, n, true); break;
      default: if (isFloat(r)) d.setFloat64(a, n, true); else d.setBigInt64(a, v as bigint, true);
    }
  }

  /* ── Expressions ── */
  private listOf(e: Ex & { k: 'list' }): V { return { t: VOID, lv: false, x: num(0), p: e.p, list: e }; }
  private ex(e: Ex): V {
    const p = e.p;
    switch (e.k) {
      case 'num': return { t: e.t, lv: false, x: num(e.v), p };
      case 'str': return { t: { k: 'arr', of: constant(this.num.char), n: e.v.length + 1 }, lv: true, x: num(this.text(e.v, !!e.flash, p)), p, lit: e.v };
      case 'nil': return { t: this.nul, lv: false, x: num(0), p, nil: true };
      case 'id': return this.name(e.n, p, false, e.glob);
      case 'this': { const s = this.self(p); if (!s) throw faultAt(p, '« this » n’a de sens que dans une fonction d’une classe'); return { t: ptr(s.t), lv: false, x: s.x, p }; }
      case 'scope': return this.scope(e);
      case 'list': return this.listOf(e);
      case 'un': return this.unary(e);
      case 'post': return this.step(this.ex(e.x), e.f, true, p);
      case 'bin': return this.binary(e);
      case 'set': return this.assign(e);
      case 'if': return this.either(e);
      case 'call': return this.call(e);
      case 'idx': return this.index(e);
      case 'dot': {
        const o = this.object(e), m = this.member(o, e.n, p);
        if (m) return m;
        throw this.noMember(o.t as Rec, e.n, p);
      }
      case 'cast': return this.cast(e.t, this.ex(e.x), p);
      case 'make': return this.make(e);
      case 'size': {
        if (e.t) this.fix(e.t);
        const n = this.frame, t = e.t ?? this.ex(e.x!).t;
        this.frame = n;
        return { t: this.num.uint, lv: false, x: num(this.size(t.k === 'ref' ? t.to : t, p)), p };
      }
      case 'new': return this.alloc(e);
      case 'del': {
        const v = this.rv(this.ex(e.x));
        if (v.t.k !== 'ptr') throw faultAt(e.x.p, '« delete » attend l’adresse donnée par « new »');
        const d = v.t.to.k === 'rec' ? this.dtor(v.t.to) : undefined, a = this.temp(v.t), l: X[] = [{ o: 'st', r: this.pr, a, v: v.x }], at: X = { o: 'ld', r: this.pr, a };
        if (d) l.push({ o: 'if', c: cvt(this.pr, B1, at), a: { o: 'call', f: d, l: [at], p }, b: { o: 'seq', l: [] } });
        l.push({ o: 'call', f: this.lib('free'), l: [at], p });
        return { t: VOID, lv: false, x: { o: 'seq', l }, p };
      }
      case 'fn': { const f = e.f; f.sees ??= new Set(this.scopes.flatMap((s) => [...s.m.keys()])); this.signature(f); if (f.ret.k === 'auto') this.deduce(f); return { t: VOID, lv: false, x: num(0), p, fns: [f] }; }
    }
  }
  private lib(n: string): Fn { const s = this.glob.get(n); if (s?.k !== 'fn') throw new Error(n); return s.l.find((f) => f.lib) ?? s.l[0]; }
  private scope(e: Ex & { k: 'scope' }): V {
    const { t, p, n } = e;
    if (t.k === 'num' && t.en) { const c = t.en.l.find((x) => x.n === n); if (!c) throw faultAt(p, `« ${t.en.n} » ne contient pas « ${n} »${this.hint(n, t.en.l.map((x) => x.n))}`); return { t, lv: false, x: num(c.v ?? 0), p }; }
    if (t.k !== 'rec') throw faultAt(p, `« ${e.c} » n’est ni une classe ni une énumération`);
    const s = this.self(p), m = this.member(s && this.derived(s.t, t) ? { ...s, t } : { t, lv: false, x: num(0), p, raw: true }, n, p);
    if (!m) throw this.noMember(t, n, p);
    return m;
  }
  private hint(n: string, l: Iterable<string>) { const k = nearest(n, l); return k ? `. Vouliez-vous écrire « ${k} » ?` : ''; }
  private noMember(t: Rec, n: string, p: Tok): Fault {
    const l: string[] = [];
    for (let r: Rec | undefined = recOf(t); r; r = r.base && recOf(r.base as Rec)) l.push(...r.fields.map((f) => f.n), ...r.fns.map((f) => f.n).filter((x) => /^\w+$/.test(x) && x !== r!.n));
    if (n === 'printf' && !this.g.esp && t.n === 'HardwareSerial') return faultAt(p, 'Serial.printf n’existe pas sur cette carte : préparez le texte avec sprintf(texte, …), puis Serial.print(texte)');
    return faultAt(p, `« ${show(plain(t))} » n’a rien qui s’appelle « ${n} »${this.hint(n, new Set(l.filter((x) => !x.startsWith('_'))))}`);
  }
  /** Objet à gauche d'un point ou d'une flèche. */
  private object(e: Ex & { k: 'dot' }): V {
    const o = this.ex(e.x), p = e.x.p;
    if (o.fns) throw faultAt(p, `« ${o.fns[0].n} » est une fonction : ajoutez des parenthèses pour l’appeler`);
    if (o.t.k === 'ptr' && o.t.to.k === 'rec') {
      if (!e.arrow) throw faultAt(p, `« ${'n' in e.x ? e.x.n : 'Ceci'} » est une adresse : écrivez une flèche -> au lieu du point`);
      if (!recOf(o.t.to).done) throw faultAt(p, `« ${o.t.to.n} » n’est pas décrit`);
      return { t: o.t.to, lv: true, x: this.rv(o).x, p };
    }
    if (o.t.k === 'rec') { if (e.arrow) throw faultAt(p, 'Écrivez un point au lieu de la flèche ->'); return o; }
    const v = e.x.k === 'id' ? `« ${e.x.n} »` : 'Cette valeur';
    throw faultAt(p, `${v} ${o.t.k === 'void' ? 'ne renvoie rien' : `est de type « ${show(plain(o.t))} »`} : on ne peut pas écrire « .${e.n} » après${isNum(o.t) && /^(length|toInt|indexOf|substring|equals|trim)$/.test(e.n) ? ', seulement après un String' : ''}`);
  }

  private int(v: V, what: string): V { const a = this.rv(v); if (a.t.k === 'num' && !isFloat(a.t.r)) return a; if (a.t.k === 'rec' && this.outOf(a.t, this.num.int, false)) return this.conv(a, this.num.int); throw faultAt(v.p, `${what} : il faut un nombre entier${a.t.k === 'num' ? `, et non « ${show(a.t)} »` : ''}`); }
  private index(e: Ex & { k: 'idx' }): V {
    const a = this.ex(e.x), p = e.p;
    if (!a.fns && a.t.k === 'rec') { const l = this.methods(a.t, 'operator[]'); if (!l.length) throw faultAt(p, `« ${show(plain(a.t))} » n’est pas un tableau`); const i = [this.ex(e.i)]; return this.invoke(this.pick(l, i, p, '[ ]', a), a, i, p); }
    if (!a.fns && a.t.k === 'arr') {
      const i = this.int(this.ex(e.i), 'Numéro de case'), size = this.size(a.t.of, p), n = a.t.n, name = e.x.k === 'id' ? e.x.n : e.x.k === 'dot' ? e.x.n : '';
      if (i.x.o === 'num') {
        const k = Number(i.x.v);
        if (k >= 0 && k < n) return { t: a.t.of, lv: true, x: shift(a.x, k * size, this.pr), p: e.x.p, c: undefined, s: a.s };
        if (a.lit === undefined && n >= 0) this.note(e.i.p, `${name ? `Le tableau « ${name} »` : 'Ce tableau'} a ${many(n, 'case')}, numérotée${n > 1 ? 's' : ''} de 0 à ${n - 1} : la case ${k} n’existe pas`);
      }
      return { t: a.t.of, lv: true, x: { o: 'idx', a: a.x, i: isWide((i.t as Num).r) ? cvt((i.t as Num).r, this.num.long.r, i.x) : i.x, n, size, name, p }, p: e.x.p, s: a.s };
    }
    const v = this.rv(a);
    if (v.t.k !== 'ptr' || v.t.to.k === 'void' || v.t.to.k === 'fn') throw faultAt(e.x.p, e.x.k === 'id' ? `« ${e.x.n} » n’est pas un tableau` : 'Ceci n’est pas un tableau');
    const i = this.int(this.ex(e.i), 'Numéro de case');
    return { t: v.t.to, lv: true, x: this.add(v.x, i, this.size(v.t.to, p)), p: e.x.p, s: v.s?.flash ? v.s : undefined };
  }
  /** Adresse `a` + `i` cases de `size` octets. */
  private add(a: X, i: V, size: number, f = ADD): X {
    const r = (i.t as Num).r, k = cvt(r, isWide(r) ? U32 : r, i.x);
    if (k.o === 'num' && f === ADD) return shift(a, Number(k.v) * size, this.pr);
    return two(f, this.pr, a, two(MUL, this.pr, cvt(r, this.pr, k), num(size)));
  }
  private writable(v: V, p: Tok, what = 'donner de valeur à') {
    if (v.fns) throw faultAt(p, `« ${v.fns[0].n} » est une fonction : elle ne peut pas recevoir de valeur`);
    if (v.t.k === 'arr') throw faultAt(p, 'Un tableau entier ne reçoit pas de valeur : remplissez ses cases une par une');
    if (!v.lv) throw faultAt(p, `On ne peut pas ${what} cette expression`);
    if (v.t.cst) throw faultAt(p, `${v.s ? `« ${v.s.n} »` : 'Cette valeur'} est une constante : elle ne peut pas changer`);
    if (v.s) v.s.set = true;
  }
  private unary(e: Ex & { k: 'un' }): V {
    const p = e.p, f = e.f;
    if (f === '++' || f === '--') return this.step(this.ex(e.x), f, false, p);
    if (f === '&') {
      // « &t[n] », juste après la dernière case, est permis.
      const v = this.ex(e.x);
      if (v.fns) { if (v.self) throw faultAt(p, 'Adresse d’une fonction d’un objet : l’application ne sait pas l’exécuter'); return v; }
      if (!v.lv) throw faultAt(p, 'Seule une variable a une adresse');
      if (v.s) v.s.set = true;
      return { t: ptr(v.t), lv: false, x: v.x.o === 'idx' ? { ...v.x, n: v.x.n + 1 } : v.x, p };
    }
    const v = this.ex(e.x);
    if (f === '!') { if (!v.fns && v.t.k === 'rec') { const l = this.methods(v.t, 'operator!'); if (l.length) return this.invoke(l[0], v, [], p); } return { t: this.num.bool, lv: false, x: una(NOT, B1, this.truth(v)), p }; }
    if (!v.fns && v.t.k === 'rec') { const l = this.methods(v.t, `operator${f}`).filter((x) => !x.ps.length); if (l.length) return this.invoke(l[0], v, [], p); }
    const a = this.rv(v);
    if (f === '*') {
      if (a.t.k !== 'ptr') throw faultAt(p, 'Cette étoile * lit une adresse : il faut un pointeur après elle');
      if (a.t.to.k === 'fn') return a;
      if (a.t.to.k === 'void') throw faultAt(p, 'Cette adresse n’a pas de type : convertissez-la, par exemple avec (byte*)');
      return { t: a.t.to, lv: true, x: a.x, p, s: v.s?.flash ? v.s : undefined };
    }
    if (a.t.k !== 'num') throw faultAt(p, `« ${f} » s’applique à un nombre`);
    if (f === '~' && isFloat(a.t.r)) throw faultAt(p, '« ~ » s’applique à un nombre entier');
    const t = isFloat(a.t.r) ? a.t : this.promote(a.t), x = cvt(a.t.r, t.r, a.x);
    return { t, lv: false, x: f === '-' ? una(NEG, t.r, x) : f === '~' ? una(INV, t.r, x) : x, p };
  }
  private step(v: V, f: string, post: boolean, p: Tok): V {
    if (!v.fns && v.t.k === 'rec') { const l = this.methods(v.t, `operator${f}`); if (l.length) { const g = l.find((x) => x.ps.length === Number(post)) ?? l[0]; return this.invoke(g, v, g.ps.length ? [{ t: this.num.int, lv: false, x: num(0), p }] : [], p); } }
    const s = v.s;
    if (s?.loc && !s.set && v.x.o === 'loc') this.rv(v);
    this.writable(v, p, 'modifier');
    if (v.t.k !== 'num' && v.t.k !== 'ptr') throw faultAt(p, `« ${f} » s’applique à un nombre`);
    if (v.t.k === 'num' && v.t.en) throw faultAt(p, `« ${f} » ne s’applique pas à une énumération : écrivez x = (${show(plain(v.t))})(x + 1)`);
    const r = this.repr(v.t), d = (v.t.k === 'ptr' ? this.size(v.t.to, p) : 1) * (f === '++' ? 1 : -1);
    return { t: plain(v.t), lv: false, x: { o: 'inc', r, a: v.x, d: isWide(r) ? BigInt(d) : d, post, p }, p };
  }
  /** Opération entre objets, écrite dans leur classe ou à côté. */
  private overload(f: string, a: V, b: V, p: Tok): V | undefined {
    if (a.fns || b.fns || (a.t.k !== 'rec' && b.t.k !== 'rec')) return undefined;
    const n = `operator${f}`, own = this.versions(this.methods(a.t, n), [b]), s = this.glob.get(n), free = s?.k === 'fn' ? this.versions(s.l, [a, b]) : [];
    if (!own.length && !free.length) return undefined;
    // Les fonctions de la classe se comparent aux autres comme si l'objet était leur première valeur.
    const score = (g: Fn, l: V[]) => l.map((x, i) => (g.ps[i] ? this.cost(x, g.ps[i].t) : Infinity));
    const all = [...own.filter((g) => g.ps.length === 1).map((g) => ({ g, own: true, c: [a.t.cst && !g.cst ? Infinity : 0, ...score(g, [b])] })), ...free.filter((g) => g.ps.length === 2).map((g) => ({ g, own: false, c: score(g, [a, b]) }))].filter((x) => x.c.every((y) => y < Infinity));
    if (!all.length) return undefined;
    const beats = (x: number[], y: number[]) => x.every((z, i) => z <= y[i]) && x.some((z, i) => z < y[i]);
    const best = all.find((x) => all.every((y) => x === y || beats(x.c, y.c))) ?? all.find((x) => !all.some((y) => beats(y.c, x.c)))!;
    return best.own ? this.invoke(best.g, a, [b], p) : this.invoke(best.g, undefined, [a, b], p);
  }
  private binary(e: Ex & { k: 'bin' }): V {
    const { f, p } = e;
    if (f === ',') { const a = this.ex(e.a), b = this.ex(e.b); if (!a.fns && a.x.o === 'num') this.note(p, 'Cette virgule ne garde que la dernière valeur. Un nombre à virgule s’écrit avec un point : 3.5'); return { ...b, c: undefined, x: b.fns ? b.x : { o: 'seq', l: [a.lv ? num(0) : a.x, b.x] } }; }
    if (f === '&&' || f === '||') {
      const a = this.truth(this.ex(e.a)), b = this.truth(this.ex(e.b));
      return { t: this.num.bool, lv: false, x: a.o === 'num' && b.o === 'num' ? num(Number(f === '&&' ? a.v && b.v : a.v || b.v)) : { o: f === '&&' ? 'and' : 'or', a, b }, p };
    }
    return this.arith(f, this.ex(e.a), this.ex(e.b), p);
  }
  private arith(f: string, l: V, r: V, p: Tok): V {
    const own = this.overload(f, l, r, p);
    if (own) return own;
    for (const v of [l, r]) if (v.fns && !v.self) throw faultAt(v.p, `« ${v.fns[0].n} » est une fonction : ajoutez des parenthèses pour l’appeler`);
    let a = this.rv(l), b = this.rv(r);
    if (a.t.k === 'rec') { const o = this.outOf(a.t, this.num.int, false); if (o) a = this.rv(this.invoke(o, l, [], p)); }
    if (b.t.k === 'rec') { const o = this.outOf(b.t, this.num.int, false); if (o) b = this.rv(this.invoke(o, r, [], p)); }
    const S = REL[f], bad = (v: V) => (v.t.k === 'void' ? faultAt(v.p, 'Cette fonction ne renvoie aucune valeur (void)') : faultAt(p, `« ${f} » ne s’applique pas entre « ${show(l.lit !== undefined ? a.t : plain(l.t))} » et « ${show(r.lit !== undefined ? b.t : plain(r.t))} »`));
    if (a.t.k === 'ptr' || b.t.k === 'ptr') {
      if (S !== undefined) {
        const q = a.t.k === 'ptr' ? a : b, o = q === a ? b : a;
        if (l.lit !== undefined || r.lit !== undefined) { if (o.t.k === 'ptr') this.note(p, 'Deux textes char* ne se comparent pas ainsi : utilisez strcmp(a, b) == 0, ou des String'); else throw faultAt(p, 'Un texte ne se compare pas à un nombre. Pour un seul caractère, utilisez des apostrophes : \'A\''); }
        if (o.t.k !== 'ptr' && !(o.x.o === 'num' && o.x.v == 0)) throw bad(o);
        return { t: this.num.bool, lv: false, x: rel(S, a.t.k === 'num' ? cvt(a.t.r, this.pr, a.x) : a.x, b.t.k === 'num' ? cvt(b.t.r, this.pr, b.x) : b.x), p };
      }
      const text = (t: T) => t.k === 'ptr' && isNum(t.to) && t.to.n === 'char';
      if (f === '+' || f === '-') {
        if (a.t.k === 'ptr' && b.t.k === 'num' && !isFloat(b.t.r)) { if (l.lit !== undefined && f === '+') this.note(p, 'Un texte entre guillemets ne s’assemble pas avec + : écrivez String("…") + …'); return { t: a.t, lv: false, x: this.add(a.x, b, this.size(a.t.to.k === 'void' ? this.num.char : a.t.to, p), f === '+' ? ADD : SUB), p, s: l.s?.flash ? l.s : undefined }; }
        if (b.t.k === 'ptr' && a.t.k === 'num' && !isFloat(a.t.r) && f === '+') { if (r.lit !== undefined) this.note(p, 'Un nombre et un texte ne s’assemblent pas avec + : écrivez String(…) + "…"'); return { t: b.t, lv: false, x: this.add(b.x, a, this.size(b.t.to, p)), p }; }
        if (a.t.k === 'ptr' && b.t.k === 'ptr' && f === '-') { const n = this.size(a.t.to, p), d = two(SUB, this.num.int.r, cvt(this.pr, this.num.int.r, a.x), cvt(this.pr, this.num.int.r, b.x)); return { t: this.num.int, lv: false, x: n > 1 ? two(DIV, this.num.int.r, d, num(n)) : d, p }; }
        if (text(a.t) || text(b.t)) throw faultAt(p, 'Ces textes ne s’assemblent pas avec + : écrivez String("…") + …');
      }
      throw bad(a.t.k === 'ptr' ? b : a);
    }
    if (a.t.k !== 'num' || b.t.k !== 'num') {
      const str = [a, b].find((v) => v.t.k === 'rec' && v.t.n.startsWith('String'));
      if (str) throw faultAt(p, S !== undefined ? 'Un String ne se compare qu’à un texte : pour un nombre, utilisez .toInt()' : f === '+' ? 'Un String ne s’assemble pas avec cette valeur' : `« ${f} » ne s’applique pas à un String : utilisez .toInt() ou .toFloat()`);
      throw bad(a.t.k !== 'num' ? a : b);
    }
    if (a.t.en?.scoped || b.t.en?.scoped) { if (S !== undefined && same(a.t, b.t)) return { t: this.num.bool, lv: false, x: rel(S, a.x, b.x), p }; throw faultAt(p, `« ${show(a.t.en?.scoped ? a.t : b.t)} » ne se mélange pas avec un nombre : écrivez (int) devant`); }
    if (f === '<<' || f === '>>') {
      if (isFloat(a.t.r) || isFloat(b.t.r)) throw bad(a);
      const t = this.promote(a.t), k = isWide(b.t.r) ? cvt(b.t.r, U32, b.x) : b.x;
      if (k.o === 'num' && (Number(k.v) < 0 || Number(k.v) >= SIZE[t.r] * 8)) this.note(p, `Décalage de ${k.v} : « ${show(t)} » n’a que ${SIZE[t.r] * 8} bits. Écrivez 1UL au lieu de 1`);
      return { t, lv: false, x: two(f === '<<' ? SHL : SHR, t.r, cvt(a.t.r, t.r, a.x), k, p), p };
    }
    const t = this.common(a.t, b.t), x = cvt(a.t.r, t.r, a.x), y = cvt(b.t.r, t.r, b.x);
    if (S !== undefined) return { t: this.num.bool, lv: false, x: rel(S, x, y), p };
    const o = ARI[f];
    if (isFloat(t.r) && o !== ADD && o !== SUB && o !== MUL && o !== DIV) throw faultAt(p, f === '%' ? '% ne s’utilise qu’avec des nombres entiers : pour des nombres à virgule, écrivez fmod(a, b)' : `« ${f} » ne s’utilise qu’avec des nombres entiers`);
    if (y.o === 'num' && y.v == 0 && (o === DIV || o === MOD) && !isFloat(t.r)) throw faultAt(p, 'Division par zéro');
    const z = two(o, t.r, x, y, p);
    if (z.o === 'num' && x.o === 'num' && y.o === 'num' && !p.f && !isFloat(t.r)) this.exact(f, t, x.v, y.v, z.v, p);
    return { t, lv: false, x: z, p };
  }
  /** Calcul entre constantes : signale un résultat trop grand, ou une division qui perd tout. */
  private exact(f: string, t: Num, a: Val, b: Val, v: Val, p: Tok) {
    if (f === '/' && v == 0 && a != 0) this.note(p, `${a} / ${b} vaut 0 : entre deux entiers, la partie décimale est perdue. Écrivez ${a}.0 / ${b}`);
    if (isUnsigned(t.r) || !['+', '-', '*'].includes(f)) return;
    const x = bin(ARI[f], 7, BigInt(a), BigInt(b));
    if (x != v) this.note(p, `${a} ${f} ${b} = ${x} dépasse un « ${show(t)} » (${RANGE[t.r]?.[1] ?? ''} au plus) : écrivez ${a}L ${f} ${b}`);
  }
  private assign(e: Ex & { k: 'set' }): V {
    const { p, f } = e;
    // Une lettre d'un String se change par une fonction.
    if (e.a.k === 'idx') {
      const o = this.ex(e.a.x);
      if (!o.fns && o.t.k === 'rec' && this.methods(o.t, 'setCharAt').length) {
        const i = this.ex(e.a.i), g = this.methods(o.t, 'setCharAt'), v = f === '=' ? this.ex(e.b) : this.arith(f.slice(0, -1), this.index(e.a), this.ex(e.b), p);
        this.writable(o, e.a.p);
        return this.invoke(this.pick(g, [i, v], p, '[ ]', o), o, [i, v], p);
      }
    }
    const a = this.ex(e.a);
    if (!a.fns && a.t.k === 'rec') {
      const l = this.methods(a.t, `operator${f}`);
      // Un objet renvoyé par une fonction peut recevoir une valeur si sa classe le prévoit : EEPROM[3] = 7.
      if (a.lv || a.t.cst || !l.length || a.t.n === 'String') this.writable(a, e.a.p);
      const b = this.ex(e.b);
      if (l.length && (f !== '=' || b.list || b.fns || !this.derived(b.t, a.t))) { const g = l.length === 1 && f === '=' && this.cost(b, l[0].ps[0].t) === Infinity ? undefined : this.tryPick(l, b, a); if (g) return this.invoke(g, a, [b], p); if (f !== '=') { if (!b.list) this.rv(b); throw this.sum(a, b, f, p); } }
      if (f === '=') { const g = !b.list && !b.fns && this.derived(b.t, a.t) ? l.find((x) => x.ps[0].t.k === 'ref' && same(x.ps[0].t.to, a.t)) : undefined; if (g) return this.invoke(g, a, [b], p); return { t: a.t, lv: true, x: { o: 'cp', a: a.x, b: this.conv(b, plain(a.t), e.b.p).x, n: this.size(a.t), p }, p }; }
      const op = this.overload(f.slice(0, -1), a, b, p);
      if (!op) throw this.sum(a, b, f, p);
      return { t: a.t, lv: true, x: { o: 'cp', a: a.x, b: this.conv(op, plain(a.t)).x, n: this.size(a.t), p }, p };
    }
    if (f !== '=' && a.s?.loc && !a.s.set && a.x.o === 'loc') this.rv(a);
    this.writable(a, e.a.p);
    const r = this.repr(a.t), t = plain(a.t);
    if (f === '=') { const b = this.ex(e.b); return { t, lv: false, x: { o: 'st', r, a: a.x, v: this.conv(b, t, e.b.p).x, p }, p }; }
    const o = this.arith(f.slice(0, -1), { t, lv: false, x: { o: 'old' }, p: e.a.p }, this.ex(e.b), p), n = o.t.k === 'num' && t.k === 'num' ? this.turn(o, t, p) : this.conv(o, t, p);
    return { t, lv: false, x: { o: 'rmw', r, a: a.x, x: n.x, p }, p };
  }
  private tryPick(l: Fn[], b: V, a: V): Fn | undefined { return l.some((g) => this.cost(b, g.ps[0].t) < Infinity) ? this.pick(l, [b], b.p, '=', a) : undefined; }
  private sum(a: V, b: V, f: string, p: Tok): Fault { return a.t.k === 'rec' && a.t.n === 'String' ? faultAt(p, `Un String ne s’assemble pas avec « ${b.list ? '{…}' : show(plain(b.t))} »`) : faultAt(p, `« ${f} » ne s’applique pas à « ${show(plain(a.t))} »`); }
  private either(e: Ex & { k: 'if' }): V {
    const p = e.p, c = this.truth(this.ex(e.c)), a = this.ex(e.a), b = this.ex(e.b);
    if (a.t.k === 'void' && b.t.k === 'void' && !a.fns && !b.fns) return { t: VOID, lv: false, x: { o: 'if', c, a: a.x, b: b.x }, p };
    if (!a.fns && !b.fns && (a.t.k === 'rec' || b.t.k === 'rec')) {
      const t = plain(a.t.k === 'rec' && this.cost(b, a.t) < Infinity ? a.t : b.t), s = this.temp(t), n = this.size(t);
      return { t, lv: false, x: { o: 'if', c, a: { o: 'cp', a: s, b: this.conv(a, t).x, n }, b: { o: 'cp', a: s, b: this.conv(b, t).x, n } }, p };
    }
    const x = this.rv(a), y = this.rv(b);
    let t: T;
    if (x.t.k === 'num' && y.t.k === 'num') t = same(x.t, y.t) ? x.t : this.common(x.t, y.t);
    else if (x.t.k === 'ptr' && (y.nil || this.cost(b.fns ? y : b, x.t) < Infinity || (y.t.k === 'ptr' && same(plain(x.t.to), plain(y.t.to))))) t = y.t.k === 'ptr' && y.t.to.cst && !y.nil ? y.t : x.t;
    else if (y.t.k === 'ptr' && (x.nil || this.cost(a.fns ? x : a, y.t) < Infinity)) t = y.t;
    else throw faultAt(p, `Les deux valeurs doivent être du même genre : ici « ${show(x.t)} » et « ${show(y.t)} »`);
    const u = this.turn(x, t, a.p).x, w = this.turn(y, t, b.p).x;
    return { t: plain(t), lv: false, x: c.o === 'num' ? (c.v ? u : w) : { o: 'if', c, a: u, b: w }, p };
  }
  private call(e: Ex & { k: 'call' }): V {
    const p = e.p, g = e.f;
    if (g.k === 'id' && !this.local(g.n) && this.g.esp && (g.n === 'min' || g.n === 'max') && !(this.glob.get(g.n)?.k === 'fn' && (this.glob.get(g.n) as { l: Fn[] }).l.some((f) => !f.lib))) return this.least(e, g.n);
    const v = g.k === 'id' ? this.name(g.n, g.p, true, g.glob) : g.k === 'dot' ? this.callee(g) : this.ex(g), args = e.l.map((x) => this.ex(x));
    if (v.fns) {
      const f = this.pick(v.fns, args, g.p, v.fns[0].n, v.self?.raw ? undefined : v.self, e.given);
      return this.invoke(f, v.self, args, g.k === 'dot' ? g.p : p);
    }
    if (v.t.k === 'rec') { const l = this.methods(v.t, 'operator()'); if (l.length) return this.invoke(this.pick(l, args, p, '( )', v), v, args, p); }
    const a = this.rv(v);
    if (a.t.k !== 'ptr' || a.t.to.k !== 'fn') throw faultAt(g.p, `${g.k === 'id' ? `« ${g.n} »` : 'Ceci'} n’est pas une fonction${g.k === 'id' && v.s ? ` : c’est une variable${v.s.p.f ? '' : ` déclarée ligne ${v.s.p.line}`}` : ''}`);
    const t = a.t.to;
    if (args.length < t.args.length || (args.length > t.args.length && !t.rest)) throw faultAt(p, `Il faut ${many(t.args.length, 'valeur')}, et non ${args.length}`);
    return this.result(t, { o: 'via', x: a.x, l: args.map((x, i) => (i < t.args.length ? this.param(x, t.args[i]) : this.extra(x))), t, p }, p);
  }
  private callee(g: Ex & { k: 'dot' }): V {
    const o = this.object(g), m = this.member(o, g.n, g.p);
    if (!m) throw this.noMember(o.t as Rec, g.n, g.p);
    return m;
  }
  /** min et max de l'ESP32 : les deux valeurs doivent être du même type. */
  private least(e: Ex & { k: 'call' }, n: string): V {
    if (e.l.length !== 2) throw faultAt(e.p, `« ${n} » attend 2 valeurs. Il y en a ${e.l.length}`);
    const a = this.rv(this.ex(e.l[0])), b = this.rv(this.ex(e.l[1]));
    if (a.t.k !== 'num' || !same(a.t, b.t)) throw faultAt(e.p, `Sur ESP32, ${n}() attend deux valeurs du même type : ici « ${show(a.t)} » et « ${show(b.t)} ». Écrivez par exemple ${n}((long)a, (long)b)`);
    const r = this.repr(a.t), l: X[] = [], keep = (v: V): X => { if (v.x.o === 'num') return v.x; const s = this.temp(v.t); l.push({ o: 'st', r, a: s, v: v.x }); return { o: 'ld', r, a: s }; }, x = keep(a), y = keep(b);
    return { t: a.t, lv: false, x: { o: 'seq', l: [...l, { o: 'if', c: rel(n === 'min' ? REL['<'] : REL['>'], x, y), a: x, b: y }] }, p: e.p };
  }
  private cast(t: T, v: V, p: Tok): V {
    this.fix(t);
    if (t.k === 'void') return { t, lv: false, x: v.fns ? num(0) : { o: 'seq', l: [v.lv ? num(0) : v.x, { o: 'seq', l: [] }] }, p };
    if (t.k === 'ref') { if (!v.lv) throw faultAt(p, 'Conversion impossible'); return { t: t.to, lv: true, x: v.x, p }; }
    if (t.k === 'rec') return this.make({ k: 'make', t, l: [], p }, [v]);
    if (v.list || (v.fns && t.k === 'ptr' && t.to.k === 'fn')) return v.list || v.fns!.some((f) => same(this.fnT(f), (t as Ptr).to)) ? this.conv(v, t, p) : { ...this.rv(v), t, fns: undefined };
    const a = this.rv(v);
    if (a.t.k === 'rec') { const op = this.outOf(a.t, t, true); if (!op) throw this.cannot(a.t, t, v.p, v); return this.cast(t, this.invoke(op, v, [], p), p); }
    if (a.t.k === 'void') throw this.cannot(a.t, t, v.p);
    if (t.k === 'num') { const r = this.repr(a.t); if (a.lit !== undefined && !v.p.f) this.note(v.p, 'Ceci donne l’adresse du texte, et non sa valeur. Pour un nombre, utilisez atoi("…")'); return { t: plain(t), lv: false, x: cvt(r, t.r, a.x), p }; }
    if (t.k === 'ptr') return { t, lv: false, x: a.t.k === 'num' ? cvt(a.t.r, this.pr, a.x) : a.x, p, lit: a.lit };
    throw this.cannot(a.t, t, p);
  }
  private make(e: Ex & { k: 'make' }, given?: V[]): V {
    const { t, p } = e;
    if (t.k === 'rec') {
      const a = this.temp(t), l: X[] = [], r = recOf(t), one = e.l.length === 1 && e.l[0].k === 'list' ? e.l[0] : undefined;
      if (one) this.fill(a, r, one, false, l); else this.create(a, r, given ?? e.l.map((x) => this.ex(x)), p, l);
      return { t: r, lv: false, x: { o: 'seq', l: [...l, a] }, p };
    }
    if (e.l.length > 1) throw faultAt(p, 'Une seule valeur est attendue ici');
    if (!e.l.length) return { t: plain(t), lv: false, x: num(isWide(this.repr(t)) ? 0n : 0), p };
    return this.cast(t, this.ex(e.l[0]), p);
  }
  private alloc(e: Ex & { k: 'new' }): V {
    const { t, p } = e, a = this.temp(ptr(t)), at: X = { o: 'ld', r: this.pr, a }, size = this.size(t, p), u = this.num.uint;
    const n = e.n ? this.conv(this.int(this.ex(e.n), 'Nombre de cases'), u).x : undefined, l: X[] = [], keep = n && n.o !== 'num' ? this.temp(u) : undefined;
    if (keep) l.push({ o: 'st', r: u.r, a: keep, v: n! });
    const c: X | undefined = keep ? { o: 'ld', r: u.r, a: keep } : n;
    l.push({ o: 'st', r: this.pr, a, v: { o: 'call', f: this.lib('malloc'), l: [c ? two(MUL, u.r, c, num(size)) : num(size)], p } });
    if (c) { if (this.active(t)) { const m: X[] = []; this.build(num(0), t, p, m); const f = m[0] as X & { o: 'call' }; l.push({ o: 'rep', a: at, n: c, size, f: { ...f, l: f.l.slice(1) }, i: this.slot(this.num.ulong) }); } }
    else if (t.k === 'rec') { if (e.l.length || this.active(t)) this.create(at, recOf(t), e.l.map((x) => this.ex(x)), p, l); } else if (e.l.length) this.fill(at, t, e.l[0], false, l);
    return { t: ptr(t), lv: false, x: { o: 'seq', l: [...l, at] }, p };
  }
  private dtor(t: Rec): Fn | undefined { const r = recOf(t); return r.fns.find((f) => f.n === `~${r.n}`); }

  /* ── Instructions ── */
  private open() { this.scopes.push({ m: new Map(), objs: [], at: this.frame }); }
  private close() { const s = this.scopes.pop()!; this.destroy(s); this.frame = s.at; }
  private destroy(s: Scope) { for (const o of [...s.objs].reverse()) this.gen.emit({ o: 'call', f: o.f, l: [o.a] }, false); }
  /** Quitte les blocs ouverts depuis `depth`. */
  private leave(depth: number) { for (let i = this.scopes.length - 1; i >= depth; i--) this.destroy(this.scopes[i]); }
  /** Rend aux instructions suivantes la place des valeurs passagères. */
  private expr(e: Ex) {
    const n = this.frame, v = this.ex(e);
    if (v.fns) { if (v.self || !e.p.f) this.note(e.p, `Cette ligne n’appelle pas la fonction : écrivez « ${v.fns[0].n}(); »`); } else if (v.lv && v.t.k !== 'rec') { if (gives(v.x) && !steady(v.x)) this.gen.emit(v.x, false); } else this.gen.emit(v.x, false);
    this.frame = n;
  }
  private test(e: Ex): X {
    const x = this.truth(this.ex(e));
    if (e.k === 'bin' && (e.f === '||' || e.f === '&&')) for (const y of [e.a, e.b]) if (y.k === 'num' && !y.p.f && y.t.r !== B1) this.note(y.p, `« ${y.p.v} » seul est toujours vrai : répétez la comparaison, « x == 1 || x == ${y.p.v} »`);
    return x;
  }
  private st(s: St) {
    const g = this.gen;
    if (!s.p.f) g.line = s.p.line;
    switch (s.k) {
      case 'ex': if (s.x) { const x = s.x; this.safe(() => this.expr(x)); } return;
      case 'block': this.open(); for (const x of s.l) this.st(x); if (!s.end.f) g.line = s.end.line; this.close(); return;
      case 'rec': this.safe(() => { this.recs.push(s.r); this.layout(s.r); }); return;
      case 'enum': this.safe(() => this.enumerate(s.e)); return;
      case 'var': for (const d of s.l) this.safe(() => this.declare(d)); return;
      case 'if': {
        const no = g.label(), end = g.label();
        this.safe(() => { const n = this.frame; g.branch(this.test(s.c), false, no); this.frame = n; });
        this.st(s.y);
        if (s.n) { g.to(JMP, end); g.here(no); this.st(s.n); g.here(end); } else g.here(no);
        return;
      }
      case 'while': {
        const top = g.label(), end = g.label();
        g.here(top);
        this.loops.push({ brk: end, cont: top, depth: this.scopes.length });
        this.safe(() => { const n = this.frame; g.branch(this.test(s.c), false, end); this.frame = n; });
        this.st(s.b);
        this.loops.pop();
        g.to(JMP, top); g.here(end);
        return;
      }
      case 'do': {
        const top = g.label(), end = g.label(), cont = g.label();
        g.here(top);
        this.loops.push({ brk: end, cont, depth: this.scopes.length });
        this.st(s.b);
        this.loops.pop();
        g.here(cont);
        if (!s.c.p.f) g.line = s.c.p.line;
        this.safe(() => { const n = this.frame; g.branch(this.test(s.c), true, top); this.frame = n; });
        g.here(end);
        return;
      }
      case 'for': {
        const top = g.label(), end = g.label(), cont = g.label();
        this.open();
        if (s.i) this.st(s.i);
        g.here(top);
        this.loops.push({ brk: end, cont, depth: this.scopes.length });
        if (s.c) { const c = s.c; this.safe(() => { const n = this.frame; g.branch(this.test(c), false, end); this.frame = n; }); }
        this.st(s.b);
        g.here(cont);
        if (s.s) { const x = s.s; if (!s.p.f) g.line = s.p.line; this.safe(() => this.expr(x)); }
        this.loops.pop();
        g.to(JMP, top); g.here(end);
        this.close();
        return;
      }
      case 'each': this.each(s); return;
      case 'switch': this.pickCase(s); return;
      case 'case': this.safe(() => { throw faultAt(s.p, '« case » et « default » se placent directement dans un « switch »'); }); return;
      case 'break': case 'continue': {
        const l = s.k === 'break' ? this.loops[this.loops.length - 1] : [...this.loops].reverse().find((x) => x.cont);
        if (!l) { this.safe(() => { throw faultAt(s.p, s.k === 'break' ? '« break » ne s’utilise que dans une boucle ou un switch' : '« continue » ne s’utilise que dans une boucle'); }); return; }
        this.leave(l.depth);
        g.to(JMP, s.k === 'break' ? l.brk : l.cont!);
        return;
      }
      case 'return': this.safe(() => this.back(s)); return;
    }
  }
  private back(s: St & { k: 'return' }) {
    const f = this.fn!, g = this.gen, n = this.frame;
    if (f.ret.k === 'auto') { const v = s.x && this.rv(this.ex(s.x)); f.ret = v ? plain(v.t) : VOID; }
    const dtors = this.scopes.some((x) => x.objs.length);
    if (!s.x) { if (f.ret.k !== 'void') throw faultAt(s.p, `« ${f.n} » doit renvoyer une valeur de type « ${show(f.ret)} »`); this.leave(0); g.ret(false); return; }
    if (f.ret.k === 'void') { const v = this.ex(s.x); if (v.t.k !== 'void' || v.fns) throw faultAt(s.x.p, `« ${f.n} » est de type void : elle ne peut pas renvoyer de valeur. Écrivez son type à la place de void, par exemple « int ${f.n}(…) »`); g.emit(v.x, false); this.leave(0); g.ret(false); return; }
    let x = this.conv(s.x.k === 'list' ? this.listOf(s.x) : this.ex(s.x), f.ret).x;
    if (dtors && f.ret.k === 'rec') { const a = this.temp(f.ret); x = { o: 'cp', a, b: x, n: this.size(f.ret) }; }
    g.emit(x);
    this.leave(0);
    g.ret(true);
    this.frame = n;
  }
  private each(s: St & { k: 'each' }) {
    const g = this.gen, top = g.label(), end = g.label(), cont = g.label();
    this.open();
    this.safe(() => {
      const v = this.ex(s.x);
      if (v.fns || v.list || v.t.k !== 'arr') throw faultAt(s.x.p, 'Cette boucle parcourt un tableau : « for (int x : tableau) »');
      const of = v.t.of, n = v.t.n, u = this.num.uint, i: X = { o: 'loc', off: this.slot(u) }, base = this.temp(ptr(of)), at: X = { o: 'bin', f: ADD, r: this.pr, a: { o: 'ld', r: this.pr, a: base }, b: two(MUL, u.r, { o: 'ld', r: u.r, a: i }, num(this.size(of))) };
      g.emit({ o: 'st', r: this.pr, a: base, v: v.x }, false);
      g.emit({ o: 'st', r: u.r, a: i, v: num(0) }, false);
      g.here(top);
      g.branch(rel(REL['<'], { o: 'ld', r: u.r, a: i }, num(n)), false, end);
      const t: T = s.d.t.k === 'auto' ? plain(of) : s.d.t.k === 'ref' && s.d.t.to.k === 'auto' ? { k: 'ref', to: s.d.t.to.cst ? constant(of) : of } : s.d.t;
      this.fix(t);
      const a = this.slot(t, s.d.p), item: V = { t: of, lv: true, x: at, p: s.d.p };
      this.scopes[this.scopes.length - 1].m.set(s.d.n, { k: 'var', n: s.d.n, t, loc: true, a, p: s.d.p, set: true, loop: 0 });
      const c = this.conv(item, t, s.d.p), slot: X = { o: 'loc', off: a };
      g.emit(t.k === 'rec' ? { o: 'cp', a: slot, b: c.x, n: this.size(t) } : { o: 'st', r: this.repr(t), a: slot, v: c.x }, false);
      this.loops.push({ brk: end, cont, depth: this.scopes.length });
      this.st(s.b);
      this.loops.pop();
      g.here(cont);
      g.emit({ o: 'inc', r: u.r, a: i, d: 1, post: false }, false);
      g.to(JMP, top); g.here(end);
    });
    this.close();
  }
  private pickCase(s: St & { k: 'switch' }) {
    const g = this.gen, end = g.label(), body = s.b as St & { k: 'block' }, m = new Map<Val, Label>();
    let other: Label | undefined, done: (() => void) | undefined;
    this.open();
    const n = this.frame;
    this.safe(() => {
      const v = this.rv(this.ex(s.x));
      if (v.t.k !== 'num' || isFloat(v.t.r)) throw faultAt(s.x.p, v.t.k === 'rec' && v.t.n.startsWith('String') ? '« switch » ne compare pas des String : utilisez if (texte == "…")' : '« switch » n’accepte qu’un nombre entier ou un caractère');
      const t = this.promote(v.t);
      g.emit(cvt(v.t.r, t.r, v.x));
      this.frame = n;
      const labels = new Map<St, Label>();
      let first = true;
      for (const x of body.l) {
        if (x.k !== 'case') { if (first && x.k !== 'var') this.note(x.p, 'Cette instruction est placée avant le premier « case » : elle ne s’exécute jamais'); first = false; continue; }
        first = false;
        const l = g.label();
        labels.set(x, l);
        if (!x.x) { if (other) throw faultAt(x.p, 'Un seul « default » par « switch »'); other = l; continue; }
        const one = (e: Ex) => { const c = this.rv(this.ex(e)); if (c.t.k !== 'num' || isFloat(c.t.r) || c.x.o !== 'num') throw faultAt(e.p, c.t.k === 'ptr' ? '« case » attend un nombre ou un caractère entre apostrophes : \'A\'' : '« case » attend une valeur fixe : un nombre, un caractère ou une constante'); return Number(cvt(c.t.r, t.r, c.x).o === 'num' ? (cvt(c.t.r, t.r, c.x) as { v: Val }).v : 0); };
        const a = one(x.x), b = x.to ? one(x.to) : a;
        if (b - a > 1000 || b < a) throw faultAt(x.p, 'Cet intervalle de « case » n’est pas valable');
        for (let k = a; k <= b; k++) { if (m.has(k)) throw faultAt(x.x.p, `La valeur ${k} est déjà traitée plus haut`); m.set(k, l); }
      }
      done = g.switch(m, other ?? end);
      this.loops.push({ brk: end, depth: this.scopes.length });
      let open = false;
      body.l.forEach((x) => {
        if (x.k === 'case') { const l = labels.get(x); if (l) g.here(l); open = true; return; }
        if (open || x.k === 'var') this.st(x);
      });
      this.loops.pop();
    });
    g.here(end);
    done?.();
    this.close();
  }
  /** Déclaration d'une variable dans une fonction, ou d'une variable globale. */
  private declare(d: VarDecl) {
    const g = this.gen, p = d.p, glob = !this.scopes.length, fixed = glob || d.stat;
    let t = d.t;
    this.fix(t);
    if (t.k === 'auto' || (t.k === 'ref' && t.to.k === 'auto')) {
      const e = d.init?.k === 'eq' ? d.init.x : d.init?.l[0];
      if (!e) throw faultAt(p, '« auto » a besoin d’une valeur : auto x = …;');
      const n = this.frame, v = this.ex(e), r = t.k === 'ref' ? undefined : this.rv(v);
      this.frame = n;
      const u = r ? plain(r.t) : v.t;
      if (u.k === 'void') throw this.cannot(u, this.num.int, e.p);
      t = t.k === 'ref' ? { k: 'ref', to: t.to.cst ? constant(u) : u } : t.cst ? constant(u) : u;
      // Une expression contrôlée deux fois ne doit pas l'être avec des noms différents.
      if (r?.fns) throw faultAt(e.p, 'Cette fonction existe en plusieurs versions : écrivez son type au lieu de « auto »');
    }
    if (t.k === 'void') throw faultAt(p, `« ${d.n} » ne peut pas être de type void`);
    if (d.ext && !d.init) return;
    const s: Var = { k: 'var', n: d.n, t, loc: !fixed, a: 0, p, set: !!d.init || fixed || t.k === 'rec' || t.k === 'arr', loop: this.loops.length, flash: d.flash };
    if (t.k === 'arr' && t.n < 0) {
      const x = d.init?.k === 'eq' ? d.init.x : undefined;
      if (!x || (x.k !== 'list' && x.k !== 'str')) { this.define(d.n, s, p); throw faultAt(p, `Il manque la taille du tableau « ${d.n} » : écrivez par exemple « ${d.n}[10] »`); }
      // La taille vient de la liste : elle se compte avant de réserver la place.
      t.n = x.k === 'str' || (x.l.length === 1 && x.l[0].x.k === 'str' && isNum(t.of) && SIZE[t.of.r] === 1) ? (x.k === 'str' ? x : (x.l[0].x as { v: string })).v.length + 1 : t.of.k === 'arr' && x.l.every((y) => y.x.k !== 'list' && y.x.k !== 'str') ? Math.ceil(x.l.length / this.count(t.of).n) : x.l.length;
    }
    const size = this.size(t, p), rom = !!d.flash || (this.g.esp && !!t.cst && glob);
    if (fixed) s.a = d.flash || rom ? this.fixed(size, this.align(t), true, p) : this.fixed(size, this.align(t), false, p); else s.a = this.slot(t, p);
    const at: X = fixed ? num(s.a) : { o: 'loc', off: s.a };
    // La variable existe déjà pendant le calcul de sa valeur : une erreur dans celle-ci n'en cache pas d'autres.
    this.define(d.n, s, p);
    if (glob && !p.f && !d.n.includes('::')) this.globals.push({ n: d.n, t, a: s.a });
    if (t.k === 'ref') {
      if (!d.init) throw faultAt(p, `La référence « ${d.n} » doit désigner une variable : « ${show(t)} ${d.n} = …; »`);
      const e = d.init.k === 'eq' ? d.init.x : d.init.l[0], n = this.bind(e.k === 'list' ? this.listOf(e) : this.ex(e), t.to, e.p);
      g.emit({ o: 'st', r: this.pr, a: at, v: n.x, p }, false);
      return;
    }
    if (t.cst && !d.init && (t.k !== 'rec' || !this.active(t))) throw faultAt(p, `La constante « ${d.n} » doit recevoir une valeur : « const ${show(plain(t))} ${d.n} = …; »`);
    const out: X[] = [];
    if (!fixed && d.init?.k === 'eq' && d.init.x.k !== 'list' && t.k === 'num') {
      const v = this.conv(this.ex(d.init.x), t);
      if (t.cst && v.x.o === 'num') s.c = v.x.v;
      out.push({ o: 'st', r: t.r, a: at, v: v.x, p });
    } else this.init(at, t, d.init, fixed, out, p);
    // Une constante simple connue d'avance se remplace partout par sa valeur.
    if (fixed && t.cst && (t.k === 'num' || t.k === 'ptr') && !out.length) s.c = this.load(this.repr(t), s.a);
    const end = d.stat && !glob && out.length ? g.label() : undefined;
    if (end) g.once(this.fixed(1, 1, false, p), end);
    for (const x of out) g.emit(x.p ? x : { ...x, p }, false);
    if (end) g.here(end);
    if (!fixed && t.k === 'rec') { const f = this.dtor(t); if (f) this.scopes[this.scopes.length - 1].objs.push({ a: at, f }); }
  }
  private load(r: number, a: number): Val {
    const d = this.view;
    switch (r) { case 1: return d.getInt8(a); case 3: return d.getInt16(a, true); case 4: return d.getUint16(a, true); case 5: return d.getInt32(a, true); case 6: return d.getUint32(a, true); case 7: return d.getBigInt64(a, true); case 8: return d.getBigUint64(a, true); case 9: return d.getFloat32(a, true); case 10: return d.getFloat64(a, true); default: return d.getUint8(a); }
  }

  /* ── Fonctions ── */
  private reset(f?: Fn) { this.fn = f; this.frame = this.max = 0; this.scopes = []; this.loops = []; }
  /** Traduit une fonction. */
  private body(f: Fn) {
    const g = this.gen, e = this.entries[f.id];
    this.reset(f);
    this.open();
    if (f.rec && !f.stat) { const off = this.slot(this.nul); e.args.push({ off, r: this.pr, n: 0 }); }
    for (const q of f.ps) {
      if (q.t.k === 'void') throw faultAt(q.p, 'Un paramètre ne peut pas être de type void');
      const off = this.slot(q.t, q.p);
      e.args.push({ off, r: q.t.k === 'rec' ? -1 : this.repr(q.t), n: q.t.k === 'rec' ? this.size(q.t) : 0 });
      if (q.n) this.safe(() => this.define(q.n, { k: 'var', n: q.n, t: q.t, loc: true, a: off, p: q.p, set: true, loop: 0 }, q.p));
    }
    e.pc = g.code.length;
    // Une erreur dans une fonction de la carte se montre à la ligne du croquis qui l'appelle.
    g.line = f.p.f ? 0 : f.p.line;
    if (f.rec && f.n === f.rec.n) this.members(f, f.rec);
    if (f.body?.k === 'block') { for (const s of f.body.l) this.st(s); }
    if (f.end && !f.end.f) g.line = f.end.line;
    if (f.ret.k === 'auto') f.ret = VOID;
    if (f.ret.k !== 'void' && f.body && !this.ends(f.body)) { if (!f.lib) this.note(f.end ?? f.p, `« ${f.n} » doit renvoyer une valeur de type « ${show(f.ret)} » : il manque « return …; » à la fin`); g.lit(isWide(this.repr(f.ret)) ? 0n : 0); this.close(); g.ret(true); } else { this.close(); g.ret(false); }
    e.frame = this.up(this.max, 8) + 8;
  }
  /** Fonction de la carte appelée par son adresse. */
  private stub(f: Fn) {
    const g = this.gen, e = this.entries[f.id];
    this.reset(f);
    const l = f.ps.map((q): X => { const off = this.slot(q.t), r = this.repr(q.t); e.args.push({ off, r, n: 0 }); return { o: 'ld', r, a: { o: 'loc', off } }; }), x: X = { o: 'call', f, l };
    e.pc = g.code.length; g.line = 0;
    g.emit(x); g.ret(gives(x));
    e.frame = this.up(this.max, 8) + 8;
  }
  /** L'exécution s'arrête-t-elle toujours avant la fin de cette instruction ? */
  private ends(s: St): boolean {
    switch (s.k) {
      case 'return': return true;
      case 'block': return s.l.some((x) => this.ends(x));
      case 'if': return !!s.n && this.ends(s.y) && this.ends(s.n);
      case 'while': return s.c.k === 'num' && s.c.v != 0 && !this.breaks(s.b);
      case 'for': return !s.c && !this.breaks(s.b);
      case 'do': return this.ends(s.b);
      case 'switch': { const l = (s.b as St & { k: 'block' }).l; return l.some((x) => x.k === 'case' && !x.x) && !this.breaks(s.b) && l.length > 0 && this.ends(l[l.length - 1]); }
      default: return false;
    }
  }
  private breaks(s: St): boolean { return s.k === 'break' || (s.k === 'block' && s.l.some((x) => this.breaks(x))) || (s.k === 'if' && (this.breaks(s.y) || (!!s.n && this.breaks(s.n)))); }
  /** Début d'un constructeur : la classe de base, puis chaque champ. */
  private members(f: Fn, r: Rec) {
    const me: X = { o: 'ld', r: this.pr, a: { o: 'loc', off: 0 } }, out: X[] = [];
    this.safe(() => {
      for (const i of f.inits) if (i.n !== r.n && !r.fields.some((q) => q.n === i.n) && !(r.base && recOf(r.base as Rec).n === i.n)) throw faultAt(i.p, `« ${r.n} » n’a pas de champ « ${i.n} »${this.hint(i.n, r.fields.map((q) => q.n))}`);
      const self = f.inits.find((i) => i.n === r.n);
      if (self) { out.push(this.ctorCall(me, r, self.l.map((x) => this.ex(x)), self.p)); return; }
      if (r.base) { const b = recOf(r.base as Rec), i = f.inits.find((x) => x.n === b.n); if (i?.l.length) this.create(me, b, i.l.map((x) => this.ex(x)), i.p, out); else this.build(me, b, f.p, out); }
      for (const q of r.fields) {
        const i = f.inits.find((x) => x.n === q.n), a = shift(me, q.off, this.pr);
        if (i) { if (i.l.length === 1 && q.t.k !== 'rec') this.fill(a, q.t, i.l[0], false, out); else if (q.t.k === 'rec') this.create(a, recOf(q.t), i.l.map((x) => this.ex(x)), i.p, out); else if (!i.l.length) out.push({ o: 'zero', a, n: num(this.size(q.t)) }); else throw faultAt(i.p, 'Une seule valeur est attendue ici'); } else this.init(a, q.t, q.init, false, out, f.p);
      }
    });
    for (const x of out) this.gen.emit(x, false);
  }
  /** Type renvoyé par une fonction qui ne l'écrit pas : celui de son premier « return ». */
  private deduce(f: Fn) {
    const has = (s: St): Ex | undefined => { switch (s.k) { case 'return': return s.x; case 'block': for (const x of s.l) { const r = has(x); if (r) return r; } return undefined; case 'if': return has(s.y) ?? (s.n && has(s.n)); case 'while': case 'do': case 'for': case 'each': case 'switch': return has(s.b); default: return undefined; } };
    if (!f.body || !has(f.body)) { f.ret = VOID; return; }
    // Essai à blanc : la traduction est effacée ensuite, seul le type trouvé est gardé.
    const g = this.gen, was = { fn: this.fn, frame: this.frame, max: this.max, scopes: this.scopes, loops: this.loops, line: g.line }, n = g.code.length, id = f.id, el = this.errors.length, nl = this.notes.length;
    f.id = this.entries.push({ name: AUTO, pc: -1, frame: 0, args: [], line: 0, lib: true }) - 1;
    try { this.body(f); } finally { this.entries.pop(); f.id = id; g.code.length = g.lines.length = n; Object.assign(this, was); g.line = was.line; this.notes.length = nl; }
    // Une erreur dans la fonction suffit : elle ne doit pas en provoquer une autre là où sa valeur sert.
    if (this.errors.length > el) f.ret = this.num.int;
  }

  /* ── Croquis entier ── */
  /** `all` : traduit aussi les fonctions des bibliothèques dont le croquis ne se sert pas. */
  run(items: Item[], all = false): Built {
    const g = this.gen;
    for (const i of items) if (i.k === 'rec') this.recs.push(i.r);
    // Les fonctions se connaissent toutes d'avance : l'ordre du croquis n'a pas d'importance.
    for (const i of items) if (i.k === 'fn') this.safe(() => this.register(i.f));
    this.reset();
    const main = this.entries.push({ name: '', pc: 0, frame: 8, args: [], line: 0, lib: true }) - 1;
    for (const i of items) this.safe(() => {
      if (i.k === 'enum') this.enumerate(i.e);
      else if (i.k === 'rec') { this.layout(i.r); for (const d of i.r.statics) if (d.init) this.declare({ ...d, t: constant(d.t) }); }
      else if (i.k === 'fn') this.signature(i.f);
      else this.declare(i.d);
      this.scopes = [];
    });
    const frame = this.max, two = (n: string) => { const s = this.glob.get(n); return s?.k === 'fn' ? s.l.find((f) => !f.lib && !f.ps.length && f.body) : undefined; }, setup = two('setup'), loop = two('loop'), ev = two('serialEvent');
    const end = this.ends_(items);
    if (!setup || !loop) this.errors.push({ msg: !setup && !loop ? 'Un croquis contient toujours deux fonctions : void setup() { … } et void loop() { … }' : `Il manque la fonction « void ${setup ? 'loop' : 'setup'}() { … } »${setup ? ' : elle peut rester vide' : ''}`, line: end, col: 1, len: 1 });
    else {
      const top = g.label();
      g.line = setup.p.line;
      g.emit({ o: 'call', f: setup, l: [] }, false);
      g.here(top);
      g.line = loop.p.line;
      g.emit({ o: 'call', f: loop, l: [] }, false);
      if (ev) { const h = this.lib('__serialHas'), no = g.label(); g.branch({ o: 'call', f: h, l: [] }, false, no); g.emit({ o: 'call', f: ev, l: [] }, false); g.here(no); }
      g.to(JMP, top);
    }
    this.entries[main].frame = this.up(frame, 8) + 8;
    for (const s of this.glob.values()) if (s.k === 'fn') for (const f of s.l) if ((all || !f.lib) && f.body && !f.make) this.use(f);
    for (const r of this.recs) if (all || !r.lib) for (const f of r.fns) if (f.body && !f.make) this.use(f);
    for (let f = this.queue.shift(); f; f = this.queue.shift()) { const h = f; this.safe(() => (h.body ? this.body(h) : this.stub(h))); }
    g.stop();
    this.map.heap = this.up(this.ram, 8);
    const part = (a: number, b: number): [number, Uint8Array] => [a, this.mem.slice(a, b)];
    return { code: Int32Array.from(g.code), lines: Int32Array.from(g.lines), consts: g.consts, fns: this.entries, globals: this.globals, image: [part(this.map.ram, this.ram), part(this.map.rom, this.rom)], map: this.map, used: this.ram - this.map.ram, target: this.g, names: new Map(this.entries.map((x, i) => [x.name, i])) };
  }
  private ends_(items: Item[]) { let n = 1; for (const i of items) { const p = i.k === 'fn' ? i.f.end ?? i.f.p : i.k === 'var' ? i.d.p : i.k === 'rec' ? i.r.p : i.e.p; if (!p.f) n = Math.max(n, p.line); } return n; }
  private register(f: Fn) {
    const s = this.glob.get(f.n);
    if (f.ps.some((q) => q.t.k === 'arr') || !s) { this.glob.set(f.n, { k: 'fn', l: [f] }); return; }
    if (s.k !== 'fn') { this.glob.set(f.n, { k: 'fn', l: [f] }); return; }
    const twin = s.l.findIndex((x) => x.ps.length === f.ps.length && x.ps.every((q, i) => same(q.t, f.ps[i].t)));
    if (twin < 0) { s.l.push(f); return; }
    const was = s.l[twin];
    if (was.body && f.body && !was.lib) throw faultAt(f.p, `La fonction « ${f.n} » est écrite deux fois : déjà ligne ${was.p.line}`);
    // Une fonction du croquis remplace celle de la carte ; sa définition complète son annonce.
    if (f.body || was.lib) { f.ps.forEach((q, i) => { if (!was.lib) q.def ??= was.ps[i].def; }); s.l[twin] = f; } else was.ps.forEach((q, i) => { q.def ??= f.ps[i].def; });
  }
}
