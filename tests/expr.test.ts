import { describe, expect, it } from 'vitest';
import { address, duration, durText, kindOf, normal, parseCond, parseNum, shown, write, type Names } from '../src/plc/expr';

const list: Record<string, string> = { S1: 'I0.0', S2: 'I0.1', KM1: 'Q0.0', Niveau: 'IW64', Tempo: 'T1', ETAT: 'M10.0' };
const names: Names = { find: (n) => Object.entries(list).find(([k]) => k.toUpperCase() === n.toUpperCase())?.[1], name: (a) => Object.entries(list).find(([, v]) => v === a)?.[0] };
const cond = (s: string) => { const p = parseCond(s, names); return p.err ? `! ${p.err}` : p.x ? write(p.x) : ''; };

describe('Expressions des programmes', () => {
  it('reconnaît les adresses, sous toutes leurs écritures', () => {
    for (const [s, a] of [['I0.0', 'I0.0'], ['%i0.0', 'I0.0'], ['E0.5', 'I0.5'], ['A1.1', 'Q1.1'], ['%IW64', 'IW64'], ['EW64', 'IW64'], ['MD200', 'MD200'], ['m10.7', 'M10.7'], ['T01', 'T1'], ['T1.Q', 'T1'], ['T1.et', 'T1.ET'], ['C2.CV', 'C2.CV'], ['X12', 'X12'], ['X2.T', 'X2.T'], ['GPIO04', 'GPIO4'], ['d13', 'D13'], ['A0', 'A0']]) expect(address(s), s).toBe(a);
    for (const s of ['I0.8', 'S1', 'X1.Q', 'T1.CV', 'IWD', '', 'IW', 'ID0', 'QD4', 'I5000.0']) expect(address(s), s).toBeUndefined();
    expect(['I0.0', 'IW64', 'MD10', 'T1', 'T1.ET', 'C1', 'X1', 'X1.T', 'C1.CV'].map((a) => kindOf(a))).toEqual(['bool', 'int', 'real', 'bool', 'time', 'bool', 'bool', 'time', 'int']);
    expect(kindOf('C1', true)).toBe('int');
    expect(kindOf('A0', true)).toBe('int');
  });
  it('lit et écrit les durées', () => {
    for (const [s, ms] of [['3s', 3000], ['1,5 s', 1500], ['500ms', 500], ['T#500ms', 500], ['1min30s', 90000], ['2 h', 7200000], ['1h 5min', 3900000], ['10mn', 600000]] as const) expect(duration(s), s).toBe(ms);
    for (const s of ['3', 's', '3x', '3 sx', '']) expect(duration(s), s).toBeUndefined();
    for (const ms of [0, 1, 999, 1000, 1500, 59999, 60000, 61500, 90000, 3600000, 3661000, 86400000, 5400000, 3600500]) expect(duration(durText(ms)), durText(ms)).toBe(ms);
  });
  it('lit les réceptivités du GRAFCET', () => {
    for (const [s, r] of [
      ['S1', 'I0.0'], ['s1 . s2', 'I0.0 . I0.1'], ['S1·/S2', 'I0.0 . /I0.1'], ['S1 et non S2', 'I0.0 . /I0.1'], ['S1 AND NOT S2 OR KM1', 'I0.0 . /I0.1 + Q0.0'], ['S1.(S2+KM1)', 'I0.0 . (I0.1 + Q0.0)'], ['/(S1+S2)', '/(I0.0 + I0.1)'],
      ['↑S1', '↑I0.0'], ['fm S1', '↑I0.0'], ['↓(S1.S2)', '↓(I0.0 . I0.1)'], ['3s/X2', '3s/X2'], ['5s/X10.S1', '5s/X10 . I0.0'], ['t/X2/3s', '3s/X2'], ['t / 2 / 3s', '3s/X2'], ['3s/S1/2s', '3s/I0.0/2s'], ['S1/2s', 'I0.0/2s'],
      ['[C1 >= 3]', '[C1 >= 3]'], ['C1>=3', '[C1 >= 3]'], ['C1 ≥ 3 . S1', '[C1 >= 3] . I0.0'], ['[Niveau > 1000]', '[IW64 > 1000]'], ['X2.T >= 5s', '[X2.T >= 5s]'], ['[C1 + 1 = MW100 * 2]', '[C1 + 1 = MW100 * 2]'], ['=1', '=1'], ['1', '=1'], ['vrai', '=1'],
      ['Tempo', 'T1'], ['Tempo.ET > 2s', '[T1.ET > 2s]'], ['Etat', 'M10.0'], ['S1 & S2 | KM1', 'I0.0 . I0.1 + Q0.0'], ['', ''], ['  ', ''], ['%I0.3', 'I0.3'], ['I0.3.I0.4', 'I0.3 . I0.4'], ['X1.X2', 'X1 . X2'], ['//S1', 'I0.0'],
    ]) expect(cond(s), s).toBe(r);
  });
  it('explique les erreurs', () => {
    for (const [s, r] of [
      ['S9', /« S9 » n’est pas une variable/], ['S1 S2', /signe entre deux variables/], ['S1 .', /pas terminée/], ['(S1', /parenthèse fermante/], ['S1)', /fermante en trop/], ['[C1 >= 3', /crochet fermant/], ['Niveau', /est un nombre/], ['3s', /3s\/X2/], ['S1 > 3', /est un bit/],
      ['C1 >= 3s', /durée/], ['. S1', /ne peut pas commencer/], ['S1 # S2', /Caractère inattendu/], ['C1 - 1 >= 3', /entre crochets/], ['[C1 / 0 > 1]', /Division/], ['S1 + + S2', /attendue avant/],
    ] as const) expect(cond(s), s).toMatch(r);
  });
  it('réécrit une saisie sans la changer', () => {
    for (const s of ['I0.0 . /I0.1 + Q0.0', '3s/X2', '[C1 >= 3] . I0.0', '↑(I0.0 + I0.1)', '/I0.0 . (I0.1 + /Q0.0)', '=1', '2s/(I0.0 . I0.1)/500ms', '[MD20 > 2,5]', '[(MW100 + 1) * 2 = 8]', '[MW100 - (MW102 - 1) = 8]']) {
      expect(write(parseCond(s).x!), s).toBe(s);
      const seen = shown(s, names);
      expect(normal(seen, names), seen).toBe(s);
    }
    expect(shown('T1 + [T1.ET > 2s]', names)).toBe('Tempo + [Tempo.ET > 2s]');
    expect(shown('S1 . . S2', names)).toBe('S1 . . S2');
  });
  it('distingue les nombres des conditions', () => {
    const n = (s: string) => { const p = parseNum(s, names); return p.err ? `! ${p.err}` : write(p.x!); };
    expect(n('Niveau * 2 + 1')).toBe('IW64 * 2 + 1');
    expect(n('-5')).toBe('-5');
    expect(n('1,5')).toBe('1,5');
    expect(n('5s')).toBe('5s');
    expect(n('C1')).toBe('C1');
    expect(n('MW100 mod 3')).toBe('MW100 mod 3');
    expect(n('S1')).toMatch(/est un bit/);
    expect(n('S1 + 1')).toMatch(/est un bit/);
  });
});
