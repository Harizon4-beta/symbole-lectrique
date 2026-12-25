import { ArrowDown, ArrowUp, ChevronLeft, Copy, Download, Frame, Package, Pencil, Plus, Search, Trash2, Type, X } from 'lucide-react';
import { memo, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPE, type ReactNode, type RefObject } from 'react';
import type { SymbolDef, SymInst, WireColor } from '../model/types';
import { MORE_WIRE_COLORS, WIRE_COLORS, type WireColorDef } from '../model/colors';
import { snap, symBox } from '../model/geom';
import { crossRefs, jumpList, locate } from '../model/devices';
import { BOXES, KINDS } from '../plan/boxes';
import { BRANDS, type Brand } from '../plan/catalog';
import { houseOf, type House } from '../plan/choose';
import { planOf } from '../plan/layout';
import { fittings, partList } from '../plan/parts';
import { folioDots } from '../model/netlist';
import { sheetOf } from '../model/sheet';
import { BLOCK_CATS, blockOf, BLOCKS, drawn, type Block } from '../symbols/blocks';
import { CATEGORIES, LIBRARY, LIB_BY_ID, sectionsOf } from '../symbols/library';
import { getDef } from '../symbols/registry';
import { SymbolThumb } from '../render/SymbolG';
import { BlockThumb, FolioContent, SheetFrame } from '../render/FolioSvg';
import { dropGhost, swatch, type CanvasApi } from '../editor/Canvas';
import { addFolio, duplicateFolio, focusOn, moveFolio, patchFolio, patchProject, placeBlock, placeSymbol, removeCustom, removeFolio, setFolio, toast, useApp } from '../store/app';
import { openPlan } from '../store/plan';
import { Field, Segmented, Switch } from './bits';
import { BrandCards, BrandPage, FoundRefs, hasRef, ItemPage, type Item } from './brands';
import { entry, search, symbolEntry } from './search';
import { bomCsv, saveFile, slug } from '../export/files';

const index = LIBRARY.map(symbolEntry);

/** `page` : contenu affiché. Un nouveau contenu commence en haut ; le premier (null) se retrouve où on l'avait laissé. */
export function PanelShell({ title, children, back, action, page = null }: { title: string; children: ReactNode; back?: () => void; action?: ReactNode; page?: string | null }) {
  const body = useRef<HTMLDivElement>(null), left = useRef(0), shown = useRef(page);
  useLayoutEffect(() => {
    if (shown.current === page) return;
    if (shown.current === null) left.current = body.current!.scrollTop;
    shown.current = page;
    body.current!.scrollTop = page === null ? left.current : 0;
  }, [page]);
  return (
    <>
      <header className="p-head">
        {back && <button className="ico" onClick={back} aria-label="Retour"><ChevronLeft size={22} /></button>}
        <h2>{title}</h2>{action}
        <button className="ico" onClick={() => useApp.setState({ panel: null })} aria-label="Fermer le panneau"><X size={20} /></button>
      </header>
      <div className="p-body" ref={body}>{children}</div>
    </>
  );
}

const RECENT = 'schemelec-recents';
const readRecent = (): string[] => { try { return JSON.parse(localStorage.getItem(RECENT) ?? '[]') as string[]; } catch { return []; } };
const pushRecent = (id: string) => { try { localStorage.setItem(RECENT, JSON.stringify([id, ...readRecent().filter((x) => x !== id)].slice(0, 6))); } catch { /* facultatif */ } };

type TileProps = { api: RefObject<CanvasApi | null>; extra?: ReactNode; /** calibre et référence d'un article du catalogue */ more?: Pick<SymInst, 'value' | 'ref'>; /** précision sous le nom */ note?: string; /** hauteur du dessin d'un bloc présenté en grand */ big?: number; /** dessin en largeur */ wide?: boolean } & ({ def: SymbolDef; block?: undefined } | { block: Block; def?: undefined });
/** Vignette d'un symbole ou d'un bloc : toucher pour ajouter, glisser vers le folio pour placer. */
export const Tile = memo(function Tile({ def, block, api, extra, more, note, big, wide }: TileProps) {
  const { name } = def ?? block, id = def ? def.id : `blk:${block.id}`;
  const pic = (n: number) => (def ? <SymbolThumb def={def} size={n} /> : <BlockThumb id={block.id} w={n} />);
  const st = useRef<{ x: number; y: number; drag: boolean } | null>(null);
  const moved = useRef(false);
  const [float, setFloat] = useState<{ x: number; y: number } | null>(null);
  const down = (e: RPE<HTMLButtonElement>) => { if (e.button) return; st.current = { x: e.clientX, y: e.clientY, drag: false }; moved.current = false; };
  const move = (e: RPE<HTMLButtonElement>) => {
    const s = st.current;
    if (!s) return;
    if (!s.drag) {
      const dx = Math.abs(e.clientX - s.x), dy = Math.abs(e.clientY - s.y);
      if (dx < 8 && (e.pointerType === 'touch' || dy < 8)) return;
      s.drag = true; moved.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    // Au doigt, le symbole apparaît au-dessus du point de contact pour rester visible.
    const y = e.clientY - (e.pointerType === 'touch' ? 56 : 0), w = api.current?.toWorld(e.clientX, y);
    if (w) {
      const b = def ? symBox(def, { x: 0, y: 0, rot: 0 }) : drawn(block.id).view;
      useApp.setState({ ghost: { def, block: block?.id, more, x: snap(w.x - b.x - b.w / 2), y: snap(w.y - b.y - b.h / 2) } });
      setFloat(null);
    } else { useApp.setState({ ghost: null }); setFloat({ x: e.clientX, y }); }
  };
  const end = (drop: boolean) => {
    const s = st.current;
    st.current = null;
    setFloat(null);
    if (!s?.drag) return;
    if (drop && useApp.getState().ghost) { dropGhost(); pushRecent(id); } else useApp.setState({ ghost: null });
  };
  return (
    <div className="tile-w">
      <button className={big ? 'tile large' : 'tile'} data-sym={id} title={name} onPointerDown={down} onPointerMove={move} onPointerUp={(e) => { if (st.current?.drag) move(e); end(true); }} onPointerCancel={() => end(false)}
        onClick={() => { if (moved.current) { moved.current = false; return; } if (def) placeSymbol(def, null, more); else placeBlock(block.id); pushRecent(id); if (matchMedia('(max-width: 640px)').matches) useApp.setState({ panel: null }); }}>
        {block && big ? <BlockThumb id={block.id} w="100%" h={big} /> : def && wide ? <SymbolThumb def={def} size={136} h={60} /> : pic(64)}
        <span>{big ? <b>{name}</b> : name}{(note || big) && <small>{note ?? block?.hint}</small>}</span>
      </button>
      {extra}
      {float && <div className="float" style={{ left: float.x, top: float.y }}>{pic(def ? 84 : 150)}</div>}
    </div>
  );
});

/** Ensembles sur deux colonnes, circuits de commande en pleine largeur pour rester lisibles. */
const Blocks = ({ list, api }: { list: Block[]; api: RefObject<CanvasApi | null> }) => BLOCK_CATS.map((c) => {
  const mine = list.filter((b) => b.cat === c.id);
  return mine.length > 0 && <div key={c.id} className={`blocks ${c.id}`}>{mine.map((b) => <Tile key={b.id} block={b} api={api} big={c.id === 'ens' ? 150 : 170} />)}</div>;
});
const blockIndex = BLOCKS.map((b) => entry(b, b.name, b.hint, b.keys));

/** Nom court d'une rubrique : « Capteurs : ambiance » devient « Ambiance ». */
const chipName = (s: string) => { const t = s.split(' : ')[1]; return t ? t[0].toUpperCase() + t.slice(1) : s; };

export function SymbolsPanel({ api }: { api: RefObject<CanvasApi | null> }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null), [item, setItem] = useState<Item | null>(null);
  const chain = useApp((s) => s.chain), library = useApp((s) => s.library);
  const [recent] = useState(readRecent);
  const blocks = useMemo(() => search(q, blockIndex) ?? [], [q]);
  const found = useMemo(() => search(q, [...index, ...library.map(symbolEntry)]), [q, library]);
  // Deux symboles de même nom se distinguent par leur catégorie.
  const names = useMemo(() => { const n = new Map<string, number>(); found?.forEach((d) => n.set(d.name, (n.get(d.name) ?? 0) + 1)); return n; }, [found]);
  const twin = (d: SymbolDef) => (names.get(d.name)! > 1 ? CATEGORIES.find((x) => x.id === d.cat)?.name : undefined);
  const c = CATEGORIES.find((x) => x.id === cat), bc = BLOCK_CATS.find((x) => x.id === cat), brand = cat?.startsWith('brand:') ? (cat.slice(6) as Brand) : null, title = (c ?? bc)?.name ?? (brand ? BRANDS[brand] : undefined);
  const sections = useMemo(() => (cat ? sectionsOf(cat) : []), [cat]);
  const mineIn = c ? library.filter((d) => d.cat === c.id) : [];
  const recents = recent.flatMap((id) => {
    const def = LIB_BY_ID[id] ?? library.find((d) => d.id === id), block = id.startsWith('blk:') ? blockOf(id.slice(4)) : undefined;
    return def ? [<Tile key={id} def={def} api={api} />] : block ? [<Tile key={id} block={block} api={api} />] : [];
  });
  if (item) return <PanelShell page={`${item.f.id}:${item.def}`} title={item.f.range} back={() => setItem(null)}><ItemPage key={`${item.f.id}:${item.def}:${item.x?.ref}`} item={item} api={api} /></PanelShell>;
  return (
    <PanelShell page={cat} title={title && !found ? title : 'Symboles'} back={title && !found ? () => setCat(null) : undefined}>
      <div className="search">
        <Search size={18} />
        <input id="sym-search" type="search" autoCorrect="off" placeholder="Symbole ou référence" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
        {q && <button onClick={() => setQ('')} aria-label="Effacer"><X size={16} /></button>}
      </div>
      {found ? (
        found.length || blocks.length || hasRef(q) ? <><FoundRefs q={q} open={setItem} /><Blocks list={blocks} api={api} />{found.length > 0 && <div className="tiles">{found.map((d) => <Tile key={d.id} def={d} api={api} note={twin(d)} />)}</div>}</> : <p className="empty">Aucun symbole pour « {q} ». Vous pouvez le dessiner dans « Mes symboles ».</p>
      ) : bc ? (
        <>
          <p className="note">{bc.note}</p>
          <Blocks list={BLOCKS.filter((b) => b.cat === bc.id)} api={api} />
        </>
      ) : c ? (
        <>
          {mineIn.length > 0 && <><h3>Mes symboles</h3><div className="tiles">{mineIn.map((d) => <Tile key={d.id} def={d} api={api} />)}</div></>}
          {sections.length > 6 && <nav className="jump" aria-label="Rubriques">{sections.map((s, i) => <button key={s.name} className="chip" onClick={() => document.getElementById(`sub-${i}`)?.scrollIntoView({ behavior: 'smooth' })}>{chipName(s.name)}</button>)}</nav>}
          {sections.map((s, i) => (
            <section key={s.name} id={`sub-${i}`}><h3>{s.name}</h3><div className={s.wide ? 'tiles wide' : 'tiles'}>{s.defs.map((d) => <Tile key={d.id} def={d} api={api} wide={s.wide} />)}</div></section>
          ))}
        </>
      ) : brand ? <BrandPage brand={brand} open={setItem} /> : (
        <>
          <div className="cats">
            {[...BLOCK_CATS, ...CATEGORIES].map((x) => (
              <button key={x.id} data-cat={x.id} style={{ ['--c' as string]: x.color }} onClick={() => setCat(x.id)}>
                <b>{x.name}</b><small>{x.hint}</small>
                <SymbolThumb def={typeof x.icon === 'string' ? LIB_BY_ID[x.icon] : x.icon} size={58} />
              </button>
            ))}
          </div>
          <BrandCards open={(b) => setCat(`brand:${b}`)} />
          {recents.length > 0 && <><h3>Utilisés récemment</h3><div className="tiles">{recents}</div></>}
          <Switch on={chain} onChange={(v) => useApp.setState({ chain: v })} label="Enchaîner les symboles" hint="Le symbole touché se place sous la sélection et s'y raccorde." />
        </>
      )}
    </PanelShell>
  );
}

export function WiresPanel() {
  const color = useApp((s) => s.wireColor), poles = useApp((s) => s.poles), tool = useApp((s) => s.tool), p = useApp((s) => s.project)!;
  const pick = (c: WireColor) => useApp.setState({ wireColor: c, tool: 'wire' });
  const row = (c: WireColorDef) => (
    <button key={c.id} className="wirec" aria-pressed={color === c.id} data-color={c.id} onClick={() => pick(c.id)}>
      <i style={swatch(c.id)} /><span><b>{c.name}</b><small>{c.use}</small></span>
    </button>
  );
  return (
    <PanelShell title="Fils">
      <button className={tool === 'wire' ? 'primary on' : 'primary'} onClick={() => useApp.setState({ tool: tool === 'wire' ? 'select' : 'wire' })}>{tool === 'wire' ? 'Terminer le câblage' : 'Tracer des fils'}</button>
      <h3>Couleur</h3>
      <div className="wirecs">{WIRE_COLORS.map(row)}</div>
      <h3>Autres couleurs</h3>
      <div className="wirecs">{MORE_WIRE_COLORS.map(row)}</div>
      <h3>Nombre de fils tracés ensemble</h3>
      <Segmented label="Nombre de fils" value={poles} onChange={(v) => useApp.setState({ poles: v, tool: 'wire' })} options={[{ v: 1, l: '1 fil' }, { v: 3, l: '3 fils' }, { v: 4, l: '4 fils' }]} />
      <p className="note">En 3 ou 4 fils, partez du premier pôle : les suivants sont raccordés dans l'ordre. Un fil relié à une borne PE passe en vert/jaune.</p>
      <h3>Numérotation</h3>
      <Switch on={p.opts.nums} onChange={(v) => patchProject({ opts: { ...p.opts, nums: v } })} label="Numéroter les fils" hint="Un numéro par potentiel, mis à jour automatiquement." />
    </PanelShell>
  );
}

export function TextPanel() {
  return (
    <PanelShell title="Texte et cadres">
      <button className="big" onClick={() => useApp.setState({ tool: 'text' })}><Type size={22} /><span><b>Ajouter un texte</b><small>Touchez ensuite l'endroit voulu sur le folio.</small></span></button>
      <button className="big" onClick={() => useApp.setState({ tool: 'frame', frameKind: null })}><Frame size={22} /><span><b>Tracer un cadre</b><small>Simple repérage d’une partie du schéma.</small></span></button>
      <h3>Coffrets et boîtiers auxiliaires</h3>
      <p className="note">Tracez le contour autour des symboles concernés&nbsp;: ils quittent l’armoire principale et forment un coffret à part dans la vue 3D.</p>
      {KINDS.map((k) => <button key={k} className="big" data-box={k} onClick={() => useApp.setState({ tool: 'frame', frameKind: k })}><Package size={22} /><span><b>{BOXES[k].name}</b><small>{BOXES[k].hint}</small></span></button>)}
    </PanelShell>
  );
}

export function MinePanel({ api }: { api: RefObject<CanvasApi | null> }) {
  const lib = useApp((s) => s.library);
  const [ask, setAsk] = useState<string | null>(null);
  return (
    <PanelShell title="Mes symboles">
      <button className="primary" data-testid="new-symbol" onClick={() => useApp.setState({ dialog: { creator: null } })}><Plus size={20} /> Créer un symbole</button>
      {lib.length ? (
        <div className="tiles">
          {lib.map((d) => (
            <Tile key={d.id} def={d} api={api} extra={ask === d.id
              ? <div className="tile-ask"><button className="mini danger" onClick={() => { void removeCustom(d.id); setAsk(null); toast('Symbole retiré de la bibliothèque'); }}>Supprimer</button><button className="mini" onClick={() => setAsk(null)}>Garder</button></div>
              : <div className="tile-act"><button onClick={() => useApp.setState({ dialog: { creator: d } })} aria-label={`Modifier ${d.name}`}><Pencil size={15} /></button><button onClick={() => setAsk(d.id)} aria-label={`Supprimer ${d.name}`}><Trash2 size={15} /></button></div>} />
          ))}
        </div>
      ) : <p className="empty">Dessinez vos propres symboles ou partez d'un symbole existant. Ils restent disponibles dans tous vos projets.</p>}
    </PanelShell>
  );
}

export function FoliosPanel({ api }: { api: RefObject<CanvasApi | null> }) {
  const p = useApp((s) => s.project)!, cur = useApp((s) => s.folio);
  const s = sheetOf(p.format), jumps = useMemo(() => jumpList(p), [p]);
  return (
    <PanelShell title="Folios">
      <button className="primary" onClick={addFolio}><Plus size={20} /> Ajouter un folio</button>
      <ol className="folios">
        {p.folios.map((f, i) => (
          <li key={f.id} className={i === cur ? 'on' : undefined}>
            <button className="mini-sheet" onClick={() => setFolio(i)} aria-label={`Ouvrir le folio ${i + 1}`}>
              <svg viewBox={`0 0 ${s.w} ${s.h}`}><SheetFrame p={p} index={i} /><FolioContent p={p} f={f} dots={folioDots((id) => getDef(p, id), f)} /></svg>
            </button>
            <div className="frow">
              <b>{i + 1}</b><Field id={`folio-${f.id}`} value={f.title} onSave={(v) => patchFolio(i, { title: v })} placeholder="Titre du folio" />
            </div>
            <div className="fact">
              <button className="ico" disabled={!i} onClick={() => moveFolio(i, -1)} aria-label="Monter"><ArrowUp size={18} /></button>
              <button className="ico" disabled={i === p.folios.length - 1} onClick={() => moveFolio(i, 1)} aria-label="Descendre"><ArrowDown size={18} /></button>
              <button className="ico" onClick={() => duplicateFolio(i)} aria-label="Dupliquer"><Copy size={18} /></button>
              <button className="ico danger" disabled={p.folios.length < 2} onClick={() => removeFolio(i)} aria-label="Supprimer"><Trash2 size={18} /></button>
            </div>
          </li>
        ))}
      </ol>
      <h3>Renvois de folio</h3>
      <div className="tiles">{['rv-out', 'rv-in'].map((id) => <Tile key={id} def={LIB_BY_ID[id]} api={api} />)}</div>
      {jumps.length ? (
        <ul className="jumps">
          {jumps.map((l) => (
            <li key={l.tag}>
              <b>{l.tag}</b>{l.label && <span>{l.label}</span>}
              <span className="chips">{(['out', 'in'] as const).map((k) => (l[k].length ? l[k].map((d) => <button key={d.s.id} className="chip" onClick={() => focusOn(d.folio, [d.s.id])}>{k === 'out' ? 'Départ' : 'Arrivée'} {locate(p, d)}</button>) : <em key={k}>{k === 'out' ? 'départ' : 'arrivée'} à poser</em>))}</span>
            </li>
          ))}
        </ul>
      ) : <p className="note">Un départ et une arrivée de même repère relient deux folios : l'emplacement de l'un s'écrit à côté de l'autre et suit vos modifications.</p>}
    </PanelShell>
  );
}

/** Marque proposée pour l'appareillage électrique ; les automates restent chez Siemens, l'air chez Festo et l'huile chez Bosch Rexroth. */
export const BrandChoice = () => {
  const p = useApp((s) => s.project)!;
  return <div className="field"><span>Appareillage électrique proposé</span><Segmented<House> label="Marque de l’appareillage électrique" value={houseOf(p)} onChange={(v) => patchProject({ plan: { ...p.plan, brand: v } })} options={[{ v: 'schneider', l: 'Schneider' }, { v: 'legrand', l: 'Legrand' }]} /></div>;
};

export function BomPanel() {
  const p = useApp((s) => s.project)!;
  const lines = useMemo(() => partList(p), [p]), more = useMemo(() => (lines.length ? fittings(planOf(p)) : []), [p, lines.length]), auto = [...lines, ...more].some((l) => l.auto);
  const where = useMemo(() => new Map(p.folios.flatMap((f, i) => f.syms.map((s) => [s.id, i] as const))), [p]);
  const total = lines.reduce((n, l) => n + (l.extra ? 0 : l.qty), 0), kinds = lines.filter((l) => !l.extra).length;
  return (
    <PanelShell title="Nomenclature">
      {lines.length ? (
        <>
          <p className="note">{total} appareil{total > 1 ? 's' : ''}, {kinds} article{kinds > 1 ? 's' : ''}. Touchez une ligne pour retrouver l'appareil sur le schéma.</p>
          <BrandChoice />
          <ul className="bom">
            {lines.map((l) => (
              <li key={l.key}>
                <button onClick={() => focusOn(where.get(l.ids[0])!, l.ids.filter((id) => where.get(id) === where.get(l.ids[0])))}>
                  <span className="qty">{l.qty}</span>
                  <span><b>{l.tags.join(', ')}</b>{l.name}{l.value && ` · ${l.value}`}{l.ref && <small>{l.maker || 'Réf.'} {l.auto ? <i>{l.ref}</i> : l.ref}</small>}</span>
                </button>
              </li>
            ))}
          </ul>
          {more.length > 0 && <><h3>Coffrets et accessoires</h3><ul className="bom">{more.map((l) => <li key={l.key}><button onClick={() => openPlan(l.at)}><span className="qty">{l.qty}</span><span><b>{l.name}</b>{l.tags.join(', ')}{l.ref && <small>{l.maker || 'Réf.'} <i>{l.ref}</i></small>}</span></button></li>)}</ul></>}
          {auto && <p className="note">En italique, références proposées d’après le schéma : vérifiez-les avant de commander. Pour en changer, ouvrez les propriétés de l’appareil.</p>}
          <button className="secondary" onClick={() => void saveFile(`${slug(p.name)}-nomenclature.csv`, bomCsv(p))}><Download size={18} /> Exporter en CSV (Excel)</button>
        </>
      ) : <p className="empty">La liste du matériel se remplit au fur et à mesure du schéma.</p>}
    </PanelShell>
  );
}

export function ProjectPanel() {
  const p = useApp((s) => s.project)!;
  const m = (k: keyof typeof p.meta) => (v: string) => patchProject({ meta: { ...p.meta, [k]: v } });
  const refs = useMemo(() => crossRefs(p).coil.size, [p]);
  return (
    <PanelShell title="Projet">
      <h3>Cartouche</h3>
      <Field id="m-name" label="Nom du projet" value={p.name} onSave={(v) => patchProject({ name: v || 'Sans titre' })} />
      <Field id="m-company" label="Entreprise" value={p.meta.company} onSave={m('company')} />
      <Field id="m-client" label="Client" value={p.meta.client} onSave={m('client')} />
      <Field id="m-number" label="N° d'affaire" value={p.meta.number} onSave={m('number')} />
      <Field id="m-author" label="Dessiné par" value={p.meta.author} onSave={m('author')} />
      <div className="two"><Field id="m-date" label="Date" value={p.meta.date} onSave={m('date')} /><Field id="m-rev" label="Indice" value={p.meta.rev} onSave={m('rev')} /></div>
      <h3>Format des folios</h3>
      <Segmented label="Format" value={p.format} onChange={(v) => { patchProject({ format: v }); useApp.setState((s) => ({ fit: s.fit + 1 })); }} options={[{ v: 'A4', l: 'A4 paysage' }, { v: 'A3', l: 'A3 paysage' }]} />
      <h3>Affichage</h3>
      <Switch on={p.opts.terms} onChange={(v) => patchProject({ opts: { ...p.opts, terms: v } })} label="Repères de bornes" />
      <Switch on={p.opts.refs} onChange={(v) => patchProject({ opts: { ...p.opts, refs: v } })} label="Références croisées" hint={`Position des bobines et de leurs contacts${refs ? ` (${refs} repères liés)` : ''}.`} />
      <Switch on={p.opts.nums} onChange={(v) => patchProject({ opts: { ...p.opts, nums: v } })} label="Numéros de fils" />
    </PanelShell>
  );
}
