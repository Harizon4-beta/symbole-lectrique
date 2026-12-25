import type { Project } from '../model/types';
import { BRANDS, FAMILIES, fr, type Brand, type Family, type Product } from './catalog';
import { fits, makerOf, plainRef, refOf, sizeText, type Fit } from './choose';
import type { Plan } from './layout';

/** Ligne de nomenclature : appareils identiques, ou accessoire (`extra`) à commander avec eux. */
export interface PartLine { key: string; tags: string[]; name: string; value: string; maker: string; ref: string; /** proposée d'après le schéma */ auto: boolean; /** référence formée d'après le code de la gamme */ guess: boolean; size: string; label: string; qty: number; ids: string[]; extra?: boolean; /** coffret où il se trouve, pour ce qui n'est pas sur le schéma */ at?: string }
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
    for (const e of [...(f.own ? [] : f.plus), ...(f.locks ?? []).map((l) => l.e)]) add({ key: `+|${e.brand ?? x.brand}|${e.ref}|${e.name}`, tags: e.tags ?? [m.s.tag || '—'], name: e.name, value: '', maker: e.ref ? BRANDS[(e.brand ?? x.brand)!] ?? '' : '', ref: e.ref, auto: !!e.ref, guess: false, size: '', label: '', qty: e.qty ?? 1, ids, extra: true });
  }
  for (const l of lines.values()) l.tags.sort(order.compare);
  return [...lines.values()].sort((a, b) => Number(!!a.extra) - Number(!!b.extra) || order.compare(a.tags[0], b.tags[0]));
}
/** Butées de bornier vérifiées dans les catalogues. */
const STOP: Partial<Record<Brand, string>> = { schneider: 'NSYTRAABV35', legrand: '037510' };
/** Enveloppes et accessoires que demande l'implantation : platine, rails, goulottes, bornes ajoutées, butées et presse-étoupes. */
export function fittings(o: Plan): PartLine[] {
  const lines = new Map<string, PartLine>(), sum = new Map<string, number>();
  const add = (at: string, tag: string, name: string, more: Partial<PartLine> = {}) => { const ref = more.ref ?? '', key = `${name}|${ref}`, l = lines.get(key); if (!l) { lines.set(key, { key: `@${key}`, tags: [tag], name, value: '', maker: '', ref, auto: !!ref, guess: false, size: '', label: '', qty: 1, ids: [], extra: true, at, ...more }); return; } l.qty += more.qty ?? 1; if (!l.tags.includes(tag)) l.tags.push(tag); };
  for (const c of o.cabs) {
    const e = c.enc; if (!e) continue; const maker = e.brand ? BRANDS[e.brand] : '';
    add(c.key, c.tag, `${{ wall: 'Coffret mural ', floor: '', mod: '', desk: '', buttons: '', junction: '' }[e.kind]}${e.name.replace(/ \d[\d,]* × .*$/, '')}`, { ref: e.ref, maker, guess: !!e.guess, size: `${fr(e.w)} × ${fr(e.h)} × ${fr(e.d)} mm`, label: c.title });
    if (e.plate) add(c.key, c.tag, 'Platine pleine', { ref: e.plate, maker });
    if (e.kind === 'mod' || e.kind === 'buttons') continue;
    const cut = (name: string, mm: number) => { const k = `${name}, longueur 2 m`, was = sum.get(k) ?? 0, n = was + mm * 1.05; sum.set(k, n); add(c.key, c.tag, k, { qty: Math.ceil(n / 2000) - Math.ceil(was / 2000) }); };
    for (const r of c.rails) cut('Rail DIN 35 × 7,5 mm', r.w); for (const d of c.ducts) cut(`Goulotte de câblage ajourée ${fr(d.v ? d.w : d.h)} × ${fr(d.d)} mm`, d.v ? d.h : d.w);
    const strips = new Map<string, string>(); for (const i of c.items) if (i.look === 'term') { if (!strips.has(i.tag)) strips.set(i.tag, i.maker); if (i.term) add(c.key, `${c.tag}-${i.tag}`, i.name, { ref: i.ref, maker: i.maker }); }
    for (const [t, m] of strips) { const b = (Object.keys(BRANDS) as Brand[]).find((k) => BRANDS[k] === m), ref = (b && STOP[b]) ?? ''; add(c.key, `${c.tag}-${t}`, 'Butée de bornier', { ref, maker: ref ? m : '', qty: 2 }); }
    for (const g of c.glands) add(c.key, c.tag, `Presse-étoupe ${g.size}`);
  }
  return [...lines.values()].filter((l) => l.qty > 0);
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
