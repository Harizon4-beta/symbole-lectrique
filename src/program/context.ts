import { useMemo } from 'react';
import type { Project } from '../model/types';
import { buildNetlist } from '../model/netlist';
import { checkProgram, cites, type Cite, type ProgIssue } from '../plc/cite';
import { compile, steps, type Code } from '../plc/compile';
import { isBit, isPin, isWord, type Names } from '../plc/expr';
import { deviceFor, devices, namesOf, variables, wiring, type Device, type VarInfo, type Wired } from '../plc/io';
import { ALWAYS, CLOCK, FIRST, isSystem, NEVER } from '../plc/machine';
import type { Want } from '../plc/ladder';
import type { Program } from '../plc/types';

/** Tout ce que l'éditeur d'un programme a besoin de savoir sur lui, sur son appareil et sur le câblage. */
export interface Ctx { p: Project; prog: Program; dev?: Device; vars: VarInfo[]; names: Names; code: Code; cites: Map<string, Cite[]>; issues: ProgIssue[] }
/** Appareils du projet et ce qui leur est raccordé. */
export function useDevices(p: Project) {
  const { folios, custom } = p;
  return useMemo(() => { const list = devices(p), net = buildNetlist(p), done = new Map<Device, Map<string, Wired>>(); return { list, wires: (d: Device) => { let w = done.get(d); if (!w) { w = wiring(net, d); done.set(d, w); } return w; } }; }, [folios, custom]);
}
type Devs = ReturnType<typeof useDevices>;
export function contextOf(p: Project, prog: Program, devs: Devs): Ctx {
  const dev = deviceFor(devs.list, prog.dev), all = cites(prog), code = compile(prog);
  const vars = variables(dev, prog.vars, dev ? devs.wires(dev) : new Map(), [...all.keys()].filter((a) => !a.startsWith('X'))), names = namesOf(vars);
  return { p, prog, vars, names, code, cites: all, issues: checkProgram(prog, dev, vars, names, code), ...(dev ? { dev } : {}) };
}
export const useContextOf = (p: Project, prog: Program, devs: Devs): Ctx => useMemo(() => contextOf(p, prog, devs), [p, prog, devs]);

/** Variable proposée au choix. */
export interface Choice { a: string; n?: string; c?: string; /** contact fermé au repos : l'entrée vaut 1 sans qu'on y touche */ nc?: boolean; wired?: boolean }
export interface Group { name: string; list: Choice[] }
/** Variables que l'on peut mettre dans un champ, rangées par famille. */
export function choices(ctx: Ctx, want: Want): Group[] {
  const { vars, dev, prog, cites: all } = ctx, board = dev?.kind === 'board', of = (v: VarInfo): Choice => ({ a: v.a, ...(v.n ? { n: v.n } : {}), ...(v.c ? { c: v.c } : {}), ...(v.wired?.nc && !v.up ? { nc: true } : {}), ...(v.wired ? { wired: true } : {}) });
  /** Ce qui est raccordé d'abord. */
  const pick = (ok: (v: VarInfo) => boolean) => { const l = vars.filter(ok); return [...l.filter((v) => v.wired), ...l.filter((v) => !v.wired)].map(of); };
  const io = (dir: 'in' | 'out', num: boolean) => pick((v) => !!v.point && (board ? isPin(v.a) && (dir === 'in' ? num ? /^(A\d+|GPIO\d+)$/.test(v.a) : true : v.point.dir !== 'in') : v.point.dir === dir && !!v.point.num === num));
  const mem = (ok: (a: string) => boolean) => pick((v) => !v.point && v.a[0] === 'M' && !isSystem(v.a) && ok(v.a));
  const own = (l: 'T' | 'C') => [...all.keys()].filter((a) => new RegExp(`^${l}\\d+$`).test(a)).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))).map((a): Choice => ({ a, ...(ctx.names.name(a) ? { n: ctx.names.name(a)! } : {}) }));
  const stepsOf = prog.parts.flatMap((q) => (q.k === 'sfc' ? [...steps(q.seq)].map((s): Choice => ({ a: `X${s.n}`, c: `${q.name}, étape ${s.n}${s.label ? ` : ${s.label}` : ''}` })) : []));
  const system: Choice[] = [{ a: ALWAYS, c: 'Toujours à 1' }, { a: NEVER, c: 'Toujours à 0' }, { a: FIRST, c: 'À 1 au premier cycle' }, ...Object.entries(CLOCK).map(([a, t]) => ({ a, c: `Clignote, période ${t < 1000 ? `${t} ms` : `${String(t / 1000).replace('.', ',')} s`}` }))];
  const suffix = (l: Choice[], s: string, c: string) => l.map((x) => ({ a: `${x.a}.${s}`, ...(x.n ? { n: `${x.n}.${s}` } : {}), c }));
  const groups: Group[] = want === 'bit' || want === 'cond'
    ? [{ name: board ? 'Broches' : 'Entrées', list: io('in', false) }, ...(board ? [] : [{ name: 'Sorties', list: io('out', false) }]), { name: 'Mémoires', list: mem(isBit) }, { name: 'Temporisations', list: own('T') }, { name: 'Compteurs', list: own('C') }, { name: 'Étapes', list: stepsOf }, { name: 'Bits système', list: system }]
    : want === 'coil' ? [{ name: board ? 'Broches' : 'Sorties', list: io('out', false) }, { name: 'Mémoires', list: mem(isBit) }]
      : want === 'num' ? [{ name: 'Entrées analogiques', list: io('in', true) }, { name: 'Mots et réels', list: mem(isWord) }, { name: 'Compteurs', list: suffix(own('C'), 'CV', 'Valeur en cours') }, { name: 'Durées écoulées', list: [...suffix(own('T'), 'ET', 'Durée écoulée'), ...suffix(stepsOf.map((x) => ({ a: x.a })), 'T', 'Durée de l’étape')] }]
        : want === 'dest' ? [{ name: 'Mots et réels', list: mem(isWord) }, { name: board ? 'Broches (0 à 255)' : 'Sorties analogiques', list: io('out', !board) }, { name: 'Compteurs', list: own('C') }]
          : want === 'timer' ? [{ name: 'Temporisations', list: own('T') }] : want === 'counter' ? [{ name: 'Compteurs', list: own('C') }] : [];
  return groups.filter((g) => g.list.length);
}
