import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Board, BARE } from '../src/ino/board';
import { build, natives } from '../src/ino/sketch';
import { Vm } from '../src/ino/vm';
import { init, go, lad, on, program, rung, sfc, step, tr } from '../src/plc/build';
import { contextOf, type Ctx } from '../src/plc/context';
import { ascii, inoText, pinCode } from '../src/plc/ino';
import { Machine } from '../src/plc/machine';
import type { Part, Program } from '../src/plc/types';
import { bench } from './bench';
import { dice, randomParts, UNO } from './random';

const board = bench({ A1: ['mcu-uno', {}] }).p;
const ctx = (parts: Part[], vars: Program['vars'] = {}): Ctx => { const p = { ...board, progs: [program('A1', parts, vars)] }; return contextOf(p, p.progs[0]); };
const PIN: Record<string, number> = Object.fromEntries([...Array.from({ length: 14 }, (_, i) => [`D${i}`, i]), ...Array.from({ length: 6 }, (_, i) => [`A${i}`, 14 + i])]);
const gpp = spawnSync('g++', ['--version']).status === 0;

/** Compile des croquis, les fait tourner cycle après cycle, et rend l'état des broches et des mémoires. */
function native(jobs: { text: string; feed: [pin: number, v: number][][] }[]): string[][] {
  const dir = mkdtempSync(join(tmpdir(), 'croquis-'));
  try {
    const units = jobs.map(({ text }, i) => {
      const mem = [...text.matchAll(/^(bool|int16_t|float) (m_\w+) = /gm)];
      return `namespace p${i} {\n${text}\nvoid dump() { ${mem.map(([, t, n]) => `printf(" ${t === 'float' ? '%.9g' : '%d'}", ${t === 'float' ? `(double)${n}` : n});`).join(' ')} }\n}\n`;
    });
    writeFileSync(join(dir, 'main.cpp'), `#include "Arduino.h"\nPin board[32];\nuint32_t clock_ms;\n${units.join('')}
struct Job { void (*setup)(); void (*loop)(); void (*dump)(); };
Job jobs[] = {${jobs.map((_, i) => `{p${i}::setup, p${i}::loop, p${i}::dump}`).join(', ')}};
int main() {
  int job, scans, n, pin, v;
  while (scanf("%d %d", &job, &scans) == 2) {
    memset(board, 0, sizeof board); clock_ms = 0; jobs[job].setup();
    for (int s = 0; s < scans; s++) {
      if (scanf("%d", &n) != 1) return 1;
      while (n--) { if (scanf("%d %d", &pin, &v) != 2) return 1; board[pin].level = v; }
      for (int k = 0; k < 10; k++) { clock_ms++; jobs[job].loop(); }
      for (int k = 0; k < 20; k++) printf("%d ", board[k].mode == OUTPUT ? board[k].value : -board[k].mode - 1);
      jobs[job].dump(); printf("\\n");
    }
  }
}`);
    const out = spawnSync('g++', ['-std=gnu++17', '-O0', '-fwrapv', '-Wall', '-Werror', '-Wno-unused', '-Wno-tautological-compare', '-Wno-div-by-zero', '-I', fileURLToPath(new URL('./arduino', import.meta.url)), '-o', join(dir, 'a.out'), join(dir, 'main.cpp')], { encoding: 'utf8' });
    if (out.status) throw new Error(out.stderr.slice(0, 3000));
    const lines = execFileSync(join(dir, 'a.out'), { input: jobs.map((j, i) => `${i} ${j.feed.length}\n${j.feed.map((f) => `${f.length} ${f.flat().join(' ')}`).join('\n')}\n`).join(''), encoding: 'utf8', maxBuffer: 2 ** 28 }).split('\n');
    let at = 0;
    return jobs.map((j) => { const l = lines.slice(at, at + j.feed.length); at += j.feed.length; return l; });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
/** Le même programme dans la simulation, avec les mêmes entrées ; `d` : hasard des entrées. */
function expected(c: Ctx, seed: number, scans: number) {
  const m = new Machine(c.code), d = dice(seed), text = inoText(c, 'Essai', '01/01/2026'), feed: [number, number][][] = [], want: string[] = [];
  const pins = [...text.matchAll(/^const uint8_t pin_\w+ = (\w+);/gm)].map(([, p]) => (p.startsWith('A') ? p : `D${p}`)), mode = new Map(pins.map((p) => [p, new RegExp(`pinMode\\(${/ pin_\w+(?= = )/.exec(text.split('\n').find((l) => l.endsWith(`= ${pinCode(p)};`) || l.includes(`= ${pinCode(p)}; `))!)![0].trim()}, (\\w+)\\)`).exec(text)?.[1] ?? 'INPUT']));
  const ins = pins.filter((p) => mode.get(p) !== 'OUTPUT'), level = new Map(ins.map((p) => [p, 0])), mem = [...text.matchAll(/^(?:bool|int16_t|float) m_(\w+) = /gm)].map(([, n]) => n.replace(/^M(\d+)_/, 'M$1.')), num = new Set([...text.matchAll(/analogRead\(pin_(\w+)\)/g)].map(([, n]) => n)), pwm = new Set([...text.matchAll(/analogWrite\(pin_(\w+),/g)].map(([, n]) => n));
  for (let i = 1; i <= scans; i++) {
    const f: [number, number][] = [];
    for (const p of ins) if (d.p(0.08)) { const v = num.has(p) ? d.of([0, 1, 5, 300, 512, 1023]) : 1 - level.get(p)!; level.set(p, v); f.push([PIN[p], v]); }
    for (const [p, v] of level) { m.set(`${p}:n`, v); m.set(p, mode.get(p) === 'INPUT_PULLUP' ? Number(!v) : Number(v > 0)); }
    m.scan(i * 10);
    if (!Number.isFinite(m.get('MD200'))) break;
    feed.push(f);
    const out = Array.from({ length: 20 }, () => -1);
    for (const p of pins) out[PIN[p]] = mode.get(p) !== 'OUTPUT' ? (mode.get(p) === 'INPUT_PULLUP' ? -3 : -1) : pwm.has(p) ? m.get(`${p}:n`) : m.get(p) * 255;
    want.push(`${out.join(' ')}  ${mem.map((a) => (/^MD/.test(a) ? Number(m.get(a).toPrecision(9)) : m.get(a))).join(' ')}`.trim());
  }
  return { text, feed, want };
}
const tidy = (l: string) => l.trim().replace(/-?\d+(?:\.\d+)?(?:e[-+]\d+)?/g, (x) => String(Number(x)));

describe('export Arduino', () => {
  it('noms et broches', () => {
    expect(['Départ cycle', 'Œuf n°2', '__x__', 'été', '漢'].map(ascii)).toEqual(['Depart_cycle', 'OEuf_n_2', 'x', 'ete', '']);
    expect(['D13', 'GPIO4', 'A0'].map(pinCode)).toEqual(['13', '4', 'A0']);
  });
  it('un croquis lisible', () => {
    const t = inoText(ctx([sfc('Cycle', init(0, [], 'Attente'), tr('D2'), step(1, [on('D13')], { label: 'Éclairé' }), tr('5s/X1'), go(0)), lad('Voyants', rung('/D13 M0.5 (D12)', 'Clignote au repos'))], { D2: { n: 'S1', c: 'Départ', up: true }, D13: { n: 'H1' } }), 'Essai', '01/01/2026');
    expect(t).toContain('pinMode(pin_S1, INPUT_PULLUP);');
    expect(t).toContain('e_S1 = digitalRead(pin_S1) == LOW;');
    expect(t).toMatch(/s_H1 = etape_1;/);
  });
  it.each([0, 10, 20, 30, 40, 50])('exécutés ici, les croquis font ce que montre la simulation (%i et suivants)', (from) => {
    for (let i = from; i < from + 10; i++) {
      const j = expected(ctx(randomParts(dice(i + 1), UNO), i % 2 ? { D3: { up: true } } : {}), i + 1, 200), { errors, notes, code } = build(j.text, 'uno');
      expect([...errors, ...notes], `programme ${i + 1}`).toEqual([]);
      const level: number[] = Array.from({ length: 20 }, () => 0), b = new Board('uno', { ...BARE, level: (n) => level[n], volts: (n) => level[n] / 1023 }), m = new Vm(code!, natives, b), at = new Map(code!.globals.map((g) => [g.n, g])), mem = [...j.text.matchAll(/^(?:bool|int16_t|float) (m_\w+) = /gm)].map(([, n]) => at.get(n)!);
      const run = (ms: number) => { do { b.settle(m); m.run(ms * 1000); } while (m.sync); };
      j.want.forEach((w, k) => {
        for (const [p, v] of j.feed[k]) level[p] = v;
        run(k * 10 + 15);
        expect(m.fault).toBeUndefined();
        const pins = level.map((_, p) => { const q = b.ports.get(p); return !q || q.m === 'in' ? -1 : q.m === 'up' ? -3 : Math.round(q.v * 255); }), got = tidy(`${pins.join(' ')}  ${mem.map((g) => { const v = m.get(g.t.k === 'num' ? g.t.r : 0, g.a); return Number.isInteger(v) ? Number(v) : Number(Number(v).toPrecision(9)); }).join(' ')}`);
        if (got !== tidy(w)) throw new Error(`programme ${i + 1}, cycle ${k + 1}\n${got}\n${tidy(w)}\n${j.text}`);
      });
    }
  });
  it.skipIf(!gpp)('compilés pour de vrai, les croquis font ce que montre la simulation', { timeout: 60000 }, () => {
    const jobs = Array.from({ length: 40 }, (_, i) => expected(ctx(randomParts(dice(i + 1), UNO), i % 2 ? { D3: { up: true } } : {}), i + 1, 300)), got = native(jobs);
    jobs.forEach((j, i) => j.want.forEach((w, k) => { const a = tidy(got[i][k]), b = tidy(w); if (a !== b) throw new Error(`programme ${i + 1}, cycle ${k + 1}\n${a}\n${b}\n${j.text}`); }));
  });
});
