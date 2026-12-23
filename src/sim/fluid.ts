import type { Fluid, FluidDrive, FluidPath } from '../model/types';
import { normTag, UnionFind, type Netlist, type NetSym } from '../model/netlist';
import type { Motor } from './engine';

/** Ce que la partie électrique et le doigt imposent aux organes. */
export interface FluidHost {
  /** Position donnée au doigt. */
  touch: (x: NetSym) => number;
  /** Bobine de ce repère au schéma électrique : alimentée ou non ; absente : undefined. */
  coil: (tag: string) => boolean | undefined;
  /** Sens de marche du moteur électrique de ce repère ; absent : undefined. */
  motor: (tag: string) => number | undefined;
}
export interface FluidFrame {
  moves: Map<string, number>; readings: Map<string, string>; motors: Map<string, Motor>;
  wires: Map<string, 'live' | 'ref' | 'off'>; timers: Map<string, number>; warnings: string[];
}
type Kind = 'air' | 'oil';

/** Débit par bar d'écart : l'air est freiné par les distributeurs, l'huile par le débit de la pompe. */
const PASS = { air: 5, oil: 100 }, VALVE = { air: 0.1, oil: 100 }, TURN = { air: 0.05, oil: 0.3 };
const G_LINE = 5, G_COMP = 0.3, G_PUMP = 0.1, G_SET = 500, G_VAC = 0.1;
/** Étranglement aux quatre réglages : 25, 50, 75 et 100 %. */
const SLOW = [0.003, 0.0125, 0.03, 0.12];
/** Élasticité d'une conduite, et d'un accumulateur ou d'un réservoir. */
const C_PIPE = 2e-5, C_STORE = 0.5;
/** Vérin : section côté tige, frottement visqueux, ressort et frottement sec (fraction de la pression d'alimentation). */
const ROD = 0.7, DRAG = 2, SPRING = 0.2, DRY = 0.02;
/** Courses par seconde d'un vérin sans étranglement, et vitesse de calcul correspondante. */
const V_MAX = 0.8, V_REF = { air: 1 / 17, oil: 1 / 12 };
const VACUUM = -0.8;
/** Corrections simultanées avant de passer à des corrections une à une. */
const ROUNDS = 16;
/** Capteur de fin de course actionné. */
const END = 0.02;

interface Elem {
  k: 'pass' | 'one' | 'src' | 'limit' | 'seq' | 'reduce' | 'auto' | 'cyl';
  part: Part;
  /** Nœuds, -1 à l'air libre ou au réservoir. `c` : aspiration, ou troisième orifice. */
  a: number; b: number; c: number;
  g: number; bar: number;
  on: boolean;
  /** Morceau actif de la caractéristique : 0 fermé ou arrêté. */
  st: number;
  /** Changements de morceau pendant le calcul en cours. */
  n: number;
  path?: FluidPath;
}
interface Part {
  x: NetSym; f: Fluid; n: number[]; name: string; tags: string[];
  /** Position du distributeur, marche de la source, cran du réglage. */
  pos: number;
  /** Course du vérin : 0 rentré, 1 sorti. */
  at: number;
  /** Pilotages reçus, à gauche et à droite, et instant du premier. */
  hot: [boolean, boolean]; since: number;
  /** Clapets ouverts par leur pilotage. */
  free: Set<FluidPath>;
  /** Tourne à l'envers. */
  back: boolean;
  c?: Circuit;
}
interface Circuit { nodes: number[]; elems: Elem[]; parts: Part[]; cap: number[]; kind: Kind; s: number; sig: string; still: boolean }

const fr = (n: number, d: number) => String(Number(n.toFixed(d))).replace('.', ',').replace('-', '−');
/** Pression en toutes lettres : « 6 bar ». */
export const bars = (p: number) => `${fr(p, Math.abs(p) < 9.95 ? 1 : 0)} bar`;
const settingOf = (x: NetSym) => x.s.params?.bar ?? x.def.defaults?.bar ?? 6;

/**
 * Circuits d'air et d'huile. Chaque conduite a une pression, en bar au-dessus de l'atmosphère ; chaque organe laisse
 * passer un débit proportionnel à l'écart de pression, par morceaux (clapet fermé, limiteur ouvert, vérin en butée…).
 * À chaque pas, on cherche les morceaux actifs, puis les vérins avancent selon le débit qu'ils reçoivent.
 */
export class FluidSim {
  /** Capteurs actionnés par un vérin ou par la pression, selon leur repère : 0 ou 1. */
  sense = new Map<string, number>();
  /** Mesure des capteurs analogiques, de 0 à 1, par repère. */
  gauge = new Map<string, number>();
  frame: FluidFrame = { moves: new Map(), readings: new Map(), motors: new Map(), wires: new Map(), timers: new Map(), warnings: [] };
  parts: Part[];
  private p: Float64Array;
  private circuits: Circuit[] = [];
  /** Nœud de chaque conduite : -1 au réservoir ou à l'air libre. */
  private pipes: [string, number][] = [];
  private byNode = new Map<number, Circuit>();
  private now = 0;
  private fresh = true;

  constructor(net: Netlist, private host: FluidHost) {
    const root = (x: NetSym, t: number) => net.uf.find(x.nodes[t]), wired = (x: NetSym, t: number) => (net.links.get(`${x.s.id}:${t}`) ?? 0) > 0;
    const syms = net.syms.filter((x) => x.def.sim?.fluid), sinks = new Set<number>(), at = new Map<number, number>();
    for (const x of syms) for (const t of x.def.sim!.fluid!.sink ?? []) sinks.add(root(x, t));
    const node = (r: number) => { if (sinks.has(r)) return -1; let i = at.get(r); if (i === undefined) { i = at.size; at.set(r, i); } return i; };
    this.parts = syms.map((x) => {
      const f = x.def.sim!.fluid!, open = [...(f.vent ?? []), ...(f.cyl ? [f.cyl.a, f.cyl.b] : [])];
      return {
        x, f, n: x.nodes.map((_, t) => (!wired(x, t) && open.includes(t) ? -1 : node(root(x, t)))), name: x.s.tag || x.def.name, tags: (x.def.marks ?? []).map((_, i) => normTag(x.s.params?.marks?.[i] ?? '')),
        pos: 0, at: 0, hot: [false, false], since: 0, free: new Set(), back: false,
      };
    });
    this.p = new Float64Array(at.size);
    for (const [id, n] of net.wires) { const r = net.uf.find(n); if (sinks.has(r) || at.has(r)) this.pipes.push([id, sinks.has(r) ? -1 : at.get(r)!]); }
    this.split(this.parts.flatMap((q) => this.elems(q)));
    this.reset();
  }

  /** Organes d'un appareil. */
  private elems(part: Part): Elem[] {
    const { f, n, x } = part, out: Elem[] = [], bar = settingOf(x), to = (t?: number) => (t === undefined || t < 0 ? -1 : n[t]);
    const add = (k: Elem['k'], a: number, b: number, o: Partial<Elem> = {}) => out.push({ k, part, a, b, c: -1, g: 0, bar, on: true, st: 0, n: 0, ...o });
    for (const path of f.paths ?? []) add(path.one ? 'one' : 'pass', to(path.a), to(path.b), { path });
    if (f.src) { if (f.src.vac) add('limit', to(f.src.t), -1, { bar: VACUUM }); else add('src', to(f.src.t), -1, { c: to(f.src.in) }); }
    if (f.auto) add('auto', to(f.auto.t[0]), to(f.auto.t[1]), { c: to(f.auto.t[2]), st: 1 });
    if (f.set) {
      add(f.set.is, to(f.set.a), to(f.set.b));
      // L'excédent en aval s'échappe un peu au-dessus de la valeur réglée.
      if (f.set.spill !== undefined) add('limit', to(f.set.b), to(f.set.spill), { bar: bar * 1.02 + 0.02 });
    }
    if (f.cyl) add('cyl', to(f.cyl.a), to(f.cyl.b));
    if (f.motor) add('pass', to(f.motor.a), to(f.motor.b));
    return out;
  }

  /** Regroupe les organes qui échangent du fluide : chaque circuit se calcule à part. */
  private split(elems: Elem[]) {
    const uf = new UnionFind();
    for (let i = 0; i < this.p.length; i++) uf.make();
    for (const e of elems) { const l = [e.a, e.b, e.c].filter((i) => i >= 0); l.forEach((i) => uf.union(l[0], i)); }
    const by = new Map<number, Circuit>(), of = (i: number) => {
      const r = uf.find(i);
      let c = by.get(r);
      if (!c) { c = { nodes: [], elems: [], parts: [], cap: [], kind: 'air', s: 0, sig: '', still: false }; by.set(r, c); this.circuits.push(c); }
      return c;
    };
    for (let i = 0; i < this.p.length; i++) { const c = of(i); this.byNode.set(i, c); c.nodes.push(i); c.cap.push(C_PIPE); }
    for (const part of this.parts) {
      for (const c of new Set(part.n.filter((k) => k >= 0).map(of))) c.parts.push(part);
      const main = [part.f.src?.t, part.f.motor?.a, ...part.n.keys()].find((t) => t !== undefined && part.n[t] >= 0);
      if (main !== undefined) part.c = of(part.n[main]);
    }
    for (const c of this.circuits) {
      const src = c.parts.filter((q) => q.f.src && !q.f.src.vac && q.c === c), kinds = [...src, ...c.parts].map((q) => q.f.kind).filter(Boolean);
      c.kind = (kinds[0] as Kind) ?? 'air';
      c.s = Math.max(0, ...src.map((q) => settingOf(q.x))) || (c.kind === 'oil' ? 100 : 6);
    }
    for (const e of elems) {
      const i = [e.a, e.b, e.c].find((k) => k >= 0);
      if (i === undefined) continue;
      const c = of(i), { f } = e.part, local = (k: number) => (k < 0 ? -1 : c.nodes.indexOf(k));
      e.a = local(e.a); e.b = local(e.b); e.c = local(e.c);
      e.g = e.k === 'src' ? (c.kind === 'oil' ? G_PUMP : f.src!.mot === undefined ? G_LINE : G_COMP) : f.src?.vac && e.k === 'limit' ? G_VAC : e.k === 'limit' ? G_SET : f.motor ? TURN[c.kind] : (f.valve ? VALVE : PASS)[c.kind];
      c.elems.push(e);
    }
    for (const c of this.circuits) {
      // Une conduite d'aspiration coupée du réservoir ne fournit rien à la pompe.
      const dry = new Set(c.elems.filter((e) => e.k === 'src' && e.c >= 0).map((e) => e.c));
      for (let n = -1; n !== dry.size;) { n = dry.size; for (const e of c.elems) if (e.path && (dry.has(e.a) || dry.has(e.b))) [e.a, e.b].forEach((i) => i >= 0 && dry.add(i)); }
      dry.forEach((i) => { c.cap[i] = C_PIPE / 1000; });
      for (const q of c.parts) if (q.f.store !== undefined) { const i = c.nodes.indexOf(q.n[q.f.store]); if (i >= 0) c.cap[i] = C_STORE; }
    }
  }

  reset() {
    this.p.fill(0);
    this.now = 0;
    for (const q of this.parts) { q.at = q.f.cyl?.spring === 'out' ? 1 : 0; q.pos = 0; q.hot = [false, false]; q.free.clear(); q.back = false; }
    for (const c of this.circuits) { c.still = false; c.sig = ''; for (const e of c.elems) e.st = e.k === 'auto' ? 1 : 0; }
    this.fresh = true;
    this.feel();
    // Le réseau est déjà sous pression au lancement ; les vérins, eux, n'ont pas bougé.
    this.place(0);
    for (const c of this.circuits) this.solve(c, 0.05);
    this.feel();
    this.render();
  }

  private at(q: Part, t: number) { return q.n[t] < 0 ? 0 : this.p[q.n[t]]; }
  /** Commandé par le schéma électrique ou par un capteur du circuit : le doigt n'agit pas. */
  led(id: string) {
    const q = this.parts.find((o) => o.x.s.id === id);
    if (!q) return false;
    const { valve, src, set } = q.f;
    if (valve?.roller) return this.sense.has(normTag(q.x.s.tag));
    if (src?.mot !== undefined) return this.host.motor(q.tags[src.mot]) !== undefined;
    return [valve?.l?.sol, valve?.r?.sol, set?.sol].some((i) => i !== undefined && this.host.coil(q.tags[i]) !== undefined);
  }

  /** Position des distributeurs, marche des sources, clapets pilotés. Vrai si l'un d'eux a changé. */
  private place(dt: number) {
    let changed = false;
    this.now += dt;
    for (const q of this.parts) {
      const { valve: v, src, set, paths } = q.f, touch = this.host.touch(q.x), was = `${q.pos}${q.hot}${q.back}`;
      if (v) q.pos = this.spool(q, touch);
      else if (src) {
        const dir = src.mot === undefined ? undefined : this.host.motor(q.tags[src.mot]);
        q.back = dir === -1;
        q.pos = src.from !== undefined ? Number(this.at(q, src.from) >= (q.pos ? 1.5 : 2)) : dir === undefined ? Number(touch > 0) : Number(dir > 0);
      } else if (set?.sol !== undefined) q.pos = Number(this.host.coil(q.tags[set.sol]) ?? touch > 0);
      else q.pos = touch;
      for (const path of paths ?? []) if (path.pilot !== undefined) {
        const s = this.scale(q, path.a), p = this.at(q, path.pilot), load = this.at(q, path.a), open = q.free.has(path);
        if (p >= Math.max((open ? 0.15 : 0.3) * load, (open ? 0.01 : 0.02) * s)) q.free.add(path); else q.free.delete(path);
      }
      if (was !== `${q.pos}${q.hot}${q.back}`) changed = true;
    }
    return changed;
  }
  private scale(q: Part, t: number) { return (q.n[t] >= 0 ? this.byNode.get(q.n[t]) : q.c)?.s ?? 6; }
  private spool(q: Part, touch: number): number {
    const v = q.f.valve!;
    if (v.roller) return (this.sense.get(normTag(q.x.s.tag)) ?? touch) > 0 ? 1 : 0;
    const sols = [v.l, v.r].filter((d) => d?.sol !== undefined);
    if (!v.l && !v.r) return touch;
    if (sols.length && sols.every((d) => this.host.coil(q.tags[d!.sol!]) === undefined)) return touch;
    const was = q.hot, l = this.pushed(q, v.l, was[0]), r = this.pushed(q, v.r, was[1]);
    if (l && !was[0]) q.since = this.now;
    q.hot = [l, r];
    if (v.delay) return l && this.now - q.since >= this.delay(q) - 1e-6 ? 1 : 0;
    if (v.three) return l === r ? 0 : l ? 1 : 2;
    // Les deux commandes à la fois : le tiroir ne bouge pas.
    return v.hold ? (l === r ? q.pos : l ? 1 : 0) : l ? 1 : 0;
  }
  private delay(q: Part) { return q.x.s.params?.delay ?? q.x.def.defaults?.delay ?? 5; }
  private pushed(q: Part, d: FluidDrive | undefined, was: boolean) {
    if (!d) return false;
    if (d.sol !== undefined) return this.host.coil(q.tags[d.sol]) ?? false;
    const s = this.scale(q, d.pilot!), [on, off] = q.f.kind === 'oil' ? [5, 3] : [2, 1];
    return this.at(q, d.pilot!) >= (was ? Math.min(off, 0.2 * s) : Math.min(on, 0.4 * s));
  }

  /** Avance de `dt` secondes. */
  step(dt: number) {
    if (!(dt > 0)) return;
    let dirty = this.place(dt) || this.fresh;
    for (const c of this.circuits) {
      const sig = c.elems.map((e) => `${e.part.pos}${e.part.free.size}${e.k === 'cyl' ? e.part.at : ''}`).join();
      if (c.still && sig === c.sig) continue;
      c.sig = sig;
      const gap = this.solve(c, dt), moving = this.move(c, dt);
      c.still = !moving && gap < 1e-6 * c.s;
      dirty = true;
    }
    if (this.feel()) dirty = true;
    if (dirty || this.waiting()) this.render();
    this.fresh = false;
  }
  private waiting() { return this.parts.some((q) => q.f.valve?.delay && q.hot[0]) || this.frame.timers.size > 0; }

  /** Pressions du circuit au pas suivant. Renvoie le plus grand écart avec les précédentes. */
  private solve(c: Circuit, dt: number): number {
    const n = c.nodes.length, old = c.nodes.map((i) => this.p[i]), tol = 1e-7 * c.s;
    for (const e of c.elems) this.arm(e);
    let x = old.slice();
    for (let it = 0; ; it++) {
      const A = Array.from({ length: n }, (_, i) => { const row = new Float64Array(n + 1), k = c.cap[i] / dt; row[i] = k; row[n] = k * old[i]; return row; });
      for (const e of c.elems) if (e.on) this.stamp(e, A, n, c);
      x = eliminate(A, n);
      let changed = false;
      // Si les organes se renvoient la balle, on n'en corrige plus qu'un à la fois ; un clapet rebouclé sur lui-même attend le pas suivant.
      for (const e of c.elems) {
        if (it === 0 || it === ROUNDS) e.n = 0;
        if (!e.on || e.n >= (e.k === 'auto' ? 2 : it < ROUNDS ? ROUNDS : 6)) continue;
        const st = this.pick(e, x, tol, c);
        if (st === e.st) continue;
        e.st = st; e.n++; changed = true;
        if (it > ROUNDS) break;
      }
      if (!changed) break;
    }
    let gap = 0;
    c.nodes.forEach((i, k) => { gap = Math.max(gap, Math.abs(x[k] - old[k])); this.p[i] = x[k]; });
    return gap;
  }

  /** L'organe est-il en service, et avec quel réglage ? */
  private arm(e: Elem) {
    const { part: q, path } = e, { f } = q;
    if (path) {
      e.on = path.pos !== undefined ? q.pos === path.pos : path.pilot === undefined || q.free.has(path);
      if (path.slow) e.g = SLOW[q.x.def.sim!.by === 'level' ? Math.min(3, Math.max(0, q.pos)) : 1];
    } else if (f.src && (e.k === 'src' || f.src.vac)) e.on = q.pos > 0;
    else if (f.set?.sol !== undefined) e.bar = q.pos ? settingOf(q.x) : 0;
    if (!e.on) e.st = 0;
    else if (e.k === 'pass') e.st = 1;
    if (e.k === 'cyl' && ((e.st > 0 && q.at >= 1) || (e.st < 0 && q.at <= 0))) e.st = 0;
  }

  /** Effort du ressort ou de la charge, dans le sens de la sortie de tige. */
  private load(e: Elem, c: Circuit) { const d = e.part.f.cyl!.spring; return d === 'back' ? -SPRING * c.s : d === 'out' ? SPRING * c.s : 0; }
  private areas(e: Elem): [number, number] { return [1, e.part.f.cyl!.even ? 1 : ROD]; }

  /** Morceau de caractéristique correspondant aux pressions trouvées. */
  private pick(e: Elem, x: number[], tol: number, c: Circuit): number {
    const at = (i: number) => (i < 0 ? 0 : x[i]), a = at(e.a), b = at(e.b), past = (d: number, on: boolean) => d > (on ? -tol : tol);
    switch (e.k) {
      case 'pass': return 1;
      case 'one': return Number(past(a - b, e.st === 1));
      case 'limit': return Number(past(a - b - e.bar, e.st === 1));
      case 'src': {
        if (!past(e.bar - a, e.st > 0)) return 0;
        if (e.c < 0) return 1;
        // Sans arrivée d'huile, la pompe ne débite rien.
        const want = e.g * (e.bar - a), got = PASS.oil * (at(e.c) + 0.01 * c.s);
        return Math.abs(want - got) < tol && e.st ? e.st : want <= got ? 1 : 2;
      }
      // Fermé, en régulation (2), grand ouvert (1) : on ne saute pas l'étape du milieu.
      case 'seq': {
        if (!past(a - e.bar, e.st > 0) || !past(a - b, e.st > 0)) return 0;
        const d = e.g * (a - b) - G_SET * (a - e.bar);
        return !e.st || d > tol ? 2 : d < -tol ? 1 : e.st;
      }
      case 'reduce': {
        const d = e.g * (a - b) - Math.max(0, G_SET * (e.bar - b));
        if (e.st === 1) return d > tol ? 2 : 1;
        if (!e.st) return a < b - tol ? 1 : e.bar - b > tol ? 2 : 0;
        return d < -tol ? 1 : e.bar - b < -tol ? 0 : 2;
      }
      case 'auto': {
        const o = at(e.c), is = e.part.f.auto!.is;
        // `a` et `b` : les deux entrées, ou l'alimentation et l'utilisation d'un échappement rapide.
        const d = is === 'quick' ? a - o : a - b;
        if (Math.abs(d) <= 10 * tol) return e.st;
        return is === 'and' ? (d < 0 ? 1 : 2) : d > 0 ? 1 : 2;
      }
      case 'cyl': {
        const [A, B] = this.areas(e), net = A * a - B * b + this.load(e, c), dry = DRY * c.s, x1 = e.part.at;
        if (x1 < 1 && past(net - dry, e.st > 0)) return 1;
        if (x1 > 0 && past(-net - dry, e.st < 0)) return -1;
        return 0;
      }
    }
  }

  /** Ajoute l'organe au bilan de débit de ses nœuds. */
  private stamp(e: Elem, A: Float64Array[], n: number, c: Circuit) {
    if (!e.st) return;
    const flow = (from: number, to: number, k: [number, number][], k0: number) => {
      for (const [i, g] of k) if (i >= 0) { if (from >= 0) A[from][i] += g; if (to >= 0) A[to][i] -= g; }
      if (from >= 0) A[from][n] -= k0;
      if (to >= 0) A[to][n] += k0;
    };
    const pass = (a: number, b: number, g: number) => flow(a, b, [[a, g], [b, -g]], 0);
    switch (e.k) {
      case 'pass': case 'one': pass(e.a, e.b, e.g); break;
      case 'limit': flow(e.a, e.b, [[e.a, e.g], [e.b, -e.g]], -e.g * e.bar); break;
      case 'src':
        if (e.st === 1) flow(e.c, e.a, [[e.a, -e.g]], e.g * e.bar); else flow(e.c, e.a, [[e.c, PASS.oil]], PASS.oil * 0.01 * c.s);
        break;
      case 'seq': if (e.st === 1) pass(e.a, e.b, e.g); else flow(e.a, e.b, [[e.a, G_SET]], -G_SET * e.bar); break;
      case 'reduce': if (e.st === 1) pass(e.a, e.b, e.g); else flow(e.a, e.b, [[e.b, -G_SET]], G_SET * e.bar); break;
      case 'auto':
        if (e.part.f.auto!.is === 'quick') { if (e.st === 1) pass(e.a, e.c, e.g); else pass(e.c, e.b, e.g); } else pass(e.st === 1 ? e.a : e.b, e.c, e.g);
        break;
      case 'cyl': {
        const [S, R] = this.areas(e), f = (this.load(e, c) - e.st * DRY * c.s) / DRAG;
        flow(e.a, -1, [[e.a, (S * S) / DRAG], [e.b, (-S * R) / DRAG]], S * f);
        flow(-1, e.b, [[e.a, (S * R) / DRAG], [e.b, (-R * R) / DRAG]], R * f);
      }
    }
  }

  /** Déplace les vérins du circuit. Vrai si l'un d'eux bouge. */
  private move(c: Circuit, dt: number) {
    let moving = false;
    for (const e of c.elems) if (e.k === 'cyl' && e.st) {
      const at = (i: number) => (i < 0 ? 0 : this.p[c.nodes[i]]), [S, R] = this.areas(e);
      const v = (S * at(e.a) - R * at(e.b) + this.load(e, c) - e.st * DRY * c.s) / DRAG, k = Math.abs(v) / (V_REF[c.kind] * c.s);
      if (k < 1e-6) continue;
      moving = true;
      e.part.at = Math.min(1, Math.max(0, e.part.at + e.st * V_MAX * Math.sqrt(k) * dt));
    }
    return moving;
  }

  /** Capteurs de position et contacts de pression. Vrai si l'un d'eux a changé. */
  private feel() {
    let changed = false;
    const set = (tag: string, v: boolean) => { if (tag && this.sense.get(tag) !== Number(v)) { this.sense.set(tag, Number(v)); changed = true; } };
    for (const q of this.parts) {
      const { cyl, read } = q.f;
      if (cyl?.ends) { set(q.tags[cyl.ends[0]], q.at <= END); set(q.tags[cyl.ends[1]], q.at >= 1 - END); }
      if (read?.sw) {
        const tag = normTag(q.x.s.tag), p = this.at(q, read.t), lim = settingOf(q.x), on = this.sense.get(tag) === 1;
        // Le contact retombe un peu en dessous de la valeur qui l'a fait basculer.
        set(tag, lim < 0 ? p <= lim * (on ? 0.8 : 1) : p >= lim * (on ? 0.9 : 1) - 1e-6 && p > 0);
      } else if (read && q.x.def.params && q.x.s.tag) this.gauge.set(normTag(q.x.s.tag), Math.max(0, Math.min(1, this.at(q, read.t) / settingOf(q.x))));
    }
    return changed;
  }

  private render() {
    const f: FluidFrame = { moves: new Map(), readings: new Map(), motors: new Map(), wires: new Map(), timers: new Map(), warnings: [] };
    for (const q of this.parts) {
      const { x, f: d, name } = q, id = x.s.id, { valve, cyl, read, motor, src, info } = d;
      if (valve && q.pos) f.moves.set(id, q.pos === 2 ? -1 : 1);
      if (valve?.delay && q.hot[0] && !q.pos) f.timers.set(id, Math.max(0, this.delay(q) - (this.now - q.since)));
      if (q.hot[0] && q.hot[1] && valve?.l?.sol !== undefined) f.warnings.push(`${name} : les deux bobines sont alimentées en même temps.`);
      if (cyl) {
        f.moves.set(id, cyl.spring === 'out' ? q.at - 1 : q.at);
        if (cyl.turn) f.readings.set(id, `${Math.round(q.at * cyl.turn)}°`);
      }
      const say = info && (cyl ? (q.at <= END ? info[0] : q.at >= 1 - END ? info[1] : '') : info[q.pos ? 1 : 0]);
      if (say) f.readings.set(id, say);
      if (read) {
        const p = this.at(q, read.t) - (read.d === undefined ? 0 : this.at(q, read.d));
        f.readings.set(id, read.cup ? (p <= -0.3 ? 'Pièce tenue' : 'Pièce libre') : bars(Math.max(p, -0.9)));
      }
      if (motor) {
        const dp = this.at(q, motor.a) - this.at(q, motor.b), dir = Math.abs(dp) < 0.01 * (q.c?.s ?? 6) || (dp < 0 && !motor.both) ? 0 : dp > 0 ? 1 : -1;
        if (dir) f.motors.set(id, { dir, info: motor.both ? (dir > 0 ? 'Sens 1' : 'Sens 2') : 'En marche' });
      }
      if (src?.spin && q.pos) f.motors.set(id, { dir: 1, info: 'En marche' });
      if (q.back) f.warnings.push(`${name} tourne à l'envers : croisez deux phases de ${x.s.params?.marks?.[src!.mot!]}.`);
      if (src && q.pos && src.in !== undefined && this.at(q, src.in) < -0.009 * (q.c?.s ?? 100)) f.warnings.push(`${name} : aspiration non reliée au réservoir.`);
      else if (src?.fixed && q.pos && this.at(q, src.t) >= 0.98 * settingOf(x)) f.warnings.push(`${name} : pression maximale atteinte. Ajoutez un limiteur de pression.`);
    }
    for (const [id, n] of this.pipes) {
      const p = n < 0 ? 0 : this.p[n], s = this.byNode.get(n)?.s ?? 6;
      f.wires.set(id, n < 0 ? 'ref' : p >= 0.03 * s || p <= -0.1 ? 'live' : 'off');
    }
    this.frame = f;
  }
}

/** Résolution d'un système linéaire (élimination de Gauss). La dernière colonne porte le second membre. */
function eliminate(A: Float64Array[], n: number): number[] {
  for (let c = 0; c < n; c++) {
    let m = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[m][c])) m = r;
    [A[c], A[m]] = [A[m], A[c]];
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      if (f) for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let v = A[i][n];
    for (let k = i + 1; k < n; k++) v -= A[i][k] * x[k];
    x[i] = v / A[i][i];
  }
  return x;
}
