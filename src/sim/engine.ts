import type { Gate, Project, Range, Sim, SimContact, Source } from '../model/types';
import { lockEnds } from '../model/devices';
import { buildNetlist, normTag, type Netlist, type NetSym, type UnionFind } from '../model/netlist';
import { isS7, wiring } from '../plc/io';
import type { Screen } from '../ino/board';
import { FluidSim, type FluidFrame } from './fluid';
import { fromWord, FULL, ProgSim, toWord, type Drive, type Live } from './prog';
import { rails, Reach } from './reach';
import { advance, isOn, newGuard, type Guard } from './safety';

type Cx = [number, number];
const polar = (v: number, deg: number): Cx => [v * Math.cos((deg * Math.PI) / 180), v * Math.sin((deg * Math.PI) / 180)];
const mag = (c: Cx) => Math.hypot(c[0], c[1]);
const sub = (a: Cx, b: Cx): Cx => [a[0] - b[0], a[1] - b[1]];

export interface Motor { dir: -1 | 0 | 1; info: string; fault?: boolean }
/** Borne d'un automate ou broche d'une carte : niveau imposé (`out`) ou valeur lue. */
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
  /** entrées et sorties des automates, broches des cartes à microcontrôleur */
  pins: Map<string, Pin[]>;
  /** programmes, par identifiant */
  progs: Map<string, Live>;
  /** course des organes mobiles (vérins, tiroirs), de -1 à 1 */
  moves: Map<string, number>;
  /** images des écrans, afficheurs et rubans de LED commandés par un croquis */
  screens: Map<string, Screen>;
}
export const EMPTY_FRAME: SimFrame = { on: new Map(), lit: new Map(), motors: new Map(), readings: new Map(), wires: new Map(), short: null, warnings: [], timers: new Map(), pins: new Map(), progs: new Map(), moves: new Map(), screens: new Map() };

interface CoilState { live: boolean; tOn: number; tOff: number; latched: boolean }
/** Variateur ou démarreur piloté par son bornier : sous tension, ordre de marche reçu, début de rampe. */
interface DriveState { ctl: NetSym; power?: NetSym; on: boolean; dir: 0 | 1 | 2; t: number; ramp: number }
interface Volts { of: (n: number) => Cx; current: (a: number, b: number, z: number) => number }

const G_LEAK = 1e-9;
/** Résistance d'une sortie de microcontrôleur, courant qu'elle supporte, et rappel interne d'une entrée. */
const R_PIN = 40, I_PIN = 0.04, R_PULL = 1e6, R_UP = 4e4;
/** Résistance d'une entrée analogique : tension sur l'unité centrale, tension puis courant sur un module. Tension que peut fournir une sortie en courant. */
const R_AI = { cpu: 1e5, u: 1e7, i: 280 }, U_AQ = 12;
/** Courant à partir duquel une LED éclaire, et courant qui la détruit. */
const I_LED = 5e-4, I_MAX = 0.03;
/** Nombre de calculs du schéma qu'un croquis peut demander par cycle, et durée minimale d'un appui, en ms : un croquis ne regarde ses boutons que de temps en temps. */
const SOLVES = 10, HOLD = 60;
/** Temps après lequel un codeur gardé sous le doigt avance d'un autre cran, en ms. */
const REPEAT = 400;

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

/** Alimentation d'un appareil. À défaut de précision, une unité centrale accepte toute tension industrielle. */
const supplyOf = (sim: Sim): Sim['feed'] => sim.feed ?? (sim.gpio ? { p: sim.gpio.hi, m: sim.gpio.lo, min: sim.gpio.max * 0.83, max: Infinity } : sim.plc?.cpu ? { p: 0, m: 1, min: 15, max: Infinity, ac: true } : undefined);
/** Angle d'un servomoteur : demandé par sa bibliothèque, ou tiré de la durée des impulsions, de 544 à 2400 µs. */
const angle = (d?: Drive) => { if (!d || d.deg !== undefined) return d?.deg; const us = d.hz && d.hz > 30 && d.hz < 340 ? (d.v * 1e6) / d.hz : 0; return us > 400 && us < 2700 ? Math.max(0, Math.min(180, ((us - 544) * 180) / 1856)) : undefined; };
/** Commande d'une broche réglée au doigt : 0 entrée, 1 sortie à 1, 2 sortie à 0, 3 impulsions. */
const BY_HAND: Drive[] = [{ m: 'in', v: 0 }, { m: 'out', v: 1 }, { m: 'out', v: 0 }, { m: 'out', v: 0.5 }];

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
  private pulses = new Map<number, Drive>();
  /** Rapport entre la résistance saisie et celle du symbole. */
  private ratio = new Map<string, number>();
  /** Montage électronique : 3,3 V y comptent comme une présence de tension. */
  private low = false;
  /** Cartes alimentées par leur port USB. */
  private usb = new Set<string>();
  /** Automates et cartes sous tension, et niveau de leurs entrées. */
  private fed = new Map<string, boolean>();
  private levels = new Map<string, number>();
  /** Sorties analogiques réglées au doigt, sans programme. */
  private aq = new Map<string, number>();
  /** Modules de sécurité et récepteurs de barrières immatérielles. */
  private guards = new Map<string, Guard>();
  private prog?: ProgSim;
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
      if (sim.safe || sim.light?.is === 'rx') this.guards.set(x.s.id, newGuard());
      if (sim.gpio || (sim.feed && !sim.plc && !sim.safe && !sim.light) || sim.role === 'led' || sim.loop || sim.rails?.some((s) => s.lvl)) this.low = true;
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
    if (this.net.syms.some((x) => x.def.sim?.plc) || p.progs?.length) {
      const by = new Map(this.net.syms.map((x) => [x.s.id, x]));
      const reach = new Reach(this.net, {
        on: (x) => { const f = supplyOf(x.def.sim ?? {}); return !f || (this.level(x, f.p, f.m) >= f.min * 0.9); },
        at: (x) => this.user.get(this.key(x)) ?? 0, says: (x) => this.says(x), volts: (x, t) => this.level(x, t, supplyOf(x.def.sim ?? {})?.m),
      });
      this.prog = new ProgSim(p, {
        read: (id, t, num) => this.sense(by.get(id)!, t, num), parts: (id, t) => reach.parts(by.get(id)!, t), linked: (id, a, b) => reach.linked(by.get(id)!, a, b),
        beat: (id, t) => this.sol && this.pulses.get(this.sol.uf.find(by.get(id)!.nodes[t])),
      }, (id) => this.alive(by.get(id)!));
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

  /** Un appareil et ses contacts se reconnaissent à leur repère. Les voies d'un automate sont propres à chaque module. */
  key(x: Pick<NetSym, 's' | 'def'>) { return (!x.def.sim?.plc && normTag(x.s.tag)) || `#${x.s.id}`; }
  /** Position d'un organe au lancement : protections fermées, réglages à mi-course. */
  private rest(x: NetSym) {
    const sim = x.def.sim!, { by } = sim;
    const v = by === 'breaker' || by === 'drive' ? 1 : by === 'level' ? sim.start ?? stepsOf(sim) >> 1 : 0;
    if (v) this.user.set(this.key(x), v);
  }
  /** Réglage d'un appareil à crans, de 0 à 1. Un transmetteur suit le capteur de pression de même repère, s'il y en a un. */
  private share(x: NetSym) { return this.fluid?.gauge.get(this.key(x)) ?? (this.user.get(this.key(x)) ?? 0) / (stepsOf(x.def.sim!) - 1); }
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
    if (x?.def.sim?.plc || (x && by === 'gpio' && this.prog?.drives(id))) { this.turnPort(x, ch); return; }
    if (!x || !by || this.led(x)) return;
    const k = this.key(x), v = this.user.get(k) ?? 0;
    if (by === 'gpio') { this.turnPin(x, ch); return; }
    if (by === 'push') this.hold(x, [1]);
    else if (by === 'pad') { if (!x.def.sim!.pad!.flat()[ch - 1]) return; this.hold(x, x.def.sim!.play?.[ch] ?? [ch]); }
    else if (by === 'level') { this.user.set(k, (v + 1) % stepsOf(x.def.sim!)); this.stable = null; }
    else if (by === 'pos3') this.user.set(k, (v + 1) % 3);
    else if (by === 'multi') this.user.set(k, v ^ (1 << ch));
    else this.user.set(k, v ? 0 : 1);
    if (x.def.sim!.light) this.stable = null;
    this.step(this.now);
  }
  /** Boutons et touches sous le doigt : positions à parcourir, rang de la position en cours, instant de l'appui ; `up` : le doigt est levé. */
  private held = new Map<string, { x: NetSym; seq: number[]; i: number; t: number; up?: boolean }>();
  private hold(x: NetSym, seq: number[]) { this.held.set(x.s.id, { x, seq, i: 0, t: this.now }); this.user.set(this.key(x), seq[0]); this.stable = null; }
  release(id: string) {
    const h = this.held.get(id);
    if (!h) return;
    h.up = true;
    this.fingers(false);
    this.step(this.now);
  }
  /** Avance les touches tenues : un codeur passe d'une position à l'autre ; un bouton touché trop brièvement pour qu'un croquis le voie reste enfoncé un instant. */
  private fingers(on = true) {
    for (const [id, h] of this.held) {
      const { x, seq } = h, many = seq.length > 1, k = this.key(x);
      if (many ? on && h.i < seq.length : false) h.i++;
      // Un codeur que l'on garde sous le doigt continue de tourner.
      if (many && !h.up && this.now - h.t >= REPEAT) { h.i = 0; h.t = this.now - REPEAT / 2; }
      const done = many ? h.i >= seq.length : !!h.up && (!this.prog?.cards.length || this.now - h.t >= HOLD), v = done ? 0 : seq[many ? h.i : 0];
      if (this.user.get(k) !== v) { this.user.set(k, v); this.stable = null; }
      if (done && h.up) this.held.delete(id);
    }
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
  /**
   * Borne d'automate, ou broche d'une carte programmée : sans programme, le doigt commande les sorties ; une entrée qui n'est pas raccordée se règle toujours.
   */
  private turnPort(x: NetSym, t: number) {
    const { plc, gpio } = x.def.sim!, k = `${x.s.id}:${t}`, pr = this.prog!, dq = plc?.dq?.find(([q]) => q === t);
    /** Cran suivant d'une valeur analogique : 0, 25, 50, 75, 100 %. */
    const next = (n: number, full: number) => (n >= full ? 0 : Math.min(full, (Math.floor((4 * n) / full + 0.01) + 1) * (full / 4)));
    if (dq) { if (pr.out(x.s.id, t) !== undefined) return; const u = this.key(x); this.user.set(u, (this.user.get(u) ?? 0) ^ (1 << dq[1])); }
    else if (plc?.aq?.some((q) => q.t === t)) { if (pr.out(x.s.id, t) !== undefined) return; this.aq.set(k, next(this.aq.get(k) ?? 0, FULL)); }
    else if (this.wired(x, t) || !pr.uses(x.s.id, t) || pr.port(x.s.id, t)?.m === 'out') return;
    else {
      const num = gpio ? pr.reads(x.s.id, t) : !!plc?.ai?.some(([q]) => q === t), now = pr.force.get(k) ?? this.sense(x, t, num);
      pr.force.set(k, num ? Math.round(next(now, gpio ? this.adc(x) : FULL)) : now ? 0 : 1);
    }
    this.stable = null;
    this.step(this.now);
  }
  private hands = new Map<string, Map<string, string>>();
  /** Ce qu'il faut toucher pour changer une entrée d'un programme : l'organe qui lui est raccordé, ou l'entrée elle-même si elle ne l'est pas. */
  handle(prog: string, a: string): { id: string; ch: number } | undefined {
    const u = this.prog?.units.find((q) => q.prog.id === prog), q = u?.dev.points.find((x) => x.a === a), x = q && this.net.syms.find((n) => n.s.id === q.id);
    if (!u || !q || !x || q.dir === 'out') return undefined;
    if (!this.wired(x, q.t)) return { id: q.id, ch: q.t };
    let w = this.hands.get(prog);
    if (!w) { w = new Map([...wiring(this.net, u.dev)].map(([k, v]) => [k, v.id])); this.hands.set(prog, w); }
    const id = w.get(a), on = id && this.usable(id) ? this.net.syms.find((n) => n.s.id === id)!.def.sim! : undefined;
    // Les touches d'un clavier se choisissent sur le schéma.
    return id && on && !on.plc && on.by !== 'pad' ? { id, ch: 0 } : undefined;
  }
  /** Inverse un bit de mémoire d'un programme. */
  poke(prog: string, a: string) { if (this.prog?.poke(prog, a)) { this.stable = null; this.step(this.now); } }
  /** Le symbole réagit-il au toucher ? */
  usable(id: string) {
    const x = this.net.syms.find((n) => n.s.id === id), sim = x?.def.sim;
    return !!x && (!!sim?.plc?.di || !!sim?.plc?.ai || !!sim?.plc?.aq || (!!sim?.by && !this.led(x)));
  }
  /** Organe commandé par une bobine ou par un bornier : le toucher ne l'actionne pas. */
  private led(x: NetSym) {
    const by = x.def.sim?.by, k = this.key(x);
    if (this.fluid && (x.def.sim?.fluid ? this.fluid.led(x.s.id) : this.fluid.sense.has(k) || this.fluid.gauge.has(k))) return true;
    return (by === 'slave' && this.coilTags.has(k)) || ((by === 'slave' || by === 'drive') && this.drives.has(k));
  }
  reset() {
    this.tripped = null; this.stable = null; this.held.clear(); this.turns.clear();
    this.user.clear(); this.pins.clear(); this.gate.clear(); this.fed.clear(); this.levels.clear(); this.aq.clear();
    this.prog?.reset();
    for (const x of this.net.syms) if (x.def.sim) this.rest(x);
    this.coils.forEach((c) => { c.live = false; c.latched = false; c.tOn = c.tOff = -1e9; });
    this.drives.forEach((d) => { d.on = false; d.dir = 0; });
    this.secOn.clear();
    for (const id of this.guards.keys()) this.guards.set(id, newGuard());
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
  /** Appareil sous tension. Tant que rien n'est raccordé à son alimentation, on la suppose présente. */
  private alive(x: NetSym): boolean {
    const f = supplyOf(x.def.sim!);
    return x.def.sim!.gpio || (f && [f.p, f.m].some((t) => this.wired(x, t))) ? this.fed.get(x.s.id) ?? false : true;
  }
  /** Module d'automate en service : lui et son unité centrale sont alimentés. */
  private ready(x: NetSym): boolean {
    const h = this.prog?.headOf(x.s.id), head = h && h !== x.s.id ? this.net.syms.find((n) => n.s.id === h) : undefined;
    return this.alive(x) && (!head || this.alive(head));
  }
  private adc(x: NetSym) { return x.def.sim!.gpio!.max > 4 ? 1023 : 4095; }
  /** Valeur d'une entrée pour un programme : 0 ou 1, mot analogique d'un automate, ou conversion d'une carte. */
  private sense(x: NetSym, t: number, num: boolean): number {
    const v = this.levels.get(`${x.s.id}:${t}`) ?? 0;
    return !x.def.sim!.gpio ? v : num ? Math.max(0, Math.min(this.adc(x), Math.round(v * this.adc(x)))) : v >= 0.6 ? 1 : 0;
  }
  /** Tension de la borne `t` au dernier calcul, par rapport à `m` ou à la terre. */
  private level(x: NetSym, t: number, m?: number) { const s = this.sol; if (!s) return 0; const a = this.volt(s.uf, s.v, x, t); return (m === undefined ? a : sub(a, this.volt(s.uf, s.v, x, m)))[0]; }
  private sol?: { uf: UnionFind; v: Volts };
  /** Réglage d'un appareil à crans, tel qu'il s'affiche. */
  private says(x: NetSym) { const { by, steps, pad } = x.def.sim ?? {}; return by === 'pad' ? pad!.flat()[(this.user.get(this.key(x)) ?? 0) - 1] ?? '' : by !== 'level' ? '' : Array.isArray(steps) ? steps[this.user.get(this.key(x)) ?? 0] : `${Math.round(100 * this.share(x))} %`; }
  /** Relève les entrées des automates et des cartes, une fois le régime établi. */
  private sample(uf: UnionFind, v: Volts) {
    for (const x of this.net.syms) {
      const { gpio, plc } = x.def.sim ?? {}, put = (t: number, n: number) => this.levels.set(`${x.s.id}:${t}`, n);
      if (gpio) {
        const at = (t: number) => this.across(uf, v, x, t, gpio.lo)[0], vcc = at(gpio.hi);
        for (const t of [...gpio.pins, ...(gpio.ain ?? [])]) put(t, vcc <= 1 ? 0 : this.wired(x, t) ? at(t) / vcc : Number(this.port(x, t).m === 'up'));
      }
      if (!plc?.di && !plc?.ai) continue;
      const on = this.ready(x), r = this.range(x, 'ai');
      for (const [t, m] of plc.di ?? []) put(t, on && mag(this.across(uf, v, x, t, m)) >= 15 ? 1 : 0);
      for (const [t, m] of plc.ai ?? []) put(t, on ? toWord(this.across(uf, v, x, t, m)[0] / (r === 'U' ? 1 : R_AI.i), r, !!x.def.params?.includes('ai')) : 0);
    }
  }
  private range(x: NetSym, k: 'ai' | 'aq'): Range { return x.s.params?.[k] ?? x.def.defaults?.[k] ?? 'U'; }
  /** Commande d'une broche de carte : par le programme, sinon au doigt. */
  private port(x: NetSym, t: number): Drive { return this.prog?.port(x.s.id, t) ?? BY_HAND[this.pins.get(`${x.s.id}:${t}`) ?? 0]; }
  private closed(x: NetSym, c: SimContact): boolean {
    if (c.ch === -1) return true;
    const guard = this.guards.get(x.s.id);
    if (guard) return isOn(guard) !== !!c.nc;
    const dq = c.ch !== undefined && x.def.sim!.plc?.dq?.find(([, n]) => n === c.ch);
    if (dq) return !!(this.prog!.out(x.s.id, dq[0]) ?? ((this.user.get(this.key(x)) ?? 0) >> c.ch!) & 1) && this.ready(x);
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
    return this.net.syms.map((x) => (x.def.sim?.contacts ?? []).map((c) => (this.closed(x, c) ? 1 : 0)).join('')).join('') + [...this.drives.values()].map((d) => (this.ramped(d) ? 1 : 0)).join('') + [...(this.fluid?.gauge.values() ?? [])].map((v) => Math.round(v * 200)).join();
  }

  /** Avance la simulation jusqu'à l'instant `t` (ms). */
  /** Avance jusqu'à l'instant `t`. `limit` : temps de calcul à ne pas dépasser, en ms ; la simulation s'arrête alors avant, à l'instant `time`. */
  step(t: number, limit = Infinity): SimFrame {
    const fl = this.fluid, pr = this.prog?.any ? this.prog : undefined, from = this.now, start = limit < Infinity ? performance.now() : 0;
    if (!fl && !pr) { if (this.held.size) { this.now = t; this.fingers(); } return (this.frame = this.elec = this.run(t)); }
    // Les vérins avancent par petits pas : leurs capteurs doivent être vus à temps par le schéma électrique.
    // Un programme fait un cycle toutes les 10 ms, et au moins un à chaque appui, aussi bref soit-il.
    const n = Math.max(pr ? 1 : 0, Math.min(400, Math.ceil((t - from) / (pr ? 10 : 50))));
    let e = n ? this.elec : this.run(t);
    for (let i = 1; i <= n; i++) {
      if (this.held.size && t > from) { this.now = from + ((t - from) * i) / n; this.fingers(); }
      this.elec = e = this.run(from + ((t - from) * i) / n);
      // Un croquis peut commander une broche et lire aussitôt ce qui en résulte, comme pour un clavier : il attend alors le nouveau régime.
      if (pr) for (let more = pr.scan(this.now), k = 1; more; more = pr.resume(this.now, k++ >= SOLVES)) { this.stable = null; this.elec = e = this.run(this.now); }
      fl?.step((t - from) / n / 1000);
      if (limit < Infinity && performance.now() - start > limit) break;
    }
    this.elec = e;
    const rev = pr?.rev ?? 0;
    if (e === this.last && fl?.frame === this.flow && rev === this.rev) return this.frame;
    this.last = e; this.flow = fl?.frame; this.rev = rev;
    const q = fl?.frame, both = <V>(a: Map<string, V>, b: Map<string, V>) => new Map([...a, ...b]);
    this.frame = {
      ...e, ...(q ? { wires: both(e.wires, q.wires), motors: both(e.motors, q.motors), readings: both(e.readings, q.readings), timers: both(e.timers, q.timers), moves: q.moves, warnings: [...e.warnings, ...q.warnings] } : {}),
      ...(pr ? { progs: pr.live, screens: pr.screens() } : {}),
    };
    const notes = pr?.notes() ?? [];
    if (notes.length) this.frame.warnings = [...this.frame.warnings, ...notes];
    return this.frame;
  }
  private last?: SimFrame;
  private rev = 0;
  get time() { return this.now; }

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
        this.fed.clear(); this.levels.clear(); this.sol = undefined;
        this.coils.forEach((c) => { if (c.live) { c.live = false; c.tOff = t; } });
        this.drives.forEach((d) => { d.on = false; d.dir = 0; });
        this.guards.forEach((g) => { g.k1 = g.k2 = false; });
        return { ...EMPTY_FRAME, on: this.states(), short };
      }
      const volts = this.solve(uf);
      const changed = this.update(uf, volts);
      const next = [...this.coils.values()].map((c) => (c.live ? 1 : 0)).join('') + [...this.secOn.values(), ...this.gate.values(), ...this.fed.values()].map(Number).join('') + [...this.diode.values()].map(Number).join('') + [...this.drives.values()].map((d) => `${Number(d.on)}${d.dir}`).join('') + [...this.guards.values()].map((g) => `${Number(g.k1)}${Number(g.k2)}`).join('');
      if (!changed && next === sig) {
        this.sol = { uf, v: volts };
        this.sample(uf, volts);
        const frame = this.render(uf, volts, false);
        this.stable = this.sign();
        return frame;
      }
      sig = next;
      if (it === 39) { this.sol = { uf, v: volts }; this.sample(uf, volts); return this.render(uf, volts, true); }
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
  private out(x: NetSym, s: Source) {
    if (s.lvl) return s.v * this.share(x);
    return x.def.sim!.sec === s ? x.s.params?.usec ?? s.v : s.v;
  }
  /** Courant d'un transmetteur 4-20 mA. */
  private loop(x: NetSym) { return 0.004 + 0.016 * this.share(x); }
  /** Sorties analogiques d'un module : consigne en volts ou en ampères. */
  private analog(x: NetSym) {
    const on = this.ready(x), r = this.range(x, 'aq');
    return (x.def.sim!.plc!.aq ?? []).map((q, i) => { const g: Range = q.ma ? 'I' : r; return { ...q, k: `${x.s.id}:aq${i}`, u: g === 'U', want: on ? fromWord(this.prog!.out(x.s.id, q.t) ?? this.aq.get(`${x.s.id}:${q.t}`) ?? 0, g) : 0 }; });
  }

  /** Analyse nodale : potentiels complexes de tous les nœuds portant un récepteur. */
  private solve(uf: UnionFind): Volts {
    const fixed = new Map<number, Cx>();
    const idx = new Map<number, number>();
    const branches: { a: number; b: number; g: number }[] = [];
    const injections: { a: number; b: number; g: number; v: Cx; drop?: boolean }[] = [], currents: { a: number; b: number; i: number }[] = [];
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
        const { m, v } = this.port(x, t), up = m === 'out' ? v > 0 : m === 'up' || (m === 'in' && !this.prog?.drives(x.s.id));
        branches.push({ a: node(t), b: node(up ? sim.gpio!.hi : sim.gpio!.lo), g: 1 / (m === 'out' ? R_PIN : m !== 'in' ? R_UP : up ? R_PULL : 1e8) });
      }
      // Sorties d'un module qu'un croquis commande à distance.
      for (const [n, d] of (sim.feed && this.prog?.outs(x.s.id)) ?? []) { const t = x.def.terms.findIndex((q) => q.n === n); if (t >= 0) branches.push({ a: node(t), b: node(d.v > 0 ? sim.feed!.p : sim.feed!.m), g: 1 / 220 }); }
      const z = !x.def.params?.includes('ai') ? R_AI.cpu : this.range(x, 'ai') === 'U' ? R_AI.u : R_AI.i;
      for (const [t, m] of sim.plc?.ai ?? []) branches.push({ a: node(t), b: node(m), g: 1 / z });
      // Une sortie en courant impose son courant tant que 12 V y suffisent ; un transmetteur 4-20 mA, tant qu'il lui reste assez de tension.
      if (sim.plc?.aq) for (const q of this.analog(x)) {
        const a = node(q.t), b = node(q.m);
        if (q.u || (this.diode.get(q.k) ?? true)) injections.push({ a, b, g: 1, v: [q.u ? q.want : q.want ? U_AQ : 0, 0] });
        else { currents.push({ a, b, i: q.want }); branches.push({ a, b, g: 1e-7 }); }
      }
      if (sim.loop) {
        const a = node(sim.loop.p), b = node(sim.loop.m), i = this.loop(x), low = this.diode.get(`${x.s.id}:loop`) ?? true;
        if (low) branches.push({ a, b, g: i / sim.loop.u }); else { currents.push({ a: b, b: a, i }); branches.push({ a, b, g: 1e-7 }); }
      }
      for (const f of this.feeds) if (f.x === x && this.active(f)) injections.push({ a: node(f.s.p), b: node(f.s.m), g: 1e3, v: [this.out(x, f.s), 0] });
    }
    const at = (n: number) => { if (fixed.has(n)) return -1; let i = idx.get(n); if (i === undefined) { i = idx.size; idx.set(n, i); } return i; };
    for (const b of [...branches, ...injections, ...currents]) { at(b.a); at(b.b); }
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
    for (const c of currents) {
      const i = at(c.a), j = at(c.b);
      if (i >= 0) G[i][N] += c.i;
      if (j >= 0) G[j][N] -= c.i;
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
    const out = new Map<number, Drive>(from === undefined ? [] : [[from, BY_HAND[3]]]), at = (x: NetSym, t: number) => uf.find(x.nodes[t]);
    if (from === undefined) for (const x of this.net.syms) for (const t of x.def.sim?.gpio?.pins ?? []) { const d = this.port(x, t); if (d.m === 'out' && d.v > 0 && (d.v < 1 || d.hz || d.deg !== undefined)) out.set(at(x, t), d); }
    if (from === undefined) for (const x of this.net.syms) for (const [n, d] of this.prog?.outs(x.s.id) ?? []) { const t = x.def.terms.findIndex((q) => q.n === n); if (t >= 0 && d.v > 0 && d.v < 1) out.set(at(x, t), d); }
    if (!out.size) return out;
    const held = rails(this.net.syms, (n) => uf.find(n));
    const pass = (a: number, d?: Drive) => { if (d && !out.has(a) && !held.has(a)) out.set(a, d); };
    for (let n = -1; n !== out.size;) {
      n = out.size;
      for (const x of this.net.syms) {
        const sim = x.def.sim;
        if (sim?.beats) { for (const b of sim.beats) b.to.forEach((t) => pass(at(x, t), out.get(at(x, b.from)))); continue; }
        if (sim?.role === 'passive' && x.nodes.length === 2) { pass(at(x, 1), out.get(at(x, 0))); pass(at(x, 0), out.get(at(x, 1))); }
        for (const c of sim?.contacts ?? []) if (c.z) for (const w of c.when ?? []) pass(at(x, c.a), out.get(at(x, sim!.gates![Math.abs(w) - 1].a)));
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
      const sup = supplyOf(sim), u0 = sup && this.across(uf, v, x, sup.p, sup.m), fed = !u0 || (sup!.ac ? mag(u0) : u0[0]) >= sup!.min * 0.9;
      if ((sim.gpio || sim.plc || sim.safe || sim.light) && (this.fed.get(x.s.id) ?? false) !== fed) { this.fed.set(x.s.id, fed); changed = true; }
      /** Source de courant : a-t-elle assez de tension pour le tenir ? */
      const weak = (k: string, on: boolean) => { if ((this.diode.get(k) ?? true) !== on) { this.diode.set(k, on); changed = true; } };
      if (sim.plc?.aq) for (const q of this.analog(x)) if (!q.u) { const d = this.across(uf, v, x, q.t, q.m)[0]; weak(q.k, (this.diode.get(q.k) ?? true) ? U_AQ - d <= q.want : d > U_AQ); }
      if (sim.loop) weak(`${x.s.id}:loop`, this.across(uf, v, x, sim.loop.p, sim.loop.m)[0] < sim.loop.u);
      sim.gates?.forEach((g, i) => {
        const [a, b] = this.gateOf(x, g), k = `${x.s.id}:${i}`;
        const on = fed && this.across(uf, v, x, a, b)[0] >= g.on && (!sim.pulse?.includes(g.a) || this.pulses.has(uf.find(x.nodes[g.a])));
        if ((this.gate.get(k) ?? false) !== on) { this.gate.set(k, on); changed = true; }
      });
    }
    for (const { x, s, k } of this.feeds) {
      if (s.prim[0] < 0) continue;
      const u = this.across(uf, v, x, s.prim[0], s.prim[1]), min = s.drop === undefined ? s.min : Math.max(s.min ?? 0, this.out(x, s) + s.drop);
      const on = min ? (s.ac ? mag(u) : u[0]) >= min : mag(u) >= 15;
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
    for (const x of this.net.syms) { const g = this.guards.get(x.s.id); if (g && this.watch(x, g, uf, v)) changed = true; }
    return changed;
  }
  /** Voies, faisceau et boucle de départ d'un module de sécurité ou d'une barrière. */
  private watch(x: NetSym, g: Guard, uf: UnionFind, v: Volts): boolean {
    const { safe, light } = x.def.sim!, live = this.alive(x), high = (y: NetSym, t: number, m: number) => this.across(uf, v, y, t, m)[0] >= 15;
    const say = (moved: boolean, why: string) => { g.note = why; return moved; };
    if (safe) {
      const tied = (a: number, b: number) => uf.find(x.nodes[a]) === uf.find(x.nodes[b]);
      const ch = safe.ch.map(([a, b]) => tied(a, b) || (safe.ref !== undefined && this.wired(x, safe.ref) && high(x, b, safe.ref)));
      const clash = !!safe.neg && tied(safe.ch[0][0], safe.ch[1][0]), edge = x.s.params?.edge ?? x.def.defaults?.edge;
      const moved = advance(g, { ok: live && !clash, ch, loops: safe.go.map((q) => ({ closed: tied(q.a, q.b), go: q.edge || edge ? 'release' : 'now' })) });
      return say(moved, !live ? 'Hors tension' : isOn(g) ? 'Sorties fermées' : clash ? 'Voies en contact' : ch.length && ch.every((c) => !c) ? 'Voies ouvertes' : ch.some((c) => !c) ? `Voie ${ch.indexOf(false) + 1} ouverte` : g.k1 || g.k2 ? `Voie ${g.k1 ? 1 : 2} non ouverte` : 'À réarmer');
    }
    // Le récepteur ne voit le faisceau que si son émetteur, quand il est dessiné, est alimenté et bien réglé.
    const { edm } = light!, m = x.def.sim!.feed!.m, k = this.key(x), dark = this.net.syms.some((y) => y.def.sim?.light?.is === 'tx' && this.key(y) === k && (!this.alive(y) || this.twin(this.setting(uf, v, y))));
    const mode = this.setting(uf, v, x), bad = this.twin(mode), manual = !!mode && mode[1], cut = !!this.user.get(k);
    const loop = edm === undefined || (!mode && !this.wired(x, edm)) || high(x, edm, m);
    const moved = advance(g, { ok: live && !bad, ch: [!cut && !dark, !cut && !dark], loops: [{ closed: loop, go: manual ? 'press' : 'now' }] });
    return say(moved, !live ? 'Hors tension' : bad ? 'Réglage à revoir' : cut ? 'Faisceau coupé' : dark ? 'Émetteur éteint' : isOn(g) ? 'Faisceau libre' : manual ? 'À réarmer' : `${x.terms[edm!].n.split(' ').pop()} sans 24 V`);
  }
  /** Bornes de réglage d'une barrière, si elles sont raccordées : vrai pour celles au 24 V. */
  private setting(uf: UnionFind, v: Volts, x: NetSym) {
    const { light, feed } = x.def.sim!;
    return light?.set?.some((t) => this.wired(x, t)) ? light.set.map((t) => this.across(uf, v, x, t, feed!.m)[0] >= 15) : undefined;
  }
  private twin(set?: boolean[]) { return !!set && set[0] === set[1]; }

  private states() {
    const on = new Map<string, number>();
    for (const x of this.net.syms) {
      const all = x.def.sim?.contacts ?? [];
      // Module à voies commandées : un bit par voie fermée.
      const v = x.def.sim?.safe ? Number(isOn(this.guards.get(x.s.id)!)) : x.def.sim?.gates || x.def.sim?.plc ? all.reduce((m, c) => (c.ch !== undefined && c.ch >= 0 && !c.nc && this.closed(x, c) ? m | (1 << c.ch) : m), 0) : this.state(x, all[0]);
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
      /** Rapport cyclique d'un récepteur alimenté par des impulsions. */
      const duty = (l: { a: number; b: number }) => { const d = [l.a, l.b].map((t) => t >= 0 && this.pulses.get(uf.find(x.nodes[t]))).find((q) => q && q.deg === undefined); return d && d.v > 0 && d.v < 1 ? d.v : 1; };
      if (sim.gpio) pins.set(x.s.id, this.readPins(x, uf, v, warnings));
      else if (sim.plc && (sim.plc.di || sim.plc.dq || sim.plc.ai || sim.plc.aq)) pins.set(x.s.id, this.readPorts(x, uf, v, warnings));
      if (((sim.plc && supplyOf(sim)) || sim.safe || sim.light) && this.alive(x)) lit.set(x.s.id, 1);
      const guard = this.guards.get(x.s.id);
      if (guard) {
        readings.set(x.s.id, guard.note);
        if (sim.safe) {
          const { ch, neg } = sim.safe, back = ch[1]?.[1];
          if (guard.k1 !== guard.k2) warnings.push(`${name} : la voie ${guard.k1 ? 1 : 2} ne s'est pas ouverte. Le module ne se réarme pas tant que ses deux voies ne se sont pas ouvertes.`);
          if (guard.note === 'Voies en contact') warnings.push(`${name} : les deux voies se touchent, le module coupe ses sorties.`);
          if (neg && u({ a: back, b: sim.feed!.m })[0] >= 15) warnings.push(`${name} : du 24 V arrive sur ${x.terms[back].n}, qui attend le 0 V de ${x.terms[ch[1][0]].n}. Une barrière à sorties statiques demande un module XPSAFL ou XPSUAF.`);
          // La deuxième voie d'un module à polarités opposées est au 0 V.
          if (neg && this.alive(x)) refs.add(uf.find(x.nodes[ch[1][0]]));
        }
      }
      if (sim.light?.set && this.alive(x)) {
        const q = this.setting(uf, v, x), [a, b] = sim.light.set.map((t) => x.terms[t].n.split(' ').pop());
        if (this.twin(q)) warnings.push(`${name} : ${a} et ${b} ${q![0] ? 'au 24 V, combinaison interdite' : sim.light.is === 'tx' ? "au 0 V, l'émetteur est en test" : 'au 0 V'}. Mettez l'une au 24 V et l'autre au 0 V.`);
      }
      if (sim.feed && this.wired(x, sim.feed.p) && this.wired(x, sim.feed.m)) {
        const { p, m, min, max, ac } = sim.feed, c = u({ a: p, b: m }), d = ac || Math.abs(c[1]) > 1 ? mag(c) : c[0];
        if (d >= min * 0.9) lit.set(x.s.id, 1);
        if (d > max) warnings.push(`${name} est alimenté en ${volts(d)} : ${fr(max, 1)} V au maximum.`);
        else if (d < -0.5) warnings.push(`${name} : alimentation inversée.`);
        else if (d > 0.5 && d < min * 0.9) warnings.push(`${name} ne reçoit que ${volts(d)} : il lui faut ${fr(min, 1)} V.`);
      }
      for (const l of sim.limits ?? []) { const d = u({ a: l.t, b: l.m })[0]; if (d > l.max) warnings.push(`${name} : ${volts(d)} sur la borne ${x.terms[l.t].n}, ${volts(l.max)} au maximum.`); }
      if (sim.by === 'level' || (sim.by === 'pad' && !sim.play && this.says(x))) readings.set(x.s.id, this.says(x));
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
          if (m < (sim.min ?? 15) || (sim.pulse && !on(0))) break;
          lit.set(x.s.id, 1);
          const hz = sim.role === 'sound' && this.pulses.get(uf.find(x.nodes[sim.loads![0].a]))?.hz;
          if (hz) readings.set(x.s.id, `${Math.round(hz)} Hz`);
          break;
        }
        case 'led': {
          let bits = 0, most = 0;
          sim.loads!.forEach((l, i) => {
            const c = (u(l)[0] - (l.vf ?? 0)) / l.z;
            if (c >= I_LED) bits |= 1 << i;
            most = Math.max(most, c);
          });
          if (bits) { lit.set(x.s.id, Math.min(1, 0.35 + most / 0.02) * (0.15 + 0.85 * Math.max(...sim.loads!.filter((_, i) => (bits >> i) & 1).map(duty)))); leds.set(x.s.id, bits); }
          if (most > I_MAX) warnings.push(`${name} : ${milli(most)}, c'est trop pour une LED. Ajoutez une résistance en série.`);
          break;
        }
        case 'servo': if (on(0)) { const a = angle(this.pulses.get(uf.find(x.nodes[sim.gates![0].a]))); readings.set(x.s.id, a === undefined ? 'Angle réglé' : `${Math.round(a)}°`); } break;
        case 'stepper': { const m = this.stepper(x, sim.loads!, uf, v); if (m) motors.set(x.s.id, m); break; }
        case 'bldc': {
          const [p, q, r] = sim.loads!.map((l) => u(l)[0]), s = (p - q) * (q - r) * (r - p);
          if (Math.max(Math.abs(p), Math.abs(q), Math.abs(r)) >= 1.5 && Math.abs(s) > 1) motors.set(x.s.id, { dir: s > 0 ? 1 : -1, info: s > 0 ? 'Sens 1' : 'Sens 2' });
          break;
        }
        case 'motor1': if (mag(u(sim.loads![0])) >= 100) motors.set(x.s.id, { dir: 1, info: 'En marche' }); break;
        case 'motordc': {
          const d = u(sim.loads![0])[0], k = duty(sim.loads![0]);
          if (Math.abs(d) >= (sim.min ?? 2.5)) motors.set(x.s.id, { dir: d > 0 ? 1 : -1, info: `${d > 0 ? 'Sens 1' : 'Sens 2'}${k < 1 ? ` · ${Math.round(k * 100)} %` : ''}` });
          break;
        }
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
    return { on: state, lit, motors, readings, wires, short: null, warnings: [...new Set(warnings)], timers: this.countdown(), pins, progs: EMPTY_FRAME.progs, moves: new Map(), screens: EMPTY_FRAME.screens };
  }
  private turns = new Map<string, { a: number; t: number; dir: -1 | 0 | 1 }>();
  /** Moteur pas à pas : bobines commandées par un driver, qui reçoit les pas et le sens, ou une par une par la carte. */
  private stepper(x: NetSym, l: { a: number; b: number }[], uf: UnionFind, v: Volts): Motor | undefined {
    const c = l.map((q) => this.across(uf, v, x, q.a, q.b)[0]), beat = l.map((q) => [q.a, q.b].map((t) => this.pulses.get(uf.find(x.nodes[t]))).find(Boolean)), hz = beat[0]?.hz;
    const say = (dir: -1 | 0 | 1, rate?: number): Motor => ({ dir, info: `${dir > 0 ? 'Sens 1' : dir ? 'Sens 2' : 'Maintien'}${rate && dir ? ` · ${Math.round(rate)} pas/s` : ''}` });
    if (hz && beat.every((b) => b?.at !== undefined && b.hz) && new Set(beat).size > 1) {
      // Quatre pas par période : le sens est celui dans lequel les bobines s'allument l'une après l'autre.
      if (!l.some((q) => [q.a, q.b].some((t) => mag(this.volt(uf, v, x, t)) >= 1))) return undefined;
      const lag = beat.slice(1).map((b) => { const k = ((b!.at! - beat[0]!.at!) * hz) / 1e6; return k - Math.floor(k); }), near = (want: number[]) => lag.every((k, i) => Math.abs(k - want[i]) < 0.12);
      const dir = near(l.length === 2 ? [0.25] : [0.25, 0.5, 0.75]) ? 1 : near(l.length === 2 ? [0.75] : [0.75, 0.5, 0.25]) ? -1 : 0;
      return dir ? say(dir, 4 * hz) : { dir: 0, info: 'Vibre : ordre des broches', fault: true };
    }
    if (c.filter((d) => Math.abs(d) >= 1).length < (l.length === 4 ? 1 : 2)) return undefined;
    if (beat.every(Boolean)) return say(c.length === 2 && c[0] * c[1] < 0 ? -1 : 1, hz);
    if (this.net.syms.some((y) => y.def.sim?.beats?.some((b) => b.to.some((t) => x.nodes.some((n) => uf.find(n) === uf.find(y.nodes[t])))))) return say(0);
    // Bobines commandées une par une, à pas lents : on suit le champ d'un état au suivant.
    const a = Math.round((Math.atan2(l.length === 2 ? c[1] : c[1] - c[3], l.length === 2 ? c[0] : c[0] - c[2]) * 4) / Math.PI), was = this.turns.get(x.s.id), d = was ? (a - was.a + 16) % 8 : 0;
    if (!was || d) this.turns.set(x.s.id, { a, t: this.now, dir: d && d < 4 ? 1 : d > 4 ? -1 : 0 });
    const now = this.turns.get(x.s.id)!;
    return say(this.now - now.t < 400 ? now.dir : 0);
  }

  /** Entrées et sorties d'un automate qui sont raccordées, ou utilisées par le programme. */
  private readPorts(x: NetSym, uf: UnionFind, v: Volts, warnings: string[]): Pin[] {
    const { di, dq, ai, aq } = x.def.sim!.plc!, { id } = x.s, name = x.s.tag || x.def.name, on = this.ready(x), out: Pin[] = [];
    const shown = (t: number) => this.wired(x, t) || !!this.prog?.uses(id, t), forced = (t: number) => this.prog?.force.get(`${id}:${t}`);
    const add = (i: number, o: boolean, hi: boolean, s: string) => { if (shown(i)) out.push({ i, out: o, hi: on && hi, s: on ? s : '–' }); };
    for (const [t, m] of di ?? []) {
      const n = forced(t) ?? this.levels.get(`${id}:${t}`), u = mag(this.across(uf, v, x, t, m));
      add(t, false, !!n, n ? '1' : '0');
      if (u > 30 && isS7(x.def)) warnings.push(`${name} : ${volts(u)} sur l'entrée ${x.terms[t].n}, prévue pour 24 V.`);
    }
    const r = this.range(x, 'ai'), text = (n: number, g: Range) => (g === 'U' ? volts(n) : `${fr(n * 1000, 1)} mA`);
    for (const [t, m] of ai ?? []) {
      const f = forced(t), d = this.across(uf, v, x, t, m)[0], n = f !== undefined ? fromWord(f, r) : d / (r === 'U' ? 1 : R_AI.i);
      add(t, false, n > 0, text(n, r));
      if (r === 'U' ? d > 11.76 || d < -11.76 : n > 0.0235) warnings.push(`${name} : ${text(n, r)} sur l'entrée ${x.terms[t].n}, ${r === 'U' ? '10 V' : '20 mA'} au maximum.`);
    }
    for (const [t, ch] of dq ?? []) { const c = this.closed(x, x.def.sim!.contacts!.find((q) => q.ch === ch)!); add(t, true, c, c ? '1' : '0'); }
    if (aq) for (const q of this.analog(x)) add(q.t, true, q.want > 0, text(q.want, q.u ? 'U' : 'I'));
    return out;
  }
  /** Niveau de chaque broche raccordée ou utilisée par le programme, et alertes : tension ou courant hors limites. */
  private readPins(x: NetSym, uf: UnionFind, v: Volts, warnings: string[]): Pin[] {
    const { pins, ain, hi, lo, max } = x.def.sim!.gpio!, name = x.s.tag || x.def.name, by = !!this.prog?.drives(x.s.id);
    const at = (t: number) => sub(this.volt(uf, v, x, t), this.volt(uf, v, x, lo))[0], vcc = at(hi), out: Pin[] = [];
    const label = (q: Drive) => q.tag ?? (q.deg !== undefined ? `${Math.round(q.deg)}°` : q.v === 0 ? '0' : q.v >= 1 ? '1' : by ? `${Math.round(q.v * 100)} %` : '~');
    for (const i of [...pins, ...(ain ?? [])]) {
      const q = this.port(x, i), set = q.m === 'out', k = `${x.s.id}:${i}`;
      if (!this.wired(x, i)) {
        if (!this.prog?.uses(x.s.id, i)) continue;
        const f = this.prog.force.get(k), n = f ?? this.levels.get(k) ?? 0, hot = set ? q.v > 0 : n > 0;
        out.push({ i, out: set, hi: vcc > 1 && hot, s: vcc <= 1 ? '–' : set ? label(q) : f !== undefined && this.prog.reads(x.s.id, i) ? String(f) : hot ? '1' : '0' });
        continue;
      }
      const d = at(i), n = x.terms[i].n;
      if (d > max || d < -0.5) warnings.push(`${name} : ${volts(d)} sur la broche ${n}, ${d < 0 ? 'jamais de tension négative' : `${volts(max)} au maximum`}.`);
      else if (vcc > 1 && set) {
        const c = Math.abs(d - (q.v ? vcc : 0)) / R_PIN;
        if (c > I_PIN) warnings.push(`${name} : ${milli(c)} sur la broche ${n}, ${milli(I_PIN)} au maximum. Passez par un transistor ou un relais.`);
      }
      const hot = d >= vcc * 0.6;
      out.push({ i, out: set, hi: vcc > 1 && hot, s: vcc <= 1 ? '–' : set ? label(q) : d >= vcc * 0.9 ? '1' : d <= vcc * 0.1 ? '0' : volts(d) });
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
