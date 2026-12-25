import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Frame } from '../src/model/types';
import { BOXES, boxKey, boxTag, boxTags, frameOf, frameTitle, freeTag, KINDS, readFrames, readPlan } from '../src/plan/boxes';
import { addFrame, boxAround, importProject, openProject, patchFrame, select, setBox, undo, useApp } from '../src/store/app';
import { Builder, emptyProject } from '../src/templates/builder';

const get = useApp.getState, frames = () => get().project!.folios[0].frames;
const frame = (id: string, x: number, y: number, w: number, h: number, label: string, box?: Frame['box']): Frame => ({ id, x, y, w, h, label, ...(box ? { box } : {}) });
beforeEach(() => { vi.useFakeTimers(); });

describe('coffrets auxiliaires', () => {
  it('un repère commence par « + » et désigne le même coffret d’un folio à l’autre', () => {
    expect(boxTag('+PU1 Pupitre opérateur')).toBe('+PU1');
    expect(boxTag(' +pu1 ')).toBe('+PU1');
    expect(boxTag('Pupitre ligne 2')).toBe('PUPITRE LIGNE 2');
    expect(boxKey(frame('a', 0, 0, 10, 10, '', 'coffret'))).toBe('a');
    expect(frameTitle(frame('a', 0, 0, 10, 10, '+PU1', 'pupitre'))).toEqual(['+PU1', 'Pupitre de commande']);
    expect(frameTitle(frame('a', 0, 0, 10, 10, '+PU1 Opérateur', 'pupitre'))).toEqual(['+PU1 Opérateur', '']);
    expect(frameTitle(frame('a', 0, 0, 10, 10, 'Machine'))).toEqual(['Machine', '']);
    const p = emptyProject('Essai'); p.folios[0].frames = [frame('a', 0, 0, 10, 10, '+PU1', 'pupitre'), frame('b', 20, 0, 10, 10, '+pu1 suite', 'pupitre'), frame('c', 40, 0, 10, 10, '+C1', 'coffret'), frame('d', 60, 0, 10, 10, '+X1')];
    expect(boxTags(p).map((b) => `${b.tag} ${b.kind}`)).toEqual(['+PU1 pupitre', '+C1 coffret']);
    expect([freeTag(p, 'pupitre'), freeTag(p, 'coffret'), freeTag(p, 'boutons')]).toEqual(['+PU2', '+C2', '+BB1']);
    expect(new Set(KINDS.map((k) => BOXES[k].tag)).size).toBe(KINDS.length);
  });
  it('un appareil appartient au plus petit coffret qui l’entoure', () => {
    const b = new Builder('Essai').folio('Commande'), s = b.s('bp-no', 300, 300, 'S1'), k = b.s('km-coil', 600, 300, 'KM1'), f = b.p.folios[0];
    f.frames = [frame('g', 200, 200, 600, 300, '+C1', 'coffret'), frame('p', 240, 240, 140, 140, '+PU1', 'pupitre'), frame('r', 560, 260, 100, 100, 'Repérage')];
    expect(frameOf(b.p, f, s)?.id).toBe('p'); expect(frameOf(b.p, f, k)?.id).toBe('g'); expect(frameOf(b.p, f, 'absent')).toBeUndefined();
  });
  it('se trace, change de genre et garde un nom choisi', () => {
    openProject(emptyProject('Essai')); useApp.setState({ tool: 'frame', frameKind: 'pupitre' });
    addFrame({ x: 100, y: 100, w: 300, h: 200 });
    expect(frames()).toMatchObject([{ label: '+PU1', box: 'pupitre', w: 300 }]); expect(get()).toMatchObject({ tool: 'select', frameKind: null, rename: null });
    setBox(frames()[0], 'boutons'); expect(frames()[0]).toMatchObject({ label: '+BB1', box: 'boutons' });
    patchFrame(frames()[0].id, { label: '+BB1 Poste avant' }); setBox(frames()[0], 'coffret'); expect(frames()[0]).toMatchObject({ label: '+BB1 Poste avant', box: 'coffret' });
    patchFrame(frames()[0].id, { label: '+C4' }); setBox(frames()[0]); expect(frames()[0].box).toBeUndefined(); expect(frames()[0].label).toBe('Coffret');
    // Un simple cadre se nomme aussitôt.
    addFrame({ x: 500, y: 100, w: 100, h: 100 }); expect(frames()[1]).toMatchObject({ label: 'Coffret' }); expect(get().rename).toBe(frames()[1].id);
  });
  it('entoure les symboles choisis, en une seule action annulable', () => {
    const b = new Builder('Essai').folio('Commande'), s1 = b.s('bp-no', 300, 300, 'S1'), s2 = b.s('bp-nc', 420, 300, 'S2'), k = b.s('km-coil', 700, 300, 'KM1');
    openProject(b.p); select([s1, s2]); boxAround([s1, s2], 'boutons');
    const p = get().project!, f = p.folios[0]; expect(f.frames).toMatchObject([{ label: '+BB1', box: 'boutons' }]);
    expect([s1, s2, k].map((id) => frameOf(p, f, id)?.label)).toEqual(['+BB1', '+BB1', undefined]);
    expect(get().sel).toEqual([f.frames[0].id]); undo(); expect(get().project!.folios[0].frames).toEqual([]);
  });
  it('relit les cadres et les réglages d’un fichier sans se laisser tromper', async () => {
    expect(readFrames([frame('a', 0, 0, 10, 10, '+C1', 'coffret'), { x: 1, y: 2, w: 3, h: 4 }, { x: 0, y: 0, w: 0, h: 4 }, { x: 'a' }, null, frame('b', 0, 0, 5, 5, 'x', 'cave' as Frame['box'])]))
      .toEqual([frame('a', 0, 0, 10, 10, '+C1', 'coffret'), frame('cadre1', 1, 2, 3, 4, ''), frame('b', 0, 0, 5, 5, 'x')]);
    expect([readFrames(undefined), readFrames('x')]).toEqual([[], []]);
    expect(readPlan({ brand: 'legrand', size: { '+AR1': 'legrand:wall:400x500x200', b: 3 } })).toEqual({ brand: 'legrand', size: { '+AR1': 'legrand:wall:400x500x200' } });
    expect([readPlan({ brand: 'autre', size: [] }), readPlan(undefined), readPlan(4)]).toEqual([{}, undefined, undefined]);
    const p = emptyProject('Reçu'); p.folios[0].frames = [frame('a', 0, 0, 10, 10, '+C1', 'coffret')]; p.plan = { brand: 'legrand' };
    vi.useRealTimers(); const q = await importProject(JSON.stringify(p)); expect(q.folios[0].frames).toEqual(p.folios[0].frames); expect(q.plan).toEqual({ brand: 'legrand' });
  });
});
