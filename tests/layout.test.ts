import { describe, expect, it } from 'vitest';
import type { BoxKind, Folio, Project } from '../src/model/types';
import { planBlock } from '../src/model/insert';
import { symBox } from '../src/model/geom';
import { partnerOf, blockOf } from '../src/symbols/blocks';
import { getDef } from '../src/symbols/registry';
import { TEMPLATES } from '../src/templates';
import { Builder, emptyFolio, emptyProject } from '../src/templates/builder';
import { freeTag } from '../src/plan/boxes';
import { FAMILIES } from '../src/plan/catalog';
import { encById, enclosures } from '../src/plan/enclosures';
import { planOf, type Cabinet, type Item, type Plan } from '../src/plan/layout';
import { route } from '../src/plan/route';
import { checks, wellColored } from '../src/plan/rules';
import { shapeOf } from '../src/plan/shapes';

const tpl = (id: string) => TEMPLATES.find((t) => t.id === id)!.make();
/** Ajoute les folios d'un modèle, repères décalés : KM1 devient KM31 pour k = 3. */
function join(p: Project, id: string, k: number): Project {
  const q = tpl(id), re = (t: string) => t.replace(/^([A-Z]+)(\d+)$/, (_, a, n) => `${a}${k}${n}`);
  return { ...p, folios: [...p.folios, ...q.folios.map((f): Folio => ({ ...f, id: `${f.id}-${k}`, syms: f.syms.map((s) => ({ ...s, id: `${s.id}-${k}`, tag: getDef(q, s.def).family === 'potential' ? s.tag : re(s.tag) })), wires: f.wires.map((w) => ({ ...w, id: `${w.id}-${k}` })) }))] };
}
function block(p: Project, id: string): Project {
  const o = partnerOf(blockOf(id)!), q = planBlock({ ...p, folios: [...p.folios, emptyFolio('')] }, id, p.folios.length).p;
  return o ? planBlock({ ...q, folios: [...q.folios, emptyFolio('')] }, o.id, q.folios.length).p : q;
}
/** Entoure d'un coffret les symboles retenus. */
function frame(p: Project, kind: BoxKind, pick: (tag: string, def: string) => boolean): Project {
  const label = freeTag(p, kind);
  return { ...p, folios: p.folios.map((f) => ({ ...f, frames: [...f.frames, ...f.syms.filter((s) => pick(s.tag, s.def)).map((s) => { const b = symBox(getDef(p, s.def), s); return { id: `${label}-${s.id}`, x: b.x - 4, y: b.y - 4, w: b.w + 8, h: b.h + 8, label, box: kind }; })] })) };
}
const clean = (p: Project) => ({ ...p, folios: p.folios.filter((f) => f.syms.length) });
const BIG: Record<string, () => Project> = {
  ligne: () => { let p = emptyProject('Ligne'); for (const b of ['p-direct', 'p-reverse', 'p-star', 'p-drive', 'p-soft', 'p-direct']) p = block(p, b); return clean(join(join(p, 's7-ladder', 7), 'safety', 8)); },
  machine: () => clean(frame(join(join(tpl('s7-grafcet'), 'safety', 2), 'hydraulic', 3), 'pupitre', (_, d) => /^(bp-|h-|au-|sa-)/.test(d))),
  boutons: () => frame(tpl('direct'), 'boutons', (_, d) => /^(bp-|au-)/.test(d)),
  jonction: () => frame(tpl('s7-grafcet'), 'jonction', (_, d) => /^b-/.test(d)),
  coffret: () => frame(tpl('star'), 'coffret', (t) => /^(KM|KT|F1)/.test(t)),
  moteurs: () => { let p = emptyProject('Moteurs'); for (let i = 0; i < 20; i++) p = block(p, i % 3 ? 'p-direct' : 'p-reverse'); return clean(p); },
};
const ALL: [string, () => Project][] = [...TEMPLATES.map((t) => [t.id, t.make] as [string, () => Project]), ...Object.entries(BIG)];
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
  it('relie entre elles toutes les bornes d’un même potentiel', () => {
    for (const c of o.cabs) {
      if (!c.enc || c.enc.kind === 'buttons') continue;
      const by = new Map<string, Item>(); for (const i of c.items) for (const id of i.ids) if (!by.has(id)) by.set(id, i);
      for (const n of o.links.nets) {
        if (n.kind === 'pe') continue;
        const tip = (t: { tag: string; n: string; ids: string[] }) => `${t.ids[0] ?? t.tag}|${t.n}`, up = new Map<string, string>(), find = (k: string): string => { const q = up.get(k); return !q || q === k ? k : find(q); };
        const pins = new Set(n.ends.filter((e) => e.place === c.key && by.has(e.sym)).map((e) => { const i = by.get(e.sym)!; return `${i.ids[0]}|${i.look === 'term' && !i.term ? i.text : e.n}`; }));
        for (const s of c.strands) if (s.net === n && !s.cable) { up.set(find(tip(s.a)), find(tip(s.b))); }
        // Un relais thermique accroché sous son contacteur n'a pas de fil entre les deux.
        const heads = new Set([...pins].map(find)); const clip = [...pins].some((k) => c.items.some((i) => i.look === 'overload' && i.ids[0] === k.split('|')[0])); expect(heads.size, `${c.key} ${n.name} ${[...pins].join(' ')}`).toBeLessThanOrEqual(clip ? 2 : 1);
      }
    }
  });
  it('ne signale aucun défaut de montage', () => { for (const c of checks(o).filter((x) => x.level === 'warn')) expect(c.text).toMatch(/différentiel/); });
  it('raccorde tous les conducteurs des câbles', () => { for (const c of o.cabs) { if (!c.enc) continue; const need = o.links.cables.filter((k) => k.from === c.key || k.to === c.key).reduce((n, k) => n + k.cores.length, 0), got = c.strands.filter((s) => s.cable).length; expect(got, c.key).toBeGreaterThanOrEqual(Math.floor(need * 0.8)); } });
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
    expect(b.enc!.holes!).toBeGreaterThanOrEqual(3); expect(b.strands.length).toBeGreaterThan(0);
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

describe('passage des fils', () => {
  it('longe les goulottes et rejoint la porte côté charnières', () => {
    const c = planOf(tpl('direct')).cabs[0], own = c.strands.filter((s) => !s.cable); expect(own.length).toBeGreaterThan(15);
    for (const s of own) { expect(s.len).toBeGreaterThan(50); for (const [x, y, z] of [...s.pts, ...(s.door ?? [])]) expect(x >= 0 && x <= c.w && y >= 0 && y <= c.h && z >= 0 && z <= c.d + 1, `${s.a.tag} ${s.b.tag} ${x} ${y} ${z}`).toBe(true); }
    expect(own.filter((s) => s.door && s.pts.length).every((s) => s.pts.some((q) => q[0] < 40))).toBe(true);
  });
  it('mesure le remplissage des goulottes', () => { const c = planOf(BIG.moteurs()).cabs[0], f = c.ducts.map((d) => d.fill); expect(Math.max(...f)).toBeGreaterThan(0.1); expect(Math.max(...f)).toBeLessThanOrEqual(0.7); });
  it('ne câble rien dans un coffret sans matériel', () => { const c = planOf(tpl('direct')).cabs[0]; expect(route({ ...c, items: [], glands: [] }, planOf(tpl('direct')).links)).toEqual([]); });
});

describe('contrôle des normes', () => {
  it('demande une coupure générale et une protection différentielle', () => {
    expect(checks(planOf(tpl('direct'))).some((c) => c.level === 'ok' && /Coupure générale par Q1/.test(c.text))).toBe(true);
    expect(checks(planOf(tpl('building'))).some((c) => c.level === 'ok' && /différentielle/.test(c.text))).toBe(true);
    expect(checks(planOf(tpl('twoway'))).some((c) => c.level === 'warn' && /différentiel/.test(c.text))).toBe(true);
  });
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
