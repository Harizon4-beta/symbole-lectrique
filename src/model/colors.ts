import type { LampColor, WireColor } from './types';

export interface WireColorDef { id: WireColor; name: string; hex: string; stripe?: string; use: string }

/** Couleurs demandées en premier, puis les teintes complémentaires usuelles. */
export const WIRE_COLORS: WireColorDef[] = [
  { id: 'rouge', name: 'Rouge', hex: '#e0202b', use: 'Phase, commande alternatif' },
  { id: 'bleu', name: 'Bleu', hex: '#1769e0', use: 'Neutre, commande continu' },
  { id: 'noir', name: 'Noir', hex: '#16181d', use: 'Puissance, phase' },
  { id: 'vertjaune', name: 'Vert/jaune', hex: '#1c9a45', stripe: '#ffd400', use: 'Terre (PE) uniquement' },
  { id: 'vert', name: 'Vert', hex: '#1c9a45', use: 'Libre' },
  { id: 'jaune', name: 'Jaune', hex: '#e8b400', use: 'Libre' },
];
export const MORE_WIRE_COLORS: WireColorDef[] = [
  { id: 'marron', name: 'Marron', hex: '#8a4b20', use: 'Phase L1' },
  { id: 'gris', name: 'Gris', hex: '#868d99', use: 'Phase L3' },
  { id: 'orange', name: 'Orange', hex: '#f07a13', use: 'Circuit maintenu sous tension' },
  { id: 'violet', name: 'Violet', hex: '#8a3ffc', use: 'Navettes, libre' },
];
export const ALL_WIRE_COLORS = [...WIRE_COLORS, ...MORE_WIRE_COLORS];
export const wireColor = (id: WireColor): WireColorDef => ALL_WIRE_COLORS.find((c) => c.id === id) ?? WIRE_COLORS[2];

export const LAMP_COLORS: Record<LampColor, { name: string; hex: string; code: string }> = {
  rouge: { name: 'Rouge', hex: '#ff3b3b', code: 'RD' },
  vert: { name: 'Vert', hex: '#1fc65b', code: 'GN' },
  jaune: { name: 'Jaune', hex: '#ffc800', code: 'YE' },
  orange: { name: 'Orange', hex: '#ff8a1f', code: 'OG' },
  bleu: { name: 'Bleu', hex: '#3d8bff', code: 'BU' },
  blanc: { name: 'Blanc', hex: '#ffe9b0', code: 'WH' },
};
