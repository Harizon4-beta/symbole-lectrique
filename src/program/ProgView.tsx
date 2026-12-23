import { Cable, CircleAlert, CircleCheck, ClipboardCopy, CodeXml, Columns2, Copy, Cpu, Download, EllipsisVertical, FileInput, MoveLeft, MoveRight, RotateCcw, Table2, Trash2, TriangleAlert, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '../model/types';
import type { Sim } from '../editor/useSim';
import { findItem, OPS } from '../plc/ladder';
import { findAction, findNode } from '../plc/grafcet';
import type { ProgIssue } from '../plc/cite';
import type { Part } from '../plc/types';
import { closeView, duplicatePart, KINDS, movePart, openPart, patchCode, patchPart, progOf, removePart, starterOf, toCode, type PartKind } from '../store/prog';
import { focusOn, settle, toast, useApp } from '../store/app';
import { CodeEditor, CodeInsert, CodeRun, copyText, readSketch } from './Code';
import { useContextOf, useDevices, type Ctx } from './context';
import { LadderBar, LadderTools, LadderView } from './Ladder';
import { SfcBar, SfcTools, SfcView } from './Grafcet';
import { ItemSettings, SfcSettings } from './Settings';
import { VarTable } from './Vars';
import { usePinch, useSize, useTick } from './hooks';

const set = useApp.setState;
/** Une ligne de Ladder, deux étapes de GRAFCET, du code. */
export function KindIcon({ k, size = 20 }: { k: PartKind; size?: number }) {
  if (k === 'code') return <CodeXml size={size} />;
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={k === 'lad' ? 'M3 3v18M21 3v18M3 12h6M15 12h6M9 7v10M15 7v10' : 'M8 2.5h8v7H8zM8 14.5h8v7H8zM12 9.5v5M9 12h6'} /></svg>;
}

/** Programme d'un automate ou d'une carte, à la place du folio ou à côté de lui. */
export function ProgView({ p, sim, onExport }: { p: Project; sim: Sim; onExport: () => void }) {
  const view = useApp((s) => s.view)!, prog = progOf(p, view.prog)!, devs = useDevices(p), ctx = useContextOf(p, prog, devs), part = prog.parts.find((x) => x.id === view.part);
  const simOn = useApp((s) => s.sim), split = useApp((s) => s.split), zoom = useApp((s) => s.progZoom), tune = useApp((s) => s.tune), cur = useApp((s) => s.cur);
  const host = useRef<HTMLElement>(null), body = useRef<HTMLDivElement>(null), file = useRef<HTMLInputElement>(null), code = part?.k === 'code' ? part : undefined, kind = code ? (simOn ? 'run' : 'code') : 'blocks';
  const { w: W, h: H } = useSize(host), { w: width } = useSize(body, kind), wide = W >= 880 && !simOn && !!part && !code, [menu, setMenu] = useState(false);
  const live = simOn ? sim.frame.progs.get(prog.id) : undefined, id = typeof cur?.at === 'string' ? cur.at : undefined;
  useTick(simOn);
  usePinch(body, kind);
  useEffect(() => setMenu(false), [view, simOn]);
  // Une autre partie s'ouvre en haut.
  const place = useRef(new Map<string, number>());
  useLayoutEffect(() => { const b = body.current!, k = view.part, l = place.current; b.scrollTop = l.get(k) ?? 0; const f = () => l.set(k, b.scrollTop); b.addEventListener('scroll', f, { passive: true }); return () => b.removeEventListener('scroll', f); }, [view.part, kind]);
  const open = wide ? id : tune?.id, check = !wide && tune?.id === 'check';
  // Le volet du bas ne cache pas l'élément que l'on règle.
  useEffect(() => {
    if (wide || !tune || check) return;
    const t = setTimeout(() => {
      const b = body.current, e = b?.querySelector(`[data-item="${tune.id}"],[data-hit="${tune.id}"]`), s = host.current?.querySelector('.tune');
      if (!b || !e || !s) return;
      const r = e.getBoundingClientRect(), top = b.getBoundingClientRect().top + 66, low = s.getBoundingClientRect().top - 14;
      if (r.bottom > low) b.scrollTop += Math.min(r.bottom - low, r.top - top); else if (r.top < top) b.scrollTop -= top - r.top;
    }, 30);
    return () => clearTimeout(t);
  }, [tune?.id, wide, check]);
  const issues = ctx.issues, errors = issues.filter((i) => i.level === 'error').length, onSheet = () => { const s = ctx.dev?.head ?? ctx.dev?.syms[0]; if (s) focusOn(s.folio, [s.s.id]); else closeView(); };
  const at = part ? prog.parts.indexOf(part) : -1, bare = !part || !!code;
  const load = async (f?: File) => { const s = f && await readSketch(f); if (s) { patchCode(prog.id, code!.id, s, true); toast(`${f.name} ouvert`, true); } else if (f) toast('Ce fichier n’est pas un croquis lisible'); };
  return (
    <section ref={host} className={`prog${W < 700 ? ' slim' : ''}${wide ? ' wide' : ''}`} aria-label={`Programme de ${prog.dev}`} data-testid="prog">
      <header className="prog-h">
        <button className="tag" onClick={onSheet} title="Voir l’appareil sur le schéma"><Cpu size={17} /><b>{prog.dev || 'Sans repère'}</b></button>
        {part ? <input key={part.id + part.name} defaultValue={part.name} aria-label="Nom de cette partie" autoComplete="off" autoCorrect="off" spellCheck={false} disabled={simOn} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={(e) => { const v = e.target.value.trim(); if (!v) e.target.value = part.name; else if (v !== part.name) { if (prog.parts.some((x) => x.id !== part.id && x.name.toUpperCase() === v.toUpperCase())) { toast(`${v} existe déjà`); e.target.value = part.name; } else patchPart(prog.id, part.id, (x) => ({ ...x, name: v })); } }} /> : <b className="name">Variables</b>}
        {!bare || !part ? <button className="act-b" data-testid="vars" aria-pressed={!part} onClick={() => (part ? openPart(prog.id, 'vars') : openPart(prog.id, prog.parts[0].id))}><Table2 size={19} /><span>Variables</span></button> : null}
        {!simOn && part && !wide && <button className={`act-b ${errors ? 'bad-c' : issues.length ? 'warn-c' : ''}`} data-testid="prog-check" onClick={() => set({ cur: null, tune: check ? null : { id: 'check' } })} aria-label="Contrôle du programme">{errors ? <CircleAlert size={19} /> : issues.length ? <TriangleAlert size={19} /> : <CircleCheck size={19} />}{issues.length > 0 && <i>{issues.length}</i>}</button>}
        {!simOn && <button className="act-b" data-testid="prog-export" onClick={onExport}><Download size={19} /><span>Exporter</span></button>}
        {simOn && code && !split && <button className="act-b" data-testid="code-restart" onClick={sim.reset}><RotateCcw size={18} /><span>Relancer</span></button>}
        <button className="ico" title={split ? 'Programme seul' : 'Schéma et programme côte à côte'} aria-label="Schéma et programme côte à côte" aria-pressed={split} data-testid="split" onClick={() => set((s) => ({ split: !s.split, fit: s.fit + 1 }))}><Columns2 size={20} /></button>
        {part && !simOn && (
          <span className="pop-host">
            <button className="ico" aria-label="Autres actions" aria-expanded={menu} data-testid="part-menu" onClick={() => setMenu(!menu)}><EllipsisVertical size={20} /></button>
            {menu && (
              <div className="menu-p" role="menu" onClick={() => setMenu(false)}>
                {code ? (
                  <>
                    <button data-testid="code-open" onClick={() => file.current!.click()}><FileInput size={19} />Ouvrir un croquis (.ino)</button>
                    <button data-testid="code-copy" onClick={() => { settle(); const x = progOf(useApp.getState().project!, prog.id)?.parts.find((q) => q.id === part.id); if (x?.k === 'code') void copyText(x.text).then((ok) => toast(ok ? 'Code copié' : 'Copie refusée par l’appareil')); }}><ClipboardCopy size={19} />Copier le code</button>
                    {ctx.dev && <button data-testid="code-base" onClick={() => { settle(); patchCode(prog.id, part.id, starterOf(p, ctx.dev!), true); toast('Croquis refait depuis le câblage', true); }}><Cable size={19} />Refaire depuis le câblage</button>}
                  </>
                ) : <button onClick={() => duplicatePart(prog.id, part.id)}><Copy size={19} />Dupliquer</button>}
                {!code && ctx.dev?.kind === 'board' && <button data-testid="to-code" onClick={() => toCode(prog.id)}><CodeXml size={19} />Convertir en code Arduino</button>}
                {at > 0 && <button onClick={() => movePart(prog.id, part.id, -1)}><MoveLeft size={19} />Exécuter plus tôt</button>}
                {at < prog.parts.length - 1 && <button onClick={() => movePart(prog.id, part.id, 1)}><MoveRight size={19} />Exécuter plus tard</button>}
                <button className="danger" data-testid="part-delete" onClick={() => removePart(prog.id, part.id)}><Trash2 size={19} />Supprimer « {part.name} »</button>
              </div>
            )}
          </span>
        )}
        <input ref={file} id="sketch" type="file" accept=".ino,.pde,.cpp,.c,.h,.txt,text/plain" hidden onChange={(e) => { settle(); void load(e.target.files?.[0]); e.target.value = ''; }} />
        <button className="ico" onClick={closeView} aria-label="Fermer le programme" title="Fermer le programme" data-testid="prog-close"><X size={21} /></button>
      </header>
      {code ? (
        <div className="prog-b code-b">
          {simOn ? <CodeRun key={code.id} part={code} live={live?.code} run={!!live?.run} zoom={zoom} body={body} side={W >= 760} tight={W < 760 && H < 520} /> : <CodeEditor key={code.id} ctx={ctx} part={code} zoom={zoom} body={body} />}
          {simOn && live && !live.run && <p className="off-note" role="status">{prog.dev} n’est pas alimentée : raccordez son alimentation, ou remettez-la en service.</p>}
        </div>
      ) : <div className="prog-b">
        <div className={`prog-s${part ? ` ${part.k}` : ''}${!wide && tune ? ' low' : ''}`} ref={body} onClick={(e) => { if (!simOn && !(e.target as HTMLElement).closest('.hit,.spot,button,input,.add-rung,.selbar')) set({ cur: null, tune: null }); }}>
          {width > 0 && (!part ? <VarTable ctx={ctx} live={live} />
            : part.k === 'lad' ? <LadderView ctx={ctx} part={part} live={live} sim={sim} wide={wide} zoom={zoom} width={width} />
              : part.k === 'sfc' ? <SfcView ctx={ctx} part={part} live={live} sim={sim} wide={wide} zoom={zoom} /> : null)}
        </div>
        {simOn && live && !live.run && <p className="off-note" role="status">{prog.dev} n’est pas alimenté : raccordez son alimentation, ou remettez-la en service.</p>}
        {!simOn && part?.k === 'lad' && <><LadderBar ctx={ctx} part={part} />{(wide || !tune) && <LadderTools ctx={ctx} part={part} />}</>}
        {!simOn && part?.k === 'sfc' && <><SfcBar ctx={ctx} part={part} />{(wide || !tune) && <SfcTools ctx={ctx} part={part} />}</>}
      </div>}
      {!simOn && part && (wide || tune) && <Tune ctx={ctx} part={part} id={open} wide={wide} />}
    </section>
  );
}

/** Volet de réglage : à droite s'il y a la place, sinon en bas. Sans élément choisi, il montre le contrôle du programme. */
function Tune({ ctx, part, id, wide }: { ctx: Ctx; part: Part; id?: string; wide: boolean }) {
  const rung = part.k === 'lad' && id ? part.rungs.find((r) => findItem(r.net, id)) : undefined, it = rung && findItem(rung.net, id!), node = part.k === 'sfc' && id ? findNode(part.seq, id) : undefined, act = part.k === 'sfc' && id ? findAction(part.seq, id) : undefined;
  const more = part.k === 'code' && id === 'add', title = more ? 'Insérer du code' : it ? OPS[it.op].name : act ? `Action de l’étape ${act.step.n}` : node?.k === 'step' ? `Étape ${node.n}` : node?.k === 'tr' ? 'Transition' : node?.k === 'go' ? 'Renvoi' : 'Contrôle';
  const body = useRef<HTMLDivElement>(null), known = !!it || !!act || (!!node && node.k !== 'or' && node.k !== 'and');
  useLayoutEffect(() => { body.current!.scrollTop = 0; }, [id]);
  return (
    <aside className="tune" aria-label={title} data-testid="tune-sheet">
      <header><h2>{title}</h2>{(!wide || known) && <button className="ico" aria-label="Fermer" onClick={() => set(wide ? { cur: null, tune: null } : { tune: null })}><X size={20} /></button>}</header>
      <div className="body" ref={body}>
        {more ? <CodeInsert ctx={ctx} part={part} /> : it && part.k === 'lad' ? <ItemSettings key={it.id} ctx={ctx} part={part} rung={rung!.id} id={it.id} wide={wide} /> : known && part.k === 'sfc' ? <SfcSettings key={id} ctx={ctx} part={part} id={id!} /> : <Overview ctx={ctx} part={part} />}
      </div>
    </aside>
  );
}
export const Issues = ({ list, prog, names }: { list: ProgIssue[]; prog: string; names?: Map<string, string> }) => (
  <ul className="issues">{list.map((i, n) => <li key={n}><button className={i.level} onClick={() => openPart(prog, i.part, i.id || undefined)}>{i.level === 'error' ? <CircleAlert size={20} /> : <TriangleAlert size={20} />}<span>{i.msg}</span>{names && <em>{names.get(i.part)}</em>}</button></li>)}</ul>
);
function Overview({ ctx, part }: { ctx: Ctx; part: Part }) {
  const { issues, prog } = ctx, names = useMemo(() => new Map(prog.parts.map((x) => [x.id, x.name])), [prog.parts]);
  return (
    <>
      {issues.length ? <Issues list={issues} prog={prog.id} names={prog.parts.length > 1 ? names : undefined} /> : <p className="ok-line"><CircleCheck size={20} />Aucun défaut détecté</p>}
      <h3>{KINDS[part.k]}</h3>
      <ul className="tips">{(part.k === 'code' ? ['« Insérer » ajoute le code d’un module avec les broches du schéma.', 'La barre du bas propose la suite du mot et les signes du langage.', 'Pendant la simulation, le moniteur série et les variables s’affichent à côté du code.'] : part.k === 'lad' ? ['Touchez un trait, puis un élément de la palette : il s’insère à cet endroit.', 'Touchez un élément pour choisir sa variable. Les noms viennent du schéma.', 'La fourche met une branche en parallèle de l’élément choisi.'] : ['Touchez une étape pour ses actions, une transition pour sa réceptivité.', 'Les boutons du bas s’appliquent à l’élément choisi.', 'Deux doigts pour zoomer.']).map((t) => <li key={t}>{t}</li>)}<li>« Simuler » exécute le {part.k === 'code' ? 'croquis' : 'programme'} avec le schéma : touchez un contact pour l’actionner.</li></ul>
    </>
  );
}
