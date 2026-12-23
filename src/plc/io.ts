import type { Project, SimContact, SymbolDef, SymInst } from '../model/types';
import { allSyms, type Placed } from '../model/devices';
import { termName } from '../model/geom';
import { normTag, type Netlist, type NetSym } from '../model/netlist';
import { address, zoneOf, type Names } from './expr';
import type { PlcVar, Program } from './types';

/** Entrée ou sortie d'un appareil programmable. `dir` : 'io' pour une broche de carte, qui sert dans les deux sens ; `num` : voie analogique ; `i` : son rang dans `Plc`. */
export interface Point { a: string; id: string; t: number; i: number; dir: 'in' | 'out' | 'io'; num?: boolean }
/** Automate avec ses modules, ou carte à microcontrôleur. */
export interface Device {
  tag: string; kind: 's7' | 'api' | 'board'; name: string;
  /** Unité centrale ou carte ; absente si seules des cartes d'entrées-sorties sont dessinées. */
  head?: Placed;
  syms: Placed[]; points: Point[];
}

export const isS7 = (d: SymbolDef) => d.id.startsWith('s7-');
/** Unité centrale, module d'automate ou carte : tout ce qui se rattache à un programme. */
export const isProgrammable = (d: SymbolDef) => !!d.sim?.gpio || !!(d.sim?.plc && (d.sim.plc.cpu || d.sim.plc.part || ports(d)));
const ports = (d: SymbolDef) => { const p = d.sim!.plc!; return (p.di?.length ?? 0) + (p.dq?.length ?? 0) + (p.ai?.length ?? 0) + (p.aq?.length ?? 0); };
/** Premier mot analogique d'une unité centrale ou d'un module. */
export const adrOf = (d: Pick<Placed, 's' | 'def'>) => d.s.params?.adr ?? d.def.defaults?.adr ?? 64;

function pointsOf(d: Placed): Point[] {
  const { s, def } = d, sim = def.sim!, at = { id: s.id };
  if (sim.gpio) {
    const an = new Set(sim.gpio.ain), all = [...sim.gpio.pins, ...(sim.gpio.ain ?? [])];
    // SDA et SCL doublent des broches déjà nommées.
    return all.flatMap((t, i): Point[] => { const n = def.terms[t].n; return /^(D|A|GPIO)\d+$/.test(n) ? [{ a: n, ...at, t, i, dir: an.has(t) ? 'in' : 'io', ...(an.has(t) ? { num: true } : {}) }] : []; });
  }
  const p = sim.plc!, adr = adrOf(d);
  /** Adresse écrite sur la borne ; celle du symbole si le nom saisi n'en est pas une. */
  const bit = (t: number, z: 'I' | 'Q') => [termName(def, s, t), termName(def, { params: s.params }, t)].map(address).find((a) => a && zoneOf(a) === z) ?? `${z}0.0`;
  return [
    ...(p.di ?? []).map(([t], i): Point => ({ a: bit(t, 'I'), ...at, t, i, dir: 'in' })), ...(p.ai ?? []).map(([t], i): Point => ({ a: `IW${adr + 2 * i}`, ...at, t, i, dir: 'in', num: true })),
    ...(p.dq ?? []).map(([t], i): Point => ({ a: bit(t, 'Q'), ...at, t, i, dir: 'out' })), ...(p.aq ?? []).map(({ t }, i): Point => ({ a: `QW${adr + 2 * i}`, ...at, t, i, dir: 'out', num: true })),
  ];
}

/** Appareils programmables du projet. Un module suit l'unité centrale choisie dans sa fiche, sinon la première de sa famille. */
export function devices(p: Project): Device[] {
  const all = allSyms(p), out: Device[] = [], find = (tag: string) => out.find((o) => normTag(o.tag) === normTag(tag));
  const io = all.filter((d) => d.def.sim?.plc && isProgrammable(d.def));
  for (const d of io) if (d.def.sim!.plc!.cpu && !(d.s.tag && find(d.s.tag))) out.push({ tag: d.s.tag, kind: isS7(d.def) ? 's7' : 'api', name: d.def.id.startsWith('s7-p-') ? 'S7-1200' : d.def.name, head: d, syms: [], points: [] });
  const cpus = [...out];
  for (const d of io) {
    const plc = d.def.sim!.plc!, kind = isS7(d.def) ? 's7' : 'api', want = d.s.params?.cpu;
    let o = plc.cpu ? out.find((x) => x.head?.s.id === d.s.id) : plc.part ? cpus.find((x) => normTag(x.tag) === normTag(d.s.tag)) : (want && cpus.find((x) => normTag(x.tag) === normTag(want))) || cpus.find((x) => x.kind === kind) || cpus[0];
    // Cartes d'entrées-sorties seules : elles forment un automate à elles toutes.
    if (!o && !plc.cpu) o = out.find((x) => !x.head && (!plc.part || normTag(x.tag) === normTag(d.s.tag)));
    if (!o && !plc.cpu) { o = { tag: d.s.tag, kind, name: kind === 's7' ? 'S7-1200' : 'Automate', syms: [], points: [] }; out.push(o); }
    o?.syms.push(d);
  }
  for (const d of all) if (d.def.sim?.gpio) out.push({ tag: d.s.tag, kind: 'board', name: d.def.name, head: d, syms: [d], points: [] });
  for (const o of out) o.points = o.syms.flatMap(pointsOf);
  return out;
}
/** Appareil d'un programme : celui de ce repère, ou celui dont fait partie le module de ce repère. */
export const deviceFor = (l: Device[], tag: string) => l.find((d) => normTag(d.tag) === normTag(tag)) ?? l.find((d) => d.syms.some((x) => x.s.tag && normTag(x.s.tag) === normTag(tag)));
export const programFor = (p: Project, l: Device[], d: Device) => p.progs?.find((g) => deviceFor(l, g.dev) === d);

/** Adresses d'un module, zone par zone : « I8.0 à I8.7 ». */
export function rangesOf(s: SymInst, def: SymbolDef): string[] {
  const by = new Map<string, string[]>();
  for (const q of pointsOf({ s, def, folio: 0 })) { const k = `${q.a[0]}${q.num ? 'W' : ''}`; by.set(k, [...(by.get(k) ?? []), q.a]); }
  return [...by.values()].map((l) => (l.length > 1 ? `${l[0]} à ${l[l.length - 1]}` : l[0]));
}
/** Premier octet ou premier mot d'un nouveau module : la suite de ceux qui sont pris, comme TIA Portal le propose emplacement après emplacement. */
export function addressed(p: Project, s: SymInst, def: SymbolDef): SymInst {
  if (!def.params?.includes('adr')) return s;
  const all = { ...p, folios: [...p.folios, { ...p.folios[0], syms: [s], wires: [] }] }, base = def.defaults!.adr!;
  const mates = devices(all).find((d) => d.syms.some((x) => x.s.id === s.id)), others = mates?.syms.filter((x) => x.s.id !== s.id) ?? [];
  const put = (adr: number): SymInst => (adr === base && s.params?.adr === undefined ? s : { ...s, params: { ...s.params, adr } });
  if (isS7(def)) {
    const slot = (d: SymbolDef, adr: number) => (d.defaults!.adr === 96 ? (adr - 96) / 16 : (adr - 8) / 4), used = new Set(others.filter((x) => x.def.id.startsWith('s7-sm')).map((x) => slot(x.def, adrOf(x))));
    let k = 0;
    while (used.has(k)) k++;
    return def.id.startsWith('s7-sm') ? put(base === 96 ? 96 + 16 * k : 8 + 4 * k) : put(base);
  }
  const zone = def.sim!.plc!.di ? 'I' : 'Q', used = new Set(mates!.points.filter((q) => q.id !== s.id && !q.num && q.a[0] === zone).map((q) => parseInt(q.a.slice(1), 10)));
  let b = 0;
  while (used.has(b)) b++;
  return put(b);
}
/** Un programme suit son appareil quand celui-ci change de repère ; un module, son unité centrale. */
export function followTags(old: Project, now: Project): Project {
  const a = devices(old), b = devices(now), was = new Map(allSyms(old).filter((d) => d.def.sim?.plc?.cpu).map((d) => [d.s.id, normTag(d.s.tag)])), moved = new Map<string, string>();
  for (const d of allSyms(now)) { const t = was.get(d.s.id); if (t && t !== normTag(d.s.tag)) moved.set(t, d.s.tag); }
  const progs = old.progs?.map((g, i) => {
    const d = deviceFor(a, g.dev), me = d && (d.head ?? d.syms[0]).s.id, to = me && b.find((x) => (x.head ?? x.syms[0]).s.id === me);
    return to && to.tag !== now.progs![i]?.dev ? { ...now.progs![i], dev: to.tag } : now.progs![i];
  });
  return {
    ...now, ...(progs ? { progs } : {}),
    ...(moved.size ? { folios: now.folios.map((f) => ({ ...f, syms: f.syms.map((s) => { const t = s.params?.cpu && moved.get(normTag(s.params.cpu)); return t ? { ...s, params: { ...s.params, cpu: t } } : s; }) })) } : {}),
  };
}

/* ── Noms tirés du câblage ── */
/** Ce qui est raccordé à une entrée ou à une sortie. `id` : symbole ; `nc` : contact fermé au repos, l'entrée est donc à 1. */
export interface Wired { n: string; c: string; id: string; nc?: boolean }
const RESERVED = /^(ET|AND|OU|OR|NON|NOT|MOD|VRAI|FAUX|TRUE|FALSE|FM|FD|INIT|VIDE)$/i;
/** Un nom s'écrit avec des lettres, des chiffres et « _ », et ne ressemble pas à une adresse. */
export function goodName(s: string): string {
  const n = s.trim().replace(/[^\p{L}\d_]+/gu, '_').replace(/^_+|_+$/g, '');
  return !n ? '' : /^\d/.test(n) || RESERVED.test(n) || address(n) ? `_${n}` : n;
}
/** Sortie d'un capteur analogique. */
const gives = (x: NetSym, t: number) => !!x.def.sim?.rails?.some((s) => s.lvl && s.p === t) || (!!x.def.sim?.loop && (x.def.sim.loop.m === t || x.def.sim.loop.p === t));
/** Contact toujours fermé : borne de bornier, bornes reliées dans l'appareil. */
const tied = (x: NetSym, c: SimContact) => c.ch === -1 || (!x.def.sim!.by && !!c.nc && !c.z);

export function wiring(net: Netlist, d: Device): Map<string, Wired> {
  const uf = net.uf.clone(), mine = new Set(d.syms.map((x) => x.s.id)), byId = new Map(net.syms.map((x) => [x.s.id, x]));
  const others = net.syms.filter((x) => !mine.has(x.s.id) && x.def.cat !== 'plan' && x.def.family !== 'none' && x.def.family !== 'potential');
  for (const x of others) for (const c of x.def.sim?.contacts ?? []) if (tied(x, c)) uf.union(x.nodes[c.a], x.nodes[c.b]);
  const power = new Set<number>(), touch = new Map<number, [NetSym, number][]>();
  for (const x of net.syms) {
    const sim = x.def.sim, src = [...(sim?.src ?? []).map((s) => s.t), ...[...(sim?.sec ? [sim.sec] : []), ...(sim?.rails ?? [])].flatMap((s) => [s.p, s.m])];
    for (const t of src) if (t >= 0 && !gives(x, t)) power.add(uf.find(x.nodes[t]));
  }
  // Une borne de bornier n'est pas ce que l'on commande : on regarde ce qu'il y a derrière.
  for (const x of others) if (!x.def.sim?.contacts?.length || !x.def.sim.contacts.every((c) => tied(x, c))) x.nodes.forEach((n, t) => { const r = uf.find(n); touch.set(r, [...(touch.get(r) ?? []), [x, t]]); });

  const ends = (x: NetSym, t: number) => (x.def.sim?.contacts ?? []).flatMap((c) => (c.a === t ? [c.b] : c.b === t ? [c.a] : []));
  const loaded = (x: NetSym, t: number) => {
    const s = x.def.sim;
    return !!s && ((!!s.coil && (s.coil.a === t || s.coil.b === t)) || (!!s.role && s.role !== 'passive' && !!s.loads?.some((l) => l.a === t || l.b === t)) || !!s.gates?.some((g) => g.a === t || g.low?.includes(t)) || !!s.pulse?.includes(t) || !!s.drive?.fwd.includes(t) || !!s.drive?.rev?.includes(t));
  };
  /** Sert-il à commander ou à mesurer ? Le plus petit rang l'emporte. */
  const rank = (x: NetSym, t: number, { dir, num }: Point) => {
    const s = x.def.sim, on = ends(x, t).length > 0, load = loaded(x, t);
    if (num) { if (dir !== 'out' && gives(x, t)) return 0; if (dir === 'out' && s && !on) return 1; }
    if (x.def.cat === 'electro' && !(s?.role === 'passive' && x.nodes.length === 2)) return 1;
    if (dir === 'out') return load ? 0 : -1;
    if (on && !load) return s?.by === 'slave' ? 2 : 0;
    return load ? 3 : !s ? 1 : -1;
  };
  const hits = new Map<string, { x: NetSym; t: number; p: Point }>();
  for (const p of d.points) {
    const x = byId.get(p.id);
    if (!x || !(net.links.get(`${p.id}:${p.t}`) ?? 0)) continue;
    const start = uf.find(x.nodes[p.t]), seen = new Set([start]);
    for (let ring = [start], depth = 0; ring.length && depth < 6 && !hits.has(p.a); depth++) {
      const found = ring.flatMap((r) => (power.has(r) ? [] : touch.get(r) ?? [])).map(([o, t]) => ({ x: o, t, k: rank(o, t, p) }));
      const best = found.filter((f) => f.k >= 0).sort((a, b) => a.k - b.k)[0];
      if (best) { hits.set(p.a, { x: best.x, t: best.t, p }); break; }
      // Un contact, une résistance, un fusible : on passe de l'autre côté.
      ring = [...new Set(found.flatMap((f) => (f.x.def.sim?.role === 'passive' && f.x.nodes.length === 2 ? [1 - f.t] : ends(f.x, f.t)).map((t) => uf.find(f.x.nodes[t]))))].filter((r) => !seen.has(r) && !power.has(r));
      ring.forEach((r) => seen.add(r));
    }
  }
  // Un même appareil sur plusieurs points : on précise la borne.
  const out = new Map<string, Wired>(), taken = new Set<string>(), all = [...hits].map(([a, h]) => ({ a, ...h, k: normTag(h.x.s.tag) }));
  const labels = new Map(others.filter((x) => x.s.label && x.s.tag).map((x) => [normTag(x.s.tag), x.s.label!]));
  for (const h of all) {
    const tag = goodName(h.x.s.tag || h.x.def.name), same = all.filter((q) => q.k === h.k), io = h.p.dir, sim = h.x.def.sim;
    const back = io === 'in' && sim?.by === 'slave' && all.some((q) => q !== h && q.p.dir === 'out' && q.k === h.k);
    const alone = same.filter((q) => q.p.dir === io).length === 1;
    let n = back ? `${tag}_aux` : alone ? tag : goodName(`${h.x.s.tag || h.x.def.name}_${h.x.terms[h.t].n.split('/')[0]}`);
    for (let i = 2, m = n; taken.has(n.toUpperCase()); i++) n = `${m}_${i}`;
    taken.add(n.toUpperCase());
    const c = sim?.contacts?.filter((q) => q.a === h.t || q.b === h.t), nc = io !== 'out' && !loaded(h.x, h.t) && !!c?.length && c.every((q) => q.nc);
    out.set(h.a, { n, c: labels.get(h.k) ?? h.x.s.label ?? h.x.def.name, id: h.x.s.id, ...(nc ? { nc } : {}) });
  }
  return out;
}

/* ── Variables d'un programme ── */
export interface VarInfo extends PlcVar { a: string; point?: Point; wired?: Wired; /** nom tiré du câblage */ auto?: boolean }
/** Entrées, sorties et mémoires d'un programme, avec leur nom : celui que l'on a donné, sinon celui du câblage. `more` : autres adresses utilisées. */
export function variables(d: Device | undefined, vars: Program['vars'], wires: Map<string, Wired>, more: Iterable<string> = []): VarInfo[] {
  const points = new Map((d?.points ?? []).map((p) => [p.a, p])), taken = new Set(Object.values(vars).flatMap((v) => (v.n ? [v.n.toUpperCase()] : [])));
  return [...new Set([...points.keys(), ...Object.keys(vars), ...more])].map((a) => {
    const own = vars[a] ?? {}, w = wires.get(a), v: VarInfo = { ...own, a, ...(points.has(a) ? { point: points.get(a) } : {}), ...(w ? { wired: w } : {}) };
    if (!own.n && w) { let n = w.n; for (let i = 2; taken.has(n.toUpperCase()); i++) n = `${w.n}_${i}`; taken.add(n.toUpperCase()); v.n = n; v.auto = true; }
    if (!own.c && w) v.c = w.c;
    return v;
  });
}
export function namesOf(list: VarInfo[]): Names {
  const by = new Map(list.flatMap((v) => (v.n ? [[v.n.toUpperCase(), v.a] as const] : []))), to = new Map(list.flatMap((v) => (v.n ? [[v.a, v.n] as const] : [])));
  return { find: (n) => by.get(n.toUpperCase()), name: (a) => to.get(a) };
}
