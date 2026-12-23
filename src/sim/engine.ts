import type { Project, SimContact } from '../model/types';
import { lockEnds } from '../model/devices';
import { buildNetlist, normTag, type Netlist, type NetSym, type UnionFind } from '../model/netlist';

type Cx = [number, number];
const polar = (v: number, deg: number): Cx => [v * Math.cos((deg * Math.PI) / 180), v * Math.sin((deg * Math.PI) / 180)];
const mag = (c: Cx) => Math.hypot(c[0], c[1]);
const sub = (a: Cx, b: Cx): Cx => [a[0] - b[0], a[1] - b[1]];

export interface Motor { dir: -1 | 0 | 1; info: string; fault?: boolean }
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
}
export const EMPTY_FRAME: SimFrame = { on: new Map(), lit: new Map(), motors: new Map(), readings: new Map(), wires: new Map(), short: null, warnings: [], timers: new Map() };

interface CoilState { live: boolean; tOn: number; tOff: number; latched: boolean }
/** Variateur ou démarreur piloté par son bornier : sous tension, ordre de marche reçu, début de rampe. */
interface DriveState { ctl: NetSym; power?: NetSym; on: boolean; dir: 0 | 1 | 2; t: number; ramp: number }
interface Volts { of: (n: number) => Cx; current: (a: number, b: number, z: number) => number }

const G_LEAK = 1e-9;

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
  frame: SimFrame = EMPTY_FRAME;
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
      if ((sim.by === 'breaker' || sim.by === 'drive') && !this.user.has(k)) this.user.set(k, 1);
      if (sim.drive && !this.drives.has(k)) this.drives.set(k, { ctl: x, on: false, dir: 0, t: -1e9, ramp: (x.s.params?.delay ?? x.def.defaults?.delay ?? 0) * 1000 });
    }
    for (const x of this.net.syms) {
      const d = x.def.sim?.by === 'drive' && this.drives.get(this.key(x));
      if (d) d.power ??= x;
      if (!x.def.sim?.lock) continue;
      const [a, b] = lockEnds(this.net.syms, x).map((d) => d && this.key(d));
      if (a && b && a !== b && this.coilTags.has(a) && this.coilTags.has(b)) this.locks.push([a, b]);
    }
    this.step(0);
  }

  key(x: Pick<NetSym, 's'>) { return normTag(x.s.tag) || `#${x.s.id}`; }

  /** Appui sur un symbole. `ch` : voie touchée pour les appareils à sorties multiples. */
  press(id: string, ch = 0) {
    const x = this.net.syms.find((n) => n.s.id === id);
    const by = x?.def.sim?.by;
    if (!x || !by || this.led(x)) return;
    const k = this.key(x), v = this.user.get(k) ?? 0;
    if (by === 'push') this.user.set(k, 1);
    else if (by === 'pos3') this.user.set(k, (v + 1) % 3);
    else if (by === 'multi') this.user.set(k, v ^ (1 << ch));
    else this.user.set(k, v ? 0 : 1);
    this.step(this.now);
  }
  release(id: string) {
    const x = this.net.syms.find((n) => n.s.id === id);
    if (x?.def.sim?.by === 'push') { this.user.set(this.key(x), 0); this.step(this.now); }
  }
  /** Le symbole réagit-il au toucher ? */
  usable(id: string) {
    const x = this.net.syms.find((n) => n.s.id === id), by = x?.def.sim?.by;
    return !!x && !!by && !this.led(x);
  }
  /** Organe commandé par une bobine ou par un bornier : le toucher ne l'actionne pas. */
  private led(x: NetSym) {
    const by = x.def.sim?.by, k = this.key(x);
    return (by === 'slave' && this.coilTags.has(k)) || ((by === 'slave' || by === 'drive') && this.drives.has(k));
  }
  reset() {
    this.tripped = null; this.stable = null;
    this.user.forEach((_, k) => this.user.set(k, 0));
    for (const x of this.net.syms) if (x.def.sim?.by === 'breaker' || x.def.sim?.by === 'drive') this.user.set(this.key(x), 1);
    this.coils.forEach((c) => { c.live = false; c.latched = false; c.tOn = c.tOff = -1e9; });
    this.drives.forEach((d) => { d.on = false; d.dir = 0; });
    this.secOn.clear();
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
    const k = this.key(x), coil = this.coils.get(k), drive = this.drives.get(k);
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
  private closed(x: NetSym, c: SimContact): boolean {
    if (c.ch === -1) return true;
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
    this.now = t;
    if (this.tripped) {
      this.frame = { ...EMPTY_FRAME, on: this.states(), short: this.tripped };
      return this.frame;
    }
    if (this.stable !== null && this.stable === this.sign()) {
      // Aucun contact n'a changé : le régime électrique est identique, seuls les décomptes avancent.
      const timers = this.countdown();
      if (timers.size || this.frame.timers.size) this.frame = { ...this.frame, timers };
      return this.frame;
    }
    this.stable = null;
    let sig = '', chatter = false;
    for (let it = 0; it < 40; it++) {
      const uf = this.net.uf.clone();
      for (const x of this.net.syms) for (const c of x.def.sim?.contacts ?? []) if (this.closed(x, c)) uf.union(x.nodes[c.a], x.nodes[c.b]);
      const short = this.findShort(uf);
      if (short) {
        this.tripped = short;
        this.coils.forEach((c) => { if (c.live) { c.live = false; c.tOff = t; } });
        this.drives.forEach((d) => { d.on = false; d.dir = 0; });
        this.frame = { ...EMPTY_FRAME, on: this.states(), short };
        return this.frame;
      }
      const volts = this.solve(uf);
      const changed = this.update(uf, volts);
      const next = [...this.coils.values()].map((c) => (c.live ? 1 : 0)).join('') + [...this.secOn.values()].map(Number).join('') + [...this.diode.values()].map(Number).join('') + [...this.drives.values()].map((d) => `${Number(d.on)}${d.dir}`).join('');
      if (!changed && next === sig) {
        this.frame = this.render(uf, volts, false);
        this.stable = this.sign();
        return this.frame;
      }
      sig = next;
      chatter = it === 39;
      if (chatter) this.frame = this.render(uf, volts, true);
    }
    return this.frame;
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
      const sec = x.def.sim?.sec;
      if (sec && this.secActive(x) && uf.find(x.nodes[sec.p]) === uf.find(x.nodes[sec.m])) {
        const r = uf.find(x.nodes[sec.p]);
        return { msg: `Court-circuit au secondaire de ${x.s.tag || x.def.name}`, wires: wiresOf(r) };
      }
    }
    return null;
  }
  private secActive(x: NetSym) {
    if (x.def.sim!.drive) return this.drives.get(this.key(x))!.on;
    return x.def.sim!.sec!.prim[0] < 0 || (this.secOn.get(x.s.id) ?? false);
  }

  /** Analyse nodale : potentiels complexes de tous les nœuds portant un récepteur. */
  private solve(uf: UnionFind): Volts {
    const fixed = new Map<number, Cx>();
    const idx = new Map<number, number>();
    const branches: { a: number; b: number; g: number }[] = [];
    const injections: { a: number; b: number; g: number; v: Cx }[] = [];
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
      (sim.loads ?? []).forEach((l, i) => {
        const g = l.diode ? (this.diode.get(`${x.s.id}:${i}`) ? 1 / Math.max(l.z, 0.1) : 1e-7) : 1 / l.z;
        branches.push({ a: node(l.a), b: node(l.b), g });
      });
      if (sim.sec && this.secActive(x)) {
        const v = x.s.params?.usec ?? sim.sec.v;
        injections.push({ a: node(sim.sec.p), b: node(sim.sec.m), g: 1e3, v: [v, 0] });
      }
    }
    const at = (n: number) => { if (fixed.has(n)) return -1; let i = idx.get(n); if (i === undefined) { i = idx.size; idx.set(n, i); } return i; };
    for (const b of [...branches, ...injections]) { at(b.a); at(b.b); }
    const N = idx.size;
    const G = Array.from({ length: N }, () => new Float64Array(N + 2));
    for (let i = 0; i < N; i++) G[i][i] = G_LEAK;
    // Le commun d'un secondaire isolé sert de référence : on le ramène faiblement à la terre.
    for (const s of injections) { const i = at(s.b); if (i >= 0) G[i][i] += 1e-6; }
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

  private pulled(u: number, un?: number) { return un ? u >= 0.7 * un : u >= 15; }

  private update(uf: UnionFind, v: Volts): boolean {
    let changed = false;
    const live = new Map<string, boolean>();
    for (const x of this.net.syms) {
      const sim = x.def.sim;
      if (!sim) continue;
      if (sim.coil) {
        const u = mag(this.across(uf, v, x, sim.coil.a, sim.coil.b));
        const k = this.key(x);
        live.set(k, (live.get(k) ?? false) || this.pulled(u, x.s.params?.un));
      }
      if (sim.sec && sim.sec.prim[0] >= 0) {
        const on = mag(this.across(uf, v, x, sim.sec.prim[0], sim.sec.prim[1])) >= 15;
        if ((this.secOn.get(x.s.id) ?? false) !== on) { this.secOn.set(x.s.id, on); changed = true; }
      }
      (sim.loads ?? []).forEach((l, i) => {
        if (!l.diode) return;
        const k = `${x.s.id}:${i}`, on = this.across(uf, v, x, l.a, l.b)[0] > 1e-6;
        if ((this.diode.get(k) ?? false) !== on) { this.diode.set(k, on); changed = true; }
      });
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
      const c = x.def.sim?.contacts?.[0];
      const v = this.state(x, c);
      if (v) on.set(x.s.id, v);
    }
    return on;
  }

  private render(uf: UnionFind, v: Volts, chatter: boolean): SimFrame {
    const lit = new Map<string, number>(), motors = new Map<string, Motor>(), readings = new Map<string, string>(), wires: SimFrame['wires'] = new Map();
    const warnings: string[] = chatter ? ['Oscillation : un relais coupe sa propre alimentation.'] : [];
    const refs = new Set<number>();
    for (const x of this.net.syms) {
      const sim = x.def.sim;
      if (!sim) continue;
      for (const s of sim.src ?? []) if (!s.v) refs.add(uf.find(x.nodes[s.t]));
      if (sim.sec && this.secActive(x)) refs.add(uf.find(x.nodes[sim.sec.m]));
      const name = x.s.tag || x.def.name;
      const u = (l: { a: number; b: number }) => this.across(uf, v, x, l.a, l.b);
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
          if (m >= 15) lit.set(x.s.id, 1);
          break;
        }
        case 'motor1': if (mag(u(sim.loads![0])) >= 100) motors.set(x.s.id, { dir: 1, info: 'En marche' }); break;
        case 'motordc': { const d = u(sim.loads![0])[0]; if (Math.abs(d) >= 10) motors.set(x.s.id, { dir: d > 0 ? 1 : -1, info: d > 0 ? 'Sens 1' : 'Sens 2' }); break; }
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
      wires.set(id, refs.has(r) ? 'ref' : m >= 5 ? 'live' : 'off');
    }
    return { on: this.states(), lit, motors, readings, wires, short: null, warnings, timers: this.countdown() };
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
