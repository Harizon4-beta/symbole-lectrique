import type { Project } from '../model/types';
import { planOf } from '../plan/layout';
import { CABLE_HEAD, cableRows, TERM_HEAD, termRows, WIRE_HEAD, wireRows } from '../plan/lists';
import { fittings, partList, stateOf } from '../plan/parts';
import { toast } from '../store/app';
import { android, saveOnTablet } from '../android';
import { zip } from './zip';

export const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'schema';

interface Downloads { save(o: { filename: string; data: Blob | string }): Promise<unknown> }
type Host = { claude?: { use(n: string): Promise<unknown> } };
/** Fichiers que claude.ai laisse enregistrer. Un programme n'en fait pas partie : il part dans une archive. */
const KNOWN = /\.(pdf|png|svg|csv|json|txt|zip)$/;
const REFUSED = new Map([
  ['rate_limited', 'Un autre enregistrement attend déjà votre réponse.'], ['too_large', 'Ce fichier est trop gros pour être enregistré ici.'],
  ['host_unavailable', 'L’application Claude ne sait pas enregistrer ce fichier. Ouvrez cette page dans un navigateur, ou installez l’application Schémélec.'],
]);

/** Remet un fichier à l'utilisateur : navigateur, artefact claude.ai ou application Android. */
export async function saveFile(filename: string, data: Blob | string, type = 'text/plain;charset=utf-8'): Promise<boolean> {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data;
  if (android) return saveOnTablet(filename, blob);
  const host = (globalThis as Host).claude;
  if (host?.use) {
    const d = (await host.use('downloads')) as Downloads | null;
    if (!d) { toast('Le téléchargement n’est pas disponible dans cette vue.'); return false; }
    try {
      if (KNOWN.test(filename)) { await d.save({ filename, data: blob }); return true; }
      // L'IDE Arduino veut chaque croquis dans un dossier à son nom.
      const base = filename.replace(/\.\w+$/, ''), inside = filename.endsWith('.ino') ? `${base}/${filename}` : filename;
      await d.save({ filename: `${base}.zip`, data: zip([[inside, new Uint8Array(await blob.arrayBuffer())]]) });
      toast(`${filename} se trouve dans l’archive ${base}.zip`);
      return true;
    } catch (e) {
      const code = (e as { code?: string } | null)?.code ?? '';
      if (code !== 'declined') toast(REFUSED.get(code) ?? 'Le fichier n’a pas pu être enregistré dans cette vue.');
      return false;
    }
  }
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  toast(`${filename} enregistré`);
  return true;
}

/** Fichier tiré d'une image « data: », sans passer par le réseau. */
export const blobOf = (url: string) => { const [head, data] = url.split(','); return new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: /^data:([^;]+)/.exec(head)?.[1] }); };
const cell = (s: string | number) => {
  const v = String(s);
  // Neutralise les formules quand le fichier est ouvert dans un tableur.
  const safe = /^[=+\-@]/.test(v) && !/^[+-]?\d/.test(v) ? `'${v}` : v;
  return /[;"\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
/** Tableau pour un tableur. Un repère de coffret perd son « + », qu'Excel prendrait pour une formule. */
const csv = (rows: (string | number)[][]) => `\ufeff${rows.map((r) => r.map((s) => cell(typeof s === 'string' ? s.replace(/(^|, )\+(?=[A-Z])/g, '$1') : s)).join(';')).join('\r\n')}\r\n`;
export const wiresCsv = (p: Project) => csv([WIRE_HEAD, ...wireRows(planOf(p))]), cablesCsv = (p: Project) => csv([CABLE_HEAD, ...cableRows(planOf(p))]), termsCsv = (p: Project) => csv([TERM_HEAD, ...termRows(planOf(p))]);
export function bomCsv(p: Project): string {
  return csv([['Repères', 'Quantité', 'Désignation', 'Calibre / valeur', 'Marque', 'Référence', 'Choix', 'Encombrement', 'Fonction'], ...[...partList(p), ...fittings(planOf(p))].map((l) => [l.tags.join(', '), l.qty, l.name, l.value, l.maker, l.ref, stateOf(l), l.size, l.label])]);
}
export const projectFile = (p: Project) => JSON.stringify(p, null, 1);
