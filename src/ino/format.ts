import type { Vm } from './vm';
import type { Val } from './ops';

/* Mise en forme des nombres et des textes, comme sur la carte. Un texte est une suite d'octets, un par caractère. */

/** Entier dans une base, comme Print : chiffres majuscules. */
export const inBase = (v: Val, base: number, upper = true) => { const s = v.toString(base < 2 || base > 36 ? 10 : base); return upper ? s.toUpperCase() : s; };

/** Nombre à virgule affiché par print() : la carte calcule chaque décimale, avec la précision de son type. */
export function printFloat(v: number, digits: number, single: boolean): string {
  const f = single ? Math.fround : (x: number) => x;
  if (Number.isNaN(v)) return 'nan';
  if (!Number.isFinite(v)) return 'inf';
  if (v > 4294967040 || v < -4294967040) return 'ovf';
  let s = v < 0 ? '-' : '', x = Math.abs(v), half = 0.5;
  digits &= 255;
  for (let i = 0; i < digits; i++) half = f(half / 10);
  x = f(x + half);
  const int = Math.trunc(x);
  let rest = f(x - int);
  s += String(int);
  if (digits > 0) s += '.';
  for (let i = 0; i < digits; i++) { rest = f(rest * 10); const d = Math.trunc(rest); s += String(d); rest = f(rest - d); }
  return s;
}
/** Nombre à virgule converti par dtostrf() et String(). */
export function fixed(v: number, width: number, prec: number, single: boolean): string {
  let s: string;
  if (Number.isNaN(v)) return single ? 'NAN'.padStart(Math.abs(width)) : 'nan';
  if (!Number.isFinite(v)) return single ? (v < 0 ? '-INF' : 'INF').padStart(Math.abs(width)) : 'inf';
  if (single) {
    // La carte n'a que huit chiffres significatifs au plus : les suivants sont des zéros.
    const n = Math.floor(Math.log10(Math.abs(v) || 1)) + 1, cut = Math.min(prec, Math.max(0, 8 - n));
    s = n > 8 ? String(Number(Math.abs(v).toPrecision(8))) : Math.abs(v).toFixed(cut);
    if (s.includes('e')) s = BigInt(Math.round(Number(s))).toString();
    if (prec > cut) s += (cut ? '' : '.') + '0'.repeat(prec - cut);
  } else {
    let half = 2;
    for (let i = 0; i < prec; i++) half *= 10;
    let x = Math.abs(v) + 1 / half, ten = 1, n = 1;
    while (x >= 10 * ten) { ten *= 10; n++; }
    x /= ten;
    s = '';
    for (let i = 0; i < n + prec; i++) { if (i === n) s += '.'; const d = Math.trunc(x); s += String(d); x = (x - d) * 10; }
  }
  if (v < 0 || (single && Object.is(v, -0))) s = `-${s}`;
  return width < 0 ? (single ? s.padEnd(-width) : s) : s.padStart(width);
}

const num = (v: Val, size: number, signed: boolean): bigint => { const b = BigInt(typeof v === 'number' ? Math.trunc(v) || 0 : v); return signed ? BigInt.asIntN(size * 8, b) : BigInt.asUintN(size * 8, b); };
/** Arrondi du C : un nombre juste au milieu va au chiffre pair, alors que JavaScript prend le plus grand. `f` écrit `v` avec `p` décimales. */
function even(f: (p: number) => string, p: number): string {
  const s = f(p), [m, e = ''] = f(Math.min(100, p + 50)).split('e'), at = m.indexOf('.') + 1 + p;
  if (p > 50 || !/^50*$/.test(m.slice(at))) return s;
  const cut = p ? m.slice(0, at) : m.slice(0, at - 1);
  return Number(cut[cut.length - 1]) % 2 ? s : cut + (e && `e${e}`);
}
/** printf : `arg` donne les valeurs l'une après l'autre. */
export function format(m: Vm, f: string, args: Val[], esp: boolean): string {
  let i = 0;
  // Sur une carte Arduino, une largeur donnée par * n'existe pas : l'affichage s'arrête là.
  if (!esp) f = f.replace(/%[-+ #0]*(?:\d+)?(?:\.\d*)?\*[^]*$/, '');
  const next = () => (i < args.length ? args[i++] : 0), int = esp ? 4 : 2;
  return f.replace(/%([-+ #0]*)(\*|\d+)?(?:\.(\*|\d*))?(hh|h|ll|l|z|t|j)?([a-zA-Z%])/g, (all, fl: string, w: string | undefined, pr: string | undefined, len: string | undefined, c: string) => {
    if (c === '%') return '%';
    let width = w === '*' ? Number(next()) : Number(w ?? 0), left = fl.includes('-');
    if (width < 0) { left = true; width = -width; }
    const prec = pr === undefined ? undefined : pr === '*' ? Number(next()) : Number(pr || 0), size = len === 'll' ? 8 : len === 'l' ? 4 : !esp ? 2 : len === 'hh' ? 1 : len === 'h' ? 2 : int;
    let s: string, sg = '';
    switch (c) {
      case 'd': case 'i': { const v = num(next(), size, true); s = (v < 0n ? -v : v).toString(); sg = v < 0n ? '-' : fl.includes('+') ? '+' : fl.includes(' ') ? ' ' : ''; break; }
      case 'u': s = num(next(), size, false).toString(); break;
      case 'x': case 'X': { const v = num(next(), size, false); s = v.toString(16); if (fl.includes('#') && v) sg = '0x'; if (c === 'X') { s = s.toUpperCase(); sg = sg.toUpperCase(); } break; }
      case 'o': s = num(next(), size, false).toString(8); if (fl.includes('#') && s !== '0') s = `0${s}`; break;
      case 'c': s = String.fromCharCode(Number(next()) & 255); return left ? s.padEnd(width) : s.padStart(width);
      case 's': case 'S': s = m.cstr(Number(next()), prec ?? 0xffff); if (prec !== undefined) s = s.slice(0, prec); return left ? s.padEnd(width) : s.padStart(width);
      case 'p': s = (esp ? '0x' : '0x') + Number(next()).toString(16); return left ? s.padEnd(width) : s.padStart(width);
      case 'f': case 'F': case 'e': case 'E': case 'g': case 'G': {
        const v = Number(next());
        if (!esp) return left ? '?'.padEnd(width) : '?'.padStart(width);
        const p = prec ?? 6, a = Math.abs(v);
        sg = v < 0 || Object.is(v, -0) ? '-' : fl.includes('+') ? '+' : fl.includes(' ') ? ' ' : '';
        const exp = (x: string) => x.replace(/e([+-])(\d)$/, 'e$10$2');
        if (!Number.isFinite(v)) { s = Number.isNaN(v) ? 'nan' : 'inf'; fl = fl.replace('0', ''); if (Number.isNaN(v)) sg = ''; } else if (c === 'f' || c === 'F') s = a >= 1e21 ? BigInt(a).toString() + (p ? `.${'0'.repeat(p)}` : '') : even((x) => a.toFixed(x), Math.min(100, p)); else if (c === 'e' || c === 'E') s = exp(even((x) => a.toExponential(x), p)); else {
          const q = p || 1, y = even((k) => a.toExponential(k), q - 1), x = a ? Number(y.split('e')[1]) : 0;
          s = x < -4 || x >= q ? exp(y) : even((k) => a.toFixed(k), q - 1 - x);
          if (!fl.includes('#') && s.includes('.')) s = s.replace(/\.?0+(e|$)/, '$1');
        }
        if (c < 'a') s = s.toUpperCase();
        if (fl.includes('0') && !left) s = s.padStart(width - sg.length, '0');
        s = sg + s;
        return left ? s.padEnd(width) : s.padStart(width);
      }
      default: return all;
    }
    if (prec !== undefined) { s = s.padStart(prec, '0'); if (!prec && s === '0' && esp) s = ''; } else if (fl.includes('0') && !left) s = s.padStart(width - sg.length, '0');
    s = sg + s;
    return left ? s.padEnd(width) : s.padStart(width);
  });
}
/** Début d'un texte qui forme un nombre entier. */
export function parseInteger(s: string, base = 10): { v: bigint; n: number } {
  const m = /^\s*([+-]?)/.exec(s)!;
  let i = m[0].length, v = 0n;
  if ((base === 0 || base === 16) && /^0[xX][\da-fA-F]/.test(s.slice(i, i + 3))) { i += 2; base = 16; } else if (base === 0) base = s[i] === '0' ? 8 : 10;
  const from = i;
  for (; i < s.length; i++) { const d = parseInt(s[i], 36); if (Number.isNaN(d) || d >= base) break; v = v * BigInt(base) + BigInt(d); }
  return i === from ? { v: 0n, n: 0 } : { v: m[1] === '-' ? -v : v, n: i };
}
export function parseReal(s: string): { v: number; n: number } { const m = /^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(s); return m ? { v: Number(m[0]), n: m[0].length } : { v: 0, n: 0 }; }

/** sscanf : range les valeurs lues dans `s` aux adresses données, et rend leur nombre. */
export function scanf(m: Vm, s: string, f: string, to: number[], esp: boolean): number {
  let i = 0, k = 0, n = 0;
  const int = esp ? 4 : 2, set = (size: number, a: number, v: bigint) => { if (size === 1) m.put(2, a, Number(v & 255n)); else if (size === 2) m.put(4, a, Number(v & 0xffffn)); else if (size === 4) m.put(6, a, Number(v & 0xffffffffn)); else m.put(8, a, v); };
  for (let j = 0; j < f.length; j++) {
    const c = f[j];
    if (/\s/.test(c)) { while (/\s/.test(s[i] ?? '')) i++; continue; }
    const x = c === '%' ? /^%(\*?)(\d*)(hh|h|ll|l)?([diuxXocsfeEgGn%]|\[\^?\]?[^\]]*\])/.exec(f.slice(j)) : null;
    if (!x) { if (s[i] !== c) return n || (i >= s.length ? -1 : 0); i++; continue; }
    j += x[0].length - 1;
    const [, skip, w, len, t] = x, size = len === 'll' ? 8 : len === 'l' ? 4 : len === 'hh' ? 1 : len === 'h' ? 2 : int;
    if (t === 'n') { set(int, to[k++], BigInt(i)); continue; }
    if (t !== 'c' && t[0] !== '[') while (/\s/.test(s[i] ?? '')) i++;
    if (i >= s.length) return n || -1;
    const rest = s.slice(i, w ? i + Number(w) : undefined);
    let used = 0;
    if (/[diuxXo]/.test(t)) {
      const r = parseInteger(rest, t === 'i' ? 0 : /[xX]/.test(t) ? 16 : t === 'o' ? 8 : 10);
      used = r.n;
      if (used && !skip) set(size, to[k++], r.v);
    } else if (/[feEgG]/.test(t)) { const r = esp ? parseReal(rest) : { v: 0, n: 0 }; used = r.n; if (used && !skip) m.put(len === 'l' ? 10 : 9, to[k++], r.v); }
    else if (t === 'c') { used = Number(w || 1); if (!skip) for (let q = 0, a = to[k++]; q < used; q++) m.put(2, a + q, s.charCodeAt(i + q) || 0); }
    else {
      const r = t === 's' ? /^\S+/.exec(rest) : new RegExp(`^${t.replace(/\\/g, '\\\\').replace(/^\[(\^?)\]/, '[$1\\]')}+`).exec(rest);
      used = r?.[0].length ?? 0;
      if (used && !skip) m.setStr(to[k++], r![0]);
    }
    if (!used) return n;
    i += used;
    if (!skip) n++;
  }
  return n;
}
const decoder = new TextDecoder();
/** Texte de la carte, rangé octet par octet, tel qu'il se lit : « é » y occupe deux octets. */
export const readable = (s: string) => (/[\x80-\xff]/.test(s) ? decoder.decode(Uint8Array.from(s, (c) => c.charCodeAt(0))) : s);
