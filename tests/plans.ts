import type { BoxKind, Folio, Project } from '../src/model/types';
import { planBlock } from '../src/model/insert';
import { symBox } from '../src/model/geom';
import { partnerOf, blockOf } from '../src/symbols/blocks';
import { getDef } from '../src/symbols/registry';
import { TEMPLATES } from '../src/templates';
import { emptyFolio, emptyProject } from '../src/templates/builder';
import { freeTag } from '../src/plan/boxes';

// Projets servant aux essais d'implantation : les modèles, puis des assemblages plus gros avec leurs coffrets.
export const tpl = (id: string) => TEMPLATES.find((t) => t.id === id)!.make();
/** Ajoute les folios d'un modèle, repères décalés : KM1 devient KM31 pour k = 3. */
export function join(p: Project, id: string, k: number): Project {
  const q = tpl(id), re = (t: string) => t.replace(/^([A-Z]+)(\d+)$/, (_, a, n) => `${a}${k}${n}`);
  return { ...p, folios: [...p.folios, ...q.folios.map((f): Folio => ({ ...f, id: `${f.id}-${k}`, syms: f.syms.map((s) => ({ ...s, id: `${s.id}-${k}`, tag: getDef(q, s.def).family === 'potential' ? s.tag : re(s.tag) })), wires: f.wires.map((w) => ({ ...w, id: `${w.id}-${k}` })) }))] };
}
export function block(p: Project, id: string): Project {
  const o = partnerOf(blockOf(id)!), q = planBlock({ ...p, folios: [...p.folios, emptyFolio('')] }, id, p.folios.length).p;
  return o ? planBlock({ ...q, folios: [...q.folios, emptyFolio('')] }, o.id, q.folios.length).p : q;
}
/** Entoure d'un coffret les symboles retenus. */
export function frame(p: Project, kind: BoxKind, pick: (tag: string, def: string) => boolean): Project {
  const label = freeTag(p, kind);
  return { ...p, folios: p.folios.map((f) => ({ ...f, frames: [...f.frames, ...f.syms.filter((s) => pick(s.tag, s.def)).map((s) => { const b = symBox(getDef(p, s.def), s); return { id: `${label}-${s.id}`, x: b.x - 4, y: b.y - 4, w: b.w + 8, h: b.h + 8, label, box: kind }; })] })) };
}
const clean = (p: Project) => ({ ...p, folios: p.folios.filter((f) => f.syms.length) });
export const BIG: Record<string, () => Project> = {
  ligne: () => { let p = emptyProject('Ligne'); for (const b of ['p-direct', 'p-reverse', 'p-star', 'p-drive', 'p-soft', 'p-direct']) p = block(p, b); return clean(join(join(p, 's7-ladder', 7), 'safety', 8)); },
  machine: () => clean(frame(join(join(tpl('s7-grafcet'), 'safety', 2), 'hydraulic', 3), 'pupitre', (_, d) => /^(bp-|h-|au-|sa-)/.test(d))),
  boutons: () => frame(tpl('direct'), 'boutons', (_, d) => /^(bp-|au-)/.test(d)),
  jonction: () => frame(tpl('s7-grafcet'), 'jonction', (_, d) => /^b-/.test(d)),
  coffret: () => frame(tpl('star'), 'coffret', (t) => /^(KM|KT|F1)/.test(t)),
  moteurs: () => { let p = emptyProject('Moteurs'); for (let i = 0; i < 20; i++) p = block(p, i % 3 ? 'p-direct' : 'p-reverse'); return clean(p); },
};
export const ALL: [string, () => Project][] = [...TEMPLATES.map((t) => [t.id, t.make] as [string, () => Project]), ...Object.entries(BIG)];
