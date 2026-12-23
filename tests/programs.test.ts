import { describe, expect, it } from 'vitest';
import { check } from '../src/model/devices';
import type { Project } from '../src/model/types';
import { Engine } from '../src/sim/engine';
import { programIssues } from '../src/plc/context';
import { s7Grafcet, s7Ladder } from '../src/templates/programs';

/** Un modèle en marche : organes désignés par leur repère, temps en secondes. */
function run(p: Project) {
  const e = new Engine(p), all = p.folios.flatMap((f) => f.syms), id = (tag: string, def = '') => all.find((s) => s.tag === tag && s.def.startsWith(def))!.id, prog = p.progs![0].id;
  let t = 0;
  return {
    e, get: (a: string) => e.frame.progs.get(prog)!.get(a),
    wait(s: number) { for (const end = t + s * 1000; t < end;) e.step((t = Math.min(end, t + 50))); },
    until(ok: () => boolean, max = 20) { for (const end = t + max * 1000; t < end && !ok();) e.step((t += 50)); return ok(); },
    press(tag: string, def = '') { e.press(id(tag, def)); }, release(tag: string, def = '') { e.release(id(tag, def)); },
    tap(tag: string, def = '') { e.press(id(tag, def)); this.wait(0.1); e.release(id(tag, def)); this.wait(0.1); },
    lit: (tag: string, def = '') => !!e.frame.lit.get(id(tag, def)), motor: (tag: string) => e.frame.motors.get(id(tag))?.dir ?? 0, out: (tag: string) => e.frame.moves.get(id(tag)) ?? 0,
  };
}

describe('modèles S7-1200', () => {
  it('schémas et programmes sans défaut', () => {
    for (const p of [s7Ladder(), s7Grafcet()]) {
      expect(check(p)).toEqual([]);
      expect(programIssues(p)).toEqual([]);
    }
  });
  it('convoyeur : marche, arrêts, comptage et fin de lot', () => {
    const r = run(s7Ladder()), on = () => r.motor('M1') !== 0;
    r.wait(0.3); expect(on()).toBe(false); expect(r.lit('H2')).toBe(false);
    r.tap('S2'); expect(on()).toBe(true); expect(r.lit('H1')).toBe(true);
    r.tap('S1'); expect(on()).toBe(false);
    r.tap('S2');
    const piece = () => { r.tap('B1'); r.tap('B1'); }; // une pièce coupe le faisceau, puis le libère
    for (let i = 0; i < 4; i++) piece();
    r.wait(2.5); expect(on()).toBe(true); expect(r.get('C1.CV')).toBe(4);
    piece(); r.wait(1); expect(on()).toBe(true); r.wait(1.5); expect(on()).toBe(false);
    r.tap('S2'); expect(on()).toBe(true); expect(r.get('C1.CV')).toBe(0);
    // Arrêt d'urgence verrouillé : tout s'arrête et le défaut clignote jusqu'au déverrouillage.
    r.press('S0'); r.wait(0.2); expect(on()).toBe(false);
    expect(r.until(() => r.lit('H2'), 2)).toBe(false); // l'arrêt d'urgence coupe aussi le commun des sorties
    expect(r.until(() => !!r.get('Q0.2'), 2)).toBe(true); expect(r.until(() => !r.get('Q0.2'), 2)).toBe(true);
    r.press('S0'); r.wait(0.2); expect(on()).toBe(false);
    r.tap('S2'); expect(on()).toBe(true);
    // Disjoncteur moteur ouvert : le voyant clignote vraiment.
    r.press('Q1', 'q-gv'); r.wait(0.2); expect(on()).toBe(false); expect(r.until(() => r.lit('H2'), 2)).toBe(true);
  });
  it('perçage : cycle complet des deux vérins', () => {
    const r = run(s7Grafcet()), x = () => [0, 1, 2, 3, 4, 5].filter((n) => r.get(`X${n}`)).join(), seen: string[] = [];
    r.wait(0.3); expect(x()).toBe('0');
    r.tap('S1');
    expect(r.until(() => { if (seen[seen.length - 1] !== x()) seen.push(x()); return seen.length > 2 && x() === '0'; }, 40)).toBe(true);
    expect(seen).toEqual(['1', '2', '3', '4', '5', '0']);
    expect(Math.max(r.out('A2'), r.out('A3'))).toBeLessThan(0.03);
    // Arrêt d'urgence pendant la descente : les sorties sont coupées, les vérins finissent leur course sans repartir.
    r.tap('S1'); expect(r.until(() => x() === '2')).toBe(true);
    r.press('S0'); r.wait(0.1); expect(r.lit('YV3', 'y-dist')).toBe(false);
  });
});
