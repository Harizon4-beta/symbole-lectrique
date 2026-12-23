import { memo, type ReactElement } from 'react';
import type { LampColor, Prim, Rot, SymbolDef, SymInst } from '../model/types';
import { LAMP_COLORS } from '../model/colors';
import { symBox, termPositions, tf, tfAttr, unionBox, type Box, type Placed } from '../model/geom';
import { valueOf } from '../model/devices';

export const INK = '#15171c';
export const FONT = "'Roboto Condensed Draw', 'Roboto Condensed', 'Arial Narrow', sans-serif";
export const BODY_W = 1.8;

/** Une primitive est-elle visible pour cet état ? */
export function visible(p: Prim, def: SymbolDef, on: number): boolean {
  if (!p.st) return true;
  const by = def.sim?.by;
  const act = p.pos !== undefined && by === 'multi' ? ((on >> p.pos) & 1) === 1 : p.pos !== undefined ? on === p.pos : on > 0;
  return p.st === 'on' ? act : !act;
}

function shape(p: Prim, i: number, ink: string, lamp: string): ReactElement | null {
  const fill = p.fill === 'ink' ? ink : p.fill === 'paper' ? (ink === INK ? '#ffffff' : 'var(--sym-paper, #ffffff)') : p.fill === 'lamp' ? lamp : 'none';
  const a = { stroke: ink, strokeWidth: p.w ?? BODY_W, strokeDasharray: p.dash ? '4 3' : undefined, fill, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  switch (p.k) {
    case 'p': return <path key={i} d={p.d} transform={p.x || p.y ? `translate(${p.x ?? 0} ${p.y ?? 0})` : undefined} {...a} />;
    case 'c': return <circle key={i} cx={p.x} cy={p.y} r={p.r} {...a} />;
    case 'r': return <rect key={i} x={p.x} y={p.y} width={p.w2} height={p.h} rx={p.rx} {...a} />;
    default: return null;
  }
}

export interface SymState { on?: number; lit?: number; ink?: string }

/** Dessin seul du symbole, sans étiquettes. */
export function SymbolShape({ def, at, on = 0, lit = 0, lamp, ink = INK }: { def: SymbolDef; at: Placed; on?: number; lit?: number; lamp?: LampColor; ink?: string }) {
  const color = LAMP_COLORS[lamp ?? def.defaults?.lamp ?? 'blanc'].hex;
  const lampFill = lit > 0 ? color : 'none';
  const vis = def.prims.filter((p) => visible(p, def, on));
  return (
    <>
      <g transform={tfAttr(at)}>{vis.map((p, i) => shape(p, i, ink, lampFill))}</g>
      {vis.map((p, i) => {
        if (p.k !== 't' || !p.s) return null;
        // Le texte reste droit quelle que soit l'orientation : on tourne son centre.
        const mid = tf(at, { x: p.x, y: p.y - p.size * 0.36 });
        const flipA = at.rot === 180 || (at.flip && at.rot === 0);
        const an = p.anchor && p.anchor !== 'middle' && flipA ? (p.anchor === 'start' ? 'end' : 'start') : (p.anchor ?? 'middle');
        return (
          <text key={`t${i}`} x={mid.x} y={mid.y + p.size * 0.36} fontSize={p.size} fontFamily={FONT} fontWeight={p.bold ? 700 : 500} textAnchor={an} fill={ink}>{p.s}</text>
        );
      })}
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
  for (const r of ref ? [ref, ...more] : more) lines.push({ s: r, size: 8.5, color: '#5b6472' });
  const b = symBox(def, s);
  const h = lines.reduce((n, l) => n + l.size, 0);
  let x: number, y: number, anchor: LabelPos['anchor'];
  const t0 = def.terms.length === 1 ? termPositions(def, s)[0].dir : null;
  const side = t0 ? { N: 'bottom', S: 'top', E: 'left', W: 'right' }[t0] : !def.terms.length || s.rot === 90 || s.rot === 270 ? 'top' : 'left';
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

/** Encombrement complet d'un symbole : dessin, étiquette et renvois. */
export function fullBox(def: SymbolDef, s: SymInst, refs?: string[], coilRef?: string): Box {
  const b = symBox(def, s), side = refs?.length && def.sim?.coil, l = labelOf(def, s, coilRef, side ? undefined : refs);
  const more: Box[] = side ? [{ x: b.x, y: b.y + b.h / 2 - refs.length * 4.5, w: b.w + 6 + Math.max(...refs.map((r) => r.length)) * 4.5, h: refs.length * 9 }] : [];
  return unionBox([b, ...(l.lines.length ? [labelBox(l)] : []), ...more]);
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
  def: SymbolDef; s: SymInst; on?: number; lit?: number;
  showTerms?: boolean; refs?: string[]; coilRef?: string;
}
export const SymbolView = memo(function SymbolView({ def, s, on = 0, lit = 0, showTerms = true, refs, coilRef }: SymbolViewProps) {
  // Les renvois se placent à droite d'une bobine, sinon sous le repère.
  const b = refs?.length && def.sim?.coil ? symBox(def, s) : null;
  return (
    <g>
      <SymbolShape def={def} at={s} on={on} lit={lit} lamp={s.params?.lamp} />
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

/** Vignette d'un symbole, cadrée automatiquement. */
export const SymbolThumb = memo(function SymbolThumb({ def, size = 56, on = 0, max = 1.5 }: { def: SymbolDef; size?: number; on?: number; max?: number }) {
  const at = { x: 0, y: 0, rot: 0 as Rot };
  const b = symBox(def, at), pad = 5;
  const dim = Math.max(b.w, b.h) + pad * 2, view = Math.max(dim, size / max);
  return (
    <svg className="thumb" width={size} height={size} viewBox={`${b.x + b.w / 2 - view / 2} ${b.y + b.h / 2 - view / 2} ${view} ${view}`} aria-hidden="true">
      <SymbolShape def={def} at={at} on={on} lit={def.sim?.role === 'lamp' ? 1 : 0} ink="var(--sym-ink, #15171c)" />
    </svg>
  );
});
