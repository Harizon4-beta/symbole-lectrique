import type { Project, WireColor } from '../model/types';
import type { Gear } from '../model/devices';
import { nameNets, type Netlist } from '../model/netlist';
import { wireColor } from '../model/colors';
import type { Fit } from './choose';
import { fr } from './catalog';
import { ends as polesOf, Grid, parseValue } from './need';

/** Nature d'un conducteur : terre, neutre, puissance, commande alternative ou continue. */
export type WireKind = 'pe' | 'n' | 'ph' | 'ac' | 'dc';
/** Borne d'un appareil réel : `side` −1 en haut, 1 en bas ; `at` place dans la rangée de bornes, de 0 à 1. */
export interface LinkEnd { f: Fit; place: string; sym: string; n: string; side: -1 | 1; at: number }
export interface LinkNet { root: number; name: string; kind: WireKind; mm2: number; /** section que demande la protection placée en amont */ min?: number; hex: string; /** couleur choisie sur le schéma ; `colors` : toutes celles de ses fils */ color?: WireColor; colors?: WireColor[]; ends: LinkEnd[]; feed: boolean; pipe?: boolean }
export interface Core { net?: LinkNet; kind: WireKind }
export interface Cable { id: string; from: string; to: string; tag: string; name: string; cores: Core[]; mm2: number; text: string; /** diamètre extérieur */ od: number; gland: string; feed?: boolean }
/** Borne à ajouter dans un coffret, par conducteur qui en sort. */
export interface Term { strip: string; no: number; label: string; net?: LinkNet; kind: WireKind; mm2: number; cable?: Cable; pe: boolean }
export interface Links { nets: LinkNet[]; pipes: LinkNet[]; cables: Cable[]; terms: Map<string, Term[]> }

/** Courant admissible de conducteurs en cuivre isolés PVC, posés en goulotte ou en câble multiconducteur, à 40 °C (indicatif). */
const IZ: [number, number][] = [[1.5, 13.1], [2.5, 17.4], [4, 23], [6, 30], [10, 40], [16, 54], [25, 70], [35, 86], [50, 103], [70, 130], [95, 156], [120, 179]];
/** Sections usuelles d'une installation du bâtiment, selon le calibre du disjoncteur. */
const HOME: [number, number][] = [[1.5, 16], [2.5, 20], [4, 25], [6, 32], [10, 40], [16, 63], [25, 80], [35, 100]];
export const sectionFor = (a: number, home = false) => ((home ? HOME : IZ).find(([, i]) => i >= a * 0.99) ?? [120])[0];
/** Diamètre d'un conducteur souple isolé, en mm. */
export const wireOd = (mm2: number) => (mm2 <= 0.75 ? 2.6 : mm2 <= 1 ? 2.8 : mm2 <= 1.5 ? 3.3 : mm2 <= 2.5 ? 3.9 : mm2 <= 4 ? 4.5 : mm2 <= 6 ? 5.1 : mm2 <= 10 ? 6.6 : mm2 <= 16 ? 7.7 : 1.2 * Math.sqrt(mm2) + 3.6);
const CORES = [2, 3, 4, 5, 7, 12, 18, 25, 34, 50], LAY: Record<number, number> = { 2: 2, 3: 2.16, 4: 2.42, 5: 2.7, 7: 3, 12: 4.16, 18: 5, 25: 6, 34: 7, 50: 8.4 };
export const coresFor = (n: number) => CORES.find((c) => c >= n) ?? Math.ceil(n / 10) * 10;
const cableOd = (n: number, mm2: number) => Math.round((wireOd(mm2) * (LAY[n] ?? 1.2 * Math.sqrt(n)) + 2) * 10) / 10;
export const glandFor = (od: number) => (od <= 9 ? 'M16' : od <= 12 ? 'M20' : od <= 16 ? 'M25' : od <= 21 ? 'M32' : od <= 28 ? 'M40' : od <= 35 ? 'M50' : 'M63');

/**
 * Liaisons électriques et conduites. `place` donne le coffret d'un appareil, ou « ~repère » sur la machine ; `home` le coffret auquel se raccorde un appareil de la machine.
 * Toutes les liaisons d'un appareil extérieur passent par un seul coffret ; les coffrets auxiliaires sont reliés à l'armoire principale.
 */
export function linksOf(p: Project, net: Netlist, list: Fit[], place: (f: Fit) => string, home: (f: Fit) => string, main: string, direct: (box: string) => boolean, home230: boolean): Links {
  const uf = net.uf.clone(), of = new Map<string, Fit>(); for (const f of list) for (const d of f.g.all) of.set(d.s.id, f);
  for (const y of net.syms) if (/^x-/.test(y.def.id)) for (const c of y.def.sim?.contacts ?? []) uf.union(y.nodes[c.a], y.nodes[c.b]);
  const grid = new Grid(p, net), names = nameNets(p, net), nets = new Map<number, LinkNet>(), find = (n: number) => uf.find(n);
  const at = (n: number): LinkNet => { const r = find(n); let o = nets.get(r); if (!o) { o = { root: r, name: '', kind: 'ac', mm2: 0, hex: '', ends: [], feed: false }; nets.set(r, o); } return o; };
  const power = new Set<number>(), earth = new Set<number>(), neutral = new Set<number>(), dcv = new Set<number>();
  for (const y of net.syms) {
    const f = of.get(y.s.id), src = y.def.sim?.src ?? [], xs = y.def.terms.map((t) => t.x), ys = y.def.terms.map((t) => t.y), x0 = Math.min(...xs), wide = Math.max(1, Math.max(...xs) - x0), mid = (Math.min(...ys) + Math.max(...ys)) / 2;
    y.def.terms.forEach((t, i) => {
      const o = at(y.nodes[i]), r = o.root; if (t.fl) o.pipe = true;
      if (/^PE$/i.test(t.n) || y.def.id === 'pe') earth.add(r); if (y.def.id === 'pot-n' || (src.length && t.n === 'N')) neutral.add(r);
      if (f && !(y.def.family === 'potential')) o.ends.push({ f, place: place(f), sym: y.s.id, n: y.s.terms?.[i] ?? t.n, side: t.dir === 'N' ? -1 : t.dir === 'S' ? 1 : t.y < mid ? -1 : 1, at: xs.length < 2 || wide === 1 ? 0.5 : (t.x - x0) / wide });
    });
    for (const q of src) { const o = at(y.nodes[q.t]); if (!q.dc && !/^PE$/i.test(y.def.terms[q.t].n) && y.def.id !== 'pe') o.feed = true; }
    if (f && (polesOf(y, 'up').length > 1 || (y.def.sim?.role?.startsWith('motor') && y.def.id !== 'm-dc') || /^(u-var|u-soft)$/.test(y.def.id))) for (const n of [...polesOf(y, 'up'), ...polesOf(y, 'down')]) power.add(find(n));
  }
  for (const o of nets.values()) {
    const v = grid.potential(o.root); o.name = names.get(net.uf.find(o.root)) ?? '';
    if (v?.dc) dcv.add(o.root);
    o.kind = earth.has(o.root) ? 'pe' : v?.dc ? 'dc' : neutral.has(o.root) || (v && !v.v && v.of === '' && !v.dc) ? 'n' : power.has(o.root) && (!v || v.of === '') ? 'ph' : v?.of === '' && v.v ? 'ph' : 'ac';
  }
  // Un fil de signal sans potentiel connu suit la nature des autres bornes de ses appareils : entrée d'automate, capteur…
  for (const o of nets.values()) if (o.kind === 'ac' && !grid.potential(o.root) && o.ends.some((e) => e.f.need.u?.dc)) o.kind = 'dc';
  for (const f of p.folios) for (const w of f.wires) {
    const n = net.wires.get(w.id); if (n === undefined) continue; const o = nets.get(find(n)); if (!o) continue;
    if (!o.hex) { o.hex = wireColor(w.color).hex; o.color = w.color; } if (!o.colors?.includes(w.color)) (o.colors ??= []).push(w.color); const s = parseValue(w.section ?? '').mm2 ?? (/^\d+([.,]\d+)?$/.test(w.section?.trim() ?? '') ? Number(w.section!.replace(',', '.')) : 0); if (s) o.mm2 = s;
  }
  // Section : le plus petit calibre de protection rencontré en amont ; 1 mm² pour la commande.
  const rate = new Map<number, number>(), guard = (f: Fit, a: number) => { for (const n of grid.walk(f.g).seen) { const r = find(n); rate.set(r, Math.min(rate.get(r) ?? Infinity, a)); } };
  const amps = (f: Fit) => f.need.a ?? f.product.hi ?? f.product.a ?? 0, shield = list.filter((f) => /^(switch|rccb|mcb|fuse|gv|gvp)$/.test(f.product.look) && amps(f));
  for (const f of shield) guard(f, amps(f));
  const top = shield.filter((f) => f.product.look === 'switch' || f.product.look === 'rccb').map(amps)[0] ?? Math.max(0, ...shield.map(amps));
  for (const o of nets.values()) {
    if (o.kind === 'pe') { o.hex ||= '#1c9a45'; o.mm2 ||= 2.5; continue; }
    const a = rate.get(o.root) ?? (o.feed ? top : 0); o.hex ||= o.kind === 'ph' ? '#16181d' : o.kind === 'dc' || o.kind === 'n' ? '#1769e0' : '#e0202b';
    if (a && (o.kind === 'ph' || o.kind === 'n')) o.min = sectionFor(a, home230);
    if (!o.mm2) o.mm2 = o.kind === 'ph' || o.kind === 'n' ? sectionFor(a || 10, home230) : 1;
  }

  // Conducteurs à faire passer entre les coffrets et vers la machine.
  const all = [...nets.values()].filter((o) => o.ends.length), wires = all.filter((o) => !o.pipe), groups = new Map<string, { from: string; to: string; f?: Fit; cores: Core[] }>();
  const lead = (from: string, to: string, core: Core, f?: Fit) => { const k = `${from}>${to}`, g = groups.get(k) ?? { from, to, f, cores: [] }; g.cores.push(core); groups.set(k, g); };
  for (const o of wires) {
    const out = new Map<string, Fit>(), boxes = new Set<string>(); let any = false;
    for (const e of o.ends) if (e.place.startsWith('~')) { if (/^x-/.test(e.f.def) && e.f.def !== 'x-plug') continue; out.set(e.place, e.f); boxes.add(home(e.f)); } else { boxes.add(e.place); any = true; }
    if (home230) {
      // Dans les locaux, un circuit va d'un point à l'autre ; navettes et retours de lampe ne repassent pas par le tableau.
      const l = [...out.values()].sort((a, b) => a.g.m.folio - b.g.m.folio || a.g.m.s.x - b.g.m.s.x || a.g.m.s.y - b.g.m.s.y); if (o.kind === 'pe') continue;
      l.forEach((f, k) => { if (k || any || o.feed) lead(k ? `~${l[k - 1].g.key}` : home(f), `~${f.g.key}`, { kind: o.kind, net: o }, f); }); if (o.feed && (any || out.size)) lead(main, '~réseau', { kind: o.kind, net: o }); continue;
    }
    if (o.kind === 'pe') { for (const f of out.values()) lead(home(f), `~${f.g.key}`, { kind: 'pe', net: o }, f); continue; }
    if (out.size + (any ? 1 : 0) + (boxes.size - 1) + (o.feed ? 1 : 0) < 2 && !o.feed) continue;
    for (const f of out.values()) lead(home(f), `~${f.g.key}`, { kind: o.kind, net: o }, f);
    const hub = boxes.has(main) || o.feed ? main : [...boxes][0]; for (const b of boxes) if (b !== hub) lead(hub, b, { kind: o.kind, net: o });
    if (o.feed && (any || out.size)) lead(main, '~réseau', { kind: o.kind, net: o });
  }
  const cables: Cable[] = [], rank = { ph: 0, n: 1, ac: 2, dc: 3, pe: 4 };
  for (const g of groups.values()) {
    const feed = g.to === '~réseau', box = !g.to.startsWith('~'), pw = g.cores.some((c) => c.kind === 'ph');
    if (g.cores.every((c) => c.kind === 'pe') && !pw && !box && !feed && g.f && !/motor|pump|fan|heater|light|tube|tank|sock|wall|comp|hpu|case/.test(g.f.product.look)) continue;
    // Classe I : un récepteur ou un coffret alimenté en alternatif reçoit toujours sa terre.
    if (!g.cores.some((c) => c.kind === 'pe') && (home230 || feed || box || pw || (g.cores.some((c) => c.kind === 'ac' || c.kind === 'n') && !/lamp|push|sel|key|mush/.test(g.f?.product.look ?? '')))) g.cores.push({ kind: 'pe' });
    // Puissance et commande voyagent dans des câbles séparés.
    const parts = box ? [g.cores.filter((c) => c.kind === 'ph' || c.kind === 'n'), g.cores.filter((c) => c.kind === 'ac' || c.kind === 'dc')].filter((l) => l.length).map((l) => [...l, { kind: 'pe' } as Core]) : [g.cores];
    for (const l of parts) {
      l.sort((a, b) => rank[a.kind] - rank[b.kind] || (a.net?.root ?? 0) - (b.net?.root ?? 0));
      const mm2 = Math.max(...l.map((c) => (c.kind === 'pe' ? 0 : c.net?.mm2 ?? 1)), 0.75), n = coresFor(l.length), od = cableOd(n, mm2), pe = l.some((c) => c.kind === 'pe');
      cables.push({ id: '', from: g.from, to: g.to, tag: feed ? 'Réseau' : box ? g.to : g.f!.g.m.s.tag || '—', name: feed ? 'Arrivée du réseau' : box ? '' : g.f!.g.label || g.f!.g.name, cores: l, mm2, text: `${n}${pe ? 'G' : '×'}${fr(mm2)}`, od, gland: glandFor(od), ...(feed ? { feed } : {}) });
    }
  }
  const order = new Intl.Collator('fr', { numeric: true });
  cables.sort((a, b) => Number(!!b.feed) - Number(!!a.feed) || order.compare(a.from, b.from) || Number(b.to.startsWith('~')) - Number(a.to.startsWith('~')) || order.compare(a.tag, b.tag)); cables.forEach((c, i) => { c.id = `W${i}`; });

  // Une borne par conducteur extérieur, sauf l'arrivée du réseau, raccordée directement sur l'appareil de tête, et les boîtes à boutons.
  const terms = new Map<string, Term[]>(), drawn = new Map<string, number>();
  for (const o of wires) for (const e of o.ends) if (/^x-/.test(e.f.def) && e.side === -1) { const k = `${e.place}|${o.root}`; drawn.set(k, (drawn.get(k) ?? 0) + 1); }
  const used = new Set(list.filter((f) => /^x-/.test(f.def)).map((f) => f.g.m.s.tag)), strip = (n: number) => { let i = 0; for (let k = 1; ; k++) if (!used.has(`X${k}`) && i++ === n) return `X${k}`; };
  const put = (box: string, c: Cable) => { if (box.startsWith('~') || direct(box)) return; for (const core of c.cores) {
    if (core.net && core.kind !== 'pe') { const k = `${box}|${core.net.root}`, n = drawn.get(k) ?? 0; if (n) { drawn.set(k, n - 1); continue; } }
    if (c.feed && core.kind !== 'pe') continue;
    const pw = c.cores.some((x) => x.kind === 'ph'); terms.set(box, [...(terms.get(box) ?? []), { strip: strip(pw ? 0 : 1), no: 0, label: '', net: core.net, kind: core.kind, mm2: Math.max(core.kind === 'pe' ? c.mm2 : core.net?.mm2 ?? 1, 0.75), cable: c, pe: core.kind === 'pe' }]);
  } };
  for (const c of cables) { put(c.from, c); if (!c.to.startsWith('~')) put(c.to, c); }
  for (const l of terms.values()) {
    l.sort((a, b) => order.compare(a.strip, b.strip)); const n = new Map<string, number>();
    for (const t of l) { if (t.pe) { t.label = 'PE'; continue; } t.no = (n.get(t.strip) ?? 0) + 1; n.set(t.strip, t.no); t.label = String(t.no); }
  }
  return { nets: wires, pipes: all.filter((o) => o.pipe), cables, terms };
}
/** Bornes de l'appareil, pour l'affichage d'un carnet de câbles. */
export const coreText = (c: Core) => (c.kind === 'pe' ? 'PE' : c.net?.name || (c.kind === 'ph' ? 'phase' : 'fil'));
export type { Gear };
