import { Board, type Model, type Part, type Port, type Wires } from '../ino/board';
import { build, natives, type Result } from '../ino/sketch';
import { Vm } from '../ino/vm';
import { readable } from '../ino/format';
import { inspect } from '../ino/inspect';
import type { Device } from '../plc/io';
import type { CodePart, Program } from '../plc/types';

const MODEL: Record<string, Model> = { 'mcu-uno': 'uno', 'mcu-nano': 'nano', 'mcu-c3': 'c3', 'mcu-s3': 's3', 'mcu-s3m': 's3m' };
export const modelOf = (dev?: Device): Model => MODEL[dev?.head?.def.id ?? ''] ?? 'uno';
/** Numéro d'une broche dans le programme : D13 est la broche 13, A0 la broche 14, GPIO4 la broche 4. */
export const pinNo = (a: string) => Number(a.replace(/^\D+/, '')) + (a[0] === 'A' ? 14 : 0);

/** Ce que la simulation du schéma donne à une carte. Les broches y sont désignées par leur borne. */
export interface Bench {
  /** Niveau d'une borne, ou sa tension mesurée par la carte (`num`). */
  read(id: string, t: number, num: boolean): number;
  parts(id: string, t: number): Part[];
  linked(id: string, a: number, b: number): boolean;
  beat(id: string, t: number): Port | undefined;
}
export interface Say { msg: string; line: number }
/** Liaison série : sa vitesse, et ce que le croquis y a écrit. `count` : nombre de caractères envoyés depuis le début. */
export interface Wire { baud: number; text: string; count: number }
/** Croquis en cours : ce que montre son éditeur. */
export interface CodeLive {
  /** Ce qui l'a arrêté. */
  fault?: Say;
  hints: Say[];
  serial?: Wire;
  /** Autres liaisons série ouvertes par le croquis : module Bluetooth, RS485… */
  links: (Wire & { id: number; name: string })[];
  /** Envoie un texte au croquis par la liaison série, ou par l'une des autres. */
  send(text: string, link?: number): void;
  /** Variables globales, avec leur valeur. */
  values(): { n: string; v: string }[];
}

/** Carte qui exécute un croquis. */
export class Card {
  run = false;
  readonly code: Result;
  readonly board: Board;
  readonly live: CodeLive;
  private vm?: Vm<Board>;
  private t0 = 0;
  /** Le croquis attend que le schéma soit recalculé. */
  private held = false;
  private pin = new Map<number, number>();

  constructor(readonly prog: Program, readonly dev: Device, part: CodePart, bench: Bench, force: Map<string, number>) {
    const id = dev.head!.s.id, model = modelOf(dev), at = new Map(dev.points.map((q) => [pinNo(q.a), q.t])), max = dev.head!.def.sim!.gpio!.max > 4 ? 1023 : 4095;
    for (const [n, t] of at) this.pin.set(t, n);
    const wires: Wires = {
      level: (n) => { const t = at.get(n); if (t === undefined) return 0; const f = force.get(`${id}:${t}`); return f === undefined ? bench.read(id, t, false) : Number(this.reads(t) ? f > max * 0.6 : f > 0); },
      volts: (n) => { const t = at.get(n); return t === undefined ? 0 : (force.get(`${id}:${t}`) ?? bench.read(id, t, true)) / max; },
      parts: (n) => { const t = at.get(n); return t === undefined ? [] : bench.parts(id, t); },
      linked: (a, b) => { const x = at.get(a), y = at.get(b); return x !== undefined && y !== undefined && bench.linked(id, x, y); },
      beat: (n) => { const t = at.get(n); return t === undefined ? undefined : bench.beat(id, t); },
    };
    this.code = build(part.text, model);
    this.board = new Board(model, wires);
    if (this.code.code) this.vm = new Vm(this.code.code, natives, this.board);
    const card = this;
    // Un texte déjà mis en forme n'est pas refait à chaque image.
    const seen = new Map<unknown, { count: number; text: string }>(), show = (u: { baud: number; count: number; log: string }): Wire => {
      let s = seen.get(u);
      if (s?.count !== u.count) seen.set(u, s = { count: u.count, text: u.count ? readable(u.log) : '' });
      return { baud: u.baud, ...s! };
    };
    this.live = {
      get fault() { return card.fault; },
      get hints() { return [...(card.vm ? card.code.missing.map((x) => ({ msg: `La bibliothèque ${x.name} n’est pas simulée`, line: x.line })) : []), ...(card.vm?.hints.values() ?? [])]; },
      get serial() { const u = card.board.usb; return u && show(u); },
      get links() { return card.board.links.map((l) => ({ id: l.id, name: l.name, ...show(l.u) })); },
      send(text, link) { const u = link === undefined ? card.board.usb : card.board.links.find((l) => l.id === link)?.u; if (u) for (const c of new TextEncoder().encode(text)) u.input.push(c); },
      values: () => (card.vm ? inspect(card.vm) : []),
    };
  }
  /** Erreur du croquis, avant ou pendant son exécution. */
  get fault(): Say | undefined { return this.vm ? this.vm.fault : this.code.missing.length ? { msg: `La bibliothèque ${this.code.missing[0].name} n’est pas simulée : ce croquis s’exporte, mais ne s’exécute pas ici`, line: this.code.missing[0].line } : this.code.errors[0]; }
  port(t: number): Port { const n = this.run ? this.pin.get(t) : undefined; return (n === undefined ? undefined : this.board.seen(n)) ?? { m: 'in', v: 0 }; }
  uses(t: number) { const n = this.pin.get(t); return n !== undefined && this.board.ports.has(n); }
  /** Broche dont le croquis mesure la tension. */
  reads(t: number) { const n = this.pin.get(t); return n !== undefined && !!this.board.inputs.get(n); }
  reset() { this.run = this.held = false; this.board.reset(); this.vm?.reset(); }

  /** Avance jusqu'à l'instant `now` (ms). Vrai si le schéma doit être recalculé. */
  scan(now: number, on: boolean): boolean {
    if (on !== this.run) { this.reset(); this.run = on; this.t0 = this.board.t0 = now; if (!on) return true; }
    if (!on || !this.vm) return false;
    this.board.calm = false;
    return this.go(now);
  }
  /** Reprend un croquis qui attendait de lire une entrée. `calm` : il ne redemandera plus de calcul avant la prochaine tranche. */
  resume(now: number, calm: boolean): boolean {
    if (!this.held) return false;
    this.board.calm = calm;
    return this.go(now);
  }
  private go(now: number): boolean {
    const m = this.vm!, b = this.board;
    for (;;) {
      b.poll(m);
      m.run((now - this.t0) * 1000);
      this.held = m.sync;
      if (b.settle(m)) return true;
      if (!m.sync) return false;
    }
  }
}
