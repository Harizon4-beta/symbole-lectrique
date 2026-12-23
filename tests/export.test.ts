import { describe, expect, it } from 'vitest';
import { programFiles } from '../src/export/program';
import type { Project } from '../src/model/types';
import { lad, program, rung } from '../src/plc/build';
import { readPrograms } from '../src/plc/read';
import { TEMPLATES } from '../src/templates';
import { s7Grafcet, s7Ladder } from '../src/templates/programs';

const copy = <T>(x: T) => JSON.parse(JSON.stringify(x)) as T;
/** Le même projet, dont le premier programme est remplacé. */
const withProgs = (p: Project, ...progs: unknown[]) => ({ ...p, progs }) as Project;

describe('fichiers tirés des programmes', () => {
  it('automate : source SCL et table des variables', () => {
    const l = programFiles(s7Ladder());
    expect(l.map((f) => [f.t, f.name, f.type])).toEqual([
      ['Programme de A1', 'convoyeur-s7-1200-a1.scl', 'application/octet-stream'],
      ['Variables de A1', 'convoyeur-s7-1200-a1-variables.xml', 'text/xml'],
    ]);
    // La source nomme le fichier des variables, qui s'importe en premier.
    expect(l[0].text!()).toContain('convoyeur-s7-1200-a1-variables.xml');
    expect(l[1].text!()).toContain("addr='%I0.2'>S2</Tag>");
  });
  it('carte : croquis tiré du Ladder, ou code écrit à la main', () => {
    const p = TEMPLATES.find((t) => t.id === 'arduino')!.make();
    const [a] = programFiles(withProgs(p, program('A1', [lad('Main', rung('D2 (D13)'))])));
    expect(a).toMatchObject({ t: 'Programme de A1', d: 'Croquis pour l’IDE Arduino (.ino)' });
    expect(a.name).toMatch(/-a1\.ino$/);
    expect(a.text!()).toContain('void loop() {');
    expect(a.text!()).toContain('« Arduino UNO »');
    const [b] = programFiles(withProgs(p, { id: 'g', dev: 'A1', vars: {}, parts: [{ k: 'code', id: 'c', name: 'Code', text: 'void setup() {}\nvoid loop() {}\n' }] }));
    expect(b.text!()).toBe('void setup() {}\nvoid loop() {}\n');
  });
  it('un programme vide ou en erreur ne s’exporte pas, et dit pourquoi', () => {
    const p = s7Ladder(), [bad, ...more] = programFiles(withProgs(p, program('A1', [lad('Main', rung('I0.0 I77.0 (Q0.0)'), rung('I0.1 {TON T1 zz} (Q0.1)'))])));
    expect(more).toEqual([]);
    expect(bad.text).toBeUndefined();
    expect(bad.d).toMatch(/^\d erreurs? à corriger avant l’export$/);
    expect(bad.at.id).toBeTruthy();
    const [none] = programFiles(withProgs(p, program('A1', [lad('Main', rung(''))])));
    expect(none.text).toBeUndefined();
    expect(none.d).toMatch(/vide|erreur/);
    // Appareil retiré du schéma : rien à exporter.
    expect(programFiles(withProgs(p, program('A9', [lad('Main', rung('I0.0 (Q0.0)'))])))).toEqual([]);
  });
});

describe('programmes relus dans un fichier projet', () => {
  it('un programme intact se relit tel quel', () => {
    for (const p of [s7Ladder(), s7Grafcet()]) expect(readPrograms(copy(p.progs))).toEqual(p.progs);
    const code = [{ id: 'g', dev: 'A1', vars: { D2: { n: 'S1', up: true } }, parts: [{ k: 'code', id: 'c', name: 'Code', text: 'void setup() {}' }] }];
    expect(readPrograms(copy(code))).toEqual(code);
  });
  it('un programme abîmé est écarté sans toucher aux autres', () => {
    const [good] = copy(s7Ladder().progs!), other = { ...copy(good), id: 'autre' };
    type Loose = Record<string, any>;
    const broken: ((g: Loose) => unknown)[] = [
      () => null, () => 'x', (g) => ({ ...g, id: 3 }), (g) => ({ ...g, dev: undefined }), (g) => ({ ...g, parts: [] }), (g) => ({ ...g, parts: {} }), (g) => ({ ...g, parts: [{ ...g.parts[0], k: 'fbd' }] }),
      (g) => { g.parts[0].rungs[0].net = null; return g; }, (g) => { g.parts[0].rungs[1].net.n[0].op = 'xor'; return g; }, (g) => { g.parts[0].rungs[0].net.n[0].n = 4; return g; }, (g) => { g.parts[0].rungs[2].net.n[1].v = { a: 1 }; return g; },
      (g) => ({ ...g, parts: [g.parts[0], g.parts[0]] }), (g) => ({ ...g, parts: [{ k: 'sfc', id: 's', name: 'G', seq: [{ k: 'step', id: 'a', n: -1, acts: [] }] }] }), (g) => ({ ...g, parts: [{ k: 'sfc', id: 's', name: 'G', seq: [{ k: 'or', id: 'a', b: [[{ k: 'saut' }]] }] }] }),
    ];
    broken.forEach((f, i) => expect(readPrograms([f({ ...copy(good), id: `b${i}` }), other]).map((g) => g.id), `cas ${i}`).toEqual(['autre']));
    expect(readPrograms([good, copy(good)])).toHaveLength(1);
    for (const x of [undefined, null, {}, 'progs', 4]) expect(readPrograms(x)).toEqual([]);
  });
  it('les précisions illisibles d’une variable sont oubliées', () => {
    const [g] = copy(s7Ladder().progs!);
    expect(readPrograms([{ ...g, vars: { 'I0.0': { n: 5 }, 'I0.1': { n: 'Arret', zz: 1, up: 'oui' }, 'I0.2': null } }])[0].vars).toEqual({ 'I0.1': { n: 'Arret' } });
    expect(readPrograms([{ ...g, vars: undefined }])[0].vars).toEqual({});
  });
});
