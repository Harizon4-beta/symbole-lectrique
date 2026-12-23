import { describe, expect, it } from 'vitest';
import { both, either, go, init, lad, net, on, program, rung, set, sfc, step, tr } from '../src/plc/build';
import { compile, flat, items, steps } from '../src/plc/compile';
import { addChoice, addParallel, jump, lower, newGrafcet, nextStep, raise, rejoin, removeBranch, removeNode, renumber, stepper, type Edit } from '../src/plc/grafcet';
import { caretFor, findItem, growCaret, insert, inBranch, missing, moveItem, narrow, newItem, removeItem, widen, type Caret } from '../src/plc/ladder';
import type { LadNode, LadOp, LadSer, Part, SfcNode, SfcSeq } from '../src/plc/types';

/* ── Ladder ── */
const sign: Partial<Record<LadOp, [string, string]>> = { nc: ['/', ''], p: ['↑', ''], n: ['↓', ''], out: ['(', ')'], nout: ['(/', ')'], set: ['(S ', ')'], rst: ['(R ', ')'] };
const show = (s: LadSer): string => s.n.map((n: LadNode) => (n.k === 'par' ? `[ ${n.n.map(show).join(' | ')} ]` : `${sign[n.op]?.[0] ?? ''}${n.op === 'ton' ? `{TON ${n.v}}` : n.v ?? n.op}${sign[n.op]?.[1] ?? ''}`)).join(' ');
const id = (s: LadSer, v: string, op?: LadOp) => [...items(s)].find((x) => x.v === v && (!op || x.op === op))!.id;
/** Touche un élément de la palette, `at` étant la sélection. */
const add = (s: LadSer, op: LadOp, v: string, at: string | Caret | null = null) => insert(s, caretFor(s, op, at), newItem(op, { v }));

describe('modifier une ligne de Ladder', () => {
  it('se construit de gauche à droite, la bobine au bout', () => {
    let s = net('');
    s = add(s, 'no', 'A'); s = add(s, 'nc', 'B', id(s, 'A')); s = add(s, 'out', 'K');
    expect(show(s)).toBe('A /B (K)');
    // Sans sélection, un contact se place avant la bobine.
    expect(show(add(s, 'no', 'C'))).toBe('A /B C (K)');
    expect(show(add(s, 'no', 'C', id(s, 'A')))).toBe('A C /B (K)');
    expect(show(add(s, 'no', 'C', id(s, 'K')))).toBe('A /B C (K)');
    expect(show(add(s, 'ton', 'T1', id(s, 'B')))).toBe('A /B {TON T1} (K)');
  });
  it('ajoute une auto-alimentation en parallèle', () => {
    const s = net('/S1 S2 (KM1)'), a = id(s, 'S2');
    const p = add(s, 'no', 'KM1', { k: 'under', a, b: a });
    expect(show(p)).toBe('/S1 [ S2 | KM1 ] (KM1)');
    // Une bobine demandée depuis la branche va quand même au bout de la ligne, sous l'autre.
    expect(show(add(p, 'out', 'H1', id(p, 'KM1', 'no')))).toBe('/S1 [ S2 | KM1 ] [ (KM1) | (H1) ]');
    // Une troisième branche ne crée pas un parallèle dans le parallèle.
    const b = id(p, 'KM1', 'no');
    expect(show(add(p, 'no', 'C', { k: 'under', a: b, b }))).toBe('/S1 [ S2 | KM1 | C ] (KM1)');
    expect(show(add(p, 'no', 'C', { k: 'under', a, b: a }))).toBe('/S1 [ S2 | C | KM1 ] (KM1)');
  });
  it('met des bobines en parallèle, avec leurs propres conditions', () => {
    let s = net('A (K)');
    s = add(s, 'out', 'H', id(s, 'K'));
    expect(show(s)).toBe('A [ (K) | (H) ]');
    s = add(s, 'no', 'B', id(s, 'H'));
    expect(show(s)).toBe('A [ (K) | B (H) ]');
    // Branche ouverte sous les bobines : sa bobine reste dans la branche.
    const k = id(s, 'K');
    let t = add(s, 'no', 'C', { k: 'under', a: k, b: k });
    expect(show(t)).toBe('A [ (K) | C | B (H) ]');
    t = add(t, 'set', 'M', id(t, 'C'));
    expect(show(t)).toBe('A [ (K) | C (S M) | B (H) ]');
    expect(show(add(s, 'out', 'X'))).toBe('A [ (K) | B (H) | (X) ]');
  });
  it('étend la future branche avant de la remplir', () => {
    const s = net('A [ B | C ] D (K)'), at = (v: string): Caret => ({ k: 'under', a: id(s, v), b: id(s, v) });
    const par = s.n[1].id;
    expect(growCaret(s, at('A'), 1)).toEqual({ k: 'under', a: id(s, 'A'), b: par });
    expect(growCaret(s, at('A'), -1)).toBeNull();
    // La bobine n'entre pas dans la branche.
    expect(growCaret(s, at('D'), 1)).toBeNull();
    // Au bord d'une branche, on passe sous tout le parallèle.
    expect(growCaret(s, at('B'), 1)).toEqual({ k: 'under', a: par, b: par });
    const c = growCaret(s, at('A'), 1)!;
    expect(show(add(s, 'no', 'E', growCaret(s, c, 1)!))).toBe('[ A [ B | C ] D | E ] (K)');
    expect(show(add(s, 'no', 'E', c))).toBe('[ A [ B | C ] | E ] D (K)');
  });
  it('élargit et réduit une branche existante', () => {
    const s = net('X [ A | B ] C (K)'), b = id(s, 'B');
    const r = widen(s, b, 1)!;
    expect(show(r)).toBe('X [ A C | B ] (K)');
    expect(widen(r, b, 1)).toBeNull();
    const l = widen(r, b, -1)!;
    expect(show(l)).toBe('[ X A C | B ] (K)');
    expect(show(narrow(l, b, 1)!)).toBe('[ X A | B ] C (K)');
    expect(show(narrow(narrow(l, b, 1)!, b, -1)!)).toBe('X [ A | B ] C (K)');
    expect(narrow(s, b, 1)).toBeNull();
    // Trois branches : seule celle que l'on élargit change.
    const t = net('[ A | B | D ] C (K)');
    expect(show(widen(t, id(t, 'D'), 1)!)).toBe('[ [ A | B ] C | D ] (K)');
    expect(show(narrow(widen(t, id(t, 'D'), 1)!, id(t, 'D'), 1)!)).toBe('[ A | B | D ] C (K)');
    expect(show(widen(t, id(t, 'A'), 1)!)).toBe('[ A | [ B | D ] C ] (K)');
    expect(widen(s, id(s, 'C'), 1)).toBeNull();
    expect(inBranch(s, b)).toBe(true);
    expect(inBranch(s, id(s, 'C'))).toBe(false);
  });
  it('supprime sans laisser de branche vide', () => {
    const s = net('X [ A | B ] C (K)'), b = removeItem(s, id(s, 'B'));
    expect(show(b.net)).toBe('X A C (K)');
    expect(b.at).toBeNull();
    const c = removeItem(s, id(s, 'C'));
    expect(show(c.net)).toBe('X [ A | B ] (K)');
    expect(show(add(c.net, 'nc', 'D', c.at))).toBe('X [ A | B ] /D (K)');
    // Un parallèle vidé de moitié rend ses branches au parallèle qui le contient.
    const t = net('[ [ A | B ] C | D ] (K)');
    expect(show(removeItem(t, id(t, 'C')).net)).toBe('[ A | B | D ] (K)');
    expect(show(removeItem(net('A'), 'inconnu').net)).toBe('A');
  });
  it('déplace un élément sans jamais passer après la bobine', () => {
    const s = net('A [ B | C ] D (K)');
    expect(show(moveItem(s, id(s, 'D'), -1)!)).toBe('A D [ B | C ] (K)');
    expect(moveItem(s, id(s, 'D'), 1)).toBeNull();
    expect(moveItem(s, id(s, 'A'), -1)).toBeNull();
    expect(moveItem(s, id(s, 'B'), 1)).toBeNull();
  });
  it('garde une ligne valide quel que soit l’enchaînement des gestes', () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const ok = (s: LadSer, top = true): boolean => (top || s.n.length > 0) && s.n.every((n) => n.k === 'it' || (n.n.length > 1 && n.n.every((b) => ok(b, false) && !(b.n.length === 1 && b.n[0].k === 'par'))));
    for (let run = 0; run < 40; run++) {
      let s = net('');
      for (let i = 0; i < 40; i++) {
        const all = [...items(s)], pick = all.length ? all[rnd(all.length)].id : null, ops: LadOp[] = ['no', 'nc', 'ton', 'out', 'set', 'cmp', 'mov'];
        const act = rnd(7), side = rnd(2) ? 1 : -1;
        if (act < 3) s = add(s, ops[rnd(ops.length)], `V${i}`, rnd(3) ? pick : null);
        else if (act === 3 && pick) { let c: Caret | null = { k: 'under', a: pick, b: pick }; if (rnd(2)) c = growCaret(s, c, side) ?? c; s = add(s, ops[rnd(3)], `V${i}`, c); }
        else if (act === 4 && pick) s = removeItem(s, pick).net;
        else if (act === 5 && pick) s = widen(s, pick, side) ?? s;
        else if (pick) s = (rnd(2) ? narrow(s, pick, side) : moveItem(s, pick, side)) ?? s;
        expect(ok(s), show(s)).toBe(true);
        expect(new Set([...items(s)].map((x) => x.id)).size).toBe([...items(s)].length);
      }
      // Quel que soit le résultat, il se traduit sans exception.
      compile({ parts: [{ k: 'lad', id: 'p', name: 'P', rungs: [{ id: 'r', net: s }] }] });
    }
  });
  it('dit quel champ reste à remplir', () => {
    expect(missing(newItem('ton', { v: 'T1' }))?.k).toBe('a');
    expect(missing(newItem('ctu', { v: 'C1', a: '10' }))).toBeUndefined();
    expect(missing(newItem('cmp', { a: 'IW64' }))?.k).toBe('b');
    expect(missing(newItem('not'))).toBeUndefined();
    const s = net('A');
    expect(findItem(s, s.n[0].id)?.v).toBe('A');
  });
});

/* ── GRAFCET ── */
const seqOf = (p: Part) => (p as { seq: SfcSeq }).seq;
const draw = (s: SfcSeq): string => s.map((n: SfcNode) => (n.k === 'step' ? String(n.n) : n.k === 'tr' ? n.c || 't' : n.k === 'go' ? `>${n.to}` : `${n.k === 'or' ? '(' : '{'}${n.b.map(draw).join(' | ')}${n.k === 'or' ? ')' : '}'}`)).join(' ');
const at = (s: SfcSeq, n: number) => [...steps(s)].find((x) => x.n === n)!.id;
const cond = (s: SfcSeq, c: string): string => { for (const n of s) { if (n.k === 'tr' && n.c === c) return n.id; if (n.k === 'or' || n.k === 'and') for (const b of n.b) { const r = cond(b, c); if (r) return r; } } return ''; };
const from = (...n: SfcNode[]) => seqOf(sfc('G', ...n));
const base = () => from(init(0), tr('a'), step(1), tr('b'), step(2), tr('c'), go(0));
const next = (s: SfcSeq) => stepper([{ k: 'sfc', id: 'p', name: 'G', seq: s }], 'p');
const seq = (e: Edit) => (e ? draw(e.seq) : null);

describe('modifier un GRAFCET', () => {
  it('ajoute une étape avec sa transition', () => {
    const s = base();
    expect(seq(nextStep(s, at(s, 1), 3))).toBe('0 a 1 t 3 b 2 c >0');
    expect(seq(nextStep(s, cond(s, 'b'), 3))).toBe('0 a 1 b 3 t 2 c >0');
    expect(seq(nextStep(s, cond(s, 'c'), 3))).toBe('0 a 1 b 2 c 3 t >0');
    expect(seq(nextStep(s, s[s.length - 1].id, 3))).toBe('0 a 1 b 2 c 3 t >0');
    const o = from(init(0));
    expect(seq(nextStep(o, at(o, 0), 1))).toBe('0 t 1');
    const p = from(init(0), tr('a'));
    expect(seq(nextStep(p, cond(p, 'a'), 1))).toBe('0 a 1');
    const n = nextStep(s, at(s, 1), 3)!;
    expect(n.sel).toBe(at(n.seq, 3));
  });
  it('ouvre un choix de séquence, puis y ajoute des branches', () => {
    const s = base(), a = addChoice(s, at(s, 1), next(s))!;
    expect(draw(a.seq)).toBe('0 a 1 (b | t 3 t) 2 c >0');
    expect(seq(addChoice(a.seq, at(a.seq, 1), next(a.seq)))).toBe('0 a 1 (b | t 3 t | t 4 t) 2 c >0');
    expect(seq(addChoice(a.seq, cond(a.seq, 'b'), next(a.seq)))).toBe('0 a 1 (b | t 4 t | t 3 t) 2 c >0');
    // Avant un renvoi, chaque branche a sa propre fin.
    expect(seq(addChoice(s, at(s, 2), next(s)))).toBe('0 a 1 b 2 (c >0 | t 3)');
    const e = from(init(0));
    expect(seq(addChoice(e, at(e, 0), next(e)))).toBe('0 (t 1 | t 2)');
    const p = from(init(0), tr('a'), both([step(1)], [step(2)]));
    expect(seq(addChoice(p, at(p, 1), next(p)))).toBe('0 a {1 (t 3 t | t 4 t) 5 | 2}');
  });
  it('met des séquences en simultané', () => {
    const s = base(), a = addParallel(s, at(s, 1), 3)!;
    expect(draw(a.seq)).toBe('0 a {1 | 3} b 2 c >0');
    expect(seq(addParallel(a.seq, at(a.seq, 1), 4))).toBe('0 a {1 | 4 | 3} b 2 c >0');
    expect(seq(addParallel(s, cond(s, 'a'), 3))).toBe('0 a {1 | 3} b 2 c >0');
    expect(addParallel(s, cond(s, 'c'), 3)).toBeNull();
    expect(flat(a.seq).links.map((l) => `${l.from.join('+')}>${l.to.join('+')}`)).toEqual(['0>1+3', '1+3>2', '2>0']);
  });
  it('renvoie à une étape, ou rejoint les autres branches', () => {
    const s = from(init(0), either([tr('a'), step(1)], [tr('b'), step(2)]));
    expect(seq(jump(s, at(s, 1), 0))).toBe('0 (a 1 t >0 | b 2)');
    const j = rejoin(s, at(s, 1), next(s))!;
    expect(draw(j.seq)).toBe('0 (a 1 t | b 2) 3');
    expect(seq(rejoin(j.seq, at(j.seq, 2), next(j.seq)))).toBe('0 (a 1 t | b 2 t) 3');
    const p = from(init(0), tr('a'), both([step(1)], [step(2)]));
    expect(jump(p, at(p, 1), 0)).toBeNull();
    expect(jump(s, at(s, 0), 0)).toBeNull();
    expect(rejoin(p, at(p, 1), next(p))).toBeNull();
    const b = base();
    expect(seq(jump(b, b[b.length - 1].id, 1))).toBe('0 a 1 b 2 c >1');
  });
  it('fait rejoindre une branche plus bas, puis plus haut', () => {
    const s = from(init(0), either([tr('a')], [tr('d')]), step(1), tr('b'), step(2), tr('c'), go(0)), d = cond(s, 'd');
    const l = lower(s, d)!;
    expect(draw(l.seq)).toBe('0 (a 1 b | d) 2 c >0');
    const m = lower(l.seq, d)!;
    expect(draw(m.seq)).toBe('0 (a 1 b 2 c | d) >0');
    expect(lower(m.seq, d)).toBeNull();
    expect(seq(raise(m.seq, d))).toBe('0 (a 1 b | d) 2 c >0');
    expect(seq(raise(l.seq, d))).toBe(draw(s));
    expect(raise(s, d)).toBeNull();
    const p = from(init(0), tr('a'), both([step(1)], [step(3)]), tr('b'), step(2), tr('c'), go(0));
    const q = lower(p, at(p, 3))!;
    expect(draw(q.seq)).toBe('0 a {1 b 2 | 3} c >0');
    expect(seq(raise(q.seq, at(q.seq, 3)))).toBe(draw(p));
    // Trois branches : les deux autres continuent ensemble.
    const t = from(init(0), either([tr('a')], [tr('d')], [tr('e')]), step(1), tr('b'), step(2));
    expect(seq(lower(t, cond(t, 'e')))).toBe('0 ((a | d) 1 b | e) 2');
  });
  it('supprime en gardant l’alternance', () => {
    const s = base();
    expect(seq(removeNode(s, at(s, 1)))).toBe('0 a 2 c >0');
    expect(seq(removeNode(s, at(s, 0)))).toBe('1 b 2 c >0');
    expect(seq(removeNode(s, at(s, 2)))).toBe('0 a 1 b >0');
    expect(removeNode(s, cond(s, 'b'))).toBeNull();
    expect(seq(removeNode(s, cond(s, 'c')))).toBe('0 a 1 b 2');
    expect(seq(removeNode(s, s[s.length - 1].id))).toBe('0 a 1 b 2 c');
    const o = from(init(0), either([tr('a'), step(1), tr('x')], [tr('b')]), step(2));
    expect(seq(removeNode(o, at(o, 1)))).toBe('0 (a | b) 2');
    expect(seq(removeNode(o, cond(o, 'b')))).toBe('0 a 1 x 2');
    expect(seq(removeBranch(o, at(o, 1)))).toBe('0 b 2');
    expect(removeNode(o, at(o, 0))).toBeNull();
    const p = from(init(0), tr('a'), both([step(1)], [step(3), tr('m'), step(4)]), tr('b'), step(2));
    expect(seq(removeNode(p, at(p, 1)))).toBe('0 a 3 m 4 b 2');
    expect(seq(removeNode(p, at(p, 4)))).toBe('0 a {1 | 3} b 2');
    // La branche qui reste était ouverte : une transition la relie à la suite. Si elle s'en va ailleurs, la suite serait perdue : on refuse.
    const q = from(init(0), either([tr('a'), step(1)], [tr('b')]), step(2));
    expect(seq(removeNode(q, cond(q, 'b')))).toBe('0 a 1 t 2');
    const r = from(init(0), either([tr('a'), go(0)], [tr('b')]), step(2));
    expect(removeNode(r, cond(r, 'b'))).toBeNull();
    expect(seq(removeNode(r, cond(r, 'a')))).toBe('0 b 2');
    const one = from(init(0), tr('a'), go(0));
    expect(removeNode(one, at(one, 0))).toBeNull();
  });
  it('garde l’alternance quel que soit l’enchaînement des gestes', () => {
    let seed = 11;
    const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const isS = (n: SfcNode) => n.k === 'step' || n.k === 'and';
    /** `want` : ce par quoi la suite commence. */
    const ok = (s: SfcSeq, want: 'S' | 'T'): boolean => s.length > 0 && s.every((n, i) => (n.k === 'go' ? i === s.length - 1 && i > 0 && !isS(s[i - 1]) : isS(n) === ((i % 2 === 0) === (want === 'S'))) && (n.k === 'or' ? n.b.length > 1 && n.b.every((b) => ok(b, 'T')) : n.k !== 'and' || (n.b.length > 1 && n.b.every((b) => ok(b, 'S') && isS(b[b.length - 1])))));
    const ids = (s: SfcSeq): string[] => s.flatMap((n) => [n.id, ...(n.k === 'or' || n.k === 'and' ? n.b.flatMap(ids) : [])]);
    for (let run = 0; run < 60; run++) {
      let s = seqOf(newGrafcet([], 'G'));
      for (let i = 0; i < 40; i++) {
        const all = ids(s), pick = all[rnd(all.length)], n = next(s);
        const e = [() => nextStep(s, pick, n()), () => addChoice(s, pick, n), () => addParallel(s, pick, n()), () => jump(s, pick, 0), () => rejoin(s, pick, n), () => lower(s, pick), () => raise(s, pick), () => removeNode(s, pick), () => removeBranch(s, pick)][rnd(9)]();
        if (!e) continue;
        s = e.seq;
        expect(ok(s, 'S'), draw(s)).toBe(true);
        if (e.sel) expect(ids(s)).toContain(e.sel);
        const l = [...steps(s)].map((x) => x.n);
        expect(new Set(l).size).toBe(l.length);
      }
      // Une transition a toujours une étape avant elle.
      expect(flat(s).faults.filter((f) => /avant/.test(f.msg))).toEqual([]);
    }
  });
  it('numérote les GRAFCET suivants par dizaines, et change un numéro partout', () => {
    const a = sfc('A', init(0, [on('Q0.0', 'X11')]), tr('3s/X0 . I0.0'), step(1, [set('M10.0')]), tr('X11 . [X1.T >= 2s]'), go(0)), b = newGrafcet([a], 'B');
    expect(draw(seqOf(b))).toBe('10 t 11 t >10');
    expect(stepper([a, b], a.id)()).toBe(2);
    const l = lad('L', rung('X1 {IF X1.T > 500ms} (Q0.1)')), [a2, , l2] = renumber([a, b, l], new Map([[1, 5], [11, 21], [0, 1]]));
    const s2 = seqOf(a2);
    expect(draw(s2)).toBe('1 3s/X1 . I0.0 5 X21 . [X5.T >= 2s] >1');
    expect([...steps(s2)][0].acts[0].if).toBe('X21');
    const it2 = [...items((l2 as { rungs: { net: LadSer }[] }).rungs[0].net)];
    expect(it2.map((x) => x.v ?? `${x.a} ${x.f} ${x.b}`)).toEqual(['X5', 'X5.T > 500ms', 'Q0.1']);
    expect(compile(program('A1', [a, b, l])).faults.map((f) => f.msg)).toEqual(['Réceptivité à compléter', 'Réceptivité à compléter']);
  });
});
