import {
  Box, Cable, CircleHelp, CloudOff, Download, Files, Frame, Hand, House, ListChecks, LoaderCircle, Maximize, Minus, MousePointer2, PencilRuler, Play, Plus, Redo2, Settings2, Shapes, Square, SquareDashedMousePointer,
  SquareTerminal, Table2, TriangleAlert, Type, Undo2, X, Zap, Check, RotateCcw,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  addFolio, closeProject, copySel, duplicateSel, flush, hasClip, paste, patchProject, redo, removeSel, rotateSel, setFolio, settle, undo, useApp, type Panel, type Tool,
} from '../store/app';
import { allSyms, isFluid } from '../model/devices';
import type { Project } from '../model/types';
import { Canvas, swatch, type CanvasApi } from './Canvas';
import { useSim, type Sim } from './useSim';
import { BomPanel, FoliosPanel, MinePanel, ProjectPanel, SymbolsPanel, TextPanel, WiresPanel } from '../ui/panels';
import { CheckDialog, ExportDialog, HelpDialog, Inspector, RenameCard } from '../ui/dialogs';
import { closePlan, openPlan, setPlan } from '../store/plan';
import { closeView, openPart, removeCur, shownPart } from '../store/prog';
import { ProgPanel } from '../program/ProgPanel';
import { KindIcon, ProgView } from '../program/ProgView';
import { setZoom } from '../program/hooks';
import { planApi, PlanView } from '../plan/PlanView';
import { Creator } from '../ui/Creator';
import { Logo, Toast } from '../ui/bits';

const RAIL: { id: Panel; name: string; icon: typeof Shapes }[] = [
  { id: 'symbols', name: 'Symboles', icon: Shapes }, { id: 'wires', name: 'Fils', icon: Cable }, { id: 'text', name: 'Texte', icon: Type }, { id: 'mine', name: 'Mes symboles', icon: PencilRuler },
  { id: 'prog', name: 'Programme', icon: SquareTerminal }, { id: 'folios', name: 'Folios', icon: Files }, { id: 'bom', name: 'Matériel', icon: Table2 }, { id: 'project', name: 'Projet', icon: Settings2 },
];
const TOOLS: { id: Tool; name: string; icon: typeof Shapes }[] = [
  { id: 'select', name: 'Sélection', icon: MousePointer2 }, { id: 'hand', name: 'Déplacer la vue', icon: Hand }, { id: 'zone', name: 'Sélection par zone', icon: SquareDashedMousePointer },
  { id: 'wire', name: 'Tracer un fil', icon: Cable }, { id: 'text', name: 'Ajouter un texte', icon: Type }, { id: 'frame', name: 'Tracer un cadre', icon: Frame },
];
/** Volets qui agissent sur le folio : ils y ramènent depuis l'implantation. */
const ONFOLIO: Panel[] = ['symbols', 'wires', 'text', 'mine', 'prog'];
const toggleSim = () => { settle(); useApp.setState((s) => ({ sim: !s.sim, sel: [], cur: null, tune: null, plan: null, rename: null, inspector: false, tool: 'select', fit: s.fit + 1, toast: null })); };

function TopBar({ name }: { name: string }) {
  const past = useApp((s) => s.past.length), future = useApp((s) => s.future.length), saved = useApp((s) => s.saved), sim = useApp((s) => s.sim);
  return (
    <header className="top">
      <button className="ico home-b" onClick={() => void closeProject()} aria-label="Accueil" title="Accueil"><House size={21} /></button>
      <span className="logo-s"><Logo size={32} /></span>
      <button className="ico" data-testid="undo" onClick={undo} disabled={!past || sim} aria-label="Annuler" title="Annuler"><Undo2 size={21} /></button>
      <button className="ico" data-testid="redo" onClick={redo} disabled={!future || sim} aria-label="Rétablir" title="Rétablir"><Redo2 size={21} /></button>
      <span className={`saved ${saved}`} role="status" title={saved === 'ok' ? 'Enregistré' : saved === 'saving' ? 'Enregistrement' : 'Non enregistré'}>
        {saved === 'ok' ? <Check size={17} /> : saved === 'saving' ? <LoaderCircle size={17} className="turn" /> : <CloudOff size={17} />}<i>{saved === 'ok' ? 'Enregistré' : saved === 'saving' ? 'Enregistrement' : 'Non enregistré'}</i>
      </span>
      <input id="project-name" key={name} defaultValue={name} aria-label="Nom du projet" disabled={sim} autoComplete="off" autoCorrect="off" onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== name) patchProject({ name: v }); else e.target.value = name; }} />
      <button className="ico help-b" onClick={() => useApp.setState({ dialog: 'help' })} aria-label="Aide" title="Aide"><CircleHelp size={21} /></button>
      <button className="ghost" data-testid="check" onClick={() => useApp.setState({ dialog: 'check' })} title="Vérifier le schéma"><ListChecks size={20} /><span>Vérifier</span></button>
      <button className={sim ? 'stop' : 'ghost sim-b'} data-testid="sim" onClick={toggleSim}>{sim ? <Square size={18} fill="currentColor" /> : <Play size={19} fill="currentColor" />}<span>{sim ? 'Arrêter' : 'Simuler'}</span></button>
      <button className="white" data-testid="export" onClick={() => useApp.setState({ dialog: 'export' })}><Download size={20} /><span>Exporter</span></button>
    </header>
  );
}

/** Messages montrés d'abord : le schéma reste visible. */
const FEW = 2;
/** État de la simulation : défauts et appareils en service sur tous les folios. */
function SimBar({ sim, p, prog, card }: { sim: Sim; p: Project; /** programme affiché seul */ prog: boolean; /** carte dont le croquis est affiché : il montre lui-même ses messages */ card?: string }) {
  const f = sim.frame, fluid = useMemo(() => allSyms(p).some((d) => isFluid(d.def)), [p]);
  /** Conseils déjà lus et refermés ; `more` : tous montrés, au lieu des premiers. */
  const [read, setRead] = useState<string[]>([]), [more, setMore] = useState(false), says = f.warnings.filter((w) => !read.includes(w) && !(card && w.startsWith(`${card}, ligne `))), few = more ? says : says.slice(0, FEW);
  const active = useMemo(() => {
    const out = new Map<string, string>();
    for (const { s, def } of allSyms(p)) {
      const m = f.motors.get(s.id);
      if (m && (m.dir || m.fault)) out.set(s.tag, m.fault ? 'bad' : 'mot');
      else if (s.tag && f.lit.get(s.id) && def.sim?.role && (def.sim.role !== 'servo' || f.readings.has(s.id))) out.set(s.tag, def.sim.role === 'lamp' || def.sim.role === 'led' ? 'lamp' : 'coil');
    }
    return [...out];
  }, [f, p]);
  if (prog && card && !f.short && !says.length) return null;
  return (
    <div className={prog && card ? 'simbar low' : 'simbar'} data-testid="simbar">
      {f.short ? (
        <div className="short" role="alert"><Zap size={22} /><span><b>Court-circuit</b>{f.short.msg}</span><button className="mini" onClick={sim.reset}>Réarmer</button></div>
      ) : !(prog && card) && (
        <div className="live"><span className="chips">{active.length ? active.map(([t, c]) => <i key={t} className={`act ${c}`}>{t}</i>) : <span>{prog ? 'Touchez un contact du programme pour l’actionner' : `Touchez un bouton, un ${fluid ? 'distributeur ou une source' : 'capteur ou un disjoncteur'} pour l’actionner`}</span>}</span><button className="ico" onClick={sim.reset} aria-label="Remettre au repos" title="Remettre au repos"><RotateCcw size={18} /></button></div>
      )}
      {!f.short && says.length > 0 && (
        <div className="warns">
          {few.map((w) => <div key={w} className="warn"><TriangleAlert size={18} /><span>{w}</span><button className="ico" aria-label="Masquer ce message" onClick={() => setRead([...read, w])}><X size={18} /></button></div>)}
          {says.length > few.length && <button className="mini" onClick={() => setMore(true)}>{says.length - few.length === 1 ? 'Voir un autre message' : `Voir ${says.length - few.length} autres messages`}</button>}
        </div>
      )}
    </div>
  );
}

function BottomBar({ p, api }: { p: Project; api: { current: CanvasApi | null } }) {
  const folio = useApp((s) => s.folio), sim = useApp((s) => s.sim), view = useApp((s) => s.view), split = useApp((s) => s.split), kf = useApp((s) => s.zoom), kp = useApp((s) => s.progZoom), plan = useApp((s) => !!s.plan);
  const on = useRef<HTMLButtonElement>(null), alone = !!view && !split, zoom = alone ? kp : kf, by = (f: number) => (plan ? planApi.current?.zoom(f) : alone ? setZoom(kp * f) : api.current?.zoom(f)), progs = p.progs ?? [], whole = plan ? 'Voir en entier' : alone ? 'Taille normale' : 'Voir tout le folio';
  useEffect(() => { on.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [folio, view, plan]);
  return (
    <footer className="bottom">
      <div className="tabs" role="tablist" aria-label="Folios">
        {p.folios.map((f, i) => <button key={f.id} ref={i === folio && !view && !plan ? on : undefined} role="tab" aria-selected={i === folio && !alone && !plan} onClick={() => setFolio(i)}><b>{i + 1}</b>{f.title}</button>)}
        {!sim && <button className="add" onClick={addFolio} aria-label="Ajouter un folio" title="Ajouter un folio"><Plus size={19} /></button>}
        {progs.length > 0 && <i className="sep" />}
        {progs.flatMap((g) => g.parts.map((x) => { const here = view?.part === x.id; return <button key={x.id} ref={here ? on : undefined} role="tab" aria-selected={here} data-tab={x.name} onClick={() => openPart(g.id, x.id)}><b><KindIcon k={x.k} size={17} /></b>{progs.length > 1 || !x.name.includes(g.dev) ? `${g.dev} ` : ''}{x.name}</button>; }))}
        {!sim && <><i className="sep" /><button ref={plan ? on : undefined} role="tab" aria-selected={plan} data-tab="plan" onClick={() => plan || openPlan()}><b><Box size={16} /></b>Vue 3D</button></>}
      </div>
      <div className="zoom">
        <button className="ico" onClick={() => by(1 / 1.25)} aria-label="Dézoomer"><Minus size={19} /></button>
        {!plan && <output>{Math.round(zoom * 100)} %</output>}
        <button className="ico" onClick={() => by(1.25)} aria-label="Zoomer"><Plus size={19} /></button>
        <button className="ico" onClick={() => (plan ? planApi.current?.fit() : alone ? setZoom(1) : api.current?.fit())} aria-label={whole} title={whole}><Maximize size={18} /></button>
      </div>
    </footer>
  );
}

function useShortcuts() {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const s = useApp.getState(), t = e.target as HTMLElement;
      if (s.dialog || /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
      const c = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
      const go = (fn: () => void) => { e.preventDefault(); fn(); };
      if (c === ' ' && t.tagName !== 'BUTTON') return go(toggleSim);
      if (s.sim) { if (c === 'escape') go(toggleSim); return; }
      if (mod && c === 'z') return go(e.shiftKey ? redo : undo);
      if (mod && c === 'y') return go(redo);
      if (mod && c === 's') return go(() => void flush());
      if (s.plan) { if (c === 'escape') go(() => (s.plan!.pick ? setPlan({ pick: undefined }) : closePlan())); return; }
      // Programme affiché seul, ou élément du programme choisi : le clavier s'adresse à lui.
      if (s.view && (!s.split || s.cur)) {
        if (c === 'delete' || c === 'backspace') go(removeCur);
        else if (c === 'escape') go(() => (s.cur || s.tune ? useApp.setState({ cur: null, tune: null }) : closeView()));
        else if (c === 'enter' && typeof s.cur?.at === 'string' && t.tagName !== 'BUTTON') go(() => useApp.setState({ tune: { id: s.cur!.at as string } }));
        return;
      }
      if (mod) {
        if (c === 'c' && s.sel.length) return go(() => void copySel());
        if (c === 'x' && s.sel.length) return go(() => { copySel(); removeSel(); });
        if (c === 'v' && hasClip()) return go(() => paste());
        if (c === 'd' && s.sel.length) return go(duplicateSel);
        if (c === 'a') return go(() => { const f = s.project!.folios[s.folio]; useApp.setState({ sel: [...f.syms, ...f.wires, ...f.texts, ...f.frames].map((x) => x.id) }); });
        return;
      }
      if (c === 'delete' || c === 'backspace') return go(removeSel);
      if (c === 'escape') return go(() => useApp.setState({ tool: 'select', sel: [], rename: null, inspector: false }));
      if (c === 'r' && s.sel.length) return go(rotateSel);
      if (c === 'w') return go(() => useApp.setState({ tool: 'wire' }));
      if (c === 'v') return go(() => useApp.setState({ tool: 'select' }));
      if (c === 'enter' && s.sel.length === 1 && t.tagName !== 'BUTTON') return go(() => useApp.setState({ rename: s.sel[0] }));
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
}

export function Editor() {
  const p = useApp((s) => s.project)!, panel = useApp((s) => s.panel), tool = useApp((s) => s.tool), simOn = useApp((s) => s.sim), dialog = useApp((s) => s.dialog), folio = useApp((s) => s.folio);
  const inspector = useApp((s) => s.inspector), rename = useApp((s) => s.rename), color = useApp((s) => s.wireColor), ghost = useApp((s) => !!s.ghost);
  const view = useApp((s) => s.view), wantSplit = useApp((s) => s.split), plan = useApp((s) => !!s.plan) && !simOn, prog = shownPart(p, view), split = !!prog && wantSplit, alone = plan || (!!prog && !split), card = prog?.parts.find((x) => x.id === view!.part)?.k === 'code' ? prog.dev : undefined;
  const sim = useSim(p, simOn), api = useRef<CanvasApi | null>(null);
  useShortcuts();
  // La partie affichée vient d'être supprimée ou annulée : retour au folio.
  useEffect(() => { if (view && !prog) closeView(); }, [view, prog]);
  const close = useMemo(() => () => useApp.setState({ dialog: null }), []);
  return (
    <div className={`editor${simOn ? ' sim' : ''}${typeof dialog === 'string' ? ' dlg' : ''}`}>
      <TopBar name={p.name} />
      {!simOn && (
        <nav className="rail" aria-label="Bibliothèques">
          {RAIL.map((r) => <button key={r.id} data-panel={r.id} aria-pressed={panel === r.id} onClick={() => useApp.setState({ panel: panel === r.id ? null : r.id, ...(plan && ONFOLIO.includes(r.id) ? { plan: null } : {}) })}><r.icon size={23} />{r.name}</button>)}
          <button data-panel="plan" aria-pressed={plan} onClick={() => (plan ? closePlan() : openPlan())}><Box size={23} />Vue 3D</button>
        </nav>
      )}
      {!simOn && panel && (
        <aside className="panel" key={panel}>
          {panel === 'symbols' ? <SymbolsPanel api={api} /> : panel === 'wires' ? <WiresPanel /> : panel === 'text' ? <TextPanel /> : panel === 'mine' ? <MinePanel api={api} /> : panel === 'folios' ? <FoliosPanel api={api} /> : panel === 'bom' ? <BomPanel /> : panel === 'prog' ? <ProgPanel api={api} /> : <ProjectPanel />}
        </aside>
      )}
      <main className={`stage${inspector ? ' insp' : ''}${split ? ' split' : alone ? ' alone' : ''}`}>
        {!alone && (
          <div className="half" key="folio">
            <Canvas sim={sim} api={api} />
            {!simOn && (
              <div className="tools" role="toolbar" aria-label="Outils">
                {TOOLS.map((t) => <button key={t.id} data-tool={t.id} aria-pressed={tool === t.id} title={t.name} aria-label={t.name} onClick={() => useApp.setState({ tool: tool === t.id ? 'select' : t.id, frameKind: null })}><t.icon size={22} />{t.id === 'wire' && <i className="dot" style={swatch(color)} />}</button>)}
              </div>
            )}
            {rename && !simOn && <RenameCard />}
            {inspector && !simOn && <Inspector />}
            {simOn && <SimBar sim={sim} p={p} prog={false} card={card} />}
            {!simOn && !ghost && !p.folios[folio].syms.length && !p.folios[folio].wires.length && tool === 'select' && <p className="start-hint">Choisissez un symbole ou un ensemble dans la bibliothèque pour commencer</p>}
          </div>
        )}
        {plan && <PlanView p={p} onExport={() => { settle(); useApp.setState({ dialog: 'export' }); }} />}
        {prog && !plan && <ProgView p={p} sim={sim} onExport={() => { settle(); useApp.setState({ dialog: 'export' }); }} />}
        {simOn && alone && <SimBar sim={sim} p={p} prog card={card} />}
        <Toast />
      </main>
      <BottomBar p={p} api={api} />
      {dialog === 'export' && <ExportDialog p={p} folio={folio} onClose={close} />}
      {dialog === 'check' && <CheckDialog p={p} onClose={close} />}
      {dialog === 'help' && <HelpDialog onClose={close} />}
      {dialog && typeof dialog === 'object' && <Creator edit={dialog.creator} onClose={close} />}
    </div>
  );
}
