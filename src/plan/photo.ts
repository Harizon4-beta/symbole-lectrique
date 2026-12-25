import { framing, has3d, View3D } from './gl';
import { planOf } from './layout';
import type { Project } from '../model/types';
import { sceneOf } from './scene';

/** Nom d'une image : le coffret, puis « | » porte fermée. */
export const shotKey = (b: { at: string; shut?: boolean }) => `${b.at}${b.shut ? '|' : ''}`;
/** Photographie des coffrets, hors écran. Rien si l'appareil ne sait pas dessiner en 3D. */
export async function photos(p: Project, want: { at: string; shut?: boolean; w: number; h: number }[], type = 'image/jpeg'): Promise<Map<string, string>> {
  const out = new Map<string, string>(); if (!want.length || !has3d()) return out;
  await Promise.all([500, 700].map((w) => document.fonts.load(`${w} 20px Figtree`))).catch(() => undefined);
  const scene = sceneOf(planOf(p)); let v: View3D; try { v = new View3D(document.createElement('canvas'), true); } catch { return out; }
  try {
    v.load(scene);
    for (const { at, shut, w, h } of want) { const c = scene.cabs.find((q) => q.key === at); v.set({ open: !shut, lid: !!c && !shut, cover: false, wires: true, tags: true, only: c ? at : null, pick: 0, dark: false }); v.go(framing(c?.box ?? scene.box, w / h, at ? 0.34 : 0.42, at ? 0.14 : 0.17, 1.06), 0); out.set(shotKey({ at, shut }), v.shot(w, h, type)); }
  } finally { v.dispose(); }
  return out;
}
