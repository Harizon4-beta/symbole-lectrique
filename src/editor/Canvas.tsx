import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react';
import type { Folio, Pt, Wire } from '../model/types';
import { distToSeg, hitBoxes, inBox, snap, symBox, termPositions, textBox, tf, unionBox, type Box } from '../model/geom';
import { crossRefs } from '../model/devices';
import { wholeBlock } from '../model/insert';
import { folioDots } from '../model/netlist';
import { wireNumbers } from '../model/numbers';
import { dragSegment, moveSelection } from '../model/routing';
import { settle } from '../model/autoroute';
import { sheetOf } from '../model/sheet';
import { WIRE_COLORS, wireColor } from '../model/colors';
import { getDef } from '../symbols/registry';
import { labelBox, labelOf, SymbolShape, SymbolView, FONT, INK } from '../render/SymbolG';
import { BlockShape, Dots, pathOf, SheetFrame, WireNumber, WireView } from '../render/FolioSvg';
import { contentBoxes, drawn } from '../symbols/blocks';
import { addFrame, addText, addWires, commitFolio, idsBox, insertAfterMove, patchSyms, placeBlock, placeSymbol, select, useApp } from '../store/app';
import { buildWires, findAnchor, type Anchor } from './anchors';
import type { Sim } from './useSim';
import { SelectionBar } from './SelectionBar';
import { Pad } from './Pad';
import { screenAt } from './Screens';
import { SimOverlay } from './SimOverlay';

interface View { x: number; y: number; k: number }
/** Vue laissée en passant au programme, retrouvée au retour. */
let kept: { folio: string; sim: boolean; w: number; h: number; v: View; whole: boolean } | null = null;
/** Dernière demande de cadrage satisfaite. */
let served: { ids: string[] } | null = null;
const K_MIN = 0.25, K_MAX = 6;

type Gesture =
  | { t: 'pan'; id: number; sx: number; sy: number; v: View; moved: boolean; clear: boolean }
  | { t: 'pinch'; a: number; b: number; d: number; c: Pt; v: View }
  | { t: 'move'; id: number; at: Pt; ids: string[]; base: Folio; moved: boolean; tap: string; dx?: number; dy?: number }
  | { t: 'seg'; id: number; at: Pt; wire: string; i: number; base: Folio; moved: boolean }
  | { t: 'marquee'; id: number; at: Pt }
  | { t: 'wire'; id: number; from: Anchor; moved: boolean; sx: number; sy: number; resumed: boolean }
  | { t: 'label'; id: number; at: Pt; sym: string; lx: number; ly: number; moved: boolean }
  | { t: 'frame'; id: number; at: Pt }
  | { t: 'resize'; id: number; frame: string; base: Folio }
  | null;

const span = (a: Pt, b: Pt): Box => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });

export interface CanvasApi { zoom(f: number): void; fit(): void; toWorld(cx: number, cy: number): Pt | null; k(): number }

export function Canvas({ sim, api }: { sim: Sim; api: { current: CanvasApi | null } }) {
  const project = useApp((s) => s.project)!;
  const index = useApp((s) => s.folio);
  const sel = useApp((s) => s.sel);
  const tool = useApp((s) => s.tool);
  const simOn = useApp((s) => s.sim);
  const color = useApp((s) => s.wireColor);
  const poles = useApp((s) => s.poles);
  const ghost = useApp((s) => s.ghost);
  const fitKey = useApp((s) => s.fit);
  const focus = useApp((s) => s.focus);
  const inspector = useApp((s) => s.inspector);
  const renaming = useApp((s) => !!s.rename);

  const host = useRef<HTMLDivElement>(null);
  const [view, setViewState] = useState<View>({ x: 0, y: 0, k: 1 });
  const viewRef = useRef(view);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const known = useRef({ w: 0, h: 0 });
  const [draft, setDraftState] = useState<Folio | null>(null);
  const draftRef = useRef<Folio | null>(null);
  const setDraft = (f: Folio | null) => { draftRef.current = f; setDraftState(f); };
  const [box, setBox] = useState<Box | null>(null);
  const [pend, setPendState] = useState<{ from: Anchor; via: Pt[] } | null>(null);
  const pendRef = useRef(pend);
  const setPend = (p: typeof pend) => { pendRef.current = p; setPendState(p); };
  const [preview, setPreview] = useState<{ wires: Wire[]; to: Anchor } | null>(null);
  const [multi, setMulti] = useState(false);
  const [busy, setBusy] = useState(false);

  const g = useRef<Gesture>(null);
  const ptrs = useRef(new Map<number, { x: number; y: number; type: string }>());
  const pressed = useRef(new Map<number, string>());
  const long = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastTap = useRef({ t: -1e9, id: '-', x: 0, y: 0 });

  const base = project.folios[index];
  const folio = draft ?? base;
  const sheet = sheetOf(project.format);
  const def = useCallback((id: string) => getDef(project, id), [project]);

  const setView = useCallback((v: View) => {
    const el = host.current;
    const k = Math.max(K_MIN, Math.min(K_MAX, v.k));
    let { x, y } = v;
    if (el) {
      // Garde toujours une partie du folio à l'écran.
      const w = el.clientWidth, h = el.clientHeight, m = 120;
      x = Math.max(m - sheet.w * k, Math.min(w - m, x));
      y = Math.max(m - sheet.h * k, Math.min(h - m, y));
      useApp.setState({ viewCenter: { x: (w / 2 - x) / k, y: (h / 2 - y) / k }, zoom: k });
    }
    viewRef.current = { x, y, k };
    setViewState(viewRef.current);
  }, [sheet]);
  /** Vue du folio entier, tant que rien n'a été zoomé ni déplacé. */
  const fitted = useRef<View | null>(null);
  const fit = useCallback((b?: Box, maxK = 2.2) => {
    const el = host.current;
    if (!el) return;
    const t = b ?? { x: 0, y: 0, w: sheet.w, h: sheet.h };
    // Le folio entier laisse la place aux barres flottantes, en bas ou en haut pendant la simulation.
    const bar = b ? 0 : 60, up = useApp.getState().sim ? bar : 0;
    const pad = b ? 80 : 16, w = el.clientWidth, h = el.clientHeight - bar;
    const k = Math.min(maxK, (w - 2 * pad) / t.w, (h - 2 * pad) / t.h);
    known.current = { w, h: el.clientHeight };
    setView({ k, x: w / 2 - (t.x + t.w / 2) * k, y: up + h / 2 - (t.y + t.h / 2) * k });
    if (!b) fitted.current = viewRef.current;
  }, [sheet, setView]);
  const zoomAt = useCallback((f: number, cx?: number, cy?: number) => {
    const el = host.current, v = viewRef.current;
    if (!el) return;
    const px = cx ?? el.clientWidth / 2, py = cy ?? el.clientHeight / 2, k = Math.max(K_MIN, Math.min(K_MAX, v.k * f));
    setView({ k, x: px - ((px - v.x) / v.k) * k, y: py - ((py - v.y) / v.k) * k });
  }, [setView]);

  useLayoutEffect(() => {
    const el = host.current!;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth, h = el.clientHeight, s = known.current;
      if (s.w && (s.w !== w || s.h !== h)) {
        const v = viewRef.current;
        // Tablette tournée : le folio entier se recadre. Une vue choisie garde son centre.
        if (v === fitted.current && w > h !== s.w > s.h) fit(); else setView({ ...v, x: v.x + (w - s.w) / 2, y: v.y + (h - s.h) / 2 });
      }
      known.current = { w, h };
      setSize({ w, h });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit, setView]);
  const opened = useRef(false);
  useLayoutEffect(() => {
    const el = host.current!, k0 = 0.95, was = opened.current ? null : kept;
    opened.current = true;
    if (was && was.folio === base.id && was.sim === simOn && was.w === el.clientWidth && was.h === el.clientHeight) {
      known.current = { w: was.w, h: was.h };
      setView(was.v);
      if (was.whole) fitted.current = viewRef.current;
      return;
    }
    fit();
    // Un folio vide s'ouvre à une échelle confortable pour le doigt.
    if (!base.syms.length && !base.wires.length && !simOn && viewRef.current.k < k0) setView({ k: k0, x: (el.clientWidth - sheet.w * k0) / 2, y: 12 });
  }, [fitKey, project.format]); // eslint-disable-line
  const leaving = useRef(() => {});
  leaving.current = () => { kept = { folio: base.id, sim: simOn, ...known.current, v: viewRef.current, whole: viewRef.current === fitted.current }; };
  useLayoutEffect(() => () => leaving.current(), []);
  useEffect(() => { if (!sel.length) setMulti(false); }, [sel]);
  // Garde visible le symbole qui vient d'être ajouté.
  const count = base.syms.length, prevCount = useRef({ id: base.id, n: count });
  useEffect(() => {
    const added = prevCount.current.id === base.id && count > prevCount.current.n;
    prevCount.current = { id: base.id, n: count };
    if (added) setMulti(false);
    const b = added && idsBox(project, base, sel), el = host.current!;
    if (!b) return;
    const v = viewRef.current, x = v.x + b.x * v.k, y = v.y + b.y * v.k, r = x + b.w * v.k, d = y + b.h * v.k, w = el.clientWidth, h = el.clientHeight;
    // Un bloc plus grand que l'écran reste là où il a été lâché.
    if (r - x > w - 80 || d - y > h - 170) return;
    const dx = x < 40 ? 40 - x : r > w - 40 ? w - 40 - r : 0, dy = d > h - 90 ? h - 90 - d - Math.min(120, h * 0.2) : y < 80 ? 80 - y : 0;
    if (dx || dy) setView({ ...v, x: v.x + dx, y: v.y + dy });
  }, [count, base.id]); // eslint-disable-line
  // La fiche de propriétés ne doit pas recouvrir l'appareil qu'elle décrit.
  useEffect(() => {
    const b = inspector && idsBox(project, base, sel), w = host.current!.clientWidth - 350, v = viewRef.current;
    if (!b || w < 100) return;
    const r = v.x + (b.x + b.w) * v.k;
    if (r > w) setView({ ...v, x: v.x + w - r });
  }, [inspector]); // eslint-disable-line
  useEffect(() => {
    if (!focus || focus === served) return;
    served = focus;
    const b = idsBox(useApp.getState().project!, useApp.getState().project!.folios[useApp.getState().folio], focus.ids);
    if (b) fit(b, 1.6);
  }, [focus]); // eslint-disable-line
  useEffect(() => { setPend(null); setPreview(null); setMulti(false); }, [tool, index, simOn]);
  /** Clavier dont les touches sont affichées pendant la simulation. */
  const [pad, setPad] = useState<string | null>(null);
  useEffect(() => setPad(null), [index, simOn]);

  const local = (e: { clientX: number; clientY: number }): Pt => { const r = host.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const world = (p: Pt): Pt => { const v = viewRef.current; return { x: (p.x - v.x) / v.k, y: (p.y - v.y) / v.k }; };
  useEffect(() => {
    api.current = {
      zoom: (f) => zoomAt(f), fit: () => fit(), k: () => viewRef.current.k,
      toWorld: (cx, cy) => { const r = host.current!.getBoundingClientRect(); return cx < r.left || cy < r.top || cx > r.right || cy > r.bottom ? null : world({ x: cx - r.left, y: cy - r.top }); },
    };
  });

  /* Molette et pavé tactile */
  useEffect(() => {
    const el = host.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = local(e), v = viewRef.current;
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.01), p.x, p.y);
      else if (e.deltaMode === 0 && (e.shiftKey || Math.abs(e.deltaX) > 0 || Math.abs(e.deltaY) < 50)) setView({ ...v, x: v.x - e.deltaX - (e.shiftKey ? e.deltaY : 0), y: v.y - (e.shiftKey ? 0 : e.deltaY) });
      else zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, p.x, p.y);
    };
    // Sans cela, le navigateur croit à un défilement et ignore le premier toucher qui suit un glissement rapide.
    const onTouch = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchmove', onTouch, { passive: false });
    return () => { el.removeEventListener('wheel', onWheel); el.removeEventListener('touchmove', onTouch); };
  }, [zoomAt, setView]);

  /* ── Détection ── */
  const hitSym = (w: Pt, m: number) => {
    let best: string | null = null, area = Infinity;
    for (const s of folio.syms) {
      const b = symBox(def(s.def), s), a = Math.max(b.w, 20) * Math.max(b.h, 20);
      if (inBox(w, b, m) && a < area) { area = a; best = s.id; }
    }
    return best;
  };
  const hitWire = (w: Pt, m: number) => {
    let best: { id: string; i: number } | null = null, bd = m;
    for (const x of folio.wires) for (let i = 0; i < x.pts.length - 1; i++) {
      const d = distToSeg(w, x.pts[i], x.pts[i + 1]);
      if (d < bd) { bd = d; best = { id: x.id, i }; }
    }
    return best && { ...best, d: bd };
  };
  const hitOther = (w: Pt, m: number) => {
    const t = folio.texts.find((x) => inBox(w, textBox(x), m));
    if (t) return t.id;
    const r = folio.frames.find((x) => inBox(w, x, m) && (!inBox(w, { x: x.x, y: x.y, w: x.w, h: x.h }, -m * 1.4) || (w.y < x.y + 20 && w.x < x.x + 80)));
    return r?.id ?? null;
  };

  const cancel = () => {
    clearTimeout(long.current);
    setDraft(null); setBox(null); setPreview(null); setBusy(false);
    g.current = null;
  };

  const onDown = (e: RPE) => {
    if (e.button === 2) return;
    const p = local(e);
    ptrs.current.set(e.pointerId, { ...p, type: e.pointerType });
    try { host.current!.setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ }
    const w = world(p), k = viewRef.current.k, touch = e.pointerType !== 'mouse', m = (touch ? 12 : 5) / k;

    if (simOn) {
      const id = hitSym(w, m);
      if (id && sim.usable(id)) {
        const s = folio.syms.find((x) => x.id === id)!, d = def(s.def);
        // Un clavier montre ses touches ; un second toucher les referme.
        if (d.sim?.by === 'pad') { setPad(pad === id ? null : id); return; }
        // Entrées et sorties d'un automate, broches d'une carte : la plus proche du doigt.
        const pins = sim.frame.pins.get(id), near = pins ? pins.map((q) => [q.i, q.i]) : d.sim?.by === 'multi' ? (d.sim.contacts ?? []).map((x) => [x.b, x.ch ?? 0]) : [];
        let ch = 0, bd = Infinity;
        for (const [i, n] of near) { const t = tf(s, d.terms[i]), dist = Math.hypot(t.x - w.x, t.y - w.y); if (dist < bd) { bd = dist; ch = n; } }
        if (!pins || bd < 45) {
          pressed.current.set(e.pointerId, id);
          sim.press(id, ch);
          return;
        }
      }
    }
    const down = [...ptrs.current].filter(([i]) => !pressed.current.has(i));
    if (down.length === 2) {
      cancel();
      const [[a, pa], [b, pb]] = down;
      g.current = { t: 'pinch', a, b, d: Math.hypot(pa.x - pb.x, pa.y - pb.y) || 1, c: { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 }, v: viewRef.current };
      return;
    }
    if (down.length > 2) return;
    const pan = (clear: boolean) => { g.current = { t: 'pan', id: e.pointerId, sx: p.x, sy: p.y, v: viewRef.current, moved: false, clear }; };
    if (simOn || tool === 'hand' || e.button === 1) return pan(false);

    if (tool === 'wire') {
      const a = findAnchor(project, folio, w, (touch ? 26 : 16) / k);
      const resumed = !!pendRef.current;
      g.current = { t: 'wire', id: e.pointerId, from: resumed ? pendRef.current!.from : a, moved: false, sx: p.x, sy: p.y, resumed };
      if (!resumed) setPreview({ wires: [], to: a });
      return;
    }
    if (tool === 'frame') { g.current = { t: 'frame', id: e.pointerId, at: { x: snap(w.x), y: snap(w.y) } }; return; }
    if (tool === 'text') { addText(w); return; }
    if (tool === 'zone') { g.current = { t: 'marquee', id: e.pointerId, at: w }; return; }

    // Outil de sélection
    const one = sel.length === 1 ? folio.syms.find((s) => s.id === sel[0]) : undefined;
    if (one) {
      const d = def(one.def), bx = symBox(d, one), mid = Math.hypot(w.x - bx.x - bx.w / 2, w.y - bx.y - bx.h / 2);
      // En vue réduite, le milieu du symbole sert à le déplacer, pas à tirer un fil.
      const t = termPositions(d, one).find((q) => { const r = Math.hypot(q.x - w.x, q.y - w.y); return r < (touch ? 15 : 8) / k && r < mid * 0.7; });
      if (t) {
        const from: Anchor = { x: t.x, y: t.y, kind: 'term', dir: t.dir, sym: one.id, i: t.i };
        g.current = { t: 'wire', id: e.pointerId, from, moved: false, sx: p.x, sy: p.y, resumed: false };
        return;
      }
      const l = labelOf(d, one);
      const lb = labelBox(l);
      if (l.lines.length && inBox(w, lb, 4 / k) && !inBox(w, symBox(d, one))) {
        g.current = { t: 'label', id: e.pointerId, at: w, sym: one.id, lx: one.lx ?? 0, ly: one.ly ?? 0, moved: false };
        return;
      }
    }
    const fr = sel.length === 1 ? folio.frames.find((x) => x.id === sel[0]) : undefined;
    if (fr && Math.hypot(fr.x + fr.w - w.x, fr.y + fr.h - w.y) < 18 / k) { g.current = { t: 'resize', id: e.pointerId, frame: fr.id, base }; return; }

    const wire = hitWire(w, (touch ? 14 : 7) / k);
    let id = hitSym(w, 0);
    // Sur un symbole déjà traversé par un fil proche, le symbole reste prioritaire.
    if (!id && !(wire && wire.d < 5 / k)) id = hitSym(w, m);
    id ??= wire ? null : hitOther(w, m);
    if (!id && wire && !(sel.length > 1 && sel.includes(wire.id))) {
      const add = e.shiftKey || multi;
      if (add) { select(sel.includes(wire.id) ? sel.filter((x) => x !== wire.id) : [...sel, wire.id]); return; }
      if (!sel.includes(wire.id)) select([wire.id]);
      armLong(wire.id);
      g.current = { t: 'seg', id: e.pointerId, at: w, wire: wire.id, i: wire.i, base, moved: false };
      return;
    }
    id ??= wire?.id ?? null;
    if (!id) {
      if (e.pointerType === 'mouse' || multi) { g.current = { t: 'marquee', id: e.pointerId, at: w }; return; }
      return pan(true);
    }
    if (e.shiftKey || multi) {
      const n = sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id];
      select(n);
      if (!n.length) setMulti(false);
      return;
    }
    const ids = sel.includes(id) ? sel : [id];
    if (!sel.includes(id)) select(ids);
    armLong(id);
    g.current = { t: 'move', id: e.pointerId, at: w, ids, base, moved: false, tap: id };
  };
  const armLong = (id: string) => {
    clearTimeout(long.current);
    long.current = setTimeout(() => {
      const c = g.current;
      if (!c || !('moved' in c) || c.moved) return;
      g.current = null;
      setMulti(true);
      if (!useApp.getState().sel.includes(id)) select([...useApp.getState().sel, id]);
      navigator.vibrate?.(15);
    }, 520);
  };

  const updatePreview = (from: Anchor, via: Pt[], at: Pt, touch: boolean) => {
    const to = findAnchor(project, folio, at, (touch ? 26 : 16) / viewRef.current.k);
    setPreview({ to, wires: buildWires(project, folio, from, via, to, poles, color) });
    return to;
  };

  const onMove = (e: RPE) => {
    const p = local(e);
    const known = ptrs.current.get(e.pointerId);
    if (known) ptrs.current.set(e.pointerId, { ...p, type: e.pointerType });
    const c = g.current, w = world(p), k = viewRef.current.k, touch = e.pointerType !== 'mouse';
    if (!c) {
      if (tool === 'wire' && !known) { if (pendRef.current) updatePreview(pendRef.current.from, pendRef.current.via, w, touch); else setPreview({ wires: [], to: findAnchor(project, folio, w, 16 / k) }); }
      return;
    }
    if (c.t === 'pinch') {
      const a = ptrs.current.get(c.a), b = ptrs.current.get(c.b);
      if (!a || !b) return;
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1, m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const nk = Math.max(K_MIN, Math.min(K_MAX, (c.v.k * d) / c.d));
      setView({ k: nk, x: m.x - ((c.c.x - c.v.x) / c.v.k) * nk, y: m.y - ((c.c.y - c.v.y) / c.v.k) * nk });
      return;
    }
    if (c.id !== e.pointerId) return;
    const slop = (touch ? 7 : 3) / k;
    switch (c.t) {
      case 'pan':
        if (!c.moved && Math.hypot(p.x - c.sx, p.y - c.sy) < 5) return;
        c.moved = true;
        setView({ ...c.v, x: c.v.x + p.x - c.sx, y: c.v.y + p.y - c.sy });
        break;
      case 'move': {
        if (!c.moved && Math.hypot(w.x - c.at.x, w.y - c.at.y) < slop) return;
        clearTimeout(long.current);
        if (!c.moved) { c.moved = true; setBusy(true); }
        const dx = snap(w.x - c.at.x), dy = snap(w.y - c.at.y);
        // Le tracé n'est recalculé qu'au passage d'un pas de grille.
        if (c.dx === dx && c.dy === dy) return;
        c.dx = dx; c.dy = dy;
        const ids = new Set(c.ids);
        setDraft(settle(c.base, moveSelection(c.base, def, ids, dx, dy), def, ids, dx, dy));
        break;
      }
      case 'seg': {
        if (!c.moved && Math.hypot(w.x - c.at.x, w.y - c.at.y) < slop) return;
        clearTimeout(long.current);
        if (!c.moved) { c.moved = true; setBusy(true); }
        setDraft(dragSegment(c.base, def, c.wire, c.i, snap(w.x - c.at.x), snap(w.y - c.at.y)));
        break;
      }
      case 'marquee': case 'frame':
        setBox(span(c.at, w));
        break;
      case 'wire':
        if (!c.moved && Math.hypot(p.x - c.sx, p.y - c.sy) < 8) return;
        c.moved = true;
        updatePreview(c.from, c.resumed ? pendRef.current?.via ?? [] : [], w, touch);
        break;
      case 'label': {
        if (!c.moved && Math.hypot(w.x - c.at.x, w.y - c.at.y) < slop) return;
        c.moved = true;
        const nx = Math.round((c.lx + w.x - c.at.x) / 2) * 2, ny = Math.round((c.ly + w.y - c.at.y) / 2) * 2;
        setDraft({ ...base, syms: base.syms.map((s) => (s.id === c.sym ? { ...s, lx: nx, ly: ny } : s)) });
        break;
      }
      case 'resize':
        setDraft({ ...c.base, frames: c.base.frames.map((r) => (r.id === c.frame ? { ...r, w: Math.max(40, snap(w.x - r.x)), h: Math.max(40, snap(w.y - r.y)) } : r)) });
        break;
    }
  };

  const onUp = (e: RPE) => {
    const p = local(e), w = world(p), touch = e.pointerType !== 'mouse';
    ptrs.current.delete(e.pointerId);
    clearTimeout(long.current);
    const pr = pressed.current.get(e.pointerId);
    if (pr) { pressed.current.delete(e.pointerId); sim.release(pr); return; }
    const c = g.current;
    if (!c) return;
    if (c.t === 'pinch') { if (e.pointerId === c.a || e.pointerId === c.b) g.current = null; return; }
    if (c.id !== e.pointerId) return;
    // Sur une tablette lente, le dernier déplacement signalé est en retard sur le doigt : c'est là où il se lève qui compte.
    if (c.t === 'resize' ? draftRef.current : 'moved' in c && c.moved && c.t !== 'wire') onMove(e);
    g.current = null;
    setBusy(false);
    const d = draftRef.current;
    switch (c.t) {
      case 'pan': {
        if (c.moved || !c.clear) break;
        select([]);
        // Deux touchers dans le vide : zoom sur l'endroit, puis retour au folio entier.
        const now = performance.now(), l = lastTap.current;
        if (l.id === '' && now - l.t < 320 && Math.hypot(p.x - l.x, p.y - l.y) < 30) { if (viewRef.current.k < 1.15) zoomAt(1.5 / viewRef.current.k, p.x, p.y); else fit(); lastTap.current = { t: 0, id: '-', x: 0, y: 0 }; } else lastTap.current = { t: now, id: '', x: p.x, y: p.y };
        break;
      }
      case 'move': {
        if (c.moved && d) commitFolio(insertAfterMove(project, d, c.ids));
        else {
          const now = performance.now(), l = lastTap.current;
          if (l.id === c.tap && now - l.t < 380) useApp.setState({ rename: c.tap });
          lastTap.current = { t: now, id: c.tap, x: p.x, y: p.y };
          if (sel.length > 1 && !c.moved) select([c.tap]);
        }
        break;
      }
      case 'seg': if (c.moved && d) commitFolio(d); break;
      case 'label': if (c.moved && d) { const s = d.syms.find((x) => x.id === c.sym)!; patchSyms([c.sym], { lx: s.lx, ly: s.ly }); } else useApp.setState({ rename: c.sym }); break;
      case 'resize': if (d) commitFolio(d); break;
      case 'marquee': {
        const b = span(c.at, w);
        setBox(null);
        if (b.w < 6 && b.h < 6) { if (tool !== 'zone') { select([]); setMulti(false); } break; }
        const ids = [
          ...base.syms.filter((s) => hitBoxes(symBox(def(s.def), s), b)).map((s) => s.id),
          ...base.wires.filter((x) => x.pts.every((q) => inBox(q, b))).map((x) => x.id),
          ...base.texts.filter((t) => hitBoxes(textBox(t), b)).map((t) => t.id),
          ...base.frames.filter((r) => inBox({ x: r.x, y: r.y }, b) && inBox({ x: r.x + r.w, y: r.y + r.h }, b)).map((r) => r.id),
        ];
        select(ids);
        if (tool === 'zone') useApp.setState({ tool: 'select' });
        break;
      }
      case 'frame': {
        const b = span(c.at, w);
        setBox(null);
        if (b.w >= 40 && b.h >= 40) addFrame({ x: snap(b.x), y: snap(b.y), w: snap(b.w), h: snap(b.h) });
        break;
      }
      case 'wire': {
        if (c.moved) {
          const to = findAnchor(project, folio, w, (touch ? 26 : 16) / viewRef.current.k);
          addWires(buildWires(project, folio, c.from, c.resumed ? pendRef.current?.via ?? [] : [], to, poles, color));
          setPend(null); setPreview(null);
          break;
        }
        if (tool !== 'wire') { setPreview(null); useApp.setState({ tool: 'wire' }); requestAnimationFrame(() => setPend({ from: c.from, via: [] })); break; }
        const a = findAnchor(project, folio, w, (touch ? 26 : 16) / viewRef.current.k);
        const cur = pendRef.current;
        if (!cur) { setPend({ from: a, via: [] }); setPreview({ wires: [], to: a }); break; }
        const last = cur.via[cur.via.length - 1] ?? cur.from;
        const again = last.x === a.x && last.y === a.y;
        if (again && !cur.via.length) { setPend(null); setPreview(null); break; }
        if (a.kind !== 'free' || again || poles > 1) {
          const via = again ? cur.via.slice(0, -1) : cur.via;
          addWires(buildWires(project, folio, cur.from, via, a, poles, color));
          setPend(null); setPreview(null);
        } else {
          setPend({ from: cur.from, via: [...cur.via, { x: a.x, y: a.y }] });
          setPreview({ to: a, wires: buildWires(project, folio, cur.from, cur.via, a, 1, color) });
        }
        break;
      }
    }
    setDraft(null);
  };
  const onCancel = (e: RPE) => {
    ptrs.current.delete(e.pointerId);
    const pr = pressed.current.get(e.pointerId);
    if (pr) { pressed.current.delete(e.pointerId); sim.release(pr); }
    cancel();
  };

  /* ── Données dérivées ── */
  const dots = useMemo(() => folioDots(def, folio), [def, folio]);
  const refs = useMemo(() => (project.opts.refs ? crossRefs(project) : null), [project]);
  const numbers = useMemo(() => (project.opts.nums ? wireNumbers(project) : null), [project]);
  // Un bloc entier s'entoure d'un seul cadre, comme un groupe.
  const whole = useMemo(() => {
    if (!wholeBlock(folio, sel)) return null;
    const k = new Set(sel);
    return unionBox(contentBoxes(project, { ...folio, syms: folio.syms.filter((s) => k.has(s.id)), wires: folio.wires.filter((w) => k.has(w.id)) }, refs ?? { coil: new Map(), contacts: new Map() }));
  }, [project, folio, sel, refs]);
  const selSet = useMemo(() => new Set(whole ? [] : sel), [sel, whole]);
  const f = sim.frame;
  const k = view.k;
  const single = sel.length === 1 ? folio.syms.find((s) => s.id === sel[0]) : undefined;
  const keys = simOn && pad ? folio.syms.find((s) => s.id === pad) : undefined, onScreen = (b: Box): Box => ({ x: b.x * k + view.x, y: b.y * k + view.y, w: b.w * k, h: b.h * k });
  const ghostSym = ghost?.def && { id: 'ghost', def: ghost.def.id, x: ghost.x, y: ghost.y, rot: 0 as const, tag: '' };

  return (
    <div
      ref={host} className={`canvas tool-${tool}${simOn ? ' simulating' : ''}`} data-testid="canvas"
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel} onContextMenu={(e) => e.preventDefault()}
      role="application" aria-label={`Folio ${index + 1}, ${base.title}`}
    >
      <svg width={size.w} height={size.h}>
        <defs>
          <pattern id="grid" width={20} height={20} patternUnits="userSpaceOnUse" x={sheet.area.x} y={sheet.area.y}>
            <circle cx={0} cy={0} r={k < 0.6 ? 1.4 : 1} fill="#c3c8d4" /><circle cx={20} cy={0} r={k < 0.6 ? 1.4 : 1} fill="#c3c8d4" />
            <circle cx={0} cy={20} r={k < 0.6 ? 1.4 : 1} fill="#c3c8d4" /><circle cx={20} cy={20} r={k < 0.6 ? 1.4 : 1} fill="#c3c8d4" />
          </pattern>
        </defs>
        <g transform={`matrix(${view.k} 0 0 ${view.k} ${view.x} ${view.y})`}>
          <rect x={6} y={8} width={sheet.w} height={sheet.h} rx={2} fill="#1b1f3b" opacity={0.1} />
          <SheetFrame p={project} index={index} />
          {!simOn && <rect x={sheet.area.x} y={sheet.area.y} width={sheet.area.w} height={sheet.area.h} fill="url(#grid)" />}
          {folio.frames.map((r) => (
            <g key={r.id}>
              <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke="#5b6472" strokeWidth={1.4} strokeDasharray="9 5" />
              <text x={r.x + 6} y={r.y + 14} fontSize={11} fontFamily={FONT} fontWeight={700} fill="#474e5a">{r.label}</text>
            </g>
          ))}
          {simOn && folio.wires.map((w) => {
            const st = f.short?.wires.has(w.id) ? 'short' : f.wires.get(w.id);
            return st === 'live' || st === 'short' ? <path key={w.id} d={pathOf(w.pts)} className={`glow ${st}`} stroke={st === 'short' ? '#ff2d2d' : wireColor(w.color).hex} /> : null;
          })}
          {folio.wires.map((w) => <WireView key={w.id} w={w} dim={simOn && !f.short && f.wires.get(w.id) === 'off'} />)}
          {simOn && folio.wires.map((w) => (f.wires.get(w.id) === 'live' ? <path key={w.id} d={pathOf(w.pts)} className="flow" /> : null))}
          <Dots dots={dots} />
          {folio.syms.map((s) => (
            <SymbolView key={s.id} def={def(s.def)} s={s} on={simOn ? f.on.get(s.id) ?? 0 : 0} lit={simOn ? f.lit.get(s.id) ?? 0 : 0} move={simOn ? f.moves.get(s.id) ?? 0 : 0} showTerms={project.opts.terms} refs={refs?.contacts.get(s.id)} coilRef={refs?.coil.get(s.id)} />
          ))}
          {numbers && !busy && folio.wires.map((w) => numbers.has(w.id) && <WireNumber key={w.id} w={w} n={numbers.get(w.id)!} />)}
          {folio.texts.map((t) => <text key={t.id} x={t.x} y={t.y} fontSize={t.size} fontFamily={FONT} fontWeight={t.bold ? 700 : 500} fill={t.color ?? INK}>{t.s}</text>)}

          {simOn && <SimOverlay folio={folio} def={def} frame={f} usable={sim.usable} width={sheet.w} />}

          {/* Sélection */}
          {!simOn && whole && <SelRect b={whole} k={k} pad={10} />}
          {!simOn && folio.wires.filter((w) => selSet.has(w.id)).map((w) => <path key={w.id} d={pathOf(w.pts)} fill="none" stroke="var(--accent)" strokeOpacity={0.35} strokeWidth={9 / Math.min(1, k)} strokeLinejoin="round" strokeLinecap="round" />)}
          {!simOn && folio.syms.filter((s) => selSet.has(s.id)).map((s) => <SelRect key={s.id} b={symBox(def(s.def), s)} k={k} />)}
          {!simOn && folio.texts.filter((s) => selSet.has(s.id)).map((s) => <SelRect key={s.id} b={textBox(s)} k={k} />)}
          {!simOn && folio.frames.filter((s) => selSet.has(s.id)).map((s) => (
            <g key={s.id}><SelRect b={s} k={k} pad={0} />{sel.length === 1 && <circle cx={s.x + s.w} cy={s.y + s.h} r={7 / k} fill="#fff" stroke="var(--accent)" strokeWidth={2 / k} />}</g>
          ))}
          {!simOn && !busy && single && termPositions(def(single.def), single).map((t) => (
            <circle key={t.i} cx={t.x} cy={t.y} r={Math.min(6 / k, 8)} fill="#fff" stroke="var(--accent)" strokeWidth={2 / k} />
          ))}
          {!simOn && tool === 'wire' && folio.syms.flatMap((s) => termPositions(def(s.def), s).map((t) => <circle key={`${s.id}${t.i}`} cx={t.x} cy={t.y} r={Math.min(4.5 / k, 6)} fill="#fff" stroke="var(--accent)" strokeWidth={1.6 / k} />))}
          {preview && (
            <g>
              {preview.wires.map((w) => <WireView key={w.id} w={w} />)}
              {pend && <circle cx={pend.from.x} cy={pend.from.y} r={7 / k} fill={wireColor(color).hex} fillOpacity={0.25} stroke={wireColor(color).hex} strokeWidth={2 / k} />}
              <circle cx={preview.to.x} cy={preview.to.y} r={(preview.to.kind === 'free' ? 5 : 9) / k} fill={preview.to.kind === 'free' ? wireColor(color).hex : 'none'} fillOpacity={0.5} stroke={preview.to.kind === 'free' ? 'none' : 'var(--accent)'} strokeWidth={3 / k} />
            </g>
          )}
          {ghostSym && (
            <g opacity={0.85}>
              <SelRect b={symBox(ghost!.def!, ghostSym)} k={k} />
              <SymbolShape def={ghost!.def!} at={ghostSym} />
              {termPositions(ghost!.def!, ghostSym).map((t) => <circle key={t.i} cx={t.x} cy={t.y} r={4 / k} fill="var(--accent)" />)}
            </g>
          )}
          {ghost?.block && <g opacity={0.85} transform={`translate(${ghost.x} ${ghost.y})`}><SelRect b={drawn(ghost.block).view} k={k} pad={8} /><BlockShape id={ghost.block} /></g>}
          {box && <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="var(--accent)" fillOpacity={0.08} stroke="var(--accent)" strokeWidth={1.5 / k} strokeDasharray={tool === 'frame' ? `${8 / k} ${5 / k}` : undefined} />}
        </g>
      </svg>

      {keys && <Pad
        key={keys.id} s={keys} d={def(keys.def)} at={onScreen(symBox(def(keys.def), keys))} room={size} sim={sim} onClose={() => setPad(null)}
        avoid={folio.syms.flatMap((s) => { const e = f.screens.get(s.id); return [...(s.id === keys.id ? [] : [{ b: onScreen(symBox(def(s.def), s)), k: 0.5 }]), ...(e ? [{ b: onScreen(screenAt(e, def(s.def), s, sheet.w)), k: 12 }] : [])]; })}
      />}
      {!simOn && !busy && !ghost && !renaming && tool === 'select' && sel.length > 0 && <SelectionBar multi={multi} onDone={() => { setMulti(false); select([]); }} />}
      {tool === 'wire' && !simOn && (
        <div className="hint" onPointerDown={(e) => e.stopPropagation()}>
          <i className="dot" style={swatch(color)} />
          <span>{pend ? (pend.via.length ? 'Touchez une borne pour finir, ou le dernier point pour arrêter' : 'Touchez la borne d’arrivée') : poles > 1 ? `Glissez de la première borne vers la première borne d’arrivée (${poles} fils)` : 'Glissez d’une borne à l’autre'}</span>
          {pend && <button className="mini" onClick={() => { setPend(null); setPreview(null); }}>Annuler</button>}
          <button className="mini strong" onClick={() => useApp.setState({ tool: 'select' })}>Terminer</button>
        </div>
      )}
      {(tool === 'frame' || tool === 'text' || tool === 'zone') && !simOn && (
        <div className="hint" onPointerDown={(e) => e.stopPropagation()}>
          <span>{tool === 'frame' ? 'Tracez le cadre sur le folio' : tool === 'text' ? 'Touchez l’endroit où écrire' : 'Entourez les éléments à sélectionner'}</span>
          <button className="mini strong" onClick={() => useApp.setState({ tool: 'select' })}>Annuler</button>
        </div>
      )}
    </div>
  );
}

export const swatch = (id: Wire['color']) => {
  const c = wireColor(id);
  return { background: c.stripe ? `repeating-linear-gradient(135deg, ${c.hex} 0 5px, ${c.stripe} 5px 10px)` : c.hex };
};
export { WIRE_COLORS };

function SelRect({ b, k, pad = 3 }: { b: Box; k: number; pad?: number }) {
  return <rect x={b.x - pad} y={b.y - pad} width={b.w + pad * 2} height={b.h + pad * 2} rx={3 / k} fill="none" stroke="var(--accent)" strokeWidth={1.8 / k} />;
}

/** Dépose le symbole ou le bloc tiré depuis la bibliothèque. */
export function dropGhost() {
  const gh = useApp.getState().ghost;
  useApp.setState({ ghost: null });
  if (gh?.block) placeBlock(gh.block, { x: gh.x, y: gh.y });
  if (!gh?.def) return;
  const b = symBox(gh.def, { x: gh.x, y: gh.y, rot: 0 });
  placeSymbol(gh.def, { x: b.x + b.w / 2, y: b.y + b.h / 2 }, gh.more);
}
