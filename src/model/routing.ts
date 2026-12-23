import type { Dir, Folio, Pt, SymbolDef, Wire } from './types';
import { onSeg, same, snap, termPositions, type TermPos } from './geom';

/** Supprime les points doublés et les points alignés inutiles. */
export function simplify(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    if (out.length && same(out[out.length - 1], p)) continue;
    while (out.length >= 2) {
      const a = out[out.length - 2], b = out[out.length - 1];
      if ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y)) out.pop(); else break;
    }
    if (out.length && same(out[out.length - 1], p)) continue;
    out.push(p);
  }
  return out;
}

const vert = (d?: Dir) => d === 'N' || d === 'S';
const sign = (d: Dir | undefined, toward: number) => (d === 'S' || d === 'E' ? 1 : d === 'N' || d === 'W' ? -1 : toward >= 0 ? 1 : -1);
const OUT = 20;

/** Tracé vertical-vertical (le cas horizontal s'obtient en échangeant x et y). */
function routeVV(a: Pt, b: Pt, sa: number, sb: number, lane: number): Pt[] {
  const dy = b.y - a.y;
  if (a.x === b.x && sa !== sb && dy * sa >= 0) return [a, b];
  if (sa === sb) {
    const y = (sa > 0 ? Math.max(a.y, b.y) + OUT : Math.min(a.y, b.y) - OUT) + sa * Math.abs(lane);
    return [a, { x: a.x, y }, { x: b.x, y }, b];
  }
  if (dy * sa >= OUT) {
    const y = snap((a.y + b.y) / 2) + lane;
    return [a, { x: a.x, y }, { x: b.x, y }, b];
  }
  const y1 = a.y + sa * (OUT + Math.abs(lane)), y2 = b.y + sb * (OUT + Math.abs(lane));
  const x = (Math.abs(a.x - b.x) >= 80 ? snap((a.x + b.x) / 2) : Math.max(a.x, b.x) + 60) + lane;
  return [a, { x: a.x, y: y1 }, { x, y: y1 }, { x, y: y2 }, { x: b.x, y: y2 }, b];
}
const swap = (p: Pt): Pt => ({ x: p.y, y: p.x });

/**
 * Trace un fil orthogonal entre deux points. `da` et `db` donnent le sens de
 * sortie des bornes ; `lane` décale le palier (faisceau de plusieurs pôles).
 */
export function route(a: Pt, b: Pt, da?: Dir, db?: Dir, lane = 0): Pt[] {
  if (!da && !db && (a.x === b.x || a.y === b.y)) return simplify([a, b]);
  const va = da ? vert(da) : a.x === b.x ? true : a.y === b.y ? false : db ? !vert(db) : Math.abs(b.y - a.y) >= Math.abs(b.x - a.x);
  const vb = db ? vert(db) : a.x === b.x ? true : a.y === b.y ? false : !va;
  if (va && vb) return simplify(routeVV(a, b, sign(da, b.y - a.y), sign(db, a.y - b.y), lane));
  if (!va && !vb) return simplify(routeVV(swap(a), swap(b), sign(da, b.x - a.x), sign(db, a.x - b.x), lane).map(swap));
  return simplify(va ? [a, { x: a.x, y: b.y }, b] : [a, { x: b.x, y: a.y }, b]);
}

/** Déplace l'extrémité 0 d'un fil en gardant un tracé orthogonal. */
export function moveStart(pts: Pt[], to: Pt): Pt[] {
  if (pts.length < 2) return [to];
  const [p0, p1] = pts;
  if (same(p0, to)) return pts;
  const vertical = p0.x === p1.x;
  if (pts.length === 2) {
    if (vertical) {
      if (to.x === p1.x) return simplify([to, p1]);
      const y = snap((to.y + p1.y) / 2);
      return simplify([to, { x: to.x, y }, { x: p1.x, y }, p1]);
    }
    if (to.y === p1.y) return simplify([to, p1]);
    const x = snap((to.x + p1.x) / 2);
    return simplify([to, { x, y: to.y }, { x, y: p1.y }, p1]);
  }
  const n1 = vertical ? { x: to.x, y: p1.y } : { x: p1.x, y: to.y };
  return simplify([to, n1, ...pts.slice(2)]);
}
export const moveEnd = (pts: Pt[], to: Pt) => moveStart([...pts].reverse(), to).reverse();
export const shift = (pts: Pt[], dx: number, dy: number) => pts.map((p) => ({ x: p.x + dx, y: p.y + dy }));

/** Déplace un segment d'un fil perpendiculairement à lui-même. */
export function moveSegment(pts: Pt[], i: number, dx: number, dy: number): Pt[] {
  const a = pts[i], b = pts[i + 1], v = a.x === b.x;
  const d = v ? { x: dx, y: 0 } : { x: 0, y: dy };
  if (!d.x && !d.y) return pts;
  const na = { x: a.x + d.x, y: a.y + d.y }, nb = { x: b.x + d.x, y: b.y + d.y };
  return simplify([...pts.slice(0, i), ...(i === 0 ? [a] : []), na, nb, ...(i === pts.length - 2 ? [b] : []), ...pts.slice(i + 2)]);
}

export const wireValid = (w: Wire) => w.pts.length >= 2 && !same(w.pts[0], w.pts[w.pts.length - 1]);

export function nearestOnWire(pts: Pt[], p: Pt): Pt {
  let best = pts[0], bd = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const q = { x: Math.max(Math.min(a.x, b.x), Math.min(Math.max(a.x, b.x), p.x)), y: Math.max(Math.min(a.y, b.y), Math.min(Math.max(a.y, b.y), p.y)) };
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd) { bd = d; best = q; }
  }
  return { x: snap(best.x), y: snap(best.y) };
}
export const onWire = (pts: Pt[], p: Pt) => pts.some((a, i) => i < pts.length - 1 && onSeg(p, a, pts[i + 1]));

type GetDef = (id: string) => SymbolDef;

const k = (p: Pt) => `${p.x},${p.y}`;

/**
 * Après modification de certains fils, raccroche les dérivations qui y étaient
 * connectées. `held` : points tenus par une borne, à ne pas déplacer.
 */
export function reattach(before: Wire[], after: Wire[], changed: Set<string>, held: Set<string>, dx: number, dy: number): Wire[] {
  const orig = new Map(before.map((w) => [w.id, w]));
  let wires = after;
  for (let pass = 0; pass < 4; pass++) {
    const byId = new Map(wires.map((w) => [w.id, w]));
    let again = false;
    wires = wires.map((w) => {
      let pts = w.pts;
      const o = orig.get(w.id)?.pts;
      if (!o) return w;
      for (const end of [0, 1] as const) {
        const oe = end ? o[o.length - 1] : o[0], cur = end ? pts[pts.length - 1] : pts[0];
        if (!same(oe, cur) || held.has(k(oe))) continue;
        const hosts = [...changed].filter((id) => id !== w.id && orig.has(id) && onWire(orig.get(id)!.pts, oe));
        if (!hosts.length || before.some((x) => x.id !== w.id && !changed.has(x.id) && onWire(x.pts, oe))) continue;
        const host = byId.get(hosts[0]);
        if (!host || onWire(host.pts, cur)) continue;
        const near = nearestOnWire(host.pts, { x: cur.x + dx, y: cur.y + dy });
        pts = end ? moveEnd(pts, near) : moveStart(pts, near);
      }
      if (pts === w.pts) return w;
      changed.add(w.id); again = true;
      return { ...w, pts };
    });
    if (!again) break;
  }
  return wires.filter(wireValid);
}

/** Fil de longueur nulle : deux bornes posées l'une sur l'autre. */
export const isStub = (w: Wire) => w.pts.length === 2 && same(w.pts[0], w.pts[1]);
/**
 * Ajoute un fil de longueur nulle là où un appareil sélectionné touche directement une borne
 * qui ne bouge pas : il s'étirera pour garder la liaison. `lands` : points où arrivent les
 * bornes déplacées ; le contact y demeure, sans fil.
 */
export function bridge(f: Folio, def: GetDef, sel: Set<string>, lands: Set<string>): Folio {
  const fixed = new Set(f.syms.filter((s) => !sel.has(s.id)).flatMap((s) => termPositions(def(s.def), s).map(k))), ids = new Set(f.wires.map((w) => w.id));
  const add: Wire[] = [];
  for (const s of f.syms) if (sel.has(s.id)) for (const t of termPositions(def(s.def), s)) {
    if (!fixed.delete(k(t)) || lands.has(k(t))) continue;
    let id = `${s.id}-${t.i}`;
    while (ids.has(id)) id += '-';
    const p = { x: t.x, y: t.y };
    add.push({ id, pts: [p, p], color: f.wires.find((w) => same(w.pts[0], p) || same(w.pts[w.pts.length - 1], p))?.color ?? 'noir' });
  }
  return add.length ? { ...f, wires: [...f.wires, ...add] } : f;
}
/** Points où arrivent les bornes d'une sélection déplacée. */
export const landing = (f: Folio, def: GetDef, sel: Set<string>, dx: number, dy: number) =>
  new Set(f.syms.filter((s) => sel.has(s.id)).flatMap((s) => termPositions(def(s.def), s).map((t) => k({ x: t.x + dx, y: t.y + dy }))));

/** Déplace une sélection ; les fils raccordés suivent en restant orthogonaux. */
export function moveSelection(folio: Folio, def: GetDef, sel: Set<string>, dx: number, dy: number): Folio {
  if (!dx && !dy) return folio;
  const f = bridge(folio, def, sel, landing(folio, def, sel, dx, dy));
  const moved = new Map<string, Dir>(), fixed = new Map<string, Dir>();
  for (const s of f.syms) for (const t of termPositions(def(s.def), s)) (sel.has(s.id) ? moved : fixed).set(k(t), t.dir);
  const syms = f.syms.map((s) => (sel.has(s.id) ? { ...s, x: s.x + dx, y: s.y + dy } : s));
  const changed = new Set<string>();
  const wires = f.wires.map((w) => {
    const a = w.pts[0], b = w.pts[w.pts.length - 1];
    if (isStub(w)) { changed.add(w.id); return { ...w, pts: route(a, { x: a.x + dx, y: a.y + dy }, fixed.get(k(a)), moved.get(k(a))) }; }
    // Un fil sélectionné suit, sauf s'il reste raccordé à un appareil immobile ; un autre ne suit que l'appareil auquel il est seul raccordé.
    const goes = (p: Pt) => (moved.has(k(p)) ? sel.has(w.id) || !fixed.has(k(p)) : sel.has(w.id) && !fixed.has(k(p)));
    const ma = goes(a), mb = goes(b);
    if (!ma && !mb) return w;
    changed.add(w.id);
    if (ma && mb) return { ...w, pts: shift(w.pts, dx, dy) };
    return { ...w, pts: ma ? moveStart(w.pts, { x: a.x + dx, y: a.y + dy }) : moveEnd(w.pts, { x: b.x + dx, y: b.y + dy }) };
  });
  const mv = <T extends { id: string; x: number; y: number }>(o: T): T => (sel.has(o.id) ? { ...o, x: o.x + dx, y: o.y + dy } : o);
  return { ...f, syms, wires: reattach(f.wires, wires, changed, new Set([...moved.keys(), ...fixed.keys()]), dx, dy), texts: f.texts.map(mv), frames: f.frames.map(mv) };
}

/** Déplace un segment de fil ; les dérivations suivent, les bornes ne bougent pas. */
export function dragSegment(f: Folio, def: GetDef, id: string, i: number, dx: number, dy: number): Folio {
  const w = f.wires.find((x) => x.id === id);
  if (!w) return f;
  const v = w.pts[i].x === w.pts[i + 1].x;
  if (v ? !dx : !dy) return f;
  const held = new Set(f.syms.flatMap((s) => termPositions(def(s.def), s).map(k)));
  const ends = [w.pts[0], w.pts[w.pts.length - 1]];
  const free = ends.map((e) => !held.has(k(e)) && !f.wires.some((x) => x.id !== id && onWire(x.pts, e)));
  let pts = moveSegment(w.pts, i, dx, dy);
  // Une extrémité libre suit le segment au lieu de créer un coude.
  if (i === 0 && free[0]) pts = simplify([{ x: w.pts[0].x + (v ? dx : 0), y: w.pts[0].y + (v ? 0 : dy) }, ...pts.slice(pts.findIndex((p) => same(p, { x: w.pts[0].x + (v ? dx : 0), y: w.pts[0].y + (v ? 0 : dy) })) + 1)]);
  if (i === w.pts.length - 2 && free[1]) {
    const e = { x: ends[1].x + (v ? dx : 0), y: ends[1].y + (v ? 0 : dy) }, at = pts.findIndex((p) => same(p, e));
    if (at > 0) pts = simplify(pts.slice(0, at + 1));
  }
  const wires = f.wires.map((x) => (x.id === id ? { ...x, pts } : x));
  return { ...f, wires: reattach(f.wires, wires, new Set([id]), held, v ? dx : 0, v ? 0 : dy) };
}

/** Insère un symbole posé sur un fil : le fil est coupé entre deux de ses bornes. */
export function insertInWires(wires: Wire[], terms: TermPos[], newId: () => string): Wire[] {
  let out = wires;
  for (let i = 0; i < terms.length; i++) for (let j = i + 1; j < terms.length; j++) {
    const a = terms[i], b = terms[j];
    if (a.x !== b.x && a.y !== b.y) continue;
    out = out.flatMap((w) => {
      for (let s = 0; s < w.pts.length - 1; s++) {
        const p = w.pts[s], q = w.pts[s + 1];
        if (!onSeg(a, p, q) || !onSeg(b, p, q)) continue;
        const near = Math.hypot(a.x - p.x, a.y - p.y) <= Math.hypot(b.x - p.x, b.y - p.y);
        const [t1, t2] = near ? [a, b] : [b, a];
        const w1 = { ...w, pts: simplify([...w.pts.slice(0, s + 1), { x: t1.x, y: t1.y }]) };
        const w2 = { ...w, id: newId(), pts: simplify([{ x: t2.x, y: t2.y }, ...w.pts.slice(s + 1)]) };
        return [w1, w2].filter(wireValid);
      }
      return [w];
    });
  }
  return out;
}

/** Referme le fil laissé ouvert quand on supprime un symbole inséré. */
export function healWires(wires: Wire[], terms: TermPos[], others: Set<string>): Wire[] {
  let out = wires;
  const ends = (p: Pt) => out.filter((w) => same(w.pts[0], p) || same(w.pts[w.pts.length - 1], p));
  for (let i = 0; i < terms.length; i++) for (let j = i + 1; j < terms.length; j++) {
    const a = terms[i], b = terms[j];
    if (a.x !== b.x && a.y !== b.y) continue;
    const between = terms.some((t, k) => k !== i && k !== j && onSeg(t, a, b));
    const wa = ends(a), wb = ends(b);
    if (between || wa.length !== 1 || wb.length !== 1 || wa[0] === wb[0] || others.has(`${a.x},${a.y}`) || others.has(`${b.x},${b.y}`)) continue;
    const pa = same(wa[0].pts[0], a) ? [...wa[0].pts].reverse() : wa[0].pts;
    const pb = same(wb[0].pts[0], b) ? wb[0].pts : [...wb[0].pts].reverse();
    // On ne referme que dans l'alignement, sinon on créerait un fil inattendu.
    const la = pa[pa.length - 2], lb = pb[1];
    const aligned = a.x === b.x ? la.x === a.x && lb.x === b.x : la.y === a.y && lb.y === b.y;
    if (!aligned) continue;
    const merged = { ...wa[0], pts: simplify([...pa, ...pb]) };
    out = out.filter((w) => w !== wa[0] && w !== wb[0]).concat(merged);
  }
  return out;
}
