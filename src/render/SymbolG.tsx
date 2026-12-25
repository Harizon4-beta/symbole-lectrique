import { memo, type ReactElement } from 'react';
import type { LampColor, Prim, Rot, SymbolDef, SymInst } from '../model/types';
import { LAMP_COLORS } from '../model/colors';
import { boxOf, pathPoints, symBox, termNames, termPositions, textWidth, tf, tfAttr, unionBox, type Box, type Placed } from '../model/geom';
import { valueOf } from '../model/devices';

export const INK = '#15171c';
export const FONT = "'Roboto Condensed Draw', 'Roboto Condensed', 'Arial Narrow', sans-serif";
export const BODY_W = 1.8;

/** Voies indépendantes : `on` porte alors un bit par voie, sinon une position. */
const byBit = (def: SymbolDef) => def.sim?.by === 'multi' || !!def.sim?.gates || def.sim?.role === 'led';
/** Une primitive est-elle visible pour cet état ? */
export function visible(p: Prim, def: SymbolDef, on: number): boolean {
  if (!p.st) return true;
  const act = p.pos === undefined ? on > 0 : byBit(def) ? ((on >> p.pos) & 1) === 1 : on === p.pos;
  return p.st === 'on' ? act : !act;
}

/** Allonge ou comprime un tracé : `fix` reste en place, l'autre bout avance de `by`. */
export function stretch(d: string, fix: number, by: number) {
  const far = pathPoints(d).reduce((m, q) => (Math.abs(q.x - fix) > Math.abs(m - fix) ? q.x : m), fix), k = far === fix ? 1 : (far + by - fix) / (far - fix);
  return d.replace(/([MLH])(-?[\d.]+)/g, (_, c: string, x: string) => `${c}${Number((fix + (Number(x) - fix) * k).toFixed(2))}`);
}
function shape(p: Prim, i: number, ink: string, lamp: string, move = 0): ReactElement | null {
  if (p.mv && move) {
    const by = p.mv * move, still = { ...p, mv: undefined };
    return p.k === 'p' && p.fix !== undefined ? shape({ ...still, d: stretch(p.d, p.fix, by) } as Prim, i, ink, lamp) : <g key={i} transform={`translate(${by} 0)`}>{shape(still, i, ink, lamp)}</g>;
  }
  const fill = p.fill === 'ink' ? ink : p.fill === 'paper' ? (ink === INK ? '#ffffff' : 'var(--sym-paper, #ffffff)') : p.fill === 'lamp' ? lamp : p.fill ?? 'none';
  const a = { stroke: ink, strokeWidth: p.w ?? BODY_W, strokeDasharray: p.dash === 'mix' ? '10 3 1.5 3' : p.dash ? '4 3' : undefined, fill, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  switch (p.k) {
    case 'p': return <path key={i} d={p.d} transform={p.x || p.y ? `translate(${p.x ?? 0} ${p.y ?? 0})` : undefined} {...a} />;
    case 'c': return <circle key={i} cx={p.x} cy={p.y} r={p.r} {...a} />;
    case 'r': return <rect key={i} x={p.x} y={p.y} width={p.w2} height={p.h} rx={p.rx} {...a} />;
    default: return null;
  }
}

type Letter = Omit<Extract<Prim, { k: 't' }>, 'k'>;
const SWAP = { start: 'end', middle: 'middle', end: 'start' } as const;
/** Place d'un texte : il reste droit, ou suit l'orientation du symbole (`turn`) en se lisant de gauche à droite ou de bas en haut. */
function spot(at: Placed, p: Letter, move = 0) {
  const o = tf(at, { x: 0, y: 0 }), e = tf(at, { x: 1, y: 0 }), dx = e.x - o.x, up = dx === 0;
  // On déplace le centre du texte, pas sa ligne de base.
  const mid = tf(at, { x: p.x + (p.mv ?? 0) * move, y: p.y - p.size * 0.36 }), a = p.anchor ?? 'middle';
  return { ...mid, up: up && p.turn, an: dx < 0 || (up && p.turn && e.y > o.y) ? SWAP[a] : a };
}
const Letters = ({ at, p, move, ink = INK }: { at: Placed; p: Letter; move?: number; ink?: string }) => {
  const t = spot(at, p, move);
  return <text x={t.x} y={t.y + p.size * 0.36} transform={t.up ? `rotate(-90 ${t.x} ${t.y})` : undefined} textAnchor={t.an} fontSize={p.size} fontFamily={FONT} fontWeight={p.bold ? 700 : 500} fill={ink}>{p.s}</text>;
};

/** Dessin seul du symbole, sans étiquettes. `move` : course de la partie mobile, de -1 à 1 ; `names` : bornes renommées. */
export function SymbolShape({ def, at, on = 0, lit = 0, move = 0, lamp, names, ink = INK }: { def: SymbolDef; at: Placed; on?: number; lit?: number; move?: number; lamp?: LampColor; names?: SymInst['terms']; ink?: string }) {
  const color = LAMP_COLORS[lamp ?? def.defaults?.lamp ?? 'blanc'].hex;
  const lampFill = lit > 0 ? color : 'none';
  const vis = def.prims.filter((p) => visible(p, def, on));
  return (
    <>
      <g transform={tfAttr(at)}>{vis.map((p, i) => shape(p, i, ink, lampFill, move))}</g>
      {vis.map((p, i) => p.k === 't' && p.s && <Letters key={`t${i}`} at={at} p={p.pin !== undefined && names?.[p.pin] ? { ...p, s: p.word === undefined ? names[p.pin] : names[p.pin].split(' ')[p.word] ?? '' } : p} move={move} ink={ink} />)}
    </>
  );
}

export interface LabelLine { s: string; size: number; bold?: boolean; color?: string }
export interface LabelPos { x: number; y: number; anchor: 'start' | 'middle' | 'end'; lines: LabelLine[] }

export function labelOf(def: SymbolDef, s: SymInst, ref?: string, more: string[] = []): LabelPos {
  const lines: LabelLine[] = [];
  if (s.tag) lines.push({ s: s.tag, size: 13, bold: true });
  if (s.label) lines.push({ s: s.label, size: 10 });
  const v = valueOf(def, s);
  if (v) lines.push({ s: v, size: 10 });
  // L'emplacement est l'essentiel d'un renvoi de folio ; ailleurs, il complète le repère.
  for (const r of ref ? [ref, ...more] : more) lines.push(def.sim?.jump ? { s: r, size: 11 } : { s: r, size: 8.5, color: '#5b6472' });
  const z = s.rot % 180 ? undefined : def.tagBox, b = z ? boxOf([tf(s, z), tf(s, { x: z.x + z.w, y: z.y + z.h })]) : symBox(def, s);
  const h = lines.reduce((n, l) => n + l.size, 0);
  let x: number, y: number, anchor: LabelPos['anchor'];
  const t0 = def.terms.length === 1 ? termPositions(def, s)[0].dir : null;
  const side = t0 ? { N: 'bottom', S: 'top', E: 'left', W: 'right' }[t0] : !def.terms.length || (def.tagSide === 'top') !== (s.rot === 90 || s.rot === 270) ? 'top' : 'left';
  if (side === 'top') { x = b.x + b.w / 2; y = b.y - 4 - h; anchor = 'middle'; }
  else if (side === 'bottom') { x = b.x + b.w / 2; y = b.y + b.h + 1; anchor = 'middle'; }
  else if (side === 'right') { x = b.x + b.w + 5; y = b.y + b.h / 2 - h / 2; anchor = 'start'; }
  else { x = b.x - 5; y = b.y + b.h / 2 - h / 2; anchor = 'end'; }
  return { x: x + (s.lx ?? 0), y: y + (s.ly ?? 0), anchor, lines };
}

export function labelBox(l: LabelPos): Box {
  const w = Math.max(...l.lines.map((n) => n.s.length * n.size * 0.52), 0), h = l.lines.reduce((n, x) => n + x.size, 0);
  return { x: l.anchor === 'end' ? l.x - w : l.anchor === 'middle' ? l.x - w / 2 : l.x, y: l.y, w, h };
}

/** Repères des organes portés par le symbole : électroaimants d'un distributeur, capteurs d'un vérin… */
const marksOf = (def: SymbolDef, s: SymInst): Letter[] => (def.marks ?? []).flatMap((m, i) => (s.params?.marks?.[i] ? [{ ...m, s: s.params.marks[i], size: 10, bold: true }] : []));

/** Encombrement complet d'un symbole : dessin, étiquette et renvois. */
export function fullBox(def: SymbolDef, s: SymInst, refs?: string[], coilRef?: string): Box {
  const b = symBox(def, s), side = refs?.length && def.sim?.coil, l = labelOf(def, s, coilRef, side ? undefined : refs);
  const more: Box[] = side ? [{ x: b.x, y: b.y + b.h / 2 - refs.length * 4.5, w: b.w + 6 + Math.max(...refs.map((r) => r.length)) * 4.5, h: refs.length * 9 }] : [];
  const marks = marksOf(def, s).map((m) => {
    const t = spot(s, m), w = textWidth(m.s, m.size);
    return { x: t.an === 'end' ? t.x - w : t.an === 'middle' ? t.x - w / 2 : t.x, y: t.y - 5, w, h: 10 };
  });
  return unionBox([b, ...(l.lines.length ? [labelBox(l)] : []), ...more, ...marks]);
}

export function Label({ l }: { l: LabelPos }) {
  let y = l.y;
  return (
    <>
      {l.lines.map((n, i) => {
        y += n.size;
        return <text key={i} x={l.x} y={y - n.size * 0.12} fontSize={n.size} fontFamily={FONT} fontWeight={n.bold ? 700 : 500} textAnchor={l.anchor} fill={n.color ?? INK}>{n.s}</text>;
      })}
    </>
  );
}

export interface SymbolViewProps {
  def: SymbolDef; s: SymInst; on?: number; lit?: number; move?: number;
  showTerms?: boolean; refs?: string[]; coilRef?: string;
}
export const SymbolView = memo(function SymbolView({ def, s, on = 0, lit = 0, move = 0, showTerms = true, refs, coilRef }: SymbolViewProps) {
  // Les renvois se placent à droite d'une bobine, sinon sous le repère.
  const b = refs?.length && def.sim?.coil ? symBox(def, s) : null;
  return (
    <g data-tag={s.tag || undefined}>
      <SymbolShape def={def} at={s} on={on} lit={lit} move={move} lamp={s.params?.lamp} names={termNames(def, s)} />
      {marksOf(def, s).map((m, i) => <Letters key={`m${i}`} at={s} p={m} move={move} />)}
      <Label l={labelOf(def, s, coilRef, b ? undefined : refs)} />
      {showTerms && termPositions(def, s).map((t) => {
        if (def.terms[t.i].hide || !t.n) return null;
        const p = { N: { x: t.x + 3, y: t.y + 9, a: 'start' }, S: { x: t.x + 3, y: t.y - 3, a: 'start' }, E: { x: t.x - 2, y: t.y - 3, a: 'end' }, W: { x: t.x + 2, y: t.y - 3, a: 'start' } }[t.dir];
        return <text key={t.i} x={p.x} y={p.y} fontSize={8.5} fontFamily={FONT} fontWeight={500} textAnchor={p.a as 'start'} fill="#474e5a">{t.n}</text>;
      })}
      {b && refs!.map((r, i) => (
        <text key={r + i} x={b.x + b.w + 6} y={b.y + b.h / 2 - (refs!.length * 9) / 2 + 7 + i * 9} fontSize={8.5} fontFamily={FONT} fontWeight={500} fill="#5b6472">{r}</text>
      ))}
    </g>
  );
});

const faces = new Map<string, SymbolDef>();
/** Le symbole réduit à son dessin de vignette. */
const faceOf = (d: SymbolDef) => { let f = faces.get(d.id); if (!f) { f = { ...d, prims: d.thumb!, terms: [] }; faces.set(d.id, f); } return f; };
/** Vignette d'un symbole, cadrée automatiquement ; carrée, ou de hauteur `h`. */
export const SymbolThumb = memo(function SymbolThumb({ def, size = 56, h = size, on = 0, max = 1.5 }: { def: SymbolDef; size?: number; h?: number; on?: number; max?: number }) {
  const at = { x: 0, y: 0, rot: 0 as Rot }, look = def.thumb ? faceOf(def) : def;
  const b = symBox(look, at), pad = 5, k = Math.min(size / (b.w + pad * 2), h / (b.h + pad * 2), max), vw = size / k, vh = h / k;
  return (
    <svg className="thumb" width={size} height={h} viewBox={`${b.x + b.w / 2 - vw / 2} ${b.y + b.h / 2 - vh / 2} ${vw} ${vh}`} aria-hidden="true">
      <SymbolShape def={look} at={at} on={on} lit={def.sim?.role === 'lamp' || def.sim?.role === 'led' ? 1 : 0} ink="var(--sym-ink, #15171c)" />
    </svg>
  );
});
