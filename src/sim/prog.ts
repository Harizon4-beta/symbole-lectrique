import type { Project, Range } from '../model/types';
import { compile, reads, writes } from '../plc/compile';
import { deviceFor, devices, type Device, type Point } from '../plc/io';
import { isBit, zoneOf } from '../plc/expr';
import { isSystem, Machine } from '../plc/machine';
import type { Program } from '../plc/types';
import type { Port, Screen } from '../ino/board';
import { Card, type Bench, type CodeLive } from './card';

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

/** Broche commandée par un programme : entrée, entrée tirée au + (`up`) ou au 0 V (`down`), sortie. */
export type Drive = Port;
/** Programme en cours : ce que montre son éditeur. `code` : pour un croquis Arduino. */
export interface Live { run: boolean; get(a: string): number; code?: CodeLive }
/** Voie d'un programme : `a` est son adresse dans le programme, `A0:n` pour une broche lue comme un nombre. */
interface Chan { q: Point; k: string; a: string; num: boolean }
interface Unit { prog: Program; dev: Device; box: Machine; run: boolean; ins: Chan[]; outs: Chan[]; ports: Map<string, Drive> }

/** Exécute les programmes du projet et fait le lien avec le schéma : bornes d'entrée lues, sorties et broches commandées. */
export class ProgSim {
  readonly units: Unit[] = [];
  /** Cartes qui exécutent un croquis. */
  readonly cards: Card[] = [];
  readonly live = new Map<string, Live>();
  /** Entrées réglées au doigt, faute d'être raccordées. */
  readonly force = new Map<string, number>();
  /** Appareil de chaque module, avec ou sans programme. */
  private home = new Map<string, Device>();
  private driven = new Map<string, Unit>();
  private used = new Set<string>();
  private card = new Map<string, Card>();

  /** `fed` : l'unité centrale ou la carte est-elle alimentée ? */
  constructor(p: Project, private bench: Bench, private fed: (id: string) => boolean) {
    const list = devices(p);
    for (const d of list) for (const s of d.syms) this.home.set(s.s.id, d);
    for (const prog of p.progs ?? []) {
      const dev = deviceFor(list, prog.dev), text = prog.parts.find((x) => x.k === 'code');
      if (!dev || this.units.some((u) => u.dev === dev) || this.cards.some((c) => c.dev === dev)) continue;
      if (text?.k === 'code') {
        if (dev.kind !== 'board' || !text.text.trim()) continue;
        const c = new Card(prog, dev, text, bench, this.force);
        this.cards.push(c); this.card.set(dev.head!.s.id, c);
        this.live.set(prog.id, { get run() { return c.run; }, get: () => 0, code: c.live });
        continue;
      }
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
  drives(id: string) { return this.driven.has(id) || this.card.has(id); }
  /** Cette borne sert-elle au programme ? */
  uses(id: string, t: number) { return this.used.has(`${id}:${t}`) || !!this.card.get(id)?.uses(t); }
  /** Est-elle lue comme un nombre ? */
  reads(id: string, t: number) { return !!this.card.get(id)?.reads(t) || !!this.driven.get(id)?.ins.some((c) => c.num && c.k === `${id}:${t}`); }
  /** Unité centrale d'un module, qui doit être alimentée pour qu'il fonctionne. */
  headOf(id: string) { return this.home.get(id)?.head?.s.id; }
  reset() { this.force.clear(); for (const c of this.cards) c.reset(); for (const u of this.units) { u.box.reset(); u.run = false; this.idle(u); } }

  /** État d'une sortie TOR, ou mot d'une sortie analogique ; `undefined` sans programme. */
  out(id: string, t: number): number | undefined {
    const u = this.driven.get(id), c = u?.outs.find((x) => x.k === `${id}:${t}`);
    return u && c ? (u.run ? u.box.get(c.a) : 0) : undefined;
  }
  /** Commande d'une broche ; `undefined` si aucun programme ne s'en occupe. */
  port(id: string, t: number): Drive | undefined { const c = this.card.get(id), u = this.driven.get(id); return c ? c.port(t) : u && ((u.run && u.ports.get(`${id}:${t}`)) || { m: 'in', v: 0 }); }

  /** Change au doigt un bit de mémoire. */
  poke(prog: string, a: string): boolean {
    const u = this.units.find((x) => x.prog.id === prog);
    if (!u?.run || !isBit(a) || zoneOf(a) !== 'M' || isSystem(a)) return false;
    u.box.set(a, u.box.get(a) ? 0 : 1);
    return true;
  }
  get any() { return this.units.length + this.cards.length > 0; }
  /** Bornes d'un module qu'un croquis commande à travers une liaison de données. */
  outs(id: string): Map<string, Drive> | undefined { for (const c of this.cards) { const l = c.run && c.board.outs.get(id); if (l) return l; } return undefined; }
  /** Images des écrans. */
  screens(): Map<string, Screen> { return new Map(this.cards.flatMap((c) => (c.run ? [...c.board.screens] : []))); }
  /** Change quand un écran ou un message change. */
  get rev() { return this.cards.reduce((n, c) => n + c.board.rev + c.live.hints.length + (c.fault ? 1 : 0), 0); }
  /** Erreurs et conseils des croquis. */
  notes(): string[] { return this.cards.flatMap((c) => [...(c.fault && c.run ? [`${c.dev.tag}, ligne ${c.fault.line} : ${c.fault.msg}.`] : []), ...(c.run ? c.live.hints.map((h) => `${c.dev.tag}, ligne ${h.line} : ${h.msg}.`) : [])]); }
  /** Reprend les croquis qui attendaient un calcul du schéma. Vrai s'il en faut un autre. */
  resume(now: number, calm: boolean): boolean { return this.cards.map((c) => c.resume(now, calm)).some(Boolean); }
  /** Un cycle de tous les programmes. Vrai si une sortie a changé. */
  scan(now: number): boolean {
    let changed = this.cards.map((c) => c.scan(now, this.fed(c.dev.head!.s.id))).some(Boolean);
    for (const u of this.units) {
      const on = !u.dev.head || this.fed(u.dev.head.s.id);
      if (on !== u.run) { u.run = on; u.box.reset(); this.idle(u); changed = true; }
      if (!on) continue;
      const was = u.outs.map((c) => u.box.get(c.a));
      for (const c of u.ins) {
        const v = this.force.get(c.k) ?? this.bench.read(c.q.id, c.q.t, c.num);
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
