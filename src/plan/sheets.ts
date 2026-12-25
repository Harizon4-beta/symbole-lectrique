import { sheetOf } from '../model/sheet';
import type { Project } from '../model/types';
import { PAD, TOP, TROW, type TableBlock } from '../plc/sheets';
import { clip } from '../render/measure';
import { BRANDS, fr } from './catalog';
import { cutOf, holeOf, outline } from './Front';
import { planOf, type Cabinet, type Plan } from './layout';
import { CABLE_HEAD, cableRows, devicesOf, everyCab, metres, termLines, titleOf } from './lists';
import { sceneOf, type Scene } from './scene';

/* Pages d'implantation du dossier : vue 3D, élévation, une page cotée par coffret, câbles et borniers. */

/** Vue de face. `s` : unités de folio par millimètre ; `fs` : hauteur des textes, en millimètres réels. */
export interface FrontBlock { k: 'front'; x: number; y: number; /** ligne du titre */ top: number; s: number; fs: number; c: Cabinet; door: boolean; name: string }
export interface ElevBlock { k: 'elev'; x: number; y: number; s: number; fs: number; o: Plan; scene: Scene }
/** Image 3D d'un coffret, ou de l'ensemble si `at` est vide. `shut` : portes fermées. */
export interface PictureBlock { k: 'picture'; x: number; y: number; w: number; h: number; at: string; shut?: boolean }
export type PlanBlock = FrontBlock | ElevBlock | PictureBlock | TableBlock;
export interface PlanSheet { title: string; head: string; sub: string; blocks: PlanBlock[] }

/** Échelles de réduction, de la plus grande à la plus petite. */
const SCALES = [1, 2, 2.5, 4, 5, 7.5, 10, 15, 20, 25, 40, 50, 75, 100];
/** Hauteur des textes sur le papier et place des cotes autour d'un coffret, en unités de folio. */
const TEXT = 9.5, SIDE = 34, CAP = 20, FOOT = 42;

/** Tableau coupé en pages, sur `side` colonnes. `share` : largeur relative des colonnes. */
function tables(titles: string[], share: number[], rows: string[][], x0: number, y0: number, W: number, H: number, side = 1): TableBlock[][] {
  const high = Math.max(1, Math.floor(H / TROW) - 1), gap = 24, w = (W - gap * (side - 1)) / side, sum = share.reduce((n, x) => n + x, 0), cols = share.map((x) => (x / sum) * w), pages: TableBlock[][] = [];
  for (let i = 0; i < rows.length; i += high) {
    const at = (i / high) % side; if (!at) pages.push([]);
    pages[pages.length - 1].push({ k: 'table', x: x0 + at * (w + gap), y: y0, cols, head: titles, rows: rows.slice(i, i + high).map((r) => r.map((s, k) => clip(s, 11, cols[k] - 12, k === 0))) });
  }
  return pages;
}
export const encText = (c: Cabinet) => { const e = c.enc; return e ? [e.brand ? BRANDS[e.brand] : '', e.ref].filter(Boolean).join(' ') || e.range : ''; };
const sizeOf = (c: Cabinet) => `${fr(c.h)} × ${fr(c.w)} × ${fr(c.d)} mm`;

/** `photo` : l'appareil sait dessiner en 3D ; sinon l'élévation remplace l'image. */
export function planSheets(p: Project, photo = true, o: Plan = planOf(p)): PlanSheet[] {
  const all = everyCab(o); if (!all.length) return [];
  const { area: a } = sheetOf(p.format), x0 = a.x + PAD, y0 = a.y + TOP, W = a.w - 2 * PAD, H = a.h - TOP - 14, out: PlanSheet[] = [], scene = sceneOf(o), terms = termLines(o);
  const many = (l: TableBlock[][], title: string, name: string, sub: string) => l.forEach((blocks, i) => { const n = l.length > 1 ? `, ${i + 1}/${l.length}` : ''; out.push({ title: `${title}${n}`, head: name, sub: `${sub}${l.length > 1 ? `, page ${i + 1} sur ${l.length}` : ''}`, blocks }); });
  const elevation = (y: number, h: number): ElevBlock => {
    const l = scene.cabs, w = l[l.length - 1].box.max[0] - l[0].box.min[0] + 170, up = Math.max(600, ...l.map((q) => q.box.max[1])) + 16, s = 4 / (SCALES.find((k) => (w * 4) / k <= W && (up * 4) / k + 40 <= h) ?? 100);
    return { k: 'elev', x: x0 + (W - w * s) / 2 - (l[0].box.min[0] - 60) * s, y: y + (h + up * s) / 2, s, fs: TEXT / s, o, scene };
  };
  // Vue d'ensemble et liste des coffrets.
  const list = all.map((c) => [c.kind === 'terrain' ? '' : c.tag, c.title, encText(c), c.enc ? sizeOf(c) : '', c.enc ? (c.base > 60 ? `${metres(c.base)} m` : 'au sol') : '', String(devicesOf(c).length), c.loss > 1 ? `${fr(Math.round(c.loss))} W, +${fr(Math.round(c.dT))} °C` : '']);
  const table = tables(['Repère', 'Emplacement', 'Enveloppe', 'Hauteur × largeur × profondeur', 'Bas du coffret', 'Appareils', 'Échauffement'], [70, 210, 250, 210, 110, 80, 150], list, x0, y0 + H - (list.length + 1) * TROW, W, H)[0], room = H - (list.length + 1) * TROW - 20;
  out.push({ title: 'Implantation : vue d’ensemble', head: 'Implantation', sub: `${o.cabs.length} coffret${o.cabs.length > 1 ? 's' : ''}, ${all.reduce((n, c) => n + devicesOf(c).length, 0)} appareils`, blocks: [photo ? { k: 'picture', x: x0, y: y0, w: W, h: room, at: '' } : elevation(y0, room), ...table] });
  if (photo && o.cabs.length > 1) { const b = elevation(y0, H); out.push({ title: 'Implantation : élévation', head: 'Élévation', sub: `Hauteurs au-dessus du sol en millimètres, échelle 1:${fr(4 / b.s)}`, blocks: [b] }); }
  // Une page par coffret : vue cotée, liste, et une image s'il reste de la place. `shut` : porte fermée.
  const leaf = (c: Cabinet, door: boolean, name: string, title: string, titles: string[], share: number[], rows: string[][], rest: string, shut: boolean) => {
    const r = outline(c, door), up = Math.max(0, ...c.items.map((i) => -i.y)), TW = Math.min(460, W * 0.42), vw = W - TW - 24, high = Math.floor(H / TROW) - 1, first = rows.slice(0, high), tx = x0 + W - TW, top = door ? 36 : 10;
    const k = SCALES.find((q) => (r.w * 4) / q + SIDE * 2 <= vw && ((r.h + up) * 4) / q + CAP + top + FOOT <= H) ?? 100, s = 4 / k, blocks: PlanBlock[] = [{ k: 'front', x: x0 + (vw - r.w * s) / 2, y: y0 + CAP + top + up * s, top: y0 + 11, s, fs: TEXT / s, c, door, name }];
    if (first.length) blocks.push(...tables(titles, share, first, tx, y0, TW, H)[0]);
    const left = H - (first.length ? first.length + 1 : 0) * TROW - 16; if (photo && left >= 170) { const h = Math.min(left, TW * 0.95); blocks.push({ k: 'picture', x: tx, y: y0 + H - h, w: TW, h, at: c.key, ...(shut ? { shut } : {}) }); }
    out.push({ title, head: titleOf(c), sub: [encText(c), c.enc ? sizeOf(c) : '', c.enc && c.base > 60 ? `bas à ${metres(c.base)} m du sol` : '', `échelle 1:${fr(k)}`].filter(Boolean).join(', '), blocks });
    if (rows.length > high) many(tables(titles, share, rows.slice(high), x0, y0, W, H, 2), `${title}, suite`, titleOf(c), rest);
  };
  for (const c of o.cabs) {
    const kind = c.enc?.kind, small = kind === 'buttons', name = c.title.toLowerCase(), strips = new Map<string, number>(); for (const t of terms) if (t.c === c) strips.set(t.strip, (strips.get(t.strip) ?? 0) + 1);
    leaf(c, small, small ? 'Façade' : c.enc ? 'Intérieur, porte ouverte' : 'Vue de face', `Implantation ${c.tag} : ${name}`, ['Repère', 'Référence', 'Désignation'], [62, 132, 266], [...devicesOf(c).map((i) => [i.tag, i.ref, i.name]), ...[...strips].map(([t, n]) => [t, '', `Bornier, ${n} borne${n > 1 ? 's' : ''}`])], 'Suite des appareils', small);
    const holes = small ? [] : c.items.filter((i) => i.on === 'door').map((i) => ({ i, at: holeOf(i) })); if (!holes.length) continue; const x = outline(c, true).x, desk = kind === 'desk';
    leaf(c, true, desk ? 'Dessus du pupitre' : 'Façade', `Implantation ${c.tag} : perçages`, ['Repère', 'Étiquette', 'Perçage (mm)', 'X', 'Y'], [62, 196, 104, 49, 49], holes.sort((a, b) => a.at.y - b.at.y || a.at.x - b.at.x).map(({ i, at }) => [i.tag, i.id.endsWith('|poignée') ? 'Commande extérieure' : i.text, cutOf(i), fr(Math.round(at.x - x)), fr(Math.round(at.y))]), 'Suite des perçages', true);
  }
  if (o.field) { const by = new Map(o.links.cables.flatMap((q) => [q.from, q.to].filter((t) => t.startsWith('~')).map((t) => [t, q.id] as const))); const rows = devicesOf(o.field).map((i) => [i.tag, i.name, [i.maker, i.ref].filter(Boolean).join(' '), i.text, by.get(`~${i.id}`) ?? '']); if (rows.length) many(tables(['Repère', 'Désignation', 'Référence', 'Fonction', 'Câble'], [70, 400, 260, 260, 60], rows, x0, y0, W, H), o.homely ? 'Appareils dans les locaux' : 'Appareils sur la machine', o.field.title, `${rows.length} appareil${rows.length > 1 ? 's' : ''} hors des coffrets`); }
  const cables = cableRows(o); if (cables.length) many(tables(CABLE_HEAD.map((t) => t.replace(' (mm²)', '').replace('Diamètre (mm)', 'Ø mm')), [48, 105, 105, 92, 46, 92, 330, 220], cables, x0, y0, W, H), 'Carnet de câbles', 'Carnet de câbles', `${cables.length} câble${cables.length > 1 ? 's' : ''}, longueurs à relever sur place`);
  // Borniers : un tableau par coffret, deux colonnes par page ; les petits coffrets se partagent la page.
  const high = Math.floor(H / TROW) - 1, CW = (W - 24) / 2, pages: { tags: string[]; n: number; blocks: TableBlock[] }[] = []; let col = 2, row = 0;
  for (const c of o.cabs) {
    const l = terms.filter((t) => t.c === c).map((t) => [`${t.strip}:${t.n}`, t.wire, t.mm2, t.inside.join(', '), t.cable, t.outside]);
    for (let i = 0; i < l.length; i += high) {
      const part = l.slice(i, i + high); if (row + part.length + 1 > high + 1) { col++; row = 0; } if (col > 1) { pages.push({ tags: [], n: 0, blocks: [] }); col = 0; row = 0; }
      const g = pages[pages.length - 1]; g.blocks.push(...tables([c.tag, 'Fil', 'mm²', 'Côté coffret', 'Câble', 'Côté extérieur'], [58, 62, 42, 156, 46, 158], part, x0 + col * (CW + 24), y0 + row * TROW, CW, H)[0]); g.n += part.length; if (!g.tags.includes(c.tag)) g.tags.push(c.tag); row += part.length + 2;
    }
  }
  for (const [i, g] of pages.entries()) { const name = `Borniers ${g.tags.join(', ')}`; out.push({ title: pages.length > 1 ? `${name}, ${i + 1}/${pages.length}` : name, head: name, sub: `${g.n} borne${g.n > 1 ? 's' : ''}${pages.length > 1 ? `, page ${i + 1} sur ${pages.length}` : ''}`, blocks: g.blocks }); }
  return out;
}
