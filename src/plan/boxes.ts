import type { BoxKind, Folio, Frame, PlanOpts, Project } from '../model/types';
import { symBox } from '../model/geom';
import { getDef } from '../symbols/registry';

/** Coffrets et boîtiers auxiliaires : un cadre du folio qui en porte le genre sort son contenu de l'armoire principale. */
export const BOXES: Record<BoxKind, { name: string; of: string; tag: string; hint: string }> = {
  coffret: { name: 'Coffret électrique', of: 'du coffret', tag: '+C', hint: 'Rails, goulottes et borniers dans un coffret séparé' },
  pupitre: { name: 'Pupitre de commande', of: 'du pupitre', tag: '+PU', hint: 'Boutons, voyants et écran sur un pupitre déporté' },
  boutons: { name: 'Boîte à boutons', of: 'de la boîte à boutons', tag: '+BB', hint: 'Quelques boutons près de la machine' },
  jonction: { name: 'Boîte de jonction', of: 'de la boîte de jonction', tag: '+BJ', hint: 'Bornes de raccordement des capteurs et actionneurs' },
  pneu: { name: 'Coffret pneumatique', of: 'du coffret pneumatique', tag: '+PN', hint: 'Traitement de l’air et distributeurs' },
  hydrau: { name: 'Centrale hydraulique', of: 'de la centrale hydraulique', tag: '+HY', hint: 'Réservoir, pompe et bloc de distributeurs' },
};
export const KINDS = Object.keys(BOXES) as BoxKind[];
export const isKind = (k: unknown): k is BoxKind => typeof k === 'string' && KINDS.includes(k as BoxKind);

/** Repère d'un coffret : le premier mot s'il commence par « + », sinon tout le texte. Deux cadres de même repère, sur deux folios, sont le même coffret. */
export const boxTag = (label: string) => { const t = label.trim(); return (t.startsWith('+') ? t.split(/\s+/)[0] : t).toUpperCase(); };
export const boxKey = (r: Frame) => boxTag(r.label) || r.id;
/** Texte écrit sur le cadre : un simple repère est suivi du genre de coffret. */
export const frameTitle = (r: Frame): [string, string] => [r.label, r.box && !/\s/.test(r.label.trim()) ? BOXES[r.box].name : ''];

/** Coffrets déjà dessinés, sans doublon. */
export function boxTags(p: Project): { tag: string; kind: BoxKind; label: string }[] {
  const m = new Map<string, { tag: string; kind: BoxKind; label: string }>();
  for (const f of p.folios) for (const r of f.frames) if (r.box && r.label.trim() && !m.has(boxKey(r))) m.set(boxKey(r), { tag: boxTag(r.label), kind: r.box, label: r.label });
  return [...m.values()];
}
/** Premier repère libre d'un genre : +PU1, +PU2… */
export function freeTag(p: Project, kind: BoxKind): string {
  const used = new Set(p.folios.flatMap((f) => f.frames.map((r) => boxTag(r.label)))), t = BOXES[kind].tag;
  let n = 1; while (used.has(`${t}${n}`)) n++; return `${t}${n}`;
}
/** Cadre de coffret qui contient le centre d'un symbole ; le plus petit s'ils sont imbriqués. */
export function frameOf(p: Project, f: Folio, id: string): Frame | undefined {
  const s = f.syms.find((x) => x.id === id); if (!s) return undefined;
  const b = symBox(getDef(p, s.def), s), x = b.x + b.w / 2, y = b.y + b.h / 2;
  return f.frames.filter((r) => r.box && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h).sort((q, r) => q.w * q.h - r.w * r.h)[0];
}
/** Cadres relus d'un fichier : ceux dont la géométrie est lisible, avec un genre connu ou aucun. */
export const readFrames = (l: unknown): Frame[] => (Array.isArray(l) ? (l as Frame[]) : []).filter((r) => r && [r.x, r.y, r.w, r.h].every(Number.isFinite) && r.w > 0 && r.h > 0).map(({ id, x, y, w, h, label, box }, i) => ({ id: String(id || `cadre${i}`), x, y, w, h, label: String(label ?? ''), ...(isKind(box) ? { box } : {}) }));
/** Réglages d'implantation relus d'un fichier. */
export function readPlan(o: unknown): PlanOpts | undefined {
  if (!o || typeof o !== 'object') return undefined;
  const { brand, size, pdf } = o as PlanOpts, sizes = size && typeof size === 'object' ? Object.entries(size).filter(([, v]) => typeof v === 'string') : [];
  return { ...(brand === 'schneider' || brand === 'legrand' ? { brand } : {}), ...(sizes.length ? { size: Object.fromEntries(sizes) } : {}), ...(pdf === false ? { pdf } : {}) };
}
