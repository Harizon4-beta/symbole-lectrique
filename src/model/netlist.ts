import type { Folio, Project, Pt, SymbolDef, SymInst, Wire } from './types';
import { onSeg, termPositions, type TermPos } from './geom';
import { getDef } from '../symbols/registry';

export class UnionFind {
  p: number[] = [];
  make() { this.p.push(this.p.length); return this.p.length - 1; }
  find(i: number): number {
    while (this.p[i] !== i) { this.p[i] = this.p[this.p[i]]; i = this.p[i]; }
    return i;
  }
  union(a: number, b: number) { const x = this.find(a), y = this.find(b); if (x !== y) this.p[y] = x; }
  clone() { const u = new UnionFind(); u.p = this.p.slice(); return u; }
}

export const normTag = (t: string) => t.trim().replace(/^-/, '').toUpperCase();

export interface NetSym { s: SymInst; def: SymbolDef; folio: number; terms: TermPos[]; nodes: number[] }
export interface Netlist {
  uf: UnionFind;
  syms: NetSym[];
  /** nœud (racine) par identifiant de fil */
  wires: Map<string, number>;
  /** points de jonction à dessiner, par folio */
  dots: Pt[][];
  /** nombre de fils ou de bornes en contact avec chaque borne */
  links: Map<string, number>;
  /** extrémités de fils libres, par folio */
  loose: { folio: number; wire: string; p: Pt }[];
}

const key = (p: Pt) => `${p.x},${p.y}`;

export function folioDots(def: (id: string) => SymbolDef, f: Folio): Pt[] {
  const terms = f.syms.flatMap((s) => termPositions(def(s.def), s));
  return junctions(f.wires, terms).dots;
}

/** Potentiels d'un seul folio, sans tenir compte des renvois : un numéro par fil et par borne (`symbole:borne`). */
export function folioNets(def: (id: string) => SymbolDef, f: Folio) {
  const uf = new UnionFind(), at = new Map<string, number>(), wire = new Map<string, number>();
  const node = (k: string) => { let n = at.get(k); if (n === undefined) { n = uf.make(); at.set(k, n); } return n; };
  const terms = f.syms.flatMap((s) => termPositions(def(s.def), s).map((t) => ({ x: t.x, y: t.y, id: `${s.id}:${t.i}` })));
  const term = new Map(terms.map((t) => [t.id, node(key(t))]));
  for (const w of f.wires) wire.set(w.id, uf.make());
  for (const [k, ids] of junctions(f.wires, terms).touch) for (const id of ids) uf.union(node(k), wire.get(id)!);
  const flat = (m: Map<string, number>) => new Map([...m].map(([k, n]) => [k, uf.find(n)]));
  return { wire: flat(wire), term: flat(term) };
}
export type FolioNets = ReturnType<typeof folioNets>;
/** Conduites d'air ou d'huile d'un folio : fils reliés à un orifice. */
export function pipesOf(def: (id: string) => SymbolDef, f: Folio): Set<string> {
  if (!f.syms.some((s) => def(s.def).sim?.fluid)) return new Set(f.wires.filter((w) => w.dash).map((w) => w.id));
  const n = folioNets(def, f), on = new Set(f.syms.flatMap((s) => def(s.def).terms.flatMap((t, i) => (t.fl ? [n.term.get(`${s.id}:${i}`)!] : []))));
  return new Set(f.wires.filter((w) => w.dash || on.has(n.wire.get(w.id)!)).map((w) => w.id));
}

function junctions(wires: Wire[], terms: Pt[]) {
  const probe = new Map<string, Pt>();
  for (const w of wires) { probe.set(key(w.pts[0]), w.pts[0]); probe.set(key(w.pts[w.pts.length - 1]), w.pts[w.pts.length - 1]); }
  for (const t of terms) probe.set(key(t), t);
  const termCount = new Map<string, number>();
  for (const t of terms) termCount.set(key(t), (termCount.get(key(t)) ?? 0) + 1);
  const dots: Pt[] = [];
  const touch = new Map<string, string[]>();
  for (const [k, p] of probe) {
    let arms = termCount.get(k) ?? 0;
    const ids: string[] = [];
    for (const w of wires) {
      const n = w.pts.length - 1;
      let hit = false;
      for (let i = 0; i < n && !hit; i++) hit = onSeg(p, w.pts[i], w.pts[i + 1]);
      if (!hit) continue;
      ids.push(w.id);
      const end = (w.pts[0].x === p.x && w.pts[0].y === p.y) || (w.pts[n].x === p.x && w.pts[n].y === p.y);
      arms += end ? 1 : 2;
    }
    touch.set(k, ids);
    if (arms >= 3 && ids.length) dots.push(p);
  }
  return { dots, touch, termCount };
}

export function buildNetlist(p: Project): Netlist {
  const uf = new UnionFind();
  const syms: NetSym[] = [];
  const wires = new Map<string, number>();
  const links = new Map<string, number>();
  const loose: Netlist['loose'] = [];
  const dots: Pt[][] = [];
  const named = new Map<string, number>();
  const join = (name: string, node: number) => {
    const n = normTag(name);
    if (!n) return;
    const prev = named.get(n);
    if (prev === undefined) named.set(n, node); else uf.union(prev, node);
  };
  p.folios.forEach((f, fi) => {
    const at = new Map<string, number>();
    const local: NetSym[] = f.syms.map((s) => {
      const def = getDef(p, s.def), terms = termPositions(def, s);
      const nodes = terms.map((t) => {
        const k = key(t);
        let n = at.get(k);
        if (n === undefined) { n = uf.make(); at.set(k, n); }
        return n;
      });
      if (def.sim?.link) nodes.forEach((n) => join(potential(s.tag, def), n));
      if (def.family === 'none' && def.sim?.src) terms.forEach((t, i) => join(t.n, nodes[i]));
      // Unité centrale répartie sur plusieurs folios : 1M reste une seule borne, même dessinée deux fois.
      if (def.sim?.plc?.part && s.tag) terms.forEach((t, i) => join(`${normTag(s.tag)}\n${t.n}`, nodes[i]));
      return { s, def, folio: fi, terms, nodes };
    });
    syms.push(...local);
    for (const w of f.wires) wires.set(w.id, uf.make());
    const j = junctions(f.wires, local.flatMap((l) => l.terms));
    dots.push(j.dots);
    for (const [k, ids] of j.touch) {
      const t = at.get(k);
      for (let i = 1; i < ids.length; i++) uf.union(wires.get(ids[0])!, wires.get(ids[i])!);
      if (t !== undefined && ids.length) uf.union(t, wires.get(ids[0])!);
    }
    for (const l of local) l.terms.forEach((t) => {
      const k = key(t);
      links.set(`${l.s.id}:${t.i}`, (j.touch.get(k)?.length ?? 0) + (j.termCount.get(k) ?? 1) - 1);
    });
    for (const w of f.wires) for (const e of [w.pts[0], w.pts[w.pts.length - 1]]) {
      const k = key(e);
      if (!at.has(k) && (j.touch.get(k)?.length ?? 0) < 2) loose.push({ folio: fi, wire: w.id, p: e });
    }
  });
  return { uf, syms, wires, dots, links, loose };
}

/** Nom d'un potentiel. Sans repère, il garde celui de son symbole : toutes les masses « GND » sont un seul et même fil. */
const potential = (tag: string, def: SymbolDef) => tag.trim() || (def.family === 'potential' && def.sim?.src && def.id !== 'pe' ? def.tag ?? '' : '');
/** Attribue un numéro ou un nom de potentiel à chaque équipotentielle. Une conduite n'est numérotée que si on le demande. */
export function nameNets(p: Project, net: Netlist): Map<number, string> {
  const names = new Map<number, string>(), pipes = new Set<number>();
  const root = (n: number) => net.uf.find(n);
  for (const { s, def, nodes, terms } of net.syms) {
    if (def.sim?.fluid) nodes.forEach((n) => pipes.add(root(n)));
    // Un renvoi de folio ne nomme pas le fil : il garde son numéro d'un folio à l'autre.
    else if (def.family === 'potential' && potential(s.tag, def) && !def.sim?.jump) nodes.forEach((n) => names.set(root(n), potential(s.tag, def)));
    else if (def.family === 'none' && def.sim?.src) terms.forEach((t, i) => names.set(root(nodes[i]), t.n));
  }
  const used = new Set<string>();
  for (const f of p.folios) for (const w of f.wires) if (w.num?.trim()) {
    const r = root(net.wires.get(w.id)!);
    if (!names.has(r)) { names.set(r, w.num.trim()); }
    used.add(w.num.trim());
  }
  let n = 1;
  for (const f of p.folios) {
    const order = [...f.wires].sort((a, b) => {
      const pa = topLeft(a), pb = topLeft(b);
      return pa.y - pb.y || pa.x - pb.x;
    });
    for (const w of order) {
      const r = root(net.wires.get(w.id)!);
      if (names.has(r) || pipes.has(r)) continue;
      while (used.has(String(n))) n++;
      names.set(r, String(n++));
    }
  }
  return names;
}
const topLeft = (w: Wire): Pt => w.pts.reduce((a, b) => (b.y < a.y || (b.y === a.y && b.x < a.x) ? b : a));
