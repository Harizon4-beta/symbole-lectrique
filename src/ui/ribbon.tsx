// Barre de titre et gestionnaire de commandes (ruban à onglets).
import type { FeatureType, Op } from '../core/types';
import { useEffect, useRef, useState } from 'preact/hooks';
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

/** Entrée d'un menu déroulant : outil d'esquisse ou fonction. */
interface Cmd { k: string; i: string; t: string; /** libellé court sur le bouton */ s?: string; act: () => void; on: boolean; off?: boolean }
/** dernier outil employé dans chaque menu : c'est lui que montre le bouton, comme dans SolidWorks */
const last: Record<string, string> = {};
/** Bouton à menu déroulant : le bouton lance l'outil affiché, la flèche ouvre la liste. */
function Fly({ id, list, big, fixed, off, keep }: { id: string; list: Cmd[]; big?: boolean; /** toujours montrer le premier outil */ keep?: boolean; /** icône et nom du menu lui-même */ fixed?: [string, string]; off?: boolean }) {
  const on = list.find(c => c.on); if (on) last[id] = on.k; const c = (keep ? null : list.find(x => x.k === last[id])) ?? list[0]; const run = (x: Cmd) => { last[id] = x.k; x.act(); };
  const open = (e: Event) => { const r = ((e.currentTarget as HTMLElement).closest('.fly') as HTMLElement).getBoundingClientRect(); app.set({ menu: { x: r.left, y: r.bottom + 2, items: list.map(x => ({ label: x.t, icon: x.i, act: () => run(x), off: x.off, on: x.on })) } }); };
  const [i, t] = fixed ?? [c.i, c.s ?? c.t]; return <div class={'fly ' + (big ? 'fbig' : 'fsm') + (on ? ' on' : '')}><button class={big ? 'big' : 'sm'} disabled={off} aria-label={fixed ? fixed[1] : c.t} title={fixed ? fixed[1] : c.t} onClick={fixed ? open : () => run(c)}><Icon n={i} s={big ? 27 : 21} /><span>{t}</span></button><button class="arr" disabled={off} aria-label={`Autres outils : ${fixed?.[1] ?? c.t}`} onClick={open}><Icon n="more" s={11} /></button></div>;
}
/** Bande de commandes ; une flèche apparaît quand tout ne tient pas à l'écran. */
function Cmds({ children, tab }: { children: any; tab: string }) {
  const ref = useRef<HTMLDivElement>(null); const [m, setM] = useState<[boolean, boolean]>([false, false]); const see = () => { const e = ref.current; if (e) { const a = e.scrollLeft > 4, b = e.scrollLeft + e.clientWidth < e.scrollWidth - 4; if (a !== m[0] || b !== m[1]) setM([a, b]); } };
  useEffect(() => { see(); addEventListener('resize', see); return () => removeEventListener('resize', see); }); useEffect(() => { if (ref.current) ref.current.scrollLeft = 0; }, [tab]); const go = (k: number) => ref.current!.scrollBy({ left: k * ref.current!.clientWidth * 0.7, behavior: 'smooth' });
  return <div class="cmdw"><div class="cmds" ref={ref} onScroll={see}>{children}</div>{m[0] && <button class="more-l" aria-label="Commandes précédentes" onClick={() => go(-1)}><Icon n="chev" s={16} c="flip" /></button>}{m[1] && <button class="more-r" aria-label="Commandes suivantes" onClick={() => go(1)}><Icon n="chev" s={16} /></button>}</div>;
}

export function Ribbon() {
  const TABS: [Tab, string][] = [['features', 'Fonctions'], ['sketch', 'Esquisse'], ['evaluate', 'Évaluer'], ['output', 'Exporter']]; const t = app.tab;
  const s = (type: FeatureType, op: Op = 'boss') => () => app.start(type, op); const cur = app.cmd?.f as any; const on = (type: string, op?: string) => cur?.type === type && (!op || cur.op === op); const k = app.sketch?.tool; const no = !app.sketch, lock = !!app.cmd; const T = (x: SkTool) => ({ act: () => app.skTool(x), on: !no && k === x, off: no });
  const K = (x: SkTool, i: string, l: string, s?: string): Cmd => ({ k: x, i, t: l, s, act: () => app.skTool(x), on: !no && k === x }); const F = (type: FeatureType, i: string, l: string, sh?: string, op?: Op): Cmd => ({ k: type + (op ?? ''), i, t: l, s: sh, act: s(type, op), on: on(type, op) });
  const Sk = <Big i={app.sketch ? 'exitsketch' : 'sketch'} t={app.sketch ? 'Quitter l’esquisse' : 'Esquisse'} act={() => app.sketch ? app.exitSketch(true) : app.start('sketch')} off={lock} />; const sel = app.sketch?.sel.length ?? 0;
  return <div class="ribbon"><Cmds tab={t}>
    {t === 'features' && <>{Sk}<Sep />
      <Big i="extrude" t="Bossage extrudé" act={s('extrude')} on={on('extrude', 'boss')} /><Big i="revolve" t="Bossage révolution" act={s('revolve')} on={on('revolve', 'boss')} /><div class="col"><Sm i="sweep" t="Bossage balayé" act={s('sweep')} on={on('sweep', 'boss')} /><Sm i="loft" t="Bossage lissé" act={s('loft')} on={on('loft', 'boss')} /></div><Sep />
      <Big i="cut" t="Enlèv. mat. extrudé" act={s('extrude', 'cut')} on={on('extrude', 'cut')} /><Big i="hole" t="Assistance au perçage" act={s('hole')} on={on('hole')} /><div class="col"><Fly id="cut2" list={[F('revolve', 'cutrevolve', 'Enlèvement de matière avec révolution', 'Enlèv. rév.', 'cut'), F('sweep', 'cutsweep', 'Enlèvement de matière balayé', 'Enlèv. balayé', 'cut'), F('loft', 'cutloft', 'Enlèvement de matière lissé', 'Enlèv. lissé', 'cut')]} /><Fly id="deco" list={[F('thread', 'thread', 'Filetage'), F('text', 'text', 'Texte', undefined, 'cut')]} /></div><Sep />
      <Fly big id="fil" list={[F('fillet', 'fillet', 'Congé'), F('chamfer', 'chamfer', 'Chanfrein')]} /><Fly big id="pat" list={[F('linear', 'linear', 'Répétition linéaire'), F('circular', 'circular', 'Répétition circulaire'), F('mirror', 'mirror', 'Symétrie'), F('skpat', 'skpat', 'Répétition pilotée par une esquisse', 'Répétition par esquisse')]} /><div class="col"><Sm i="draft" t="Dépouille" act={s('draft')} on={on('draft')} /><Sm i="shell" t="Coque" act={s('shell')} on={on('shell')} /></div><Sep />
      <Fly id="ref" big fixed={['plane', 'Géométrie de référence']} list={[F('plane', 'plane', 'Plan'), F('axis', 'axis', 'Axe')]} /><div class="col"><Fly id="body" fixed={['combine', 'Corps']} list={[F('combine', 'combine', 'Combiner'), F('split', 'split', 'Fractionner'), F('move', 'move', 'Déplacer/Copier'), F('delbody', 'delbody', 'Supprimer/Conserver'), F('scale', 'scale', 'Échelle')]} /><Sm i="helix" t="Hélice" act={s('helix')} on={on('helix')} /></div></>}
    {t === 'sketch' && <>{Sk}<Big i="dim" t="Cotation intelligente" {...T('dim')} /><Sep />
      <div class="col"><Sm i="select" t="Sélection" {...T('select')} /><Sm i="point" t="Point" {...T('point')} /></div><div class="col tight"><Fly id="line" off={no} list={[K('line', 'line', 'Ligne'), K('cline', 'cline', 'Ligne de construction', 'Ligne constr.'), K('mline', 'mline', 'Ligne par le milieu', 'Ligne milieu')]} /><Fly id="circ" off={no} list={[K('circle', 'circle', 'Cercle'), K('circle3', 'circle3', 'Cercle par 3 points', 'Cercle 3 pts')]} /></div>
      <div class="col tight"><Fly id="rect" off={no} list={[K('rect', 'rect', 'Rectangle par sommet', 'Rectangle'), K('crect', 'crect', 'Rectangle par centre', 'Rect. centré'), K('rect3', 'rect3', 'Rectangle par 3 sommets', 'Rect. 3 pts'), K('crect3', 'crect3', 'Rectangle par centre, 3 points', 'Rect. incliné'), K('para', 'para', 'Parallélogramme')]} /><Fly id="arc" off={no} list={[K('arc3', 'arc3', 'Arc par 3 points', 'Arc 3 points'), K('arct', 'arct', 'Arc tangent'), K('arcc', 'arcc', 'Arc par centre', 'Arc centré')]} /></div>
      <div class="col tight"><Fly id="slot" off={no} list={[K('slot', 'slot', 'Rainure droite', 'Rainure'), K('cslot', 'cslot', 'Rainure droite par centre', 'Rainure centrée'), K('aslot', 'aslot', 'Rainure en arc')]} /><Fly id="spl" off={no} list={[K('spline', 'spline', 'Spline'), K('ellipse', 'ellipse', 'Ellipse'), K('poly', 'poly', 'Polygone')]} /></div><Sep />
      <Fly big keep id="trim" off={no} list={[K('trim', 'trim', 'Ajuster les entités'), K('extend', 'extend', 'Prolonger les entités'), K('split', 'splitent', 'Fractionner les entités')]} /><Big i="offset" t="Décaler les entités" {...T('offset')} /><div class="col"><Fly id="cor" off={no} list={[K('fillet', 'skfillet', 'Congé d’esquisse', 'Congé'), K('chamfer', 'skchamfer', 'Chanfrein d’esquisse', 'Chanfrein')]} /><Sm i="convert" t="Convertir" {...T('convert')} /></div>
      <div class="col"><Sm i="skmirror" t="Symétrie" {...T('mirror')} /><Fly id="skpat" off={no} list={[K('linpat', 'sklinear', 'Répétition linéaire d’esquisse', 'Rép. linéaire'), K('circpat', 'skcircular', 'Répétition circulaire d’esquisse', 'Rép. circulaire')]} /></div><div class="col"><Fly id="mov" off={no} list={[K('move', 'skmove', 'Déplacer les entités', 'Déplacer'), K('copy', 'skcopy', 'Copier les entités', 'Copier'), K('rotate', 'skrotate', 'Pivoter les entités', 'Pivoter'), K('scale', 'skscale', 'Échelle des entités', 'Échelle')]} /><Sm i="construction" t="Construction" act={() => app.sketch!.toggleConstruction()} off={no || !sel} /></div>
      <Big i="trash" t="Supprimer" act={() => app.erase()} off={no || !sel} /></>}
    {t === 'evaluate' && <><Big i="measure" t="Mesurer" act={() => app.startMeasure()} on={!!app.measure} off={lock} /><Big i="mass" t="Propriétés de masse" act={() => app.massProps()} off={lock} /><Big i="survey" t="Relevé de surface" act={() => app.openSurvey()} off={lock} /><Sep /><Big i="section" t="Vue en coupe" act={() => app.setSection(app.section ? null : { p: 'front', d: mid(), flip: false })} on={!!app.section} off={!!app.sketch} /><Big i="material" t="Matériau et couleur" act={() => app.set({ dialog: { k: 'material' } })} /></>}
    {t === 'output' && <><Big i="pdf" t="Mise en plan PDF" act={() => app.openDrawing()} /><Sep /><Big i="stl" t="Exporter en STL" act={() => app.export('stl', false)} /><Big i="3mf" t="Exporter en 3MF" act={() => app.export('3mf', false)} /><Sep /><Big i="macro" t="Macro SolidWorks" act={() => app.export('macro', false)} /><Big i="step" t="STEP pour SolidWorks" act={() => app.export('step', false)} /><Big i="project" t="Projet modifiable" act={() => app.export('atelier', false)} /><Sep /><Big i="share" t="Partager / options" act={() => app.set({ dialog: { k: 'export' } })} /></>}
  </Cmds><nav class="tabs">{TABS.map(([id, l]) => <button key={id} class={t === id ? 'on' : ''} onClick={() => app.set({ tab: id })}>{l}</button>)}</nav></div>;
}
const mid = () => { const r = app.sectionRange('front'); return (r[0] + r[1]) / 2; };
