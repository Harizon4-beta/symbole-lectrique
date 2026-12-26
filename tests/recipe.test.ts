import fs from 'node:fs';
import { expect, test } from 'vitest';
import { macroText } from '../src/export/swmacro';
import { makeEngine } from './helpers/build';
import { PARTS } from './helpers/parts';

const only = process.env.PART?.split(','), names = Object.keys(PARTS).filter(p => !only || only.includes(p));
test.each(names)('la recette de « %s » redonne la même pièce, et sa macro est lisible par VBA', async name => {
  const E = await makeEngine(); const f = PARTS[name](E); await E.prepare(f); const r = E.rebuild(f); expect(r.feats.filter(x => x.error)).toEqual([]);
  const R = E.recipe(); if (process.env.SHOW) console.log(R.steps.map(s => `${s.id.padEnd(8)} ${s.k.padEnd(9)} ${s.vol.toFixed(3)} ${s.name}`).join('\n') + '\n' + R.notes.join('\n'));
  expect(R.notes.filter(n => /non reprise|à la main/.test(n))).toEqual([]); const last = R.steps.at(-1)!;
  // sans filetage, la dernière étape est la pièce elle-même
  const m = E.mass(); if (!f.some(x => x.type === 'thread')) { expect(last.vol).toBeCloseTo(m.volume, 3); expect(Math.hypot(...last.com.map((v, i) => v - m.c[i]))).toBeLessThan(1e-4); } else expect(Math.abs(last.vol / m.volume - 1)).toBeLessThan(0.15);
  const t = macroText(name, R); if (process.env.MACRO_OUT) fs.writeFileSync(`${process.env.MACRO_OUT}/${name}.bas`, t);
  expect(t).toMatch(/^[\x20-\x7e\r\n]*$/); const lines = t.split('\r\n'); expect(Math.max(...lines.map(l => l.length))).toBeLessThan(1000);
  for (const s of t.split(/\r\nEnd (?:Sub|Function)/)) expect(s.length).toBeLessThan(60000);
}, 60000);
