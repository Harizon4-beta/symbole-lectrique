import type { Doc } from '../core/types';

export interface Saved { id: string; name: string; modified: number; doc: Doc; blobs: Record<string, Uint8Array>; thumb: string }
let db: Promise<IDBDatabase> | null = null;
const open = () => db ??= new Promise((ok, ko) => { const r = indexedDB.open('atelier-cao', 1); r.onupgradeneeded = () => r.result.createObjectStore('docs', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> { const d = await open(); return new Promise((ok, ko) => { const t = d.transaction('docs', mode), r = f(t.objectStore('docs')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => ko(t.error); }); }
export const putDoc = (s: Saved) => tx('readwrite', o => o.put(s));
export const getDoc = (id: string) => tx<Saved | undefined>('readonly', o => o.get(id));
export const delDoc = (id: string) => tx('readwrite', o => o.delete(id));
export const listDocs = async () => (await tx<Saved[]>('readonly', o => o.getAll())).sort((a, b) => b.modified - a.modified);

export interface Prefs { grid: boolean; relations: boolean; author: string; zUp: boolean; quality: 'draft' | 'normal' | 'fine'; seenHelp: boolean }
const DEF: Prefs = { grid: true, relations: true, author: '', zUp: true, quality: 'normal', seenHelp: false };
export const loadPrefs = (): Prefs => { try { return { ...DEF, ...JSON.parse(localStorage.getItem('atelier-prefs') ?? '{}') }; } catch { return { ...DEF }; } };
export const savePrefs = (p: Prefs) => { try { localStorage.setItem('atelier-prefs', JSON.stringify(p)); } catch { /* stockage indisponible */ } };
