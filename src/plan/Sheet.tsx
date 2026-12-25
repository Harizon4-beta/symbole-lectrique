import type { Format } from '../model/types';
import { sheetOf } from '../model/sheet';
import { PAD } from '../plc/sheets';
import { BlockArt } from '../program/Sheet';
import { FONT, INK } from '../render/SymbolG';
import { measure } from '../render/measure';
import { Elevation, Front, outline } from './Front';
import { shotKey } from './photo';
import type { PlanBlock, PlanSheet } from './sheets';

const GREY = '#5b6472', t = { fontFamily: FONT, fontWeight: 500, fill: INK } as const;
/** Page d'implantation, dans le cadre d'un folio. `shots` : images 3D par coffret. */
export function PlanSheetArt({ sheet, format, shots }: { sheet: PlanSheet; format: Format; shots: Map<string, string> }) {
  const { area: a } = sheetOf(format), x = a.x + PAD;
  return (
    <g>
      <text x={x} y={a.y + 28} {...t} fontWeight={700} fontSize={17}>{sheet.head}</text>
      <text x={x + measure(sheet.head, 17, true) + 12} y={a.y + 28} {...t} fontSize={12} fill={GREY}>{sheet.sub}</text>
      {sheet.blocks.map((b, i) => <PlanArt key={i} b={b} shots={shots} />)}
    </g>
  );
}
function PlanArt({ b, shots }: { b: PlanBlock; shots: Map<string, string> }) {
  if (b.k === 'picture') { const src = shots.get(shotKey(b)); return src ? <g><image href={src} x={b.x} y={b.y} width={b.w} height={b.h} /><rect x={b.x} y={b.y} width={b.w} height={b.h} fill="none" stroke={INK} strokeWidth={0.6} /></g> : null; }
  if (b.k === 'elev') return <g transform={`translate(${b.x} ${b.y}) scale(${b.s})`}><Elevation o={b.o} scene={b.scene} dims tags={false} fs={b.fs} /></g>;
  if (b.k === 'front') { const r = outline(b.c, b.door); return <g><text x={b.x + (r.w * b.s) / 2} y={b.top} {...t} fontWeight={700} fontSize={11} textAnchor="middle">{b.name}</text><g transform={`translate(${b.x - r.x * b.s} ${b.y}) scale(${b.s})`}><Front c={b.c} door={b.door} fs={b.fs} /></g></g>; }
  return <BlockArt b={b} />;
}
