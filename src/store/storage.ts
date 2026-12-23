import type { Project, SymbolDef } from '../model/types';

/**
 * Sauvegarde locale (IndexedDB), avec repli en mémoire si le navigateur la refuse.
 * Quand l'application tourne dans un artefact claude.ai, une copie privée est
 * aussi conservée dans la base de l'artefact pour retrouver ses projets partout.
 */
type StoreName = 'projects' | 'symbols' | 'kv';
const mem: Record<StoreName, Map<string, unknown>> = { projects: new Map(), symbols: new Map(), kv: new Map() };
let dbp: Promise<IDBDatabase | null> | null = null;
export let durable = true;

function open(): Promise<IDBDatabase | null> {
  dbp ??= new Promise((res) => {
    try {
      const r = indexedDB.open('schemelec', 1);
      r.onupgradeneeded = () => { for (const n of ['projects', 'symbols', 'kv']) r.result.createObjectStore(n); };
      r.onsuccess = () => res(r.result);
      r.onerror = r.onblocked = () => { durable = false; res(null); };
    } catch { durable = false; res(null); }
  });
  return dbp;
}
async function run<T>(name: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  const db = await open();
  if (!db) return undefined;
  return new Promise((res, rej) => {
    const tx = db.transaction(name, mode), q = fn(tx.objectStore(name));
    tx.oncomplete = () => res(q.result);
    tx.onerror = tx.onabort = () => rej(tx.error);
  });
}
const all = async <T>(n: StoreName): Promise<T[]> => (await run<T[]>(n, 'readonly', (s) => s.getAll() as IDBRequest<T[]>)) ?? ([...mem[n].values()] as T[]);
const put = async (n: StoreName, k: string, v: unknown) => { mem[n].set(k, v); await run(n, 'readwrite', (s) => s.put(v, k)); };
const del = async (n: StoreName, k: string) => { mem[n].delete(k); await run(n, 'readwrite', (s) => s.delete(k)); };

/* ── Copie en ligne (artefact claude.ai uniquement) ── */
interface Snap { id: string; data(): Record<string, unknown> | undefined }
interface Coll { get(): Promise<{ docs: Snap[]; metadata?: { fromCache?: boolean } }> }
interface DocRef { set(v: unknown): Promise<void> }
interface Cloud { coll(n: 'projects' | 'symbols'): Coll; doc(n: 'projects' | 'symbols', id: string): DocRef }
let cloud: Cloud | null = null;
const queue = new Map<string, Promise<unknown>>();
const chain = (k: string, fn: () => Promise<unknown>) => {
  const p = (queue.get(k) ?? Promise.resolve()).then(fn, fn).catch(() => undefined);
  queue.set(k, p);
  return p;
};
const up = (n: 'projects' | 'symbols', id: string, v: { updated?: number }) => cloud && chain(n + id, () => cloud!.doc(n, id).set({ json: JSON.stringify(v), updated: v.updated ?? 0 }));

/** La suppression laisse une trace, sinon un autre appareil renverrait sa copie. */
const bury = (n: 'projects' | 'symbols', id: string) => cloud && chain(n + id, () => cloud!.doc(n, id).set({ deleted: true, updated: Date.now() }));

/** Fusionne la copie en ligne et la copie locale : la version la plus récente gagne. */
export async function connectCloud(onChange: () => void) {
  const c = (globalThis as { claude?: { use(n: string): Promise<unknown> } }).claude;
  if (!c?.use) return;
  try {
    const [db, user] = (await Promise.all([c.use('db'), c.use('user')])) as [{ collection(p: string): Coll; doc(p: string): DocRef } | null, { id(): Promise<string | null> } | null];
    const id = await user?.id();
    if (!db || !id) return;
    const base = `data/users/${id}/lists/`;
    cloud = { coll: (n) => db.collection(base + n), doc: (n, d) => db.doc(`${base}${n}/${d}`) };
    const gone = new Set(((await getKv<string[]>('deleted')) ?? []));
    let changed = false;
    for (const n of ['projects', 'symbols'] as const) {
      const [snap, local] = [await cloud.coll(n).get(), await all<{ id: string; updated?: number }>(n)];
      const mine = new Map(local.map((x) => [x.id, x]));
      for (const d of snap.docs) {
        const raw = d.data(), l = mine.get(d.id);
        mine.delete(d.id);
        // Supprimé depuis un autre appareil.
        if (raw?.deleted) { if (l) { await del(n, d.id); changed = true; } continue; }
        if (gone.has(d.id)) { bury(n, d.id); continue; }
        let v: { id: string; updated?: number };
        try { v = JSON.parse(String(raw?.json)); } catch { continue; }
        if (!l || (v.updated ?? 0) > (l.updated ?? 0)) { await put(n, d.id, v); changed = true; } else if ((l.updated ?? 0) > (v.updated ?? 0)) up(n, l.id, l);
      }
      // Une réponse tirée du cache ne prouve pas qu'un projet manque en ligne : on n'écrase rien.
      if (!snap.metadata?.fromCache) for (const l of mine.values()) up(n, l.id, l);
    }
    if (changed) onChange();
  } catch { /* hors ligne ou refusé : la copie locale suffit */ }
}

export const loadProjects = async () => (await all<Project>('projects')).filter((p) => p?.v === 1).sort((a, b) => b.updated - a.updated);
export const saveProject = async (p: Project) => { await put('projects', p.id, p); up('projects', p.id, p); };
export const loadSymbols = async () => (await all<SymbolDef>('symbols')).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
export const saveSymbol = async (d: SymbolDef) => { await put('symbols', d.id, d); up('symbols', d.id, d); };
async function forget(n: 'projects' | 'symbols', id: string) {
  await del(n, id);
  await setKv('deleted', [...((await getKv<string[]>('deleted')) ?? []).slice(-200), id]);
  bury(n, id);
}
export const deleteProject = (id: string) => forget('projects', id);
export const deleteSymbol = (id: string) => forget('symbols', id);
export const getKv = async <T>(k: string): Promise<T | undefined> => ((await run('kv', 'readonly', (s) => s.get(k))) ?? mem.kv.get(k)) as T | undefined;
export const setKv = (k: string, v: unknown) => put('kv', k, v);
