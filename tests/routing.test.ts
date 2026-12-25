import { describe, expect, it } from 'vitest';
import type { Folio, Pt, Wire } from '../src/model/types';
import { dragSegment, healWires, insertInWires, moveSelection, onWire, route, simplify } from '../src/model/routing';
import { clashes, connect, obstaclesOf, orientSelection, settle } from '../src/model/autoroute';
import { defBox, pathPoints, reorient, termPositions, uid } from '../src/model/geom';
import { LIBRARY, LIB_BY_ID, CATEGORIES } from '../src/symbols/library';
import { getDef } from '../src/symbols/registry';
import { emptyFolio } from '../src/templates/builder';
import { TEMPLATES } from '../src/templates';
import { buildNetlist, folioDots, folioNets } from '../src/model/netlist';
import { buildWires, type Anchor } from '../src/editor/anchors';
import { check } from '../src/model/devices';

const P = (x: number, y: number): Pt => ({ x, y });
const ortho = (pts: Pt[]) => pts.every((p, i) => !i || ((p.x === pts[i - 1].x) !== (p.y === pts[i - 1].y)));
const def = (id: string) => getDef({ custom: {} }, id);

describe('route', () => {
  it('reste orthogonal dans tous les cas et relie les extrémités', () => {
    const dirs = ['N', 'S', 'E', 'W', undefined] as const;
    for (const da of dirs) for (const db of dirs) for (const [x, y] of [[0, 100], [100, 0], [80, 60], [-80, 60], [80, -60], [-70, -90], [20, 10], [0, -100], [-100, 0]]) for (const lane of [0, 10, -10]) {
      const r = route(P(0, 0), P(x, y), da, db, lane);
      expect(r[0]).toEqual(P(0, 0)); expect(r[r.length - 1]).toEqual(P(x, y));
      expect(ortho(r), `${da} ${db} ${x},${y} ${JSON.stringify(r)}`).toBe(true);
      for (const p of r) expect(p.x % 10 === 0 && p.y % 10 === 0).toBe(true);
    }
  });
  it('droit quand les bornes sont face à face', () => expect(route(P(0, 0), P(0, 80), 'S', 'N')).toHaveLength(2));
  it('simplify retire les allers-retours', () => expect(simplify([P(0, 0), P(0, 50), P(0, 20), P(30, 20)])).toEqual([P(0, 0), P(0, 20), P(30, 20)]));
});

const wire = (id: string, ...pts: Pt[]): Wire => ({ id, pts, color: 'noir' });

describe('édition', () => {
  const base = (): Folio => ({ ...emptyFolio('t'), syms: [{ id: 'a', def: 'k-no', x: 0, y: 100, rot: 0, tag: 'KM1' }, { id: 'b', def: 'km-coil', x: 0, y: 300, rot: 0, tag: 'KM1' }], wires: [wire('w', P(0, 160), P(0, 300)), wire('t', P(0, 220), P(100, 220))] });
  it('les fils et dérivations suivent un déplacement', () => {
    for (const [dx, dy] of [[40, 0], [-30, 20], [0, -50], [60, 130]]) {
      const f = moveSelection(base(), def, new Set(['a']), dx, dy);
      expect(f.wires.every((w) => ortho(w.pts)), JSON.stringify(f.wires)).toBe(true);
      const p = { ...TEMPLATES[0].make(), folios: [f] };
      const n = buildNetlist(p), r = (id: string) => n.uf.find(n.wires.get(id)!);
      expect(r('w')).toBe(r('t'));
      expect(n.uf.find(n.syms[0].nodes[1])).toBe(n.uf.find(n.syms[1].nodes[0]));
    }
  });
  it('déplacer un segment garde les liaisons', () => {
    const f = dragSegment(base(), def, 'w', 0, 40, 0);
    const n = buildNetlist({ ...TEMPLATES[0].make(), folios: [f] });
    expect(n.uf.find(n.syms[0].nodes[1])).toBe(n.uf.find(n.syms[1].nodes[0]));
    expect(n.uf.find(n.wires.get('w')!)).toBe(n.uf.find(n.wires.get('t')!));
  });
  it('tous les modèles gardent leur câblage quand on déplace chaque appareil', () => {
    for (const t of TEMPLATES) {
      const p = t.make();
      p.folios.forEach((f, i) => f.syms.forEach((s) => {
        const nf = moveSelection(f, def, new Set([s.id]), 20, 10);
        const q = { ...p, folios: p.folios.map((x, j) => (j === i ? nf : x)) };
        expect(nf.wires.every((w) => ortho(w.pts)), `${t.id} ${s.tag}`).toBe(true);
        expect(check(q).filter((x) => x.level === 'error'), `${t.id} ${s.tag}`).toEqual([]);
      }));
    }
  });
  it('insertion dans un fil puis suppression', () => {
    const s = { id: 'c', def: 'k-nc', x: 0, y: 100, rot: 0 as const, tag: 'KM2' }, t = termPositions(def('k-nc'), s);
    const cut = insertInWires([wire('w', P(0, 0), P(0, 300), P(50, 300))], t, uid);
    expect(cut.map((w) => w.pts)).toEqual([[P(0, 0), P(0, 100)], [P(0, 160), P(0, 300), P(50, 300)]]);
    expect(healWires(cut, t, new Set()).map((w) => w.pts)).toEqual([[P(0, 0), P(0, 300), P(50, 300)]]);
  });
  it('un croisement n’est pas une connexion, une dérivation oui', () => {
    const f = { ...emptyFolio('x'), wires: [wire('h', P(0, 50), P(100, 50)), wire('v', P(50, 0), P(50, 100)), wire('d', P(80, 50), P(80, 90))] };
    expect(folioDots(def, f)).toEqual([P(80, 50)]);
  });
});

describe('bibliothèque', () => {
  it('identifiants uniques, bornes sur la grille, catégories connues', () => {
    expect(new Set(LIBRARY.map((d) => d.id)).size).toBe(LIBRARY.length);
    const cats = new Set(CATEGORIES.map((c) => c.id));
    for (const c of CATEGORIES) expect(LIB_BY_ID[c.icon], c.icon).toBeTruthy();
    for (const d of LIBRARY) {
      expect(cats.has(d.cat), d.id).toBe(true);
      for (const t of d.terms) expect(t.x % 10 === 0 && t.y % 10 === 0, d.id).toBe(true);
      const b = defBox(d);
      expect(b.w >= 0 && b.h > 0 && Number.isFinite(b.x), d.id).toBe(true);
      const at = new Set(d.terms.map((t) => `${t.x},${t.y}`));
      expect(at.size, d.id).toBe(d.terms.length);
      const idx = [...(d.sim?.contacts ?? []).flatMap((c) => [c.a, c.b]), ...(d.sim?.loads ?? []).flatMap((l) => [l.a, l.b]), ...(d.sim?.src ?? []).map((s) => s.t)];
      for (const i of idx) expect(i < d.terms.length, d.id).toBe(true);
      if (d.sim?.contacts?.length && d.family === 'slave' && !d.sim.coil) expect(d.linkTo?.length, d.id).toBeGreaterThan(0);
    }
  });
  it('rotation : les bornes restent sur la grille et quatre quarts de tour ramènent au départ', () => {
    for (const d of LIBRARY) {
      let s = { id: 'a', def: d.id, x: 200, y: 200, rot: 0 as 0 | 90 | 180 | 270, flip: false, tag: '' };
      for (const r of [90, 180, 270, 0] as const) {
        s = reorient(d, s, r, false) as typeof s;
        for (const t of termPositions(d, s)) expect(t.x % 10 === 0 && t.y % 10 === 0, d.id).toBe(true);
      }
      expect(Math.abs(s.x - 200) <= 20 && Math.abs(s.y - 200) <= 20, `${d.id} ${s.x} ${s.y}`).toBe(true);
    }
  });
  it('encombrement des arcs', () => {
    const pts = pathPoints('M0 10a5 5 0 0 0 0 10');
    expect(Math.min(...pts.map((p) => p.x))).toBeCloseTo(-5, 1);
  });
});

/** Regroupement des bornes par potentiel : deux schémas équivalents donnent le même. */
const partition = (p: ReturnType<(typeof TEMPLATES)[number]['make']>) => {
  const n = buildNetlist(p), g = new Map<number, string[]>();
  for (const s of n.syms) s.nodes.forEach((x, i) => { const r = n.uf.find(x); g.set(r, [...(g.get(r) ?? []), `${s.s.id}:${i}`]); });
  return [...g.values()].map((x) => x.sort().join(' ')).sort();
};

/** L'appareil déplacé a-t-il été posé, par son utilisateur, sur une borne d'un autre potentiel ou sur un fil resté en place à cet endroit ? */
const landed = (a: Folio, b: Folio, id: string) => {
  const nets = folioNets(def, a), s = b.syms.find((x) => x.id === id)!, old = new Map(a.wires.map((w) => [w.id, w.pts]));
  return termPositions(def(s.def), s).some((t) => {
    const mine = nets.term.get(`${id}:${t.i}`);
    return b.wires.some((w) => old.has(w.id) && nets.wire.get(w.id) !== mine && onWire(w.pts, t) && onWire(old.get(w.id)!, t))
      || b.syms.some((o) => o.id !== id && termPositions(def(o.def), o).some((q) => (q.x === t.x && q.y === t.y) && nets.term.get(`${o.id}:${q.i}`) !== mine));
  });
};
/** Aucun fil modifié ne touche un autre potentiel, même par un coude. */
const clean = (a: Folio, b: Folio) => {
  const nets = folioNets(def, b), old = new Map(a.wires.map((w) => [w.id, w.pts]));
  return b.wires.filter((w) => old.get(w.id) !== w.pts && clashes(w.pts, obstaclesOf(b, def, nets, new Set([nets.wire.get(w.id)!]), new Set([w.id])), false)).length === 0;
};

describe('tracé automatique', () => {
  const each = (change: (f: Folio, id: string) => Folio[]) => {
    const log: string[] = [];
    let n = 0, skipped = 0;
    for (const t of TEMPLATES) {
      const p = t.make(), ref = partition(p).join('|');
      p.folios.forEach((f, i) => f.syms.forEach((s) => change(f, s.id).forEach((nf, k) => {
        n++;
        expect(nf.wires.every((w) => ortho(w.pts)), `${t.id} ${s.tag}`).toBe(true);
        if (landed(f, nf, s.id)) { skipped++; return; }
        const ok = partition({ ...p, folios: p.folios.map((x, j) => (j === i ? nf : x)) }).join('|') === ref;
        if (!ok || !clean(f, nf)) log.push(`${t.id} folio ${i + 1} ${s.tag} ${s.def} cas ${k} ${ok ? 'contact visuel' : 'LIAISON'}`);
      })));
    }
    return { log, n, skipped };
  };
  it('pivoter ou retourner un appareil ne change aucune liaison', () => {
    const r = each((f, id) => ([[90, false], [180, false], [270, false], [0, true]] as const).map(([rot, flip]) => orientSelection(f, def, new Set([id]), () => ({ rot, flip }))));
    expect(r.log, `${r.n} essais, ${r.skipped} écartés`).toEqual([]);
  }, 30000);
  it('déplacer un appareil n’en raccorde pas d’autres au passage', () => {
    const r = each((f, id) => [[0, 40], [40, 0], [-40, 30], [120, -20], [-80, 0]].map(([dx, dy]) => settle(f, moveSelection(f, def, new Set([id]), dx, dy), def, new Set([id]), dx, dy)));
    expect(r.log, `${r.n} essais, ${r.skipped} écartés`).toEqual([]);
    expect(r.skipped).toBeLessThan(r.n / 10);
  }, 30000);
  it('deux bornes posées l’une sur l’autre restent reliées quand on déplace ou pivote l’un des appareils', () => {
    const f: Folio = { ...emptyFolio('t'), syms: [{ id: 'q', def: 'q-mt3', x: 200, y: 100, rot: 0, tag: 'Q1' }, { id: 'k', def: 'km-3p', x: 200, y: 180, rot: 0, tag: 'KM1' }, { id: 'g', def: 'pot-n', x: 200, y: 260, rot: 180, tag: 'N' }] };
    const p = { ...TEMPLATES[0].make(), folios: [f] }, q = termPositions(def('q-mt3'), f.syms[0]), top = termPositions(def('km-3p'), f.syms[1]);
    expect(q.slice(3).map(({ x, y }) => [x, y])).toEqual(top.slice(0, 3).map(({ x, y }) => [x, y]));
    const ref = partition(p).join('|'), same_ = (n: Folio) => partition({ ...p, folios: [n] }).join('|') === ref;
    for (const id of ['q', 'k', 'g']) for (const [dx, dy] of [[0, 40], [0, -40], [100, 20], [-60, 0], [0, 60], [0, -60]]) {
      const sel = new Set([id]), n = settle(f, moveSelection(f, def, sel, dx, dy), def, sel, dx, dy);
      expect(new Set(n.wires.map((w) => w.id)).size).toBe(n.wires.length);
      if (landed(f, n, id)) continue;
      expect(same_(n) && clean(f, n), `${id} ${dx},${dy}`).toBe(true);
      // De retour au contact, plus aucun fil ne reste.
      expect(settle(n, moveSelection(n, def, sel, -dx, -dy), def, sel, -dx, -dy).wires, `retour ${id} ${dx},${dy}`).toEqual([]);
    }
    for (const rot of [90, 180, 270] as const) expect(same_(orientSelection(f, def, new Set(['q']), () => ({ rot, flip: false }))), `rotation ${rot}`).toBe(true);
    // Ensemble, ils se déplacent sans créer de fil ; une même borne déplacée deux fois garde un seul fil de liaison.
    expect(moveSelection(f, def, new Set(['q', 'k', 'g']), 40, 40).wires).toEqual([]);
    const once = moveSelection(f, def, new Set(['k', 'g']), 0, 40), twice = moveSelection(once, def, new Set(['k', 'g']), 40, 0);
    expect([once.wires.length, twice.wires.length, same_(twice)]).toEqual([3, 3, true]);
  });
  it('relie trois pôles d’un geste, sans contact entre phases', () => {
    for (const [x, y] of [[200, 300], [280, 300], [120, 320], [240, 260], [200, 60], [520, 100]]) {
      const p = { ...TEMPLATES[0].make(), folios: [{ ...emptyFolio('t'), syms: [{ id: 'q', def: 'q-mt3', x: 200, y: 100, rot: 0 as const, tag: 'Q1' }, { id: 'k', def: 'km-3p', x: x + (x === 200 && y === 60 ? 200 : 0), y, rot: 0 as const, tag: 'KM1' }] }] }, f = p.folios[0];
      const anchor = (id: string, n: string): Anchor => { const s = f.syms.find((q) => q.id === id)!, t = termPositions(def(s.def), s).find((q) => q.n === n)!; return { x: t.x, y: t.y, kind: 'term', dir: t.dir, sym: id, i: t.i }; };
      const w = buildWires(p, f, anchor('q', '2/T1'), [], anchor('k', '1/L1'), 3, 'noir');
      expect(w).toHaveLength(3);
      const n = buildNetlist({ ...p, folios: [{ ...f, wires: w }] }), of = (id: string) => n.syms.find((q) => q.s.id === id)!, net = (id: string, t: string) => n.uf.find(of(id).nodes[of(id).terms.find((q) => q.n === t)!.i]);
      expect(['2/T1', '4/T2', '6/T3'].map((t) => net('q', t)), `${x},${y}`).toEqual(['1/L1', '3/L2', '5/L3'].map((t) => net('k', t)));
      expect(new Set(['2/T1', '4/T2', '6/T3'].map((t) => net('q', t))).size).toBe(3);
    }
  });
  it('descendre un voyant ne fait pas passer son fil à travers lui', () => {
    const f: Folio = { ...emptyFolio('t'), syms: [{ id: 'k', def: 'km-coil', x: 100, y: 100, rot: 0, tag: 'KM1' }, { id: 'h', def: 'h-lamp', x: 400, y: 100, rot: 0, tag: 'H1' }], wires: [wire('w', P(100, 160), P(100, 200), P(400, 200), P(400, 160))] };
    for (let dy = 0; dy <= 160; dy += 10) {
      const sel = new Set(['h']), n = settle(f, moveSelection(f, def, sel, 0, dy), def, sel, 0, dy), w = n.wires[0].pts;
      expect(ortho(w)).toBe(true);
      expect(clashes(w, obstaclesOf(n, def, folioNets(def, f), new Set([folioNets(def, f).wire.get('w')!]), new Set(['w']))), `descente de ${dy}`).toBe(false);
      expect(w.at(-1)).toEqual(P(400, 160 + dy));
    }
  });
  it('contourne les bornes, les appareils et les fils', () => {
    const f: Folio = { ...emptyFolio('t'), syms: [{ id: 'a', def: 'bp-no', x: 100, y: 100, rot: 0, tag: 'S1' }, { id: 'b', def: 'km-coil', x: 100, y: 240, rot: 0, tag: 'KM1' }, { id: 'c', def: 'h-lamp', x: 300, y: 400, rot: 0, tag: 'H1' }], wires: [wire('w', P(100, 160), P(100, 240))] };
    const o = obstaclesOf(f, def, folioNets(def, f), new Set()), r = connect(P(100, 100), P(300, 460), 'N', 'S', o);
    expect(ortho(r)).toBe(true); expect(clashes(r, o)).toBe(false);
    expect(r[0]).toEqual(P(100, 100)); expect(r.at(-1)).toEqual(P(300, 460));
  });
});
