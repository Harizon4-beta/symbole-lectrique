import type { Project, SymbolDef, SymInst, SymParams } from './types';
import { inBox, symBox, termPositions, tf } from './geom';
import { buildNetlist, normTag, type Netlist, type NetSym } from './netlist';
import { location } from './sheet';
import { getDef } from '../symbols/registry';
import { devices, isS7 } from '../plc/io';

export interface Placed { s: SymInst; def: SymbolDef; folio: number }
export const allSyms = (p: Project): Placed[] => p.folios.flatMap((f, folio) => f.syms.map((s) => ({ s, def: getDef(p, s.def), folio })));

const center = (d: Placed) => { const b = symBox(d.def, d.s); return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; };
export const locate = (p: Project, d: Placed) => location(p, d.folio, center(d));

/** Un symbole « maître » porte l'organe de commande (bobine, relais thermique, disjoncteur…). */
export const isMaster = (d: SymbolDef) => d.family === 'main' || (d.family === 'slave' && !!d.sim?.coil);
/** Pôles de puissance : un contacteur n'en a qu'un jeu. */
export const isPoles = (d: SymbolDef) => /^km-(\dp|full)$/.test(d.id);
/** Contacteurs dessinés aux deux bouts d'un verrouillage mécanique. */
export const lockEnds = <T extends Placed>(all: T[], x: Placed): (T | undefined)[] => x.def.sim!.lock!.map((q) => {
  const p = tf(x.s, q);
  return all.find((d) => d.folio === x.folio && isPoles(d.def) && inBox(p, symBox(d.def, d.s), 14));
});

const fr = (n: number) => String(n).replace('.', ',').replace('-', '−');
/** Calibre ou valeur affiché : à défaut de saisie, la temporisation ou la pression réglée. */
export function valueOf(d: SymbolDef, s: SymInst): string | undefined {
  if (s.value) return s.value;
  if (d.id === 'fl-pt') return s.params?.bar ? `0-${fr(s.params.bar)} bar` : undefined;
  if (d.params?.includes('bar')) return `${fr(s.params?.bar ?? d.defaults!.bar!)} bar`;
  return d.params?.includes('delay') ? `${d.sim?.drive ? 'Rampe ' : ''}${fr(s.params?.delay ?? d.defaults?.delay ?? 5)} s` : undefined;
}
/** Une valeur saisie comme « 8 bar » ou « 3 s » change le réglage lui-même. */
export function settingOf(d: SymbolDef, value: string): SymParams | null {
  const m = /^([-−]?)\s*(\d+(?:[.,]\d+)?)\s*(bars?|s|secondes?)?$/i.exec(value.trim());
  if (!m) return null;
  const n = Number(m[2].replace(',', '.')), u = m[3]?.[0].toLowerCase(), vac = (d.defaults?.bar ?? 0) < 0;
  if (d.params?.includes('bar') && u !== 's') return n > 0 && (!m[1] || vac) ? { bar: vac ? -n : n } : null;
  return d.params?.includes('delay') && u === 's' && !m[1] && n > 0 ? { delay: n } : null;
}

const prefixOf = (tag: string) => normTag(tag).replace(/\d.*$/, '');

/* ── Organes à cheval sur le schéma électrique et sur un circuit d'air ou d'huile ── */
/** Une bobine YV1 et son distributeur, un capteur B1 et son vérin, un moteur M1 et sa pompe se reconnaissent à leur repère. P, N : contacts de pression et de niveau ; A : mesure analogique. */
type Bond = 'YV' | 'M' | 'B' | 'S' | 'P' | 'N' | 'A';
/** Organe porté par un symbole de fluide. `i` : son rang dans `marks`, -1 si c'est le symbole lui-même ; `mates` : symboles qui le représentent ailleurs. */
export interface Organ { d: Placed; i: number; bond: Bond; tag: string; name: string; mates: Placed[] }
export const isFluid = (d: SymbolDef) => !!d.sim?.fluid;
const sensing = (d: SymbolDef): Bond | undefined => (d.sim?.fluid?.read?.sw ? 'P' : d.id === 'fl-ls' ? 'N' : d.id === 'fl-pt' ? 'A' : undefined);
const gauge = (d: SymbolDef) => d.id === 'b-ana' || d.id === 'b-ma';
/** Ce symbole peut-il représenter un tel organe ? */
const plays = (d: SymbolDef, b: Bond) => (isFluid(d) ? b === 'S' && !!d.sim!.fluid!.valve?.roller
  : b === 'A' ? gauge(d) : b === 'YV' ? d.sim?.role === 'load' : b === 'M' ? !!d.sim?.role?.startsWith('motor') : d.cat === 'capt' || !!d.sub?.startsWith('Capteurs'));
/** Celui auquel il est destiné : seul ce cas est proposé à la pose. */
const natural = (d: SymbolDef): Bond | undefined => (d.sim?.role?.startsWith('motor') ? 'M' : d.sim?.role === 'load' && d.prefix === 'YV' ? 'YV'
  : /^b-mag-/.test(d.id) ? 'B' : /^b-fc-/.test(d.id) || d.sim?.fluid?.valve?.roller ? 'S' : /^b-p-/.test(d.id) ? 'P' : /^b-n-/.test(d.id) ? 'N' : gauge(d) ? 'A' : undefined);

export function organs(p: Project): Organ[] {
  const all = allSyms(p), by = new Map<string, Placed[]>();
  if (!all.some((d) => d.def.marks || sensing(d.def))) return [];
  for (const d of all) if (d.s.tag) by.set(normTag(d.s.tag), [...(by.get(normTag(d.s.tag)) ?? []), d]);
  return all.flatMap((d) => {
    const own = sensing(d.def), list = (d.def.marks ?? []).map((m, i) => ({ d, i, bond: m.pre as Bond, tag: d.s.params?.marks?.[i] ?? '', name: m.name }));
    return own ? [...list, { d, i: -1, bond: own, tag: d.s.tag, name: d.def.name }] : list;
  }).map((o) => ({ ...o, mates: (by.get(normTag(o.tag)) ?? []).filter((x) => x.s.id !== o.d.s.id && plays(x.def, o.bond)) }));
}
/** Symboles qui attendent leur organe : une bobine sans distributeur, un moteur sans pompe. */
const lonely = (p: Project, bond: Bond, os = organs(p)) => {
  const done = new Set(os.flatMap((o) => o.mates.map((m) => m.s.id)));
  const list = allSyms(p).filter((d) => d.s.tag && natural(d.def) === bond && !done.has(d.s.id));
  if (bond !== 'M') return list.map((d) => d.s.tag);
  // Un moteur entraîne bien d'autres choses qu'une pompe : on ne retient que celui qui le dit, ou le seul du projet.
  const pump = list.filter((d) => d.def.id === 'm-pump' || /pomp|hydrau|compress|central|vide|aéro/i.test(d.s.label ?? ''));
  return (pump.length || list.length > 1 ? pump : list).map((d) => d.s.tag);
};
/** Repère d'un organe déjà dessiné, que ce symbole vient représenter ; ou celui d'un symbole qui attendait cet organe. */
export function awaitedTag(p: Project, def: SymbolDef): string | undefined {
  const own = sensing(def), bond = natural(def);
  if (own) return own === 'A' ? undefined : lonely(p, own)[0];
  return bond && organs(p).find((o) => o.bond === bond && o.tag && !o.mates.length)?.tag;
}
/** Repères proposés pour les organes d'un symbole. `linked` : ceux qui existaient au schéma électrique. */
export function marksFor(p: Project, def: SymbolDef): { marks: string[]; linked: string[] } {
  const marks: string[] = [], linked: string[] = [], os = organs(p);
  for (const m of def.marks ?? []) {
    const t = lonely(p, m.pre as Bond, os).find((x) => !marks.includes(x));
    if (t) linked.push(t);
    marks.push(t ?? nextTag(p, m.pre, marks));
  }
  return { marks, linked };
}
/** Repères du schéma électrique auxquels un organe peut être relié. */
export const partners = (p: Project, pre: string) => [...new Set(allSyms(p).filter((d) => d.s.tag && natural(d.def) === pre).map((d) => d.s.tag))];
const LINKED: Record<Bond, string> = {
  YV: 'La bobine de même repère au schéma électrique commande ce symbole.', M: 'Le moteur de même repère au schéma électrique entraîne ce symbole.',
  B: 'Les contacts de même repère suivent la position de la tige.', S: 'Les fins de course de même repère suivent la position de la tige.',
  P: 'Le contact de même repère au schéma électrique suit la pression.', N: 'Le contact de même repère au schéma électrique suit le niveau.',
  A: 'Le capteur analogique de même repère au schéma électrique transmet cette pression.',
};
/** Explique le lien par repère d'un symbole de fluide. */
export const linkHint = (d: SymbolDef) => { const b = (d.marks?.[0]?.pre as Bond | undefined) ?? sensing(d); return b && LINKED[b]; };
/** Deux symboles qui désignent le même appareil, l'un au schéma électrique, l'autre au schéma de fluide. */
export const sameDevice = (a: SymbolDef, b: SymbolDef) => { const x = sensing(a), y = sensing(b); return (!!x && plays(b, x)) || (!!y && plays(a, y)); };

export interface Scope { syms: string[]; marks: [id: string, i: number][] }
/** Ce qui change de repère avec un symbole (`i` = -1) ou un de ses organes : ses contacts, et ce qui lui correspond de l'autre côté. */
export function renameScope(p: Project, id: string, i: number, to: string): Scope {
  const all = allSyms(p), me = all.find((d) => d.s.id === id)!, old = normTag(i < 0 ? me.s.tag : me.s.params?.marks?.[i] ?? ''), next = normTag(to);
  const out: Scope = i < 0 ? { syms: [id], marks: [] } : { syms: [], marks: [[id, i]] };
  if (!old) return out;
  if (i < 0 && isMaster(me.def)) out.syms.push(...all.filter((d) => d.s.id !== id && normTag(d.s.tag) === old && d.def.family === 'slave').map((d) => d.s.id));
  // Les arrivées d'un renvoi suivent leur départ.
  if (i < 0 && me.def.sim?.jump === 'out' && !jumps(p, 'out').some((d) => d.s.id !== id && normTag(d.s.tag) === old)) out.syms.push(...jumps(p, 'in').filter((d) => normTag(d.s.tag) === old).map((d) => d.s.id));
  const os = organs(p), same = os.filter((o) => normTag(o.tag) === old), mine = same.find((o) => o.d.s.id === id && o.i === i);
  const ties = mine ? [mine] : same.filter((o) => o.mates.some((m) => m.s.id === id));
  // Un repère qui a déjà son pendant de l'autre côté : on s'y rattache, sans rien emmener. De même si un autre appareil garde l'ancien.
  const taken = mine ? all.some((d) => normTag(d.s.tag) === next && plays(d.def, mine.bond)) || same.some((o) => o !== mine && o.bond === mine.bond) : os.some((o) => normTag(o.tag) === next && plays(me.def, o.bond)) || ties.some((o) => o.mates.length > 1);
  if (!taken) for (const o of ties) {
    if (!mine) { if (o.i < 0) out.syms.push(o.d.s.id); else out.marks.push([o.d.s.id, o.i]); } else out.syms.push(...o.mates.map((m) => m.s.id));
  }
  return { ...out, syms: [...new Set(out.syms)] };
}

/** Prochain repère libre : KM1, KM2… */
export function nextTag(p: Project, prefix: string, extra: string[] = []): string {
  const used = new Set([...allSyms(p).filter((d) => d.def.family !== 'potential').flatMap((d) => [d.s.tag, ...(d.s.params?.marks ?? [])]), ...extra].map(normTag));
  let n = 1;
  while (used.has(`${prefix}${n}`.toUpperCase())) n++;
  return `${prefix}${n}`;
}

/** Appareils auxquels un contact peut être rattaché, ou départs dont ce renvoi peut être l'arrivée. */
export function linkTargets(p: Project, def: SymbolDef): string[] {
  if (def.sim?.jump) return def.sim.jump === 'in' ? [...new Set(jumps(p, 'out').map((d) => d.s.tag))] : [];
  if (def.family !== 'slave' || def.sim?.coil) return [];
  const wants = def.linkTo ?? [];
  const tags: string[] = [];
  for (const d of allSyms(p)) {
    if (!isMaster(d.def) || !d.s.tag || !d.def.sim) continue;
    const ok = wants.some((w) => (w === d.def.id) || (/^[A-Z]+$/.test(w) && d.def.sim!.coil && (w === d.def.prefix || w === prefixOf(d.s.tag))) || (w === 'Q' && d.def.prefix === 'Q' && d.def.sim!.by === 'breaker'));
    if (ok && !tags.includes(d.s.tag)) tags.push(d.s.tag);
  }
  return tags;
}

/* ── Renvois de folio ── */
/** Départs ou arrivées de renvois de folio. */
const jumps = (p: Project, is: 'out' | 'in') => allSyms(p).filter((d) => d.def.sim?.jump === is && d.s.tag);
/** Repère d'un départ qui attend son arrivée, ou l'inverse. */
function lonelyJump(p: Project, is: 'out' | 'in'): string | undefined {
  const done = new Set(jumps(p, is).map((d) => normTag(d.s.tag)));
  return jumps(p, is === 'out' ? 'in' : 'out').find((d) => !done.has(normTag(d.s.tag)))?.s.tag;
}
/** Symbole qui affiche où continue son potentiel : renvoi de folio ou de potentiel, mais pas une source. */
export const isJump = (d: SymbolDef) => !!d.sim?.jump || d.id === 'link';
/** Potentiels reliés par leur nom : les symboles qui portent chacun d'eux, dans l'ordre des folios. */
function byName(p: Project): Map<string, Placed[]> {
  const by = new Map<string, Placed[]>();
  for (const d of allSyms(p)) if (d.def.sim?.link && d.s.tag) { const k = normTag(d.s.tag), g = by.get(k); if (g) g.push(d); else by.set(k, [d]); }
  return by;
}
/** Autres bouts d'un renvoi : les arrivées d'un départ, le départ d'une arrivée ; à défaut le même potentiel, sur les folios d'avant et d'après. */
function endsOf(d: Placed, same: Placed[]): Placed[] {
  const is = d.def.sim!.jump, pair = is ? same.filter((x) => x.def.sim!.jump === (is === 'out' ? 'in' : 'out')) : [];
  if (pair.length) return pair;
  const away = same.filter((x) => x.folio !== d.folio && !(is && x.def.sim!.jump)), before = away.filter((x) => x.folio < d.folio), after = away.filter((x) => x.folio > d.folio);
  return [...before.slice(-1), ...after.slice(0, 1)];
}
/** Où continue le potentiel d'un renvoi. */
export function farEnds(p: Project, id: string): Placed[] {
  const d = allSyms(p).find((x) => x.s.id === id);
  return d && isJump(d.def) && d.s.tag ? endsOf(d, byName(p).get(normTag(d.s.tag))!) : [];
}
export interface JumpLine { tag: string; label: string; out: Placed[]; in: Placed[] }
/** Renvois de folio du projet, par repère. */
export function jumpList(p: Project): JumpLine[] {
  const num = new Intl.Collator('fr', { numeric: true }), pick = (g: Placed[], is: string) => g.filter((d) => d.def.sim!.jump === is);
  return [...byName(p).values()].filter((g) => g.some((d) => d.def.sim!.jump)).map((g) => ({ tag: g[0].s.tag, label: g.map((d) => d.s.label).find(Boolean) ?? '', out: pick(g, 'out'), in: pick(g, 'in') })).sort((a, b) => num.compare(a.tag, b.tag));
}
/** Un départ, au moins une arrivée, et un seul départ par repère. */
function checkJumps(p: Project): Issue[] {
  const out: Issue[] = allSyms(p).filter((d) => d.def.sim?.jump && !d.s.tag).map((d) => ({ level: 'warn', msg: `${d.def.name} sans repère.`, folio: d.folio, ids: [d.s.id] })), by = byName(p);
  for (const l of jumpList(p)) {
    const [d] = [...l.out, ...l.in], alone = by.get(normTag(l.tag))!.every((x) => x.def.sim!.jump);
    if (l.out.length > 1) out.push({ level: 'warn', msg: `Renvoi ${l.tag} : ${l.out.length} départs portent ce repère (${l.out.map((x) => locate(p, x)).join(', ')}).`, folio: l.out[1].folio, ids: [l.out[1].s.id] });
    else if (alone && !(l.out.length && l.in.length)) out.push({ level: 'warn', msg: `Renvoi ${l.tag} : ${l.out.length ? 'aucune arrivée' : 'aucun départ'} de ce repère.`, folio: d.folio, ids: [d.s.id] });
  }
  return out;
}

/** Émetteurs ou récepteurs de barrière immatérielle, par repère. */
const lights = (p: Project, is: 'tx' | 'rx') => allSyms(p).filter((d) => d.def.sim?.light?.is === is && d.s.tag);
/** Repère d'un émetteur qui attend son récepteur, ou l'inverse. */
function lonelyLight(p: Project, def: SymbolDef): string | undefined {
  const other = lights(p, def.sim!.light!.is), done = new Set(other.map((d) => normTag(d.s.tag)));
  return lights(p, def.sim!.light!.is === 'tx' ? 'rx' : 'tx').find((d) => !done.has(normTag(d.s.tag)))?.s.tag;
}

/** Repère proposé à la pose. Un contact est rattaché à l'appareil le plus récent qui lui convient. */
export function tagFor(p: Project, def: SymbolDef, prefer?: string): string {
  if (def.family === 'none') return '';
  if (def.family === 'potential') return def.tag ?? (def.sim?.jump && lonelyJump(p, def.sim.jump)) ?? nextPotential(p, def.prefix);
  if (def.sim?.light) return lonelyLight(p, def) ?? nextTag(p, def.prefix);
  if (def.family === 'slave' && !def.sim?.coil) {
    const t = linkTargets(p, def);
    if (prefer && t.some((x) => normTag(x) === normTag(prefer))) return prefer;
    if (def.id.startsWith('km-') && t.length) {
      // Pôles de puissance : on prend d'abord un contacteur qui n'a pas encore ses pôles.
      const has = new Set(allSyms(p).filter((d) => isPoles(d.def)).map((d) => normTag(d.s.tag)));
      return t.find((x) => !has.has(normTag(x))) ?? nextTag(p, def.prefix);
    }
    if (def.id.startsWith('km-')) return nextTag(p, def.prefix);
    return t[t.length - 1] ?? `${def.prefix}1`;
  }
  const link = awaitedTag(p, def);
  if (link) return link;
  if (def.sim?.plc?.part) {
    // Une alimentation d'automate reprend le repère de ses entrées et sorties, si elles sont dessinées avant elle.
    const parts = allSyms(p).filter((d) => d.def.sim?.plc?.part && d.s.tag), alone = parts.find((d) => !d.def.sim!.plc!.cpu && !parts.some((x) => x.def.sim!.plc!.cpu && normTag(x.s.tag) === normTag(d.s.tag)));
    if (alone) return alone.s.tag;
  }
  if (def.sim?.coil) {
    // Une bobine reprend un repère dont seuls les contacts sont déjà dessinés.
    const masters = new Set(allSyms(p).filter((d) => d.def.sim?.coil).map((d) => normTag(d.s.tag)));
    const orphan = allSyms(p).find((d) => d.def.family === 'slave' && !d.def.sim?.coil && prefixOf(d.s.tag) === def.prefix && !masters.has(normTag(d.s.tag)));
    if (orphan) return orphan.s.tag;
  }
  return nextTag(p, def.prefix);
}
export function nextPotential(p: Project, pre: string, extra: string[] = []) {
  const used = new Set([...allSyms(p).map((d) => d.s.tag), ...extra].map(normTag));
  let n = 1;
  while (used.has(`${pre}${n}`.toUpperCase())) n++;
  return `${pre}${n}`;
}

const AUX: Record<string, [string, string]> = {
  'k-no': ['3', '4'], 'k-nc': ['1', '2'], 'kt-nc-on': ['5', '6'], 'kt-nc-off': ['5', '6'], 'kt-no-on': ['7', '8'], 'kt-no-off': ['7', '8'],
  'q-aux-no': ['3', '4'], 'q-aux-nc': ['1', '2'],
};
/** Numérotation des contacts auxiliaires : 13-14, 21-22, 33-34… selon le rang libre. */
export function auxTerms(p: Project, s: SymInst, def: SymbolDef): SymInst {
  const u = AUX[def.id];
  if (!u && def.id !== 'k-co') return s;
  const ranks = new Set<string>();
  for (const d of allSyms(p)) {
    if (d.s.id === s.id || normTag(d.s.tag) !== normTag(s.tag) || !(d.def.id in AUX || d.def.id === 'k-co')) continue;
    const n = d.s.terms?.[0] ?? d.def.terms[0].n;
    if (/^\d\d$/.test(n)) ranks.add(n[0]);
  }
  let r = 1;
  while (ranks.has(String(r)) && r < 9) r++;
  return u ? { ...s, terms: { 0: `${r}${u[0]}`, 1: `${r}${u[1]}` } } : { ...s, terms: { 0: `${r}2`, 1: `${r}4`, 2: `${r}1` } };
}

export interface Refs { coil: Map<string, string>; contacts: Map<string, string[]> }
/** Références croisées : position de la bobine sur les contacts, liste des contacts sous la bobine. */
export function crossRefs(p: Project): Refs {
  const coil = new Map<string, string>(), contacts = new Map<string, string[]>();
  const by = new Map<string, Placed[]>();
  for (const d of allSyms(p)) if (d.s.tag && (d.def.family === 'slave' || d.def.sim?.coil || d.def.sim?.plc?.part || d.def.sim?.light || ['thermal', 'breaker', 'drive'].includes(d.def.sim?.by ?? ''))) {
    const k = normTag(d.s.tag);
    by.set(k, [...(by.get(k) ?? []), d]);
  }
  for (const g of by.values()) {
    const master = g.find((d) => isMaster(d.def));
    const slaves = g.filter((d) => d !== master && d.def.family === 'slave' && !d.def.sim?.coil);
    // Un émetteur dessiné près de son récepteur se passe de renvoi.
    if (!master || !slaves.length || (master.def.sim?.light && slaves.every((s) => s.folio === master.folio))) continue;
    for (const s of slaves) coil.set(s.s.id, `(${locate(p, master)})`);
    contacts.set(master.s.id, slaves.map((s) => {
      if (s.def.sim?.light) return `Émetteur : ${locate(p, s)}`;
      const io = s.def.sim?.plc, ends = termPositions(s.def, s.s), t = (io ? [...(io.aq ?? []).map((q) => q.t), ...[...(io.di ?? []), ...(io.dq ?? []), ...(io.ai ?? [])].map(([q]) => q)].map((i) => ends[i]) : ends).map((x) => x.n.split('/')[0]);
      const n = t.length > 4 ? `${t[0]}…${t[t.length - 1]}` : t.length === 3 ? `${t[2]}-${t[0]}-${t[1]}` : t.join('-');
      return `${n} : ${locate(p, s)}`;
    }));
  }
  // Bobine, capteur ou moteur au schéma électrique ; distributeur, vérin ou pompe sur l'autre schéma.
  const add = (m: Map<string, string[]>, id: string, s: string) => m.set(id, [...(m.get(id) ?? []), s]);
  for (const o of organs(p)) for (const m of o.mates) {
    if (!coil.has(m.s.id)) coil.set(m.s.id, `(${o.i < 0 ? '' : `${o.d.s.tag} `}${locate(p, o.d)})`);
    add(contacts, o.d.s.id, `${o.i < 0 ? '' : `${o.tag} : `}${locate(p, m)}`);
  }
  // Un renvoi dit où continue le fil.
  for (const g of byName(p).values()) for (const d of g) if (isJump(d.def)) {
    const l = endsOf(d, g).map((x) => locate(p, x));
    if (l.length) contacts.set(d.s.id, l.length > 6 ? [...l.slice(0, 5), `+ ${l.length - 5}`] : l);
  }
  return { coil, contacts };
}

/** Appareil réel : tous les symboles de même repère, dont `m` porte la bobine ou l'organe principal. */
export interface Gear { key: string; m: Placed; all: Placed[]; name: string; value: string; ref: string; label: string }
export function gears(p: Project): Gear[] {
  const dev = new Map<string, Placed[]>(), list = allSyms(p).filter((d) => d.def.family !== 'potential' && d.def.family !== 'none');
  // Une bobine dessinée au schéma électrique fait partie de son distributeur : elle n'est pas comptée à part.
  const part = new Map(organs(p).flatMap((o) => (o.bond === 'YV' ? o.mates.map((m) => [m.s.id, o.d] as const) : [])));
  for (const d of [...list.filter((x) => !part.has(x.s.id)), ...list.filter((x) => part.has(x.s.id))]) {
    const w = part.get(d.s.id) ?? d, k = w.s.tag ? normTag(w.s.tag) : w.s.id;
    dev.set(k, [...(dev.get(k) ?? []), d]);
  }
  const pick = (g: Placed[], f: 'value' | 'ref' | 'label') => g.map((d) => d.s[f]?.trim()).find(Boolean) ?? '';
  return [...dev].map(([key, g]) => {
    const m = g.find((d) => isMaster(d.def)) ?? g[0];
    const name = m.def.id === 'km-coil' ? 'Contacteur' : m.def.id === 'ka-coil' ? 'Relais auxiliaire' : m.def.sim?.light && g.length > 1 ? m.def.name.replace(/ : récepteur.*/, ' : émetteur et récepteur') : m.def.name;
    return { key, m, all: g, name, value: pick(g, 'value') || (valueOf(m.def, m.s) ?? ''), ref: pick(g, 'ref') || (m.def.ref ?? ''), label: pick(g, 'label') };
  });
}

export interface BomLine { key: string; tags: string[]; name: string; value: string; ref: string; label: string; qty: number; ids: string[] }
/** Nomenclature : un appareil par repère, regroupé par article identique. */
export function bom(p: Project): BomLine[] {
  const lines = new Map<string, BomLine>();
  for (const { m, name, value, ref, label } of gears(p)) {
    const key = [m.def.id, value, ref].join('|');
    const l = lines.get(key) ?? { key, tags: [], name, value, ref, label: '', qty: 0, ids: [] };
    const coils = (m.def.marks ?? []).flatMap((x, i) => (x.pre === 'YV' ? m.s.params?.marks?.[i] || [] : []));
    l.tags.push(`${m.s.tag || '—'}${coils.length ? ` (${coils.join(', ')})` : ''}`); l.qty++; l.ids.push(m.s.id);
    if (label) l.label = l.label ? `${l.label}, ${label}` : label;
    lines.set(key, l);
  }
  const num = new Intl.Collator('fr', { numeric: true });
  for (const l of lines.values()) l.tags.sort(num.compare);
  return [...lines.values()].sort((a, b) => num.compare(a.tags[0], b.tags[0]));
}

export interface Issue { level: 'error' | 'warn'; msg: string; folio: number; ids: string[] }
const WHAT: Record<Bond, string> = { YV: 'bobine', M: 'moteur', B: 'détecteur', S: 'fin de course', P: 'contact de pression', N: 'contact de niveau', A: 'capteur analogique' };
/** Bobines, capteurs et moteurs portés par les symboles de fluide : repère unique, et présent au schéma électrique s'il y en a un. */
function checkOrgans(p: Project, masters: Map<string, Placed[]>): Issue[] {
  const out: Issue[] = [], os = organs(p), seen = new Map<string, Organ>(), linked = new Set(os.filter((o) => o.mates.length).map((o) => o.bond));
  if (!os.length) return out;
  const electric = allSyms(p).some((d) => !isFluid(d.def) && d.def.cat !== 'fluid' && d.def.terms.length > 0 && d.def.family !== 'none');
  for (const o of os) {
    const k = normTag(o.tag), first = seen.get(k), who = o.i < 0 ? o.d.def.name : `${o.d.s.tag || o.d.def.name} : ${WHAT[o.bond]}`, at = { folio: o.d.folio, ids: [o.d.s.id] };
    if (!k) { if (o.i >= 0) out.push({ level: 'warn', msg: `${who} sans repère (${o.name.toLowerCase()}).`, ...at }); continue; }
    // Un moteur peut entraîner deux pompes ; un capteur ou une bobine n'a qu'une place.
    if (o.i >= 0 && first && !(o.bond === 'M' && first.bond === 'M')) out.push({ level: 'error', msg: `Le repère ${o.tag} est porté par deux organes : ${first.d.s.tag || first.d.def.name} et ${o.d.s.tag || o.d.def.name}.`, ...at });
    if (o.i >= 0) seen.set(k, first ?? o);
    const alien = o.i < 0 ? undefined : masters.get(k)?.find((d) => !o.mates.some((m) => m.s.id === d.s.id));
    if (alien) out.push({ level: 'error', msg: `${who} ${o.tag}, mais ${o.tag} est aussi le repère d'un autre appareil (${alien.def.name}).`, ...at });
    else if (!o.mates.length && o.bond !== 'A' && (electric || o.bond === 'S')) out.push({ level: 'warn', msg: o.bond === 'S' ? `${who} ${o.tag} : aucun capteur de ce repère.` : `${o.i < 0 ? `${o.d.s.tag} : ${WHAT[o.bond]}` : `${who} ${o.tag}`} absent${o.bond === 'YV' ? 'e' : ''} du schéma électrique.`, ...at });
  }
  // Une fois les deux schémas reliés, une bobine de distributeur seule est souvent une faute de frappe.
  const done = new Set(os.flatMap((o) => o.mates.map((m) => m.s.id)));
  for (const d of allSyms(p)) if (d.def.id === 'y-dist' && d.s.tag && !done.has(d.s.id) && linked.has('YV')) out.push({ level: 'warn', msg: `${d.s.tag} : aucun distributeur ne porte cette bobine.`, folio: d.folio, ids: [d.s.id] });
  return out;
}
/** Une conduite ne va ni à une borne électrique, ni d'un circuit d'air à un circuit d'huile. */
function checkFluids(net: Netlist): Issue[] {
  if (!net.syms.some((x) => isFluid(x.def))) return [];
  const out: Issue[] = [], uf = net.uf.clone(), touch = new Map<number, NetSym[]>();
  for (const x of net.syms) for (const n of x.nodes) { const r = uf.find(n), l = touch.get(r); if (l) l.push(x); else touch.set(r, [x]); }
  for (const l of touch.values()) {
    // Un renvoi peut faire passer une conduite d'un folio à l'autre.
    const pipe = l.find((x) => isFluid(x.def)), wire = l.find((x) => !isFluid(x.def) && x.def.cat !== 'fluid' && !isJump(x.def));
    if (pipe && wire) out.push({ level: 'error', msg: `Une conduite de ${pipe.s.tag || pipe.def.name} est reliée à une borne électrique de ${wire.s.tag || wire.def.name}.`, folio: pipe.folio, ids: [pipe.s.id, ...(wire.folio === pipe.folio ? [wire.s.id] : [])] });
  }
  // Un appareil sans fluide imposé (étrangleur, vérin…) transmet celui de ses conduites.
  for (const x of net.syms) if (isFluid(x.def)) x.nodes.forEach((n) => uf.union(x.nodes[0], n));
  const kinds = new Map<number, Partial<Record<'air' | 'oil', NetSym>>>();
  for (const x of net.syms) {
    const k = x.def.sim?.fluid?.kind;
    if (!k || !x.nodes.length) continue;
    const r = uf.find(x.nodes[0]), g = kinds.get(r) ?? {};
    if (!g[k]) kinds.set(r, { ...g, [k]: x });
  }
  for (const { air, oil } of kinds.values()) if (air && oil) out.push({ level: 'error', msg: `Air et huile dans le même circuit : ${air.s.tag || air.def.name} et ${oil.s.tag || oil.def.name}.`, folio: air.folio, ids: [air.s.id, ...(oil.folio === air.folio ? [oil.s.id] : [])] });
  return out;
}

/** Automates : communs oubliés, adresses en double, modules sans unité centrale. */
function checkPlc(p: Project, net: Netlist): Issue[] {
  const out: Issue[] = [], list = devices(p).filter((d) => d.kind !== 'board'), parts = net.syms.filter((x) => x.def.sim?.plc?.part);
  for (const d of list) {
    const at = new Map<string, { tag: string; id: string }>(), twice = new Map<string, string[]>();
    for (const q of d.points) {
      const o = at.get(q.a), tag = d.syms.find((x) => x.s.id === q.id)!.s.tag;
      if (o) twice.set([...new Set([o.tag, tag])].join(' et '), [...(twice.get([...new Set([o.tag, tag])].join(' et ')) ?? []), q.a]); else at.set(q.a, { tag, id: q.id });
    }
    for (const [who, l] of twice) {
      const s = d.syms.find((x) => d.points.some((q) => q.a === l[0] && q.id === x.s.id && at.get(q.a)!.id !== q.id)) ?? d.syms[0];
      out.push({ level: 'error', msg: `${who} : ${l.length > 2 ? `adresses ${l[0]} à ${l[l.length - 1]} utilisées` : `${l.join(' et ')} utilisée${l.length > 1 ? 's' : ''}`} deux fois.`, folio: s.folio, ids: [s.s.id] });
    }
    if (!d.head && d.kind === 's7' && !d.syms.some((x) => x.def.sim!.plc!.part)) out.push({ level: 'warn', msg: `${d.syms.map((x) => x.s.tag).join(', ')} : aucune unité centrale S7-1200 dans le projet.`, folio: d.syms[0].folio, ids: d.syms.map((x) => x.s.id) });
  }
  for (const x of net.syms) {
    const { di, dq, ai, aq } = x.def.sim?.plc ?? {}, { s, def, terms } = x, on = (t: number) => (net.links.get(`${s.id}:${t}`) ?? 0) > 0;
    if (!di && !dq && !ai && !aq) continue;
    // Le commun d'une unité centrale répartie peut être raccordé sur un autre folio.
    const fed = (t: number) => on(t) || (!!def.sim!.plc!.part && parts.some((y) => normTag(y.s.tag) === normTag(s.tag) && y.terms.some((q) => q.n === terms[t].n && (net.links.get(`${y.s.id}:${q.i}`) ?? 0) > 0)));
    const need = new Set([...[...(di ?? []), ...(ai ?? [])].filter(([t]) => on(t)).map(([, m]) => m), ...(aq ?? []).filter((q) => on(q.t)).map((q) => q.m), ...(dq ?? []).filter(([t]) => on(t)).map(([, ch]) => def.sim!.contacts!.find((c) => c.ch === ch)!.a)]);
    // Sorties à transistors : 3L+ ne suffit pas, il leur faut aussi le 0 V.
    for (const t of [...need]) { const m = /^\d(?=L\+$)/.exec(terms[t].n), o = m ? terms.findIndex((q) => q.n === `${m[0]}M`) : -1; if (o >= 0) need.add(o); }
    const bare = [...need].filter((t) => !fed(t) && !(isS7(def) && !def.terms[t].opt)).map((t) => terms[t].n);
    if (bare.length) out.push({ level: 'warn', msg: `${s.tag || def.name} : ${bare.length > 1 ? 'communs' : 'commun'} ${bare.join(', ')} non raccordé${bare.length > 1 ? 's' : ''}.`, folio: x.folio, ids: [s.id] });
  }
  return out;
}

/** Sécurité : barrières incomplètes, sorties statiques reliées à un module qui ne les accepte pas. */
function checkSafety(p: Project, net: Netlist): Issue[] {
  const out: Issue[] = [], tx = new Set(lights(p, 'tx').map((d) => normTag(d.s.tag))), root = (x: NetSym, t: number) => net.uf.find(x.nodes[t]);
  const rx = net.syms.filter((x) => x.def.sim?.light?.is === 'rx');
  for (const x of rx) if (x.s.tag && !tx.has(normTag(x.s.tag))) out.push({ level: 'warn', msg: `${x.s.tag} : le récepteur est dessiné sans son émetteur.`, folio: x.folio, ids: [x.s.id] });
  for (const x of net.syms) {
    const { safe } = x.def.sim ?? {}, ins = new Set(safe?.ch.map(([, b]) => root(x, b)));
    const from = safe && rx.find((y) => y.def.sim!.contacts!.some((c) => ins.has(root(y, c.a))));
    if (!from) continue;
    const at = { folio: x.folio, ids: [x.s.id] }, name = x.s.tag || x.def.name;
    if (safe.ref === undefined) out.push({ level: 'error', msg: `${name} : ce module attend des contacts, pas les sorties statiques d'une barrière (${from.s.tag}). Prenez un XPSAFL ou un XPSUAF.`, ...at });
    else if (safe.ref !== x.def.sim!.feed!.m && !net.links.get(`${x.s.id}:${safe.ref}`)) out.push({ level: 'error', msg: `${name} : reliez ${x.terms[safe.ref].n} au 0 V de la barrière ${from.s.tag}.`, ...at });
  }
  return out;
}

/** Contrôle du schéma : bornes libres, repères en double, contacts orphelins, fils en l'air. */
export function check(p: Project, net: Netlist = buildNetlist(p)): Issue[] {
  const out: Issue[] = [];
  const all = allSyms(p);
  const masters = new Map<string, Placed[]>();
  for (const d of all) if (d.s.tag && isMaster(d.def) && d.def.cat !== 'plan') {
    const k = normTag(d.s.tag);
    masters.set(k, [...(masters.get(k) ?? []), d]);
  }
  for (const g of masters.values()) {
    const real = g.filter((d) => d.def.id !== 'x-1' && d.def.id !== 'x-3' && d.def.id !== 'x-pe' && d.def.id !== 'x-sec');
    // Un pressostat et son contact électrique portent le même repère : c'est un seul appareil.
    if (real.length > 1 && !(real.length === 2 && sameDevice(real[0].def, real[1].def))) out.push({ level: 'error', msg: `Le repère ${real[0].s.tag} est utilisé par ${real.length} appareils.`, folio: real[1].folio, ids: real.map((d) => d.s.id) });
  }
  out.push(...checkOrgans(p, masters), ...checkFluids(net), ...checkPlc(p, net), ...checkSafety(p, net), ...checkJumps(p));
  for (const d of all) {
    if (d.def.family === 'main' && !d.s.tag && d.def.cat !== 'plan') out.push({ level: 'warn', msg: `${d.def.name} sans repère.`, folio: d.folio, ids: [d.s.id] });
    if (d.def.family === 'slave' && !d.def.sim?.coil && !masters.has(normTag(d.s.tag))) out.push({ level: 'error', msg: `${d.def.name} ${d.s.tag} : aucun appareil ${d.s.tag || 'maître'} dans le projet.`, folio: d.folio, ids: [d.s.id] });
  }
  for (const x of net.syms) {
    const { s, def, folio, terms } = x;
    if (def.sim?.lock && lockEnds(net.syms, x).some((d) => !d)) out.push({ level: 'warn', msg: 'Verrouillage mécanique : à placer entre deux contacteurs.', folio, ids: [s.id] });
    if (!terms.length || def.family === 'potential' || def.family === 'none') {
      if (def.family === 'potential' && !net.links.get(`${s.id}:0`)) out.push({ level: 'warn', msg: `${def.sim?.jump ? 'Renvoi' : 'Potentiel'} ${s.tag} non raccordé.`, folio, ids: [s.id] });
      continue;
    }
    const bare = terms.filter((t) => !net.links.get(`${s.id}:${t.i}`)), free = bare.filter((t) => !def.terms[t.i].opt);
    if (bare.length === terms.length) out.push({ level: 'error', msg: `${s.tag || def.name} n'est relié à rien.`, folio, ids: [s.id] });
    else if (free.length) {
      const many = def.sim?.by === 'multi' || def.id === 'a-in' || def.id === 'bp-2' || def.id === 'sa-3';
      const [what, end] = isFluid(def) ? ['orifice', 'raccordé'] : ['borne', 'raccordée'], plural = free.length > 1 ? 's' : '';
      if (!many) out.push({ level: 'warn', msg: `${s.tag || def.name} : ${what}${plural} ${free.map((t) => t.n || '?').join(', ')} non ${end}${plural}.`, folio, ids: [s.id] });
    }
  }
  const seen = new Set<string>();
  for (const l of net.loose) {
    if (seen.has(l.wire)) continue;
    seen.add(l.wire);
    out.push({ level: 'error', msg: 'Fil avec une extrémité libre.', folio: l.folio, ids: [l.wire] });
  }
  return out.sort((a, b) => (a.level === b.level ? a.folio - b.folio : a.level === 'error' ? -1 : 1));
}
