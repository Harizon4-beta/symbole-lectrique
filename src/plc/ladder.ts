import { uid } from '../model/geom';
import type { LadItem, LadNode, LadOp, LadPar, LadSer, Rung } from './types';

/** Ce qu'attend un champ : bit lu ou écrit, nombre lu, mot écrit, durée, temporisation, compteur, condition, comparaison, opération, pleine échelle d'une voie. */
export type Want = 'bit' | 'coil' | 'num' | 'dest' | 'time' | 'timer' | 'counter' | 'cond' | 'cmp' | 'ari' | 'full';
export type Slot = 'v' | 'a' | 'b' | 'c' | 'f';
export interface FieldDef { k: Slot; l: string; want: Want; /** peut rester vide */ opt?: boolean }
interface OpDef {
  name: string;
  /** contact : laisse passer le courant ou non ; bobine : reçoit le courant ; bloc : temporisation ou compteur ; calcul : s'exécute quand le courant arrive */
  kind: 'contact' | 'coil' | 'box' | 'calc';
  /** signe dessiné entre les traits d'un contact ou d'une bobine, titre d'un bloc */
  sign: string;
  fields: FieldDef[];
}
const V = (l: string, want: Want): FieldDef => ({ k: 'v', l, want });
const tim = (name: string, sign: string): OpDef => ({ name, kind: 'box', sign, fields: [V('Temporisation', 'timer'), { k: 'a', l: 'Durée', want: 'time' }] });
const cnt = (name: string, sign: string, r: string): OpDef => ({ name, kind: 'box', sign, fields: [V('Compteur', 'counter'), { k: 'a', l: 'Valeur à atteindre', want: 'num' }, { k: 'b', l: r, want: 'cond', opt: true }] });
/** Éléments du Ladder et leurs champs, dans l'ordre où on les remplit. */
export const OPS: Record<LadOp, OpDef> = {
  no: { name: 'Contact à fermeture (NO)', kind: 'contact', sign: '', fields: [V('Variable', 'bit')] },
  nc: { name: 'Contact à ouverture (NF)', kind: 'contact', sign: '/', fields: [V('Variable', 'bit')] },
  p: { name: 'Front montant', kind: 'contact', sign: 'P', fields: [V('Variable', 'bit')] },
  n: { name: 'Front descendant', kind: 'contact', sign: 'N', fields: [V('Variable', 'bit')] },
  not: { name: 'Inversion du courant', kind: 'contact', sign: 'NOT', fields: [] },
  cmp: { name: 'Comparaison', kind: 'contact', sign: '=', fields: [{ k: 'a', l: 'Valeur', want: 'num' }, { k: 'f', l: 'Comparaison', want: 'cmp' }, { k: 'b', l: 'Comparée à', want: 'num' }] },
  out: { name: 'Bobine', kind: 'coil', sign: '', fields: [V('Variable', 'coil')] },
  nout: { name: 'Bobine inversée', kind: 'coil', sign: '/', fields: [V('Variable', 'coil')] },
  set: { name: 'Mise à 1', kind: 'coil', sign: 'S', fields: [V('Variable', 'coil')] },
  rst: { name: 'Mise à 0', kind: 'coil', sign: 'R', fields: [V('Variable', 'coil')] },
  ton: tim('Retard à la montée', 'TON'), tof: tim('Retard à la retombée', 'TOF'), tp: tim('Impulsion', 'TP'),
  ctu: cnt('Compteur', 'CTU', 'Remise à zéro'), ctd: cnt('Décompteur', 'CTD', 'Chargement'),
  mov: { name: 'Copie', kind: 'calc', sign: 'MOVE', fields: [{ k: 'a', l: 'Valeur', want: 'num' }, V('Copiée dans', 'dest')] },
  calc: { name: 'Calcul', kind: 'calc', sign: 'CALC', fields: [{ k: 'a', l: 'Premier nombre', want: 'num' }, { k: 'f', l: 'Opération', want: 'ari' }, { k: 'b', l: 'Second nombre', want: 'num' }, V('Résultat', 'dest')] },
  scale: { name: 'Mise à l’échelle', kind: 'calc', sign: 'ÉCHELLE', fields: [{ k: 'a', l: 'Entrée analogique', want: 'num' }, { k: 'b', l: 'Valeur au minimum', want: 'num' }, { k: 'c', l: 'Valeur au maximum', want: 'num' }, V('Résultat', 'dest'), { k: 'f', l: 'Pleine échelle de l’entrée', want: 'full', opt: true }] },
};
export const COMPARE = ['=', '<>', '>', '>=', '<', '<='] as const;
export const CALC = ['+', '-', '*', '/', 'mod'] as const;
/** Élément placé en bout de ligne : bobine ou calcul. */
export const isOutput = (op: LadOp) => OPS[op].kind === 'coil' || OPS[op].kind === 'calc';
/** Premier champ encore vide. */
export const missing = (it: LadItem) => OPS[it.op].fields.find((f) => !f.opt && f.want !== 'cmp' && f.want !== 'ari' && !it[f.k]?.trim());
export const newItem = (op: LadOp, o: Partial<LadItem> = {}): LadItem => ({ k: 'it', id: uid(), op, ...(op === 'cmp' ? { f: '>=' } : op === 'calc' ? { f: '+' } : {}), ...o });
export const newRung = (title?: string): Rung => ({ id: uid(), ...(title ? { title } : {}), net: { k: 'ser', id: uid(), n: [] } });

/** Point d'insertion : entre deux éléments d'une suite, ou nouvelle branche sous les éléments `a` à `b` d'une même suite. */
export type Caret = { k: 'gap'; ser: string; i: number } | { k: 'under'; a: string; b: string };
/** Place d'un élément : sa suite, son rang, et la branche qui contient cette suite. */
interface Spot { s: LadSer; i: number; up?: Up }
interface Up { p: LadPar; b: number; at: Spot }

const copy = (s: LadSer): LadSer => ({ ...s, n: s.n.map((n) => (n.k === 'it' ? { ...n } : { ...n, n: n.n.map(copy) })) });
function locate(s: LadSer, id: string, up?: Up): Spot | undefined {
  for (let i = 0; i < s.n.length; i++) {
    const n = s.n[i];
    if (n.id === id) return { s, i, ...(up ? { up } : {}) };
    if (n.k === 'par') for (let b = 0; b < n.n.length; b++) { const r = locate(n.n[b], id, { p: n, b, at: { s, i, ...(up ? { up } : {}) } }); if (r) return r; }
  }
  return undefined;
}
/** Suite d'après son identifiant, et la branche qui la contient. */
function series(s: LadSer, id: string, up?: Up): { s: LadSer; up?: Up } | undefined {
  if (s.id === id) return { s, ...(up ? { up } : {}) };
  for (let i = 0; i < s.n.length; i++) { const n = s.n[i]; if (n.k === 'par') for (let b = 0; b < n.n.length; b++) { const r = series(n.n[b], id, { p: n, b, at: { s, i, ...(up ? { up } : {}) } }); if (r) return r; } }
  return undefined;
}
/** Remet la ligne en ordre : plus de branche vide, de branche seule, ni de parallèle fait d'un parallèle. */
export function tidy(s: LadSer): LadSer {
  return {
    ...s, n: s.n.flatMap((n): LadNode[] => {
      if (n.k === 'it') return [n];
      const b = n.n.map(tidy).filter((x) => x.n.length).flatMap((x) => (x.n.length === 1 && x.n[0].k === 'par' ? x.n[0].n : [x]));
      return b.length > 1 ? [{ ...n, n: b }] : b[0]?.n ?? [];
    }),
  };
}
const change = (net: LadSer, f: (s: LadSer) => boolean | void): LadSer | null => { const c = copy(net); return f(c) === false ? null : tidy(c); };

export const findItem = (net: LadSer, id: string): LadItem | undefined => { const h = locate(net, id), n = h?.s.n[h.i]; return n?.k === 'it' ? n : undefined; };
const outputs = (n: LadNode): boolean => (n.k === 'it' ? isOutput(n.op) : n.n.some((b) => b.n.some(outputs)));
/** Finit-il la ligne : bobine, calcul, ou branches qui en portent ? */
const ends = (n: LadNode | undefined): n is LadNode => !!n && outputs(n);
const last = (s: LadSer): LadNode | undefined => s.n[s.n.length - 1];
const gap = (s: LadSer, i: number): Caret => ({ k: 'gap', ser: s.id, i });

export function validCaret(net: LadSer, c: Caret): boolean {
  if (c.k === 'gap') { const s = series(net, c.ser)?.s; return !!s && c.i <= s.n.length; }
  const a = locate(net, c.a), b = locate(net, c.b);
  return !!a && !!b && a.s === b.s && a.i <= b.i;
}
/** Suite au bout de laquelle va une bobine : la branche où l'on est si elle fait partie d'un groupe de bobines, sinon la ligne. */
function home(net: LadSer, at?: { s: LadSer; up?: Up }): LadSer {
  for (let q = at; q?.up; q = q.up.at) if (last(q.up.at.s) === q.up.p && outputs(q.up.p) && q.up.p.n[q.up.b] === q.s) return q.s;
  return net;
}
/** Où insérer un élément : à l'endroit choisi, après l'élément sélectionné, ou à la suite de la ligne. Une bobine va toujours au bout. */
export function caretFor(net: LadSer, op: LadOp, at: string | Caret | null): Caret {
  const c = at && typeof at === 'object' && validCaret(net, at) ? at : undefined, id = typeof at === 'string' ? at : c?.k === 'under' ? c.a : undefined, hit = id ? locate(net, id) : undefined, n = hit?.s.n[hit.i];
  if (isOutput(op)) {
    if (n && ends(n)) return c ?? { k: 'under', a: n.id, b: n.id };
    const s = home(net, hit ?? (c?.k === 'gap' ? series(net, c.ser) : undefined)), l = last(s);
    return ends(l) ? { k: 'under', a: l.id, b: l.id } : gap(s, s.n.length);
  }
  if (c) return c;
  if (!hit) return gap(net, ends(last(net)) ? net.n.length - 1 : net.n.length);
  return gap(hit.s, ends(n) ? hit.i : hit.i + 1);
}
export function insert(net: LadSer, c: Caret, node: LadNode): LadSer {
  return change(net, (r) => {
    if (c.k === 'gap') { series(r, c.ser)?.s.n.splice(c.i, 0, node); return; }
    const a = locate(r, c.a), b = locate(r, c.b);
    if (!a || !b || a.s !== b.s) return;
    const fresh: LadSer = { k: 'ser', id: uid(), n: [node] }, only = a.i === b.i ? a.s.n[a.i] : undefined;
    if (only?.k === 'par') only.n.push(fresh);
    // Toute la branche est couverte : la nouvelle prend place juste dessous.
    else if (a.up && a.i === 0 && b.i === a.s.n.length - 1) a.up.p.n.splice(a.up.b + 1, 0, fresh);
    else a.s.n.splice(a.i, b.i - a.i + 1, { k: 'par', id: uid(), n: [{ k: 'ser', id: uid(), n: a.s.n.slice(a.i, b.i + 1) }, fresh] });
  })!;
}
export const patchItem = (net: LadSer, id: string, patch: Partial<LadItem>): LadSer => change(net, (r) => { const h = locate(r, id), n = h?.s.n[h.i]; if (h && n?.k === 'it') h.s.n[h.i] = { ...n, ...patch }; })!;
/** Supprime un élément. `at` : ce qu'il reste de sa place. */
export function removeItem(net: LadSer, id: string): { net: LadSer; at: Caret | null } {
  const h = locate(net, id);
  if (!h) return { net, at: null };
  const out = change(net, (r) => { const q = locate(r, id)!; q.s.n.splice(q.i, 1); })!, at = gap(h.s, h.i);
  return { net: out, at: validCaret(out, at) ? at : null };
}
/** Échange un élément avec son voisin, dans sa branche. */
export function moveItem(net: LadSer, id: string, d: -1 | 1): LadSer | null {
  return change(net, (r) => {
    const h = locate(r, id), to = h ? h.i + d : -1;
    if (!h || to < 0 || to >= h.s.n.length || ends(h.s.n[to]) !== ends(h.s.n[h.i])) return false;
    [h.s.n[h.i], h.s.n[to]] = [h.s.n[to], h.s.n[h.i]];
    return true;
  });
}
/** Étend d'un élément la future branche. Au bord d'une branche, elle passe sous tout le parallèle. */
export function growCaret(net: LadSer, c: Caret, side: -1 | 1): Caret | null {
  if (c.k !== 'under') return null;
  const a = locate(net, c.a), b = locate(net, c.b);
  if (!a || !b) return null;
  const e = side < 0 ? a : b, n = e.s.n[e.i + side], out = ends(a.s.n[a.i]);
  if (n) return !out && ends(n) ? null : side < 0 ? { ...c, a: n.id } : { ...c, b: n.id };
  if (!a.up || (a.i > 0 && side > 0) || (b.i < b.s.n.length - 1 && side < 0)) return null;
  return { k: 'under', a: a.up.p.id, b: a.up.p.id };
}
/** Élargit la branche qui contient l'élément : elle passe aussi en parallèle de l'élément voisin. */
export function widen(net: LadSer, id: string, side: -1 | 1): LadSer | null {
  return change(net, (r) => {
    const u = locate(r, id)?.up;
    if (!u) return false;
    const { p, b, at } = u, to = at.s.n[at.i + side];
    if (!to || (ends(to) && !outputs(p))) return false;
    const mine = p.n[b], rest = p.n.filter((x) => x !== mine), body: LadNode[] = rest.length > 1 ? [{ k: 'par', id: uid(), n: rest }] : rest[0].n;
    const other: LadSer = { k: 'ser', id: uid(), n: side > 0 ? [...body, to] : [to, ...body] };
    at.s.n.splice(side > 0 ? at.i : at.i - 1, 2, { ...p, n: b ? [other, mine] : [mine, other] });
    return true;
  });
}
/** L'inverse : la branche ne passe plus en parallèle du dernier élément, à droite ou à gauche. */
export function narrow(net: LadSer, id: string, side: -1 | 1): LadSer | null {
  return change(net, (r) => {
    const u = locate(r, id)?.up;
    if (!u || u.p.n.length !== 2) return false;
    const o = u.p.n[1 - u.b];
    if (o.n.length < 2) return false;
    const [x] = side > 0 ? o.n.splice(o.n.length - 1, 1) : o.n.splice(0, 1);
    u.at.s.n.splice(side > 0 ? u.at.i + 1 : u.at.i, 0, x);
    return true;
  });
}
/** L'élément est-il dans une branche en parallèle ? */
export const inBranch = (net: LadSer, id: string) => !!locate(net, id)?.up;
/** Copie avec de nouveaux identifiants. */
export const renew = (s: LadSer): LadSer => ({ ...s, id: uid(), n: s.n.map((n): LadNode => (n.k === 'it' ? { ...n, id: uid() } : { ...n, id: uid(), n: n.n.map(renew) })) });
