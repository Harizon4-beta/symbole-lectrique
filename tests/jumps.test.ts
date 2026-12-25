import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allSyms, bom, check, crossRefs, farEnds, jumpList, linkTargets } from '../src/model/devices';
import { termPositions } from '../src/model/geom';
import { buildNetlist } from '../src/model/netlist';
import { wireNumbers } from '../src/model/numbers';
import { sheetOf } from '../src/model/sheet';
import type { Project } from '../src/model/types';
import { fullBox } from '../src/render/SymbolG';
import { addFolio, duplicateSel, moveFolio, openProject, paste, copySel, placeSymbol, removeSel, renameSym, reportTo, rotateSel, select, setFolio, undo, useApp } from '../src/store/app';
import { LIB_BY_ID } from '../src/symbols/library';
import { getDef } from '../src/symbols/registry';
import { Builder, emptyProject } from '../src/templates/builder';
import { Engine } from '../src/sim/engine';

const now = (): Project => useApp.getState().project!;
const put = (id: string, x = 400, y = 300) => { placeSymbol(LIB_BY_ID[id], { x, y }); return useApp.getState().sel[0]; };
const get = (id: string) => allSyms(now()).find((d) => d.s.id === id)!;
const said = () => useApp.getState().toast?.msg ?? '';
const refs = (id: string) => crossRefs(now()).contacts.get(id);
const warns = () => check(now()).map((i) => i.msg).filter((m) => /envoi/.test(m) && !/raccordé/.test(m));

beforeEach(() => { vi.useFakeTimers(); openProject(emptyProject('Essai')); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('renvois de folio', () => {
  it('l’arrivée reprend le repère du départ qui l’attend, et chacun dit où est l’autre', () => {
    const a = put('rv-out', 1080, 200), b = put('rv-out', 1080, 400);
    expect([get(a).s.tag, get(b).s.tag, said()]).toEqual(['RF1', 'RF2', 'RF2 : touchez « Créer l’arrivée » pour choisir l’autre folio.']);
    expect([refs(a), warns()]).toEqual([undefined, ['Renvoi RF1 : aucune arrivée de ce repère.', 'Renvoi RF2 : aucune arrivée de ce repère.']]);
    addFolio();
    const c = put('rv-in', 100, 200), d = put('rv-in', 100, 400);
    expect([get(c).s.tag, get(d).s.tag, said()]).toEqual(['RF1', 'RF2', 'RF2 : relié au départ du folio 1 (1-10D).']);
    expect([refs(a), refs(b), refs(c), refs(d), warns()]).toEqual([['2-1B'], ['2-1D'], ['1-10B'], ['1-10D'], []]);
    // L'emplacement suit les folios.
    moveFolio(1, -1);
    expect([refs(a), refs(c)]).toEqual([['1-1B'], ['2-10B']]);
    // Une arrivée posée d'abord attend son départ.
    const e = put('rv-in', 300, 300);
    expect([get(e).s.tag, warns()]).toEqual(['RF3', ['Renvoi RF3 : aucun départ de ce repère.']]);
    expect(get(put('rv-out', 600, 300)).s.tag).toBe('RF3');
    expect(warns()).toEqual([]);
  });

  it('un départ peut avoir plusieurs arrivées ; deux départs de même repère sont signalés', () => {
    const b = new Builder('Essai').folio('Un'), p = b.p;
    b.s('rv-out', 1000, 300, 'RF1');
    for (let i = 0; i < 8; i++) b.folio(`Folio ${i + 2}`).s('rv-in', 100, 100, 'RF1');
    const [a, first] = allSyms(p), r = crossRefs(p).contacts;
    expect(r.get(a.s.id)).toEqual(['2-1A', '3-1A', '4-1A', '5-1A', '6-1A', '+ 3']);
    expect(r.get(first.s.id)).toEqual(['1-9C']);
    expect(check(p).map((i) => i.msg).filter((m) => !/raccordé/.test(m))).toEqual([]);
    b.s('rv-out', 600, 300, 'RF1');
    expect(check(p).map((i) => i.msg).filter((m) => !/raccordé/.test(m))).toEqual(['Renvoi RF1 : 2 départs portent ce repère (1-9C, 9-5C).']);
    expect(jumpList(p).map((l) => [l.tag, l.out.length, l.in.length])).toEqual([['RF1', 2, 8]]);
    // Un renvoi sans repère ne relie rien.
    b.s('rv-in', 300, 300, '');
    expect(check(p).map((i) => i.msg)).toContain('Renvoi de folio : arrivée sans repère.');
  });

  it('pose l’autre bout en face, sur le folio choisi ou sur un nouveau, et y va', () => {
    const area = sheetOf('A4').area, a = put('rv-out', 1000, 300);
    for (const turn of [0, 1, 2, 3]) {
      if (turn) { select([a]); rotateSel(); }
      const at = get(a).s, n = now().folios.length;
      reportTo(a, -1);
      const st = useApp.getState(), b = get(st.sel[0]), box = fullBox(b.def, b.s, ['1-10M']);
      expect([st.folio, now().folios.length, b.def.id, b.s.tag, b.s.rot], `quart ${turn}`).toEqual([n, n + 1, 'rv-in', 'RF1', turn * 90]);
      expect(box.x >= area.x && box.y >= area.y && box.x + box.w <= area.x + area.w && box.y + box.h <= area.y + area.h, `quart ${turn}`).toBe(true);
      // Pointe vers le bas : le circuit entre par le haut ; vers la droite : par la gauche.
      const mid = { x: box.x + box.w / 2 < area.x + area.w / 2, y: box.y + box.h / 2 < area.y + area.h / 2 };
      if (turn % 2) expect([mid.x, b.s.y]).toEqual([turn === 3, at.y]); else expect([mid.y, b.s.x]).toEqual([turn === 0, at.x]);
      expect(b.s.x % 10 || b.s.y % 10).toBe(0);
      setFolio(0);
    }
    expect(farEnds(now(), a).map((d) => d.folio)).toEqual([1, 2, 3, 4]);
    // D'un seul geste : une annulation retire le folio et l'arrivée.
    undo();
    expect([now().folios.length, refs(a)!.length]).toEqual([4, 3]);
    // Depuis l'arrivée : le départ se pose du côté où le circuit sort.
    openProject(emptyProject('Essai'));
    const c = put('rv-in', 300, 200);
    addFolio(); setFolio(0); reportTo(c, 1);
    const d = get(useApp.getState().sel[0]);
    expect([d.def.id, d.folio, d.s.tag, d.s.x, d.s.y > 500]).toEqual(['rv-out', 1, 'RF1', get(c).s.x, true]);
    // Même place déjà prise : juste à côté.
    setFolio(0); select([c]); removeSel();
    const e = put('rv-out', 300, 200);
    reportTo(e, 1); setFolio(0); reportTo(e, 1);
    const [f, g] = allSyms(now()).filter((x) => x.def.id === 'rv-in');
    expect(Math.hypot(f.s.x - g.s.x, f.s.y - g.s.y)).toBeGreaterThanOrEqual(40);
  });

  it('relie les deux folios : même numéro de fil, même potentiel, courant simulé', () => {
    const b = new Builder('Essai').folio('Un'), p = b.p;
    p.opts.nums = true;
    const l = b.s('pot-24', 100, 100, '+24V'), s = b.s('sa-2', 100, 160, 'S1'), a = b.s('rv-out', 100, 260, 'RF1');
    b.w('rouge', [l, 0], [s, 0]).w('rouge', [s, 1], [a, 0]).folio('Deux');
    const c = b.s('rv-in', 100, 100, 'RF1'), h = b.s('h-lamp', 100, 180, 'H1'), m = b.s('pot-0', 100, 320, '0V', { rot: 180 });
    b.w('rouge', [c, 0], [h, 0]).w('bleu', [h, 1], [m, 0]);
    expect(check(p)).toEqual([]);
    const net = buildNetlist(p), num = wireNumbers(p, net), of = (i: number, k: number) => num.get(p.folios[i].wires[k].id);
    // Le renvoi ne donne pas son repère au fil.
    expect([of(0, 0), of(0, 1), of(1, 0), of(1, 1)]).toEqual(['+24V', '1', '1', '0V']);
    const e = new Engine(p), lit = () => e.frame.lit.get(h) ?? 0;
    expect(lit()).toBe(0);
    e.press(s); e.release(s);
    expect(lit()).toBeGreaterThan(0.9);
    expect(bom(p).map((x) => x.tags[0]).sort()).toEqual(['H1', 'S1']);
  });

  it('renommer le départ emmène ses arrivées ; une arrivée se rattache à un autre départ', () => {
    const a = put('rv-out', 1000, 200), b = put('rv-out', 1000, 400);
    reportTo(a, -1);
    const c = useApp.getState().sel[0];
    renameSym(a, 'MARCHE');
    expect([get(c).s.tag, said(), refs(c)]).toEqual(['MARCHE', 'MARCHE : arrivée renommée aussi', ['1-9B']]);
    expect(linkTargets(now(), getDef(now(), 'rv-in'))).toEqual(['MARCHE', 'RF2']);
    expect(linkTargets(now(), getDef(now(), 'rv-out'))).toEqual([]);
    renameSym(c, 'RF2');
    expect([get(a).s.tag, get(c).s.tag, refs(b), refs(a)]).toEqual(['MARCHE', 'RF2', [refs(b)![0]], undefined]);
  });

  it('une copie prend un autre repère, sauf l’arrivée seule', () => {
    const a = put('rv-out', 1000, 200), b = put('rv-in', 200, 200);
    select([a, b]); duplicateSel();
    expect(useApp.getState().sel.map((i) => get(i).s.tag)).toEqual(['RF2', 'RF2']);
    select([b]); duplicateSel();
    expect([get(useApp.getState().sel[0]).s.tag, refs(a)!.length]).toEqual(['RF1', 2]);
    // Coupé puis collé sur un autre folio, un départ garde le sien.
    select([a]); const clip = copySel(); removeSel(); addFolio(); paste(clip);
    expect(get(useApp.getState().sel[0]).s.tag).toBe('RF1');
    expect(warns()).toEqual([]);
  });

  it('un renvoi de potentiel montre les folios voisins ; une source, rien', () => {
    const b = new Builder('Essai').folio('F0'), p = b.p, s = b.s('pot-24', 100, 100, '+24V');
    const l = [1, 2, 3].map((i) => b.folio(`F${i}`).s('link', 200, 100, '+24V'));
    const near = b.s('link', 600, 100, '+24V'), r = crossRefs(p).contacts;
    expect(r.get(s)).toBeUndefined();
    expect(l.map((x) => r.get(x))).toEqual([['1-1A', '3-2A'], ['2-2A', '4-2A'], ['3-2A']]);
    expect(r.get(near)).toEqual(['3-2A']);
    expect(check(p).map((i) => i.msg).filter((m) => !/raccordé/.test(m))).toEqual([]);
    // Reporter un potentiel : il entre par la gauche ou par le haut de l'autre folio.
    openProject(emptyProject('Essai'));
    const a = put('link', 700, 500);
    reportTo(a, -1);
    const c = get(useApp.getState().sel[0]);
    expect([c.def.id, c.s.tag, termPositions(c.def, c.s)[0].dir, c.s.x, c.s.y < 150]).toEqual(['link', 'P1', 'S', get(a).s.x, true]);
    expect(refs(a)).toEqual([`2-${refs(a)![0].slice(2)}`]);
  });
});
