import type { Format, Project, Pt } from './types';
import type { Box } from './geom';

export interface Sheet {
  w: number; h: number; mmW: number; mmH: number;
  /** cadre extérieur (bandeau des repères compris) */
  outer: Box;
  /** zone de dessin */
  area: Box;
  cols: number; rows: number;
  /** cartouche */
  title: Box;
}
const M = 20, BAND = 20, TITLE_H = 80;
const make = (mmW: number, mmH: number, cols: number, rows: number): Sheet => {
  const w = mmW * 4, h = mmH * 4;
  const outer = { x: M, y: M, w: w - 2 * M, h: h - 2 * M };
  const title = { x: M, y: h - M - TITLE_H, w: w - 2 * M, h: TITLE_H };
  const area = { x: M + BAND, y: M + BAND, w: w - 2 * M - BAND, h: h - 2 * M - BAND - TITLE_H };
  return { w, h, mmW, mmH, outer, area, cols, rows, title };
};
const SHEETS: Record<Format, Sheet> = { A4: make(297, 210, 10, 6), A3: make(420, 297, 14, 8) };
export const sheetOf = (f: Format) => SHEETS[f];
export const rowName = (i: number) => String.fromCharCode(65 + i);

/** Repérage folio-colonne-ligne, par exemple « 2-4C ». */
export function location(p: Pick<Project, 'format'>, folio: number, at: Pt): string {
  const { area, cols, rows } = sheetOf(p.format);
  const c = Math.max(0, Math.min(cols - 1, Math.floor(((at.x - area.x) / area.w) * cols)));
  const r = Math.max(0, Math.min(rows - 1, Math.floor(((at.y - area.y) / area.h) * rows)));
  return `${folio + 1}-${c + 1}${rowName(r)}`;
}
