import { memo } from 'react';
import { clip, measure } from '../render/measure';
import { FONT, INK } from '../render/SymbolG';
import { ACT, HEAD, KEY, ROW, STEP, type Placed, type RungLayout, type SfcLayout } from '../plc/layout';
import { OPS } from '../plc/ladder';

/** Couleurs du tracé : celles du thème à l'écran, du noir sur le papier. */
interface Look { ink: string; mute: string; paper: string; soft: string; accent: string; bad: string }
export const SCREEN: Look = { ink: 'var(--ink)', mute: 'var(--mute)', paper: 'var(--panel)', soft: 'var(--tile)', accent: 'var(--accent)', bad: 'var(--bad)' };
export const PRINT: Look = { ink: INK, mute: '#5b6472', paper: '#ffffff', soft: '#eef0f3', accent: INK, bad: INK };
/** Courant présent. */
const ON = '#00a05a';
interface Txt { x: number; y: number; s: string; size: number; bold?: boolean; fill: string; an?: 'start' | 'middle' | 'end' }
const T = ({ x, y, s, size, bold, fill, an = 'start' }: Txt) => <text x={x} y={y} fontFamily={FONT} fontSize={size} fontWeight={bold ? 700 : 500} fill={fill} textAnchor={an}>{s}</text>;

/** Valeurs en cours : courant à la sortie de chaque élément ; contacts fermés, même sans courant (`yes`) ; durée, compte ou nombre en cours (`text`) et son avancement (`k`). `run` : l'appareil fonctionne. */
export interface LiveRung { run: boolean; on: Map<string, boolean>; yes: Set<string>; val: Map<string, { text: string; k?: number }> }
export const RungArt = memo(function RungArt({ l, look, live, sel, bad, ghost }: { l: RungLayout; look: Look; live?: LiveRung; sel?: string; /** éléments en erreur */ bad?: Set<string>; /** élément pas encore posé */ ghost?: string }) {
  const on = (src: string) => !!live && (src ? !!live.on.get(src) : live.run), idle = live ? look.mute : look.ink;
  const cold = l.traces.filter((t) => !on(t.src)), hot = l.traces.filter((t) => on(t.src)), d = (a: typeof cold) => a.map((t) => `M${t.x1} ${t.y1}L${t.x2} ${t.y2}`).join('');
  return (
    <>
      {cold.length > 0 && <path d={d(cold)} fill="none" stroke={idle} strokeWidth={2} strokeLinecap="square" />}
      {hot.length > 0 && <path d={d(hot)} fill="none" stroke={ON} strokeWidth={3.4} strokeLinecap="square" />}
      {l.items.map((p) => <Item key={p.it.id} p={p} look={look} live={live} sel={sel === p.it.id} bad={!!bad?.has(p.it.id)} ghost={ghost === p.it.id} />)}
    </>
  );
});
function Item({ p, look, live, sel, bad, ghost }: { p: Placed; look: Look; live?: LiveRung; sel: boolean; bad: boolean; ghost: boolean }) {
  const { it, x, y, w, half, t } = p, mid = x + w / 2, kind = OPS[it.op].kind, out = !!live?.on.get(it.id);
  const ink = bad ? look.bad : ghost || sel ? look.accent : out ? ON : look.ink, a = { fill: 'none', stroke: ink, strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round', strokeDasharray: ghost ? '4 4' : undefined } as const, name = bad && t.top === '?' ? look.bad : look.ink;
  if (kind === 'contact' || kind === 'coil') {
    const cmp = it.op === 'cmp', glow = !ghost && (out || !!live?.yes.has(it.id));
    return (
      <g data-id={it.id}>
        {glow && <rect x={mid - half} y={y - 12} width={2 * half} height={24} rx={kind === 'coil' ? 12 : 0} fill={ON} fillOpacity={0.25} stroke="none" />}
        {kind === 'contact'
          ? <path d={`M${mid - half} ${y - 13}V${y + 13}M${mid + half} ${y - 13}V${y + 13}${t.sign === '/' ? `M${mid - half + 4} ${y + 11}L${mid + half - 4} ${y - 11}` : ''}`} {...a} />
          : <path d={`M${mid - half + 6} ${y - 12.5}Q${mid - half - 6} ${y} ${mid - half + 6} ${y + 12.5}M${mid + half - 6} ${y - 12.5}Q${mid + half + 6} ${y} ${mid + half - 6} ${y + 12.5}${t.sign === '/' ? `M${mid - 5} ${y + 8}L${mid + 5} ${y - 8}` : ''}`} {...a} />}
        {t.sign && t.sign !== '/' && <T x={mid} y={y + (cmp ? 5.5 : 5)} s={t.sign} size={cmp ? 16 : 13} bold fill={ink} an="middle" />}
        {t.top && !ghost && <T x={mid} y={y - 20} s={clip(t.top, 13, w - 4, true)} size={13} bold fill={name} an="middle" />}
        {cmp && live && <T x={mid} y={y + 44} s={live.val.get(it.id)?.text ?? ''} size={12} bold fill={ON} an="middle" />}
        {t.sub && !ghost && (cmp ? <T x={mid} y={y + 29} s={clip(t.sub, 13, w - 4, true)} size={13} bold fill={bad && t.sub === '?' ? look.bad : look.ink} an="middle" /> : <T x={mid} y={y + 28} s={t.sub} size={11.5} fill={look.mute} an="middle" />)}
      </g>
    );
  }
  const l = mid - half, top = y - HEAD, h = 2 * HEAD + t.rows.length * ROW + 4, v = live?.val.get(it.id);
  return (
    <g data-id={it.id}>
      <rect x={l} y={top} width={2 * half} height={h} rx={5} fill={ghost ? 'none' : look.paper} stroke="none" />
      {v?.k !== undefined && <rect x={l + 2} y={top + h - 6} width={Math.max(0, (2 * half - 4) * Math.min(1, v.k))} height={4} rx={2} fill={ON} />}
      <path d={`M${l} ${y + HEAD}H${l + 2 * half}`} stroke={ink} strokeWidth={1} opacity={0.5} />
      <rect x={l} y={top} width={2 * half} height={h} rx={5} {...a} strokeWidth={2} />
      <T x={mid} y={y + 5} s={t.sign} size={13} bold fill={ink} an="middle" />
      {kind === 'box' && !ghost && <><T x={l + 6} y={y + 4.5} s={it.op === 'ctu' ? 'CU' : it.op === 'ctd' ? 'CD' : 'IN'} size={11} fill={look.mute} /><T x={l + 2 * half - 6} y={y + 4.5} s="Q" size={11} fill={look.mute} an="end" /></>}
      {t.top && !ghost && <T x={mid} y={top - 7} s={clip(t.top, 13, w, true)} size={13} bold fill={name} an="middle" />}
      {!ghost && t.rows.map(([k, s], i) => {
        const at = y + HEAD + 13.5 + i * ROW, run = k === 'ET' || k === 'CV' || (!!v && k === 'OUT'), text = run ? v?.text ?? '' : s;
        return <g key={k}><T x={l + 6} y={at} s={k} size={11} fill={look.mute} /><T x={l + KEY + 4} y={at} s={clip(text, 12.5, 2 * half - KEY - 8, true)} size={12.5} bold fill={text === '?' ? look.bad : run ? ON : look.ink} /></g>;
      })}
    </g>
  );
}

/** Étapes actives, transitions que l'on peut franchir et valeurs vraies. */
export interface LiveSfc { steps: Set<number>; trs: Map<string, 'ready' | 'true'>; acts: Set<string> }
export const SfcArt = memo(function SfcArt({ l, look, live, sel, bad }: { l: SfcLayout; look: Look; live?: LiveSfc; sel?: string; bad?: Set<string> }) {
  const tint = (id: string) => (bad?.has(id) ? look.bad : sel === id ? look.accent : look.ink);
  return (
    <>
      <path d={l.lines.map((q) => q.d).join('')} fill="none" stroke={look.ink} strokeWidth={1.8} strokeLinecap="square" />
      {l.tips.map((t, i) => <path key={i} d={`M${t.x} ${t.y - 7}l5.5 11h-11z`} fill={look.ink} />)}
      {l.forks.filter((f) => f.id === sel).map((f) => <path key={f.id} d={f.k === 'and' ? `M${f.x1} ${f.y - 2.5}H${f.x2}M${f.x1} ${f.y + 2.5}H${f.x2}` : `M${f.x1 + 10} ${f.y}H${f.x2 - 10}`} fill="none" stroke={look.accent} strokeWidth={3.4} />)}
      {l.steps.map(({ st, x, y }) => {
        const on = !!live?.steps.has(st.n), c = on ? ON : tint(st.id), acts = st.acts.length > 0;
        return (
          <g key={st.id} data-id={st.id} data-on={on || undefined}>
            <rect x={x} y={y} width={STEP} height={STEP} fill={look.paper} stroke={c} strokeWidth={on || sel === st.id ? 3 : 2} />
            {on && <rect x={x} y={y} width={STEP} height={STEP} fill={ON} fillOpacity={0.22} />}
            {st.init && <rect x={x + 5} y={y + 5} width={STEP - 10} height={STEP - 10} fill="none" stroke={c} strokeWidth={1.8} />}
            <T x={x + STEP / 2} y={y + STEP / 2 + 6.5} s={String(st.n)} size={st.n > 99 ? 15 : 18} bold fill={on ? ON : tint(st.id)} an="middle" />
            {on && <circle cx={x + STEP / 2} cy={y + STEP - 7} r={3} fill={ON} />}
            {st.label && <T x={x + STEP + (acts ? 20 : 10)} y={acts ? y + 5 : y + STEP / 2 + 4} s={st.label} size={12} fill={look.mute} />}
          </g>
        );
      })}
      {l.acts.map(({ a, x, y, w, t }) => {
        const on = !!live?.acts.has(a.id), c = on ? ON : t.bad || bad?.has(a.id) ? look.bad : sel === a.id ? look.accent : look.ink, in0 = t.edge ? 24 : t.force ? 14 : 10;
        return (
          <g key={a.id} data-id={a.id}>
            <rect x={x} y={y} width={w} height={ACT} fill={look.paper} stroke={c} strokeWidth={on || sel === a.id ? 2.6 : 1.7} />
            {on && <rect x={x} y={y} width={w} height={ACT} fill={ON} fillOpacity={0.2} />}
            {t.force && <rect x={x + 4} y={y + 4} width={w - 8} height={ACT - 8} fill="none" stroke={c} strokeWidth={1.2} />}
            {t.edge && <path d={t.edge === 'up' ? `M${x + 12} ${y + ACT - 5}V${y + 6}m-4.5 5l4.5 -5l4.5 5` : `M${x + 12} ${y + 5}V${y + ACT - 6}m-4.5 -5l4.5 5l4.5 -5`} fill="none" stroke={c} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />}
            {t.edge && <path d={`M${x + 20} ${y}v${ACT}`} stroke={c} strokeWidth={1.2} />}
            <T x={x + in0} y={y + 17.5} s={t.text} size={13} bold={a.k !== 'txt'} fill={t.bad ? look.bad : look.ink} />
            {t.when && <T x={x + 14} y={y - 5} s={t.when} size={12} fill={look.ink} />}
          </g>
        );
      })}
      {l.trs.map((t) => {
        const s = live?.trs.get(t.id), c = s === 'ready' ? ON : tint(t.id);
        return (
          <g key={t.id} data-id={t.id}>
            <path d={`M${t.x - 16} ${t.y}h32`} stroke={c} strokeWidth={s === 'ready' ? 5.5 : 4} />
            <T x={t.x + 24} y={t.y + 5} s={t.text} size={13.5} bold fill={t.text === '?' ? look.bad : s ? ON : sel === t.id ? look.accent : look.ink} />
          </g>
        );
      })}
      {l.gos.filter((g) => !g.loop).map((g) => <g key={g.id} data-id={g.id}><path d={`M${g.x} ${g.y + 30}l-5.5 -10h11z`} fill={tint(g.id)} /><T x={g.x} y={g.y + 45} s={String(g.to)} size={14} bold fill={tint(g.id)} an="middle" /></g>)}
      {l.gos.filter((g) => g.loop && g.id === sel).map((g) => <path key={g.id} d={`M${g.x} ${g.y}v14h-26`} fill="none" stroke={look.accent} strokeWidth={3.4} />)}
    </>
  );
});
export const widthOf = (s: string, size: number, bold = false) => measure(s, size, bold);
