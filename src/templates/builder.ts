import type { Folio, Project, Pt, SymInst, Wire, WireColor } from '../model/types';
import { termPositions, uid } from '../model/geom';
import { route, simplify } from '../model/routing';
import { getDef } from '../symbols/registry';

export const emptyFolio = (title: string): Folio => ({ id: uid(), title, syms: [], wires: [], texts: [], frames: [] });
export function emptyProject(name: string, format: Project['format'] = 'A4', now = Date.now()): Project {
  const d = new Date(now);
  const date = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  return {
    v: 1, id: uid(), name, format, meta: { client: '', author: '', company: '', number: '', date, rev: 'A' },
    opts: { nums: false, refs: true, terms: true }, folios: [emptyFolio('Folio 1')], custom: {}, created: now, updated: now,
  };
}

type End = [string, number] | Pt;
/** Petit langage de description pour écrire les modèles de schémas. */
export class Builder {
  p: Project;
  f!: Folio;
  constructor(name: string, format: Project['format'] = 'A4') { this.p = emptyProject(name, format); this.p.folios = []; }
  folio(title: string) { this.f = emptyFolio(title); this.p.folios.push(this.f); return this; }
  s(def: string, x: number, y: number, tag: string, o: Partial<SymInst> = {}): string {
    const s: SymInst = { id: uid(), def, x, y, rot: 0, tag, ...o };
    this.f.syms.push(s);
    return s.id;
  }
  private at(e: End) {
    if (!Array.isArray(e)) return { ...e, dir: undefined };
    const s = this.f.syms.find((x) => x.id === e[0])!;
    return termPositions(getDef(this.p, s.def), s)[e[1]];
  }
  w(color: WireColor, a: End, b: End, ...via: [number, number][]) {
    const p = this.at(a), q = this.at(b);
    const pts = via.length ? simplify([{ x: p.x, y: p.y }, ...via.map(([x, y]) => ({ x, y })), { x: q.x, y: q.y }]) : route({ x: p.x, y: p.y }, { x: q.x, y: q.y }, p.dir, q.dir);
    const w: Wire = { id: uid(), pts, color };
    this.f.wires.push(w);
    return this;
  }
  /** Déplace tout le folio en cours. */
  shift(dx: number, dy: number) {
    for (const s of this.f.syms) { s.x += dx; s.y += dy; }
    for (const w of this.f.wires) w.pts = w.pts.map((q) => ({ x: q.x + dx, y: q.y + dy }));
    return this;
  }
  /** Relie n pôles consécutifs. */
  poles(color: WireColor | WireColor[], a: string, ia: number, b: string, ib: number, n = 3) {
    for (let i = 0; i < n; i++) this.w(Array.isArray(color) ? color[i] : color, [a, ia + i], [b, ib + i]);
    return this;
  }
}
export const pt = (x: number, y: number): Pt => ({ x, y });
