import { ALL_WIRE_COLORS } from '../model/colors';
import { fr } from './catalog';
import { isPad } from './enclosures';
import type { Cabinet, Item, Plan } from './layout';
import { coreText, type Cable, type Core, type LinkNet } from './links';
import type { Strand, Tip } from './route';

/* Carnets de l'implantation : fils à couper, câbles et borniers. Ils servent à l'écran, au dossier PDF et aux fichiers CSV. */

const order = new Intl.Collator('fr', { numeric: true });
export const everyCab = (o: Plan): Cabinet[] => (o.field ? [...o.cabs, o.field] : o.cabs);
/** Bout d'un câble : le réseau, un appareil de la machine ou un coffret. */
export const nameOf = (o: Plan, key: string) => (key === '~réseau' ? 'Réseau' : key.startsWith('~') ? o.field?.items.find((i) => `~${i.id}` === key)?.tag || 'Machine' : o.cabs.find((c) => c.key === key)?.tag ?? key);
export const tipText = (t: Tip) => `${t.tag}${t.n ? `:${t.n}` : ''}`;
export const ROLE = { ph: 'puissance', n: 'neutre', ac: 'commande', dc: 'commande', pe: 'terre' } as const;
export const metres = (mm: number) => (mm / 1000).toFixed(2).replace('.', ',');
export const colorName = (s: Pick<Strand, 'kind' | 'hex'>) => (s.kind === 'pe' ? 'Vert/jaune' : ALL_WIRE_COLORS.find((c) => c.hex === s.hex)?.name ?? '');
export const titleOf = (c: Cabinet) => (c.kind === 'terrain' ? c.title : `${c.tag} ${c.title}`);
/** Coffret où se trouve l'appareil qui porte ce symbole ; vide s'il n'est placé nulle part. */
export const placeOf = (o: Plan, id: string) => everyCab(o).find((c) => c.items.some((i) => i.ids.includes(id)))?.key ?? '';
/** Appareils d'un coffret, sans les bornes ni la poignée reportée en façade. */
export const devicesOf = (c: Cabinet) => c.items.filter((i) => i.f && i.look !== 'term' && !i.id.endsWith('|poignée')).sort((a, b) => Number(!a.tag) - Number(!b.tag) || order.compare(a.tag, b.tag));

/** Fils à préparer dans les coffrets : les conducteurs des câbles extérieurs sont au carnet des borniers. */
export const WIRE_HEAD = ['Coffret', 'Fil', 'Couleur', 'Section (mm²)', 'De', 'Vers', 'Longueur (m)', 'Circuit'];
export const wireRows = (o: Plan): string[][] => o.cabs.flatMap((c) => c.strands.filter((s) => !s.cable).sort((a, b) => order.compare(a.name || '~', b.name || '~')).map((s) => [c.tag, s.name, colorName(s), fr(s.mm2), tipText(s.a), tipText(s.b), metres(s.len), ROLE[s.kind]]));

export const CABLE_HEAD = ['Câble', 'De', 'Vers', 'Composition (mm²)', 'Diamètre (mm)', 'Presse-étoupe', 'Conducteurs', 'Fonction'];
/** Conducteur d'un câble. Une boîte à boutons, en matière isolante, n'a pas de terre où raccorder le vert/jaune. */
export const coreName = (o: Plan, k: Cable, c: Core) => `${coreText(c)}${c.kind === 'pe' && o.cabs.some((x) => isPad(x) && (x.key === k.from || x.key === k.to)) ? ' (isolé, en attente)' : ''}`;
export const cableRows = (o: Plan): string[][] => o.links.cables.map((k) => [k.id, nameOf(o, k.feed ? k.to : k.from), nameOf(o, k.feed ? k.from : k.to), k.text, fr(k.od), k.gland, k.cores.map((c) => coreName(o, k, c)).join(', '), k.name]);

/** Raccordement à l'autre bout du câble. */
function farEnd(o: Plan, k: Cable, here: string, net: LinkNet | undefined, pe: boolean): string {
  const far = k.from === here ? k.to : k.from; if (far === '~réseau') return 'Réseau';
  const t = far.startsWith('~') ? undefined : o.links.terms.get(far)?.find((x) => x.cable === k && (pe ? x.pe : x.net === net && !x.pe)); if (t) return `${nameOf(o, far)} ${t.strip}:${t.label}`;
  const e = net?.ends.find((x) => x.place === far), n = pe ? 'PE' : e?.n ?? '', tag = e?.f.g.m.s.tag || nameOf(o, far); return `${far.startsWith('~') ? '' : `${nameOf(o, far)} `}${tag}${n ? `:${n}` : ''}`;
}
/** Le conducteur aboutit-il à cette borne ? Les bornes de terre portent toutes le même nom : la position départage. */
function lands(i: Item, t: Tip, q: readonly number[] | undefined): boolean { return t.tag === i.tag && t.n === i.text && !!q && Math.abs(q[0] - i.x - i.w / 2) < i.w * 0.6 && q[1] > i.y - 12 && q[1] < i.y + i.h + 12; }
export interface TermLine { c: Cabinet; strip: string; n: string; wire: string; mm2: string; inside: string[]; cable: string; outside: string }
/** Bornes dans l'ordre du rail : à gauche ce qui part dans le coffret, à droite le câble et l'appareil raccordé. */
export function termLines(o: Plan): TermLine[] {
  return o.cabs.flatMap((c): TermLine[] => {
    const items = c.items.filter((i) => i.look === 'term');
    // Boîte de raccordement d'une centrale : ses bornes ne sont pas dessinées une à une.
    if (!items.length) return (o.links.terms.get(c.key) ?? []).map((t) => ({ c, strip: t.strip, n: t.label, wire: t.net?.name ?? '', mm2: fr(t.mm2), inside: t.pe ? [] : (t.net?.ends ?? []).filter((e) => e.place === c.key).map((e) => tipText({ tag: e.f.g.m.s.tag, n: e.n, ids: [] })), cable: t.cable?.id ?? '', outside: t.cable ? farEnd(o, t.cable, c.key, t.net, t.pe) : '' }));
    return items.sort((a, b) => order.compare(a.tag, b.tag) || order.compare(a.id, b.id)).map((i) => {
      const ends = c.strands.flatMap((s) => (lands(i, s.a, s.pts[0]) ? [{ s, to: s.b }] : lands(i, s.b, s.pts[s.pts.length - 1]) ? [{ s, to: s.a }] : [])), core = ends.find((e) => e.s.cable)?.s, k = core?.cable ?? i.term?.cable, net = i.term?.net ?? ends[0]?.s.net, pe = i.text === 'PE', inside = ends.filter((e) => !e.s.cable).map((e) => tipText(e.to));
      return { c, strip: i.tag, n: i.text, wire: net?.name ?? '', mm2: fr(i.term?.mm2 ?? ends[0]?.s.mm2 ?? 0).replace(/^0$/, ''), inside: pe && !inside.length ? ['rail'] : inside, cable: k?.id ?? '', outside: k ? farEnd(o, k, c.key, net, pe) : '' };
    });
  });
}
export const TERM_HEAD = ['Coffret', 'Borne', 'Fil', 'Section (mm²)', 'Côté coffret', 'Câble', 'Côté extérieur'];
export const termRows = (o: Plan): string[][] => termLines(o).map((t) => [t.c.tag, `${t.strip}:${t.n}`, t.wire, t.mm2, t.inside.join(', '), t.cable, t.outside]);
