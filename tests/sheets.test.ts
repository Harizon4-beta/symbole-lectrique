import { describe, expect, it } from 'vitest';
import { either, go, init, lad, on, program, rung, set, sfc, step, tr } from '../src/plc/build';
import { progSheets, TOP, type Block } from '../src/plc/sheets';
import { sheetOf } from '../src/model/sheet';
import { s7Grafcet, s7Ladder } from '../src/templates/programs';
import type { Project } from '../src/model/types';

const withParts = (...parts: ReturnType<typeof lad | typeof sfc>[]): Project => ({ ...s7Ladder(), progs: [program('A1', parts)] });
const right = (b: Block) => (b.k === 'rung' || b.k === 'sfc' ? b.x + b.l.w * b.s : b.k === 'table' ? b.x + b.cols.reduce((a, c) => a + c, 0) : b.x), low = (b: Block) => (b.k === 'rung' || b.k === 'sfc' ? b.y + b.l.h * b.s : b.k === 'table' ? b.y + 17 * (b.rows.length + 1) : b.y + 12 * b.lines.length);
const inside = (p: Project) => { const { area: a } = sheetOf(p.format); for (const s of progSheets(p)) for (const b of s.blocks) { expect(b.x).toBeGreaterThanOrEqual(a.x); expect(b.y).toBeGreaterThanOrEqual(a.y + TOP - 1); expect(right(b)).toBeLessThanOrEqual(a.x + a.w); expect(low(b)).toBeLessThanOrEqual(a.y + a.h); } };

describe('pages des programmes', () => {
  it('les modèles tiennent dans le cadre, variables comprises', () => {
    for (const p of [s7Ladder(), s7Grafcet()]) { inside(p); expect(progSheets(p).map((s) => s.head).pop()).toBe('Variables'); }
    const v = progSheets(s7Ladder()).pop()!.blocks[0];
    expect(v.k === 'table' && v.rows.find((r) => r[0] === 'I0.1')).toEqual(['I0.1', 'S1', 'Arrêt', 'S1, contact NF']);
  });
  it('un projet sans programme n’ajoute aucune page', () => { expect(progSheets({ ...s7Ladder(), progs: undefined })).toEqual([]); });
  it('quarante réseaux : aucun n’est coupé ni oublié', () => {
    const p = withParts(lad('Long', ...Array.from({ length: 40 }, (_, i) => rung(`[ I0.0 | I0.1 ] (Q0.${i % 8})`, `Titre ${i}`)))), l = progSheets(p).filter((s) => s.head === 'Long');
    inside(p); expect(l.length).toBeGreaterThan(5);
    expect(l.flatMap((s) => s.blocks.map((b) => (b.k === 'rung' ? b.title : '')))).toEqual(Array.from({ length: 40 }, (_, i) => `Titre ${i}`));
  });
  it('un très long réseau est réduit à la largeur de la page', () => inside(withParts(lad('Large', rung(`${Array.from({ length: 40 }, (_, i) => `I0.${i % 8}`).join(' ')} (Q0.0)`)))));
  it('un grand GRAFCET se coupe en colonnes : chaque étape une seule fois, chaque trait coupé des deux côtés', () => {
    for (const n of [9, 14, 30, 70]) for (const a3 of [false, true]) {
      const seq = [init(0), ...Array.from({ length: n }, (_, i) => [tr('I0.0'), step(i + 1, [on('Q0.0'), set('M10.0')], { label: `Étape ${i + 1}` })]).flat(), tr('I0.1'), go(0)];
      const p: Project = { ...withParts(sfc('Grand', ...seq)), format: a3 ? 'A3' : 'A4' }, b = progSheets(p).filter((s) => s.head === 'Grand').flatMap((s) => s.blocks);
      inside(p);
      expect(b.flatMap((x) => (x.k === 'sfc' ? x.l.steps.map((s) => s.st.n) : []))).toEqual(Array.from({ length: n + 1 }, (_, i) => i));
      const cuts = b.flatMap((x) => (x.k === 'sfc' ? x.joints.map((j) => j.n) : [])), count = new Map<number, number>();
      cuts.forEach((c) => count.set(c, (count.get(c) ?? 0) + 1));
      expect([...count.values()].every((c) => c === 2)).toBe(true);
      expect(count.size).toBe(2 * (b.length - 1)); // la suite des étapes et le retour à l'étape initiale
    }
  });
  it('des branches côte à côte passent aussi', () => {
    const branch = (k: number) => [tr(`I0.${k}`), ...Array.from({ length: 12 }, (_, i) => [step(100 * k + i, [on('Q0.0')]), tr('I0.5')]).flat()];
    inside(withParts(sfc('Choix', init(0), either(branch(1), branch(2), branch(3)), step(900), tr('I0.7'), go(0))));
  });
});
