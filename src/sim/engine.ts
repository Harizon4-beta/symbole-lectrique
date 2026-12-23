import type { Gate, Project, Sim, SimContact, Source } from '../model/types';
import { lockEnds } from '../model/devices';
import { buildNetlist, normTag, type Netlist, type NetSym, type UnionFind } from '../model/netlist';
import { FluidSim, type FluidFrame } from './fluid';

type Cx = [number, number];
const polar = (v: number, deg: number): Cx => [v * Math.cos((deg * Math.PI) / 180), v * Math.sin((deg * Math.PI) / 180)];
const mag = (c: Cx) => Math.hypot(c[0], c[1]);
const sub = (a: Cx, b: Cx): Cx => [a[0] - b[0], a[1] - b[1]];

export interface Motor { dir: -1 | 0 | 1; info: string; fault?: boolean }
/** Broche raccordée d'une carte : niveau imposé (`out`) ou valeur lue. */
export interface Pin { i: number; s: string; out: boolean; hi: boolean }
export interface SimFrame {
  /** état des organes (0 = repos) par symbole */
  on: Map<string, number>;
  /** intensité lumineuse / activité, 0 à 1 */
  lit: Map<string, number>;
  motors: Map<string, Motor>;
  readings: Map<string, string>;
  /** potentiel des fils : phase (actif), reference (neutre, 0 V, terre), ou hors tension */
  wires: Map<string, 'live' | 'ref' | 'off'>;
  /** court-circuit détecté */
  short: { msg: string; wires: Set<string> } | null;
  warnings: string[];
  timers: Map<string, number>;
  /** broches des cartes à microcontrôleur */
  pins: Map<string, Pin[]>;
  /** course des organes mobiles (vérins, tiroirs), de -1 à 1 */
  moves: Map<string, number>;
}
export const EMPTY_FRAME: SimFrame = { on: new Map(), lit: new Map(), motors: new Map(), readings: new Map(), wires: new Map(), short: null, warnings: [], timers: new Map(), pins: new Map(), moves: new Map() };

interface CoilState { live: boolean; tOn: number; tOff: number; latched: boolean }
/** Variateur ou démarreur piloté par son bornier : sous tension, ordre de marche reçu, début de rampe. */
interface DriveState { ctl: NetSym; power?: NetSym; on: boolean; dir: 0 | 1 | 2; t: number; ramp: number }
interface Volts { of: (n: number) => Cx; current: (a: number, b: number, z: number) => number }

const G_LEAK = 1e-9;
/** Résistance d'une sortie de microcontrôleur, courant qu'elle supporte, et rappel interne d'une entrée. */
const R_PIN = 40, I_PIN = 0.04, R_PULL = 1e6;
/** Courant à partir duquel une LED éclaire, et courant qui la détruit. */
const I_LED = 5e-4, I_MAX = 0.03;

const fr = (n: number, d: number) => String(Number(n.toFixed(d))).replace('.', ',');
/** Tension en toutes lettres : « 3,3 V ». */
const volts = (u: number) => `${fr(u, Math.abs(u) < 9.95 ? 1 : 0)} V`;
const stepsOf = (sim: Sim) => (typeof sim.steps === 'number' ? sim.steps : sim.steps?.length ?? 5);
const milli = (i: number) => (i < 1 ? `${fr(i * 1000, 0)} mA` : `${fr(i, 1)} A`);
/** Résistance écrite dans une valeur : « 220 Ω », « 4,7 kΩ », « 4k7 », « 1M ». Une autre unité (« 100 W ») est ignorée. */
export function ohms(value?: string): number | undefined {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(?:([kKMR])(\d*)(?:\s*(?:Ω|[oO]hms?))?(?![\p{L}\d])|(?:Ω|[oO]hms?)(?!\p{L})|(?!\d|[.,]\d|\s*[\p{L}/%]))/u.exec(value ?? '');
  if (!m) return undefined;
  const n = Number((m[3] ? `${m[1]}.${m[3]}` : m[1]).replace(',', '.'));
  return n * ({ k: 1e3, K: 1e3, M: 1e6 }[m[2] ?? ''] ?? 1) || undefined;
}

/**
 * Simulateur : à chaque pas, les contacts fermés fusionnent les nœuds, puis le
 * réseau de récepteurs est résolu (analyse nodale en régime sinusoïdal établi).
 */
export class Engine {
  net: Netlist;
  user = new Map<string, number>();
  coils = new Map<string, CoilState>();
  drives = new Map<string, DriveState>();
  /** Paires de contacteurs verrouillés mécaniquement. */
  locks: [string, string][] = [];
  secOn = new Map<string, boolean>();
  diode = new Map<string, boolean>();
  gate = new Map<string, boolean>();
  /** Broches de carte réglées au doigt : 0 entrée, 1 sortie à 1, 2 sortie à 0, 3 impulsions. */
  pins = new Map<string, number>();
  /** Sources isolées : secondaires, sorties des cartes et des modules. */
  private feeds: { x: NetSym; s: Source; k: string }[] = [];
  /** Nœuds parcourus par des impulsions. */
  private pulses = new Set<number>();
  /** Rapport entre la résistance saisie et celle du symbole. */
  private ratio = new Map<string, number>();
  /** Montage électronique : 3,3 V y comptent comme une présence de tension. */
  private low = false;
  /** Cartes alimentées par leur port USB. */
  private usb = new Set<string>();
  frame: SimFrame = EMPTY_FRAME;
  /** Partie électrique de l'image, et circuits d'air et d'huile s'il y en a. */
  private elec: SimFrame = EMPTY_FRAME;
  private fluid?: FluidSim;
  private flow?: FluidFrame;
  now = 0;
  private coilTags = new Set<string>();
  private delays = new Map<string, number>();
  private coilType = new Map<string, string>();
  private tripped: SimFrame['short'] = null;
  private stable: string | null = null;

  constructor(p: Project) {
    this.net = buildNetlist(p);
    for (const x of this.net.syms) {
      const k = this.key(x), sim = x.def.sim;
      if (!sim) continue;
      if (sim.coil) {
        this.coilTags.add(k); this.coilType.set(k, sim.coil.type);
        this.delays.set(k, (x.s.params?.delay ?? x.def.defaults?.delay ?? 0) * 1000);
        if (!this.coils.has(k)) this.coils.set(k, { live: false, tOn: -1e9, tOff: -1e9, latched: false });
      }
      if (!this.user.has(k)) this.rest(x);
      [...(sim.sec ? [sim.sec] : []), ...(sim.rails ?? [])].forEach((s, i) => this.feeds.push({ x, s, k: `${x.s.id}:${i}` }));
      if (sim.gpio || sim.feed || sim.role === 'led') this.low = true;
      const r = sim.ohm && ohms(x.s.value);
      if (r) this.ratio.set(x.s.id, r / (sim.contacts ? this.span(sim.contacts) : sim.loads![0].z));
      if (sim.drive && !this.drives.has(k)) this.drives.set(k, { ctl: x, on: false, dir: 0, t: -1e9, ramp: (x.s.params?.delay ?? x.def.defaults?.delay ?? 0) * 1000 });
    }
    for (const { x, s } of this.feeds) if (s.usb && (x.s.params?.usb ?? !this.powered(x, s))) this.usb.add(x.s.id);
    for (const x of this.net.syms) {
      const d = x.def.sim?.by === 'drive' && this.drives.get(this.key(x));
      if (d) d.power ??= x;
      if (!x.def.sim?.lock) continue;
      const [a, b] = lockEnds(this.net.syms, x).map((d) => d && this.key(d));
      if (a && b && a !== b && this.coilTags.has(a) && this.coilTags.has(b)) this.locks.push([a, b]);
    }
    if (this.net.syms.some((x) => x.def.sim?.fluid)) this.plumb();
    this.step(0);
  }
  /** Relie les circuits de fluide au schéma électrique : bobines, moteurs et doigt. */
  private plumb() {
    const by = new Map<string, NetSym[]>();
    for (const x of this.net.syms) if (x.def.sim && !x.def.sim.fluid && x.s.tag) by.set(this.key(x), [...(by.get(this.key(x)) ?? []), x]);
    const of = (tag: string, ok: (sim: Sim) => unknown) => (tag ? (by.get(tag) ?? []).filter((x) => ok(x.def.sim!)) : []);
    this.elec = this.run(0);
    this.fluid = new FluidSim(this.net, {
      touch: (x) => this.user.get(this.key(x)) ?? 0,
      coil: (tag) => { const l = of(tag, (sim) => sim.role === 'load' || sim.coil); return l.length ? l.some((x) => this.elec.lit.has(x.s.id) || !!(x.def.sim!.coil && this.coils.get(tag)?.live)) : undefined; },
      motor: (tag) => { const l = of(tag, (sim) => sim.role?.startsWith('motor')); return l.length ? l.map((x) => this.elec.motors.get(x.s.id)?.dir ?? 0).find(Boolean) ?? 0 : undefined; },
    });
  }

  key(x: Pick<NetSym, 's'>) { return normTag(x.s.tag) || `#${x.s.id}`; }
  /** Position d'un organe au lancement : protections fermées, réglages à mi-course. */
  private rest(x: NetSym) {
    const sim = x.def.sim!, { by } = sim;
    const v = by === 'breaker' || by === 'drive' ? 1 : by === 'level' ? sim.start ?? stepsOf(sim) >> 1 : 0;
    if (v) this.user.set(this.key(x), v);
  }
  /** Résistance totale d'un potentiomètre. */
  private span(c: SimContact[]) { return Math.max(...c.map((d) => d.z ?? 0)); }
  private wired(x: NetSym, t: number) { return (this.net.links.get(`${x.s.id}:${t}`) ?? 0) > 0; }
  /** Une carte raccordée à une alimentation n'est pas supposée branchée en USB. */
  private powered(x: NetSym, s: Source) {
    if (s.prim[0] >= 0 && this.wired(x, s.prim[0])) return true;
    const root = (o: NetSym, t: number) => this.net.uf.find(o.nodes[t]), n = root(x, s.p);
    return this.feeds.some((f) => f.x !== x && root(f.x, f.s.p) === n) || this.net.syms.some((o) => o.def.sim?.src?.some((q) => q.v > 0 && root(o, q.t) === n));
  }

  /** Appui sur un symbole. `ch` : voie touchée pour les appareils à sorties multiples. */
  press(id: string, ch = 0) {
    const x = this.net.syms.find((n) => n.s.id === id);
    const by = x?.def.sim?.by;
    if (!x || !by || this.led(x)) return;
    const k = this.key(x), v = this.user.get(k) ?? 0;
    if (by === 'gpio') { this.turnPin(x, ch); return; }
    if (by === 'push') this.user.set(k, 1);
    else if (by === 'level') this.user.set(k, (v + 1) % stepsOf(x.def.sim!));
    else if (by === 'pos3') this.user.set(k, (v + 1) % 3);
    else if (by === 'multi') this.user.set(k, v ^ (1 << ch));
    else this.user.set(k, v ? 0 : 1);
    this.step(this.now);
  }
  release(id: string) {
    const x = this.net.syms.find((n) => n.s.id === id);
    if (x?.def.sim?.by === 'push') { this.user.set(this.key(x), 0); this.step(this.now); }
  }
  /** Appareils qui réagissent à des impulsions envoyées par la broche `t` : moteur pas à pas, servomoteur… */
  private beaten(x: NetSym, t: number) {
    const uf = this.net.uf, out = this.beats(uf, uf.find(x.nodes[t]));
    return this.net.syms.filter((o) => {
      const sim = o.def.sim, has = (i: number) => out.has(uf.find(o.nodes[i]));
      return !!sim && ((sim.role === 'stepper' && o.nodes.some((_, i) => has(i))) || !!sim.pulse?.some(has));
    });
  }
  /** Une broche passe d'entrée à sortie à 1 (ou à impulsions, si l'appareil raccordé en attend), puis à 0. */
  private turnPin(x: NetSym, t: number) {
    const g = x.def.sim!.gpio!;
    if (!g.pins.includes(t) || g.ain?.includes(t) || !this.wired(x, t)) return;
    const k = (i: number) => `${x.s.id}:${i}`, v = this.pins.get(k(t)) ?? 0, on = this.beaten(x, t);
    // Les broches qui alimentent les bobines d'un même moteur pas à pas sont commandées ensemble.
    const mot = on.every((o) => o.def.sim!.role === 'stepper') ? on[0] : undefined;
    const all = mot ? g.pins.filter((i) => this.wired(x, i) && this.beaten(x, i).some((o) => o.s.id === mot.s.id)) : [t];
    for (const i of all) this.pins.set(k(i), v === 0 ? (on.length ? 3 : 1) : v === 2 ? 0 : 2);
    this.stable = null;
    this.step(this.now);
  }
  /** Le symbole réagit-il au toucher ? */
  usable(id: string) {
    const x = this.net.syms.find((n) => n.s.id === id), by = x?.def.sim?.by;
    return !!x && !!by && !this.led(x);
  }
  /** Organe commandé par une bobine ou par un bornier : le toucher ne l'actionne pas. */
  private led(x: NetSym) {
    const by = x.def.sim?.by, k = this.key(x);
    if (this.fluid && (x.def.sim?.fluid ? this.fluid.led(x.s.id) : this.fluid.sense.has(k))) return true;
    return (by === 'slave' && this.coilTags.has(k)) || ((by === 'slave' || by === 'drive') && this.drives.has(k));
  }
  reset() {
    this.tripped = null; this.stable = null;
    this.user.clear(); this.pins.clear(); this.gate.clear();
    for (const x of this.net.syms) if (x.def.sim) this.rest(x);
    this.coils.forEach((c) => { c.live = false; c.latched = false; c.tOn = c.tOff = -1e9; });
    this.drives.forEach((d) => { d.on = false; d.dir = 0; });
    this.secOn.clear();
    this.elec = this.run(this.now);
    this.fluid?.reset();
    this.step(this.now);
  }

  private delayOf(k: string) { return this.delays.get(k) || 5000; }
  private ramped(d: DriveState) { return d.dir > 0 && this.now - d.t >= d.ramp; }
  /** Bobine alimentée, mais l'autre contacteur de la paire est déjà fermé. */
  private blocked(k: string) {
    const me = this.coils.get(k)!;
    return this.locks.some(([a, b]) => {
      const o = a === k ? b : b === k ? a : undefined, c = o && this.coils.get(o);
      return !!c && c.live && (c.tOn < me.tOn || (c.tOn === me.tOn && a === o));
    });
  }

  /** État d'un organe : 0 au repos, 1 (ou position / masque) sinon. */
  private state(x: NetSym, c?: SimContact): number {
    const k = this.key(x), coil = this.coils.get(k), drive = this.drives.get(k), felt = x.def.sim?.fluid ? undefined : this.fluid?.sense.get(k);
    if (felt !== undefined) return felt;
    if (x.def.sim?.by === 'drive' && drive) return drive.dir;
    if (c?.rel && drive) return (c.rel === 1 ? drive.on : this.ramped(drive)) ? 1 : 0;
    if (x.def.sim?.by === 'slave' && coil) {
      const t = this.now;
      if (coil.live && this.locks.length && this.blocked(k)) return 0;
      if (c?.delay === 'on') return coil.live && t - coil.tOn >= this.delayOf(k) ? 1 : 0;
      if (c?.delay === 'off') return coil.live || t - coil.tOff < this.delayOf(k) ? 1 : 0;
      switch (this.coilType.get(k)) {
        case 'latch': return coil.latched ? 1 : 0;
        case 'min': return coil.live || t - coil.tOff < this.delayOf(k) ? 1 : 0;
        case 'blink': return coil.live && Math.floor((t - coil.tOn) / 500) % 2 === 0 ? 1 : 0;
        default: return coil.live ? 1 : 0;
      }
    }
    return this.user.get(k) ?? 0;
  }
  private gated(x: NetSym, when: number[]) { return when.every((w) => (this.gate.get(`${x.s.id}:${Math.abs(w) - 1}`) ?? false) === w > 0); }
  private closed(x: NetSym, c: SimContact): boolean {
    if (c.ch === -1) return true;
    if (c.when) {
      const on = this.gated(x, c.when);
      if (c.pos === undefined) return c.nc ? !on : on;
      if (!on) return false;
    }
    const v = this.state(x, c);
    const act = c.pos !== undefined ? v === c.pos : c.ch !== undefined ? ((v >> c.ch) & 1) === 1 : v > 0;
    return c.nc ? !act : act;
  }
  /** Empreinte de tout ce qui peut changer avec le temps : contacts et fins de rampe. */
  private sign() {
    return this.net.syms.map((x) => (x.def.sim?.contacts ?? []).map((c) => (this.closed(x, c) ? 1 : 0)).join('')).join('') + [...this.drives.values()].map((d) => (this.ramped(d) ? 1 : 0)).join('');
  }

  /** Avance la simulation jusqu'à l'instant `t` (ms). */
  step(t: number): SimFrame {
    const fl = this.fluid, from = this.now;
    if (!fl) return (this.frame = this.elec = this.run(t));
    // Les vérins avancent par petits pas : leurs capteurs doivent être vus à temps par le schéma électrique.
    const n = Math.min(400, Math.ceil((t - from) / 50));
    let e = n > 0 ? this.elec : this.run(t);
    for (let i = 1; i <= n; i++) { this.elec = e = this.run(from + ((t - from) * i) / n); fl.step((t - from) / n / 1000); }
    if (e === this.last && fl.frame === this.flow) return this.frame;
    this.elec = this.last = e; this.flow = fl.frame;
    const q = fl.frame, both = <V>(a: Map<string, V>, b: Map<string, V>) => new Map([...a, ...b]);
    this.frame = { ...e, wires: both(e.wires, q.wires), motors: both(e.motors, q.motors), readings: both(e.readings, q.readings), timers: both(e.timers, q.timers), moves: q.moves, warnings: [...e.warnings, ...q.warnings] };
    return this.frame;
  }
  private last?: SimFrame;

  /** Régime électrique à l'instant `t`. */
  private run(t: number): SimFrame {
    this.now = t;
    if (this.tripped) return { ...EMPTY_FRAME, on: this.states(), short: this.tripped };
    if (this.stable !== null && this.stable === this.sign()) {
      // Aucun contact n'a changé : le régime électrique est identique, seuls les décomptes avancent.
      const timers = this.countdown();
      return timers.size || this.elec.timers.size ? { ...this.elec, timers } : this.elec;
    }
    this.stable = null;
    let sig = '';
    for (let it = 0; ; it++) {
      const uf = this.net.uf.clone();
      for (const x of this.net.syms) for (const c of x.def.sim?.contacts ?? []) if (!c.z && this.closed(x, c)) uf.union(x.nodes[c.a], x.nodes[c.b]);
      const short = this.findShort(uf);
      if (short) {
        this.tripped = short;
        this.coils.forEach((c) => { if (c.live) { c.live = false; c.tOff = t; } });
        this.drives.forEach((d) => { d.on = false; d.dir = 0; });
        return { ...EMPTY_FRAME, on: this.states(), short };
      }
      const volts = this.solve(uf);
      const changed = this.update(uf, volts);
      const next = [...this.coils.values()].map((c) => (c.live ? 1 : 0)).join('') + [...this.secOn.values(), ...this.gate.values()].map(Number).join('') + [...this.diode.values()].map(Number).join('') + [...this.drives.values()].map((d) => `${Number(d.on)}${d.dir}`).join('');
      if (!changed && next === sig) {
        const frame = this.render(uf, volts, false);
        this.stable = this.sign();
        return frame;
      }
      sig = next;
      if (it === 39) return this.render(uf, volts, true);
    }
  }

  private findShort(uf: UnionFind): SimFrame['short'] {
    const pot = new Map<number, { v: Cx; name: string }>();
    const wiresOf = (r: number) => new Set([...this.net.wires].filter(([, n]) => uf.find(n) === r).map(([id]) => id));
    for (const x of this.net.syms) {
      for (const s of x.def.sim?.src ?? []) {
        const r = uf.find(x.nodes[s.t]), v = polar(s.v, s.ph), name = x.def.family === 'potential' ? x.s.tag : x.terms[s.t].n;
        const o = pot.get(r);
        if (o && mag(sub(o.v, v)) > 1) return { msg: `Court-circuit entre ${o.name} et ${name}`, wires: wiresOf(r) };
        if (!o) pot.set(r, { v, name });
      }
    }
    for (const f of this.feeds) {
      const { x, s } = f;
      if (s.p < 0 || !this.active(f) || uf.find(x.nodes[s.p]) !== uf.find(x.nodes[s.m])) continue;
      const who = x.s.tag || x.def.name, n = (t: number) => x.terms[t].n;
      return { msg: x.def.sim!.sec === s ? `Court-circuit au secondaire de ${who}` : `Court-circuit entre ${n(s.p)} et ${n(s.m)} de ${who}`, wires: wiresOf(uf.find(x.nodes[s.p])) };
    }
    return null;
  }
  /** La source débite-t-elle ? Une carte est alimentée par son port USB, sauf si une autre alimentation est raccordée. */
  private active({ x, s, k }: Engine['feeds'][number]) {
    if (x.def.sim!.drive) return this.drives.get(this.key(x))!.on;
    if (s.when && !this.gated(x, s.when)) return false;
    if (s.usb && this.usb.has(x.s.id)) return true;
    return s.prim[0] < 0 ? !s.usb : this.secOn.get(k) ?? false;
  }
  private out(x: NetSym, s: Source) { return x.def.sim!.sec === s ? x.s.params?.usec ?? s.v : s.v; }

  /** Analyse nodale : potentiels complexes de tous les nœuds portant un récepteur. */
  private solve(uf: UnionFind): Volts {
    const fixed = new Map<number, Cx>();
    const idx = new Map<number, number>();
    const branches: { a: number; b: number; g: number }[] = [];
    const injections: { a: number; b: number; g: number; v: Cx; drop?: boolean }[] = [];
    let extra = -1;
    const internal = new Map<string, number>();
    for (const x of this.net.syms) {
      const sim = x.def.sim;
      if (!sim) continue;
      for (const s of sim.src ?? []) fixed.set(uf.find(x.nodes[s.t]), polar(s.v, s.ph));
      const node = (t: number) => {
        if (t >= 0) return uf.find(x.nodes[t]);
        const k = `${x.s.id}:${t}`;
        if (!internal.has(k)) internal.set(k, extra--);
        return internal.get(k)!;
      };
      const k = this.ratio.get(x.s.id) ?? 1;
      (sim.loads ?? []).forEach((l, i) => {
        if (l.trig && l.trig !== this.trig(x)) return;
        const on = this.diode.get(`${x.s.id}:${i}`), g = l.diode ? (on ? 1 / Math.max(l.z, 0.1) : 1e-7) : 1 / (l.z * k);
        if (l.vf && on) injections.push({ a: node(l.a), b: node(l.b), g, v: [l.vf, 0], drop: true });
        else branches.push({ a: node(l.a), b: node(l.b), g });
      });
      for (const c of sim.contacts ?? []) if (c.z && this.closed(x, c)) branches.push({ a: node(c.a), b: node(c.b), g: 1 / (c.z * k) });
      for (const t of sim.gpio?.pins ?? []) if (this.wired(x, t)) {
        const v = this.pins.get(`${x.s.id}:${t}`) ?? 0;
        branches.push({ a: node(t), b: node(v === 2 ? sim.gpio!.lo : sim.gpio!.hi), g: 1 / (v ? R_PIN : R_PULL) });
      }
      for (const f of this.feeds) if (f.x === x && this.active(f)) injections.push({ a: node(f.s.p), b: node(f.s.m), g: 1e3, v: [this.out(x, f.s), 0] });
    }
    const at = (n: number) => { if (fixed.has(n)) return -1; let i = idx.get(n); if (i === undefined) { i = idx.size; idx.set(n, i); } return i; };
    for (const b of [...branches, ...injections]) { at(b.a); at(b.b); }
    const N = idx.size;
    const G = Array.from({ length: N }, () => new Float64Array(N + 2));
    for (let i = 0; i < N; i++) G[i][i] = G_LEAK;
    // Le commun d'un secondaire isolé sert de référence : on le ramène faiblement à la terre.
    for (const s of injections) { const i = at(s.b); if (i >= 0 && !s.drop) G[i][i] += 1e-6; }
    const add = (a: number, b: number, g: number) => {
      const i = at(a), j = at(b);
      if (i >= 0) { G[i][i] += g; if (j >= 0) G[i][j] -= g; else { const v = fixed.get(b)!; G[i][N] += g * v[0]; G[i][N + 1] += g * v[1]; } }
      if (j >= 0) { G[j][j] += g; if (i >= 0) G[j][i] -= g; else { const v = fixed.get(a)!; G[j][N] += g * v[0]; G[j][N + 1] += g * v[1]; } }
    };
    for (const b of branches) if (b.a !== b.b) add(b.a, b.b, b.g);
    for (const s of injections) {
      add(s.a, s.b, s.g);
      const i = at(s.a), j = at(s.b);
      if (i >= 0) { G[i][N] += s.g * s.v[0]; G[i][N + 1] += s.g * s.v[1]; }
      if (j >= 0) { G[j][N] -= s.g * s.v[0]; G[j][N + 1] -= s.g * s.v[1]; }
    }
    for (let c = 0; c < N; c++) {
      let m = c;
      for (let r = c + 1; r < N; r++) if (Math.abs(G[r][c]) > Math.abs(G[m][c])) m = r;
      [G[c], G[m]] = [G[m], G[c]];
      const d = G[c][c];
      if (Math.abs(d) < 1e-30) continue;
      for (let r = c + 1; r < N; r++) {
        const f = G[r][c] / d;
        if (!f) continue;
        for (let k = c; k < N + 2; k++) G[r][k] -= f * G[c][k];
      }
    }
    const sol: Cx[] = Array.from({ length: N }, () => [0, 0]);
    for (let i = N - 1; i >= 0; i--) {
      let re = G[i][N], im = G[i][N + 1];
      for (let k = i + 1; k < N; k++) { re -= G[i][k] * sol[k][0]; im -= G[i][k] * sol[k][1]; }
      const d = G[i][i];
      sol[i] = Math.abs(d) < 1e-30 ? [0, 0] : [re / d, im / d];
    }
    const of = (n: number): Cx => fixed.get(n) ?? (idx.has(n) ? sol[idx.get(n)!] : [0, 0]);
    this.internal = internal;
    return { of, current: (a, b, z) => mag(sub(of(a), of(b))) / z };
  }
  private internal = new Map<string, number>();
  private volt(uf: UnionFind, v: Volts, x: NetSym, t: number): Cx {
    return v.of(t >= 0 ? uf.find(x.nodes[t]) : this.internal.get(`${x.s.id}:${t}`)!);
  }
  private across(uf: UnionFind, v: Volts, x: NetSym, a: number, b: number): Cx { return sub(this.volt(uf, v, x, a), this.volt(uf, v, x, b)); }

  /** Tension suffisante pour actionner une bobine ou un récepteur. */
  private pulled(x: NetSym, u: number) {
    const un = x.s.params?.un ?? x.def.defaults?.un;
    return u >= (un ? 0.7 * un : x.def.sim!.min ?? 15);
  }
  private trig(x: NetSym) { return x.s.params?.trig ?? x.def.defaults?.trig ?? 'L'; }
  private gateOf(x: NetSym, g: Gate): [number, number] { return g.low && this.trig(x) === 'L' ? g.low : [g.a, g.b]; }
  /** Nœuds parcourus par des impulsions, depuis les broches des cartes jusqu'aux sorties qu'elles commandent. */
  private beats(uf: UnionFind, from?: number) {
    const out = new Set<number>(from === undefined ? [] : [from]), at = (x: NetSym, t: number) => uf.find(x.nodes[t]);
    if (from === undefined) for (const x of this.net.syms) for (const t of x.def.sim?.gpio?.pins ?? []) if (this.pins.get(`${x.s.id}:${t}`) === 3) out.add(at(x, t));
    for (let n = -1; n !== out.size;) {
      n = out.size;
      for (const x of this.net.syms) {
        const sim = x.def.sim;
        if (sim?.beats) { for (const b of sim.beats) if (out.has(at(x, b.from))) b.to.forEach((t) => out.add(at(x, t))); continue; }
        for (const c of sim?.contacts ?? []) if (c.z && c.when?.some((w) => out.has(at(x, sim!.gates![Math.abs(w) - 1].a)))) out.add(at(x, c.a));
      }
    }
    return out;
  }

  private update(uf: UnionFind, v: Volts): boolean {
    let changed = false;
    this.pulses = this.beats(uf);
    const live = new Map<string, boolean>();
    for (const x of this.net.syms) {
      const sim = x.def.sim;
      if (!sim) continue;
      if (sim.coil) {
        const u = mag(this.across(uf, v, x, sim.coil.a, sim.coil.b));
        const k = this.key(x);
        live.set(k, (live.get(k) ?? false) || this.pulled(x, u));
      }
      (sim.loads ?? []).forEach((l, i) => {
        if (!l.diode) return;
        const k = `${x.s.id}:${i}`, on = this.across(uf, v, x, l.a, l.b)[0] > (l.vf ?? 0) + 1e-6;
        if ((this.diode.get(k) ?? false) !== on) { this.diode.set(k, on); changed = true; }
      });
      const fed = !sim.feed || this.across(uf, v, x, sim.feed.p, sim.feed.m)[0] >= sim.feed.min * 0.9;
      sim.gates?.forEach((g, i) => {
        const [a, b] = this.gateOf(x, g), k = `${x.s.id}:${i}`;
        const on = fed && this.across(uf, v, x, a, b)[0] >= g.on && (!sim.pulse?.includes(g.a) || this.pulses.has(uf.find(x.nodes[g.a])));
        if ((this.gate.get(k) ?? false) !== on) { this.gate.set(k, on); changed = true; }
      });
    }
    for (const { x, s, k } of this.feeds) {
      if (s.prim[0] < 0) continue;
      const u = this.across(uf, v, x, s.prim[0], s.prim[1]), min = s.drop === undefined ? s.min : Math.max(s.min ?? 0, this.out(x, s) + s.drop);
      const on = min ? u[0] >= min : mag(u) >= 15;
      if ((this.secOn.get(k) ?? false) !== on) { this.secOn.set(k, on); changed = true; }
    }
    for (const d of this.drives.values()) {
      // Sans partie puissance au schéma, le bornier est supposé alimenté.
      const on = !d.power || mag(this.across(uf, v, d.power, 0, 1)) >= 100, { fwd, rev } = d.ctl.def.sim!.drive!;
      const asked = (e?: [number, number]) => on && !!e && mag(this.across(uf, v, d.ctl, e[0], e[1])) >= 11;
      const f = asked(fwd), r = asked(rev), dir = (d.dir === 1 && f) || (d.dir === 2 && r) ? d.dir : f ? 1 : r ? 2 : 0;
      if (on === d.on && dir === d.dir) continue;
      changed = true;
      if (dir && !d.dir) d.t = this.now;
      d.on = on; d.dir = dir;
    }
    for (const [k, on] of live) {
      const c = this.coils.get(k)!;
      if (c.live === on) continue;
      changed = true;
      c.live = on;
      if (on) { c.tOn = this.now; if (this.coilType.get(k) === 'latch') c.latched = !c.latched; } else c.tOff = this.now;
    }
    return changed;
  }

  private states() {
    const on = new Map<string, number>();
    for (const x of this.net.syms) {
      const all = x.def.sim?.contacts ?? [];
      // Module à voies commandées : un bit par voie fermée.
      const v = x.def.sim?.gates ? all.reduce((m, c) => (c.ch !== undefined && c.ch >= 0 && !c.nc && this.closed(x, c) ? m | (1 << c.ch) : m), 0) : this.state(x, all[0]);
      if (v) on.set(x.s.id, v);
    }
    return on;
  }

  private render(uf: UnionFind, v: Volts, chatter: boolean): SimFrame {
    const lit = new Map<string, number>(), leds = new Map<string, number>(), motors = new Map<string, Motor>(), readings = new Map<string, string>(), wires: SimFrame['wires'] = new Map();
    const warnings: string[] = chatter ? ['Oscillation : un relais coupe sa propre alimentation.'] : [];
    const refs = new Set<number>(), pins: SimFrame['pins'] = new Map();
    for (const f of this.feeds) if (f.s.m >= 0 && this.active(f)) refs.add(uf.find(f.x.nodes[f.s.m]));
    for (const x of this.net.syms) {
      const sim = x.def.sim;
      if (!sim) continue;
      for (const s of sim.src ?? []) if (!s.v) refs.add(uf.find(x.nodes[s.t]));
      const name = x.s.tag || x.def.name;
      const u = (l: { a: number; b: number }) => this.across(uf, v, x, l.a, l.b);
      const on = (i: number) => this.gate.get(`${x.s.id}:${i}`) ?? false;
      if (sim.gpio) pins.set(x.s.id, this.readPins(x, uf, v, warnings));
      if (sim.feed && this.wired(x, sim.feed.p) && this.wired(x, sim.feed.m)) {
        const { p, m, min, max } = sim.feed, d = u({ a: p, b: m })[0];
        if (d >= min * 0.9) lit.set(x.s.id, 1);
        if (d > max) warnings.push(`${name} est alimenté en ${volts(d)} : ${volts(max)} au maximum.`);
        else if (d < -0.5) warnings.push(`${name} : alimentation inversée.`);
        else if (d > 0.5 && d < min * 0.9) warnings.push(`${name} ne reçoit que ${volts(d)} : il lui faut ${volts(min)}.`);
      }
      for (const l of sim.limits ?? []) { const d = u({ a: l.t, b: l.m })[0]; if (d > l.max) warnings.push(`${name} : ${volts(d)} sur la borne ${x.terms[l.t].n}, ${volts(l.max)} au maximum.`); }
      if (sim.by === 'level') { const n = this.user.get(this.key(x)) ?? 0; readings.set(x.s.id, Array.isArray(sim.steps) ? sim.steps[n] : `${Math.round((100 * n) / (stepsOf(sim) - 1))} %`); }
      switch (sim.role) {
        case 'coil': { const k = this.key(x); if (this.coils.get(k)?.live) lit.set(x.s.id, 1); break; }
        case 'lamp': {
          const m = Math.max(...sim.loads!.map((l) => mag(u(l))));
          const nominal = m > 60 ? 230 : 24;
          const b = Math.min(1, (m / nominal) ** 2);
          if (b > 0.04) lit.set(x.s.id, Math.max(0.25, b));
          break;
        }
        case 'load': case 'sound': case 'outlet': case 'input': {
          const m = Math.max(...sim.loads!.map((l) => mag(u(l))));
          if (m >= (sim.min ?? 15)) lit.set(x.s.id, 1);
          break;
        }
        case 'led': {
          let bits = 0, most = 0;
          sim.loads!.forEach((l, i) => {
            const c = (u(l)[0] - (l.vf ?? 0)) / l.z;
            if (c >= I_LED) bits |= 1 << i;
            most = Math.max(most, c);
          });
          if (bits) { lit.set(x.s.id, Math.min(1, 0.35 + most / 0.02)); leds.set(x.s.id, bits); }
          if (most > I_MAX) warnings.push(`${name} : ${milli(most)}, c'est trop pour une LED. Ajoutez une résistance en série.`);
          break;
        }
        case 'servo': if (on(0)) readings.set(x.s.id, 'Angle réglé'); break;
        case 'stepper': {
          const c = sim.loads!.map((l) => u(l)[0]), live = c.filter((d) => Math.abs(d) >= 1).length;
          if (live < 2) break;
          const beat = sim.loads!.every((l) => [l.a, l.b].some((t) => this.pulses.has(uf.find(x.nodes[t]))));
          const dir = !beat ? 0 : c.length === 2 && c[0] * c[1] < 0 ? -1 : 1;
          motors.set(x.s.id, { dir, info: dir > 0 ? 'Sens 1' : dir ? 'Sens 2' : 'Maintien' });
          break;
        }
        case 'bldc': {
          const [p, q, r] = sim.loads!.map((l) => u(l)[0]), s = (p - q) * (q - r) * (r - p);
          if (Math.max(Math.abs(p), Math.abs(q), Math.abs(r)) >= 1.5 && Math.abs(s) > 1) motors.set(x.s.id, { dir: s > 0 ? 1 : -1, info: s > 0 ? 'Sens 1' : 'Sens 2' });
          break;
        }
        case 'motor1': if (mag(u(sim.loads![0])) >= 100) motors.set(x.s.id, { dir: 1, info: 'En marche' }); break;
        case 'motordc': { const d = u(sim.loads![0])[0]; if (Math.abs(d) >= (sim.min ?? 2.5)) motors.set(x.s.id, { dir: d > 0 ? 1 : -1, info: d > 0 ? 'Sens 1' : 'Sens 2' }); break; }
        case 'motor3': case 'motor6': {
          const m = this.motor(sim.loads!.map(u), sim.role === 'motor6');
          if (m) { motors.set(x.s.id, m); if (m.fault) warnings.push(`${name} : ${m.info.toLowerCase()}.`); }
          break;
        }
        case 'motor2v': {
          const pv = this.motor(sim.loads!.slice(0, 3).map(u), false), gv = this.motor(sim.loads!.slice(3).map(u), false);
          if (gv) motors.set(x.s.id, { ...gv, info: gv.fault ? gv.info : 'Grande vitesse' }); else if (pv) motors.set(x.s.id, { ...pv, info: pv.fault ? pv.info : 'Petite vitesse' });
          break;
        }
        case 'volt': { const m = mag(u(sim.loads![0])); readings.set(x.s.id, `${m < 10 ? m.toFixed(1) : Math.round(m)} V`); break; }
        case 'amp': { const m = mag(u(sim.loads![0])) / sim.loads![0].z; readings.set(x.s.id, `${m < 10 ? m.toFixed(2) : m.toFixed(1)} A`); break; }
      }
    }
    for (const [a, b] of this.locks) if (this.coils.get(a)!.live && this.coils.get(b)!.live) {
      const [open, held] = this.blocked(a) ? [a, b] : [b, a];
      warnings.push(`${open} reste ouvert : verrouillage mécanique avec ${held}.`);
    }
    for (const d of this.drives.values()) {
      // Pendant la rampe, le décompte est affiché à la place de l'état.
      if (!d.on || (d.dir && !this.ramped(d))) continue;
      const text = !d.dir ? 'Prêt' : d.dir === 2 ? 'Arrière' : d.ctl.def.sim!.drive!.rev ? 'Avant' : 'En régime';
      for (const x of [d.ctl, d.power]) if (x) readings.set(x.s.id, text);
    }
    for (const [id, n] of this.net.wires) {
      const r = uf.find(n), m = mag(v.of(r));
      wires.set(id, refs.has(r) ? 'ref' : m >= (this.low ? 1.5 : 5) ? 'live' : 'off');
    }
    const state = this.states();
    leds.forEach((bits, id) => state.set(id, bits));
    return { on: state, lit, motors, readings, wires, short: null, warnings: [...new Set(warnings)], timers: this.countdown(), pins, moves: new Map() };
  }

  /** Niveau de chaque broche raccordée, et alertes : tension ou courant hors limites. */
  private readPins(x: NetSym, uf: UnionFind, v: Volts, warnings: string[]): Pin[] {
    const { pins, ain, hi, lo, max } = x.def.sim!.gpio!, name = x.s.tag || x.def.name;
    const at = (t: number) => sub(this.volt(uf, v, x, t), this.volt(uf, v, x, lo))[0], vcc = at(hi), out: Pin[] = [];
    for (const i of [...pins, ...(ain ?? [])]) {
      if (!this.wired(x, i)) continue;
      const set = this.pins.get(`${x.s.id}:${i}`) ?? 0, d = at(i), n = x.terms[i].n;
      if (d > max || d < -0.5) warnings.push(`${name} : ${volts(d)} sur la broche ${n}, ${d < 0 ? 'jamais de tension négative' : `${volts(max)} au maximum`}.`);
      else if (vcc > 1 && set) {
        const c = Math.abs(d - (set === 2 ? 0 : vcc)) / R_PIN;
        if (c > I_PIN) warnings.push(`${name} : ${milli(c)} sur la broche ${n}, ${milli(I_PIN)} au maximum. Passez par un transistor ou un relais.`);
      }
      const hot = d >= vcc * 0.6;
      out.push({ i, out: set > 0, hi: vcc > 1 && hot, s: vcc <= 1 ? '–' : set ? ['', '1', '0', '~'][set] : d >= vcc * 0.9 ? '1' : d <= vcc * 0.1 ? '0' : volts(d) });
    }
    return out;
  }

  private countdown() {
    const t = new Map<string, number>();
    if (this.delays.size) for (const x of this.net.syms) if (x.def.sim?.coil) this.timer(this.key(x), t, x.s.id);
    for (const d of this.drives.values()) {
      const left = d.dir ? d.ramp - (this.now - d.t) : 0;
      if (left > 0) for (const x of [d.ctl, d.power]) if (x) t.set(x.s.id, left / 1000);
    }
    return t;
  }
  private timer(k: string, timers: Map<string, number>, id: string) {
    const c = this.coils.get(k)!, d = this.delays.get(k);
    if (!d) return;
    const hasOff = this.coilType.get(k) === 'min' || this.net.syms.some((x) => this.key(x) === k && x.def.sim?.contacts?.some((y) => y.delay === 'off'));
    const left = c.live && !hasOff ? d - (this.now - c.tOn) : !c.live && hasOff ? d - (this.now - c.tOff) : 0;
    if (left > 0 && left <= d) timers.set(id, left / 1000);
  }

  private motor(w: Cx[], six: boolean): Motor | null {
    const m = w.map(mag), max = Math.max(...m);
    if (max < 60) return null;
    if (Math.min(...m) < 0.75 * max) return { dir: 0, info: 'Phase manquante', fault: true };
    // Signe de l'angle entre les enroulements 1 et 2 : ordre direct ou inverse des phases.
    const s = w[0][0] * w[1][1] - w[0][1] * w[1][0];
    if (Math.abs(s) < 0.3 * max * max) return { dir: 0, info: 'Phases identiques', fault: true };
    const dir = s < 0 ? 1 : -1;
    const sens = dir > 0 ? 'Sens 1' : 'Sens 2';
    return { dir, info: six ? `${sens} · ${max > 300 ? 'triangle' : 'étoile'}` : sens };
  }
}
