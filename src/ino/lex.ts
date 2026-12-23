/**
 * Lecture d'un croquis Arduino : découpage en mots, puis préprocesseur (#include, #define, #if).
 * Un `char` est un octet : un texte littéral est donc gardé sous forme d'octets UTF-8, un par caractère.
 */

import { readable } from './format';

/** Défaut trouvé dans un croquis, avec l'endroit à montrer. */
export class Fault extends Error {
  constructor(readonly msg: string, readonly line: number, readonly col = 1, readonly len = 1) { super(msg); }
}
/** Remarque sur un croquis, qui ne l'empêche pas de se compiler. */
export interface Note { msg: string; line: number; col: number; len: number }

/** `f` : 0 pour le croquis, 1 pour une bibliothèque ; `sp` : précédé d'un blanc ; `bol` : premier de sa ligne ; `hide` : macros déjà remplacées. */
export interface Tok { k: 'id' | 'num' | 'str' | 'chr' | 'op' | 'end'; v: string; line: number; col: number; len: number; f: number; sp: boolean; bol: boolean; hide?: Set<string> }

export const faultAt = (p: Pick<Tok, 'line' | 'col' | 'len'>, msg: string) => new Fault(msg, p.line, p.col, p.len);

const encoder = new TextEncoder(), decoder = new TextDecoder();
/** Texte → octets UTF-8, un par caractère, et retour. */
export const bytes = (s: string) => { let r = ''; for (const b of encoder.encode(s)) r += String.fromCharCode(b); return r; };
export const unbytes = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return decoder.decode(b); };

const LONG = ['<<=', '>>=', '...', '::', '->', '++', '--', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '##'];
const ONE = '{}()[];,.<>=+-*/%&|^!~?:#';
const ESC: Record<string, string> = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v', e: '\x1b' };
/** Signes que posent les claviers des tablettes et les traitements de texte, et ce que le langage attend. */
const TYPO: Record<string, string> = { '“': 'des guillemets droits "', '”': 'des guillemets droits "', '«': 'des guillemets droits "', '»': 'des guillemets droits "', '„': 'des guillemets droits "', '‘': 'une apostrophe droite \'', '’': 'une apostrophe droite \'', '´': 'une apostrophe droite \'', '–': 'un signe moins -', '—': 'un signe moins -', '×': 'une étoile *', '÷': 'une barre /', '≤': '<=', '≥': '>=', '≠': '!=', '…': 'trois points', '\u00a0': 'une espace ordinaire', '\u202f': 'une espace ordinaire', '；': 'un point-virgule' };

export function scan(src: string, f = 0): Tok[] {
  const out: Tok[] = [], n = src.length;
  let i = 0, line = 1, from = 0, sp = false, bol = true;
  const fault = (msg: string, at = i, len = 1) => new Fault(msg, line, at - from + 1, len);
  const put = (k: Tok['k'], v: string, start: number) => { out.push({ k, v, line, col: start - from + 1, len: i - start, f, sp, bol }); sp = bol = false; };
  /** Suite d'échappement, après la barre inversée. */
  const escape = (): string => {
    const c = src[i++], m = c === 'x' ? /[\da-fA-F]{1,2}/y : /[0-7]/.test(c) ? /[0-7]{1,3}/y : c === 'u' ? /[\da-fA-F]{4}/y : null;
    if (m) { m.lastIndex = c === 'x' || c === 'u' ? i : --i; const r = m.exec(src)?.[0] ?? ''; i += r.length; return c === 'u' ? bytes(String.fromCharCode(parseInt(r || '0', 16))) : String.fromCharCode(parseInt(r || '0', c === 'x' ? 16 : 8) & 255); }
    return ESC[c] ?? c;
  };
  const quoted = (q: string, start: number): string => {
    let s = '';
    for (;;) {
      const c = src[i];
      if (c === undefined || c === '\n') throw fault(q === '"' ? 'Il manque le guillemet " à la fin de ce texte' : 'Il manque l’apostrophe \' après ce caractère', start, i - start);
      i++;
      if (c === q) return s;
      if (c !== '\\') { const p = src.codePointAt(i - 1)!; if (p > 0xffff) i++; s += bytes(String.fromCodePoint(p)); continue; }
      if (src[i] === '\r') i++;
      if (src[i] === '\n') { i++; line++; from = i; } else s += escape();
    }
  };
  while (i < n) {
    const c = src[i], start = i;
    if (c === '\n') { i++; line++; from = i; bol = true; continue; }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v') { i++; sp = true; continue; }
    if (c === '\\' && /^\\\r?\n/.test(src.slice(i, i + 3))) { i = src.indexOf('\n', i) + 1; line++; from = i; sp = true; continue; }
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? n : e; continue; }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      if (e < 0) throw fault('Ce commentaire n’est jamais fermé : il manque */', i, 2);
      for (let j = src.indexOf('\n', i); j >= 0 && j < e; j = src.indexOf('\n', j + 1)) { line++; from = j + 1; }
      i = e + 2; sp = true;
      continue;
    }
    if (c === 'R' && src[i + 1] === '"') {
      const m = /^R"([^()\\\s]{0,16})\(/.exec(src.slice(i, i + 20)), e = m ? src.indexOf(`)${m[1]}"`, i) : -1;
      if (!m || e < 0) throw fault('Ce texte R"(…)" n’est jamais fermé', i, 2);
      const s = src.slice(i + m[0].length, e), l = line, a = from;
      i = e + m[1].length + 2;
      put('str', bytes(s.replace(/\r\n/g, '\n')), start);
      line = l + s.split('\n').length - 1; from = line === l ? a : src.lastIndexOf('\n', e) + 1;
      continue;
    }
    const word = /[A-Za-z_]\w*/y;
    word.lastIndex = i;
    const w = word.exec(src)?.[0];
    if (w || /\p{L}/u.test(String.fromCodePoint(src.codePointAt(i)!))) {
      const full = /[\p{L}\p{N}_]+/uy;
      full.lastIndex = i;
      const all = full.exec(src)![0];
      if (all !== w) { const plain = all.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]/g, ''); throw fault(`Un nom s’écrit sans accent${plain && plain !== all ? ` : « ${plain} » au lieu de « ${all} »` : ` : « ${all} »`}`, i, all.length); }
      i += w!.length;
      put('id', w!, start);
      continue;
    }
    if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1] ?? ''))) {
      const num = /\.?\d(?:[eE][+-](?=\d)|[\w.]|'(?=\w))*/y;
      num.lastIndex = i;
      // « 0xE+1 » est une addition : le signe ne suit « e » que dans un nombre décimal.
      let s = num.exec(src)![0];
      if (/^0[xX]/.test(s)) s = /^0[xX][\da-fA-F']*[uUlL]*\w*/.exec(s)![0];
      i += s.length;
      put('num', s, start);
      continue;
    }
    if (c === '"') { const l = line, a = from; i++; const s = quoted('"', start), b = line, d = from; line = l; from = a; put('str', s, start); line = b; from = d; continue; }
    if (c === "'") { i++; const s = quoted("'", start); if (!s) throw fault('Il manque un caractère entre les apostrophes', start, 2); if (s.length > 1) throw fault(/[\x80-\xff]/.test(s) ? 'Un caractère accentué occupe plusieurs octets : placez-le entre guillemets, "é"' : 'Entre apostrophes, un seul caractère. Pour un texte, utilisez des guillemets', start, i - start); put('chr', s, start); continue; }
    const op = LONG.find((o) => src.startsWith(o, i)) ?? (ONE.includes(c) ? c : undefined);
    if (!op) throw fault(TYPO[c] ? `Le signe « ${c.trim() ? c : 'espace insécable'} » n’est pas accepté : il faut ${TYPO[c]}` : `Le signe « ${String.fromCodePoint(src.codePointAt(i)!)} » n’est pas accepté ici`);
    i += op.length;
    put('op', op, start);
  }
  return out;
}

export interface Macro { params?: string[]; rest?: boolean; body: Tok[] }
/** Bibliothèque : son texte déjà découpé, ou `null` si elle n'existe pas ici. */
export type Header = (name: string) => Tok[] | null;

/** Applique les directives et remplace les macros. */
export class Pre {
  readonly macros = new Map<string, Macro>();
  readonly notes: Note[] = [];
  readonly included = new Set<string>();
  /** Bibliothèques demandées qui ne sont pas simulées. */
  readonly missing: { name: string; p: Tok }[] = [];

  /** Ligne #include du croquis en cours de lecture. */
  private from?: Tok;

  constructor(private header: Header) {}
  define(name: string, value: string) { this.macros.set(name, { body: scan(value, 1) }); }

  run(toks: Tok[]): Tok[] {
    const out: Tok[] = [], ifs: { on: boolean; done: boolean; up: boolean; p: Tok }[] = [], on = () => ifs.every((x) => x.on);
    const dir = (t: Tok) => t.bol && t.k === 'op' && t.v === '#';
    for (let i = 0; i < toks.length;) {
      let j = i;
      if (!dir(toks[i])) {
        while (j < toks.length && !dir(toks[j])) j++;
        if (on()) for (const t of this.expand(toks.slice(i, j))) out.push(t);
        i = j;
        continue;
      }
      for (j = i + 1; j < toks.length && !toks[j].bol;) j++;
      const [name, ...rest] = toks.slice(i + 1, j), p = name ?? toks[i], top = ifs[ifs.length - 1];
      i = j;
      switch (name?.v) {
        case undefined: break;
        case 'if': case 'ifdef': case 'ifndef': {
          const up = on(), ok = up && (name.v === 'if' ? this.test(rest, p) : this.macros.has(rest[0]?.v) === (name.v === 'ifdef'));
          ifs.push({ on: ok, done: ok, up, p });
          break;
        }
        case 'elif': case 'else':
          if (!top) throw faultAt(p, `#${name.v} sans #if`);
          top.on = top.up && !top.done && (name.v === 'else' || this.test(rest, p));
          top.done ||= top.on;
          break;
        case 'endif': if (!ifs.pop()) throw faultAt(p, '#endif sans #if'); break;
        default: if (on()) this.directive(name, rest, out);
      }
    }
    if (ifs.length) throw faultAt(ifs[ifs.length - 1].p, 'Il manque #endif pour ce #if');
    return out;
  }
  private directive(name: Tok, rest: Tok[], out: Tok[]) {
    const [a] = rest;
    switch (name.v) {
      case 'include': {
        const s = a?.k === 'str' ? a.v : rest.map((t) => t.v).join('').replace(/^<|>$/g, '');
        if (!s || (a.k !== 'str' && (a.v !== '<' || rest[rest.length - 1].v !== '>'))) throw faultAt(name, 'Écrivez #include <Nom.h>');
        if (this.included.has(s)) return;
        this.included.add(s);
        if (!name.f) this.from = { ...a, len: rest.reduce((n, t) => n + t.len, 0) };
        const h = this.header(s);
        if (h) for (const t of this.run(h)) out.push(t); else this.missing.push({ name: s, p: { ...a, len: rest.reduce((n, t) => n + t.len, 0) } });
        return;
      }
      case 'define': {
        if (a?.k !== 'id') throw faultAt(a ?? name, 'Après #define, il faut un nom');
        const m: Macro = { body: rest.slice(1) };
        // La parenthèse des paramètres touche le nom de la macro.
        if (rest[1]?.v === '(' && !rest[1].sp) {
          const e = rest.findIndex((t) => t.v === ')'), l = rest.slice(2, e).filter((t) => t.v !== ',');
          if (e < 0 || l.some((t) => t.k !== 'id' && t.v !== '...')) throw faultAt(rest[1], 'Les paramètres de cette macro sont mal écrits');
          m.rest = l[l.length - 1]?.v === '...';
          m.params = l.map((t) => (t.v === '...' ? '__VA_ARGS__' : t.v));
          m.body = rest.slice(e + 1);
        } else if (!name.f) {
          const last = m.body[m.body.length - 1];
          if (last?.v === ';' && m.body.filter((t) => t.v === ';').length === 1 && m.body[0].v !== 'do') this.note(last, `Pas de point-virgule à la fin d’un #define : « ${a.v} » le contiendrait aussi`);
          else if (m.body[0]?.v === '=') this.note(m.body[0], `Pas de signe = dans un #define : écrivez « #define ${a.v} ${m.body.slice(1).map((t) => t.v).join('')} »`);
        }
        this.macros.set(a.v, m);
        return;
      }
      case 'undef': if (a) this.macros.delete(a.v); return;
      case 'error': throw faultAt(name.f ? this.from ?? name : name, a?.k === 'str' ? readable(a.v) : `#error ${rest.map((t) => t.v).join(' ')}`);
      case 'pragma': case 'warning': case 'line': return;
      default: throw faultAt(name, `La commande #${name.v} n’existe pas`);
    }
  }
  private note(p: Tok, msg: string) { if (!p.f) this.notes.push({ msg, line: p.line, col: p.col, len: p.len }); }

  /** Remplace les macros. Une macro ne se remplace pas elle-même. */
  expand(list: Tok[]): Tok[] {
    const out: Tok[] = [], st = list.slice().reverse();
    while (st.length) {
      const t = st.pop()!, m = t.k === 'id' && !t.hide?.has(t.v) ? this.macros.get(t.v) : undefined;
      if (t.k === 'id' && t.v === '__LINE__') { out.push({ ...t, k: 'num', v: String(t.line) }); continue; }
      if (!m) { out.push(t); continue; }
      let args: Tok[][] = [];
      if (m.params) {
        const next = st[st.length - 1];
        if (next?.v !== '(' || next.k !== 'op') { out.push(t); continue; }
        st.pop();
        args = [[]];
        for (let depth = 0; ;) {
          const a = st.pop();
          if (!a) throw faultAt(t, `Il manque une parenthèse fermante après ${t.v}(`);
          if (a.k === 'op') {
            if (a.v === ')' && !depth) break;
            if (a.v === '(') depth++; else if (a.v === ')') depth--;
            else if (a.v === ',' && !depth && !(m.rest && args.length === m.params.length)) { args.push([]); continue; }
          }
          args[args.length - 1].push(a);
        }
        if (!m.params.length && args.length === 1 && !args[0].length) args = [];
        if (m.rest && args.length === m.params.length - 1) args.push([]);
        if (args.length !== m.params.length) throw faultAt(t, `${t.v} attend ${m.params.length} valeur${m.params.length > 1 ? 's' : ''} : ${m.params.join(', ')}`);
      }
      const r = this.fill(m, args, t);
      for (let i = r.length - 1; i >= 0; i--) st.push(r[i]);
    }
    return out;
  }
  private fill(m: Macro, args: Tok[][], at: Tok): Tok[] {
    const out: Tok[] = [], hide = new Set([...(at.hide ?? []), at.v]), arg = (t?: Tok) => (t?.k === 'id' && m.params ? m.params.indexOf(t.v) : -1);
    const here = (t: Tok): Tok => ({ ...t, line: at.line, col: at.col, len: at.len, f: at.f, bol: false, hide: t.hide ? new Set([...t.hide, ...hide]) : hide });
    for (let i = 0; i < m.body.length; i++) {
      const t = m.body[i], a = arg(t);
      if (t.v === '#' && t.k === 'op' && arg(m.body[i + 1]) >= 0) { out.push(here({ ...t, k: 'str', v: args[arg(m.body[++i])].map((x, j) => (j && x.sp ? ' ' : '') + (x.k === 'str' ? JSON.stringify(x.v) : x.k === 'chr' ? `'${x.v}'` : x.v)).join('') })); continue; }
      if (t.v === '##' && t.k === 'op' && out.length && i + 1 < m.body.length) {
        const b = arg(m.body[i + 1]), right = b >= 0 ? args[b] : [m.body[i + 1]], left = out.pop()!;
        i++;
        const [one, ...more] = right;
        out.push(...(one ? scan(left.v + one.v, 1).map(here) : [left]), ...more);
        continue;
      }
      if (a < 0) out.push(here(t));
      else if (m.body[i + 1]?.v === '##') out.push(...args[a]);
      else out.push(...this.expand(args[a]).map((x) => ({ ...x, bol: false })));
    }
    return out;
  }

  /** Condition d'un #if. */
  private test(list: Tok[], p: Tok): boolean {
    const l: Tok[] = [];
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (t.v !== 'defined' && t.v !== '__has_include') { l.push(t); continue; }
      const par = list[i + 1]?.v === '(', e = par ? list.findIndex((x, j) => j > i && x.v === ')') : i + 1, name = list.slice(par ? i + 2 : i + 1, e + (par ? 0 : 1)).map((x) => x.v).join('');
      l.push({ ...t, k: 'num', v: (t.v === 'defined' ? this.macros.has(name) : !!this.header(name.replace(/^<|>$/g, ''))) ? '1' : '0' });
      i = e < 0 ? list.length : e;
    }
    const x = this.expand(l);
    let i = 0;
    const bad = () => faultAt(p, 'Condition de #if mal écrite'), LV: string[][] = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
    const one = (): number => {
      const t = x[i++];
      if (!t) throw bad();
      if (t.v === '!' && t.k === 'op') return Number(!one());
      if (t.v === '-' && t.k === 'op') return -one();
      if (t.v === '+' && t.k === 'op') return one();
      if (t.v === '~' && t.k === 'op') return ~one();
      if (t.v === '(' && t.k === 'op') { const v = tern(); if (x[i++]?.v !== ')') throw bad(); return v; }
      if (t.k === 'num') { const n = Number(t.v.replace(/'/g, '').replace(/[uUlL]+$/, '')); if (Number.isNaN(n)) throw bad(); return /^0\d/.test(t.v) ? parseInt(t.v, 8) : n; }
      if (t.k === 'chr') return t.v.charCodeAt(0);
      // Un nom inconnu vaut 0 ; « true » vaut 1.
      if (t.k === 'id') { if (x[i]?.v === '(') throw bad(); return t.v === 'true' ? 1 : 0; }
      throw bad();
    };
    const level = (k: number): number => {
      if (k === LV.length) return one();
      let a = level(k + 1);
      while (x[i]?.k === 'op' && LV[k].includes(x[i].v)) {
        const f = x[i++].v, b = level(k + 1);
        a = Number({ '||': () => a || b, '&&': () => a && b, '|': () => a | b, '^': () => a ^ b, '&': () => a & b, '==': () => a === b, '!=': () => a !== b, '<': () => a < b, '>': () => a > b, '<=': () => a <= b, '>=': () => a >= b, '<<': () => a * 2 ** b, '>>': () => Math.floor(a / 2 ** b), '+': () => a + b, '-': () => a - b, '*': () => a * b, '/': () => Math.trunc(a / b), '%': () => a % b }[f]!());
        if (f === '||' || f === '&&') a = Number(!!a);
      }
      return a;
    };
    const tern = (): number => { const c = level(0); if (x[i]?.v !== '?') return c; i++; const a = tern(); if (x[i++]?.v !== ':') throw bad(); const b = tern(); return c ? a : b; };
    const v = tern();
    if (i < x.length) throw bad();
    return !!v;
  }
}
