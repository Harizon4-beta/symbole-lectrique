import { describe, expect, it } from 'vitest';
import { TEMPLATES } from '../src/templates';
import { Builder, pt } from '../src/templates/builder';
import { Engine } from '../src/sim/engine';
import { bom, check, crossRefs } from '../src/model/devices';
import type { Project, Shape } from '../src/model/types';
import { arcPath, buildDef, shapesFrom } from '../src/model/custom';
import { defBox, distToSeg, pathPoints, termPositions } from '../src/model/geom';
import { emptyFolio, emptyProject } from '../src/templates/builder';
import { LIBRARY, LIB_BY_ID } from '../src/symbols/library';

const tpl = (id: string) => TEMPLATES.find((t) => t.id === id)!.make();
const find = (p: Project, tag: string, def?: string) => p.folios.flatMap((f) => f.syms).find((s) => s.tag === tag && (!def || s.def === def))!.id;
const tap = (e: Engine, id: string) => { e.press(id); e.release(id); };

describe('modèles', () => {
  for (const t of TEMPLATES) it(`${t.name} : aucun défaut de câblage`, () => {
    const p = t.make();
    expect(check(p)).toEqual([]);
    expect(new Engine(p).frame.short).toBeNull();
  });
});

describe('démarrage direct', () => {
  it('démarre, s’auto-maintient, s’arrête', () => {
    const p = tpl('direct'), e = new Engine(p), m = find(p, 'M1');
    expect(e.frame.motors.size).toBe(0);
    tap(e, find(p, 'S2'));
    expect(e.frame.motors.get(m)?.dir).toBe(1);
    expect(e.frame.lit.has(find(p, 'H1'))).toBe(true);
    tap(e, find(p, 'S1'));
    expect(e.frame.motors.size).toBe(0);
  });
  it("l'arrêt d'urgence verrouille le départ", () => {
    const p = tpl('direct'), e = new Engine(p);
    tap(e, find(p, 'S2'));
    e.press(find(p, 'S0'));
    tap(e, find(p, 'S2'));
    expect(e.frame.motors.size).toBe(0);
    e.press(find(p, 'S0'));
    expect(e.frame.motors.size).toBe(0);
  });
  it('le relais thermique coupe la commande et allume le défaut', () => {
    const p = tpl('direct'), e = new Engine(p);
    tap(e, find(p, 'S2'));
    e.press(find(p, 'F1', 'f-th3'));
    expect(e.frame.motors.size).toBe(0);
    expect(e.frame.lit.has(find(p, 'H2'))).toBe(true);
  });
  it('sans sectionneur, plus de commande', () => {
    const p = tpl('direct'), e = new Engine(p);
    e.press(find(p, 'Q1'));
    tap(e, find(p, 'S2'));
    expect(e.frame.motors.size).toBe(0);
  });
});

describe('inversion de sens', () => {
  it('change le sens de rotation et respecte le verrouillage', () => {
    const p = tpl('reverse'), e = new Engine(p), m = find(p, 'M1');
    tap(e, find(p, 'S1'));
    expect(e.frame.motors.get(m)?.dir).toBe(1);
    tap(e, find(p, 'S2'));
    expect(e.frame.motors.get(m)?.dir).toBe(1);
    tap(e, find(p, 'S0'));
    tap(e, find(p, 'S2'));
    expect(e.frame.motors.get(m)?.dir).toBe(-1);
    expect(e.frame.short).toBeNull();
  });
  it('sans verrouillage, détecte le court-circuit entre phases', () => {
    const run = (mechanical: boolean) => {
      const p = tpl('reverse');
      for (const f of p.folios) { for (const s of f.syms) if (s.def === 'k-nc') s.def = 'x-sec'; if (!mechanical) f.syms = f.syms.filter((s) => !s.def.startsWith('km-vm')); }
      const e = new Engine(p);
      tap(e, find(p, 'S1'));
      e.press(find(p, 'S2'));
      return e;
    };
    const e = run(false);
    expect(e.frame.short?.msg).toMatch(/Court-circuit entre L\d et L\d/);
    e.reset();
    expect(e.frame.short).toBeNull();
    // Le verrouillage mécanique suffit à l'empêcher.
    const m = run(true);
    expect(m.frame.short).toBeNull();
    expect(m.frame.warnings).toEqual(['KM2 reste ouvert : verrouillage mécanique avec KM1.']);
  });
});

describe('étoile-triangle', () => {
  it('passe d’étoile à triangle après la temporisation, sans changer de sens', () => {
    const p = tpl('star'), e = new Engine(p), m = find(p, 'M1');
    tap(e, find(p, 'S2'));
    expect(e.frame.motors.get(m)).toMatchObject({ dir: 1, info: expect.stringContaining('étoile') });
    e.step(4900);
    expect(e.frame.motors.get(m)?.info).toContain('étoile');
    e.step(5100);
    expect(e.frame.motors.get(m)).toMatchObject({ dir: 1, info: expect.stringContaining('triangle') });
    expect(e.frame.lit.has(find(p, 'H1'))).toBe(true);
    expect(e.frame.short).toBeNull();
  });
});

describe('tertiaire', () => {
  it('va-et-vient : chaque interrupteur inverse la lampe', () => {
    const p = tpl('twoway'), e = new Engine(p), l = find(p, 'E1');
    const seen = [e.frame.lit.has(l)];
    for (const t of ['S1', 'S2', 'S1', 'S2']) { e.press(find(p, t)); seen.push(e.frame.lit.has(l)); }
    expect(seen).toEqual([seen[0], !seen[0], seen[0], !seen[0], seen[0]]);
  });
  it('télérupteur : un appui allume, un appui éteint', () => {
    const p = tpl('building'), e = new Engine(p), l = find(p, 'E1'), b = find(p, 'S1');
    expect(e.frame.lit.has(l)).toBe(false);
    tap(e, b); expect(e.frame.lit.has(l)).toBe(true);
    tap(e, b); expect(e.frame.lit.has(l)).toBe(false);
  });
  it('chauffe-eau commandé par horloge', () => {
    const p = tpl('building'), e = new Engine(p);
    expect(e.frame.lit.has(find(p, 'E2'))).toBe(false);
    e.press(find(p, 'KT1'));
    expect(e.frame.lit.has(find(p, 'E2'))).toBe(true);
    expect(e.frame.lit.has(find(p, 'XS1'))).toBe(true);
  });
});

describe('automate', () => {
  it('chaque sortie pilote sa charge', () => {
    const p = tpl('plc'), e = new Engine(p), a = find(p, 'A2');
    // Bornes Q0.0 et Q0.2, après la borne L+.
    e.press(a, 1);
    expect(e.frame.lit.has(find(p, 'KA1'))).toBe(true);
    expect(e.frame.lit.has(find(p, 'KM1'))).toBe(false);
    e.press(a, 3);
    expect(e.frame.lit.has(find(p, 'KM1'))).toBe(true);
  });
});

describe('cas électriques', () => {
  it('phase manquante', () => {
    const b = new Builder('x').folio('1');
    const s = b.s('src-3p', 100, 0, ''), q = b.s('f-1', 100, 100, 'F1'), m = b.s('m-3', 100, 300, 'M1');
    b.w('noir', [s, 0], [q, 0]).w('noir', [q, 1], [m, 0]).w('noir', [s, 1], [m, 1]).w('noir', [s, 2], [m, 2]);
    const e = new Engine(b.p);
    expect(e.frame.motors.get(m)?.dir).toBe(1);
    e.press(q);
    expect(e.frame.motors.get(m)).toMatchObject({ dir: 0, fault: true });
  });
  it('deux lampes en série éclairent faiblement, le voltmètre lit la tension', () => {
    const b = new Builder('x').folio('1');
    const l = b.s('pot-l1', 0, 0, 'L1'), n = b.s('pot-n', 0, 400, 'N', { rot: 180 });
    const h1 = b.s('h-lamp', 0, 60, 'H1'), h2 = b.s('h-lamp', 0, 200, 'H2'), v = b.s('p-volt', 100, 60, 'P1');
    b.w('noir', [l, 0], [h1, 0]).w('noir', [h1, 1], [h2, 0]).w('noir', [h2, 1], [n, 0]).w('noir', pt(0, 40), [v, 0], [100, 40]).w('noir', [v, 1], pt(0, 160), [100, 160]);
    const e = new Engine(b.p);
    expect(e.frame.readings.get(v)).toBe('115 V');
    expect(e.frame.lit.get(h1)).toBeCloseTo(0.25, 2);
  });
  it('une bobine entre le 24 V isolé et le neutre reste au repos', () => {
    const b = new Builder('x').folio('1');
    const s = b.s('src-1pn', 0, 0, ''), g = b.s('g-24', 0, 100, 'G1'), k = b.s('ka-coil', 0, 300, 'KA1');
    b.w('noir', [s, 0], [g, 0]).w('noir', [s, 1], [g, 1]).w('noir', [g, 3], [k, 0]).w('noir', [k, 1], pt(40, 70), [0, 400], [-60, 400], [-60, 70]);
    const e = new Engine(b.p);
    expect(e.frame.lit.has(k)).toBe(false);
  });
  it('court-circuit au secondaire et phase-neutre', () => {
    const b = new Builder('x').folio('1');
    const s = b.s('src-1pn', 0, 0, '');
    b.w('noir', [s, 0], [s, 1], [0, 60], [40, 60]);
    expect(new Engine(b.p).frame.short?.msg).toBe('Court-circuit entre L et N');
  });
  it('diode de roue libre bloquée, diode passante', () => {
    const b = new Builder('x').folio('1');
    const p = b.s('pot-24', 0, 0, '+24V'), n = b.s('pot-0', 0, 400, '0V', { rot: 180 });
    const d = b.s('d-1', 0, 60, 'V1'), k = b.s('ka-coil', 0, 200, 'KA1'), r = b.s('d-1', 100, 260, 'V2', { rot: 180 });
    b.w('noir', [p, 0], [d, 0]).w('noir', [d, 1], [k, 0]).w('noir', [k, 1], [n, 0]).w('noir', [r, 1], pt(0, 180), [100, 180]).w('noir', [r, 0], pt(0, 280), [100, 280]);
    const e = new Engine(b.p);
    expect(e.frame.short).toBeNull();
    expect(e.frame.lit.has(k)).toBe(true);
  });
  it('relais qui se coupe lui-même : oscillation signalée', () => {
    const b = new Builder('x').folio('1');
    const l = b.s('pot-l1', 0, 0, 'L1'), c = b.s('k-nc', 0, 60, 'KA1'), k = b.s('ka-coil', 0, 200, 'KA1'), n = b.s('pot-n', 0, 320, 'N', { rot: 180 });
    b.w('noir', [l, 0], [c, 0]).w('noir', [c, 1], [k, 0]).w('noir', [k, 1], [n, 0]);
    expect(new Engine(b.p).frame.warnings[0]).toMatch(/Oscillation/);
  });
  it('temporisation au repos', () => {
    const b = new Builder('x').folio('1');
    const l = b.s('pot-l1', 0, 0, 'L1'), s = b.s('sa-2', 0, 60, 'S1'), k = b.s('kt-off', 0, 200, 'KT1', { params: { delay: 3 } }), n = b.s('pot-n', 0, 320, 'N', { rot: 180 });
    b.w('noir', [l, 0], [s, 0]).w('noir', [s, 1], [k, 0]).w('noir', [k, 1], [n, 0]);
    const l2 = b.s('pot-l1', 200, 0, 'L1'), c = b.s('kt-no-off', 200, 60, 'KT1'), h = b.s('h-lamp', 200, 200, 'H1'), n2 = b.s('pot-n', 200, 320, 'N', { rot: 180 });
    b.w('noir', [l2, 0], [c, 0]).w('noir', [c, 1], [h, 0]).w('noir', [h, 1], [n2, 0]);
    const e = new Engine(b.p);
    e.press(s); e.step(1000); expect(e.frame.lit.has(h)).toBe(true);
    e.press(s); e.step(3500); expect(e.frame.lit.has(h)).toBe(true);
    e.step(4100); expect(e.frame.lit.has(h)).toBe(false);
  });
});

describe('dossier', () => {
  it('références croisées et nomenclature', () => {
    const p = tpl('direct'), r = crossRefs(p);
    expect(r.coil.get(find(p, 'KM1', 'km-3p'))).toBe('(2-3E)');
    expect(r.contacts.get(find(p, 'KM1', 'km-coil'))).toEqual(['1…6 : 1-2C', '13-14 : 2-4D', '23-24 : 2-6D']);
    const b = bom(p);
    expect(b.find((l) => l.tags.includes('KM1'))?.qty).toBe(1);
    expect(b.flatMap((l) => l.tags)).toEqual(expect.arrayContaining(['F1', 'Q1', 'M1', 'S0', 'S1', 'S2', 'T1', 'H1', 'H2']));
  });
});

describe('symboles personnalisés', () => {
  const line = (id: string, x1: number, y1: number, x2: number, y2: number): Shape => ({ id, t: 'line', x1, y1, x2, y2 });
  const term = (id: string, x: number, y: number, n: string): Shape => ({ id, t: 'term', x, y, n, dir: 'N' });
  const shapes = [line('l', 0, -30, 0, 30), { id: 'r', t: 'rect', x: -20, y: -10, w: 40, h: 20 } as Shape, term('a', 0, -30, '1'), term('b', 0, 30, '2')];
  const def = (kind: string, sh = shapes) => buildDef({ id: `u-${kind}`, name: kind, prefix: 'X', cat: 'act', kind, shapes: sh });

  it('les bornes tombent sur la grille et sortent du bon côté', () => {
    const d = def('none', [...shapes, term('c', 40, 0, 'C')]);
    expect(d.terms.map((t) => [t.x, t.y, t.dir])).toEqual([[0, 0, 'N'], [0, 60, 'S'], [40, 30, 'E']]);
  });
  it('un arc passe par ses trois points', () => {
    for (const [x1, y1, mx, my, x2, y2] of [[0, 0, 10, -10, 20, 0], [0, 0, 10, 10, 20, 0], [0, 0, 30, 30, 0, 60], [0, 0, -5, 30, 0, 60], [0, 0, 40, -10, 20, 0], [20, 0, 40, -10, 0, 0]]) {
      const pts = pathPoints(arcPath(x1, y1, mx, my, x2, y2)), all = [{ x: x1, y: y1 }, ...pts];
      const d = Math.min(...all.slice(1).map((p, i) => distToSeg({ x: mx, y: my }, all[i], p)));
      expect(d, `${x1},${y1} ${mx},${my} ${x2},${y2}`).toBeLessThan(1);
    }
  });
  it('chaque comportement se simule', () => {
    const run = (kind: string) => {
      const d = def(kind), lamp = def('lamp'), f = emptyFolio('t');
      f.syms = [{ id: 's', def: 'src-1pn', x: 0, y: 0, rot: 0, tag: '' }, { id: 'c', def: d.id, x: 0, y: 100, rot: 0, tag: 'X1' }, { id: 'h', def: lamp.id, x: 0, y: 200, rot: 0, tag: 'X2' }];
      const src = termPositions(LIB_BY_ID['src-1pn'], f.syms[0]);
      const w = (id: string, ...pts: [number, number][]) => ({ id, color: 'rouge' as const, pts: pts.map(([x, y]) => ({ x, y })) });
      f.wires = [w('1', [src[0].x, src[0].y], [src[0].x, 90], [0, 90], [0, 100]), w('2', [0, 160], [0, 200]), w('3', [0, 260], [0, 300], [300, 300], [300, src[1].y], [src[1].x, src[1].y])];
      const p = { ...emptyProject('t'), folios: [f], custom: { [d.id]: d, [lamp.id]: lamp } };
      return new Engine(p);
    };
    const lit = (e: Engine) => (e.frame.lit.get('h') ?? 0) > 0.5;
    for (const k of ['no', 'push-no']) { const e = run(k); expect(lit(e), k).toBe(false); e.press('c'); expect(lit(e), k).toBe(true); }
    for (const k of ['nc', 'push-nc']) { const e = run(k); expect(lit(e), k).toBe(true); e.press('c'); expect(lit(e), k).toBe(false); }
  });
  it('tout symbole de la bibliothèque peut servir de départ', () => {
    for (const d of LIBRARY) {
      const n = buildDef({ id: 'u', name: d.name, prefix: d.prefix, cat: d.cat, kind: 'none', shapes: shapesFrom(d) });
      expect(n.terms.length, d.id).toBe(d.terms.length);
      for (const t of n.terms) expect(t.x % 10 === 0 && t.y % 10 === 0, d.id).toBe(true);
      const a = defBox(d), b = defBox(n);
      expect(Math.abs(a.w - b.w) < 1 && Math.abs(a.h - b.h) < 1, d.id).toBe(true);
    }
  });
});
