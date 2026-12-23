import type { Project, Range } from '../model/types';
import { compile, reads, writes } from '../plc/compile';
import { deviceFor, devices, type Device, type Point } from '../plc/io';
import { isBit, zoneOf } from '../plc/expr';
import { isSystem, Machine } from '../plc/machine';
import type { Program } from '../plc/types';

/** Valeur numérique de la pleine échelle d'une voie analogique d'automate : 10 V ou 20 mA. */
export const FULL = 27648;
/** Mot lu par une entrée analogique : tension en volts, ou courant en ampères. `both` : la voie admet aussi les valeurs négatives. */
export function toWord(v: number, r: Range, both: boolean): number {
  if (r === 'I4' && v < 0.001185) return 32767; // fil coupé
  const n = Math.round((r === 'U' ? v / 10 : r === 'I' ? v / 0.02 : (v - 0.004) / 0.016) * FULL);
  return n > 32511 ? 32767 : r !== 'U' ? (n < -4864 ? -32768 : n) : both ? (n < -32512 ? -32768 : n) : Math.max(0, n);
}
/** Tension (V) ou courant (A) d'une sortie analogique. */
export const fromWord = (n: number, r: Range) => { const k = Math.max(-32512, Math.min(32511, n)) / FULL; return r === 'U' ? k * 10 : Math.max(0, r === 'I' ? k * 0.02 : 0.004 + k * 0.016); };

/**
 * Broche commandée par un programme. `m` : entrée, entrée tirée au + (`up`) ou au 0 V (`down`), sortie ; `v` : niveau de la sortie, de 0 à 1 ;
 * entre les deux, des impulsions. `deg` : angle d'un servomoteur ; `hz` : fréquence d'un son.
 */
export interface Drive { m: 'in' | 'up' | 'down' | 'out'; v: number; deg?: number; hz?: number }
/** Programme en cours : ce que montre son éditeur. */
export interface Live { run: boolean; get(a: string): number }
/** Voie d'un programme : `a` est son adresse dans le programme, `A0:n` pour une broche lue comme un nombre. */
interface Chan { q: Point; k: string; a: string; num: boolean }
interface Unit { prog: Program; dev: Device; box: Machine; run: boolean; ins: Chan[]; outs: Chan[]; ports: Map<string, Drive> }

/** Exécute les programmes du projet et fait le lien avec le schéma : bornes d'entrée lues, sorties et broches commandées. */
export class ProgSim {
  readonly units: Unit[] = [];
  readonly live = new Map<string, Live>();
  /** Entrées réglées au doigt, faute d'être raccordées. */
  readonly force = new Map<string, number>();
  /** Appareil de chaque module, avec ou sans programme. */
  private home = new Map<string, Device>();
  private driven = new Map<string, Unit>();
  private used = new Set<string>();

  /** `read` : niveau d'une entrée ; `fed` : l'unité centrale ou la carte est-elle alimentée ? */
  constructor(p: Project, private read: (id: string, t: number, num: boolean) => number, private fed: (id: string) => boolean) {
    const list = devices(p);
    for (const d of list) for (const s of d.syms) this.home.set(s.s.id, d);
    for (const prog of p.progs ?? []) {
      const dev = deviceFor(list, prog.dev);
      if (!dev || this.units.some((u) => u.dev === dev)) continue;
      const code = compile(prog), body = code.blocks.flatMap((b) => b.body), wr = writes(body), rd = reads(body), board = dev.kind === 'board';
      if (!body.length) continue;
      const chan = (q: Point, a: string): Chan => ({ q, a, k: `${q.id}:${q.t}`, num: board ? a.endsWith(':n') : !!q.num });
      const of = (dir: 'in' | 'out', s: Set<string>, not?: Set<string>) => dev.points.flatMap((q) => (board ? [q.a, `${q.a}:n`].filter((a) => s.has(a) && !not?.has(q.a) && !not?.has(`${q.a}:n`)).map((a) => chan(q, a)) : q.dir === dir ? [chan(q, q.a)] : []));
      const u: Unit = { prog, dev, box: new Machine(code), run: false, ins: of('in', rd, wr), outs: of('out', wr), ports: new Map() };
      this.units.push(u);
      for (const s of dev.syms) this.driven.set(s.s.id, u);
      for (const c of [...u.ins, ...u.outs]) if (rd.has(c.a) || wr.has(c.a)) this.used.add(c.k);
      this.live.set(prog.id, { get run() { return u.run; }, get: (a) => u.box.get(a) });
      this.idle(u);
    }
  }
  /** Broches au repos : entrées, et sorties à 0. */
  private idle(u: Unit) {
    if (u.dev.kind !== 'board') return;
    for (const c of u.ins) u.ports.set(c.k, { m: !c.num && u.prog.vars[c.q.a]?.up ? 'up' : 'in', v: 0 });
    for (const c of u.outs) u.ports.set(c.k, { m: 'out', v: 0 });
  }
  /** Ce symbole obéit-il à un programme ? */
  drives(id: string) { return this.driven.has(id); }
  /** Cette borne sert-elle au programme ? */
  uses(id: string, t: number) { return this.used.has(`${id}:${t}`); }
  /** Est-elle lue comme un nombre ? */
  reads(id: string, t: number) { return !!this.driven.get(id)?.ins.some((c) => c.num && c.k === `${id}:${t}`); }
  /** Unité centrale d'un module, qui doit être alimentée pour qu'il fonctionne. */
  headOf(id: string) { return this.home.get(id)?.head?.s.id; }
  reset() { this.force.clear(); for (const u of this.units) { u.box.reset(); u.run = false; this.idle(u); } }

  /** État d'une sortie TOR, ou mot d'une sortie analogique ; `undefined` sans programme. */
  out(id: string, t: number): number | undefined {
    const u = this.driven.get(id), c = u?.outs.find((x) => x.k === `${id}:${t}`);
    return u && c ? (u.run ? u.box.get(c.a) : 0) : undefined;
  }
  /** Commande d'une broche ; `undefined` si aucun programme ne s'en occupe. */
  port(id: string, t: number): Drive | undefined { const u = this.driven.get(id); return u && ((u.run && u.ports.get(`${id}:${t}`)) || { m: 'in', v: 0 }); }

  /** Change au doigt un bit de mémoire. */
  poke(prog: string, a: string): boolean {
    const u = this.units.find((x) => x.prog.id === prog);
    if (!u?.run || !isBit(a) || zoneOf(a) !== 'M' || isSystem(a)) return false;
    u.box.set(a, u.box.get(a) ? 0 : 1);
    return true;
  }
  /** Un cycle de tous les programmes. Vrai si une sortie a changé. */
  scan(now: number): boolean {
    let changed = false;
    for (const u of this.units) {
      const on = !u.dev.head || this.fed(u.dev.head.s.id);
      if (on !== u.run) { u.run = on; u.box.reset(); this.idle(u); changed = true; }
      if (!on) continue;
      const was = u.outs.map((c) => u.box.get(c.a));
      for (const c of u.ins) {
        const v = this.force.get(c.k) ?? this.read(c.q.id, c.q.t, c.num);
        u.box.set(c.a, !c.num && u.prog.vars[c.q.a]?.up ? Number(!v) : v);
      }
      u.box.scan(now);
      u.outs.forEach((c, i) => {
        const v = u.box.get(c.a);
        if (v === was[i]) return;
        changed = true;
        if (u.dev.kind === 'board') u.ports.set(c.k, { m: 'out', v: c.num ? v / 255 : v });
      });
    }
    return changed;
  }
}
