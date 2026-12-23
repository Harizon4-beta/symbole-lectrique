import { CircleAlert, CircleCheck, Crosshair, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useMemo, type RefObject } from 'react';
import type { Project } from '../model/types';
import type { CanvasApi } from '../editor/Canvas';
import { deviceFor, programFor, type Device } from '../plc/io';
import type { Program } from '../plc/types';
import { LIB_BY_ID } from '../symbols/library';
import { addPart, KINDS, openPart, patchProg, type PartKind } from '../store/prog';
import { commit, focusOn, toast, useApp } from '../store/app';
import { PanelShell, Tile } from '../ui/panels';
import { contextOf, useDevices } from './context';
import { KindIcon } from './ProgView';

const START = ['s7-1212-acr', 's7-1214-dcr', 's7-1214-dcd', 'mcu-uno', 'mcu-nano', 'mcu-s3'];
/** Panneau « Programme » : appareils programmables du projet et leurs programmes. */
export function ProgPanel({ api }: { api: RefObject<CanvasApi | null> }) {
  const p = useApp((s) => s.project)!, devs = useDevices(p), lost = (p.progs ?? []).filter((g) => !deviceFor(devs.list, g.dev)), free = devs.list.filter((d) => d.tag && !programFor(p, devs.list, d));
  return (
    <PanelShell title="Programme">
      {!devs.list.length && !lost.length && <p className="note">Posez un automate ou une carte sur le schéma. Son programme s’écrit ici en Ladder, en GRAFCET ou en code Arduino, et se simule avec le câblage.</p>}
      {devs.list.map((d) => <Card key={d.head?.s.id ?? d.syms[0].s.id} p={p} d={d} g={d.tag ? programFor(p, devs.list, d) : undefined} devs={devs} />)}
      {lost.map((g) => (
        <section key={g.id} className="dev">
          <header><span><b>{g.dev || 'Sans repère'}</b><small>Cet appareil n’est plus sur le schéma</small></span><button className="ico danger" aria-label={`Supprimer le programme de ${g.dev}`} onClick={() => { commit({ ...p, progs: p.progs!.filter((x) => x.id !== g.id) }); toast(`Programme de ${g.dev || 'l’appareil'} supprimé`, true); }}><Trash2 size={19} /></button></header>
          <Parts g={g} />
          {free.length > 0 && <><p className="note">Rattacher ce programme à :</p><div className="chips">{free.map((d) => <button key={d.tag} className="chip" onClick={() => patchProg(g.id, { dev: d.tag })}>{d.tag}</button>)}</div></>}
        </section>
      ))}
      <h3>{devs.list.length ? 'Ajouter un automate ou une carte' : 'Pour commencer'}</h3>
      <div className="tiles">{START.flatMap((id) => (LIB_BY_ID[id] ? [<Tile key={id} def={LIB_BY_ID[id]} api={api} />] : []))}</div>
    </PanelShell>
  );
}
const Parts = ({ g }: { g: Program }) => <>{g.parts.map((x) => <button key={x.id} className="vrow part" data-part={x.name} onClick={() => openPart(g.id, x.id)}><KindIcon k={x.k} size={22} /><span><b>{x.name}</b><small>{KINDS[x.k]}{x.k === 'lad' ? `, ${x.rungs.length} réseau${x.rungs.length > 1 ? 'x' : ''}` : ''}</small></span></button>)}</>;

function Card({ p, d, g, devs }: { p: Project; d: Device; g?: Program; devs: ReturnType<typeof useDevices> }) {
  const issues = useMemo(() => (g ? contextOf(p, g, devs).issues : []), [p, g, devs]), errors = issues.filter((i) => i.level === 'error').length, first = issues[0], board = d.kind === 'board', s = d.head ?? d.syms[0];
  // Une carte porte soit un code Arduino, soit du Ladder et du GRAFCET.
  const code = g?.parts.some((x) => x.k === 'code'), kinds: PartKind[] = code ? [] : board && !g ? ['lad', 'sfc', 'code'] : ['lad', 'sfc'];
  return (
    <section className="dev" data-dev={d.tag}>
      <header><span><b>{d.tag || 'Sans repère'}</b><small>{d.name}</small></span><button className="ico" aria-label={`Voir ${d.tag} sur le schéma`} title="Voir sur le schéma" onClick={() => focusOn(s.folio, [s.s.id])}><Crosshair size={20} /></button></header>
      {!d.tag ? <p className="note">Donnez un repère à cet appareil pour le programmer.</p> : (
        <>
          {g && <Parts g={g} />}
          {kinds.length > 0 && <div className={`news k${kinds.length}`}>{kinds.map((k) => <button key={k} className="secondary" data-new={k} onClick={() => addPart(d, k)}>{!g && <KindIcon k={k} size={20} />}{g && <Plus size={17} />}{k === 'code' ? 'Arduino' : KINDS[k]}</button>)}</div>}
          {g && <button className={`state ${errors ? 'bad-c' : issues.length ? 'warn-c' : 'good-c'}`} onClick={() => openPart(g.id, first?.part ?? g.parts[0].id, first?.id || undefined)}>{errors ? <CircleAlert size={18} /> : issues.length ? <TriangleAlert size={18} /> : <CircleCheck size={18} />}{errors ? `${errors} erreur${errors > 1 ? 's' : ''} à corriger` : issues.length ? `${issues.length} point${issues.length > 1 ? 's' : ''} à vérifier` : 'Aucun défaut détecté'}</button>}
        </>
      )}
    </section>
  );
}
