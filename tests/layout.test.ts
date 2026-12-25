import { describe, expect, it } from 'vitest';
import { getDef } from '../src/symbols/registry';
import type { Project } from '../src/model/types';
import { buildNetlist, nameNets } from '../src/model/netlist';
import { Builder, emptyProject } from '../src/templates/builder';
import { ALL, BIG, frame, tpl } from './plans';
import { faults, logement } from './hasard';
import { FAMILIES } from '../src/plan/catalog';
import { encById, enclosures } from '../src/plan/enclosures';
import { planOf, type Cabinet, type Item, type Plan } from '../src/plan/layout';
import { partList } from '../src/plan/parts';
import { cableRows, coreName, termRows } from '../src/plan/lists';
import { route } from '../src/plan/route';
import { checks, recolor, wellColored } from '../src/plan/rules';
import { shapeOf } from '../src/plan/shapes';

const at = (o: Plan, key: string) => o.cabs.find((c) => c.key === key)!;
const inner = (c: Cabinet) => c.items.filter((i) => i.on === 'rail' || i.on === 'plate'), front = (c: Cabinet) => c.items.filter((i) => i.on === 'door' && !i.id.endsWith('|poignée'));
const cross = (a: Item, b: Item, e = 0.6) => a.x + a.w > b.x + e && b.x + b.w > a.x + e && a.y + a.h > b.y + e && b.y + b.h > a.y + e;
const cut = (i: { x: number; y: number; w: number; h: number }, d: { x: number; y: number; w: number; h: number }, e = 0.6) => i.x + i.w > d.x + e && d.x + d.w > i.x + e && i.y + i.h > d.y + e && d.y + d.h > i.y + e;

describe.each(ALL)('implantation : %s', (_, make) => {
  const p = make(), o = planOf(p), cabs = [...o.cabs, ...(o.field ? [o.field] : [])];
  it('place chaque appareil une seule fois', () => {
    const seen = new Map<string, number>(); for (const c of cabs) for (const i of c.items) if (i.f && !i.id.includes('|')) for (const id of i.ids) seen.set(id, (seen.get(id) ?? 0) + 1);
    const ids = o.fits.flatMap((f) => f.g.all.map((d) => d.s.id)); expect(ids.filter((id) => (seen.get(id) ?? 0) > 1)).toEqual([]);
    // Seuls le moteur de la centrale et les bornes regroupées ne sont pas dessinés à part.
    const lost = o.fits.filter((f) => !f.g.all.some((d) => seen.has(d.s.id)) && !/^(term|motor)$/.test(f.product.look)); expect(lost.map((f) => f.g.m.s.tag)).toEqual([]);
  });
  it('ne chevauche ni les appareils ni les goulottes, et reste sur la platine', () => {
    for (const c of o.cabs) {
      const e = c.enc, l = inner(c); if (!e) continue;
      for (let i = 0; i < l.length; i++) for (let k = i + 1; k < l.length; k++) if (cross(l[i], l[k])) expect([l[i].look, l[k].look].sort().join(), `${c.key} ${l[i].tag} ${l[k].tag}`).toMatch(/overload|plc|part,pcb/);
      for (const i of l) for (const d of c.ducts) expect(cut(i, d), `${c.key} ${i.tag} goulotte`).toBe(false);
      if (e.kind !== 'mod' && !c.over) for (const i of l) expect(i.x >= (e.w - e.pw) / 2 - 1 && i.x + i.w <= (e.w + e.pw) / 2 + 1 && i.y >= 0 && i.y + i.h <= e.h && i.z + i.d <= e.d, `${c.key} ${i.tag} dans ${e.name}`).toBe(true);
      const f = front(c); for (let i = 0; i < f.length; i++) for (let k = i + 1; k < f.length; k++) expect(cross(f[i], f[k]), `${c.key} porte ${f[i].tag} ${f[k].tag}`).toBe(false);
      for (const i of f) expect(i.x >= 0 && i.x + i.w <= e.w && i.y >= 0 && i.y + i.h <= e.h, `${c.key} porte ${i.tag}`).toBe(true);
    }
  });
  it('n’a aucune cote manquante', () => { expect(JSON.stringify(cabs.map((c) => [c.w, c.h, c.d, c.base, c.used, c.loss, c.dT, c.items.map((i) => [i.x, i.y, i.z, i.w, i.h, i.d]), c.ducts.map((d) => [d.x, d.y, d.w, d.h, d.fill]), c.strands.map((s) => [s.pts, s.door ?? 0, s.len])]))).not.toMatch(/null|NaN/); for (const c of cabs) for (const i of c.items) { const s = shapeOf(i); expect(s.length, i.look).toBeGreaterThan(0); expect(JSON.stringify(s), `${i.look} ${i.tag}`).not.toMatch(/null|undefined/); } });
  it('relie chaque potentiel d’un seul tenant, sans dépasser la place d’une vis', () => { expect(faults(o)).toEqual([]); });
  it('ne signale aucun défaut de montage', () => { for (const c of checks(o).filter((x) => x.level === 'warn')) expect(c.text).toMatch(/différentiel/); });
});

describe('coffrets auxiliaires', () => {
  it('sort le pupitre, la pneumatique et l’hydraulique de l’armoire', () => {
    const o = planOf(BIG.machine()); expect(o.cabs.map((c) => [c.key, c.kind])).toEqual([['+AR1', 'armoire'], ['+PN1', 'pneu'], ['+PU1', 'pupitre'], ['+HY1', 'hydrau']]);
    expect(at(o, '+PU1').enc!.kind).toBe('desk'); expect(front(at(o, '+PU1')).length).toBeGreaterThan(3); expect(at(o, '+PN1').items.some((i) => i.look === 'vuvg' || i.look === 'frl')).toBe(true); expect(at(o, '+HY1').items.some((i) => i.look === 'hpu')).toBe(true);
    // L'armoire garde les disjoncteurs, les contacteurs et l'automate, sans aucun appareil de fluide.
    expect(at(o, '+AR1').items.filter((i) => /Festo|Rexroth/.test(i.maker))).toEqual([]);
    for (const k of ['+PU1', '+PN1', '+HY1']) expect(o.links.cables.some((c) => c.to === k || c.from === k), k).toBe(true);
  });
  it('monte les boutons déportés dans une boîte percée', () => {
    const o = planOf(BIG.boutons()), b = at(o, '+BB1'); expect(b.enc!.kind).toBe('buttons'); expect(front(b).map((i) => i.tag).sort()).toEqual(['S0', 'S1', 'S2']); expect(at(o, '+AR1').items.some((i) => i.tag === 'S1')).toBe(false);
    expect(b.enc!.holes!).toBeGreaterThanOrEqual(3);
    // Trois conducteurs du câble, puis les fils d'un bouton à l'autre ; le vert/jaune n'a pas de borne dans une boîte en plastique.
    expect(b.strands.map((s) => `${s.cable ? 'câble' : s.a.tag} ${s.b.tag}`).sort()).toEqual(['S1 S0', 'S1 S2', 'câble S0', 'câble S2', 'câble S2']);
    const k = o.links.cables.find((c) => c.to === '+BB1')!; expect(k.cores.map((c) => coreName(o, k, c)).slice(-1)).toEqual(['PE (isolé, en attente)']); expect(checks(o).some((c) => c.box === '+BB1' && c.level === 'ok' && c.text.includes(`vert/jaune de ${k.id}`))).toBe(true);
  });
  it('accroche capteurs et réducteurs au vérin qui les porte', () => {
    const o = planOf(tpl('s7-grafcet')), f = o.field!, held = f.items.filter((i) => i.host); expect(held.length).toBeGreaterThanOrEqual(8);
    for (const i of held) { const h = f.items.find((x) => x.id === i.host)!; expect(h.look).toBe('cyl'); expect(i.x + i.w / 2 > h.x && i.x + i.w / 2 < h.x + h.w, i.tag).toBe(true); }
  });
  it('respecte la taille d’enveloppe imposée, et prévient quand elle est trop petite', () => {
    const p = tpl('direct'), o = planOf(p), big = o.cabs[0].sizes[o.cabs[0].sizes.length - 1], q = planOf({ ...p, plan: { size: { '+AR1': big.id } } }); expect(q.cabs[0].enc!.id).toBe(big.id); expect(q.cabs[0].over).toBeFalsy();
    const small = enclosures('wall', 'schneider').reduce((a, b) => (a.w * a.h < b.w * b.h ? a : b)), r = planOf({ ...p, plan: { size: { '+AR1': small.id } } }); expect(r.cabs[0].enc!.id).toBe(small.id); expect(r.cabs[0].over).toBe(true); expect(checks(r).some((c) => c.level === 'warn' && /tient pas/.test(c.text))).toBe(true);
  });
  it('change d’enveloppe avec la marque', () => { const p = tpl('direct'); expect(planOf(p).cabs[0].enc!.brand).toBe('schneider'); expect(planOf({ ...p, plan: { brand: 'legrand' } }).cabs[0].enc!.brand).toBe('legrand'); });
});

describe('verrouillage mécanique', () => {
  /** Contacteurs KM1, KM2… côte à côte sur le folio, un verrouillage entre deux voisins, et leurs moteurs. */
  const row = (n: number, kw = '4 kW', o: Record<string, object> = {}) => {
    const b = new Builder('Verrous', 'A3'); b.folio('Puissance');
    for (let i = 0; i < n; i++) { const k = b.s('km-3p', 100 + i * 200, 200, `KM${i + 1}`, o[`KM${i + 1}`] ?? {}), m = b.s('m-3', 100 + i * 200, 360, `M${i + 1}`, { value: kw }); b.poles('noir', k, 3, m, 0); if (i) b.s('km-vm', -20 + i * 200, 200, ''); }
    return b.p;
  };
  const pair = (p: Project, brand?: 'legrand') => { const q = brand ? { ...p, plan: { brand } } : p, o = planOf(q), l = o.fits.flatMap((f) => f.locks ?? []), km = (t: string) => at(o, '+AR1').items.find((i) => i.tag === t)!; return { o, l, km, list: partList(q, o.fits).filter((x) => /verrouillage/i.test(x.name)), said: checks(o).filter((c) => /9\.3\.4/.test(c.norm ?? '')) }; };
  it('accole les deux contacteurs et ajoute l’accessoire à la liste du matériel', () => {
    const seen = ALL.flatMap(([id, make]) => { const { o, l, list, said } = pair(make()), n = o.net.syms.filter((y) => y.def.sim?.lock).length; expect([id, l.length, said.filter((c) => c.level === 'ok').length, list.reduce((s, x) => s + x.qty, 0)]).toEqual([id, n, n, n]); return n; });
    expect(seen.reduce((a, b) => a + b, 0)).toBeGreaterThan(11);
    const { km, list } = pair(tpl('star')); expect(km('KM2').x).toBeCloseTo(km('KM3').x + 45); expect(list).toMatchObject([{ ref: 'LAD9V2', maker: 'Schneider Electric', tags: ['KM2', 'KM3'], qty: 1 }]);
  });
  it.each([['4 kW', undefined, 'LAD9V2', 0], ['18,5 kW', undefined, 'LAD9V2', 0], ['22 kW', undefined, 'LAD4CM', 9], ['45 kW', undefined, 'LA9D80978', 12], ['55 kW', undefined, 'LA9D11502', 26], ['4 kW', 'legrand', '416880', 12], ['45 kW', 'legrand', '416880', 12]] as const)('%s, %s : accessoire %s, écart de %d mm', (kw, brand, ref, gap) => {
    const { l, km, said } = pair(row(2, kw), brand); expect(l.map((x) => [x.e.ref, x.gap])).toEqual([[ref, gap]]);
    expect(km('KM2').x - km('KM1').x - km('KM1').w).toBeCloseTo(gap); expect(km('KM2').lock).toBe(gap); expect(said.map((c) => c.level)).toEqual(['ok']);
  });
  it('donne la même taille aux deux contacteurs, sauf si leur calibre est imposé', () => {
    const a = pair(row(2, '4 kW', { KM1: { ref: 'LC1D25B7' } })); expect(a.o.fits.filter((f) => /^KM/.test(f.g.key)).map((f) => f.product.ref)).toEqual(['LC1D25B7', 'LC1D25BD']); expect(a.said[0].level).toBe('ok');
    const b = pair(row(2, '4 kW', { KM1: { ref: 'LC1D25B7' }, KM2: { value: '9 A' } })); expect(b.said).toMatchObject([{ level: 'warn', text: 'KM1 (25 A) et KM2 (9 A) : un verrouillage mécanique se monte entre deux contacteurs identiques.' }]);
    const c = pair(row(2, '4 kW', { KM1: { ref: 'XYZ' } })); expect(c.l[0].e.ref).toBe(''); expect(c.said).toMatchObject([{ level: 'info' }]);
    expect(pair(row(2, '45 kW', { KM1: { ref: 'LC1D95P7' }, KM2: { ref: 'LC1D95P7' } })).l[0].e.ref).toBe('LA9D50978');
    const d = pair(row(2, '4 kW', { KM1: { ref: 'LC1K0910B7' } })); expect(d.o.fits.find((f) => f.g.key === 'KM2')!.product.range).toBe('TeSys K'); expect(d.said[0].text).toMatch(/inverseur LC2K\.$/);
  });
  it('garde trois contacteurs à la suite, et prévient quand le montage est impossible', () => {
    const { km, l, said } = pair(row(3)); expect(l).toHaveLength(2); expect(km('KM3').x - km('KM1').x).toBeCloseTo(90); expect(said.every((c) => c.level === 'ok')).toBe(true);
    const o = pair(frame(row(2), 'coffret', (t) => t === 'KM2')); expect(o.said).toMatchObject([{ level: 'warn', text: 'KM1 et KM2 : verrouillage mécanique impossible, les deux contacteurs ne sont pas dans le même coffret.' }]);
  });
});

describe('passage des fils', () => {
  it('longe les goulottes et rejoint la porte côté charnières', () => {
    const c = planOf(tpl('direct')).cabs[0], own = c.strands.filter((s) => !s.cable); expect(own.length).toBeGreaterThan(15);
    for (const s of own) { expect(s.len).toBeGreaterThan(50); for (const [x, y, z] of [...s.pts, ...(s.door ?? [])]) expect(x >= 0 && x <= c.w && y >= 0 && y <= c.h && z >= 0 && z <= c.d + 1, `${s.a.tag} ${s.b.tag} ${x} ${y} ${z}`).toBe(true); }
    expect(own.filter((s) => s.door && s.pts.length).every((s) => s.pts.some((q) => q[0] < 40))).toBe(true);
  });
  it('mesure le remplissage des goulottes', () => { const c = planOf(BIG.moteurs()).cabs[0], f = c.ducts.map((d) => d.fill); expect(Math.max(...f)).toBeGreaterThan(0.1); expect(Math.max(...f)).toBeLessThanOrEqual(0.7); });
  it('ne câble rien dans un coffret sans matériel', () => { const c = planOf(tpl('direct')).cabs[0]; expect(route({ ...c, items: [], glands: [] }, planOf(tpl('direct')).links)).toEqual([]); });
});

describe('borniers dessinés', () => {
  const o = planOf(BIG.borniers()), rows = termRows(o).map((r) => r.join(' | ')), names = (c: Cabinet) => c.items.filter((i) => i.look === 'term').map((i) => `${i.tag}:${i.text}`);
  it('garde le bornier du schéma, avec un numéro de fil de chaque côté', () => {
    expect(names(o.cabs[0]).filter((n) => !n.startsWith('X3'))).toEqual(['X1:1', 'X1:2', 'X1:3', 'X1:PE', 'X2:1', 'X2:2', 'X2:3', 'X2:4', 'X2:PE']);
    for (const r of ['+AR1 | X1:1 | 7 / 10 | 1,5 | KM1:2/T1 | W1 | M1:U', '+AR1 | X1:3 | 9 / 12 | 1,5 | KM1:6/T3 | W1 | M1:W', '+AR1 | X1:PE | 13 | 1,5 | rail | W1 | M1:PE', '+AR1 | X2:4 | 19 / 17 | 1 | H1:X1 | W2 | S5:14']) expect(rows).toContain(r);
    // S1 et S2 sont sur la porte : leurs bornes ne reçoivent aucun câble.
    expect(rows.find((r) => r.includes('X2:2 '))).toBe('+AR1 | X2:2 | 18 / 20 | 1 | S2:14, KM1:A1 |  | ');
    expect(cableRows(o).map((r) => r[6])).toEqual(['L1, L2, L3, PE', '10, 11, 12, PE', '15, 17, PE']);
  });
  it('recolore les deux côtés d’une borne', () => {
    const p = BIG.borniers(), q = { ...p, folios: p.folios.map((f) => ({ ...f, wires: f.wires.map((w) => ({ ...w, color: 'violet' as const })) })) }, off = checks(planOf(recolor(q, planOf(q)).p)).filter((c) => c.color); expect(checks(planOf(q)).filter((c) => c.color)).not.toEqual([]);
    expect(off.map((c) => c.text)).toEqual([]);
  });
  it('fait passer un câble dans une boîte de jonction sur une seule borne par fil', () => {
    const j = planOf(BIG.jonction()), box = at(j, '+BJ1'), n = names(box).filter((x) => !x.endsWith('PE')); expect(new Set(n).size).toBe(n.length);
    // Quatre capteurs : le 24 V commun occupe quatre bornes pontées, chaque signal une seule.
    expect(n.length).toBe(8); expect(termRows(j).filter((r) => r[0] === '+BJ1' && r[2] === '2').map((r) => r.slice(4))).toEqual([['W1 +AR1 X2:5', 'W3', 'B1:14']]);
  });
  it('fait suivre la terre du moteur derrière un sectionneur de proximité', () => {
    for (const pe of [false, true]) {
      const b = new Builder('Proximité'), N = 'noir' as const; b.folio('A'); const s = b.s('src-3ppe', 100, 100, ''), q = b.s('q-gv', 100, 240, 'Q1'), d = b.s('q-is3', 100, 420, 'QS1', { place: 'out' }), m = b.s('m-3', 100, 600, 'M1');
      [0, 1, 2].forEach((i) => b.w(N, [s, i], [q, i]).w(N, [q, 3 + i], [d, i]).w(N, [d, 3 + i], [m, i])); if (pe) b.w('vertjaune', [s, 3], [m, 3], [300, 160], [300, 580]);
      const o = planOf(b.p); expect(faults(o)).toEqual([]); expect(cableRows(o).slice(1).map((r) => r.slice(1, 4))).toEqual([['+AR1', 'QS1', '4G1,5'], ['QS1', 'M1', '4G1,5']]);
      expect(o.links.cables.slice(1).map((c) => c.cores.filter((x) => x.kind === 'pe').map((x) => x.net?.name ?? ''))).toEqual(pe ? [['PE'], ['PE']] : [[''], ['']]);
    }
  });
  it('limite une boîte à boutons à deux câbles', () => {
    // Chaque bouton part vers un coffret différent.
    const pads = (n: number) => { const b = new Builder('Boutons'); b.folio('A'); for (let i = 1; i <= n; i++) { const x = 100 + i * 200, a = b.s('pot-24', x, 100, '+24V'), s = b.s('bp-no', x, 200, `S${i}`), k = b.s('ka-coil', x, 320, `KA${i}`), z = b.s('pot-0', x, 460, '0V'); b.w('bleu', [a, 0], [s, 0]).w('bleu', [s, 1], [k, 0]).w('bleu', [k, 1], [z, 0]); } let p = frame(b.p, 'boutons', (t) => t[0] === 'S'); for (let i = 2; i <= n; i++) p = frame(p, 'coffret', (t) => t === `KA${i}`); return at(planOf(p), '+BB1'); };
    expect([1, 2, 3].map((n) => pads(n).enc!.kind)).toEqual(['buttons', 'buttons', 'wall']); expect(pads(2).glands.map((g) => [g.y, !!g.up])).toEqual([[106, false], [0, true]]); expect(pads(3).items.filter((i) => i.look === 'term').length).toBeGreaterThan(3);
  });
  it('range les presse-étoupe sur plusieurs rangs, ou prend une boîte plus grande', () => {
    // Capteurs réunis dans une boîte de jonction, un câble chacun.
    const box = (n: number) => { const b = new Builder('Capteurs', 'A3'); b.folio('A'); for (let i = 0; i < n; i++) { const x = 60 + (i % 14) * 100, y = 60 + Math.floor(i / 14) * 360, a = b.s('pot-24', x, y, '+24V'), t = b.s('x-1', x, y + 80, 'X9'), s = b.s('b-fc-no', x, y + 160, `B${i + 1}`), k = b.s('ka-coil', x, y + 260, `KA${i + 1}`), z = b.s('pot-0', x, y + 330, '0V'); b.w('bleu', [a, 0], [t, 0]).w('bleu', [t, 1], [s, 0]).w('bleu', [s, 1], [k, 0]).w('bleu', [k, 1], [z, 0]); } return planOf(frame(b.p, 'jonction', (t) => t === 'X9')); };
    const l = [3, 8, 16, 26].map((n) => { const o = box(n), c = at(o, '+BJ1'); expect(faults(o)).toEqual([]); expect(c.over).toBeUndefined(); return { rows: new Set(c.glands.map((g) => g.z)).size, face: c.w * c.d, n: c.glands.length }; });
    expect(l[0].rows).toBe(1); expect(l[2].rows).toBeGreaterThan(1); expect(l[3].face).toBeGreaterThan(l[0].face); expect(l.map((x) => x.n)).toEqual([4, 9, 17, 27]);
  });
  it('amène les deux fils d’un capteur alimenté par des repères +24V et 0V', () => {
    const b = new Builder('Sans alimentation'); b.folio('Un'); const a = b.s('pot-24', 200, 100, '+24V'), s = b.s('b-fc-no', 200, 200, 'B1'), k = b.s('ka-coil', 200, 320, 'KA1'), z = b.s('pot-0', 200, 460, '0V'); b.w('rouge', [a, 0], [s, 0]).w('rouge', [s, 1], [k, 0]).w('bleu', [k, 1], [z, 0]); const q = planOf(b.p);
    expect(q.links.cables.find((c) => c.tag === 'B1')?.cores.map((c) => c.net?.name)).toEqual(expect.arrayContaining(['+24V', '1'])); expect(checks(q).map((c) => c.text).join()).toContain('Aucune alimentation dessinée pour +24V');
  });
  it('relie entre elles les masses GND, même sans repère', () => {
    for (const id of ['lights', 'esp32']) { const l = planOf(tpl(id)).links.nets.filter((n) => n.name === 'GND'); expect(l, id).toHaveLength(1); expect(l[0].ends.length, id).toBeGreaterThan(2); }
    const b = new Builder('Deux folios'), two = ['R1', 'R2'].map((t) => { b.folio(t); b.w('noir', [b.s('r-1', 200, 100, t), 1], [b.s('pot-gnd', 200, 240, ''), 0]); return b.f.wires[0].id; });
    const net = buildNetlist(b.p), root = (id: string) => net.uf.find(net.wires.get(id)!); expect(root(two[0])).toBe(root(two[1])); expect(nameNets(b.p, net).get(root(two[0]))).toBe('GND');
  });
  it('signale un contact dessiné sans son appareil', () => {
    const b = new Builder('Orphelin'); b.folio('Un'); b.s('k-no', 200, 200, 'KA7'); b.s('ka-coil', 400, 200, 'KA1'); b.s('k-no', 500, 200, 'KA1');
    expect(checks(planOf(b.p)).filter((c) => c.level === 'warn').map((c) => c.text)).toEqual([expect.stringMatching(/sans leur appareil : KA7\./)]);
  });
});

describe('tableau modulaire', () => {
  /** Logement tiré au hasard dont l'implantation remplit une condition. */
  const seek = (ok: (o: Plan) => boolean) => { for (let i = 1; i < 400; i++) { const o = planOf(logement(i)); if (ok(o)) return o; } throw new Error('introuvable'); };
  const strands = (c: Cabinet, tag: string) => c.strands.filter((s) => s.a.tag === tag || s.b.tag === tag);
  it('pose les bornes dessinées à côté des disjoncteurs', () => { const o = seek((q) => q.cabs.length === 1 && q.fits.some((f) => f.g.m.s.tag === 'X1')), c = o.cabs[0]; expect(c.enc!.kind).toBe('mod'); expect(c.items.some((i) => i.look === 'term' && i.on === 'rail')).toBe(true); });
  it('relie la terre du parafoudre à la barrette en 4 mm²', () => { const c = seek((q) => q.fits.some((f) => f.product.look === 'spd')).cabs[0], l = strands(c, 'F9').filter((s) => s.kind === 'pe'); expect(l).toHaveLength(1); expect(l[0].mm2).toBe(4); expect([l[0].a.tag, l[0].b.tag]).toContain('PE'); });
  it('ne met qu’un neutre sur la barrette', () => { const c = seek((q) => q.cabs.some((x) => x.items.some((i) => i.look === 'bar' && i.tag === 'N'))).cabs.find((x) => x.items.some((i) => i.look === 'bar' && i.tag === 'N'))!, l = c.strands.filter((s) => [s.a, s.b].some((t) => t.tag === 'N' && !t.ids.length)); expect(l.length).toBeGreaterThan(2); expect(new Set(l.map((s) => s.net)).size).toBe(1); });
  it('fait suivre au neutre le chemin de la phase', () => {
    const list = (o: Plan) => cableRows(o).map((r) => [r[1], r[2], r[3], r[6]].join(' ')); expect(list(planOf(tpl('twoway')))).toEqual(['Réseau +AR1 3G1,5 L, N, PE', '+AR1 S1 3G1,5 1, 2, PE', 'S2 E1 3G1,5 5, 2, PE', 'S2 S1 4G1,5 3, 4, 2, PE']);
    const b = planOf(tpl('building')); expect(list(b)).toEqual(expect.arrayContaining(['+AR1 S2 3G1,5 9, 10, PE', 'S2 E3 3G1,5 13, 10, PE'])); for (const k of b.links.cables) expect(k.cores.some((c) => c.kind === 'ph'), k.id).toBe(true);
    // Neutre commun à des disjoncteurs unipolaires : un conducteur par circuit, de la section de sa phase.
    const o = seek((q) => q.homely && q.links.nets.some((n) => n.kind === 'n' && !n.feed && q.links.cables.filter((k) => k.from === '+AR1' && k.to.startsWith('~') && k.cores.some((c) => c.net === n)).length > 1)); for (const k of o.links.cables) if (!k.feed && k.to.startsWith('~')) { const ph = k.cores.filter((c) => c.kind === 'ph'); expect(ph.length, k.id).toBeGreaterThan(0); expect(k.mm2, k.id).toBe(Math.max(...ph.map((c) => c.net!.mm2))); }
  });
  it('alimente un tableau divisionnaire depuis le tableau principal', () => {
    const o = seek((q) => q.cabs.length === 2), k = o.links.cables.find((c) => c.to === '+TD1')!; expect(o.cabs.map((c) => [c.key, c.enc!.kind])).toEqual([['+AR1', 'mod'], ['+TD1', 'mod']]); expect(k.from).toBe('+AR1'); expect(k.cores.map((c) => c.kind)).toEqual(expect.arrayContaining(['ph', 'n', 'pe'])); expect(o.links.cables.filter((c) => c.feed).map((c) => c.from)).toEqual(['+AR1']);
  });
});

describe('contrôle des normes', () => {
  it('demande une coupure générale et une protection différentielle', () => {
    expect(checks(planOf(tpl('direct'))).some((c) => c.level === 'ok' && /Coupure générale par Q1/.test(c.text))).toBe(true);
    expect(checks(planOf(tpl('building'))).some((c) => c.level === 'ok' && /différentielle/.test(c.text))).toBe(true);
    const p = tpl('twoway'), bare: Project = { ...p, folios: p.folios.map((f) => ({ ...f, syms: f.syms.map((s) => (s.tag === 'Q1' ? { ...s, def: 'q-mt1n' } : s)) })) };
    expect(checks(planOf(p)).filter((c) => c.level !== 'ok')).toEqual([]); expect(checks(planOf(bare)).some((c) => c.level === 'warn' && /différentiel/.test(c.text))).toBe(true);
  });
  it('dit ce qui reste sous tension quand la coupure générale est ouverte', () => {
    const say = (l: [def: string, tag: string][]) => { const b = new Builder('Tête'); b.folio('A'); const s = b.s('src-3ppe', 100, 100, ''); l.forEach(([def, tag], i) => { const x = 100 + i * 160, d = b.s(def, x, 260, tag); [0, 1, 2].forEach((k) => b.w('noir', [s, k], [d, k], [100 + k * 40, 160 + k * 20], [x + k * 40, 160 + k * 20])); }); return checks(planOf(b.p)).filter((c) => /arrivée|avant/.test(c.text)).map((c) => `${c.level} ${c.text}`); };
    expect(say([['q-s3', 'Q1']])).toEqual(['ok Coupure générale par Q1, en tête de l’arrivée.']);
    expect(say([['q-gv', 'Q1']])[0]).toMatch(/^info L’arrivée aboutit à Q1\. Ajoutez un interrupteur-sectionneur général/);
    expect(say([['q-gv', 'Q1'], ['q-gv', 'Q2'], ['q-mt3', 'Q3']])).toEqual([expect.stringMatching(/^info L’arrivée se partage entre Q1, Q2 et Q3, sans organe qui coupe l’ensemble/)]);
    expect(say([['q-s3', 'Q1'], ['q-gv', 'Q2']])).toEqual([expect.stringMatching(/^info Q2 : raccordé avant Q1, donc encore sous tension/), 'ok Coupure générale par Q1, en tête de l’arrivée.']);
    expect(say([['km-3p', 'KM1'], ['q-gv', 'Q2']])).toEqual(['warn Aucun organe de coupure générale sur l’arrivée du réseau : KM1 y est raccordé directement.']);
  });
  it('les modèles et les blocs fournis suivent le code couleur', () => { for (const [id, make] of ALL) expect(checks(planOf(make())).filter((c) => c.color).map((c) => c.text), id).toEqual([]); });
  it('refuse le vert/jaune hors de la terre et signale les couleurs inhabituelles', () => {
    const b = new Builder('Couleurs'); b.folio('A'); const s = b.s('src-3ppe', 100, 100, 'X0'), q = b.s('q-mt3', 100, 240, 'Q1'), m = b.s('m-3', 100, 480, 'M1');
    b.w('vertjaune', [s, 0], [q, 0]); b.w('jaune', [q, getDef(b.p, 'q-mt3').terms.findIndex((t) => t.dir === 'S')], [m, 0]); const l = checks(planOf(b.p));
    expect(l.some((c) => c.level === 'warn' && /Vert\/jaune/.test(c.text))).toBe(true); expect(l.some((c) => c.level === 'info' && /puissance en noir/.test(c.text))).toBe(true);
    expect(planOf(b.p).links.nets.filter((n) => !wellColored(n)).length).toBe(2);
  });
  it('signale une section trop faible', () => {
    const p = tpl('direct'), q: Project = { ...p, folios: p.folios.map((f) => ({ ...f, wires: f.wires.map((w) => ({ ...w, section: w.color === 'noir' ? '0,75' : w.section })) })) }; expect(checks(planOf(q)).some((c) => c.level === 'warn' && /Section trop faible/.test(c.text))).toBe(true);
  });
  it('ne dit rien d’un projet vide', () => { expect(checks(planOf(emptyProject('Vide')))).toEqual([]); expect(planOf(emptyProject('Vide')).cabs).toEqual([]); });
});

describe('formes', () => {
  it('dessine chaque genre d’appareil du catalogue', () => {
    const seen = new Set<string>(); for (const f of FAMILIES) for (const def of f.defs) for (const x of f.make(def)) { if (seen.has(x.look)) continue; seen.add(x.look); const s = shapeOf({ id: 'a', tag: 'A1', name: x.name, ref: x.ref, maker: '', text: '', look: x.look, col: x.col, n: x.n, x: 0, y: 0, z: 0, w: x.w, h: x.h, d: x.d, on: 'plate', ids: [] }); expect(s.length, x.look).toBeGreaterThan(0); expect(JSON.stringify(s), x.look).not.toMatch(/null|undefined|NaN/); }
    expect(seen.size).toBeGreaterThan(35); expect(encById('rien')).toBeUndefined();
  });
});
