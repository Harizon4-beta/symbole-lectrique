import type { Project } from '../model/types';
import { bom } from '../model/devices';
import { toast } from '../store/app';
import { android, saveOnTablet } from '../android';

export const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'schema';

interface Downloads { save(o: { filename: string; data: Blob | string }): Promise<unknown> }
type Host = { claude?: { use(n: string): Promise<unknown> } };

/** Remet un fichier à l'utilisateur : navigateur, artefact claude.ai ou application Android. */
export async function saveFile(filename: string, data: Blob | string, type = 'text/plain;charset=utf-8'): Promise<boolean> {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data;
  if (android) return saveOnTablet(filename, blob);
  const host = (globalThis as Host).claude;
  if (host?.use) {
    const d = (await host.use('downloads')) as Downloads | null;
    if (!d) { toast('Le téléchargement n’est pas disponible dans cette vue.'); return false; }
    try { await d.save({ filename, data: blob }); return true; } catch { return false; }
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

const cell = (s: string | number) => {
  const v = String(s);
  // Neutralise les formules quand le fichier est ouvert dans un tableur.
  const safe = /^[=+\-@]/.test(v) && !/^[+-]?\d/.test(v) ? `'${v}` : v;
  return /[;"\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export function bomCsv(p: Project): string {
  const rows = [['Repères', 'Quantité', 'Désignation', 'Calibre / valeur', 'Référence', 'Fonction'], ...bom(p).map((l) => [l.tags.join(', '), l.qty, l.name, l.value, l.ref, l.label])];
  return `\ufeff${rows.map((r) => r.map(cell).join(';')).join('\r\n')}\r\n`;
}
export const projectFile = (p: Project) => JSON.stringify(p, null, 1);
