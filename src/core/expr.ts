/** Évalue une saisie numérique : nombres (virgule ou point, suivis au besoin de m, cm ou mm), + - * / ( ). Renvoie null si invalide. */
export function evalExpr(src: string): number | null {
  const s = src.replace(/,/g, '.').replace(/[×x]/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\s|°/g, '');
  let i = 0;
  const num = (): number => {
    if (s[i] === '(') { i++; const v = sum(); if (s[i] !== ')') throw 0; i++; return v; }
    if (s[i] === '-') { i++; return -num(); }
    if (s[i] === '+') { i++; return num(); }
    const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
    if (!m) throw 0;
    i += m[0].length; const u = /^(mm|cm|m)/.exec(s.slice(i))?.[0] ?? ''; i += u.length;
    return parseFloat(m[0]) * (u === 'm' ? 1000 : u === 'cm' ? 10 : 1);
  };
  const prod = (): number => {
    let v = num();
    while (s[i] === '*' || s[i] === '/') { const o = s[i++]; const w = num(); v = o === '*' ? v * w : v / w; }
    return v;
  };
  const sum = (): number => {
    let v = prod();
    while (s[i] === '+' || s[i] === '-') { const o = s[i++]; const w = prod(); v = o === '+' ? v + w : v - w; }
    return v;
  };
  try { const v = sum(); return i === s.length && s.length && isFinite(v) ? v : null; } catch { return null; }
}

/** Format français court : 12,5 */
export const fmt = (v: number, dec = 3): string => {
  const r = Math.abs(v) < 0.5 * 10 ** -dec ? 0 : v;
  return r.toFixed(dec).replace(/\.?0+$/, '').replace('.', ',');
};
