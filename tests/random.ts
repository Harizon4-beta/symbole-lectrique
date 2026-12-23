import { both, either, go, init, lad, on, put, rst, rung, set, sfc, step, tr } from '../src/plc/build';
import { compile } from '../src/plc/compile';
import type { Part, SfcNode } from '../src/plc/types';

/** Hasard reproductible. */
export function dice(seed: number) {
  let a = seed >>> 0;
  const r = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { r, n: (k: number) => Math.floor(r() * k), of: <T>(l: readonly T[]): T => l[Math.floor(r() * l.length)], p: (x: number) => r() < x };
}
type Dice = ReturnType<typeof dice>;
/** Adresses à employer. `num`, `put` : nombres à lire et à écrire. */
export interface Space { ins: string[]; outs: string[]; bits: string[]; num: string[]; put: string[] }
export const S7: Space = { ins: ['I0.0', 'I0.1', 'I0.2', 'I0.3'], outs: ['Q0.0', 'Q0.1', 'Q0.2', 'Q0.3', 'Q0.4'], bits: ['M10.0', 'M10.1', 'M10.2'], num: ['IW64', 'MW100', 'MW102', 'MD200'], put: ['MW100', 'MW102', 'MD200'] };
export const UNO: Space = { ins: ['D2', 'D3', 'D4', 'A2'], outs: ['D7', 'D8', 'D12', 'D13'], bits: ['M10.0', 'M10.1', 'M10.2'], num: ['A0', 'MW100', 'MW102', 'MD200'], put: ['MW100', 'MW102', 'MD200', 'D5', 'D6'] };

/** Programme au hasard, sans faute : un Ladder et un GRAFCET qui se lisent l'un l'autre. */
export function randomParts(d: Dice, z: Space): Part[] {
  for (;;) { const parts = attempt(d, z); if (!compile({ parts }).faults.length) return parts; }
}
function attempt(d: Dice, z: Space): Part[] {
  const nT = 1 + d.n(3), nC = 1 + d.n(2), nX = 3 + d.n(6), ms = () => `${10 * (1 + d.n(30))}ms`;
  const bit = () => d.of([...z.ins, ...z.ins, ...z.outs, ...z.bits, ...Array.from({ length: nT }, (_, i) => `T${i + 1}`), ...Array.from({ length: nC }, (_, i) => `C${i + 1}`), ...Array.from({ length: nX }, (_, i) => `X${i}`)]);
  const lit = () => d.of(['0', '1', '-1', '3', '7', '10', '100', '1000', '27648', '32767', '-32768', '40000', '2,5', '0,1', '-3,25']);
  const int = () => (d.p(0.6) ? d.of([...z.num.filter((a) => a !== 'MD200'), 'C1']) : d.of(['2', '3', '-5', '17', '300']));
  const num = () => (d.p(0.65) ? d.of([...z.num, 'C1']) : lit());
  const calc = (k = 2): string => (k && d.p(0.55) ? (d.p(0.15) ? `(${int()}mod ${int()})` : `(${calc(k - 1)}${d.of(['+', '-', '*', '/'])}${calc(k - 1)})`) : num());
  const cmp = () => (d.p(0.2) ? `${d.p(0.5) ? `T${1 + d.n(nT)}.ET` : `X${d.n(nX)}.T`} ${d.of(['>=', '<', '>'])} ${ms()}` : `${calc(1)} ${d.of(['=', '<>', '<', '>', '<=', '>='])} ${calc(1)}`).replace(/mod /g, 'mod ');
  const cond = (k = 2): string => {
    const x = d.r();
    if (!k || x < 0.4) return `${d.p(0.3) ? '/' : ''}${bit()}`;
    if (x < 0.5) return `${d.of(['↑', '↓'])}${bit()}`;
    if (x < 0.6) return `[${cmp()}]`;
    if (x < 0.7) return `${ms()}/${bit()}${d.p(0.4) ? `/${ms()}` : ''}`;
    if (x < 0.74) return `/(${cond(k - 1)})`;
    return `(${cond(k - 1)} ${d.of(['.', '+'])} ${cond(k - 1)})`;
  };
  const contact = () => { const x = d.r(); return x < 0.7 ? `${d.of(['', '', '/'])}${bit()}` : x < 0.82 ? `${d.of(['↑', '↓'])}${bit()}` : x < 0.88 ? '!' : `{IF ${num()} ${d.of(['=', '<>', '<', '>', '<=', '>='])} ${num()}}`; };
  const row = (k: number): string => Array.from({ length: 1 + d.n(3) }, () => (k && d.p(0.3) ? `[ ${row(k - 1)} | ${row(k - 1)}${d.p(0.3) ? ` | ${row(0)}` : ''} ]` : contact())).join(' ');
  const coil = () => { const x = d.r(), v = d.of([...z.outs, ...z.bits]); return x < 0.6 ? `(${v})` : x < 0.7 ? `(/${v})` : `(${d.of(['S', 'R'])} ${v})`; };
  const math = () => (d.p(0.15) ? `{SCALE ${int()} ${d.of(['0', '-50', 'MW100'])} ${d.of(['100', '10', '200'])} ${d.of(z.put)}}` : `{CALC ${calc(1)} ${d.of(['+', '-', '*', '/'])} ${calc(1)} ${d.of(z.put)}}`).replace(/mod /g, 'mod');
  const boxes = [...Array.from({ length: nT }, (_, i) => `{${d.of(['TON', 'TOF', 'TP'])} T${i + 1} ${d.p(0.2) ? 'MW102' : ms()}}`), ...Array.from({ length: nC }, (_, i) => `{${d.of(['CTU', 'CTD'])} C${i + 1} ${d.p(0.2) ? 'MW102' : 1 + d.n(5)}${d.p(0.7) ? ` R=${d.p(0.5) ? bit() : `↑${bit()}`}` : ''}}`)];
  const rungs = boxes.map((b) => `${row(1)} ${b}${d.p(0.8) ? ` ${coil()}` : ''}`);
  for (let i = 3 + d.n(5); i; i--) rungs.splice(d.n(rungs.length + 1), 0, `${row(2)} ${d.p(0.35) ? `${math()}${d.p(0.4) ? ` ${coil()}` : ''}` : d.p(0.25) ? `[ ${coil()} | ${contact()} ${coil()} ]` : coil()}`);
  // Le mot « mod » a besoin d'espaces : les jetons des lignes n'en ont pas.
  const ladder = lad('Suite', ...rungs.filter((r) => !/mod/.test(r)).map((r, i) => rung(r, d.p(0.4) ? `Ligne ${i + 1}` : undefined)));

  let n = 0;
  const acts = () => Array.from({ length: d.n(3) }, () => { const x = d.r(), v = d.of([...z.outs, ...z.bits]); return x < 0.5 ? on(v, d.p(0.4) ? cond(1) : undefined) : x < 0.65 ? set(v, d.p(0.3)) : x < 0.8 ? rst(v, d.p(0.3)) : put(d.of(z.put), calc(2)); });
  const one = () => step(n++, acts());
  const seq: SfcNode[] = [init(n++, acts())];
  while (n < nX) {
    const left = nX - n;
    if (left >= 3 && d.p(0.3)) seq.push(either([tr(cond()), one(), tr(cond())], [tr(cond()), one(), tr(cond())]), one());
    else if (left >= 4 && d.p(0.4)) seq.push(tr(cond()), both([one(), tr(cond()), one()], [one()]), tr(cond()), one());
    else seq.push(tr(cond()), one());
  }
  const graph = sfc('Séquence', ...seq, tr(cond()), go(0));
  return d.p(0.5) ? [ladder, graph] : [graph, ladder];
}
