// Fichiers : pont Android (application installée) ou API du navigateur.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Doc } from '../core/types';

interface AndroidHost { begin(name: string, mime: string): boolean; chunk(b64: string): boolean; end(share: boolean): string; incoming(): string }
/** Page publiée sur claude.ai : les téléchargements passent par son API. */
interface Downloads { save(f: { filename: string; data: Blob }): Promise<unknown> }
declare global { interface Window { AndroidHost?: AndroidHost; claude?: { use(n: 'downloads'): Promise<Downloads | null> } } }
export const isNative = () => !!window.AndroidHost;
export const canShare = () => isNative() || !!navigator.canShare?.({ files: [new File(['x'], 'x.txt', { type: 'text/plain' })] });

/** Fichier transmis par une autre application Android (« Ouvrir avec », « Partager »). */
export async function incomingFile(): Promise<{ name: string; data: Uint8Array } | null> { const name = window.AndroidHost?.incoming(); if (!name) return null; const r = await fetch('/_ouvrir'); return r.ok ? { name, data: new Uint8Array(await r.arrayBuffer()) } : null; }

export const safeName = (s: string) => s.trim().replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').slice(0, 80) || 'Piece';
const MIME: Record<string, string> = { step: 'application/step', stl: 'model/stl', '3mf': 'model/3mf', pdf: 'application/pdf', dxf: 'image/vnd.dxf', swb: 'text/plain', txt: 'text/plain', atelier: 'application/zip' };

/** Enregistre dans Téléchargements/Atelier CAO (Android) ou télécharge ; `share` ouvre le partage. Renvoie l'emplacement. */
export async function saveFile(name: string, data: Uint8Array, share = false): Promise<string> {
  const mime = MIME[name.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream'; const A = window.AndroidHost;
  if (A) {
    if (!A.begin(name, mime)) throw new Error('Impossible de créer le fichier.'); const N = 393216; // multiple de 3 : base64 sans bourrage intermédiaire
    for (let i = 0; i < data.length; i += N) { const part = data.subarray(i, i + N); let s = ''; for (let j = 0; j < part.length; j += 8192) s += String.fromCharCode(...part.subarray(j, j + 8192)); if (!A.chunk(btoa(s))) throw new Error('Écriture interrompue (espace insuffisant ?).'); }
    const r = A.end(share); if (r.startsWith('!')) throw new Error(r.slice(1)); return r;
  }
  const blob = new Blob([data as BlobPart], { type: mime });
  if (window.claude?.use) { const d = await window.claude.use('downloads'); if (!d) throw new Error('Les téléchargements ne sont pas disponibles ici.'); const dxf = name.endsWith('.dxf'), file = dxf ? `${name}.zip` : name.replace(/\.atelier$/, '.zip'); /* extensions refusées par la page : mises en archive */ try { await d.save({ filename: file, data: dxf ? new Blob([zipSync({ [name]: data }) as BlobPart], { type: 'application/zip' }) : blob }); return file; } catch (e) { const c = (e as { code?: string }).code; if (c === 'declined') return ''; throw new Error(c === 'host_unavailable' ? 'Enregistrement impossible dans cette application : ouvrez la page dans un navigateur.' : c === 'rate_limited' ? 'Une demande est déjà ouverte : patientez un instant.' : 'Le fichier n’a pas pu être enregistré ici.'); } }
  if (share) { const f = new File([blob], name, { type: mime }); if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], title: name }); return ''; } catch (e) { if ((e as Error).name === 'AbortError') return ''; } } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); return name;
}

export function openFile(): Promise<{ name: string; data: Uint8Array } | null> {
  return new Promise(ok => { const i = document.createElement('input'); i.type = 'file'; if (!isNative()) i.accept = '.atelier,.zip,.step,.stp,.STEP,.STP'; i.style.display = 'none'; document.body.append(i); i.onchange = async () => { const f = i.files?.[0]; i.remove(); ok(f ? { name: f.name, data: new Uint8Array(await f.arrayBuffer()) } : null); }; i.oncancel = () => { i.remove(); ok(null); }; i.click(); });
}

export const packProject = (doc: Doc, blobs: Map<string, Uint8Array>) => zipSync({ 'piece.json': strToU8(JSON.stringify(doc)), ...Object.fromEntries([...blobs].map(([k, v]) => [`fichiers/${k}.step`, v])) }, { level: 6 });
export function unpackProject(data: Uint8Array): { doc: Doc; blobs: Map<string, Uint8Array> } {
  let z: Record<string, Uint8Array>; try { z = unzipSync(data); } catch { throw new Error('Ce fichier n’est pas un projet Atelier CAO.'); } if (!z['piece.json']) throw new Error('Ce fichier n’est pas un projet Atelier CAO.');
  const doc = JSON.parse(strFromU8(z['piece.json'])) as Doc; if (doc.format !== 'atelier-cao' || !Array.isArray(doc.features)) throw new Error('Ce projet est illisible.'); if (doc.version > 1) throw new Error('Ce projet vient d’une version plus récente de l’application.');
  return { doc, blobs: new Map(Object.entries(z).filter(([k]) => k.startsWith('fichiers/')).map(([k, v]) => [k.slice(9, -5), v])) };
}
