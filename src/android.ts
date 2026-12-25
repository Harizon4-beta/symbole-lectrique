/** Application Android : ce que la tablette sait faire de plus que le navigateur. Voir android/…/Bridge.java. */
import { closeProject, toast, useApp } from './store/app';
import { closePlan, setPlan } from './store/plan';
import { closeView } from './store/prog';

type Action = 'save' | 'open' | 'share' | 'print';
interface Native { veil(on: boolean): void; begin(name: string): string; append(id: string, base64: string): boolean; run(id: string, action: Action, type: string, format: string): void }
interface Answer { id: string; ok: boolean; name?: string; place?: string; error?: string }

export const android = (globalThis as { SchemelecAndroid?: Native }).SchemelecAndroid;

const waiting = new Map<string, (a: Answer) => void>();
/** Multiple de 3 : chaque morceau se code en base64 sans remplissage. */
const CHUNK = 3 * 2 ** 17;
const base64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };

/** Confie un export à Android et renvoie de quoi agir dessus. */
export async function handOver(name: string, blob: Blob, format = 'A4') {
  const id = android!.begin(name), type = blob.type.split(';')[0] || 'application/octet-stream';
  if (!id) throw new Error('cache');
  for (let i = 0; i < blob.size; i += CHUNK) if (!android!.append(id, base64(new Uint8Array(await blob.slice(i, i + CHUNK).arrayBuffer())))) throw new Error('cache');
  // Un croquis ou une source SCL s'ouvre comme un texte ; à l'enregistrement, ce type ferait ajouter « .txt » au nom.
  const seen = /\.(ino|scl)$/.test(name) ? 'text/plain' : type;
  return async (action: Action): Promise<Answer> => {
    const a = await new Promise<Answer>((done) => { waiting.set(id, done); android!.run(id, action, action === 'save' ? type : seen, format); });
    if (a.error) toast(a.error);
    return a;
  };
}

/** Enregistre un export, puis propose de l'ouvrir ou de l'envoyer. */
export async function saveOnTablet(name: string, blob: Blob): Promise<boolean> {
  const act = await handOver(name, blob), a = await act('save');
  if (a.ok) toast(`${a.name ?? name} enregistré${a.place ? ` dans ${a.place}` : ''}`, false, [...(name.endsWith('.json') ? [] : [{ label: 'Ouvrir', run: () => void act('open') }]), { label: 'Partager', run: () => void act('share') }]);
  return a.ok;
}

let last = 0;
/** Une action qui ferait perdre du travail demande un second Retour, car le geste part facilement tout seul au bord de l'écran. */
const twice = (msg: string) => { const now = Date.now(), ok = now - last < 3500; last = ok ? 0 : now; if (!ok) toast(msg); return ok; };

/** Touche ou geste Retour : ferme ce qui est ouvert, du plus proche au plus lointain. Faux : il ne reste que l'accueil. */
export function goBack(): boolean {
  const s = useApp.getState(), set = useApp.setState;
  if (!s.project) {
    if (!document.querySelector('.home .menu')) return false;
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  } else if (s.dialog && typeof s.dialog === 'object') { if (twice('Retour encore une fois pour fermer sans enregistrer')) set({ dialog: null }); }
  else if (s.dialog) set({ dialog: null });
  else if (s.rename) set({ rename: null });
  else if (s.inspector) set({ inspector: false });
  else if (s.sim) set({ sim: false, fit: s.fit + 1 });
  else if (s.tune) set({ tune: null });
  else if (s.cur) set({ cur: null });
  else if (s.plan?.pick) setPlan({ pick: undefined });
  else if (s.plan) closePlan();
  else if (s.view) closeView();
  else if (s.tool !== 'select') set({ tool: 'select' });
  else if (s.sel.length) set({ sel: [] });
  else if (s.panel && matchMedia('(max-width: 640px)').matches) set({ panel: null });
  else if (twice('Retour encore une fois pour revenir à l’accueil')) void closeProject();
  return true;
}

export function startAndroid() {
  let veiled = false;
  useApp.subscribe((s) => { const v = !!s.project && typeof s.dialog === 'string'; if (v !== veiled) android!.veil((veiled = v)); });
  addEventListener('schemelec-fichier', (e) => { const a = (e as CustomEvent<Answer>).detail; waiting.get(a.id)?.(a); waiting.delete(a.id); });
  addEventListener('schemelec-retour', (e) => { if (goBack()) e.preventDefault(); });
}
