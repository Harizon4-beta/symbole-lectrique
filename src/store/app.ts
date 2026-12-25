import { create } from 'zustand';
import type { BoxKind, Folio, Frame, Project, Pt, Rot, SymbolDef, SymInst, SymParams, TextItem, Wire, WireColor } from '../model/types';
import { boxOf, hitBoxes, snap, symBox, termPositions, textBox, tfDir, uid, unionBox, type Box, type TermPos } from '../model/geom';
import { healWires, insertInWires, simplify, wireValid } from '../model/routing';
import { orientSelection } from '../model/autoroute';
import { buildNetlist, normTag } from '../model/netlist';
import { allSyms, auxTerms, crossRefs, farEnds, isFluid, isMaster, isPoles, locate, marksFor, nextPotential, nextTag, organs, renameScope, sameDevice, settingOf, tagFor } from '../model/devices';
import { blockTitle, freeSpot, land, lockSpot, planBlock, spare } from '../model/insert';
import { sheetOf } from '../model/sheet';
import { emptyFolio } from '../templates/builder';
import { addressed, devices, followTags, isProgrammable } from '../plc/io';
import { BOXES, freeTag, KINDS, readFrames, readPlan } from '../plan/boxes';
import type { Caret } from '../plc/ladder';
import { readPrograms } from '../plc/read';
import { blockOf, contentBoxes, partnerOf } from '../symbols/blocks';
import { getDef } from '../symbols/registry';
import { LIB_BY_ID } from '../symbols/library';
import * as db from './storage';

export type Tool = 'select' | 'zone' | 'hand' | 'wire' | 'text' | 'frame';
export type Panel = 'symbols' | 'wires' | 'text' | 'mine' | 'folios' | 'bom' | 'prog' | 'project';
export type Dialog = null | 'export' | 'check' | 'help' | { creator: SymbolDef | null };

export interface ToastAction { label: string; run(): void }
interface State {
  ready: boolean;
  projects: Project[];
  library: SymbolDef[];
  project: Project | null;
  folio: number;
  sel: string[];
  past: Project[];
  future: Project[];
  tool: Tool;
  /** Genre du prochain cadre tracé : coffret, pupitre… */
  frameKind: BoxKind | null;
  wireColor: WireColor;
  poles: 1 | 3 | 4;
  chain: boolean;
  panel: Panel | null;
  inspector: boolean;
  rename: string | null;
  dialog: Dialog;
  sim: boolean;
  saved: 'ok' | 'saving' | 'error';
  toast: { msg: string; undo?: boolean; actions?: ToastAction[]; id: number } | null;
  /** symbole ou bloc en cours de pose par glisser-déposer */
  ghost: { def?: SymbolDef; block?: string; more?: Pick<SymInst, 'value' | 'ref'>; x: number; y: number } | null;
  /** demande de cadrage : le plan se recentre quand la valeur change */
  fit: number;
  focus: { ids: string[]; n: number } | null;
  viewCenter: Pt;
  zoom: number;
  /** partie de programme affichée, à la place du folio ou à côté de lui ; `vars` : la liste des variables */
  view: { prog: string; part: string } | null;
  split: boolean;
  /** demande de sélection dans le programme */
  aim: { id: string; n: number } | null;
  /** ce qui est touché dans le programme : un élément ou un point d'insertion, et sa ligne de Ladder */
  cur: { rung?: string; at: string | Caret } | null;
  /** volet de réglage d'un élément du programme, ouvert sur un champ */
  tune: { id: string; field?: string } | null;
  progZoom: number;
  /** implantation affichée à la place du folio. `at` : coffret montré, vide pour l'ensemble ; `flat` : plan coté au lieu de la 3D ; `pick` : appareil, `fil|n` ou `câble|W1` mis en valeur */
  plan: { at: string; flat?: boolean; pick?: string } | null;
}

export const useApp = create<State>(() => ({
  ready: false, projects: [], library: [], project: null, folio: 0, sel: [], past: [], future: [], tool: 'select', frameKind: null, wireColor: 'noir', poles: 1, chain: true,
  panel: 'symbols', inspector: false, rename: null, dialog: null, sim: false, saved: 'ok', toast: null, ghost: null, fit: 0, focus: null, viewCenter: { x: 594, y: 390 }, zoom: 1, view: null, split: false, aim: null, cur: null, tune: null, progZoom: 1, plan: null,
}));
const get = useApp.getState, set = useApp.setState;
/** Un projet ne contient que du JSON ; structuredClone manque aux vues web de 2021. */
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export const defOf = (p: Project, id: string) => getDef(p, id);
export const curFolio = (): Folio => { const s = get(); return s.project!.folios[s.folio]; };

/* ── Démarrage et sauvegarde ── */
export async function boot() {
  const load = async () => set({ projects: await db.loadProjects(), library: await db.loadSymbols() });
  try { await load(); } catch { /* stockage indisponible */ }
  const last = await db.getKv<string>('last').catch(() => undefined);
  // L'application Android ajoute #accueil quand l'affichage vient de planter.
  const p = location.hash === '#accueil' ? undefined : get().projects.find((x) => x.id === last);
  if (p) openProject(p);
  set({ ready: true });
  void db.connectCloud(() => {
    void load().then(() => {
      const cur = get().project, fresh = cur && get().projects.find((x) => x.id === cur.id);
      if (cur && fresh && fresh.updated > cur.updated && !get().past.length) set({ project: fresh });
    });
  });
}

/* Texte en cours de saisie : l'éditeur ne l'enregistre qu'après une pause. Ce qui lit ou change le projet le demande d'abord. */
let typing: (() => void) | null = null;
export const hold = (f: (() => void) | null) => { typing = f; };
export const settle = () => { const f = typing; typing = null; f?.(); };

let timer: ReturnType<typeof setTimeout> | undefined;
let pending: Project | null = null;
export async function flush() {
  settle();
  clearTimeout(timer);
  const p = pending;
  if (!p) return;
  pending = null;
  try {
    await db.saveProject(p);
    set((s) => ({ saved: pending ? 'saving' : 'ok', projects: [p, ...s.projects.filter((x) => x.id !== p.id)] }));
  } catch { set({ saved: 'error' }); }
}
function scheduleSave(p: Project) {
  pending = p;
  set({ saved: 'saving' });
  clearTimeout(timer);
  timer = setTimeout(() => void flush(), 500);
}

let toastId = 0;
export const toast = (msg: string, undo = false, actions?: ToastAction[]) => {
  const id = ++toastId;
  set({ toast: { msg, undo, actions, id } });
  setTimeout(() => { if (get().toast?.id === id) set({ toast: null }); }, Math.max(actions ? 10000 : undo ? 5000 : 3500, msg.length * 75));
};

/* ── Projets ── */
export function openProject(p: Project, folio = 0) {
  set({ project: p, folio, sel: [], past: [], future: [], sim: false, inspector: false, rename: null, dialog: null, tool: 'select', panel: 'symbols', fit: get().fit + 1, toast: null, view: null, split: false, aim: null, cur: null, tune: null, plan: null });
  void db.setKv('last', p.id);
}
export function createProject(p: Project, folio = 0) { openProject(p, folio); scheduleSave(p); }
export async function closeProject() {
  await flush();
  set({ project: null, sim: false, sel: [], dialog: null, toast: null, view: null, cur: null, tune: null, plan: null });
  void db.setKv('last', '');
}
export async function removeProject(id: string) {
  await db.deleteProject(id);
  set((s) => ({ projects: s.projects.filter((p) => p.id !== id) }));
}
export async function duplicateProject(p: Project) {
  const now = Date.now(), c: Project = { ...clone(p), id: uid(), name: `${p.name} (copie)`, created: now, updated: now };
  await db.saveProject(c);
  set((s) => ({ projects: [c, ...s.projects] }));
}
export async function renameProject(p: Project, name: string) {
  const c = { ...p, name, updated: Date.now() };
  await db.saveProject(c);
  set((s) => ({ projects: s.projects.map((x) => (x.id === p.id ? c : x)) }));
}
export async function importProject(text: string): Promise<Project> {
  const o = JSON.parse(text) as Project;
  if (o?.v !== 1 || !Array.isArray(o.folios) || !o.folios.length || !o.folios.every((f) => Array.isArray(f.syms) && Array.isArray(f.wires))) throw new Error('format');
  const now = Date.now();
  const meta: Partial<Project['meta']> = o.meta ?? {}, opts: Partial<Project['opts']> = o.opts ?? {}, { progs: raw, plan: set3d, ...rest } = o, progs = readPrograms(raw), plan = readPlan(set3d);
  const p: Project = {
    ...rest, ...(progs.length ? { progs } : {}), ...(plan ? { plan } : {}), id: uid(), name: String(o.name || 'Projet importé'), format: o.format === 'A3' ? 'A3' : 'A4', custom: o.custom ?? {}, created: now, updated: now,
    meta: { client: '', author: '', company: '', number: '', date: '', rev: 'A', ...meta }, opts: { nums: false, refs: true, terms: true, ...opts },
    folios: o.folios.map((f) => ({ id: f.id || uid(), title: String(f.title ?? ''), syms: f.syms, wires: f.wires.filter((w) => Array.isArray(w.pts) && wireValid(w)), texts: f.texts ?? [], frames: readFrames(f.frames) })),
  };
  await db.saveProject(p);
  set((s) => ({ projects: [p, ...s.projects] }));
  return p;
}

/* ── Historique ── */
/** `more` : suite de la modification précédente, annulée avec elle. */
export function commit(p: Project, sel?: string[], more = false) {
  const s = get();
  if (!s.project || p === s.project) { if (sel) set({ sel }); return; }
  const n = { ...p, updated: Date.now() };
  set({ project: n, past: more ? s.past : [...s.past.slice(-99), s.project], future: [], ...(sel ? { sel } : {}), ...(s.toast?.undo ? { toast: null } : {}) });
  scheduleSave(n);
}
/** Partie de programme à montrer dans `p` : la même, sinon la première du même programme. */
function viewIn(p: Project): State['view'] {
  const v = get().view, g = v && p.progs?.find((x) => x.id === v.prog);
  return g && v.part !== 'vars' && !g.parts.some((x) => x.id === v.part) ? { prog: g.id, part: g.parts[0].id } : v;
}
export function undo() {
  settle();
  const s = get(), prev = s.past[s.past.length - 1];
  if (!prev || !s.project) return;
  const n = { ...prev, updated: Date.now() };
  set({ project: n, past: s.past.slice(0, -1), future: [s.project, ...s.future], sel: [], rename: null, view: viewIn(n), folio: Math.min(s.folio, n.folios.length - 1), ...(s.toast?.undo ? { toast: null } : {}) });
  scheduleSave(n);
}
export function redo() {
  settle();
  const s = get(), next = s.future[0];
  if (!next || !s.project) return;
  const n = { ...next, updated: Date.now() };
  set({ project: n, past: [...s.past, s.project], future: s.future.slice(1), sel: [], rename: null, view: viewIn(n), folio: Math.min(s.folio, n.folios.length - 1), ...(s.toast?.undo ? { toast: null } : {}) });
  scheduleSave(n);
}
export const withFolio = (p: Project, i: number, f: Folio): Project => ({ ...p, folios: p.folios.map((x, j) => (j === i ? f : x)) });
export const commitFolio = (f: Folio, sel?: string[]) => { const s = get(); commit(withFolio(s.project!, s.folio, f), sel); };

/* ── Pose de symboles ── */
const selSyms = (f: Folio) => { const s = new Set(get().sel); return f.syms.filter((x) => s.has(x.id)); };

/** Bornes libres d'un symbole, dans une direction. */
function freeTerms(p: Project, f: Folio, s: SymInst, dir: 'N' | 'S'): TermPos[] {
  const used = new Set<string>();
  for (const w of f.wires) for (const e of [w.pts[0], w.pts[w.pts.length - 1]]) used.add(`${e.x},${e.y}`);
  return termPositions(getDef(p, s.def), s).filter((t) => t.dir === dir && !used.has(`${t.x},${t.y}`)).sort((a, b) => a.x - b.x);
}

/** `more` : calibre et référence d'un article choisi dans le catalogue. */
export function placeSymbol(def: SymbolDef, at: Pt | null, more: Pick<SymInst, 'value' | 'ref'> = {}) {
  const st = get(), { sheet, p0 } = { sheet: sheetOf(st.project!.format), p0: st.project! };
  if (def.sim?.lock) {
    const k = lockSpot(p0, st.folio, at), f = p0.folios[st.folio];
    if (k) {
      const s: SymInst = { id: uid(), def: k.def.id, ...k.at, rot: 0, tag: '' };
      // Le repère du contacteur de droite laisse passer le trait mécanique.
      commitFolio({ ...f, syms: [...f.syms.map((x) => (x.id === k.right ? { ...x, ly: x.ly ?? -30 } : x)), s] }, [s.id]);
      set({ tool: 'select', rename: null });
      return;
    }
    toast('Alignez deux contacteurs côte à côte : le verrouillage se pose entre les deux.');
  }
  const p: Project = def.custom ? { ...p0, custom: { ...p0.custom, [def.id]: def } } : p0;
  const f = p.folios[st.folio];
  const base = { rot: 0 as Rot };
  const b0 = symBox(def, { x: 0, y: 0, ...base });
  let pos: Pt, wires = f.wires, from: SymInst | undefined, pair = false;
  if (at) pos = { x: snap(at.x - (b0.x + b0.w / 2)), y: snap(at.y - (b0.y + b0.h / 2)) };
  else {
    // Enchaînement : le nouveau symbole se place sous la sélection et s'y raccorde.
    const s = selSyms(f);
    from = st.chain && s.length === 1 && def.terms.some((t) => t.dir === 'N') ? s[0] : undefined;
    const down = from ? sortPorts(def, freeTerms(p, f, from, 'S')) : [];
    const tops = def.terms.filter((t) => t.dir === 'N').sort((a, b) => a.x - b.x);
    // Un vérin et son distributeur n'ont pas le même entraxe : on centre l'un sous l'autre, chaque conduite se décale à mi-chemin.
    const mean = (l: Pt[]) => l.reduce((n, q) => n + q.x, 0) / l.length;
    pair = !!from && isFluid(def) && isFluid(getDef(p, from.def)) && down.length > 1 && down.length === tops.length && down.some((d, i) => d.x - down[0].x !== tops[i].x - tops[0].x);
    if (from && down.length && tops.length) {
      pos = { x: pair ? mean(down) - mean(tops) : down[0].x - tops[0].x, y: Math.max(...down.map((d) => d.y)) + (pair ? 60 : 40) - tops[0].y };
      if (pos.y + b0.y + b0.h > sheet.area.y + sheet.area.h) { from = undefined; pos = { x: st.viewCenter.x, y: st.viewCenter.y }; }
    } else { from = undefined; const up = f.syms.length ? 0 : 200 / st.zoom; pos = { x: snap(st.viewCenter.x - (b0.x + b0.w / 2)), y: snap(st.viewCenter.y - up - (b0.y + b0.h / 2)) }; }
    // Évite d'empiler deux symboles au même endroit.
    if (!from) {
      const boxes = [...f.syms.map((x) => symBox(getDef(p, x.def), x)), ...f.wires.flatMap((w) => w.pts.slice(1).map((q, i) => boxOf([w.pts[i], q])))], a = sheet.area, o = pos;
      const free = (q: Pt) => { const b = symBox(def, { ...q, ...base }); return b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h && !boxes.some((x) => hitBoxes(x, { x: b.x - 10, y: b.y - 10, w: b.w + 20, h: b.h + 20 })); };
      const spots = [0, 1, -1, 2, -2, 3, -3].flatMap((j) => [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5].map((i) => ({ x: o.x + i * 80, y: o.y + j * 100, d: Math.hypot(i, j * 1.3) }))).sort((q, r) => q.d - r.d);
      const at = spots.find(free);
      if (at) pos = { x: at.x, y: at.y };
    }
  }
  pos = { x: snap(pos.x), y: snap(pos.y) };
  const a = sheet.area;
  pos.x = snap(Math.max(a.x + 10 - b0.x, Math.min(a.x + a.w - 10 - b0.x - b0.w, pos.x)));
  pos.y = snap(Math.max(a.y + 10 - b0.y, Math.min(a.y + a.h - 10 - b0.y - b0.h, pos.y)));
  const prefer = selSyms(f)[0]?.tag;
  let s: SymInst = { id: uid(), def: def.id, ...pos, ...base, tag: tagFor(p, def, prefer), ...more };
  s = addressed(p, auxTerms(p, s, def), def);
  const { marks, linked } = marksFor(p, def);
  if (marks.length) s.params = { ...s.params, marks };
  const terms = termPositions(def, s);
  if (from) {
    const down = freeTerms(p, f, from, 'S'), tops = terms.filter((t) => t.dir === 'N').sort((x, y) => x.x - y.x);
    wires = [...wires];
    down.forEach((d, i) => {
      const t = pair ? tops[i] : tops.find((x) => x.x === d.x && x.y > d.y);
      if (!t) return;
      const pilot = getDef(p, from!.def).terms[d.i].fl === 'pilot' || def.terms[t.i].fl === 'pilot', y = snap((d.y + t.y) / 2);
      wires.push({ id: uid(), color: isPe(d) || isPe(t) ? 'vertjaune' : st.wireColor, pts: simplify([{ x: d.x, y: d.y }, { x: d.x, y }, { x: t.x, y }, { x: t.x, y: t.y }]), ...(pilot ? { dash: true } : {}) });
    });
  } else wires = insertInWires(wires, terms, uid);
  commit(withFolio(p, st.folio, { ...f, syms: [...f.syms, s], wires }), [s.id]);
  set({ tool: 'select', rename: null });
  // Un repère commun relie les deux schémas : on le dit, car l'autre moitié est souvent sur un autre folio.
  const os = organs(get().project!), to = os.find((o) => o.mates.some((m) => m.s.id === s.id));
  if (os.some((o) => o.i < 0 && o.d.s.id === s.id && o.mates.length)) linked.push(s.tag);
  if (linked.length) toast(`${linked.join(', ')} : ${linked.length > 1 ? 'repères repris' : 'repère repris'} du schéma électrique.`);
  else if (to) toast(`${s.tag} : relié à ${to.i < 0 || !to.d.s.tag ? `« ${to.d.def.name} »` : to.d.s.tag}, au folio ${to.d.folio + 1}.`);
  if (def.sim?.jump) {
    const [far] = farEnds(get().project!, s.id), out = def.sim.jump === 'out';
    toast(far ? `${s.tag} : relié ${out ? 'à l’arrivée' : 'au départ'} du folio ${far.folio + 1} (${locate(get().project!, far)}).` : `${s.tag} : touchez « ${out ? 'Créer l’arrivée' : 'Créer le départ'} » pour choisir l’autre folio.`);
  }
}

const BACK = { N: 'S', S: 'N', E: 'W', W: 'E' } as const;
/** Pose l'autre bout d'un renvoi sur un folio, ou sur un nouveau (`to` : -1), et y va : en face du premier, du côté où le circuit entre dans la page ou en sort. */
export function reportTo(id: string, to: number) {
  const p0 = get().project!, me = allSyms(p0).find((x) => x.s.id === id)!, is = me.def.sim?.jump, def = getDef(p0, is === 'out' ? 'rv-in' : is ? 'rv-out' : me.def.id);
  const p = to < 0 ? { ...p0, folios: [...p0.folios, emptyFolio(`Folio ${p0.folios.length + 1}`)] } : p0, folio = to < 0 ? p0.folios.length : to, f = p.folios[folio], a = sheetOf(p.format).area;
  // Un potentiel entre toujours par la gauche ou par le haut.
  const tip = tfDir(me.s, 'S'), flat = tip === 'E' || tip === 'W', side = is === 'in' ? tip : is ? BACK[tip] : flat ? 'W' : 'N';
  const s: SymInst = { id: uid(), def: def.id, x: 0, y: 0, rot: is ? me.s.rot : flat ? 90 : 180, tag: me.s.tag, ...(me.s.label ? { label: me.s.label } : {}) };
  const b = unionBox(contentBoxes(p, { ...emptyFolio(''), syms: [s] }, { coil: new Map(), contacts: new Map([[s.id, ['88-88M']]]) }));
  const want = flat ? { x: snap(side === 'W' ? a.x + 20 - b.x : a.x + a.w - 20 - b.x - b.w), y: me.s.y } : { x: me.s.x, y: snap(side === 'N' ? a.y + 20 - b.y : a.y + a.h - 20 - b.y - b.h) };
  const at = freeSpot(p, f, b, want, 10);
  if (!at) { toast(`Plus de place sur le folio ${folio + 1}.`); return; }
  commit(withFolio(p, folio, { ...f, syms: [...f.syms, { ...s, ...at }] }));
  focusOn(folio, [s.id]);
  toast(`${s.tag} : ${is === 'out' ? 'arrivée posée' : is ? 'départ posé' : 'renvoi posé'} sur le folio ${folio + 1}. Raccordez-y ${is === 'in' ? "l'origine" : 'la suite'} du circuit.`, false, [{ label: `Revenir au folio ${me.folio + 1}`, run: () => focusOn(me.folio, [id]) }]);
}
/** Sous un distributeur, une source va d'abord à l'alimentation, un silencieux ou un réservoir à l'échappement. */
function sortPorts(def: SymbolDef, down: TermPos[]): TermPos[] {
  const fl = def.sim?.fluid, want = fl && (fl.sink && !fl.src ? /^(T|3|5|R|S)$/ : /^(1|P)$/);
  const first = want && down.find((t) => want.test(t.n));
  return first ? [first, ...down.filter((t) => t !== first)] : down;
}
const isPe = (t: TermPos) => normTag(t.n) === 'PE';

/** Après un déplacement, un symbole isolé lâché sur un fil s'y insère. */
export function insertAfterMove(p: Project, f: Folio, ids: string[]): Folio {
  if (ids.length !== 1) return f;
  const s = f.syms.find((x) => x.id === ids[0]);
  if (!s) return f;
  const terms = termPositions(getDef(p, s.def), s);
  const ends = new Set(f.wires.flatMap((w) => [w.pts[0], w.pts[w.pts.length - 1]]).map((e) => `${e.x},${e.y}`));
  if (terms.some((t) => ends.has(`${t.x},${t.y}`))) return f;
  const wires = insertInWires(f.wires, terms, uid);
  return wires === f.wires ? f : { ...f, wires };
}

/* ── Sélection ── */
export const select = (sel: string[]) => set({ sel, rename: null });
export function removeSel() {
  const s = get(), p = s.project!, f = curFolio(), ids = new Set(s.sel);
  if (!ids.size) return;
  const gone = f.syms.filter((x) => ids.has(x.id));
  const syms = f.syms.filter((x) => !ids.has(x.id));
  const others = new Set(syms.flatMap((x) => termPositions(getDef(p, x.def), x).map((t) => `${t.x},${t.y}`)));
  let wires = f.wires.filter((w) => !ids.has(w.id));
  for (const g of gone) wires = healWires(wires, termPositions(getDef(p, g.def), g), others);
  commitFolio({ ...f, syms, wires, texts: f.texts.filter((x) => !ids.has(x.id)), frames: f.frames.filter((x) => !ids.has(x.id)) }, []);
  set({ inspector: false, rename: null });
  toast(ids.size > 1 ? `${ids.size} éléments supprimés` : 'Élément supprimé', true);
}

/** Pose un bloc complet : au plus près de `at`, sinon à la première place libre. */
export function placeBlock(id: string, at?: Pt) {
  const st = get(), b = blockOf(id)!, other = partnerOf(b), r = planBlock(st.project!, id, st.folio, at, selSyms(curFolio())[0]?.grp);
  commit(r.p, r.ids);
  set({ tool: 'select', rename: null, inspector: false });
  if (!at || r.folio !== st.folio) focusOn(r.folio, r.ids, r.supply?.folio === r.folio ? r.supply.ids : []);
  const cmd = b.cat === 'bcmd';
  toast([
    r.folio === st.folio ? '' : `Posé sur le folio ${r.folio + 1}, faute de place ici.`,
    r.linked.length ? `${cmd ? 'Commande' : 'Puissance'} reliée à ${r.linked.join(', ')}.` : !other ? `${b.name} ajoutée.` : cmd ? `Pour la puissance, ajoutez l'ensemble « ${other.name} ».` : 'Sa commande est dans « Blocs commande ».',
    r.supply ? `Alimentation 24 V~ ajoutée${r.supply.folio === r.folio ? '' : ` sur le folio ${r.supply.folio + 1}`}.` : '',
  ].filter(Boolean).join(' '), true);
}

interface Clip { syms: SymInst[]; wires: Wire[]; texts: TextItem[]; frames: Frame[]; custom: Record<string, SymbolDef> }
let clip: Clip | null = null;
export const hasClip = () => !!clip;
export function copySel(): Clip | null {
  const s = get(), f = curFolio(), ids = new Set(s.sel);
  if (!ids.size) return null;
  const syms = f.syms.filter((x) => ids.has(x.id));
  // Les fils reliant deux éléments copiés suivent, même s'ils ne sont pas sélectionnés.
  const t = new Set(syms.flatMap((x) => termPositions(getDef(s.project!, x.def), x).map((q) => `${q.x},${q.y}`)));
  const wires = f.wires.filter((w) => ids.has(w.id) || (t.has(`${w.pts[0].x},${w.pts[0].y}`) && t.has(`${w.pts[w.pts.length - 1].x},${w.pts[w.pts.length - 1].y}`)));
  const custom = Object.fromEntries(syms.filter((x) => s.project!.custom[x.def]).map((x) => [x.def, s.project!.custom[x.def]]));
  clip = { syms, wires, texts: f.texts.filter((x) => ids.has(x.id)), frames: f.frames.filter((x) => ids.has(x.id)), custom };
  return clip;
}
/** Colle à la place libre la plus proche, alignée si possible : posée sur l'original, la copie s'y raccorderait. */
export function paste(c: Clip | null = clip) {
  const s = get();
  if (!c || !s.project) return;
  const p0: Project = { ...s.project, custom: { ...s.project.custom, ...c.custom } }, near = { x: 40, y: 0 };
  const box = unionBox([...contentBoxes(p0, { ...emptyFolio(''), ...c }, crossRefs(p0)), ...c.texts.map(textBox), ...c.frames]);
  const role = c.syms.find((x) => x.role)?.role, block = c.syms.every((x) => x.grp === c.syms[0].grp) ? blockOf(role?.split(':')[0] ?? '') : undefined;
  const { p, folio, at } = land(p0, box, spare(p0, s.folio), block ? blockTitle(block) : `Folio ${p0.folios.length + 1}`, near, [40, 10], true) ?? { p: p0, folio: s.folio, at: near };
  const f = p.folios[folio], tags = new Map<string, string>(), ids: string[] = [], grps = new Map<string, string>();
  const nid = () => { const i = uid(); ids.push(i); return i; };
  const grp = (g?: string) => { if (g && !grps.has(g)) grps.set(g, uid()); return g && grps.get(g); };
  // Les pôles d'un contacteur changent aussi de repère : il n'en existe qu'un jeu par appareil.
  for (const own of [isMaster, isPoles]) for (const x of c.syms) {
    const def = getDef(p, x.def), k = normTag(x.tag);
    if (!k || !own(def) || tags.has(k)) continue;
    const exists = allSyms(p).some((q) => normTag(q.s.tag) === k && (own === isMaster || isPoles(q.def)) && !sameDevice(q.def, def));
    tags.set(k, exists ? nextTag(p, k.replace(/\d+$/, '') || def.prefix, [...tags.values()]) : x.tag);
  }
  // Bobines, capteurs et moteurs portés par les symboles copiés : un nouveau repère, sauf si plus rien ne porte l'ancien.
  const worn = new Set(organs(p).filter((o) => o.i >= 0).map((o) => normTag(o.tag)));
  for (const x of c.syms) (x.params?.marks ?? []).forEach((t, i) => {
    const k = normTag(t);
    if (k && !tags.has(k)) tags.set(k, worn.has(k) ? nextTag(p, k.replace(/\d+$/, '') || getDef(p, x.def).marks?.[i]?.pre || 'X', [...tags.values()]) : t);
  });
  // Un départ de renvoi copié prend un autre repère, que suivent les arrivées copiées avec lui ; une arrivée seule reste liée au même départ.
  for (const x of c.syms) if (getDef(p, x.def).sim?.jump === 'out') {
    const k = normTag(x.tag);
    if (k && !tags.has(k)) tags.set(k, allSyms(p).some((q) => q.def.sim?.jump === 'out' && normTag(q.s.tag) === k) ? nextPotential(p, k.replace(/\d+$/, '') || 'RF', [...tags.values()]) : x.tag);
  }
  const mv = <T extends { x: number; y: number }>(o: T) => ({ ...o, id: nid(), x: o.x + at.x, y: o.y + at.y });
  const syms = c.syms.map((x) => ({
    ...mv(x), tag: tags.get(normTag(x.tag)) ?? x.tag, grp: grp(x.grp),
    ...(x.params?.marks ? { params: { ...x.params, marks: x.params.marks.map((t) => tags.get(normTag(t)) ?? t) } } : {}),
  }));
  // Modules d'automate : copiés avec leur unité centrale, ils la suivent ; seuls, ils prennent les adresses suivantes.
  const lead = new Map(devices({ ...p, folios: [{ ...emptyFolio(''), syms: c.syms }] }).flatMap((d) => (d.kind !== 'board' && d.head ? d.syms.filter((x) => x !== d.head && !x.def.sim!.plc!.part).map((x) => [x.s.id, normTag(d.tag)] as const) : [])));
  c.syms.forEach((x, i) => {
    const def = getDef(p, x.def), cpu = lead.get(x.id);
    if (!def.params?.includes('adr')) return;
    syms[i] = cpu ? { ...syms[i], params: { ...syms[i].params, cpu: tags.get(cpu) ?? cpu } } : addressed(withFolio(p, folio, { ...f, syms: [...f.syms, ...syms.slice(0, i)] }), syms[i], def) as typeof syms[number];
  });
  const wires = c.wires.map((w) => ({ ...w, id: nid(), grp: grp(w.grp), pts: w.pts.map((q) => ({ x: q.x + at.x, y: q.y + at.y })) }));
  commit(withFolio(p, folio, { ...f, syms: [...f.syms, ...syms], wires: [...f.wires, ...wires], texts: [...f.texts, ...c.texts.map(mv)], frames: [...f.frames, ...c.frames.map(mv)] }), ids);
  if (folio !== s.folio) { focusOn(folio, ids); toast(`Copie posée sur le folio ${folio + 1}, faute de place ici.`, true); }
}
export function duplicateSel() { const keep = clip, c = copySel(); clip = keep; if (c) paste(c); }

const orient = (fn: (s: SymInst) => { rot: Rot; flip: boolean }) => {
  const s = get(), p = s.project!;
  commitFolio(orientSelection(curFolio(), (id) => getDef(p, id), new Set(s.sel), fn));
};
export const rotateSel = () => orient((s) => ({ rot: ((s.rot + 90) % 360) as Rot, flip: !!s.flip }));
export const flipSel = () => orient((s) => ({ rot: s.rot, flip: !s.flip }));

/* ── Modifications ── */
export function patchSyms(ids: string[], patch: Partial<SymInst>) {
  const p = get().project!, k = new Set(ids);
  commit({ ...p, folios: p.folios.map((f) => (f.syms.some((s) => k.has(s.id)) ? { ...f, syms: f.syms.map((s) => (k.has(s.id) ? { ...s, ...patch } : s)) } : f)) });
}
export const patchParams = (id: string, patch: SymParams) => {
  const s = allSyms(get().project!).find((x) => x.s.id === id)!.s;
  patchSyms([id], { params: { ...s.params, ...patch } });
};
/** Enregistre le calibre ou la valeur. « 8 bar » ou « 3 s » changent aussi le réglage qui sert à la simulation. */
export function setValue(id: string, value: string, more: Partial<SymInst> = {}) {
  const p = get().project!, me = allSyms(p).find((x) => x.s.id === id)!, set = settingOf(me.def, value);
  patchSyms([id], { ...more, value: set ? undefined : value.trim() || undefined, ...(set ? { params: { ...me.s.params, ...set } } : {}) });
}
/** Renommer un appareil renomme aussi ses contacts, et la bobine, le capteur ou le moteur de même repère sur l'autre schéma ; renommer un contact le rattache ailleurs. `i` : rang de l'organe dans `marks`. */
export function renameSym(id: string, tag: string, i = -1) {
  const p = get().project!, all = allSyms(p), me = all.find((x) => x.s.id === id);
  tag = tag.trim();
  if (!me || tag === (i < 0 ? me.s.tag : me.s.params?.marks?.[i] ?? '')) return;
  const scope = tag ? renameScope(p, id, i, tag) : i < 0 ? { syms: [id], marks: [] } : { syms: [], marks: [[id, i] as [string, number]] }, k = new Set(scope.syms);
  const clash = i < 0 && isMaster(me.def) && tag && all.some((x) => !k.has(x.s.id) && isMaster(x.def) && normTag(x.s.tag) === normTag(tag) && !sameDevice(x.def, me.def));
  // Un contact rattaché à un autre appareil y prend le rang suivant.
  const terms = i < 0 && me.def.family === 'slave' ? auxTerms(p, { ...me.s, tag }, me.def).terms : undefined;
  const next: Project = {
    ...p, folios: p.folios.map((f) => ({
      ...f, syms: f.syms.map((s) => {
        const mine = scope.marks.filter(([m]) => m === s.id);
        if (!k.has(s.id) && !mine.length) return s;
        const names = Array.from({ length: getDef(p, s.def).marks?.length ?? 0 }, (_, j) => (mine.some(([, n]) => n === j) ? tag : s.params?.marks?.[j] ?? ''));
        return { ...s, ...(k.has(s.id) ? { tag } : {}), ...(terms && s.id === id ? { terms } : {}), ...(mine.length ? { params: { ...s.params, marks: names } } : {}) };
      }),
    })),
  };
  commit(isProgrammable(me.def) ? followTags(p, next) : next);
  const also = all.filter((x) => x.s.id !== id && (k.has(x.s.id) || scope.marks.some(([m]) => m === x.s.id))), slaves = also.filter((x) => x.def.family === 'slave').length;
  const twin = also.find((x) => x.def.family !== 'slave');
  if (me.def.sim?.jump) { if (also.length) toast(`${tag} : ${also.length > 1 ? `${also.length} arrivées renommées` : 'arrivée renommée'} aussi`, true); }
  else if (twin) toast(`${tag} : renommé aussi ${twin.def.marks ? `sur ${twin.s.tag || twin.def.name}` : isFluid(twin.def) ? `sur « ${twin.def.name} »` : 'au schéma électrique'}`, true);
  else if (slaves) toast(`${tag} : appareil et ${slaves} contact${slaves > 1 ? 's' : ''} renommés`, true);
  if (clash) toast(`Attention : ${tag} existe déjà dans le projet`, true);
}
export function patchWires(ids: string[], patch: Partial<Wire>, wholeNet = false) {
  const p = get().project!;
  let k = new Set(ids);
  if (wholeNet) {
    const net = buildNetlist(p), roots = new Set(ids.map((i) => net.uf.find(net.wires.get(i)!)));
    k = new Set([...net.wires].filter(([, n]) => roots.has(net.uf.find(n))).map(([i]) => i));
  }
  commit({ ...p, folios: p.folios.map((f) => (f.wires.some((w) => k.has(w.id)) ? { ...f, wires: f.wires.map((w) => (k.has(w.id) ? { ...w, ...patch } : w)) } : f)) });
  return k.size;
}
export function patchText(id: string, patch: Partial<TextItem>) { const f = curFolio(); commitFolio({ ...f, texts: f.texts.map((t) => (t.id === id ? { ...t, ...patch } : t)) }); }
export function patchFrame(id: string, patch: Partial<Frame>) { const f = curFolio(); commitFolio({ ...f, frames: f.frames.map((t) => (t.id === id ? { ...t, ...patch } : t)) }); }
export function addText(at: Pt) {
  const f = curFolio(), t: TextItem = { id: uid(), x: snap(at.x), y: snap(at.y), s: 'Texte', size: 14 };
  commitFolio({ ...f, texts: [...f.texts, t] }, [t.id]);
  set({ tool: 'select', rename: t.id });
}
export function addFrame(b: Box) {
  const f = curFolio(), box = get().frameKind, r: Frame = { id: uid(), ...b, label: box ? freeTag(get().project!, box) : 'Coffret', ...(box ? { box } : {}) };
  commitFolio({ ...f, frames: [...f.frames, r] }, [r.id]);
  // Un coffret reçoit son repère tout seul ; un simple cadre se nomme.
  set({ tool: 'select', frameKind: null, rename: box ? null : r.id });
}
/** Fait d'un cadre un coffret, ou l'inverse ; un repère donné par l'application suit le genre. */
export function setBox(r: Frame, box?: BoxKind) {
  const own = r.label.trim() && r.label !== 'Coffret' && !KINDS.some((k) => new RegExp(`^\\${BOXES[k].tag}\\d+$`).test(r.label));
  patchFrame(r.id, { box, ...(own ? {} : { label: box ? freeTag(get().project!, box) : 'Coffret' }) });
}
/** Entoure les symboles choisis d'un coffret. */
export function boxAround(ids: string[], kind: BoxKind) {
  const p = get().project!, b = idsBox(p, curFolio(), ids), a = sheetOf(p.format).area; if (!b) return;
  const x = Math.max(a.x, Math.floor(b.x / 10) * 10 - 20), y = Math.max(a.y, Math.floor(b.y / 10) * 10 - 30);
  set({ frameKind: kind });
  addFrame({ x, y, w: Math.min(a.x + a.w, Math.ceil((b.x + b.w) / 10) * 10 + 20) - x, h: Math.min(a.y + a.h, Math.ceil((b.y + b.h) / 10) * 10 + 20) - y });
}
export function addWires(list: Wire[]) {
  const f = curFolio(), ok = list.filter(wireValid);
  if (ok.length) commitFolio({ ...f, wires: [...f.wires, ...ok] }, []);
}

/* ── Folios ── */
export function setFolio(i: number) { set((s) => ({ folio: i, sel: [], rename: null, inspector: false, plan: null, fit: s.fit + 1, ...(s.split ? {} : { view: null }) })); }
export function addFolio() { const p = get().project!; commit({ ...p, folios: [...p.folios, emptyFolio(`Folio ${p.folios.length + 1}`)] }); setFolio(p.folios.length); }
export function patchFolio(i: number, patch: Partial<Folio>) { const p = get().project!; commit(withFolio(p, i, { ...p.folios[i], ...patch })); }
export function moveFolio(i: number, d: -1 | 1) {
  const p = get().project!, j = i + d;
  if (j < 0 || j >= p.folios.length) return;
  const f = [...p.folios];
  [f[i], f[j]] = [f[j], f[i]];
  commit({ ...p, folios: f });
  setFolio(j);
}
export function duplicateFolio(i: number) {
  const p = get().project!, c: Folio = clone(p.folios[i]);
  const g = uid(), re = <T extends { id: string; grp?: string }>(x: T) => ({ ...x, id: uid(), ...(x.grp ? { grp: x.grp + g } : {}) });
  const n: Folio = { ...c, id: uid(), title: `${c.title} (copie)`, syms: c.syms.map(re), wires: c.wires.map(re), texts: c.texts.map(re), frames: c.frames.map(re) };
  commit({ ...p, folios: [...p.folios.slice(0, i + 1), n, ...p.folios.slice(i + 1)] });
  setFolio(i + 1);
}
export function removeFolio(i: number) {
  const p = get().project!;
  if (p.folios.length < 2) return;
  commit({ ...p, folios: p.folios.filter((_, j) => j !== i) });
  setFolio(Math.max(0, Math.min(i, p.folios.length - 2)));
  toast('Folio supprimé', true);
}
export const patchProject = (patch: Partial<Project>) => commit({ ...get().project!, ...patch });

/** Va au bon folio et centre la vue sur des éléments. */
export function focusOn(folio: number, ids: string[], around: string[] = []) {
  set((s) => ({ folio, sel: ids, dialog: null, rename: null, plan: null, ...(s.split ? {} : { view: null }), focus: { ids: [...ids, ...around], n: (s.focus?.n ?? 0) + 1 } }));
}
export function idsBox(p: Project, f: Folio, ids: string[]): Box | null {
  const k = new Set(ids), pts: Pt[] = [];
  const add = (b: Box) => pts.push({ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y + b.h });
  for (const s of f.syms) if (k.has(s.id)) add(symBox(getDef(p, s.def), s));
  for (const w of f.wires) if (k.has(w.id)) pts.push(...w.pts);
  for (const t of f.texts) if (k.has(t.id)) add(textBox(t));
  for (const r of f.frames) if (k.has(r.id)) add(r);
  return pts.length ? boxOf(pts) : null;
}

/* ── Symboles personnalisés ── */
export async function saveCustom(d: SymbolDef) {
  const n = { ...d, updated: Date.now() };
  await db.saveSymbol(n);
  set((s) => ({ library: [...s.library.filter((x) => x.id !== n.id), n].sort((a, b) => a.name.localeCompare(b.name, 'fr')) }));
  const p = get().project;
  if (p?.custom[n.id]) commit({ ...p, custom: { ...p.custom, [n.id]: n } });
}
export async function removeCustom(id: string) {
  await db.deleteSymbol(id);
  set((s) => ({ library: s.library.filter((x) => x.id !== id) }));
}
export const isBuiltin = (id: string) => id in LIB_BY_ID;
