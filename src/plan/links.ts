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
export interface LinkEnd { f: Fit; place: string; sym: string; n: string; side: -1 | 1; at: number; /** rang de la borne dans un bornier dessiné */ pole?: number }
/** Fil au sens du schéma : une borne sépare deux fils, chacun avec son numéro et sa couleur. */
export interface LinkNet { root: number; name: string; kind: WireKind; /** côté 0 V d'une source alternative */ zero?: boolean; mm2: number; /** section que demande la protection placée en amont */ min?: number; hex: string; /** couleur choisie sur le schéma ; `colors` : toutes celles de ses fils */ color?: WireColor; colors?: WireColor[]; ends: LinkEnd[]; feed: boolean; /** terre de l'arrivée du réseau */ ground?: boolean; /** potentiel continu dont l'alimentation n'est pas dessinée */ bare?: boolean; pipe?: boolean }
export interface Core { net?: LinkNet; kind: WireKind; /** borne dessinée où il arrive, par coffret */ on?: Record<string, LinkEnd> }
export interface Cable { id: string; from: string; to: string; tag: string; name: string; cores: Core[]; mm2: number; text: string; /** diamètre extérieur */ od: number; gland: string; feed?: boolean }
/** Borne à ajouter dans un coffret, par conducteur qui en sort. */
export interface Term { strip: string; no: number; label: string; net?: LinkNet; kind: WireKind; mm2: number; cable?: Cable; /** second câble, sur l'autre vis : bornier d'une boîte de jonction */ other?: Cable; pe: boolean }
export interface Links { nets: LinkNet[]; pipes: LinkNet[]; cables: Cable[]; terms: Map<string, Term[]>; /** neutre commun d'un tableau modulaire, sur sa barrette */ bars: Map<string, LinkNet> }

/** Courant admissible de conducteurs en cuivre isolés PVC, posés en goulotte ou en câble multiconducteur, à 40 °C (indicatif). */
const IZ: [number, number][] = [[1.5, 13.1], [2.5, 17.4], [4, 23], [6, 30], [10, 40], [16, 54], [25, 70], [35, 86], [50, 103], [70, 130], [95, 156], [120, 179]];
/** Sections usuelles d'une installation du bâtiment, selon le calibre du disjoncteur. */
const HOME: [number, number][] = [[1.5, 16], [2.5, 20], [4, 25], [6, 32], [10, 40], [16, 63], [25, 80], [35, 100]];
export const sectionFor = (a: number, home = false) => ((home ? HOME : IZ).find(([, i]) => i >= a * 0.99) ?? [120])[0];
/** Diamètre d'un conducteur souple isolé, en mm. */
export const wireOd = (mm2: number) => (mm2 <= 0.75 ? 2.6 : mm2 <= 1 ? 2.8 : mm2 <= 1.5 ? 3.3 : mm2 <= 2.5 ? 3.9 : mm2 <= 4 ? 4.5 : mm2 <= 6 ? 5.1 : mm2 <= 10 ? 6.6 : mm2 <= 16 ? 7.7 : 1.2 * Math.sqrt(mm2) + 3.6);
const CORES = [2, 3, 4, 5, 7, 12, 18, 25, 34, 50], LAY: Record<number, number> = { 2: 2, 3: 2.16, 4: 2.42, 5: 2.7, 7: 3, 12: 4.16, 18: 5, 25: 6, 34: 7, 50: 8.4 };
export const coresFor = (n: number) => CORES.find((c) => c >= n) ?? Math.ceil(n / 10) * 10;
/** Diamètre d'un câble. `thin` : câble de commande, aux conducteurs moins isolés que ceux d'un câble de puissance. */
const cableOd = (n: number, mm2: number, thin = false) => (n < 2 ? wireOd(mm2) : Math.round(((wireOd(mm2) - (thin ? 0.75 : 0)) * (LAY[n] ?? 1.2 * Math.sqrt(n)) + 2) * 10) / 10);
export const glandFor = (od: number) => (od <= 9 ? 'M16' : od <= 12 ? 'M20' : od <= 16 ? 'M25' : od <= 21 ? 'M32' : od <= 28 ? 'M40' : od <= 35 ? 'M50' : 'M63');

/**
 * Liaisons électriques et conduites. `place` donne le coffret d'un appareil, ou « ~repère » sur la machine ; `home` le coffret auquel se raccorde un appareil de la machine.
 * Toutes les liaisons d'un appareil extérieur passent par un seul coffret ; les coffrets auxiliaires sont reliés à l'armoire principale.
 * `source` : coffret d'où viennent les potentiels dessinés sans leur alimentation. `roomy` : coffret où peut entrer le réseau. `direct` : tableau modulaire ou boîte à boutons, où les câbles vont droit aux appareils.
 */
export function linksOf(p: Project, net: Netlist, grid: Grid, list: Fit[], place: (f: Fit) => string, home: (f: Fit) => string, main: string, source: string | undefined, roomy: (box: string) => boolean, direct: (box: string) => 'board' | 'pad' | undefined, home230: boolean): Links {
  const wide = net.uf.clone(), of = new Map<string, Fit>(); for (const f of list) for (const d of f.g.all) of.set(d.s.id, f);
  // Les deux côtés d'une borne ont le même potentiel, donc la même nature.
  for (const y of net.syms) if (/^x-/.test(y.def.id)) for (const c of y.def.sim?.contacts ?? []) wide.union(y.nodes[c.a], y.nodes[c.b]);
  const names = nameNets(p, net), nets = new Map<number, LinkNet>(), find = (n: number) => net.uf.find(n), same = (n: number) => wide.find(n), isTerm = (e: LinkEnd) => /^x-/.test(e.f.def) && e.f.def !== 'x-plug';
  const at = (n: number): LinkNet => { const r = find(n); let o = nets.get(r); if (!o) { o = { root: r, name: '', kind: 'ac', mm2: 0, hex: '', ends: [], feed: false }; nets.set(r, o); } return o; };
  const power = new Set<number>(), earth = new Set<number>(), neutral = new Set<number>(), dcv = new Set<number>();
  for (const y of net.syms) {
    const f = of.get(y.s.id), src = y.def.sim?.src ?? [], xs = y.def.terms.map((t) => t.x), ys = y.def.terms.map((t) => t.y), x0 = Math.min(...xs), span = Math.max(1, Math.max(...xs) - x0), mid = (Math.min(...ys) + Math.max(...ys)) / 2;
    // Bornes à la même abscisse d'un même côté, comme celles d'une carte : réparties sur la largeur que leur colonne occupe.
    const sides = y.def.terms.map((t): -1 | 1 => (t.dir === 'N' ? -1 : t.dir === 'S' ? 1 : t.y < mid ? -1 : 1)), along = y.def.terms.map((t, i) => { const row = y.def.terms.map((_, k) => k).filter((k) => sides[k] === sides[i]), col = row.filter((k) => xs[k] === t.x).sort((a, b) => ys[a] - ys[b]), all = [...new Set(row.map((k) => xs[k]))].sort((a, b) => a - b); return col.length < 2 ? (span === 1 ? 0.5 : (t.x - x0) / span) : (all.indexOf(t.x) + (col.indexOf(i) + 0.5) / col.length) / all.length; });
    y.def.terms.forEach((t, i) => {
      const o = at(y.nodes[i]), r = same(o.root); if (t.fl) o.pipe = true;
      if (/^PE$/i.test(t.n) || y.def.id === 'pe') earth.add(r); if (/^PE$/i.test(t.n) && src.length) o.ground = true; if (y.def.id === 'pot-n' || (src.length && t.n === 'N')) neutral.add(r);
      if (f && !(y.def.family === 'potential')) o.ends.push({ f, place: place(f), sym: y.s.id, n: y.s.terms?.[i] ?? t.n, side: sides[i], at: along[i], ...(/^x-/.test(y.def.id) ? { pole: i % (y.def.terms.length / 2) } : {}) });
    });
    for (const q of src) { const o = at(y.nodes[q.t]); if (!q.dc && !/^PE$/i.test(y.def.terms[q.t].n) && y.def.id !== 'pe') o.feed = true; if (q.dc && y.def.family === 'potential') o.bare = true; }
    if (f && (polesOf(y, 'up').length > 1 || (y.def.sim?.role?.startsWith('motor') && y.def.id !== 'm-dc') || /^(u-var|u-soft)$/.test(y.def.id))) for (const n of [...polesOf(y, 'up'), ...polesOf(y, 'down')]) power.add(same(n));
  }
  for (const o of nets.values()) {
    const v = grid.potential(o.root), r = same(o.root); o.name = names.get(o.root) ?? ''; if (v && !v.v && !v.dc) o.zero = true; if (o.bare && grid.supplied(o.root)) delete o.bare;
    if (o.ends.some((e) => e.f.need.u?.dc)) dcv.add(r);
    o.kind = earth.has(r) ? 'pe' : v?.dc ? 'dc' : neutral.has(r) || (v && !v.v && v.of === '' && !v.dc) ? 'n' : power.has(r) && (!v || v.of === '') ? 'ph' : v?.of === '' && v.v ? 'ph' : 'ac';
  }
  // Un fil de signal sans potentiel connu suit la nature des autres bornes de ses appareils : entrée d'automate, capteur…
  for (const o of nets.values()) if (o.kind === 'ac' && !grid.potential(o.root) && dcv.has(same(o.root))) o.kind = 'dc';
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
  // L'arrivée du réseau entre dans l'armoire principale, à défaut dans le coffret qui porte l'appareil de tête.
  const heads = new Map<string, number>(); for (const o of wires) if (o.feed) for (const e of o.ends) if (roomy(e.place)) heads.set(e.place, (heads.get(e.place) ?? 0) + 1);
  const inlet = heads.has(main) ? main : [...heads].sort((a, b) => b[1] - a[1])[0]?.[0] ?? main;
  /** Locaux : un circuit va d'un point à l'autre ; navettes et retours de lampe ne repassent pas par le tableau, et le neutre suit la phase. */
  const rooms = () => {
    interface Step { a: string; b: string; f: Fit }
    const near = new Map<string, Step[]>(), spot = (f: Fit) => `~${f.g.key}`, go = (a: string, f: Fit, core: Core) => { const s = { a, b: spot(f), f }; lead(s.a, s.b, core, f); for (const n of [s.a, s.b]) near.set(n, [...(near.get(n) ?? []), s]); };
    /** Câbles déjà tirés entre un appareil et le tableau qui l'alimente. */
    const road = (from: string): { box: string; steps: Step[] } | undefined => {
      const prev = new Map<string, Step | undefined>([[from, undefined]]), queue = [from];
      for (const n of queue) { if (!n.startsWith('~')) { const steps: Step[] = []; for (let x = n, s = prev.get(x); s; s = prev.get(x)) { steps.push(s); x = x === s.a ? s.b : s.a; } return { box: n, steps }; } for (const s of near.get(n) ?? []) { const to = s.a === n ? s.b : s.a; if (!prev.has(to)) { prev.set(to, s); queue.push(to); } } } return undefined;
    };
    for (const o of [...wires].sort((x, y) => Number(x.kind === 'n') - Number(y.kind === 'n'))) {
      if (o.kind === 'pe') continue; const real = new Set(o.ends.filter((e) => !e.place.startsWith('~')).map((e) => e.place)), core: Core = { kind: o.kind, net: o }; if (o.bare && source) real.add(source); const live = real.size > 0 || o.feed;
      let l = [...new Set(o.ends.filter((e) => e.place.startsWith('~') && !isTerm(e)).map((e) => e.f))].sort((a, b) => a.g.m.folio - b.g.m.folio || a.g.m.s.x - b.g.m.s.x || a.g.m.s.y - b.g.m.s.y);
      // Chaque circuit a son neutre, dans les mêmes câbles que sa phase.
      if (o.kind === 'n' && live) { const done = new Set<Step>(), way = new Map(l.map((f) => [f, road(spot(f))] as const)); for (const r of way.values()) if (r) { real.add(r.box); for (const s of r.steps) if (!done.has(s)) { done.add(s); lead(s.a, s.b, { ...core }, s.f); } } l = l.filter((f) => !way.get(f)); }
      if (l.length && live) real.add(home(l[0])); l.forEach((f, k) => { if (k || live) go(k ? spot(l[k - 1]) : home(f), f, { ...core }); });
      const hub = o.feed ? inlet : real.has(main) ? main : [...real][0]; for (const b of real) if (b !== hub) lead(hub, b, { ...core }); if (o.feed && (real.size || l.length)) lead(inlet, '~réseau', { ...core });
    }
  };
  if (home230) rooms(); else for (const o of wires) {
    const out = new Map<string, Fit>(), boxes = new Set<string>(); let any = false;
    for (const e of o.ends) if (e.place.startsWith('~')) { if (isTerm(e)) continue; out.set(e.place, e.f); boxes.add(home(e.f)); } else { boxes.add(e.place); any = true; }
    // Sans alimentation dessinée, le potentiel vient de l'armoire principale.
    if (o.bare && source && o.kind !== 'pe') { boxes.add(source); any = true; }
    // Connecteur ou sectionneur de proximité : le câble en repart vers l'appareil sans repasser par le coffret.
    const plug = any || o.feed ? undefined : [...out.values()].find((f) => f.def === 'x-plug' || f.product.look === 'switch'); if (plug) { for (const f of out.values()) if (f !== plug) lead(`~${plug.g.key}`, `~${f.g.key}`, { kind: o.kind, net: o }, f); continue; }
    if (o.kind === 'pe') { for (const f of out.values()) lead(home(f), `~${f.g.key}`, { kind: 'pe', net: o }, f); continue; }
    if (out.size + (any ? 1 : 0) + (boxes.size - 1) + (o.feed ? 1 : 0) < 2 && !o.feed) continue;
    for (const f of out.values()) lead(home(f), `~${f.g.key}`, { kind: o.kind, net: o }, f);
    const hub = o.feed ? inlet : boxes.has(main) ? main : [...boxes][0]; for (const b of boxes) if (b !== hub) lead(hub, b, { kind: o.kind, net: o });
    if (o.feed && (any || out.size)) lead(inlet, '~réseau', { kind: o.kind, net: o });
  }
  // Derrière un connecteur ou un sectionneur de proximité, la terre de l'appareil suit ses phases : pas de câble pour elle seule.
  for (const [k, g] of [...groups]) {
    if (g.to[0] !== '~' || g.cores.some((c) => c.kind !== 'pe')) continue;
    const way: (typeof g)[] = []; for (let to = g.to; to[0] === '~';) { const up = [...groups.values()].find((x) => x.to === to && x !== g && !way.includes(x) && x.cores.some((c) => c.kind !== 'pe')); if (!up) break; way.push(up); to = up.from; }
    if (way.length) { groups.delete(k); for (const x of way) if (!x.cores.some((c) => c.kind === 'pe' && c.net)) x.cores = [...x.cores.filter((c) => c.kind !== 'pe'), { ...g.cores[0] }]; }
  }
  const cables: Cable[] = [], rank = { ph: 0, n: 1, ac: 2, dc: 3, pe: 4 }, order = new Intl.Collator('fr', { numeric: true });
  for (const g of groups.values()) {
    const feed = g.to === '~réseau', box = !g.to.startsWith('~'), pw = g.cores.some((c) => c.kind === 'ph');
    if (g.cores.every((c) => c.kind === 'pe') && !pw && !box && !feed && g.f && !/motor|pump|fan|heater|light|tube|tank|sock|wall|comp|hpu|case/.test(g.f.product.look)) continue;
    // Classe I : un récepteur ou un coffret alimenté en alternatif reçoit toujours sa terre.
    const ground = () => wires.find((o) => o.kind === 'pe' && (feed ? o.ground : !!g.f && o.ends.some((e) => e.f === g.f)));
    if (!g.cores.some((c) => c.kind === 'pe') && (home230 || feed || box || pw || (g.cores.some((c) => c.kind === 'ac' || c.kind === 'n') && !/lamp|push|sel|key|mush/.test(g.f?.product.look ?? '')))) g.cores.push({ kind: 'pe', net: box ? undefined : ground() });
    // Puissance et commande voyagent dans des câbles séparés.
    const parts = box ? [g.cores.filter((c) => c.kind === 'ph' || c.kind === 'n'), g.cores.filter((c) => c.kind === 'ac' || c.kind === 'dc')].filter((l) => l.length).map((l) => [...l, { kind: 'pe' } as Core]) : [g.cores];
    for (const l of parts) {
      l.sort((a, b) => rank[a.kind] - rank[b.kind] || order.compare(a.net?.name ?? '', b.net?.name ?? '') || (a.net?.root ?? 0) - (b.net?.root ?? 0));
      // Le neutre d'un circuit a la section de sa phase, même s'il est commun à plusieurs disjoncteurs.
      // Une terre qui voyage seule est un conducteur vert/jaune de 4 mm².
      const alone = l.every((c) => c.kind === 'pe'), ph = l.some((c) => c.kind === 'ph'), mm2 = Math.max(...l.map((c) => (c.kind === 'pe' || (ph && c.kind === 'n') ? 0 : c.net?.mm2 ?? 1)), alone ? 4 : 0.75), pe = l.some((c) => c.kind === 'pe'), n = alone ? 1 : coresFor(pe ? Math.max(3, l.length) : l.length), od = cableOd(n, mm2, !l.some((c) => c.kind === 'ph' || c.kind === 'n'));
      cables.push({ id: '', from: g.from, to: g.to, tag: feed ? 'Réseau' : box ? g.to : g.f!.g.m.s.tag || '—', name: feed ? 'Arrivée du réseau' : box ? (l.some((c) => c.kind === 'ph' || c.kind === 'n') ? 'Liaison de puissance' : 'Liaison de commande') : g.f!.g.label || g.f!.g.name, cores: l, mm2, text: `${n}${pe ? 'G' : '×'}${fr(mm2)}`, od, gland: glandFor(od), ...(feed ? { feed } : {}) });
    }
  }
  cables.sort((a, b) => Number(!!b.feed) - Number(!!a.feed) || order.compare(a.from, b.from) || Number(b.to.startsWith('~')) - Number(a.to.startsWith('~')) || order.compare(a.tag, b.tag)); cables.forEach((c, i) => { c.id = `W${i}`; });

  // Conducteurs de chaque fil qui entrent dans un coffret.
  const enters = new Map<string, number>(), key = (b: string, o: LinkNet) => `${b}|${o.root}`; for (const c of cables) for (const { net: o } of c.cores) if (o) for (const b of [c.from, c.to]) enters.set(key(b, o), (enters.get(key(b, o)) ?? 0) + 1);
  const within = (b: string, o?: LinkNet) => !!o?.ends.some((x) => x.place === b && !isTerm(x));
  const terms = new Map<string, Term[]>(), taken = new Set<string>(), sides = new Map<string, { o: LinkNet; e: LinkEnd }[]>(), slot = (e: LinkEnd) => `${e.sym}|${e.pole}`;
  for (const o of wires) for (const e of o.ends) if (isTerm(e)) sides.set(slot(e), [...(sides.get(slot(e)) ?? []), { o, e }]);
  /**
   * Borne dessinée pour ce conducteur : son fil n'y rejoint aucun appareil du coffret, sauf si la borne est posée sur le fil ou n'a rien de l'autre côté.
   * Entre deux câbles, elle ne sert que de passage : un potentiel à répartir prend une borne de plus.
   */
  const drawn = (box: string, { net: o, kind }: Core, c: Cable): LinkEnd | undefined => {
    const pe = kind === 'pe', mate = pe ? c.cores.find((x) => x.on?.[box])?.on![box].f : undefined, own = o?.ends.filter((e) => e.place === box) ?? [], inner = !pe && within(box, o), here = pe ? [...own.filter((e) => e.f === mate), ...(c.feed ? [] : own.filter((e) => e.f !== mate))] : own;
    const e = here.find((q) => { if (!isTerm(q) || taken.has(`${slot(q)}|${q.side}`) || (pe && taken.has(`${slot(q)}|${-q.side}`))) return false; const far = sides.get(slot(q))!.find((x) => x.e.side !== q.side); if (!far || far.o === o || far.o.ends.length < 2) return true; if (pe) return true; const across = enters.get(key(box, far.o)) && !within(box, far.o); return !inner && !(across && (enters.get(key(box, o!)) ?? 0) + own.length > 2); }); if (e) taken.add(`${slot(e)}|${e.side}`); return e;
  };
  // Les bornes dessinées sont servies en premier ; le reste des conducteurs cherche une vis d'appareil, une barrette ou une borne de plus.
  const doors = (c: Cable) => [c.from, c.to].filter((b) => !b.startsWith('~')), left = new Map<string, number>(), rest = (b: string, o: LinkNet) => left.get(key(b, o)) ?? 0, places = [...new Set(cables.flatMap(doors))];
  for (const c of cables) for (const b of doors(c)) for (const core of c.cores) { const e = drawn(b, core, c); if (e) (core.on ??= {})[b] = e; else if (core.net) left.set(key(b, core.net), rest(b, core.net) + 1); }
  // Tableau modulaire : le neutre que réclament plusieurs câbles va à la barrette. Elle n'en reçoit qu'un, sinon des circuits protégés séparément seraient mêlés.
  const bars = new Map<string, LinkNet>(); for (const b of places) if (direct(b) === 'board') { const [o] = wires.filter((q) => q.kind === 'n' && rest(b, q) > (within(b, q) ? 1 : 0)).sort((x, y) => rest(b, y) - rest(b, x)); if (o) bars.set(b, o); }
  /** Vis libres pour un fil sur les appareils du coffret : les deux bouts de la file, un seul quand une borne la termine. */
  const room = (b: string, o: LinkNet) => (!within(b, o) ? 0 : o.ends.some((e) => e.place === b && isTerm(e)) ? 1 : 2);
  const adrift = (b: string, { kind, net: o }: Core) => kind !== 'pe' && (!o || (bars.get(b) !== o && (direct(b) ? rest(b, o) : 1) > room(b, o)));
  const strung = new Set(places.filter((b) => direct(b) === 'pad' && cables.some((c) => doors(c).includes(b) && c.cores.some((k) => adrift(b, k)))));
  // Une borne par conducteur extérieur, sauf l'arrivée du réseau, raccordée directement sur l'appareil de tête, les tableaux modulaires et les boîtes à boutons.
  const used = new Set(list.filter((f) => /^x-/.test(f.def)).map((f) => f.g.m.s.tag)), strip = (n: number) => { let i = 0; for (let k = 1; ; k++) if (!used.has(`X${k}`) && i++ === n) return `X${k}`; };
  for (const c of cables) for (const box of doors(c)) for (const core of c.cores) {
    if (core.on?.[box] || (c.feed && core.kind !== 'pe' && !adrift(box, core)) || (direct(box) && !strung.has(box) && !adrift(box, core))) continue;
    // Simple passage dans ce coffret : l'arrivée et le départ prennent les deux vis de la même borne.
    const through = core.kind === 'pe' || core.net?.ends.some((x) => x.place === box) ? undefined : terms.get(box)?.find((t) => t.net === core.net && !t.pe && !t.other && (t.cable!.to === box) !== (c.to === box)); if (through) { through.other = c; continue; }
    // Le vert/jaune rejoint le bornier dessiné où arrivent les autres conducteurs du câble.
    const pw = c.cores.some((x) => x.kind === 'ph'), beside = core.kind === 'pe' ? c.cores.find((x) => x.on?.[box])?.on![box].f.g.m.s.tag : undefined; terms.set(box, [...(terms.get(box) ?? []), { strip: beside || strip(pw ? 0 : 1), no: 0, label: '', net: core.net, kind: core.kind, mm2: Math.max(core.kind === 'pe' ? c.mm2 : core.net?.mm2 ?? 1, 0.75), cable: c, pe: core.kind === 'pe' }]);
  }
  for (const l of terms.values()) {
    l.sort((a, b) => order.compare(a.strip, b.strip)); const n = new Map<string, number>();
    for (const t of l) { if (t.pe) { t.label = 'PE'; continue; } t.no = (n.get(t.strip) ?? 0) + 1; n.set(t.strip, t.no); t.label = String(t.no); }
  }
  return { nets: wires, pipes: all.filter((o) => o.pipe), cables, terms, bars };
}
/** Bornes de l'appareil, pour l'affichage d'un carnet de câbles. */
export const coreText = (c: Core) => (c.kind === 'pe' ? 'PE' : c.net?.name || (c.kind === 'ph' ? 'phase' : 'fil'));
export type { Gear };
