import { Download, Share, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { android } from '../android';

interface PromptEvent extends Event { prompt(): Promise<void> }
let deferred: PromptEvent | null = null;
const subs = new Set<() => void>();
if (typeof window !== 'undefined') window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as PromptEvent; subs.forEach((f) => f()); });

const KEY = 'schemelec-install';
const hidden = () => { try { return !!localStorage.getItem(KEY); } catch { return true; } };

/** Propose d'installer l'application sur l'écran d'accueil de la tablette. */
export function Install() {
  const [, tick] = useState(0);
  const [off, setOff] = useState(hidden);
  useEffect(() => { const f = () => tick((n) => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  const inHost = !!android || !!(globalThis as { claude?: unknown }).claude;
  const installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;
  const ios = /iPad|iPhone/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (off || inHost || installed || (!deferred && !ios)) return null;
  const close = () => { try { localStorage.setItem(KEY, '1'); } catch { /* facultatif */ } setOff(true); };
  return (
    <div className="install">
      {ios ? <Share size={22} /> : <Download size={22} />}
      <p><b>Installer l'application sur cette tablette</b>{ios ? 'Dans Safari, touchez Partager puis « Sur l’écran d’accueil ». Elle fonctionnera sans connexion.' : 'Elle s’ouvrira en plein écran et fonctionnera sans connexion.'}</p>
      {!ios && <button className="primary" onClick={() => { void deferred?.prompt(); deferred = null; close(); }}>Installer</button>}
      <button className="ico" onClick={close} aria-label="Masquer"><X size={18} /></button>
    </div>
  );
}
