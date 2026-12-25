import { ChevronRight } from 'lucide-react';
import { useMemo, useState, type RefObject } from 'react';
import type { CanvasApi } from '../editor/Canvas';
import { BRANDS, type Brand, type Family, type Product } from '../plan/catalog';
import { familiesFor } from '../plan/choose';
import { findRef, rangesOf } from '../plan/parts';
import { PartCard, PartChoice } from '../plan/PartPicker';
import { LIB_BY_ID } from '../symbols/library';
import { SymbolThumb } from '../render/SymbolG';
import { Tile } from './panels';

type Api = RefObject<CanvasApi | null>;
/** Article ouvert dans le catalogue : gamme, symbole et, après une recherche, référence trouvée. */
export interface Item { f: Family; def: string; x?: Product }
const FIELD: Record<Brand, [hint: string, color: string]> = { schneider: ['Électricité', '#2f9e4f'], legrand: ['Électricité', '#d9480f'], siemens: ['Automates', '#0f8f8f'], festo: ['Pneumatique', '#1c7ed6'], rexroth: ['Hydraulique', '#24476b'] };

export const BrandCards = ({ open }: { open: (b: Brand) => void }) => (
  <>
    <h3>Catalogue par marque</h3>
    <div className="brands">{(Object.keys(FIELD) as Brand[]).map((b) => <button key={b} data-brand={b} style={{ ['--c' as string]: FIELD[b][1] }} onClick={() => open(b)}><b>{BRANDS[b]}</b><small>{FIELD[b][0]}</small></button>)}</div>
  </>
);
/** Gammes d'une marque : chaque symbole ouvre le choix du calibre, de la courbe ou de la tension. */
export function BrandPage({ brand, open }: { brand: Brand; open: (i: Item) => void }) {
  const list = useMemo(() => rangesOf(brand), [brand]);
  return (
    <>
      <p className="note">Touchez un appareil pour choisir son calibre et sa tension, puis placez-le : sa référence s’inscrit dans la nomenclature.</p>
      {list.map((r) => <section key={r.name}><h3>{r.name}</h3><div className="tiles">{r.items.filter((i) => LIB_BY_ID[i.def]).map((i) => <div className="tile-w" key={i.f.id + i.def}><button className="tile" data-part={`${i.f.id}:${i.def}`} onClick={() => open(i)}><SymbolThumb def={LIB_BY_ID[i.def]} size={64} /><span>{LIB_BY_ID[i.def].name}</span></button></div>)}</div></section>)}
    </>
  );
}
export function ItemPage({ item, api }: { item: Item; api: Api }) {
  const [now, setNow] = useState(item.x ?? item.f.make(item.def)[0]), def = LIB_BY_ID[item.def], families = familiesFor(item.def).filter((f) => f.brand === item.f.brand);
  return (
    <div className="item">
      <PartCard maker={now.brand ? BRANDS[now.brand] : ''} refs={now.ref} x={now} />
      <div className="put"><Tile def={def} api={api} more={{ value: now.value, ref: now.ref || undefined }} note="Toucher ou glisser" /><p className="note">{def.name}. Le symbole se place avec sa référence{now.value ? ` et sa valeur (${now.value})` : ''}.</p></div>
      <PartChoice def={item.def} families={families} now={now} onPick={setNow} />
    </div>
  );
}
/** Articles trouvés d'après leur référence. */
export function FoundRefs({ q, open }: { q: string; open: (i: Item) => void }) {
  const list = useMemo(() => findRef(q), [q]);
  return list.length > 0 && <><h3>Références</h3><ul className="refs">{list.map(({ def, x }) => <li key={x.ref + def}><button onClick={() => open({ f: familiesFor(def).find((f) => f.make(def).includes(x))!, def, x })}><span><b>{x.ref}</b><small>{BRANDS[x.brand!]} · {x.name}</small></span><ChevronRight size={18} /></button></li>)}</ul></>;
}
export const hasRef = (q: string) => findRef(q, 1).length > 0;
