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
import { Elevation, Front, outline, textOf } from '../plan/Front';
import { has3d } from '../plan/gl';
import { planOf } from '../plan/layout';
import { photos } from '../plan/photo';
import { sceneOf } from '../plan/scene';
import { PlanSheetArt } from '../plan/Sheet';
import { planSheets } from '../plan/sheets';
import { progSheets } from '../plc/sheets';
import { ProgSheetArt } from '../program/Sheet';
import regular from '../assets/draw-500.ttf?inline';
import bold from '../assets/draw-700.ttf?inline';

const FAMILY = 'RobotoDraw';
const b64 = (uri: string) => uri.slice(uri.indexOf(',') + 1);

/** Dessine une feuille et la rend sous forme de SVG autonome. */
function draw(view: string, mmW: number, mmH: number, children: ReactNode): SVGSVGElement {
  const box = document.createElement('div'), root = createRoot(box);
  flushSync(() => root.render(<svg xmlns="http://www.w3.org/2000/svg" viewBox={view} width={`${mmW}mm`} height={`${mmH}mm`}>{children}</svg>));
  const svg = box.querySelector('svg')!.cloneNode(true) as SVGSVGElement;
  root.unmount();
  svg.querySelectorAll('text:not([font-family=courier])').forEach((t) => {
    t.setAttribute('font-family', FAMILY);
    t.setAttribute('font-weight', t.getAttribute('font-weight') === '700' ? 'bold' : 'normal');
  });
  return svg;
}
const page = (p: Project, children: ReactNode) => { const s = sheetOf(p.format); return draw(`0 0 ${s.w} ${s.h}`, s.mmW, s.mmH, children); };
/** Folio identique à ce qui est affiché. `whole` : dossier complet, dont le nombre de pages figure au cartouche. */
export function folioSvg(p: Project, index: number, whole: Pick<Project, 'format' | 'name' | 'meta' | 'folios'> = p): SVGSVGElement {
  const net = buildNetlist(p);
  return page(p, <><SheetFrame p={whole} index={index} /><FolioContent p={p} f={p.folios[index]} dots={net.dots[index]} refs={crossRefs(p)} numbers={p.opts.nums ? wireNumbers(p, net) : undefined} /></>);
}
/** Pages qui suivent les folios : les programmes, puis l'implantation si elle est jointe. `only` : l'implantation seule. */
async function extras(p: Project, only: boolean): Promise<{ title: string; art: ReactNode }[]> {
  const plans = only || p.plan?.pdf !== false ? planSheets(p, has3d()) : [], shots = await photos(p, plans.flatMap((s) => s.blocks.flatMap((b) => (b.k === 'picture' ? [{ at: b.at, shut: b.shut, w: Math.round(b.w * 2), h: Math.round(b.h * 2) }] : []))));
  return [...(only ? [] : progSheets(p)).map((s) => ({ title: s.title, art: <ProgSheetArt sheet={s} format={p.format} /> })), ...plans.map((s) => ({ title: s.title, art: <PlanSheetArt sheet={s} format={p.format} shots={shots} /> }))];
}

/** Plan coté à l'échelle 1 : un coffret, porte ouverte puis façade, ou l'élévation de l'ensemble. */
export function planSvg(p: Project, at: string): string {
  const o = planOf(p), c = [...o.cabs, ...(o.field ? [o.field] : [])].find((q) => q.key === at);
  if (!c) { const scene = sceneOf(o), l = scene.cabs, x = l[0].box.min[0] - 160, w = l[l.length - 1].box.max[0] + 160 - x, h = Math.max(600, ...l.map((q) => q.box.max[1])) + 130; return alone(draw(`${x} ${-h} ${w} ${h + 40}`, w, h + 40, <Elevation o={o} scene={scene} dims tags />)); }
  const f = textOf(c.h), only = c.enc?.kind === 'buttons', front = c.items.some((i) => i.on === 'door'), views = only ? [true] : front ? [false, true] : [false], top = f * 4 + Math.max(0, ...c.items.map((i) => -i.y)), step = c.w + f * 8, w = step * views.length, h = top + c.h + f * 4.6;
  return alone(draw(`${-f * 4} ${-top} ${w} ${h}`, w, h, views.map((door, i) => <g key={i} transform={`translate(${i * step - outline(c, door).x} 0)`}><Front c={c} door={door} /></g>)));
}

export const svgText = (p: Project, index: number) => alone(folioSvg(p, index));
/** Fichier SVG qui emporte ses polices. */
function alone(svg: SVGSVGElement): string {
  const st = document.createElementNS('http://www.w3.org/2000/svg', 'style');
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

/** Dossier PDF. `only` : les seules pages d'implantation. */
export async function pdfBlob(p: Project, only = false): Promise<Blob> {
  const [{ jsPDF }, { svg2pdf }, more] = await Promise.all([import('jspdf'), import('svg2pdf.js'), extras(p, only)]);
  const s = sheetOf(p.format), own = only ? [] : p.folios, whole: Project = { ...p, folios: [...own, ...more.map((m) => ({ id: m.title, title: m.title, syms: [], wires: [], texts: [], frames: [] }))] };
  // Toucher un renvoi de folio ouvre la page de son autre bout.
  const refs = crossRefs(p), jumps = p.opts.refs && !only ? allSyms(p).filter((d) => isJump(d.def)).flatMap((d) => farEnds(p, d.s.id).slice(0, 1).map((to) => ({ from: d.folio, to: to.folio, b: fullBox(d.def, d.s, refs.contacts.get(d.s.id)) }))) : [];
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: [s.mmW, s.mmH], compress: true });
  doc.addFileToVFS('r.ttf', b64(regular)); doc.addFont('r.ttf', FAMILY, 'normal');
  doc.addFileToVFS('b.ttf', b64(bold)); doc.addFont('b.ttf', FAMILY, 'bold');
  doc.setProperties({ title: p.name, author: p.meta.author, subject: only ? 'Implantation' : 'Schéma électrique' });
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden';
  document.body.append(host);
  try {
    for (let i = 0; i < whole.folios.length; i++) {
      if (i) doc.addPage([s.mmW, s.mmH], 'landscape');
      const extra = more[i - own.length], svg = extra ? page(p, <><SheetFrame p={whole} index={i} />{extra.art}</>) : folioSvg(p, i, whole);
      host.replaceChildren(svg);
      await svg2pdf(svg, doc, { x: 0, y: 0, width: s.mmW, height: s.mmH });
      for (const { b, to } of jumps.filter((j) => j.from === i)) doc.link(b.x / 4, b.y / 4, b.w / 4, b.h / 4, { pageNumber: to + 1 });
      doc.outline.add(null, `${i + 1}. ${whole.folios[i].title}`, { pageNumber: i + 1 });
    }
  } finally { host.remove(); }
  return doc.output('blob');
}
