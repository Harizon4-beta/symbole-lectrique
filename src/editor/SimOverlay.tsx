import type { Folio, SymbolDef } from '../model/types';
import { symBox, termPositions, tf } from '../model/geom';
import type { SimFrame } from '../sim/engine';
import { FONT } from '../render/SymbolG';
import { ScreenView, screenAt } from './Screens';

/** Repères visuels de la simulation : organes manœuvrables, moteurs, mesures, décomptes. */
export function SimOverlay({ folio, def, frame, usable, width }: { folio: Folio; def: (id: string) => SymbolDef; frame: SimFrame; usable: (id: string) => boolean; width: number }) {
  return (
    <g>
      {folio.syms.map((s) => {
        const d = def(s.def), b = symBox(d, s), out = [];
        const pins = frame.pins.get(s.id);
        if (usable(s.id) && !pins) out.push(<rect key="u" x={b.x - 4} y={b.y - 3} width={b.w + 8} height={b.h + 6} rx={8} className={`usable${frame.on.get(s.id) ? ' on' : ''}`} />);
        const role = d.sim?.role, glow = role === 'lamp' || role === 'led';
        if (frame.lit.has(s.id) && role && !glow && !d.sim!.feed) out.push(<rect key="l" x={b.x - 4} y={b.y + 14} width={b.w + 8} height={Math.max(20, b.h - 28)} rx={6} className="lit" />);
        if (frame.lit.has(s.id) && glow) out.push(<circle key="h" {...center(d, s)} r={20} className="halo" opacity={0.25 + 0.45 * frame.lit.get(s.id)!} />);
        const m = frame.motors.get(s.id);
        if (m) {
          // Un moteur raccordé aussi par le bas laisse la place à ses fils : l'état s'écrit sur le côté.
          const c = center(d, s), r = 36, side = termPositions(d, s).some((t) => t.dir === 'S');
          out.push(
            <g key="m" transform={`translate(${c.cx} ${c.cy})`}>
              <g className={m.fault ? 'spin fault' : m.dir > 0 ? 'spin' : m.dir < 0 ? 'spin rev' : 'spin hold'}>
                {m.dir >= 0
                  ? <path d={`M0 ${-r}A${r} ${r} 0 0 1 ${r} 0M0 ${r}A${r} ${r} 0 0 1 ${-r} 0`} /> : <path d={`M0 ${-r}A${r} ${r} 0 0 0 ${-r} 0M0 ${r}A${r} ${r} 0 0 0 ${r} 0`} />}
                {!m.fault && !!m.dir && (m.dir > 0 ? <path className="tip" d={`M${r - 6} -5L${r} 6L${r + 6} -5ZM${-r - 6} 5L${-r} -6L${-r + 6} 5Z`} /> : <path className="tip" d={`M${-r - 6} -5L${-r} 6L${-r + 6} -5ZM${r - 6} 5L${r} -6L${r + 6} 5Z`} />)}
              </g>
              <text y={side ? 22 : r + 20} textAnchor={side ? 'start' : 'middle'} fontFamily={FONT} fontWeight={700} fontSize={13} className={m.fault ? 'bad' : 'good'}>
                {side ? m.info.split(' · ').map((t, i) => <tspan key={t} x={48} dy={i * 16}>{t}</tspan>) : m.info}
              </text>
            </g>,
          );
        }
        if (pins?.length) {
          // Chaque broche raccordée porte son niveau, à toucher pour le changer.
          const at = termPositions(d, s);
          out.push(...pins.map((q) => {
            const t = at[q.i], w = Math.max(16, q.s.length * 6 + 8), u = { N: [0, 1], S: [0, -1], E: [-1, 0], W: [1, 0] }[t.dir];
            const x = t.x + u[0] * (10 - (w - 16) / 2), y = t.y + u[1] * 10;
            return (
              <g key={`p${q.i}`} data-pin={t.n} data-level={q.s} transform={`translate(${x} ${y})`} className={`pin${q.out ? ' out' : ''}${q.hi ? ' hi' : ''}`}>
                <rect x={-w / 2} y={-8} width={w} height={16} rx={4} />
                {q.s === '~' ? <path d="M-6 4V-4H-2V4H2V-4H6V4" /> : <text y={4} textAnchor="middle" fontFamily={FONT} fontWeight={700} fontSize={11}>{q.s}</text>}
              </g>
            );
          }));
        }
        const read = frame.readings.get(s.id) ?? (frame.timers.has(s.id) ? `${frame.timers.get(s.id)!.toFixed(1)} s` : undefined);
        if (read) {
          const w = read.length * 7 + 14;
          out.push(<g key="r" transform={`translate(${b.x + b.w + 8} ${b.y + b.h / 2 + (frame.timers.has(s.id) ? 22 : 0)})`}><rect y={-11} width={w} height={20} rx={5} fill="#1b1f3b" /><text x={w / 2} y={4} textAnchor="middle" fontFamily={FONT} fontWeight={700} fontSize={13} fill="#fff">{read}</text></g>);
        }
        const screen = frame.screens.get(s.id);
        if (screen) { const z = screenAt(screen, d, s, width); out.push(<g key="e" data-screen={s.id} transform={`translate(${z.x} ${z.y})`}><ScreenView s={screen} /></g>); }
        return out.length ? <g key={s.id}>{out}</g> : null;
      })}
    </g>
  );
}
/** Centre du premier cercle du symbole, sinon de son encombrement. */
function center(d: SymbolDef, s: Folio['syms'][number]) {
  const big = d.prims.reduce<{ x: number; y: number; r: number } | null>((a, p) => (p.k === 'c' && p.r >= 10 && (!a || p.r > a.r) ? p : a), null);
  const b = symBox(d, s), c = big ? tf(s, big) : { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  return { cx: c.x, cy: c.y };
}
