import type { Dir, Prim, Shape, SymbolDef } from './types';
import { boxOf, primPoints, uid, type Box } from './geom';

/** Comportements proposés pour un symbole dessiné par l'utilisateur. */
export const KINDS: { id: string; name: string; terms: number; hint: string }[] = [
  { id: 'none', name: 'Aucun, dessin seul', terms: 0, hint: '' },
  { id: 'no', name: 'Contact NO à deux états', terms: 2, hint: 'Se ferme au toucher pendant la simulation.' },
  { id: 'nc', name: 'Contact NC à deux états', terms: 2, hint: 'S’ouvre au toucher pendant la simulation.' },
  { id: 'push-no', name: 'Poussoir NO', terms: 2, hint: 'Fermé tant que vous appuyez.' },
  { id: 'push-nc', name: 'Poussoir NC', terms: 2, hint: 'Ouvert tant que vous appuyez.' },
  { id: 'aux-no', name: 'Contact de relais NO', terms: 2, hint: 'Suit la bobine de même repère.' },
  { id: 'aux-nc', name: 'Contact de relais NC', terms: 2, hint: 'Suit la bobine de même repère.' },
  { id: 'coil', name: 'Bobine de relais', terms: 2, hint: 'Commande les contacts de même repère.' },
  { id: 'lamp', name: 'Voyant ou lampe', terms: 2, hint: 'S’allume sous tension.' },
  { id: 'load', name: 'Autre récepteur', terms: 2, hint: 'Signalé actif sous tension.' },
  { id: 'm3', name: 'Moteur triphasé', terms: 3, hint: 'Tourne selon l’ordre des phases.' },
];

function behaviour(kind: string, n: number): Partial<SymbolDef> {
  const pairs = Array.from({ length: Math.floor(n / 2) }, (_, i) => [2 * i, 2 * i + 1] as const);
  const k = KINDS.find((x) => x.id === kind);
  if (!k || kind === 'none' || n < k.terms) return { family: 'main' };
  const nc = kind.endsWith('nc');
  if (/no$|nc$/.test(kind)) {
    const contacts = pairs.map(([a, b]) => ({ a, b, nc }));
    if (kind.startsWith('aux')) return { family: 'slave', linkTo: ['KM', 'KA', 'KT', 'KC', 'KL'], sim: { contacts, by: 'slave' } };
    return { family: 'main', sim: { contacts, by: kind.startsWith('push') ? 'push' : 'toggle' } };
  }
  if (kind === 'coil') return { family: 'main', params: ['un'], sim: { coil: { a: 0, b: 1, type: 'coil' }, loads: [{ a: 0, b: 1, z: 2000 }], role: 'coil' } };
  if (kind === 'm3') return { family: 'main', sim: { loads: [0, 1, 2].map((a) => ({ a, b: -1, z: 20 })), role: 'motor3' } };
  return { family: 'main', sim: { loads: [{ a: 0, b: 1, z: kind === 'lamp' ? 1500 : 400 }], role: kind === 'lamp' ? 'lamp' : 'load' } };
}

/** Arc passant par trois points, sous forme de tracé SVG. */
export function arcPath(x1: number, y1: number, mx: number, my: number, x2: number, y2: number): string {
  const d = 2 * (x1 * (my - y2) + mx * (y2 - y1) + x2 * (y1 - my));
  if (Math.abs(d) < 1e-6) return `M${x1} ${y1}L${x2} ${y2}`;
  const s1 = x1 * x1 + y1 * y1, sm = mx * mx + my * my, s2 = x2 * x2 + y2 * y2;
  const cx = (s1 * (my - y2) + sm * (y2 - y1) + s2 * (y1 - my)) / d, cy = (s1 * (x2 - mx) + sm * (x1 - x2) + s2 * (mx - x1)) / d;
  const r = Math.hypot(x1 - cx, y1 - cy);
  const cross = (x2 - x1) * (my - y1) - (y2 - y1) * (mx - x1);
  const side = (x2 - x1) * (cy - y1) - (y2 - y1) * (cx - x1);
  const large = side * cross > 0 ? 1 : 0;
  return `M${x1} ${y1}A${+r.toFixed(2)} ${+r.toFixed(2)} 0 ${large} ${cross > 0 ? 0 : 1} ${x2} ${y2}`;
}

export function shapePrim(s: Shape): Prim | null {
  switch (s.t) {
    case 'line': return { k: 'p', d: `M${s.x1} ${s.y1}L${s.x2} ${s.y2}`, dash: s.dash };
    case 'rect': return { k: 'r', x: s.x, y: s.y, w2: s.w, h: s.h, dash: s.dash, fill: s.solid ? 'ink' : undefined };
    case 'circle': return { k: 'c', x: s.x, y: s.y, r: s.r, dash: s.dash, fill: s.solid ? 'ink' : undefined };
    case 'arc': return { k: 'p', d: arcPath(s.x1, s.y1, s.mx, s.my, s.x2, s.y2), dash: s.dash };
    case 'text': return { k: 't', x: s.x, y: s.y, s: s.s, size: s.size };
    case 'prim': return { ...s.prim, x: (s.prim.x ?? 0) + s.x, y: (s.prim.y ?? 0) + s.y } as Prim;
    case 'term': return null;
  }
}
export const shapeBox = (s: Shape): Box => { const p = shapePrim(s); return p ? boxOf(primPoints(p)) : { x: (s as { x: number }).x, y: (s as { y: number }).y, w: 0, h: 0 }; };

export function moveShape(s: Shape, dx: number, dy: number): Shape {
  if (s.t === 'line') return { ...s, x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy };
  if (s.t === 'arc') return { ...s, x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy, mx: s.mx + dx, my: s.my + dy };
  return { ...s, x: s.x + dx, y: s.y + dy };
}

/** Sens de sortie d'une borne : le côté du dessin dont elle est la plus proche. */
export function termDir(t: { x: number; y: number }, b: Box): Dir {
  const d: [Dir, number][] = [['N', t.y - b.y], ['S', b.y + b.h - t.y], ['W', t.x - b.x], ['E', b.x + b.w - t.x]];
  return d.sort((a, c) => a[1] - c[1])[0][0];
}

/** Assemble la définition d'un symbole personnalisé à partir de ses formes. */
export function buildDef(o: { id: string; name: string; prefix: string; cat: string; kind: string; shapes: Shape[] }): SymbolDef {
  const terms = o.shapes.filter((s): s is Extract<Shape, { t: 'term' }> => s.t === 'term');
  const prims = o.shapes.map(shapePrim).filter((p): p is Prim => !!p);
  const body = boxOf([...prims.flatMap(primPoints)]);
  // L'origine est ramenée sur la première borne pour garder les raccordements sur la grille.
  const ox = terms.length ? Math.min(...terms.map((t) => t.x)) : Math.round((body.x + body.w / 2) / 10) * 10;
  const oy = terms.length ? Math.min(...terms.map((t) => t.y)) : Math.round((body.y + body.h / 2) / 10) * 10;
  return {
    id: o.id, name: o.name, prefix: o.prefix, cat: o.cat, custom: true, kind: o.kind, shapes: o.shapes, family: 'main',
    prims: prims.map((p) => ({ ...p, x: (p.x ?? 0) - ox, y: (p.y ?? 0) - oy }) as Prim),
    terms: terms.map((t) => ({ x: t.x - ox, y: t.y - oy, n: t.n, dir: termDir(t, boxOf([{ x: body.x, y: body.y }, { x: body.x + body.w, y: body.y + body.h }, ...terms])) })),
    ...behaviour(o.kind, terms.length),
  };
}

/** Décompose un symbole existant pour servir de point de départ. */
export function shapesFrom(def: SymbolDef): Shape[] {
  if (def.shapes) return def.shapes.map((s) => ({ ...s, id: uid() }));
  const b = boxOf([...def.prims.flatMap(primPoints), ...def.terms]);
  const cx = Math.round((b.x + b.w / 2) / 10) * 10, cy = Math.round((b.y + b.h / 2) / 10) * 10;
  return [
    ...def.prims.filter((p) => p.st !== 'on').map((p): Shape => {
      const { st: _s, pos: _p, ...prim } = p;
      return { id: uid(), t: 'prim', x: -cx, y: -cy, prim: (prim.fill === 'lamp' ? { ...prim, fill: undefined } : prim) as Prim };
    }),
    ...def.terms.map((t): Shape => ({ id: uid(), t: 'term', x: t.x - cx, y: t.y - cy, n: t.n, dir: t.dir })),
  ];
}
