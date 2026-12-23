import type { Screen } from '../src/ino/board';

const char = (c: number) => (c >= 32 && c < 127 ? String.fromCharCode(c) : c === 0xdf ? '°' : c < 16 ? String(c & 7) : '#');
/** Montre un écran simulé en caractères : un demi-carré par point, et un résumé des couleurs pour un écran TFT. */
export function drawn(s: Screen): string {
  switch (s.k) {
    case 'lcd': return `${Array.from({ length: s.rows }, (_, r) => `|${s.cells.slice(r * s.cols, (r + 1) * s.cols).map(char).join('')}|`).join('\n')}\n${s.light ? 'éclairé' : 'éteint'}, curseur ${s.cursor}`;
    case 'dots': {
      const on = (x: number, y: number) => (s.bits[x + (y >> 3) * s.w] >> (y & 7)) & 1;
      const rows = Array.from({ length: s.h / 2 }, (_, r) => Array.from({ length: s.w }, (_, x) => ' ▀▄█'[on(x, 2 * r) + 2 * on(x, 2 * r + 1)]).join('').trimEnd());
      return `${rows.join('\n').trimEnd()}${s.invert ? '\ninversé' : ''}`;
    }
    case 'digits': return `${s.segs.map((v) => v.toString(2).padStart(8, '0')).join(' ')}, lumière ${s.bright}`;
    case 'pix': {
      const m = new Map<number, number>();
      for (const c of s.px) m.set(c, (m.get(c) ?? 0) + 1);
      return `${s.w} × ${s.h}, tourné ${s.rot} : ${[...m].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 8).map(([c, n]) => `${c.toString(16).padStart(4, '0')} × ${n}`).join(', ')}`;
    }
    case 'leds': return s.rgb.join(' ');
  }
}
