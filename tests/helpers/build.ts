import fs from 'node:fs';
import init from 'replicad-opencascadejs';
import { newFeature } from '../../src/core/defaults';
import type { Ent, Feature, PlaneRef, Sketch } from '../../src/core/types';
import { Engine } from '../../src/kernel/engine';

export async function makeEngine() {
  const wasmBinary = fs.readFileSync(new URL('../../node_modules/replicad-opencascadejs/dist/replicad_single.wasm', import.meta.url));
  return new Engine(await init({ wasmBinary, print: () => {}, printErr: () => {} } as any));
}
/** Petit constructeur d'esquisses pour les tests. */
export class B {
  s: Sketch = { pts: { O: { x: 0, y: 0 } }, ents: [], cons: [], n: 0 };
  p(x: number, y: number) { const id = 'p' + ++this.s.n; this.s.pts[id] = { x, y }; return id; }
  e(e: any) { const id = 'e' + ++this.s.n; this.s.ents.push({ id, ...e } as Ent); return id; }
  rect(x: number, y: number, w: number, h: number) { const q = [this.p(x, y), this.p(x + w, y), this.p(x + w, y + h), this.p(x, y + h)]; q.forEach((a, i) => this.e({ t: 'line', a, b: q[(i + 1) % 4] })); return this; }
  circ(x: number, y: number, r: number) { this.e({ t: 'circle', o: this.p(x, y), r }); return this; }
  pt(x: number, y: number) { this.e({ t: 'point', p: this.p(x, y) }); return this; }
}
export const sk = (id: string, s: Sketch, plane: PlaneRef = { k: 'std', p: 'top' }) => newFeature('sketch', id, id, { sk: s, plane });
/** Équerre percée avec congés : pièce de référence. */
export function bracket(E: Engine): Feature[] {
  const f: Feature[] = [sk('S1', (() => { const b = new B(); const p = [[0, 0], [60, 0], [60, 8], [8, 8], [8, 40], [0, 40]].map(q => b.p(q[0], q[1])); p.forEach((a, i) => b.e({ t: 'line', a, b: p[(i + 1) % 6] })); return b.s; })(), { k: 'std', p: 'front' }), newFeature('extrude', 'E1', 'Base', { sketch: 'S1', depth: 30 })];
  let r = E.rebuild(f); const face = (y: number) => { const m = r.mesh!.faces.find(x => x.t === 'plane' && x.nrm![1] > 0.9 && Math.abs(x.p[1] - y) < 1e-6)!; return { k: 'face' as const, ref: { n: m.n, p: m.p } }; };
  f.push(sk('S2', new B().pt(22, -15).pt(46, -15).s, face(8)), newFeature('hole', 'H1', 'Perçage', { sketch: 'S2', kind: 'csink', dia: 5.5, csDia: 11.5 })); r = E.rebuild(f);
  const e = r.mesh!.edges.filter(e => e.t === 'line' && Math.abs(e.m[0] - 8) < 1e-6 && Math.abs(e.m[1] - 8) < 1e-6).map(e => ({ f: e.f, m: e.m })); f.push(newFeature('fillet', 'F1', 'Congé', { radius: 5, edges: e })); return f;
}
/** volume du maillage : positif et égal au volume exact seulement s'il est fermé et bien orienté */
export const meshVol = (m: any) => { let v = 0; const p = m.pos, I = m.idx; for (let i = 0; i < I.length; i += 3) { const [a, b, c] = [I[i] * 3, I[i + 1] * 3, I[i + 2] * 3]; v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]); } return v / 6; };
/** nombre d’arêtes ouvertes ou mal orientées */
export const watertight = (m: any) => { const key = (i: number) => [0, 1, 2].map(k => Math.round(m.pos[i * 3 + k] * 2e3)).join(); const id = new Map<string, number>(); const V = Array.from({ length: m.pos.length / 3 }, (_, i) => { const k = key(i); if (!id.has(k)) id.set(k, id.size); return id.get(k)!; }); const e = new Map<string, number>(); for (let i = 0; i < m.idx.length; i += 3) { const t = [0, 1, 2].map(k => V[m.idx[i + k]]); if (new Set(t).size < 3) continue; for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3]; const s = a < b ? 1 : -1, n = a < b ? `${a},${b}` : `${b},${a}`; e.set(n, (e.get(n) ?? 0) + s); } } return [...e.values()].filter(x => x !== 0).length; };
