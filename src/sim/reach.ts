import type { Part } from '../ino/board';
import type { Netlist, NetSym, UnionFind } from '../model/netlist';

/** État d'un appareil au dernier calcul du schéma. */
export interface State { on(x: NetSym): boolean; at(x: NetSym): number; says(x: NetSym): string; volts(x: NetSym, t: number): number }

/** Qui touche quoi autour d'une carte : appareils raccordés à une broche, et broches qui agissent l'une sur l'autre. Cela ne change pas pendant la simulation. */
export class Reach {
  /** Bornes reliées dans un appareil ou par un bornier comptent pour un seul point. */
  private uf: UnionFind;
  private rails = new Set<number>();
  private touch = new Map<number, [NetSym, number][]>();
  private near = new Map<string, Part[]>();
  private groups?: UnionFind;

  constructor(private net: Netlist, private state: State) {
    const uf = this.uf = net.uf.clone();
    for (const x of net.syms) for (const c of x.def.sim?.contacts ?? []) if (c.ch === -1 || (!x.def.sim!.by && c.nc && !c.z)) uf.union(x.nodes[c.a], x.nodes[c.b]);
    this.rails = rails(net.syms, (n) => uf.find(n));
    for (const x of net.syms) x.nodes.forEach((n, t) => { const r = uf.find(n); this.touch.set(r, [...(this.touch.get(r) ?? []), [x, t]]); });
  }

  /** Appareils raccordés à la borne `t`, directement, à travers une résistance ou un convertisseur de niveaux. */
  parts(x: NetSym, t: number): Part[] {
    const k = `${x.s.id}:${t}`, known = this.near.get(k);
    if (known) return known;
    const { uf, rails, state } = this, out: Part[] = [], start = uf.find(x.nodes[t]), seen = new Set([start]);
    for (let ring: [number, boolean][] = rails.has(start) ? [] : [[start, false]]; ring.length;) {
      const next: [number, boolean][] = [];
      for (const [r, far] of ring) for (const [y, i] of this.touch.get(r) ?? []) {
        if (y === x) continue;
        const sim = y.def.sim, go = (j: number, f: boolean) => { const q = uf.find(y.nodes[j]); if (!seen.has(q) && !rails.has(q)) { seen.add(q); next.push([q, f]); } };
        if (sim?.role === 'passive' && y.nodes.length === 2) { go(1 - i, true); continue; }
        for (const b of sim?.beats ?? []) if (b.from === i && b.to.length === 1) go(b.to[0], far);
        out.push({
          id: y.s.id, tag: y.s.tag || y.def.name, kind: y.def.id, n: y.def.terms[i].n, far,
          get on() { return state.on(y); }, get at() { return state.at(y); }, get says() { return state.says(y); },
          volts: (n) => { const j = y.def.terms.findIndex((q) => q.n === n); return j < 0 ? 0 : state.volts(y, j); },
          next: (n) => { const j = y.def.terms.findIndex((q) => q.n === n); return j < 0 ? [] : this.parts(y, j); },
        });
      }
      ring = next;
    }
    this.near.set(k, out);
    return out;
  }
  /** Changer la borne `a` peut-il changer la borne `b` ? Les alimentations séparent les circuits. */
  linked(x: NetSym, a: number, b: number): boolean {
    if (!this.groups) {
      const g = this.groups = this.uf.clone(), { rails, uf } = this;
      for (const y of this.net.syms) {
        const free = y.def.sim?.gpio || y.def.cat === 'plan' ? [] : y.nodes.filter((n) => !rails.has(uf.find(n)));
        for (const n of free.slice(1)) g.union(free[0], n);
      }
    }
    return this.groups.find(x.nodes[a]) === this.groups.find(x.nodes[b]);
  }
}
/** Points tenus par une alimentation. */
export const rails = (syms: NetSym[], find: (n: number) => number) => new Set(syms.flatMap((x) => {
  const sim = x.def.sim;
  return [...(sim?.src ?? []).map((s) => s.t), ...[...(sim?.sec ? [sim.sec] : []), ...(sim?.rails ?? [])].flatMap((s) => [s.p, s.m])].filter((t) => t >= 0).map((t) => find(x.nodes[t]));
}));
