import type { Project } from '../model/types';
import { BRANDS, FAMILIES, type Brand, type Family, type Product } from './catalog';
import { fits, makerOf, plainRef, refOf, sizeText, type Fit } from './choose';

/** Ligne de nomenclature : appareils identiques, ou accessoire (`extra`) à commander avec eux. */
export interface PartLine { key: string; tags: string[]; name: string; value: string; maker: string; ref: string; /** proposée d'après le schéma */ auto: boolean; /** référence formée d'après le code de la gamme */ guess: boolean; size: string; label: string; qty: number; ids: string[]; extra?: boolean }
const order = new Intl.Collator('fr', { numeric: true });
export function partList(p: Project, list: Fit[] = fits(p)): PartLine[] {
  const lines = new Map<string, PartLine>();
  const add = (l: PartLine) => {
    const o = lines.get(l.key); if (!o) { lines.set(l.key, l); return; }
    o.qty += l.qty; o.ids.push(...l.ids); o.tags.push(...l.tags.filter((t) => !o.tags.includes(t) || t === '—')); if (l.label && !o.label.split(', ').includes(l.label)) o.label = o.label ? `${o.label}, ${l.label}` : l.label;
  };
  for (const f of list) {
    const { m, name, value, label } = f.g, x = f.product, ref = refOf(f), maker = makerOf(f), ids = [m.s.id];
    const coils = (m.def.marks ?? []).flatMap((k, i) => (k.pre === 'YV' ? m.s.params?.marks?.[i] || [] : [])), tag = `${m.s.tag || '—'}${coils.length ? ` (${coils.join(', ')})` : ''}`;
    add({ key: [m.def.id, value, f.own ?? `${maker} ${ref} ${x.name}`, f.auto].join('|'), tags: [tag], name, value, maker, ref, auto: f.auto && !!ref, guess: !f.own && !!x.guess, size: f.own ? '' : sizeText(x), label, qty: 1, ids });
    if (!f.own) for (const e of f.plus) add({ key: `+|${e.brand ?? x.brand}|${e.ref}|${e.name}`, tags: [m.s.tag || '—'], name: e.name, value: '', maker: e.ref ? BRANDS[(e.brand ?? x.brand)!] ?? '' : '', ref: e.ref, auto: !!e.ref, guess: false, size: '', label: '', qty: e.qty ?? 1, ids, extra: true });
  }
  for (const l of lines.values()) l.tags.sort(order.compare);
  return [...lines.values()].sort((a, b) => Number(!!a.extra) - Number(!!b.extra) || order.compare(a.tags[0], b.tags[0]));
}
/** État d'une référence, tel qu'il s'écrit dans la nomenclature. */
export const stateOf = (l: PartLine) => (!l.ref ? 'À choisir' : l.auto ? (l.guess ? 'Proposée, code à vérifier' : 'Proposée') : 'Choisie');

/** Gammes d'une marque, réunies par nom, avec les symboles qu'elles réalisent. */
export function rangesOf(brand: Brand): { name: string; items: { f: Family; def: string }[] }[] {
  const m = new Map<string, { f: Family; def: string }[]>();
  for (const f of FAMILIES) if (f.brand === brand) m.set(f.range, [...(m.get(f.range) ?? []), ...f.defs.map((def) => ({ f, def }))]);
  return [...m].map(([name, items]) => ({ name, items }));
}

let all: { def: string; x: Product; k: string }[] | null = null;
/** Articles dont la référence contient le texte cherché ; au moins trois signes dont un chiffre. */
export function findRef(q: string, max = 12): { def: string; x: Product }[] {
  const k = plainRef(q); if (k.length < 3 || !/\d/.test(k)) return [];
  if (!all) { const seen = new Set<string>(); all = FAMILIES.flatMap((f) => f.defs.flatMap((def) => f.make(def).map((x) => ({ def, x, k: plainRef(x.ref) })))).filter((o) => o.x.ref && !seen.has(o.k) && !!seen.add(o.k)); }
  const out = all.filter((o) => o.k.startsWith(k)); if (out.length < max) out.push(...all.filter((o) => o.k.includes(k) && !o.k.startsWith(k)));
  return out.slice(0, max);
}
/** Article de la même gamme dont le choix `i` vaut `v`, au plus près des autres choix. */
export function sibling(list: Product[], now: Product, i: number, v: string): Product {
  const name = now.opts[i]?.[0], near = (x: Product) => x.opts.reduce((n, [k, w], j) => n + (now.opts.some(([a, b]) => a === k && b === w) ? 1 / (j + 1) : 0), 0);
  return list.filter((x) => x.opts.some(([k, w]) => k === name && w === v)).reduce((b, x) => (near(x) > near(b) ? x : b));
}
