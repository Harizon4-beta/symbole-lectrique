import type { P3 } from './route';
import type { Prim } from './shapes';

/** Déplacement dans l'espace, par lignes : X = m0·x + m1·y + m2·z + m3… */
export type Move = readonly [number, number, number, number, number, number, number, number, number, number, number, number];
export const apply = (m: Move, x: number, y: number, z: number): P3 => [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]];
/** `a` après `b`. */
export const compose = (a: Move, b: Move): Move => [0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((c) => a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0))) as unknown as Move;
export const shift = (x: number, y: number, z: number): Move => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z];

const cache = new Map<string, number>();
/** « #rgb » ou « #rrggbb » en entier. */
export const rgb = (c: string): number => { let n = cache.get(c); if (n === undefined) { const s = c.length === 4 ? c.slice(1).replace(/./g, '$&$&') : c.slice(1, 7); n = parseInt(s, 16) || 0; cache.set(c, n); } return n; };
/** Triangles d'un contour quelconque sans trou. */
export function ears(p: readonly (readonly [number, number])[]): number[] {
  const id = p.map((_, i) => i), out: number[] = [], cr = (a: number, b: number, c: number) => (p[b][0] - p[a][0]) * (p[c][1] - p[a][1]) - (p[b][1] - p[a][1]) * (p[c][0] - p[a][0]);
  const s = Math.sign(p.reduce((n, q, i) => { const r = p[(i + 1) % p.length]; return n + q[0] * r[1] - r[0] * q[1]; }, 0)) || 1;
  for (let guard = 0; id.length > 3 && guard < 400; guard++) {
    const L = id.length, i = id.findIndex((b, k) => { const a = id[(k + L - 1) % L], c = id[(k + 1) % L]; return cr(a, b, c) * s > 1e-9 && !id.some((q) => q !== a && q !== b && q !== c && cr(a, b, q) * s >= 0 && cr(b, c, q) * s >= 0 && cr(c, a, q) * s >= 0); });
    if (i < 0) { id.splice(0, 1); continue; } out.push(id[(i + L - 1) % L], id[i], id[(i + 1) % L]); id.splice(i, 1);
  }
  return id.length === 3 ? [...out, ...id] : out;
}
/** Adoucit les coudes d'un tracé. */
export function soften(p: P3[], R: number): P3[] {
  const l = p.filter((q, i) => !i || Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1], q[2] - p[i - 1][2]) > 0.4); if (l.length < 3) return l; const out: P3[] = [l[0]];
  for (let i = 1; i < l.length - 1; i++) {
    const a = l[i - 1], b = l[i], c = l[i + 1], u = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), v = Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]), s = Math.min(R, u / 2) / u, t = Math.min(R, v / 2) / v, e = (q: P3, k: number): P3 => [b[0] + (q[0] - b[0]) * k, b[1] + (q[1] - b[1]) * k, b[2] + (q[2] - b[2]) * k], x = e(a, s), y = e(c, t);
    out.push(x, [(x[0] + 2 * b[0] + y[0]) / 4, (x[1] + 2 * b[1] + y[1]) / 4, (x[2] + 2 * b[2] + y[2]) / 4], y);
  }
  return [...out, l[l.length - 1]];
}

/** Octets par sommet : position, normale, couleur et numéro d'appareil ; arêtes : position, couleur et numéro. */
export const VERT = 24, EDGE = 20;
/** Maillage que l'on remplit forme après forme : faces colorées et arêtes. */
export class Mesh {
  private f = new Float32Array(6 * 512); private b = new Uint8Array(this.f.buffer); private s = new Int8Array(this.f.buffer); private ix = new Uint32Array(1024);
  private lf = new Float32Array(5 * 512); private lb = new Uint8Array(this.lf.buffer);
  /** Sommets, indices et sommets d'arêtes posés. */
  n = 0; m = 0; e = 0;
  /** Numéro donné aux formes suivantes. */
  id = 0;
  get verts() { return this.f.subarray(0, this.n * 6); }
  get index() { return this.ix.subarray(0, this.m); }
  get edges() { return this.lf.subarray(0, this.e * 5); }
  private vert(m: Move, x: number, y: number, z: number, nx: number, ny: number, nz: number, c: number, a: number): number {
    if ((this.n + 1) * 6 > this.f.length) { const f = new Float32Array(this.f.length * 2); f.set(this.f); this.f = f; this.b = new Uint8Array(f.buffer); this.s = new Int8Array(f.buffer); }
    const i = this.n * 6, k = this.n * VERT, f = this.f, s = this.s, b = this.b;
    f[i] = m[0] * x + m[1] * y + m[2] * z + m[3]; f[i + 1] = m[4] * x + m[5] * y + m[6] * z + m[7]; f[i + 2] = m[8] * x + m[9] * y + m[10] * z + m[11];
    s[k + 12] = Math.round((m[0] * nx + m[1] * ny + m[2] * nz) * 127); s[k + 13] = Math.round((m[4] * nx + m[5] * ny + m[6] * nz) * 127); s[k + 14] = Math.round((m[8] * nx + m[9] * ny + m[10] * nz) * 127);
    b[k + 16] = c >> 16; b[k + 17] = (c >> 8) & 255; b[k + 18] = c & 255; b[k + 19] = a; f[i + 5] = this.id; return this.n++;
  }
  private tri(a: number, b: number, c: number) { if (this.m + 3 > this.ix.length) { const x = new Uint32Array(this.ix.length * 2); x.set(this.ix); this.ix = x; } this.ix[this.m++] = a; this.ix[this.m++] = b; this.ix[this.m++] = c; }
  /** Arête plus sombre que la teinte de la forme. */
  edge(m: Move, a: P3, b: P3, c: number, k = 0.5) {
    if ((this.e + 2) * 5 > this.lf.length) { const f = new Float32Array(this.lf.length * 2); f.set(this.lf); this.lf = f; this.lb = new Uint8Array(f.buffer); }
    for (const q of [a, b]) { const i = this.e * 5, j = this.e * EDGE, f = this.lf, o = this.lb; f[i] = m[0] * q[0] + m[1] * q[1] + m[2] * q[2] + m[3]; f[i + 1] = m[4] * q[0] + m[5] * q[1] + m[6] * q[2] + m[7]; f[i + 2] = m[8] * q[0] + m[9] * q[1] + m[10] * q[2] + m[11]; o[j + 12] = (c >> 16) * k; o[j + 13] = ((c >> 8) & 255) * k; o[j + 14] = (c & 255) * k; o[j + 15] = 255; f[i + 4] = this.id; this.e++; }
  }
  quad(m: Move, p: [P3, P3, P3, P3], n: P3, c: number, a = 255) { const i = p.map((q) => this.vert(m, q[0], q[1], q[2], n[0], n[1], n[2], c, a)); this.tri(i[0], i[1], i[2]); this.tri(i[0], i[2], i[3]); }
  box(m: Move, x: number, y: number, z: number, w: number, h: number, d: number, col: string, a = 255, lines = true) {
    const c = rgb(col), X = x + w, Y = y + h, Z = z + d, A: P3 = [x, y, z], Bb: P3 = [X, y, z], Cc: P3 = [X, Y, z], D: P3 = [x, Y, z], E: P3 = [x, y, Z], F: P3 = [X, y, Z], G: P3 = [X, Y, Z], H: P3 = [x, Y, Z];
    this.quad(m, [E, F, G, H], [0, 0, 1], c, a); this.quad(m, [A, Bb, Cc, D], [0, 0, -1], c, a); this.quad(m, [A, D, H, E], [-1, 0, 0], c, a); this.quad(m, [Bb, Cc, G, F], [1, 0, 0], c, a); this.quad(m, [A, Bb, F, E], [0, -1, 0], c, a); this.quad(m, [D, Cc, G, H], [0, 1, 0], c, a);
    if (lines && Math.max(w, h, d) >= 5) for (const [p, q] of [[E, F], [F, G], [G, H], [H, E], [A, Bb], [Bb, Cc], [Cc, D], [D, A], [A, E], [Bb, F], [Cc, G], [D, H]]) this.edge(m, p, q, c);
  }
  /** Cylindre ou cône porté par un axe, disques compris. */
  rod(m: Move, ax: 'x' | 'y' | 'z', x: number, y: number, z: number, r: number, l: number, col: string, r2 = r, a = 255) {
    const c = rgb(col), big = Math.max(r, r2), n = big < 4 ? 10 : Math.min(44, Math.round(8 + Math.sqrt(big) * 4.6)), at = (u: number, v: number, t: number): P3 => (ax === 'x' ? [x + t, y + u, z + v] : ax === 'y' ? [x + u, y + t, z + v] : [x + u, y + v, z + t]), dir = (u: number, v: number, t: number): P3 => (ax === 'x' ? [t, u, v] : ax === 'y' ? [u, t, v] : [u, v, t]);
    const slope = (r - r2) / (l || 1), k = 1 / Math.hypot(1, slope), side: number[] = [], cap = [0, 1].map((e) => { const q = at(0, 0, e * l), d = dir(0, 0, e ? 1 : -1); return this.vert(m, q[0], q[1], q[2], d[0], d[1], d[2], c, a); }), rim: number[][] = [[], []];
    for (let i = 0; i < n; i++) { const t = (2 * Math.PI * i) / n, cs = Math.cos(t), sn = Math.sin(t), d = dir(cs * k, sn * k, slope * k); [r, r2].forEach((q, e) => { const p = at(cs * q, sn * q, e * l), f = dir(0, 0, e ? 1 : -1); side.push(this.vert(m, p[0], p[1], p[2], d[0], d[1], d[2], c, a)); rim[e].push(this.vert(m, p[0], p[1], p[2], f[0], f[1], f[2], c, a)); }); }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.tri(side[i * 2], side[i * 2 + 1], side[j * 2 + 1]); this.tri(side[i * 2], side[j * 2 + 1], side[j * 2]); this.tri(cap[0], rim[0][i], rim[0][j]); this.tri(cap[1], rim[1][i], rim[1][j]); }
    if (Math.max(r, r2) >= 3) for (let i = 0; i < n; i++) { const t = (2 * Math.PI * i) / n, u = (2 * Math.PI * (i + 1)) / n; [r, r2].forEach((q, e) => { if (q > 1) this.edge(m, at(Math.cos(t) * q, Math.sin(t) * q, e * l), at(Math.cos(u) * q, Math.sin(u) * q, e * l), c, 0.62); }); }
  }
  /** Contour [y, z] extrudé selon x. */
  prism(m: Move, x: number, w: number, p: [number, number][], col: string, a = 255) {
    const c = rgb(col), s = Math.sign(p.reduce((n, q, i) => { const r = p[(i + 1) % p.length]; return n + q[0] * r[1] - r[0] * q[1]; }, 0)) || 1, t = ears(p);
    p.forEach((q, i) => { const r = p[(i + 1) % p.length], L = Math.hypot(r[0] - q[0], r[1] - q[1]) || 1, n: P3 = [0, (s * (r[1] - q[1])) / L, (-s * (r[0] - q[0])) / L]; this.quad(m, [[x, q[0], q[1]], [x + w, q[0], q[1]], [x + w, r[0], r[1]], [x, r[0], r[1]]], n, c, a); this.edge(m, [x, q[0], q[1]], [x + w, q[0], q[1]], c); this.edge(m, [x, q[0], q[1]], [x, r[0], r[1]], c); this.edge(m, [x + w, q[0], q[1]], [x + w, r[0], r[1]], c); });
    for (const e of [0, 1]) { const i = p.map((q) => this.vert(m, x + e * w, q[0], q[1], e ? 1 : -1, 0, 0, c, a)); for (let k = 0; k < t.length; k += 3) this.tri(i[t[k]], i[t[k + 1]], i[t[k + 2]]); }
  }
  /** Plaque de contour quelconque, vue de face. */
  plate(m: Move, p: [number, number][], z: number, col: string) { const c = rgb(col), i = p.map((q) => this.vert(m, q[0], q[1], z, 0, 0, 1, c, 255)), t = ears(p); for (let k = 0; k < t.length; k += 3) this.tri(i[t[k]], i[t[k + 1]], i[t[k + 2]]); }
  /** Fil ou câble : tube le long d'un tracé ; `stripe` : filet d'une seconde teinte. */
  tube(m: Move, path: P3[], r: number, col: string, stripe?: string, n = r > 6 ? 10 : r > 2.2 ? 7 : 6) {
    if (path.length < 2) return; const c = rgb(col), c2 = stripe ? rgb(stripe) : c, L = path.length, dir = (i: number): P3 => { const a = path[Math.max(0, i - 1)], b = path[Math.min(L - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l]; };
    let t = dir(0), u: P3 = Math.abs(t[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0], last: number[] = [];
    for (let i = 0; i < L; i++) {
      t = dir(i); const k = u[0] * t[0] + u[1] * t[1] + u[2] * t[2]; let v: P3 = [u[0] - k * t[0], u[1] - k * t[1], u[2] - k * t[2]]; const l = Math.hypot(v[0], v[1], v[2]); if (l < 1e-4) v = Math.abs(t[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]; else v = [v[0] / l, v[1] / l, v[2] / l]; u = v;
      const w: P3 = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]], p = path[i], ring: number[] = [];
      for (let q = 0; q < n; q++) { const a = (2 * Math.PI * q) / n, x = Math.cos(a), y = Math.sin(a), d: P3 = [u[0] * x + w[0] * y, u[1] * x + w[1] * y, u[2] * x + w[2] * y]; ring.push(this.vert(m, p[0] + d[0] * r, p[1] + d[1] * r, p[2] + d[2] * r, d[0], d[1], d[2], stripe && q >= n - 2 ? c2 : c, 255)); }
      if (i) for (let q = 0; q < n; q++) { const j = (q + 1) % n; this.tri(last[q], ring[q], ring[j]); this.tri(last[q], ring[j], last[j]); } else { const e = this.vert(m, p[0], p[1], p[2], -t[0], -t[1], -t[2], c, 255); for (let q = 0; q < n; q++) this.tri(e, ring[q], ring[(q + 1) % n]); }
      if (i === L - 1) { const e = this.vert(m, p[0], p[1], p[2], t[0], t[1], t[2], c, 255); for (let q = 0; q < n; q++) this.tri(e, ring[q], ring[(q + 1) % n]); } last = ring;
    }
  }
  /** Ajoute une forme d'appareil ; les textes sont rendus à part. */
  add(m: Move, p: Prim) { if (p.k === 'b') this.box(m, p.x, p.y, p.z, p.w, p.h, p.d, p.c, p.a ? Math.round(p.a * 255) : 255); else if (p.k === 'c') this.rod(m, p.ax, p.x, p.y, p.z, p.r, p.l, p.c, p.r2, p.a ? Math.round(p.a * 255) : 255); else if (p.k === 'p') this.prism(m, p.x, p.w, p.pts, p.c, p.a ? Math.round(p.a * 255) : 255); }
}
