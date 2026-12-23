import { createRoot } from 'react-dom/client';
import '@fontsource/figtree/latin-400.css';
import '@fontsource/figtree/latin-600.css';
import '@fontsource/figtree/latin-800.css';
import './styles.css';
import { App } from './App';
import { boot, flush } from './store/app';
import { android, startAndroid } from './android';

createRoot(document.getElementById('root')!).render(<App />);
void boot();
if (android) startAndroid();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void flush(); });
window.addEventListener('pagehide', () => void flush());
if (import.meta.env.MODE === 'production' && 'serviceWorker' in navigator && !android && !(globalThis as { claude?: unknown }).claude) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => undefined); });
}
