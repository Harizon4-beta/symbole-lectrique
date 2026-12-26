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
  const t = e.target as HTMLElement; if ((/TEXTAREA|SELECT/.test(t.tagName) || (t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'range')) || app.ask) return; const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey; let ok = true;
  if (c && k === 'z' && !e.shiftKey) app.undo(); else if (c && (k === 'y' || (k === 'z' && e.shiftKey))) app.redo(); else if (c && k === 's') { if (app.doc) app.set({ dialog: { k: 'export' } }); } else if (k === 'escape') { if (app.orient) app.set({ orient: false }); else if (app.doc && !(app.screen === 'part' && !app.cmd && !app.sketch && !app.dialog && !app.menu && !app.ctxBar && !app.sel.length && !app.pickPlane && !app.measure)) { if (app.sketch) app.sketch.escape(); else app.back(); } }
  else if (app.screen !== 'part' || app.dialog) ok = false; else if (k === 'enter') { if (app.cmd) app.okCmd(); else if (app.sketch) app.sketch.enter(); else app.again(); } else if (k === 'delete' || k === 'backspace' || k === 'del') app.erase();
  else if (/^arrow/.test(k)) { const [x, y] = ({ arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] } as Record<string, [number, number]>)[k]; const v = app.viewer; if (app.sketch || c) v.pan(x * 40, y * 40); else { v.startRotate(-1, -1); v.rotate(x * 26, y * 26); } } else if (k === ' ') app.menu = null, app.set({ orient: !app.orient });
  else if (c && /^[1-8]$/.test(k)) { const f = app.sketch?.frame; if (k === '8') { if (f) app.viewer.goTo(viewQuat(f.z, f.y), null); } else app.viewer.goTo(VIEWS[['front', 'back', 'left', 'right', 'top', 'bottom', 'iso'][+k - 1]].q); } else if (!c && k === 'f') app.viewer.goTo(null);
  else if (!c && k === 'z') app.viewer.zoomAt(e.shiftKey ? 1.25 : 0.8, app.viewer.w / 2, app.viewer.h / 2); else if (!c && app.sketch && 'lrcadto'.includes(k)) app.skTool(({ l: 'line', r: 'rect', c: 'circle', a: 'arct', d: 'dim', t: 'trim', o: 'offset' } as const)[k as 'l']); else ok = false; if (ok) e.preventDefault();
}); document.addEventListener('visibilitychange', () => { if (document.hidden) app.save(); });
(window as any).__back = () => app.back(); if (import.meta.env.DEV || location.search.includes('test')) (window as any).app = app;
const incoming = async () => { const f = await incomingFile().catch(() => null); if (f) app.importFile(f.name, f.data); }; (window as any).__incoming = incoming;
restoreTaps(); render(<App />, document.getElementById('root')!); app.boot(); incoming();
