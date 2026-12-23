import { mask } from './insert';

/* Aides à la frappe : ce qu'il faut écrire à la place de la touche. Un remplacement va de `a` à `b` ; `back` : recul du curseur depuis la fin. */
export interface Put { a: number; b: number; s: string; back: number; /** texte à laisser sélectionné */ hold?: boolean }
const STEP = '  ';
const startOf = (t: string, i: number) => t.lastIndexOf('\n', i - 1) + 1;
const endOf = (t: string, i: number) => { const j = t.indexOf('\n', i); return j < 0 ? t.length : j; };
const blank = (s: string) => /^[ \t]*/.exec(s)![0];
/** Accolade ouvrante qui correspond à une fermeture placée en `i`. */
function opening(m: string, i: number): number { for (let n = 0, j = i - 1; j >= 0; j--) if (m[j] === '}') n++; else if (m[j] === '{' && n-- === 0) return j; return -1; }

/** Entrée : garde le retrait, l'augmente après une accolade, et la referme si elle ne l'est pas. */
export function enter(t: string, a: number, b: number): Put {
  const m = mask(t), s = startOf(t, a), head = m.slice(s, a), ind = blank(t.slice(s, a)), rest = t.slice(b, endOf(t, b)), brace = /\{\s*$/.test(head);
  const deep = brace || /\(\s*$/.test(head) || /^\s*(case\b.*|default\s*):\s*$/.test(head) || (/^\s*(if|for|while)\b.*\)\s*$|^\s*else\s*$/.test(head) && !rest.trim());
  let tail = '';
  if (brace && /^\s*\}/.test(rest)) tail = `\n${ind}`;
  else if (brace && !rest.trim() && (m.match(/\{/g)?.length ?? 0) > (m.match(/\}/g)?.length ?? 0)) tail = `\n${ind}}`;
  // Les espaces qui suivaient le curseur ne s'ajoutent pas au retrait.
  return { a, b: b + (tail || !rest.trim() ? 0 : blank(rest).length), s: `\n${ind}${deep ? STEP : ''}${tail}`, back: tail.length };
}
/** Accolade fermante en début de ligne : elle se range sous le début du bloc. */
export function close(t: string, a: number, b: number): Put | undefined {
  const m = mask(t), s = startOf(t, a), o = /^[ \t]*$/.test(t.slice(s, a)) ? opening(m, s) : -1;
  return o < 0 ? undefined : { a: s, b, s: `${blank(t.slice(startOf(t, o)))}}`, back: 0 };
}
/** Tabulation : avance au prochain retrait, ou décale les lignes choisies. */
export function tab(t: string, a: number, b: number, out: boolean): Put | undefined {
  const s = startOf(t, a), many = t.slice(a, b).includes('\n');
  if (!many && !out) return { a, b, s: ' '.repeat(2 - ((a - s) % 2)), back: 0 };
  const e = endOf(t, many && t[b - 1] === '\n' ? b - 1 : b), was = t.slice(s, e), now = was.split('\n').map((l) => (out ? l.replace(/^( {1,2}|\t)/, '') : l.trim() ? STEP + l : l)).join('\n');
  if (now === was) return undefined;
  return many ? { a: s, b: e, s: now, back: 0, hold: true } : { a: s, b: e, s: now, back: Math.max(0, Math.min(now.length, e - a)) };
}
/** Met les lignes choisies en commentaire, ou les en retire. */
export function remark(t: string, a: number, b: number): Put {
  const s = startOf(t, a), e = endOf(t, b > a && t[b - 1] === '\n' ? b - 1 : b), l = t.slice(s, e).split('\n'), full = l.filter((x) => x.trim()), off = full.length > 0 && full.every((x) => /^\s*\/\//.test(x)), pad = Math.min(...(full.length ? full : l).map((x) => blank(x).length));
  const now = l.map((x) => (off ? x.replace(/^(\s*)\/\/ ?/, '$1') : x.trim() || !full.length ? `${x.slice(0, pad)}// ${x.slice(pad)}` : x)).join('\n');
  return { a: s, b: e, s: now, back: l.length > 1 ? 0 : Math.max(0, Math.min(now.length, e - b)), hold: l.length > 1 };
}

const SIGN: Record<string, string> = { '“': '"', '”': '"', '„': '"', '‟': '"', '‘': '\'', '’': '\'', '‚': '\'', '´': '\'', '–': '-', '—': '--', '−': '-', '×': '*', '÷': '/', '≤': '<=', '≥': '>=', '≠': '!=', '…': '...', '\u00a0': ' ', '\u202f': ' ', '\u2009': ' ' };
const ODD = /[“”„‟‘’‚´–—−×÷≤≥≠…\u00a0\u202f\u2009]/g;
/** Remplace la typographie des claviers et des pages web par les signes du langage, hors des commentaires et des textes. */
export const straight = (s: string) => (s.search(ODD) < 0 ? s : s.replace(/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|[“”„‟]([^“”„‟"\n]*)[“”„‟]|[“”„‟‘’‚´–—−×÷≤≥≠…\u00a0\u202f\u2009]/g, (m, q: string | undefined) => (q !== undefined ? `"${q}"` : m.length === 1 ? SIGN[m] : m)));
/** Ce que l'on écrit à la fin de `pre` : un commentaire, un texte ouvert par ce guillemet, ou du code. */
export function inside(pre: string): '' | '/' | '"' | "'" {
  for (const m of pre.matchAll(/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?/g)) {
    const w = m[0];
    if (m.index + w.length < pre.length) continue;
    if (w[0] === '/') return w[1] === '*' && w.length > 3 && w.endsWith('*/') ? '' : '/';
    return /^(["'])(?:\\.|(?!\1)[^\\])*\1$/.test(w) ? '' : (w[0] as '"' | "'");
  }
  return '';
}
/** Signe tapé en `at`. Un texte entre guillemets garde ses apostrophes, mais ce sont des guillemets droits qui le ferment. */
export function typed(t: string, at: number, s: string): string {
  const w = s.search(ODD) < 0 ? '/' : inside(t.slice(0, at));
  return w === '/' ? s : w === '"' ? s.replace(/[“”„‟]/g, '"').replace(/[\u00a0\u202f\u2009]/g, ' ') : s.replace(ODD, (c) => SIGN[c]);
}
/** Croquis lu dans un fichier : fins de ligne et tabulations ordinaires. */
export const tidy = (s: string) => s.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/^\t+/gm, (m) => STEP.repeat(m.length));
