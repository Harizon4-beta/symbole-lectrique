import { STEP, type Folio, type Project, type Pt, type SymbolDef, type SymInst, type Wire } from './types';
import { boxOf, hitBoxes, textBox, uid, type Box } from './geom';
import { allSyms, auxTerms, awaitedTag, crossRefs, isPoles, nextTag } from './devices';
import { normTag } from './netlist';
import { sheetOf } from './sheet';
import { blockOf, contentBoxes, drawn, partnerOf, SUPPLY, type Block } from '../symbols/blocks';
import { getDef } from '../symbols/registry';
import { emptyFolio } from '../templates/builder';

/* ── Place libre ── */
const isEmpty = (f: Folio) => !f.syms.length && !f.wires.length && !f.texts.length && !f.frames.length;
const corners = (r: Box): Pt[] => [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }];

/** Décalage à donner à `box` pour la loger sur un folio sans rien toucher : au plus près de `want` (`row` : de préférence sur la même ligne), sinon en haut à gauche. */
export function freeSpot(p: Project, f: Folio, box: Box, want?: Pt, gap = 20, row = false): Pt | null {
  const a = sheetOf(p.format).area;
  const busy = [...contentBoxes(p, f, crossRefs(p)), ...f.texts.map(textBox), ...f.frames.flatMap((r) => corners(r).map((c, i, all) => boxOf([c, all[(i + 1) % 4]])))];
  const up = (v: number) => Math.ceil(v / STEP) * STEP, down = (v: number) => Math.floor(v / STEP) * STEP;
  const x0 = up(a.x + gap - box.x), x1 = down(a.x + a.w - gap - box.x - box.w), y0 = up(a.y + gap - box.y), y1 = down(a.y + a.h - gap - box.y - box.h);
  let best: Pt | null = null, bd = Infinity;
  for (let y = y0; y <= y1; y += STEP) for (let x = x0; x <= x1; x += STEP) {
    const d = want ? Math.hypot(x - want.x, (y - want.y) * (row ? 4 : 1)) : 0;
    if (d >= bd) continue;
    const b = { x: box.x + x - gap, y: box.y + y - gap, w: box.w + 2 * gap, h: box.h + 2 * gap };
    if (busy.some((o) => hitBoxes(o, b))) continue;
    if (!want) return { x, y };
    best = { x, y }; bd = d;
  }
  return best;
}

/** Loge `box` sur le premier folio de la liste où elle tient, sinon sur un nouveau folio. `gaps` : marges à essayer, la plus confortable d'abord. */
export function land(p: Project, box: Box, order: number[], title: string, want?: Pt, gaps = [20], row?: boolean): { p: Project; folio: number; at: Pt } | null {
  const spot = (q: Project, f: Folio, w?: Pt) => gaps.reduce<Pt | null>((a, gap) => a ?? freeSpot(q, f, box, w, gap, row), null);
  for (const folio of order) {
    const at = spot(p, p.folios[folio], folio === order[0] ? want : undefined);
    if (!at) continue;
    const f = p.folios[folio], named = isEmpty(f) && /^(Folio \d+)?$/.test(f.title);
    return { p: named ? { ...p, folios: p.folios.map((x) => (x === f ? { ...f, title } : x)) } : p, folio, at };
  }
  const n = { ...p, folios: [...p.folios, emptyFolio(title)] }, folio = p.folios.length, at = spot(n, n.folios[folio]);
  return at && { p: n, folio, at };
}
/** Folios à essayer : celui-ci, puis ceux qui sont vides. */
export const spare = (p: Project, folio: number) => [folio, ...p.folios.flatMap((f, i) => (i !== folio && isEmpty(f) ? [i] : []))];

/* ── Blocs ── */
const num = new Intl.Collator('fr', { numeric: true });
const roleOf = (block: string, s: SymInst) => (s.role?.startsWith(`${block}:`) ? s.role.slice(block.length + 1) : null);

/**
 * Repères à reprendre du bloc complémentaire déjà posé : la commande d'un ensemble
 * désigne les mêmes appareils que lui. `near` : bloc sélectionné, essayé en premier.
 */
function awaited(p: Project, block: Block, near?: string): Map<string, string> {
  const other = partnerOf(block), all = allSyms(p), found = new Map<string, string>();
  if (!other) return found;
  const groups = new Map<string, Map<string, string>>();
  for (const { s } of all) {
    const r = s.grp && s.tag ? roleOf(other.id, s) : null;
    if (r) groups.set(s.grp!, (groups.get(s.grp!) ?? new Map<string, string>()).set(r, s.tag));
  }
  // Un contacteur déjà commandé, ou qui a déjà ses pôles, n'attend plus rien.
  const done = new Set(all.filter((d) => (block.cat === 'bcmd' ? d.def.sim?.coil : isPoles(d.def))).map((d) => normTag(d.s.tag)));
  const mine = new Set(drawn(block.id).f.syms.map((s) => s.tag));
  for (const [, g] of [...groups].sort(([a], [b]) => Number(b === near) - Number(a === near))) {
    if ([...g].some(([r, t]) => r.startsWith('KM') && done.has(normTag(t)))) continue;
    for (const [r, t] of g) if (mine.has(r)) found.set(r, t);
    break;
  }
  return found;
}

export const blockTitle = (b: Block) => (b.cat === 'ens' ? `Puissance ${b.name[0].toLowerCase()}${b.name.slice(1)}` : b.name);

/** Bloc dont tous les éléments, et eux seuls, sont sélectionnés. */
export function wholeBlock(f: Folio, sel: string[]): string | null {
  const set = new Set(sel), s = f.syms.find((x) => x.role && set.has(x.id));
  if (!s?.grp || sel.length < 2) return null;
  const all = blockIds(f, s.grp);
  return all.length === sel.length && all.every((id) => set.has(id)) ? blockOf(s.role!.split(':')[0])?.name ?? 'Bloc' : null;
}
export const blockIds = (f: Folio, grp: string) => [...f.syms, ...f.wires].filter((x) => x.grp === grp).map((x) => x.id);

interface Put { p: Project; folio: number; ids: string[] }
/** `linked` : repères communs avec le bloc complémentaire ; `supply` : alimentation ajoutée en même temps. */
export interface Plan extends Put { linked: string[]; supply: Omit<Put, 'p'> | null }
function put(p0: Project, id: string, order: number[], known: Map<string, string>, want?: Pt): Put {
  const d = drawn(id), spot = land(p0, d.box, order, blockTitle(d.block), want)!, { folio, at } = spot;
  let { p } = spot;
  const tags = new Map(known), own = [...new Set(d.f.syms.filter((s) => s.tag && getDef(p, s.def).family !== 'potential').map((s) => s.tag))].sort(num.compare);
  for (const t of own) if (!tags.has(t)) {
    // Le moteur d'un départ peut être celui qu'attend une pompe.
    const def = getDef(p, d.f.syms.find((s) => s.tag === t)!.def), wait = def.sim?.role?.startsWith('motor') ? awaitedTag(p, def) : undefined;
    tags.set(t, wait ?? nextTag(p, t.replace(/\d+$/, ''), [...tags.values()]));
  }
  const grp = uid(), f = p.folios[folio];
  const syms = d.f.syms.map((s): SymInst => ({ ...s, id: uid(), x: s.x + at.x, y: s.y + at.y, tag: tags.get(s.tag) ?? s.tag, grp, ...(s.tag ? { role: `${id}:${s.tag}` } : {}) }));
  const wires = d.f.wires.map((w): Wire => ({ ...w, id: uid(), grp, pts: w.pts.map((q) => ({ x: q.x + at.x, y: q.y + at.y })) }));
  // Un contact auxiliaire déjà pris sur cet appareil laisse la place au rang suivant.
  const first = (s: SymInst) => `${normTag(s.tag)} ${s.terms?.[0] ?? getDef(p, s.def).terms[0]?.n}`, used = new Set(allSyms(p).map((x) => first(x.s)));
  syms.forEach((s, i) => { if (s.tag && used.has(first(s))) syms[i] = auxTerms({ ...p, folios: [...p.folios, { ...f, syms }] }, s, getDef(p, s.def)); });
  p = { ...p, folios: p.folios.map((x, i) => (i === folio ? { ...x, syms: [...x.syms, ...syms], wires: [...x.wires, ...wires] } : x)) };
  return { p, folio, ids: [...syms, ...wires].map((x) => x.id) };
}

/** Pose un bloc, et l'alimentation de la commande si rien n'alimente encore les barres 24 V~. */
export function planBlock(p: Project, id: string, folio: number, want?: Pt, near?: string): Plan {
  const block = blockOf(id)!, other = partnerOf(block), known = awaited(p, block, near), main = put(p, id, spare(p, folio), known, want);
  // Puissance et commande réunies : le folio prend le nom du départ.
  if (other && known.size && main.p.folios[main.folio].title === blockTitle(other)) main.p = { ...main.p, folios: main.p.folios.map((f, i) => (i === main.folio ? { ...f, title: (block.cat === 'ens' ? block : other).name } : f)) };
  const fed = allSyms(p).some(({ s, def }) => def.family === 'potential' && normTag(s.tag) === '24V~' && !(s.role?.startsWith('c-') && !s.role.startsWith(SUPPLY)));
  const linked = [...known].sort(([a], [b]) => Number(b[0] === 'Q') - Number(a[0] === 'Q') || num.compare(a, b)).map(([, t]) => t);
  if (block.cat !== 'bcmd' || block.dc || id === SUPPLY || fed) return { ...main, linked, supply: null };
  const extra = put(main.p, SUPPLY, [main.folio, ...main.p.folios.flatMap((_, i) => (i === main.folio ? [] : [i]))], new Map());
  return { ...main, p: extra.p, linked, supply: extra };
}

/* ── Verrouillage mécanique ── */
/** Entre quels contacteurs voisins poser un verrouillage mécanique, et à quelle longueur. */
export function lockSpot(p: Project, folio: number, at: Pt | null): { def: SymbolDef; at: Pt; right: string } | null {
  const here = allSyms(p).filter((d) => d.folio === folio && !d.s.rot && !d.s.flip);
  const row = here.filter((d) => isPoles(d.def) && d.def.id !== 'km-full').sort((a, b) => a.s.y - b.s.y || a.s.x - b.s.x);
  let best: ReturnType<typeof lockSpot> = null, bd = at ? 200 : Infinity;
  for (let i = 1; i < row.length; i++) {
    const a = row[i - 1], b = row[i], x = a.s.x + (a.def.sim!.contacts!.length - 1) * 40, w = b.s.x - x;
    if (a.s.y !== b.s.y || w < 40 || here.some((d) => d.def.sim?.lock && d.s.x === x && d.s.y === a.s.y)) continue;
    const d = at ? Math.hypot(at.x - x - w / 2, at.y - a.s.y - 30) : i;
    if (d < bd) { bd = d; best = { def: getDef(p, w === 120 ? 'km-vm' : `km-vm@${w}`), at: { x, y: a.s.y }, right: b.s.id }; }
  }
  return best;
}
