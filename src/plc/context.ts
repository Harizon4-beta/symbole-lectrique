import type { Project } from '../model/types';
import { buildNetlist } from '../model/netlist';
import { checkProgram, cites, type Cite, type ProgIssue } from './cite';
import { compile, type Code } from './compile';
import type { Names } from './expr';
import { deviceFor, devices, namesOf, variables, wiring, type Device, type VarInfo, type Wired } from './io';
import { around, type Around } from './starter';
import type { Program } from './types';

/** Tout ce que l'on peut savoir d'un programme : son appareil, ce qui lui est raccordé, ses variables et ses défauts. */
export interface Ctx { p: Project; prog: Program; dev?: Device; vars: VarInfo[]; names: Names; code: Code; cites: Map<string, Cite[]>; issues: ProgIssue[]; near: Devs['near'] }
/** Appareils programmables d'un projet, et ce qui leur est raccordé. */
export interface Devs { list: Device[]; wires: (d: Device) => Map<string, Wired>; /** modules, boutons et sorties raccordés à une carte */ near: (d: Device) => Around }
export function survey(p: Pick<Project, 'folios' | 'custom'>): Devs {
  const list = devices(p as Project), done = new Map<Device, Map<string, Wired>>(), seen = new Map<Device, Around>();
  let made: ReturnType<typeof buildNetlist> | undefined;
  const net = () => (made ??= buildNetlist(p as Project));
  return {
    list,
    wires: (d) => { let w = done.get(d); if (!w) done.set(d, w = wiring(net(), d)); return w; },
    near: (d) => { let a = seen.get(d); if (!a) seen.set(d, a = around(net(), d)); return a; },
  };
}
export function contextOf(p: Project, prog: Program, devs: Devs = survey(p)): Ctx {
  const dev = deviceFor(devs.list, prog.dev), all = cites(prog), code = compile(prog);
  const vars = variables(dev, prog.vars, dev ? devs.wires(dev) : new Map(), [...all.keys()].filter((a) => !a.startsWith('X'))), names = namesOf(vars);
  return { p, prog, vars, names, code, cites: all, near: devs.near, issues: checkProgram(prog, dev, vars, names, code), ...(dev ? { dev } : {}) };
}
/** Défauts de tous les programmes du projet. `where` : appareil et partie. */
export function programIssues(p: Project): (ProgIssue & { prog: string; where: string })[] {
  if (!p.progs?.length) return [];
  const devs = survey(p);
  return p.progs.flatMap((prog) => contextOf(p, prog, devs).issues.map((i) => ({ ...i, prog: prog.id, where: [prog.dev, prog.parts.find((x) => x.id === i.part)?.name].filter(Boolean).join(' ') })));
}
