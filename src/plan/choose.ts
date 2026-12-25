import type { Project, SymbolDef, SymInst } from '../model/types';
import { buildNetlist, type Netlist } from '../model/netlist';
import { allSyms, gears, isMaster, isPoles, lockEnds, type Gear } from '../model/devices';
import { getDef } from '../symbols/registry';
import { BRANDS, FAMILIES, fr, type Brand, type Color, type Extra, type Family, type Product } from './catalog';
import './field';
import { fluidOf, Grid, parseValue, type Need } from './need';

/** Matériel retenu pour un appareil du schéma. `auto` : proposé d'après le schéma, aucune référence du catalogue n'ayant été choisie. */
export interface Fit { g: Gear; def: string; need: Need; product: Product; auto: boolean; /** référence écrite à la main, absente du catalogue */ own?: string; plus: Extra[]; /** contacteurs liés à celui-ci par un verrouillage mécanique */ locks?: Lock[] }
/** Verrouillage mécanique : l'autre contacteur, l'écart entre les deux et l'accessoire. */
export interface Lock { key: string; gap: number; e: Extra }

export const plainRef = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Les réglages du projet : seules les marques d'appareillage électrique se choisissent. */
export type House = 'schneider' | 'legrand';
export const houseOf = (p: Project): House => p.plan?.brand ?? 'schneider';

const byDef = new Map<string, Family[]>();
/** Gammes qui réalisent un symbole : celles de la marque choisie d'abord, puis les autres. */
export function familiesFor(def: string, house: House = 'schneider', fluid?: 'air' | 'oil'): Family[] {
  let l = byDef.get(def); if (!l) { l = FAMILIES.filter((f) => f.defs.includes(def)); byDef.set(def, l); }
  if (fluid) { const k = fluid === 'oil' ? 'rexroth' : 'festo', own = l.filter((f) => f.brand === k); l = own.length ? own : l; }
  const rank = (f: Family) => (f.brand === house ? 0 : f.brand === undefined ? 2 : 1);
  return [...l].sort((a, b) => rank(a) - rank(b));
}

/** Symbole qui décide du matériel : les pôles d'un contacteur, les parties d'une unité centrale répartie sur plusieurs folios. */
export function kindOf(g: Gear): string {
  const has = (...ids: string[]) => ids.find((id) => g.all.some((d) => d.def.id === id)), id = g.m.def.id;
  if (id === 'km-coil' || id === 'ka-coil' || (!isMaster(g.m.def) && isPoles(g.m.def))) return has('km-4p', 'km-3p', 'km-2p', 'km-1p') ?? id;
  if (id === 's7-p-ac' || id === 's7-p-dc') return `s7-${has('s7-p-an') ? '1215' : has('s7-p-rl2') ? '1212' : '1214'}-${id === 's7-p-ac' ? 'acr' : has('s7-p-dq') ? 'dcd' : 'dcr'}`;
  return id;
}
const LAMP_OF: Record<string, Color> = { 'h-green': 'vert', 'h-white': 'blanc', 'bp-lum': 'vert' };
/** Contacts auxiliaires d'un contacteur ou inverseurs d'un relais employés sur le schéma. */
export function contactsOf(g: Gear) {
  let no = 0, nc = 0, co = 0;
  for (const d of g.all) if (d.def.family === 'slave' && !isPoles(d.def)) for (const c of d.def.sim?.contacts ?? []) { if (d.def.id === 'k-co') { if (c.nc) co++; } else if (c.nc) nc++; else no++; }
  return { no, nc, co };
}

export function needOf(g: Gear, kind: string, grid: Grid): Need {
  const d = g.m.def, s = g.m.s, n = parseValue(g.value), sim = d.sim;
  const [a, b] = sim?.coil ? [sim.coil.a, sim.coil.b] : sim?.feed ? [sim.feed.p, sim.feed.m] : sim?.sec && sim.sec.prim[0] >= 0 ? sim.sec.prim : sim?.loads?.[0] ? [sim.loads[0].a, sim.loads[0].b] : [-1, -1];
  const drive = d.id === 'u-var' || d.id === 'u-soft';
  if (a >= 0 && !drive) n.u = grid.volts(s.id, a, b);
  if (drive || isPoles(d) || /^(km-\dp|k-ssr)$/.test(kind) || /^[QF]/.test(d.prefix)) n.load = grid.load(g);
  if (drive && n.kw === undefined) { const m = grid.below(g).map((o) => parseValue(o.y.s.value ?? '').kw).filter((x): x is number => x !== undefined); if (m.length) n.kw = m.reduce((x, y) => x + y, 0); }
  if (drive) n.u = grid.below(g, 'up') && { v: d.terms.some((t) => /^(L3|T|5\/L3)$/.test(t.n)) ? 400 : 230, dc: false };
  if (d.id === 'g-24' && n.out === undefined) n.out = 24;
  n.col = (s.params?.lamp ?? LAMP_OF[d.id] ?? d.defaults?.lamp) as Color | undefined;
  if (d.id === 'r-pot3') { const { net } = grid, root = (k: number) => net.uf.find(k), near = new Set(net.syms.filter((y) => /^(u-var|u-soft|s7-|a-in)/.test(y.def.id)).flatMap((y) => y.nodes.map(root))); n.panel = net.syms.some((y) => y.s.id === s.id && y.nodes.some((k) => near.has(root(k)))); }
  if (/^(ka-coil|ka-full)$/.test(kind)) { const c = contactsOf(g); n.co = Math.max(1, c.no + c.nc + c.co); }
  return n;
}

const far = (a: number, b: number) => Math.abs(Math.log(a / b));
/** Écart entre un article et le besoin : 0 s'il convient exactement, plus de 100 s'il ne convient pas. */
export function misfit(p: Product, n: Need): number {
  let x = 0;
  if (p.lo !== undefined && p.hi !== undefined) {
    if (n.lo !== undefined && n.hi !== undefined) x += 20 * (far(p.lo, n.lo) + far(p.hi, n.hi));
    else { const i = n.a ?? n.load; if (i === undefined) x += far(p.hi, 10); else if (i < p.lo || i > p.hi) x += 100 + 20 * Math.min(far(i, p.lo), far(i, p.hi)); else x += far(i, Math.sqrt(p.lo * p.hi)); }
  } else if (p.a !== undefined && p.out === undefined && p.look !== 'relay') {
    if (n.a !== undefined) x += p.a >= n.a * 0.98 ? 3 * far(p.a, n.a) : 60 + 20 * far(p.a, n.a);
    else if (n.kw !== undefined && p.kw !== undefined) x += p.kw >= n.kw * 0.98 ? far(p.kw, n.kw) : 100 + far(p.kw, n.kw);
    else if (n.load) { const i = p.curve ? n.load * 1.05 : n.load; x += p.a >= i * 0.98 ? far(p.a, i) : 100 + far(p.a, i); } else x += far(p.a, p.curve?.startsWith('type') ? 40 : p.curve ? 10 : 9) / 2;
  } else if (p.kw !== undefined) x += p.kw >= (n.kw ?? 1.5) * 0.98 ? 3 * far(p.kw, n.kw ?? 1.5) : 40 + 20 * far(p.kw, n.kw ?? 1.5);
  if (p.kw !== undefined && p.a !== undefined && n.a === undefined && n.kw !== undefined && p.kw < n.kw * 0.98) x += 60;
  if (p.va !== undefined) x += p.va >= (n.va ?? 100) * 0.98 ? 3 * far(p.va, n.va ?? 100) : 40 + 20 * far(p.va, n.va ?? 100);
  if (p.out !== undefined && p.va === undefined) { if (n.out !== undefined && far(p.out, n.out) > 0.05) x += 80; x += p.a! >= (n.a ?? 5) * 0.98 ? 3 * far(p.a!, n.a ?? 5) : 40 + 20 * far(p.a!, n.a ?? 5); }
  if (p.co !== undefined && p.a === undefined || p.look === 'relay') x += p.co! >= (n.co ?? 1) ? (p.co! - (n.co ?? 1)) * 0.2 : 100;
  if (p.curve?.length === 1 && n.curve && p.curve !== n.curve) x += 30;
  if (p.curve?.startsWith('type') && n.type && p.curve !== `type ${n.type}`) x += 30;
  if (p.ma !== undefined && p.ma !== (n.ma ?? 30)) x += 30;
  if (p.mm2 !== undefined) x += 5 * far(p.mm2, n.mm2 ?? 2.5);
  if (p.bore !== undefined) x += 10 * far(p.bore, n.bore ?? 32) + 3 * far(p.stroke ?? 100, n.stroke ?? 100);
  if (p.u && n.u) { const [lo, hi, k] = p.u; if (n.u.v < lo * 0.95 || n.u.v > hi * 1.05 || (k !== 'uc' && (k === 'dc') !== n.u.dc)) x += 200; }
  if (n.panel !== undefined && (p.mount === 'door') !== n.panel) x += 100;
  if (p.col && n.col && p.col !== n.col && !(n.col === 'jaune' && p.col === 'orange')) x += 30;
  return x;
}
const best = (list: Product[], n: Need) => list.reduce<[Product | undefined, number]>((b, p) => { const x = misfit(p, n); return x < b[1] - 1e-9 ? [p, x] : b; }, [undefined, Infinity]);

/** Article proposé pour un besoin : la première gamme de la marque qui convient, sinon celle qui s'en approche le plus. */
export function propose(def: string, n: Need, house: House, fluid?: 'air' | 'oil'): Product | undefined {
  let b: [Product | undefined, number] = [undefined, Infinity], last: Brand | undefined | null = null;
  for (const f of familiesFor(def, house, fluid)) {
    // Une autre marque n'est retenue que si la première ne convient pas.
    if (last !== null && f.brand !== last && b[1] < 60) break;
    last = f.brand; const c = best(f.make(def), n); if (c[1] < (b[1] < 60 ? b[1] - 1 : b[1])) b = c;
  }
  return b[0];
}
const refs = new Map<string, Map<string, Product>>();
/** Article du catalogue qui porte cette référence, pour ce symbole. */
export function byRef(def: string, ref: string): Product | undefined {
  let m = refs.get(def); if (!m) { m = new Map(FAMILIES.filter((f) => f.defs.includes(def)).flatMap((f) => f.make(def)).filter((p) => p.ref).map((p) => [plainRef(p.ref), p])); refs.set(def, m); }
  return m.get(plainRef(ref));
}

/** Blocs de contacts auxiliaires et accessoires à ajouter, d'après les contacts dessinés. */
function extras(g: Gear, p: Product): Extra[] {
  const out = [...(p.plus ?? [])], { no, nc, co } = contactsOf(g), short = (have: [number, number], sizes: string): [string, number, number] | undefined => {
    const a = Math.max(0, no + co - have[0]), b = Math.max(0, nc + co - have[1]); if (!a && !b) return undefined;
    return sizes.split(' ').map((s): [string, number, number] => [s, Number(s[0]), Number(s[1])]).filter((s) => s[1] >= a && s[2] >= b).sort((s, t) => s[1] + s[2] - t[1] - t[2])[0] ?? ['', a, b];
  };
  if (p.look === 'contactor' && p.n) {
    const te = p.brand === 'schneider', s = short(/^LC1K|^4170/.test(p.ref) ? [1, 0] : p.co === 4 ? [2, 2] : [1, 1], '11 20 02 22 13 31 40 04');
    if (s && !/^CAD/.test(p.ref)) out.push({ ref: te && s[0] && /^LC1D/.test(p.ref) ? `LADN${s[0]}` : '', name: `Bloc de contacts auxiliaires ${s[1]} NO + ${s[2]} NC` });
  }
  if ((p.look === 'gv' || p.look === 'gvp') && no + nc) out.push({ ref: p.brand === 'schneider' && /^GV2|^GV3/.test(p.ref) ? (no + nc > 1 && (no > 1 || nc > 1) ? 'GVAN11' : 'GVAE11') : '', name: 'Contacts auxiliaires NO + NC' });
  if (p.look === 'mcb' && no + nc) out.push({ ref: '', name: 'Contact auxiliaire de position (OF)' });
  return out;
}

/** Verrouillage mécanique de deux contacteurs côte à côte. L'écart vient des inverseurs montés en usine (LC2D) ; celui de Legrand est approché. */
function interlock(a: Fit, b: Fit): Pick<Lock, 'gap' | 'e'> {
  const of = ({ own, product: p }: Fit): [ref: string, gap: number, more?: string] => {
    const is = (r: RegExp) => p.look === 'contactor' && !own && r.test(p.ref);
    if (is(/^LC1D(09|12|18|25|32|38|T20|T25|T32|T40)(?!A)/)) return ['LAD9V2', 0]; if (is(/^LC1DT?\d\dA/)) return ['LAD4CM', 9];
    if (is(/^LC1D[89]\d/)) return [p.u?.[2] === 'dc' ? 'LA9D80978' : 'LA9D50978', 12]; if (is(/^LC1D1[15]\d/)) return ['LA9D11502', 26, ' et électrique'];
    if (is(/^416\d/)) return ['416880', 12, ', avec 2 contacts NF']; if (is(/^417\d/)) return ['417160', 0, ' et câbles de liaison']; return ['', 0, is(/^LC1K/) ? ' : à commander monté, en inverseur LC2K' : ''];
  }, x = of(a), y = of(b);
  return { gap: Math.max(x[1], y[1]), e: { ref: x[0] === y[0] ? x[0] : '', name: `Verrouillage mécanique entre deux contacteurs${x[0] === y[0] ? x[2] ?? '' : ''}`, brand: a.product.brand } };
}

/** Accessoire que représente un symbole de verrouillage mécanique. */
export function lockAt(p: Project, s: SymInst, list: Fit[]): Extra | undefined {
  const all = allSyms(p), x = all.find((d) => d.s.id === s.id); if (!x?.def.sim?.lock) return undefined;
  const ends = lockEnds(all, x).map((d) => list.find((f) => f.g.all.some((o) => o.s.id === d?.s.id))); return ends.flatMap((f) => (f?.locks ?? []).filter((l) => ends.some((o) => o?.g.key === l.key)))[0]?.e;
}

/** Matériel de chaque appareil du projet, dans l'ordre du schéma. */
export function fits(p: Project, net: Netlist = buildNetlist(p)): Fit[] {
  const grid = new Grid(p, net), fluid = fluidOf(net), house = houseOf(p), out: Fit[] = [];
  for (const g of gears(p)) {
    const def = kindOf(g); if (!isMaster(g.m.def) && !/^(km-\dp|bi-e|xusl-e)$/.test(def)) continue;
    const need = needOf(g, def, grid), fl = fluid.get(g.m.s.id), wrote = g.all.map((d) => d.s.ref?.trim()).find(Boolean), known = wrote ? byRef(def, wrote) : undefined;
    let product = known ?? propose(def, need, house, fl) ?? generic(g.m.def);
    const own = known ? undefined : wrote, native = getDef(p, def).ref;
    if (!known && native && product.brand) product = { ...product, ref: native, name: getDef(p, def).name };
    out.push({ g, def, need, product, auto: !known && !own && !native, ...(own ? { own } : {}), plus: extras(g, product) });
  }
  for (const y of net.syms) if (y.def.sim?.lock) {
    const [a, b] = lockEnds(net.syms, y).map((d) => out.find((f) => f.g.all.some((o) => o.s.id === d?.s.id))).sort((q, r) => out.indexOf(q!) - out.indexOf(r!)); if (!a || !b || a === b || a.locks?.some((l) => l.key === b.g.key)) continue;
    // Deux contacteurs identiques : le plus petit prend la taille de l'autre, sauf si son calibre est écrit sur le schéma.
    const [lo, hi] = [a, b].sort((q, r) => (q.product.a ?? 0) - (r.product.a ?? 0) || Number(r.auto) - Number(q.auto)), x = hi.product;
    if (lo.auto && lo.need.a === undefined && !hi.own && lo.def === hi.def && (lo.product.a !== x.a || lo.product.range !== x.range)) { const [p, bad] = best(familiesFor(lo.def, house).filter((f) => f.range === x.range).flatMap((f) => f.make(lo.def)).filter((q) => q.a === x.a), { ...lo.need, a: x.a }); if (p && bad < 60) { lo.product = p; lo.plus = extras(lo.g, p); } }
    const l = interlock(a, b); l.e.tags = [a, b].map((f) => f.g.m.s.tag || '—'); (a.locks ??= []).push({ key: b.g.key, ...l });
  }
  return out;
}
/** Encombrement supposé d'un appareil absent du catalogue : symbole personnalisé, par exemple. */
const generic = (d: SymbolDef): Product => ({ ref: '', range: '', name: d.name, w: 45, h: 90, d: 70, mount: d.sim?.fluid ? 'field' : 'din', look: 'case', opts: [], near: true });

export const makerOf = (f: Fit) => (f.own ? '' : f.product.brand ? BRANDS[f.product.brand] : '');
export const refOf = (f: Fit) => f.own ?? f.product.ref;
export const sizeText = (p: Product) => `${p.near ? '≈ ' : ''}${fr(Math.round(p.w * 10) / 10)} × ${fr(Math.round(p.h * 10) / 10)} × ${fr(Math.round(p.d * 10) / 10)} mm`;
