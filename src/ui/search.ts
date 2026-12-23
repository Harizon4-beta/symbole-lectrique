import type { SymbolDef } from '../model/types';

/** Un nombre et son unité ne font qu'un mot. « 5/2 a poussoir » et « 4 a 20 mA » ne sont pas des ampères. */
const MEASURE = /(^|[^/\d,])(\d+(?:,\d+)?)\s*(ma|a(?!\s+\d)|k?w|v|bar|mm|[mgk]?z)(?![a-z])/g;
/** Texte de recherche : sans accents, traits d'union ni « h » (magnéto-thermique s'écrit de bien des façons). « 5/2 » reste entier, « 24 V » et « 24V » se valent. */
export const plain = (s: string) => s.normalize('NFD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/([a-z])h+/g, '$1').replace(/h+(?=[a-z])/g, '')
  .replace(/(\d)-(?=\d)/g, '$1 ').replace(/(\d)\.(?=\d)/g, '$1,').replace(/-/g, '').replace(/['’();:]|[/,](?!\d)/g, ' ').replace(/(^|\D)\//g, '$1 ')
  .replace(/(\d)\s*v(dc|ac|cc|ca)(?![a-z])/g, '$1 v $2').replace(MEASURE, '$1$2$3');

/** Mots de liaison, sans intérêt entre deux autres : « capteur de distance ». Seuls, ils se cherchent : « OU », « ET », « AU ». */
const LINK = 'a au aux avec d de des du en et l la le les ou par pour sur un une'.split(' ');
const bare = (s: string) => s.trim().replace(/(^|[\s(])(?:[dl]['’]|(?:à|au|aux|avec|de|des|du|en|et|la|le|les|ou|par|pour|sur|un|une)(?=\s))/g, '$1');
const ALIAS: Record<string, string[]> = { nf: ['nc'], nc: ['nf'], dc: ['cc', 'continu'], cc: ['dc', 'continu'], ac: ['ca', 'alternatif'], ca: ['ac', 'alternatif'] };

/** Les mots cherchés, chacun avec ses autres formes : singulier d'un pluriel, « NF » pour « NC ». */
function wordsOf(q: string): string[][] {
  const all = plain(bare(q)).split(/\s+/).filter(Boolean), kept = all.filter((w) => !LINK.includes(w));
  return (kept.length ? kept : all).map((w) => [w, ...(ALIAS[w] ?? []), ...(w.length > 3 && /[a-rt-z]s$/.test(w) ? [w.slice(0, -1)] : []), ...(/aux$/.test(w) ? [w.slice(0, -1), `${w.slice(0, -2)}l`] : [])]);
}

const kind = (c = ' ') => (c >= 'a' && c <= 'z' ? 1 : c >= '0' && c <= '9' ? 2 : 0);
/** Vrai si un mot continue au-delà de `c`, vers son voisin. */
const joined = (c: string, next?: string) => kind(c) > 0 && kind(c) === kind(next);
/** Place d'un mot dans un texte : 0 mot entier, 1 début de mot, 2 à l'intérieur d'un mot. */
function place(text: string, w: string, inside: number): number {
  const num = /^\d+$/.test(w), word = /^[a-z]+$/.test(w);
  let best = Infinity;
  for (let i = text.indexOf(w); i >= 0 && best; i = text.indexOf(w, i + 1)) {
    const r = joined(w[0], text[i - 1]) ? 2 : joined(w[w.length - 1], text[i + w.length]) ? 1 : 0;
    // « 5 » n'est pas « 25 », et un mot court ne compte qu'en début de mot : « ILS » n'est pas dans « fils ».
    if (num ? r === 0 : r < 2 || !word || w.length >= inside) best = Math.min(best, r);
  }
  return best;
}

export interface Entry<T> { it: T; name: string; more: string }
export const entry = <T>(it: T, name: string, ...more: (string | undefined)[]): Entry<T> => ({ it, name: plain(bare(name)), more: plain(bare(more.filter(Boolean).join(' '))) });

/** Mot qui désigne toute une catégorie : « capteur » trouve aussi un détecteur inductif. */
const KIND: Record<string, string> = { alim: 'alimentation', prot: 'protection', pre: 'préactionneur', cmd: 'commande', capt: 'capteur', act: 'actionneur', sig: 'signalisation', tert: 'tertiaire', plan: 'implantation' };
export const symbolEntry = (d: SymbolDef) => entry(d, d.name, d.prefix, d.keys, d.sub, KIND[d.cat]);

/** Ce qui contient tous les mots cherchés, le plus proche d'abord ; null si la recherche est vide. */
export function search<T>(q: string, list: Entry<T>[]): T[] | null {
  const words = wordsOf(q);
  if (!words.length) return null;
  // À égalité, « potentiomètre » est d'abord celui qui s'appelle ainsi, et « module 8 relais » passe avant « SM 1222 DQ 8 × Relais ».
  const phrase = words.map(([w]) => w).join(' ');
  const rank = (e: Entry<T>) => words.reduce((sum, f) => sum + Math.min(...f.map((w) => Math.min(place(e.name, w, 4), 3 + place(e.more, w, 6)))), (words[0].some((w) => e.name.startsWith(w)) ? 0 : 0.5) + (e.name === phrase ? 0 : e.name.includes(phrase) ? 0.1 : 0.2));
  return list.map((e, i) => ({ e, i, r: rank(e) })).filter((x) => x.r < Infinity).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.e.it);
}
