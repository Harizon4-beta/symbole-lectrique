// Zone graphique : barre de vue, coin de confirmation, barre contextuelle, coupe, mesure.
import { useEffect, useRef, useState } from 'preact/hooks';
import { fmt } from '../core/expr';
import type { StdPlane } from '../core/types';
import { VIEWS, viewQuat } from '../view/viewer';
import { app } from './app';
import { Icon } from './icons';
import { Num, Seg } from './widgets';

export function Viewport() {
  const ref = useRef<HTMLDivElement>(null); useEffect(() => app.mount(ref.current!), []);
  return <div class="vp"><div class="host" ref={ref} />{app.screen === 'part' && app.doc && <><Hud /><Corner /><Ctx />{app.section && !app.sketch && <Section />}{app.measure && <Measure />}<Hint /></>}</div>;
}
function Hud() {
  const [m0, setM0] = useState(''); const m = app.orient ? 'v' : m0, setM = (k: string) => { app.orient = false; setM0(k); app.notify(); }; const v = app.viewer; const pop = (k: string) => setM(m === k ? '' : k); const f = app.sketch?.frame; const s = app.sel.find(s => s.k === 'face' || s.k === 'plane' || s.k === 'feature');
  const normal = () => { if (f) { v.goTo(viewQuat(f.z, f.y), null); return; } if (!s) { app.toast('Sélectionnez d’abord une face plane ou un plan.'); return; } const fr = s.k === 'plane' ? app.frameOf(app.planeRef(s.id)) : s.k === 'face' ? app.frameOf({ k: 'face', ref: s.ref }) : app.featRes((s as any).id)?.frame; if (fr) v.normalTo(fr, null); else app.toast('Sélectionnez une face plane.'); };
  return <div class="hud"><button aria-label="Zoom au mieux" title="Zoom au mieux" onClick={() => v.goTo(null)}><Icon n="fit" /></button><button aria-label="Normal à" title="Normal à" onClick={normal}><Icon n="normal" /></button>
    <div class="pop"><button aria-label="Orientation de la vue" title="Orientation" onClick={() => pop('v')}><Icon n="cube" /><Icon n="more" s={11} /></button>{m === 'v' && <div class="menu grid3" onClick={() => setM('')}>{['iso', 'front', 'back', 'left', 'right', 'top', 'bottom'].map(k => <button key={k} onClick={() => v.goTo(VIEWS[k].q)}>{VIEWS[k].label}</button>)}</div>}</div>
    <div class="pop"><button aria-label="Style d’affichage" title="Style d’affichage" onClick={() => pop('s')}><Icon n={'s_' + app.style} /><Icon n="more" s={11} /></button>{m === 's' && <div class="menu" onClick={() => setM('')}>{([['edges', 'Image ombrée avec arêtes'], ['shaded', 'Image ombrée'], ['wire', 'Image filaire']] as const).map(([k, l]) => <button key={k} class={app.style === k ? 'on' : ''} onClick={() => app.setStyle(k)}><Icon n={'s_' + k} s={20} />{l}</button>)}</div>}</div>
    {!app.sketch && <button aria-label="Vue en coupe" title="Vue en coupe" class={app.section ? 'on' : ''} onClick={() => { const r = app.sectionRange('front'); app.setSection(app.section ? null : { p: 'front', d: (r[0] + r[1]) / 2, flip: false }); }}><Icon n="section" /></button>}
    {app.sketch ? <><button aria-label="Quadrillage" title="Quadrillage et accrochage" class={app.prefs.grid ? 'on' : ''} onClick={() => app.pref({ grid: !app.prefs.grid })}><Icon n="grid" /></button><button aria-label="Afficher les relations" title="Afficher les relations" class={app.prefs.relations ? 'on' : ''} onClick={() => app.pref({ relations: !app.prefs.relations })}><Icon n="relation" /></button></> : <button aria-label="Montrer les plans" title="Montrer les plans" class={app.doc!.planes ? 'on' : ''} onClick={() => { app.doc!.planes = !app.doc!.planes; app.commit(); app.syncPlanes(); app.notify(); }}><Icon n="planes" /></button>}</div>;
}
/** Coin de confirmation, en haut à droite comme dans SolidWorks. */
function Corner() {
  if (app.pickPlane) return <div class="corner"><button class="no" aria-label="Annuler" onClick={() => { app.pickPlane = false; app.after = null; app.syncPlanes(); app.notify(); }}><Icon n="cancel" s={34} /></button></div>;
  if (app.cmd) return <div class="corner"><button aria-label="Valider" onClick={() => app.okCmd()}><Icon n="ok" s={40} /></button><button class="no" aria-label="Annuler" onClick={() => app.cancelCmd()}><Icon n="cancel" s={30} /></button></div>;
  if (app.sketch) return <div class="corner"><button aria-label="Quitter l’esquisse" onClick={() => app.exitSketch(true)}><Icon n="exitsketch" s={42} /></button><button class="no" aria-label="Annuler l’esquisse" onClick={() => app.set({ dialog: { k: 'confirm', title: 'Abandonner les modifications ?', text: 'Tout ce qui a été dessiné depuis l’ouverture de cette esquisse sera perdu.', ok: 'Abandonner', act: () => app.exitSketch(false) } })}><Icon n="cancel" s={30} /></button></div>; return null;
}
/** Raccourcis près de la sélection. */
function Ctx() {
  const b = app.ctxBar, s = app.sel[app.sel.length - 1]; if (!b || !s || app.cmd || app.sketch || app.measure) return null; const f = s.k === 'face' ? app.owner(s.ref.n) : s.k === 'plane' ? app.doc!.features.find(f => f.id === s.id) : undefined; const plane = s.k === 'plane' || (s.k === 'face' && s.ref.t === 'plane'); const items: [string, string, () => void][] = [];
  if (f && f.type !== 'import') items.push(['edit', 'Éditer la fonction', () => app.edit(f.id)]); if (f && 'sketch' in f && f.sketch) items.push(['sketch', 'Éditer l’esquisse', () => app.edit(f.sketch)]); if (plane) items.push(['sketch', 'Esquisser ici', () => app.start('sketch')], ['normal', 'Normal à', () => { const fr = app.frameOf(s.k === 'plane' ? app.planeRef(s.id) : { k: 'face', ref: (s as any).ref }); if (fr) app.viewer.normalTo(fr, null); app.set({ ctxBar: null }); }]);
  if (s.k === 'edge' || s.k === 'face') items.push(['fillet', 'Congé', () => app.start('fillet')], ['chamfer', 'Chanfrein', () => app.start('chamfer')]); if (s.k === 'face') items.push(['shell', 'Coque', () => app.start('shell')]); if (f) items.push(['dots', 'Plus', () => app.featMenu(f, b.x + left(), b.y + topOf())]); if (!items.length) return null;
  const w = items.length * 46 + 10; const x = Math.max(8, Math.min(b.x + 16, app.viewer.w - w - 8)), y = b.y > 74 ? b.y - 66 : b.y + 28; return <div class="ctx" style={`left:${x}px;top:${y}px`}>{items.map(([i, t, a], k) => <button key={k} title={t} aria-label={t} onClick={a}><Icon n={i} s={25} /></button>)}</div>;
}
const rect = () => document.querySelector('.vp')!.getBoundingClientRect(); const left = () => rect().left, topOf = () => rect().top;
function Section() { const s = app.section!, [a, b] = app.sectionRange(s.p); const put = (p: Partial<typeof s>) => app.setSection({ ...s, ...p }); return <div class="card sect"><header><b>Vue en coupe</b><button class="x" aria-label="Fermer la coupe" onClick={() => app.setSection(null)}><Icon n="cancel" s={16} /></button></header><Seg value={s.p} onChange={(p: StdPlane) => { const r = app.sectionRange(p); put({ p, d: (r[0] + r[1]) / 2 }); }} options={[['front', 'Face'], ['top', 'Dessus'], ['right', 'Droite']]} /><input type="range" aria-label="Position de la coupe" min={a} max={b} step={(b - a) / 400 || 0.1} value={s.d} onInput={e => put({ d: +(e.target as HTMLInputElement).value })} /><div class="rowx"><Num label="Position" value={+s.d.toFixed(2)} min={-1e5} strict={false} onChange={d => put({ d })} /><button class={'ib' + (s.flip ? ' on' : '')} aria-label="Inverser le côté" onClick={() => put({ flip: !s.flip })}><Icon n="flip" /></button></div></div>; }
function Measure() { const m = app.measure!; return <div class="card meas"><header><b>Mesurer</b><button class="x" aria-label="Fermer la mesure" onClick={() => app.startMeasure()}><Icon n="cancel" s={16} /></button></header>{m.sel.length ? <><p class="note">{m.sel.map(s => app.labelOf(s)).join(' + ')}</p>{m.text.map(t => <div class="mv" key={t}>{t}</div>)}</> : <p class="note">Touchez une arête, une face ou un sommet. Touchez-en deux pour la distance, l’angle ou l’entraxe.</p>}</div>; }
function Hint() { const t = app.pickPlane ? 'Touchez un plan ou une face plane pour y placer l’esquisse' : ''; return t ? <div class="hint">{t}</div> : null; }

export function StatusBar() {
  const k = app.sketch; const n = app.sketchData(); const st = k && n ? (!n.ents.length ? 'Esquisse vide' : !k.status.ok || k.status.bad.length ? 'Contraintes en conflit' : k.status.dof === 0 ? 'Totalement contrainte' : 'Sous-contrainte') : ''; const e = app.res?.feats.filter(f => f.error).length ?? 0; const m = app.display;
  const left = k ? hintOf() : app.cmd ? `Édition : ${app.cmd.f.name}` : app.sel.length ? app.sel.map(s => app.labelOf(s)).slice(0, 3).join(', ') + (app.sel.length > 3 ? '…' : '') : e ? `${e} fonction${e > 1 ? 's' : ''} en erreur : touchez-la dans l’arbre pour voir pourquoi` : app.doc?.rollback != null ? 'Barre de reprise active : les fonctions en dessous sont ignorées' : 'Un doigt : tourner · deux doigts : déplacer et zoomer · double appui : ajuster la vue';
  return <footer class="status"><span class="l">{left}</span>{!k && m?.solids ? <span>{[0, 1, 2].map(i => fmt(m.max[i] - m.min[i], 1)).join(' × ')} mm{m.solids > 1 ? ` · ${m.solids} corps` : ''}</span> : null}{st && <span class={st[0] === 'T' ? 'full' : st[0] === 'C' ? 'bad' : 'under'}>{st}</span>}<span>{k ? 'Édition : ' + (app.sketchOf(app.sketchId)?.name ?? '') : 'Édition : pièce'}</span><span>MMGS</span></footer>;
}
const hintOf = () => app.sketch!.hint;
