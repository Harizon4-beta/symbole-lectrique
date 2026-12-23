import { uid } from '../model/geom';
import type { LadItem, LadNode, LadOp, LadSer, Part, Program, Rung, SfcAction, SfcNode, SfcSeq } from './types';

/** Écriture courte des programmes, pour les modèles et les essais. */
const it = (op: LadOp, o: Partial<LadItem> = {}): LadItem => ({ k: 'it', id: uid(), op, ...o });
export const ser = (...n: LadNode[]): LadSer => ({ k: 'ser', id: uid(), n });

const TOK = /\{[^}]*\}|\([^)]*\)|\[|\]|\||[^\s[\]|]+/g;
/**
 * Ligne de Ladder : `S1 [ S2 | KM1 ] /S3 (KM1)`. Contacts `a`, `/a`, `↑a`, `↓a`, `!` (inversion) et `{IF a >= b}` ; bobines `(a)`, `(/a)`, `(S a)`, `(R a)` ;
 * blocs `{TON T1 5s}`, `{CTU C1 10 R=a}`, `{MOVE 5 MW100}`, `{CALC MW100 + 1 MW102}`, `{SCALE IW64 0 100 MD200}`.
 */
export function net(s: string): LadSer {
  const t = s.match(TOK) ?? [];
  let i = 0;
  const row = (): LadSer => { const n: LadNode[] = []; while (i < t.length && t[i] !== '|' && t[i] !== ']') n.push(node()); return ser(...n); };
  const node = (): LadNode => {
    const w = t[i++];
    if (w === '[') { const b = [row()]; while (t[i] === '|') { i++; b.push(row()); } i++; return { k: 'par', id: uid(), n: b }; }
    if (w === '!') return it('not');
    if (w[0] === '(') { const m = /^\((?:([SR])\s+)?(\/?)(.*)\)$/.exec(w)!; return it(m[1] === 'S' ? 'set' : m[1] === 'R' ? 'rst' : m[2] ? 'nout' : 'out', { v: m[3].trim() }); }
    if (w[0] === '{') {
      const [op, ...p] = w.slice(1, -1).trim().split(/\s+/);
      if (op === 'IF') return it('cmp', { a: p[0], f: p[1], b: p[2] });
      if (op === 'MOVE') return it('mov', { a: p[0], v: p[1] });
      if (op === 'CALC') return it('calc', { a: p[0], f: p[1], b: p[2], v: p[3] });
      if (op === 'SCALE') return it('scale', { a: p[0], b: p[1], c: p[2], v: p[3], ...(p[4] ? { f: p[4] } : {}) });
      const r = p.find((q) => q.startsWith('R='));
      return it(op.toLowerCase() as LadOp, { v: p[0], a: p[1], ...(r ? { b: r.slice(2) } : {}) });
    }
    return w[0] === '/' ? it('nc', { v: w.slice(1) }) : w[0] === '↑' ? it('p', { v: w.slice(1) }) : w[0] === '↓' ? it('n', { v: w.slice(1) }) : it('no', { v: w });
  };
  return row();
}
export const rung = (s: string, title?: string): Rung => ({ id: uid(), ...(title ? { title } : {}), net: net(s) });
export const lad = (name: string, ...rungs: Rung[]): Part => ({ k: 'lad', id: uid(), name, rungs });

type Act = Omit<SfcAction, 'id'>;
export const on = (v: string, cond?: string): Act => ({ k: 'on', v, ...(cond ? { if: cond } : {}) });
export const set = (v: string, off = false): Act => ({ k: 'set', v, ...(off ? { off } : {}) });
export const rst = (v: string, off = false): Act => ({ k: 'rst', v, ...(off ? { off } : {}) });
export const put = (v: string, x: string): Act => ({ k: 'let', v, x });
export const step = (n: number, acts: Act[] = [], o: { init?: boolean; label?: string } = {}): SfcNode => ({ k: 'step', id: uid(), n, ...o, acts: acts.map((a) => ({ id: uid(), ...a })) });
export const init = (n: number, acts: Act[] = [], label?: string) => step(n, acts, { init: true, ...(label ? { label } : {}) });
export const tr = (c: string): SfcNode => ({ k: 'tr', id: uid(), c });
export const go = (to: number): SfcNode => ({ k: 'go', id: uid(), to });
export const either = (...b: SfcSeq[]): SfcNode => ({ k: 'or', id: uid(), b });
export const both = (...b: SfcSeq[]): SfcNode => ({ k: 'and', id: uid(), b });
export const sfc = (name: string, ...seq: SfcNode[]): Part => ({ k: 'sfc', id: uid(), name, seq });
export const code = (text: string, name = 'Programme'): Part => ({ k: 'code', id: uid(), name, text });
export const program = (dev: string, parts: Part[], vars: Program['vars'] = {}): Program => ({ id: uid(), dev, parts, vars });
