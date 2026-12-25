import { BACK, isPad } from './enclosures';
import type { Cabinet, Item, Plan } from './layout';
import type { Cable, LinkEnd } from './links';
import { apply, compose, Mesh, shift, soften, type Move } from './mesh';
import type { P3 } from './route';
import { LEGEND, ports, shapeOf } from './shapes';

/** Texte posé sur une face : centre, sens de lecture et normale viennent de `m`. */
export interface Label { m: Move; x: number; y: number; z: number; s: string; fs: number; c: string; bg?: string; bold?: boolean; max?: number; /** plaque de repère, masquable */ tag?: boolean }
/** Lot dessiné d'un seul tenant : opaques, translucides et textes. */
export interface Group { solid: Mesh; glass: Mesh; labels: Label[] }
const group = (): Group => ({ solid: new Mesh(), glass: new Mesh(), labels: [] });
export interface Box3 { min: P3; max: P3 }
export interface Pick { item: Item; cab: string; box: Box3; door: boolean }
/** Battant : axe vertical des charnières. `lift` : panneau retiré quand on ouvre. */
export interface Door { x: number; z: number; lift: boolean }
export interface CabScene { key: string; c: Cabinet; m: Move; box: Box3; body: Group; cover: Mesh; wires: Mesh; door: Group; doorWires: Mesh; hinge: Door; /** nappes vers la porte, refaites selon son ouverture */ loops: { a: P3; b: P3; r: number; c: string; c2?: string; id: number }[] }
export interface Scene { cabs: CabScene[]; outside: Group; cables: Mesh; picks: Pick[]; box: Box3; /** numéro des appareils, des symboles qu'ils portent et des câbles (`câble|W1`) */ ids: Map<string, number>; strands: number }

const WALL = '#dfe3e2', DOOR = '#e6e9e8', PLATE = '#f1f2ef', DUCT = '#cbd1d7', ZINC = '#b9c0c7', HOSE = '#2f7fd6';
/** Première identité réservée aux fils ; les appareils sont numérotés à partir de 1. */
export const WIRE0 = 10000;
/** Pupitre : dessus incliné de 25°, long de 400 mm. */
const A = (25 * Math.PI) / 180, SLOPE = (d: number): Move => [1, 0, 0, 0, 0, Math.sin(A), -Math.cos(A), 40 + d * Math.cos(A), 0, Math.cos(A), Math.sin(A), 60 - d * Math.sin(A)];
const grow = (b: Box3, p: P3) => { for (let i = 0; i < 3; i++) { b.min[i] = Math.min(b.min[i], p[i]); b.max[i] = Math.max(b.max[i], p[i]); } };
const none = (): Box3 => ({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
const boxOf = (m: Move, x: number, y: number, z: number, w: number, h: number, d: number): Box3 => { const b = none(); for (const i of [0, 1]) for (const j of [0, 1]) for (const k of [0, 1]) grow(b, apply(m, x + i * w, y + j * h, z + k * d)); return b; };
export const isDoor = (i: Item) => i.on === 'door';

function put(g: Group, m: Move, i: Item, id: number, tag: boolean) {
  g.solid.id = g.glass.id = id;
  for (const p of shapeOf(i)) { if (p.k === 't') { if (p.s) g.labels.push({ m, x: p.x, y: p.y, z: p.z, s: p.s, fs: p.fs, c: p.c, ...(p.bg ? { bg: p.bg } : {}), ...(p.bold ? { bold: true } : {}), ...(p.max ? { max: p.max } : {}) }); } else (p.a ? g.glass : g.solid).add(m, p); }
  if (tag && i.tag && i.look !== 'term' && !(i.on === 'door' && LEGEND.has(i.look))) { const fs = Math.max(5, Math.min(11, (Math.max(i.w, 14) - 2) / (i.tag.length * 0.62 + 0.5))); g.labels.push({ m, x: i.look === 'hpu' ? i.w * 0.72 : i.w / 2, y: i.look === 'hpu' ? i.h - (i.n ?? 200) * 0.6 : fs * 0.3, z: (i.look === 'motor' || i.look === 'pump' ? i.d * 0.75 : i.d) + 1.5, s: i.tag, fs, c: '#1b2a44', bg: '#ffffff', bold: true, tag: true }); }
  g.solid.id = g.glass.id = 0;
}
/** Panneau d'avertissement électrique, ISO 7010-W012. */
function bolt(g: Group, m: Move, x: number, y: number, z: number, s: number) {
  const t = (k: number): [number, number][] => [[x, y - s * 0.577 * 2 * k], [x + s * k, y + s * 0.577 * k], [x - s * k, y + s * 0.577 * k]];
  g.solid.plate(m, t(1.12), z, '#23262a'); g.solid.plate(m, t(0.94), z + 0.25, '#f7c600'); g.solid.plate(m, [[x + s * 0.12, y - s * 0.62], [x - s * 0.22, y - s * 0.02], [x + s * 0.02, y - s * 0.02], [x - s * 0.12, y + s * 0.42], [x + s * 0.24, y - s * 0.16], [x + s * 0.02, y - s * 0.16]], z + 0.5, '#23262a');
}
/** Tôlerie d'un coffret et de sa porte, en mm depuis le coin haut gauche vu de face. */
function shell(c: Cabinet, b: Group, o: Group): Door {
  const e = c.enc, { w, h, d } = c, I = shift(0, 0, 0), B = (x: number, y: number, z: number, a: number, k: number, l: number, col: string, m = b.solid, t = I) => m.box(t, x, y, z, a, k, l, col), swing: Door = { x: 0, z: d, lift: false }; if (!e) return { ...swing, lift: true };
  const tub = (x: number, y: number, a: number, k: number, l: number, col = WALL) => { B(x, y, 0, a, k, 2, col); B(x, y, 2, 2, k, l - 2, col); B(x + a - 2, y, 2, 2, k, l - 2, col); B(x + 2, y, 2, a - 4, 2, l - 2, col); B(x + 2, y + k - 2, 2, a - 4, 2, l - 2, col); };
  if (e.kind === 'desk') {
    // Caisse, joues et dessus incliné du pupitre.
    tub(20, 330, w - 40, h - 330, 460); const cheek: [number, number][] = [[30, 0], [30, 60], [40 + 400 * Math.sin(A), 60 + 400 * Math.cos(A) + 8], [330, 440], [330, 0]]; b.solid.prism(I, 0, 3, cheek, WALL); b.solid.prism(I, w - 3, 3, cheek, WALL); B(3, 30, 0, w - 6, 300, 2, WALL); B(3, 30, 2, w - 6, 2, 58, WALL); const y0 = 40 + 400 * Math.sin(A); B(3, y0, 60 + 400 * Math.cos(A), w - 6, 330 - y0, 2, DOOR); B(3, 328, 2, w - 6, 2, 438, WALL);
    b.solid.box(SLOPE(d), 3, 0, d - 2, w - 6, 400, 2, '#eef0ee'); const p = c.items.length ? BACK : 0; if (p) B((w - e.pw) / 2, h - 540, p - 2, e.pw, 520, 2, PLATE);
    B(22, 334, 460, w - 44, h - 340, 2, DOOR, o.solid); o.solid.rod(I, 'z', w - 44, 600, 462, 9, 5, '#8b929a'); return { ...swing, lift: true };
  }
  if (e.kind === 'mod') {
    tub(0, 0, w, h, d - 14, '#eceeee'); const oy = (h - e.ph) / 2, n = e.rows ?? 1, k = e.ph / n; let y = 0;
    // Plastron percé d'une fenêtre par rangée.
    for (let i = 0; i <= n; i++) { const to = i < n ? oy + (i + 0.5) * k - 23 : h; B(0, y, d - 16, w, to - y, 3, '#f7f8f7', o.solid); if (i < n) { const x = (w - e.pw) / 2; B(0, to, d - 16, x - 3, 46, 3, '#f7f8f7', o.solid); B(w - x + 3, to, d - 16, x - 3, 46, 3, '#f7f8f7', o.solid); y = to + 46; } }
    return { ...swing, lift: true };
  }
  if (e.kind === 'buttons') { tub(0, 0, w, h, d - 6, e.brand === 'legrand' ? '#7c848c' : '#4a4f55'); B(0, 0, d - 6, w, h, 6, '#e8eaea', o.solid); for (const x of [6, w - 6]) for (const y of [6, h - 6]) o.solid.rod(I, 'z', x, y, d, 2.4, 0.8, '#7d848c'); return swing; }
  if (e.kind === 'junction') { tub(0, 0, w, h, d - 16, '#d9dcdc'); B(0, 0, d - 16, w, h, 16, '#e4e6e6', o.solid); for (const x of [9, w - 9]) for (const y of [9, h - 9]) o.solid.rod(I, 'z', x, y, d, 4, 1, '#8b929a'); return { ...swing, lift: true }; }
  // Coffret mural ou armoire au sol : cuve, retour de tôle, platine, porte, serrures et charnières.
  tub(0, 0, w, h, d - 20); const lip = 12, zl = d - 22; B(2, 2, zl, lip, h - 4, 2, WALL); B(w - 2 - lip, 2, zl, lip, h - 4, 2, WALL); B(2 + lip, 2, zl, w - 4 - 2 * lip, lip, 2, WALL); B(2 + lip, h - 2 - lip, zl, w - 4 - 2 * lip, lip, 2, WALL);
  B((w - e.pw) / 2, (h - e.ph) / 2, BACK - 2, e.pw, e.ph, 2, PLATE); if (e.kind === 'floor') { B(0, h, 0, w, c.base, 3, '#4d5359'); B(0, h, d - 23, w, c.base, 3, '#4d5359'); B(0, h, 0, 3, c.base, d - 20, '#4d5359'); B(w - 3, h, 0, 3, c.base, d - 20, '#4d5359'); }
  const D = o.solid; D.box(I, 0, 0, d - 2, w, h, 2, DOOR); D.box(I, 6, 6, d - 9, w - 12, h - 12, 2, '#dcdfde', 255, false); D.box(I, 0, 0, d - 18, 2, h, 16, DOOR); D.box(I, w - 2, 0, d - 18, 2, h, 16, DOOR); D.box(I, 2, 0, d - 18, w - 4, 2, 16, DOOR); D.box(I, 2, h - 2, d - 18, w - 4, 2, 16, DOOR);
  for (const k of h > 1000 ? [0.2, 0.5, 0.8] : h > 500 ? [0.22, 0.78] : [0.5]) { D.rod(I, 'z', w - 20, h * k, d, 8.5, 4, '#7f868e'); D.box(I, w - 21, h * k - 5, d + 4, 2, 10, 1, '#3c4248'); } for (const k of h > 1000 ? [0.12, 0.5, 0.88] : [0.14, 0.86]) b.solid.rod(I, 'y', 5, h * k - 18, d - 12, 4, 36, '#aab0b6');
  if (c.kind !== 'pneu') bolt(o, I, w - (w > 350 ? 62 : 42), h - 42, d + 0.2, Math.min(26, w * 0.07)); return swing;
}
/** Rails, goulottes et presse-étoupes. */
function fittings(c: Cabinet, b: Group, cover: Mesh) {
  const I = shift(0, 0, 0), m = b.solid, mod = c.enc?.kind === 'mod';
  for (const r of c.rails) { const row = c.items.filter((i) => i.on === 'rail' && Math.abs(i.y + i.h / 2 - r.y) < 60), z = mod ? Math.min(c.d - 80, ...row.map((i) => i.z)) - 7.5 : BACK; m.box(I, r.x, r.y - 13.5, z, r.w, 27, 1, ZINC); for (const s of [-1, 1]) { m.box(I, r.x, r.y + s * 13 - 0.5, z, r.w, 1, 7.5, ZINC, 255, false); m.box(I, r.x, s < 0 ? r.y - 17.5 : r.y + 13, z + 6.5, r.w, 4.5, 1, ZINC); } if (r.spare) b.labels.push({ m: I, x: r.x + r.w / 2, y: r.y, z: z + 2, s: 'Réserve', fs: 11, c: '#56606c', tag: true }); }
  for (const q of c.ducts) {
    const L = q.v ? q.h : q.w, n = Math.max(1, Math.floor(L / 12.5)), z0 = BACK, z1 = BACK + q.d - 8; m.box(I, q.x, q.y, z0, q.w, q.h, 1.2, DUCT);
    const walls: [number, number, number, number][] = q.v ? [[q.x, q.y, 1.4, q.h], [q.x + q.w - 1.4, q.y, 1.4, q.h]] : [[q.x, q.y, q.w, 1.4], [q.x, q.y + q.h - 1.4, q.w, 1.4]];
    for (const [x, y, w, h] of walls) { m.box(I, x, y, z0, w, h, 14, DUCT, 255, false); m.box(I, x, y, z1 - 3, w, h, 3, DUCT); for (let i = 0; i < n; i++) { const a = (i + 0.2) * (L / n); if (q.v) m.box(I, x, y + a, z0 + 14, w, 7, z1 - z0 - 17, DUCT, 255, false); else m.box(I, x + a, y, z0 + 14, 7, h, z1 - z0 - 17, DUCT, 255, false); } }
    cover.box(I, q.x, q.y, z1, q.w, q.h, 8, '#d9dee3');
  }
  for (const { x, y, z, nut, up } of c.glands) { const r = nut / 2; if (up) { m.rod(I, 'y', x, y - 5, z, r, 5, '#3f454b'); m.rod(I, 'y', x, y - 18, z, r * 0.7, 13, '#4a5057', r * 0.86); } else { m.rod(I, 'y', x, y, z, r, 5, '#3f454b'); m.rod(I, 'y', x, y + 5, z, r * 0.86, 13, '#4a5057', r * 0.7); } if (c.enc) m.rod(I, 'y', x, up ? y + 2 : y - 7, z, r * 0.95, 5, '#8f979f'); }
}
const glandZ = (c: Cabinet) => Math.min(c.d - 24, BACK + 47.5);
/** Châssis de la machine, ou mur des locaux, derrière les appareils extérieurs. */
function ground(c: Cabinet, b: Group) {
  const I = shift(0, 0, 0), high = c.items.filter((i) => i.y + i.h < c.h - 5 && i.on === 'free'), home = c.title === 'Dans les locaux'; if (!high.length) return;
  const y0 = Math.max(0, Math.min(...high.map((i) => i.y)) - 40), y1 = home ? c.h : Math.max(...high.map((i) => i.y + i.h)) + 30; b.solid.box(I, 0, y0, -14, c.w, y1 - y0, 12, home ? '#eef0ea' : '#dde2e7');
  if (!home) for (const x of [0, c.w - 40]) { b.solid.box(I, x, y0, -54, 40, c.h - y0, 40, '#c3cad1'); b.solid.box(I, x - 20, c.h - 8, -120, 80, 8, 200, '#8a929b'); }
}

export function sceneOf(o: Plan): Scene {
  const home = o.homely, cabs: CabScene[] = [], picks: Pick[] = [], outside = group(), cables = new Mesh(), ids = new Map<string, number>(), all = [...o.cabs, ...(o.field ? [o.field] : [])]; let x = 0, next = 1, wire = 0;
  for (const c of all) {
    const field = c.kind === 'terrain', stand = !field && c.base <= 100, swing = c.enc && (c.enc.kind === 'wall' || c.enc.kind === 'floor'), low = field || c.kind === 'hydrau' && !c.enc; if (cabs.length) x += (swing ? c.w * 0.45 : 0) + (low ? 350 : 260);
    // Repère du monde : x vers la droite, y vers le haut depuis le sol, z vers l'observateur depuis le mur.
    const m: Move = [1, 0, 0, x, 0, -1, 0, c.base + c.h, 0, 0, 1, field ? (home ? 14 : 200) : stand ? 170 : 0], body = group(), door = group(), cover = new Mesh(), wires = new Mesh(), doorWires = new Mesh(), I = shift(0, 0, 0), hinge = shell(c, body, door), loops: CabScene['loops'] = [], desk = c.enc?.kind === 'desk'; fittings(c, body, cover); if (field) ground(c, body);
    const tilt = desk ? SLOPE(c.d) : shift(0, 0, 0);
    for (const i of c.items) {
      const front = isDoor(i), id = next++, here = compose(front ? tilt : shift(0, 0, 0), shift(i.x, i.y, i.z)); if (!ids.has(i.id)) ids.set(i.id, id); for (const s of i.ids) if (!ids.has(s)) ids.set(s, id);
      put(front && !desk ? door : body, here, i, id, true); picks.push({ item: i, cab: c.key, door: front && !desk, box: boxOf(compose(m, front ? tilt : shift(0, 0, 0)), i.x, i.y, Math.max(i.z, 0), i.w, i.h, front ? 34 : i.d) });
    }
    // Nom des borniers sur la platine.
    const strips = new Map<string, Item>(); for (const i of c.items) if (i.look === 'term') { const k = `${i.tag}|${i.y}`, q = strips.get(k); if (!q || i.x < q.x) strips.set(k, i); } for (const i of strips.values()) body.labels.push({ m: shift(0, 0, 0), x: i.x + i.tag.length * 3.4, y: i.y - 8, z: BACK + 1, s: i.tag, fs: 10, c: '#1b2a44', bg: '#ffffff', bold: true, tag: true });
    for (const s of c.strands) {
      const id = WIRE0 + wire++, r = Math.max(0.9, s.od / 2), pe = s.kind === 'pe' ? '#f2d000' : undefined; if (s.pts.length > 1) { wires.id = id; wires.tube(I, soften(desk && s.door ? s.pts.slice(0, -2) : s.pts, 9), r, s.hex, pe); }
      if (s.door && s.door.length > 1) { doorWires.id = wires.id = id; if (desk) wires.tube(I, soften([...(s.pts.length > 1 ? [s.pts[s.pts.length - 3], [s.pts[s.pts.length - 3][0], 352, 110 + (id % 7) * 5] as P3] : []), ...(s.pts.length > 1 ? [[s.door[s.door.length - 1][0], 356, s.door[0][2]] as P3, ...s.door.slice(-2)] : s.door).map((q) => apply(tilt, q[0], q[1], q[2] - 8))], 22), r, s.hex, pe); else doorWires.tube(I, soften(s.door, 9), r, s.hex, pe); if (s.pts.length > 1 && !desk) loops.push({ a: s.pts[s.pts.length - 1], b: s.door[0], r, c: s.hex, ...(pe ? { c2: pe } : {}), id }); }
    }
    if (swing && c.kind !== 'pneu') loops.push({ a: [24, c.h - 46, c.d - 40], b: [26, c.h - 46, c.d - 14], r: 3.2, c: '#1c9a45', c2: '#f2d000', id: 0 });
    const box = boxOf(m, 0, 0, 0, c.w, c.h, c.d); if (!c.enc) for (const i of c.items) { const q = boxOf(m, i.x, i.y, i.z, i.w, i.h, i.d); grow(box, q.min); grow(box, q.max); } cabs.push({ key: c.key, c, m, box, body, cover, wires, door, doorWires, hinge, loops }); x += c.w;
  }
  // Dans un bâtiment, les conduits sont encastrés.
  if (!home) link(o, cabs, outside, cables, ids, WIRE0 + wire);
  // La porte ouverte de la première armoire dépasse sur la gauche.
  const box = none(); for (const c of cabs) { grow(box, c.box.min); grow(box, c.box.max); if (!c.hinge.lift && c.door.solid.m && !isPad(c.c)) grow(box, [c.box.min[0] - c.c.w * 0.4, c.box.max[1], c.box.max[2]]); } if (!cabs.length) { grow(box, [0, 0, 0]); grow(box, [1000, 1500, 300]); } box.min[1] = 0; return { cabs, outside, cables, picks, box, ids, strands: wire };
}

/** Câbles entre coffrets et vers la machine, puis tuyaux d'air et d'huile. */
function link(o: Plan, cabs: CabScene[], g: Group, mesh: Mesh, ids: Map<string, number>, first: number) {
  const by = new Map(cabs.map((c) => [c.key, c])), field = by.get('~'), I = shift(0, 0, 0), bottoms = cabs.filter((c) => c.c.enc && c.c.base > 150).map((c) => c.c.base), ty = bottoms.length ? Math.max(90, Math.min(...bottoms) - 170) : 60, x0 = Math.min(0, ...cabs.map((c) => c.box.min[0])) - 260; let lane = 0, far = -Infinity;
  /** Du dessous d'un coffret au chemin de câbles : tout droit, ou par le sol puis derrière s'il est posé à terre. */
  const rise = (c: CabScene, p: P3, y: number, z: number): P3[] => (c.key !== '~' && c.m[11] > 100 ? [[p[0], 14, p[2]], [p[0], 14, z], [p[0], y, z]] : [[p[0], y, p[2]], [p[0], y, z]]);
  /** Du chemin de câbles à un coffret ou à un appareil de la machine : derrière le châssis, ou au sol puis derrière l'appareil. */
  const tail = (key: string, b: P3, y: number, z: number): P3[] => {
    const i = key.startsWith('~') ? field?.c.items.find((q) => `~${q.id}` === key) : undefined; if (!i) return [...rise(by.get(key)!, b, y, z).reverse(), b];
    const low = (q: Item) => q.on === 'free' && q.y + q.h > field!.c.h - 5; if (low(i)) {
      // Au sol, il passe entre les appareils des files de derrière.
      const X = field!.m[3], back = field!.m[11] + i.z - 40, wall = field!.c.items.filter((q) => low(q) && q.z < i.z).map((q) => [X + q.x - 14, X + q.x + q.w + 14]), free = (x: number) => wall.every(([p, q]) => x <= p || x >= q), x = [b[0], ...wall.flat()].filter(free).sort((p, q) => Math.abs(p - b[0]) - Math.abs(q - b[0]))[0] ?? b[0];
      return [[x, y, z], [x, 14, z], [x, 14, back], ...(x === b[0] ? [] : [[b[0], 14, back] as P3]), [b[0], b[1] - 8, back], [b[0], b[1] - 8, b[2]]];
    }
    // Le bâti d'une machine est devant le chemin de câbles ; dans des locaux, le câble se rapproche du mur.
    const zb = field!.m[11] > 100 ? z : Math.min(z, 90); return [[b[0], y, z], ...(zb < z ? [[b[0], y, zb] as P3] : []), [b[0], b[1] - 34, zb], [b[0], b[1] - 34, b[2]], b];
  };
  const spot = (key: string, k: Cable): P3 | null => {
    if (key === '~réseau') return null; const c = by.get(key);
    if (c && key !== '~') { const n = c.c.glands.find((q) => q.cable === k); return n ? apply(c.m, n.x, n.up ? n.y - 16 : n.y + (c.c.base < 60 ? -30 : 16), n.z) : apply(c.m, c.c.w * 0.3, c.c.h * 0.8, 20); }
    if (!field || !key.startsWith('~')) return null; const i = field.c.items.find((q) => `~${q.id}` === key); return i ? apply(field.m, i.x + (i.look === 'curtain' && i.w > 100 ? 20 : i.w * (i.look === 'motor' ? 0.44 : 0.5)), i.look === 'motor' ? i.y + 14 : i.y + i.h, i.z + (i.look === 'motor' ? i.d * 0.3 : i.d / 2)) : null;
  };
  /** Un câble pris par le dessus contourne la boîte pour redescendre. */
  const over = (key: string, k: Cable, p: P3): P3[] => { const c = by.get(key)?.c; return c?.glands.some((g) => g.up && g.cable === k) ? [p, [p[0], p[1] + 26, p[2]], [p[0] + c.w / 2 + 24, p[1] + 26, p[2]]] : [p]; };
  for (const k of o.links.cables) {
    let a = spot(k.from, k), b = spot(k.to, k); if (k.feed) b = a && [x0, ty, 60]; if (!a || !b) continue; const A = over(k.from, k, a), B = over(k.to, k, b); a = A[A.length - 1]; b = B[B.length - 1]; if (k.feed) [a, b] = [b, a]; const z = 34 + (lane % 9) * 12, y = ty + 4 + Math.floor((lane % 27) / 9) * 9; lane++;
    // Un appareil posé au sol est pris par l'arrière : le câble remonte derrière lui.
    const path = k.feed ? [[x0, y, z] as P3, ...tail(k.from, b, y, z)] : [...A.slice(0, -1), ...tail(k.from, a, y, z).reverse(), ...tail(k.to, b, y, z), ...B.slice(0, -1).reverse()]; far = Math.max(far, ...path.map((q) => q[0])); mesh.id = first + lane; ids.set(`câble|${k.id}`, mesh.id); mesh.tube(I, soften(path, 34), Math.max(2, k.od / 2), k.cores.some((c) => c.kind === 'ph' || c.kind === 'n') ? '#30353a' : '#7d858d'); const t = k.feed ? b : a; g.labels.push({ m: [1, 0, 0, t[0], 0, -1, 0, t[1] - 26, 0, 0, 1, t[2] + k.od / 2 + 1], x: 0, y: 0, z: 0, s: k.id, fs: 9, c: '#1b2a44', bg: '#fff7d1', bold: true, tag: true });
  }
  if (lane) { const L = far - x0 + 60; g.solid.box(I, x0, ty - 3, 14, L, 2, 124, ZINC); g.solid.box(I, x0, ty - 3, 14, L, 34, 1.5, ZINC); g.solid.box(I, x0, ty - 3, 136.5, L, 34, 1.5, ZINC); for (let q = x0 + 200; q < far; q += 900) { g.solid.box(I, q, ty - 13, 2, 26, 10, 136, '#9aa2aa'); } }
  mesh.id = 0;
  // Tuyaux : de proche en proche entre les orifices d'une même conduite.
  interface Port { p: P3; c: CabScene; i: Item; up: boolean; /** orifice sur le côté */ side?: -1 | 1 }
  const floored = (c: CabScene, i: Item) => c.key === '~' && i.on === 'free' && i.y + i.h > c.c.h - 5;
  const place = (e: LinkEnd): Port | null => {
    for (const c of cabs) for (const i of c.c.items) if (i.ids.includes(e.sym)) { if (i.look === 'cyl') { const q = ports(i, i.maker === 'Bosch Rexroth'); return { p: [i.x + q[e.at > 0.5 ? 1 : 0], i.y + 4, i.z + i.d / 2], c, i, up: true }; } if (i.look === 'frl') { if (e.n === '3') return { p: [i.x + i.w / 2, i.y + i.h - 3, i.z + i.d * 0.45], c, i, up: false }; const s = e.n === '1' ? -1 : e.n === '2' ? 1 : e.at < 0.5 ? -1 : 1; return { p: [s < 0 ? i.x + 2 : i.x + i.w - 2, i.y + i.h * 0.42, i.z + i.d * 0.5], c, i, up: false, side: s }; } 
      // Appareil posé au sol, vissé sur un autre ou monté sur une centrale : le tuyau repart toujours par le dessus.
      const ground = floored(c, i), up = e.side < 0 || ground || !!i.host || (c.c.kind === 'hydrau' && !c.c.enc); return { p: [i.x + i.w * (ground ? (e.side < 0 ? 0.3 : 0.7) : 0.2 + 0.6 * e.at), up ? i.y + 3 : i.y + i.h - 3, i.z + i.d * 0.55], c, i, up }; } return null;
  };
  /** Appareils d'un coffret que rencontre, vu de face, un tuyau de rayon `r` allant tout droit d'un point à l'autre. */
  const met = (c: Cabinet, p: P3, q: P3, r: number, but?: Item) => c.items.filter((i) => {
    if (i === but || i.host || (i.on !== 'rail' && i.on !== 'plate' && i.on !== 'free')) return false; let t0 = 0, t1 = 1;
    for (const k of [0, 1]) { const lo = (k ? i.y : i.x) - r - 2, hi = lo + (k ? i.h : i.w) + 2 * r + 4, d = q[k] - p[k]; if (Math.abs(d) < 1e-6) { if (p[k] <= lo || p[k] >= hi) return false; continue; } const u = (lo - p[k]) / d, v = (hi - p[k]) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); } return t1 > t0;
  });
  /** Profondeur où un tuyau passe devant ces appareils, sans toucher la porte. */
  const front = (c: Cabinet, l: Item[], z: number, r: number) => (l.length ? Math.min(c.enc ? c.d - 12 - r : Infinity, Math.max(z, ...l.map((i) => i.z + i.d + r + 4))) : z);
  const holes = new Map<string, { x: number; z: number; r: number }[]>();
  /**
   * Descente d'un tuyau dans un coffret, de la hauteur `y` au passe-cloison percé dans le fond : sous l'orifice si la place est libre,
   * sinon à côté des appareils ou devant eux, jamais devant un bornier ni sur un presse-étoupe ou un autre passage.
   */
  const fall = (q: Port, p: P3, r: number): P3[] => {
    const c = q.c.c, R = r * 2.4, z0 = glandZ(c), used = holes.get(q.c.key) ?? c.glands.filter((g) => !g.up).map((g) => ({ x: g.x, z: g.z, r: g.nut * 0.58 })), along = (x: number) => met(c, p, [x, p[1], 0], r, q.i), down = (x: number) => met(c, [x, p[1], 0], [x, c.h, 0], r); holes.set(q.c.key, used);
    let X = p[0], row = 0, best = Infinity; for (let x = 12 + R; x <= c.w - 12 - R; x += 3) {
      if (q.side && (x - q.p[0]) * q.side < 12) continue; const cost = Math.abs(x - p[0]) + [...along(x), ...down(x)].reduce((n, i) => n + (i.look === 'term' ? 3000 : i.z + i.d + 2 * r + 16 > c.d ? 1500 : 400), 0);
      // Sur plusieurs rangs, de la platine vers la porte, quand le fond est déjà bien percé.
      for (let k = 0; !k || z0 + k * (2 * R + 3) <= c.d - 40 - R; k++) { const z = z0 + k * (2 * R + 3), v = cost + k * 40 + used.filter((h) => Math.hypot(h.x - x, h.z - z) < h.r + R + 1).length * 1e5; if (v < best) { best = v; X = x; row = k; } }
    }
    const zb = z0 + row * (2 * R + 3), l = down(X), zh = front(c, along(X), p[2], r), z = l.length ? front(c, l, zb, r) : zb, y = Math.min(c.h - 40, Math.max(p[1] + 16, ...l.map((i) => i.y + i.h + r + 4))); used.push({ x: X, z: zb, r: R }); q.c.body.solid.rod(I, 'y', X, c.h - 9, zb, R, 26, '#3b4147');
    return [[p[0], p[1], zh], [X, p[1], zh], ...(l.length ? [[X, p[1], z] as P3] : []), [X, y, z], [X, Math.min(c.h - 14, y + 24 + Math.abs(z - zb)), zb], [X, c.h + 20, zb]];
  };
  /** Bout droit d'un tuyau à la sortie d'un orifice, avant le premier coude. */
  const exit = (q: Port, out: number): P3 => (q.side ? [q.p[0] + q.side * out, q.p[1], q.p[2]] : [q.p[0], q.p[1] + (q.up ? -out : out), q.p[2] + 6]);
  /** D'un orifice au chemin de câbles : par le fond du coffret, ou derrière le bâti de la machine. */
  const away = (q: Port, r: number, out: number, y: number, z: number): P3[] => {
    if (floored(q.c, q.i)) { const b = apply(q.c.m, ...q.p); return [b, ...tail(`~${q.i.id}`, [b[0], b[1] + 34, b[2]], y, z).reverse()]; }
    // Sur une centrale, le tuyau monte plus haut que tout le reste ; celui d'un distributeur sort à l'arrière du bloc, devant les filtres.
    const { c } = q.c, [x, v, d] = q.p, unit = c.kind === 'hydrau' && !c.enc, stack = unit ? c.items.filter((i) => i.look === 'ng6') : [], k = stack.indexOf(q.i);
    const X = x + (k % 3) * 20 * (x < q.i.x + q.i.w / 2 ? 1 : -1), Z = q.i.z - 28 - (Math.floor(k / 3) % 2) * 20, high = Math.min(...c.items.map((i) => i.y)) - 26, h = unit ? high : v + (q.up ? -26 : 26), mid = q.i.y + q.i.h / 2;
    const way: P3[] = c.enc ? [q.p, exit(q, out), ...fall(q, exit(q, out), r)] : k >= 0 ? [[X, mid, q.i.z + 4], [X, mid, Z], [X, high, Z], [X, high, -10], [X, c.h - ty, -10]] : [q.p, [x, h, d], [x, h, -10], [x, c.h - ty, -10]], l = way.map((p) => apply(q.c.m, ...p)), e = l[l.length - 1];
    return [...l, ...(c.enc ? rise(q.c, e, y, z) : [[e[0], y, e[2]] as P3, [e[0], y, z] as P3])];
  };
  let hose = 0;
  for (const n of o.links.pipes) {
    const seen = new Set<string>(), l = n.ends.map(place).filter((q): q is Port => !!q && (q.i.look !== 'hpu') && !seen.has(`${q.c.key}|${q.i.id}|${Math.round(q.p[0])}|${q.up}`) && !!seen.add(`${q.c.key}|${q.i.id}|${Math.round(q.p[0])}|${q.up}`)).sort((a, b) => Number(a.c.key === '~') - Number(b.c.key === '~') || Number(a.i.look === 'ng6') - Number(b.i.look === 'ng6') || a.p[1] - b.p[1] || a.p[0] - b.p[0]);
    // Arrivée d'air ou d'huile : elle suit le chemin de câbles jusqu'au traitement d'air, à défaut jusqu'au premier appareil.
    const first = l.find((q) => q.side === -1) ?? (n.feed ? l[0] : undefined); if (first && (n.feed || l.length === 1)) { const oil = first.i.maker === 'Bosch Rexroth', r = oil ? 8 : 5; mesh.tube(I, soften([...away(first, r, 14, ty + 8, 128), [x0, ty + 8, 128]], 40), r, oil ? '#23272b' : HOSE); }
    for (let i = 1; i < l.length; i++) {
      const a = l[i - 1], b = l[i], oil = a.i.maker === 'Bosch Rexroth' || b.i.maker === 'Bosch Rexroth', r = oil ? 8 : 3, col = oil ? '#23272b' : HOSE, out = 14 + (hose++ % 5) * 7;
      if (a.i.host === b.i.id || b.i.host === a.i.id || (a.c === b.c && a.c.c.kind === 'hydrau' && !a.c.c.enc)) continue;
      // Modules de traitement d'air voisins : assemblés l'un à l'autre, sans tuyau.
      const [u, v] = a.p[0] < b.p[0] ? [a, b] : [b, a], step = Math.abs(a.p[1] - b.p[1]); if (a.c === b.c && u.side === 1 && v.side === -1 && v.p[0] - u.p[0] < 40 && step < 20) { a.c.body.solid.box(I, u.p[0] - 1, Math.min(a.p[1], b.p[1]) - 11, u.i.z + 8, v.p[0] - u.p[0] + 2, 22 + step, 34, '#9aa2aa'); continue; }
      if (a.c === b.c && (a.c.c.enc || (Math.abs(a.p[0] - b.p[0]) < 500 && step < 150 && !floored(a.c, a.i) && !floored(b.c, b.i)))) { const A = exit(a, out), B = exit(b, out), over = met(a.c.c, A, B, r), z = front(a.c.c, over, Math.max(a.p[2], b.p[2]) + 26, r); mesh.tube(a.c.m, soften([a.p, A, ...(over.length ? [[A[0], A[1], z], [B[0], B[1], z]] as P3[] : [[(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, z] as P3]), B, b.p], 30), r, col); continue; }
      // D'un coffret à l'autre, ou vers la machine : passe-cloison en bas, puis chemin de câbles.
      const z = 118 + (hose % 3) * 7, y = ty + 6 + (hose % 4) * 7; mesh.tube(I, soften([...away(a, r, out, y, z), ...away(b, r, out, y, z).reverse()], 40), r, col);
    }
  }
}
/** Position d'un point de la porte ouverte de `t` radians, dans le repère du coffret. */
export const swing = (d: Door, t: number): Move => { const c = Math.cos(t), s = -Math.sin(t); return [c, 0, s, d.x - c * d.x - s * d.z, 0, 1, 0, 0, -s, 0, c, d.z + s * d.x - c * d.z].map((v) => (Math.abs(v) < 1e-12 ? 0 : v)) as unknown as Move; };
/** Boucles souples entre la platine et la porte, pour une ouverture donnée. */
export function loopsOf(c: CabScene, t: number): Mesh {
  const m = new Mesh(), door = c.hinge.lift ? shift(0, 0, 0) : swing(c.hinge, t); for (const l of c.loops) { m.id = l.id; const b = apply(door, ...l.b), dir = apply(door, l.b[0] + 1, l.b[1], l.b[2]), u: P3 = [dir[0] - b[0], dir[1] - b[1], dir[2] - b[2]], L = 30 + Math.hypot(b[0] - l.a[0], b[1] - l.a[1], b[2] - l.a[2]) * 0.45, p1: P3 = [l.a[0], l.a[1] + 4, l.a[2] + L], p2: P3 = [b[0] - u[0] * L, b[1] + 4 - u[1] * L, b[2] - u[2] * L], path: P3[] = [];
    for (let i = 0; i <= 10; i++) { const s = i / 10, q = 1 - s, k = [q * q * q, 3 * q * q * s, 3 * q * s * s, s * s * s]; path.push([0, 1, 2].map((j) => k[0] * l.a[j] + k[1] * p1[j] + k[2] * p2[j] + k[3] * b[j]) as P3); } m.tube(shift(0, 0, 0), path, l.r, l.c, l.c2); } return m;
}
