import type { Actuation, Dir, Fluid, FluidPath, Mark, Prim, PrimBase, Sim, SymbolDef, Term } from '../model/types';
import { C, D, opt, P, R, shelf, T, term, tip, type Extra } from './dsl';

/**
 * Symboles hydrauliques et pneumatiques, au module de la norme ISO 1219-1 : 1 M = 2,5 mm, un pas de grille.
 * Triangle plein : huile ; triangle ouvert : air ; trait interrompu : pilotage ou drain.
 * Les cases d'un distributeur sont décrites une seule fois : elles servent au dessin et à la simulation.
 */
const { add, group, defs } = shelf('fluid');
export const FLUID: SymbolDef[] = defs;

type Kind = 'air' | 'oil';
/** Trait mixte : enveloppe de plusieurs appareils. */
const chain: PrimBase = { dash: 'mix', w: 1.4 };
const thin = { w: 1.2 }, ink = { fill: 'ink' as const, w: 0.5 }, paper = { fill: 'paper' as const };
const num = (n: number) => Number(n.toFixed(2));

/** Orifice d'une conduite principale, dont le nom s'affiche ou non. */
const port = (x: number, y: number, n: string, dir: Dir, hide = false): Term => ({ ...term(x, y, n, dir, hide), fl: 'main' });
const end = (x: number, y: number, n: string, dir: Dir) => port(x, y, n, dir, true);
/** Orifice de pilotage ou de drain. */
const pil = (x: number, y: number, n: string, dir: Dir, hide = false): Term => ({ ...term(x, y, n, dir, hide), fl: 'pilot' });
const sim = (fluid: Fluid, x: Partial<Sim> = {}): { sim: Sim } => ({ sim: { ...x, fluid } });
const bar = (n: number) => ({ params: ['bar' as const], defaults: { bar: n } });

const dot = (x: number, y: number) => C(x, y, 2.6, ink);
const ride = (prims: Prim[], mv: number): Prim[] => prims.map((p) => ({ mv, ...p }));
/** Triangle d'énergie, la pointe en x, y et dirigée selon dx, dy : plein pour l'huile, ouvert pour l'air. */
const nrg = (k: Kind, x: number, y: number, dx: number, dy: number, s = 15, o: PrimBase = {}): Prim => {
  const bx = x - dx * s, by = y - dy * s, w = s * 0.6;
  return P(`M${num(x)} ${num(y)}L${num(bx - dy * w)} ${num(by + dx * w)}L${num(bx + dy * w)} ${num(by - dx * w)}Z`, { ...(k === 'oil' ? { fill: 'ink' as const } : {}), w: 1.4, ...o });
};
/** Trait fléché : la pointe pleine touche l'arrivée. */
const run = (x: number, y: number, u: number, v: number, both = false, s = 9): Prim[] => {
  const l = Math.hypot(u - x, v - y), a = ((u - x) / l) * s * 0.7, b = ((v - y) / l) * s * 0.7;
  return [P(`M${num(both ? x + a : x)} ${num(both ? y + b : y)}L${num(u - a)} ${num(v - b)}`, { w: 1.5 }), tip(u, v, u - x, v - y, s), ...(both ? [tip(x, y, x - u, y - v, s)] : [])];
};
/** Réglage : grande flèche en travers de l'organe. */
const adj = (x: number, y: number, u: number, v: number): Prim[] => run(x, y, u, v, false, 8).map((p) => ({ ...p, ...(p.fill ? {} : thin) }));
/** Ressort : horizontal de x à x + 25 (ou x - 25), ou vertical. */
const coil = (x: number, y: number, s = 1, h = 20, n = 5, l = 25) => P(Array.from({ length: n + 1 }, (_, i) => `${i ? 'L' : 'M'}${num(x + (s * l * i) / n)} ${i % 2 ? y + h : y}`).join(''), { w: 1.5 });
const coilV = (x: number, y: number, s = 1, h = 16, n = 5, l = 22) => P(Array.from({ length: n + 1 }, (_, i) => `${i ? 'L' : 'M'}${i % 2 ? x + h / 2 : x - h / 2} ${num(y + (s * l * i) / n)}`).join(''), { w: 1.5 });
/** Clapet anti-retour vertical, la bille en x, y : passage libre vers le haut, ou vers le bas. */
const ball = (x: number, y: number, up = true): Prim[] => [C(x, y, 5, { fill: 'paper', w: 1.5 }), P(up ? `M${x - 9} ${y - 2}L${x} ${y + 7}L${x + 9} ${y - 2}` : `M${x - 9} ${y + 2}L${x} ${y - 7}L${x + 9} ${y + 2}`, { w: 1.5 })];
/** Étranglement sur une conduite verticale. */
const arcs = (x: number, y: number, h = 15) => P(`M${x - 9} ${y - h}Q${x + 1} ${y} ${x - 9} ${y + h}M${x + 9} ${y - h}Q${x - 1} ${y} ${x + 9} ${y + h}`, { w: 1.5 });
/** Étranglement insensible à la viscosité. */
const edges = (x: number, y: number, s = 9) => P(`M${x - s - 4} ${y - s}L${x - 4} ${y}L${x - s - 4} ${y + s}M${x + s + 4} ${y - s}L${x + 4} ${y}L${x + s + 4} ${y + s}`, { w: 1.5 });
const motor = (x: number, y: number, r = 22): Prim[] => [C(x, y, r, paper), T(x, y + 5.5, 'M', 15, { bold: true })];
const tank = (x: number, y: number, w = 24): Prim => P(`M${x - w / 2} ${y - 10}V${y}H${x + w / 2}V${y - 10}`);
/** Flèche de rotation à droite d'un cercle, simple ou double. */
const turn = (x: number, y: number, both = false): Prim[] => [P(`M${x} ${y - 15}Q${x + 11} ${y} ${x} ${y + 15}`, { w: 1.4 }), tip(x - 1.5, y + 17.5, -0.6, 1, 8), ...(both ? [tip(x - 1.5, y - 17.5, -0.6, -1, 8)] : [])];
/** Manomètre : cercle et aiguille. */
const dial = (x: number, y: number, r = 20): Prim[] => [C(x, y, r, paper), ...run(x + r * 0.45, y + r * 0.45, x - r * 0.5, y - r * 0.5, false, r * 0.45).map((p) => ({ ...p, ...(p.fill ? {} : thin) }))];

/* ───────────────────────── Sources et réservoirs ───────────────────────── */
group('Sources et réservoirs');
const source = (id: string, name: string, k: Kind, tag: string, p: number, keys: string) =>
  add(id, name, tag, [P('M0 0V14'), nrg(k, 0, 14, 0, -1, 17)], [end(0, 0, '1', 'N')], { family: 'potential', tag, keys, ...bar(p), ...sim({ kind: k, src: { t: 0 }, info: ['Coupée', ''] }, { link: true, by: 'breaker' }) });
source('pn-src', "Source d'air comprimé", 'air', 'AIR', 6, 'pneumatique alimentation pression réseau air');
add('pn-comp', 'Compresseur (avec moteur)', 'P', [
  P('M0 0V20M0 80V100M-30 46H-58M-30 54H-58'), C(0, 50, 30), nrg('air', 0, 20, 0, -1, 18), ...motor(-80, 50), ...turn(37, 50),
], [end(0, 0, '2', 'N'), opt(end(0, 100, '1', 'S'))], {
  keys: 'pneumatique air comprimé groupe moteur', ...bar(8), marks: [{ x: -80, y: 85, pre: 'M', name: 'Moteur' }], ...sim({ kind: 'air', src: { t: 0, mot: 0, spin: true }, info: ['Arrêté', ''] }, { by: 'breaker' }),
});
add('pn-tank', "Réservoir d'air", 'Z', [P('M0 0H20M100 0H120M40 -20H80a20 20 0 0 1 0 40H40a20 20 0 0 1 0 -40Z')], [end(0, 0, '1', 'W'), opt(end(120, 0, '2', 'E'))], {
  tagSide: 'top', keys: 'pneumatique cuve ballon accumulation', ...sim({ kind: 'air', paths: [{ a: 0, b: 1 }], store: 0 }),
});
add('pn-exh', "Échappement à l'air libre", '', [P('M0 0V10'), nrg('air', 0, 26, 0, 1, 16)], [end(0, 0, '3', 'N')], { family: 'none', keys: 'pneumatique évacuation atmosphère', ...sim({ kind: 'air', sink: [0] }) });
add('pn-sil', "Silencieux d'échappement", 'Z', [P('M0 0V10M-9 10H9V50H-9Z'), P('M-9 20H1M9 30H-1M-9 40H1', thin), nrg('air', 0, 60, 0, 1, 10)], [end(0, 0, '1', 'N')], { keys: 'pneumatique bruit échappement', ...sim({ kind: 'air', sink: [0] }) });
source('hy-src', 'Source de pression hydraulique', 'oil', 'P', 100, 'hydraulique alimentation huile ligne pression');
add('hy-tank', 'Réservoir (retour à la bâche)', '', [P('M0 0V20'), tank(0, 20)], [end(0, 0, 'T', 'N')], { family: 'none', keys: 'hydraulique bac bâche cuve retour tank', ...sim({ kind: 'oil', sink: [0] }) });
const pump = (id: string, name: string, more: Prim[], keys: string, src: Fluid['src'], x: Extra = {}) =>
  add(id, name, 'P', [P('M0 0V20M0 80V100'), C(0, 50, 30), nrg('oil', 0, 20, 0, -1, 18), ...turn(37, 50), ...more], [port(0, 0, 'P', 'N'), port(0, 100, 'S', 'S')], {
    keys: `hydraulique ${keys}`, ...bar(160), ...sim({ kind: 'oil', src: { t: 0, in: 1, spin: true, ...src }, info: ['Arrêtée', ''] }, { by: 'breaker' }), ...x,
  });
const shaft = P('M-30 46H-50M-30 54H-50');
pump('hy-pump', 'Pompe à cylindrée fixe', [shaft], 'engrenages', { t: 0, fixed: true });
pump('hy-pumpv', 'Pompe à cylindrée variable', [shaft, ...adj(-34, 84, 32, 18)], 'pistons débit variable', { t: 0 });
const driven: Extra = { marks: [{ x: -80, y: 85, pre: 'M', name: 'Moteur' }] };
pump('hy-pumpm', 'Groupe motopompe', [P('M-30 46H-58M-30 54H-58'), ...motor(-80, 50)], 'pompe moteur électrique', { t: 0, mot: 0, fixed: true }, driven);
pump('hy-pumpvm', 'Groupe motopompe à cylindrée variable', [P('M-30 46H-58M-30 54H-58'), ...motor(-80, 50), ...adj(-34, 84, 32, 18)], 'pompe moteur électrique', { t: 0, mot: 0 }, driven);
add('hy-hand', 'Pompe à main', 'P', [
  P('M0 0V20M0 80V100M0 20a30 30 0 0 1 0 60Z'), nrg('oil', 0, 20, 0, -1, 16), P('M30 46H46M30 54H49M43 34L52 66'), C(41.6, 29, 4.5),
], [port(0, 0, 'P', 'N'), port(0, 100, 'S', 'S')], { keys: 'hydraulique manuelle levier secours', ...bar(100), ...sim({ kind: 'oil', src: { t: 0, in: 1 } }, { by: 'push' }) });
add('hy-unit', 'Centrale hydraulique', 'P', [
  P('M-110 20H140V220H-110Z', chain),
  P('M0 0V53M0 65V116M0 164V208M120 0V208M0 80H60V90M60 130V208M0 80H-50V74'), dot(0, 80), ...ball(0, 58),
  C(0, 140, 24, paper), nrg('oil', 0, 116, 0, -1, 15), P('M-24 136H-48M-24 144H-48'), ...motor(-68, 140, 20),
  R(40, 90, 40, 40, paper), ...run(50, 90, 50, 130), D('M60 90L50 80H34V110H40'), coil(80, 101, 1, 18, 5, 22), ...adj(85, 126, 99, 90),
  ...dial(-50, 58, 16), P('M-20 200V210H132V200'),
], [port(0, 0, 'P', 'N'), port(120, 0, 'T', 'N')], {
  keys: 'hydraulique groupe pompe réservoir limiteur manomètre bloc', ...bar(100), marks: [{ x: -68, y: 172, pre: 'M', name: 'Moteur' }],
  ...sim({ kind: 'oil', src: { t: 0, mot: 0, spin: true }, sink: [1], info: ['Arrêtée', ''] }, { by: 'breaker' }),
});
const accu = (id: string, name: string, inner: Prim[], keys: string) =>
  add(id, name, 'Z', [P('M0 100V80M-20 60V20a20 20 0 0 1 40 0V60a20 20 0 0 1 -40 0Z'), ...inner], [end(0, 100, '1', 'S')], { keys: `hydraulique accumulateur azote ${keys}`, ...sim({ kind: 'oil', store: 0 }) });
accu('hy-acc', 'Accumulateur à vessie', [P('M-20 36Q0 62 20 36'), nrg('air', 0, 47, 0, 1, 10)], 'vessie gaz');
accu('hy-accm', 'Accumulateur à membrane', [P('M-20 40H20'), nrg('air', 0, 40, 0, 1, 10)], 'membrane gaz');
accu('hy-accp', 'Accumulateur à piston', [P('M-20 34H20M-20 50H20'), nrg('air', 0, 34, 0, 1, 10)], 'piston gaz');

/* ───────────────────────── Traitement de l'air ───────────────────────── */
group("Traitement de l'air");
const rhomb = (x: number, y = 0) => `M${x - 28} ${y}L${x} ${y - 28}L${x + 28} ${y}L${x} ${y + 28}Z`;
/** Appareil de conditionnement : losange sur une conduite horizontale. */
const cond = (id: string, name: string, inner: Prim[], keys: string) =>
  add(id, name, 'Z', [P(`M0 0H22M78 0H100${rhomb(50)}`), ...inner], [end(0, 0, '1', 'W'), end(100, 0, '2', 'E')], { tagSide: 'top', keys: `pneumatique ${keys}`, ...sim({ kind: 'air', paths: [{ a: 0, b: 1 }] }) });
const mesh = P('M50 -28V28', { dash: true, w: 1.4 }), sump = P('M34 12H66M50 28V44', { w: 1.5 }), trap = [P('M34 12H66M50 28V44M43 12L50 19L57 12', { w: 1.5 })];
cond('pn-filter', 'Filtre à air', [mesh], 'filtration');
cond('pn-filterd', 'Filtre avec purge manuelle', [mesh, sump], 'filtration eau condensats séparateur');
cond('pn-filtera', 'Filtre avec purge automatique', [mesh, ...trap], 'filtration eau condensats séparateur');
cond('pn-coal', 'Filtre coalescent', [C(50, -4, 5, ink), sump], 'filtration huile submicronique');
cond('pn-sep', "Séparateur d'eau", [sump], 'condensats purge');
cond('pn-dry', "Sécheur d'air", [P('M34 -12H66M34 12H66', { w: 1.5 }), P('M50 28V44', { w: 1.5 })], 'dessiccation point de rosée');
cond('pn-lub', 'Lubrificateur', [P('M50 -28V-12', { w: 1.5 })], 'huile brouillard');
/** Régulateur sur une conduite horizontale en y = 0, la case à partir de x : normalement ouvert, avec échappement de l'excédent. */
const regulator = (x: number): Prim[] => [
  R(x, -30, 40, 40, paper), ...run(x, 0, x + 40, 0, true), P(`M${x} -25L${x - 8} -20L${x} -15`, { w: 1.4 }), coilV(x + 20, -30, -1), ...adj(x + 6, -33, x + 36, -50),
  D(`M${x + 40} 0L${x + 52} 10V24H${x + 20}V10`),
];
add('pn-reg', 'Régulateur de pression', 'Z', [P('M0 0H20M60 0H80'), ...regulator(20)], [end(0, 0, '1', 'W'), end(80, 0, '2', 'E')], {
  tagSide: 'top', keys: 'pneumatique détendeur mano-détendeur', ...bar(4), ...sim({ kind: 'air', set: { is: 'reduce', a: 0, b: 1, spill: -1 } }),
});
add('pn-regg', 'Régulateur avec manomètre', 'Z', [P('M0 0H20M60 0H140M106 0V-24'), dot(106, 0), ...regulator(20), ...dial(106, -42, 18)], [end(0, 0, '1', 'W'), end(140, 0, '2', 'E')], {
  tagSide: 'top', keys: 'pneumatique détendeur mano-détendeur manomètre', ...bar(4), ...sim({ kind: 'air', set: { is: 'reduce', a: 0, b: 1, spill: -1 }, read: { t: 1 } }),
});
add('pn-frls', 'Unité de conditionnement (FRL)', 'Z', [P('M0 0H20M100 0H120'), R(20, -25, 80, 50), P('M32 -25V25', { dash: true, w: 1.4 }), ...dial(62, 0, 17), P('M90 -25V-8')], [end(0, 0, '1', 'W'), end(120, 0, '2', 'E')], {
  tagSide: 'top', keys: 'pneumatique filtre régulateur lubrificateur groupe traitement simplifié', ...bar(6), ...sim({ kind: 'air', set: { is: 'reduce', a: 0, b: 1, spill: -1 }, read: { t: 1 } }),
});
add('pn-frl', 'Unité FRL détaillée', 'Z', [
  P('M10 -72H270V54H10Z', chain), P(`M0 0H32M88 0H110M150 0H212M268 0H280${rhomb(60)}${rhomb(240)}`), P('M60 -28V28', { dash: true, w: 1.4 }), P('M44 12H76M60 28V44M240 -28V-12M184 0V-22', { w: 1.5 }),
  dot(184, 0), ...regulator(110), ...dial(184, -40, 18),
], [end(0, 0, '1', 'W'), end(280, 0, '2', 'E')], {
  tagSide: 'top', keys: 'pneumatique filtre régulateur lubrificateur manomètre groupe conditionnement traitement', ...bar(6), ...sim({ kind: 'air', set: { is: 'reduce', a: 0, b: 1, spill: -1 }, read: { t: 1 } }),
});

/* ───────────────────────── Distributeurs ───────────────────────── */
/** Case d'un distributeur : largeur, orifices du haut et du bas, chacun à sa distance du bord gauche. */
interface Ways { w: number; up: [string, number][]; dn: [string, number][] }
const two = (a: string, p: string): Ways => ({ w: 40, up: [[a, 20]], dn: [[p, 20]] });
const trio = (a: string, p: string, r: string): Ways => ({ w: 40, up: [[a, 10]], dn: [[p, 10], [r, 30]] });
const four = (a: string, b: string, p: string, r: string): Ways => ({ w: 40, up: [[a, 10], [b, 30]], dn: [[p, 10], [r, 30]] });
const FIVE: Ways = { w: 60, up: [['4', 10], ['2', 50]], dn: [['5', 10], ['1', 30], ['3', 50]] };
type Link = [string, string, boolean?];
/**
 * Une case : « 1>2 » passage fléché, « 1<>2 » dans les deux sens, « 1~2 » étranglé, « 3| » orifice obturé ;
 * centres : « H » tout relié, « G » P vers T, « J » A et B vers T, « Y » 1 vers 4 et 2.
 */
function cell(g: Ways, code: string, x0: number): { prims: Prim[]; links: Link[] } {
  const at = (n: string): [number, number, number] => {
    const u = g.up.find((q) => q[0] === n), d = g.dn.find((q) => q[0] === n);
    if (!u && !d) throw new Error(`orifice ${n} absent`);
    return u ? [x0 + u[1], 20, 1] : [x0 + d![1], 60, -1];
  };
  const prims: Prim[] = [], links: Link[] = [], [a, b, c, d] = [x0 + 10, x0 + 30, x0 + 50, x0 + 30];
  for (const t of code.split(' ')) {
    const m = /^(\w+)(<>|>|~)(\w+)$/.exec(t);
    if (m) {
      const [x, y] = at(m[1]), [u, v] = at(m[3]);
      links.push([m[1], m[3], m[2] === '~']);
      if (m[2] === '~') prims.push(P(`M${x} ${y}V${v}`, { w: 1.5 }), edges(x, 40, 6)); else prims.push(...run(x, y, u, v, m[2] === '<>'));
    } else if (t.endsWith('|')) {
      const [x, y, s] = at(t.slice(0, -1));
      prims.push(P(`M${x} ${y}v${10 * s}M${x - 5} ${y + 10 * s}h10`, { w: 1.5 }));
    } else if (t === 'H') { links.push(['P', 'A'], ['B', 'T'], ['A', 'B']); prims.push(P(`M${a} 20V60M${b} 20V60M${a} 40H${b}`, { w: 1.5 }), dot(a, 40), dot(b, 40)); }
    else if (t === 'G') { links.push(['P', 'T']); prims.push(P(`M${a} 60V44H${b}V60`, { w: 1.5 })); }
    else if (t === 'J') { links.push(['A', 'T'], ['B', 'T']); prims.push(P(`M${a} 20V38H${b}M${b} 20V60`, { w: 1.5 }), dot(b, 38)); }
    else if (t === 'Y') { links.push(['1', '4'], ['1', '2']); prims.push(P(`M${d} 60V40M${a} 26V40H${c}V26`, { w: 1.5 }), tip(a, 20, 0, -1, 9), tip(c, 20, 0, -1, 9), dot(d, 40)); }
    else throw new Error(`case ${t} inconnue`);
  }
  return { prims, links };
}

type Act = 'ev' | 'evp' | 'prop' | 'spring' | 'pilot' | 'push' | 'lever' | 'pedal' | 'roller' | 'lock' | 'detent';
/** Commande dessinée contre le bord x0 : `still` ne bouge pas avec le tiroir. `len` : encombrement. */
function control(k: Act, kind: Kind, left: boolean, x0: number, W: number, name: string, three: boolean): { still: Prim[]; move: Prim[]; term?: Term; mark?: Mark } {
  const X = (u: number) => num(left ? x0 - u : x0 + u), pl = (...q: [number, number][]) => q.map(([u, y], i) => `${i ? 'L' : 'M'}${X(u)} ${y}`).join('');
  const rect = (u: number, v: number) => P(`${pl([u, 40], [v, 40], [v, 60], [u, 60])}Z`, paper), rods = (u: number, v = u) => P(pl([0, 45], [u, 45]) + pl([0, 55], [v, 55]), { w: 1.5 });
  const slash = (u: number) => P(pl([u + 20, 60], [u + 10, 40]), { w: 1.5 });
  const mark = (u: number): Mark => ({ x: X(u), y: 72, pre: 'YV', name: `Bobine ${name}`, mv: W });
  switch (k) {
    case 'spring': return { still: [], move: [coil(x0, 40, left ? -1 : 1)] };
    case 'ev': return { still: [], move: [rect(0, 30), slash(0)], mark: mark(15) };
    case 'prop': return { still: [], move: [rect(0, 30), slash(0), ...run(X(22), 70, X(8), 28, false, 8).map((p) => ({ ...p, ...(p.fill ? {} : thin) }))], mark: { ...mark(15), y: 82 } };
    case 'evp': return { still: [], move: [rect(0, 30), P(`${pl([30, 41], [30, 59], [11, 50])}Z`, { w: 1.4, ...(kind === 'oil' ? { fill: 'ink' as const } : {}) }), rect(30, 60), slash(30)], mark: mark(45) };
    case 'pilot': return {
      still: [D(pl([40, 50], [28, 50])), P(`${pl([28, 41], [28, 59], [11, 50])}Z`, { w: 1.4, ...(kind === 'oil' ? { fill: 'ink' as const } : {}) }), P(pl([11, 50], [0, 50]), { dash: true, w: 1, mv: W, fix: X(11) })],
      move: [], term: pil(X(40), 50, name, left ? 'W' : 'E'),
    };
    case 'push': return { still: [], move: [rods(24), P(pl([18, 40], [24, 40], [24, 60], [18, 60]))] };
    case 'lock': return { still: [], move: [rods(24), P(pl([18, 40], [24, 40], [24, 60], [18, 60])), ...(left ? [R(X(48), 48, 16, 13, { w: 1.5 }), P(`M${X(45)} 48V43a5 5 0 0 1 10 0V48`, { w: 1.5 }), C(X(40), 54.5, 2.2, ink)] : [])] };
    case 'lever': return { still: [], move: [rods(14, 16), P(pl([12, 60], [19, 27])), C(X(20), 22.5, 4.5)] };
    case 'pedal': return { still: [], move: [rods(13, 15), P(pl([21, 37], [12, 40], [16, 61], [25, 58]))] };
    case 'roller': return { still: [], move: [rods(16), P(pl([14.4, 47], [29.5, 31]) + pl([19, 51.8], [34, 36]), { w: 1.5 }), C(X(17), 50, 3.2, { fill: 'paper', w: 1.4 }), C(X(33), 32, 6, paper), C(X(33), 32, 2.2, ink)] };
    case 'detent': {
      // Un cran par position : le repère, fixe, fait face à celui de la case en service.
      const n = three ? 3 : 2, u = 19, edge = Array.from({ length: n }, (_, i) => `L${X(5 + 11 * i)} 42L${X(8 + 11 * i)} 48L${X(11 + 11 * i)} 42`).join('');
      return { still: [], move: [{ ...P(`M${X(u)} 24V36`, { w: 1.5 }), mv: W - 11 }, P(`M${x0} 42${edge}L${X(11 * n + 5)} 42V60H${x0}`, { w: 1.5 })] };
    }
  }
}

interface Valve { k: Kind; ways: Ways; cells: string[]; l: Act; r: Act; by?: Actuation; /** noms des commandes de gauche et de droite */ nm: [string, string]; delay?: boolean }
/** Distributeur : cases de gauche à droite, celle du repos à droite, ou au centre s'il a trois positions. */
function valve(id: string, name: string, v: Valve, x: Extra = {}) {
  const { w: W, up, dn } = v.ways, three = v.cells.length === 3, rest = 1, X0 = -up[0][1], XL = X0 - W * rest, XR = X0 + W * (v.cells.length - rest);
  const cells = v.cells.map((c, i) => cell(v.ways, c, XL + i * W)), names = [...up, ...dn].map((q) => q[0]);
  const L = control(v.l, v.k, true, XL, W, v.nm[0], three), Q = control(v.r, v.k, false, XR, W, v.nm[1], three), air = v.k === 'air';
  const terms = [...up.map(([n, a]) => port(X0 + a, 0, n, 'N')), ...dn.map(([n, a]) => { const t = port(X0 + a, 80, n, 'S'); return air && n !== '1' ? opt(t) : t; }), ...(L.term ? [L.term] : []), ...(Q.term ? [Q.term] : [])];
  const paths: FluidPath[] = cells.flatMap((c, i) => c.links.map(([a, b, slow]) => ({ a: names.indexOf(a), b: names.indexOf(b), pos: i === rest ? 0 : i === 0 ? 1 : 2, ...(slow ? { slow } : {}) })));
  const marks = [L.mark, Q.mark].filter((m): m is Mark => !!m), drive = (c: typeof L, left: boolean) => (c.mark ? { sol: left || !L.mark ? 0 : 1 } : c.term ? { pilot: names.length + (left || !L.term ? 0 : 1) } : undefined);
  const l = drive(L, true), r = drive(Q, false), high = three || v.l === 'lever' || v.l === 'roller';
  return add(id, name, 'V', [
    ...L.still, ...Q.still, P([...up.map(([, a]) => `M${X0 + a} 0V20`), ...dn.map(([, a]) => `M${X0 + a} 60V80`)].join('')),
    ...ride([...v.cells.map((_, i) => R(XL + i * W, 20, W, 40, paper)), ...cells.flatMap((c) => c.prims), ...L.move, ...Q.move, ...(three && v.r !== 'detent' ? [coil(XL, 20, -1), coil(XR, 20)] : []),
      ...(v.l === 'prop' ? [P(`M${XL + 4} 15H${XR - 4}M${XL + 4} 65H${XR - 4}`, { w: 1.5 })] : [])], W),
  ], terms, {
    tagBox: high ? { x: XL, y: -16, w: XR - XL, h: 32 } : { x: XL, y: 5, w: XR - XL, h: 34 }, ...(marks.length ? { marks } : {}),
    ...sim({
      kind: v.k, paths, ...(air ? { vent: names.flatMap((n, i) => (dn.some((q) => q[0] === n) && n !== '1' ? [i] : [])) } : {}),
      valve: { ...(l ? { l } : {}), ...(r ? { r } : {}), ...(three ? { three } : {}), ...(!three && r ? { hold: true } : {}), ...(v.l === 'roller' ? { roller: true } : {}), ...(v.delay ? { delay: true } : {}) },
    }, v.by ? { by: v.by } : {}), ...x, keys: `distributeur ${air ? 'pneumatique air' : 'hydraulique huile'} ${x.keys ?? ''}`,
  });
}
const A3 = trio('2', '1', '3'), A4 = four('4', '2', '1', '3'), NC3 = ['1>2 3|', '1| 2>3'], NO3 = ['1| 2>3', '1>2 3|'], A42 = ['1>4 2>3', '1>2 4>3'], A52 = ['1>4 2>3 5|', '1>2 4>5 3|'];
const A53 = (c: string) => [A52[0], c, A52[1]], SHUT = '4| 2| 5| 1| 3|', EXH = '4>5 2>3 1|', PRES = 'Y 5| 3|';
const air = (ways: Ways, cells: string[], l: Act, r: Act, by: Actuation | undefined, nm: [string, string]): Valve => ({ k: 'air', ways, cells, l, r, by, nm });

group('Distributeurs pneumatiques : électrodistributeurs');
const eKeys = 'électrovanne électrodistributeur bobine ev';
valve('pn-22-ev', 'Électrovanne 2/2 NF', air(two('2', '1'), ['1>2', '1| 2|'], 'ev', 'spring', 'toggle', ['12', '10']), { keys: `${eKeys} normalement fermée nc monostable` });
valve('pn-22-evno', 'Électrovanne 2/2 NO', air(two('2', '1'), ['1| 2|', '1>2'], 'ev', 'spring', 'toggle', ['10', '12']), { keys: `${eKeys} normalement ouverte monostable` });
valve('pn-32-ev', 'Électrodistributeur 3/2 NF', air(A3, NC3, 'ev', 'spring', 'toggle', ['12', '10']), { keys: `${eKeys} normalement fermé nc monostable rappel ressort` });
valve('pn-32-evno', 'Électrodistributeur 3/2 NO', air(A3, NO3, 'ev', 'spring', 'toggle', ['10', '12']), { keys: `${eKeys} normalement ouvert monostable rappel ressort` });
valve('pn-32-2ev', 'Électrodistributeur 3/2 bistable', air(A3, NC3, 'ev', 'ev', 'toggle', ['12', '10']), { keys: `${eKeys} double bobine impulsion` });
valve('pn-42-ev', 'Électrodistributeur 4/2 monostable', air(A4, A42, 'ev', 'spring', 'toggle', ['14', '12']), { keys: `${eKeys} rappel ressort` });
valve('pn-52-ev', 'Électrodistributeur 5/2 monostable', air(FIVE, A52, 'evp', 'spring', 'toggle', ['14', '12']), { keys: `${eKeys} rappel ressort` });
valve('pn-52-2ev', 'Électrodistributeur 5/2 bistable', air(FIVE, A52, 'evp', 'evp', 'toggle', ['14', '12']), { keys: `${eKeys} double bobine impulsion` });
valve('pn-53f-ev', 'Électrodistributeur 5/3 centre fermé', air(FIVE, A53(SHUT), 'evp', 'evp', 'pos3', ['14', '12']), { keys: `${eKeys} trois positions` });
valve('pn-53e-ev', "Électrodistributeur 5/3 centre à l'échappement", air(FIVE, A53(EXH), 'evp', 'evp', 'pos3', ['14', '12']), { keys: `${eKeys} trois positions centre ouvert` });
valve('pn-53p-ev', 'Électrodistributeur 5/3 centre sous pression', air(FIVE, A53(PRES), 'evp', 'evp', 'pos3', ['14', '12']), { keys: `${eKeys} trois positions` });
valve('pn-soft', 'Vanne de mise en pression progressive', air(two('2', '1'), ['1>2', '1~2'], 'evp', 'spring', 'toggle', ['12', '10']), { keys: `${eKeys} démarrage progressif sécurité` });

group('Distributeurs pneumatiques : pilotage et galet');
valve('pn-32-pil', 'Distributeur 3/2 NF piloté', air(A3, NC3, 'pilot', 'spring', undefined, ['12', '10']), { keys: 'pilotage pneumatique monostable cellule oui relais' });
valve('pn-32-pilno', 'Distributeur 3/2 NO piloté', air(A3, NO3, 'pilot', 'spring', undefined, ['10', '12']), { keys: 'pilotage pneumatique monostable cellule non relais' });
valve('pn-32-2p', 'Distributeur 3/2 bistable piloté', air(A3, NC3, 'pilot', 'pilot', undefined, ['12', '10']), { keys: 'pilotage pneumatique mémoire impulsion' });
valve('pn-52-pil', 'Distributeur 5/2 monostable piloté', air(FIVE, A52, 'pilot', 'spring', undefined, ['14', '12']), { keys: 'pilotage pneumatique rappel ressort' });
valve('pn-52-2p', 'Distributeur 5/2 bistable piloté', air(FIVE, A52, 'pilot', 'pilot', undefined, ['14', '12']), { keys: 'pilotage pneumatique mémoire impulsion' });
valve('pn-53f-2p', 'Distributeur 5/3 centre fermé piloté', air(FIVE, A53(SHUT), 'pilot', 'pilot', undefined, ['14', '12']), { keys: 'pilotage pneumatique trois positions' });
valve('pn-32-gal', 'Capteur à galet 3/2 NF', air(A3, NC3, 'roller', 'spring', 'toggle', ['12', '10']), { keys: 'fin de course pneumatique came levier galet position', prefix: 'S' } as Extra);
valve('pn-32-galno', 'Capteur à galet 3/2 NO', air(A3, NO3, 'roller', 'spring', 'toggle', ['10', '12']), { keys: 'fin de course pneumatique came levier galet position', prefix: 'S' } as Extra);
valve('pn-tempo', 'Temporisateur pneumatique', { ...air(A3, NC3, 'pilot', 'spring', undefined, ['12', '10']), delay: true }, { keys: 'retard temporisation', params: ['delay'], defaults: { delay: 3 } });

group('Distributeurs pneumatiques : commande manuelle');
valve('pn-32-bp', 'Distributeur 3/2 NF à poussoir', air(A3, NC3, 'push', 'spring', 'push', ['12', '10']), { keys: 'bouton poussoir manuel départ cycle' });
valve('pn-32-bpno', 'Distributeur 3/2 NO à poussoir', air(A3, NO3, 'push', 'spring', 'push', ['10', '12']), { keys: 'bouton poussoir manuel arrêt' });
valve('pn-32-lev', 'Distributeur 3/2 NF à levier', air(A3, NC3, 'lever', 'detent', 'toggle', ['12', '10']), { keys: 'manuel levier accrochage bistable' });
valve('pn-32-ped', 'Distributeur 3/2 NF à pédale', air(A3, NC3, 'pedal', 'spring', 'push', ['12', '10']), { keys: 'pied pédale' });
valve('pn-lock', "Vanne d'isolement cadenassable 3/2", air(A3, NC3, 'lock', 'push', 'breaker', ['12', '10']), { keys: 'consignation sectionnement cadenas purge manuel' });
valve('pn-52-bp', 'Distributeur 5/2 à poussoir', air(FIVE, A52, 'push', 'spring', 'push', ['14', '12']), { keys: 'bouton poussoir manuel' });
valve('pn-52-lev', 'Distributeur 5/2 à levier', air(FIVE, A52, 'lever', 'detent', 'toggle', ['14', '12']), { keys: 'manuel levier accrochage bistable' });
valve('pn-52-ped', 'Distributeur 5/2 à pédale', air(FIVE, A52, 'pedal', 'spring', 'push', ['14', '12']), { keys: 'pied pédale' });
valve('pn-53f-lev', 'Distributeur 5/3 centre fermé à levier', air(FIVE, A53(SHUT), 'lever', 'detent', 'pos3', ['14', '12']), { keys: 'manuel levier trois positions' });

const O2 = two('A', 'P'), O3 = trio('A', 'P', 'T'), O4 = four('A', 'B', 'P', 'T'), O42 = ['P>A B>T', 'P>B A>T'], O43 = (c: string) => [O42[0], c, O42[1]], CLOSED = 'P| T| A| B|';
const oil = (ways: Ways, cells: string[], l: Act, r: Act, by: Actuation | undefined, nm: [string, string] = ['a', 'b']): Valve => ({ k: 'oil', ways, cells, l, r, by, nm });
group('Distributeurs hydrauliques');
valve('hy-22-ev', 'Électrovanne hydraulique 2/2 NF', oil(O2, ['P<>A', 'P| A|'], 'ev', 'spring', 'toggle'), { keys: `${eKeys} normalement fermée nc` });
valve('hy-22-evno', 'Électrovanne hydraulique 2/2 NO', oil(O2, ['P| A|', 'P<>A'], 'ev', 'spring', 'toggle'), { keys: `${eKeys} normalement ouverte décharge` });
valve('hy-32-ev', 'Électrodistributeur 3/2', oil(O3, ['P>A T|', 'P| A>T'], 'ev', 'spring', 'toggle'), { keys: eKeys });
valve('hy-42-ev', 'Électrodistributeur hydraulique 4/2 monostable', oil(O4, O42, 'ev', 'spring', 'toggle'), { keys: `${eKeys} rappel ressort` });
valve('hy-42-2ev', 'Électrodistributeur 4/2 bistable', oil(O4, O42, 'ev', 'ev', 'toggle'), { keys: `${eKeys} double bobine impulsion` });
valve('hy-43e-ev', 'Électrodistributeur 4/3 centre fermé', oil(O4, O43(CLOSED), 'ev', 'ev', 'pos3'), { keys: `${eKeys} trois positions` });
valve('hy-43h-ev', 'Électrodistributeur 4/3 centre ouvert', oil(O4, O43('H'), 'ev', 'ev', 'pos3'), { keys: `${eKeys} trois positions` });
valve('hy-43g-ev', 'Électrodistributeur 4/3 centre tandem', oil(O4, O43('G A| B|'), 'ev', 'ev', 'pos3'), { keys: `${eKeys} trois positions p vers t décharge` });
valve('hy-43j-ev', 'Électrodistributeur 4/3 centre flottant', oil(O4, O43('J P|'), 'ev', 'ev', 'pos3'), { keys: `${eKeys} trois positions a b vers t` });
valve('hy-43e-pil', 'Distributeur 4/3 électro-hydraulique', oil(O4, O43(CLOSED), 'evp', 'evp', 'pos3'), { keys: `${eKeys} piloté deux étages centre fermé` });
valve('hy-43-prop', 'Distributeur proportionnel 4/3', oil(O4, O43(CLOSED), 'prop', 'prop', 'pos3'), { keys: `${eKeys} proportionnel carte vitesse servovalve servodistributeur` });
valve('hy-42-lev', 'Distributeur 4/2 à levier', oil(O4, O42, 'lever', 'spring', 'toggle'), { keys: 'manuel levier' });
valve('hy-43e-lev', 'Distributeur 4/3 centre fermé à levier', oil(O4, O43(CLOSED), 'lever', 'detent', 'pos3'), { keys: 'manuel levier trois positions' });
valve('hy-43g-lev', 'Distributeur 4/3 centre tandem à levier', oil(O4, O43('G A| B|'), 'lever', 'detent', 'pos3'), { keys: 'manuel levier trois positions' });
valve('hy-43e-2p', 'Distributeur 4/3 centre fermé piloté', oil(O4, O43(CLOSED), 'pilot', 'pilot', undefined, ['X', 'Y']), { keys: 'pilotage hydraulique trois positions' });

/* ───────────────────────── Débit ───────────────────────── */
group('Débit et anti-retour');
/** Appareil posé sur une conduite verticale : orifice 1 en bas, 2 en haut. */
const inline = (id: string, name: string, h: number, prims: Prim[], fluid: Fluid, keys: string, x: Extra = {}) =>
  add(id, name, 'V', prims, [end(0, h, '1', 'S'), end(0, 0, '2', 'N')], { keys, ...sim(fluid), ...x });
/** Étranglement réglable : quatre ouvertures, à changer du doigt. */
const dose: Partial<Sim> = { by: 'level', steps: ['25 %', '50 %', '75 %', '100 %'], start: 1 };
const both = 'hydraulique pneumatique';
inline('fl-thr', 'Étrangleur réglable', 60, [P('M0 0V60'), arcs(0, 30), ...adj(-15, 38, 17, 21)], {}, `${both} réducteur débit vitesse`, sim({ paths: [{ a: 0, b: 1, slow: true }] }, dose));
inline('fl-orif', 'Étranglement fixe', 60, [P('M0 0V60'), arcs(0, 30)], { paths: [{ a: 0, b: 1, slow: true }] }, `${both} gicleur diaphragme`);
const rdu = (id: string, name: string, up: boolean, keys: string) => inline(id, name, 120, [
  P('M0 0V120'), R(-20, 20, 80, 80, { w: 1.5 }), P(up ? 'M0 30H40V55M40 67V90H0' : 'M0 30H40V53M40 65V90H0', { w: 1.5 }), dot(0, 30), dot(0, 90), arcs(0, 60), ...adj(-14, 68, 17, 51), ...ball(40, 60, up),
], {}, `${both} limiteur rdu vitesse vérin ${keys}`, sim({ paths: [{ a: 0, b: 1, slow: true }, up ? { a: 0, b: 1, one: true } : { a: 1, b: 0, one: true }] }, dose));
rdu('fl-rdu', "Réducteur de débit unidirectionnel (échappement)", true, 'réglage refoulement');
rdu('fl-rdua', "Réducteur de débit unidirectionnel (admission)", false, 'réglage alimentation');
inline('hy-fc2', 'Régulateur de débit compensé', 140, [
  P('M0 0V140'), R(-22, 20, 84, 100, { w: 1.5 }), tip(0, 35, 0, -1, 9), edges(0, 74), P('M-15 98L15 48M8 44L22 52', { w: 1.5 }), P('M0 32H40V65M40 77V108H0', { w: 1.5 }), dot(0, 32), dot(0, 108), ...ball(40, 70, false),
], {}, 'hydraulique débit constant compensation pression 2 voies', sim({ kind: 'oil', paths: [{ a: 0, b: 1, slow: true }, { a: 1, b: 0, one: true }] }, dose));
add('hy-fc3', 'Régulateur de débit 3 voies', 'V', [
  P('M0 0V130M40 0V100H0'), R(-22, 20, 84, 90, { w: 1.5 }), dot(0, 100), tip(0, 24, 0, -1, 9), edges(0, 66), ...adj(-14, 88, 18, 38),
], [port(0, 130, 'P', 'S'), port(0, 0, 'A', 'N'), port(40, 0, 'T', 'N')], { keys: 'hydraulique débit prioritaire excédent', ...sim({ kind: 'oil', paths: [{ a: 0, b: 1, slow: true }, { a: 0, b: 2, slow: true }] }, dose) });
add('hy-div', 'Diviseur de débit', 'V', [
  P('M0 0V80H40V0M20 80V120'), R(-30, 20, 100, 80, { w: 1.5 }), dot(20, 80), tip(0, 24, 0, -1, 9), tip(40, 24, 0, -1, 9), edges(0, 58, 7), edges(40, 58, 7),
], [port(20, 120, 'P', 'S'), port(0, 0, 'A', 'N'), port(40, 0, 'B', 'N')], { keys: 'hydraulique synchronisation deux vérins répartiteur', ...sim({ kind: 'oil', paths: [{ a: 0, b: 1 }, { a: 0, b: 2 }] }) });
inline('fl-check', 'Clapet anti-retour', 60, [P('M0 0V25M0 37V60'), ...ball(0, 30)], { paths: [{ a: 0, b: 1, one: true }] }, `${both} non retour clapet`);
inline('fl-checks', 'Clapet anti-retour à ressort', 80, [P('M0 0V16M0 57V80'), coilV(0, 16, 1, 16, 7, 28), ...ball(0, 50)], { paths: [{ a: 0, b: 1, one: true }] }, `${both} non retour clapet taré`);
add('fl-pock', 'Clapet anti-retour piloté', 'V', [
  P('M0 0V26M0 67V100'), R(-20, 20, 50, 60, { w: 1.5 }), coilV(0, 26, 1, 16, 7, 28), ...ball(0, 60), D('M5 66L20 80V100'),
], [port(0, 100, 'V', 'S'), port(0, 0, 'C', 'N'), pil(20, 100, 'X', 'S')], { keys: `${both} verrouillage charge vérin bloqueur`, ...sim({ paths: [{ a: 0, b: 1, one: true }, { a: 1, b: 0, one: true, pilot: 2 }] }) });
add('fl-pock2', 'Double clapet piloté', 'V', [
  P('M0 0V35M0 47V100M40 0V35M40 47V100'), R(-20, 20, 80, 60, { w: 1.5 }), ...ball(0, 40), ...ball(40, 40), dot(0, 66), dot(40, 66), D('M0 66H8L30 44M40 66H32L10 44'),
], [port(0, 100, 'V1', 'S'), port(40, 100, 'V2', 'S'), port(0, 0, 'C1', 'N'), port(40, 0, 'C2', 'N')], {
  keys: `${both} verrouillage vérin bloqueur`, ...sim({ paths: [{ a: 0, b: 2, one: true }, { a: 2, b: 0, one: true, pilot: 1 }, { a: 1, b: 3, one: true }, { a: 3, b: 1, one: true, pilot: 0 }] }),
});
/** Bille d'un sélecteur horizontal, son siège à gauche. */
const seat = [C(41, 40, 5, { fill: 'paper', w: 1.5 }), P('M43 31L34 40L43 49M79 31L88 40L79 49', { w: 1.5 })];
const pair = (id: string, name: string, prims: Prim[], n: [string, string, string], fluid: Fluid, keys: string, last = end(120, 40, n[1], 'E')) =>
  add(id, name, 'V', [P('M0 40H20M100 40H120M60 0V20'), R(20, 20, 80, 40, { w: 1.5 }), ...prims], [end(0, 40, n[0], 'W'), last, end(60, 0, n[2], 'N')], { keys, ...sim(fluid) });
pair('pn-or', 'Sélecteur de circuit (OU)', [P('M20 40H34M46 40H100M60 20V40', { w: 1.5 }), dot(60, 40), ...seat], ['1', '1', '2'], { auto: { is: 'or', t: [0, 1, 2] } }, `${both} cellule ou logique navette`);
pair('pn-and', 'Sélecteur à deux pressions (ET)', [P('M20 40H29M91 40H100M40 20V30M80 20V30M40 50V60M80 50V60M30 29V51M90 29V51M30 37H90M30 43H90', { w: 1.5 })], ['1', '1', '2'], { kind: 'air', auto: { is: 'and', t: [0, 1, 2] } }, 'pneumatique cellule et logique commande bimanuelle simultanéité');
pair('pn-qev', 'Soupape à échappement rapide', [P('M20 40H34M46 40H100M60 20V40', { w: 1.5 }), dot(60, 40), ...seat, D('M60 20L74 6H110V30H100')], ['1', '3', '2'], { kind: 'air', auto: { is: 'quick', t: [0, 2, 1] }, vent: [1] }, 'pneumatique valve purge rapide vitesse vérin', opt(end(120, 40, '3', 'E')));
inline('fl-ball', "Robinet d'arrêt", 60, [P('M0 0V18M0 42V60M-10 18H10L-10 42H10Z'), P('M0 30H18M18 23V37', { w: 1.5 })], {}, `${both} vanne isolement boisseau manuel`, sim({ paths: [{ a: 0, b: 1, pos: 1 }], info: ['Fermé', ''] }, { by: 'breaker' }));

/* ───────────────────────── Pression ───────────────────────── */
group('Pression');
/** Case 4 M × 4 M à ressort réglable, sur une conduite verticale en x = 0. */
const press = (open: boolean, down = false): Prim[] => [R(-20, 20, 40, 40, paper), ...(down ? run(open ? 0 : -10, 20, open ? 0 : -10, 60) : run(open ? 0 : -10, 60, open ? 0 : -10, 20)), coil(20, 31, 1, 18), ...adj(26, 56, 40, 20)];
const drain = [D('M34 49V66'), P('M28 62V68H40V62', { w: 1.2 })];
add('hy-relief', 'Limiteur de pression', 'V', [P('M0 0V20M0 60V80'), ...press(false, true), D('M0 20L-10 10H-34V40H-20')], [port(0, 0, 'P', 'N'), port(0, 80, 'T', 'S')], {
  keys: 'hydraulique soupape valve sécurité tarage surpression', ...bar(100), ...sim({ kind: 'oil', set: { is: 'limit', a: 0, b: 1 } }),
});
add('hy-reliefp', 'Limiteur de pression piloté', 'V', [
  P('M0 0V20M0 60V80'), R(-20, 20, 40, 40, paper), ...run(-10, 20, -10, 60), R(20, 40, 20, 20, paper), nrg('oil', 23, 50, -1, 0, 14), coil(40, 41, 1, 18), ...adj(46, 66, 60, 30), D('M0 20L-10 10H-34V40H-20'),
], [port(0, 0, 'P', 'N'), port(0, 80, 'T', 'S')], { keys: 'hydraulique soupape valve sécurité tarage action pilotée', ...bar(100), ...sim({ kind: 'oil', set: { is: 'limit', a: 0, b: 1 } }) });
add('hy-reliefe', 'Limiteur de pression proportionnel', 'V', [
  P('M0 0V20M0 60V80'), R(-20, 20, 40, 40, paper), ...run(-10, 20, -10, 60), coil(20, 40, 1, 20, 5, 20), R(40, 40, 30, 20, paper), P('M60 60L50 40', { w: 1.5 }), ...adj(62, 70, 48, 28), D('M0 20L-10 10H-34V40H-20'),
], [port(0, 0, 'P', 'N'), port(0, 80, 'T', 'S')], {
  keys: 'hydraulique valve électrique tarage à distance carte', ...bar(100), marks: [{ x: 55, y: 82, pre: 'YV', name: 'Bobine' }], ...sim({ kind: 'oil', set: { is: 'limit', a: 0, b: 1, sol: 0 } }, { by: 'breaker' }),
});
add('pn-relief', "Soupape de sécurité (air)", 'V', [P('M0 14V20M0 60V80'), nrg('air', 0, 0, 0, -1, 14), ...press(false), D('M0 60L-10 70H-34V40H-20')], [end(0, 80, '1', 'S')], {
  tagBox: { x: 14, y: 14, w: 40, h: 50 }, keys: 'pneumatique valve surpression réservoir', ...bar(8), ...sim({ kind: 'air', set: { is: 'limit', a: 0, b: -1 } }),
});
add('hy-seq', 'Soupape de séquence', 'V', [P('M0 0V20M0 60V80'), ...press(false), ...drain, D('M0 60L-10 70H-34V40H-20')], [port(0, 80, 'P', 'S'), port(0, 0, 'A', 'N')], {
  keys: 'hydraulique valve ordre priorité', ...bar(50), ...sim({ kind: 'oil', set: { is: 'seq', a: 0, b: 1 }, paths: [{ a: 1, b: 0, one: true }] }),
});
add('hy-cb', "Valve d'équilibrage", 'V', [
  P('M0 0V20M0 110V130'), R(-50, 20, 110, 90, { w: 1.5 }), P('M0 20V40M0 80V110M0 30H-40V55M-40 67V100H0', { w: 1.5 }), dot(0, 30), dot(0, 100), ...ball(-40, 60),
  R(-15, 40, 34, 40, paper), ...run(-7, 40, -7, 80), coil(19, 50, 1, 18, 5, 22), ...adj(24, 76, 38, 40), D('M0 40L-8 34H-24V52H-15M70 90H-24V68H-15'),
], [port(0, 130, 'V', 'S'), port(0, 0, 'C', 'N'), pil(70, 90, 'X', 'E')], {
  keys: 'hydraulique frein de descente charge menante over-center contrôle', ...bar(120),
  ...sim({ kind: 'oil', paths: [{ a: 0, b: 1, one: true }, { a: 1, b: 0, one: true, pilot: 2 }], set: { is: 'limit', a: 1, b: 0 } }),
});
add('hy-red', 'Réducteur de pression', 'V', [P('M0 0V20M0 60V80'), ...press(true), ...drain, D('M0 20L-10 10H-34V40H-20')], [port(0, 80, 'P', 'S'), port(0, 0, 'A', 'N')], {
  keys: 'hydraulique valve détendeur régulateur 2 voies', ...bar(50), ...sim({ kind: 'oil', set: { is: 'reduce', a: 0, b: 1 } }),
});
add('hy-red3', 'Réducteur de pression 3 voies', 'V', [
  P('M0 0V20M0 60V80M20 60V80'), R(-10, 20, 40, 40, paper), ...run(0, 60, 0, 20, true), P('M20 60V52M15 52H25', { w: 1.5 }), coil(30, 31, 1, 18), ...adj(36, 56, 50, 20), D('M0 20L-10 10H-26V40H-10'),
], [port(0, 80, 'P', 'S'), port(0, 0, 'A', 'N'), port(20, 80, 'T', 'S')], { keys: 'hydraulique valve détendeur régulateur', ...bar(50), ...sim({ kind: 'oil', set: { is: 'reduce', a: 0, b: 1, spill: 2 } }) });

/* ───────────────────────── Vérins ───────────────────────── */
/** Corps de vérin 9 M × 4 M, orifices en dessous, à 0,5 M des fonds ; la tige parcourt 5 M. */
const STROKE = 50, barrel = R(-5, 0, 90, 40), body = { x: -5, y: 0, w: 90, h: 40 };
const piston = (x = 0): Prim => ({ ...P(`M${x + 5} 0V40H${x + 25}V0Z`, paper), mv: STROKE });
const rod = (x = 0): Prim => ({ ...R(x + 25, 15, 90, 10, paper), mv: STROKE });
const magnet = (x = 0): Prim => ({ ...P(`M${x + 9} 9H${x + 21}V14H${x + 14}V26H${x + 21}V31H${x + 9}Z`, ink), mv: STROKE });
const reed = (x: number) => [R(x - 9, -9, 18, 9, paper), P(`M${x - 5} -3h3l5 -3M${x + 2} -3h3`, thin)];
const ends = (a: number, b: number, y: number, pre: string): Mark[] => [{ x: a, y, pre, name: 'Capteur tige rentrée' }, { x: b, y, pre, name: 'Capteur tige sortie' }];
/** Came au bout de la tige et positions des capteurs qu'elle actionne. */
const cam = (x: number): Prim[] => [{ ...P(`M${x} 6V34`, { w: 2.4 }), mv: STROKE }, P(`M${x} -8V2M${x + STROKE} -8V2`, thin)];
const top = (y = 0) => ({ tagSide: 'top' as const, tagBox: { ...body, y, h: 40 - y } });
const jack = (id: string, name: string, prims: Prim[], fluid: Fluid, terms: Term[], keys: string, x: Extra = {}) => add(id, name, 'A', prims, terms, { ...top(), keys: `vérin cylindre actionneur ${keys}`, ...sim(fluid), ...x });
const A = end(0, 60, 'A', 'S'), B = end(80, 60, 'B', 'S'), PORTS = P('M0 40V60M80 40V60'), LEFT = P('M0 40V60'), RIGHT = P('M80 40V60');
const vent = (x: number) => nrg('air', x, 48, 0, 1, 8);
const back: Prim = { ...coil(25, 5, 1, 30, 9, 60), mv: STROKE, fix: 85 };

group('Vérins');
const DE = { cyl: { a: 0, b: 1 } }, sensed = { cyl: { a: 0, b: 1, ends: [0, 1] as [number, number] } };
jack('fl-cyl2', 'Vérin double effet', [barrel, PORTS, piston(), rod()], DE, [A, B], both);
jack('fl-cyl2s', 'Vérin double effet, détecteurs magnétiques', [barrel, PORTS, piston(), rod(), magnet(), ...reed(15), ...reed(65)], sensed, [A, B], `${both} ils capteur aimant fin de course`, { ...top(-24), marks: ends(15, 65, -13, 'B') });
jack('fl-cyl2c', 'Vérin double effet, fins de course', [barrel, PORTS, piston(), rod(), ...cam(115)], sensed, [A, B], `${both} came galet capteur position mécanique`, { marks: ends(115, 165, -12, 'S') });
jack('fl-cyl2a', 'Vérin double effet amorti réglable', [barrel, PORTS, { ...R(1, 10, 28, 20, { w: 1.5 }), mv: STROKE }, piston(), rod(), ...ride(adj(6, 47, 24, -9), STROKE)], DE, [A, B], `${both} amortissement amortisseur fin de course`, { ...top(-10) });
jack('fl-cyl2d', 'Vérin double effet à double tige', [barrel, PORTS, piston(), rod(), { ...R(-55, 15, 60, 10, paper), mv: STROKE }], { cyl: { a: 0, b: 1, even: true } }, [A, B], `${both} tige traversante`);
jack('fl-cyl1', 'Vérin simple effet, rappel par ressort', [barrel, LEFT, vent(80), back, piston(), rod()], { cyl: { a: 0, spring: 'back' } }, [A], both, { ...top() });
jack('fl-cyl1s', 'Vérin simple effet, détecteurs magnétiques', [barrel, LEFT, vent(80), back, piston(), rod(), magnet(), ...reed(15), ...reed(65)], { cyl: { a: 0, spring: 'back', ends: [0, 1] } }, [A], `${both} ils capteur aimant fin de course ressort`, { ...top(-24), marks: ends(15, 65, -13, 'B') });
jack('fl-cyl1o', 'Vérin simple effet, tige sortie au repos', [barrel, RIGHT, vent(0), { ...coil(-5, 5, 1, 30, 9, 60), mv: STROKE, fix: -5 }, piston(50), rod(50)], { cyl: { b: 0, spring: 'out' } }, [B], `${both} ressort`, { ...top() });
jack('hy-plg', 'Vérin plongeur simple effet', [P('M85 0H-5V40H85M85 0V8M85 40V32'), LEFT, { ...R(12, 8, 100, 24, paper), mv: STROKE }], { kind: 'oil', cyl: { a: 0, spring: 'back' } }, [A], 'hydraulique cric retour par la charge');
const stage = (dx: number): Prim[] => [P(`M${dx + 70} 0H-5V40H${dx + 70}`), { ...P('M20 0V40M20 8H90V32H20', paper), mv: 25 }, { ...R(38, 14, 80, 12, paper), mv: STROKE }, { ...P('M38 8V32'), mv: STROKE }];
jack('hy-tel1', 'Vérin télescopique simple effet', [...stage(0), P('M70 0V8M70 40V32'), LEFT], { kind: 'oil', cyl: { a: 0, spring: 'back' } }, [A], 'hydraulique benne déployable');
jack('hy-tel2', 'Vérin télescopique double effet', [...stage(0), P('M70 0V8M70 40V32M60 40V60'), LEFT], { kind: 'oil', cyl: { a: 0, b: 1 } }, [A, end(60, 60, 'B', 'S')], 'hydraulique déployable');
jack('pn-rodless', 'Vérin sans tige', [R(-5, 0, 130, 40), P('M0 40V60M120 40V60'), { ...P('M5 0V40H25V0Z', paper), mv: 90 }, { ...P('M9 9H21V14H14V26H21V31H9Z', ink), mv: 90 }, { ...R(0, -12, 30, 12, paper), mv: 90 }],
  { kind: 'air', cyl: { a: 0, b: 1, even: true } }, [A, end(120, 60, 'B', 'S')], 'pneumatique magnétique bande chariot', { tagBox: { x: -5, y: -12, w: 130, h: 52 } });
jack('pn-grip', 'Pince pneumatique', [R(-5, 0, 70, 40), P('M0 40V60M60 40V60'), { ...P('M5 0V40H25V0Z', paper), mv: 20 }, { ...P('M9 9H21V14H14V26H21V31H9Z', ink), mv: 20 }, P('M65 4H78L84 12L90 4H100V18H65M65 36H78L84 28L90 36H100V22H65')],
  { kind: 'air', cyl: { a: 0, b: 1 }, info: ['Ouverte', 'Fermée'] }, [A, end(60, 60, 'B', 'S')], 'pneumatique préhenseur mors serrage', { tagBox: { x: -5, y: 0, w: 105, h: 40 } });
jack('pn-bell', 'Vérin à soufflet', [P('M-10 -10H90M-10 40H90M10 -10a25 25 0 0 0 0 50M70 -10a25 25 0 0 1 0 50M40 40V60')], { kind: 'air', cyl: { a: 0, spring: 'back' }, info: ['Dégonflé', 'Gonflé'] }, [end(40, 60, 'A', 'S')], 'pneumatique coussin air membrane', { tagBox: { x: -15, y: -10, w: 110, h: 50 } });

/* ───────────────────────── Moteurs ───────────────────────── */
group('Moteurs et vérins rotatifs');
const rotor = (id: string, name: string, k: Kind, two_: boolean, more: Prim[] = []) =>
  add(id, name, 'M', [P('M0 0V20M0 80V100M-30 46H-50M-30 54H-50'), C(0, 50, 30), nrg(k, 0, 37, 0, 1, 15), ...(two_ ? [nrg(k, 0, 63, 0, -1, 15)] : []), ...turn(37, 50, two_), ...more],
    [port(0, 0, 'A', 'N'), k === 'air' && !two_ ? opt(port(0, 100, 'B', 'S')) : port(0, 100, 'B', 'S')], { keys: `${k === 'air' ? 'pneumatique air' : 'hydraulique huile'} moteur rotation`, ...sim({ kind: k, motor: { a: 0, b: 1, ...(two_ ? { both: true } : {}) }, ...(k === 'air' && !two_ ? { vent: [1] } : {}) }) });
rotor('hy-mot', 'Moteur hydraulique, un sens', 'oil', false);
rotor('hy-mot2', 'Moteur hydraulique, deux sens', 'oil', true);
rotor('hy-motv', 'Moteur hydraulique à cylindrée variable', 'oil', true, adj(-34, 84, 32, 18));
rotor('pn-mot', 'Moteur pneumatique, un sens', 'air', false);
rotor('pn-mot2', 'Moteur pneumatique, deux sens', 'air', true);
const swing = (id: string, name: string, k: Kind) =>
  add(id, name, 'A', [P('M-35 40a35 35 0 0 1 70 0ZM-20 40V60M20 40V60M-4 5V-14M4 5V-14'), nrg(k, -20, 28, 0, -1, 12), nrg(k, 20, 28, 0, -1, 12), P('M-15 -6Q0 -17 15 -6', { w: 1.4 }), tip(17.5, -4.5, 1, 0.6, 8), tip(-17.5, -4.5, -1, 0.6, 8)],
    [port(-20, 60, 'A', 'S'), port(20, 60, 'B', 'S')], { keys: `${k === 'air' ? 'pneumatique' : 'hydraulique'} vérin rotatif oscillant angle quart de tour`, ...sim({ kind: k, cyl: { a: 0, b: 1, even: true, turn: 180 } }) });
swing('pn-rot', 'Vérin rotatif pneumatique', 'air');
swing('hy-rot', 'Vérin rotatif hydraulique', 'oil');

/* ───────────────────────── Vide ───────────────────────── */
group('Vide');
add('pn-ejec', 'Générateur de vide (venturi)', 'Z', [P('M0 20H120M60 26V60'), R(20, 0, 80, 40, { w: 1.5 }), P('M44 9Q60 20 76 9M44 31Q60 20 76 31', { w: 1.5 })], [port(0, 20, '1', 'W'), opt(port(120, 20, '3', 'E')), port(60, 60, '2', 'S')], {
  tagSide: 'top', keys: 'pneumatique vide aspiration éjecteur ventouse', ...sim({ kind: 'air', src: { t: 2, vac: true, from: 0 }, vent: [1], paths: [{ a: 0, b: 1, slow: true }] }),
});
add('pn-vpump', 'Pompe à vide (avec moteur)', 'P', [P('M0 0V20M0 80V100M-30 46H-58M-30 54H-58'), C(0, 50, 30), P('M-10 22L-25 67M10 22L25 67', { w: 1.5 }), ...motor(-80, 50)], [opt(end(0, 0, '2', 'N')), end(0, 100, '1', 'S')], {
  keys: 'pneumatique vide aspiration', marks: [{ x: -80, y: 85, pre: 'M', name: 'Moteur' }], ...sim({ kind: 'air', src: { t: 1, vac: true, mot: 0, spin: true }, info: ['Arrêtée', ''] }, { by: 'breaker' }),
});
add('pn-cup', 'Ventouse', 'A', [P('M0 0V26M-8 60L-22 48L0 26L22 48L8 60')], [end(0, 0, '1', 'N')], { keys: 'pneumatique vide préhension', ...sim({ kind: 'air', read: { t: 0, cup: true } }) });
add('pn-cups', 'Ventouse à compensateur', 'A', [P('M0 0V8M0 36V46M-8 80L-22 68L0 46L22 68L8 80'), coilV(0, 8, 1, 16, 7, 28)], [end(0, 0, '1', 'N')], { keys: 'pneumatique vide préhension ressort', ...sim({ kind: 'air', read: { t: 0, cup: true } }) });
const contact = (x: number, y: number) => P(`M${x - 11} ${y + 3}h7l10 -7M${x + 4} ${y + 3}h7`, { w: 1.5 });
/** Pressostat : case à contact, tarée par un ressort. */
const gate = (id: string, name: string, k: Fluid, b: number, keys: string) => add(id, name, 'B', [P('M0 0H20'), R(20, -15, 30, 30), contact(35, 0), coil(50, -9, 1, 18), ...adj(56, 18, 70, -20)], [end(0, 0, '1', 'W')], { keys, ...bar(b), ...sim({ ...k, read: { t: 0, sw: true } }) });
gate('pn-vs', 'Vacuostat', { kind: 'air' }, -0.4, 'pneumatique vide contact électrique seuil');

/* ───────────────────────── Mesure ───────────────────────── */
group('Mesure et détection');
const round = (id: string, name: string, prims: Prim[], fluid: Fluid, keys: string) => add(id, name, 'P', [P('M0 40V60'), C(0, 20, 20), ...prims], [end(0, 60, '1', 'S')], { keys, ...sim(fluid) });
round('fl-gauge', 'Manomètre', dial(0, 20).slice(1), { read: { t: 0 } }, `${both} pression indicateur cadran`);
add('fl-gauged', 'Manomètre différentiel', 'P', [P('M0 0V20M0 60V80'), ...dial(0, 40)], [end(0, 80, '1', 'S'), end(0, 0, '2', 'N')], { keys: `${both} pression différence colmatage`, ...sim({ read: { t: 0, d: 1 } }) });
gate('fl-ps', 'Pressostat', {}, 4, `${both} contact électrique pression seuil`);
const split = (id: string, name: string, more: Prim[], fluid: Fluid, keys: string, x: Extra = {}) => add(id, name, 'B', [P('M0 0H20'), R(20, -15, 30, 30), P('M20 -15L50 15', { w: 1.5 }), T(28, 11, 'P', 12), ...more], [end(0, 0, '1', 'W')], { keys, ...sim(fluid), ...x });
split('fl-psd', 'Pressostat électronique', [P('M33 -5h4l5 -4M42 -5h5', { w: 1.3 }), ...adj(8, -14, 32, -24)], { read: { t: 0, sw: true } }, `${both} contact électrique pression seuil réglable`, bar(4));
split('fl-pt', 'Capteur de pression analogique', [P('M38 -3V-7a3.5 3.5 0 0 1 7 0V-3', { w: 1.5 })], { read: { t: 0 } }, `${both} transmetteur 4-20 ma 0-10 v`, bar(10));
round('fl-temp', 'Thermomètre', [P('M0 5V28', { w: 1.6 }), C(0, 30, 3, ink)], {}, `${both} température`);
round('fl-level', 'Indicateur de niveau', [P('M-20 22H20'), P('M-7 18Q0 8 7 18Z', { w: 1.5 })], {}, 'hydraulique huile réservoir voyant');
add('fl-ls', 'Contacteur de niveau', 'B', [P('M0 40V60'), C(0, 20, 20), P('M-20 22H20'), P('M-7 18Q0 8 7 18Z', { w: 1.5 }), R(20, 8, 30, 26), contact(35, 21)], [end(0, 60, '1', 'S')], { keys: 'hydraulique huile réservoir flotteur contact électrique', ...sim({}, { by: 'toggle' }) });
const meter = (id: string, name: string, more: Prim[], keys: string) => inline(id, name, 80, [P('M0 0V20M0 60V80'), C(0, 40, 20), P('M-13 25Q0 40 -13 55M13 25Q0 40 13 55', { w: 1.5 }), ...more], { paths: [{ a: 0, b: 1 }] }, keys, { prefix: 'P' } as Extra);
meter('fl-flow', 'Indicateur de débit', [], `${both} circulation voyant`);
meter('fl-meter', 'Débitmètre à affichage', [R(20, 28, 48, 24), ...run(42, 47, 27, 33, false, 7).map((p) => ({ ...p, ...(p.fill ? {} : thin) })), P('M52 34l-3 12M59 34l-3 12M47 38h14M46 42h14', thin)], `${both} mesure litres minute`);

/* ───────────────────────── Raccords et accessoires ───────────────────────── */
group('Raccords et accessoires');
const fit = (id: string, name: string, h: number, prims: Prim[], fluid: Fluid, keys: string, x: Extra = {}) => inline(id, name, h, prims, fluid, keys, { prefix: 'Z', ...x } as Extra);
const thru: Fluid = { paths: [{ a: 0, b: 1 }] };
fit('fl-qc', 'Raccord rapide à clapets', 80, [P('M0 0V20M0 32V48M0 60V80M-6 40H6'), ...ball(0, 25), ...ball(0, 55, false)], {}, `${both} coupleur prise`, sim({ paths: [{ a: 0, b: 1, pos: 1 }], info: ['Débranché', ''] }, { by: 'breaker' }));
add('fl-hose', 'Flexible', 'Z', [P('M0 0Q40 26 80 0'), C(0, 0, 2.4, ink), C(80, 0, 2.4, ink)], [end(0, 0, '1', 'W'), end(80, 0, '2', 'E')], { tagSide: 'top', keys: `${both} tuyau souple`, ...sim(thru) });
add('fl-plug', 'Bouchon', '', [P('M0 0V14M-5 9L5 19M5 9L-5 19')], [end(0, 0, '1', 'N')], { family: 'none', keys: `${both} orifice obturé bouché`, ...sim({}) });
add('fl-test', 'Prise de pression', 'Z', [P('M0 60V37M0 25V12M-7 12H7M-7 6H7'), ...ball(0, 30)], [end(0, 60, '1', 'S')], { keys: `${both} mesure minimess point de test`, ...sim({}) });
const box4 = 'M0 12L28 40L0 68L-28 40Z';
fit('hy-filter', 'Filtre hydraulique', 80, [P(`M0 0V12M0 68V80${box4}`), P('M-28 40H28', { dash: true, w: 1.4 })], thru, 'hydraulique huile crépine aspiration retour');
fit('hy-filterb', 'Filtre avec by-pass et indicateur', 140, [
  P(`M0 0V42M0 98V140${shiftPath(box4, 30)}`), P('M-28 70H28', { dash: true, w: 1.4 }), R(-72, 20, 110, 100, { w: 1.5 }), P('M0 32H-50V46M-50 87V108H0', { w: 1.5 }), dot(0, 32), dot(0, 108), coilV(-50, 46, 1, 14, 7, 28), ...ball(-50, 80),
  P('M0 32H60', { w: 1.5 }), R(60, 20, 46, 24), ...run(76, 39, 65, 25, false, 7).map((p) => ({ ...p, ...(p.fill ? {} : thin) })), C(92, 32, 7, thin), P('M87 27l10 10M97 27l-10 10', thin),
], thru, 'hydraulique huile colmatage dérivation');
fit('hy-cool', 'Refroidisseur', 80, [P(`M0 0V80${box4}`), ...run(0, 40, -28, 40, false, 8), ...run(0, 40, 28, 40, false, 8)], thru, 'hydraulique huile échangeur thermique');
fit('hy-coolf', 'Aéroréfrigérant à moteur', 80, [
  P(`M0 0V80${box4}`), ...run(0, 40, -28, 40, false, 8), ...run(0, 40, 28, 40, false, 8), P('M-52 40m0 0c-9 -8 -7 -18 0 -20c7 2 9 12 0 20c9 8 7 18 0 20c-7 -2 -9 -12 0 -20', { w: 1.5 }), P('M-52 36H-68M-52 44H-68', { w: 1.5 }), ...motor(-88, 40, 20),
], thru, 'hydraulique huile échangeur ventilateur', { marks: [{ x: -88, y: 73, pre: 'M', name: 'Moteur' }] });
fit('hy-heat', 'Réchauffeur', 80, [P(`M0 0V80${box4}`), ...run(-28, 40, -2, 40, false, 8), ...run(28, 40, 2, 40, false, 8)], thru, 'hydraulique huile échangeur chauffage');
add('hy-breath', 'Filtre reniflard', 'Z', [P(`M0 68V80${box4}`), P('M-28 40H28', { dash: true, w: 1.4 }), nrg('air', 0, 12, 0, 1, 9), nrg('air', 0, -6, 0, -1, 9)], [opt(end(0, 80, '1', 'S'))], { keys: 'hydraulique réservoir mise à air bouchon', ...sim({}) });

/** Tracé en coordonnées absolues M, L et Z, descendu de dy. */
function shiftPath(d: string, dy: number) { return d.replace(/(-?\d+) (-?\d+)/g, (_, x: string, y: string) => `${x} ${Number(y) + dy}`); }
