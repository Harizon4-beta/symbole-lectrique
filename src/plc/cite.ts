import { compile, flat, items, steps, type Code } from './compile';
import { address, isWord, parseCond, parseNum, varsOf, zoneOf, type Names, type Parsed } from './expr';
import { OPS } from './ladder';
import { CLOCK, isSystem } from './machine';
import type { Device, VarInfo } from './io';
import { build } from '../ino/sketch';
import { modelOf } from '../sim/card';
import type { CodePart, Part, Program } from './types';

/** Endroit d'un programme où une variable est citée. `w` : elle y est écrite, par une bobine, une mise à 1 ou à 0, une affectation ou une action continue. */
export interface Cite { part: string; id: string; at: string; w?: 'coil' | 'keep' | 'let' | 'on' }

/** Variables d'un programme, avec tous les endroits qui les citent. */
export function cites(prog: Pick<Program, 'parts'>): Map<string, Cite[]> {
  const out = new Map<string, Cite[]>();
  for (const p of prog.parts) {
    const add = (a: string | undefined, c: Omit<Cite, 'part'>) => { const k = a && address(a); if (!k) return; const b = k.replace(/\.(Q|ET|CV|T)$/, ''); out.set(b, [...(out.get(b) ?? []), { part: p.id, ...c }]); };
    const each = (s: string | undefined, c: Omit<Cite, 'part'>, parse: (s: string) => Parsed) => { const x = s?.trim() ? parse(s).x : undefined; if (x) for (const a of varsOf(x)) add(a, c); };
    if (p.k === 'lad') p.rungs.forEach((r, i) => {
      for (const it of items(r.net)) {
        const c = { id: it.id, at: `réseau ${i + 1}` }, kind = OPS[it.op].kind;
        add(it.v, kind === 'coil' ? { ...c, w: it.op === 'set' || it.op === 'rst' ? 'keep' : 'coil' } : kind === 'calc' ? { ...c, w: 'let' } : c);
        each(it.a, c, parseNum); each(it.b, c, kind === 'box' ? parseCond : parseNum); each(it.c, c, parseNum);
      }
    });
    if (p.k !== 'sfc') continue;
    for (const l of flat(p.seq).links) each(l.c, { id: l.id, at: `transition ${l.from.join(', ')} vers ${l.to.join(', ')}` }, parseCond);
    for (const s of steps(p.seq)) {
      const at = `étape ${s.n}`;
      add(`X${s.n}`, { id: s.id, at });
      for (const a of s.acts) {
        const c = { id: a.id, at };
        if (a.k === 'on') { add(a.v, { ...c, w: 'on' }); each(a.if, c, parseCond); }
        else if (a.k === 'set' || a.k === 'rst') add(a.v, { ...c, w: 'keep' });
        else if (a.k === 'let') { add(a.v, { ...c, w: 'let' }); each(a.x, c, parseNum); }
      }
    }
  }
  return out;
}

export interface ProgIssue { level: 'error' | 'warn'; msg: string; part: string; id: string }
/** Broches qui savent produire une valeur intermédiaire, sur les cartes à ATmega328. */
const PWM = ['D3', 'D5', 'D6', 'D9', 'D10', 'D11'];
const list = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} et ${l[l.length - 1]}` : l[0] ?? '');
const many = (n: number) => (n > 1 ? 's' : '');

const read = new Map<string, Omit<ProgIssue, 'part'>[]>();
/** Défauts d'un croquis. `id` : ligne et colonne, « L12:5 ». */
function checkCode(p: CodePart, dev: Device): ProgIssue[] {
  const model = modelOf(dev), key = `${model} ${p.text}`;
  let l = read.get(key);
  if (!l) {
    const { errors, notes, missing } = build(p.text, model), at = (n: { line: number; col?: number }) => `L${n.line}:${n.col ?? 1}`;
    l = !p.text.trim() ? [{ level: 'warn', msg: 'Le croquis est vide.', id: '' }]
      : missing.length ? missing.map((x) => ({ level: 'warn', msg: `La bibliothèque ${x.name} n’est pas simulée : ce croquis s’exporte, mais ne s’exécute pas ici.`, id: at(x) }))
        : [...errors.map((x) => ({ level: 'error' as const, msg: `Ligne ${x.line} : ${x.msg}.`, id: at(x) })), ...notes.map((x) => ({ level: 'warn' as const, msg: `Ligne ${x.line} : ${x.msg}.`, id: at(x) }))];
    if (read.size > 20) read.clear();
    read.set(key, l);
  }
  return l.map((x) => ({ ...x, part: p.id }));
}

/** Défauts d'un programme : ce qui l'empêche de fonctionner, puis ce qui mérite un coup d'œil. */
export function checkProgram(prog: Program, dev: Device | undefined, vars: VarInfo[], n: Names, code: Code = compile(prog)): ProgIssue[] {
  const out: ProgIssue[] = code.faults.map((f) => ({ level: 'error', ...f })), all = cites(prog), first = prog.parts[0]?.id ?? '';
  const say = (level: ProgIssue['level'], msg: string, c?: { part: string; id: string }) => { out.push({ level, msg, part: c?.part ?? first, id: c?.id ?? '' }); };
  const name = (a: string) => { const s = n.name(a); return s ? `${s} (${a})` : a; }, partName = (id: string) => prog.parts.find((p) => p.id === id)?.name ?? '';
  if (!dev) { say('error', `Aucun automate ni carte ne porte le repère ${prog.dev}.`); return out; }
  const by = new Map(vars.map((v) => [v.a, v])), board = dev.kind === 'board', points = dev.points, blocks = prog.parts.some((p) => p.k !== 'code');
  if (blocks) {
    for (const [a, l] of all) {
      const z = zoneOf(a), p = points.find((q) => q.a === a), w = l.filter((c) => c.w);
      if (board && (z === 'I' || z === 'Q')) say('error', `${a} n’existe pas sur une carte : choisissez une broche, par exemple ${points[0]?.a ?? 'D2'}.`, l[0]);
      else if (!board && z === 'pin') say('error', `${a} est une broche de carte : sur un automate, choisissez une adresse comme I0.0 ou Q0.0.`, l[0]);
      else if (z === 'pin' && !p) say('error', `${a} n’existe pas sur ${dev.name}.`, l[0]);
      else if (z === 'pin' && w.length && p!.dir === 'in') say('error', `${a} ne peut pas servir de sortie.`, w[0]);
      else if (z === 'pin' && w.some((c) => c.w === 'let') && dev.head && /^mcu-(uno|nano)/.test(dev.head.def.id) && !PWM.includes(a)) say('warn', `${name(a)} ne produit pas de valeur intermédiaire : au-dessus de la moitié elle vaut 1. Les broches ${PWM.join(', ')} le font.`, w[0]);
      else if ((z === 'I' || z === 'Q') && !p && points.length) say('error', `${a} n’existe pas sur ${dev.tag || dev.name} : ajoutez un module, ou choisissez une autre adresse.`, l[0]);
      if (isSystem(a)) { const c = l.find((q) => q.w); if (c) say('error', `${a} est ${a in CLOCK ? 'un bit de cadence' : 'un bit système'} : le programme ne doit pas l’écrire.`, c); }
      const coils = l.filter((c) => c.w === 'coil'), on = l.filter((c) => c.w === 'on');
      if (coils.length > 1) say('warn', `${name(a)} a ${coils.length} bobines (${list([...new Set(coils.map((c) => c.at))])}) : seule la dernière compte.`, coils[1]);
      if (coils.length && on.length) say('warn', `${name(a)} est commandée à la fois par « ${partName(on[0].part)} » et par « ${partName(coils[0].part)} » : le dernier exécuté l’emporte.`, coils[0]);
    }
    if (!board) overlaps([...all.keys()]).forEach(([a, b]) => say('error', `${a} et ${b} occupent la même mémoire de l’automate : changez l’une des deux adresses.`, all.get(b)![0]));
    for (const p of prog.parts) if (p.k === 'sfc') for (const s of lost(p)) say('warn', `L’étape ${s.n} n’est jamais atteinte.`, { part: p.id, id: s.id });
    // Raccordement : seulement si le schéma est commencé.
    if (vars.some((v) => v.wired)) {
      const io = points.filter((q) => !board || all.has(q.a)), bare = io.filter((q) => all.has(q.a) && !by.get(q.a)?.wired), idle = io.filter((q) => !all.has(q.a) && by.get(q.a)?.wired && q.dir !== 'io');
      if (bare.length) say('warn', `Utilisée${many(bare.length)} dans le programme mais pas raccordée${many(bare.length)} au schéma : ${list(bare.map((q) => name(q.a)))}.`, all.get(bare[0].a)![0]);
      if (idle.length) say('warn', `Raccordée${many(idle.length)} au schéma mais pas utilisée${many(idle.length)} dans le programme : ${list(idle.map((q) => name(q.a)))}.`);
    }
  }
  for (const p of prog.parts) if (p.k === 'code') out.push(...checkCode(p, dev));
  const names = new Map<string, string>();
  if (blocks) for (const v of vars) if (v.n) { const k = v.n.toUpperCase(), o = names.get(k); if (o) say('error', `${o} et ${v.a} portent le même nom, ${v.n}.`, all.get(v.a)?.[0]); names.set(k, v.a); }
  return out.sort((a, b) => Number(b.level === 'error') - Number(a.level === 'error'));
}
/** Étapes qu'aucun chemin ne relie à une étape initiale. */
function lost(p: Extract<Part, { k: 'sfc' }>) {
  const g = flat(p.seq), seen = new Set(g.steps.filter((s) => s.init).map((s) => s.n));
  if (!seen.size) return [];
  for (let n = -1; n !== seen.size;) { n = seen.size; for (const l of g.links) if (l.from.some((f) => seen.has(f))) l.to.forEach((t) => seen.add(t)); }
  return g.steps.filter((s) => !seen.has(s.n));
}
/** Mots, réels et bits d'une même mémoire qui se recouvrent. */
function overlaps(l: string[]): [string, string][] {
  const span = (a: string): [number, number] | null => { const m = /^M([WD]?)(\d+)/.exec(a); return m && [Number(m[2]), Number(m[2]) + (m[1] === 'D' ? 3 : m[1] === 'W' ? 1 : 0)]; };
  const mem = l.flatMap((a) => { const s = span(a); return s ? [{ a, s }] : []; }), out: [string, string][] = [];
  mem.forEach((x, i) => { for (const y of mem.slice(i + 1)) if ((isWord(x.a) || isWord(y.a)) && x.s[0] <= y.s[1] && y.s[0] <= x.s[1]) out.push([x.a, y.a]); });
  return out;
}

/* ── Mémoires et numéros libres ── */
/** Mémoire libre : bits à partir de M10.0, mots à partir de MW100, réels à partir de MD200. Les octets 0 et 1 servent aux cadences. */
export function freeMemory(kind: 'bit' | 'int' | 'real', used: Iterable<string>): string {
  const taken = new Set<number>(), bits = new Set<string>();
  for (const a of used) { const m = /^M([WD]?)(\d+)(\.\d)?$/.exec(a); if (!m) continue; if (m[3]) bits.add(a); for (let i = 0; i < (m[1] === 'D' ? 4 : m[1] === 'W' ? 2 : 1); i++) taken.add(Number(m[2]) + i); }
  const words = new Set([...taken].filter((b) => ![...bits].some((a) => a.startsWith(`M${b}.`))));
  if (kind === 'bit') for (let i = 80; ; i++) { const a = `M${i >> 3}.${i & 7}`; if (!bits.has(a) && !words.has(i >> 3)) return a; }
  const n = kind === 'int' ? 2 : 4;
  for (let b = kind === 'int' ? 100 : 200; ; b += n) if (!Array.from({ length: n }, (_, i) => b + i).some((x) => taken.has(x))) return kind === 'int' ? `MW${b}` : `MD${b}`;
}
/** Prochaine temporisation ou prochain compteur. */
export const freeUnit = (l: 'T' | 'C', used: Iterable<string>) => { const s = new Set(used); let i = 1; while (s.has(`${l}${i}`)) i++; return `${l}${i}`; };
