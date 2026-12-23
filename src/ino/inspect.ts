import type { Board } from './board';
import { printFloat, readable } from './format';
import { isFloat, isWide, SIZE, type T } from './types';
import type { Vm } from './vm';

const MANY = 12;
/** Taille d'un élément de tableau que l'on sait montrer. */
const sizeOf = (t: T, ptr: number): number => (t.k === 'num' ? SIZE[t.r] : t.k === 'ptr' ? ptr : t.k === 'arr' ? t.n * sizeOf(t.of, ptr) : t.k === 'rec' ? t.size : 0);
/** Valeur rangée en `a`, écrite comme dans un programme. Vide si elle ne dirait rien. */
function text(m: Vm<Board>, t: T, a: number): string {
  if (t.k === 'num') {
    const v = m.get(t.r, a);
    if (t.en) { const e = t.en.l.find((x) => x.v === Number(v)); if (e) return e.n; }
    if (t.n === 'bool') return v ? 'true' : 'false';
    if (t.n === 'char') { const c = Number(v) & 255; return c >= 32 && c < 127 ? `'${String.fromCharCode(c)}'` : String(v); }
    return isWide(t.r) ? String(v) : isFloat(t.r) ? (Number.isFinite(v) ? printFloat(v as number, 3, true).replace(/\.?0+$/, '') : printFloat(v as number, 2, true)) : String(v);
  }
  if (t.k === 'rec') return t.n === 'String' ? `"${readable(m.text(a))}"` : '';
  if (t.k !== 'arr' || t.n < 1) return '';
  if (t.of.k === 'num' && t.of.n === 'char') return `"${readable(m.cstr(a, t.n))}"`;
  const step = sizeOf(t.of, m.b.target.esp ? 4 : 2), l: string[] = [];
  for (let i = 0; i < Math.min(t.n, MANY); i++) { const s = text(m, t.of, a + i * step); if (!s) return ''; l.push(s); }
  return `{${l.join(', ')}${t.n > MANY ? ', …' : ''}}`;
}
/** Variables globales du croquis et leur valeur. Une constante ne change pas : on ne la montre pas. */
export function inspect(m: Vm<Board>): { n: string; v: string }[] {
  return m.b.globals.flatMap(({ n, t, a }) => { if (t.cst || (t.k === 'arr' && t.of.cst)) return []; try { const v = text(m, t, a); return v ? [{ n, v }] : []; } catch { return []; } });
}
