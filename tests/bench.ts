import { termPositions } from '../src/model/geom';
import type { Project, SymInst } from '../src/model/types';
import { Engine } from '../src/sim/engine';
import { getDef } from '../src/symbols/registry';
import { emptyFolio, emptyProject } from '../src/templates/builder';

const POT: Record<string, string> = {
  L1: 'pot-l1', L2: 'pot-l2', L3: 'pot-l3', N: 'pot-n', '+24V': 'pot-24', '0V': 'pot-0', '+5V': 'pot-5', '+3V3': 'pot-33', '+12V': 'pot-12', GND: 'pot-gnd', AIR: 'pn-src', P: 'hy-src',
};
/** Symbole, liaisons « borne : nom du fil » (« GND#1 » pour la deuxième borne GND), réglages. */
type Part = [def: string, nets: Record<string, string>, more?: Partial<SymInst>];

/** Montage d'essai : chaque appareil sur son folio, raccordé par des renvois. Les noms de potentiels amènent leur source. `code` : croquis de la carte A1. */
export function bench(parts: Record<string, Part>, code?: string) {
  const p: Project = { ...emptyProject('essai'), folios: [] }, used = new Set<string>();
  let n = 0;
  for (const [key, [def, nets, more]] of Object.entries(parts)) {
    const f = emptyFolio(key), s: SymInst = { id: key, def, x: 300, y: 300, rot: 0, tag: key.split('/')[0], ...more };
    f.syms.push(s);
    const at = termPositions(getDef(p, def), s);
    for (const [name, net] of Object.entries(nets)) {
      const [t, nth] = name.split('#'), hit = at.filter((q) => q.n === t)[Number(nth ?? 0)] ?? (/^\d+$/.test(t) ? at[Number(t)] : undefined);
      if (!hit) throw new Error(`${key} (${def}) : pas de borne ${name}`);
      f.syms.push({ id: `n${++n}`, def: 'link', x: hit.x, y: hit.y, rot: 0, tag: net });
      if (POT[net]) used.add(net);
    }
    p.folios.push(f);
  }
  for (const net of used) {
    const f = emptyFolio(net), s: SymInst = { id: `src-${net}`, def: POT[net], x: 300, y: 300, rot: 0, tag: net };
    f.syms.push(s);
    p.folios.push(f);
  }
  if (code !== undefined) p.progs = [{ id: 'prog', dev: 'A1', vars: {}, parts: [{ k: 'code', id: 'code', name: 'Croquis', text: code }] }];
  const e = new Engine(p);
  let now = 0;
  const idx = (key: string, name: string) => { const [t, nth] = name.split('#'); return termPositions(getDef(p, parts[key][0]), p.folios.find((f) => f.title === key)!.syms[0]).filter((q) => q.n === t)[Number(nth ?? 0)].i; };
  const kit = {
    p, e,
    get f() { return e.frame; },
    /** Laisse passer `ms` millisecondes, par pas de 50 ms comme à l'écran. */
    run: (ms: number, each = 50) => { for (const end = now + ms; now < end;) e.step(now = Math.min(end, now + each)); return e.frame; },
    /** Croquis en cours, et ce qu'il a écrit sur la liaison série. */
    get code() { return e.frame.progs.get('prog')!.code!; },
    get said() { return e.frame.progs.get('prog')?.code?.serial?.text.replace(/\r/g, '') ?? ''; },
    info: (key: string) => e.frame.motors.get(key)?.info,
    says: (key: string) => e.frame.readings.get(key),
    /** Touche un appareil, ou une de ses broches. */
    tap: (key: string, pin?: string) => { e.press(key, pin ? idx(key, pin) : 0); e.release(key); return e.frame; },
    hold: (key: string) => { e.press(key); return e.frame; },
    /** Tient un instant la touche `name` d'un clavier. */
    key: (key: string, name: string, ms = 100) => { e.press(key, getDef(p, parts[key][0]).sim!.pad!.flat().indexOf(name) + 1); kit.run(ms); e.release(key); return kit.run(100); },
    free: (key: string) => { e.release(key); return e.frame; },
    /** Niveau affiché sur une broche. */
    pin: (key: string, name: string) => e.frame.pins.get(key)?.find((q) => q.i === idx(key, name))?.s,
    lit: (key: string) => (e.frame.lit.get(key) ?? 0) > 0,
    dir: (key: string) => e.frame.motors.get(key)?.dir,
    on: (key: string) => e.frame.on.get(key) ?? 0,
  };
  return kit;
}
