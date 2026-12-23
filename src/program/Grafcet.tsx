import { ArrowDownToLine, ArrowUpToLine, CornerUpLeft, GitFork, Merge, Rows2, SquarePlus, Split, StepForward, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { flat, steps } from '../plc/compile';
import { mapVars, nameOf, parseCond, varsOf, type Ex } from '../plc/expr';
import { addChoice, addParallel, findAction, findNode, inFork, jump, lower, nextStep, raise, rejoin, removeBranch, stepper, type Edit } from '../plc/grafcet';
import { layoutSfc } from '../plc/layout';
import { evaluate } from '../plc/machine';
import type { SfcPart } from '../plc/types';
import type { Live } from '../sim/prog';
import { patchSfc, removeCur } from '../store/prog';
import { useApp } from '../store/app';
import type { Sim } from '../editor/useSim';
import type { Ctx } from './context';
import { SCREEN, SfcArt, type LiveSfc } from './Drawing';
import { useSteady } from './hooks';
import { addAction } from './Settings';

const set = useApp.setState;
/** Valeur d'une condition pendant la simulation. Les fronts ne durent qu'un cycle : on ne les montre pas. */
function truth(x: Ex, get: (a: string) => number): boolean {
  switch (x.k) {
    case 'not': return !truth(x.x, get);
    case 'and': return x.l.every((y) => truth(y, get));
    case 'or': return x.l.some((y) => truth(y, get));
    case 'edge': return false;
    case 'late': return x.on && x.x.k === 'var' && /^X\d+$/.test(x.x.a) ? get(`${x.x.a}.T`) >= x.on && truth(x.x, get) : truth(x.x, get);
    case 'cmp': return !!evaluate({ ...x, a: num(x.a), b: num(x.b) }, get);
    default: return !!evaluate(x, get);
  }
}
const num = (x: Ex): Ex => mapVars(x, (a) => (/^C\d+$/.test(a) ? `${a}.CV` : /^(D|A|GPIO)\d+$/.test(a) ? `${a}:n` : a));

export function SfcView({ ctx, part, live, sim, wide, zoom }: { ctx: Ctx; part: SfcPart; live?: Live; sim: Sim; wide: boolean; zoom: number }) {
  const cur = useApp((s) => s.cur), aim = useApp((s) => s.aim), box = useRef<HTMLDivElement>(null), { prog, names } = ctx;
  const l = useMemo(() => layoutSfc(part.seq, names, (id) => prog.parts.find((p) => p.id === id)?.name), [part.seq, names, prog.parts]);
  const bad = useMemo(() => new Set(ctx.issues.filter((i) => i.level === 'error' && i.part === part.id).map((i) => i.id)), [ctx.issues, part.id]), sel = typeof cur?.at === 'string' ? cur.at : undefined;
  const conds = useMemo(() => new Map(l.trs.map((t) => [t.id, parseCond(t.c).x])), [l]), from = useMemo(() => new Map(flat(part.seq).links.map((q) => [q.id, q.from])), [part.seq]);
  const show = (id: string) => requestAnimationFrame(() => box.current?.querySelector(`[data-hit="${id}"]`)?.scrollIntoView({ block: 'center', inline: 'center' }));
  useEffect(() => {
    if (!aim || !(findNode(part.seq, aim.id) || findAction(part.seq, aim.id))) return;
    set({ cur: { at: aim.id }, tune: null });
    show(aim.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aim]);
  // Un élément que l'on vient d'ajouter se voit toujours.
  useEffect(() => { if (sel) requestAnimationFrame(() => box.current?.querySelector(`[data-hit="${sel}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })); }, [sel]);
  const pick = (id: string, open = false) => set({ cur: { at: id }, tune: wide || open || sel === id ? { id } : null, sel: [] });
  const steady = useSteady<LiveSfc>();
  const situation = ({ run, get }: Live): LiveSfc => {
    if (!run) return { steps: new Set(), trs: new Map(), acts: new Set() };
    const on = new Set(l.steps.filter((s) => get(`X${s.st.n}`)).map((s) => s.st.n)), all = (n: number[] = []) => n.length > 0 && n.every((x) => on.has(x));
    return {
      steps: on, trs: new Map(l.trs.flatMap((t): [string, 'ready' | 'true'][] => { const x = conds.get(t.id); return x && truth(x, get) ? [[t.id, all(from.get(t.id)) ? 'ready' : 'true']] : []; })),
      acts: new Set(l.acts.filter(({ a, step }) => { const c = a.k === 'on' && a.if ? parseCond(a.if).x : undefined; return on.has(step.n) && a.k !== 'txt' && (a.k !== 'on' || !a.if || (!!c && truth(c, get))); }).map((x) => x.a.id)),
    };
  };
  const now = live && situation(live), on = now && steady('', `${[...now.steps]}|${[...now.trs]}|${[...now.acts]}`, now);
  /** En simulation, toucher une réceptivité agit sur sa première entrée. */
  const press = (c: string) => { const x = parseCond(c).x; for (const a of x ? varsOf(x) : []) { const h = sim.handle(prog.id, a); if (h) { sim.press(h.id, h.ch); return h.id; } } return undefined; };
  const held = useRef<string | undefined>(undefined), up = () => { if (held.current) sim.release(held.current); held.current = undefined; };
  const act = (e: Edit) => { if (!e) return; patchSfc(prog.id, part.id, e.seq); set({ cur: e.sel ? { at: e.sel } : null, tune: null }); };
  return (
    <div className="sfc" ref={box}>
      <svg width={l.w * zoom} height={l.h * zoom} viewBox={`0 0 ${l.w} ${l.h}`} role="group" aria-label={part.name}>
        <SfcArt l={l} look={SCREEN} live={on} sel={live ? undefined : sel} bad={bad} />
        {!live && l.forks.map((f) => <rect key={f.id} className="hit" data-hit={f.id} role="button" aria-label={f.k === 'or' ? 'Choix de séquence' : 'Séquences simultanées'} x={f.x1} y={f.y - 11} width={f.x2 - f.x1} height={22} onClick={() => pick(f.id)} />)}
        {l.trs.map((t) => <rect key={t.id} className="hit" data-hit={t.id} data-kind="tr" role="button" aria-label={`Transition ${t.text}`} x={t.x - 24} y={t.y - 17} width={Math.max(60, t.w + 28)} height={34}
          onClick={live ? undefined : () => pick(t.id, !t.c.trim())} onPointerDown={live ? (e) => { e.currentTarget.setPointerCapture(e.pointerId); held.current = press(t.c); } : undefined} onPointerUp={up} onPointerCancel={up} />)}
        {!live && l.steps.map((s) => <rect key={s.st.id} className="hit" data-hit={s.st.id} data-kind="step" data-n={s.st.n} role="button" aria-label={`Étape ${s.st.n}`} x={s.x - 2} y={s.y - 2} width={50} height={50} onClick={() => pick(s.st.id)} />)}
        {!live && l.acts.map((a) => <rect key={a.a.id} className="hit" data-hit={a.a.id} data-kind="act" role="button" aria-label={`Action ${a.t.text}`} x={a.x} y={a.y - (a.t.when ? 16 : 0)} width={a.w} height={26 + (a.t.when ? 16 : 0)} onClick={() => pick(a.a.id, a.t.bad)} />)}
        {!live && l.gos.map((g) => <rect key={g.id} className="hit" data-hit={g.id} data-kind="go" role="button" aria-label={`Renvoi à l’étape ${g.to}`} x={g.x - (g.loop ? 40 : 20)} y={g.y + (g.loop ? 2 : 0)} width={g.loop ? 60 : 40} height={g.loop ? 24 : 48} onClick={() => pick(g.id)} />)}
        {!live && l.ends.map((e) => <g key={e.id} className="spot" data-end={e.id} role="button" aria-label="Étape suivante" onClick={() => act(nextStep(part.seq, e.id, stepper(prog.parts, part.id)()))}><path d={`M${e.x} ${e.y}v10`} stroke="var(--accent)" strokeDasharray="3 3" /><circle cx={e.x} cy={e.y + 20} r={20} fill="transparent" /><circle className="dot-p" cx={e.x} cy={e.y + 20} r={11} /><path d={`M${e.x - 5} ${e.y + 20}h10m-5 -5v10`} /></g>)}
      </svg>
    </div>
  );
}

/** Barre du haut : ce que l'on peut faire de l'élément choisi. */
export function SfcBar({ ctx, part }: { ctx: Ctx; part: SfcPart }) {
  const cur = useApp((s) => s.cur), id = typeof cur?.at === 'string' ? cur.at : '', { prog } = ctx, node = id ? findNode(part.seq, id) : undefined, a = id ? findAction(part.seq, id) : undefined;
  if (!node) return null;
  const go = (e: Edit) => (e ? () => { patchSfc(prog.id, part.id, e.seq); set({ cur: e.sel ? { at: e.sel } : null, tune: null }); } : undefined), fork = inFork(part.seq, id), branch = fork && !a ? removeBranch(part.seq, id) : null;
  const name = a ? a.act.v && a.act.k !== 'force' ? nameOf(a.act.v, ctx.names) : 'Action' : node.k === 'step' ? `Étape ${node.n}` : node.k === 'tr' ? 'Réceptivité' : node.k === 'go' ? `Renvoi à ${node.to}` : node.k === 'or' ? 'Choix de séquence' : 'Séquences simultanées';
  const down = lower(part.seq, id), higher = raise(part.seq, id);
  return (
    <div className="selbar" role="toolbar" aria-label="Actions sur l’élément">
      {node.k === 'or' || node.k === 'and' ? <span className="count">{name}</span> : <button className="tag" data-testid="tune" onClick={() => set({ tune: { id } })}><b>{name}</b></button>}
      <i className="sep" />
      {(down || higher) && !a && <><button className="ico" disabled={!down} title="Rejoindre les autres branches plus bas" aria-label="Rejoindre plus bas" data-testid="lower" onClick={go(down)}><ArrowDownToLine size={20} /></button><button className="ico" disabled={!higher} title="Rejoindre les autres branches plus haut" aria-label="Rejoindre plus haut" data-testid="raise" onClick={go(higher)}><ArrowUpToLine size={20} /></button></>}
      {branch && <button className="ico" title="Supprimer cette branche" aria-label="Supprimer cette branche" data-testid="del-branch" onClick={go(branch)}><GitFork size={20} /><X size={12} className="mini-x" /></button>}
      <button className="ico danger" title="Supprimer" aria-label="Supprimer" data-testid="prog-delete" onClick={removeCur}><Trash2 size={20} /></button>
      <button className="ico" title="Désélectionner" aria-label="Désélectionner" onClick={() => set({ cur: null, tune: null })}><X size={20} /></button>
    </div>
  );
}

/** Ce que l'on ajoute à l'endroit choisi ; sans choix, à la fin du GRAFCET. */
export function SfcTools({ ctx, part }: { ctx: Ctx; part: SfcPart }) {
  const cur = useApp((s) => s.cur), at = typeof cur?.at === 'string' ? cur.at : '', { prog } = ctx, all = [...steps(part.seq)], hit = at ? findAction(part.seq, at)?.step ?? findNode(part.seq, at) : undefined;
  const id = (hit ?? part.seq[part.seq.length - 1])?.id ?? '', next = () => stepper(prog.parts, part.id), st = hit?.k === 'step' ? hit : undefined;
  const run = (e: Edit) => { if (!e) return; patchSfc(prog.id, part.id, e.seq); const n = e.sel ? findNode(e.seq, e.sel) : undefined; set({ cur: e.sel ? { at: e.sel } : null, tune: n?.k === 'go' ? { id: n.id } : null }); };
  const tool = (key: string, icon: ReactNode, name: string, title: string, e: Edit | (() => void)) => <button key={key} data-tool-sfc={key} title={title} disabled={!e} onClick={() => (typeof e === 'function' ? e() : run(e))}>{icon}<span>{name}</span></button>;
  const home = all.find((s) => s.init)?.n ?? all[0]?.n ?? 0;
  return (
    <div className="ptools text" role="toolbar" aria-label="Éléments du GRAFCET">
      <div>
        {tool('step', <StepForward size={22} />, 'Étape suivante', 'Ajoute une transition et une étape', nextStep(part.seq, id, next()()))}
        {tool('act', <SquarePlus size={22} />, 'Action', 'Ajoute une action à l’étape choisie', st ? () => addAction(ctx, part, st) : null as unknown as Edit)}
        {tool('or', <Split size={22} className="flip" />, 'Choix (OU)', 'Plusieurs suites possibles : une seule est prise', hit ? addChoice(part.seq, id, next()) : null)}
        {tool('and', <Rows2 size={22} className="turn90" />, 'Simultané (ET)', 'Une séquence qui avance en même temps', hit ? addParallel(part.seq, id, next()()) : null)}
        {tool('go', <CornerUpLeft size={22} />, 'Renvoi', 'Retour ou saut à une étape', jump(part.seq, id, home))}
        {tool('join', <Merge size={22} className="flip" />, 'Rejoindre', 'La branche rejoint les autres', hit ? rejoin(part.seq, id, next()) : null)}
      </div>
    </div>
  );
}
