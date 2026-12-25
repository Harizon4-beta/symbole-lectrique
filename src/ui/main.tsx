import { render } from 'preact';
import { VIEWS, viewQuat } from '../view/viewer';
import { incomingFile } from '../platform/files';
import { app, useApp } from './app';
import { DrawingScreen } from './drawing';
import { Overlays } from './dialogs';
import { Home } from './home';
import { Icon } from './icons';
import { CmdPanel, SketchPanel } from './props';
import { Ribbon, TitleBar } from './ribbon';
import { restoreTaps } from './taps';
import { Tree } from './tree';
import { StatusBar, Viewport } from './viewport';
import './style.css';

function App() {
  useApp(); const part = app.doc && app.screen !== 'home'; const cmd = part && app.cmd;
  return <div class={'app' + (part ? '' : ' nodoc')}>{part && <><TitleBar /><Ribbon /></>}<main>{part && app.panel && <aside class="panel">{cmd ? <CmdPanel /> : app.sketch ? <SketchPanel /> : <Tree />}</aside>}{part && <button class="ptog" aria-label={app.panel ? 'Masquer le panneau' : 'Afficher le panneau'} onClick={() => app.set({ panel: !app.panel })}><Icon n="chev" s={14} c={app.panel ? 'flip' : ''} /></button>}<Viewport /></main>{part && <StatusBar />}{app.screen === 'drawing' && app.doc && <DrawingScreen />}{app.screen === 'home' && <Home />}<Overlays /></div>;
}
window.addEventListener('keydown', e => {
  const t = e.target as HTMLElement; if (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || app.ask) return; const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey; let ok = true;
  if (c && k === 'z' && !e.shiftKey) app.undo(); else if (c && (k === 'y' || (k === 'z' && e.shiftKey))) app.redo(); else if (c && k === 's') { if (app.doc) app.set({ dialog: { k: 'export' } }); } else if (k === 'escape') { if (app.doc && !(app.screen === 'part' && !app.cmd && !app.sketch && !app.dialog && !app.menu && !app.ctxBar && !app.sel.length && !app.pickPlane && !app.measure)) { if (app.sketch) app.sketch.escape(); else app.back(); } }
  else if (app.screen !== 'part' || app.dialog) ok = false; else if (k === 'enter' && app.cmd) app.okCmd(); else if (k === 'delete' || k === 'backspace') { if (app.sketch) app.sketch.sel.length && app.sketch.removeSel(); else if (!app.cmd && app.sel[0]?.k === 'feature') app.remove(app.sel[0].id, true); }
  else if (c && /^[1-8]$/.test(k)) { const f = app.sketch?.frame; if (k === '8') { if (f) app.viewer.goTo(viewQuat(f.z, f.y), null); } else app.viewer.goTo(VIEWS[['front', 'back', 'left', 'right', 'top', 'bottom', 'iso'][+k - 1]].q); } else if (!c && k === 'f') app.viewer.goTo(null);
  else if (!c && app.sketch && 'lrcadt'.includes(k)) app.skTool(({ l: 'line', r: 'rect', c: 'circle', a: 'arct', d: 'dim', t: 'trim' } as const)[k as 'l']); else ok = false; if (ok) e.preventDefault();
}); document.addEventListener('visibilitychange', () => { if (document.hidden) app.save(); });
(window as any).__back = () => app.back(); if (import.meta.env.DEV || location.search.includes('test')) (window as any).app = app;
const incoming = async () => { const f = await incomingFile().catch(() => null); if (f) app.importFile(f.name, f.data); }; (window as any).__incoming = incoming;
restoreTaps(); render(<App />, document.getElementById('root')!); app.boot(); incoming();
