// Barre de titre et gestionnaire de commandes (ruban à onglets).
import type { FeatureType, Op } from '../core/types';
import type { SkTool } from '../view/sketcher';
import { app, type Tab } from './app';
import { Icon } from './icons';

const Big = ({ i, t, act, on, off }: { i: string; t: string; act: () => void; on?: boolean; off?: boolean }) => <button class={'big' + (on ? ' on' : '')} disabled={off} onClick={act}><Icon n={i} s={30} /><span>{t}</span></button>;
const Sm = ({ i, t, act, on, off }: { i: string; t: string; act: () => void; on?: boolean; off?: boolean }) => <button class={'sm' + (on ? ' on' : '')} disabled={off} onClick={act}><Icon n={i} s={21} /><span>{t}</span></button>;
const Sep = () => <i class="sep" />;

export function TitleBar() {
  const part = app.screen === 'part'; return <div class="title">
    <button class="tb" aria-label="Accueil" onClick={() => app.home()}><Icon n="home" /></button><button class="tb" aria-label="Annuler" disabled={!app.canUndo && !app.cmd} onClick={() => app.undo()}><Icon n="undo" /></button><button class="tb" aria-label="Rétablir" disabled={!app.canRedo || !!app.cmd} onClick={() => app.redo()}><Icon n="redo" /></button><button class="tb" aria-label="Exporter ou enregistrer" onClick={() => app.set({ dialog: { k: 'export' } })}><Icon n="save" /></button>
    <button class="docname" onClick={() => app.set({ dialog: { k: 'rename', id: null } })}>{app.doc!.name}</button>
    <div class="spin-zone">{app.busy && app.slow ? <><span class="spin" />Calcul en cours…<button class="stop" onClick={() => app.interrupt()}>Arrêter</button></> : app.exporting ? <><span class="spin" />Export en cours…</> : null}</div>
    {part ? <button class="tb txt" onClick={() => app.openDrawing()}><Icon n="drawing" />Mise en plan</button> : <button class="tb txt" onClick={() => app.closeDrawing()}><Icon n="part" />Pièce</button>}<button class="tb" aria-label="Aide" onClick={() => app.set({ dialog: { k: 'help' } })}><Icon n="help" /></button>
  </div>;
}

export function Ribbon() {
  const TABS: [Tab, string][] = [['features', 'Fonctions'], ['sketch', 'Esquisse'], ['evaluate', 'Évaluer'], ['output', 'Exporter']]; const t = app.tab;
  const s = (type: FeatureType, op: Op = 'boss') => () => app.start(type, op); const cur = app.cmd?.f as any; const on = (type: string, op?: string) => cur?.type === type && (!op || cur.op === op); const k = app.sketch?.tool; const T = (x: SkTool) => ({ act: () => app.skTool(x), on: !!app.sketch && k === x, off: !app.sketch }); const lock = !!app.cmd;
  return <div class="ribbon"><div class="cmds">
    {t === 'features' && <><Big i={app.sketch ? 'exitsketch' : 'sketch'} t={app.sketch ? 'Quitter l’esquisse' : 'Esquisse'} act={() => app.sketch ? app.exitSketch(true) : app.start('sketch')} off={lock} /><Sep />
      <Big i="extrude" t="Bossage extrudé" act={s('extrude')} on={on('extrude', 'boss')} /><Big i="revolve" t="Bossage révolution" act={s('revolve')} on={on('revolve', 'boss')} /><div class="col"><Sm i="sweep" t="Bossage balayé" act={s('sweep')} on={on('sweep', 'boss')} /><Sm i="loft" t="Bossage lissé" act={s('loft')} on={on('loft', 'boss')} /></div><Sep />
      <Big i="cut" t="Enlèv. mat. extrudé" act={s('extrude', 'cut')} on={on('extrude', 'cut')} /><Big i="hole" t="Assistance au perçage" act={s('hole')} on={on('hole')} /><div class="col"><Sm i="cutrevolve" t="Enlèv. révolution" act={s('revolve', 'cut')} on={on('revolve', 'cut')} /><Sm i="sweep" t="Enlèv. balayé" act={s('sweep', 'cut')} on={on('sweep', 'cut')} /></div><div class="col"><Sm i="thread" t="Filetage" act={s('thread')} on={on('thread')} /><Sm i="text" t="Texte" act={s('text', 'cut')} on={on('text')} /></div><Sep />
      <Big i="fillet" t="Congé" act={s('fillet')} on={on('fillet')} /><div class="col"><Sm i="chamfer" t="Chanfrein" act={s('chamfer')} on={on('chamfer')} /><Sm i="shell" t="Coque" act={s('shell')} on={on('shell')} /></div><Sep />
      <div class="col"><Sm i="linear" t="Rép. linéaire" act={s('linear')} on={on('linear')} /><Sm i="circular" t="Rép. circulaire" act={s('circular')} on={on('circular')} /></div><div class="col"><Sm i="mirror" t="Symétrie" act={s('mirror')} on={on('mirror')} /><Sm i="plane" t="Plan" act={s('plane')} on={on('plane')} /></div></>}
    {t === 'sketch' && <><Big i={app.sketch ? 'exitsketch' : 'sketch'} t={app.sketch ? 'Quitter l’esquisse' : 'Esquisse'} act={() => app.sketch ? app.exitSketch(true) : app.start('sketch')} off={lock} /><Big i="dim" t="Cotation intelligente" {...T('dim')} /><Sep />
      <div class="col"><Sm i="select" t="Sélection" {...T('select')} /><Sm i="point" t="Point" {...T('point')} /></div><div class="col"><Sm i="line" t="Ligne" {...T('line')} /><Sm i="cline" t="Ligne constr." {...T('cline')} /></div><div class="col"><Sm i="rect" t="Rect. par coin" {...T('rect')} /><Sm i="crect" t="Rect. centré" {...T('crect')} /></div><div class="col"><Sm i="circle" t="Cercle" {...T('circle')} /><Sm i="poly" t="Polygone" {...T('poly')} /></div><div class="col"><Sm i="arc3" t="Arc 3 points" {...T('arc3')} /><Sm i="arct" t="Arc tangent" {...T('arct')} /></div><div class="col"><Sm i="slot" t="Oblong" {...T('slot')} /><Sm i="convert" t="Convertir" {...T('convert')} /></div><Sep />
      <Big i="trim" t="Ajuster les entités" {...T('trim')} /><div class="col"><Sm i="skfillet" t="Congé" {...T('fillet')} /><Sm i="skchamfer" t="Chanfrein" {...T('chamfer')} /></div><div class="col"><Sm i="offset" t="Décaler" {...T('offset')} /><Sm i="skmirror" t="Symétrie" {...T('mirror')} /></div></>}
    {t === 'evaluate' && <><Big i="measure" t="Mesurer" act={() => app.startMeasure()} on={!!app.measure} off={lock} /><Big i="mass" t="Propriétés de masse" act={() => app.massProps()} off={lock} /><Big i="survey" t="Relevé de surface" act={() => app.openSurvey()} off={lock} /><Sep /><Big i="section" t="Vue en coupe" act={() => app.setSection(app.section ? null : { p: 'front', d: mid(), flip: false })} on={!!app.section} off={!!app.sketch} /><Big i="material" t="Matériau et couleur" act={() => app.set({ dialog: { k: 'material' } })} /></>}
    {t === 'output' && <><Big i="pdf" t="Mise en plan PDF" act={() => app.openDrawing()} /><Sep /><Big i="stl" t="Exporter en STL" act={() => app.export('stl', false)} /><Big i="3mf" t="Exporter en 3MF" act={() => app.export('3mf', false)} /><Sep /><Big i="macro" t="Macro SolidWorks" act={() => app.export('macro', false)} /><Big i="step" t="STEP pour SolidWorks" act={() => app.export('step', false)} /><Big i="project" t="Projet modifiable" act={() => app.export('atelier', false)} /><Sep /><Big i="share" t="Partager / options" act={() => app.set({ dialog: { k: 'export' } })} /></>}
  </div><nav class="tabs">{TABS.map(([id, l]) => <button key={id} class={t === id ? 'on' : ''} onClick={() => app.set({ tab: id })}>{l}</button>)}</nav></div>;
}
const mid = () => { const r = app.sectionRange('front'); return (r[0] + r[1]) / 2; };
