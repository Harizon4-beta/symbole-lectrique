import { Box, Cable as CableIcon, ChevronRight, CircleAlert, CircleCheck, DoorClosed, DoorOpen, Download, Focus, Grid2x2, Info, LocateFixed, Palette, PanelRight, Rows3, Ruler, Square, Tag, TriangleAlert, X } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { isPoles } from '../model/devices';
import type { Project, SymInst } from '../model/types';
import { useSize } from '../program/hooks';
import { FONT } from '../render/SymbolG';
import { focusOn, patchSyms, settle, toast, useApp } from '../store/app';
import { closePlan, colorWires, setPlan, setSize } from '../store/plan';
import { Segmented } from '../ui/bits';
import { BrandChoice } from '../ui/panels';
import { fr } from './catalog';
import { Front } from './Front';
import { framing, has3d, View3D, type Cam } from './gl';
import { planOf, type Cabinet, type Item, type Plan } from './layout';
import type { Cable } from './links';
import { Material } from './PartPicker';
import type { Strand } from './route';
import { checks, type Check } from './rules';
import { sceneOf, WIRE0, type Scene } from './scene';

/** Commandes de la vue affichée, pour la barre du bas et l'export. */
export const planApi: { current: { zoom: (k: number) => void; fit: () => void; shot?: () => string } | null } = { current: null };

interface Hand { move: (dx: number, dy: number, pan: boolean) => void; zoom: (k: number, x: number, y: number) => void; tap: (x: number, y: number, on: Element | null) => void; twice: (x: number, y: number, on: Element | null) => void }
/** Un doigt déplace, deux doigts font glisser et zooment, la molette zoome, un toucher choisit. */
function useHand(ref: RefObject<HTMLElement | null>, hand: Hand) {
  const now = useRef(hand); now.current = hand;
  useEffect(() => {
    const e = ref.current!, on = new Map<number, { x: number; y: number }>(); let from = { x: 0, y: 0, t: 0 }, moved = false, pan = false, last = { x: 0, y: 0, t: -1e9 };
    const at = (v: { clientX: number; clientY: number }) => { const r = e.getBoundingClientRect(); return { x: v.clientX - r.left, y: v.clientY - r.top }; }, two = () => { const [a, b] = [...on.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) }; };
    const down = (v: PointerEvent) => { const q = at(v); on.set(v.pointerId, q); try { e.setPointerCapture(v.pointerId); } catch { /* le doigt est déjà reparti */ } if (on.size === 1) { from = { ...q, t: v.timeStamp }; moved = false; pan = v.button > 0 || v.shiftKey; } else moved = true; };
    const move = (v: PointerEvent) => {
      const o = on.get(v.pointerId); if (!o) return; const q = at(v);
      if (on.size > 1) { const a = two(); on.set(v.pointerId, q); const b = two(); now.current.move(b.x - a.x, b.y - a.y, true); if (b.d !== a.d) now.current.zoom(b.d / a.d, b.x, b.y); return; }
      on.set(v.pointerId, q); if (!moved) { if (Math.hypot(q.x - from.x, q.y - from.y) < 7) { on.set(v.pointerId, o); return; } moved = true; return; } now.current.move(q.x - o.x, q.y - o.y, pan);
    };
    const up = (v: PointerEvent) => {
      if (!on.delete(v.pointerId) || on.size || moved || v.type === 'pointercancel' || v.timeStamp - from.t > 600) return; const q = at(v), hit = document.elementFromPoint(v.clientX, v.clientY);
      if (v.timeStamp - last.t < 340 && Math.hypot(q.x - last.x, q.y - last.y) < 26) { last.t = -1e9; now.current.twice(q.x, q.y, hit); } else { last = { ...q, t: v.timeStamp }; now.current.tap(q.x, q.y, hit); }
    };
    const wheel = (v: WheelEvent) => { v.preventDefault(); const q = at(v); now.current.zoom(Math.exp(-Math.max(-120, Math.min(120, v.deltaY * (v.deltaMode === 1 ? 20 : 1))) * (v.ctrlKey ? 0.009 : 0.0018)), q.x, q.y); }, stop = (v: Event) => v.preventDefault();
    e.addEventListener('pointerdown', down); e.addEventListener('pointermove', move); e.addEventListener('pointerup', up); e.addEventListener('pointercancel', up); e.addEventListener('wheel', wheel, { passive: false }); e.addEventListener('contextmenu', stop);
    return () => { e.removeEventListener('pointerdown', down); e.removeEventListener('pointermove', move); e.removeEventListener('pointerup', up); e.removeEventListener('pointercancel', up); e.removeEventListener('wheel', wheel); e.removeEventListener('contextmenu', stop); };
  }, [ref]);
}
/** Flèches et touches + et − pour qui n'a pas d'écran tactile. */
const keys = (move: Hand['move'], zoom: (k: number) => void) => (e: React.KeyboardEvent) => { const d = { ArrowLeft: [-40, 0], ArrowRight: [40, 0], ArrowUp: [0, -40], ArrowDown: [0, 40] }[e.key]; if (d) { e.preventDefault(); move(d[0], d[1], e.shiftKey); } else if (e.key === '+' || e.key === '=') zoom(1.25); else if (e.key === '-') zoom(0.8); };
function useDark() {
  const read = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; }, [d, set] = useState(read);
  useEffect(() => { const f = () => set(read()), m = matchMedia('(prefers-color-scheme: dark)'), o = new MutationObserver(f); m.addEventListener('change', f); o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); return () => { m.removeEventListener('change', f); o.disconnect(); }; }, []);
  return d;
}

interface Show { open: boolean; cover: boolean; wires: boolean; tags: boolean }
const YAW = 0.42, PITCH = 0.17;
/** Vue 3D. Un toucher choisit un appareil, un fil ou un coffret ; un second au même endroit rapproche. */
function Relief({ scene, at, show, setShow, pick, aim, onPick, onCab, fail }: { scene: Scene; at: string; show: Show; setShow: (s: Partial<Show>) => void; pick: number; /** demande de cadrage sur l'élément choisi */ aim: number; onPick: (id?: string) => void; onCab: (key: string) => void; fail: () => void }) {
  const host = useRef<HTMLDivElement>(null), view = useRef<View3D | null>(null), dark = useDark(), first = useRef(true), tidy = useRef(true), now = useRef({ scene, at }); now.current = { scene, at };
  const box = (key: string) => now.current.scene.cabs.find((c) => c.key === key)?.box, frame = useCallback((ms = 420, yaw = YAW, pitch = PITCH) => { const v = view.current, e = host.current; if (v && e) { tidy.current = true; v.go(framing(box(now.current.at) ?? now.current.scene.box, e.clientWidth / Math.max(1, e.clientHeight), yaw, pitch, 1.16), ms); } }, []);
  useEffect(() => {
    const c = document.createElement('canvas'), e = host.current!; e.prepend(c); let v: View3D; try { v = new View3D(c); } catch { c.remove(); fail(); return; }
    view.current = v; first.current = true; const o = new ResizeObserver(() => { if (tidy.current) frame(0, v.goal.yaw, v.goal.pitch); else v.resize(); }); o.observe(c); v.onDraw = () => { if (e.dataset.ready !== '1') e.dataset.ready = '1'; };
    // Les textes se dessinent avec la police de l'application : on les refait si elle arrive après.
    let gone = false; if (!document.fonts.check('700 20px Figtree')) void Promise.all([500, 700].map((w) => document.fonts.load(`${w} 20px Figtree`))).then(() => { if (!gone) v.load(now.current.scene); }).catch(() => undefined);
    return () => { gone = true; o.disconnect(); v.dispose(); c.remove(); view.current = null; };
  }, [fail, frame]);
  useEffect(() => { view.current?.load(scene); }, [scene]);
  useEffect(() => { frame(first.current ? 0 : 420); first.current = false; }, [at, frame]);
  useEffect(() => { view.current?.set({ ...show, pick, dark }); }, [show, pick, dark]);
  // Élément choisi dans une liste : la vue s'en approche.
  useEffect(() => {
    const v = view.current, e = host.current, s = now.current.scene; if (!aim || !v || !e || !pick) return; const p = s.picks.find((q) => s.ids.get(q.item.id) === pick), n = pick - WIRE0; let b = p?.box;
    if (!b && n >= 0) { let i = n; for (const c of s.cabs) { const w = c.c.strands[i]; if (w) { const l = [...w.pts, ...(w.door ?? [])]; if (l.length) { const x = l.map((q) => q[0] + c.m[3]), y = l.map((q) => c.m[7] - q[1]), z = l.map((q) => q[2] + c.m[11]); b = { min: [Math.min(...x), Math.min(...y), Math.min(...z)], max: [Math.max(...x), Math.max(...y), Math.max(...z)] }; } break; } i -= c.c.strands.length; if (i < 0) break; } }
    if (!b) return; const door = p?.door && show.open, w = Math.max(160, b.max[0] - b.min[0], b.max[1] - b.min[1]); if (door) setShow({ open: false }); const g = framing({ min: [b.min[0] - w * 0.35, b.min[1] - w * 0.35, b.min[2]], max: [b.max[0] + w * 0.35, b.max[1] + w * 0.35, b.max[2]] }, e.clientWidth / Math.max(1, e.clientHeight), door ? 0.25 : v.cam.yaw, v.cam.pitch, 1.25); tidy.current = false; v.go(g);
  }, [aim]);
  const front = useRef(false), hand: Hand = {
    move: (dx, dy, pan) => { front.current = tidy.current = false; if (pan) view.current?.pan(dx, dy); else view.current?.orbit(dx, dy); }, zoom: (k, x, y) => { tidy.current = false; view.current?.zoom(k, x, y); },
    tap: (x, y) => { const h = view.current?.hit(x, y); if (h?.pick) onPick(h.pick.item.id); else if (h?.wire !== undefined) onPick(`fil|${h.wire}`); else if (h?.cab && h.cab !== now.current.at) onCab(h.cab); else if (h?.cab && !show.open && scene.cabs.find((c) => c.key === h.cab)?.c.enc) setShow({ open: true }); else onPick(); },
    twice: (x, y) => { const v = view.current, h = v?.hit(x, y), b = h?.pick?.box; if (v && b) { const e = host.current!, c = framing(b, e.clientWidth / Math.max(1, e.clientHeight), v.cam.yaw, v.cam.pitch, 2.6); tidy.current = false; v.go(c); } else if (h?.cab) { onCab(h.cab); frame(); } else frame(); },
  };
  useHand(host, hand);
  useEffect(() => { planApi.current = { zoom: (k) => { const e = host.current; tidy.current = false; view.current?.zoom(k, (e?.clientWidth ?? 0) / 2, (e?.clientHeight ?? 0) / 2); }, fit: () => { front.current = false; frame(); }, shot: () => { const e = host.current!, r = e.clientWidth / Math.max(1, e.clientHeight), w = r > 1 ? 2400 : Math.round(2400 * r); return view.current!.shot(w, Math.round(w / r)); } }; return () => { planApi.current = null; }; }, [frame]);
  return (
    <div className="plan-c" ref={host} data-testid="plan-3d" role="img" tabIndex={0} aria-label="Vue 3D de l’implantation" onKeyDown={keys(hand.move, (k) => planApi.current?.zoom(k))}>
      <div className="view-b" role="toolbar" aria-label="Affichage" onPointerDown={(e) => e.stopPropagation()}>
        <Toggle on={show.open} icon={show.open ? DoorOpen : DoorClosed} name="Portes" id="open" set={(v) => setShow({ open: v })} />
        <Toggle on={show.wires} icon={CableIcon} name="Fils" id="wires" set={(v) => setShow({ wires: v })} />
        <Toggle on={show.cover} icon={Rows3} name="Goulottes" id="cover" set={(v) => setShow({ cover: v })} title="Couvercles des goulottes" />
        <Toggle on={show.tags} icon={Tag} name="Repères" id="tags" set={(v) => setShow({ tags: v })} />
        <button data-show="front" title="De face, puis de trois quarts" onClick={() => { front.current = !front.current; frame(420, front.current ? 0 : YAW, front.current ? 0 : PITCH); }}><Square size={21} />De face</button>
      </div>
    </div>
  );
}
const Toggle = ({ on, icon: I, name, id, set, title }: { on: boolean; icon: typeof Tag; name: string; id: string; set: (v: boolean) => void; title?: string }) => <button aria-pressed={on} data-show={id} title={title ?? name} onClick={() => set(!on)}><I size={21} />{name}</button>;

/** Plan coté : un coffret, porte ôtée ou fermée, ou l'élévation de toute l'installation. */
function Flat({ o, scene, at, door, dims, tags, pick, aim, onPick, onCab, bar }: { o: Plan; scene: Scene; at: string; door: boolean; dims: boolean; tags: boolean; pick?: string; aim: number; onPick: (id?: string) => void; onCab: (key: string) => void; bar: ReactNode }) {
  const host = useRef<HTMLDivElement>(null), { w: W, h: H } = useSize(host), c = at ? scene.cabs.find((q) => q.key === at) : undefined, [cam, setCam] = useState<{ x: number; y: number; k: number } | null>(null);
  const b = useMemo(() => { if (c) { const f = Math.max(8, Math.min(26, c.c.h / 45)), top = Math.min(0, ...c.c.items.map((i) => i.y)); return { x: -f * 5.2, y: top - f * (door ? 5.6 : 2.4), w: c.c.w + f * 9.4, h: c.c.h - top + f * (door ? 9.8 : 6.6) }; } const l = scene.cabs, x0 = l[0]?.box.min[0] ?? 0, x1 = l[l.length - 1]?.box.max[0] ?? 1000, y1 = Math.max(600, ...l.map((q) => q.box.max[1])); return { x: x0 - 160, y: -y1 - 130, w: x1 - x0 + 320, h: y1 + 230 }; }, [c, door, scene]);
  const fit = { x: b.x + b.w / 2, y: b.y + b.h / 2, k: Math.min((W - 16) / b.w, Math.max(80, H - 146) / b.h) }, v = cam ?? { ...fit, y: fit.y + 8 / (fit.k || 1) }, now = useRef(v); now.current = v;
  useEffect(() => setCam(null), [at, door, scene.cabs.length]);
  useEffect(() => { const i = aim && pick && c ? c.c.items.find((q) => q.id === pick) : undefined; if (i) setCam({ x: i.x + i.w / 2, y: i.y + i.h / 2, k: Math.min(6, fit.k * 2.4) }); }, [aim]);
  const zoom = (k: number, x = W / 2, y = H / 2) => { const u = now.current, to = Math.max(fit.k * 0.5, Math.min(Math.max(8, fit.k * 6), u.k * k)); setCam({ k: to, x: u.x + (x - W / 2) * (1 / u.k - 1 / to), y: u.y + (y - H / 2) * (1 / u.k - 1 / to) }); }, move = (dx: number, dy: number) => { const u = now.current; setCam({ ...u, x: Math.max(b.x, Math.min(b.x + b.w, u.x - dx / u.k)), y: Math.max(b.y, Math.min(b.y + b.h, u.y - dy / u.k)) }); };
  const hit = (e: Element | null) => { const i = e?.closest('[data-item]')?.getAttribute('data-item') ?? undefined, k = e?.closest('[data-cab]')?.getAttribute('data-cab') ?? undefined; if (i) onPick(i); else if (k && k !== at) onCab(k); else onPick(); };
  useHand(host, { move, zoom, tap: (_x, _y, e) => hit(e), twice: (x, y, e) => { if (e?.closest('[data-item]')) zoom(2, x, y); else setCam(null); } });
  useEffect(() => { planApi.current = { zoom: (k) => zoom(k), fit: () => setCam(null) }; return () => { planApi.current = null; }; });
  return (
    <div className="plan-c flat" ref={host} data-testid="plan-2d" role="img" tabIndex={0} aria-label="Plan coté" onKeyDown={keys(move, zoom)}>
      {W > 0 && <svg width={W} height={H}><g transform={`translate(${W / 2 - v.x * v.k} ${H / 2 - v.y * v.k}) scale(${v.k})`}>{c ? <g data-cab={c.key}><Front c={c.c} door={door} dims={dims} tags={tags} pick={pick} /></g> : <Elevation o={o} scene={scene} dims={dims} tags={tags} pick={pick} />}</g></svg>}
      <div className="view-b" role="toolbar" aria-label="Affichage" onPointerDown={(e) => e.stopPropagation()}>{bar}</div>
    </div>
  );
}
/** Tous les coffrets vus de face, à leur hauteur au-dessus du sol. */
export const Elevation = memo(function Elevation({ o, scene, dims, tags, pick }: { o: Plan; scene: Scene; dims: boolean; tags: boolean; pick?: string }) {
  const l = scene.cabs, x0 = (l[0]?.box.min[0] ?? 0) - 130, x1 = (l[l.length - 1]?.box.max[0] ?? 1000) + 130;
  return (
    <g>
      <rect x={x0} y={0} width={x1 - x0} height={16} fill="#b9c1cc" /><path d={`M${x0} 0H${x1}`} stroke="#59616c" strokeWidth={2} />
      {l.map((q) => { const c = q.c, y = -(c.base + c.h), name = c.kind === 'terrain' ? c.title : `${c.tag} ${c.title}`, fs = Math.max(20, Math.min(34, (c.w * 1.25) / (name.length * 0.52))); return (
        <g key={q.key} data-cab={q.key} transform={`translate(${q.m[3]} ${y})`}>
          {c.enc?.kind === 'floor' && <rect x={0} y={c.h} width={c.w} height={c.base} fill="#4d5359" />}
          <Front c={c} door={c.enc?.kind === 'desk' || c.enc?.kind === 'buttons'} dims={false} tags={tags} pick={pick} />
          <text x={c.w / 2} y={-fs * 0.7 + Math.min(0, ...c.items.map((i) => i.y))} textAnchor="middle" fontFamily={FONT} fontWeight={700} fontSize={fs} fill="#26324a">{name}</text>
          {dims && c.enc && <><g stroke="#3d4a63" strokeWidth={1.2} fill="none"><path d={`M${c.w + 26} 0H${c.w + 46}M${c.w + 10} ${c.h}H${c.w + 46}M${c.w + 36} 0V${c.h + c.base}`} />{[0, c.h, c.h + c.base].map((v) => <path key={v} d={`M${c.w + 30} ${v + 6}l12 -12`} strokeWidth={2} />)}</g>{[[c.h / 2, c.h], ...(c.base > 60 ? [[c.h + c.base / 2, c.base]] : [])].map(([v, s]) => <text key={v} transform={`translate(${c.w + 30} ${v}) rotate(-90)`} textAnchor="middle" fontFamily={FONT} fontWeight={600} fontSize={24} fill="#26324a">{fr(Math.round(s))}</text>)}</>}
        </g>); })}
      {o.cabs.length === 0 && <text x={500} y={-700} textAnchor="middle" fontFamily={FONT} fontSize={40} fill="#5b6675">Aucun appareil à placer</text>}
    </g>
  );
});

/* ————— Volet : appareil, fil, câble, coffret ou ensemble ————— */
const mm2 = (n: number) => `${fr(n)} mm²`, metres = (mm: number) => `${(mm / 1000).toFixed(2).replace('.', ',')} m`, dot = (s: { hex: string; kind: string }): CSSProperties => ({ background: s.kind === 'pe' ? 'linear-gradient(90deg,#1c9a45 50%,#f2d000 50%)' : s.hex }), ROLE = { ph: 'puissance', n: 'neutre', ac: 'commande', dc: 'commande', pe: 'terre' } as const, tip = (t: Strand['a']) => `${t.tag}${t.n ? `:${t.n}` : ''}`;
const nameOf = (o: Plan, key: string) => (key === '~réseau' ? 'Réseau' : key.startsWith('~') ? o.field?.items.find((i) => `~${i.id}` === key)?.tag || 'Machine' : o.cabs.find((c) => c.key === key)?.tag ?? key);
/** Conducteurs d'un coffret avec leur numéro d'ordre dans la scène. */
const strandsOf = (o: Plan) => { let n = 0; return new Map([...o.cabs, ...(o.field ? [o.field] : [])].map((c) => { const l = c.strands.map((s, i) => ({ s, n: n + i, c })); n += c.strands.length; return [c.key, l] as const; })); };
type Wired = { s: Strand; n: number; c: Cabinet };
const WireRow = ({ w, on, from, go }: { w: Wired; on?: boolean; /** appareil depuis lequel on lit le fil */ from?: Item; go: (id: string) => void }) => { const back = !!from && w.s.b.ids.some((i) => from.ids.includes(i)) && !w.s.a.ids.some((i) => from.ids.includes(i)), [a, b] = back ? [w.s.b, w.s.a] : [w.s.a, w.s.b]; return <button className={`vrow${on ? ' on' : ''}`} data-wire={w.n} onClick={() => go(`fil|${w.n}`)}><i className="dot" style={dot(w.s)} /><span><b>{from ? `${a.n || a.tag} vers ${tip(b)}` : `${tip(a)} vers ${tip(b)}`}</b><small>{mm2(w.s.mm2)} · {ROLE[w.s.kind]}{w.s.name ? ` · fil ${w.s.name}` : ''}{w.s.cable ? ` · câble ${w.s.cable.id}` : ` · ${metres(w.s.len)}`}</small></span></button>; };
const CableRow = ({ o, k, on, go }: { o: Plan; k: Cable; on?: boolean; go: (id: string) => void }) => <button className={`vrow${on ? ' on' : ''}`} data-cable={k.id} onClick={() => go(`câble|${k.id}`)}><i className="dot" style={{ background: k.cores.some((c) => c.kind === 'ph') ? '#30353a' : '#8b939d' }} /><span><b>{k.id} : {nameOf(o, k.feed ? k.to : k.from)} vers {nameOf(o, k.feed ? k.from : k.to)}</b><small>{k.text} mm² · Ø {fr(k.od)} mm · presse-étoupe {k.gland}{k.name ? ` · ${k.name}` : ''}</small></span></button>;
/** Liste repliée, ouverte au toucher. */
function Fold({ title, n, id, children }: { title: string; n: number; id: string; children: () => ReactNode }) {
  const [open, setOpen] = useState(false); if (!n) return null;
  return <div className="fold"><button className="fold-h" aria-expanded={open} data-fold={id} onClick={() => setOpen(!open)}><b>{title}</b><em>{n}</em><ChevronRight size={18} /></button>{open && <div>{children()}</div>}</div>;
}
/** Points de contrôle : ce qui demande une action d'abord, le reste replié. */
function Checks({ list, go }: { list: Check[]; go: (ids: string[]) => void }) {
  const bad = list.filter((c) => c.level !== 'ok'), good = list.filter((c) => c.level === 'ok'), row = (c: Check, i: number) => { const I = c.level === 'warn' ? TriangleAlert : c.level === 'info' ? Info : CircleCheck, inner = <><I size={19} /><span>{c.text}{c.norm && <small>{c.norm}</small>}</span></>; return <li key={i} className={`chk ${c.level}`}>{c.ids ? <button onClick={() => go(c.ids!)}>{inner}</button> : <div>{inner}</div>}</li>; };
  return (
    <>
      <h3>Contrôle des normes</h3>
      {bad.length > 0 ? <ul>{bad.map(row)}</ul> : <p className="ok-line"><CircleCheck size={20} />{list.length ? 'Rien à corriger' : 'Rien à contrôler ici'}</p>}
      {bad.some((c) => c.color) && <button className="secondary" data-testid="plan-colors" onClick={colorWires}><Palette size={18} />Colorer les fils selon la norme</button>}
      <Fold title="Points conformes" n={good.length} id="ok">{() => <ul>{good.map(row)}</ul>}</Fold>
    </>
  );
}
const PLACES: Record<'door' | 'field', { v: 'auto' | 'in' | 'door' | 'out'; l: string }[]> = { door: [{ v: 'auto', l: 'Façade' }, { v: 'in', l: 'Coffret' }, { v: 'out', l: 'Machine' }], field: [{ v: 'auto', l: 'Machine' }, { v: 'in', l: 'Coffret' }, { v: 'door', l: 'Façade' }] };
/** Appareils que l'on peut loger ailleurs ; les actionneurs, l'air et l'huile suivent des règles propres. */
const movable = (i: Item) => (!i.f || i.host || i.on === 'hold' || /^(motor|pump|cyl|rodless|grip|rotary|cup|comp|term|bar|wall|light|tube|sock|hpu|tank|curtain)$/.test(i.look) || /festo|rexroth/i.test(i.maker) ? null : i.f.product.mount === 'door' ? PLACES.door : i.f.product.mount === 'field' ? PLACES.field : null);
/** Montre sur le folio les symboles d'un appareil, d'abord son organe principal. */
const onSheet = (i: Item) => { const g = i.f!.g, m = g.all.find((d) => isPoles(d.def)) ?? g.m; focusOn(m.folio, g.all.filter((d) => d.folio === m.folio).map((d) => d.s.id)); };

function DeviceCard({ i, c, wires, go }: { i: Item; c: Cabinet; wires: Wired[]; go: (id: string) => void }) {
  const s: SymInst | undefined = i.f?.g.m.s, places = movable(i), size = `${fr(Math.round(i.w * 10) / 10)} × ${fr(Math.round(i.h * 10) / 10)} × ${fr(Math.round(i.d * 10) / 10)} mm`, mine = wires.filter((w) => i.ids.length ? [w.s.a, w.s.b].some((t) => t.ids.some((x) => i.ids.includes(x))) : i.look === 'term' && [w.s.a, w.s.b].some((t) => t.tag === i.tag && t.n === i.text));
  return (
    <>
      <p className="note where">{i.text && i.look !== 'term' ? <b>{i.text}</b> : null}{c.kind === 'terrain' ? c.title : `${c.tag} ${c.title}`}{c.enc && i.on !== 'free' ? `, ${i.on === 'door' ? (c.enc.kind === 'desk' ? 'dessus du pupitre' : 'façade') : i.on === 'rail' ? 'sur rail' : i.on === 'top' ? 'sur le dessus' : 'sur platine'}` : ''}</p>
      {!i.f && <div className="part"><b>{[i.maker, i.ref].filter(Boolean).join(' ') || i.name}</b>{(i.maker || i.ref) && <span>{i.name}</span>}<small>{size}</small></div>}
      {i.f && <button className="secondary" data-testid="plan-sheet-of" onClick={() => onSheet(i)}><LocateFixed size={18} />Voir sur le schéma</button>}
      {places && s && <><h3>Emplacement</h3><Segmented label="Emplacement" value={s.place && places.some((q) => q.v === s.place) ? s.place : 'auto'} onChange={(v) => patchSyms([s.id], { place: v === 'auto' ? undefined : v })} options={places} /></>}
      {s && <Material key={s.id} s={s} />}
      {mine.length > 0 && <><h3>Fils raccordés</h3><div className="vlist">{mine.map((w) => <WireRow key={w.n} w={w} from={i.ids.length ? i : undefined} go={go} />)}</div></>}
    </>
  );
}
function WireCard({ w, o, go }: { w: Wired; o: Plan; go: (id: string) => void }) {
  const { s } = w, of = (t: Strand['a']) => w.c.items.find((i) => (t.ids.length ? t.ids.some((x) => i.ids.includes(x)) : i.look === 'term' && i.tag === t.tag && i.text === t.n)), same = s.net ? [...strandsOf(o).values()].flat().filter((q) => q.s.net === s.net && q.n !== w.n) : [];
  return (
    <>
      <div className="part"><b><i className="dot" style={dot(s)} />{s.name ? `Fil ${s.name}` : s.kind === 'pe' ? 'Conducteur de protection' : 'Fil sans numéro'}</b><span>{mm2(s.mm2)}, {ROLE[s.kind]}{s.cable ? `, conducteur du câble ${s.cable.id}` : ''}</span>{!s.cable && <small>Longueur à couper : {metres(s.len)}</small>}</div>
      {[s.a, s.b].map((t, k) => { const i = of(t); return <button key={k} className="vrow" disabled={!i} onClick={() => i && go(i.id)}><span><b>{tip(t)}</b><small>{i ? i.name : k ? 'Arrivée' : 'Départ'}</small></span>{i && <ChevronRight size={18} />}</button>; })}
      {same.length > 0 && <><h3>Même potentiel</h3><div className="vlist">{same.map((q) => <WireRow key={q.n} w={q} go={go} />)}</div></>}
    </>
  );
}
function CabinetCard({ p, o, c, list, wires, go, look }: { p: Project; o: Plan; c: Cabinet; list: Check[]; wires: Wired[]; go: (id: string) => void; look: (ids: string[]) => void }) {
  const e = c.enc, set = p.plan?.size?.[c.key], cables = o.links.cables.filter((k) => k.from === c.key || k.to === c.key), own = wires.filter((w) => !w.s.cable), sizes = e && !c.sizes.some((x) => x.id === e.id) ? [e, ...c.sizes] : c.sizes, facts: [string, string][] = [...(e || c.kind === 'terrain' ? [] : [['Encombrement (h × l × p)', `${fr(c.h)} × ${fr(c.w)} × ${fr(c.d)} mm`] as [string, string]]), ...(e ? [['Bas du coffret', c.base > 60 ? `${metres(c.base)} du sol` : 'posé au sol'] as [string, string]] : []), ...(c.used ? [['Rails occupés', `${Math.round(c.used * 100)} %`] as [string, string]] : []), ...(c.loss > 1 ? [['Échauffement estimé', `${fr(Math.round(c.loss))} W, +${fr(Math.round(c.dT))} °C`] as [string, string]] : [])];
  return (
    <>
      {c.kind !== 'terrain' && <div className="part"><b>{e ? [e.brand ? { schneider: 'Schneider Electric', legrand: 'Legrand' }[e.brand as string] : '', e.ref].filter(Boolean).join(' ') || e.range : c.title}</b><span>{e?.name ?? (c.kind === 'hydrau' ? 'Groupe, bloc foré et distributeurs sur le réservoir' : c.title)}</span>{e && (e.near || e.guess || !e.ref) && <small>{e.ref && e.guess ? 'Référence formée d’après la gamme, à vérifier' : 'Dimensions courantes, à confirmer avec le fournisseur'}</small>}</div>}
      {facts.length > 0 && <dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {sizes.length > 1 && <label className="field"><span>Taille</span><span className="in"><select data-testid="plan-size" value={set ?? ''} onChange={(ev) => setSize(c.key, ev.target.value || undefined)}><option value="">{set || !e ? 'Automatique' : `Auto : ${fr(e.h)} × ${fr(e.w)} × ${fr(e.d)} mm`}</option>{sizes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></span></label>}
      {c.auto && <p className="note">Coffret ajouté pour séparer {c.kind === 'hydrau' ? 'l’huile' : 'l’air comprimé'} de l’électricité. Tracez un cadre sur le schéma pour choisir ce qu’il contient.</p>}
      {c.kind !== 'terrain' && <Checks list={list} go={look} />}
      <Fold title="Fils dans le coffret" n={own.length} id="wires">{() => <div className="vlist">{own.map((w) => <WireRow key={w.n} w={w} go={go} />)}</div>}</Fold>
      <Fold title="Câbles raccordés" n={cables.length} id="cables">{() => <div className="vlist">{cables.map((k) => <CableRow key={k.id} o={o} k={k} go={go} />)}</div>}</Fold>
      {c.kind === 'terrain' ? <Devices items={c.items} go={go} /> : <Fold title="Appareils" n={c.items.filter((i) => i.f && i.look !== 'term').length} id="items">{() => <Devices items={c.items} go={go} />}</Fold>}
    </>
  );
}
const Devices = ({ items, go }: { items: Item[]; go: (id: string) => void }) => <div className="vlist">{items.filter((i) => i.f && i.look !== 'term').sort((a, b) => a.tag.localeCompare(b.tag, 'fr', { numeric: true })).map((i) => <button key={i.id} className="vrow" data-device={i.tag} onClick={() => go(i.id)}><span><b>{i.tag || i.name}</b><small>{i.name}</small></span><ChevronRight size={18} /></button>)}</div>;
function WholeCard({ o, list, go, look }: { o: Plan; list: Check[]; go: (id: string) => void; look: (ids: string[]) => void }) {
  const n = (c: Cabinet) => list.filter((k) => k.box === c.key && k.level !== 'ok').length;
  return (
    <>
      <div className="vlist cabs">{[...o.cabs, ...(o.field ? [o.field] : [])].map((c) => <button key={c.key} className="vrow" data-place={c.key} onClick={() => setPlan({ at: c.key, pick: undefined })}><span><b>{c.kind === 'terrain' ? c.title : `${c.tag} ${c.title}`}</b><small>{c.enc ? `${fr(c.h)} × ${fr(c.w)} × ${fr(c.d)} mm, ` : ''}{c.items.filter((i) => i.f && i.look !== 'term').length} appareil{c.items.filter((i) => i.f && i.look !== 'term').length > 1 ? 's' : ''}</small></span>{n(c) > 0 && <em className="warn-c">{n(c)} à voir</em>}<ChevronRight size={18} /></button>)}</div>
      <BrandChoice />
      <Checks list={list} go={look} />
      <Fold title="Câbles" n={o.links.cables.length} id="cables">{() => <div className="vlist">{o.links.cables.map((k) => <CableRow key={k.id} o={o} k={k} go={go} />)}</div>}</Fold>
      <h3>Pour séparer un pupitre ou un coffret</h3>
      <p className="note">Sur le schéma, entourez les appareils avec l’outil Cadre, puis choisissez pupitre, boîte à boutons, coffret pneumatique ou centrale hydraulique.</p>
    </>
  );
}

/** Implantation : vue 3D ou plan coté, avec le contrôle des normes. */
export function PlanView({ p, onExport }: { p: Project; onExport: () => void }) {
  const at0 = useApp((s) => s.plan!.at), pick0 = useApp((s) => s.plan!.pick), wantFlat = useApp((s) => !!s.plan!.flat), [no3d, setNo3d] = useState(() => !has3d()), flat = wantFlat || no3d;
  const o = planOf(p), scene = useMemo(() => sceneOf(o), [o]), all = useMemo(() => checks(o), [o]), wires = useMemo(() => strandsOf(o), [o]), at = scene.cabs.some((c) => c.key === at0) ? at0 : '', cab = scene.cabs.find((c) => c.key === at)?.c;
  const host = useRef<HTMLElement>(null), { w: W, h: H } = useSize(host), wide = W >= 880 || (W >= 620 && H < 520), [side, setSide] = useState<boolean | null>(null), open = side ?? wide, [aim, setAim] = useState(0);
  const [show, set] = useState<Show>({ open: true, cover: false, wires: true, tags: true }), setShow = useCallback((s: Partial<Show>) => set((q) => ({ ...q, ...s })), []), [door, setDoor] = useState(false), [dims, setDims] = useState(true);
  // L'élément choisi peut avoir disparu après une annulation.
  const item = useMemo(() => { if (!pick0 || pick0.includes('|') && /^(fil|câble)\|/.test(pick0)) return undefined; for (const c of scene.cabs) for (const i of c.c.items) if (i.id === pick0) return { i, c: c.c }; for (const c of scene.cabs) for (const i of c.c.items) if (i.ids.includes(pick0)) return { i, c: c.c }; return undefined; }, [pick0, scene]);
  const wire = pick0?.startsWith('fil|') ? [...wires.values()].flat().find((w) => w.n === Number(pick0.slice(4))) : undefined, cable = pick0?.startsWith('câble|') ? o.links.cables.find((k) => `câble|${k.id}` === pick0) : undefined, num = item ? scene.ids.get(item.i.id) ?? 0 : wire ? WIRE0 + wire.n : cable ? scene.ids.get(pick0!) ?? 0 : 0;
  const fail = useCallback(() => { setNo3d(true); toast('La 3D n’est pas disponible sur cet appareil : voici le plan coté'); }, []), onPick = useCallback((id?: string) => { setPlan({ pick: id }); if (id) setSide(true); }, []), onCab = useCallback((key: string) => setPlan({ at: key, pick: undefined }), []);
  /** Choix dans une liste : la vue se rend à l'élément. Un fil ne se voit qu'en 3D. */
  const go = useCallback((id: string) => { const f = /^(fil|câble)\|/.test(id); setPlan({ pick: id, ...(f && !no3d ? { flat: false } : {}) }); if (f) setShow({ wires: true, ...(id.startsWith('fil') ? { open: true } : {}) }); setAim((n) => n + 1); }, [no3d, setShow]);
  const look = useCallback((ids: string[]) => { const i = [...o.cabs, ...(o.field ? [o.field] : [])].flatMap((c) => c.items).find((q) => q.ids.some((x) => ids.includes(x))); if (i) { setDoor(i.on === 'door'); go(i.id); } }, [o, go]);
  // Symbole venu du folio : la vue s'ouvre sur lui.
  const asked = useRef(false); useEffect(() => { if (!asked.current && item) { asked.current = true; setSide(true); const t = setTimeout(() => setAim((n) => n + 1), 60); return () => clearTimeout(t); } asked.current = true; }, []);
  const bad = all.filter((c) => c.level === 'warn').length, more = all.filter((c) => c.level === 'info').length, title = item ? (item.i.look === 'term' ? `Borne ${item.i.tag}:${item.i.text}` : item.i.tag || item.i.name) : wire ? 'Fil' : cable ? `Câble ${cable.id}` : cab ? (cab.kind === 'terrain' ? cab.title : `${cab.tag} ${cab.title}`) : 'Ensemble', picked = !!(item || wire || cable), front = !!cab?.items.some((i) => i.on === 'door');
  const body = useRef<HTMLDivElement>(null); useEffect(() => { if (body.current) body.current.scrollTop = 0; }, [pick0, at]);
  const chip = useRef<HTMLButtonElement>(null); useEffect(() => { chip.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [at]);
  return (
    <section ref={host} className={`prog plan-v${W < 700 ? ' slim' : ''}${wide ? ' wide' : ''}${open ? ' side' : ''}`} aria-label="Implantation" data-testid="plan">
      <header className="prog-h">
        <span className="tag"><Box size={18} /><b>Implantation</b></span>
        <Segmented label="Représentation" value={flat ? '2d' : '3d'} onChange={(v) => { if (v === '3d' && no3d) toast('La 3D n’est pas disponible sur cet appareil'); else setPlan({ flat: v === '2d' }); }} options={[{ v: '3d', l: '3D' }, { v: '2d', l: 'Plan coté' }]} />
        <span className="gap" />
        <button className={`act-b ${bad ? 'bad-c' : more ? 'warn-c' : 'good-c'}`} data-testid="plan-check" title="Contrôle des normes" aria-label="Contrôle des normes" onClick={() => { setPlan({ pick: undefined, at: '' }); setSide(true); }}>{bad ? <CircleAlert size={19} /> : more ? <Info size={19} /> : <CircleCheck size={19} />}<span>Normes</span>{bad + more > 0 && <i>{bad + more}</i>}</button>
        <button className="act-b" data-testid="plan-export" onClick={() => { settle(); onExport(); }}><Download size={19} /><span>Exporter</span></button>
        <button className="ico" aria-pressed={open} aria-label="Volet des propriétés" title="Volet des propriétés" data-testid="plan-side" onClick={() => setSide(!open)}><PanelRight size={20} /></button>
        <button className="ico" onClick={closePlan} aria-label="Fermer l’implantation" title="Fermer l’implantation" data-testid="plan-close"><X size={21} /></button>
      </header>
      <div className="prog-b plan-b">
        <nav className="places" aria-label="Coffrets">
          {[{ key: '', name: 'Ensemble', more: '' }, ...scene.cabs.map(({ key, c }) => ({ key, name: c.kind === 'terrain' ? c.title : c.tag, more: c.kind === 'terrain' ? '' : c.title }))].map((q) => <button key={q.key} ref={q.key === at ? chip : undefined} className={`chip${q.key === at ? ' on' : ''}`} aria-pressed={q.key === at} data-at={q.key} onClick={() => { if (q.key === at) planApi.current?.fit(); setPlan({ at: q.key, pick: undefined }); }}>{!q.key && <Grid2x2 size={17} />}{q.name}{q.more && <small>{q.more}</small>}</button>)}
        </nav>
        {flat ? <Flat o={o} scene={scene} at={at} door={(door && front) || cab?.enc?.kind === 'buttons'} dims={dims} tags={show.tags} pick={item?.i.id} aim={aim} onPick={onPick} onCab={onCab} bar={<>
          {front && cab?.enc?.kind !== 'buttons' && <><Toggle on={!door} icon={DoorOpen} name="Intérieur" id="inside" set={() => setDoor(false)} /><Toggle on={door} icon={DoorClosed} name={cab?.enc?.kind === 'desk' ? 'Dessus' : 'Façade'} id="door" set={() => setDoor(true)} /></>}
          <Toggle on={dims} icon={Ruler} name="Cotes" id="dims" set={setDims} /><Toggle on={show.tags} icon={Tag} name="Repères" id="tags" set={(v) => setShow({ tags: v })} />
        </>} /> : <Relief scene={scene} at={at} show={show} setShow={setShow} pick={num} aim={aim} onPick={onPick} onCab={onCab} fail={fail} />}
      </div>
      {open && (
        <aside className="tune" aria-label={title} data-testid="plan-sheet">
          <header><h2>{title}</h2>{(picked || !wide) && <button className="ico" aria-label={picked ? 'Fermer la fiche' : 'Fermer'} data-testid="plan-unpick" onClick={() => { if (picked) setPlan({ pick: undefined }); if (!wide) setSide(false); }}><X size={20} /></button>}</header>
          <div className="body" ref={body}>
            {item ? <DeviceCard key={item.i.id} i={item.i} c={item.c} wires={wires.get(item.c.key) ?? []} go={go} /> : wire ? <WireCard w={wire} o={o} go={go} /> : cable ? <CableRow o={o} k={cable} on go={go} /> : cab ? <CabinetCard key={cab.key} p={p} o={o} c={cab} list={all.filter((c) => c.box === cab.key)} wires={wires.get(cab.key) ?? []} go={go} look={look} /> : <WholeCard o={o} list={all} go={go} look={look} />}
            {picked && <button className="secondary" data-testid="plan-aim" onClick={() => setAim((n) => n + 1)}><Focus size={18} />Rapprocher la vue</button>}
          </div>
        </aside>
      )}
    </section>
  );
}
export type { Cam };
