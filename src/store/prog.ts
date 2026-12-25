import { uid } from '../model/geom';
import type { Project } from '../model/types';
import { normTag } from '../model/netlist';
import { findAction, findNode, newGrafcet, numbers, removeNode, renumber } from '../plc/grafcet';
import { contextOf, survey } from '../plc/context';
import { inoText, ready } from '../plc/ino';
import { deviceFor, devices, programFor, type Device } from '../plc/io';
import { newRung, removeItem, renew } from '../plc/ladder';
import { starter } from '../plc/starter';
import { modelOf } from '../sim/card';
import type { LadPart, LadSer, Part, PlcVar, Program, SfcSeq } from '../plc/types';
import { commit, toast, useApp } from './app';

const get = useApp.getState, set = useApp.setState;
export type PartKind = Part['k'];
export const KINDS: Record<PartKind, string> = { lad: 'Ladder', sfc: 'GRAFCET', code: 'Code Arduino' };

export const progOf = (p: Project, id: string) => p.progs?.find((g) => g.id === id);
const withProg = (p: Project, g: Program): Project => ({ ...p, progs: (p.progs ?? []).map((x) => (x.id === g.id ? g : x)) });
/** Modifie un programme ; une seule étape d'annulation, quoi que fasse `f`. */
export const editProg = (id: string, f: (g: Program) => Program) => { const p = get().project!, g = progOf(p, id), n = g && f(g); if (n && n !== g) commit(withProg(p, n)); };
export const patchProg = (id: string, patch: Partial<Program>) => editProg(id, (g) => ({ ...g, ...patch }));
/** `names` : noms de mémoires créées par la même action. */
export const patchPart = (prog: string, part: string, f: (x: Part) => Part, names?: Record<string, string>) => editProg(prog, (g) => ({ ...g, parts: g.parts.map((x) => (x.id === part ? f(x) : x)), ...(names ? { vars: { ...g.vars, ...Object.fromEntries(Object.entries(names).map(([a, n]) => [a, { ...g.vars[a], n }])) } } : {}) }));
export const patchLad = (prog: string, part: string, f: (x: LadPart) => LadPart, names?: Record<string, string>) => patchPart(prog, part, (x) => (x.k === 'lad' ? f(x) : x), names);
export const patchNet = (prog: string, part: string, rung: string, f: (n: LadSer) => LadSer, names?: Record<string, string>) => patchLad(prog, part, (x) => ({ ...x, rungs: x.rungs.map((r) => (r.id === rung ? { ...r, net: f(r.net) } : r)) }), names);
export const patchSfc = (prog: string, part: string, seq: SfcSeq, names?: Record<string, string>) => patchPart(prog, part, (x) => (x.k === 'sfc' ? { ...x, seq } : x), names);
export function patchVar(prog: string, a: string, patch: PlcVar) {
  const g = progOf(get().project!, prog);
  if (!g) return;
  const v = Object.fromEntries(Object.entries({ ...g.vars[a], ...patch }).filter(([, x]) => x)) as PlcVar, { [a]: _, ...rest } = g.vars;
  patchProg(prog, { vars: Object.keys(v).length ? { ...rest, [a]: v } : rest });
}

let typed: { part: string; at: number; p: Project } | null = null;
/** Enregistre un croquis. Ce qui est tapé en moins de dix secondes s'annule d'un seul coup. */
export function patchCode(prog: string, part: string, text: string, apart = false) {
  const p = get().project!, g = progOf(p, prog), x = g?.parts.find((q) => q.id === part);
  if (!g || x?.k !== 'code' || x.text === text) return;
  const more = !apart && typed?.part === part && typed.p === p && Date.now() - typed.at < 10000;
  commit(withProg(p, { ...g, parts: g.parts.map((q) => (q.id === part ? { ...x, text } : q)) }), undefined, more);
  typed = apart ? null : { part, at: more ? typed!.at : Date.now(), p: get().project! };
}
/** Croquis de départ d'une carte, tiré de son câblage. */
export function starterOf(p: Project, dev: Device): string { const l = survey(p), d = deviceFor(l.list, dev.tag) ?? dev; return starter(p.name, d, modelOf(d), l.near(d)); }
/** Remplace le Ladder et le GRAFCET d'une carte par le croquis équivalent. */
export function toCode(prog: string) {
  const p = get().project!, g = progOf(p, prog), c = g && contextOf(p, g);
  if (!g || !c) return;
  if (!ready(c)) { toast('Corrigez d’abord les erreurs du programme'); return; }
  const x: Part = { k: 'code', id: uid(), name: 'Code', text: inoText(c, p.name) };
  commit(withProg(p, { ...g, parts: [x] }));
  openPart(prog, x.id);
  toast('Programme converti en code Arduino', true);
}

/** Affiche une partie de programme, et y montre un élément. */
export function openPart(prog: string, part: string, id?: string) {
  set((s) => ({ view: { prog, part }, plan: null, dialog: null, rename: null, inspector: false, sel: s.split ? s.sel : [], tool: 'select', cur: null, tune: null, panel: null, ...(id ? { aim: { id, n: (s.aim?.n ?? 0) + 1 } } : {}) }));
}
/** Partie affichée ; `vars` : la liste des variables. Rien si elle vient d'être supprimée. */
export const shownPart = (p: Project, v: { prog: string; part: string } | null) => { const g = v ? progOf(p, v.prog) : undefined; return g && (v!.part === 'vars' || g.parts.some((x) => x.id === v!.part)) ? g : undefined; };
export const closeView = () => set((s) => ({ view: null, split: false, cur: null, tune: null, fit: s.fit + 1 }));

const free = (parts: Part[], base: string) => { let n = base, i = 2; while (parts.some((x) => x.name.toUpperCase() === n.toUpperCase())) n = `${base} ${i++}`; return n; };
export function makePart(kind: PartKind, parts: Part[]): Part {
  if (kind === 'sfc') return newGrafcet(parts, free(parts, 'GRAFCET'));
  if (kind === 'code') return { k: 'code', id: uid(), name: free(parts, 'Code'), text: '' };
  return { k: 'lad', id: uid(), name: free(parts, 'Ladder'), rungs: [newRung()] };
}
/** Ajoute une partie au programme d'un appareil, qu'il crée au besoin, et l'ouvre. */
export function addPart(dev: Device, part: Part | PartKind) {
  const p = get().project!, l = devices(p), d = deviceFor(l, dev.tag) ?? dev, g = programFor(p, l, d), y = typeof part === 'string' ? makePart(part, g?.parts ?? []) : part, x: Part = y.k === 'code' && !y.text ? { ...y, text: starterOf(p, d) } : y;
  if (g) commit(withProg(p, { ...g, parts: [...g.parts, x] }));
  else commit({ ...p, progs: [...(p.progs ?? []), { id: uid(), dev: d.tag, parts: [x], vars: {} }] });
  const made = get().project!.progs!.find((q) => q.parts.some((y) => y.id === x.id))!;
  openPart(made.id, x.id);
}
export function removePart(prog: string, part: string) {
  const p = get().project!, g = progOf(p, prog);
  if (!g) return;
  const i = g.parts.findIndex((x) => x.id === part), left = g.parts.filter((x) => x.id !== part), next = left[Math.min(i, left.length - 1)];
  commit(left.length ? withProg(p, { ...g, parts: left }) : { ...p, progs: p.progs!.filter((x) => x.id !== prog) });
  if (get().view?.part === part) set((s) => ({ cur: null, tune: null, ...(next ? { view: { prog, part: next.id } } : { view: null, split: false, fit: s.fit + 1 }) }));
  toast(left.length ? 'Partie supprimée' : `Programme de ${g.dev || 'l’appareil'} supprimé`, true);
}
export function movePart(prog: string, part: string, d: -1 | 1) {
  const g = progOf(get().project!, prog), i = g?.parts.findIndex((x) => x.id === part) ?? -1, j = i + d;
  if (!g || i < 0 || j < 0 || j >= g.parts.length) return;
  const parts = [...g.parts];
  [parts[i], parts[j]] = [parts[j], parts[i]];
  patchProg(prog, { parts });
}
export function duplicatePart(prog: string, part: string) {
  const g = progOf(get().project!, prog), x = g?.parts.find((y) => y.id === part);
  if (!g || !x) return;
  const name = free(g.parts, `${x.name} copie`);
  let copy: Part;
  if (x.k === 'lad') copy = { ...x, id: uid(), name, rungs: x.rungs.map((r) => ({ ...r, id: uid(), net: renew(r.net) })) };
  else if (x.k === 'code') copy = { ...x, id: uid(), name };
  else {
    // Les étapes de la copie prennent les numéros de la dizaine suivante.
    const used = numbers(g.parts), mine = numbers([x]), shift = (Math.floor(Math.max(...used) / 10) + 1) * 10 - Math.floor(Math.min(...mine) / 10) * 10, to = new Map(mine.map((n) => [n, n + shift]));
    copy = { ...(shiftSteps(x, to) as typeof x), id: uid(), name };
  }
  patchProg(prog, { parts: g.parts.flatMap((y) => (y.id === part ? [y, copy] : [y])) });
  openPart(prog, copy.id);
}
const shiftSteps = (x: Part, to: Map<number, number>): Part => {
  const seq = (s: SfcSeq): SfcSeq => s.map((n) => (n.k === 'or' || n.k === 'and' ? { ...n, id: uid(), b: n.b.map(seq) } : n.k === 'step' ? { ...n, id: uid(), acts: n.acts.map((a) => ({ ...a, id: uid() })) } : { ...n, id: uid() }));
  const [y] = renumber([x], to);
  return y.k === 'sfc' ? { ...y, seq: seq(y.seq) } : y;
};
/** Supprime ce qui est choisi dans le programme affiché. */
export function removeCur() {
  const { view, cur, project } = get(), g = view && progOf(project!, view.prog), x = g?.parts.find((q) => q.id === view!.part), at = cur?.at;
  if (!g || !x || typeof at !== 'string') return;
  if (x.k === 'lad') {
    const r = x.rungs.find((q) => q.id === cur!.rung);
    if (!r) return;
    const q = removeItem(r.net, at);
    patchNet(g.id, x.id, r.id, () => q.net);
    set({ cur: q.at ? { rung: r.id, at: q.at } : null, tune: null });
  } else if (x.k === 'sfc') {
    const e = removeNode(x.seq, at), n = findAction(x.seq, at) ? undefined : findNode(x.seq, at);
    if (!e) { toast(n?.k === 'tr' ? 'Une transition se supprime avec son étape' : n?.k === 'step' ? 'Cette étape relie deux structures : supprimez d’abord une de leurs branches' : 'Supprimez ses branches une à une'); return; }
    patchSfc(g.id, x.id, e.seq);
    set({ cur: e.sel ? { at: e.sel } : null, tune: null });
  }
}
// Schéma et programme côte à côte : une seule sélection à la fois.
useApp.subscribe((s, was) => { if (s.cur && s.sel.length && s.sel !== was.sel) set({ cur: null, tune: null }); });

/** Programme d'un symbole choisi sur le schéma : on l'ouvre, sinon le panneau propose de le créer. */
export function programOf(id: string) {
  const p = get().project!, l = devices(p), d = l.find((x) => x.syms.some((s) => s.s.id === id)), g = d && programFor(p, l, d);
  if (g) openPart(g.id, g.parts[0].id);
  else set({ panel: 'prog', inspector: false });
}
export const sameTag = (a: string, b: string) => normTag(a) === normTag(b);
