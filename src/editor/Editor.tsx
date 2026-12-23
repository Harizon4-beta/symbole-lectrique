import {
  Cable, CircleHelp, CloudOff, Download, Files, Frame, Hand, House, ListChecks, LoaderCircle, Maximize, Minus, MousePointer2, PencilRuler, Play, Plus, Redo2, Settings2, Shapes, Square, SquareDashedMousePointer,
  Table2, TriangleAlert, Type, Undo2, Zap, Check, RotateCcw,
} from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import {
  addFolio, closeProject, copySel, duplicateSel, flush, hasClip, paste, patchProject, redo, removeSel, rotateSel, setFolio, undo, useApp, type Panel, type Tool,
} from '../store/app';
import { allSyms, isFluid } from '../model/devices';
import type { Project } from '../model/types';
import { Canvas, swatch, type CanvasApi } from './Canvas';
import { useSim, type Sim } from './useSim';
import { BomPanel, FoliosPanel, MinePanel, ProjectPanel, SymbolsPanel, TextPanel, WiresPanel } from '../ui/panels';
import { CheckDialog, ExportDialog, HelpDialog, Inspector, RenameCard } from '../ui/dialogs';
import { Creator } from '../ui/Creator';
import { Logo, Toast } from '../ui/bits';

const RAIL: { id: Panel; name: string; icon: typeof Shapes }[] = [
  { id: 'symbols', name: 'Symboles', icon: Shapes }, { id: 'wires', name: 'Fils', icon: Cable }, { id: 'text', name: 'Texte', icon: Type }, { id: 'mine', name: 'Mes symboles', icon: PencilRuler },
  { id: 'folios', name: 'Folios', icon: Files }, { id: 'bom', name: 'Matériel', icon: Table2 }, { id: 'project', name: 'Projet', icon: Settings2 },
];
const TOOLS: { id: Tool; name: string; icon: typeof Shapes }[] = [
  { id: 'select', name: 'Sélection', icon: MousePointer2 }, { id: 'hand', name: 'Déplacer la vue', icon: Hand }, { id: 'zone', name: 'Sélection par zone', icon: SquareDashedMousePointer },
  { id: 'wire', name: 'Tracer un fil', icon: Cable }, { id: 'text', name: 'Ajouter un texte', icon: Type }, { id: 'frame', name: 'Tracer un cadre', icon: Frame },
];
const toggleSim = () => useApp.setState((s) => ({ sim: !s.sim, sel: [], rename: null, inspector: false, tool: 'select', fit: s.fit + 1, toast: null }));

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
      <input id="project-name" key={name} defaultValue={name} aria-label="Nom du projet" disabled={sim} autoComplete="off" onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== name) patchProject({ name: v }); else e.target.value = name; }} />
      <button className="ico help-b" onClick={() => useApp.setState({ dialog: 'help' })} aria-label="Aide" title="Aide"><CircleHelp size={21} /></button>
      <button className="ghost" data-testid="check" onClick={() => useApp.setState({ dialog: 'check' })} title="Vérifier le schéma"><ListChecks size={20} /><span>Vérifier</span></button>
      <button className={sim ? 'stop' : 'ghost sim-b'} data-testid="sim" onClick={toggleSim}>{sim ? <Square size={18} fill="currentColor" /> : <Play size={19} fill="currentColor" />}<span>{sim ? 'Arrêter' : 'Simuler'}</span></button>
      <button className="white" data-testid="export" onClick={() => useApp.setState({ dialog: 'export' })}><Download size={20} /><span>Exporter</span></button>
    </header>
  );
}

/** État de la simulation : défauts et appareils en service sur tous les folios. */
function SimBar({ sim, p }: { sim: Sim; p: Project }) {
  const f = sim.frame, fluid = useMemo(() => allSyms(p).some((d) => isFluid(d.def)), [p]);
  const active = useMemo(() => {
    const out = new Map<string, string>();
    for (const { s, def } of allSyms(p)) {
      const m = f.motors.get(s.id);
      if (m && (m.dir || m.fault)) out.set(s.tag, m.fault ? 'bad' : 'mot');
      else if (s.tag && f.lit.get(s.id) && def.sim?.role && (def.sim.role !== 'servo' || f.readings.has(s.id))) out.set(s.tag, def.sim.role === 'lamp' || def.sim.role === 'led' ? 'lamp' : 'coil');
    }
    return [...out];
  }, [f, p]);
  return (
    <div className="simbar" data-testid="simbar">
      {f.short ? (
        <div className="short" role="alert"><Zap size={22} /><span><b>Court-circuit</b>{f.short.msg}</span><button className="mini" onClick={sim.reset}>Réarmer</button></div>
      ) : (
        <div className="live"><span className="chips">{active.length ? active.map(([t, c]) => <i key={t} className={`act ${c}`}>{t}</i>) : <span>Touchez un bouton, un {fluid ? 'distributeur ou une source' : 'capteur ou un disjoncteur'} pour l'actionner</span>}</span><button className="ico" onClick={sim.reset} aria-label="Remettre au repos" title="Remettre au repos"><RotateCcw size={18} /></button></div>
      )}
      {!f.short && f.warnings.map((w) => <div key={w} className="warn"><TriangleAlert size={18} />{w}</div>)}
    </div>
  );
}

function BottomBar({ p, api }: { p: Project; api: { current: CanvasApi | null } }) {
  const folio = useApp((s) => s.folio), zoom = useApp((s) => s.zoom), sim = useApp((s) => s.sim);
  const on = useRef<HTMLButtonElement>(null);
  useEffect(() => { on.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [folio]);
  return (
    <footer className="bottom">
      <div className="tabs" role="tablist" aria-label="Folios">
        {p.folios.map((f, i) => <button key={f.id} ref={i === folio ? on : undefined} role="tab" aria-selected={i === folio} onClick={() => setFolio(i)}><b>{i + 1}</b>{f.title}</button>)}
        {!sim && <button className="add" onClick={addFolio} aria-label="Ajouter un folio" title="Ajouter un folio"><Plus size={19} /></button>}
      </div>
      <div className="zoom">
        <button className="ico" onClick={() => api.current?.zoom(1 / 1.25)} aria-label="Dézoomer"><Minus size={19} /></button>
        <output>{Math.round(zoom * 100)} %</output>
        <button className="ico" onClick={() => api.current?.zoom(1.25)} aria-label="Zoomer"><Plus size={19} /></button>
        <button className="ico" onClick={() => api.current?.fit()} aria-label="Voir tout le folio" title="Voir tout le folio"><Maximize size={18} /></button>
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
      if (mod) {
        if (c === 'z') return go(e.shiftKey ? redo : undo);
        if (c === 'y') return go(redo);
        if (c === 'c' && s.sel.length) return go(() => void copySel());
        if (c === 'x' && s.sel.length) return go(() => { copySel(); removeSel(); });
        if (c === 'v' && hasClip()) return go(() => paste());
        if (c === 'd' && s.sel.length) return go(duplicateSel);
        if (c === 'a') return go(() => { const f = s.project!.folios[s.folio]; useApp.setState({ sel: [...f.syms, ...f.wires, ...f.texts, ...f.frames].map((x) => x.id) }); });
        if (c === 's') return go(() => void flush());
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
  const sim = useSim(p, simOn), api = useRef<CanvasApi | null>(null);
  useShortcuts();
  const close = useMemo(() => () => useApp.setState({ dialog: null }), []);
  return (
    <div className={`editor${simOn ? ' sim' : ''}${typeof dialog === 'string' ? ' dlg' : ''}`}>
      <TopBar name={p.name} />
      {!simOn && (
        <nav className="rail" aria-label="Bibliothèques">
          {RAIL.map((r) => <button key={r.id} data-panel={r.id} aria-pressed={panel === r.id} onClick={() => useApp.setState({ panel: panel === r.id ? null : r.id })}><r.icon size={23} />{r.name}</button>)}
        </nav>
      )}
      {!simOn && panel && (
        <aside className="panel" key={panel}>
          {panel === 'symbols' ? <SymbolsPanel api={api} /> : panel === 'wires' ? <WiresPanel /> : panel === 'text' ? <TextPanel /> : panel === 'mine' ? <MinePanel api={api} /> : panel === 'folios' ? <FoliosPanel /> : panel === 'bom' ? <BomPanel /> : <ProjectPanel />}
        </aside>
      )}
      <main className={inspector ? 'stage insp' : 'stage'}>
        <Canvas sim={sim} api={api} />
        {simOn && <SimBar sim={sim} p={p} />}
        {!simOn && (
          <div className="tools" role="toolbar" aria-label="Outils">
            {TOOLS.map((t) => <button key={t.id} data-tool={t.id} aria-pressed={tool === t.id} title={t.name} aria-label={t.name} onClick={() => useApp.setState({ tool: tool === t.id ? 'select' : t.id })}><t.icon size={22} />{t.id === 'wire' && <i className="dot" style={swatch(color)} />}</button>)}
          </div>
        )}
        {rename && !simOn && <RenameCard />}
        {inspector && !simOn && <Inspector />}
        {!simOn && !ghost && !p.folios[folio].syms.length && !p.folios[folio].wires.length && tool === 'select' && <p className="start-hint">Choisissez un symbole ou un ensemble dans la bibliothèque pour commencer</p>}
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
