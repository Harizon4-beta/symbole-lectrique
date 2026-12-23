import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyProject } from '../src/templates/builder';

/** Base en ligne simulée, partagée entre deux « appareils ». */
const docs = new Map<string, Record<string, unknown>>();
let fromCache = false;
const db = {
  collection: (p: string) => ({ get: async () => ({ metadata: { fromCache }, docs: fromCache ? [] : [...docs].filter(([k]) => k.startsWith(`${p}/`)).map(([k, v]) => ({ id: k.slice(p.length + 1), data: () => v })) }) }),
  doc: (p: string) => ({ set: async (v: Record<string, unknown>) => { docs.set(p, v); } }),
};
const device = async () => { vi.resetModules(); return import('../src/store/storage'); };
const settle = () => new Promise((r) => setTimeout(r, 5));
const key = 'data/users/moi/lists/projects/';
const proj = (id: string, name: string, updated: number) => ({ ...emptyProject(name), id, name, updated });

beforeEach(() => {
  docs.clear(); fromCache = false;
  vi.stubGlobal('claude', { use: async (n: string) => (n === 'db' ? db : n === 'user' ? { id: async () => 'moi' } : null) });
});

describe('copie en ligne', () => {
  it('un projet passe d’un appareil à l’autre et la version récente gagne', async () => {
    const a = await device(); await a.connectCloud(() => {}); await a.saveProject(proj('p', 'Un', 1)); await settle();
    const b = await device(), seen = vi.fn(); await b.connectCloud(seen);
    expect(seen).toHaveBeenCalledOnce();
    expect((await b.loadProjects()).map((p) => p.name)).toEqual(['Un']);
    await b.saveProject(proj('p', 'Deux', 2)); await settle();
    await a.connectCloud(() => {});
    expect((await a.loadProjects()).map((p) => p.name)).toEqual(['Deux']);
  });
  it('un projet supprimé ne revient pas depuis un autre appareil', async () => {
    const a = await device(); await a.connectCloud(() => {}); await a.saveProject(proj('p', 'Un', 1)); await settle();
    const b = await device(); await b.connectCloud(() => {}); await b.deleteProject('p'); await settle();
    await a.connectCloud(() => {}); await settle();
    expect(await a.loadProjects()).toEqual([]);
    expect(docs.get(`${key}p`)).toMatchObject({ deleted: true });
  });
  it('une réponse du cache n’écrase pas la copie en ligne', async () => {
    const a = await device(); await a.saveProject(proj('p', 'Ancien', 1));
    docs.set(`${key}p`, { json: JSON.stringify(proj('p', 'Récent', 5)), updated: 5 });
    fromCache = true; await a.connectCloud(() => {}); await settle();
    expect(docs.get(`${key}p`)!.updated).toBe(5);
  });
  it('un document illisible n’empêche pas de charger les autres', async () => {
    docs.set(`${key}x`, { json: '{', updated: 1 }); docs.set(`${key}p`, { json: JSON.stringify(proj('p', 'Bon', 1)), updated: 1 });
    const a = await device(); await a.connectCloud(() => {});
    expect((await a.loadProjects()).map((p) => p.name)).toEqual(['Bon']);
  });
});
