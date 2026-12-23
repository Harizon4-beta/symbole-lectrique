import type { Project, SymbolDef } from '../model/types';
import { LIB_BY_ID, lockOf } from './library';

/** Symbole de remplacement si une définition manque (fichier incomplet). */
const MISSING: SymbolDef = {
  id: 'missing', name: 'Symbole introuvable', cat: '', prefix: '?', family: 'main', terms: [],
  prims: [{ k: 'r', x: -20, y: 0, w2: 40, h: 40, dash: true }, { k: 't', x: 0, y: 27, s: '?', size: 20 }],
};
export const getDef = (p: Pick<Project, 'custom'>, id: string): SymbolDef => LIB_BY_ID[id] ?? p.custom[id] ?? lockOf(id) ?? MISSING;
