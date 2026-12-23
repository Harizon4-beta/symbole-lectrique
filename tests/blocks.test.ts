import { describe, expect, it } from 'vitest';
import { BLOCKS, blockOf, contentBoxes, drawn, partnerOf, SUPPLY } from '../src/symbols/blocks';
import { freeSpot, lockSpot, planBlock } from '../src/model/insert';
import { allSyms, bom, check, crossRefs } from '../src/model/devices';
import { boxOf, inBox, unionBox } from '../src/model/geom';
import { sheetOf } from '../src/model/sheet';
import { Engine } from '../src/sim/engine';
import { Builder, emptyProject } from '../src/templates/builder';
import type { Folio, Project } from '../src/model/types';

const add = (p: Project, id: string, folio = 0) => planBlock(p, id, folio);
/** Ensemble puis commande, comme un utilisateur les poserait. */
const pair = (kind: string, p = emptyProject('Essai')) => add(add(p, `p-${kind}`).p, `c-${kind}`).p;
const find = (p: Project, tag: string, def?: string) => allSyms(p).find((d) => d.s.tag === tag && (!def || d.def.id === def))!.s.id;
const tap = (e: Engine, id: string) => { e.press(id); e.release(id); };
const tags = (p: Project, def: RegExp) => allSyms(p).filter((d) => def.test(d.def.id)).map((d) => d.s.tag);
const inside = (p: Project, f: Folio) => { const b = unionBox(contentBoxes(p, f, crossRefs(p))), a = sheetOf(p.format).area; return inBox(b, a) && inBox({ x: b.x + b.w, y: b.y + b.h }, a); };
const kinds = ['direct', 'reverse', 'star', 'drive', 'soft', 'safe'];

describe('bibliothèques de blocs', () => {
  it('chaque ensemble a sa commande', () => {
    for (const b of BLOCKS) if (b.id !== SUPPLY) expect(partnerOf(b)?.kind).toBe(b.kind);
    expect(BLOCKS.filter((b) => b.cat === 'ens').map((b) => b.kind).sort()).toEqual([...kinds].sort());
  });
  for (const b of BLOCKS) it(`${b.name} tient sur un folio A4 et A3`, () => {
    for (const format of ['A4', 'A3'] as const) {
      const r = add(emptyProject('Essai', format), b.id);
      expect(r.folio).toBe(0);
      expect(r.p.folios.every((f) => inside(r.p, f))).toBe(true);
    }
  });
  for (const id of ['reverse', 'star']) it(`${blockOf(`p-${id}`)!.name} : verrouillage mécanique et disjoncteur magnéto-thermique`, () => {
    const defs = drawn(`p-${id}`).f.syms.map((s) => s.def);
    expect(defs).toEqual(expect.arrayContaining(['km-vm', 'q-gv', 'km-3p']));
  });
  for (const k of kinds) for (const format of ['A4', 'A3'] as const) it(`${k} en ${format} : aucun défaut de câblage`, () => {
    const p = pair(k, emptyProject('Essai', format));
    expect(check(p)).toEqual([]);
    expect(new Engine(p).frame.short).toBeNull();
    expect(p.folios.every((f) => inside(p, f))).toBe(true);
  });
});

describe('pose des blocs', () => {
  it('une commande en 24 V continu porte ses propres potentiels', () => {
    for (const id of ['c-safe', 'c-light']) {
      const p = add(add(emptyProject('Essai'), 'p-safe').p, id).p;
      expect(check(p)).toEqual([]);
      expect(p.folios).toHaveLength(1);
      expect(allSyms(p).some((d) => d.s.tag === '24V~')).toBe(false);
    }
  });
  it('la commande reprend les repères de sa puissance, quel que soit l’ordre', () => {
    const a = add(add(emptyProject('Essai'), 'p-reverse').p, 'c-reverse');
    expect(a.linked).toEqual(['Q1', 'KM1', 'KM2']);
    expect(a.supply?.folio).toBe(a.folio);
    const b = add(add(emptyProject('Essai'), 'c-reverse').p, 'p-reverse');
    expect(b.linked).toEqual(['Q1', 'KM1', 'KM2']);
    expect(check(b.p)).toEqual([]);
  });
  it('un deuxième départ prend de nouveaux repères et sa commande le suit', () => {
    const p = add(pair('reverse'), 'p-reverse').p;
    expect(tags(p, /^km-3p$/)).toEqual(['KM1', 'KM2', 'KM3', 'KM4']);
    // Q2 est déjà pris par l'alimentation de la commande.
    expect(tags(p, /^q-gv$/)).toEqual(['Q1', 'Q3']);
    const r = add(p, 'c-reverse');
    expect(r.linked).toEqual(['Q3', 'KM3', 'KM4']);
    expect(r.supply).toBeNull();
    expect(check(r.p)).toEqual([]);
    expect(tags(r.p, /^bp-/)).toEqual(['S1', 'S2', 'S3', 'S4', 'S5', 'S6']);
  });
  it('un repère modifié avant la pose de la commande est respecté', () => {
    const p = add(emptyProject('Essai'), 'p-star').p, f = p.folios[0];
    const q: Project = { ...p, folios: [{ ...f, syms: f.syms.map((s) => (s.tag === 'KM2' ? { ...s, tag: 'KM20' } : s)) }] };
    const r = add(q, 'c-star');
    expect(r.linked).toEqual(['Q1', 'KM1', 'KM20', 'KM3']);
    expect(check(r.p)).toEqual([]);
  });
  it('le bloc sélectionné est servi en premier', () => {
    const one = add(emptyProject('Essai'), 'p-direct').p, two = add(one, 'p-direct');
    const grp = allSyms(two.p).find((d) => d.s.id === two.ids[0])!.s.grp!;
    expect(planBlock(two.p, 'c-direct', 0, undefined, grp).linked).toEqual(['Q2', 'KM2']);
  });
  it('un autre type de départ ne se mélange pas', () => {
    expect(add(add(emptyProject('Essai'), 'p-star').p, 'c-reverse').linked).toEqual([]);
  });
  it('sans place, le bloc va sur un folio vide ou nouveau, avec un titre', () => {
    const p = add(emptyProject('Essai'), 'p-reverse').p, r = add(p, 'c-reverse');
    expect(p.folios.map((f) => f.title)).toEqual(['Puissance 2 sens de marche']);
    expect(r.folio).toBe(1);
    expect(r.p.folios.map((f) => f.title)).toEqual(['Puissance 2 sens de marche', 'Commande 2 sens de marche']);
    const spare: Project = { ...p, folios: [...p.folios, { ...p.folios[0], id: 'v', title: 'Réservé', syms: [], wires: [] }] };
    expect(add(spare, 'c-reverse').p.folios.map((f) => f.title)).toEqual(['Puissance 2 sens de marche', 'Réservé']);
  });
  it('puissance et commande réunies : le folio prend le nom du départ, sauf titre choisi', () => {
    const a = emptyProject('Essai'); a.format = 'A3';
    expect(add(add(a, 'p-star').p, 'c-star').p.folios.map((f) => f.title)).toEqual(['Étoile-triangle']);
    expect(add(add(a, 'c-soft').p, 'p-soft').p.folios.map((f) => f.title)).toEqual(['Démarreur progressif']);
    const p = add(a, 'p-star').p, mine: Project = { ...p, folios: [{ ...p.folios[0], title: 'Pompe 1' }] };
    expect(add(mine, 'c-star').p.folios.map((f) => f.title)).toEqual(['Pompe 1']);
  });
  it('déposé sur un dessin existant, le bloc se range à côté sans le toucher', () => {
    const p = add(emptyProject('Essai'), 'p-direct').p, first = p.folios[0].syms.map((s) => s.id), home = p.folios[0].syms[0];
    const r = planBlock(p, 'p-direct', 0, { x: home.x, y: home.y });
    expect(r.folio).toBe(0);
    const f = r.p.folios[0], box = (keep: boolean) => unionBox(contentBoxes(r.p, { ...f, wires: [], syms: f.syms.filter((s) => first.includes(s.id) === keep) }, crossRefs(r.p)));
    const a = box(true), b = box(false);
    expect(b.x >= a.x + a.w || a.x >= b.x + b.w || b.y >= a.y + a.h || a.y >= b.y + b.h).toBe(true);
  });
  it('une alimentation déjà dessinée n’est pas doublée', () => {
    const b = new Builder('Essai').folio('Folio 1');
    b.s('link', 900, 300, '24V~');
    expect(add(b.p, 'c-direct').supply).toBeNull();
    expect(add(add(emptyProject('Essai'), SUPPLY).p, 'c-direct').supply).toBeNull();
  });
  it('un contact déjà numéroté à la main n’est pas repris', () => {
    const p = add(emptyProject('Essai'), 'p-direct').p, f = p.folios[0];
    const q: Project = { ...p, folios: [{ ...f, syms: [...f.syms, { id: 'x', def: 'q-aux-no', x: 900, y: 300, rot: 0, tag: 'Q1', terms: { 0: '13', 1: '14' } }] }] };
    const r = add(q, 'c-direct').p, n = allSyms(r).filter((d) => d.def.id === 'q-aux-no').map((d) => d.s.terms?.[0]);
    expect(n).toEqual(['13', '33']);
  });
  it('la nomenclature compte chaque appareil une fois', () => {
    const l = bom(pair('drive'));
    expect(l.find((x) => x.tags.includes('U1'))).toMatchObject({ name: 'Variateur de vitesse', qty: 1 });
    expect(l.find((x) => x.tags.includes('Q1'))).toMatchObject({ name: 'Disjoncteur-moteur magnéto-thermique', qty: 1 });
    expect(l.flatMap((x) => x.tags).filter((t) => t === 'KM1')).toHaveLength(1);
  });
  it('une place libre évite les cadres et les textes', () => {
    const p = emptyProject('Essai'), f: Folio = { ...p.folios[0], texts: [{ id: 't', x: 100, y: 100, s: 'Notes', size: 14 }], frames: [{ id: 'c', x: 300, y: 60, w: 800, h: 600, label: 'Coffret' }] };
    const at = freeSpot(p, f, { x: 0, y: 0, w: 100, h: 100 })!, b = { ...at, w: 100, h: 100 };
    expect(boxOf([{ x: 100, y: 89 }, { x: 134, y: 103 }]).y > b.y + b.h || b.y > 103 || b.x > 134).toBe(true);
  });
});

describe('simulation des ensembles', () => {
  it('direct : marche, arrêt, défaut', () => {
    const p = pair('direct'), e = new Engine(p), m = find(p, 'M1');
    tap(e, find(p, 'S2'));
    expect(e.frame.motors.get(m)?.info).toBe('Sens 1');
    expect(e.frame.lit.has(find(p, 'H1'))).toBe(true);
    tap(e, find(p, 'S1'));
    expect(e.frame.motors.size).toBe(0);
    tap(e, find(p, 'S2'));
    e.press(find(p, 'Q1', 'q-gv'));
    expect(e.frame.motors.size).toBe(0);
    expect(e.frame.lit.has(find(p, 'H2'))).toBe(true);
    // Le disjoncteur réarmé, le moteur attend un nouvel ordre.
    e.press(find(p, 'Q1', 'q-gv'));
    expect(e.frame.motors.size).toBe(0);
  });
  it('2 sens : les deux rotations, et jamais les deux contacteurs', () => {
    const p = pair('reverse'), e = new Engine(p), m = find(p, 'M1');
    tap(e, find(p, 'S2'));
    expect(e.frame.motors.get(m)?.dir).toBe(1);
    tap(e, find(p, 'S3'));
    expect(e.frame.motors.get(m)?.dir).toBe(1);
    tap(e, find(p, 'S1')); tap(e, find(p, 'S3'));
    expect(e.frame.motors.get(m)?.dir).toBe(-1);
    expect(e.frame.lit.has(find(p, 'H2'))).toBe(true);
    e.press(find(p, 'S2')); e.press(find(p, 'S3'));
    expect(e.frame.short).toBeNull();
    expect(e.frame.warnings).toEqual([]);
  });
  it('2 sens : le verrouillage mécanique empêche le court-circuit si la commande est mal câblée', () => {
    const wrong = (lock: boolean) => {
      const p = pair('reverse');
      // Verrouillage électrique supprimé : chaque contact NC est remplacé par un fil.
      const folios = p.folios.map((f) => ({ ...f, syms: f.syms.filter((s) => lock || s.def !== 'km-vm').map((s) => (s.def === 'k-nc' ? { ...s, def: 'k-no', tag: 'KM9' } : s)) }));
      const q = { ...p, folios }, e = new Engine(q);
      e.press(find(q, 'KM9'));
      return { q, e };
    };
    const a = wrong(true);
    a.e.press(find(a.q, 'S2')); a.e.step(100); a.e.press(find(a.q, 'S3'));
    expect(a.e.frame.short).toBeNull();
    expect(a.e.frame.motors.get(find(a.q, 'M1'))?.dir).toBe(1);
    expect(a.e.frame.warnings).toEqual(['KM2 reste ouvert : verrouillage mécanique avec KM1.']);
    const b = wrong(false);
    b.e.press(find(b.q, 'S2')); b.e.step(100); b.e.press(find(b.q, 'S3'));
    expect(b.e.frame.short?.msg).toMatch(/Court-circuit/);
  });
  it('étoile-triangle : étoile, puis triangle après la temporisation', () => {
    const p = pair('star'), e = new Engine(p), m = find(p, 'M1');
    tap(e, find(p, 'S2'));
    expect(e.frame.motors.get(m)?.info).toBe('Sens 1 · étoile');
    e.step(4900);
    expect(e.frame.motors.get(m)?.info).toBe('Sens 1 · étoile');
    e.step(5100);
    expect(e.frame.motors.get(m)?.info).toBe('Sens 1 · triangle');
    expect(e.frame.short).toBeNull();
    const on = (t: string) => e.frame.lit.has(find(p, t, 'km-coil'));
    expect([on('KM1'), on('KM2'), on('KM3')]).toEqual([true, false, true]);
    tap(e, find(p, 'S1'));
    expect(e.frame.motors.size).toBe(0);
  });
  it('variateur : prêt, avant, arrière, arrêt sur défaut', () => {
    const p = pair('drive'), e = new Engine(p), m = find(p, 'M1'), sa = find(p, 'SA1'), u = find(p, 'U1', 'u-var');
    expect(e.usable(u)).toBe(false);
    tap(e, sa);
    expect(e.frame.motors.size).toBe(0);
    tap(e, sa); tap(e, sa);
    tap(e, find(p, 'S2'));
    expect(e.frame.readings.get(u)).toBe('Prêt');
    expect(e.frame.motors.size).toBe(0);
    tap(e, sa);
    expect(e.frame.motors.get(m)?.dir).toBe(1);
    expect(e.frame.readings.get(u)).toBe('Avant');
    expect(e.frame.lit.has(find(p, 'H1'))).toBe(true);
    tap(e, sa);
    expect(e.frame.motors.get(m)?.dir).toBe(-1);
    e.press(find(p, 'Q1', 'q-gv'));
    expect(e.frame.motors.size).toBe(0);
    expect(e.frame.readings.has(u)).toBe(false);
    expect(e.frame.lit.has(find(p, 'KM1', 'km-coil'))).toBe(false);
  });
  it('démarreur progressif : le by-pass se ferme en fin de rampe', () => {
    const p = pair('soft'), e = new Engine(p), m = find(p, 'M1'), on = (t: string) => e.frame.lit.has(find(p, t, 'km-coil'));
    tap(e, find(p, 'S2'));
    expect(e.frame.motors.get(m)?.dir).toBe(1);
    expect(e.frame.timers.get(find(p, 'U1', 'u-soft'))).toBeCloseTo(5);
    expect([on('KM1'), on('KM2')]).toEqual([true, false]);
    e.step(5100);
    expect([on('KM1'), on('KM2')]).toEqual([true, true]);
    expect(e.frame.motors.get(m)?.dir).toBe(1);
    expect(e.frame.lit.has(find(p, 'H2'))).toBe(true);
    tap(e, find(p, 'S1'));
    expect(e.frame.motors.size).toBe(0);
    e.step(6000);
    expect([on('KM1'), on('KM2')]).toEqual([false, false]);
  });
  it('un variateur sans bornier se manœuvre comme avant', () => {
    const p = add(emptyProject('Essai'), 'p-drive').p, e = new Engine(p);
    e.press(find(p, 'KM1'));
    expect(e.frame.motors.size).toBe(1);
    expect(e.usable(find(p, 'U1'))).toBe(true);
    tap(e, find(p, 'U1'));
    expect(e.frame.motors.size).toBe(0);
  });
});

describe('verrouillage mécanique à la main', () => {
  const two = (gap: number) => {
    const b = new Builder('Essai').folio('Folio 1');
    b.s('km-3p', 200, 300, 'KM1'); b.s('km-3p', 200 + gap, 300, 'KM2');
    return b;
  };
  for (const gap of [120, 130, 150, 160, 200, 240, 400]) it(`s’ajuste à deux contacteurs écartés de ${gap}`, () => {
    const b = two(gap), k = lockSpot(b.p, 0, null)!;
    b.s(k.def.id, k.at.x, k.at.y, '');
    expect(check(b.p).some((i) => /Verrouillage/.test(i.msg))).toBe(false);
    b.s('km-coil', 200, 500, 'KM1'); b.s('km-coil', 400, 500, 'KM2');
    expect(new Engine(b.p).locks).toEqual([['KM1', 'KM2']]);
    expect(lockSpot(b.p, 0, null)).toBeNull();
  });
  it('mal placé, il est signalé', () => {
    const b = two(200);
    b.s('km-vm', 700, 600, '');
    expect(check(b.p).some((i) => /Verrouillage/.test(i.msg))).toBe(true);
  });
});
