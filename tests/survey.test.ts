// Relevé de surface : aires, périmètres, plan et DXF ; saisie en mètres.
import { expect, it } from 'vitest';
import { evalExpr } from '../src/core/expr';
import { fmtArea, fmtLen, survey, surveySheet, toDXF } from '../src/export/survey';
import { B } from './helpers/build';

const room = () => { const b = new B(); const p = [[0, 0], [5000, 0], [5000, 2000], [3000, 2000], [3000, 4000], [0, 4000]].map(q => b.p(q[0], q[1])); p.forEach((a, i) => b.e({ t: 'line', a, b: p[(i + 1) % 6] })); return b; };
it('saisie en m, cm et mm', () => { expect(evalExpr('4,253m')).toBeCloseTo(4253, 9); expect(evalExpr('4m+25cm')).toBe(4250); expect(evalExpr('12mm×2')).toBe(24); expect(evalExpr('2×1,5m')).toBe(3000); expect(evalExpr('m')).toBeNull(); expect(evalExpr('12,5')).toBe(12.5); });
it('pièce en L avec poteau rond', () => {
  const b = room(); b.circ(1500, 2000, 200); const S = survey(b.s); expect(S.zones).toHaveLength(1); expect(S.area).toBeCloseTo(16e6 - Math.PI * 4e4, 3); expect(S.perim).toBeCloseTo(18000 + 2 * Math.PI * 200, 6); expect(fmtArea(S.area)).toBe('15,87 m²'); expect(fmtLen(18000)).toBe('18 m'); expect(S.open).toHaveLength(0);
  const sh = surveySheet(b.s, { title: 'Local', author: '', date: '', format: 'A4', all: true }); const t = sh.items.flatMap(i => i.t === 'text' ? [i.s] : []); expect(sh.scale).toBeCloseTo(1 / 50); for (const x of ['5000', '4000', '2000', '3000', '15,87 m²', 'Surface totale', '1:50']) expect(t).toContain(x);
  for (const i of sh.items) if (i.t === 'path') for (const c of i.d) if (c.length > 1) { const [x, y] = c.slice(-2) as number[]; expect(x).toBeGreaterThan(4); expect(x).toBeLessThan(293); expect(y).toBeGreaterThan(4); expect(y).toBeLessThan(206); }
});
it('deux zones mitoyennes, contour ouvert signalé', () => { const b = room(); const p = b.s.pts; const m = [b.p(3000, 0), b.p(3000, 2000)]; expect(p[m[0]]).toBeDefined(); b.e({ t: 'line', a: m[0], b: m[1] }); const S = survey(b.s); expect(S.zones.map(z => Math.round(z.area))).toEqual([12e6, 4e6]); b.e({ t: 'line', a: b.p(9000, 0), b: b.p(9500, 0) }); expect(survey(b.s).open.length).toBe(2); });
it('DXF : traits, cercle, unités', () => { const b = room(); b.circ(1500, 2000, 200); const d = new TextDecoder().decode(toDXF(b.s)); expect(d.match(/\r\nLINE\r\n/g)).toHaveLength(6); expect(d.match(/\r\nCIRCLE\r\n/g)).toHaveLength(1); expect(d.endsWith('EOF\r\n')).toBe(true); });
