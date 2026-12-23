import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { durText, isWord } from '../plc/expr';
import type { VarInfo } from '../plc/io';
import { isSystem } from '../plc/machine';
import type { Live } from '../sim/prog';
import { openPart, patchVar } from '../store/prog';
import { focusOn, toast, useApp } from '../store/app';
import type { Ctx } from './context';

const get = useApp.getState;
/** Donne un nom à une variable, s'il est valable et libre. Vrai si c'est fait. */
export function nameVar(ctx: Ctx, a: string, s: string): boolean {
  const t = s.trim().replace(/[\s'’-]+/g, '_'), other = t && ctx.names.find(t);
  if (t && !/^[\p{L}_][\p{L}\d_]*$/u.test(t)) { toast('Un nom commence par une lettre et ne contient que des lettres, des chiffres et _'); return false; }
  if (other && other !== a) { toast(`${t} désigne déjà ${other}`); return false; }
  patchVar(ctx.prog.id, a, { n: t || undefined });
  return true;
}

/** Table des variables : entrées et sorties avec ce qui leur est raccordé, mémoires, temporisations et compteurs. */
export function VarTable({ ctx, live }: { ctx: Ctx; live?: Live }) {
  const { vars, dev } = ctx, board = dev?.kind === 'board', own = (v: VarInfo) => !v.point && !isSystem(v.a), used = (v: VarInfo) => !!v.point && (!board || !!v.wired || ctx.cites.has(v.a) || !!v.n);
  const groups: [string, VarInfo[]][] = [
    ...(board ? [['Broches', vars.filter(used)] as [string, VarInfo[]]] : [
      ['Entrées', vars.filter((v) => v.point?.dir === 'in' && !v.point.num)], ['Entrées analogiques', vars.filter((v) => v.point?.dir === 'in' && v.point.num)],
      ['Sorties', vars.filter((v) => v.point?.dir === 'out' && !v.point.num)], ['Sorties analogiques', vars.filter((v) => v.point?.dir === 'out' && v.point.num)],
    ] as [string, VarInfo[]][]),
    ['Mémoires', vars.filter((v) => own(v) && v.a[0] === 'M' && !isWord(v.a))], ['Mots et réels', vars.filter((v) => own(v) && v.a[0] === 'M' && isWord(v.a))],
    ['Temporisations', vars.filter((v) => own(v) && v.a[0] === 'T')], ['Compteurs', vars.filter((v) => own(v) && v.a[0] === 'C')],
    ['Adresses absentes de l’appareil', vars.filter((v) => own(v) && !/^[MTC]/.test(v.a))],
  ];
  return (
    <div className="vars">
      <p className="note">Les noms viennent des repères du schéma. Ceux que vous saisissez ici les remplacent, dans ce programme et dans ses exports.</p>
      {groups.filter(([, l]) => l.length).map(([name, l]) => (
        <section key={name}>
          <h3>{name}</h3>
          <div className="vtab">{l.map((v) => <Row key={v.a} ctx={ctx} v={v} live={live} board={board} />)}</div>
        </section>
      ))}
    </div>
  );
}
function Row({ ctx, v, live, board }: { ctx: Ctx; v: VarInfo; live?: Live; board: boolean }) {
  const [open, setOpen] = useState(false), uses = ctx.cites.get(v.a) ?? [], own = ctx.prog.vars[v.a] ?? {}, part = (id: string) => ctx.prog.parts.find((p) => p.id === id)?.name ?? '';
  const val = !live?.run ? '' : v.a[0] === 'T' ? durText(Math.floor(live.get(`${v.a}.ET`) / 100) * 100) : v.a[0] === 'C' ? String(live.get(`${v.a}.CV`)) : String(Number(live.get(v.a).toPrecision(6))).replace('.', ',');
  const show = () => { const p = get().project!, f = p.folios.findIndex((x) => x.syms.some((s) => s.id === v.wired!.id)); if (f >= 0) focusOn(f, [v.wired!.id]); };
  const cell = (k: 'n' | 'c', hint: string, label: string) => (
    <input key={`${k}${own[k] ?? ''}`} defaultValue={own[k] ?? ''} placeholder={hint} aria-label={`${label} de ${v.a}`} disabled={!!live} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      onBlur={(e) => { const t = e.target.value.trim(); if (t === (own[k] ?? '')) return; if (k === 'c') patchVar(ctx.prog.id, v.a, { c: t || undefined }); else if (!nameVar(ctx, v.a, t)) e.target.value = own.n ?? ''; }} />
  );
  return (
    <div className={open ? 'vline open' : 'vline'} data-var-row={v.a}>
      <b className={val && val !== '0' ? 'on' : ''}>{v.a}</b>
      {cell('n', v.auto ? v.n! : 'Nom', 'Nom')}
      {cell('c', v.wired?.c ?? 'Désignation', 'Désignation')}
      {live ? <output>{val}</output> : <button className="uses" disabled={!uses.length} aria-expanded={open} onClick={() => setOpen(!open)}>{uses.length ? `${uses.length} fois` : 'Inutilisée'}{uses.length > 0 && <ChevronRight size={16} />}</button>}
      {(v.wired || board) && !live && (
        <div className="more">
          {v.wired && <button className="link" onClick={show}>Raccordée à {v.wired.n}{v.wired.nc && !v.up ? ' (contact NF : à 1 au repos)' : ''}</button>}
          {board && v.point!.dir !== 'in' && !uses.some((c) => c.w) && uses.length > 0 && <label className="up"><input type="checkbox" checked={!!own.up} onChange={(e) => patchVar(ctx.prog.id, v.a, { up: e.target.checked || undefined })} />Résistance de rappel interne : bouton vers GND, à 1 quand il est appuyé</label>}
        </div>
      )}
      {open && <div className="chips">{uses.map((c, i) => <button key={i} className="chip" onClick={() => openPart(ctx.prog.id, c.part, c.id)}>{ctx.prog.parts.length > 1 ? `${part(c.part)}, ` : ''}{c.at}</button>)}</div>}
    </div>
  );
}
