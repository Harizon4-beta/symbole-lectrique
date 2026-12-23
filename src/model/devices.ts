import type { Project, SymbolDef, SymInst } from './types';
import { inBox, symBox, termPositions, tf } from './geom';
import { buildNetlist, normTag, type Netlist } from './netlist';
import { location } from './sheet';
import { getDef } from '../symbols/registry';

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

/** Calibre ou valeur affiché : à défaut de saisie, la temporisation réglée. */
export function valueOf(d: SymbolDef, s: SymInst): string | undefined {
  if (s.value || !d.params?.includes('delay')) return s.value;
  return `${d.sim?.drive ? 'Rampe ' : ''}${String(s.params?.delay ?? d.defaults?.delay ?? 5).replace('.', ',')} s`;
}

const prefixOf = (tag: string) => normTag(tag).replace(/\d.*$/, '');

/** Prochain repère libre : KM1, KM2… */
export function nextTag(p: Project, prefix: string, extra: string[] = []): string {
  const used = new Set([...allSyms(p).filter((d) => d.def.family !== 'potential').map((d) => normTag(d.s.tag)), ...extra.map(normTag)]);
  let n = 1;
  while (used.has(`${prefix}${n}`.toUpperCase())) n++;
  return `${prefix}${n}`;
}

/** Appareils auxquels un contact esclave peut être rattaché. */
export function linkTargets(p: Project, def: SymbolDef): string[] {
  const wants = def.linkTo ?? [];
  const tags: string[] = [];
  for (const d of allSyms(p)) {
    if (!isMaster(d.def) || !d.s.tag || !d.def.sim) continue;
    const ok = wants.some((w) => (w === d.def.id) || (/^[A-Z]+$/.test(w) && d.def.sim!.coil && (w === d.def.prefix || w === prefixOf(d.s.tag))) || (w === 'Q' && d.def.prefix === 'Q' && d.def.sim!.by === 'breaker'));
    if (ok && !tags.includes(d.s.tag)) tags.push(d.s.tag);
  }
  return tags;
}

/** Repère proposé à la pose. Un contact est rattaché à l'appareil le plus récent qui lui convient. */
export function tagFor(p: Project, def: SymbolDef, prefer?: string): string {
  if (def.family === 'none') return '';
  if (def.family === 'potential') return def.tag ?? nextPotential(p);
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
  if (def.sim?.coil) {
    // Une bobine reprend un repère dont seuls les contacts sont déjà dessinés.
    const masters = new Set(allSyms(p).filter((d) => d.def.sim?.coil).map((d) => normTag(d.s.tag)));
    const orphan = allSyms(p).find((d) => d.def.family === 'slave' && !d.def.sim?.coil && prefixOf(d.s.tag) === def.prefix && !masters.has(normTag(d.s.tag)));
    if (orphan) return orphan.s.tag;
  }
  return nextTag(p, def.prefix);
}
function nextPotential(p: Project) {
  const used = new Set(allSyms(p).map((d) => normTag(d.s.tag)));
  let n = 1;
  while (used.has(`P${n}`)) n++;
  return `P${n}`;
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
  for (const d of allSyms(p)) if (d.s.tag && (d.def.family === 'slave' || d.def.sim?.coil || ['thermal', 'breaker', 'drive'].includes(d.def.sim?.by ?? ''))) {
    const k = normTag(d.s.tag);
    by.set(k, [...(by.get(k) ?? []), d]);
  }
  for (const g of by.values()) {
    const master = g.find((d) => isMaster(d.def));
    const slaves = g.filter((d) => d !== master && d.def.family === 'slave' && !d.def.sim?.coil);
    if (!master || !slaves.length) continue;
    for (const s of slaves) coil.set(s.s.id, `(${locate(p, master)})`);
    contacts.set(master.s.id, slaves.map((s) => {
      const t = termPositions(s.def, s.s).map((x) => x.n.split('/')[0]);
      const n = t.length > 4 ? `${t[0]}…${t[t.length - 1]}` : t.length === 3 ? `${t[2]}-${t[0]}-${t[1]}` : t.join('-');
      return `${n} : ${locate(p, s)}`;
    }));
  }
  return { coil, contacts };
}

export interface BomLine { key: string; tags: string[]; name: string; value: string; ref: string; label: string; qty: number; ids: string[] }
/** Nomenclature : un appareil par repère, regroupé par article identique. */
export function bom(p: Project): BomLine[] {
  const dev = new Map<string, Placed[]>();
  for (const d of allSyms(p)) {
    if (d.def.family === 'potential' || d.def.family === 'none') continue;
    const k = d.s.tag ? normTag(d.s.tag) : d.s.id;
    dev.set(k, [...(dev.get(k) ?? []), d]);
  }
  const lines = new Map<string, BomLine>();
  const pick = (g: Placed[], f: 'value' | 'ref' | 'label') => g.map((d) => d.s[f]?.trim()).find(Boolean) ?? '';
  for (const g of dev.values()) {
    const m = g.find((d) => isMaster(d.def)) ?? g[0];
    const name = m.def.id === 'km-coil' ? 'Contacteur' : m.def.id === 'ka-coil' ? 'Relais auxiliaire' : m.def.name;
    const value = pick(g, 'value') || (valueOf(m.def, m.s) ?? ''), ref = pick(g, 'ref'), label = pick(g, 'label');
    const key = [m.def.id, value, ref].join('|');
    const l = lines.get(key) ?? { key, tags: [], name, value, ref, label: '', qty: 0, ids: [] };
    l.tags.push(m.s.tag || '—'); l.qty++; l.ids.push(m.s.id);
    if (label) l.label = l.label ? `${l.label}, ${label}` : label;
    lines.set(key, l);
  }
  const num = new Intl.Collator('fr', { numeric: true });
  for (const l of lines.values()) l.tags.sort(num.compare);
  return [...lines.values()].sort((a, b) => num.compare(a.tags[0], b.tags[0]));
}

export interface Issue { level: 'error' | 'warn'; msg: string; folio: number; ids: string[] }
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
    if (real.length > 1) out.push({ level: 'error', msg: `Le repère ${real[0].s.tag} est utilisé par ${real.length} appareils.`, folio: real[1].folio, ids: real.map((d) => d.s.id) });
  }
  for (const d of all) {
    if (d.def.family === 'main' && !d.s.tag && d.def.cat !== 'plan') out.push({ level: 'warn', msg: `${d.def.name} sans repère.`, folio: d.folio, ids: [d.s.id] });
    if (d.def.family === 'slave' && !d.def.sim?.coil && !masters.has(normTag(d.s.tag))) out.push({ level: 'error', msg: `${d.def.name} ${d.s.tag} : aucun appareil ${d.s.tag || 'maître'} dans le projet.`, folio: d.folio, ids: [d.s.id] });
  }
  for (const x of net.syms) {
    const { s, def, folio, terms } = x;
    if (def.sim?.lock && lockEnds(net.syms, x).some((d) => !d)) out.push({ level: 'warn', msg: 'Verrouillage mécanique : à placer entre deux contacteurs.', folio, ids: [s.id] });
    if (!terms.length || def.family === 'potential' || def.family === 'none') {
      if (def.family === 'potential' && !net.links.get(`${s.id}:0`)) out.push({ level: 'warn', msg: `Potentiel ${s.tag} non raccordé.`, folio, ids: [s.id] });
      continue;
    }
    const bare = terms.filter((t) => !net.links.get(`${s.id}:${t.i}`)), free = bare.filter((t) => !def.terms[t.i].opt);
    if (bare.length === terms.length) out.push({ level: 'error', msg: `${s.tag || def.name} n'est relié à rien.`, folio, ids: [s.id] });
    else if (free.length) {
      const many = def.sim?.by === 'multi' || def.id === 'a-in' || def.id === 'bp-2' || def.id === 'sa-3';
      if (!many) out.push({ level: 'warn', msg: `${s.tag || def.name} : borne${free.length > 1 ? 's' : ''} ${free.map((t) => t.n || '?').join(', ')} non raccordée${free.length > 1 ? 's' : ''}.`, folio, ids: [s.id] });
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
