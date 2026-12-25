import type { BoxKind, Project } from '../model/types';
import { buildNetlist, type Netlist, type NetSym } from '../model/netlist';
import { isPoles, organs } from '../model/devices';
import { BOXES, boxKey, frameOf } from './boxes';
import type { Color, Look, Product } from './catalog';
import { fits, houseOf, makerOf, propose, refOf, type Fit, type House } from './choose';
import { BACK, encById, enclosures, RAIL, type Enclosure } from './enclosures';
import { linksOf, wireOd, type Cable, type LinkNet, type Links, type Term } from './links';
import { ends as polesOf, fluidOf, Grid } from './need';
import { route, type Strand } from './route';
import { ports } from './shapes';

/** Appareil placé. Cotes en mm depuis le coin haut gauche de l'enveloppe vue de face ; `z` : face arrière de l'appareil depuis le fond. */
export interface Item {
  id: string; tag: string; name: string; ref: string; maker: string; text: string;
  look: Look; col?: Color; n?: number; x: number; y: number; z: number; w: number; h: number; d: number;
  /** Sur rail, sur platine, en façade, à l'extérieur, sur le dessus, ou porté par un autre appareil. */
  on: 'rail' | 'plate' | 'door' | 'free' | 'top' | 'hold';
  ids: string[]; f?: Fit; term?: Term; /** rang dans le bornier dessiné */ pole?: number; near?: boolean; stroke?: number;
  /** Petit repère sur le côté, dans une boîte à boutons. */
  mini?: boolean;
  /** Appareil qui le porte. */
  host?: string;
  /** Verrouillage mécanique avec le contacteur de gauche : écart entre les deux. */
  lock?: number;
}
export interface Duct { x: number; y: number; w: number; h: number; d: number; v?: boolean; /** remplissage, de 0 à 1 */ fill: number }
export interface Rail { x: number; y: number; w: number; spare?: boolean }
export interface Gland { x: number; y: number; z: number; od: number; size: string; /** écrou, sur plats */ nut: number; /** sur la face supérieure */ up?: boolean; cable: Cable }
export interface Cabinet {
  key: string; tag: string; kind: BoxKind | 'armoire' | 'terrain'; title: string;
  /** Coffret ajouté par l'application pour séparer les fluides de l'électricité. */
  auto?: boolean;
  enc?: Enclosure; w: number; h: number; d: number;
  /** Hauteur du bas de l'enveloppe au-dessus du sol. */
  base: number;
  items: Item[]; ducts: Duct[]; rails: Rail[]; glands: Gland[];
  /** Conducteurs posés. */
  strands: Strand[];
  /** Part des rails occupée, pertes en watts, échauffement en kelvins. */
  used: number; loss: number; dT: number;
  /** Aucune enveloppe de la liste ne suffit, ou celle qui est imposée est trop petite. */
  over?: boolean;
  /** Autres tailles proposées. */
  sizes: Enclosure[];
}
export interface Plan { cabs: Cabinet[]; field?: Cabinet; links: Links; fits: Fit[]; net: Netlist; home: Map<string, string>; /** installation d'un bâtiment plutôt que d'une machine */ homely: boolean }

export const MAIN = '+AR1';
const itemOf = (f: Fit, x: number, y: number, z: number, on: Item['on'], more: Partial<Item> = {}): Item => ({
  id: f.g.key, tag: f.g.m.s.tag, name: f.product.name, ref: refOf(f), maker: makerOf(f), text: f.g.label, look: f.product.look, col: f.product.col ?? (f.need.col as Color | undefined), n: f.product.n,
  x, y, z, w: f.product.w, h: f.product.h, d: f.product.d, on, ids: f.g.all.map((d) => d.s.id), f, near: f.product.near, stroke: f.product.stroke, ...more,
});

// ————— Unités : appareils qui se déplacent ensemble —————
interface Part { f: Fit; x: number; y: number; z?: number; more?: Partial<Item> }
interface Unit { w: number; h: number; /** hauteur de l'axe du rail dans l'unité */ ry: number; d: number; up: number; dn: number; side: number; rail: boolean; parts: Part[]; group: number; rank: number; end?: boolean; last?: boolean }
const GROUP: Partial<Record<Look, [group: number, rank: number]>> = {
  spd: [0, 1], rccb: [0, 2], mcb: [0, 3], fuse: [0, 3], meter: [0, 5], transfo: [0, 6], psu: [0, 7], switch: [0, 9], gv: [1, 0], gvp: [1, 0], contactor: [2, 0], overload: [2, 1], soft: [2, 2], ssr: [2, 3], drive: [3, 0],
  plc: [4, 0], slim: [4, 1], relay: [4, 2], modul: [4, 3], frl: [0, 0], gauge: [0, 1], vuvg: [1, 0], pilot: [1, 1], ng6: [1, 0], cart: [1, 1], pcb: [5, 0], part: [5, 2],
};
const groupOf = (f: Fit) => GROUP[f.product.look] ?? [4, 5];
/** Jeu de part et d'autre d'un appareil, et dégagement vers les goulottes (au-dessus, au-dessous). */
const AIR: Partial<Record<Look, [updown: number, side: number]>> = { transfo: [25, 5], psu: [30, 5], drive: [50, 5], soft: [40, 5], frl: [40, 20], vuvg: [35, 0.8], pilot: [35, 3], pcb: [12, 10], part: [10, 5], ng6: [40, 15], gauge: [20, 10], term: [20, 0] };
/** Place d'un symbole dans la lecture du dossier : folio, colonne, puis hauteur. */
export const reading = (a: Fit, b: Fit) => { const at = (f: Fit) => { const d = f.g.all.find((o) => isPoles(o.def)) ?? f.g.m; return [d.folio, Math.round(d.s.x / 40), d.s.y]; }, [p, q] = [at(a), at(b)]; return p[0] - q[0] || p[1] - q[1] || p[2] - q[2]; };
/** Matériel ajouté par l'implantation, sans symbole sur le schéma : bornes, plaque de montage. */
const pseudo = (key: string, tag: string, product: Product): Fit => ({ g: { key, m: { s: { tag } }, all: [], name: product.name, value: '', ref: '', label: '' }, product, need: {}, def: 'x-1', auto: true, plus: [] } as unknown as Fit);
const single = (f: Fit): Unit => {
  const x = f.product, [ud, sd] = x.gap ?? AIR[x.look] ?? [25, 0], [group, rank] = groupOf(f), rail = x.mount === 'din' && x.look !== 'pcb';
  return { w: x.w, h: x.h, ry: x.h / 2, d: x.d + (rail ? RAIL : 0), up: ud, dn: ud, side: sd, rail, parts: [{ f, x: 0, y: 0 }], group, rank, ...(x.look === 'switch' ? { end: true } : {}) };
};
const S7RANK = (id: string) => (/pm1207/.test(id) ? 0 : /cm1241/.test(id) ? 1 : /sb1232/.test(id) ? 2 : /sm1|a-in|a-out/.test(id) ? 4 : /csm/.test(id) ? 5 : 3);
function unitsOf(list: Fit[], net: Netlist): Unit[] {
  const by = new Map(net.syms.map((y) => [y.s.id, y])), root = (n: number) => net.uf.find(n), nodes = (f: Fit, side: 'up' | 'down') => new Set(f.g.all.flatMap((d) => { const y = by.get(d.s.id) as NetSym | undefined; return y ? polesOf(y, side).map(root) : []; }));
  const sorted = [...list].sort(reading), out: Unit[] = [], heat = sorted.filter((f) => f.product.look === 'overload'), taken = new Set<Fit>();
  const plc = sorted.filter((f) => f.product.look === 'plc' && f.product.mount === 'din').sort((a, b) => S7RANK(a.def) - S7RANK(b.def));
  for (const f of sorted) {
    if (f.product.look === 'contactor') {
      // Le relais thermique s'accroche sous le contacteur qui l'alimente.
      const down = nodes(f, 'down'), o = heat.find((h) => !taken.has(h) && [...nodes(h, 'up')].some((n) => down.has(n))), u = single(f), aux = f.plus.some((e) => /^LADN/.test(e.ref) || /auxiliaires/.test(e.name));
      if (aux) u.d += 33;
      if (o) { taken.add(o); const lap = 20; u.parts.push({ f: o, x: (u.w - o.product.w) / 2, y: f.product.h - lap }); u.h = f.product.h - lap + o.product.h; u.d = Math.max(u.d, o.product.d + RAIL); u.w = Math.max(u.w, o.product.w); }
      out.push(u);
    } else if (f.product.look !== 'overload' && !plc.includes(f)) out.push(single(f));
  }
  for (const h of heat) if (!taken.has(h)) out.push(single(h));
  // Traitement d'air : les modules se suivent dans le sens de l'air, de la source vers les distributeurs.
  const air = out.filter((u) => u.parts[0].f.product.look === 'frl'), hole = (u: Unit, n: string) => { const y = by.get(u.parts[0].f.g.m.s.id), i = y ? y.def.terms.findIndex((t) => t.n === n) : -1; return i < 0 ? NaN : root(y!.nodes[i]); };
  if (air.length > 1) {
    const at = air.map((u) => out.indexOf(u)), line: Unit[] = []; while (air.length) { let u: Unit | undefined = air.find((a) => !air.some((b) => b !== a && hole(b, '2') === hole(a, '1'))) ?? air[0]; while (u) { line.push(u); air.splice(air.indexOf(u), 1); const end = hole(u, '2'); u = air.find((b) => hole(b, '1') === end); } }
    at.forEach((k, i) => { out[k] = line[i]; });
  }
  // Contacteurs liés par un verrouillage mécanique : accolés, axes alignés, dans l'ordre du schéma.
  const seen = new Set<Fit>(), bound = (a: Fit, b: Fit) => a.locks?.find((l) => l.key === b.g.key) ?? b.locks?.find((l) => l.key === a.g.key), kms = sorted.filter((f) => f.product.look === 'contactor');
  for (const f of kms) {
    if (seen.has(f)) continue; const l = [f]; seen.add(f);
    for (const first of [false, true]) for (;;) { const e = l[first ? 0 : l.length - 1], n = kms.find((o) => !seen.has(o) && bound(e, o)); if (!n) break; seen.add(n); if (first) l.unshift(n); else l.push(n); }
    if (l.length < 2) continue; if (reading(l[0], l[l.length - 1]) > 0) l.reverse();
    const us = l.map((o) => out.find((u) => u.parts[0].f === o)!), ry = Math.max(...us.map((u) => u.ry)), top = (k: 'd' | 'up' | 'dn' | 'side') => Math.max(...us.map((u) => u[k])), m: Unit = { ...us[0], w: 0, h: 0, ry, d: top('d'), up: top('up'), dn: top('dn'), side: top('side'), parts: [] };
    us.forEach((u, i) => { const gap = i ? bound(l[i - 1], l[i])!.gap : 0; for (const q of u.parts) m.parts.push({ ...q, x: m.w + gap + q.x, y: ry - u.ry + q.y, ...(i && q.f === l[i] ? { more: { lock: gap } } : {}) }); m.w += gap + u.w; m.h = Math.max(m.h, ry - u.ry + u.h); });
    out.splice(out.indexOf(us[0]), 1, m); for (const u of us.slice(1)) out.splice(out.indexOf(u), 1);
  }
  // Résistances, DEL et boutons de carte : soudés sur une même plaque pastillée.
  const bits = out.filter((u) => u.parts[0].f.product.look === 'part');
  if (bits.length) {
    const cols = Math.min(6, bits.length, Math.ceil(Math.sqrt(bits.length * 2))), cw = Math.max(26, ...bits.map((u) => u.w + 8)), ch = Math.max(28, ...bits.map((u) => u.h + 14)), w = cols * cw + 8, h = Math.ceil(bits.length / cols) * ch + 8, at = Math.min(...bits.map((u) => out.indexOf(u)));
    const plate = pseudo(`${bits[0].parts[0].f.g.key}|plaque`, '', { ...bits[0].parts[0].f.product, ref: '', name: 'Plaque pastillée pour les petits composants', look: 'pcb', col: 'vert', w, h, d: 6, brand: undefined, near: true });
    out.splice(at, 0, { w, h, ry: h / 2, d: 6 + Math.max(...bits.map((u) => u.d)), up: 12, dn: 12, side: 10, rail: false, group: 5, rank: 2, parts: [{ f: plate, x: 0, y: 0, more: { ids: [], n: 0 } }, ...bits.map((u, i) => ({ f: u.parts[0].f, x: 4 + (i % cols) * cw + (cw - u.w) / 2, y: 4 + Math.floor(i / cols) * ch + 12 + (ch - 12 - u.h) / 2, z: 4 }))] });
    return out.filter((u) => !bits.includes(u)).concat(...withPlc()).sort((a, b) => a.group - b.group || a.rank - b.rank);
  }
  return out.concat(...withPlc()).sort((a, b) => a.group - b.group || a.rank - b.rank);

  // Automate : alimentation, communication, unité centrale puis extensions, accolées.
  function withPlc(): Unit[] {
    if (!plc.length) return [];
    const u: Unit = { w: 0, h: 0, ry: 0, d: 0, up: 25, dn: 25, side: 5, rail: true, parts: [], group: 4, rank: 0 }; let cpu: Part | undefined;
    for (const f of plc) { if (/sb1232/.test(f.def)) { u.parts.push({ f, x: 0, y: 0, z: 0 }); continue; } const q = { f, x: u.w, y: 0 }; if (S7RANK(f.def) === 3) cpu ??= q; u.parts.push(q); u.w += f.product.w; u.h = Math.max(u.h, f.product.h); u.d = Math.max(u.d, f.product.d + RAIL); }
    for (const q of u.parts) { if (q.z === 0) { const c = cpu ?? u.parts.find((r) => r !== q); q.x = (c?.x ?? 0) + (c ? (c.f.product.w - q.f.product.w) / 2 : 0); q.y = 19; q.z = c ? c.f.product.d - 12 : 0; if (!c) { u.w = q.f.product.w; u.h = q.f.product.h; u.d = q.f.product.d; } } else q.y = (u.h - q.f.product.h) / 2; }
    u.ry = u.h / 2; return [u];
  }
}

// ————— Rangées —————
interface Row { units: Unit[]; w: number; up: number; dn: number; y: number; x: number }
const jam = (a: Unit, b: Unit) => Math.max(a.side, b.side) + (a.last ? 8 : 0);
/** Remplit les rangées dans l'ordre ; chaque groupe commence une rangée. */
function pack(groups: Unit[][], width: number, fill: number): Row[] | null {
  const rows: Row[] = [];
  for (const g of groups) {
    let r: Row | undefined;
    for (const [i, u] of g.entries()) {
      if (u.w > width) return null;
      const gap = r?.units.length ? jam(r.units[r.units.length - 1], u) : 0;
      // Une fonction qui tient sur une seule rangée n'est pas coupée en deux.
      const rest = i && u.group !== g[i - 1].group && u.group < 9 ? g.slice(i).filter((o) => o.group === u.group).reduce((n, o) => n + o.w + o.side, 0) : 0;
      if (!r || r.w + gap + u.w > width * fill || (rest && rest <= width * fill && r.w + gap + rest > width * fill)) { r = { units: [], w: 0, up: 0, dn: 0, y: 0, x: 0 }; rows.push(r); }
      r.w += (r.units.length ? gap : 0) + u.w; r.units.push(u); r.up = Math.max(r.up, u.ry + u.up); r.dn = Math.max(r.dn, u.h - u.ry + u.dn);
    }
  }
  return rows;
}
/** Nombre d'appareils, deux contacteurs verrouillés comptant chacun pour un. */
const many = (l: Unit[]) => l.reduce((n, u) => n + Math.max(1, u.parts.filter((q) => q.f.product.look === 'contactor').length), 0);
/** Regroupements essayés : du plus aéré, une rangée par fonction, au plus serré. */
const MERGE = [[[0], [1], [2], [3], [4], [5]], [[0], [1, 2, 3], [4], [5]], [[0, 1], [2, 3], [4], [5]], [[0, 1], [2, 3, 4], [5]], [[0, 1, 2, 3, 4], [5]], [[0, 1, 2, 3, 4, 5]]];

/** Façade : écrans et indicateurs en haut, voyants, boutons, puis arrêts d'urgence. `busy` : poignée du sectionneur. */
function facade(w: number, h: number, list: Fit[], busy: { x: number; y: number; w: number; h: number }[], M = 40, from = M): { f: Fit; x: number; y: number }[] | null {
  const out: { f: Fit; x: number; y: number }[] = [], full = [...busy], big = (f: Fit) => f.product.w > 45, rank = (f: Fit) => (big(f) ? 0 : f.product.look === 'lamp' ? 1 : f.product.look === 'mush' ? 3 : 2);
  let y = from;
  for (let k = 0; k < 4; k++) {
    const l = list.filter((f) => rank(f) === k).sort(reading); if (!l.length) continue;
    const pw = k === 0 ? Math.max(...l.map((f) => f.product.w)) + 20 : k === 3 ? 75 : 58, ph = k === 0 ? Math.max(...l.map((f) => f.product.h)) + 34 : k === 3 ? 90 : 72, cols = Math.floor((w - 2 * M) / pw); if (cols < 1) return null;
    for (let i = 0; i < l.length; i += cols) {
      const row = l.slice(i, i + cols), x0 = (w - Math.min(cols, l.length) * pw) / 2;
      while (y + ph <= h - M && full.some((b) => b.x < x0 + row.length * pw && b.x + b.w > x0 && b.y < y + ph && b.y + b.h > y)) y += 10;
      if (y + ph > h - M + 0.1) return null;
      row.forEach((f, j) => out.push({ f, x: x0 + (j + 0.5) * pw - f.product.w / 2, y: y + 24 + (ph - 24 - f.product.h) / 2 }));
      y += ph;
    }
  }
  return out;
}
const loadLoss = (f: Fit) => { const { loss = 0, a } = f.product, i = f.need.load; return a && i ? loss * Math.max(0.2, Math.min(1, (i / a) ** 2)) : loss; };
/** Surface effective de refroidissement (m²) d'une enveloppe, d'après la CEI 60890 simplifiée. */
export const coolArea = (w: number, h: number, d: number, wall: boolean) => (1.4 * w * d + 0.9 * w * h + (wall ? 0.5 : 0.9) * w * h + 2 * 0.9 * h * d) / 1e6;
const warm = (c: Pick<Cabinet, 'w' | 'h' | 'd' | 'items' | 'enc'>) => { const loss = c.items.reduce((n, i) => n + (i.f && i.on !== 'free' ? loadLoss(i.f) : 0), 0) * 1.1; return { loss, dT: loss / (5.5 * coolArea(c.w, c.h, c.d, c.enc?.kind !== 'floor')) }; };

interface Job { key: string; tag: string; kind: Cabinet['kind']; title: string; auto?: boolean; units: Unit[]; /** bornes, dessinées et ajoutées */ ends: Unit[]; doors: Fit[]; tops: Fit[]; terms: Term[]; /** neutre commun d'un tableau modulaire */ bar?: LinkNet; cables: Cable[]; house: House; asked?: string }
/** Numéro d'une borne dessinée : celui du schéma, à défaut son rang dans le bornier. */
export const poleText = (f: Fit, sym: string, k: number) => { const i = f.g.all.findIndex((d) => d.s.id === sym), d = f.g.all[i]; return d.def.id === 'x-pe' ? 'PE' : d.s.terms?.[k] ?? String(d.def.id === 'x-3' ? k + 1 : f.g.all.length > 1 ? i + 1 : d.def.terms[0].n); };
/** Bornes en unités de rangée : 0,2 pas entre borniers. */
function termUnits(j: Omit<Job, 'ends'>): Unit[] {
  interface Slot { f: Fit | null; x: Product; t?: Term; label: string; ids: string[]; pole?: number }
  const strips = new Map<string, Slot[]>(), put = (s: string, o: Slot) => strips.set(s, [...(strips.get(s) ?? []), o]);
  for (const u of j.units.filter((x) => x.parts[0].f.product.look === 'term')) { const f = u.parts[0].f; f.g.all.forEach((d) => { for (let k = 0; k < (d.def.id === 'x-3' ? 3 : 1); k++) put(d.s.tag || 'X', { f, x: f.product, label: poleText(f, d.s.id, k), ids: [d.s.id], pole: k }); }); }
  for (const t of j.terms) { const x = propose(t.pe ? 'x-pe' : 'x-1', { mm2: t.mm2, ...(t.pe ? {} : { col: t.kind === 'n' ? 'bleu' : 'gris' }) }, j.house)!; put(t.strip, { f: null, x, t, label: t.label, ids: [] }); }
  return [...strips].sort(([a], [b]) => a.localeCompare(b, 'fr', { numeric: true })).flatMap(([s, l]) => l.map((o, i): Unit => ({
    w: o.x.w, h: o.x.h, ry: o.x.h / 2, d: o.x.d + RAIL, up: 20, dn: 20, side: 0, rail: true, group: 9, rank: 0, last: i === l.length - 1,
    parts: [{ f: o.f ?? pseudo(`${j.key}:${s}`, s, o.x), x: 0, y: 0, more: { id: `${j.key}|${s}|${i}`, tag: s, text: o.label, ids: o.ids, pole: o.pole, term: o.t, col: o.x.col ?? (o.t?.pe ? 'vert' : undefined) } }],
  })));
}

/** Implante un coffret à rails et goulottes dans une enveloppe donnée ; `null` si elle ne suffit pas. `force` : place quand même. */
function build(j: Job, e: Enclosure, duct: [number, number], merge: number[][], force = false): Cabinet | null {
  const devs = j.units.filter((u) => u.parts[0].f.product.look !== 'term'), { ends } = j, ducted = j.kind !== 'pneu' && devs.some((u) => u.rail) && (many(devs.filter((u) => u.group < 5)) > 2 || ends.length > 24 || devs.some((u) => u.group === 4 && u.w > 80));
  const desk = e.kind === 'desk', floor = e.kind === 'floor', [dw, dh] = ducted ? duct : [0, 0], side = dw + (ducted ? 8 : 10), width = e.pw - 2 * side, handle = devs.find((u) => u.end);
  // Un variateur ne partage pas sa rangée avec l'automate.
  if (merge.some((g) => g.includes(3) && g.includes(4)) && devs.some((u) => u.group === 3) && devs.some((u) => u.group === 4 && u.rank === 0)) return null;
  const groups = merge.map((g) => devs.filter((u) => g.includes(u.group))).filter((g) => g.length);
  if (handle) for (const g of groups) if (g.includes(handle)) { g.splice(g.indexOf(handle), 1); let w = handle.w, i = 0; while (i < g.length && w + g[i].w + 5 <= width * 0.92) { w += g[i].w + 5; i++; } g.splice(i, 0, handle); }
  const rows = pack(groups, width, force ? 1 : handle ? 0.92 : 0.88), tr = pack(ends.length ? [ends] : [], width, 0.96); if (!rows || !tr) return null;
  const ph = desk ? 520 : e.ph, ox = (e.w - e.pw) / 2, oy = desk ? e.h - 540 : (e.h - e.ph) / 2, low = tr.reduce((n, r) => n + r.up + r.dn, 0) + Math.max(0, tr.length - 1) * dh, sheet = j.cables.length ? (e.kind === 'junction' ? 12 : 60) : 15;
  const deep = Math.max(0, ...devs.map((u) => u.d), ...ends.map((u) => u.d)), behind = desk ? 0 : Math.max(0, ...j.doors.map((f) => f.product.d + 8)), extra = 125 + dh;
  let free = ph - dh - rows.reduce((n, r) => n + r.up + r.dn + (ducted ? dh : 10), 0) - low - sheet;
  const glands = glandsOf(e, j.cables), over = !glands || free < 0 || BACK + deep + Math.max(12, behind) > e.d; if (over && !force) return null;
  free = Math.max(0, free);
  // Place libre : rangées de réserve, puis air autour des rangées et hauteur pour épanouir les câbles sous les borniers.
  let spare = 0, head = 0, sink = 0; if (ducted && rows.length) while (free >= extra) { spare++; free -= extra; }
  // Armoire haute : la première rangée descend pour garder la poignée du sectionneur à 1,70 m au plus.
  const axis = 100 + e.h - oy - dh - (rows[0]?.up ?? 0); if (floor && handle) { while (head < spare && axis - head * extra > 1700) head++; sink = Math.min(free, Math.max(0, axis - head * extra - 1700)); free -= sink; }
  const loose = rows.length ? Math.min(ducted ? 20 : 25, free / 2 / (rows.length * 2)) : 0; free -= loose * rows.length * 2; const tail = sheet + (j.cables.length ? Math.min(130, free) : 0);
  const items: Item[] = [], ducts: Duct[] = [], rails: Rail[] = [], x0 = ox + side, hd = Math.min(80, Math.max(40, e.d - BACK - 90)); let y = oy;
  const H = () => { if (ducted) { ducts.push({ x: ox + 4 + dw, y, w: e.pw - 8 - 2 * dw, h: dh, d: hd, fill: 0 }); y += dh; } };
  const rail = (at: number, more?: { spare: boolean }) => rails.push({ x: x0 - 6, y: at, w: width + 12, ...more }), reserve = () => { rail(y + 62.5, { spare: true }); y += 125; H(); };
  const lay = (r: Row, on: number) => {
    r.y = y + r.up + on; let x = !ducted && r.units[0].group < 9 ? x0 + Math.max(0, (width - r.w) / 2) : x0; if (r.units.some((u) => u.rail)) rail(r.y);
    r.units.forEach((u, i) => {
      if (i) x += jam(r.units[i - 1], u); if (u.end) x = Math.max(x, x0 + width - u.w);
      for (const q of u.parts) items.push(itemOf(q.f, x + q.x, r.y - u.ry + q.y, BACK + (u.rail ? RAIL : 0) + (q.z ?? 0), u.rail ? 'rail' : 'plate', q.more));
      x += u.w;
    });
    y += r.up + r.dn + on * 2;
  };
  y += sink; H(); for (let i = 0; i < head; i++) reserve();
  rows.forEach((r) => { lay(r, loose); if (ducted) H(); else y += 10; }); for (let i = head; i < spare; i++) reserve();
  if (tr.length) {
    const top = oy + ph - tail - low, last = ducts[ducts.length - 1]; if (last && rows.length && top > y) last.y = top - dh;
    y = Math.max(y, rows.length ? top : oy + (ph - tail - low) / 2 + dh / 2); tr.forEach((r, i) => { if (i) H(); lay(r, 0); });
  }
  if (ducted) { const a = ducts[0].y, b = Math.max(...ducts.map((d) => d.y + d.h)); for (const x of [ox + 4, ox + e.pw - 4 - dw]) ducts.push({ x, y: a, w: dw, h: b - a, d: hd, v: true, fill: 0 }); }
  // Façade : rien au-dessus de 1,75 m.
  const knob = handle && !desk ? items.find((i) => i.f === handle.parts[0].f) : undefined, hx = knob ? knob.x + knob.w / 2 : 0, hy = knob ? knob.y + knob.h / 2 : 0, high = (floor ? 100 + e.h : Math.min(2000, 1400 + e.h / 2)) - 1720;
  const set = desk ? facade(e.w - 60, 400, j.doors, [], 30) : facade(e.w, e.h, j.doors, knob ? [{ x: hx - 45, y: hy - 45, w: 90, h: 90 }] : [], 40, Math.max(40, high)); if (!set && !force) return null;
  for (const o of set ?? j.doors.map((f, i) => ({ f, x: 30 + (i % 4) * 60, y: 30 + Math.floor(i / 4) * 75 }))) items.push(itemOf(o.f, o.x, o.y, e.d, 'door'));
  if (knob) items.push({ ...knob, id: `${knob.id}|poignée`, x: hx - 30, y: hy - 30, w: 60, h: 60, z: e.d, d: 40, on: 'door', name: 'Commande extérieure rouge et jaune, cadenassable', ref: '' });
  j.tops.forEach((f, i) => items.push(itemOf(f, e.w - 60 - i * 130 - f.product.w, -f.product.h, e.d / 2, 'top')));
  const ends_ = new Set(tr.map((t) => t.y)), dev = rails.filter((r) => !ends_.has(r.y)), used = dev.length ? items.filter((i) => i.on === 'rail' && i.look !== 'overload' && i.look !== 'term').reduce((n, i) => n + i.w, 0) / dev.reduce((n, r) => n + r.w - 12, 0) : 0;
  const c: Cabinet = { key: j.key, tag: j.tag, kind: j.kind, title: j.title, ...(j.auto ? { auto: true } : {}), enc: e, w: e.w, h: e.h, d: e.d, base: 0, items, ducts, rails, glands: [], strands: [], used, loss: 0, dT: 0, sizes: [], ...(over || !set ? { over: true } : {}) };
  return { ...c, ...warm(c), base: baseOf(c), glands: glands ?? glandsOf(e, j.cables, true)! };
}
/** Hauteur de pose : appareils entre 0,4 et 2 m, poignée du sectionneur entre 0,6 et 1,7 m, bornes à plus de 0,2 m. */
function baseOf(c: Cabinet): number {
  const e = c.enc!; if (e.kind === 'floor') return 100; if (e.kind === 'desk') return 0;
  const aim = c.kind === 'boutons' ? 1200 : c.kind === 'jonction' ? 1000 : c.kind === 'pneu' ? 1250 : 1400, knob = c.items.find((i) => i.id.endsWith('|poignée')), b = Math.min(Math.max(300, aim - e.h / 2), 2000 - e.h + (e.h - e.ph) / 2);
  const reach = knob ? Math.min(b, 1700 - (e.h - knob.y - knob.h / 2)) : b; return Math.round(Math.max(300, reach) / 50) * 50;
}
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
/** Écrous de presse-étoupe, en mm sur plats. */
const NUTS: Record<string, number> = { M16: 24, M20: 27, M25: 35, M32: 41, M40: 50, M50: 60, M63: 75 };
/**
 * Presse-étoupe sur la face inférieure, dans l'ordre des câbles : un rang, sinon plusieurs en quinconce. Rien si la face est trop petite.
 * `bare` : câbles côte à côte dans une plaque passe-câbles.
 */
function glandsOf(c: { w: number; h: number; d: number }, cables: Cable[], bare = false): Gland[] | undefined {
  const plastic = c.d < 140, edge = c.w < 260 ? 10 : 20, back = plastic ? 5 : 10, front = c.d - (plastic ? 15 : 40), size = cables.map((k) => (bare ? k.od + 3 : NUTS[k.gland] * 1.155)), sum = size.reduce((n, x) => n + x, 0), room = c.w - 2 * edge;
  const make = (cable: Cable, x: number, z: number): Gland => ({ x, y: c.h, z, od: cable.od, size: cable.gland, nut: bare ? cable.od + 2 : NUTS[cable.gland], cable }), row = (k: number) => { let x = (c.w - sum * k) / 2; return cables.map((o, i) => { x += size[i] * k; return make(o, x - (size[i] * k) / 2, clamp(BACK + 47.5, back + size[i] / 2, Math.max(back + size[i] / 2, front - size[i] / 2))); }); };
  if (sum <= room && Math.max(0, ...size) <= front - back) return row(1);
  const put: { x: number; z: number; r: number }[] = [];
  for (const s of size) {
    const r = s / 2; let hit = false; for (let x = edge + r; !hit && x <= c.w - edge - r; x += 2) for (let z = back + r; !hit && z <= front - r; z += 2) if (put.every((q) => Math.hypot(q.x - x, q.z - z) >= q.r + r)) { put.push({ x, z, r }); hit = true; }
    if (!hit) return bare ? row(Math.min(1, room / sum)) : undefined;
  }
  const slack = (c.w - edge - Math.max(...put.map((q) => q.x + q.r))) / 2; return cables.map((o, i) => make(o, put[i].x + slack, put[i].z));
}

const cost = (e: Enclosure) => e.w * e.h * (1 + e.d / 2000);
const DUCTS: [number, number][] = [[25, 40], [40, 40], [40, 60], [60, 60], [60, 80], [80, 80]];
/** Plus petite enveloppe où tout tient, avec la réserve ; goulottes choisies d'après le nombre de conducteurs. */
function choose(j: Job, list: Enclosure[], more = 0): Cabinet {
  // Section de goulotte utile : conducteurs du coffret répartis dans les goulottes, remplis à 70 % au plus.
  const wires = j.units.reduce((n, u) => n + u.parts.reduce((m, q) => m + q.f.g.all.reduce((k, d) => k + d.def.terms.length, 0), 0), 0) + j.terms.length * 2, area = (wires * Math.PI * (wireOd(1.5) / 2) ** 2) / 3, i0 = Math.max(0, DUCTS.findIndex(([, h]) => h * 60 * 0.6 >= area)), start = Math.min(DUCTS.length - 1, more + (area > 80 * 60 * 0.6 ? 5 : Math.max(many(j.units) > 6 ? 1 : 0, i0)));
  const run = (l: Enclosure[], force = false) => { let b: Cabinet | null = null, c = Infinity; for (const e of l) if (force || cost(e) < c) MERGE.forEach((m, i) => { const k = build(j, e, DUCTS[start], m, force), v = cost(e) * (1 + i * 0.05) * (k?.over ? 9 : k && k.used > 0.8 ? 2 : 1); if (k && v < c) { b = k; c = v; } }); return b as Cabinet | null; };
  const asked = encById(j.asked), all = asked ? run([asked]) ?? run([asked], true) : null, best = all ?? run(list) ?? run([...list].sort((a, b) => cost(b) - cost(a)).slice(0, 1), true)!;
  best.sizes = list.filter((e) => cost(e) >= cost(best.enc!) * 0.55).sort((a, b) => cost(a) - cost(b)).slice(0, 9); return best;
}

// ————— Tableau modulaire —————
const MOD = new Set<Look>(['mcb', 'rccb', 'spd', 'modul', 'meter', 'fuse']);
/** Tableau modulaire : seulement des appareils modulaires sur rail, avec ou sans bornes dessinées, et rien en façade. */
const isBoard = (l: Fit[]) => l.some((f) => MOD.has(f.product.look)) && l.every((f) => f.product.look === 'term' || (MOD.has(f.product.look) && f.product.mount === 'din' && !onDoor(f) && f.product.h <= 120 && f.product.d <= 82));
function modular(j: Job): Cabinet {
  interface Block { n: number; units: Unit[] }
  const look = (b: Block) => b.units[0].parts[0].f.product.look, devs = j.units.filter((u) => u.parts[0].f.product.look !== 'term').sort((a, b) => reading(a.parts[0].f, b.parts[0].f)), blocks: Block[] = devs.map((u) => ({ n: Math.max(1, Math.round((u.w / 17.7) * 2) / 2), units: [u] })), list = enclosures('mod', j.house);
  // Les bornes dessinées se clipsent après les appareils, bornier par bornier.
  let long = 0; j.ends.forEach((u, i) => { if (!i || j.ends[i - 1].last || long + u.w > 140) { blocks.push({ n: 0, units: [] }); long = 12; } const b = blocks[blocks.length - 1]; b.units.push(u); long += u.w; b.n = Math.ceil((long / 17.7) * 2) / 2; });
  const total = blocks.reduce((n, b) => n + b.n, 0), split = (e: Enclosure): Block[][] => { const rows: Block[][] = []; let n = 0; for (const b of blocks) { if (!rows.length || n + b.n > e.mods! || (look(b) === 'rccb' && n > 0 && rows.length < e.rows! && rows[rows.length - 1].some((x) => look(x) === 'rccb'))) { rows.push([]); n = 0; } rows[rows.length - 1].push(b); n += b.n; } return rows; };
  const asked = encById(j.asked), ok = (e: Enclosure) => split(e).length <= e.rows! && total <= e.rows! * e.mods! * 0.8, e = asked?.kind === 'mod' ? asked : [...list].sort((a, b) => a.w * a.h - b.w * b.h).find(ok) ?? [...list].sort((a, b) => b.rows! * b.mods! - a.rows! * a.mods!)[0];
  const pitch = e.ph / e.rows!, ox = (e.w - e.pw) / 2, oy = (e.h - e.ph) / 2, rows = split(e), items: Item[] = [], rails: Rail[] = [], deep = Math.max(...devs.map((u) => u.parts[0].f.product.d));
  for (let i = 0; i < e.rows!; i++) rails.push({ x: ox - 4, y: oy + (i + 0.5) * pitch, w: e.pw + 8, ...(i >= rows.length ? { spare: true } : {}) });
  rows.slice(0, e.rows).forEach((r, i) => { let x = ox; for (const b of r) { const term = look(b) === 'term', x0 = x; if (term) x += 6; for (const u of b.units) { const { f, more } = u.parts[0]; items.push(itemOf(f, x, oy + (i + 0.5) * pitch - f.product.h / 2, e.d - (term ? deep : f.product.d) - 4, 'rail', more)); x += u.w; } if (term) x = x0 + b.n * 17.7; } });
  // Barrettes : la terre sous les rangées, le neutre au-dessus quand il ne passe par aucun appareil.
  const cores = j.cables.flatMap((k) => k.cores), lost = cores.filter((k) => j.bar && k.net === j.bar), bar = (id: string, name: string, n: number, y: number, col: Color) => { const w = Math.min(e.pw, Math.max(5, n) * 7 + 10); items.push({ id: `${j.key}|${id}`, tag: id, name, ref: '', maker: '', text: '', look: 'bar', col, x: (e.w - w) / 2, y: y - 7, z: 24, w, h: 14, d: 14, on: 'rail', ids: [] }); };
  if (j.cables.length) bar('PE', 'Barrette de terre', cores.filter((k) => k.kind === 'pe').length + j.ends.filter((u) => u.parts[0].more?.text === 'PE').length + devs.filter((u) => u.parts[0].f.product.look === 'spd').length, e.h - oy / 2, 'vert'); if (lost.length) bar('N', 'Barrette de neutre', lost.length + 1, oy / 2, 'bleu');
  const c: Cabinet = { key: j.key, tag: j.tag, kind: j.kind, title: j.kind === 'armoire' ? 'Tableau électrique' : j.title, enc: e, w: e.w, h: e.h, d: e.d, base: 0, items, ducts: [], rails, glands: [], strands: [], used: total / (e.rows! * e.mods!), loss: 0, dT: 0, sizes: list, ...(rows.length > e.rows! ? { over: true } : {}) };
  // Organes de manœuvre entre 0,9 et 1,8 m.
  return { ...c, ...warm(c), base: Math.round(Math.max(900, 1750 - oy - (rows.length - 0.5) * pitch - (e.h - e.ph) / 2) / 50) * 50 - (e.h > 700 ? 200 : 0), glands: glandsOf(e, j.cables) ?? glandsOf(e, j.cables, true)! };
}

// ————— Boîte à boutons —————
const onTop = (f: Fit) => /^(tower|beacon|horn)$/.test(f.product.look), onDoor = (f: Fit) => (f.g.m.s.place ? f.g.m.s.place === 'door' : f.product.mount === 'door');
const holesOf = (l: Fit[]) => l.reduce((n, f) => n + (f.product.look === 'mush' && l.length > 1 ? 2 : 1), 0);
/** Cinq organes de 22 mm au plus, tous en façade ; sinon le boîtier devient un coffret à bornes. */
const isPad = (l: Fit[]) => l.length > 0 && holesOf(l) <= 5 && l.every((f) => onDoor(f) && !onTop(f) && f.product.w <= 45);
function buttons(j: Job): Cabinet {
  const holes = holesOf(j.doors);
  const list = enclosures('buttons', j.house), asked = encById(j.asked), e = asked?.kind === 'buttons' && asked.holes! >= holes ? asked : list.find((x) => x.holes! >= holes)!, step = j.house === 'legrand' ? 33 : 30, y0 = (e.h - (e.holes! - 1) * step) / 2;
  const items: Item[] = []; let k = 0; for (const f of [...j.doors].sort((a, b) => Number(a.product.look === 'mush') - Number(b.product.look === 'mush') || reading(a, b))) { const big = f.product.look === 'mush' && j.doors.length > 1; items.push(itemOf(f, (e.w - f.product.w) / 2, y0 + (k + (big ? 0.7 : 0)) * step - f.product.h / 2, e.d, 'door', { mini: true })); k += big ? 2 : 1; }
  const c: Cabinet = { key: j.key, tag: j.tag, kind: j.kind, title: j.title, enc: e, w: e.w, h: e.h, d: e.d, base: 1100 - e.h / 2, items, ducts: [], rails: [], glands: [], strands: [], used: 0, loss: 0, dT: 0, sizes: list.filter((x) => x.holes! >= holes) };
  // Deux entrées défonçables : une en bas, une en haut.
  return { ...c, glands: j.cables.map((cable, i) => ({ x: e.w / 2, y: i ? 0 : e.h, z: e.d * 0.45, od: cable.od, size: cable.gland, nut: NUTS[cable.gland], ...(i ? { up: true } : {}), cable })) };
}

// ————— Centrale hydraulique —————
function hydraulic(j: Job, list: Fit[]): Cabinet {
  const unit = list.find((f) => f.product.look === 'hpu'), size = unit?.product ?? propose('hy-unit', {}, j.house)!, w = size.w, tank = size.n ?? 256, rest = list.filter((f) => f !== unit).sort(reading), L = (...l: Look[]) => rest.filter((f) => l.includes(f.product.look));
  const stack = L('ng6'), side = L('cart'), dial = L('gauge'), acc = L('acc'), pump = L('pump'), other = rest.filter((f) => ![...stack, ...side, ...dial, ...acc, ...pump].includes(f));
  // Bloc de distributeurs à l'avant gauche du couvercle, valves empilées à l'horizontale ; moteur vertical à droite.
  const block = 60, high = Math.max(size.h, tank + block + stack.length * 50 + (dial.length ? 75 : 20), tank + Math.max(0, ...other.map((f) => f.product.h)) + 10), items: Item[] = [], top = high - tank, z = size.d - 100;
  const body: Item = unit ? itemOf(unit, 0, high - size.h, 0, 'free', { n: tank }) : { id: `${j.key}|bac`, tag: j.tag, name: size.name, ref: size.ref, maker: 'Bosch Rexroth', text: '', look: 'hpu', n: tank, x: 0, y: high - size.h, z: 0, w, h: size.h, d: size.d, on: 'free', ids: pump.flatMap((f) => f.g.all.map((d) => d.s.id)), near: true };
  items.push(body); pump.forEach((f) => items.push(itemOf(f, w - 180, top - 40, 60, 'hold', { w: 110, h: 60, d: 110 })));
  stack.forEach((f, i) => items.push(itemOf(f, 20, top - block - (i + 1) * 50, z, 'hold', { w: Math.min(f.product.w, 260), h: 46, d: 92 })));
  side.forEach((f, i) => items.push(itemOf(f, 245 + i * 45, top - 72 - 8, z + 30, 'hold'))); dial.forEach((f, i) => items.push(itemOf(f, 40 + i * 75, top - block - stack.length * 50 - 70, z + 10, 'hold')));
  // Filtres, pressostats et autres : derrière le bloc, à gauche du moteur, les petits sur deux rangs ; ce qui n'y tient pas est posé à côté du bac.
  const lanes = [14, 14], clear = w * 0.74 - Math.min(80, w * 0.17) - 36; let aside = w + 20 + acc.length * 150;
  for (const f of [...other].sort((a, b) => Number(b.product.d > 48) - Number(a.product.d > 48))) {
    const { w: fw, h: fh, d: fd } = f.product, k = fd > 48 ? 0 : Number(lanes[1] < lanes[0]), x = fd > 48 ? Math.max(...lanes) : lanes[k]; if (x + fw > clear) { items.push(itemOf(f, aside, high - fh, 60, 'hold')); aside += fw + 20; continue; }
    items.push(itemOf(f, x, top - fh, 20 + k * 52, 'hold')); if (fd > 48) lanes.fill(x + fw + 10); else lanes[k] = x + fw + 10;
  }
 acc.forEach((f, i) => items.push(itemOf(f, w + 20 + i * 150, high - f.product.h - 60, 60, 'hold')));
  const W = aside > w + 20 ? aside : w;
  // Électrovannes et capteurs aboutissent à une boîte à bornes fixée sur le bac.
  let glands: Gland[] = [];
  if (j.ends.length) {
    const all = enclosures('junction', j.house), e = all.find((q) => q.pw - 20 >= j.ends.length * 5.2 && glandsOf(q, j.cables)) ?? all[all.length - 1]; items.push({ id: `${j.key}|bornes`, tag: 'X', name: `Boîte à bornes ${e.name}`, ref: e.ref, maker: 'Legrand', text: '', look: 'case', x: Math.max(10, w * 0.46 - e.w - 20), y: top + Math.max(30, (tank - e.h) / 2), z: size.d, w: e.w, h: e.h, d: e.d, on: 'hold', ids: j.ends.flatMap((u) => u.parts[0].more?.ids ?? []) });
    const box = items[items.length - 1]; glands = (glandsOf(e, j.cables) ?? glandsOf(e, j.cables, true)!).map((g) => ({ ...g, x: g.x + box.x, y: box.y + box.h, z: g.z + box.z }));
  }
  const c: Cabinet = { key: j.key, tag: j.tag, kind: 'hydrau', title: j.title, ...(j.auto ? { auto: true } : {}), w: W, h: high, d: size.d, base: 60, items, ducts: [], rails: [], glands, strands: [], used: 0, loss: 0, dT: 0, sizes: [] }; return c;
}

// ————— Sur la machine, ou dans les locaux —————
const LOW = new Set<Look>(['motor', 'pump', 'fan', 'comp', 'hpu', 'pedal', 'acc', 'tank']), HIGH = new Set<Look>(['light', 'tube', 'tower', 'beacon', 'horn', 'bell']);
/** Support d'un accessoire : appareil qui le porte, et orifice du vérin où il se visse. */
interface Host { to: string; port?: number }
function terrain(list: Fit[], hosts: Map<string, Host>): Cabinet | undefined {
  if (!list.length) return undefined;
  const by = new Map(list.map((f) => [f.g.key, f])), guests = list.filter((f) => by.has(hosts.get(f.g.key)?.to ?? '')), own = list.filter((f) => !guests.includes(f)).sort(reading), items: Item[] = [];
  // Une maquette d'électronique tient sur une table : rien n'y est posé au sol.
  const toy = own.every((f) => /^(ac|sn|el|ds|u|g|mcu)-/.test(f.def) && Math.max(f.product.w, f.product.h) <= 160), low = toy ? [] : own.filter((f) => LOW.has(f.product.look) || f.product.h > 400 || (f.product.look === 'case' && f.product.d > 250)), high = own.filter((f) => !low.includes(f) && HIGH.has(f.product.look)), sock = own.filter((f) => f.product.look === 'sock' && !low.includes(f)), mid = own.filter((f) => !low.includes(f) && !high.includes(f) && !sock.includes(f));
  const home = own.some((f) => /^(t-|a-)/.test(f.def)), size = (f: Fit) => (f.product.look === 'curtain' && f.g.all.length > 1 ? 560 : f.product.w), cell = (f: Fit) => Math.max(home ? 130 : 80, size(f) + 50), wide = (l: Fit[], c = cell) => l.reduce((n, f) => n + c(f), 0), floor = (f: Fit) => size(f) + 150;
  const W = Math.max(toy ? 260 : 700, Math.min(low.length > 4 ? 3000 : 2000, Math.max(wide(low, floor), wide(high), wide(sock), Math.sqrt(wide(mid) * 220) * 1.6))), rows: Fit[][] = []; { let w = 0; for (const f of mid) { if (!rows.length || w + cell(f) > W - 40) { rows.push([]); w = 0; } rows[rows.length - 1].push(f); w += cell(f); } }
  const tall = (l: Fit[]) => Math.max(0, ...l.map((f) => f.product.h));
  /** Place au-dessus d'une rangée, accessoires vissés sur ses appareils compris. */
  const lead = (r: Fit[], i: number) => Math.max(i ? 80 : 60, (i ? 40 : 12) + Math.max(0, ...guests.map((g) => { const { to, port } = hosts.get(g.g.key)!, f = by.get(to)!; return r.includes(f) ? (port !== undefined ? g.product.h + 8 : f.product.look === 'cyl' ? g.product.d : g.product.h) - (tall(r) - f.product.h) / 2 : 0; })));
  // Dans les locaux, hauteurs usuelles ; sur la machine, le châssis des capteurs et des vérins se dresse juste au-dessus des moteurs.
  const foot = home ? 0 : toy ? 30 : low.length ? tall(low) + 160 : 700, H = home ? 2300 : foot + rows.reduce((n, r, i) => n + tall(r) + lead(r, i), 0) + (high.length ? tall(high) + 60 : 0) + 40;
  const line = (l: Fit[], yOf: (f: Fit) => number, c = cell, z = 0) => { let x = Math.max(20, (W - wide(l, c)) / 2); for (const f of l) { items.push(itemOf(f, x + (c(f) - size(f)) / 2, yOf(f), z, 'free', { w: size(f) })); x += c(f); } };
  // Moteurs nombreux : plusieurs files, l'une devant l'autre.
  for (let i = 0, z = 200; i < low.length;) { const row: Fit[] = []; while (i < low.length && (!row.length || wide([...row, low[i]], floor) <= W)) row.push(low[i++]); line(row, (f) => H - f.product.h, floor, z); z += Math.max(480, Math.max(...row.map((f) => f.product.d)) + 150); }
  line(high, (f) => (home ? (f.product.look === 'light' || f.product.look === 'tube' ? 60 : 250) + Math.max(0, 60 - f.product.h / 2) : 20 + tall(high) - f.product.h)); line(sock, (f) => H - 300 - f.product.h / 2);
  let y = home ? H - 1100 - (rows[0] ? tall(rows[0]) / 2 : 0) : high.length ? tall(high) + 60 : 0; rows.forEach((r, i) => { if (!home) y += lead(r, i); line(r, (f) => y + (tall(r) - f.product.h) / 2); y += tall(r) + (home ? 80 : 0); });
  for (const g of guests) {
    const { to, port } = hosts.get(g.g.key)!, h = items.find((i) => i.id === to), x = g.product; if (!h) continue; const n = items.filter((i) => i.host === to).length;
    if (port !== undefined) items.push(itemOf(g, h.x + ports(h, h.maker === 'Bosch Rexroth')[port ? 1 : 0] - x.w / 2, h.y - 8 - x.h, h.z + h.d / 2 - x.d / 2, 'hold', { host: to }));
    else if (h.look === 'cyl') items.push(itemOf(g, h.x + (n % 2 ? h.w * 0.62 : 30), h.y - x.d, h.z + h.d * 0.3, 'hold', { w: x.h, h: x.d, d: x.w, host: to }));
    else items.push(itemOf(g, h.x + h.w / 2 - x.w / 2, h.y - x.h, h.z + h.d * 0.3, 'hold', { host: to }));
  }
  return { key: '~', tag: '', kind: 'terrain', title: home ? 'Dans les locaux' : toy ? 'Sur la maquette' : 'Sur la machine', w: W, h: H, d: 60, base: 0, items, ducts: [], rails: [], glands: [], strands: [], used: 0, loss: 0, dT: 0, sizes: [] };
}

const plans = new WeakMap<Project, Plan>();
/** Implantation complète d'un projet ; gardée tant que le projet ne change pas. */
export function planOf(p: Project): Plan { let o = plans.get(p); if (!o) { o = compute(p); plans.set(p, o); } return o; }
const FLUID = /^(festo|rexroth)$/, ACTOR = new Set<Look>(['cyl', 'rodless', 'grip', 'rotary', 'cup', 'motor', 'comp', 'pedal', 'limit', 'm18']);
/** Appareils de fluide logés avec les distributeurs, même s'ils se montent en ligne. */
const INBOX = /^(pn-(sil|or|and|relief)|fl-(gauge|gauged|level|ls|temp|ps|psd|pt)|hy-(acc|accm|accp|filter|filterb|cool|coolf|heat|breath|hand|unit|pump|pumpv|pumpm|pumpvm))$/;
/** Un même bornier X1 dessiné dans deux coffrets y fait deux borniers. */
const perBox = (p: Project, l: Fit[]): Fit[] => l.flatMap((f) => {
  if (f.product.look !== 'term') return [f]; const m = new Map<string, Fit['g']['all']>(); for (const d of f.g.all) { const r = frameOf(p, p.folios[d.folio], d.s.id), k = r ? boxKey(r) : ''; m.set(k, [...(m.get(k) ?? []), d]); }
  return m.size < 2 ? [f] : [...m].map(([k, all], i) => ({ ...f, g: { ...f.g, key: i ? `${f.g.key}@${k}` : f.g.key, m: all[0], all } }));
});
function compute(p: Project): Plan {
  const net = buildNetlist(p), list = perBox(p, fits(p, net)), house = houseOf(p), boxes = new Map<string, { tag: string; kind: Cabinet['kind']; title: string; auto?: boolean }>(), where = new Map<string, string>(), home = new Map<string, string>(), hosts = new Map<string, Host>(), fluid = fluidOf(net), root = (n: number) => net.uf.find(n);
  const mark = (key: string, tag: string, kind: Cabinet['kind'], title: string, auto = false) => { if (!boxes.has(key)) boxes.set(key, { tag, kind, title, ...(auto ? { auto } : {}) }); return key; };
  const keyOf = new Map(list.flatMap((f) => f.g.all.map((d) => [d.s.id, f.g.key] as const)));
  // Un capteur porté par un vérin, ou le moteur d'une pompe, se place avec lui.
  for (const o of organs(p)) for (const m of o.mates) { const a = keyOf.get(o.d.s.id), b = keyOf.get(m.s.id); if (a && b && a !== b && (o.bond === 'B' || o.bond === 'S' || o.bond === 'M')) hosts.set(b, { to: a }); }
  // Un réducteur de débit ou un clapet se visse sur l'orifice du vérin auquel il est raccordé.
  const nodes = new Map(net.syms.map((y) => [y.s.id, y.nodes.map(root)] as const)), jacks = list.filter((f) => f.product.look === 'cyl');
  for (const f of list) if (f.product.look === 'throttle') for (const c of jacks) { const k = nodes.get(c.g.m.s.id)?.findIndex((n) => nodes.get(f.g.m.s.id)?.includes(n)) ?? -1; if (k >= 0) { hosts.set(f.g.key, { to: c.g.key, port: k }); break; } }
  const loose: Fit[] = [];
  for (const f of list) {
    const x = f.product, poles = f.g.all.find((d) => isPoles(d.def)), r = [f.g.m, ...(poles ? [poles] : [])].map((d) => frameOf(p, p.folios[d.folio], d.s.id)).find(Boolean), put = x.look === 'term' ? undefined : f.g.m.s.place;
    const fl = fluid.get(f.g.m.s.id), oil = fl ? fl === 'oil' : x.brand === 'rexroth', wet = !!fl || FLUID.test(x.brand ?? '') || x.look === 'hpu', held = hosts.get(f.g.key), actor = ACTOR.has(x.look) || /^hy-(mot|rot)/.test(f.def);
    // Actionneurs et capteurs restent sur la machine ; filtres, manomètres et pompes vont avec les distributeurs.
    const in_ = wet && !actor && held?.port === undefined && (INBOX.test(f.def) || (oil && /^(throttle|manual|hose)$/.test(x.look)) || r?.box === (oil ? 'hydrau' : 'pneu')), out = put ? put === 'out' : x.mount === 'field' && !in_;
    const own = r ? mark(boxKey(r), r.label || BOXES[r.box!].name, r.box!, BOXES[r.box!].name) : undefined;
    if (out) { where.set(f.g.key, `~${f.g.key}`); home.set(f.g.key, own ?? MAIN); if (!own) loose.push(f); continue; }
    if (wet) where.set(f.g.key, own && r!.box === (oil ? 'hydrau' : 'pneu') ? own : own && r!.box !== 'hydrau' && r!.box !== 'pneu' ? own : oil ? mark('+HY1', '+HY1', 'hydrau', BOXES.hydrau.name, true) : mark('+PN1', '+PN1', 'pneu', BOXES.pneu.name, true));
    else where.set(f.g.key, own && (r!.box === 'hydrau' || r!.box === 'pneu') && !/^(term|gauge)$/.test(x.look) ? mark(`${own} E`, r!.label, 'coffret', `Partie électrique ${BOXES[r!.box!].of}`) : own ?? mark(MAIN, MAIN, 'armoire', 'Armoire principale'));
  }
  // Moteur logé dans la centrale : il n'est pas dessiné une seconde fois.
  const inside = new Map<string, string>(); for (const [a, { to: b }] of hosts) { const f = list.find((o) => o.g.key === a), h = list.find((o) => o.g.key === b); if (f?.product.look === 'motor' && h && (h.product.look === 'hpu' || h.product.look === 'pump' && where.get(b)?.startsWith('+'))) inside.set(a, where.get(b)!); }
  const main = boxes.has(MAIN) ? MAIN : [...boxes].find(([, b]) => b.kind !== 'pneu' && b.kind !== 'hydrau')?.[0] ?? [...boxes.keys()][0] ?? MAIN;
  for (const [k, h] of home) if (h === MAIN && main !== MAIN) home.set(k, main);
  // Potentiel dessiné sans son alimentation : il vient de l'armoire principale.
  const grid = new Grid(p, net), able = (b: string) => /^(armoire|coffret|jonction|pupitre)$/.test(boxes.get(b)?.kind ?? ''), roomy = (b: string) => able(b) && boxes.get(b)!.kind !== 'jonction', source = roomy(main) ? main : undefined;
  // Appareil de la machine dessiné hors des cadres : il se raccorde au coffret dont les bornes reçoivent ses fils, sinon à celui qui partage le plus de fils avec lui, l'armoire d'abord.
  const touch = list.flatMap((f) => { const b = where.get(f.g.key)!; return b.startsWith('~') ? [] : f.g.all.flatMap((d) => (nodes.get(d.s.id) ?? []).map((n) => ({ n, b, term: f.product.look === 'term' }))); });
  if (source) for (const y of net.syms) if (y.def.family === 'potential' && y.def.sim?.src?.some((q) => q.dc) && !grid.supplied(y.nodes[0])) touch.push({ n: root(y.nodes[0]), b: source, term: false });
  const earth = new Set(net.syms.flatMap((y) => y.def.terms.flatMap((t, i) => (/^PE$/i.test(t.n) || y.def.id === 'pe' ? [root(y.nodes[i])] : []))));
  for (const f of loose) {
    // La terre, commune à tous, ne dit rien du coffret d'où part le câble.
    const every = f.g.all.flatMap((d) => nodes.get(d.s.id) ?? []), live = every.filter((n) => !earth.has(n)), mine = new Set(touch.some((q) => live.includes(q.n)) ? live : every), rank = (l: typeof touch) => { const n = new Map<string, Set<number>>(); for (const q of l) if (mine.has(q.n)) n.set(q.b, (n.get(q.b) ?? new Set()).add(q.n)); return [...n].sort((a, b) => b[1].size - a[1].size || Number(b[0] === main) - Number(a[0] === main)).map(([b]) => b); };
    const best = rank(touch.filter((q) => q.term))[0], all = rank(touch), to = best ?? all.find((b) => /^(armoire|coffret)$/.test(boxes.get(b)!.kind)) ?? all.find(able); if (to) home.set(f.g.key, to);
  }
  // Bâtiment ou machine : les protections et les bornes sont communes aux deux, le reste du matériel décide.
  const dense = new Set<string>(), tert = (f: Fit) => /^(t-|a-)/.test(f.def), homely = list.filter(tert).length > list.filter((f) => !tert(f) && !/^(mcb|rccb|fuse|spd|switch|term|meter|modul)$/.test(f.product.look)).length, held = (b: string) => list.filter((f) => where.get(f.g.key) === b), board = (b: string) => /^(armoire|coffret)$/.test(boxes.get(b)?.kind ?? '') && isBoard(held(b)), pad = (b: string) => boxes.get(b)?.kind === 'boutons' && !dense.has(b) && isPad(held(b)), wire = () => linksOf(p, net, grid, list, (f) => where.get(f.g.key)!, (f) => home.get(f.g.key) ?? where.get(f.g.key)!, main, source, roomy, (b) => (board(b) ? 'board' : pad(b) ? 'pad' : undefined), homely), cabs: Cabinet[] = [];
  // Une boîte à boutons n'a que deux entrées de 12 mm ; au-delà, un coffret à bornes la remplace.
  let links = wire(); for (const b of boxes.keys()) if (pad(b)) { const l = links.cables.filter((c) => c.from === b || c.to === b); if (l.length > 2 || l.some((c) => c.od > 12)) dense.add(b); } if (dense.size) links = wire();
  for (const [key, b] of [...boxes].sort(([a], [c]) => Number(c === main) - Number(a === main))) {
    const mine = held(key), tops = mine.filter(onTop), doors = mine.filter((f) => onDoor(f) && !tops.includes(f)), units = unitsOf(mine.filter((f) => !onDoor(f) && !tops.includes(f)), net);
    const cables = links.cables.filter((c) => c.from === key || c.to === key), j0 = { key, ...b, units, doors, tops, terms: links.terms.get(key) ?? [], bar: links.bars.get(key), cables, house, asked: p.plan?.size?.[key] }, j: Job = { ...j0, ends: termUnits(j0) };
    if (b.kind === 'hydrau') { const wet = mine.filter((f) => !/^term$/.test(f.product.look)); cabs.push(hydraulic(j, wet)); continue; }
    const box = board(key) ? modular(j) : pad(key) && !j.ends.length ? buttons(j) : null; if (box) { box.strands = route(box, links); cabs.push(box); continue; }
    const walls = [...enclosures('wall', house), ...enclosures('floor', house)], bench = units.length > 0 && units.every((u) => u.group === 5 || u.parts[0].f.product.look === 'case'), kinds = b.kind === 'pupitre' ? enclosures('desk', house) : b.kind === 'jonction' || (bench && !doors.length) ? [...enclosures('junction', house), ...walls] : walls;
    // Goulottes agrandies tant que les fils posés dépassent 70 % de la section.
    let c = choose(j, kinds); for (let k = 1; k < 4; k++) { c.strands = route(c, links); if (!c.ducts.some((d) => d.fill > 0.7)) break; const d = choose(j, kinds, k); d.strands = route(d, links); if (Math.max(...d.ducts.map((x) => x.fill)) < Math.max(...c.ducts.map((x) => x.fill))) c = d; }
    if (key === MAIN && c.enc?.kind !== 'floor') c.title = bench ? 'Boîtier électronique' : 'Coffret principal'; cabs.push(c);
  }
  const field = terrain(list.filter((f) => where.get(f.g.key)!.startsWith('~') && !inside.has(f.g.key)), hosts);
  return { cabs, ...(field ? { field } : {}), links, fits: list, net, home, homely };
}
