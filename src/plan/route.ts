import { BACK, RAIL } from './enclosures';
import type { Cabinet, Duct, Item } from './layout';
import { wireOd, type Cable, type LinkEnd, type LinkNet, type Links, type WireKind } from './links';

export type P3 = [x: number, y: number, z: number];
/** Bout d'un conducteur : repère de l'appareil et borne. */
export interface Tip { tag: string; n: string; ids: string[] }
/** Conducteur posé dans un coffret. `pts` : tracé dans le coffret ; `door` : partie portée par la porte. */
export interface Strand { net?: LinkNet; name: string; kind: WireKind; hex: string; mm2: number; od: number; a: Tip; b: Tip; /** longueur à couper, en mm */ len: number; pts: P3[]; door?: P3[]; /** conducteur d'un câble extérieur */ cable?: Cable }

interface Pin { i: Item; x: number; y: number; z: number; up: boolean; tip: Tip; door: boolean; ends?: LinkEnd; /** contacteur suivi d'un relais thermique : bas et avant du relais, que le fil contourne */ skirt?: [y: number, z: number]; /** pôle qui reçoit déjà une broche de ce relais */ held?: boolean }
/** Chemin de câblage : goulotte, ou passage libre entre deux rangées quand il n'y en a pas. */
interface Way { d: Duct; v: boolean; mid: number; n: number; real: boolean; /** occupation, par tronçon de 20 mm */ load: number[] }

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
/** Passages d'un coffret : ses goulottes, sinon les intervalles entre les rangées. */
function waysOf(c: Cabinet): { h: Way[]; v: Way[] } {
  const way = (d: Duct, real: boolean): Way => ({ d, v: !!d.v, mid: d.v ? d.x + d.w / 2 : d.y + d.h / 2, n: 0, real, load: [] });
  if (c.ducts.length) return { h: c.ducts.filter((d) => !d.v).map((d) => way(d, true)).sort((a, b) => a.mid - b.mid), v: c.ducts.filter((d) => d.v).map((d) => way(d, true)) };
  const e = c.enc!, ox = (e.w - e.pw) / 2, in_ = c.items.filter((i) => i.on === 'rail' || i.on === 'plate').sort((a, b) => a.y - b.y), rows: [number, number][] = [];
  for (const i of in_) { const r = rows[rows.length - 1]; if (r && i.y < r[1] - 4) r[1] = Math.max(r[1], i.y + i.h); else rows.push([i.y, i.y + i.h]); }
  const y0 = (e.h - e.ph) / 2, ys = rows.length ? [Math.max(y0, rows[0][0] - 18), ...rows.map((r, k) => (rows[k + 1] ? (r[1] + rows[k + 1][0]) / 2 : Math.min(e.h - y0 - 6, r[1] + 16)))] : [e.h / 2], flat = (y: number): Duct => ({ x: ox + 8, y: y - 5, w: e.pw - 16, h: 10, d: 24, fill: 0 }), side = (x: number): Duct => ({ x, y: ys[0] - 5, w: 10, h: ys[ys.length - 1] - ys[0] + 10, d: 24, v: true, fill: 0 });
  return { h: ys.map((y) => way(flat(y), false)), v: [side(ox + 4), side(e.w - ox - 14)].map((d) => way(d, false)) };
}
const length = (l: P3[]) => l.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - l[i][0], p[1] - l[i][1], p[2] - l[i][2]), 0);
const area = (od: number) => (Math.PI * od * od) / 4;

/** Câble un coffret : relie les bornes de chaque potentiel de proche en proche, en passant par les goulottes. */
export function route(c: Cabinet, links: Links): Strand[] {
  if (!c.enc || !c.items.length) return [];
  const { h, v } = waysOf(c), out: Strand[] = [], by = new Map<string, Item>(), order = c.items.filter((i) => i.on !== 'door' || !i.id.endsWith('|poignée')), hd = c.ducts[0]?.d ?? 24, desk = c.enc.kind === 'desk', flat = c.enc.kind === 'buttons';
  for (const i of order) for (const id of i.ids) { if (i.pole !== undefined) by.set(`${id}|${i.pole}`, i); if (!by.has(id)) by.set(id, i); }
  const itemAt = (e: LinkEnd) => by.get(`${e.sym}|${e.pole}`) ?? by.get(e.sym);
  const pin = (i: Item, side: -1 | 1, at: number, tip: Tip): Pin => (i.on === 'door' ? { i, x: i.x + i.w * (0.5 + (at - 0.5) * 0.6), y: i.y + i.h / 2 + (side < 0 ? -8 : 8), z: c.d - Math.min(38, Math.max(14, i.d * 0.7)), up: side < 0, tip, door: true } : { i, x: i.x + i.w * (0.14 + 0.72 * at), y: side < 0 ? i.y + Math.min(6, i.h * 0.1) : i.y + i.h - Math.min(6, i.h * 0.1), z: i.z + i.d * 0.62, up: side < 0, tip, door: false });
  // Contacts dessinés à part : répartis sur la largeur de l'appareil plutôt que superposés.
  const spread = (i: Item, e: LinkEnd) => { if (e.at !== 0.5 || i.ids.length < 2) return e.at; const k = Math.max(0, i.ids.indexOf(e.sym)); return (k + 0.5) / i.ids.length; };
  /** Relais thermique accroché sous un contacteur, et contacteur qui le porte. */
  const under = new Map<Item, Item>(), above = new Map<Item, Item>(); for (const t of order) if (t.look === 'overload') { const k = order.find((q) => q.look === 'contactor' && Math.abs(q.x - t.x) < 12 && Math.abs(q.y + q.h - t.y) < 45); if (k) { under.set(k, t); above.set(t, k); } }
  const pins = (o: LinkNet) => {
    const seen = new Set<string>(), l: Pin[] = [];
    for (const e of o.ends) {
      const i = itemAt(e); if (!i || e.place !== c.key) continue; const k = `${i.id}|${e.n}`; if (seen.has(k)) continue; seen.add(k);
      // Relais accroché : ses broches d'entrée sont dans le contacteur, qui reçoit seul les fils ; ses contacts se prennent en bas.
      const on = above.get(i), t = under.get(i), poles = e.f.g.all.some((q) => q.s.id === e.sym && /^((f-th|km-)\dp?|u-(var|soft))$/.test(q.def.id)); if (on && poles && e.side < 0 && o.ends.some((q) => itemAt(q) === on)) continue;
      // Contacteur qui porte un relais : A2 se prend en haut, à côté de A1 ; les autres bornes du bas passent devant le relais.
      const a2 = !!t && e.n === 'A2', low = !!on && !poles, side = i.pole !== undefined || a2 ? -1 : low ? 1 : e.side, gap = i.ids.length > 1 ? 0.09 : 0, p = pin(i, side, i.pole !== undefined ? 0.5 + 0.2 * e.side : spread(i, e) + (a2 ? gap : low ? gap * e.side : 0), { tag: i.tag, n: i.look === 'term' && !i.term ? i.text : e.n, ids: i.ids });
      // Bobine, contacts et bornes de commande sont en avant des pôles.
      l.push({ ...p, ends: e, ...(/^(contactor|overload|drive|soft)$/.test(i.look) && !poles ? { z: i.z + i.d * 0.82 } : {}), ...(t && side > 0 ? { y: Math.min(p.y, t.y - 4), skirt: [t.y + t.h + 3, t.z + t.d + 5] as [number, number], held: poles && o.ends.some((q) => q.side < 0 && itemAt(q) === t) } : {}) });
    }
    return l;
  };
  const terms = c.items.filter((i) => i.look === 'term'), slot = (w: Way, od: number): [number, number] => {
    // Rang du conducteur dans la section de la goulotte.
    const A = w.v ? w.d.w : w.d.h, step = Math.max(3.2, od * 1.05), nx = Math.max(1, Math.floor((A - 8) / step)), nz = Math.max(1, Math.floor((w.d.d - 8) / step)), k = w.n++ % (nx * nz); return [-A / 2 + 4 + ((k % nx) + 0.5) * ((A - 8) / nx), BACK + 4 + (Math.floor(k / nx) + 0.5) * ((w.d.d - 8) / nz)];
  };
  const fill = (w: Way, a: number, b: number, od: number) => { const o = w.v ? w.d.y : w.d.x, L = w.v ? w.d.h : w.d.w, k0 = Math.floor(clamp(Math.min(a, b) - o, 0, L) / 20), k1 = Math.floor(clamp(Math.max(a, b) - o, 0, L) / 20); for (let k = k0; k <= k1; k++) w.load[k] = (w.load[k] ?? 0) + area(od); };
  /** Goulotte la plus proche au-dessus ou au-dessous d'une borne. */
  const near = (p: Pin): Way => { if (p.door) return h.reduce((a, b) => (Math.abs(b.mid - p.y) < Math.abs(a.mid - p.y) ? b : a)); const l = h.filter((w) => (p.up ? w.mid < p.y : w.mid > p.y)); return l.length ? (p.up ? l[l.length - 1] : l[0]) : p.up ? h[0] : h[h.length - 1]; };
  const travel = (a: Pin, b: Pin, od: number): { pts: P3[]; door?: P3[] } => {
    // Boîte à boutons : les boutons se touchent presque, le fil les contourne par le côté.
    if (flat) { const n = out.length, s = (n % 2 ? 1 : -1) * Math.min(c.w / 2 - 8, 17 + (n >> 1) * 3), z = Math.max(6, a.z - 3); return { pts: [], door: [[a.x, a.y, a.z], [a.x + s, a.y, z], [b.x + s, b.y, z], [b.x, b.y, b.z]] }; }
    if (a.door && b.door) { const z = c.d - 14, y = (a.y + b.y) / 2; return { pts: [], door: [[a.x, a.y, a.z], [a.x, a.y, z], ...(Math.abs(a.y - b.y) > 20 && Math.abs(a.x - b.x) > 20 ? ([[a.x, y, z], [b.x, y, z]] as P3[]) : ([] as P3[])), [b.x, b.y, z], [b.x, b.y, b.z]] }; }
    if (a.door) { const r = travel(b, a, od); return { pts: r.pts.reverse(), ...(r.door ? { door: r.door.reverse() } : {}) }; }
    const wa = near(a), wb = near(b), exit = (p: Pin, w: Way, lane: [number, number]): P3[] => { const edge = p.up ? w.d.y + w.d.h : w.d.y, s = p.up ? -1 : 1; return [[p.x, p.y, p.z], ...(p.skirt ? [[p.x, p.y, p.skirt[1]], [p.x, p.skirt[0], p.skirt[1]]] as P3[] : [[p.x, p.y + s * 5, p.z + 3]] as P3[]), [p.x, edge, clamp(p.z, BACK + 8, BACK + hd - 6)], [p.x, w.mid + lane[0], lane[1]]]; };
    const la = slot(wa, od);
    if (b.door) {
      // Vers la porte : la nappe quitte le coffret côté charnières, à gauche.
      const s = v[0], ls = slot(s, od), xs = s.mid + ls[0], y = clamp(b.y, s.d.y, s.d.y + s.d.h), z = c.d - 12; fill(wa, a.x, xs, od); fill(s, wa.mid, y, od);
      return { pts: [...exit(a, wa, la), [xs, wa.mid + la[0], la[1]], [xs, y, ls[1]], [Math.max(14, xs - 6), y, BACK + hd + 8], [22 + ls[0] * 0.2, y, c.d - 46]], door: [[22 + ls[0] * 0.2, y, z], [b.x, y, z], [b.x, b.y, z], [b.x, b.y, b.z]] };
    }
    if (wa === wb) { fill(wa, a.x, b.x, od); return { pts: [...exit(a, wa, la), ...exit(b, wa, la).reverse()] }; }
    const s = v.reduce((p, q) => (Math.abs(a.x - q.mid) + Math.abs(b.x - q.mid) < Math.abs(a.x - p.mid) + Math.abs(b.x - p.mid) ? q : p)), ls = slot(s, od), lb = slot(wb, od), xs = s.mid + ls[0]; fill(wa, a.x, xs, od); fill(s, wa.mid, wb.mid, od); fill(wb, b.x, xs, od);
    return { pts: [...exit(a, wa, la), [xs, wa.mid + la[0], la[1]], [xs, wb.mid + lb[0], ls[1]], ...exit(b, wb, lb).reverse()] };
  };
  const add = (o: LinkNet | undefined, kind: WireKind, a: Pin, b: Pin, mm2: number) => { const od = wireOd(mm2), t = travel(a, b, od), L = length(t.pts) + (t.door ? length(t.door) + (flat ? 0 : 120) : 0); out.push({ net: o, name: o?.name ?? '', kind, hex: o?.hex ?? '#1c9a45', mm2, od, a: a.tip, b: b.tip, len: Math.ceil((L + 60) / 10) * 10, ...t }); };
  const screws = new Map<string, number>(), tied = new Set<string>(), barOf = (tag: string) => c.items.find((i) => i.look === 'bar' && i.tag === tag);
  /** Vis suivante d'une barrette. */
  const screw = (i: Item): Pin => { const k = screws.get(i.id) ?? 0; screws.set(i.id, k + 1); return { i, x: Math.min(i.x + i.w - 6, i.x + 8.5 + k * 7), y: i.y + 2, z: i.z + i.d, up: true, tip: { tag: i.tag, n: String(k + 1), ids: [] }, door: false }; };
  for (const o of links.nets) {
    const l = pins(o), tb = terms.filter((i) => i.term?.net === o).map((i) => pin(i, -1, 0.5, { tag: i.tag, n: i.text, ids: i.ids })); if (l.length + tb.length < 1) continue;
    if (o.kind === 'pe') {
      const own = l.filter((p) => p.i.look !== 'term'), mm2 = (p: Pin) => (p.i.look === 'spd' ? 4 : 2.5);
      // Tableau modulaire : chaque masse et chaque borne de terre dessinée ont leur vis sur la barrette.
      if (barOf('PE')) { for (const p of l) if (!tied.has(p.i.id) || p.i.look !== 'term') { tied.add(p.i.id); add(o, 'pe', p, screw(barOf('PE')!), mm2(p)); } continue; }
      // Coffret : chaque masse rejoint la borne de terre la plus proche ; le rail relie ces bornes entre elles.
      const pe = terms.filter((i) => i.text === 'PE').map((i) => pin(i, -1, 0.5, { tag: i.tag, n: 'PE', ids: i.ids }));
      if (pe.length) for (const p of own) add(o, 'pe', p, pe.reduce((a, b) => (Math.abs(b.x - p.x) < Math.abs(a.x - p.x) ? b : a)), mm2(p)); else own.slice(1).forEach((p, k) => add(o, 'pe', own[k], p, 2.5)); continue;
    }
    const all = [...l, ...tb].sort((a, b) => Number(a.door) - Number(b.door) || (flat ? a.y - b.y : Math.round(a.i.y / 60) - Math.round(b.i.y / 60)) || a.x - b.x);
    // La vis qui tient déjà une broche de relais ne reçoit qu'un fil : elle est au bout de la file.
    const held = all.findIndex((p) => p.held); if (held > 0) all.unshift(...all.splice(held, 1));
    for (let k = 1; k < all.length; k++) add(o, o.kind, all[k - 1], all[k], o.mm2);
    // La barrette de neutre prolonge la file par un bout, de préférence sur un appareil.
    if (links.bars.get(c.key) === o && barOf('N') && all.length) add(o, o.kind, [all[0], all[all.length - 1]].find((p) => p.i.look !== 'term') ?? all[0], screw(barOf('N')!), o.mm2);
  }
  // Câbles extérieurs : du presse-étoupe aux bornes, ou directement à l'appareil de tête.
  const busy = new Set<string>();
  // Borne entre deux câbles : l'un arrive en haut, l'autre en bas.
  const sides = new Map<string, number>(); for (const g of c.glands) for (const { on } of g.cable.cores) if (on?.[c.key]) { const k = `${on[c.key].sym}|${on[c.key].pole}`; sides.set(k, (sides.get(k) ?? 0) + 1); }
  for (const g of c.glands) {
    const z = Math.min(c.d - 24, BACK + RAIL + 40), foot: P3 = [g.x, c.h, g.z];
    for (const core of g.cable.cores) {
      const on = core.on?.[c.key], t = terms.find((i) => (i.term?.cable === g.cable || i.term?.other === g.cable) && !busy.has(`${i.id}|${g.cable.id}`) && (core.kind === 'pe' ? i.term!.pe : i.term!.net === core.net && !i.term!.pe)) ?? (on ? itemAt(on) : undefined), mm2 = g.cable.mm2, od = wireOd(mm2), hex = core.net?.hex ?? '#1c9a45', base = { net: core.net, name: core.net?.name ?? '', kind: core.kind, hex, mm2, od, cable: g.cable, a: { tag: g.cable.id, n: core.kind === 'pe' ? 'PE' : core.net?.name ?? '', ids: [] } };
      if (t) { busy.add(`${t.id}|${g.cable.id}`); const x = t.x + t.w / 2, y = t.y + t.h, n = busy.size, row = c.items.filter((i) => (i.on === 'rail' || i.on === 'plate') && i.look !== 'bar' && i.y < y && i.y + i.h > t.y), mid = Math.min(c.h - 14, Math.max(y + 26, ...row.map((i) => i.y + i.h + 6)) + (n % 5) * 4), high = Math.max(8, Math.min(t.y - 12, ...row.map((i) => i.y - 6)) - (n % 5) * 3), lane = 9 + (n % 5) * 3, low = c.items.some((i) => (i.on === 'rail' || i.on === 'plate') && i.look !== 'bar' && i.y > y + 4) ? c.h - 10 - (n % 5) * 3 : mid, far = c.w - lane, top = t.term ? !!t.term.other && g.cable.to === c.key : !!on && on.side < 0 && sides.get(`${on.sym}|${on.pole}`)! > 1, pts: P3[] = top ? [foot, [g.x, low, z], [lane, low, z], [lane, high, z], [x, high, z], [x, t.y + 4, t.z + t.d * 0.6]] : low > mid ? [foot, [g.x, low, z], [far, low, z], [far, mid, z], [x, mid, z], [x, y - 4, t.z + t.d * 0.6]] : [foot, [g.x, Math.max(mid, y + 12), z], [x, mid, z], [x, y - 4, t.z + t.d * 0.6]]; out.push({ ...base, b: { tag: t.tag, n: t.text, ids: t.ids }, len: Math.ceil((length(pts) + 60) / 10) * 10, pts }); continue; }
      const own = core.net && core.kind !== 'pe' ? pins(core.net).filter((q) => q.i.look !== 'term') : [], bar = core.kind === 'pe' ? barOf('PE') : core.net && links.bars.get(c.key) === core.net ? barOf('N') : undefined;
      if (bar) { const k = screws.get(bar.id) ?? 0, x = Math.min(bar.x + bar.w - 6, bar.x + 8.5 + k * 7), low = bar.y > c.h / 2, y = bar.y + bar.h + 7 + (k % 3) * 3, r = c.w - 12 - (k % 4) * 4; screws.set(bar.id, k + 1); const pts: P3[] = [foot, ...(low ? ([[g.x, y, z]] as P3[]) : ([[g.x, c.h - 12, z], [r, c.h - 12, z], [r, y, z]] as P3[])), [x, y, z], [x, bar.y + bar.h / 2, bar.z + bar.d]]; out.push({ ...base, b: { tag: bar.tag, n: String(k + 1), ids: [] }, len: Math.ceil((length(pts) + 60) / 10) * 10, pts }); continue; }
      const held = (q: Pin) => out.filter((s) => s.net === core.net && [s.a, s.b].some((t) => t.tag === q.tip.tag && t.n === q.tip.n && t.ids[0] === q.tip.ids[0])).length, p = own.sort((a, b) => held(a) - held(b) || Number(b.up) - Number(a.up) || a.y - b.y || a.x - b.x)[0]; if (!p) continue;
      if (p.door) { out.push({ ...base, b: p.tip, len: 200, pts: [], door: [[g.x, g.y, c.d * 0.45], [g.x + (p.x - g.x) * 0.3 + (out.length % 5) * 3 - 6, g.up ? 14 : c.h - 14, c.d * 0.4], [p.x + (out.length % 4) * 4 - 6, p.y + 10, c.d * 0.45], [p.x, p.y, p.z]] }); continue; }
      const w = near(p), s = v[v.length - 1], ls = slot(s, od), la = slot(w, od), xs = s.mid + ls[0], bottom = s.d.y + s.d.h; fill(s, w.mid, bottom, od); fill(w, p.x, xs, od);
      const pts: P3[] = desk ? [foot, [p.x, p.y, p.z]] : [foot, [g.x, Math.max(bottom + 6, c.h - 26), z], [xs, Math.max(bottom, c.h - 34), ls[1]], [xs, w.mid + la[0], ls[1]], [p.x, w.mid + la[0], la[1]], [p.x, p.up ? w.d.y + w.d.h : w.d.y, clamp(p.z, BACK + 8, BACK + hd - 6)], [p.x, p.y, p.z]]; out.push({ ...base, b: p.tip, len: Math.ceil((length(pts) + 60) / 10) * 10, pts });
    }
  }
  for (const w of [...h, ...v]) if (w.real) w.d.fill = Math.max(0, ...Array.from(w.load, (x) => x ?? 0)) / Math.max(1, (w.v ? w.d.w : w.d.h) * w.d.d);
  return out;
}
