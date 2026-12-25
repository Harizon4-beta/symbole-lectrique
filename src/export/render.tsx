import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { Project } from '../model/types';
import { allSyms, crossRefs, farEnds, isJump } from '../model/devices';
import { buildNetlist } from '../model/netlist';
import { wireNumbers } from '../model/numbers';
import { sheetOf } from '../model/sheet';
import { FolioContent, SheetFrame } from '../render/FolioSvg';
import { fullBox } from '../render/SymbolG';
import { progSheets, type ProgSheet } from '../plc/sheets';
import { ProgSheetArt } from '../program/Sheet';
import regular from '../assets/draw-500.ttf?inline';
import bold from '../assets/draw-700.ttf?inline';

const FAMILY = 'RobotoDraw';
const b64 = (uri: string) => uri.slice(uri.indexOf(',') + 1);

/** Dessine une page et la rend sous forme de SVG autonome. */
function page(p: Project, children: ReactNode): SVGSVGElement {
  const s = sheetOf(p.format), box = document.createElement('div'), root = createRoot(box);
  flushSync(() => root.render(<svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${s.w} ${s.h}`} width={`${s.mmW}mm`} height={`${s.mmH}mm`}>{children}</svg>));
  const svg = box.querySelector('svg')!.cloneNode(true) as SVGSVGElement;
  root.unmount();
  svg.querySelectorAll('text:not([font-family=courier])').forEach((t) => {
    t.setAttribute('font-family', FAMILY);
    t.setAttribute('font-weight', t.getAttribute('font-weight') === '700' ? 'bold' : 'normal');
  });
  return svg;
}
/** Folio identique à ce qui est affiché. `whole` : dossier complet, dont le nombre de pages figure au cartouche. */
export function folioSvg(p: Project, index: number, whole: Pick<Project, 'format' | 'name' | 'meta' | 'folios'> = p): SVGSVGElement {
  const net = buildNetlist(p);
  return page(p, <><SheetFrame p={whole} index={index} /><FolioContent p={p} f={p.folios[index]} dots={net.dots[index]} refs={crossRefs(p)} numbers={p.opts.nums ? wireNumbers(p, net) : undefined} /></>);
}
/** Dossier complet : les folios, puis les pages des programmes. */
function dossier(p: Project): { whole: Project; progs: ProgSheet[] } {
  const progs = progSheets(p);
  return { progs, whole: { ...p, folios: [...p.folios, ...progs.map((s) => ({ id: s.title, title: s.title, syms: [], wires: [], texts: [], frames: [] }))] } };
}

export function svgText(p: Project, index: number): string {
  const svg = folioSvg(p, index), st = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  st.textContent = `@font-face{font-family:${FAMILY};font-weight:400;src:url(data:font/ttf;base64,${b64(regular)})}@font-face{font-family:${FAMILY};font-weight:700;src:url(data:font/ttf;base64,${b64(bold)})}`;
  svg.prepend(st);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(svg)}`;
}

export async function pngBlob(p: Project, index: number): Promise<Blob> {
  const s = sheetOf(p.format), k = 3508 / s.w;
  const img = new Image();
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText(p, index))}`;
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('image')); img.src = src; });
  await img.decode().catch(() => undefined);
  const c = document.createElement('canvas');
  c.width = Math.round(s.w * k); c.height = Math.round(s.h * k);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('png'))), 'image/png'));
}

export async function pdfBlob(p: Project): Promise<Blob> {
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([import('jspdf'), import('svg2pdf.js')]);
  const s = sheetOf(p.format), { whole, progs } = dossier(p);
  // Toucher un renvoi de folio ouvre la page de son autre bout.
  const refs = crossRefs(p), jumps = p.opts.refs ? allSyms(p).filter((d) => isJump(d.def)).flatMap((d) => farEnds(p, d.s.id).slice(0, 1).map((to) => ({ from: d.folio, to: to.folio, b: fullBox(d.def, d.s, refs.contacts.get(d.s.id)) }))) : [];
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: [s.mmW, s.mmH], compress: true });
  doc.addFileToVFS('r.ttf', b64(regular)); doc.addFont('r.ttf', FAMILY, 'normal');
  doc.addFileToVFS('b.ttf', b64(bold)); doc.addFont('b.ttf', FAMILY, 'bold');
  doc.setProperties({ title: p.name, author: p.meta.author, subject: 'Schéma électrique' });
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden';
  document.body.append(host);
  try {
    for (let i = 0; i < whole.folios.length; i++) {
      if (i) doc.addPage([s.mmW, s.mmH], 'landscape');
      const extra = progs[i - p.folios.length], svg = extra ? page(p, <><SheetFrame p={whole} index={i} /><ProgSheetArt sheet={extra} format={p.format} /></>) : folioSvg(p, i, whole);
      host.replaceChildren(svg);
      await svg2pdf(svg, doc, { x: 0, y: 0, width: s.mmW, height: s.mmH });
      for (const { b, to } of jumps.filter((j) => j.from === i)) doc.link(b.x / 4, b.y / 4, b.w / 4, b.h / 4, { pageNumber: to + 1 });
      doc.outline.add(null, `${i + 1}. ${whole.folios[i].title}`, { pageNumber: i + 1 });
    }
  } finally { host.remove(); }
  return doc.output('blob');
}
