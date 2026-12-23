import { uid } from '../model/geom';
import { steps } from './compile';
import { mapVars, parseCond, parseNum, write } from './expr';
import type { LadItem, LadSer, Part, SfcAction, SfcAnd, SfcNode, SfcOr, SfcPart, SfcSeq, SfcStep, SfcTr } from './types';

/**
 * Modification d'un GRAFCET. Une suite alterne toujours étape (ou séquences simultanées) et transition (ou choix de séquence),
 * un renvoi ne vient qu'à la fin : la règle de base est ainsi tenue par construction.
 */
interface Up { n: SfcOr | SfcAnd; b: number; at: Place }
interface Place { s: SfcSeq; i: number; up?: Up }
/** Résultat : la nouvelle suite et l'élément à sélectionner ; `null` si l'opération n'a pas de sens à cet endroit. */
export type Edit = { seq: SfcSeq; sel: string | null } | null;

export const newStep = (n: number, o: Partial<SfcStep> = {}): SfcStep => ({ k: 'step', id: uid(), n, acts: [], ...o });
export const newTr = (c = ''): SfcTr => ({ k: 'tr', id: uid(), c });
export const newAction = (k: SfcAction['k'] = 'on', o: Partial<SfcAction> = {}): SfcAction => ({ id: uid(), k, ...o });
const go = (to: number): SfcNode => ({ k: 'go', id: uid(), to });
const forks = (n: SfcNode | undefined): n is SfcOr | SfcAnd => n?.k === 'or' || n?.k === 'and';
/** Côté étape : étape ou séquences simultanées. */
const isS = (n?: SfcNode) => n?.k === 'step' || n?.k === 'and';
const isT = (n?: SfcNode) => n?.k === 'tr' || n?.k === 'or';

const copy = (s: SfcSeq): SfcSeq => s.map((n) => (forks(n) ? { ...n, b: n.b.map(copy) } : n.k === 'step' ? { ...n, acts: n.acts.map((a) => ({ ...a })) } : { ...n }));
function locate(s: SfcSeq, id: string, up?: Up): Place | undefined {
  for (let i = 0; i < s.length; i++) {
    const n = s[i];
    if (n.id === id || (n.k === 'step' && n.acts.some((a) => a.id === id))) return { s, i, ...(up ? { up } : {}) };
    if (forks(n)) for (let b = 0; b < n.b.length; b++) { const r = locate(n.b[b], id, { n, b, at: { s, i, ...(up ? { up } : {}) } }); if (r) return r; }
  }
  return undefined;
}
/** Un choix fait d'un choix ne fait qu'un, une branche seule rejoint la suite. `null` : ce qui suit ne serait plus relié à rien. */
function tidy(s: SfcSeq): SfcSeq | null {
  const out: SfcSeq = [];
  for (let i = 0; i < s.length; i++) {
    const n = s[i];
    if (!forks(n)) { out.push(n); continue; }
    const all = n.b.map(tidy);
    if (all.some((x) => !x)) return null;
    const b = (all as SfcSeq[]).filter((x) => x.length).flatMap((x) => { const o = x[0]; return x.length === 1 && forks(o) && o.k === n.k ? o.b : [x]; });
    if (b.length > 1) { out.push({ ...n, b }); continue; }
    const one = b[0] ?? [], end = one[one.length - 1];
    if (end?.k === 'go' && s[i + 1]) return null;
    out.push(...one, ...(isS(end) && isS(s[i + 1]) ? [newTr()] : []));
  }
  return out;
}
const change = (seq: SfcSeq, id: string, f: (h: Place, root: SfcSeq) => string | null | false): Edit => {
  const root = copy(seq), h = locate(root, id), sel = h ? f(h, root) : false, out = sel === false ? null : tidy(root);
  return out && sel !== false ? { seq: out, sel } : null;
};
export const findNode = (seq: SfcSeq, id: string): SfcNode | undefined => { const h = locate(seq, id); return h?.s[h.i]; };
export const findAction = (seq: SfcSeq, id: string): { step: SfcStep; act: SfcAction } | undefined => { for (const step of steps(seq)) { const act = step.acts.find((a) => a.id === id); if (act) return { step, act }; } return undefined; };
/** La fin d'une branche mène-t-elle à quelque chose ? */
const follows = (h: Place): boolean => h.i < h.s.length - 1 || (h.up?.n.k === 'or' && follows(h.up.at));

/** Étape suivante, avec sa transition. `n` : numéro de la nouvelle étape. */
export const nextStep = (seq: SfcSeq, id: string, n: number): Edit => change(seq, id, ({ s, i, up }) => {
  const at = s[i], st = newStep(n);
  if (isS(at)) s.splice(i + 1, 0, newTr(), st);
  else if (at.k === 'go') s.splice(i, 0, st, newTr());
  // Dernière transition sans suite : l'étape seule la complète.
  else if (i === s.length - 1 && !(up && follows(up.at))) s.push(st);
  else s.splice(i + 1, 0, st, newTr());
  return st.id;
});
/** Choix de séquence après une étape, ou une branche de plus au choix qui la suit. */
export const addChoice = (seq: SfcSeq, id: string, next: () => number): Edit => change(seq, id, ({ s, i, up }) => {
  const t = isS(s[i]) ? i + 1 : i, at = s[t], st = newStep(next());
  const branch = (o: Place): SfcSeq => (follows(o) ? [newTr(), st, newTr()] : [newTr(), st]);
  if (!at) {
    // Une séquence simultanée finit par une étape : le choix s'y referme aussitôt.
    const shut = up?.n.k === 'and' ? [newTr()] : [], other = newStep(next());
    s.push({ k: 'or', id: uid(), b: [[newTr(), st, ...shut], [newTr(), other, ...shut.map(() => newTr())]] }, ...shut.map(() => newStep(next())));
    return st.id;
  }
  if (at.k === 'go') return false;
  if (at.k === 'or') { at.b.push(branch({ s, i: t, ...(up ? { up } : {}) })); return st.id; }
  // La première transition d'une branche appartient déjà à un choix.
  if (t === 0 && up?.n.k === 'or') { up.n.b.splice(up.b + 1, 0, branch(up.at)); return st.id; }
  const end = s[t + 1]?.k === 'go', first = end ? [at, s[t + 1]] : [at];
  s.splice(t, first.length);
  const or: SfcOr = { k: 'or', id: uid(), b: [first] };
  s.splice(t, 0, or);
  or.b.push(branch({ s, i: t, ...(up ? { up } : {}) }));
  return st.id;
});
/** Séquence simultanée, à côté d'une étape. */
export const addParallel = (seq: SfcSeq, id: string, n: number): Edit => change(seq, id, ({ s, i, up }) => {
  const at = isT(s[i]) ? i + 1 : i, node = s[at], st = newStep(n);
  if (node?.k === 'and') node.b.push([st]);
  else if (node?.k !== 'step') return false;
  else if (at === 0 && up?.n.k === 'and') up.n.b.splice(up.b + 1, 0, [st]);
  else s[at] = { k: 'and', id: uid(), b: [[node], [st]] };
  return st.id;
});
/** Renvoi à l'étape `to`, à la fin d'une suite. Des séquences simultanées doivent d'abord se rejoindre. */
export const jump = (seq: SfcSeq, id: string, to: number): Edit => change(seq, id, ({ s, i, up }) => {
  const at = s[i];
  if (at.k === 'go') { at.to = to; return at.id; }
  if (i < s.length - 1 || up?.n.k === 'and') return false;
  const g = go(to);
  s.push(...(isS(at) ? [newTr(), g] : [g]));
  return g.id;
});
/** Une branche de choix restée ouverte rejoint les autres. */
export const rejoin = (seq: SfcSeq, id: string, next: () => number): Edit => change(seq, id, ({ s, i, up }) => {
  if (i < s.length - 1 || up?.n.k !== 'or' || !isS(s[i])) return false;
  const t = newTr();
  s.push(t);
  if (!follows(up.at)) up.at.s.push(newStep(next()));
  return t.id;
});
/** La branche qui contient l'élément rejoint les autres une étape plus bas : celles-ci passent seules par l'étape suivante. */
export const lower = (seq: SfcSeq, id: string): Edit => change(seq, id, (h) => {
  if (!h.up) return false;
  const { n, b, at } = h.up, two = at.s.slice(at.i + 1, at.i + 3), or = n.k === 'or';
  if (two.length < 2 || (or ? !isS(two[0]) || !isT(two[1]) : !isT(two[0]) || !isS(two[1]))) return false;
  const mine = n.b[b], rest = n.b.filter((x) => x !== mine), open = (x: SfcSeq) => isT(x[x.length - 1]);
  if (or && (!open(mine) || !rest.some(open) || !(at.i + 3 < at.s.length || (at.up && follows(at.up.at))))) return false;
  const other: SfcSeq = [...(rest.length > 1 ? [{ ...n, id: uid(), b: rest } as SfcNode] : rest[0]), ...two];
  at.s.splice(at.i + 1, 2);
  n.b = b ? [other, mine] : [mine, other];
  return id;
});
/** L'inverse : l'autre branche rend sa dernière étape à la suite commune. */
export const raise = (seq: SfcSeq, id: string): Edit => change(seq, id, (h) => {
  if (!h.up || h.up.n.b.length !== 2) return false;
  const { n, b, at } = h.up, o = n.b[1 - b], mine = n.b[b];
  if (o.length < 3 || o[o.length - 1].k === 'go' || (n.k === 'or' && (!isT(o[o.length - 1]) || !isT(mine[mine.length - 1])))) return false;
  at.s.splice(at.i + 1, 0, ...o.splice(o.length - 2, 2));
  return id;
});
/** Supprime un élément en gardant l'alternance : une étape part avec sa transition. */
export const removeNode = (seq: SfcSeq, id: string): Edit => {
  const a = findAction(seq, id);
  if (a) return { seq: patchStep(seq, a.step.id, { acts: a.step.acts.filter((x) => x.id !== id) }), sel: a.step.id };
  return change(seq, id, ({ s, i, up }, root) => {
    const at = s[i], next = s[i + 1], prev = s[i - 1], drop = () => { up!.n.b.splice(up!.b, 1); return null; };
    if (at.k === 'step') {
      if ([...steps(root)].length < 2) return false;
      if (up && s.every((x) => x === at || (x === prev && x.k === 'tr' && !next))) return drop();
      if (next?.k === 'tr') { s.splice(i, 2); return prev?.id ?? s[0]?.id ?? null; }
      if (next && prev?.k !== 'tr') return false;
      if (prev?.k === 'tr') { s.splice(i - 1, 2); return s[i - 2]?.id ?? null; }
      // Des séquences simultanées finissent chacune par une étape.
      if (up?.n.k === 'and') return false;
      s.splice(i, 1);
      return prev?.id ?? null;
    }
    if (at.k === 'tr') {
      if (up?.n.k === 'or' && i === 0 && (!next || next.k === 'go')) return drop();
      if (next && next.k !== 'go') return false;
      s.splice(i, 2);
      return prev?.id ?? null;
    }
    if (at.k === 'go') { s.splice(i, 1); return prev?.id ?? null; }
    return false;
  });
};
/** Supprime la branche qui contient l'élément. */
export const removeBranch = (seq: SfcSeq, id: string): Edit => change(seq, id, ({ up }) => { if (!up) return false; up.n.b.splice(up.b, 1); return null; });
export const inFork = (seq: SfcSeq, id: string) => locate(seq, id)?.up?.n.k;

const patch = (seq: SfcSeq, id: string, f: (n: SfcNode) => SfcNode): SfcSeq => seq.map((n) => (n.id === id ? f(n) : forks(n) ? { ...n, b: n.b.map((b) => patch(b, id, f)) } : n));
export const patchStep = (seq: SfcSeq, id: string, o: Partial<SfcStep>) => patch(seq, id, (n) => ({ ...n, ...o }) as SfcNode);
export const patchTr = (seq: SfcSeq, id: string, o: Partial<SfcTr>) => patch(seq, id, (n) => ({ ...n, ...o }) as SfcNode);
export const patchAction = (seq: SfcSeq, id: string, o: Partial<SfcAction>) => { const h = findAction(seq, id); return h ? patchStep(seq, h.step.id, { acts: h.step.acts.map((a) => (a.id === id ? { ...a, ...o } : a)) }) : seq; };

/* ── Numéros d'étape ── */
export const numbers = (parts: Part[]) => parts.flatMap((p) => (p.k === 'sfc' ? [...steps(p.seq)].map((s) => s.n) : []));
/** Numéros libres, à la suite de ceux de la partie. */
export function stepper(parts: Part[], part: string): () => number {
  const used = new Set(numbers(parts)), own = parts.find((p) => p.id === part);
  let n = Math.max(-1, ...(own?.k === 'sfc' ? [...steps(own.seq)].map((s) => s.n) : []));
  return () => { do n++; while (used.has(n)); used.add(n); return n; };
}
/** Nouveau GRAFCET : deux étapes en boucle, numérotées à partir de la dizaine libre. */
export function newGrafcet(parts: Part[], name: string): SfcPart {
  const top = Math.max(-1, ...numbers(parts)), n = top < 0 ? 0 : (Math.floor(top / 10) + 1) * 10;
  return { k: 'sfc', id: uid(), name, seq: [newStep(n, { init: true }), newTr(), newStep(n + 1), newTr(), go(n)] };
}
/** Change des numéros d'étape partout où ils servent : étapes, renvois, réceptivités, actions, forçages et Ladder. */
export function renumber(parts: Part[], to: Map<number, number>): Part[] {
  const num = (n: number) => to.get(n) ?? n, name = (a: string) => a.replace(/^X(\d+)/, (_, n: string) => `X${num(Number(n))}`);
  const cond = (s: string) => { const x = parseCond(s).x; return x ? write(mapVars(x, name)) : s; }, val = (s: string) => { const x = parseNum(s).x; return x ? write(mapVars(x, name)) : s; };
  const act = (a: SfcAction): SfcAction => ({ ...a, ...(a.if ? { if: cond(a.if) } : {}), ...(a.k === 'let' && a.x ? { x: val(a.x) } : {}), ...(a.k === 'force' && a.x ? { x: a.x.replace(/\d+/g, (n) => String(num(Number(n)))) } : {}) });
  const seq = (s: SfcSeq): SfcSeq => s.map((n): SfcNode => (n.k === 'step' ? { ...n, n: num(n.n), acts: n.acts.map(act) } : n.k === 'tr' ? { ...n, c: cond(n.c) } : n.k === 'go' ? { ...n, to: num(n.to) } : { ...n, b: n.b.map(seq) }));
  const item = (i: LadItem): LadItem => ({ ...i, ...(i.v ? { v: name(i.v) } : {}), ...(i.a ? { a: val(i.a) } : {}), ...(i.b ? { b: /^ct/.test(i.op) ? cond(i.b) : val(i.b) } : {}), ...(i.c ? { c: val(i.c) } : {}) });
  const net = (s: LadSer): LadSer => ({ ...s, n: s.n.map((n) => (n.k === 'it' ? item(n) : { ...n, n: n.n.map(net) })) });
  return parts.map((p) => (p.k === 'sfc' ? { ...p, seq: seq(p.seq) } : p.k === 'lad' ? { ...p, rungs: p.rungs.map((r) => ({ ...r, net: net(r.net) })) } : p));
}
