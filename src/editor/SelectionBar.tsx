import { ArrowRightToLine, Bold, Box, CopyPlus, FlipHorizontal2, Group, Link2, Minus, Package, Pencil, Plus, RotateCw, SlidersHorizontal, SquareTerminal, Trash2 } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ALL_WIRE_COLORS, MORE_WIRE_COLORS, WIRE_COLORS } from '../model/colors';
import type { Frame, SymInst, WireColor } from '../model/types';
import { BOXES, boxKey, boxTag, boxTags, KINDS } from '../plan/boxes';
import { farEnds, isJump, linkTargets, locate } from '../model/devices';
import { pipesOf } from '../model/netlist';
import { blockIds, wholeBlock } from '../model/insert';
import { getDef } from '../symbols/registry';
import { boxAround, duplicateSel, flipSel, focusOn, patchFrame, patchText, patchWires, removeSel, renameSym, reportTo, rotateSel, select, setBox, toast, useApp } from '../store/app';
import { isProgrammable } from '../plc/io';
import { openPlan } from '../store/plan';
import { programOf } from '../store/prog';
import { swatch } from './Canvas';

/** Renvoi sélectionné : aller à son autre bout, ou le poser sur un folio. */
function Jump({ s }: { s: SymInst }) {
  const p = useApp((x) => x.project)!, folio = useApp((x) => x.folio), is = getDef(p, s.def).sim?.jump, [open, setOpen] = useState(false);
  const ends = useMemo(() => farEnds(p, s.id), [p, s.id]), only = is && ends.length === 1 ? ends[0] : undefined;
  const name = only ? locate(p, only) : ends.length ? (is ? `${ends.length} ${is === 'out' ? 'arrivées' : 'départs'}` : 'Suite') : is === 'out' ? "Créer l'arrivée" : is ? 'Créer le départ' : 'Reporter';
  return (
    <span className="pop-host">
      <button className="tag" data-testid="jump" title={only ? `Aller au folio ${only.folio + 1}` : 'Renvoi vers un autre folio'} aria-expanded={only ? undefined : open} onClick={() => (only ? focusOn(only.folio, [only.s.id]) : setOpen(!open))}><ArrowRightToLine size={18} /><b>{name}</b></button>
      {open && (
        <div className="pop" role="menu">
          {ends.length > 0 && <><p>Aller à :</p><div className="chips">{ends.map((d) => <button key={d.s.id} className="chip" onClick={() => focusOn(d.folio, [d.s.id])}>{locate(p, d)}</button>)}</div></>}
          {is !== 'in' || !ends.length ? <>
            <p>{is === 'out' ? "Poser l'arrivée sur :" : is ? 'Poser le départ sur :' : 'Reporter ce potentiel sur :'}</p>
            <div className="chips">{p.folios.map((f, i) => i !== folio && <button key={f.id} className="chip" onClick={() => reportTo(s.id, i)}>Folio {i + 1}</button>)}<button className="chip" data-testid="jump-new" onClick={() => reportTo(s.id, -1)}>Nouveau folio</button></div>
          </> : null}
        </div>
      )}
    </span>
  );
}

/** Genre d'un cadre : simple repérage, coffret, pupitre… `ids` : symboles à entourer d'un nouveau coffret. */
function BoxMenu({ r, ids }: { r?: Frame; ids?: string[] }) {
  const p = useApp((x) => x.project)!, [open, setOpen] = useState(false);
  const twins = r?.box ? boxTags(p).filter((b) => b.kind === r.box && b.tag !== boxTag(r.label)) : [];
  return (
    <span className="pop-host">
      <button className="tag" data-testid="box" title={r ? 'Genre de coffret' : 'Mettre dans un coffret'} aria-expanded={open} onClick={() => setOpen(!open)}><Package size={18} /><b>{r?.box ? BOXES[r.box].name : 'Coffret'}</b></button>
      {open && (
        <div className="pop" role="menu">
          <p>{r ? 'Ce cadre représente :' : 'Entourer la sélection :'}</p>
          <div className="chips">
            {r && <button className={r.box ? 'chip' : 'chip on'} onClick={() => { setBox(r); setOpen(false); }}>Simple cadre</button>}
            {KINDS.map((k) => <button key={k} data-box={k} className={r?.box === k ? 'chip on' : 'chip'} onClick={() => { if (r) setBox(r, k); else boxAround(ids!, k); setOpen(false); }}>{BOXES[k].name}</button>)}
          </div>
          {twins.length > 0 && <><p>Même coffret que :</p><div className="chips">{twins.map((b) => <button key={b.tag} className="chip" onClick={() => { patchFrame(r!.id, { label: b.label }); setOpen(false); }}>{b.tag}</button>)}</div></>}
        </div>
      )}
    </span>
  );
}

/** Barre contextuelle, à place fixe pour ne jamais masquer les éléments voisins de la sélection. */
export function SelectionBar({ multi, onDone }: { multi: boolean; onDone: () => void }) {
  const p = useApp((s) => s.project)!, folio = p.folios[useApp((s) => s.folio)], sel = useApp((s) => s.sel);
  const [more, setMore] = useState(false);
  const [links, setLinks] = useState(false);
  const bar = useRef<HTMLDivElement>(null), inspector = useApp((s) => s.inspector), [place, setPlace] = useState<CSSProperties>();
  // Volet des propriétés ouvert : la barre se centre dans la largeur qui reste, ou s'efface si elle n'y tient pas.
  useLayoutEffect(() => {
    const me = bar.current!, stage = me.closest('.stage')!, side = inspector ? stage.querySelector('.inspector') : null;
    if (!side) { setPlace(undefined); return; }
    const fit = () => { const free = side.getBoundingClientRect().left - stage.getBoundingClientRect().left; setPlace(me.offsetWidth + 12 > free ? { visibility: 'hidden' } : { left: free / 2 }); };
    fit();
    const o = new ResizeObserver(fit);
    o.observe(stage); o.observe(me);
    return () => o.disconnect();
  }, [inspector]);
  const syms = folio.syms.filter((s) => sel.includes(s.id)), wires = folio.wires.filter((w) => sel.includes(w.id));
  const text = sel.length === 1 ? folio.texts.find((t) => t.id === sel[0]) : undefined;
  const frame = sel.length === 1 ? folio.frames.find((t) => t.id === sel[0]) : undefined;
  const one = sel.length === 1 && syms.length === 1 ? syms[0] : undefined;
  const def = one && getDef(p, one.def);
  const targets = def ? linkTargets(p, def) : [];
  const onlyWires = wires.length > 0 && !syms.length;
  // Élément d'un ensemble ou d'un bloc commande : on peut reprendre le bloc entier.
  const grp = [...syms, ...wires].find((x) => x.grp)?.grp, block = grp ? blockIds(folio, grp) : [], whole = wholeBlock(folio, sel);
  const color = wires.length && wires.every((w) => w.color === wires[0].color) ? wires[0].color : null;

  const pipes = useMemo(() => pipesOf((id) => getDef(p, id), folio), [p, folio]), pipe = onlyWires && wires.every((w) => pipes.has(w.id)), dashed = wires.every((w) => w.dash);

  const paint = (c: WireColor) => { patchWires(wires.map((w) => w.id), { color: c }); setMore(false); };
  const paintNet = () => {
    if (!color) return;
    const n = patchWires(wires.map((w) => w.id), { color }, true);
    toast(`${n} fil${n > 1 ? 's' : ''} du même potentiel en ${ALL_WIRE_COLORS.find((c) => c.id === color)!.name.toLowerCase()}`, true);
  };
  return (
    <div className="selbar" ref={bar} style={place} onPointerDown={(e) => e.stopPropagation()} role="toolbar" aria-label="Actions sur la sélection">
      {(sel.length > 1 || multi) && <span className="count">{whole ?? `${sel.length} sélectionné${sel.length > 1 ? 's' : ''}`}</span>}
      {one && (
        <button className="tag" onClick={() => useApp.setState({ rename: one.id })} title="Renommer" data-testid="rename">
          <Pencil size={16} /><b>{one.tag || 'Nommer'}</b>
        </button>
      )}
      {one && def && isProgrammable(def) && <button className="tag" title="Programmer cet appareil" data-testid="program" onClick={() => programOf(one.id)}><SquareTerminal size={18} /><b>Programmer</b></button>}
      {one && def && isJump(def) && one.tag && <Jump key={one.id} s={one} />}
      {one && targets.length > 0 && !(def?.sim?.jump && targets.every((t) => t === one.tag)) && (
        <span className="pop-host">
          <button className="ico" onClick={() => setLinks(!links)} title="Rattacher à un appareil" aria-expanded={links}><Link2 size={20} /></button>
          {links && (
            <div className="pop" role="menu">
              <p>{def?.sim?.jump ? 'Suite du départ :' : 'Contact de :'}</p>
              <div className="chips">{targets.map((t) => <button key={t} className={t === one.tag ? 'chip on' : 'chip'} onClick={() => { renameSym(one.id, t); setLinks(false); }}>{t}</button>)}</div>
            </div>
          )}
        </span>
      )}
      {text && (
        <>
          <button className="tag" onClick={() => useApp.setState({ rename: text.id })}><Pencil size={16} /><b>Modifier</b></button>
          <button className="ico" title="Réduire" onClick={() => patchText(text.id, { size: Math.max(8, text.size - 2) })}><Minus size={20} /></button>
          <button className="ico" title="Agrandir" onClick={() => patchText(text.id, { size: Math.min(60, text.size + 2) })}><Plus size={20} /></button>
          <button className={text.bold ? 'ico on' : 'ico'} title="Gras" onClick={() => patchText(text.id, { bold: !text.bold })}><Bold size={20} /></button>
        </>
      )}
      {frame && <button className="tag" onClick={() => useApp.setState({ rename: frame.id })}><Pencil size={16} /><b>{frame.label || 'Nommer'}</b></button>}
      {frame && <BoxMenu key={frame.id} r={frame} />}
      {frame?.box && <button className="tag" data-testid="box-3d" title="Voir ce coffret en 3D" onClick={() => openPlan(boxKey(frame))}><Box size={18} /><b>3D</b></button>}
      {syms.length > 1 && !folio.frames.some((r) => sel.includes(r.id)) && <BoxMenu ids={sel} />}
      {onlyWires && (
        <span className="pop-host">
          <span className="swatches">
            {(color && MORE_WIRE_COLORS.some((c) => c.id === color) ? [...WIRE_COLORS, MORE_WIRE_COLORS.find((c) => c.id === color)!] : WIRE_COLORS).map((c) => (
              <button key={c.id} className={color === c.id ? 'sw on' : 'sw'} style={swatch(c.id)} title={c.name} aria-label={c.name} aria-pressed={color === c.id} onClick={() => paint(c.id)} />
            ))}
            <button className="ico" title="Autres couleurs" aria-expanded={more} onClick={() => setMore(!more)}><Plus size={18} /></button>
          </span>
          {more && (
            <div className="pop">
              <p>Autres couleurs</p>
              <div className="chips">{MORE_WIRE_COLORS.map((c) => <button key={c.id} className="chip" onClick={() => paint(c.id)}><i className="dot" style={swatch(c.id)} />{c.name}</button>)}</div>
              {color && <button className="wide" onClick={() => { paintNet(); setMore(false); }}><Link2 size={16} /> Étendre à tout le potentiel</button>}
            </div>
          )}
        </span>
      )}
      {pipe && (
        <button className={dashed ? 'ico on' : 'ico'} title="Pilotage ou drain (trait interrompu)" aria-pressed={dashed} data-testid="dash" onClick={() => patchWires(wires.map((w) => w.id), { dash: !dashed || undefined })}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M1 10h5M8 10h4M14 10h5" /></svg>
        </button>
      )}
      {block.length > 1 && block.some((id) => !sel.includes(id)) && <button className="tag" title="Sélectionner tout le bloc" data-testid="whole" onClick={() => select(block)}><Group size={18} /><b>Bloc</b></button>}
      <i className="sep" />
      {syms.length > 0 && !(grp && syms.length > 1) && (
        <>
          <button className="ico" title="Pivoter de 90°" data-testid="rotate" onClick={rotateSel}><RotateCw size={20} /></button>
          <button className="ico" title="Retourner" onClick={flipSel}><FlipHorizontal2 size={20} /></button>
        </>
      )}
      <button className="ico" title="Dupliquer" onClick={duplicateSel}><CopyPlus size={20} /></button>
      {(one || (onlyWires && wires.length === 1)) && <button className="ico" title="Propriétés" data-testid="props" onClick={() => useApp.setState((s) => ({ inspector: !s.inspector }))}><SlidersHorizontal size={20} /></button>}
      <button className="ico danger" title="Supprimer" data-testid="delete" onClick={removeSel}><Trash2 size={20} /></button>
      {multi && <button className="mini strong" onClick={onDone}>OK</button>}
    </div>
  );
}
