import { reads, writes, type St } from './compile';
import type { Ctx } from './context';
import { goodName } from './io';
import { kindOf, type Kind } from './expr';
import { ALWAYS, CLOCK, FIRST, NEVER } from './machine';
import { bodies, fold, today, uniq, writer, type Lang } from './text';

/*
 * Source SCL pour TIA Portal : un bloc fonctionnel, son bloc de données et l'appel dans OB1. L'écriture suit celle des sources que TIA Portal exporte.
 * Tous les noms sont entre guillemets : un nom peut ainsi porter des accents, ou être un mot réservé du SCL.
 */
const q = (s: string) => `"${s}"`;
/** Durée : T#1M_30S. */
export function timeText(ms: number): string {
  const u: [string, number][] = [['D', 86400000], ['H', 3600000], ['M', 60000], ['S', 1000], ['MS', 1]];
  let r = ms;
  const out = u.flatMap(([n, k]) => { const v = Math.floor(r / k); r -= v * k; return v ? [`${v}${n}`] : []; });
  return `T#${out.join('_') || '0MS'}`;
}
/** Nombre à virgule : il porte toujours un point. */
export function realText(v: number): string {
  const s = String(v), [m, e] = s.split('e');
  return e ? `${m.includes('.') ? m : `${m}.0`}E${Number(e)}` : s.includes('.') ? s : `${s}.0`;
}
const TYPE: Record<Kind, string> = { bool: 'Bool', int: 'Int', real: 'Real', time: 'Time' };
const BOX = { ton: 'TON_TIME', tof: 'TOF_TIME', tp: 'TP_TIME', ctu: 'CTU_INT', ctd: 'CTD_INT' };
const pad = (s: string, n: number) => (s.length < n ? s + ' '.repeat(n - s.length) : `${s} `);

interface Dec { n: string; t: string; c: string }
/** Noms des blocs d'un programme dans TIA Portal. */
export const blockName = (dev: string) => goodName(`Programme_${dev || 'API'}`);

/** Programme d'un automate, à importer dans TIA Portal. `tags` : nom du fichier de la table des variables. */
export function sclText(c: Ctx, project: string, tags: string, date = today()): string {
  const { code, names, prog } = c, name = blockName(prog.dev), one = uniq(), id = new Map<string, string>(), info = new Map(c.vars.map((v) => [v.a, v])), local = new Map(code.locals.map((l) => [l.n, l]));
  const rd = new Set<string>(), wr = new Set<string>();
  for (const b of code.blocks) { reads(b.body, rd); writes(b.body, wr); }
  const used = [...new Set([...rd, ...wr])], io = (z: string) => used.filter((a) => a.startsWith(z) && /\d/.test(a)).sort(byAddress);
  const about = (a: string) => [`%${a}`, info.get(a)?.c].filter(Boolean).join(' : ');
  const give = (a: string, n: string) => { const m = one(n); id.set(a, m); return m; };
  const input: (Dec & { a: string })[] = [], output: (Dec & { a: string })[] = [], stat: Dec[] = [], temp: Dec[] = [], pulse: string[] = [];
  // Une sortie seulement lue est commandée ailleurs : ce bloc ne doit pas l'écrire.
  const own = (a: string) => names.name(a) ?? a.replace('.', '_');
  for (const a of [...io('I'), ...io('Q').filter((x) => !wr.has(x))]) input.push({ a, n: give(a, own(a)), t: TYPE[kindOf(a)], c: about(a) });
  for (const a of io('Q').filter((x) => wr.has(x))) output.push({ a, n: give(a, own(a)), t: TYPE[kindOf(a)], c: about(a) });
  for (const a of io('M')) {
    if (a === ALWAYS || a === NEVER) continue;
    if (a in CLOCK) { pulse.push(a); stat.push({ n: give(a, names.name(a) ?? `Cadence_${CLOCK[a]}ms`), t: 'Bool := TRUE', c: `cadence de ${CLOCK[a]} ms` }); stat.push(box('ton', give(`${a}t`, `Horloge_${CLOCK[a]}ms`), 'horloge de cette cadence')); } else
      stat.push({ n: give(a, a === FIRST ? names.name(a) ?? 'Premier_cycle' : own(a)), t: a === FIRST ? 'Bool := TRUE' : TYPE[kindOf(a)], c: a === FIRST ? 'premier cycle après la mise en marche' : info.get(a)?.c ?? '' });
  }
  for (const l of code.locals) {
    const m = /^#([a-z])(.+)$/.exec(l.n), n = m ? { r: 'Courant_', f: 'Front_', t: 'Franchie_', m: 'Avant_', p: 'Avant_X', d: 'Retard_', x: 'Temps_X' }[m[1]]! + m[2] : names.name(l.n) ?? l.n;
    const as = give(l.n, n), c = info.get(l.n)?.c ?? l.note ?? '';
    if (l.t !== 'bool' && l.t !== 'int' && l.t !== 'real' && l.t !== 'time') stat.push(box(l.t, as, c));
    else (l.temp ? temp : stat).push({ n: as, t: `${TYPE[l.t]}${l.init ? (l.t === 'bool' ? ' := TRUE' : ` := ${l.init}`) : ''}`, c });
  }

  const at = (a: string) => `#${q(id.get(a) ?? a)}`;
  const L: Lang = {
    v(a) {
      if (a === ALWAYS) return 'TRUE';
      if (a === NEVER) return 'FALSE';
      const m = /^([TCX]\d+)\.(ET|CV|T)$/.exec(a);
      if (m) return m[2] === 'T' ? `${at(`#x${m[1].slice(1)}`)}.ET` : local.get(m[1])?.t === 'int' ? at(m[1]) : `${at(m[1])}.${m[2]}`;
      const t = local.get(a)?.t;
      return t === 'ton' || t === 'tof' || t === 'tp' ? `${at(a)}.Q` : t === 'ctu' ? `${at(a)}.QU` : t === 'ctd' ? `${at(a)}.QD` : at(a);
    },
    lit: (v, t) => (t === 'bool' ? (v ? 'TRUE' : 'FALSE') : t === 'time' ? timeText(v) : t === 'real' ? realText(v) : String(v)),
    not: 'NOT ', and: 'AND', or: 'OR',
    cmp: { '=': '=', '<>': '<>', '<': '<', '>': '>', '<=': '<=', '>=': '>=' }, ari: { '+': '+', '-': '-', '*': '*', '/': '/', mod: 'MOD' },
    wide: (s) => `INT_TO_DINT(${s})`,
    real: (s, from) => (from === 'int' ? `INT_TO_REAL(${s})` : from === 'dint' ? `DINT_TO_REAL(${s})` : `DINT_TO_REAL(TIME_TO_DINT(${s}))`),
    narrow: (s, from) => (from === 'real' ? `REAL_TO_INT(LIMIT(MN := -32768.0, IN := ${s}, MX := 32767.0))` : `DINT_TO_INT(LIMIT(MN := -32768, IN := ${from === 'time' ? `TIME_TO_DINT(${s})` : s}, MX := 32767))`),
    time: (s) => (/^-?\d+$/.test(s) ? timeText(Math.max(0, Number(s))) : `DINT_TO_TIME(MAX(IN1 := INT_TO_DINT(${s}), IN2 := 0))`),
  };
  const W = writer(L), out: string[] = [], put = (s: string, ind: string) => out.push(...fold(ind + s, `${ind}      `));
  const emit = (l: St[], ind: string) => {
    for (const s of l) switch (s.k) {
      case 'note': out.push('', `${ind}// ${s.s}`); break;
      case 'let': put(`${L.v(s.to)} := ${W.value(s.to, s.x)};`, ind); break;
      case 'if': { const c = W.fixed(s.c); if (c !== undefined) { if (c) emit(s.y, ind); break; } } put(`IF ${W.ex(s.c)} THEN`, ind); emit(s.y, `${ind}   `); out.push(`${ind}END_IF;`); break;
      case 'tim': put(`${at(s.t)}(IN := ${W.ex(s.x)}, PT := ${W.time(s.pt)});`, ind); break;
      case 'cnt': put(`${at(s.c)}(${s.op === 'ctu' ? 'CU' : 'CD'} := ${W.ex(s.x)}, ${s.op === 'ctu' ? 'R' : 'LD'} := ${W.ex(s.r)}, PV := ${W.int(s.pv)});`, ind); break;
    }
  };
  const decs = (kind: string, l: Dec[]) => { if (l.length) { const w = Math.max(...l.map((d) => `${dec(d)};`).filter((s) => s.length < 48).map((s) => s.length), 0) + 3; out.push(`   ${kind}`, ...l.map((d) => `      ${d.c ? `${pad(`${dec(d)};`, w)}// ${line(d.c)}` : `${dec(d)};`}`), '   END_VAR', ''); } };

  out.push(
    `// Programme de ${line(prog.dev || 'l’automate')}${c.dev ? ` (${line(c.dev.name)})` : ''}, projet « ${line(project)} »`,
    `// Écrit avec Schémélec le ${date}, pour S7-1200 et S7-1500`, '//', '// Dans TIA Portal :',
    `// 1. Variables API, « Afficher toutes les variables », Importer : ${tags}. Les entrées et les sorties prennent leur nom.`,
    '// 2. Fichiers sources externes, « Ajouter nouveau fichier externe » : ce fichier. Clic droit dessus, « Générer des blocs à partir de la source ».',
    '// 3. Vue des appareils : vérifiez que les adresses des modules sont celles du schéma.', '//',
    '// Main [OB1] est remplacé. S’il contient déjà un programme, effacez la fin de ce fichier à partir de ORGANIZATION_BLOCK,',
    `// et appelez vous-même ${q(name)} dans OB1.`, '',
    `FUNCTION_BLOCK ${q(name)}`, "{ S7_Optimized_Access := 'TRUE' }", 'VERSION : 0.1');
  decs('VAR_INPUT', input); decs('VAR_OUTPUT', output); decs('VAR', stat); decs('VAR_TEMP', temp);
  out.push('', 'BEGIN');
  if (pulse.length) out.push('', '   // Cadences');
  for (const a of pulse) {
    const t = at(`${a}t`);
    out.push(`   ${t}(IN := NOT ${t}.Q, PT := ${timeText(CLOCK[a])});`, `   ${at(a)} := ${t}.ET < ${timeText(CLOCK[a] / 2)};`);
  }
  for (const b of code.blocks) {
    const part = prog.parts.find((x) => x.id === b.part)!;
    out.push('', `   // ${'─'.repeat(8)} ${part.k === 'sfc' ? 'GRAFCET' : 'Ladder'} : ${line(b.name)} ${'─'.repeat(8)}`);
    emit(b.body, '   ');
  }
  if (used.includes(FIRST)) out.push('', `   ${at(FIRST)} := FALSE;`);
  out.push('END_FUNCTION_BLOCK', '',
    `DATA_BLOCK ${q(`${name}_DB`)}`, "{ S7_Optimized_Access := 'TRUE' }", 'VERSION : 0.1', 'NON_RETAIN', q(name), '', 'BEGIN', '', 'END_DATA_BLOCK', '',
    'ORGANIZATION_BLOCK "Main"', 'TITLE = "Main Program Sweep (Cycle)"', "{ S7_Optimized_Access := 'TRUE' }", 'VERSION : 0.1', '', 'BEGIN');
  const args = [...input.map((d) => `${q(d.n)} := ${d.t === 'Int' ? `WORD_TO_INT(%${d.a})` : `%${d.a}`}`), ...output.map((d) => `${q(d.n)} => %${d.a}`)], call = `   ${q(`${name}_DB`)}(`;
  if (args.length) args.forEach((s, i) => out.push(`${i ? ' '.repeat(call.length) : call}${s}${i < args.length - 1 ? ',' : ');'}`)); else out.push(`${call});`);
  out.push('END_ORGANIZATION_BLOCK', '');
  return `\ufeff${out.join('\r\n')}`;

  function box(k: keyof typeof BOX, n: string, note: string): Dec { return { n, t: `{InstructionName := '${BOX[k]}'; LibVersion := '1.0'} : ${BOX[k]}`, c: note }; }
  /** Les attributs d'une temporisation se placent avant les deux-points. */
  function dec(d: Dec) { return d.t.startsWith('{') ? `${q(d.n)} ${d.t}` : `${q(d.n)} : ${d.t}`; }
}
/** Un commentaire tient sur une ligne. */
const line = (s: string) => s.replace(/\s+/g, ' ').trim();
/** I0.0, I0.1, …, IW64 : les bits d'abord, puis les mots, dans l'ordre des adresses. */
const key = (a: string) => { const m = /^[IQM]([WD]?)(\d+)(?:\.(\d))?$/.exec(a); return m ? (m[1] ? 1e6 : 0) + Number(m[2]) * 8 + Number(m[3] ?? 0) : 0; };
export const byAddress = (a: string, b: string) => key(a) - key(b);

const xml = (s: string) => line(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&apos;').replace(/"/g, '&quot;');
/** Table des variables, au format XML que TIA Portal exporte et importe. */
export function tagTable(c: Ctx): string {
  const used = new Set(bodies(c.code).flatMap((s) => [...reads([s]), ...writes([s])])), one = uniq();
  const rows = c.vars.filter((v) => v.point && (v.n || used.has(v.a))).sort((a, b) => a.a[0].localeCompare(b.a[0]) || byAddress(a.a, b.a));
  return `<?xml version='1.0' encoding='utf-8'?>\r\n<Tagtable name='${xml(c.prog.dev || 'Automate')}'>\r\n${rows.map((v) => `  <Tag type='${TYPE[kindOf(v.a)]}' hmiVisible='True' hmiWriteable='True' hmiAccessible='True' retain='False' remark='${xml(v.c ?? '')}' addr='%${v.a}'>${xml(one(v.n ?? v.a.replace('.', '_')))}</Tag>\r\n`).join('')}</Tagtable>\r\n`;
}
