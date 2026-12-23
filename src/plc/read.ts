import { cites } from './cite';
import { compile } from './compile';
import { OPS } from './ladder';
import type { PlcVar, Program } from './types';

type O = Record<string, unknown>;
const obj = (x: unknown): x is O => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x: unknown): x is string => typeof x === 'string';
const num = (x: unknown) => Number.isInteger(x) && (x as number) >= 0;
const opt = (o: O, ...k: string[]) => k.every((n) => o[n] === undefined || str(o[n]));
const list = (x: unknown, ok: (y: unknown) => boolean, least = 0) => Array.isArray(x) && x.length >= least && x.every(ok);

const ops = new Set(Object.keys(OPS)), acts = new Set(['on', 'set', 'rst', 'let', 'force', 'txt']);
const ser = (x: unknown): boolean => obj(x) && x.k === 'ser' && str(x.id) && list(x.n, node);
const node = (x: unknown): boolean => obj(x) && str(x.id) && (x.k === 'it' ? str(x.op) && ops.has(x.op) && opt(x, 'v', 'a', 'b', 'c', 'f') : x.k === 'par' && list(x.n, ser, 1));
const seq = (x: unknown): boolean => list(x, (n) => obj(n) && str(n.id) && (
  n.k === 'step' ? num(n.n) && opt(n, 'label') && list(n.acts, (a) => obj(a) && str(a.id) && str(a.k) && acts.has(a.k) && opt(a, 'v', 'x', 'if'))
    : n.k === 'tr' ? str(n.c) && opt(n, 'label') : n.k === 'go' ? num(n.to) : (n.k === 'or' || n.k === 'and') && list(n.b, seq, 1)));
const part = (x: unknown): boolean => obj(x) && str(x.id) && str(x.name) && (
  x.k === 'lad' ? list(x.rungs, (r) => obj(r) && str(r.id) && opt(r, 'title') && ser(r.net)) : x.k === 'sfc' ? seq(x.seq) : x.k === 'code' && str(x.text));

/**
 * Programmes d'un fichier projet dont la structure est intacte. Un fichier abîmé, ou écrit par une version plus récente, ne doit pas empêcher d'ouvrir le schéma.
 */
export function readPrograms(x: unknown): Program[] {
  const seen = new Set<string>();
  return (Array.isArray(x) ? x : []).flatMap((g: unknown): Program[] => {
    if (!obj(g) || !str(g.id) || seen.has(g.id) || !str(g.dev) || !list(g.parts, part, 1)) return [];
    const vars = Object.fromEntries(Object.entries(obj(g.vars) ? g.vars : {}).flatMap(([a, v]) => (obj(v) && opt(v, 'n', 'c') ? [[a, { ...(v.n ? { n: v.n } : {}), ...(v.c ? { c: v.c } : {}), ...(v.up === true ? { up: true } : {}) } as PlcVar]] : [])));
    const p: Program = { id: g.id, dev: g.dev, parts: g.parts as Program['parts'], vars };
    if (new Set(p.parts.map((y) => y.id)).size < p.parts.length) return [];
    try { compile(p); cites(p); } catch { return []; }
    seen.add(p.id);
    return [p];
  });
}
