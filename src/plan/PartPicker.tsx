import { Box, Check, RotateCcw } from 'lucide-react';
import { useMemo } from 'react';
import type { SymInst } from '../model/types';
import { patchSyms, setValue, useApp } from '../store/app';
import { openPlan } from '../store/plan';
import { BRANDS, type Brand, type Family, type Product } from './catalog';
import { familiesFor, fits, houseOf, lockAt, makerOf, misfit, propose, refOf, sizeText } from './choose';
import { sibling } from './parts';
import { planOf } from './layout';
import { placeOf } from './lists';
import type { Need } from './need';

const Row = ({ name, list, now, pick }: { name: string; list: string[]; now?: string; pick: (v: string) => void }) => (
  <div className="field"><span>{name}</span>
    {list.length > 16 ? <select aria-label={name} value={now} onChange={(e) => pick(e.target.value)}>{list.map((v) => <option key={v}>{v}</option>)}</select>
      : <div className="chips">{list.map((v) => <button key={v} className={`chip${v === now ? ' on' : ''}`} aria-pressed={v === now} onClick={() => pick(v)}>{v}</button>)}</div>}
  </div>
);
const uniq = <T,>(l: T[]) => [...new Set(l)];
const nearest = (l: Product[], n: Need) => l.reduce((b, x) => (misfit(x, n) < misfit(b, n) ? x : b));

/** Marque, gamme, puis calibre, courbe, tension… : chaque choix donne un article. */
export function PartChoice({ def, families, now, need = {}, onPick }: { def: string; families: Family[]; now: Product; need?: Need; onPick: (x: Product) => void }) {
  const fam = families.find((f) => f.brand === now.brand && f.range === now.range && f.make(def).includes(now)) ?? families.find((f) => f.brand === now.brand && f.range === now.range) ?? families[0];
  if (!fam) return null;
  const brands = uniq(families.map((f) => f.brand)).filter((b): b is Brand => !!b), mine = families.filter((f) => f.brand === fam.brand), list = fam.make(def), names = uniq(list.flatMap((x) => x.opts.map(([k]) => k)));
  return (
    <>
      {brands.length > 1 && <Row name="Marque" list={brands.map((b) => BRANDS[b])} now={fam.brand && BRANDS[fam.brand]} pick={(v) => { const f = families.filter((x) => x.brand && BRANDS[x.brand] === v); onPick(nearest(f.flatMap((x) => x.make(def)), need)); }} />}
      {uniq(mine.map((f) => f.range)).length > 1 && <Row name="Gamme" list={uniq(mine.map((f) => f.range))} now={fam.range} pick={(v) => onPick(nearest(mine.filter((f) => f.range === v).flatMap((f) => f.make(def)), need))} />}
      {names.map((k) => {
        const vals = uniq(list.flatMap((x) => x.opts.filter(([n]) => n === k).map(([, v]) => v)));
        const cur = now.opts.find(([n]) => n === k)?.[1];
        return vals.length > 1 && <Row key={k} name={k} list={vals} now={cur} pick={(v) => { const i = now.opts.findIndex(([n]) => n === k); onPick(i < 0 ? list.find((x) => x.opts.some(([n, w]) => n === k && w === v))! : sibling(list, now, i, v)); }} />;
      })}
    </>
  );
}

/** Carte d'un article : marque, référence, désignation, encombrement. */
export const PartCard = ({ maker, refs, x, note }: { maker: string; refs: string; x: Product; note?: string }) => (
  <div className="part">
    <b>{[maker, refs].filter(Boolean).join(' ') || 'Sans référence'}</b><span>{x.name}</span>
    <small>{sizeText(x)}{x.guess ? ' · code formé d’après la gamme, à vérifier' : ''}{note ? ` · ${note}` : ''}</small>
  </div>
);

/** Montre l'appareil à sa place, dans la vue 3D. */
export function See3d({ s }: { s: SymInst }) {
  const p = useApp((st) => st.project)!, f = useMemo(() => fits(p).find((o) => o.g.all.some((d) => d.s.id === s.id)), [p, s.id]);
  return f ? <button className="secondary" data-testid="see-3d" onClick={() => openPlan(placeOf(planOf(p), s.id), s.id)}><Box size={18} />Voir en 3D</button> : null;
}
/** Rubrique « Matériel » de la fiche d'un appareil. */
export function Material({ s }: { s: SymInst }) {
  const p = useApp((st) => st.project)!, list = useMemo(() => fits(p), [p]), f = list.find((o) => o.g.all.some((d) => d.s.id === s.id)), lock = f ? undefined : lockAt(p, s, list);
  if (lock) return <section className="material"><h3>Matériel</h3><div className="part">{lock.ref && <b>{BRANDS[lock.brand!]} {lock.ref}</b>}<small>{lock.name} ({lock.tags!.join(' et ')}).{lock.ref || / : /.test(lock.name) ? '' : ' Accessoire à choisir chez le fabricant.'}</small></div></section>;
  if (!f || (!f.product.range && !f.own)) return null;
  const plus = [...(f.own ? [] : f.plus), ...list.flatMap((o) => (o.locks ?? []).filter((l) => o === f || l.key === f.g.key).map(({ e }) => ({ ...e, name: `${e.name} (${e.tags!.join(', ')})` })))];
  const { m } = f.g, mine = m.s.id === s.id || f.g.all.length === 1;
  const families = familiesFor(f.def, houseOf(p), /rexroth|festo/.test(f.product.brand ?? '') && m.def.sim?.fluid ? (f.product.brand === 'rexroth' ? 'oil' : 'air') : undefined);
  // Un article sans référence se retrouve par sa valeur : « Ø 32, course 100 », « 1,5 kW ».
  const pick = (x: Product) => setValue(m.s.id, x.value ?? m.s.value ?? '', { ref: x.ref || undefined });
  const holder = f.g.all.filter((d) => d.s.ref?.trim()).map((d) => d.s.id);
  return (
    <section className="material">
      <h3>Matériel</h3>
      {!mine && <p className="note">Ce symbole fait partie de {m.s.tag || 'l’appareil'} : {m.def.name.toLowerCase()}.</p>}
      {f.own ? <div className="part"><b>{f.own}</b><small>Référence saisie à la main, absente du catalogue de l’application.</small></div>
        : <PartCard maker={makerOf(f)} refs={refOf(f)} x={f.product} note={f.auto ? 'proposé d’après le schéma' : undefined} />}
      {plus.length > 0 && <ul className="plus">{plus.map((e) => <li key={e.ref + e.name}>+ {e.ref && <b>{e.ref} </b>}{e.name}</li>)}</ul>}
      {f.auto && refOf(f) && <button className="secondary" onClick={() => pick(f.product)}><Check size={18} />Retenir cette référence</button>}
      {holder.length > 0 && <button className="secondary" onClick={() => patchSyms(holder, { ref: undefined })}><RotateCcw size={17} />Revenir à la proposition</button>}
      <PartChoice def={f.def} families={families} now={f.own ? propose(f.def, f.need, houseOf(p)) ?? f.product : f.product} need={f.need} onPick={pick} />
    </section>
  );
}
