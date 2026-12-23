import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allSyms, bom, check, crossRefs, valueOf } from '../src/model/devices';
import type { Project } from '../src/model/types';
import { addFolio, copySel, duplicateSel, openProject, paste, placeBlock, placeSymbol, removeSel, renameSym, select, setFolio, setValue, undo, useApp } from '../src/store/app';
import { LIB_BY_ID } from '../src/symbols/library';
import { wireNumbers } from '../src/model/numbers';
import { folioNets, pipesOf } from '../src/model/netlist';
import { buildWires, type Anchor } from '../src/editor/anchors';
import { termPositions } from '../src/model/geom';
import { getDef } from '../src/symbols/registry';
import { Builder, emptyProject } from '../src/templates/builder';

const now = (): Project => useApp.getState().project!;
const all = () => allSyms(now());
let x = 0;
/** Pose un symbole comme le fait un doigt, et renvoie son identifiant. */
const put = (id: string) => { placeSymbol(LIB_BY_ID[id], { x: 200 + (x % 5) * 310, y: 130 + Math.floor(x / 5) * 170 }); x++; return useApp.getState().sel[0]; };
const get = (id: string) => all().find((d) => d.s.id === id)!.s;
const marks = (id: string) => get(id).params?.marks;
const said = () => useApp.getState().toast?.msg ?? '';
const issues = (p = now()) => check(p).map((i) => i.msg).filter((m) => !/reliée? à rien|non raccordé/.test(m));

beforeEach(() => { vi.useFakeTimers(); x = 0; openProject({ ...emptyProject('Essai'), format: 'A3' }); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('repères communs aux deux schémas', () => {
  it('le distributeur reprend les bobines déjà dessinées, puis les suivantes', () => {
    const y1 = put('y-dist');
    expect(get(y1).tag).toBe('YV1');
    const v = put('pn-52-2ev');
    expect([get(v).tag, marks(v), said()]).toEqual(['V1', ['YV1', 'YV2'], 'YV1 : repère repris du schéma électrique.']);
    // La bobine qui manque prend le repère qui l'attend ; une de plus, le suivant.
    const y2 = put('y-ev');
    expect([get(y2).tag, said()]).toEqual(['YV2', 'YV2 : relié à V1, au folio 1.']);
    expect(get(put('ac-valve')).tag).toBe('YV3');
    expect(marks(put('hy-43e-ev'))).toEqual(['YV3', 'YV4']);
  });

  it('capteurs de vérin, fins de course, pressostats et moteurs aussi', () => {
    const a = put('fl-cyl2s');
    expect(marks(a)).toEqual(['B1', 'B2']);
    // Un détecteur quelconque n'est pas celui du vérin ; un détecteur magnétique, si.
    expect([put('b-ind-no'), put('b-mag-no'), put('b-mag-no'), put('b-mag-no')].map((id) => get(id).tag)).toEqual(['B3', 'B1', 'B2', 'B4']);
    const c = put('fl-cyl2c');
    expect(marks(c)).toEqual(['S1', 'S2']);
    expect([put('bp-no'), put('pn-32-gal'), put('b-fc-no'), put('b-fc-no')].map((id) => get(id).tag)).toEqual(['S3', 'S1', 'S2', 'S4']);
    expect([put('fl-ps'), put('b-p-no'), put('b-p-nc')].map((id) => get(id).tag)).toEqual(['B5', 'B5', 'B6']);
    expect(get(put('pn-vs')).tag).toBe('B6');
    const p = put('hy-unit');
    expect([marks(p), get(p).tag]).toEqual([['M1'], 'P1']);
    expect([put('m-3'), put('m-1')].map((id) => get(id).tag)).toEqual(['M1', 'M2']);
    expect(marks(put('pn-comp'))).toEqual(['M2']);
    expect(issues()).toEqual([]);
  });

  it('une pompe ne prend pas n’importe quel moteur', () => {
    const label = (id: string, l: string) => useApp.setState({ project: { ...now(), folios: now().folios.map((f) => ({ ...f, syms: f.syms.map((s) => (s.id === id ? { ...s, label: l } : s)) })) } });
    put('m-3'); put('m-3');
    // Deux moteurs, aucun n'est désigné : la pompe garde un repère à elle.
    expect([marks(put('hy-pumpm')), said()]).toEqual([['M3'], '']);
    label(put('m-3'), 'Groupe'); label(put('m-3'), 'Pompe hydraulique');
    expect(all().filter((d) => d.def.id === 'm-3').map((d) => d.s.tag)).toEqual(['M1', 'M2', 'M3', 'M4']);
    expect([marks(put('hy-unit')), said()]).toEqual([['M4'], 'M4 : repère repris du schéma électrique.']);
  });

  it('un pressostat et son contact se nomment l’un l’autre à la pose', () => {
    put('fl-ps'); put('b-p-no');
    expect(said()).toBe('B1 : relié à « Pressostat », au folio 1.');
    put('b-n-nc'); expect(get(put('fl-ls')).tag).toBe('B2');
    expect(said()).toBe('B2 : repère repris du schéma électrique.');
  });

  it("le moteur d'un ensemble est celui qu'attend la pompe", () => {
    put('hy-pumpm');
    placeBlock('p-star');
    expect(all().filter((d) => d.def.sim?.role?.startsWith('motor')).map((d) => d.s.tag)).toEqual(['M1']);
    placeBlock('p-direct');
    expect(all().filter((d) => d.def.sim?.role?.startsWith('motor')).map((d) => d.s.tag)).toEqual(['M1', 'M2']);
  });

  it('changer un repère le change des deux côtés', () => {
    const y = put('y-dist'), v = put('pn-52-2ev');
    renameSym(y, 'YV12');
    expect([marks(v), said()]).toEqual([['YV12', 'YV2'], 'YV12 : renommé aussi sur V1']);
    renameSym(v, '1Y1', 0);
    expect([get(y).tag, marks(v), said()]).toEqual(['1Y1', ['1Y1', 'YV2'], '1Y1 : renommé aussi au schéma électrique']);
    undo();
    expect([get(y).tag, marks(v)]).toEqual(['YV12', ['YV12', 'YV2']]);
    // Vers un repère qui existe déjà de l'autre côté : on s'y rattache, l'autre bobine garde le sien.
    const z = put('y-ev'), w = put('y-ev');
    expect([get(z).tag, get(w).tag]).toEqual(['YV2', 'YV1']);
    renameSym(v, 'YV1', 0);
    expect([get(y).tag, marks(v)]).toEqual(['YV12', ['YV1', 'YV2']]);
    renameSym(y, 'YV2');
    expect([marks(v), said()]).toEqual([['YV1', 'YV2'], 'Attention : YV2 existe déjà dans le projet']);
    // Pressostat et contact : un seul appareil.
    const a = put('fl-ps'), b = put('b-p-no');
    renameSym(a, 'B9');
    expect([get(b).tag, said()]).toEqual(['B9', 'B9 : renommé aussi au schéma électrique']);
    renameSym(b, 'B10');
    expect([get(a).tag, said()]).toEqual(['B10', 'B10 : renommé aussi sur « Pressostat »']);
    // Un organe sans pendant se renomme seul, ou perd son repère.
    renameSym(v, '', 1);
    expect(marks(v)).toEqual(['YV1', '']);
  });

  it('copier : de nouveaux repères ; couper puis coller : les mêmes', () => {
    const y = put('y-dist'), v = put('pn-52-ev');
    select([v]); duplicateSel();
    const [c] = useApp.getState().sel;
    expect([get(c).tag, marks(c), marks(v), get(y).tag]).toEqual(['V2', ['YV2'], ['YV1'], 'YV1']);
    // Copiés ensemble, la bobine et le distributeur restent accordés.
    select([y, v]); duplicateSel();
    const two = useApp.getState().sel.map(get), coil = two.find((s) => s.def === 'y-dist')!, valve = two.find((s) => s.def === 'pn-52-ev')!;
    expect([coil.tag, valve.params!.marks, valve.tag]).toEqual(['YV3', ['YV3'], 'V3']);
    select([v]); copySel(); removeSel(); paste();
    expect([get(useApp.getState().sel[0]).tag, marks(useApp.getState().sel[0])]).toEqual(['V1', ['YV1']]);
    const a = put('fl-ps'); put('b-p-no');
    select([a]); copySel(); removeSel(); paste();
    expect(get(useApp.getState().sel[0]).tag).toBe('B1');
  });

  it('les repères reprennent d’un folio à l’autre, avec leur position', () => {
    const v = put('pn-52-2ev');
    addFolio(); x = 0;
    const y = put('y-dist');
    expect(said()).toBe('YV1 : relié à V1, au folio 1.');
    const r = crossRefs(now());
    expect(r.coil.get(y)).toMatch(/^\(V1 1-\d+[A-Z]\)$/);
    expect(r.contacts.get(v)).toHaveLength(1);
    expect(r.contacts.get(v)![0]).toMatch(/^YV1 : 2-\d+[A-Z]$/);
    setFolio(0);
  });
});

describe('contrôle et nomenclature', () => {
  it('signale les repères en double et les organes absents du schéma électrique', () => {
    const v = put('pn-52-2ev'), w = put('hy-42-ev');
    // Un schéma pneumatique seul n'a rien à se reprocher.
    expect(issues()).toEqual([]);
    put('y-dist');
    expect(issues()).toEqual(['V1 : bobine YV2 absente du schéma électrique.', 'V2 : bobine YV3 absente du schéma électrique.']);
    renameSym(w, 'YV2', 0);
    expect(issues()).toContain('Le repère YV2 est porté par deux organes : V1 et V2.');
    renameSym(w, 'S1', 0); put('bp-no');
    const s = all().find((d) => d.def.id === 'bp-no')!.s.id;
    renameSym(s, 'S1');
    expect(issues()).toContain("V2 : bobine S1, mais S1 est aussi le repère d'un autre appareil (Bouton-poussoir NO).");
    renameSym(v, '', 1);
    expect(issues()).toContain('V1 : bobine sans repère (bobine 12).');
    // Un doublon de repère sans lien entre les deux appareils reste une erreur.
    const a = put('fl-cyl2'); put('fl-cyl1');
    renameSym(a, 'A2');
    expect(issues()).toContain('Le repère A2 est utilisé par 2 appareils.');
  });

  it('deux pompes sur un moteur sont permises ; une came sans capteur est signalée', () => {
    const p = put('hy-pumpm'), q = put('hy-pumpvm');
    renameSym(q, marks(p)![0], 0);
    expect(issues()).toEqual([]);
    put('fl-cyl2c'); put('pn-32-gal');
    expect(issues()).toEqual(['A1 : fin de course S2 : aucun capteur de ce repère.']);
  });

  it('un distributeur et ses bobines comptent pour un seul article', () => {
    const v = put('pn-52-2ev'); put('y-dist'); put('y-dist'); put('y-ev');
    put('fl-ps'); put('b-p-no');
    const lines = bom(now()).map((l) => [l.tags.join(' + '), l.name, l.qty]);
    expect(lines).toEqual([['B1', 'Pressostat', 1], ['V1 (YV1, YV2)', 'Électrodistributeur 5/2 bistable', 1], ['YV3', 'Électrovanne', 1]]);
    // La référence saisie sur la bobine est celle du distributeur.
    const y = all().find((d) => d.s.tag === 'YV1')!.s;
    useApp.setState({ project: { ...now(), folios: now().folios.map((f) => ({ ...f, syms: f.syms.map((s) => (s.id === y.id ? { ...s, ref: 'VUVS-L20' } : s)) })) } });
    expect(bom(now()).find((l) => l.ids.includes(v))!.ref).toBe('VUVS-L20');
  });

  it('une pression ou une durée saisie comme valeur change le réglage', () => {
    const z = put('pn-regg'), d = () => valueOf(LIB_BY_ID[get(z).def], get(z));
    expect(d()).toBe('4 bar');
    setValue(z, '5,5 bar');
    expect([get(z).params?.bar, get(z).value, d()]).toEqual([5.5, undefined, '5,5 bar']);
    setValue(z, 'Festo MS4');
    expect([get(z).params?.bar, d()]).toEqual([5.5, 'Festo MS4']);
    const v = put('pn-vs');
    setValue(v, '-0,6 bar');
    expect([get(v).params?.bar, valueOf(LIB_BY_ID['pn-vs'], get(v))]).toEqual([-0.6, '−0,6 bar']);
    const t = put('ka-coil');
    setValue(t, '24 V');
    expect(get(t).value).toBe('24 V');
  });
});

describe('contrôle des bobines', () => {
  it('une bobine de distributeur seule est signalée, pas une électrovanne indépendante', () => {
    const b = new Builder('Essai').folio('Un');
    b.s('pn-52-ev', 400, 200, 'V1', { params: { marks: ['YV1'] } }); b.s('y-dist', 700, 200, 'YV1'); b.s('y-dist', 800, 200, 'YV2'); b.s('y-ev', 900, 200, 'YV3');
    expect(check(b.p).filter((i) => /bobine/.test(i.msg)).map((i) => i.msg)).toEqual(['YV2 : aucun distributeur ne porte cette bobine.']);
  });
});

describe('conduites', () => {
  const setup = () => {
    const b = new Builder('Essai').folio('Un');
    const src = b.s('pn-src', 200, 400, 'AIR'), v = b.s('pn-52-2p', 400, 200, 'V1'), h = b.s('h-lamp', 700, 200, 'H1'), p = b.s('pot-24', 700, 100, '+24V'), n = b.s('pot-0', 760, 340, '0V');
    b.w('noir', [src, 0], [v, 3]).w('rouge', [p, 0], [h, 0]).w('bleu', [h, 1], [n, 0]);
    return { b, f: b.f, src, v, h, p: b.p };
  };
  const anchor = (p: Project, id: string, i: number): Anchor => { const s = p.folios[0].syms.find((q) => q.id === id)!, t = termPositions(getDef(p, s.def), s)[i]; return { kind: 'term', x: t.x, y: t.y, dir: t.dir, sym: id, i } as Anchor; };

  it('ne sont pas numérotées comme des fils, sauf si on le demande', () => {
    const { p, f } = setup(), nums = wireNumbers(p), def = (id: string) => getDef(p, id);
    expect([...pipesOf(def, f)]).toEqual([f.wires[0].id]);
    expect([...nums.keys()].sort()).toEqual([f.wires[1].id, f.wires[2].id].sort());
    f.wires[0].num = 'P12';
    expect(wireNumbers(p).get(f.wires[0].id)).toBe('P12');
  });

  it('en trait interrompu depuis un orifice de pilotage, et depuis une conduite de pilotage', () => {
    const { p, f, v, b } = setup(), w = b.s('pn-32-bp', 250, 600, 'V2');
    const [one] = buildWires(p, f, anchor(p, w, 0), [], anchor(p, v, 5), 1, 'noir');
    expect(one.dash).toBe(true);
    f.wires.push(one);
    const q = one.pts[0], z = b.s('fl-gauge', 100, 480, 'G1');
    const [two] = buildWires(p, f, anchor(p, z, 0), [], { kind: 'wire', x: q.x, y: q.y - 10, seg: 'v' }, 1, 'noir');
    expect(two.dash).toBe(true);
    const [main] = buildWires(p, f, anchor(p, w, 1), [], anchor(p, v, 3), 1, 'noir');
    expect(main.dash).toBeUndefined();
  });

  it('jamais reliées à une borne électrique, ni l’air à l’huile', () => {
    const { p, f, v, h, b } = setup();
    expect(check(p).some((i) => /conduite|huile/.test(i.msg))).toBe(false);
    b.w('noir', [v, 0], [h, 1]);
    expect(check(p).filter((i) => i.level === 'error').map((i) => i.msg)).toContain('Une conduite de V1 est reliée à une borne électrique de H1.');
    f.wires.pop();
    const g = b.s('fl-gauge', 500, 40, 'G1'), t = b.s('hy-tank', 560, 160, '');
    b.w('noir', [v, 0], [g, 0]).w('noir', [t, 0], [g, 0]);
    expect(check(p).filter((i) => i.level === 'error').map((i) => i.msg)).toEqual(['Air et huile dans le même circuit : AIR et Réservoir (retour à la bâche).']);
  });

  it('continuent d’un folio à l’autre par un renvoi', () => {
    const { p, b, v } = setup();
    b.w('noir', [v, 0], [b.s('link', 400, 100, 'P4', { rot: 180 }), 0]);
    b.folio('Deux').w('noir', [b.s('link', 400, 400, 'P4'), 0], [b.s('fl-gauge', 400, 200, 'G1'), 0]);
    expect(check(p).filter((i) => i.level === 'error')).toEqual([]);
  });

  it('une source se raccorde à l’alimentation du distributeur, un silencieux à l’échappement', () => {
    const v = put('pn-52-ev'), at = (i: number) => termPositions(LIB_BY_ID['pn-52-ev'], get(v))[i];
    placeSymbol(LIB_BY_ID['pn-src'], null);
    const f = () => now().folios[0], ends = () => f().wires.map((w) => [w.pts[0].x, w.pts[0].y]);
    expect(ends()).toEqual([[at(3).x, at(3).y]]);
    select([v]); placeSymbol(LIB_BY_ID['pn-sil'], null);
    expect(ends()[1]).toEqual([at(2).x, at(2).y]);
    const h = put('hy-43e-ev'), q = (i: number) => termPositions(LIB_BY_ID['hy-43e-ev'], get(h))[i];
    select([h]); placeSymbol(LIB_BY_ID['hy-tank'], null);
    expect(ends()[2]).toEqual([q(3).x, q(3).y]);
  });

  it('un vérin et son distributeur se raccordent d’un coup, orifice à orifice', () => {
    for (const chain of [['fl-cyl2s', 'pn-52-ev'], ['fl-cyl2', 'fl-pock2', 'hy-43h-ev'], ['fl-cyl2', 'hy-42-ev', 'hy-unit']]) {
      openProject({ ...emptyProject('Essai'), format: 'A3' });
      placeSymbol(LIB_BY_ID[chain[0]], { x: 700, y: 160 });
      for (const id of chain.slice(1)) placeSymbol(LIB_BY_ID[id], null);
      const f = now().folios[0], n = folioNets((id) => getDef(now(), id), f), node = (k: number, name: string) => n.term.get(`${f.syms[k].id}:${LIB_BY_ID[chain[k]].terms.findIndex((t) => t.n === name)}`);
      const want = chain[1] === 'pn-52-ev' ? [[0, 'A', 1, '4'], [0, 'B', 1, '2']] : chain[1] === 'fl-pock2' ? [[0, 'A', 1, 'C1'], [0, 'B', 1, 'C2'], [1, 'V1', 2, 'A'], [1, 'V2', 2, 'B']] : [[0, 'A', 1, 'A'], [0, 'B', 1, 'B'], [1, 'P', 2, 'P'], [1, 'T', 2, 'T']];
      expect(f.wires, chain.join()).toHaveLength(want.length);
      for (const [a, x, b, y] of want as [number, string, number, string][]) expect(node(a, x), `${chain} ${x}-${y}`).toBe(node(b, y));
      expect(new Set(want.map(([a, x]) => node(a as number, x as string))).size, chain.join()).toBe(want.length);
      expect(f.wires.every((w) => w.pts.every((q, i) => !i || q.x === w.pts[i - 1].x || q.y === w.pts[i - 1].y))).toBe(true);
    }
  });
});
