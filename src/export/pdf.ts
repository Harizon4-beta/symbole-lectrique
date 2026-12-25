// Petit générateur PDF vectoriel : une page, Helvetica standard (encodage WinAnsi).
import type { Sheet } from './sheet';

const W: Record<string, number> = {};
' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~'.split('').forEach((c, i) => {
  W[c] = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584][i];
});
Object.assign(W, { 'Ø': 778, '°': 400, '±': 584, '×': 584, '·': 278, '–': 556, '—': 1000, '’': 222, '«': 556, '»': 556, 'œ': 944, '€': 556, '²': 333, '³': 333, 'µ': 556 });
const SPECIAL: Record<string, number> = { '€': 128, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '…': 133, 'Œ': 140, 'œ': 156 };
/** largeur d'un texte, pour une taille de 1 */
export const textWidth = (s: string, bold = false) => [...s].reduce((t, c) => t + (W[c] ?? W[c.normalize('NFD')[0]] ?? 556), 0) / 1000 * (bold ? 1.06 : 1);

export function toPDF(sheet: Sheet, title: string): Uint8Array {
  const K = 72 / 25.4, H = sheet.h; const n = (v: number) => (+v.toFixed(3)).toString(); const X = (x: number) => n(x * K), Y = (y: number) => n((H - y) * K);
  const col = (c = '#000000', op: string) => [1, 3, 5].map(i => n(parseInt(c.slice(i, i + 2), 16) / 255)).join(' ') + ' ' + op;
  const str = (s: string) => '(' + [...s].map(c => { let k = SPECIAL[c] ?? c.charCodeAt(0); if (k > 255) k = 63; return k < 32 || k > 126 || '()\\'.includes(c) ? '\\' + k.toString(8).padStart(3, '0') : c; }).join('') + ')';
  const o: string[] = ['1 J 1 j'];
  for (const it of sheet.items) {
    if (it.t === 'path') {
      const d = it.d.map(c => c[0] === 'Z' ? 'h' : c[0] === 'C' ? `${X(c[1])} ${Y(c[2])} ${X(c[3])} ${Y(c[4])} ${X(c[5])} ${Y(c[6])} c` : `${X(c[1])} ${Y(c[2])} ${c[0] === 'M' ? 'm' : 'l'}`).join('\n');
      if (it.fill) o.push(`${col(it.fill, 'rg')}\n${d}\nf`);
      else o.push(`${col(it.col, 'RG')} ${n((it.w ?? 0.25) * K)} w [${(it.dash ?? []).map(x => n(x * K)).join(' ')}] 0 d\n${d}\nS`);
    } else {
      const sz = it.size * K / 0.716, w = textWidth(it.s, it.bold) * sz * (it.anchor === 'middle' ? 0.5 : it.anchor === 'end' ? 1 : 0); const a = (it.rot ?? 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
      o.push(`BT /${it.bold ? 'F2' : 'F1'} ${n(sz)} Tf ${col(it.col, 'rg')} ${n(c)} ${n(s)} ${n(-s)} ${n(c)} ${n(it.x * K - w * c)} ${n((H - it.y) * K - w * s)} Tm ${str(it.s)} Tj ET`);
    }
  }
  const stream = o.join('\n'); const hex = (s: string) => '<FEFF' + [...s].map(c => c.charCodeAt(0).toString(16).padStart(4, '0')).join('') + '>';
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(sheet.w * K)} ${n(sheet.h * K)}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>`,
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, ...['Helvetica', 'Helvetica-Bold'].map(f => `<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`), `<< /Title ${hex(title)} /Producer (Atelier CAO) >>`];
  let s = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const off: number[] = []; objs.forEach((b, i) => { off.push(s.length); s += `${i + 1} 0 obj\n${b}\nendobj\n`; });
  const x = s.length; s += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map(v => String(v).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Uint8Array.from(s, c => c.charCodeAt(0) & 255);
}
