import { ArrowDown, ArrowUp, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { items, steps } from '../plc/compile';
import { nameOf, normal, parseCond, parseNum, shown } from '../plc/expr';
import { findAction, findNode, newAction, numbers, patchAction, patchStep, patchTr, removeNode, renumber } from '../plc/grafcet';
import { missing, OPS, patchItem, type FieldDef, type Slot, type Want } from '../plc/ladder';
import { ARI, SIGNS } from '../plc/layout';
import type { LadItem, LadOp, LadPart, SfcAction, SfcPart, SfcStep } from '../plc/types';
import { patchNet, patchPart, patchProg, patchSfc } from '../store/prog';
import { toast, useApp } from '../store/app';
import { Field, Segmented, Switch } from '../ui/bits';
import { CondField, DurField, NumField, OpField, VarList } from './pick';
import type { Ctx } from './context';
import { nameVar } from './Vars';

const set = useApp.setState;
/** Éléments qui se remplacent l'un l'autre d'un toucher. */
const KIN: [LadOp, string][][] = [[['no', 'NO'], ['nc', 'NF'], ['p', 'Front +'], ['n', 'Front −']], [['out', '( )'], ['nout', '(/)'], ['set', 'S'], ['rst', 'R']], [['ton', 'TON'], ['tof', 'TOF'], ['tp', 'TP']], [['ctu', 'CTU'], ['ctd', 'CTD']]];
const ABOUT: Partial<Record<LadOp, string>> = {
  no: 'Passant quand la variable est à 1.', nc: 'Passant quand la variable est à 0.', p: 'Passant un seul cycle, quand la variable passe à 1.', n: 'Passant un seul cycle, quand la variable passe à 0.', not: 'Laisse passer le courant quand il n’arrive pas, et inversement.',
  out: 'À 1 tant que le courant arrive.', nout: 'À 0 tant que le courant arrive.', set: 'Met la variable à 1. Elle y reste jusqu’à une mise à 0.', rst: 'Met la variable à 0.',
  ton: 'La sortie passe à 1 quand le courant est présent depuis la durée choisie.', tof: 'La sortie reste à 1 pendant la durée choisie après la coupure du courant.', tp: 'Donne une impulsion de la durée choisie.',
  ctu: 'Compte les arrivées du courant. La sortie est à 1 quand la valeur est atteinte.', ctd: 'Décompte à chaque arrivée du courant. La sortie est à 1 à zéro.',
};

/** Nom d'une variable : celui du câblage, que l'on peut remplacer. */
export function VarName({ ctx, a }: { ctx: Ctx; a: string }) {
  const v = ctx.vars.find((x) => x.a === a), own = ctx.prog.vars[a]?.n ?? '';
  if (/^X\d+/.test(a)) return null;
  return <Field id="var-name" label={`Nom de ${a}`} value={own} placeholder={(v?.auto && v.n) || 'Ex. Mode_auto'} onSave={(s) => nameVar(ctx, a, s)} />;
}

const brief = (it: LadItem, f: FieldDef, ctx: Ctx) => {
  const v = it[f.k]?.trim();
  if (f.want === 'cmp') return SIGNS[v ?? '='];
  if (f.want === 'ari') return ARI[v ?? '+'];
  if (f.want === 'full') return v || '27648';
  return !v ? (f.opt ? 'Aucune' : 'À choisir') : f.want === 'cond' ? shown(v, ctx.names, parseCond) : f.want === 'num' ? shown(v, ctx.names, parseNum) : nameOf(v, ctx.names);
};
export function ItemSettings({ ctx, part, rung, id, wide }: { ctx: Ctx; part: LadPart; rung: string; id: string; wide: boolean }) {
  const field = useApp((s) => (s.tune?.id === id ? s.tune.field : undefined)), r = part.rungs.find((x) => x.id === rung), it = r && [...items(r.net)].find((x) => x.id === id);
  if (!it) return null;
  const { prog } = ctx, def = OPS[it.op], kin = KIN.find((k) => k.some(([o]) => o === it.op)), open = def.fields.length === 1 ? def.fields[0].k : field ?? missing(it)?.k;
  const save = (k: Slot, v: string, n?: string, a = v) => {
    const next = missing({ ...it, [k]: v });
    patchNet(prog.id, part.id, rung, (x) => patchItem(x, id, { [k]: v || undefined }), n ? { [a]: n } : undefined);
    set({ tune: next ? { id, field: next.k } : wide || def.fields.length > 1 ? { id } : null });
  };
  const edit = (f: FieldDef) => {
    const v = it[f.k] ?? '';
    if (f.want === 'bit' || f.want === 'coil' || f.want === 'dest') return <VarList ctx={ctx} want={f.want} value={v} onPick={(a, n) => save(f.k, a, n)} />;
    if (f.want === 'num') return <NumField key={f.k} ctx={ctx} value={v} onSave={(x, n, a) => save(f.k, x, n, a)} />;
    if (f.want === 'time') return <DurField value={v} onSave={(x) => save(f.k, x)} />;
    if (f.want === 'cmp' || f.want === 'ari') return <OpField want={f.want} value={v || (f.want === 'cmp' ? '=' : '+')} onSave={(x) => save(f.k, x)} />;
    if (f.want === 'cond') return <CondField ctx={ctx} label={f.l} value={v} onSave={(x) => patchNet(prog.id, part.id, rung, (q) => patchItem(q, id, { [f.k]: x || undefined }))} />;
    if (f.want === 'full') return <Field id="full" value={v} type="number" placeholder="27648" onSave={(x) => save(f.k, x.trim())} />;
    return it.v ? <VarName ctx={ctx} a={it.v} /> : null;
  };
  return (
    <>
      {kin && <Segmented label="Type" value={it.op} onChange={(op) => patchNet(prog.id, part.id, rung, (x) => patchItem(x, id, { op }))} options={kin.map(([v, l]) => ({ v, l }))} />}
      {ABOUT[it.op] && <p className="note">{ABOUT[it.op]}</p>}
      {def.fields.length === 1 ? edit(def.fields[0]) : def.fields.map((f) => (
        <div key={f.k} className={open === f.k ? 'slot open' : 'slot'}>
          <button className="slot-h" data-slot={f.k} aria-expanded={open === f.k} onClick={() => set({ tune: { id, field: open === f.k ? 'none' : f.k } })}><span>{f.l}</span><b className={!it[f.k]?.trim() && !f.opt && f.want !== 'cmp' && f.want !== 'ari' ? 'todo' : ''}>{brief(it, f, ctx)}</b><ChevronRight size={18} /></button>
          {open === f.k && <div className="slot-b">{edit(f)}</div>}
        </div>
      ))}
      {def.fields.length === 1 && it.v && <div className="gap-t"><VarName key={it.v} ctx={ctx} a={it.v} /></div>}
    </>
  );
}

const ACTS: { v: SfcAction['k']; l: string; d: string; want?: Want }[] = [
  { v: 'on', l: 'Tant que l’étape est active', d: 'Action continue, avec ou sans condition', want: 'coil' }, { v: 'set', l: 'Mettre à 1', d: 'Et y rester après l’étape', want: 'coil' }, { v: 'rst', l: 'Mettre à 0', d: 'Fin d’une mise à 1', want: 'coil' },
  { v: 'let', l: 'Affecter un nombre', d: 'Compteur, consigne : C1 := C1 + 1', want: 'dest' }, { v: 'force', l: 'Forcer un autre GRAFCET', d: 'Arrêt d’urgence, remise à l’état initial' }, { v: 'txt', l: 'Texte', d: 'Commentaire, sans effet' },
];
/** Réglage d'un élément de GRAFCET : étape, transition, action ou renvoi. */
export function SfcSettings({ ctx, part, id }: { ctx: Ctx; part: SfcPart; id: string }) {
  const { prog } = ctx, node = findNode(part.seq, id), a = findAction(part.seq, id);
  if (a) return <ActionSettings key={id} ctx={ctx} part={part} act={a.act} />;
  if (node?.k === 'tr') return <CondField key={id} ctx={ctx} label="Réceptivité" value={node.c} hint="La transition se franchit quand la condition est vraie. « =1 » : toujours vraie." onSave={(c) => patchSfc(prog.id, part.id, patchTr(part.seq, id, { c }))} />;
  if (node?.k === 'go') {
    const l = [...steps(part.seq)];
    return <><p className="note">Étape à activer quand la transition est franchie.</p><div className="chips">{l.map((s) => <button key={s.id} className={s.n === node.to ? 'chip on' : 'chip'} data-to={s.n} onClick={() => patchPart(prog.id, part.id, (x) => (x.k === 'sfc' ? { ...x, seq: retarget(x.seq, id, s.n) } : x))}>{s.n}{s.label ? ` · ${s.label}` : ''}</button>)}</div></>;
  }
  return node?.k === 'step' ? <StepSettings key={id} ctx={ctx} part={part} st={node} /> : null;
}
const retarget = (s: SfcPart['seq'], id: string, to: number): SfcPart['seq'] => s.map((n) => (n.id === id && n.k === 'go' ? { ...n, to } : n.k === 'or' || n.k === 'and' ? { ...n, b: n.b.map((b) => retarget(b, id, to)) } : n));

function StepSettings({ ctx, part, st }: { ctx: Ctx; part: SfcPart; st: SfcStep }) {
  const { prog } = ctx, put = (o: Partial<SfcStep>) => patchSfc(prog.id, part.id, patchStep(part.seq, st.id, o));
  const number = (s: string) => {
    const n = Number(s);
    if (!/^\d{1,4}$/.test(s.trim()) || n === st.n) return;
    if (numbers(prog.parts).includes(n)) { toast(`L’étape ${n} existe déjà`); return; }
    patchProg(prog.id, { parts: renumber(prog.parts, new Map([[st.n, n]])) });
  };
  const move = (i: number, d: -1 | 1) => { const l = [...st.acts]; [l[i], l[i + d]] = [l[i + d], l[i]]; put({ acts: l }); };
  return (
    <>
      <div className="two"><Field id="st-n" label="Numéro" value={String(st.n)} onSave={number} /><Field id="st-l" label="Désignation" value={st.label ?? ''} placeholder="Ex. Attente" onSave={(v) => put({ label: v.trim() || undefined })} /></div>
      <Switch on={!!st.init} onChange={(v) => put({ init: v || undefined })} label="Étape initiale" hint="Active à la mise sous tension" />
      <h3>Actions</h3>
      <div className="acts">
        {st.acts.map((x, i) => (
          <div key={x.id}>
            <button className="vrow" data-act={x.id} onClick={() => set({ cur: { at: x.id }, tune: { id: x.id } })}><span><b>{x.k === 'txt' ? x.x || 'Texte' : x.k === 'force' ? prog.parts.find((q) => q.id === x.v)?.name ?? 'GRAFCET à choisir' : x.v ? nameOf(x.v, ctx.names) : 'Variable à choisir'}</b><small>{ACTS.find((k) => k.v === x.k)!.l}</small></span></button>
            {i > 0 && <button className="ico" aria-label="Monter" onClick={() => move(i, -1)}><ArrowUp size={18} /></button>}{i < st.acts.length - 1 && <button className="ico" aria-label="Descendre" onClick={() => move(i, 1)}><ArrowDown size={18} /></button>}
          </div>
        ))}
      </div>
      <button className="secondary" data-testid="add-act" onClick={() => addAction(ctx, part, st)}><Plus size={18} />Ajouter une action</button>
    </>
  );
}
export function addAction(ctx: Ctx, part: SfcPart, st: SfcStep) {
  const x = newAction();
  patchSfc(ctx.prog.id, part.id, patchStep(part.seq, st.id, { acts: [...st.acts, x] }));
  set({ cur: { at: x.id }, tune: { id: x.id } });
}
function ActionSettings({ ctx, part, act }: { ctx: Ctx; part: SfcPart; act: SfcAction }) {
  const { prog } = ctx, [kinds, setKinds] = useState(false), def = ACTS.find((k) => k.v === act.k)!, others = prog.parts.filter((x): x is SfcPart => x.k === 'sfc' && x.id !== part.id);
  const put = (o: Partial<SfcAction>, names?: Record<string, string>) => patchSfc(prog.id, part.id, patchAction(part.seq, act.id, o), names);
  const kind = (k: SfcAction['k']) => { const same = (k === 'on' || k === 'set' || k === 'rst') && (act.k === 'on' || act.k === 'set' || act.k === 'rst'); put({ k, v: same ? act.v : undefined, x: k === 'force' ? 'INIT' : undefined, if: k === 'on' ? act.if : undefined, off: undefined }); setKinds(false); };
  const target = act.k === 'force' ? others.find((x) => x.id === act.v) : undefined;
  return (
    <>
      <button className="slot-h solo" data-testid="act-kind" aria-expanded={kinds} onClick={() => setKinds(!kinds)}><span>Type</span><b>{def.l}</b><ChevronRight size={18} /></button>
      {kinds && <div className="slot-b">{ACTS.map((k) => <button key={k.v} className={k.v === act.k ? 'vrow on' : 'vrow'} data-kind={k.v} onClick={() => kind(k.v)}><span><b>{k.l}</b><small>{k.d}</small></span></button>)}</div>}
      {!kinds && (
        <>
          {def.want && (act.v ? <Slot label={act.k === 'let' ? 'Nombre à modifier' : 'Variable'} text={nameOf(act.v, ctx.names)}><VarList ctx={ctx} want={def.want} value={act.v} onPick={(v, n) => put({ v }, n ? { [v]: n } : undefined)} /></Slot> : <><h3>{act.k === 'let' ? 'Nombre à modifier' : 'Variable'}</h3><VarList ctx={ctx} want={def.want} onPick={(v, n) => put({ v, ...(act.k === 'let' && !act.x && /^C/.test(v) ? { x: `${v} + 1` } : {}) }, n ? { [v]: n } : undefined)} /></>)}
          {act.k === 'on' && act.v && <Slot label="Condition" text={act.if?.trim() ? shown(act.if, ctx.names) : 'Aucune'} start={!!act.if}><CondField ctx={ctx} label="Seulement si" value={act.if ?? ''} hint="Facultatif. « 2s/X1 » retarde l’action de 2 secondes." onSave={(v) => put({ if: v || undefined })} /></Slot>}
          {act.k === 'let' && act.v && <div className="gap-t"><Field id="act-x" label="Nouvelle valeur" value={shown(act.x ?? '', ctx.names, parseNum)} placeholder={`Ex. ${nameOf(act.v, ctx.names)} + 1`} onSave={(s) => { const p = parseNum(s, ctx.names); if (s.trim() && !p.x) toast(p.err ?? 'Nombre attendu'); put({ x: s.trim() ? (p.x ? normal(s, ctx.names, parseNum) : s.trim()) : undefined }); }} /></div>}
          {act.k === 'force' && (others.length ? <><h3>GRAFCET</h3><div className="chips">{others.map((x) => <button key={x.id} className={x.id === act.v ? 'chip on' : 'chip'} onClick={() => put({ v: x.id })}>{x.name}</button>)}</div>{target && <><h3>Situation imposée</h3><div className="chips">{[['INIT', 'Étapes initiales'], ['VIDE', 'Aucune étape'], ...[...steps(target.seq)].map((s) => [String(s.n), String(s.n)])].map(([v, l]) => <button key={v} className={(act.x ?? 'INIT') === v ? 'chip on' : 'chip'} onClick={() => put({ x: v })}>{l}</button>)}</div></>}</> : <p className="empty">Ajoutez d’abord un second GRAFCET à ce programme.</p>)}
          {act.k === 'txt' && <Field id="act-t" label="Texte" value={act.x ?? ''} placeholder="Ex. Attendre l’opérateur" onSave={(s) => put({ x: s.trim() || undefined })} />}
          {(act.k === 'set' || act.k === 'rst' || act.k === 'let') && act.v && <Switch on={!!act.off} onChange={(v) => put({ off: v || undefined })} label="À la fin de l’étape" hint={act.off ? 'Exécutée quand l’étape se désactive' : 'Sinon, dès que l’étape s’active'} />}
          {act.v && def.want && <div className="gap-t"><VarName key={act.v} ctx={ctx} a={act.v} /></div>}
        </>
      )}
      <button className="secondary danger gap-t" onClick={() => { const e = removeNode(part.seq, act.id); if (e) { patchSfc(prog.id, part.id, e.seq); set({ cur: e.sel ? { at: e.sel } : null, tune: null }); } }}><Trash2 size={18} />Supprimer l’action</button>
    </>
  );
}
/** Champ replié, que l'on ouvre d'un toucher. */
function Slot({ label, text, children, start = false }: { label: string; text: string; children: React.ReactNode; start?: boolean }) {
  const [open, setOpen] = useState(start);
  return <div className={open ? 'slot open' : 'slot'}><button className="slot-h" aria-expanded={open} data-slot={label} onClick={() => setOpen(!open)}><span>{label}</span><b>{text}</b><ChevronRight size={18} /></button>{open && <div className="slot-b">{children}</div>}</div>;
}
