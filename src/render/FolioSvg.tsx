import { Fragment, memo } from 'react';
import type { Folio, Frame, Project, Pt, Wire } from '../model/types';
import { wireColor } from '../model/colors';
import { rowName, sheetOf } from '../model/sheet';
import { FONT, INK, SymbolShape, SymbolView } from './SymbolG';
import type { Refs } from '../model/devices';
import { folioDots } from '../model/netlist';
import { frameTitle } from '../plan/boxes';
import { drawn } from '../symbols/blocks';
import { getDef } from '../symbols/registry';

export const pathOf = (pts: Pt[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join('');

const txt = { fontFamily: FONT, fontWeight: 500, fill: INK } as const;

export const SheetFrame = memo(function SheetFrame({ p, index }: { p: Pick<Project, 'format' | 'name' | 'meta' | 'folios'>; index: number }) {
  const s = sheetOf(p.format), { outer: o, area: a, title: t } = s;
  const f = p.folios[index];
  const cw = a.w / s.cols, rh = a.h / s.rows;
  const cell = (x: number, w: number, y: number, h: number, k: string, v: string, size = 13, bold = false) => (
    <Fragment key={k + x}>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke={INK} strokeWidth={0.8} />
      <text x={x + 5} y={y + 10} {...txt} fontSize={8} fill="#5b6472">{k}</text>
      <text x={x + 5} y={y + h - 7} {...txt} fontSize={size} fontWeight={bold ? 700 : 500}>{fit(v, w - 10, size)}</text>
    </Fragment>
  );
  const W = t.w, c = [0.22, 0.2, 0.34, 0.12, 0.12].map((k) => k * W);
  const x = c.reduce<number[]>((acc, w) => [...acc, acc[acc.length - 1] + w], [t.x]);
  const h2 = t.h / 2;
  return (
    <g>
      <rect x={0} y={0} width={s.w} height={s.h} fill="#ffffff" />
      <rect x={o.x} y={o.y} width={o.w} height={o.h} fill="none" stroke={INK} strokeWidth={1.6} />
      <path d={`M${a.x} ${o.y}V${a.y + a.h}M${o.x} ${a.y}H${o.x + o.w}M${o.x} ${a.y + a.h}H${o.x + o.w}`} stroke={INK} strokeWidth={0.8} fill="none" />
      {Array.from({ length: s.cols }, (_, i) => (
        <Fragment key={i}>
          {i > 0 && <path d={`M${a.x + i * cw} ${o.y}V${a.y}`} stroke={INK} strokeWidth={0.8} />}
          <text x={a.x + (i + 0.5) * cw} y={o.y + 14} {...txt} fontSize={10} textAnchor="middle">{i + 1}</text>
        </Fragment>
      ))}
      {Array.from({ length: s.rows }, (_, i) => (
        <Fragment key={i}>
          {i > 0 && <path d={`M${o.x} ${a.y + i * rh}H${a.x}`} stroke={INK} strokeWidth={0.8} />}
          <text x={o.x + 10} y={a.y + (i + 0.5) * rh + 4} {...txt} fontSize={10} textAnchor="middle">{rowName(i)}</text>
        </Fragment>
      ))}
      {cell(x[0], c[0], t.y, h2, 'Entreprise', p.meta.company, 14, true)}
      {cell(x[0], c[0], t.y + h2, h2, 'Dessiné par', p.meta.author)}
      {cell(x[1], c[1], t.y, h2, 'Client', p.meta.client)}
      {cell(x[1], c[1], t.y + h2, h2, "N° d'affaire", p.meta.number)}
      {cell(x[2], c[2], t.y, h2, 'Projet', p.name, 16, true)}
      {cell(x[2], c[2], t.y + h2, h2, 'Folio', f?.title ?? '', 14)}
      {cell(x[3], c[3], t.y, h2, 'Date', p.meta.date)}
      {cell(x[3], c[3], t.y + h2, h2, 'Indice', p.meta.rev)}
      {cell(x[4], c[4], t.y, t.h, 'N° de folio', `${index + 1} / ${p.folios.length}`, 22, true)}
    </g>
  );
});
const fit = (s: string, w: number, size: number) => {
  const max = Math.floor(w / (size * 0.46));
  return s.length > max ? `${s.slice(0, Math.max(1, max - 1))}…` : s;
};

/** `ink` : encre du dessin, quand il ne repose pas sur le blanc du folio. */
export const WireView = memo(function WireView({ w, dim, ink }: { w: Wire; dim?: boolean; ink?: string }) {
  const c = wireColor(w.color), d = pathOf(w.pts);
  return (
    <g opacity={dim ? 0.35 : undefined}>
      <path d={d} fill="none" stroke={ink && w.color === 'noir' ? ink : c.hex} strokeWidth={c.stripe ? 3 : 2.2} strokeDasharray={w.dash ? '9 6' : undefined} strokeLinejoin="round" strokeLinecap={w.dash ? 'butt' : 'round'} />
      {c.stripe && !w.dash && <path d={d} fill="none" stroke={c.stripe} strokeWidth={3} strokeDasharray="7 7" strokeLinejoin="round" />}
    </g>
  );
});

/** Emplacement du numéro d'un fil : milieu de son plus long segment. */
export function numberSpot(w: Wire): { x: number; y: number; vertical: boolean; len: number } {
  let best = 0, at = 0;
  for (let i = 0; i < w.pts.length - 1; i++) {
    const l = Math.abs(w.pts[i].x - w.pts[i + 1].x) + Math.abs(w.pts[i].y - w.pts[i + 1].y);
    if (l > best) { best = l; at = i; }
  }
  const a = w.pts[at], b = w.pts[at + 1];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, vertical: a.x === b.x, len: best };
}
export const WireNumber = memo(function WireNumber({ w, n }: { w: Wire; n: string }) {
  const s = numberSpot(w);
  if (s.len < 20) return null;
  return s.vertical
    ? <text x={s.x - 4} y={s.y + 3} {...txt} fontSize={9.5} textAnchor="end" fill={wireColor(w.color).hex}>{n}</text>
    : <text x={s.x} y={s.y - 4} {...txt} fontSize={9.5} textAnchor="middle" fill={wireColor(w.color).hex}>{n}</text>;
});

export const Dots = memo(function Dots({ dots, ink = INK }: { dots: Pt[]; ink?: string }) {
  return <>{dots.map((d) => <circle key={`${d.x},${d.y}`} cx={d.x} cy={d.y} r={3.4} fill={ink} />)}</>;
});

/** Cadre de repérage, ou coffret auxiliaire : trait mixte, repère et genre. */
export const FrameView = memo(function FrameView({ r }: { r: Frame }) {
  const [a, b] = frameTitle(r);
  return (
    <g>
      <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={r.box ? 5 : 0} fill="none" stroke={r.box ? '#33507a' : '#5b6472'} strokeWidth={r.box ? 1.8 : 1.4} strokeDasharray={r.box ? '16 5 3 5' : '9 5'} />
      {a && <text x={r.x + 6} y={r.y + 14} {...txt} fontSize={11} fontWeight={700} fill={r.box ? '#26406a' : '#474e5a'}>{a}{b && <tspan fontWeight={500}> {b}</tspan>}</text>}
    </g>
  );
});

/** Contenu complet d'un folio, pour l'export et les vignettes. */
export const FolioContent = memo(function FolioContent({ p, f, dots, refs, numbers }: { p: Project; f: Folio; dots: Pt[]; refs?: Refs; numbers?: Map<string, string> }) {
  return (
    <>
      {f.frames.map((r) => <FrameView key={r.id} r={r} />)}
      {f.wires.map((w) => <WireView key={w.id} w={w} />)}
      <Dots dots={dots} />
      {f.syms.map((s) => <SymbolView key={s.id} def={getDef(p, s.def)} s={s} showTerms={p.opts.terms} refs={p.opts.refs ? refs?.contacts.get(s.id) : undefined} coilRef={p.opts.refs ? refs?.coil.get(s.id) : undefined} />)}
      {numbers && f.wires.map((w) => numbers.has(w.id) && <WireNumber key={w.id} w={w} n={numbers.get(w.id)!} />)}
      {f.texts.map((t) => <text key={t.id} x={t.x} y={t.y} {...txt} fontSize={t.size} fontWeight={t.bold ? 700 : 500} fill={t.color ?? INK}>{t.s}</text>)}
    </>
  );
});

/** Tracé d'un bloc de la bibliothèque, sans repères : ils ne sont attribués qu'à la pose. */
export const BlockShape = memo(function BlockShape({ id, ink }: { id: string; ink?: string }) {
  const { p, f } = drawn(id), def = (d: string) => getDef(p, d);
  return (
    <>
      {f.wires.map((w) => <WireView key={w.id} w={w} ink={ink} />)}
      <Dots dots={folioDots(def, f)} ink={ink} />
      {f.syms.map((s) => <SymbolShape key={s.id} def={def(s.def)} at={s} lamp={s.params?.lamp} ink={ink} />)}
    </>
  );
});
export function BlockThumb({ id, w, h = w }: { id: string; w: number | string; h?: number | string }) {
  const b = drawn(id).view, m = 6;
  return <svg className="thumb blk" width={w} height={h} viewBox={`${b.x - m} ${b.y - m} ${b.w + 2 * m} ${b.h + 2 * m}`} aria-hidden="true"><BlockShape id={id} ink="var(--sym-ink, #15171c)" /></svg>;
}
