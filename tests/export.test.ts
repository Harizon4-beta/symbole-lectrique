import fs from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Drawing } from '../src/core/types';
import { to3MF, toSTL, weld } from '../src/export/mesh';
import { toPDF } from '../src/export/pdf';
import { autoDims, autoScale, buildSheet } from '../src/export/sheet';
import type { Engine } from '../src/kernel/engine';
import { bracket, makeEngine } from './helpers/build';

let E: Engine; const out = process.env.OUT; const save = (n: string, d: Uint8Array) => { if (out) fs.writeFileSync(`${out}/${n}`, d); };
beforeAll(async () => { E = await makeEngine(); const r = E.rebuild(bracket(E)); expect(r.feats.filter(f => f.error || f.warning)).toEqual([]); });

describe('exports', () => {
  it('maillage étanche : chaque arête partagée par exactement deux triangles', () => {
    const m = E.exportMesh(0.02, 0.1), w = weld(m, true); expect(w.length).toBe(1); const n = new Map<string, number>(); const { t, v } = w[0];
    for (let i = 0; i < t.length; i += 3) for (let j = 0; j < 3; j++) { const k = t[i + j] + '>' + t[i + (j + 1) % 3]; n.set(k, (n.get(k) ?? 0) + 1); }
    for (const [k, c] of n) { expect(c).toBe(1); const [a, b] = k.split('>'); expect(n.get(`${b}>${a}`)).toBe(1); }
    let vol = 0; for (let i = 0; i < t.length; i += 3) { const p = [0, 1, 2].map(j => v.slice(t[i + j] * 3, t[i + j] * 3 + 3)); vol += (p[0][0] * (p[1][1] * p[2][2] - p[1][2] * p[2][1]) - p[0][1] * (p[1][0] * p[2][2] - p[1][2] * p[2][0]) + p[0][2] * (p[1][0] * p[2][1] - p[1][1] * p[2][0])) / 6; }
    expect(vol / E.mass().volume).toBeCloseTo(1, 3); save('eq.stl', toSTL(m, true)); const z = to3MF(m, 'Équerre <test>', '#ff8800', true); save('eq.3mf', z); expect(strFromU8(unzipSync(z)['3D/3dmodel.model'])).toContain('unit="millimeter"');
  });
  it('mise en plan PDF', () => {
    const v = E.project(['front', 'top', 'left', 'iso']); const d: Drawing = { format: 'A4', scale: 0, hidden: true, iso: true, title: 'Équerre de fixation', author: 'Atelier', number: 'EQ-001', date: '25/12/2026', note: 'Ébavurer. Congés non cotés R5.', tolerance: 'ISO 2768-m', dims: [], autoDone: true };
    let i = 0; d.dims = autoDims(v, autoScale(d, v), () => 'd' + ++i); const s = buildSheet(d, v, { material: 'PLA', mass: 26.4 }); expect(s.scale).toBe(1); const p = toPDF(s, d.title); save('eq.pdf', p); expect(strFromU8(p.slice(0, 8), true)).toBe('%PDF-1.4');
    save('eq.step', E.exportStep('Équerre'));
  });
});
