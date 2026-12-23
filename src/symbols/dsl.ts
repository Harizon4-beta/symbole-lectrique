import type { Prim, PrimBase, SimContact, SymbolDef, Term, Dir } from '../model/types';

export const P = (d: string, o: PrimBase & { x?: number; y?: number } = {}): Prim => ({ k: 'p', d, ...o });
export const C = (x: number, y: number, r: number, o: PrimBase = {}): Prim => ({ k: 'c', x, y, r, ...o });
export const R = (x: number, y: number, w2: number, h: number, o: PrimBase & { rx?: number } = {}): Prim => ({ k: 'r', x, y, w2, h, ...o });
export const T = (x: number, y: number, s: string, size = 9, o: PrimBase & { bold?: boolean; anchor?: 'start' | 'middle' | 'end'; turn?: boolean; pin?: number; word?: number } = {}): Prim =>
  ({ k: 't', x, y, s, size, ...o });
export const D = (d: string): Prim => P(d, { dash: true, w: 1 });

export const term = (x: number, y: number, n: string, dir: Dir, hide?: boolean): Term => ({ x, y, n, dir, ...(hide ? { hide } : {}) });
export const top = (x: number, n: string, y = 0) => term(x, y, n, 'N');
export const bot = (x: number, n: string, y = 60) => term(x, y, n, 'S');

export const POLE = 40;
export const xs = (n: number, x0 = 0) => Array.from({ length: n }, (_, i) => x0 + i * POLE);

/** Lame d'un contact à fermeture (repos : ouverte ; actionné : fermée). */
export const bladeNO = (x: number, y = 0, st = {}): Prim[] => [
  P(`M${x} ${y + 40}L${x - 12} ${y + 17}`, { st: 'off', ...st }),
  P(`M${x} ${y + 40}V${y + 20}`, { st: 'on', ...st }),
];
/** Contact à fermeture complet, de y à y + 60. */
export const NO = (x = 0, y = 0, st = {}): Prim[] => [P(`M${x} ${y}v20M${x} ${y + 40}v20`), ...bladeNO(x, y, st)];
/** Contact à ouverture complet. */
export const NC = (x = 0, y = 0): Prim[] => [
  P(`M${x} ${y}v20h10M${x} ${y + 40}v20`),
  P(`M${x} ${y + 40}L${x + 11} ${y + 15}`, { st: 'off' }),
  P(`M${x} ${y + 40}L${x + 20} ${y + 23}`, { st: 'on' }),
];
/** Liaison mécanique vers la lame, arrêtée au bon endroit selon l'état. */
export const linkNO = (from: number, x = 0, y = 29): Prim[] => [D(`M${from} ${y}H${x - 6}`), P(`M${x - 6} ${y}H${x}`, { dash: true, w: 1, st: 'on' })];
export const linkNC = (from: number, x = 0, y = 29): Prim[] => [D(`M${from} ${y}H${x + 5}`)];

export const cNO = (a: number, b: number, o: Partial<SimContact> = {}): SimContact => ({ a, b, ...o });
export const cNC = (a: number, b: number, o: Partial<SimContact> = {}): SimContact => ({ a, b, nc: true, ...o });

/** Curseur ou sortie analogique `out` entre `v` et `g` : fraction de la tension à chaque cran. */
export const analog = (out: number, v: number, g: number, part = [0, 0.25, 0.5, 0.75, 1], r = 10000): SimContact[] =>
  part.flatMap((k, pos) => [{ a: out, b: v, z: Math.max(1, r * (1 - k)), pos }, { a: out, b: g, z: Math.max(1, r * k), pos }]);

/** Demi-lune des pôles de contacteur. */
export const moon = (x: number, y = 0) => P(`M${x} ${y + 10}a5 5 0 0 0 0 10`);
/** Croix « fonction disjoncteur ». */
export const cross = (x: number, y = 20) => P(`M${x - 4} ${y - 4}l8 8M${x + 4} ${y - 4}l-8 8`);
/** Trait « fonction sectionnement ». */
export const bar = (x: number, y = 20) => P(`M${x - 6} ${y}h12`);
export const zig = (x: number, y: number) => `M${x} ${y}h8v10h-8`;

export const PH_IN = ['1/L1', '3/L2', '5/L3', '7/N'];
export const PH_OUT = ['2/T1', '4/T2', '6/T3', '8/N'];
export const numIn = (n: number, neutral = false) => xs(n).map((_, i) => (neutral && i === n - 1 ? 'N' : String(2 * i + 1)));
export const numOut = (n: number, neutral = false) => xs(n).map((_, i) => (neutral && i === n - 1 ? 'N' : String(2 * i + 2)));

/** Bornes amont puis aval, dans l'ordre des pôles : amont i, aval n + i. */
export const poles = (n: number, h: number, a: string[], b: string[]): Term[] => [
  ...xs(n).map((x, i) => top(x, a[i])),
  ...xs(n).map((x, i) => bot(x, b[i], h)),
];
export const polesSim = (n: number): SimContact[] => xs(n).map((_, i) => cNO(i, n + i));

/** Rectangle (cartouche fusible) porté par la lame. */
export const fuseOnBlade = (x: number): Prim[] => {
  const ax = x - 2.5, ay = 35, bx = x - 9.5, by = 21.5;
  const l = Math.hypot(bx - ax, by - ay), nx = (-(by - ay) / l) * 3.6, ny = ((bx - ax) / l) * 3.6;
  const f = (v: number) => v.toFixed(1);
  return [
    P(`M${f(ax + nx)} ${f(ay + ny)}L${f(bx + nx)} ${f(by + ny)}L${f(bx - nx)} ${f(by - ny)}L${f(ax - nx)} ${f(ay - ny)}Z`, { st: 'off' }),
    R(x - 3.6, 23, 7.2, 14, { st: 'on' }),
  ];
};

export const box = (x: number, y: number, w: number, h: number) => R(x, y, w, h);
/** Losange « sensible à une proximité ». */
export const diamond = (x: number, y: number, r = 10) => P(`M${x - r} ${y}L${x} ${y - r}L${x + r} ${y}L${x} ${y + r}ZM${x - 2} ${y - 5}v10M${x + 2} ${y - 5}v10`);

/** Pointe de flèche pleine, la pointe en `x`, `y`, dirigée selon `dx`, `dy`. */
export const tip = (x: number, y: number, dx: number, dy: number, size = 6): Prim => {
  const l = Math.hypot(dx, dy), u = dx / l, v = dy / l, bx = x - u * size, by = y - v * size, w = size * 0.42, f = (n: number) => Number(n.toFixed(1));
  return P(`M${f(x)} ${f(y)}L${f(bx - v * w)} ${f(by + u * w)}L${f(bx + v * w)} ${f(by - u * w)}Z`, { fill: 'ink', w: 0.5 });
};
/** Le même dessin, déplacé. */
export const shift = (prims: Prim[], dx: number, dy: number): Prim[] => prims.map((p) => ({ ...p, x: (p.x ?? 0) + dx, y: (p.y ?? 0) + dy }) as Prim);
/** Borne facultative. */
export const opt = (t: Term): Term => ({ ...t, opt: true });

export type Extra = Partial<Omit<SymbolDef, 'id' | 'name' | 'prefix' | 'prims' | 'terms'>>;
/** Bibliothèque en cours d'écriture : `group` ouvre une rubrique, `add` y range un symbole. */
export function shelf(cat: string) {
  const defs: SymbolDef[] = [];
  let sub = '';
  return {
    defs,
    group: (name: string) => { sub = name; },
    add: (id: string, name: string, prefix: string, prims: Prim[], terms: Term[], x: Extra = {}): SymbolDef => {
      const d: SymbolDef = { id, name, cat, sub, prefix, family: 'main', prims, terms, ...x };
      defs.push(d);
      return d;
    },
  };
}
