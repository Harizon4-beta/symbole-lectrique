import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bomCsv, cablesCsv, termsCsv, wiresCsv } from '../src/export/files';
import { sheetOf } from '../src/model/sheet';
import type { Format, Project } from '../src/model/types';
import { boxKey, readPlan } from '../src/plan/boxes';
import { Front, cutOf, holeOf, outline } from '../src/plan/Front';
import { planOf, type Cabinet, type Plan } from '../src/plan/layout';
import { cableRows, devicesOf, everyCab, nameOf, placeOf, termLines, termRows, wireRows } from '../src/plan/lists';
import { fittings } from '../src/plan/parts';
import { checks, recolor } from '../src/plan/rules';
import { PlanSheetArt } from '../src/plan/Sheet';
import { planSheets, type PlanBlock } from '../src/plan/sheets';
import { TROW } from '../src/plc/sheets';
import { openProject, undo, useApp } from '../src/store/app';
import { closePlan, colorWires, openPlan, setSize } from '../src/store/plan';
import { emptyProject } from '../src/templates/builder';
import { ALL, BIG, frame, tpl } from './plans';

const at = (o: Plan, key: string) => o.cabs.find((c) => c.key === key)!;
interface Zone { x: number; y: number; r: number; b: number; k: string }
/** Place prise sur la feuille, cotes et titre compris. */
function zone(b: PlanBlock): Zone {
  if (b.k === 'picture') return { x: b.x, y: b.y, r: b.x + b.w, b: b.y + b.h, k: b.k };
  if (b.k === 'elev') { const l = b.scene.cabs, x = b.x + (l[0].box.min[0] - 20) * b.s; return { x, y: b.y - Math.max(...l.map((q) => q.box.max[1])) * b.s, r: b.x + (l[l.length - 1].box.max[0] + 20) * b.s, b: b.y + 16 * b.s, k: b.k }; }
  if (b.k === 'front') { const r = outline(b.c, b.door); return { x: b.x - 24, y: b.top - 10, r: b.x + r.w * b.s + 24, b: b.y + r.h * b.s + 34, k: b.k }; }
  if (b.k !== 'table') throw new Error('bloc inconnu');
  return { x: b.x, y: b.y, r: b.x + b.cols.reduce((n, w) => n + w, 0), b: b.y + (b.rows.length + 1) * TROW, k: b.k };
}
const tablesOf = (p: Project, title: RegExp) => planSheets(p).filter((s) => title.test(s.title)).flatMap((s) => s.blocks.flatMap((b) => (b.k === 'table' ? b.rows : [])));

describe.each(ALL)('dossier d’implantation : %s', (_, make) => {
  const p = make(), o = planOf(p);
  it('tient dans le cadre, sans rien superposer', () => {
    for (const format of ['A4', 'A3'] as Format[]) for (const photo of [true, false]) {
      const { area: a } = sheetOf(format), l = planSheets({ ...p, format }, photo, o); expect(l.length).toBeGreaterThan(o.cabs.length);
      for (const s of l) {
        const z = s.blocks.map(zone), where = `${format} ${photo ? '3D' : 'sans 3D'} « ${s.title} »`; expect(z.length, where).toBeGreaterThan(0); if (!photo) expect(s.blocks.some((b) => b.k === 'picture'), where).toBe(false);
        for (const b of z) expect(b.x >= a.x - 0.5 && b.r <= a.x + a.w + 0.5 && b.y >= a.y && b.b <= a.y + a.h + 0.5, `${where} ${JSON.stringify(b)}`).toBe(true);
        for (let i = 0; i < z.length; i++) for (let k = i + 1; k < z.length; k++) expect(z[i].x < z[k].r - 0.5 && z[k].x < z[i].r - 0.5 && z[i].y < z[k].b - 0.5 && z[k].y < z[i].b - 0.5, `${where} ${z[i].k} sur ${z[k].k}`).toBe(false);
      }
    }
  });
  it('se dessine sans valeur manquante', () => {
    for (const s of planSheets(p, false, o)) expect(renderToStaticMarkup(createElement('svg', null, createElement(PlanSheetArt, { sheet: s, format: p.format, shots: new Map() }))), s.title).not.toMatch(/NaN|undefined|Infinity|null|\[object/);
  });
  it('cite chaque appareil, chaque câble et chaque borne', () => {
    const strips = planSheets(p).filter((s) => s.title.startsWith('Borniers')).flatMap((s) => s.blocks.flatMap((b) => (b.k === 'table' ? [b] : [])));
    for (const c of o.cabs) {
      const rows = tablesOf(p, new RegExp(`^Implantation \\${c.tag} : (?!perçages)`)).map((r) => r[0]); expect(rows).toEqual(expect.arrayContaining(devicesOf(c).map((i) => i.tag)));
      expect(strips.filter((b) => b.head[0] === c.tag).flatMap((b) => b.rows), c.tag).toHaveLength(termLines(o).filter((t) => t.c === c).length);
    }
    expect(tablesOf(p, /^Carnet de câbles/).map((r) => r[0])).toEqual(o.links.cables.map((k) => k.id)); if (o.field) expect(tablesOf(p, /^Appareils (sur la machine|dans les locaux)/)).toHaveLength(devicesOf(o.field).length);
  });
  it('mesure chaque fil et nomme ses deux bouts', () => {
    const rows = wireRows(o); expect(rows).toHaveLength(o.cabs.reduce((n, c) => n + c.strands.filter((s) => !s.cable).length, 0));
    for (const r of rows) { expect(r.every((s) => !/undefined|NaN/.test(s)), r.join('|')).toBe(true); expect(r[4] && r[5], r.join('|')).toBeTruthy(); expect(Number(r[6].replace(',', '.')), r.join('|')).toBeGreaterThan(0); expect(r[2], r.join('|')).not.toBe(''); }
    for (const r of [...cableRows(o), ...termRows(o)]) expect(r.join('|')).not.toMatch(/undefined|NaN|~réseau|(^|\|)~/);
  });
  it('compte les enveloppes, rails et goulottes', () => {
    const l = fittings(o); expect(l.filter((x) => x.size).reduce((n, x) => n + x.qty, 0)).toBe(o.cabs.filter((c) => c.enc).length); expect(new Set(l.map((x) => x.key)).size).toBe(l.length);
    for (const x of l) { expect(Number.isInteger(x.qty) && x.qty > 0, `${x.name} ${x.qty}`).toBe(true); expect(o.cabs.some((c) => c.key === x.at), x.name).toBe(true); }
    const rail = o.cabs.filter((c) => c.enc && !/^(mod|buttons)$/.test(c.enc.kind)).reduce((n, c) => n + c.rails.reduce((m, r) => m + r.w, 0), 0); expect((l.find((x) => /^Rail DIN/.test(x.name))?.qty ?? 0) * 2000).toBeGreaterThanOrEqual(rail);
  });
  it('recolore les fils selon leur rôle, puis n’y trouve plus rien à changer', () => {
    const { p: q, n } = recolor(p, o); if (!n) { expect(q).toBe(p); return; }
    const r = planOf(q); expect(recolor(q, r).n).toBe(0); expect(checks(r).filter((c) => c.color)).toEqual([]);
  });
});

describe('fils d’un bâtiment', () => {
  it('réserve le bleu au neutre et rend le rouge à la phase', () => {
    const p = tpl('building'), o = planOf(p); expect(o.homely).toBe(true); expect(recolor(p, o).n).toBe(0);
    const bad: Project = { ...p, folios: p.folios.map((f) => ({ ...f, wires: f.wires.map((w) => ({ ...w, color: w.color === 'rouge' ? ('bleu' as const) : w.color })) })) }, b = planOf(bad), { p: q, n } = recolor(bad, b);
    expect(checks(b).some((c) => c.level === 'warn' && /Bleu clair réservé au neutre/.test(c.text))).toBe(true); expect(n).toBeGreaterThan(0);
    expect(q.folios.map((f) => f.wires.map((w) => w.color))).toEqual(p.folios.map((f) => f.wires.map((w) => w.color)));
  });
});

describe('fils d’une machine', () => {
  it('signale une terre qui n’est pas en vert/jaune, même vers un seul appareil', () => {
    const p = tpl('direct'), bad: Project = { ...p, folios: p.folios.map((f) => ({ ...f, wires: f.wires.map((w) => ({ ...w, color: w.color === 'vertjaune' ? ('noir' as const) : w.color })) })) }, find = (q: Project) => checks(planOf(q)).filter((c) => /^Terre : /.test(c.text));
    expect(find(p)).toEqual([]); expect(find(bad)).toMatchObject([{ level: 'warn', color: true, ids: [p.folios[0].syms.find((s) => s.tag === 'M1')!.id] }]); expect(recolor(bad, planOf(bad)).p.folios).toEqual(p.folios);
  });
});

describe('façade et perçages', () => {
  const o = planOf(BIG.machine()), desk = at(o, '+PU1'), door = (c: Cabinet) => c.items.filter((i) => i.on === 'door');
  it('cote le dessus du pupitre, où tombent tous les trous', () => {
    const r = outline(desk, true); expect(r).toEqual({ x: 30, y: 0, w: desk.w - 60, h: 400 }); expect(outline(desk, true, true).h).toBe(desk.h); expect(door(desk).length).toBeGreaterThan(5);
    for (const i of door(desk)) { const h = holeOf(i); expect(h.round && h.x > r.x + 20 && h.x < r.x + r.w - 20 && h.y > 20 && h.y < r.h - 20, i.tag).toBe(true); expect(cutOf(i)).toBe('Ø 22,5'); }
  });
  it('écarte les boutons d’au moins 50 mm sur 40', () => {
    for (const c of everyCab(o)) { const l = door(c).map(holeOf); for (let i = 0; i < l.length; i++) for (let k = i + 1; k < l.length; k++) expect(Math.abs(l[i].x - l[k].x) >= 40 || Math.abs(l[i].y - l[k].y) >= 50, `${c.key} ${i} ${k}`).toBe(true); }
  });
  it('aligne en colonnes une façade à plusieurs rangées', () => {
    const c = at(planOf(BIG.moteurs()), '+AR1'), l = door(c).map(holeOf); expect(l.length).toBeGreaterThan(60); expect(new Set(l.map((h) => Math.round(h.x))).size).toBeLessThanOrEqual(13);
  });
  it('dessine les cotes demandées, et elles seules', () => {
    const c = at(planOf(tpl('direct')), '+AR1'), svg = (more: object) => renderToStaticMarkup(createElement('svg', null, createElement(Front, { c, ...more })));
    expect(svg({})).toContain(`>${c.h}<`); expect(svg({ dims: false })).not.toContain(`>${c.h}<`); expect(svg({})).toContain('>KM1<'); expect(svg({ tags: false })).not.toContain('>KM1<'); expect(svg({ door: true })).toContain('>S1<'); expect(svg({ door: true })).not.toContain('>KM1<');
  });
});

describe('carnets', () => {
  it('suivent un fil de bout en bout : boîte à boutons, câble, armoire', () => {
    const o = planOf(BIG.boutons()), t = termLines(o).filter((x) => x.c.key === '+AR1' && /^\+BB1/.test(x.outside)); expect(t.length).toBeGreaterThan(2); expect(new Set(t.map((x) => x.cable)).size).toBe(1);
    const k = o.links.cables.find((x) => x.id === t[0].cable)!; expect([nameOf(o, k.from), nameOf(o, k.to)].sort()).toEqual(['+AR1', '+BB1']); expect(nameOf(o, '~réseau')).toBe('Réseau');
  });
  it('retrouvent le coffret d’un symbole', () => {
    const p = BIG.boutons(), o = planOf(p), id = (tag: string) => p.folios.flatMap((f) => f.syms).find((s) => s.tag === tag)!.id; expect(placeOf(o, id('S1'))).toBe('+BB1'); expect(placeOf(o, id('KM1'))).toBe('+AR1'); expect(placeOf(o, id('M1'))).toBe('~'); expect(placeOf(o, 'inconnu')).toBe('');
  });
  it('s’ouvrent dans un tableur sans être pris pour des formules', () => {
    const p = BIG.machine(), o = planOf(p);
    for (const [s, n] of [[wiresCsv(p), wireRows(o).length], [cablesCsv(p), cableRows(o).length], [termsCsv(p), termRows(o).length]] as const) {
      expect(s.startsWith('\ufeff')).toBe(true); const l = s.slice(1).trimEnd().split('\r\n'); expect(l).toHaveLength(n + 1); const cols = l[0].split(';').length; for (const r of l) { expect(r.split(';'), r).toHaveLength(cols); expect(r).not.toMatch(/(^|;)"?([=@]|[+-](?!\d))/); }
    }
    expect(wiresCsv(p)).toContain('AR1;'); expect(bomCsv(p)).toMatch(/Coffret mural Spacial CRN/); expect(bomCsv(p)).toMatch(/Presse-étoupe/);
  });
});

describe('réglages de l’implantation', () => {
  beforeEach(() => { vi.useFakeTimers(); openProject(emptyProject('Essai')); }); afterEach(() => { vi.useRealTimers(); });
  const st = useApp.getState, now = () => st().project!;
  it('se relisent dans un fichier, les valeurs inconnues écartées', () => {
    expect(readPlan({ brand: 'legrand', size: { '+AR1': 'x', '+PU1': 3 }, pdf: false, autre: 1 })).toEqual({ brand: 'legrand', size: { '+AR1': 'x' }, pdf: false }); expect(readPlan({ brand: 'autre', pdf: true })).toEqual({}); expect(readPlan(null)).toBeUndefined(); expect(readPlan('x')).toBeUndefined();
  });
  it('ouvre et ferme la vue sans toucher au projet', () => {
    openProject(tpl('direct')); const p = now(); openPlan('+AR1', 'x'); expect(st().plan).toEqual({ at: '+AR1', pick: 'x' }); expect(st().sel).toEqual([]); closePlan(); expect(st().plan).toBeNull(); expect(now()).toBe(p);
  });
  it('impose une taille d’enveloppe, puis la rend à l’application', () => {
    openProject(tpl('direct')); const auto = at(planOf(now()), '+AR1'), big = auto.sizes[auto.sizes.length - 1]; expect(big.id).not.toBe(auto.enc!.id);
    setSize('+AR1', big.id); expect(at(planOf(now()), '+AR1').enc!.id).toBe(big.id); setSize('+AR1'); expect(at(planOf(now()), '+AR1').enc!.id).toBe(auto.enc!.id); undo(); expect(at(planOf(now()), '+AR1').enc!.id).toBe(big.id);
  });
  it('recolore en une seule étape d’annulation', () => {
    const p = tpl('direct'), bad = { ...p, folios: p.folios.map((f) => ({ ...f, wires: f.wires.map((w) => ({ ...w, color: 'bleu' as const })) })) }; openProject(bad); const before = now().folios.map((f) => f.wires.map((w) => w.color));
    colorWires(); expect(recolor(now(), planOf(now())).n).toBe(0); expect(now().folios.map((f) => f.wires.map((w) => w.color))).not.toEqual(before); undo(); expect(now().folios.map((f) => f.wires.map((w) => w.color))).toEqual(before);
    openProject(tpl('direct')); const same = now(); colorWires(); expect(now()).toBe(same);
  });
  it('donne à chaque coffret dessiné sa place dans l’implantation', () => {
    const p = frame(tpl('direct'), 'pupitre', (_, d) => /^(bp-|au-|h-)/.test(d)), key = boxKey(p.folios.flatMap((f) => f.frames).find((r) => r.box)!); expect(at(planOf(p), key).kind).toBe('pupitre');
  });
});
