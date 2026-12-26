// Texte gravé et en relief.
import { expect, it } from 'vitest';
import { newFeature } from '../src/core/defaults';
import { flat, FONTS, type FontId, layoutText, loadFont } from '../src/core/text';
import type { V2 } from '../src/core/types';
import { B, makeEngine, sk, watertight } from './helpers/build';

const area = (p: V2[]) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2);
const spec = { text: 'Équerre n°3', size: 7, align: 'center' as const, spacing: 0, mirror: false };
const ink = (L: ReturnType<typeof layoutText>) => L.shapes.reduce((s, x) => s + area(flat(x.outer, 200)) - x.holes.reduce((t, h) => t + area(flat(h, 200)), 0), 0);

it('mise en forme : hauteur des capitales, accents, alignement, miroir', async () => {
  for (const id of Object.keys(FONTS) as FontId[]) {
    const f = await loadFont(id); const H = layoutText(f, { ...spec, text: 'H' }); expect(H.max[1] - H.min[1], id).toBeGreaterThan(6.6); expect(H.max[1] - H.min[1], id).toBeLessThan(id === 'manuscrite' ? 8 : 7.4); expect(layoutText(f, { ...spec, text: 'éèàùçÉœ&!?€' }).missing, id).toEqual([]);
    const L = layoutText(f, { ...spec, align: 'left' }), R = layoutText(f, { ...spec, align: 'right' }), M = layoutText(f, { ...spec, align: 'left', mirror: true }); expect(L.min[0]).toBeGreaterThan(-1.5); expect(R.max[0]).toBeLessThan(1.5); expect(M.max[0]).toBeCloseTo(-L.min[0], 6); expect(ink(M)).toBeCloseTo(ink(L), 6);
  }
  const f = await loadFont('droite-gras'); expect(layoutText(f, { ...spec, text: 'A漢' }).missing).toEqual(['漢']); expect(layoutText(f, { ...spec, text: 'B' }).shapes[0].holes).toHaveLength(2); expect(layoutText(f, { ...spec, text: 'A\nB' }).shapes).toHaveLength(2);
});
it('gravure et relief : volume exact, maillage étanche', async () => {
  const E = await makeEngine(); const base: any[] = [sk('S1', new B().rect(-40, -12, 80, 24).s), newFeature('extrude', 'E1', 'b', { sketch: 'S1', depth: 5 })]; let r = E.rebuild(base); const t = r.mesh!.faces.find(x => x.n === 'E1:end')!; const v0 = E.mass().volume;
  for (const [font, op, mirror] of [['droite-gras', 'cut', false], ['droite-gras', 'boss', true], ['manuscrite', 'cut', false]] as const) {
    const f = [...base, newFeature('text', 'T', 't', { op, mirror, angle: 10, plane: { k: 'face', ref: { n: t.n, p: t.p } }, text: spec.text, font, size: 7, depth: 0.6 })]; await E.prepare(f); r = E.rebuild(f); expect(r.feats[2].error).toBeUndefined(); expect(r.feats[2].warning).toBeUndefined();
    const A = ink(layoutText(await loadFont(font), { ...spec, mirror })), dv = (E.mass().volume - v0) * (op === 'cut' ? -1 : 1); expect(E.mass().solids).toBe(1); if (font === 'manuscrite') { expect(dv).toBeLessThan(A * 0.6 * 1.001); expect(dv).toBeGreaterThan(A * 0.6 * 0.9); } else expect(Math.abs(dv / (A * 0.6) - 1)).toBeLessThan(1e-3); expect(watertight(E.exportMesh(0.03, 0.17))).toBe(0);
  }
});
it('messages : texte vide, pas de matière, aperçu rapide', async () => {
  const E = await makeEngine(); const T = (o: any) => newFeature('text', 'T', 't', { plane: { k: 'std', p: 'top' }, ...o }); const f = [T({ op: 'boss', text: 'OK' })]; await E.prepare(f); let r = E.rebuild(f); expect(r.feats[0].error).toBeUndefined(); expect(E.mass().solids).toBe(2);
  expect(E.rebuild([T({ op: 'cut' })]).feats[0].error).toMatch(/pas de matière/); expect(E.rebuild([T({ op: 'boss', text: '  ' })]).feats[0].error).toMatch(/Tapez/); r = E.rebuild(f, { preview: 'T', draft: true }); expect(r.tool!.mesh.solids).toBe(2);
});
