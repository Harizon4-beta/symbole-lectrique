import type { BoxKind, Project } from '../src/model/types';
import { termPositions, uid } from '../src/model/geom';
import { getDef } from '../src/symbols/registry';
import { Builder } from '../src/templates/builder';
import type { Cabinet, Item, Plan } from '../src/plan/layout';
import { termLines } from '../src/plan/lists';
import { dice } from './random';

// Schémas tirés au hasard, toujours les mêmes pour un numéro donné, et tout ce qui doit être vrai de leur implantation.

interface Box { label: string; kind: BoxKind }
/** Folios remplis de gauche à droite ; les liaisons se font par des repères de potentiel posés sur les bornes. */
function sheet(b: Builder) {
  let k = 0, n = 0; b.folio('Un');
  const put = (def: string, tag: string, box?: Box, o = {}) => { if (k === 60) { b.folio('Suite'); k = 0; } const x = 120 + (k % 10) * 170, y = 120 + Math.floor(k / 10) * 200; k++; const id = b.s(def, x, y, tag, o); if (box) b.f.frames.push({ id: uid(), x: x - 70, y: y - 40, w: 150, h: 180, label: box.label, box: box.kind }); return { id, f: b.f }; };
  const tie = (s: { id: string; f: typeof b.f }, t: number, name: string) => { const y = s.f.syms.find((q) => q.id === s.id)!, q = termPositions(getDef(b.p, y.def), y)[t]; s.f.syms.push({ id: uid(), def: 'link', x: q.x, y: q.y, rot: 0, tag: name }); };
  return { put, tie, net: () => `n${++n}` };
}

/** Longueur d'un segment à l'intérieur d'un pavé. */
export const inside = (a: readonly number[], b: readonly number[], lo: readonly number[], hi: readonly number[]): number => {
  let t0 = 0, t1 = 1;
  for (let k = 0; k < 3; k++) { const d = b[k] - a[k]; if (Math.abs(d) < 1e-9) { if (a[k] <= lo[k] || a[k] >= hi[k]) return 0; continue; } const u = (lo[k] - a[k]) / d, v = (hi[k] - a[k]) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); }
  return t1 > t0 ? (t1 - t0) * Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) : 0;
};

/** Machine : départs moteurs, commande, capteurs, bornes dessinées ou non, coffrets auxiliaires. */
export function machine(seed: number): Project {
  const { r, p: chance, of: pick } = dice(seed), b = new Builder(`Machine ${seed}`, 'A3'), { put, tie, net } = sheet(b);
  const num = new Map<string, number>(), term = (tag: string, a: string, z: string, box?: Box, def = chance(0.1) ? 'x-sec' : 'x-1') => { const i = (num.get(tag) ?? 0) + 1; if (def !== 'x-pe') num.set(tag, i); const l = String(i), s = put(def, tag, box, def === 'x-pe' ? {} : { terms: { 0: l, 1: l } }), k = chance(0.5) ? 0 : 1; tie(s, k, a); tie(s, 1 - k, z); };
  const boxes: Box[] = ([['+PU1', 'pupitre'], ['+BB1', 'boutons'], ['+JB1', 'jonction'], ['+C1', 'coffret'], ['+PN1', 'pneu'], ['+HY1', 'hydrau']] as [string, BoxKind][]).filter(() => chance(0.5)).map(([label, kind]) => ({ label, kind })), jb = boxes.find((x) => x.kind === 'jonction'), wet = boxes.filter((x) => /pneu|hydrau/.test(x.kind)), desks = boxes.filter((x) => x !== jb && !wet.includes(x)), strip = (x?: Box) => (x ? `X${{ pupitre: 10, boutons: 20, jonction: 5, coffret: 30, pneu: 40, hydrau: 50, armoire: 60 }[x.kind]}` : 'X2');
  // Puissance.
  const power = chance(0.7), motors: number[] = [];
  if (power) {
    put('src-3ppe', ''); let l = ['L1', 'L2', 'L3']; if (chance(0.3)) { const s = put('x-3', 'X0'), m = l.map(net); l.forEach((a, i) => { tie(s, i, a); tie(s, 3 + i, m[i]); }); l = m; }
    const side = chance(0.15) ? desks.find((x) => x.kind === 'coffret') : undefined, q = put(pick(['q-gv', 'q-mt3', 'q-s3']), 'Q1', side), o = l.map(net); l.forEach((a, i) => { tie(q, i, a); tie(q, 3 + i, o[i]); });
    for (let i = 1; i <= 1 + Math.floor(r() * 3); i++) {
      motors.push(i); const c = put('km-3p', `KM${i}`, side && chance(0.5) ? side : undefined); let u = o.map(net), pe = 'PE'; o.forEach((a, j) => { tie(c, j, a); tie(c, 3 + j, u[j]); });
      const via = (tag: string, box?: Box) => { const m = u.map(net); if (chance(0.5)) { const s = put('x-3', `${tag}${i}`, box); u.forEach((a, j) => { tie(s, j, a); tie(s, 3 + j, m[j]); }); } else u.forEach((a, j) => term(`${tag}${i}`, a, m[j], box)); u = m; if (chance(0.7)) { const z = net(); term(`${tag}${i}`, pe, z, box, 'x-pe'); pe = z; } };
      if (chance(0.5)) via('X1'); if (jb && chance(0.5)) via('X6', jb);
      if (chance(0.2)) { const m = u.map(net), z = net(); [...u, pe].forEach((a, j) => { const l1 = j < 3 ? String(j + 1) : 'PE', s = put('x-plug', `X9${i}`, undefined, { terms: { 0: l1, 1: l1 } }); tie(s, 0, a); tie(s, 1, j < 3 ? m[j] : z); }); u = m; pe = z; }
      if (chance(0.15)) { const s = put('q-is3', `QS${i}`, undefined, { place: 'out' }), m = u.map(net); u.forEach((a, j) => { tie(s, j, a); tie(s, 3 + j, m[j]); }); u = m; }
      const mo = put('m-3', `M${i}`, jb && chance(0.3) ? jb : undefined, { value: pick(['0,37 kW', '1,5 kW', '4 kW']) }); u.forEach((a, j) => tie(mo, j, a)); tie(mo, 3, pe);
    }
  }
  // Verrouillages mécaniques entre contacteurs dessinés sur la même ligne.
  for (const f of b.p.folios) { const l = f.syms.filter((s) => s.def === 'km-3p').sort((a, z) => a.y - z.y || a.x - z.x); l.slice(1).forEach((z, i) => { const a = l[i]; if (a.y === z.y && chance(0.6)) f.syms.push({ id: uid(), def: `km-vm@${z.x - a.x - 80}`, x: a.x + 80, y: a.y, rot: 0, tag: '' }); }); }
  // Commande : des contacts en série jusqu'à une bobine, un voyant ou une électrovanne.
  if (chance(0.5)) { const g = put('g-24', 'G1'); [power ? 'L1' : net(), power ? 'L2' : net(), 'PE', '+24V', '0V'].forEach((a, i) => tie(g, i, a)); }
  put('pot-24', '+24V'); put('pot-0', '0V'); let plus = '+24V'; if (chance(0.4)) { const f = put('f-1', 'F5'); tie(f, 0, plus); plus = net(); tie(f, 1, plus); }
  const lines = motors.length + 1 + Math.floor(r() * 3); let s = 0, ka = 0, yv = 0, h = 0;
  for (let i = 0; i < lines; i++) {
    interface El { def: string; tag: string; box?: Box; field?: boolean }
    const chain: El[] = Array.from({ length: 1 + Math.floor(r() * 4) }, (): El => (chance(0.3) ? { def: pick(['b-fc-no', 'b-fc-nc']), tag: `S${++s}`, field: true, box: jb && chance(0.3) ? jb : undefined } : chance(0.2) && ka ? { def: pick(['k-no', 'k-nc']), tag: `KA${1 + Math.floor(r() * ka)}` } : { def: pick(['bp-no', 'bp-nc']), tag: `S${++s}`, box: desks.length && chance(0.7) ? pick(desks) : undefined }));
    chain.push(i < motors.length ? { def: 'km-coil', tag: `KM${motors[i]}` } : chance(0.5) ? { def: 'ka-coil', tag: `KA${++ka}` } : chance(0.5) ? { def: 'h-green', tag: `H${++h}`, box: desks.length ? pick(desks) : undefined } : wet.length && chance(0.7) ? { def: 'y-dist', tag: `YV${++yv}`, box: pick(wet) } : { def: 'y-dist', tag: `YV${++yv}`, field: true });
    let a = plus;
    const lead = (x?: El, y?: El) => { const A = x?.field ? undefined : x?.box, B = y?.field ? undefined : y?.box, hop = (box?: Box) => { const z = net(); term(strip(box), a, z, box); a = z; }; if (x?.field || y?.field) { if (jb && chance(0.4)) hop(jb); else if (chance(0.4)) hop(); if (jb && chance(0.15)) hop(jb); } else if (A?.label !== B?.label) { if (chance(0.5)) hop(A); if (chance(0.5)) hop(B); } else if (chance(0.15)) hop(A); };
    chain.forEach((e, j) => { lead(chain[j - 1], e); const q = put(e.def, e.tag, e.box), end = j === chain.length - 1; tie(q, 0, a); a = end ? '0V' : net(); if (end && chance(0.3)) { a = net(); tie(q, 1, a); lead(e); term('X3', a, '0V'); } else tie(q, 1, a); });
  }
  if (chance(0.15)) term('X8', '+24V', net()); if (chance(0.15)) { const z = net(); term('X8', z, z); }
  if (chance(0.2)) { const c = put('h-col', 'H9', chance(0.5) && desks.length ? pick(desks) : undefined); tie(c, 0, '+24V'); tie(c, 3, '0V'); }
  if (chance(0.2)) { const a = put('au-nc', 'S99', desks.length ? pick(desks) : undefined), z = net(), c = put('ka-coil', 'KA99'); tie(a, 0, '+24V'); tie(a, 1, z); tie(c, 0, z); tie(c, 1, '0V'); }
  return b.p;
}
/** Bâtiment : disjoncteurs, parafoudre, points lumineux, prises, chauffe-eau, avec ou sans bornes dessinées ni tableau divisionnaire. */
export function logement(seed: number): Project {
  const { r, p: chance } = dice(seed + 1e6), b = new Builder(`Logement ${seed}`, 'A3'), { put: raw, tie, net } = sheet(b); let x1 = 0, sub: Box | undefined;
  const put = (def: string, tag: string, o = {}) => raw(def, tag, /^(q-|x-|t-jn)/.test(def) ? sub : undefined, o);
  const hop = (a: string, p = 0.35) => { if (!chance(p)) return a; const z = net(), l = String(++x1), s = put('x-1', 'X1', { terms: { 0: l, 1: l } }); tie(s, 0, a); tie(s, 1, z); return z; }, earth = () => { if (!chance(0.4)) return 'PE'; const z = net(), s = put('x-pe', 'X1'); tie(s, 0, 'PE'); tie(s, 1, z); return z; };
  const poles = (s: ReturnType<typeof put>, l: string[]) => l.forEach((a, i) => tie(s, i, a));
  put('src-1pnpe', ''); const P = net(), O = net(); poles(put('q-id2', 'Q0', { value: '40 A 30 mA' }), ['L', 'N', P, O]); if (chance(0.4)) poles(put('f-pa', 'F9'), [P, 'PE']);
  const split = chance(0.3) ? 2 + Math.floor(r() * 3) : 99; let A = P, Z = O;
  for (let i = 1; i <= 1 + Math.floor(r() * 6); i++) {
    if (i === split) { const a = net(), z = net(); poles(put('q-mt1n', 'Q50', { value: '32 A' }), [P, O, a, z]); A = a; Z = z; sub = { label: '+TD1', kind: 'coffret' }; if (chance(0.5)) { A = net(); Z = net(); poles(put('q-id2', 'Q51', { value: '40 A 30 mA' }), [a, z, A, Z]); } }
    const uni = chance(0.3); let p = net(), o = uni ? Z : net(); poles(put(uni ? 'q-mt1' : 'q-mt1n', `Q${i}`, { value: '16 A' }), uni ? [A, p] : [A, Z, p, o]); p = hop(p); o = hop(o);
    const what = r(), z = net(), w = net();
    if (what < 0.35) poles(put('t-pc', `XS${i}`), [p, o, earth()]);
    else if (what < 0.7) { poles(put('t-sa', `S${i}`), [p, z]); poles(put(chance(0.5) ? 't-lum' : 't-fluo', `E${i}`), [hop(z, 0.2), o]); }
    else { poles(put('t-jn', `KM${i}`), [p, o, z, w, p, o]); poles(put('t-ce', `E${i}`, { value: '2 kW' }), [hop(z), hop(w), earth()]); }
  }
  return b.p;
}

/** Circuits d'air et d'huile : traitement d'air, distributeurs, réglages et actionneurs, avec ou sans coffret dessiné. */
export function fluides(seed: number): Project {
  const { r, p: chance, of: pick } = dice(seed + 2e6), b = new Builder(`Fluides ${seed}`, 'A3'), { put: raw, tie, net } = sheet(b), kinds: BoxKind[] = ['pneu', 'pneu', 'pneu', 'coffret'];
  const pn: Box | undefined = chance(0.5) ? { label: '+PN1', kind: pick(kinds) } : undefined, hy: Box | undefined = chance(0.5) ? { label: '+HY1', kind: 'hydrau' } : undefined, num = new Map<string, number>(), name = (l: string) => { const n = (num.get(l) ?? 0) + 1; num.set(l, n); return `${l}${n}`; };
  const put = (def: string, l: string, box?: Box, o = {}) => raw(def, name(l), box && chance(0.85) ? box : undefined, o), poles = (s: ReturnType<typeof put>, l: string[]) => l.forEach((a, i) => a && tie(s, i, a));
  /** Électrovanne et sa commande : un bouton, un contact de relais ou une borne avant la bobine. */
  const coil = (box?: Box) => { const y = raw('y-dist', name('YV'), chance(0.3) ? box : undefined), a = net(); poles(y, [a, '0V']); poles(raw(pick(['bp-no', 'b-mag-no', 'b-fc-no']), name('S')), ['+24V', a]); return `YV${num.get('YV')}`; };
  raw('pot-24', '+24V'); raw('pot-0', '0V');
  const line = (oil: boolean, P: string, T: string, box?: Box) => {
    const what = oil ? pick(['hy-43e-ev', 'hy-42-ev', 'hy-43g-ev']) : pick(['pn-52-ev', 'pn-52-ev', 'pn-52-2ev', 'pn-53f-ev', 'pn-42-ev', 'pn-32-ev', 'pn-52-lev']), one = /-32-/.test(what), five = /-5\d/.test(what), marks = /ev$/.test(what) ? Array.from({ length: /2ev|43|53/.test(what) ? 2 : 1 }, () => coil(box)) : [];
    const v = put(what, 'V', box, marks.length ? { params: { marks } } : {}), A = net(), B = one ? '' : net(), vent = () => { const e = net(); if (chance(0.6)) poles(put('pn-sil', 'Z', box), [e]); return e; };
    poles(v, oil ? [A, B, P, T] : one ? [A, P, vent()] : five ? [A, B, vent(), P, vent()] : [A, B, P, vent()]);
    const [a, z] = [A, B].map((x) => { if (!x) return x; let o = x; if (chance(0.5)) { const q = net(); poles(put(pick(['fl-rdu', 'fl-rdu', 'fl-thr', 'fl-check']), oil ? 'V' : 'Z', chance(0.3) ? box : undefined), [o, q]); o = q; } if (chance(0.15)) poles(put(pick(['fl-gauge', 'fl-ps']), 'G', box), [o]); return o; });
    if (one) { if (chance(0.3)) { const u = net(); poles(put('pn-ejec', 'Z', box), [a, '', u]); poles(put('pn-cup', 'A'), [u]); } else poles(put(pick(['fl-cyl1', 'pn-bell']), 'A'), [a]); } else poles(put(oil ? pick(['fl-cyl2', 'hy-mot2', 'fl-cyl2s']) : pick(['fl-cyl2', 'fl-cyl2s', 'pn-rodless', 'pn-grip', 'pn-rot', 'pn-mot2']), 'A'), [a, z]);
  };
  if (chance(0.85)) {
    let P = net(); tie(raw('pn-src', 'AIR'), 0, P); const serie = (def: string, i: number, o: number) => { const s = put(def, 'Z', pn), q = net(); tie(s, i, P); tie(s, o, q); P = q; };
    if (chance(0.3)) serie('pn-lock', 1, 0); if (chance(0.9)) serie(pick(['pn-frls', 'pn-frls', 'pn-frl', 'pn-regg', 'pn-filter']), 0, 1); if (chance(0.3)) serie('pn-soft', 1, 0); if (chance(0.3)) poles(put('fl-ps', 'B', pn), [P]);
    for (let i = 1 + Math.floor(r() * 8); i > 0; i--) line(false, P, '', pn);
  }
  if (chance(0.4)) { const P = net(), T = net(); poles(raw('hy-unit', 'P90', hy), [P, T]); if (chance(0.5)) poles(put('hy-relief', 'V', hy), [P, T]); for (let i = 1 + Math.floor(r() * 3); i > 0; i--) line(true, P, T, hy); }
  return b.p;
}

/** Tout ce qui doit être vrai d'une implantation, quel que soit le schéma : liste des défauts. */
export function faults(o: Plan): string[] {
  const bad: string[] = [], cab = new Map(o.cabs.map((c) => [c.key, c])), all = o.field ? [...o.cabs, o.field] : o.cabs, terms = (c: Cabinet) => c.items.filter((i) => i.look === 'term'), over = (a: Item, b: Item, e = 0.5) => a.x + a.w > b.x + e && b.x + b.w > a.x + e && a.y + a.h > b.y + e && b.y + b.h > a.y + e, lines = termLines(o);
  // Chaque appareil est placé une fois et une seule ; une centrale porte ses bornes dans sa boîte de raccordement, et le moteur de sa pompe.
  for (const f of o.fits) {
    if (f.product.look === 'motor' && o.cabs.some((c) => !c.enc)) continue;
    const strip = f.product.look === 'term', want = strip ? f.g.all.reduce((n, d) => n + (d.def.id === 'x-3' ? 3 : 1), 0) : 1, n = all.reduce((m, c) => m + c.items.filter((i) => i.f === f && !i.id.endsWith('|poignée')).length, 0);
    if (n !== want && !(strip && all.some((c) => !c.enc && c.key !== '~' && f.g.all.every((d) => c.items.some((i) => i.ids.includes(d.s.id)))))) bad.push(`${f.g.m.s.tag} (${f.def}) placé ${n} fois au lieu de ${want}`);
  }
  // Deux contacteurs verrouillés mécaniquement se touchent, ou presque, sur le même rail.
  for (const a of o.fits) for (const l of a.locks ?? []) { const [p, q] = [a, o.fits.find((f) => f.g.key === l.key)!].map((f) => o.cabs.flatMap((c) => c.items.filter((i) => i.f === f).map((i) => ({ c, i })))[0]); if (p && q && p.c === q.c && (Math.abs(p.i.y + p.i.h / 2 - q.i.y - q.i.h / 2) > 0.5 || Math.abs(Math.max(p.i.x, q.i.x) - Math.min(p.i.x + p.i.w, q.i.x + q.i.w) - l.gap) > 0.5)) bad.push(`${p.c.key} : ${p.i.tag} et ${q.i.tag} verrouillés mais séparés`); }
  for (const c of all) for (const i of c.items) if (![i.x, i.y, i.z, i.w, i.h, i.d].every(Number.isFinite)) bad.push(`${i.tag} : cote illisible`);
  // Sur la machine ou sur une centrale, deux appareils ne se touchent que si l'un porte l'autre.
  for (const c of all) if (!c.enc) { const l = c.items.filter((i) => i.look !== 'hpu'); l.forEach((a, k) => l.slice(k + 1).forEach((b) => { if (a.host !== b.id && b.host !== a.id && over(a, b, 1) && a.z + a.d > b.z + 1 && b.z + b.d > a.z + 1) bad.push(`${c.key} : ${a.tag} et ${b.tag} se touchent`); })); }
  // Bout d'un conducteur : la pièce du bornier qu'il touche, sinon l'appareil et sa borne.
  const touched = (c: Cabinet, q: readonly number[] | undefined, tag: string, n: string) => (q ? terms(c).find((i) => i.tag === tag && i.text === n && Math.abs(q[0] - i.x - i.w / 2) < i.w * 0.6 && q[1] > i.y - 12 && q[1] < i.y + i.h + 12) : undefined);
  const key = (c: Cabinet, t: { tag: string; n: string; ids: string[] }, q?: readonly number[]) => { const i = touched(c, q, t.tag, t.n); return i ? `${c.key}/${i.id}` : t.ids.length ? `${t.ids[0]}/${t.n}` : `${c.key}/${t.tag}`; };
  for (const net of o.links.nets) {
    // Chaque potentiel est d'un seul tenant, des borniers aux appareils de la machine.
    const up = new Map<string, string>(), find = (k: string): string => { const p = up.get(k); if (p === undefined) { up.set(k, k); return k; } return p === k ? k : find(p); }, join = (a: string, b: string) => { const x = find(a), y = find(b); if (x !== y) up.set(x, y); };
    const want = net.ends.map((e) => { const c = cab.get(e.place), i = c?.items.find((q) => q.ids.includes(e.sym) && (e.pole === undefined || e.f.def === 'x-plug' || q.pole === e.pole)); return !c ? `~${e.f.g.key}` : !c.enc ? c.key : !i ? `?${e.f.g.m.s.tag}` : i.look === 'term' ? `${c.key}/${i.id}` : `${i.ids[0]}/${e.n}`; });
    for (const c of o.cabs) for (const s of c.strands) if (!s.cable && s.net === net) join(key(c, s.a, s.pts[0]), key(c, s.b, s.pts[s.pts.length - 1]));
    // Relais thermique accroché sous son contacteur : ses broches font la liaison.
    for (const c of o.cabs) for (const t of c.items.filter((i) => i.look === 'overload')) { const k = c.items.find((i) => i.look === 'contactor' && Math.abs(i.x - t.x) < 12 && Math.abs(i.y + i.h - t.y) < 45), end = (i?: Item) => net.ends.filter((e) => e.place === c.key && i?.ids.includes(e.sym) && /^\d\/[LT]\d$/.test(e.n)).map((e) => `${i!.ids[0]}/${e.n}`); for (const a of end(k)) for (const b of end(t)) join(a, b); if (k && c.strands.some((s) => [s.a, s.b].some((x) => x.ids.includes(t.ids[0]) && /L\d$/.test(x.n)))) bad.push(`${c.key} ${t.tag} : fil sur une broche déjà dans ${k.tag}`); }
    for (const k of o.links.cables) {
      const core = k.cores.find((q) => q.net === net), ends: string[] = []; if (!core) continue;
      for (const side of [k.from, k.to]) { const c = cab.get(side); if (!c?.enc) { ends.push(side); continue; } const l = c.strands.filter((s) => s.cable === k && s.net === net && (s.kind === 'pe') === (core.kind === 'pe')); if (l.length === 1) ends.push(key(c, l[0].b, l[0].pts[l[0].pts.length - 1])); else if (l.length || core.kind !== 'pe' || c.enc.kind !== 'buttons') bad.push(`${k.id} : ${net.name} aboutit ${l.length} fois dans ${side}`); }
      if (ends.length === 2) join(ends[0], ends[1]);
    }
    if (net.kind !== 'pe' && new Set(want.map(find)).size > 1 && !(net.feed && !o.links.cables.some((k) => k.feed))) bad.push(`${net.name} (${net.kind}) coupé : ${[...new Set(want)].join(' ')}`);
  }
  // Un presse-étoupe par câble, sous le coffret, sans toucher ses voisins ; deux entrées au plus dans une boîte à boutons.
  for (const c of o.cabs) {
    const l = c.glands, box = c.enc ?? c.items.find((i) => i.id.endsWith('|bornes')); if (!box) continue; const n = o.links.cables.filter((k) => k.from === c.key || k.to === c.key).length, x0 = c.enc ? 0 : c.items.find((i) => i.id.endsWith('|bornes'))!.x; if (l.length !== n) bad.push(`${c.key} : ${l.length} presse-étoupe pour ${n} câbles`);
    l.forEach((a, k) => { if (a.x - a.nut / 2 < x0 || a.x + a.nut / 2 > x0 + box.w || a.z < a.nut / 2 || (c.enc && a.z + a.nut / 2 > c.d)) bad.push(`${c.key} ${a.cable.id} : presse-étoupe hors de la face`); for (const b of l.slice(k + 1)) if (!!a.up === !!b.up && Math.hypot(a.x - b.x, a.z - b.z) < (a.nut + b.nut) / 2) bad.push(`${c.key} : presse-étoupe ${a.cable.id} et ${b.cable.id} se touchent`); });
    if (c.enc?.kind === 'buttons' && (l.length > 2 || l.some((g) => g.nut > 27))) bad.push(`${c.key} : ${l.length} câbles dans une boîte à boutons`);
  }
  // La terre d'un appareil voyage avec ses autres conducteurs.
  for (const k of o.links.cables) if (k.to[0] === '~' && k.cores.every((q) => q.kind === 'pe') && o.links.cables.some((q) => q !== k && q.to === k.to && q.cores.some((x) => x.kind === 'ph'))) bad.push(`${k.id} ${k.tag} : terre seule dans son câble`);
  for (const c of o.cabs) {
    if (!c.enc) continue; const at = c.key, box = c.enc.kind === 'buttons', T = terms(c), rail = c.items.filter((i) => i.on === 'rail').sort((a, b) => a.x - b.x), door = c.items.filter((i) => i.on === 'door' && !i.id.endsWith('|poignée'));
    // Rien ne se recouvre, rien ne sort du coffret.
    rail.forEach((a, k) => { for (let j = k + 1; j < rail.length && rail[j].x < a.x + a.w - 0.5; j++) if (a.look !== 'overload' && rail[j].look !== 'overload' && over({ ...a, h: a.h - 25 }, { ...rail[j], h: rail[j].h - 25 })) bad.push(`${at} : ${a.tag}:${a.text} et ${rail[j].tag}:${rail[j].text} se recouvrent`); });
    door.forEach((a, k) => door.slice(k + 1).forEach((b) => { if (over(a, b)) bad.push(`${at} : ${a.tag} et ${b.tag} se touchent sur la porte`); }));
    for (const i of [...rail, ...door, ...c.items.filter((q) => q.on === 'plate')]) if (i.x < -0.5 || i.y < -0.5 || i.x + i.w > c.w + 0.5 || i.y + i.h > c.h + 0.5) bad.push(`${at} : ${i.tag}:${i.text} sort du coffret`);
    for (const s of c.strands) if (!(s.len > 0 && s.len < 12000) || [...s.pts, ...(s.door ?? [])].some((q) => !q.every(Number.isFinite) || q.some((v) => v < -1) || q[0] > c.w + 1 || q[1] > c.h + 1 || q[2] > c.d + 60)) bad.push(`${at} : fil ${s.a.tag}:${s.a.n} → ${s.b.tag}:${s.b.n} hors du coffret`);
    // Un fil contourne les appareils ; il ne touche que ceux qu'il relie.
    const solid = c.items.filter((i) => i.on === 'rail' || i.on === 'plate'), end = (i: Item, t: { tag: string; n: string }) => i.tag === t.tag && (i.look !== 'term' || !i.text || i.text === t.n);
    for (const s of c.strands) for (const i of solid) if (!end(i, s.a) && !end(i, s.b) && s.pts.some((q, k) => k > 0 && inside(s.pts[k - 1], q, [i.x + 3, i.y + 3, i.z + 3], [i.x + i.w - 3, i.y + i.h - 3, i.z + i.d - 3]) > 4)) bad.push(`${at} : fil ${s.a.tag}:${s.a.n} → ${s.b.tag}:${s.b.n} à travers ${i.tag}:${i.text}`);
    // Une borne reçoit un conducteur extérieur, deux dans une boîte de jonction ; une terre seulement sur du vert/jaune.
    for (const i of T) { const hit = (t: { tag: string; n: string }, q?: readonly number[]) => touched(c, q, t.tag, t.n) === i, l = c.strands.filter((s) => (hit(s.a, s.pts[0]) || hit(s.b, s.pts[s.pts.length - 1])) && s.a.tag !== s.b.tag), ext = l.filter((s) => s.cable).length; if (ext > (l.length > ext ? 1 : 2) || (i.text === 'PE' && ext > 1)) bad.push(`${at} ${i.tag}:${i.text} reçoit ${ext} câbles et ${l.length - ext} fils`); }
    for (const k of o.links.cables) if (k.from === at || k.to === at) { const n = c.strands.filter((s) => s.cable === k).length, w = k.cores.filter((q) => !box || q.kind !== 'pe').length; if (n !== w) bad.push(`${at} ${k.id} : ${n} conducteurs raccordés sur ${w}`); }
    // Deux conducteurs au plus sous la vis d'un appareil, broche de relais comprise, et un seul neutre sur une barrette.
    const held = new Map<string, number>(), neutral = new Set<unknown>();
    for (const t of c.items) if (t.look === 'overload') { const k = c.items.find((i) => i.look === 'contactor' && Math.abs(i.x - t.x) < 12 && Math.abs(i.y + i.h - t.y) < 45); if (k) for (const net of o.links.nets) if (net.ends.some((e) => t.ids.includes(e.sym) && /\/L\d$/.test(e.n))) for (const e of net.ends) if (k.ids.includes(e.sym) && /\/T\d$/.test(e.n)) held.set(`${k.tag}:${e.n}|${net.root}`, 1); }
    for (const s of c.strands) for (const t of [s.a, s.b]) { if (t.ids.length && !T.some((i) => i.ids.some((x) => t.ids.includes(x)))) { const k = `${t.tag}:${t.n}|${s.net?.root}`; held.set(k, (held.get(k) ?? 0) + 1); } if (t.tag === 'N' && !t.ids.length) neutral.add(s.net); }
    for (const [k, v] of held) if (v > 2) bad.push(`${at} ${k.split('|')[0]} : ${v} conducteurs sur la même vis`); if (neutral.size > 1) bad.push(`${at} : ${neutral.size} neutres mêlés sur la barrette`);
    // Les terres : chaque masse est reliée, chaque vert/jaune arrive sur une borne ou une barrette de terre.
    if (!box && c.items.some((q) => q.text === 'PE' || (q.look === 'bar' && q.tag === 'PE'))) for (const net of o.links.nets) if (net.kind === 'pe') for (const e of net.ends) { const i = e.place === at && e.f.product.look !== 'term' ? c.items.find((q) => q.ids.includes(e.sym)) : undefined; if (i && !c.strands.some((s) => s.kind === 'pe' && !s.cable && [s.a, s.b].some((x) => x.ids.some((id) => i.ids.includes(id))))) bad.push(`${at} ${i.tag} : masse non reliée`); }
    for (const s of c.strands) if (s.cable && s.kind === 'pe' && s.b.n !== 'PE' && s.b.tag !== 'PE') bad.push(`${at} ${s.cable.id} : terre sur ${s.b.tag}:${s.b.n}`);
    // Le carnet des bornes dit la même chose que les fils posés, sans repère en double.
    const mine = lines.filter((l) => l.c === c), names = new Set<string>(); if (mine.length !== T.length) bad.push(`${at} : ${mine.length} lignes pour ${T.length} bornes`);
    for (const s of c.strands) if (s.cable && T.some((i) => i.tag === s.b.tag && i.text === s.b.n) && !mine.some((l) => l.strip === s.b.tag && l.n === s.b.n && (l.cable === s.cable!.id || l.inside.some((x) => x.startsWith(`${s.cable!.id} `))))) bad.push(`${at} ${s.cable.id} absent de la ligne ${s.b.tag}:${s.b.n}`);
    for (const i of T) { const k = `${i.tag}:${i.text}`; if (i.text !== 'PE' && names.has(k)) bad.push(`${at} ${k} en double`); names.add(k); }
  }
  // Chaque appareil de la machine a toutes ses bornes au bout d'un câble.
  if (o.links.cables.length) for (const net of o.links.nets) if (net.ends.length > 1 && !net.pipe && net.kind !== 'pe') for (const e of net.ends) { const at = `~${e.f.g.key}`; if (!cab.has(e.place) && !/^x-/.test(e.f.def) && !o.links.cables.some((k) => (k.from === at || k.to === at) && k.cores.some((x) => x.net === net))) bad.push(`${e.f.g.m.s.tag} : ${net.name} sans conducteur`); }
  return bad;
}
