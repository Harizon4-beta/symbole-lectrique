import type { Project } from '../model/types';
import { contextOf, survey, type Ctx } from '../plc/context';
import { inoText, ready } from '../plc/ino';
import { sclText, tagTable } from '../plc/scl';
import { slug } from './files';

/** Fichier tiré d'un programme. `text` manque quand le programme est vide ou contient des erreurs : `at` mène alors au premier défaut. */
export interface ProgFile { id: string; prog: string; t: string; d: string; name: string; type: string; text?: () => string; at: { part: string; id?: string } }

/** Type d'un fichier dont Android ne connaît pas l'extension : un autre lui ferait ajouter « .txt » au nom. */
const RAW = 'application/octet-stream';

export function programFiles(p: Project): ProgFile[] {
  if (!p.progs?.length) return [];
  const devs = survey(p), base = slug(p.name);
  return p.progs.flatMap((prog): ProgFile[] => {
    const c = contextOf(p, prog, devs), kind = c.dev?.kind;
    if (!kind) return [];
    const of = kind === 'board' ? board(c, base) : siemens(c, base), errors = c.issues.filter((i) => i.level === 'error'), first = errors[0] ?? { part: prog.parts[0].id, id: '' };
    return of.map((f) => ({
      ...f, prog: prog.id, at: { part: first.part, ...(first.id ? { id: first.id } : {}) },
      ...(f.text ? {} : { d: errors.length ? `${errors.length} erreur${errors.length > 1 ? 's' : ''} à corriger avant l’export` : 'Programme encore vide' }),
    }));
  });
}
type Raw = Omit<ProgFile, 'prog' | 'at'>;
const named = (c: Ctx, base: string) => `${base}-${slug(c.prog.dev)}`;

function board(c: Ctx, base: string): Raw[] {
  const { prog } = c, code = prog.parts.find((x) => x.k === 'code');
  const text = code ? (code.text.trim() ? () => code.text : undefined) : ready(c) ? () => inoText(c, c.p.name) : undefined;
  return [{ id: `ino-${prog.id}`, t: `Programme de ${prog.dev}`, d: 'Croquis pour l’IDE Arduino (.ino)', name: `${named(c, base)}.ino`, type: RAW, ...(text ? { text } : {}) }];
}
function siemens(c: Ctx, base: string): Raw[] {
  const { prog } = c, name = named(c, base), tags = `${name}-variables.xml`, s7 = c.dev!.kind === 's7';
  const main: Raw = { id: `scl-${prog.id}`, t: `Programme de ${prog.dev}`, d: `Source SCL pour TIA Portal${s7 ? '' : ', S7-1200 et S7-1500'}`, name: `${name}.scl`, type: RAW };
  if (!ready(c)) return [main];
  return [{ ...main, text: () => sclText(c, c.p.name, tags) }, { id: `var-${prog.id}`, t: `Variables de ${prog.dev}`, d: 'Table des entrées et sorties pour TIA Portal (XML)', name: tags, type: 'text/xml', text: () => tagTable(c) }];
}
