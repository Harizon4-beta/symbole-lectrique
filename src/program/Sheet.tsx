import type { Format } from '../model/types';
import { sheetOf } from '../model/sheet';
import { CODE, LINE, PAD, TROW, type Block, type ProgSheet } from '../plc/sheets';
import { FONT, INK } from '../render/SymbolG';
import { measure } from '../render/measure';
import { PRINT, RungArt, SfcArt } from './Drawing';

const GREY = '#5b6472', t = { fontFamily: FONT, fontWeight: 500, fill: INK } as const;

/** Page de programme, dans le cadre d'un folio. */
export function ProgSheetArt({ sheet, format }: { sheet: ProgSheet; format: Format }) {
  const { area: a } = sheetOf(format), x = a.x + PAD;
  return (
    <g>
      <text x={x} y={a.y + 28} {...t} fontWeight={700} fontSize={17}>{sheet.head}</text>
      <text x={x + measure(sheet.head, 17, true) + 12} y={a.y + 28} {...t} fontSize={12} fill={GREY}>{sheet.sub}</text>
      {sheet.blocks.map((b, i) => <BlockArt key={i} b={b} />)}
    </g>
  );
}
export function BlockArt({ b }: { b: Block }) {
  if (b.k === 'rung') return (
    <g>
      <text x={b.x} y={b.y - 9} {...t} fontWeight={700} fontSize={12.5}>{b.head}</text>
      {b.title && <text x={b.x + measure(b.head, 12.5, true) + 9} y={b.y - 9} {...t} fontSize={12.5}>{b.title}</text>}
      <g transform={`translate(${b.x} ${b.y}) scale(${b.s})`}>
        <path d={`M0 0V${b.l.h}M${b.l.w} 0V${b.l.h}`} fill="none" stroke={INK} strokeWidth={2.4} />
        <RungArt l={b.l} look={PRINT} />
      </g>
    </g>
  );
  if (b.k === 'sfc') return (
    <g transform={`translate(${b.x} ${b.y}) scale(${b.s})`}>
      <SfcArt l={b.l} look={PRINT} />
      {b.joints.map((j) => <g key={`${j.n}${j.y}`}><circle cx={j.x} cy={j.y} r={9.5} fill="#ffffff" stroke={INK} strokeWidth={1.2} /><text x={j.x} y={j.y + 4} {...t} fontSize={11} fontWeight={700} textAnchor="middle">{j.n}</text></g>)}
    </g>
  );
  if (b.k === 'code') return (
    <g>
      {b.lines.map((l, i) => (
        <g key={i}>
          {l.n > 0 && <text x={b.x + 24} y={b.y + 9 + i * LINE} fontFamily="courier" fontSize={CODE - 1.5} fill={GREY} textAnchor="end">{l.n}</text>}
          {l.s.trim() && <text x={b.x + 34 + (l.s.length - l.s.trimStart().length) * CODE * 0.6} y={b.y + 9 + i * LINE} fontFamily="courier" fontSize={CODE} fill={INK}>{l.s.trim()}</text>}
        </g>
      ))}
    </g>
  );
  const at = b.cols.reduce<number[]>((l, w) => [...l, l[l.length - 1] + w], [b.x]), W = at[at.length - 1] - b.x, H = (b.rows.length + 1) * TROW;
  return (
    <g>
      <rect x={b.x} y={b.y} width={W} height={TROW} fill="#eef0f3" stroke="none" />
      <path d={`${Array.from({ length: b.rows.length + 2 }, (_, i) => `M${b.x} ${b.y + i * TROW}h${W}`).join('')}${at.map((x) => `M${x} ${b.y}v${H}`).join('')}`} fill="none" stroke={INK} strokeWidth={0.6} />
      {[b.head, ...b.rows].map((r, i) => r.map((s, k) => s && <text key={`${i}:${k}`} x={at[k] + 6} y={b.y + i * TROW + 12.5} {...t} fontSize={11} fontWeight={!i || !k ? 700 : 500}>{s}</text>))}
    </g>
  );
}
