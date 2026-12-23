import type { Dir, Folio, Project, Pt, Wire, WireColor } from '../model/types';
import { distToSeg, onSeg, same, snap, termPositions, uid } from '../model/geom';
import { folioNets, normTag, type FolioNets } from '../model/netlist';
import { branchOff, connect, obstaclesOf } from '../model/autoroute';
import { getDef } from '../symbols/registry';

/** Point d'accroche d'un fil : borne, fil existant ou point libre de la grille. */
export interface Anchor extends Pt { kind: 'term' | 'wire' | 'free'; dir?: Dir; sym?: string; i?: number; seg?: 'h' | 'v' }

export function findAnchor(p: Project, f: Folio, at: Pt, r: number): Anchor {
  let best: Anchor | null = null, bd = r;
  for (const s of f.syms) for (const t of termPositions(getDef(p, s.def), s)) {
    const d = Math.hypot(t.x - at.x, t.y - at.y);
    if (d < bd) { bd = d; best = { x: t.x, y: t.y, kind: 'term', dir: t.dir, sym: s.id, i: t.i }; }
  }
  if (best) return best;
  bd = r * 0.7;
  for (const w of f.wires) for (let i = 0; i < w.pts.length - 1; i++) {
    const a = w.pts[i], b = w.pts[i + 1], d = distToSeg(at, a, b);
    if (d >= bd) continue;
    bd = d;
    const v = a.x === b.x;
    const c = v ? { x: a.x, y: clamp(snap(at.y), a.y, b.y) } : { x: clamp(snap(at.x), a.x, b.x), y: a.y };
    best = { ...c, kind: 'wire', seg: v ? 'v' : 'h' };
  }
  return best ?? { x: snap(at.x), y: snap(at.y), kind: 'free' };
}
const clamp = (v: number, a: number, b: number) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), v));

/** Sens de départ d'un fil depuis une accroche, en regardant vers `to`. */
export function leave(a: Anchor, to: Pt): Dir | undefined {
  if (a.kind === 'term') return a.dir;
  if (a.kind === 'wire') return a.seg === 'v' ? (to.x === a.x ? undefined : to.x > a.x ? 'E' : 'W') : to.y === a.y ? undefined : to.y > a.y ? 'S' : 'N';
  return undefined;
}

/** Accroches voisines pour un faisceau de n pôles. */
function group(p: Project, f: Folio, a: Anchor, n: number, spread: number): Anchor[] {
  if (n === 1) return [a];
  if (a.kind === 'term') {
    const s = f.syms.find((x) => x.id === a.sym)!, horiz = a.dir === 'N' || a.dir === 'S';
    const same = termPositions(getDef(p, s.def), s).filter((t) => t.dir === a.dir && normTag(t.n) !== 'PE' && (horiz ? t.y === a.y : t.x === a.x)).sort((x, y) => (horiz ? x.x - y.x : x.y - y.y));
    const from = same.findIndex((t) => t.i === a.i);
    return same.slice(Math.max(0, from), Math.max(0, from) + n).map((t) => ({ x: t.x, y: t.y, kind: 'term', dir: t.dir, sym: s.id, i: t.i }));
  }
  const out: Anchor[] = [a];
  for (let i = 1; i < n; i++) {
    if (a.kind === 'free') { out.push({ ...a, x: a.x + 40 * i }); continue; }
    const v = a.seg === 'v', q = v ? { x: a.x + 40 * i, y: a.y + spread * i } : { x: a.x + spread * i, y: a.y + 40 * i };
    const hit = f.wires.some((w) => w.pts.some((b, j) => j < w.pts.length - 1 && (b.x === w.pts[j + 1].x) === v && onSeg(q, b, w.pts[j + 1])));
    if (!hit) break;
    out.push({ ...q, kind: 'wire', seg: a.seg });
  }
  return out;
}

const isPeTerm = (p: Project, f: Folio, a: Anchor) => {
  if (a.kind !== 'term') return false;
  const s = f.syms.find((x) => x.id === a.sym)!, d = getDef(p, s.def);
  return normTag(s.terms?.[a.i!] ?? d.terms[a.i!].n) === 'PE' || d.id === 'pe';
};

/** Potentiels auxquels une accroche appartient déjà. */
const netsAt = (f: Folio, nets: FolioNets, a: Anchor): number[] => [
  ...(a.kind === 'term' ? [nets.term.get(`${a.sym}:${a.i}`)!] : []),
  ...(a.kind === 'free' ? [] : f.wires.filter((w) => w.pts.some((q, i) => i < w.pts.length - 1 && onSeg(a, q, w.pts[i + 1]))).map((w) => nets.wire.get(w.id)!)),
];

/** Construit le ou les fils entre deux accroches, avec d'éventuels points de passage. */
export function buildWires(p: Project, f: Folio, from: Anchor, via: Pt[], to: Anchor, poles: number, color: WireColor): Wire[] {
  const def = (id: string) => getDef(p, id), nets = folioNets(def, f);
  // Une conduite qui part d'un orifice de pilotage, ou d'une autre conduite de pilotage, se trace en trait interrompu.
  const pilot = (a: Anchor) => (a.kind === 'term' ? def(f.syms.find((x) => x.id === a.sym)!.def).terms[a.i!].fl === 'pilot' : a.kind === 'wire' && f.wires.some((w) => w.dash && w.pts.some((q, i) => i < w.pts.length - 1 && onSeg(a, q, w.pts[i + 1]))));
  const dash = (s: Anchor, e: Anchor) => (pilot(s) || pilot(e) ? { dash: true } : {});
  const around = (s: Anchor, e: Anchor) => { const own = new Set([...netsAt(f, nets, s), ...netsAt(f, nets, e)]); return { obs: obstaclesOf(f, def, nets, own), kin: f.wires.filter((w) => own.has(nets.wire.get(w.id)!)).map((w) => w.pts) }; };
  if (via.length || poles === 1) {
    let pts: Pt[] = [{ x: from.x, y: from.y }];
    const stops: Anchor[] = [...via.map((v) => ({ ...v, kind: 'free' as const })), to];
    let prev: Anchor = from;
    const { obs, kin } = around(from, to);
    for (const s of stops) {
      const end = s === to;
      pts = [...pts, ...connect(prev, s, leave(prev, s), end ? leave(s, prev) : undefined, obs).slice(1)];
      prev = s;
    }
    if (pts.length < 2 || same(pts[0], pts[pts.length - 1])) return [];
    const pe = isPeTerm(p, f, from) || isPeTerm(p, f, to);
    return [{ id: uid(), pts: via.length ? clean(pts) : branchOff(clean(pts), kin), color: pe ? 'vertjaune' : color, ...dash(from, to) }];
  }
  const dx = to.x - from.x, dy = to.y - from.y;
  const cross = (dx >= 0) === (dy >= 0) ? -20 : 20;
  const a = group(p, f, from, poles, cross), b = group(p, f, to, poles, cross);
  const n = Math.min(a.length, b.length), done: Pt[][] = [];
  return Array.from({ length: n }, (_, i) => {
    const s = a[i], e = b[i];
    if (same(s, e)) return null;
    const lane = s.x === e.x || s.y === e.y ? 0 : (cross / 20) * (i * 20 - Math.round((n - 1) / 2) * 20);
    const { obs, kin } = around(s, e);
    // Chaque pôle évite aussi ceux qui viennent d'être tracés.
    obs.wires.push(...done);
    const pts = branchOff(clean(connect(s, e, leave(s, e), leave(e, s), obs, lane)), kin);
    done.push(pts);
    return { id: uid(), color, pts, ...dash(s, e) } as Wire;
  }).filter((w): w is Wire => !!w && w.pts.length > 1);
}
function clean(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const q of pts) {
    const n = out.length;
    if (n && same(out[n - 1], q)) continue;
    if (n > 1 && ((out[n - 2].x === out[n - 1].x && out[n - 1].x === q.x) || (out[n - 2].y === out[n - 1].y && out[n - 1].y === q.y))) out.pop();
    if (out.length && same(out[out.length - 1], q)) continue;
    out.push({ x: q.x, y: q.y });
  }
  return out;
}
