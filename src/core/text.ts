// Mise en forme d'un texte : contours en mm, prêts à extruder. Polices libres converties par tools/polices.py.
import type { V2 } from './types';

export interface FontData { upm: number; cap: number; line: number; g: Record<string, [number, string]>; k: Record<string, number> }
export type FontId = 'droite' | 'droite-gras' | 'etroite' | 'arrondie' | 'empattement' | 'elegante' | 'manuscrite' | 'pochoir';
export const FONTS: Record<FontId, string> = { 'droite': 'Droite (Roboto)', 'droite-gras': 'Droite grasse (Roboto)', 'etroite': 'Étroite (Oswald)', 'arrondie': 'Arrondie (Nunito)', 'empattement': 'À empattements (Roboto Slab)', 'elegante': 'Élégante (Playfair)', 'manuscrite': 'Manuscrite (Pacifico)', 'pochoir': 'Pochoir (Allerta Stencil)' };
const LOAD: Record<FontId, () => Promise<{ default: any }>> = {
  'droite': () => import('../fonts/droite.json'), 'droite-gras': () => import('../fonts/droite-gras.json'), 'etroite': () => import('../fonts/etroite.json'), 'arrondie': () => import('../fonts/arrondie.json'),
  'empattement': () => import('../fonts/empattement.json'), 'elegante': () => import('../fonts/elegante.json'), 'manuscrite': () => import('../fonts/manuscrite.json'), 'pochoir': () => import('../fonts/pochoir.json'),
};
const cache = new Map<FontId, FontData>();
export async function loadFont(id: FontId): Promise<FontData> { let f = cache.get(id); if (!f) { f = (await (LOAD[id] ?? LOAD['droite-gras'])()).default as FontData; cache.set(id, f); } return f; }
export const fontOf = (id: FontId) => cache.get(id);

export type Seg = { t: 'L'; p: V2 } | { t: 'Q'; a: V2; p: V2 } | { t: 'C'; a: V2; b: V2; p: V2 };
/** Contour fermé ; le dernier segment revient au départ. */
export interface Contour { p: V2; s: Seg[] }
/** Une forme pleine : contour extérieur et ses trous. */
export interface Shape2 { outer: Contour; holes: Contour[]; glyph: number }
export interface TextSpec { text: string; size: number; align: 'left' | 'center' | 'right'; spacing: number; mirror: boolean }

export const flat = (c: Contour, n = 6): V2[] => { const o: V2[] = [c.p]; let q = c.p; for (const s of c.s) { if (s.t === 'L') o.push(s.p); else for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t; o.push(s.t === 'Q' ? [u * u * q[0] + 2 * u * t * s.a[0] + t * t * s.p[0], u * u * q[1] + 2 * u * t * s.a[1] + t * t * s.p[1]] : [u ** 3 * q[0] + 3 * u * u * t * s.a[0] + 3 * u * t * t * s.b[0] + t ** 3 * s.p[0], u ** 3 * q[1] + 3 * u * u * t * s.a[1] + 3 * u * t * t * s.b[1] + t ** 3 * s.p[1]]); } q = s.p; } return o; };
const signed = (p: V2[]) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
const inside = (q: V2, p: V2[]) => { let r = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > q[1]) !== (p[j][1] > q[1]) && q[0] < (p[j][0] - p[i][0]) * (q[1] - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) r = !r; return r; };

function parse(d: string, T: (x: number, y: number) => V2): Contour[] {
  const o: Contour[] = []; let c: Contour | null = null; const eq = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-7;
  for (const m of d.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const v = m[2].split(' ').filter(Boolean).map(Number); const P = (i: number) => T(v[i], v[i + 1]);
    if (m[1] === 'M') c = { p: P(0), s: [] }; else if (!c) continue;
    else if (m[1] === 'Z') { const e = c.s.length ? c.s[c.s.length - 1].p : c.p; if (!eq(e, c.p)) c.s.push({ t: 'L', p: c.p }); else if (c.s.length) c.s[c.s.length - 1].p = c.p; if (c.s.length > 1) o.push(c); c = null; }
    else { const q: V2 = c.s.length ? c.s[c.s.length - 1].p : c.p; if (m[1] === 'L') { if (!eq(q, P(0))) c.s.push({ t: 'L', p: P(0) }); } else if (m[1] === 'Q') { if (!eq(q, P(2))) c.s.push({ t: 'Q', a: P(0), p: P(2) }); } else if (!eq(q, P(4))) c.s.push({ t: 'C', a: P(0), b: P(2), p: P(4) }); }
  }
  return o;
}
const ALT: Record<string, string> = { 'œ': 'oe', 'Œ': 'OE', 'æ': 'ae', 'Æ': 'AE', '’': "'", '‘': "'", '…': '...', '–': '-', '—': '-', '\u00a0': ' ', '\u202f': ' ', '\t': ' ' };
/** `size` = hauteur des capitales en mm. L'origine est au milieu de la hauteur du bloc, selon l'alignement choisi. */
export function layoutText(f: FontData, t: TextSpec): { shapes: Shape2[]; min: V2; max: V2; missing: string[] } {
  const k = t.size / f.cap, lines = t.text.replace(/\r/g, '').split('\n'), lh = f.line * k; const shapes: Shape2[] = [], missing = new Set<string>(); let g = 0; const min: V2 = [Infinity, Infinity], max: V2 = [-Infinity, -Infinity]; const top = (lines.length - 1) * lh / 2 - t.size / 2;
  lines.forEach((ln, li) => {
    const cs = [...ln.normalize('NFC')].flatMap(c => f.g[c] ? [c] : [...(ALT[c] ?? c)]), x: number[] = []; let w = 0; cs.forEach((c, i) => { const q = f.g[c]; if (!q && c.trim()) missing.add(c); x.push(w); const n = cs[i + 1]; w += (q?.[0] ?? f.upm * 0.25) * k + (n === undefined ? 0 : t.spacing + (f.k[c.normalize('NFD')[0] + n.normalize('NFD')[0]] ?? 0) * k); });
    const x0 = t.align === 'left' ? 0 : t.align === 'right' ? -w : -w / 2, y0 = top - li * lh, m = t.mirror ? -1 : 1;
    cs.forEach((c, i) => {
      const q = f.g[c]; if (!q?.[1]) return; const cts = parse(q[1], (a, b) => [m * (x0 + x[i] + a * k), y0 + b * k]).map(c => { const p = flat(c); return { c, p, a: signed(p) }; }).filter(c => Math.abs(c.a) > 1e-9 * t.size * t.size); if (!cts.length) return;
      const big = cts.reduce((a, b) => Math.abs(b.a) > Math.abs(a.a) ? b : a), sg = Math.sign(big.a); const outs = cts.filter(c => Math.sign(c.a) === sg).map(o => ({ o, s: { outer: o.c, holes: [] as Contour[], glyph: g } })); g++;
      for (const h of cts.filter(c => Math.sign(c.a) !== sg)) { const own = outs.filter(o => inside(h.p[0], o.o.p)).sort((a, b) => Math.abs(a.o.a) - Math.abs(b.o.a))[0]; own?.s.holes.push(h.c); }
      for (const o of outs) { shapes.push(o.s); for (const p of o.o.p) for (const j of [0, 1]) { min[j] = Math.min(min[j], p[j]); max[j] = Math.max(max[j], p[j]); } }
    });
  });
  return { shapes, min, max, missing: [...missing] };
}
