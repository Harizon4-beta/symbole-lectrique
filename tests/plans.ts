import type { BoxKind, Folio, Project } from '../src/model/types';
import { planBlock } from '../src/model/insert';
import { symBox } from '../src/model/geom';
import { partnerOf, blockOf } from '../src/symbols/blocks';
import { getDef } from '../src/symbols/registry';
import { TEMPLATES } from '../src/templates';
import { Builder, emptyFolio, emptyProject, pt } from '../src/templates/builder';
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
/** Départ moteur et commande avec borniers dessinés : X1 entre le contacteur et le moteur, X2 autour des boutons et d'un capteur. */
function borniers(): Project {
  const b = new Builder('Départ avec borniers'), N = 'noir' as const, R = 'rouge' as const, B = 'bleu' as const;
  b.folio('Puissance');
  const src = b.s('src-3pnpe', 200, 50, ''), q = b.s('q-gv', 200, 160, 'Q1', { value: '2,5 à 4 A' }), k = b.s('km-3p', 200, 310, 'KM1'), x = b.s('x-3', 200, 430, 'X1'), xp = b.s('x-pe', 360, 430, 'X1'), m = b.s('m-3', 200, 570, 'M1', { value: '1,5 kW' });
  b.poles(N, src, 0, q, 0).poles(N, q, 3, k, 0).poles(N, k, 3, x, 0).poles(N, x, 3, m, 0).w('vertjaune', [src, 4], [xp, 0]).w('vertjaune', [xp, 1], [m, 3], [360, 530], [320, 530]);
  const q2 = b.s('q-mt2', 600, 160, 'Q2'), t = b.s('t-mono', 600, 290, 'T1', { value: '400/24 V', params: { usec: 24 } }), f = b.s('f-1', 600, 420, 'F2');
  b.w(N, pt(200, 110), [q2, 0], [600, 110]).w(N, pt(240, 130), [q2, 1], [640, 130]).w(N, [q2, 2], [t, 0]).w(N, [q2, 3], [t, 1]).w(R, [t, 2], [f, 0]);
  b.w(R, [f, 1], [b.s('link', 600, 540, '24V~'), 0]).w(B, [t, 3], [b.s('link', 640, 540, '0V~'), 0]);
  b.folio('Commande');
  const p = b.s('link', 100, 80, '24V~', { rot: 90 }), n = b.s('link', 100, 700, '0V~', { rot: 90 }); b.w(R, [p, 0], pt(700, 80)).w(B, [n, 0], pt(700, 700));
  const a1 = b.s('x-1', 240, 120, 'X2', { terms: { 0: '1', 1: '1' } }), s1 = b.s('bp-nc', 240, 180, 'S1', { label: 'Arrêt' }), s2 = b.s('bp-no', 240, 280, 'S2', { label: 'Marche' }), a2 = b.s('x-1', 240, 380, 'X2', { terms: { 0: '2', 1: '2' } }), c = b.s('km-coil', 240, 480, 'KM1');
  b.w(R, pt(240, 80), [a1, 0]).w(R, [a1, 1], [s1, 0]).w(R, [s1, 1], [s2, 0]).w(R, [s2, 1], [a2, 0]).w(R, [a2, 1], [c, 0]).w(B, [c, 1], pt(240, 700));
  const h1 = b.s('x-1', 440, 120, 'X2', { terms: { 0: '3', 1: '3' } }), fc = b.s('b-fc-no', 440, 200, 'S5', { label: 'Capot' }), h2 = b.s('x-1', 440, 320, 'X2', { terms: { 0: '4', 1: '4' } }), h = b.s('h-lamp', 440, 480, 'H1');
  b.w(R, pt(440, 80), [h1, 0]).w(R, [h1, 1], [fc, 0]).w(R, [fc, 1], [h2, 0]).w(R, [h2, 1], [h, 0]).w(B, [h, 1], pt(440, 700));
  return b.p;
}
const clean = (p: Project) => ({ ...p, folios: p.folios.filter((f) => f.syms.length) });
export const BIG: Record<string, () => Project> = {
  ligne: () => { let p = emptyProject('Ligne'); for (const b of ['p-direct', 'p-reverse', 'p-star', 'p-drive', 'p-soft', 'p-direct']) p = block(p, b); return clean(join(join(p, 's7-ladder', 7), 'safety', 8)); },
  machine: () => clean(frame(join(join(tpl('s7-grafcet'), 'safety', 2), 'hydraulic', 3), 'pupitre', (_, d) => /^(bp-|h-|au-|sa-)/.test(d))),
  boutons: () => frame(tpl('direct'), 'boutons', (_, d) => /^(bp-|au-)/.test(d)),
  borniers,
  jonction: () => frame(tpl('s7-grafcet'), 'jonction', (_, d) => /^b-/.test(d)),
  coffret: () => frame(tpl('star'), 'coffret', (t) => /^(KM|KT|F1)/.test(t)),
  moteurs: () => { let p = emptyProject('Moteurs'); for (let i = 0; i < 20; i++) p = block(p, i % 3 ? 'p-direct' : 'p-reverse'); return clean(p); },
};
export const ALL: [string, () => Project][] = [...TEMPLATES.map((t) => [t.id, t.make] as [string, () => Project]), ...Object.entries(BIG)];
