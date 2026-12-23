import { WORDS } from './color';
import { mask } from './insert';
import { library, LIB_NAMES } from './libs';
import { CORE } from './prelude';
import { dict } from './types';

/* Mots proposés pendant la saisie : ceux du croquis, d'Arduino et des bibliothèques qu'il emploie. */

interface Kind { base?: string; /** paramètres d'une fonction ; rien pour une constante ou une donnée */ has: Map<string, string[] | undefined> }
interface Index { fns: Map<string, string[]>; kinds: Map<string, Kind>; vars: Map<string, string>; consts: Set<string> }
/** Accolade ou parenthèse qui ferme celle de `i`. */
function closing(t: string, i: number): number {
  const a = t[i], b = a === '{' ? '}' : ')';
  for (let n = 0; i < t.length; i++) if (t[i] === a) n++; else if (t[i] === b && !--n) return i;
  return t.length;
}
/** Instructions d'un niveau : le corps des fonctions est remplacé par `{}`. */
function lines(t: string): string[] {
  let s = '';
  for (let i = 0; i < t.length; i++) if (t[i] === '{') { i = closing(t, i); s += '{};'; } else s += t[i];
  return s.split(';').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
}
const params = (s: string) => { const l: string[] = []; let n = 0, w = ''; for (const c of `${s},`) if (c === ',' && !n) { const x = w.split('=')[0].replace(/\[[^\]]*\]|\(\s*\)/g, '').match(/[A-Za-z_]\w*/g); if (x && !(x.length === 1 && x[0] === 'void')) l.push(x[x.length - 1]); w = ''; } else { if (c === '(' || c === '<') n++; else if (c === ')' || c === '>') n--; w += c; } return l; };
/** Fonction déclarée par une instruction. */
function fn(s: string): { n: string; type: string; ps: string[]; body: boolean; raw: string } | undefined {
  const i = s.indexOf('('), m = i > 0 ? /^(.*?)([~A-Za-z_]\w*) ?$/.exec(s.slice(0, i)) : null;
  if (!m || /\boperator\b|=/.test(m[1]) || /^(return|else|new|typedef|using)\b/.test(m[1])) return undefined;
  const raw = s.slice(i + 1, closing(s, i));
  return { n: m[2], type: m[1].replace(/\b(static|inline|const|virtual|explicit|extern|IRAM_ATTR)\b|[*&]/g, '').trim(), ps: params(raw), body: /\{\}$/.test(s), raw };
}
/** Garde les lignes écrites pour ce type de carte. Les autres conditions sont laissées telles quelles. */
function platform(t: string, esp: boolean): string {
  const on: (boolean | null)[] = [];
  return t.split('\n').map((l) => {
    const m = /^[ \t]*#[ \t]*(ifdef|ifndef|if|elif|else|endif)\b[ \t]*(\w*)/.exec(l), c = m?.[1];
    if (c === 'endif') on.pop();
    else if (c === 'ifdef' || c === 'ifndef') on.push(/^(ESP32|ARDUINO_ARCH_ESP32)$/.test(m![2]) ? esp === (c === 'ifdef') : /^__AVR/.test(m![2]) ? esp !== (c === 'ifdef') : null);
    else if (c === 'if') on.push(null);
    else if (c === 'else') { const w = on.pop(); on.push(w === null || w === undefined ? null : !w); }
    return c || on.includes(false) ? '' : l;
  }).join('\n');
}
export function index(src: string, esp = false): Index {
  const out: Index = { fns: new Map(), kinds: new Map(), vars: new Map(), consts: new Set() }, own = (n: string) => !n.startsWith('_') && !n.startsWith('~');
  const more = (l: Map<string, string[] | undefined>, n: string, ps?: string[]) => { const w = l.get(n); if (own(n) && (!l.has(n) || (ps && (!w || ps.length > w.length)))) l.set(n, ps); };
  let t = mask(platform(src, esp)).replace(/^[ \t]*#(?:[^\n]*\\\n)*[^\n]*/gm, (m) => { const d = /^\s*#\s*define\s+([A-Za-z_]\w*)(?:\(([^)]*)\))?/.exec(m); if (d && own(d[1])) { if (d[2] === undefined) out.consts.add(d[1]); else out.fns.set(d[1], params(d[2])); } return ''; });
  const names = (s: string, f: (n: string) => void) => s.replace(/\benum\b(?: class)?\s*(\w*)[^{;]*\{([^}]*)\}/g, (_, _n: string, l: string) => { l.split(',').forEach((x) => { const n = /[A-Za-z_]\w*/.exec(x)?.[0]; if (n && own(n)) f(n); }); return ''; });
  for (const re = /\b(?:class|struct)\s+([A-Za-z_]\w*)\s*(?:final\s*)?(?::\s*(?:public|private|protected)?\s*([A-Za-z_]\w*)[^{;]*)?\{/g; ;) {
    const m = re.exec(t);
    if (!m) break;
    const i = m.index + m[0].length - 1, j = closing(t, i), k: Kind = { has: new Map(), ...(m[2] ? { base: m[2] } : {}) };
    let open = m[0].trimStart().startsWith('struct');
    for (let s of lines(names(t.slice(i + 1, j), (n) => more(k.has, n)))) {
      for (let a; (a = /^(public|private|protected) ?: ?/.exec(s)); s = s.slice(a[0].length)) open = a[1] === 'public';
      if (!open || !s) continue;
      const f = fn(s);
      if (f) { if (f.type) more(k.has, f.n, f.ps); } else if (!/[()]|^(friend|typedef|using|class|struct)\b/.test(s)) for (const x of s.replace(/^[\w ]*?\w[\s*&]+(?=\w)/, '').split(',')) { const n = /^\W*([A-Za-z_]\w*)/.exec(x)?.[1]; if (n) more(k.has, n); }
    }
    // println() s'écrit comme print() : ses variantes viennent d'une macro.
    if (k.has.get('println')?.length === 0) k.has.set('println', k.has.get('print'));
    out.kinds.set(m[1], k);
    t = t.slice(0, m.index) + ' '.repeat(j + 1 - m.index) + t.slice(j + 1);
  }
  for (const s of lines(names(t, (n) => out.consts.add(n)))) {
    const f = fn(s), v = /^(?:(?:static|const|extern|volatile) )*([A-Za-z_]\w*)(?:<[^>]*>)? ?[*&]? ?([A-Za-z_]\w*) ?(?=$|[=([,{])/.exec(s);
    if (f && f.type && (f.body || !/^\s*[-\d"'&]/.test(f.raw)) && !(v && !f.body && f.raw.trim() && !/^\s*(?:const )?[\w:]+(?:<[^>]*>)?(?: ?[*&]+ ?| )\(?\w/.test(f.raw))) { if (own(f.n)) out.fns.set(f.n, f.ps.length > (out.fns.get(f.n)?.length ?? -1) ? f.ps : out.fns.get(f.n)!); } else if (v && own(v[2]) && v[1] !== 'typedef') out.vars.set(v[2], v[1]);
  }
  return out;
}

const cache = new Map<string, Index>();
const of = (name: string, text: string, esp: boolean) => { const k = `${esp} ${name}`; let x = cache.get(k); if (!x) cache.set(k, x = index(text, esp)); return x; };
/** Tout ce que les fichiers inclus apportent, et ce qu'ils incluent à leur tour. */
function around(text: string, esp: boolean): Index[] {
  const out = [of('', CORE, esp)], done = new Set<string>(), add = (t: string) => { for (const m of t.matchAll(/^[ \t]*#[ \t]*include[ \t]*[<"]([^>"\n]+)[>"]/gm)) { const s = done.has(m[1]) ? undefined : library(m[1]); done.add(m[1]); if (s !== undefined) { out.push(of(m[1], s, esp)); add(s); } } };
  add(text);
  return out;
}

export interface Word { n: string; /** paramètres, pour une fonction */ ps?: string[] }
export interface Hints { /** début du mot en cours */ from: number; list: Word[]; /** fonction dont on écrit les paramètres, et le rang du paramètre */ call?: { n: string; ps: string[]; i: number } }
/** Valeurs habituelles d'un paramètre. `pin` : les broches nommées dans le croquis. */
const USUAL = dict<string[]>({
  pinMode: ['pin', 'OUTPUT INPUT_PULLUP INPUT'], digitalWrite: ['pin', 'HIGH LOW'], digitalRead: ['pin'], analogRead: ['pin'], analogWrite: ['pin'], tone: ['pin'], noTone: ['pin'], pulseIn: ['pin', 'HIGH LOW'],
  attachInterrupt: ['', '', 'FALLING RISING CHANGE'], digitalPinToInterrupt: ['pin'], shiftOut: ['pin', 'pin', 'MSBFIRST LSBFIRST'], attach: ['pin'],
});
const COMMON = 'digitalWrite digitalRead pinMode analogRead analogWrite delay millis Serial HIGH LOW INPUT_PULLUP OUTPUT INPUT map constrain attachInterrupt tone noTone'.split(' ');
/** Fonctions les plus employées d'un objet : elles passent devant les autres. */
const OFTEN = 'beginTransmission requestFrom endTransmission println print begin available attach write read setCursor clear clearDisplay display setTextSize setTextColor setPixelColor show Color getKey readString parseInt'.split(' ');
const MANY = 14;

/** Mots qui conviennent à l'endroit du curseur. */
export function hints(text: string, at: number, esp = false): Hints {
  const m = mask(text), pre = m.slice(0, at), w = /[A-Za-z_]\w*$/.exec(pre)?.[0] ?? '', from = at - w.length, none: Hints = { from, list: [] };
  const line = text.slice(text.lastIndexOf('\n', at - 1) + 1, at), inc = /^\s*#\s*include\s*[<"]([\w./+-]*)$/.exec(line);
  if (inc) { const q = inc[1].toLowerCase(); return { from: at - inc[1].length, list: LIB_NAMES.filter((n) => !n.startsWith('__') && n.toLowerCase().includes(q)).slice(0, 40).map((n) => ({ n })) }; }
  // Dans un commentaire, un texte ou au milieu d'un mot : rien à proposer.
  if ((at && text[at - 1] !== m[at - 1]) || /^\w/.test(text.slice(at)) || /^\s*(\/\/|#)/.test(line)) return none;
  const near = around(text, esp), own = index(text, esp), all = [own, ...near], find = <T>(f: (x: Index) => T | undefined): T | undefined => { for (const x of all) { const v = f(x); if (v !== undefined) return v; } return undefined; };
  const kindOf = (n: string): string | undefined => {
    const k = find((x) => x.vars.get(n));
    if (k && find((x) => x.kinds.get(k))) return k;
    // Variable locale ou paramètre.
    for (const d of m.matchAll(new RegExp(`\\b([A-Za-z_]\\w*)[\\s*&]+${n}\\b(?=\\s*[;=,()\\[{])`, 'g'))) if (find((x) => x.kinds.get(d[1]))) return d[1];
    return k;
  };
  const members = (k: string | undefined) => { const l = new Map<string, string[] | undefined>(); for (let c = k, n = 0; c && n < 8; n++) { const x: Kind | undefined = find((q) => q.kinds.get(c!)); x?.has.forEach((ps, q) => { if (!l.has(q)) l.set(q, ps); }); c = x?.base; } return l; };
  const q = w.toLowerCase(), fits = (n: string) => n.toLowerCase().startsWith(q) && n !== w, word = (n: string, ps?: string[]): Word => (ps ? { n, ps } : { n });
  /** Appel en cours : sa parenthèse n'est pas encore fermée. */
  const call = ((): Hints['call'] => {
    for (let i = from - 1, n = 0, c = 0; i >= 0 && !(/[;{}]/.test(m[i]) && !n); i--) {
      if (m[i] === ')' || m[i] === ']') n++;
      else if (m[i] === ',' && !n) c++;
      else if (m[i] === '(' || m[i] === '[') {
        if (n--) continue;
        const f = /(?:([A-Za-z_]\w*)\s*(?:\.|->)\s*)?([A-Za-z_]\w*)\s*$/.exec(m.slice(0, i)), ps = !f || m[i] === '[' ? undefined : f[1] ? members(kindOf(f[1])).get(f[2]) : find((x) => x.fns.get(f[2]));
        return ps?.length && c < ps.length ? { n: f![2], ps, i: c } : undefined;
      }
    }
    return undefined;
  })();
  const dot = /([A-Za-z_]\w*)\s*(?:\[[^\]\n]*\]\s*)?(\.|->|::)\s*$/.exec(m.slice(0, from));
  if (dot) { const rank = (n: string) => (OFTEN.indexOf(n) + 1 || 99); return { from, list: [...members(dot[2] === '::' ? dot[1] : kindOf(dot[1]))].filter(([n]) => fits(n)).sort(([a], [b]) => rank(a) - rank(b)).slice(0, 60).map(([n, ps]) => word(n, ps)) }; }
  const seen = new Set<string>(), list: Word[] = [], put = (n: string, ps?: string[]) => { if (!seen.has(n) && fits(n)) { seen.add(n); list.push(word(n, ps)); } };
  const usual = call && USUAL[call.n]?.[call.i];
  if (usual) { if (usual === 'pin') for (const d of m.matchAll(/\bconst\s+(?:int|byte|uint8_t)\s+([A-Za-z_]\w*)\s*=\s*(?:A?\d+)\s*[;,]/g)) put(d[1]); else usual.split(' ').forEach((n) => put(n)); }
  if (w.length > 1 || (w && list.length)) {
    if (w.length > 1) {
      own.fns.forEach((ps, n) => put(n, ps));
      for (const d of m.match(/\b[A-Za-z_]\w{2,}\b/g) ?? []) if (d !== w && !WORDS.includes(d)) put(d, find((x) => x.fns.get(d)));
      COMMON.forEach((n) => put(n, near[0].fns.get(n)));
      for (const x of [...near.slice(1), near[0]]) { x.vars.forEach((_, n) => put(n)); x.kinds.forEach((_, n) => { if (!/^_|^StringSum|^Printable$/.test(n)) put(n); }); x.fns.forEach((ps, n) => put(n, ps)); x.consts.forEach((n) => put(n)); }
      WORDS.forEach((n) => put(n));
      // Un mot déjà complet n'a pas besoin de suite.
      list.sort((a, b) => Number(b.n.startsWith(w)) - Number(a.n.startsWith(w)));
    }
  }
  return { from, list: list.slice(0, MANY), ...(call ? { call } : {}) };
}
