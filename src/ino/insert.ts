import type { Piece } from './recipes';

/* Ajoute un morceau de code à un croquis, chaque partie à sa place. */

/** Croquis où commentaires et textes sont remplacés par des blancs, à longueur égale : les accolades qui restent sont celles du programme. */
export const mask = (s: string) => s.replace(/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?/g, (m) => m.replace(/[^\n]/g, ' '));
/** Fonction sans paramètre : `at`, début de sa ligne, ou son début si la ligne porte autre chose avant ; `open`, `close` : ses accolades. */
export function body(m: string, name: string): { at: number; open: number; close: number } | undefined {
  const r = new RegExp(`\\bvoid\\s+${name}\\s*\\(\\s*(?:void)?\\s*\\)\\s*\\{`).exec(m);
  if (!r) return undefined;
  const open = r.index + r[0].length - 1, line = m.lastIndexOf('\n', r.index - 1) + 1, at = r.index && m.slice(line, r.index).trim() ? r.index : line;
  for (let i = open, n = 0; i < m.length; i++) if (m[i] === '{') n++; else if (m[i] === '}' && !--n) return { at, open, close: i };
  return undefined;
}
const code = (l: string) => l.replace(/\/\/.*$/, '').trim();

/** Insère `p` et rend le nouveau texte. `at` : endroit à montrer. `baud` : vitesse du moniteur série, si le morceau s'en sert le premier. */
export function insert(text: string, p: Piece, baud = 9600): { text: string; at: number } {
  let t = text, at = -1;
  const put = (i: number, s: string, show = false) => { t = t.slice(0, i) + s + t.slice(i); if (show) at = i; else if (at >= i) at += s.length; };
  /** Fin de ligne avant `i`, sans les blancs qui la précèdent. */
  const lineOf = (i: number) => t.lastIndexOf('\n', i - 1) + 1;
  const end = (s: string[]) => { t = t.replace(/\s*$/, ''); put(t.length, `${t ? '\n\n' : ''}${s.join('\n')}\n`); };
  for (const n of ['setup', 'loop']) if (!body(mask(t), n)) end([`void ${n}() {`, '}']);
  if (p.fns?.length) { end(p.fns); if (!p.loop?.length) at = t.length - p.fns.join('\n').length - 1; }
  /** Lignes ajoutées à la fin d'une fonction. */
  const into = (name: string, l: string[], gap: boolean, show: boolean) => {
    const b = body(mask(t), name)!, empty = !t.slice(b.open + 1, b.close).trim();
    // L'accolade peut suivre du code sur la même ligne : elle passe alors à la ligne.
    const own = !t.slice(lineOf(b.close), b.close).trim() && lineOf(b.close) > b.open, i = empty ? b.open + 1 : own ? lineOf(b.close) : b.close - / *$/.exec(t.slice(b.open + 1, b.close))![0].length;
    const s = l.map((x) => (x ? `  ${x}` : '')).join('\n');
    if (empty) { t = t.slice(0, b.open + 1) + t.slice(b.close); put(i, `\n${s}\n`, show); if (show) at++; } else { if (!own) t = t.slice(0, i) + t.slice(b.close); put(i, `${own ? '' : '\n'}${gap ? '\n' : ''}${s}\n`, show); if (show && gap) at++; }
  };
  if (p.loop?.length) into('loop', p.loop, true, true);
  const b = body(mask(t), 'setup')!, inside = t.slice(b.open + 1, b.close), have = new Set(inside.split('\n').map(code)), busy = mask(inside);
  const l = (p.setup ?? []).filter((s) => { const c = code(s), once = /^(\w+)\.begin\(/.exec(c)?.[1]; return !have.has(c) && !(once && (once === 'Wire' || once === 'SPI' || once === 'Serial') && busy.includes(`${once}.begin(`)); });
  if (l.length) into('setup', l, false, at < 0);
  if ([...(p.loop ?? []), ...(p.setup ?? []), ...(p.fns ?? [])].some((s) => /\bSerial\./.test(s)) && !/\bSerial\s*\.\s*begin\s*\(/.test(mask(t))) { const s = body(mask(t), 'setup')!; put(s.open + 1, `\n  Serial.begin(${baud});${/^[ \t]*\n/.test(t.slice(s.open + 1)) ? '' : '\n'}`); }
  if (p.decl?.length) {
    // Juste avant setup(), au-dessus du commentaire qui l'annonce.
    let i = body(mask(t), 'setup')!.at;
    while (i > 0 && /^[ \t]*\/\//.test(t.slice(lineOf(i - 1), i - 1)) && lineOf(i - 1) > 0) i = lineOf(i - 1);
    put(i, `${i && !/\n\s*\n$/.test(t.slice(0, i)) ? '\n' : ''}${p.decl.join('\n')}\n\n`);
    if (at < 0) at = i;
  }
  const inc = (p.inc ?? []).filter((n) => !new RegExp(`^[ \\t]*#[ \\t]*include[ \\t]*[<"]${n.replace(/[.+]/g, '\\$&')}[>"]`, 'm').test(t));
  if (inc.length) {
    const all = [...t.matchAll(/^[ \t]*#[ \t]*include[^\n]*(?:\n|$)/gm)], last = all[all.length - 1], s = inc.map((n) => `#include <${n}>`).join('\n');
    if (last) put(last.index + last[0].length, `${last[0].endsWith('\n') ? '' : '\n'}${s}\n`);
    else {
      // Après le commentaire de tête.
      const head = /^(?:[ \t]*\/\/[^\n]*(?:\n|$)|\s*\/\*[\s\S]*?\*\/[ \t]*(?:\n|$))+/.exec(t)?.[0].length ?? 0;
      put(head, `${head ? '\n' : ''}${s}\n${/^\s*\n/.test(t.slice(head)) ? '' : '\n'}`);
    }
  }
  return { text: t, at: Math.max(0, at) };
}
/** Lignes de `now` qui ne viennent pas de `was`, dans l'ordre. */
export function fresh(was: string, now: string): Set<number> {
  const a = was.split('\n'), out = new Set<number>();
  let i = 0;
  now.split('\n').forEach((l, n) => { if (i < a.length && a[i] === l) i++; else if (l.trim()) out.add(n + 1); });
  return out;
}
