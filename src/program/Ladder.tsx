import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Copy, EllipsisVertical, FoldHorizontal, GitFork, Plus, Trash2, UnfoldHorizontal, X } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react';
import { uid } from '../model/geom';
import { freeUnit } from '../plc/cite';
import { items } from '../plc/compile';
import { duration, nameOf, numeric, parseCond, parseNum, type Ex, type Names } from '../plc/expr';
import { caretFor, findItem, growCaret, inBranch, insert, missing, moveItem, narrow, newItem, newRung, OPS, renew, validCaret, widen, type Caret } from '../plc/ladder';
import { flow, layoutRung, liveText, type Placed } from '../plc/layout';
import { evaluate } from '../plc/machine';
import type { LadItem, LadOp, LadPart, Rung } from '../plc/types';
import type { Live } from '../sim/prog';
import { patchLad, patchNet, removeCur } from '../store/prog';
import { toast, useApp } from '../store/app';
import type { Sim } from '../editor/useSim';
import type { Ctx } from './context';
import { RungArt, SCREEN, type LiveRung } from './Drawing';
import { useStable, useSteady } from './hooks';
import { FONT } from '../render/SymbolG';

type Cur = { rung?: string; at: string | Caret } | null;
const GHOST = 'ghost', set = useApp.setState;

/** Petit dessin d'un élément, pour la palette. */
export function OpIcon({ op }: { op: LadOp }) {
  const { kind, sign } = OPS[op], s = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round' } as const, txt = (t: string, size = 12) => <text x={22} y={14 + size * 0.36} textAnchor="middle" fontSize={size} fontFamily={FONT} fontWeight={700} fill="currentColor">{t}</text>;
  if (kind === 'contact' && op !== 'not') return <svg width={44} height={28} viewBox="0 0 44 28" aria-hidden="true"><path d={`M2 14h11M31 14h11M13 4v20M31 4v20${op === 'nc' ? 'M17 22L27 6' : ''}`} {...s} />{op === 'p' && <path d="M22 21V8m-4.5 4.5L22 8l4.5 4.5" {...s} />}{op === 'n' && <path d="M22 7v13m-4.5 -4.5L22 20l4.5 -4.5" {...s} />}{op === 'cmp' && txt('≥', 17)}</svg>;
  if (kind === 'coil') return <svg width={44} height={28} viewBox="0 0 44 28" aria-hidden="true"><path d={`M2 14h9M33 14h9M17 3Q5 14 17 25M27 3Q39 14 27 25${op === 'nout' ? 'M18 21L26 7' : ''}`} {...s} />{op !== 'nout' && sign && txt(sign, 14)}</svg>;
  return <svg width={44} height={28} viewBox="0 0 44 28" aria-hidden="true"><rect x={3} y={3} width={38} height={22} rx={3.5} {...s} strokeWidth={2} />{txt(op === 'scale' ? '0-100' : op === 'calc' ? '+ − ×' : sign, op === 'scale' || op === 'calc' ? 11.5 : 12.5)}</svg>;
}
const PALETTE: [LadOp, string][][] = [
  [['no', 'Contact NO'], ['nc', 'Contact NF'], ['p', 'Front montant'], ['n', 'Front descendant'], ['cmp', 'Comparer'], ['not', 'Inverser']],
  [['out', 'Bobine'], ['nout', 'Bobine inversée'], ['set', 'Mise à 1'], ['rst', 'Mise à 0']],
  [['ton', 'Retard montée'], ['tof', 'Retard retombée'], ['tp', 'Impulsion'], ['ctu', 'Compteur'], ['ctd', 'Décompteur']],
  [['mov', 'Copier'], ['calc', 'Calculer'], ['scale', 'Échelle']],
];

export function LadderView({ ctx, part, live, sim, wide, zoom, width }: { ctx: Ctx; part: LadPart; live?: Live; sim: Sim; wide: boolean; zoom: number; width: number }) {
  const cur = useApp((s) => s.cur), aim = useApp((s) => s.aim), box = useRef<HTMLDivElement>(null), { prog } = ctx;
  const w = Math.max(240, (width - 36) / zoom), bad = useMemo(() => new Set(ctx.issues.filter((i) => i.level === 'error' && i.part === part.id).map((i) => i.id)), [ctx.issues, part.id]);
  // Un élément demandé d'ailleurs : on le montre.
  useEffect(() => {
    const r = aim && part.rungs.find((x) => x.id === aim.id || [...items(x.net)].some((i) => i.id === aim.id));
    if (!r) return;
    set({ cur: r.id === aim.id ? null : { rung: r.id, at: aim.id }, tune: null });
    requestAnimationFrame(() => box.current?.querySelector(`[data-rung="${r.id}"]`)?.scrollIntoView({ block: 'center' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aim]);
  const pick = (rung: string, at: string | Caret) => {
    const same = typeof at === 'string' && cur?.at === at;
    set({ cur: { rung, at }, tune: typeof at === 'string' && (wide || same) ? { id: at } : null, sel: [] });
  };
  const rungs = (f: (r: Rung[]) => Rung[]) => patchLad(prog.id, part.id, (x) => ({ ...x, rungs: f(x.rungs) }));
  const addRung = (at: number) => { const r = newRung(); rungs((l) => [...l.slice(0, at), r, ...l.slice(at)]); set({ cur: { rung: r.id, at: { k: 'gap', ser: r.net.id, i: 0 } }, tune: null }); };
  const steady = useSteady<LiveRung>();
  const on = useStable({
    pick, release: (id: string) => sim.release(id),
    press: (it: LadItem) => {
      const h = it.v ? sim.handle(prog.id, it.v) : undefined;
      if (h) sim.press(h.id, h.ch); else if (it.v) sim.poke(prog.id, it.v);
      return h?.id;
    },
    title: (id: string, t: string) => rungs((l) => l.map((x) => (x.id === id ? { id: x.id, net: x.net, ...(t.trim() ? { title: t.trim() } : {}) } : x))),
    act: (id: string, a: RungAct) => {
      const i = part.rungs.findIndex((x) => x.id === id), r = part.rungs[i];
      if (!r) return;
      if (a === 'before' || a === 'after') addRung(a === 'after' ? i + 1 : i);
      else if (a === 'copy') { const c = { ...r, id: uid(), net: renew(r.net) }; rungs((l) => [...l.slice(0, i + 1), c, ...l.slice(i + 1)]); set({ cur: null, tune: null }); }
      else if (a === 'del') { rungs((l) => l.filter((x) => x.id !== id)); set({ cur: null, tune: null }); toast('Réseau supprimé', true); }
      else rungs((l) => { const j = i + (a === 'up' ? -1 : 1), k = [...l]; [k[i], k[j]] = [k[j], k[i]]; return k; });
    },
  });
  return (
    <div className="rungs" ref={box}>
      {part.rungs.map((r, i) => (
        <RungRow key={r.id} r={r} i={i} n={part.rungs.length} names={ctx.names} w={w} zoom={zoom} cur={cur?.rung === r.id && !live ? cur : null} bad={bad} live={live && steady(r.id, ...liveOf(r, live))} on={on} />
      ))}
      {!live && <button className="add-rung" data-testid="add-rung" onClick={() => addRung(part.rungs.length)}><Plus size={20} />Nouveau réseau</button>}
      {live && !part.rungs.some((r) => r.net.n.length) && <p className="empty">Ce Ladder est vide.</p>}
    </div>
  );
}

type RungAct = 'before' | 'after' | 'copy' | 'up' | 'down' | 'del';
interface RowProps {
  r: Rung; i: number; n: number; names: Names; w: number; zoom: number; cur: Cur; bad: Set<string>; live?: LiveRung;
  on: { pick: (rung: string, at: string | Caret) => void; press: (it: LadItem) => string | undefined; release: (id: string) => void; title: (id: string, t: string) => void; act: (id: string, a: RungAct) => void };
}
const parsed = new Map<string, Ex | undefined>();
/** Valeur d'un nombre ou d'une comparaison du Ladder, pendant la simulation. */
const value = (s: string, get: (a: string) => number, cond = false) => {
  const k = `${cond}${s}`;
  if (!parsed.has(k)) { const x = (cond ? parseCond : parseNum)(s).x; parsed.set(k, x && (x.k === 'cmp' ? { ...x, a: numeric(x.a), b: numeric(x.b) } : numeric(x))); }
  const x = parsed.get(k);
  return x ? evaluate(x, get) : 0;
};
const num = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(5))).replace('.', ','));
/** Ce que montre une ligne pendant la simulation, précédé de sa signature : tant qu'elle est la même, rien n'a changé. */
function liveOf(r: Rung, { run, get }: Live): [string, LiveRung] {
  const met = (it: LadItem) => !!value(`[${it.a} ${it.f ?? '='} ${it.b}]`, get, true), on = run ? flow(r.net, get, met) : new Map<string, boolean>(), yes = new Set<string>(), val: LiveRung['val'] = new Map();
  for (const it of run ? items(r.net) : []) {
    const kind = OPS[it.op].kind;
    if (it.op === 'cmp' ? met(it) : (it.op === 'no' || it.op === 'nc') && it.v && !!get(it.v) === (it.op === 'no')) yes.add(it.id);
    if (it.op === 'cmp') { if (it.a) val.set(it.id, { text: num(value(it.a, get)) }); }
    else if (it.v && kind === 'calc') val.set(it.id, { text: num(value(it.v, get)) });
    else if (it.v && kind === 'box') {
      const goal = duration(it.a ?? '') ?? value(it.a ?? '0', get), timer = it.v[0] === 'T', v = get(`${it.v}.${timer ? 'ET' : 'CV'}`);
      val.set(it.id, { text: timer ? liveText(v) : num(v), k: goal > 0 ? v / goal : 0 });
    }
  }
  return [`${run}|${[...on].map(([k, x]) => (x ? k : '')).join()}|${[...yes].join()}|${[...val].map(([k, x]) => `${k}${x.text}${x.k ?? ''}`).join()}`, { run, on, yes, val }];
}

const RungRow = memo(function RungRow({ r, i, n, names, w, zoom, cur, bad, live, on }: RowProps) {
  const [menu, setMenu] = useState(false), held = useRef<string | undefined>(undefined), at = cur?.at, under = at && typeof at === 'object' && at.k === 'under' && validCaret(r.net, at) ? at : undefined;
  // Une future branche se dessine à sa place, en pointillés.
  const shape = useMemo(() => (under ? insert(r.net, under, { k: 'it', id: GHOST, op: 'no' }) : r.net), [r.net, under]), l = useMemo(() => layoutRung(shape, names, w), [shape, names, w]);
  const sel = typeof at === 'string' ? l.items.find((x) => x.it.id === at) : undefined, gap = at && typeof at === 'object' && at.k === 'gap' ? l.slits.find((s) => s.ser === at.ser && s.i === at.i) : undefined;
  const text = (p: Placed) => `${OPS[p.it.op].name}${p.it.v ? ` ${nameOf(p.it.v, names)}` : ''}`, H = l.h + 4;
  const down = (it: LadItem) => (e: RPE<SVGRectElement>) => { if (!live) return; e.currentTarget.setPointerCapture(e.pointerId); held.current = on.press(it); };
  const up = () => { if (held.current) on.release(held.current); held.current = undefined; };
  const spot = (id: string, x: number, y: number, title: string, to: string | Caret) => <g key={id} className="spot" data-spot={id} role="button" aria-label={title} onClick={() => on.pick(r.id, to)}><circle cx={x} cy={y} r={19} fill="transparent" /><circle className="dot-p" cx={x} cy={y} r={10.5} /><path d={`M${x - 5} ${y}h10M${x} ${y - 5}v10`} /></g>;
  return (
    <section className={cur ? 'rung on' : 'rung'} data-rung={r.id}>
      <header>
        <b>Réseau {i + 1}</b>
        {live ? <span>{r.title}</span> : <input key={r.title ?? ''} defaultValue={r.title ?? ''} placeholder="Titre" aria-label={`Titre du réseau ${i + 1}`} autoComplete="off" autoCorrect="off" onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={(e) => { if (e.target.value.trim() !== (r.title ?? '')) on.title(r.id, e.target.value); }} />}
        {!live && (
          <span className="pop-host">
            <button className="ico" aria-label={`Actions du réseau ${i + 1}`} aria-expanded={menu} data-testid={`rung-menu-${i + 1}`} onClick={() => setMenu(!menu)}><EllipsisVertical size={20} /></button>
            {menu && (
              <div className="menu-p" role="menu" onClick={() => setMenu(false)}>
                <button onClick={() => on.act(r.id, 'before')}><Plus size={19} />Insérer un réseau avant</button><button onClick={() => on.act(r.id, 'after')}><Plus size={19} />Insérer un réseau après</button>
                <button onClick={() => on.act(r.id, 'copy')}><Copy size={19} />Dupliquer</button>
                {i > 0 && <button onClick={() => on.act(r.id, 'up')}><ArrowUp size={19} />Monter</button>}{i < n - 1 && <button onClick={() => on.act(r.id, 'down')}><ArrowDown size={19} />Descendre</button>}
                <button className="danger" onClick={() => on.act(r.id, 'del')}><Trash2 size={19} />Supprimer le réseau</button>
              </div>
            )}
          </span>
        )}
      </header>
      <div className="rung-d">
        <svg width={(l.w + 4) * zoom} height={H * zoom} viewBox={`-2 -2 ${l.w + 4} ${H}`} role="group" aria-label={`Réseau ${i + 1}`}>
          {sel && <rect className="picked" x={sel.x + 6} y={sel.y - sel.up + 4} width={sel.w - 12} height={sel.up + sel.down - 6} rx={9} />}
          <path d={`M0 0V${l.h}M${l.w} 0V${l.h}`} stroke={live?.run ? '#00a05a' : SCREEN.ink} strokeWidth={3} />
          <RungArt l={l} look={SCREEN} live={live} sel={sel?.it.id} bad={bad} ghost={GHOST} />
          {!live && l.slits.map((s) => { const c: Caret = { k: 'gap', ser: s.ser, i: s.i }; return validCaret(r.net, c) && <rect key={`${s.ser}:${s.i}`} className="hit" data-gap={`${s.ser}:${s.i}`} x={s.x - 14} y={s.y - 19} width={s.x2 - s.x + 28} height={38} onClick={() => on.pick(r.id, c)} />; })}
          {l.items.filter((p) => p.it.id !== GHOST).map((p) => (
            <rect key={p.it.id} className={live ? 'hit live' : 'hit'} data-item={p.it.id} data-op={p.it.op} role="button" aria-label={text(p)} x={p.x + 11} y={p.y - p.up} width={p.w - 22} height={p.up + p.down}
              onClick={live ? undefined : () => on.pick(r.id, p.it.id)} onPointerDown={down(p.it)} onPointerUp={up} onPointerCancel={up} />
          ))}
          {gap && <g className="caret"><circle cx={gap.x + (gap.x2 - gap.x > 40 ? 16 : 0)} cy={gap.y} r={10.5} /><path d={`M${gap.x + (gap.x2 - gap.x > 40 ? 16 : 0) - 5} ${gap.y}h10m-5 -5v10`} /></g>}
          {sel && <Spots p={sel} l={l} r={r} spot={spot} />}
        </svg>
      </div>
    </section>
  );
});
/** Trois points autour de l'élément choisi : insérer avant, après, ou en parallèle. */
function Spots({ p, l, r, spot }: { p: Placed; l: ReturnType<typeof layoutRung>; r: Rung; spot: (id: string, x: number, y: number, title: string, to: string | Caret) => React.ReactNode }) {
  const before = l.slits.filter((s) => Math.abs(s.y - p.y) < 1 && s.x2 <= p.x + 9 && s.x2 >= p.x - 1).sort((a, b) => b.x2 - a.x2)[0], after = l.slits.find((s) => Math.abs(s.y - p.y) < 1 && Math.abs(s.x - (p.x + p.w)) < 10), out = OPS[p.it.op].kind === 'coil' || OPS[p.it.op].kind === 'calc';
  const at = (s: typeof before): Caret => ({ k: 'gap', ser: s.ser, i: s.i }), mid = p.x + p.w / 2, box = p.t.rows.length > 0;
  return (
    <>
      {before && validCaret(r.net, at(before)) && spot('before', Math.max(12, p.x), p.y, 'Insérer avant', at(before))}
      {after && !out && validCaret(r.net, at(after)) && spot('after', p.x + p.w, p.y, 'Insérer après', at(after))}
      {spot('under', box ? mid : mid + (mid + 42 > l.w ? -29 : 29), p.y + (box ? p.down - 2 : 27), 'Mettre en parallèle', { k: 'under', a: p.it.id, b: p.it.id })}
    </>
  );
}

/** Barre du haut : ce que l'on peut faire de l'élément ou du point d'insertion choisi. */
export function LadderBar({ ctx, part }: { ctx: Ctx; part: LadPart }) {
  const cur = useApp((s) => s.cur), [more, setMore] = useState(false), { prog } = ctx, r = part.rungs.find((x) => x.id === cur?.rung);
  useEffect(() => setMore(false), [cur]);
  if (!cur || !r) return null;
  const { at } = cur, net = r.net, drop = <button className="ico" title="Désélectionner" aria-label="Désélectionner" onClick={() => set({ cur: null, tune: null })}><X size={20} /></button>;
  if (typeof at === 'object') {
    if (at.k === 'gap') return <div className="selbar"><span className="count">Choisissez l’élément à insérer ici</span>{drop}</div>;
    const grow = (d: -1 | 1) => { const c = growCaret(net, at, d); return <button className="ico" disabled={!c} title={d < 0 ? 'Étendre la branche à gauche' : 'Étendre la branche à droite'} aria-label={d < 0 ? 'Étendre la branche à gauche' : 'Étendre la branche à droite'} data-grow={d} onClick={() => c && set({ cur: { ...cur, at: c } })}>{d < 0 ? <ChevronLeft size={22} /> : <ChevronRight size={22} />}</button>; };
    return <div className="selbar"><span className="count">Nouvelle branche</span>{grow(-1)}{grow(1)}<i className="sep" />{drop}</div>;
  }
  const it = findItem(net, at);
  if (!it) return null;
  const to = (f: ReturnType<typeof widen>) => f && (() => patchNet(prog.id, part.id, r.id, () => f)), act = (f: ReturnType<typeof widen>, icon: React.ReactNode, title: string) => <button disabled={!f} onClick={to(f) ?? undefined}>{icon}{title}</button>;
  return (
    <div className="selbar" role="toolbar" aria-label="Actions sur l’élément">
      <button className="tag" data-testid="tune" onClick={() => set({ tune: { id: at } })}><b>{it.v ? nameOf(it.v, ctx.names) : missing(it) ? 'À compléter' : OPS[it.op].name}</b></button>
      <i className="sep" />
      <button className="ico" title="Déplacer à gauche" aria-label="Déplacer à gauche" disabled={!moveItem(net, at, -1)} onClick={() => patchNet(prog.id, part.id, r.id, (n) => moveItem(n, at, -1) ?? n)}><ChevronLeft size={22} /></button>
      <button className="ico" title="Déplacer à droite" aria-label="Déplacer à droite" disabled={!moveItem(net, at, 1)} onClick={() => patchNet(prog.id, part.id, r.id, (n) => moveItem(n, at, 1) ?? n)}><ChevronRight size={22} /></button>
      <button className="ico" title="Mettre une branche en parallèle" aria-label="Mettre une branche en parallèle" data-testid="branch" onClick={() => set({ cur: { ...cur, at: { k: 'under', a: at, b: at } }, tune: null })}><GitFork size={20} /></button>
      {inBranch(net, at) && (
        <span className="pop-host">
          <button className="ico" title="Largeur de la branche" aria-label="Largeur de la branche" aria-expanded={more} data-testid="branch-width" onClick={() => setMore(!more)}><UnfoldHorizontal size={20} /></button>
          {more && <div className="menu-p" role="menu">{act(widen(net, at, -1), <UnfoldHorizontal size={19} />, 'Élargir à gauche')}{act(widen(net, at, 1), <UnfoldHorizontal size={19} />, 'Élargir à droite')}{act(narrow(net, at, -1), <FoldHorizontal size={19} />, 'Réduire à gauche')}{act(narrow(net, at, 1), <FoldHorizontal size={19} />, 'Réduire à droite')}</div>}
        </span>
      )}
      <button className="ico danger" title="Supprimer" aria-label="Supprimer" data-testid="prog-delete" onClick={removeCur}><Trash2 size={20} /></button>
    </div>
  );
}

/** Pose un élément au point d'insertion, et demande ce qui lui manque. */
export function insertOp(ctx: Ctx, part: LadPart, op: LadOp) {
  const { cur } = useApp.getState(), { prog, dev } = ctx, used = ctx.cites.keys(), kind = OPS[op].kind;
  const fresh = part.rungs.length ? undefined : newRung(), r = part.rungs.find((x) => x.id === cur?.rung) ?? part.rungs[part.rungs.length - 1] ?? fresh!;
  const adc = dev?.kind === 'board' ? (/^mcu-(uno|nano)/.test(dev.head?.def.id ?? '') ? '1023' : '4095') : undefined;
  const it = newItem(op, { ...(kind === 'box' ? { v: freeUnit(op[0] === 'c' ? 'C' : 'T', used) } : {}), ...(op === 'scale' ? { b: '0', c: '100', ...(adc ? { f: adc } : {}) } : {}) });
  const net = insert(r.net, caretFor(r.net, op, cur?.rung === r.id ? cur.at : null), it), need = missing(it);
  patchLad(prog.id, part.id, (x) => ({ ...x, rungs: fresh ? [{ ...fresh, net }] : x.rungs.map((q) => (q.id === r.id ? { ...q, net } : q)) }));
  set({ cur: { rung: r.id, at: it.id }, tune: need ? { id: it.id, field: need.k } : null });
  requestAnimationFrame(() => document.querySelector(`[data-rung="${r.id}"]`)?.scrollIntoView({ block: 'nearest' }));
}
export function LadderTools({ ctx, part }: { ctx: Ctx; part: LadPart }) {
  return (
    <div className="ptools" role="toolbar" aria-label="Éléments du Ladder">
      {PALETTE.map((g, i) => <div key={i}>{g.map(([op, name]) => <button key={op} data-insert={op} title={OPS[op].name} onClick={() => insertOp(ctx, part, op)}><OpIcon op={op} /><span>{name}</span></button>)}</div>)}
    </div>
  );
}
