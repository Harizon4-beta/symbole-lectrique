/* Couleurs du code, ligne par ligne : une ligne qui n'a pas changé n'est pas relue. */

export type Hue = 'c' | 's' | 'n' | 'k' | 't' | 'f' | 'p' | 'v';
export interface Bit { s: string; h?: Hue }
const set = (s: string) => new Set(s.split(' '));
const KEY = set('if else for while do switch case default break continue return goto new delete sizeof true false nullptr NULL struct class enum union typedef using public private protected this operator');
const TYPE = set('void int long short char float double bool boolean byte word unsigned signed const static volatile extern inline constexpr register auto String size_t int8_t uint8_t int16_t uint16_t int32_t uint32_t int64_t uint64_t PROGMEM IRAM_ATTR');
export const WORDS = [...KEY, ...TYPE];
const RE = /(\/\/.*)|(\/\*.*?(?:\*\/|$))|("(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?)|(^\s*#\s*\w*)|(\b\d[\w.]*|\.\d\w*)|([A-Za-z_]\w*)(?=(\s*\()?)|\s+|./g;

const seen = new Map<string, { bits: Bit[]; open: boolean }>();
/** Couleurs d'une ligne. `open` : elle commence dans un commentaire ; au retour, elle finit dans un commentaire. */
export function color(line: string, open: boolean): { bits: Bit[]; open: boolean } {
  const key = (open ? '*' : ' ') + line, was = seen.get(key);
  if (was) return was;
  const bits: Bit[] = [], put = (s: string, h?: Hue) => { const l = bits[bits.length - 1]; if (l && l.h === h) l.s += s; else if (s) bits.push(h ? { s, h } : { s }); };
  let rest = line, on = open;
  if (on) { const i = line.indexOf('*/'); put(i < 0 ? line : line.slice(0, i + 2), 'c'); rest = i < 0 ? '' : line.slice(i + 2); on = i < 0; }
  const include = !open && /^\s*#\s*include\b/.test(line);
  RE.lastIndex = 0;
  for (let m = RE.exec(rest); m; m = RE.exec(rest)) {
    const [s, c, b, q, p, n, w, call] = m;
    if (b) on = !b.endsWith('*/') || b.length < 4;
    if (include && s === '<') { const i = rest.indexOf('>', m.index), j = i < 0 ? rest.length : i + 1; put(rest.slice(m.index, j), 's'); RE.lastIndex = j; continue; }
    put(s, c || b ? 'c' : q ? 's' : p ? 'p' : n ? 'n' : w ? (KEY.has(w) ? 'k' : TYPE.has(w) ? 't' : call !== undefined ? 'f' : /^[A-Z][A-Z\d_]+$/.test(w) ? 'v' : undefined) : undefined);
  }
  if (seen.size > 4000) seen.clear();
  const out = { bits, open: on };
  seen.set(key, out);
  return out;
}
