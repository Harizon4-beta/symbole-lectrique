import type { Dir, Folio, Pt, Rot, SymbolDef, SymInst, Wire } from './types';
import { onSeg, reorient, same, symBox, termPositions, type Box } from './geom';
import { folioNets, type FolioNets } from './netlist';
import { bridge, isStub, landing, route, simplify, wireValid } from './routing';

const D = 10;
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
const DIR: Record<Dir, number> = { N: 0, E: 1, S: 2, W: 3 };

type GetDef = (id: string) => SymbolDef;
export interface Obstacles { points: Pt[]; boxes: Box[]; wires: Pt[][]; /** abords immédiats des bornes, à laisser libres si possible */ exits: Pt[] }

/**
 * Ce qu'un fil ne doit pas toucher : bornes, extrémités de fils et fils des autres
 * potentiels, ainsi que le corps des appareils. `own` : potentiels déjà reliés au fil.
 */
export function obstaclesOf(f: Folio, def: GetDef, nets: FolioNets, own: Set<number>, skip: Set<string> = new Set(), fixed: Pt[] = []): Obstacles {
  const wires = f.wires.filter((w) => !skip.has(w.id) && !own.has(nets.wire.get(w.id)!)).map((w) => w.pts);
  const terms = f.syms.flatMap((s) => termPositions(def(s.def), s).filter((t) => !own.has(nets.term.get(`${s.id}:${t.i}`)!)));
  return {
    exits: terms.flatMap((t) => [1, 2].map((n) => ({ x: t.x + DX[DIR[t.dir]] * D * n, y: t.y + DY[DIR[t.dir]] * D * n }))),
    points: [
      ...terms.map(({ x, y }) => ({ x, y })),
      ...wires.flatMap((p) => [p[0], p[p.length - 1]]), ...fixed,
    ],
    boxes: f.syms.map((s) => symBox(def(s.def), s)),
    wires,
  };
}

const range = (a: number, b: number) => (a < b ? [a, b] : [b, a]);
/** Longueur commune à deux segments alignés. */
function overlap(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const v = a.x === b.x;
  if (v !== (c.x === d.x) || (v ? a.x !== c.x : a.y !== c.y)) return 0;
  const [p, q] = v ? range(a.y, b.y) : range(a.x, b.x), [r, s] = v ? range(c.y, d.y) : range(c.x, d.x);
  return Math.max(0, Math.min(q, s) - Math.max(p, r));
}
const through = (a: Pt, b: Pt, o: Box) => {
  const [x0, x1] = range(a.x, b.x), [y0, y1] = range(a.y, b.y), m = 2;
  return x0 < o.x + o.w - m && x1 > o.x + m && y0 < o.y + o.h - m && y1 > o.y + m;
};

/** Un tracé touche-t-il une borne, un appareil ou un fil qui ne le concernent pas ? */
export function clashes(pts: Pt[], o: Obstacles, bodies = true): boolean {
  const a = pts[0], b = pts[pts.length - 1];
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i], q = pts[i + 1];
    if (o.points.some((t) => !same(t, a) && !same(t, b) && onSeg(t, p, q))) return true;
    if (bodies && o.boxes.some((x) => through(p, q, x))) return true;
    // Un croisement franc est permis ; un coude posé sur un autre fil se lirait comme une liaison.
    if (o.wires.some((w) => w.some((c, j) => (j < w.length - 1 && (overlap(p, q, c, w[j + 1]) > 0 || (i > 0 && onSeg(p, c, w[j + 1])))) || (j > 0 && j < w.length - 1 && onSeg(c, p, q))))) return true;
  }
  return false;
}

/** Coût d'un contact interdit : tout détour possible lui est préféré. */
const HARD = 600;

/** Recherche du plus court tracé orthogonal contournant les obstacles (A*). */
function search(a: Pt, b: Pt, da: Dir | undefined, db: Dir | undefined, o: Obstacles): Pt[] | null {
  const M = 80, xs = [a.x, b.x, ...o.boxes.flatMap((r) => [r.x, r.x + r.w])], ys = [a.y, b.y, ...o.boxes.flatMap((r) => [r.y, r.y + r.h])];
  const x0 = Math.floor((Math.min(...xs) - M) / D), y0 = Math.floor((Math.min(...ys) - M) / D);
  const W = Math.ceil((Math.max(...xs) + M) / D) - x0 + 1, H = Math.ceil((Math.max(...ys) + M) / D) - y0 + 1, N = W * H;
  if (N > 60000) return null;
  const at = (p: Pt) => (Math.round(p.y / D) - y0) * W + Math.round(p.x / D) - x0;
  const node = new Uint16Array(N), hor = new Uint16Array(N), ver = new Uint16Array(N);
  for (const r of o.boxes) {
    const i0 = Math.ceil(r.x / D) - x0, i1 = Math.floor((r.x + r.w) / D) - x0, j0 = Math.ceil(r.y / D) - y0, j1 = Math.floor((r.y + r.h) / D) - y0;
    for (let j = j0; j <= j1; j++) for (let i = Math.max(0, i0 - 5); i <= i1; i++) node[j * W + i] += i >= i0 ? 60 : 3;
  }
  for (const w of o.wires) for (let i = 0; i < w.length - 1; i++) {
    const n0 = at(w[i]), n1 = at(w[i + 1]), h = w[i].y === w[i + 1].y, step = (h ? 1 : W) * Math.sign(n1 - n0 || 1);
    for (let n = n0; ; n += step) { if (n < 0 || n >= N) break; (h ? hor : ver)[n] = 1; if (n === n1) break; }
  }
  for (const w of o.wires) for (const p of w.slice(1, -1)) { const n = at(p); if (n >= 0 && n < N) node[n] += HARD; }
  for (const p of o.exits) { const n = at(p); if (n >= 0 && n < N) node[n] += 25; }
  for (const p of o.points) { const n = at(p); if (n >= 0 && n < N) node[n] = 5000; }
  // Départ droit devant la borne quand la place existe, sinon directement sur le côté.
  const out = (p: Pt, d?: Dir) => {
    for (const n of d ? [2, 1] : []) {
      const q = { x: p.x + DX[DIR[d!]] * n * D, y: p.y + DY[DIR[d!]] * n * D };
      const hit = o.points.some((t) => !same(t, p) && onSeg(t, p, q)) || o.wires.some((w) => w.some((c, j) => (j < w.length - 1 && (overlap(p, q, c, w[j + 1]) > 0 || onSeg(q, c, w[j + 1]))) || (!same(c, p) && onSeg(c, p, q))));
      if (!hit) return q;
    }
    return p;
  };
  const s = out(a, da), g = out(b, db), S = at(s), G = at(g), gx = G % W, gy = (G / W) | 0;
  node[at(a)] = s === a ? 0 : 5000; node[at(b)] = g === b ? 0 : 5000; node[S] = 0; node[G] = 0;

  // Coûts entiers et croissants : une file par coût suffit, sans tri.
  const cost = new Int32Array(N * 4).fill(1e9), from = new Int32Array(N * 4).fill(-1), queue: (number[] | undefined)[] = [];
  let low = 0, left = 0;
  const add = (f: number, st: number) => { (queue[f] ??= []).push(st); left++; if (f < low) low = f; };
  const take = () => { while (!queue[low]?.length) low++; left--; return queue[low]!.pop()!; };
  const h = (n: number) => Math.abs((n % W) - gx) + Math.abs(((n / W) | 0) - gy);
  for (let d = 0; d < 4; d++) if (!da || d !== (DIR[da] + 2) % 4) { const c = da && d !== DIR[da] ? 6 : 0; cost[S * 4 + d] = c; add(c + h(S), S * 4 + d); }
  let end = -1;
  while (left) {
    const st = take(), n = st >> 2, d = st & 3, c0 = cost[st];
    if (low > c0 + h(n)) continue;
    if (n === G) { end = st; break; }
    const x = n % W, y = (n / W) | 0;
    for (let e = 0; e < 4; e++) {
      if (e === (d + 2) % 4) continue;
      const nx = x + DX[e], ny = y + DY[e];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const m = ny * W + nx, flat = e % 2 === 1;
      // Longer un autre fil est exclu, le croiser coûte peu.
      const along = flat ? (hor[n] && hor[m] ? HARD : 0) : ver[n] && ver[m] ? HARD : 0, cross = (flat ? ver[m] : hor[m]) ? 4 : 0;
      const turn = e !== d ? 6 + (hor[n] || ver[n] ? HARD : 0) : 0;
      let c = c0 + 1 + node[m] + along + cross + turn;
      if (m === G && db && e !== (DIR[db] + 2) % 4) c += 6;
      const k = m * 4 + e;
      if (c < cost[k]) { cost[k] = c; from[k] = st; add(c + h(m), k); }
    }
  }
  if (end < 0) return null;
  const path: Pt[] = [];
  for (let st = end; st >= 0; st = from[st]) { const n = st >> 2; path.push({ x: ((n % W) + x0) * D, y: (((n / W) | 0) + y0) * D }); }
  return simplify([a, ...path.reverse(), b].map(({ x, y }) => ({ x, y })));
}

/** Trace un fil : la forme la plus simple si elle est libre, sinon un palier décalé, sinon un détour. */
export function connect(a: Pt, b: Pt, da: Dir | undefined, db: Dir | undefined, o: Obstacles, lane = 0): Pt[] {
  const p = { x: a.x, y: a.y }, q = { x: b.x, y: b.y };
  for (const d of [0, -10, 10, -20, 20, -30, 30, -40, 40]) {
    const r = route(p, q, da, db, lane + d);
    if (!clashes(r, o)) return r;
  }
  return search(p, q, da, db, o) ?? route(p, q, da, db, lane);
}

/** Un fil qui longe d'abord un fil du même potentiel commence en dérivation, là où il s'en écarte. */
export function branchOff(pts: Pt[], same_: Pt[][]): Pt[] {
  const cut = (path: Pt[]): Pt[] => {
    let from = 0, at = path[0];
    walk: for (let i = 0; i < path.length - 1; i++) {
      const p = path[i], q = path[i + 1], n = Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y)) / D;
      for (let k = 1; k <= n; k++) {
        const m = { x: p.x + ((q.x - p.x) * k) / n, y: p.y + ((q.y - p.y) * k) / n };
        if (!same_.some((w) => w.some((c, j) => j < w.length - 1 && onSeg(at, c, w[j + 1]) && onSeg(m, c, w[j + 1])))) break walk;
        at = m; from = i;
      }
    }
    return simplify([at, ...path.slice(from + 1)]);
  };
  const a = cut(pts);
  return a.length < 2 ? pts : ((b) => (b.length < 2 ? a : b))(cut([...a].reverse()).reverse());
}

const pin = (p: Pt) => `${p.x},${p.y}`;
const dirsOf = (f: Folio, def: GetDef) => new Map(f.syms.flatMap((s) => termPositions(def(s.def), s).map((t) => [pin(t), t.dir] as const)));

/** Coupe un tracé au point `q`, placé sur l'un de ses segments. */
function split(pts: Pt[], q: Pt): [Pt[], Pt[]] {
  const i = pts.findIndex((p, j) => j < pts.length - 1 && onSeg(q, p, pts[j + 1]));
  return [simplify([...pts.slice(0, i + 1), q]), simplify([q, ...pts.slice(i + 1)])];
}
/** Découpe un fil en trois : départ, partie centrale qui porte les dérivations, arrivée. */
function portions(w: Wire, f: Folio, terms: Set<string>): { head: Pt[]; body: Pt[]; tail: Pt[] } | null {
  const a = w.pts[0], b = w.pts[w.pts.length - 1], stops: { p: Pt; d: number }[] = [];
  const add = (p: Pt) => {
    let d = 0;
    for (let i = 0; i < w.pts.length - 1; i++) {
      const s = w.pts[i], e = w.pts[i + 1];
      if (onSeg(p, s, e)) { stops.push({ p, d: d + Math.abs(p.x - s.x) + Math.abs(p.y - s.y) }); return; }
      d += Math.abs(e.x - s.x) + Math.abs(e.y - s.y);
    }
  };
  for (const x of f.wires) if (x.id !== w.id) for (const e of [x.pts[0], x.pts[x.pts.length - 1]]) if (!terms.has(pin(e)) && !same(e, a) && !same(e, b)) add(e);
  if (!stops.length) return null;
  stops.sort((x, y) => x.d - y.d);
  const [head, rest] = split(w.pts, stops[0].p), last = stops[stops.length - 1].p;
  if (same(last, stops[0].p)) return { head, body: [last], tail: rest };
  const [body, tail] = split(rest, last);
  return { head, body, tail };
}
const glue = (...parts: Pt[][]) => simplify(parts.flat().map(({ x, y }) => ({ x, y })));

/**
 * Retrace un fil vers de nouvelles extrémités. La partie qui porte des
 * dérivations garde sa place : seuls les raccords de part et d'autre changent.
 */
function rewire(w: Wire, f: Folio, dirs: Map<string, Dir>, o: Obstacles, to: { a?: Pt; b?: Pt }): Pt[] {
  const a = to.a ?? w.pts[0], b = to.b ?? w.pts[w.pts.length - 1], cut = portions(w, f, new Set(dirs.keys()));
  if (!cut) return connect(a, b, dirs.get(pin(a)), dirs.get(pin(b)), o);
  const { head, body, tail } = cut, first = body[0], last = body[body.length - 1];
  // Le raccord ne revient pas sur la partie conservée.
  const keep = (...p: Pt[][]): Obstacles => ({ ...o, wires: [...o.wires, ...p.filter((x) => x.length > 1)] });
  const h = to.a ? connect(a, first, dirs.get(pin(a)), undefined, keep(body, tail)) : head;
  const t = to.b ? connect(last, b, undefined, dirs.get(pin(b)), keep(body, h)) : tail;
  return glue(h, body, t);
}

type Nets = FolioNets;
/** Nombre de corps d'appareils traversés par un tracé. */
const crossed = (pts: Pt[], f: Folio, def: GetDef) => f.syms.filter((s) => { const b = symBox(def(s.def), s); return pts.some((p, i) => i < pts.length - 1 && through(p, pts[i + 1], b)); }).length;
/** Fils modifiés qui touchent un autre potentiel, ou qui passent désormais à travers un appareil. */
const faults = (before: Folio, f: Folio, def: GetDef, nets: Nets) => {
  const old = new Map(before.wires.map((w) => [w.id, w.pts]));
  const mod = f.wires.filter((w) => old.has(w.id) && old.get(w.id) !== w.pts);
  const touch = mod.filter((w) => clashes(w.pts, obstaclesOf(f, def, nets, new Set([nets.wire.get(w.id)!]), new Set([w.id])), false));
  const over = mod.filter((w) => !touch.includes(w) && crossed(w.pts, f, def) > crossed(old.get(w.id)!, before, def));
  return { bad: [...touch, ...over], score: touch.length * 1000 + over.length };
};

/** Extrémités des fils en attente de tracé qui, elles, ne bougeront plus. */
const waiting = (f: Folio, nets: Nets, id: string, pending: Set<string>, map?: Map<string, Pt>) =>
  f.wires.filter((w) => w.id !== id && pending.has(w.id) && nets.wire.get(w.id) !== nets.wire.get(id)).flatMap((w) => [w.pts[0], w.pts[w.pts.length - 1]]).filter((p) => !map?.has(pin(p)));

/** Retrace, un par un, les fils modifiés mal placés. */
function untangle(before: Folio, after: Folio, def: GetDef, nets: Nets): Folio {
  const dirs = dirsOf(after, def), terms = new Set(dirs.keys());
  let f = after;
  for (let pass = 0; pass < 3; pass++) {
    const { bad } = faults(before, f, def, nets);
    if (!bad.length) break;
    const pending = new Set(bad.map((w) => w.id));
    for (const { id } of bad) {
      const o = obstaclesOf(f, def, nets, new Set([nets.wire.get(id)!]), pending, waiting(f, nets, id, pending)), w = f.wires.find((x) => x.id === id)!;
      pending.delete(id);
      if (!clashes(w.pts, o)) continue;
      const cut = portions(w, f, terms), a = w.pts[0], b = w.pts[w.pts.length - 1];
      const pts = rewire(w, f, dirs, o, { a: !cut || clashes(cut.head, o) ? a : undefined, b: !cut || clashes(cut.tail, o) ? b : undefined });
      f = { ...f, wires: f.wires.map((x) => (x.id === id ? { ...x, pts } : x)) };
    }
  }
  return f;
}

/** Nouvelles positions des bornes déplacées : `map` pour les fils qui les suivent, `jump` là où elles touchaient une borne immobile. */
interface Moves { map: Map<string, Pt>; jump: Map<string, Pt> }
function movesOf(f: Folio, def: GetDef, sel: Set<string>, to: (s: SymInst, i: number, p: Pt) => Pt): Moves {
  const map = new Map<string, Pt>(), jump = new Map<string, Pt>(), still = new Set(f.syms.filter((s) => !sel.has(s.id)).flatMap((s) => termPositions(def(s.def), s).map(pin)));
  for (const s of f.syms) if (sel.has(s.id)) for (const t of termPositions(def(s.def), s)) (still.has(pin(t)) ? jump : map).set(pin(t), to(s, t.i, t));
  return { map, jump };
}

/** Amène les extrémités de fils vers leurs nouvelles positions, en gardant en place tout le reste du câblage. */
function rewireAll(f: Folio, out: Folio, def: GetDef, nets: Nets, { map, jump }: Moves, done: Set<string> = new Set()): Folio {
  const dirs = dirsOf(out, def), ends = (w: Wire) => (isStub(w) ? { b: jump.get(pin(w.pts[0])) } : { a: map.get(pin(w.pts[0])), b: map.get(pin(w.pts[w.pts.length - 1])) });
  const todo = f.wires.filter((w) => { const e: { a?: Pt; b?: Pt } = ends(w); return !done.has(w.id) && (e.a || e.b); });
  // Les fils à retracer ne se gênent pas entre eux tant qu'ils n'ont pas leur nouvelle forme.
  const pending = new Set(todo.map((w) => w.id));
  for (const w of todo) {
    const pts = rewire(w, out, dirs, obstaclesOf(out, def, nets, new Set([nets.wire.get(w.id)!]), pending, waiting(out, nets, w.id, pending, map)), ends(w));
    pending.delete(w.id);
    out = { ...out, wires: out.wires.map((x) => (x.id === w.id ? { ...x, pts } : x)) };
  }
  return untangle(f, { ...out, wires: out.wires.filter(wireValid) }, def, nets);
}

/**
 * Termine un déplacement. Si les fils étirés ne gênent rien, ils restent tels
 * quels ; sinon ils sont retracés pour ne créer aucune liaison ni traverser un appareil.
 */
export function settle(base: Folio, after: Folio, def: GetDef, sel: Set<string>, dx: number, dy: number): Folio {
  const before = bridge(base, def, sel, landing(base, def, sel, dx, dy)), nets = folioNets(def, before);
  const score = (f: Folio) => faults(before, f, def, nets).score;
  if (!score(after)) return after;
  const tries = [untangle(before, after, def, nets)];
  if (before.syms.some((s) => sel.has(s.id)) && !before.wires.some((w) => sel.has(w.id))) {
    const go = (p: Pt) => ({ x: p.x + dx, y: p.y + dy }), moves = movesOf(before, def, sel, (_, __, p) => go(p)), { map } = moves, whole = new Set<string>();
    // Un fil dont les deux bouts bougent suit d'un bloc, avec ses dérivations.
    for (let n = -1; n !== whole.size;) {
      n = whole.size;
      for (const w of before.wires) if (!whole.has(w.id) && map.has(pin(w.pts[0])) && map.has(pin(w.pts[w.pts.length - 1]))) {
        whole.add(w.id);
        for (const x of before.wires) for (const e of [x.pts[0], x.pts[x.pts.length - 1]]) if (x !== w && w.pts.some((p, i) => i < w.pts.length - 1 && onSeg(e, p, w.pts[i + 1]))) map.set(pin(e), go(e));
      }
    }
    const from = { ...after, wires: before.wires.map((w) => (whole.has(w.id) ? { ...w, pts: w.pts.map(go) } : w)) };
    tries.unshift(rewireAll(before, from, def, nets, moves, whole));
  }
  tries.unshift(after);
  return tries.map((f) => ({ f, n: score(f) })).sort((a, b) => a.n - b.n)[0].f;
}

/** Pivote ou retourne des symboles ; les fils raccordés sont retracés jusqu'aux nouvelles positions des bornes. */
export function orientSelection(folio: Folio, def: GetDef, sel: Set<string>, fn: (s: SymInst) => { rot: Rot; flip: boolean }): Folio {
  const at = new Map(folio.syms.filter((s) => sel.has(s.id)).map((s) => { const o = fn(s), n = reorient(def(s.def), s, o.rot, o.flip); return [s.id, { n, t: termPositions(def(s.def), n) }] as const; }));
  const f = bridge(folio, def, sel, new Set([...at.values()].flatMap((x) => x.t.map(pin))));
  const moves = movesOf(f, def, sel, (s, i) => { const { x, y } = at.get(s.id)!.t[i]; return { x, y }; });
  return rewireAll(f, { ...f, syms: f.syms.map((s) => at.get(s.id)?.n ?? s) }, def, folioNets(def, f), moves);
}
