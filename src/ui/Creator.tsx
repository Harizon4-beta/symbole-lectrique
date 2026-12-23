import { Circle, CircleDot, MousePointer2, Redo2, Slash, Square, Trash2, Type, Undo2, X, Spline, CopyPlus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react';
import type { Pt, Shape, SymbolDef } from '../model/types';
import { boxOf, distToSeg, inBox, pathPoints, primPoints, uid } from '../model/geom';
import { arcPath, buildDef, KINDS, moveShape, shapeBox, shapePrim, shapesFrom } from '../model/custom';
import { CATEGORIES, LIBRARY } from '../symbols/library';
import { SymbolShape, SymbolThumb } from '../render/SymbolG';
import { placeSymbol, saveCustom, toast, useApp } from '../store/app';
import { Field, Segmented, Switch } from './bits';
import { search, symbolEntry } from './search';

type T = 'select' | 'line' | 'rect' | 'circle' | 'arc' | 'text' | 'term';
const TOOLS: { id: T; name: string; icon: typeof Slash }[] = [
  { id: 'select', name: 'Sélection', icon: MousePointer2 }, { id: 'line', name: 'Ligne', icon: Slash }, { id: 'rect', name: 'Rectangle', icon: Square },
  { id: 'circle', name: 'Cercle', icon: Circle }, { id: 'arc', name: 'Arc', icon: Spline }, { id: 'text', name: 'Texte', icon: Type }, { id: 'term', name: 'Borne', icon: CircleDot },
];
const sn = (v: number, s: number) => Math.round(v / s) * s;
const index = LIBRARY.map(symbolEntry);

export function Creator({ edit, onClose }: { edit: SymbolDef | null; onClose: () => void }) {
  const [shapes, setShapes] = useState<Shape[]>(() => (edit ? shapesFrom(edit) : []));
  const [past, setPast] = useState<Shape[][]>([]);
  const [future, setFuture] = useState<Shape[][]>([]);
  const [tool, setTool] = useState<T>(edit ? 'select' : 'line');
  const [sel, setSel] = useState<string | null>(null);
  const [name, setName] = useState(edit?.name ?? '');
  const [prefix, setPrefix] = useState(edit?.prefix ?? 'A');
  const [cat, setCat] = useState(edit?.cat ?? 'act');
  const [kind, setKind] = useState(edit?.kind ?? 'none');
  const [dash, setDash] = useState(false);
  const [span, setSpan] = useState(160);
  const [draft, setDraft] = useState<Shape | null>(null);
  const [base, setBase] = useState(false);
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const svg = useRef<SVGSVGElement>(null);
  const g = useRef<{ at: Pt; h?: string; orig?: Shape; before?: Shape[]; moved?: boolean } | null>(null);

  const push = (n: Shape[], before = shapes) => { setPast((p) => [...p.slice(-60), before]); setFuture([]); setShapes(n); };
  const undo = () => { if (!past.length) return; setFuture([shapes, ...future]); setShapes(past[past.length - 1]); setPast(past.slice(0, -1)); setSel(null); };
  const redo = () => { if (!future.length) return; setPast([...past, shapes]); setShapes(future[0]); setFuture(future.slice(1)); setSel(null); };
  const cur = shapes.find((s) => s.id === sel);
  const patch = (o: Partial<Shape>) => push(shapes.map((s) => (s.id === sel ? ({ ...s, ...o } as Shape) : s)));
  const drop = () => { if (sel) { push(shapes.filter((s) => s.id !== sel)); setSel(null); } };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); drop(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      if (e.key === 'Escape') setSel(null);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  useEffect(() => {
    const el = svg.current!, f = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); };
    el.addEventListener('touchmove', f, { passive: false });
    return () => el.removeEventListener('touchmove', f);
  }, []);

  const pt = (e: RPE): Pt => {
    const r = svg.current!.getBoundingClientRect(), k = (span * 2) / Math.min(r.width, r.height);
    return { x: (e.clientX - r.left - r.width / 2) * k, y: (e.clientY - r.top - r.height / 2) * k };
  };
  const tol = span / 14;
  const dist = (s: Shape, p: Pt): number => {
    if (s.t === 'term') return Math.hypot(p.x - s.x, p.y - s.y);
    if (s.t === 'line') return distToSeg(p, { x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 });
    if (s.t === 'text' || s.t === 'prim') { const b = shapeBox(s); return inBox(p, b, 2) ? 3 + Math.min(4, (b.w * b.h) / 4000) : 1e9; }
    if (s.t === 'circle') return s.solid && Math.hypot(p.x - s.x, p.y - s.y) < s.r ? 0 : Math.abs(Math.hypot(p.x - s.x, p.y - s.y) - s.r);
    const pts = s.t === 'rect' ? [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h], [s.x, s.y]].map(([x, y]) => ({ x, y })) : pathPoints(arcPath(s.x1, s.y1, s.mx, s.my, s.x2, s.y2));
    if (s.t === 'rect' && s.solid && inBox(p, s)) return 0;
    return Math.min(...pts.slice(1).map((b, i) => distToSeg(p, pts[i], b)));
  };
  const handles = (s: Shape): { h: string; x: number; y: number }[] => {
    if (s.t === 'line') return [{ h: 'a', x: s.x1, y: s.y1 }, { h: 'b', x: s.x2, y: s.y2 }];
    if (s.t === 'arc') return [{ h: 'a', x: s.x1, y: s.y1 }, { h: 'b', x: s.x2, y: s.y2 }, { h: 'm', x: s.mx, y: s.my }];
    if (s.t === 'rect') return [{ h: 'tl', x: s.x, y: s.y }, { h: 'br', x: s.x + s.w, y: s.y + s.h }];
    if (s.t === 'circle') return [{ h: 'r', x: s.x + s.r, y: s.y }];
    return [];
  };
  const drag = (s: Shape, h: string, x: number, y: number): Shape => {
    if (s.t === 'line' || s.t === 'arc') return h === 'a' ? { ...s, x1: x, y1: y } : h === 'b' ? { ...s, x2: x, y2: y } : ({ ...s, mx: x, my: y } as Shape);
    if (s.t === 'rect') {
      if (h === 'tl') { const x2 = s.x + s.w, y2 = s.y + s.h; return { ...s, x: Math.min(x, x2 - 5), y: Math.min(y, y2 - 5), w: Math.max(5, x2 - x), h: Math.max(5, y2 - y) }; }
      return { ...s, w: Math.max(5, x - s.x), h: Math.max(5, y - s.y) };
    }
    if (s.t === 'circle') return { ...s, r: Math.max(2.5, sn(Math.hypot(x - s.x, y - s.y), 2.5)) };
    return s;
  };

  const down = (e: RPE) => {
    if (e.button) return;
    svg.current!.setPointerCapture(e.pointerId);
    const p = pt(e), a = { x: sn(p.x, 5), y: sn(p.y, 5) };
    if (tool === 'select') {
      if (cur) {
        const h = handles(cur).find((x) => Math.hypot(x.x - p.x, x.y - p.y) < tol);
        if (h) { g.current = { at: p, h: h.h, orig: cur, before: shapes }; return; }
      }
      const hit = shapes.map((s) => ({ s, d: dist(s, p) })).filter((x) => x.d < tol).sort((x, y) => x.d - y.d)[0]?.s;
      setSel(hit?.id ?? null);
      if (hit) g.current = { at: p, orig: hit, before: shapes };
      return;
    }
    if (tool === 'term') {
      const t = { x: sn(p.x, 10), y: sn(p.y, 10) };
      if (shapes.some((s) => s.t === 'term' && s.x === t.x && s.y === t.y)) return;
      const n = shapes.filter((s) => s.t === 'term').length + 1, id = uid();
      push([...shapes, { id, t: 'term', ...t, n: String(n), dir: 'N' }]); setSel(id);
      return;
    }
    if (tool === 'text') { const id = uid(); push([...shapes, { id, t: 'text', ...a, s: 'M', size: 14 }]); setSel(id); setTool('select'); return; }
    g.current = { at: a };
  };
  const move = (e: RPE) => {
    const c = g.current;
    if (!c) return;
    const p = pt(e);
    if (c.orig) {
      const step = c.orig.t === 'term' ? 10 : 5;
      const n = c.h ? drag(c.orig, c.h, sn(p.x, 5), sn(p.y, 5)) : moveShape(c.orig, sn(p.x - c.at.x, step), sn(p.y - c.at.y, step));
      if (!c.moved && Math.hypot(p.x - c.at.x, p.y - c.at.y) < 3) return;
      c.moved = true;
      setShapes(c.before!.map((s) => (s.id === c.orig!.id ? n : s)));
      return;
    }
    const x = sn(p.x, 5), y = sn(p.y, 5), { x: ax, y: ay } = c.at, id = 'draft', d = dash || undefined;
    if (tool === 'line') setDraft({ id, t: 'line', x1: ax, y1: ay, x2: x, y2: y, dash: d });
    if (tool === 'rect') setDraft({ id, t: 'rect', x: Math.min(ax, x), y: Math.min(ay, y), w: Math.abs(x - ax), h: Math.abs(y - ay), dash: d });
    if (tool === 'circle') setDraft({ id, t: 'circle', x: ax, y: ay, r: sn(Math.hypot(p.x - ax, p.y - ay), 2.5), dash: d });
    if (tool === 'arc') { const mx = (ax + x) / 2, my = (ay + y) / 2; setDraft({ id, t: 'arc', x1: ax, y1: ay, x2: x, y2: y, mx: mx + (y - ay) / 2, my: my - (x - ax) / 2, dash: d }); }
  };
  const up = () => {
    const c = g.current;
    g.current = null;
    if (c?.orig) { if (c.moved) { setPast((p) => [...p.slice(-60), c.before!]); setFuture([]); } return; }
    const d = draft;
    setDraft(null);
    if (!d) return;
    const b = shapeBox(d);
    if (b.w < 4 && b.h < 4) return;
    const id = uid();
    push([...shapes, { ...d, id }]);
    setSel(id);
  };

  const terms = shapes.filter((s) => s.t === 'term').length;
  const k = KINDS.find((x) => x.id === kind)!;
  const def = useMemo(() => buildDef({ id: edit?.id ?? 'preview', name, prefix, cat, kind, shapes }), [edit, name, prefix, cat, kind, shapes]);
  const save = async (place: boolean) => {
    if (!name.trim()) { setErr('Donnez un nom au symbole.'); return; }
    if (shapes.length <= terms) { setErr('Dessinez au moins une forme.'); return; }
    if (terms < k.terms) { setErr(`« ${k.name} » demande au moins ${k.terms} bornes. Ajoutez-les avec l'outil Borne.`); return; }
    const d = buildDef({ id: edit?.id ?? `u-${uid()}`, name: name.trim(), prefix: prefix.trim().toUpperCase() || 'A', cat, kind, shapes });
    try { await saveCustom(d); } catch { setErr("L'enregistrement a échoué. Réessayez."); return; }
    onClose();
    useApp.setState({ panel: 'mine' });
    if (place && useApp.getState().project) placeSymbol(d, null);
    toast(edit ? 'Symbole mis à jour' : 'Symbole ajouté à « Mes symboles »');
  };
  const found = useMemo(() => search(q, index) ?? LIBRARY, [q]);
  const vis = [...shapes, ...(draft ? [draft] : [])];

  return (
    <div className="creator" role="dialog" aria-modal="true" aria-label="Créateur de symboles">
      <header className="top">
        <button className="ico" onClick={onClose} aria-label="Fermer"><X size={22} /></button>
        <h2>{edit ? 'Modifier le symbole' : 'Nouveau symbole'}</h2>
        <button className="ico" onClick={undo} disabled={!past.length} aria-label="Annuler"><Undo2 size={20} /></button>
        <button className="ico" onClick={redo} disabled={!future.length} aria-label="Rétablir"><Redo2 size={20} /></button>
        <i className="grow" />
        {!edit && <button className="ghost" onClick={() => void save(true)}>Enregistrer et poser</button>}
        <button className="white" data-testid="save-symbol" onClick={() => void save(false)}>Enregistrer</button>
      </header>
      <div className="c-main">
        <nav className="c-tools" aria-label="Outils de dessin">
          {TOOLS.map((t) => <button key={t.id} data-ctool={t.id} className={tool === t.id ? 'on' : undefined} onClick={() => { setTool(t.id); setBase(false); if (t.id !== 'select') setSel(null); }}><t.icon size={22} />{t.name}</button>)}
        </nav>
        <div className="c-stage">
          <svg ref={svg} viewBox={`${-span} ${-span} ${span * 2} ${span * 2}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { g.current = null; setDraft(null); }} data-testid="creator-canvas">
            <defs>
              <pattern id="cg" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="#e6e9f1" strokeWidth=".5" /></pattern>
              <pattern id="cg2" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#cdd3e2" strokeWidth=".6" /></pattern>
            </defs>
            <rect x={-1000} y={-1000} width={2000} height={2000} fill="#fff" /><rect x={-1000} y={-1000} width={2000} height={2000} fill="url(#cg)" /><rect x={-1000} y={-1000} width={2000} height={2000} fill="url(#cg2)" />
            <path d="M-4 0H4M0 -4V4" stroke="#9aa3b8" strokeWidth=".8" />
            {vis.map((s) => {
              const p = shapePrim(s);
              if (!p) return null;
              const one = { ...def, prims: [p], terms: [] };
              return <g key={s.id} opacity={s.id === 'draft' ? 0.6 : 1}>{s.id === sel && s.t !== 'text' && <rect {...pad(boxOf(primPoints(p)))} fill="var(--accent)" fillOpacity=".08" stroke="var(--accent)" strokeWidth=".6" rx="2" />}<SymbolShape def={one} at={{ x: 0, y: 0, rot: 0 }} /></g>;
            })}
            {shapes.map((s) => s.t === 'term' && (
              <g key={s.id}><circle cx={s.x} cy={s.y} r={s.id === sel ? 5 : 3.6} fill={s.id === sel ? 'var(--accent)' : '#fff'} stroke="var(--accent)" strokeWidth="1.6" /><text x={s.x + 6} y={s.y - 5} fontSize="9" fontWeight="700" fill="var(--accent)">{s.n}</text></g>
            ))}
            {cur && tool === 'select' && handles(cur).map((h) => <circle key={h.h} cx={h.x} cy={h.y} r={span / 36} fill="#fff" stroke="var(--accent)" strokeWidth="1.4" />)}
            {cur?.t === 'text' && <rect {...pad(shapeBox(cur))} fill="none" stroke="var(--accent)" strokeWidth=".8" rx="2" />}
          </svg>
          {!shapes.length && !draft && !base && (
            <div className="c-empty"><p>Tracez les formes, puis ajoutez les bornes.</p><button className="secondary" onClick={() => setBase(true)}>Partir d'un symbole existant</button></div>
          )}
          <div className="c-zoom"><Segmented label="Zone de dessin" value={span} onChange={setSpan} options={[{ v: 80, l: 'Petit' }, { v: 160, l: 'Moyen' }, { v: 280, l: 'Grand' }]} /></div>
          {base && (
            <div className="c-base">
              <div className="search"><input id="base-q" type="search" autoCorrect="off" placeholder="Rechercher un symbole de départ" value={q} onChange={(e) => setQ(e.target.value)} /></div>
              <div className="tiles">{found.map((d) => (
                <button key={d.id} className="tile" onClick={() => { push(shapesFrom(d)); setBase(false); setTool('select'); if (!name) { setName(`${d.name} modifié`); setPrefix(d.prefix); setCat(d.cat); } }}><SymbolThumb def={d} size={64} /><span>{d.name}</span></button>
              ))}</div>
            </div>
          )}
        </div>
        <aside className="c-side">
          {cur ? (
            <section>
              <h3>{{ line: 'Ligne', rect: 'Rectangle', circle: 'Cercle', arc: 'Arc', text: 'Texte', prim: 'Élément', term: 'Borne' }[cur.t]}</h3>
              {cur.t === 'term' && <Field id="t-n" label="Repère de la borne" value={cur.n} onSave={(v) => patch({ n: v })} />}
              {cur.t === 'text' && <><Field id="t-s" label="Texte" value={cur.s} onSave={(v) => patch({ s: v || '?' })} /><Segmented label="Taille" value={cur.size} onChange={(v) => patch({ size: v })} options={[{ v: 9, l: 'Petit' }, { v: 14, l: 'Moyen' }, { v: 20, l: 'Grand' }]} /></>}
              {(cur.t === 'line' || cur.t === 'rect' || cur.t === 'circle' || cur.t === 'arc') && <Switch on={!!cur.dash} label="Trait pointillé" onChange={(v) => patch({ dash: v || undefined })} />}
              {(cur.t === 'rect' || cur.t === 'circle') && <Switch on={!!cur.solid} label="Forme pleine" onChange={(v) => patch({ solid: v || undefined })} />}
              <div className="two">
                {cur.t !== 'term' && <button className="secondary" onClick={() => { const n = { ...moveShape(cur, 10, 10), id: uid() }; push([...shapes, n]); setSel(n.id); }}><CopyPlus size={18} /> Dupliquer</button>}
                <button className="secondary danger" onClick={drop}><Trash2 size={18} /> Supprimer</button>
              </div>
            </section>
          ) : tool !== 'select' && tool !== 'term' && tool !== 'text' && <section><Switch on={dash} label="Trait pointillé" onChange={setDash} /></section>}
          <section>
            <h3>Symbole</h3>
            <div className="c-prev"><SymbolThumb def={def} size={96} max={1.6} /><span>{terms} borne{terms > 1 ? 's' : ''}</span></div>
            <Field id="c-name" label="Nom" value={name} onSave={(v) => { setName(v); setErr(''); }} placeholder="Ex. Vérin rotatif" />
            <Field id="c-prefix" label="Lettre de repère" value={prefix} onSave={setPrefix} placeholder="M, KM, S…" />
            <label className="field"><span>Catégorie</span><select id="c-cat" value={cat} onChange={(e) => setCat(e.target.value)}>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label className="field"><span>Rôle dans la simulation</span><select id="c-kind" value={kind} onChange={(e) => { setKind(e.target.value); setErr(''); }}>{KINDS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            {k.hint && <p className="note">{k.hint} {terms < k.terms && `Il faut ${k.terms} bornes.`}</p>}
            {err && <p className="err" role="alert">{err}</p>}
          </section>
        </aside>
      </div>
    </div>
  );
}
const pad = (b: { x: number; y: number; w: number; h: number }) => ({ x: b.x - 4, y: b.y - 4, width: b.w + 8, height: b.h + 8 });
