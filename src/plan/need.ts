import type { Project, SymbolDef, SymInst } from '../model/types';
import type { Netlist, NetSym } from '../model/netlist';
import { isPoles, type Gear } from '../model/devices';
import type { Color } from './catalog';

/** Ce que l'on attend d'un appareil : valeur écrite sur le schéma, tension relevée sur ses bornes et courant des récepteurs qu'il alimente. */
export interface Need {
  a?: number; lo?: number; hi?: number; kw?: number; va?: number; ma?: number; curve?: string; type?: string; out?: number; bore?: number; stroke?: number; mm2?: number;
  /** Courant absorbé en aval, en ampères. */
  load?: number;
  u?: { v: number; dc: boolean };
  col?: Color;
  /** Contacts utilisés : inverseurs d'un relais. */
  co?: number;
  /** Potentiomètre relié à un variateur ou à un automate, donc en façade, plutôt qu'à une carte. */
  panel?: boolean;
}

const N = String.raw`(\d+(?:[.,]\d+)?)`, x = (s?: string) => (s === undefined ? undefined : Number(s.replace(',', '.')));
const grab = (s: string, unit: string) => x(new RegExp(`${N}\\s*${unit}(?![\\p{L}\\d])`, 'u').exec(s)?.[1]);
/** Lit « 4 à 6,3 A », « 10 A courbe D », « C16 », « 40 A 30 mA type A », « 400/24 V 63 VA », « 24 V 5 A », « 1,5 kW », « Ø 32, course 100 »… */
export function parseValue(s: string): Need {
  const n: Need = {}, set = <K extends keyof Need>(k: K, v: Need[K] | undefined) => { if (v !== undefined && v === v) n[k] = v; };
  const span = new RegExp(`${N}\\s*A?\\s*(?:à|a|-|–|…|\\.{2,3})\\s*${N}\\s*A(?![\\p{L}\\d])`, 'iu').exec(s);
  if (span) { set('lo', x(span[1])); set('hi', x(span[2])); } else set('a', grab(s, 'A'));
  const c = /courbe\s*([BCD])(?![\p{L}])/iu.exec(s) ?? /(?:^|[^\p{L}\d])([BCD])\s?(\d{1,3})(?!\d)/u.exec(s);
  if (c) { set('curve', c[1].toUpperCase()); if (c[2] && n.a === undefined) set('a', Number(c[2])); }
  set('type', /type\s*(AC|A|F|B)(?![\p{L}])/iu.exec(s)?.[1].toUpperCase());
  set('ma', grab(s, 'mA')); set('va', grab(s, 'VA')); set('mm2', grab(s, 'mm²')); set('kw', grab(s, '[kK][wW]')); if (n.kw === undefined) { const w = grab(s, 'W'); if (w !== undefined) set('kw', w / 1000); }
  const u = new RegExp(`${N}\\s*/\\s*${N}\\s*V`, 'u').exec(s); set('out', u ? x(u[2]) : grab(s, 'V'));
  const cyl = new RegExp(`Ø\\s*${N}(?:\\s*/\\s*${N})?(?:\\s*(?:,|x|×)?\\s*(?:course|c\\.|x|×)?\\s*${N})?`, 'iu').exec(s); if (cyl) { set('bore', x(cyl[1])); set('stroke', x(cyl[3])); }
  return n;
}

/** Courant nominal d'un moteur triphasé 4 pôles sous 400 V (valeurs indicatives de la CEI 60947-4-1). */
const MOTOR_A: [number, number][] = [[0.06, 0.2], [0.09, 0.3], [0.12, 0.44], [0.18, 0.6], [0.25, 0.85], [0.37, 1.1], [0.55, 1.5], [0.75, 1.9], [1.1, 2.7], [1.5, 3.6], [2.2, 4.9], [3, 6.5], [4, 8.5], [5.5, 11.5], [7.5, 15.5], [11, 22], [15, 29], [18.5, 35], [22, 41], [30, 55], [37, 66], [45, 80], [55, 97], [75, 132]];
export function motorAmps(kw: number) {
  const i = MOTOR_A.findIndex(([k]) => k >= kw); if (i < 0) return kw * 1.76; if (MOTOR_A[i][0] === kw || !i) return MOTOR_A[i][1] * (kw / MOTOR_A[i][0]);
  const [k0, a0] = MOTOR_A[i - 1], [k1, a1] = MOTOR_A[i]; return a0 + ((a1 - a0) * (kw - k0)) / (k1 - k0);
}
/** Puissance supposée d'un récepteur dont la valeur n'est pas écrite, en kW. */
export const GUESS_KW = 1.5;

type V = { v: number; ph: number; dc: boolean; of: string };
/** Tensions et charges relevées sur le schéma. */
export class Grid {
  private uf; private at = new Map<number, V[]>(); private by = new Map<string, NetSym>();
  /** Bornes d'amont et d'aval des appareils de puissance, par nœud. */
  private feeds = new Map<number, NetSym[]>(); private earth = new Set<number>();
  /** Potentiels reliés à une source dessinée, tous les appareils étant fermés. */
  private all; private live = new Set<number>();
  constructor(readonly p: Project, readonly net: Netlist) {
    const uf = this.uf = net.uf.clone(); let k = 0;
    // Tous les contacts de commande sont vus fermés : la tension d'une bobine est celle de la source au bout de sa branche.
    for (const y of net.syms) { this.by.set(y.s.id, y); if (!isPoles(y.def)) for (const c of y.def.sim?.contacts ?? []) uf.union(y.nodes[c.a], y.nodes[c.b]); }
    const all = this.all = uf.clone(); for (const y of net.syms) if (isPoles(y.def)) for (const c of y.def.sim?.contacts ?? []) all.union(y.nodes[c.a], y.nodes[c.b]);
    const put = (n: number, v: V) => { const r = uf.find(n); this.at.set(r, [...(this.at.get(r) ?? []), v]); };
    for (const y of net.syms) {
      const sim = y.def.sim; if (!sim) continue;
      if (y.def.family !== 'potential') for (const t of [...(sim.src ?? []).map((q) => q.t), ...[sim.sec, ...(sim.rails ?? [])].flatMap((q) => (q ? [q.p, q.m] : []))]) this.live.add(all.find(y.nodes[t]));
      for (const q of sim.src ?? []) { put(y.nodes[q.t], { v: q.v, ph: q.ph, dc: !!q.dc, of: '' }); if (!q.v) this.earth.add(net.uf.find(y.nodes[q.t])); }
      for (const q of [sim.sec, ...(sim.rails ?? [])]) if (q) { const of = `s${k++}`, dc = !!q.dc || q !== sim.sec; put(y.nodes[q.p], { v: (q === sim.sec && (y.s.params?.usec ?? y.def.defaults?.usec)) || q.v, ph: 0, dc, of }); put(y.nodes[q.m], { v: 0, ph: 0, dc, of }); }
      for (const n of ends(y, 'up')) { const r = net.uf.find(n); this.feeds.set(r, [...(this.feeds.get(r) ?? []), y]); }
    }
  }
  /** Tension entre deux bornes d'un symbole, tous les contacts étant fermés. */
  volts(id: string, a: number, b: number): Need['u'] {
    const y = this.by.get(id); if (!y || y.nodes[a] === undefined || y.nodes[b] === undefined) return undefined;
    const A = this.at.get(this.uf.find(y.nodes[a])) ?? [], B = this.at.get(this.uf.find(y.nodes[b])) ?? [];
    for (const p of A) for (const q of B) if (p.of === q.of && (p.v || q.v)) {
      if (p.dc || q.dc) { const v = Math.abs(p.v - q.v); if (v) return { v, dc: true }; continue; }
      const f = Math.PI / 180, v = Math.hypot(p.v * Math.cos(p.ph * f) - q.v * Math.cos(q.ph * f), p.v * Math.sin(p.ph * f) - q.v * Math.sin(q.ph * f)); if (v > 1) return { v: Math.round(v), dc: false };
    }
    return undefined;
  }
  /** Une source dessinée alimente-t-elle ce nœud ? Un potentiel posé seul n'en est pas une. */
  supplied(node: number) { return this.live.has(this.all.find(node)); }
  /** Potentiel d'un nœud, tous les contacts de commande étant fermés. */
  potential(node: number): V | undefined { return (this.at.get(this.uf.find(node)) ?? []).reduce<V | undefined>((b, v) => (!b || Math.abs(v.v) > Math.abs(b.v) ? v : b), undefined); }
  /** Récepteurs alimentés à travers un appareil, et nombre de leurs bornes atteintes. */
  below(g: Gear, side: 'up' | 'down' = 'down') { return [...this.walk(g, side).loads.values()]; }
  /** Parcours des circuits de puissance depuis un appareil : récepteurs et nœuds rencontrés. */
  walk(g: Gear, side: 'up' | 'down' = 'down') {
    const root = (n: number) => this.net.uf.find(n), mine = new Set(g.all.map((d) => d.s.id)), loads = new Map<string, { y: NetSym; n: number }>(), seen = new Set<number>(), queue: number[] = [];
    const push = (n: number) => { const r = root(n); if (!seen.has(r) && !this.earth.has(r)) { seen.add(r); queue.push(r); } };
    for (const d of g.all) { const y = this.by.get(d.s.id); if (y) ends(y, side).forEach(push); }
    const done = new Set<string>();
    for (let i = 0; i < queue.length; i++) for (const y of this.feeds.get(queue[i]) ?? []) {
      if (mine.has(y.s.id)) continue;
      if (isLoad(y.def)) { const o = loads.get(y.s.id) ?? { y, n: 0 }; o.n++; loads.set(y.s.id, o); continue; }
      if (done.has(y.s.id)) continue;
      done.add(y.s.id); ends(y, 'down').forEach(push);
    }
    return { loads, seen };
  }
  /** Courant absorbé en aval, sous la tension du réseau. */
  load(g: Gear): number | undefined {
    let i = 0, some = false;
    for (const { y, n } of this.below(g)) { const a = ampsOf(y.def, y.s) * (y.def.sim?.role === 'motor6' && n <= 3 ? 0.58 : 1); if (a) { i += a; some = true; } }
    // Contacteur d'étoile : rien en aval que le point neutre, le moteur est du côté amont.
    if (!some && g.all.some((d) => isPoles(d.def))) for (const { y } of this.below(g, 'up')) if (y.def.sim?.role === 'motor6') return ampsOf(y.def, y.s) / 3;
    return some ? i : undefined;
  }
}
const ROLE: Record<string, boolean> = { motor3: true, motor6: true, motor2v: true, motor1: true, motordc: true, load: true };
const isLoad = (d: SymbolDef) => !!(d.sim?.role && ROLE[d.sim.role]) || d.id === 't-mono' || d.id === 'g-24';
/** Bornes d'arrivée (`up`) ou de départ (`down`) d'un appareil de puissance. */
export function ends(y: NetSym, side: 'up' | 'down'): number[] {
  const { def } = y, all = def.terms.map((_, i) => i);
  const pick = (f: (i: number) => boolean) => all.filter(f).map((i) => y.nodes[i]);
  if (isLoad(def)) return side === 'up' ? (def.sim?.sec ? def.sim.sec.prim.filter((i) => i >= 0).map((i) => y.nodes[i]) : pick((i) => !/^PE$/i.test(def.terms[i].n))) : [];
  if (def.id === 'u-var' || def.id === 'u-soft') return pick((i) => (side === 'up' ? /^(L\d|R|S|T|\d\/L\d)$/ : /^([UVW]|\d\/T\d)$/).test(def.terms[i].n));
  if (!isPoles(def) && !/^[QF]/.test(def.prefix) && !/^x-/.test(def.id)) return [];
  // Les pôles d'un relais thermique s'ouvrent au déclenchement : seuls ses contacts 95-96 et 97-98 sont écartés.
  return (def.sim?.contacts ?? []).filter((c) => !/^\d\d/.test(def.terms[c.a].n) && !(c.rel || c.delay)).map((c) => y.nodes[side === 'up' ? c.a : c.b]);
}
/** Courant absorbé par un récepteur, d'après sa valeur ou une puissance supposée. */
export function ampsOf(d: SymbolDef, s: SymInst): number {
  const v = parseValue(s.value ?? '');
  if (d.id === 't-mono') return (v.va ?? 100) / 400; if (d.id === 'g-24') return ((v.a ?? 5) * 24) / 230 / 0.6;
  if (v.a && !v.kw) return v.a;
  const role = d.sim?.role; if (role === 'motor1' || role === 'motordc') return ((v.kw ?? 0.37) * 1000) / 230 / 0.6;
  if (role?.startsWith('motor')) return motorAmps(v.kw ?? GUESS_KW);
  return v.kw ? (v.kw * 1000) / (d.terms.length > 3 ? 692 : 230) : 0;
}

/** Fluide de chaque appareil : l'huile si une partie du circuit n'admet qu'elle, l'air sinon. */
export function fluidOf(net: Netlist): Map<string, 'air' | 'oil'> {
  const uf = net.uf.clone(), oil = new Set<number>(), list = net.syms.filter((y) => y.def.sim?.fluid);
  for (const y of list) y.nodes.forEach((n) => uf.union(y.nodes[0], n));
  const kind = (y: NetSym) => y.def.sim!.fluid!.kind ?? (/^hy-/.test(y.def.id) ? 'oil' : /^pn-/.test(y.def.id) ? 'air' : undefined);
  for (const y of list) if (kind(y) === 'oil' && y.nodes.length) oil.add(uf.find(y.nodes[0]));
  return new Map(list.map((y) => [y.s.id, kind(y) ?? (y.nodes.length && oil.has(uf.find(y.nodes[0])) ? 'oil' : 'air')]));
}
