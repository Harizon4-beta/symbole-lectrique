import type { Project } from '../model/types';
import { sheetOf } from '../model/sheet';
import { clip } from '../render/measure';
import { contextOf, survey, type Ctx } from './context';
import { isSystem } from './machine';
import { layoutRung, layoutSfc, type RungLayout, type SfcLayout } from './layout';
import type { CodePart, LadPart, SfcPart } from './types';

/* Pages de programme du dossier, dans la zone de dessin d'un folio. */

export interface RungBlock { k: 'rung'; x: number; y: number; s: number; l: RungLayout; head: string; title: string }
/** Morceau de GRAFCET. `joints` : traits coupés, qui reprennent au même numéro dans le morceau suivant. */
export interface SfcBlock { k: 'sfc'; x: number; y: number; s: number; l: SfcLayout; joints: { x: number; y: number; n: number }[] }
export interface CodeBlock { k: 'code'; x: number; y: number; lines: { n: number; s: string }[] }
export interface TableBlock { k: 'table'; x: number; y: number; cols: number[]; head: string[]; rows: string[][] }
export type Block = RungBlock | SfcBlock | CodeBlock | TableBlock;
/** `title` : titre du folio, au cartouche ; `head` et `sub` : en tête de la zone de dessin. */
export interface ProgSheet { title: string; head: string; sub: string; blocks: Block[] }

export const PAD = 22, TOP = 52, LINE = 12, CODE = 9.5, TROW = 17;
/** Largeur d'un caractère de la police à chasse fixe des listings. */
const MONO = CODE * 0.6;

export function progSheets(p: Project): ProgSheet[] {
  if (!p.progs?.length) return [];
  const devs = survey(p), { area: a } = sheetOf(p.format), x0 = a.x + PAD, y0 = a.y + TOP, W = a.w - 2 * PAD, H = a.h - TOP - 14;
  return p.progs.flatMap((prog) => {
    const ctx = contextOf(p, prog, devs), of = ctx.dev?.name ? `${prog.dev}, ${ctx.dev.name}` : prog.dev, out: ProgSheet[] = [];
    for (const part of prog.parts) {
      const lots = part.k === 'lad' ? rungPages(part, ctx, x0, y0, W, H) : part.k === 'sfc' ? sfcPages(part, ctx, x0, y0, W, H) : codePages(part, x0, y0, W, H);
      const kind = part.k === 'lad' ? 'Ladder' : part.k === 'sfc' ? 'GRAFCET' : 'Programme';
      lots.forEach((blocks, i) => out.push({ title: `${prog.dev} : ${part.name}${lots.length > 1 ? `, ${i + 1}/${lots.length}` : ''}`, head: part.name, sub: `${kind} de ${of}${lots.length > 1 ? `, page ${i + 1} sur ${lots.length}` : ''}`, blocks }));
    }
    const vars = varPages(ctx, x0, y0, W, H);
    vars.forEach((blocks, i) => out.push({ title: `${prog.dev} : variables${vars.length > 1 ? `, ${i + 1}/${vars.length}` : ''}`, head: 'Variables', sub: of, blocks }));
    return out;
  });
}

const NAME = 24, SPACE = 20;
/** Réseaux les uns sous les autres ; un réseau n'est jamais coupé. */
function rungPages(part: LadPart, ctx: Ctx, x0: number, y0: number, W: number, H: number): Block[][] {
  const pages: Block[][] = [];
  let y = Infinity, page: Block[] = [];
  part.rungs.forEach((r, i) => {
    if (!r.net.n.length && !r.title) return;
    const l = layoutRung(r.net, ctx.names, W), s = Math.min(1, W / l.w, (H - NAME) / l.h), h = NAME + l.h * s;
    if (y + h > y0 + H + 0.01) { page = []; pages.push(page); y = y0; }
    page.push({ k: 'rung', x: x0, y: y + NAME, s, l, head: `Réseau ${i + 1}`, title: r.title ?? '' });
    y += h + SPACE;
  });
  return pages;
}

type Seg = [x1: number, y1: number, x2: number, y2: number];
/** Traits d'un tracé « M x y L x y H x » : tous horizontaux ou verticaux. */
function segments(d: string): Seg[] {
  const out: Seg[] = [];
  let x = 0, y = 0;
  for (const m of d.matchAll(/([MLHV])([-\d.]+)(?:[ ,]([-\d.]+))?/g)) {
    const u = Number(m[2]), v = Number(m[3]), nx = m[1] === 'V' ? x : u, ny = m[1] === 'V' ? u : m[1] === 'H' ? y : v;
    if (m[1] !== 'M') out.push([x, y, nx, ny]);
    x = nx; y = ny;
  }
  return out;
}
/** Hauteurs où l'on peut couper un GRAFCET sans traverser une étape, une action ni un texte : la plus basse avant `max`. */
function cutAt(l: SfcLayout, from: number, max: number): number {
  const no: [number, number][] = [
    ...l.steps.map((s): [number, number] => [s.y - 8, s.y + s.h + 4]), ...l.acts.map((a): [number, number] => [a.y - (a.t.when ? 20 : 2), a.y + 30]), ...l.trs.map((t): [number, number] => [t.y - 12, t.y + 9]),
    ...l.gos.map((g): [number, number] => [g.y - 2, g.y + (g.loop ? 18 : 50)]), ...l.forks.map((f): [number, number] => [f.y - 6, f.y + 6]), ...l.tips.map((t): [number, number] => [t.y - 10, t.y + 8]),
    ...l.lines.flatMap((q) => segments(q.d)).filter((q) => q[1] === q[3] && q[0] !== q[2]).map((q): [number, number] => [q[1] - 5, q[1] + 5]),
  ];
  for (let y = Math.floor(max); y > from + (max - from) * 0.4; y--) if (!no.some(([a, b]) => y > a && y < b)) return y;
  return Math.floor(max);
}
/** Partie d'un GRAFCET comprise entre deux hauteurs, ramenée en haut. */
function slice(l: SfcLayout, a: number, b: number): SfcLayout {
  const down = <T extends { y: number }>(q: T[]) => q.filter((x) => x.y >= a && x.y < b).map((x) => ({ ...x, y: x.y - a }));
  const lines = l.lines.flatMap((q) => {
    const d = segments(q.d).flatMap(([x1, y1, x2, y2]) => {
      if (y1 === y2) return y1 >= a && y1 < b ? [`M${x1} ${y1 - a}H${x2}`] : [];
      const lo = Math.max(a, Math.min(y1, y2)), hi = Math.min(b, Math.max(y1, y2));
      return hi > lo ? [`M${x1} ${lo - a}V${hi - a}`] : [];
    }).join('');
    return d ? [{ ...q, d }] : [];
  });
  return { w: l.w, h: Math.min(b, l.h) - a, steps: down(l.steps), acts: down(l.acts), trs: down(l.trs), gos: down(l.gos), forks: down(l.forks), ends: [], lines, tips: down(l.tips) };
}
function sfcPages(part: SfcPart, ctx: Ctx, x0: number, y0: number, W: number, H: number): Block[][] {
  const l = layoutSfc(part.seq, ctx.names, (id) => ctx.prog.parts.find((q) => q.id === id)?.name), wide = Math.min(1.15, W / l.w), whole = Math.min(wide, H / l.h);
  if (whole >= Math.min(0.78, wide)) return [[{ k: 'sfc', x: x0 + (W - l.w * whole) / 2, y: y0, s: whole, l, joints: [] }]];
  // Trop haut : des colonnes, puis d'autres pages. Une bande libre reçoit le numéro des traits coupés.
  const s = Math.min(1, wide), room = H / s - 44, pages: Block[][] = [], verticals = l.lines.flatMap((q) => segments(q.d)).filter((q) => q[0] === q[2]);
  let x = Infinity, page: Block[] = [], n = 0, before: { x: number; n: number }[] = [];
  for (let a = 0; a < l.h;) {
    const b = l.h - a <= room + 22 ? l.h : cutAt(l, a, a + room), w = l.w * s;
    if (x + w > x0 + W + 0.5) { page = []; pages.push(page); x = x0; }
    const low = b < l.h ? [...new Set(verticals.filter((q) => Math.min(q[1], q[3]) < b && Math.max(q[1], q[3]) > b).map((q) => q[0]))].map((at) => ({ x: at, n: ++n })) : [];
    page.push({ k: 'sfc', x, y: y0 + (before.length ? 22 * s : 0), s, l: slice(l, a, b), joints: [...before.map((j) => ({ ...j, y: -11 })), ...low.map((j) => ({ ...j, y: b - a + 11 }))] });
    before = low; a = b; x += w + 30;
  }
  return pages;
}

/** Listing sur deux colonnes ; une ligne trop longue continue à la ligne, sans numéro. */
function codePages(part: CodePart, x0: number, y0: number, W: number, H: number): Block[][] {
  const wide = Math.floor((W - 30) / 2), chars = Math.floor((wide - 34) / MONO), high = Math.floor(H / LINE), pages: Block[][] = [];
  const lines = part.text.replace(/\s+$/, '').replace(/\t/g, '  ').split('\n').flatMap((t, i) => Array.from({ length: Math.max(1, Math.ceil(t.length / chars)) }, (_, k) => ({ n: k ? 0 : i + 1, s: t.slice(k * chars, (k + 1) * chars) })));
  for (let i = 0; i < lines.length; i += high) {
    if ((i / high) % 2 === 0) pages.push([]);
    pages[pages.length - 1].push({ k: 'code', x: x0 + ((i / high) % 2) * (wide + 30), y: y0, lines: lines.slice(i, i + high) });
  }
  return pages;
}

/** Variables utilisées, nommées ou raccordées, sur deux colonnes si besoin. */
function varPages(ctx: Ctx, x0: number, y0: number, W: number, H: number): Block[][] {
  const used = ctx.vars.filter((v) => ctx.cites.has(v.a) || v.wired || ctx.prog.vars[v.a]?.n);
  if (!used.length || ctx.prog.parts.every((q) => q.k === 'code')) return [];
  const rows = used.map((v) => [v.a, v.n ?? '', v.c ?? '', v.wired ? `${v.wired.n}${v.wired.nc ? ', contact NF' : ''}` : v.point ? 'non raccordée' : v.a[0] === 'T' ? 'temporisation' : v.a[0] === 'C' ? 'compteur' : isSystem(v.a) ? 'bit système' : 'mémoire']), high = Math.floor(H / TROW) - 1, two = rows.length > high, w = two ? (W - 30) / 2 : Math.min(W, 760), pages: Block[][] = [];
  const cols = [0.15, 0.24, 0.37, 0.24].map((k) => k * w);
  for (let i = 0; i < rows.length; i += high) {
    const right = two && (i / high) % 2 === 1;
    if (!right) pages.push([]);
    pages[pages.length - 1].push({ k: 'table', x: x0 + (right ? w + 30 : 0), y: y0, cols, head: ['Adresse', 'Nom', 'Désignation', 'Raccordée à'], rows: rows.slice(i, i + high).map((r) => r.map((s, k) => clip(s, 11, cols[k] - 12, k === 0))) });
  }
  return pages;
}
