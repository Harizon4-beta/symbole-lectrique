import { dot, toLocal } from './math';
import type { EdgeMeta, Frame, Sketch, V2, V3 } from './types';

/** Met à jour les coordonnées d'une entité liée au modèle. Renvoie false si la projection n'est pas exploitable. */
export function projectEdge(sk: Sketch, id: string, m: EdgeMeta, f: Frame): boolean {
  const e = sk.ents.find(x => x.id === id); if (!e) return false;
  const L = (p: V3): V2 => { const q = toLocal(f, p); return [q[0], q[1]]; };
  const set = (pid: string, v: V2) => { sk.pts[pid] = { x: v[0], y: v[1] }; };
  if (e.t === 'line' && m.t === 'line') {
    // garde le sens précédent pour ne pas retourner la géométrie qui s'y accroche
    const a = L(m.p0), b = L(m.p1), p = sk.pts[e.a], q = sk.pts[e.b]; const d = (u: { x: number; y: number }, v: V2) => Math.hypot(u.x - v[0], u.y - v[1]);
    const flip = p && q && d(p, a) + d(q, b) > d(p, b) + d(q, a); set(e.a, flip ? b : a); set(e.b, flip ? a : b); return true;
  }
  if (m.t === 'circle' && Math.abs(Math.abs(dot(m.ax!, f.z)) - 1) < 1e-6) {
    if (e.t === 'circle' && m.closed) { set(e.o, L(m.c!)); e.r = m.r!; return true; }
    if (e.t === 'arc' && !m.closed) { const s = dot(m.ax!, f.z) > 0; set(e.o, L(m.c!)); set(e.a, L(s ? m.p0 : m.p1)); set(e.b, L(s ? m.p1 : m.p0)); return true; }
  }
  return false;
}
