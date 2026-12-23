import { measure } from '../render/measure';
import { durText, nameOf, NO_NAMES, parseCond, parseNum, shown, type Names } from './expr';
import { isOutput, OPS } from './ladder';
import type { LadItem, LadNode, LadOp, LadPar, LadSer, SfcAction, SfcAnd, SfcNode, SfcOr, SfcSeq, SfcStep } from './types';

/* Tracé des programmes, commun à l'écran et au PDF. Unité : 1 pixel à l'écran au zoom 100 %. */

export const SIGNS: Record<string, string> = { '=': '=', '<>': '≠', '<': '<', '>': '>', '<=': '≤', '>=': '≥' };
export const ARI: Record<string, string> = { '+': '+', '-': '−', '*': '×', '/': '÷', mod: 'mod' };

/* ── Ladder ── */
/** Textes d'un élément : au-dessus et au-dessous du trait, ou lignes d'un bloc. */
export interface Texts { top: string; sub: string; sign: string; rows: [string, string][] }
/** Taille d'un élément : largeur, hauteur au-dessus et au-dessous du trait ; `half` : demi-largeur du dessin. */
interface Size { w: number; up: number; down: number; half: number }
export interface Placed extends Size { it: LadItem; x: number; y: number; t: Texts }
/** `src` : élément dont le courant sort sur ce trait ; vide : la barre de gauche. */
export interface Trace { x1: number; y1: number; x2: number; y2: number; src: string }
/** Emplacement libre entre deux éléments, de `x` à `x2`. */
export interface Slit { ser: string; i: number; x: number; x2: number; y: number }
export interface RungLayout { w: number; up: number; h: number; items: Placed[]; traces: Trace[]; slits: Slit[] }

const STUB = 30, BAR = 14, MAX = 170;
export function textsOf(it: LadItem, n: Names = NO_NAMES): Texts {
  const { op } = it, def = OPS[op], v = it.v ? nameOf(it.v, n) : '?', sub = it.v && v !== it.v ? it.v : '', num = (s?: string) => (s?.trim() ? shown(s, n, parseNum) : '?');
  if (op === 'cmp') return { top: num(it.a), sub: num(it.b), sign: SIGNS[it.f ?? '='] ?? '=', rows: [] };
  if (def.kind === 'contact' || def.kind === 'coil') return { top: op === 'not' ? '' : v, sub, sign: def.sign, rows: [] };
  const at = (r: [string, string][]): Texts => ({ top: def.kind === 'box' ? v : '', sub: '', sign: def.sign, rows: r });
  if (op === 'ton' || op === 'tof' || op === 'tp') return at([['PT', num(it.a)], ['ET', '']]);
  if (op === 'ctu' || op === 'ctd') return at([['PV', num(it.a)], [op === 'ctu' ? 'R' : 'LD', it.b?.trim() ? shown(it.b, n, parseCond) : '-'], ['CV', '']]);
  const out: [string, string] = ['OUT', it.v ? v : '?'];
  if (op === 'mov') return at([['IN', num(it.a)], out]);
  if (op === 'calc') return at([['IN', `${num(it.a)} ${ARI[it.f ?? '+'] ?? '+'} ${num(it.b)}`], out]);
  return at([['IN', num(it.a)], ['MIN', num(it.b)], ['MAX', num(it.c)], out]);
}
export const ROW = 17, HEAD = 15, KEY = 30;
function sizeOf(it: LadItem, t: Texts): Size {
  const kind = OPS[it.op].kind;
  if (kind === 'contact' || kind === 'coil') {
    const half = Math.max(12, measure(t.sign, 13, true) / 2 + 6), text = Math.min(MAX, Math.max(measure(t.top, 13, true), measure(t.sub, it.op === 'cmp' ? 13 : 11.5, it.op === 'cmp'))) + 14;
    return { w: Math.max(2 * (half + STUB), text), up: t.top ? 40 : 22, down: it.op === 'cmp' ? 50 : t.sub ? 36 : 22, half };
  }
  const half = Math.min(MAX, Math.max(96, measure(t.sign, 13, true) + 60, ...t.rows.map(([, s]) => KEY + measure(s, 12.5, true) + 18))) / 2;
  return { w: 2 * (half + 20), up: HEAD + (t.top ? 25 : 8), down: HEAD + t.rows.length * ROW + 12, half };
}
const outs = (n: LadNode): boolean => (n.k === 'it' ? isOutput(n.op) : n.n.some((b) => b.n.some(outs)));

export function layoutRung(net: LadSer, n: Names, width = 0): RungLayout {
  const items: Placed[] = [], traces: Trace[] = [], slits: Slit[] = [], sizes = new Map<LadItem, { s: Size; t: Texts }>();
  const of = (it: LadItem) => { let q = sizes.get(it); if (!q) { const t = textsOf(it, n); q = { t, s: sizeOf(it, t) }; sizes.set(it, q); } return q; };
  type Room = { w: number; up: number; down: number };
  const serRoom = (s: LadSer, tail: boolean): Room => s.n.map((x, i) => (x.k === 'it' ? of(x).s : parRoom(x, tail && i === s.n.length - 1 && outs(x)))).reduce<Room>((a, b) => ({ w: a.w + b.w, up: Math.max(a.up, b.up), down: Math.max(a.down, b.down) }), { w: s.n.length ? 0 : 60, up: 22, down: 22 });
  /** Branches l'une sous l'autre. `tail` : elles finissent chacune sur la barre de droite. */
  const parRoom = (p: LadPar, tail: boolean): Room & { ys: number[] } => {
    const b = p.n.map((x) => serRoom(x, tail)), ys = [0];
    for (let i = 1; i < b.length; i++) ys.push(ys[i - 1] + b[i - 1].down + b[i].up);
    return { w: Math.max(...b.map((x) => x.w)) + BAR * (tail ? 1 : 2), up: b[0].up, down: ys[ys.length - 1] + b[b.length - 1].down, ys };
  };
  const line = (x1: number, y1: number, x2: number, y2: number, src: string) => { if (x1 !== x2 || y1 !== y2) traces.push({ x1, y1, x2, y2, src }); };
  /** Pose une suite de `x` à `x + w` ; renvoie l'élément dont sort le courant. */
  const put = (s: LadSer, x0: number, y: number, w: number, src: string, tail: boolean): string => {
    const spare = w - serRoom(s, tail).w, end = s.n.length - 1;
    let x = x0, at = src;
    if (!s.n.length) { line(x, y, x + w, y, at); slits.push({ ser: s.id, i: 0, x: x + 30, x2: x + w, y }); return at; }
    s.n.forEach((node, i) => {
      const push = i === end && outs(node) ? spare : 0, start = x;
      if (push) { line(x, y, x + push, y, at); x += push; }
      slits.push({ ser: s.id, i, x: i ? start : start + 8, x2: Math.max(i ? start : start + 8, x), y });
      if (node.k === 'it') {
        const { s: q, t } = of(node), mid = x + q.w / 2;
        items.push({ ...q, it: node, x, y, t });
        line(x, y, mid - q.half, y, at); line(mid + q.half, y, x + q.w, y, node.id);
        x += q.w; at = node.id;
        return;
      }
      const last = tail && i === end && outs(node), room = parRoom(node, last), l = x + BAR, r = x + room.w - (last ? 0 : BAR), low = y + room.ys[room.ys.length - 1];
      line(x, y, l, y, at); line(l, y, l, low, at);
      node.n.forEach((b, j) => put(b, l, y + room.ys[j], r - l, at, last));
      if (!last) { line(r, y, r, low, node.id); line(r, y, x + room.w, y, node.id); }
      x += room.w; at = node.id;
    });
    const free = outs(s.n[end]) ? 0 : spare;
    slits.push({ ser: s.id, i: end + 1, x: x - (free || tail ? 0 : 8), x2: x + free, y });
    if (free) line(x, y, x + free, y, at);
    return at;
  };
  const room = serRoom(net, true), w = Math.max(width, room.w + (net.n.length && !outs(net.n[net.n.length - 1]) ? 40 : 0));
  put(net, 0, room.up, w, '', true);
  return { w, up: room.up, h: room.up + room.down, items, traces, slits };
}

/** État du courant à la sortie de chaque élément et de chaque parallèle, d'après les valeurs du programme. */
export function flow(net: LadSer, get: (a: string) => number, cmp: (it: LadItem) => boolean): Map<string, boolean> {
  const out = new Map<string, boolean>();
  const go = (s: LadSer, on: boolean): boolean => s.n.reduce((x, n) => {
    const y = n.k === 'par' ? n.n.map((b) => go(b, x)).some(Boolean) : through(n, x);
    out.set(n.id, y);
    return y;
  }, on);
  const through = ({ op, v, ...it }: LadItem, x: boolean): boolean => {
    switch (op as LadOp) {
      case 'no': return x && !!v && !!get(v);
      case 'nc': return x && !!v && !get(v);
      // Un front ne dure qu'un cycle.
      case 'p': case 'n': return false;
      case 'not': return !x;
      case 'cmp': return x && cmp({ op, ...it });
      case 'ton': case 'tof': case 'tp': case 'ctu': case 'ctd': return !!v && !!get(v);
      default: return x;
    }
  };
  go(net, true);
  return out;
}

/* ── GRAFCET ── */
export const STEP = 46, ACT = 26;
export interface StepBox { st: SfcStep; x: number; y: number; h: number }
export interface ActBox { a: SfcAction; step: SfcStep; x: number; y: number; w: number; t: ActText }
export interface TrBox { id: string; c: string; x: number; y: number; w: number; text: string }
export interface GoBox { id: string; to: number; x: number; y: number; /** ramené par un trait jusqu'à l'étape */ loop?: boolean }
export interface ForkBox { id: string; k: 'or' | 'and'; x1: number; x2: number; y: number }
/** Bout libre, à prolonger. */
export interface OpenEnd { id: string; x: number; y: number }
export interface SfcLayout { w: number; h: number; steps: StepBox[]; acts: ActBox[]; trs: TrBox[]; gos: GoBox[]; forks: ForkBox[]; ends: OpenEnd[]; lines: { d: string; k?: 'and' }[]; /** pointes de flèche vers le haut */ tips: { x: number; y: number }[] }

/** `text` : dans le rectangle ; `when` : condition écrite au-dessus ; `edge` : action mémorisée, à l'activation (`up`) ou à la désactivation (`down`). */
export interface ActText { text: string; when: string; edge?: 'up' | 'down'; force?: boolean; bad?: boolean }
export function actionText(a: SfcAction, n: Names, part: (id: string) => string | undefined): ActText {
  const v = a.v ? nameOf(a.v, n) : '?', edge = a.off ? 'down' : 'up';
  switch (a.k) {
    case 'on': return { text: v, when: a.if?.trim() ? shown(a.if, n) : '', bad: !a.v };
    case 'set': return { text: `${v} := 1`, when: '', edge, bad: !a.v };
    case 'rst': return { text: `${v} := 0`, when: '', edge, bad: !a.v };
    case 'let': return { text: `${v} := ${a.x?.trim() ? shown(a.x, n, parseNum) : '?'}`, when: '', edge, bad: !a.v || !a.x?.trim() };
    case 'force': return { text: `${(a.v && part(a.v)) ?? '?'} {${a.x?.trim() || 'INIT'}}`, when: '', force: true, bad: !a.v || !part(a.v) };
    default: return { text: a.x?.trim() || 'Texte', when: '' };
  }
}

const LINK = 18, GAP = 34, WHEN = 19, END = 36;
/** Place prise autour de l'axe d'une suite. */
interface Room { l: number; r: number; h: number }
/** Où se trouve une suite : elle-même, branche d'un choix, ou séquence simultanée. */
type Where = 'main' | 'or' | 'and';
const isStep = (x?: SfcNode) => x?.k === 'step' || x?.k === 'and';
/** La suite rejoint-elle les autres branches de son choix ? */
const joins = (s: SfcSeq): boolean => { const e = s[s.length - 1]; return e?.k === 'tr' || (e?.k === 'or' && e.b.some(joins)); };

export function layoutSfc(seq: SfcSeq, n: Names, part: (id: string) => string | undefined): SfcLayout {
  const out: SfcLayout = { w: 0, h: 0, steps: [], acts: [], trs: [], gos: [], forks: [], ends: [], lines: [], tips: [] };
  const text = (c: string) => (c.trim() ? shown(c, n) : '?');
  /** Actions d'une étape : décalage du haut de chaque rectangle, depuis le haut de l'étape. */
  const acts = (s: SfcStep) => {
    let y = STEP / 2 - ACT / 2;
    return s.acts.map((a, i) => {
      const t = actionText(a, n, part), w = Math.max(54, measure(t.text, 13, true) + (t.edge ? 34 : 20) + (t.force ? 8 : 0), t.when ? measure(t.when, 12) + 24 : 0);
      if (t.when && (i || s.label)) y += WHEN;
      const at = y;
      y += ACT;
      return { a, t, w, y: at };
    });
  };
  const size = (x: SfcNode): Room => {
    if (x.k === 'step') { const l = acts(x), r = Math.max(l.length ? 20 + Math.max(...l.map((a) => a.w)) : 0, x.label ? (l.length ? 20 : 10) + measure(x.label, 12) : 0); return { l: STEP / 2, r: STEP / 2 + r, h: Math.max(STEP, l.length ? l[l.length - 1].y + ACT + 6 : 0) }; }
    if (x.k === 'tr') return { l: 17, r: 26 + measure(text(x.c), 13.5, true), h: 2 * LINK };
    if (x.k === 'go') return { l: 14, r: 40, h: 46 };
    const b = x.b.map((s) => room(s, x.k)), pad = x.k === 'and' ? 10 : 0;
    return { l: b[0].l + pad, r: b.slice(1).reduce((q, y, i) => q + b[i].r + GAP + y.l, 0) + b[b.length - 1].r + pad, h: Math.max(...b.map((y) => y.h)) + (x.k === 'and' ? 3 : 2) * LINK };
  };
  /** Un bout libre garde la place de son bouton. */
  const room = (s: SfcSeq, at: Where): Room => s.map(size).reduce<Room>((a, b) => ({ l: Math.max(a.l, b.l), r: Math.max(a.r, b.r), h: a.h + b.h }), { l: 0, r: 0, h: at === 'or' && isStep(s[s.length - 1]) ? END : 0 });
  const line = (...p: [number, number][]) => { out.lines.push({ d: p.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('') }); };
  const whole = room(seq, 'main'), last = seq[seq.length - 1], home = last?.k === 'go' ? seq.find((x) => x.k === 'step' && x.n === last.to) : undefined;
  const ax = whole.l + (home ? 34 : 12), top = home ? 26 : 10;
  let back = 0;

  /** Pose une suite sur l'axe `x` ; renvoie l'ordonnée de sa fin. */
  const put = (s: SfcSeq, x: number, y0: number, at: Where): number => {
    let y = y0;
    s.forEach((q, i) => {
      const final = i === s.length - 1, { h } = size(q);
      /** Le trait continue-t-il après cet élément ? */
      const more = !final || (at === 'or' && !isStep(q)) || (at === 'and' && isStep(q));
      if (q === home) back = y;
      if (q.k === 'step') {
        const l = acts(q), x1 = x + STEP / 2 + 20, mid = y + STEP / 2;
        out.steps.push({ st: q, x: x - STEP / 2, y, h });
        if (l.length) line([x + STEP / 2, mid], [x1, mid]);
        let low = mid;
        for (const a of l) {
          const t = y + a.y;
          if (t > low) line([x1, low], [x1, t]);
          if (a.t.when) line([x1 + 8, t - 15], [x1 + 8, t]);
          out.acts.push({ a: a.a, step: q, x: x1, y: t, w: a.w, t: a.t });
          low = t + ACT;
        }
        if (more) line([x, y + STEP], [x, y + h]);
        else out.ends.push({ id: q.id, x, y: y + STEP });
      } else if (q.k === 'tr') {
        const t = text(q.c);
        out.trs.push({ id: q.id, c: q.c, x, y: y + LINK, w: 26 + measure(t, 13.5, true), text: t });
        line([x, y], [x, y + h]);
        if (!more) out.ends.push({ id: q.id, x, y: y + h });
      } else if (q.k === 'go') {
        const loop = q === last && !!home;
        out.gos.push({ id: q.id, to: q.to, x, y, ...(loop ? { loop } : {}) });
        if (loop) {
          const up = back - 13, left = ax - whole.l - 20;
          line([x, y], [x, y + 14], [left, y + 14], [left, up], [x, up], [x, back]);
          out.tips.push({ x: left, y: (y + 14 + up) / 2 });
        } else line([x, y], [x, y + 24]);
      } else fork(q, x, y, h, more);
      y += h;
    });
    return y;
  };
  const fork = (q: SfcOr | SfcAnd, x: number, y: number, h: number, more: boolean) => {
    const b = q.b.map((s) => room(s, q.k)), xs = [x], and = q.k === 'and', y1 = y + LINK, y2 = y + h - LINK, half = and ? 2.5 : 0;
    for (let i = 1; i < b.length; i++) xs.push(xs[i - 1] + b[i - 1].r + GAP + b[i].l);
    const bar = (l: number, r: number, at: number) => {
      if (and) out.lines.push({ d: `M${l - 10} ${at - half}H${r + 10}M${l - 10} ${at + half}H${r + 10}`, k: 'and' });
      else if (l !== r) line([l, at], [r, at]);
    };
    line([x, y], [x, y1 - half]);
    bar(x, xs[xs.length - 1], y1);
    out.forks.push({ id: q.id, k: q.k, x1: x - 10, x2: xs[xs.length - 1] + 10, y: y1 });
    const joined = q.b.flatMap((s, i) => {
      if (and) line([xs[i], y1 + half], [xs[i], y1 + LINK / 2]);
      const e = put(s, xs[i], y1 + (and ? LINK / 2 : 0), q.k);
      if (!and && !joins(s)) return [];
      line([xs[i], e], [xs[i], y2 - half]);
      return [xs[i]];
    });
    if (!joined.length) return;
    if (more) joined.push(x);
    bar(Math.min(...joined), Math.max(...joined), y2);
    if (more) line([x, y2 + half], [x, y + h]);
    else out.ends.push({ id: q.id, x: Math.min(...joined), y: y2 + half });
  };
  const y = put(seq, ax, top, 'main');
  out.w = Math.ceil(ax + whole.r + 16); out.h = Math.ceil(y + (home ? 8 : 48));
  return out;
}
/** Durée en cours, à montrer dans un bloc. */
export const liveText = (ms: number) => durText(Math.floor(ms / 100) * 100);
