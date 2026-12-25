import { describe, expect, it } from 'vitest';
import { bench } from './bench';
import type { Fluid, SymInst } from '../src/model/types';
import { termPositions } from '../src/model/geom';
import { Engine } from '../src/sim/engine';
import { LIBRARY, LIB_BY_ID } from '../src/symbols/library';
import { getDef } from '../src/symbols/registry';
import { TEMPLATES } from '../src/templates';

type Bench = ReturnType<typeof bench>;
const marks = (...m: string[]): Partial<SymInst> => ({ params: { marks: m } });
const bar = (n: number): Partial<SymInst> => ({ params: { bar: n } });
/** Fait avancer le montage de `s` secondes, comme l'écran : un pas toutes les 50 ms. */
const run = (m: Bench, s: number) => { const end = m.e.now + s * 1000; while (m.e.now < end - 1e-6) m.e.step(Math.min(end, m.e.now + 50)); return m.f; };
/** Course d'un vérin ou d'un tiroir. */
const at = (m: Bench, k: string) => m.f.moves.get(k) ?? 0;
const read = (m: Bench, k: string) => m.f.readings.get(k);
/** Pression lue sur un manomètre. */
const p = (m: Bench, k: string) => Number(read(m, k)!.replace(' bar', '').replace(',', '.').replace('−', '-'));
/** Durée avant que la condition soit vraie, en secondes. */
const until = (m: Bench, ok: () => boolean, max = 30) => { const t0 = m.e.now; while (!ok() && m.e.now - t0 < max * 1000) run(m, 0.05); return (m.e.now - t0) / 1000; };
const TANK = { T: ['hy-tank', { T: 'T' }] as [string, Record<string, string>] };

describe('pneumatique', () => {
  it('un vérin double effet suit son 5/2 et reste où le distributeur bistable le laisse', () => {
    const m = bench({
      V1: ['pn-52-2ev', { 1: 'AIR', 4: 'a', 2: 'b' }, marks('YV1', 'YV2')], A1: ['fl-cyl2', { A: 'a', B: 'b' }], PA: ['fl-gauge', { 1: 'a' }], PB: ['fl-gauge', { 1: 'b' }],
      YV1: ['y-dist', { A1: 'x', A2: '0V' }], YV2: ['y-dist', { A1: 'y', A2: '0V' }], S1: ['bp-no', { 0: '+24V', 1: 'x' }], S2: ['bp-no', { 0: '+24V', 1: 'y' }],
    });
    run(m, 1);
    expect([at(m, 'A1'), p(m, 'PA'), p(m, 'PB')]).toEqual([0, 0, 6]);
    m.hold('S1'); run(m, 0.1); m.free('S1'); run(m, 2);
    expect([at(m, 'A1'), at(m, 'V1'), p(m, 'PA'), p(m, 'PB')]).toEqual([1, 1, 6, 0]);
    m.hold('S2'); run(m, 0.1); m.free('S2'); run(m, 2.5);
    expect([at(m, 'A1'), at(m, 'V1'), p(m, 'PA'), p(m, 'PB')]).toEqual([0, 0, 0, 6]);
    // Les bobines ont leurs commandes au schéma : le doigt n'agit plus sur le distributeur.
    expect(m.e.usable('V1')).toBe(false);
    m.hold('S1'); m.hold('S2'); run(m, 0.2);
    expect(m.f.warnings.join()).toContain('deux bobines');
  });

  it('sans schéma électrique, un électrodistributeur s’actionne au doigt', () => {
    const m = bench({ V1: ['pn-52-ev', { 1: 'AIR', 4: 'a', 2: 'b' }, marks('YV1')], A1: ['fl-cyl2', { A: 'a', B: 'b' }] });
    m.tap('V1'); run(m, 2);
    expect(at(m, 'A1')).toBe(1);
    m.tap('V1'); run(m, 2.5);
    expect(at(m, 'A1')).toBe(0);
  });

  it('un simple effet revient par son ressort, dans les deux montages', () => {
    const m = bench({ V1: ['pn-32-bp', { 1: 'AIR', 2: 'a' }], A1: ['fl-cyl1', { A: 'a' }], A2: ['fl-cyl1o', { B: 'a' }] });
    run(m, 1);
    expect([at(m, 'A1'), at(m, 'A2')]).toEqual([0, 0]);
    m.hold('V1'); run(m, 4);
    expect([at(m, 'A1'), at(m, 'A2')]).toEqual([1, -1]);
    m.free('V1'); run(m, 6);
    expect([at(m, 'A1'), at(m, 'A2')]).toEqual([0, 0]);
  });

  it('le réducteur de débit unidirectionnel ne freine que dans un sens', () => {
    const time = (rdu: string, turns: number) => {
      const m = bench({ V1: ['pn-52-lev', { 1: 'AIR', 4: 'a', 2: 'b' }], Z: [rdu, { 1: 'b', 2: 'b2' }], A1: ['fl-cyl2', { A: 'a', B: 'b2' }], G: ['fl-gauge', { 1: 'b2' }] });
      for (let i = 0; i < turns; i++) m.tap('Z');
      m.tap('V1'); run(m, 0.3);
      const back = p(m, 'G'), out = 0.3 + until(m, () => at(m, 'A1') === 1);
      m.tap('V1');
      return { out, back, home: until(m, () => at(m, 'A1') === 0) };
    };
    const free = time('fl-ball', 0), half = time('fl-rdu', 0), quarter = time('fl-rdu', 3), supply = time('fl-rdua', 0);
    // À l'échappement : la sortie est freinée, avec une contre-pression ; la rentrée reste libre.
    expect(half.out).toBeGreaterThan(1.5 * free.out);
    expect(quarter.out).toBeGreaterThan(1.5 * half.out);
    expect(half.back).toBeGreaterThan(free.back + 2);
    expect(half.home).toBeCloseTo(free.home, 1);
    // À l'admission : c'est la rentrée qui est freinée.
    expect(supply.out).toBeCloseTo(free.out, 1);
    expect(supply.home).toBeGreaterThan(1.5 * free.home);
  });

  it('OU : une des deux commandes suffit ; ET : il faut les deux', () => {
    const cell = (id: string) => bench({ S1: ['pn-32-bp', { 1: 'AIR', 2: 'x' }], S2: ['pn-32-bp', { 1: 'AIR', 2: 'y' }], C: [id, { '1#0': 'x', '1#1': 'y', 2: 's' }], V1: ['pn-32-pil', { 1: 'AIR', 2: 'a', 12: 's' }] });
    const or = cell('pn-or'), and = cell('pn-and'), say = (m: Bench, a: boolean, b: boolean) => { m.e.release('S1'); m.e.release('S2'); run(m, 0.3); if (a) m.hold('S1'); run(m, 0.2); if (b) m.hold('S2'); run(m, 0.3); return at(m, 'V1'); };
    expect([say(or, false, false), say(or, true, false), say(or, false, true), say(or, true, true)]).toEqual([0, 1, 1, 1]);
    expect([say(and, false, false), say(and, true, false), say(and, false, true), say(and, true, true)]).toEqual([0, 0, 0, 1]);
  });

  it('la cellule ET n’envoie aucune impulsion parasite à une mémoire', () => {
    const m = bench({ S1: ['pn-32-bp', { 1: 'AIR', 2: 'x' }], S2: ['pn-32-bp', { 1: 'AIR', 2: 'y' }], C: ['pn-and', { '1#0': 'x', '1#1': 'y', 2: 's' }], V1: ['pn-52-2p', { 1: 'AIR', 14: 's' }] });
    for (const k of ['S1', 'S2', 'S2', 'S1']) { m.hold(k); run(m, 0.2); m.free(k); run(m, 0.2); }
    expect(at(m, 'V1')).toBe(0);
  });

  it('cycle automatique : les capteurs à galet se relaient tant que le départ est donné', () => {
    const m = bench({
      A1: ['fl-cyl2c', { A: 'a', B: 'b' }, marks('S1', 'S2')], V1: ['pn-52-2p', { 1: 'AIR', 4: 'a', 2: 'b', 14: 'go', 12: 'back' }],
      V0: ['pn-32-lev', { 1: 'AIR', 2: 'on' }], 'S1/v': ['pn-32-gal', { 1: 'on', 2: 'go' }], 'S2/v': ['pn-32-gal', { 1: 'AIR', 2: 'back' }],
    });
    run(m, 1);
    expect([at(m, 'A1'), at(m, 'S1/v'), at(m, 'S2/v'), m.e.usable('S1/v')]).toEqual([0, 1, 0, false]);
    m.tap('V0');
    for (let i = 0; i < 3; i++) {
      expect(until(m, () => at(m, 'A1') > 0.97)).toBeLessThan(4);
      expect(until(m, () => at(m, 'A1') < 0.03)).toBeLessThan(4);
    }
    m.tap('V0'); run(m, 4);
    expect(at(m, 'A1')).toBe(0);
  });

  it('régulateur : la pression en aval est tenue, et retombe avec l’alimentation', () => {
    const m = bench({ V0: ['pn-lock', { 1: 'AIR', 2: 'e' }], Z1: ['pn-regg', { 1: 'e', 2: 's' }, bar(3)], G: ['fl-gauge', { 1: 's' }], B1: ['fl-ps', { 1: 's' }, bar(2)], K: ['b-p-no', { 0: '+24V', 1: 'l' }, { tag: 'B1' }] });
    run(m, 0.5);
    expect([read(m, 'Z1'), read(m, 'G'), m.on('K')]).toEqual(['3 bar', '3 bar', 1]);
    m.tap('V0'); run(m, 0.5);
    expect([p(m, 'G'), m.on('K'), m.e.usable('K')]).toEqual([0, 0, false]);
  });

  it('échappement rapide : la tige rentre plus vite', () => {
    const time = (q: boolean) => {
      const m = bench({ V1: ['pn-32-lev', { 1: 'AIR', 2: 'a' }], R: ['fl-thr', { 1: 'a', 2: 'a1' }], ...(q ? { Q: ['pn-qev', { 1: 'a1', 2: 'a2' }] as [string, Record<string, string>] } : {}), A1: ['fl-cyl1', { A: q ? 'a2' : 'a1' }] });
      m.tap('V1'); until(m, () => at(m, 'A1') === 1); m.tap('V1');
      return until(m, () => at(m, 'A1') === 0);
    };
    expect(time(false)).toBeGreaterThan(1.4 * time(true));
  });

  it('temporisateur : passe après le délai réglé, retombe aussitôt', () => {
    const m = bench({ V1: ['pn-32-lev', { 1: 'AIR', 2: 'x' }], T1: ['pn-tempo', { 1: 'AIR', 2: 's', 12: 'x' }, { params: { delay: 2 } }], G: ['fl-gauge', { 1: 's' }] });
    m.tap('V1'); run(m, 1);
    expect(m.f.timers.get('T1')).toBeCloseTo(1, 0);
    run(m, 0.8);
    expect(p(m, 'G')).toBe(0);
    run(m, 0.5);
    expect([p(m, 'G'), m.f.timers.size]).toEqual([6, 0]);
    m.tap('V1'); run(m, 0.2);
    expect(p(m, 'G')).toBe(0);
  });

  it('5/3 : centre fermé, la tige s’arrête en route ; centre à l’échappement, plus de pression', () => {
    const stop = (id: string) => {
      const m = bench({ V1: [id, { 1: 'AIR', 4: 'a', 2: 'b' }, marks('YV1', 'YV2')], A1: ['fl-cyl2', { A: 'a', B: 'b' }], G: ['fl-gauge', { 1: 'a' }] });
      m.tap('V1'); run(m, 0.6); m.tap('V1'); m.tap('V1'); run(m, 0.2);
      const x = at(m, 'A1'); run(m, 2);
      return { x, drift: Math.abs(at(m, 'A1') - x), p: p(m, 'G') };
    };
    const shut = stop('pn-53f-ev'), open = stop('pn-53e-ev');
    expect(shut.x).toBeGreaterThan(0.2); expect(shut.x).toBeLessThan(0.9);
    expect(shut.drift).toBeLessThan(0.02); expect(shut.p).toBeGreaterThan(0.5);
    expect(open.drift).toBeLessThan(0.02); expect(open.p).toBe(0);
  });

  it('vide : la ventouse tient la pièce et le vacuostat le signale', () => {
    const m = bench({ V1: ['pn-22-ev', { 1: 'AIR', 2: 'x' }, marks('YV1')], Z1: ['pn-ejec', { 1: 'x', 2: 'v' }], A1: ['pn-cup', { 1: 'v' }], B1: ['pn-vs', { 1: 'v' }], K: ['b-p-no', { 0: '+24V', 1: 'l' }, { tag: 'B1' }] });
    run(m, 0.5);
    expect([read(m, 'A1'), m.on('K')]).toEqual(['Pièce libre', 0]);
    m.tap('V1'); run(m, 1);
    expect([read(m, 'A1'), read(m, 'B1'), m.on('K')]).toEqual(['Pièce tenue', '−0,8 bar', 1]);
  });

  it('réservoir : il garde de l’air pour quelques courses, la soupape limite sa pression', () => {
    const m = bench({ P1: ['pn-comp', { 2: 'r' }, { params: { bar: 12, marks: ['M1'] } }], Z1: ['pn-tank', { 1: 'r', 2: 's' }], V9: ['pn-relief', { 1: 'r' }, bar(8)], G: ['fl-gauge', { 1: 's' }], V1: ['pn-52-lev', { 1: 's', 4: 'a', 2: 'b' }], A1: ['fl-cyl2', { A: 'a', B: 'b' }] });
    run(m, 0.5);
    const early = p(m, 'G'); run(m, 15);
    expect(early).toBeLessThan(6);
    expect(p(m, 'G')).toBeCloseTo(8, 1);
    m.tap('P1'); run(m, 0.2);
    expect(read(m, 'P1')).toBe('Arrêté');
    m.tap('V1'); run(m, 3); m.tap('V1'); run(m, 3); m.tap('V1'); run(m, 3);
    expect(at(m, 'A1')).toBe(1);
    expect(p(m, 'G')).toBeLessThan(7.5); expect(p(m, 'G')).toBeGreaterThan(2);
  });
});

describe('hydraulique', () => {
  const pack = (max = 100) => ({ ...TANK, P1: ['hy-pumpm', { P: 'hp', S: 'T' }, marks('M1')], V9: ['hy-relief', { P: 'hp', T: 'T' }, bar(max)], G0: ['fl-gauge', { 1: 'hp' }] } as Record<string, [string, Record<string, string>, Partial<SymInst>?]>);

  it('le limiteur tient la pression ; en mouvement, elle dépend de l’effort', () => {
    const m = bench({ ...pack(), V1: ['hy-42-ev', { P: 'hp', T: 'T', A: 'a', B: 'b' }, marks('YV1')], A1: ['fl-cyl2', { A: 'a', B: 'b' }] });
    run(m, 0.5);
    expect(read(m, 'G0')).toBe('100 bar');
    m.tap('V1'); run(m, 0.5);
    expect(p(m, 'G0')).toBeLessThan(60);
    run(m, 2);
    expect([at(m, 'A1'), read(m, 'G0')]).toEqual([1, '100 bar']);
    expect(m.f.warnings).toEqual([]);
  });

  it('la pompe dépend du moteur du schéma électrique, et de son sens de rotation', () => {
    const wire = (u: string, v: string) => bench({ ...pack(), M1: ['m-3', { 0: 'u', 1: 'v', 2: 'w' }], KM1: ['km-3p', { 0: u, 1: v, 2: 'L3', 3: 'u', 4: 'v', 5: 'w' }], 'KM1/b': ['km-coil', { A1: 'c', A2: '0V' }, { tag: 'KM1' }], S1: ['sa-2', { 0: '+24V', 1: 'c' }] });
    const ok = wire('L1', 'L2'), no = wire('L2', 'L1');
    run(ok, 0.5);
    expect([p(ok, 'G0'), read(ok, 'P1'), ok.e.usable('P1')]).toEqual([0, 'Arrêtée', false]);
    ok.tap('S1'); run(ok, 0.5);
    expect([p(ok, 'G0'), ok.dir('P1')]).toEqual([100, 1]);
    no.tap('S1'); run(no, 0.5);
    expect(p(no, 'G0')).toBe(0);
    expect(no.f.warnings.join()).toContain("tourne à l'envers");
  });

  it('signale une pompe sans aspiration ou sans limiteur', () => {
    const dry = bench({ P1: ['hy-pump', { P: 'hp', S: 'x' }], Z1: ['hy-filter', { 1: 'y', 2: 'x' }], G0: ['fl-gauge', { 1: 'hp' }] });
    run(dry, 0.5);
    expect([p(dry, 'G0'), dry.f.warnings.join()]).toEqual([0, "P1 : aspiration non reliée au réservoir."]);
    const bare = bench({ ...TANK, P1: ['hy-pump', { P: 'hp', S: 'T' }], G0: ['fl-gauge', { 1: 'hp' }] });
    run(bare, 0.5);
    expect(bare.f.warnings.join()).toContain('limiteur de pression');
    const safe = bench({ ...TANK, P1: ['hy-pumpv', { P: 'hp', S: 'x' }], Z1: ['hy-filter', { 1: 'T', 2: 'x' }], G0: ['fl-gauge', { 1: 'hp' }] });
    run(safe, 0.5);
    expect([p(safe, 'G0'), safe.f.warnings]).toEqual([160, []]);
  });

  it('4/3 : fermé, la pompe reste en pression ; tandem, elle se décharge au réservoir', () => {
    const rest = (id: string) => { const m = bench({ ...pack(), V1: [id, { P: 'hp', T: 'T', A: 'a', B: 'b' }, marks('YV1', 'YV2')], A1: ['fl-cyl2', { A: 'a', B: 'b' }] }); run(m, 0.5); return p(m, 'G0'); };
    expect(rest('hy-43e-ev')).toBe(100);
    expect(rest('hy-43j-ev')).toBe(100);
    expect(rest('hy-43g-ev')).toBeLessThan(2);
    expect(rest('hy-43h-ev')).toBeLessThan(2);
  });

  it('séquence : le second vérin part quand le premier est arrivé', () => {
    const m = bench({ ...pack(), V1: ['hy-42-ev', { P: 'hp', T: 'T', A: 'a', B: 'b' }, marks('YV1')], A1: ['fl-cyl2', { A: 'a', B: 'b' }], V2: ['hy-seq', { P: 'a', A: 'a2' }, bar(60)], A2: ['fl-cyl2', { A: 'a2', B: 'b' }] });
    m.tap('V1'); until(m, () => at(m, 'A1') === 1);
    expect(at(m, 'A2')).toBeLessThan(0.05);
    until(m, () => at(m, 'A2') === 1, 5);
    expect(at(m, 'A2')).toBe(1);
    m.tap('V1'); run(m, 6);
    expect([at(m, 'A1'), at(m, 'A2')]).toEqual([0, 0]);
  });

  it('réducteur : un circuit secondaire à pression plus basse', () => {
    const m = bench({ ...pack(), V2: ['hy-red', { P: 'hp', A: 's' }, bar(40)], G1: ['fl-gauge', { 1: 's' }], V3: ['hy-red3', { P: 'hp', A: 's3', T: 'T' }, bar(25)], G3: ['fl-gauge', { 1: 's3' }] });
    run(m, 0.5);
    expect([read(m, 'G0'), read(m, 'G1'), read(m, 'G3')]).toEqual(['100 bar', '40 bar', '25 bar']);
  });

  it('clapet piloté : la charge reste bloquée au centre, et repart quand on la commande', () => {
    const m = bench({ ...pack(), V1: ['hy-43j-ev', { P: 'hp', T: 'T', A: 'a', B: 'b' }, marks('YV1', 'YV2')], V2: ['fl-pock2', { V1: 'a', V2: 'b', C1: 'a1', C2: 'b1' }], A1: ['fl-cyl2', { A: 'a1', B: 'b1' }], G1: ['fl-gauge', { 1: 'a1' }] });
    m.tap('V1'); run(m, 2);
    expect(at(m, 'A1')).toBe(1);
    m.tap('V1'); m.tap('V1'); run(m, 1);
    // Tiroir au centre, A et B au réservoir : les clapets gardent la pression du côté du vérin.
    expect([at(m, 'V1'), at(m, 'A1')]).toEqual([0, 1]);
    expect(p(m, 'G1')).toBeGreaterThan(60);
    m.tap('V1'); m.tap('V1'); run(m, 3);
    expect([at(m, 'V1'), at(m, 'A1')]).toEqual([-1, 0]);
  });

  it('valve d’équilibrage : elle retient la tige, puis s’ouvre par le pilotage', () => {
    const m = bench({ ...pack(), V1: ['hy-43j-ev', { P: 'hp', T: 'T', A: 'a', B: 'b' }, marks('YV1', 'YV2')], V2: ['hy-cb', { V: 'a', C: 'a1', X: 'b' }, bar(150)], A1: ['fl-cyl2', { A: 'a1', B: 'b' }] });
    m.tap('V1'); run(m, 2); m.tap('V1'); m.tap('V1'); run(m, 1);
    expect(at(m, 'A1')).toBe(1);
    m.tap('V1'); m.tap('V1'); run(m, 3);
    expect(at(m, 'A1')).toBe(0);
  });

  it('accumulateur : pompe arrêtée, le vérin sort encore', () => {
    const out = (acc: boolean) => {
      const m = bench({ ...pack(), ...(acc ? { Z1: ['hy-acc', { 1: 's' }] as [string, Record<string, string>] } : {}), V8: ['fl-check', { 1: 'hp', 2: 's' }], V1: ['hy-42-ev', { P: 's', T: 'T', A: 'a', B: 'b' }, marks('YV1')], A1: ['fl-cyl2', { A: 'a', B: 'b' }] });
      run(m, 12); m.tap('P1'); run(m, 0.5); m.tap('V1'); run(m, 4);
      return at(m, 'A1');
    };
    expect(out(false)).toBeLessThan(0.1);
    expect(out(true)).toBe(1);
  });

  it('moteurs : le sens suit le distributeur', () => {
    const m = bench({ ...pack(), V1: ['hy-43h-ev', { P: 'hp', T: 'T', A: 'a', B: 'b' }, marks('YV1', 'YV2')], M9: ['hy-mot2', { A: 'a', B: 'b' }] });
    run(m, 0.3);
    expect(m.dir('M9')).toBeUndefined();
    m.tap('V1'); run(m, 0.3); expect(m.dir('M9')).toBe(1);
    m.tap('V1'); run(m, 0.3); expect(m.dir('M9')).toBe(-1);
  });

  it('centrale : le retour au réservoir est interne, et la conduite de retour n’est pas sous pression', () => {
    const m = bench({ P1: ['hy-unit', { P: 'hp', T: 'ret' }, { params: { bar: 120, marks: ['M1'] } }], G0: ['fl-gauge', { 1: 'hp' }], V1: ['hy-42-lev', { P: 'hp', T: 'ret', A: 'a', B: 'b' }], A1: ['fl-cyl2', { A: 'a', B: 'b' }] });
    run(m, 0.5);
    expect([read(m, 'G0'), m.f.warnings]).toEqual(['120 bar', []]);
    m.tap('V1'); run(m, 2);
    expect(at(m, 'A1')).toBe(1);
  });
});

describe('électropneumatique', () => {
  it('capteurs, relais et distributeur bouclent ensemble : aller et retour sur un appui', () => {
    const m = bench({
      A1: ['fl-cyl2s', { A: 'a', B: 'b' }, marks('B1', 'B2')], V1: ['pn-52-ev', { 1: 'AIR', 4: 'a', 2: 'b' }, marks('YV1')],
      S1: ['bp-no', { 0: '+24V', 1: 'm' }], 'B2/k': ['b-mag-no', { 0: '+24V', 1: 'end' }], 'B1/k': ['b-mag-no', { 0: '+24V', 1: 'home' }],
      KA1: ['ka-coil', { A1: 'go', A2: '0V' }], 'KA1/h': ['k-no', { 0: '+24V', 1: 'm' }], KA2: ['ka-coil', { A1: 'end', A2: '0V' }], 'KA2/n': ['k-nc', { 0: 'm', 1: 'go' }], 'KA1/y': ['k-no', { 0: '+24V', 1: 'y' }], YV1: ['y-dist', { A1: 'y', A2: '0V' }], H1: ['h-lamp', { 0: 'home', 1: '0V' }],
    });
    run(m, 0.5);
    expect([m.on('B1/k'), m.lit('H1'), m.on('B2/k')]).toEqual([1, true, 0]);
    m.hold('S1'); run(m, 0.2); m.free('S1'); run(m, 0.5);
    expect([m.lit('YV1'), m.lit('H1')]).toEqual([true, false]);
    expect(until(m, () => at(m, 'A1') > 0.97)).toBeLessThan(2);
    expect(until(m, () => at(m, 'A1') === 0)).toBeLessThan(4);
    run(m, 0.3);
    expect([at(m, 'A1'), at(m, 'V1'), m.lit('YV1'), m.lit('H1')]).toEqual([0, 0, false, true]);
  });

  it('un grand saut dans le temps donne le même résultat que de petits pas', () => {
    const make = () => bench({ A1: ['fl-cyl2c', { A: 'a', B: 'b' }, marks('S1', 'S2')], V1: ['pn-52-2p', { 1: 'AIR', 4: 'a', 2: 'b', 14: 'go', 12: 'back' }], 'S1/v': ['pn-32-gal', { 1: 'AIR', 2: 'go' }], 'S2/v': ['pn-32-gal', { 1: 'AIR', 2: 'back' }] });
    const a = make(), b = make();
    run(a, 7); b.e.step(7000);
    expect(at(b, 'A1')).toBeCloseTo(at(a, 'A1'), 6);
  });

  it('au repos, l’image ne change plus ; la remise à zéro ramène tout au départ', () => {
    const m = bench({ V1: ['pn-52-lev', { 1: 'AIR', 4: 'a', 2: 'b' }], A1: ['fl-cyl2', { A: 'a', B: 'b' }] });
    m.tap('V1'); run(m, 3);
    const f = m.f; run(m, 1);
    expect(m.f).toBe(f);
    m.e.reset(); run(m, 0.2);
    expect([at(m, 'A1'), at(m, 'V1')]).toEqual([0, 0]);
  });
});

describe('symboles', () => {
  const fluid = LIBRARY.filter((d) => d.cat === 'fluid'), valves = fluid.filter((d) => d.sim!.fluid!.valve);
  /** Orifices reliés à chaque position : repos, commande de gauche, commande de droite. */
  const ways = (id: string) => {
    const d = LIB_BY_ID[id], f = d.sim!.fluid as Fluid, n = (i: number) => d.terms[i].n;
    return [0, 1, 2].slice(0, f.valve!.three ? 3 : 2).map((k) => f.paths!.filter((p) => (p.pos ?? k) === k).map((p) => [n(p.a), n(p.b)].sort().join('-')).sort().join(' '));
  };

  it('distributeurs : passages de la norme à chaque position', () => {
    // Écrit à part de la bibliothèque. Air (ISO 11727) : la commande 12 relie 1 à 2, la commande 14 relie 1 à 4, 10 ferme 1.
    const nf3 = ['2-3', '1-2'], no3 = ['1-2', '2-3'], w4 = ['1-2 3-4', '1-4 2-3'], w5 = ['1-2 4-5', '1-4 2-3'], h4 = ['A-T B-P', 'A-P B-T'];
    const five = (centre: string) => [centre, '1-4 2-3', '1-2 4-5'], four = (centre: string) => [centre, 'A-P B-T', 'A-T B-P'];
    const table: Record<string, string[]> = {
      'pn-22-ev': ['', '1-2'], 'pn-22-evno': ['1-2', ''], 'pn-soft': ['1-2', '1-2'],
      'pn-32-ev': nf3, 'pn-32-2ev': nf3, 'pn-32-pil': nf3, 'pn-32-2p': nf3, 'pn-32-gal': nf3, 'pn-32-bp': nf3, 'pn-32-lev': nf3, 'pn-32-ped': nf3, 'pn-lock': nf3, 'pn-tempo': nf3,
      'pn-32-evno': no3, 'pn-32-pilno': no3, 'pn-32-galno': no3, 'pn-32-bpno': no3,
      'pn-42-ev': w4, 'pn-52-ev': w5, 'pn-52-2ev': w5, 'pn-52-pil': w5, 'pn-52-2p': w5, 'pn-52-bp': w5, 'pn-52-lev': w5, 'pn-52-ped': w5,
      'pn-53f-ev': five(''), 'pn-53f-2p': five(''), 'pn-53f-lev': five(''), 'pn-53e-ev': five('2-3 4-5'), 'pn-53p-ev': five('1-2 1-4'),
      'hy-22-ev': ['', 'A-P'], 'hy-22-evno': ['A-P', ''], 'hy-32-ev': ['A-T', 'A-P'], 'hy-42-ev': h4, 'hy-42-2ev': h4, 'hy-42-lev': h4,
      'hy-43e-ev': four(''), 'hy-43e-pil': four(''), 'hy-43-prop': four(''), 'hy-43e-lev': four(''), 'hy-43e-2p': four(''),
      'hy-43h-ev': four('A-B A-P B-T'), 'hy-43g-ev': four('P-T'), 'hy-43g-lev': four('P-T'), 'hy-43j-ev': four('A-T B-T'),
    };
    expect(valves.map((d) => d.id).sort()).toEqual(Object.keys(table).sort());
    for (const [id, want] of Object.entries(table)) expect(ways(id), id).toEqual(want);
  });

  it('distributeurs : une case dessinée par position, une seule commande de chaque côté, le nom des pilotages', () => {
    for (const d of valves) {
      const f = d.sim!.fluid as Fluid, v = f.valve!, n = v.three ? 3 : 2;
      // Les cases ont toutes la même taille et se touchent.
      const boxes = d.prims.flatMap((p) => (p.k === 'r' && p.h === 40 && p.y === 20 ? [p] : [])).sort((a, b) => a.x - b.x);
      expect(boxes.length, d.id).toBe(n);
      for (let i = 1; i < n; i++) expect(boxes[i].x, d.id).toBe(boxes[i - 1].x + boxes[i - 1].w2);
      // Au repos, les orifices sont en face de la case de repos : à droite, ou au centre.
      for (const t of d.terms) if (t.fl === 'main') expect(t.x > boxes[1].x && t.x < boxes[1].x + boxes[1].w2, `${d.id} ${t.n}`).toBe(true);
      const solenoids = [v.l, v.r].filter((x) => x?.sol !== undefined).length, pilots = [v.l, v.r].flatMap((x) => (x?.pilot !== undefined ? [d.terms[x.pilot]] : []));
      expect(d.marks?.length ?? 0, d.id).toBe(solenoids);
      expect(d.marks?.every((m) => m.pre === 'YV' && /^Bobine (1[024]|[ab])$/.test(m.name)) ?? true, d.id).toBe(true);
      expect(pilots.every((t) => t.fl === 'pilot' && /^(1[024]|X|Y)$/.test(t.n)), d.id).toBe(true);
      expect(d.terms.filter((t) => t.fl === 'pilot').length, d.id).toBe(pilots.length);
      // 5/2 et 5/3 : 14 à gauche. 3/2 : 12 ouvre une vanne fermée au repos, 10 ferme une vanne ouverte.
      const left = d.marks?.[0]?.name.slice(7) ?? (v.l?.pilot !== undefined ? d.terms[v.l.pilot].n : undefined);
      if (left && f.kind === 'air') expect(left, d.id).toBe(/^pn-[45]/.test(d.id) ? '14' : ways(d.id)[0].includes('1-2') && d.id !== 'pn-soft' ? '10' : '12');
    }
  });

  it('chaque organe repéré existe, chaque orifice cité aussi, et tout symbole fluide a sa simulation', () => {
    for (const d of fluid) {
      const f = d.sim?.fluid, n = d.terms.length, m = d.marks?.length ?? 0;
      expect(f, d.id).toBeTruthy();
      if (!f) continue;
      expect(d.terms.every((t) => !!t.fl), d.id).toBe(true);
      const ports = [...(f.paths ?? []).flatMap((p) => [p.a, p.b, ...(p.pilot === undefined ? [] : [p.pilot])]), ...(f.sink ?? []), ...(f.vent ?? []), ...(f.auto?.t ?? []),
        ...(f.src ? [f.src.t, f.src.in ?? 0, f.src.from ?? 0] : []), ...(f.set ? [f.set.a, Math.max(0, f.set.b), Math.max(0, f.set.spill ?? 0)] : []), ...(f.cyl ? [f.cyl.a ?? 0, f.cyl.b ?? 0] : []),
        ...(f.motor ? [f.motor.a, f.motor.b] : []), f.store ?? 0, ...(f.read ? [f.read.t, f.read.d ?? 0] : []), f.valve?.l?.pilot ?? 0, f.valve?.r?.pilot ?? 0];
      if (n) expect(ports.every((i) => Number.isInteger(i) && i >= 0 && i < n), d.id).toBe(true);
      const used = [f.src?.mot, f.set?.sol, f.valve?.l?.sol, f.valve?.r?.sol, ...(f.cyl?.ends ?? [])].filter((i) => i !== undefined).sort();
      if (d.id !== 'hy-coolf') expect(used, d.id).toEqual(Array.from({ length: m }, (_, i) => i));
      // Un réglage de pression a une valeur de départ, et son symbole la porte.
      expect(!!d.params?.includes('bar'), d.id).toBe(d.defaults?.bar !== undefined);
      if (f.set || (f.src && !f.src.vac) || f.read?.sw) expect(d.defaults?.bar, d.id).toBeTruthy();
      if (!['none', 'potential'].includes(d.family)) expect(d.prefix, d.id).toMatch(/^[ABGMPSVZ]$/);
    }
  });
});

describe('modèles', () => {
  const start = (id: string) => {
    const p = TEMPLATES.find((t) => t.id === id)!.make(), e = new Engine(p), all = p.folios.flatMap((f) => f.syms);
    const get = (tag: string, def?: string) => all.find((s) => s.tag === tag && (!def || s.def === def))!.id;
    const press = (tag: string, def?: string) => { e.press(get(tag, def)); };
    const wait = (s: number) => { for (let i = 0; i < s * 20; i++) e.step(e.now + 50); };
    return { e, get, press, free: (tag: string, def?: string) => e.release(get(tag, def)), wait, rod: () => e.frame.moves.get(get('A1')) ?? 0 };
  };

  it('vérin pneumatique : un appui, un aller-retour', () => {
    const m = start('pneumatic');
    m.wait(1);
    expect([m.rod(), m.e.frame.on.get(m.get('B1', 'b-mag-no'))]).toEqual([0, 1]);
    m.press('S1'); m.wait(0.2); m.free('S1');
    let top = 0, t = 0;
    for (; t < 30 && (t < 1 || m.rod() > 0); t += 0.05) { m.wait(0.05); top = Math.max(top, m.rod()); }
    expect(top).toBeGreaterThan(0.97);
    expect(t).toBeLessThan(20);
    m.wait(3);
    expect([m.rod(), m.e.frame.lit.get(m.get('YV1', 'y-dist')) ?? 0]).toEqual([0, 0]);
    // L'arrêt, en cours de sortie, ramène la tige.
    m.press('S1'); m.wait(0.3); m.free('S1'); m.wait(0.3);
    expect(m.rod()).toBeGreaterThan(0.05);
    m.press('S2'); m.wait(0.2); m.free('S2'); m.wait(8);
    expect(m.rod()).toBe(0);
    expect(m.e.frame.warnings).toEqual([]);
  });

  it('groupe hydraulique : rien sans la pompe, puis sortie, maintien et rentrée', () => {
    const m = start('hydraulic');
    // Commutateur sur 1, pompe arrêtée : ni pression ni mouvement.
    m.press('S3'); m.wait(2);
    expect(m.rod()).toBe(0);
    m.press('S2'); m.wait(0.2); m.free('S2'); m.wait(20);
    // Le moteur du folio de puissance, et la pompe qu'il entraîne.
    expect([...m.e.frame.motors.keys()].sort()).toEqual([m.get('M1'), m.get('P1')].sort());
    expect(m.rod()).toBe(1);
    m.press('S1'); m.wait(0.2); m.free('S1'); m.wait(5);
    expect(m.e.frame.motors.size).toBe(0);
    // Le double clapet piloté tient la tige, pompe arrêtée.
    expect(m.rod()).toBe(1);
    expect(m.e.frame.warnings).toEqual([]);
  });

  it('toutes les bornes des modèles sont sur la grille', () => {
    for (const t of TEMPLATES) for (const f of t.make().folios) for (const s of f.syms) for (const q of termPositions(getDef({ custom: {} }, s.def), s)) expect([q.x % 10, q.y % 10], `${t.id} ${s.tag}`).toEqual([0, 0]);
  });
});
