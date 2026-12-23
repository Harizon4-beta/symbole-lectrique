import { CircleAlert, CircleCheck, FileImage, FileJson, FileText, LoaderCircle, Printer, Shapes, Table, TriangleAlert, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { check, linkTargets } from '../model/devices';
import { LAMP_COLORS } from '../model/colors';
import type { LampColor, Project } from '../model/types';
import { termPositions } from '../model/geom';
import { getDef } from '../symbols/registry';
import { android, handOver } from '../android';
import { bomCsv, projectFile, saveFile, slug } from '../export/files';
import { focusOn, patchFrame, patchParams, patchSyms, patchText, patchWires, renameSym, toast, useApp } from '../store/app';
import { Field, Modal, Segmented } from './bits';

export function ExportDialog({ p, folio, onClose }: { p: Project; folio: number; onClose: () => void }) {
  const [busy, setBusy] = useState('');
  const inHost = !!(globalThis as { claude?: unknown }).claude;
  const name = slug(p.name);
  const go = (id: string, fn: () => Promise<unknown>) => async () => {
    setBusy(id);
    try { await fn(); } catch { toast("L'export a échoué. Réessayez ou choisissez un autre format."); }
    setBusy('');
  };
  const lib = () => import('../export/render');
  const items = [
    { id: 'pdf', icon: FileText, t: 'PDF', d: `Dossier complet, ${p.folios.length} folio${p.folios.length > 1 ? 's' : ''}, vectoriel`, fn: async () => saveFile(`${name}.pdf`, await (await lib()).pdfBlob(p)) },
    { id: 'png', icon: FileImage, t: 'Image PNG', d: `Folio ${folio + 1}, haute définition`, fn: async () => saveFile(`${name}-folio-${folio + 1}.png`, await (await lib()).pngBlob(p, folio)) },
    { id: 'svg', icon: Shapes, t: 'SVG', d: `Folio ${folio + 1}, modifiable dans un logiciel de dessin`, fn: async () => saveFile(`${name}-folio-${folio + 1}.svg`, (await lib()).svgText(p, folio), 'image/svg+xml') },
    { id: 'csv', icon: Table, t: 'Nomenclature', d: 'Liste du matériel pour Excel (CSV)', fn: () => saveFile(`${name}-nomenclature.csv`, bomCsv(p), 'text/csv;charset=utf-8') },
    { id: 'json', icon: FileJson, t: 'Fichier projet', d: 'Sauvegarde à rouvrir sur une autre tablette', fn: () => saveFile(`${name}.schemelec.json`, projectFile(p), 'application/json') },
    ...(inHost ? [] : [{ id: 'print', icon: Printer, t: 'Imprimer', d: android ? 'Dossier complet, sur une imprimante reliée à la tablette' : 'Ouvre le PDF pour l’impression', fn: async () => { const b = await (await lib()).pdfBlob(p); if (android) { await (await handOver(`${name}.pdf`, b, p.format))('print'); return; } const u = URL.createObjectURL(b); if (!window.open(u, '_blank')) await saveFile(`${name}.pdf`, b); } }]),
  ];
  return (
    <Modal title="Exporter" onClose={onClose}>
      <div className="exports">
        {items.map((x) => (
          <button key={x.id} data-export={x.id} disabled={!!busy} onClick={go(x.id, x.fn)}>
            {busy === x.id ? <LoaderCircle className="turn" size={26} /> : <x.icon size={26} />}<span><b>{x.t}</b><small>{x.d}</small></span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

export function CheckDialog({ p, onClose }: { p: Project; onClose: () => void }) {
  const list = useMemo(() => check(p), [p]);
  const err = list.filter((i) => i.level === 'error').length, warn = list.length - err;
  return (
    <Modal title="Vérification du schéma" onClose={onClose}>
      {!list.length ? <div className="ok-box"><CircleCheck size={44} /><b>Aucun défaut détecté</b><p>Les bornes sont raccordées, les repères sont uniques et chaque contact a sa bobine.</p></div> : (
        <>
          <p className="note">{err > 0 && `${err} erreur${err > 1 ? 's' : ''}`}{err > 0 && warn > 0 && ' et '}{warn > 0 && `${warn} point${warn > 1 ? 's' : ''} à vérifier`}. Touchez une ligne pour voir l'endroit concerné.</p>
          <ul className="issues">
            {list.map((i, n) => <li key={n}><button className={i.level} onClick={() => focusOn(i.folio, i.ids)}>{i.level === 'error' ? <CircleAlert size={20} /> : <TriangleAlert size={20} />}<span>{i.msg}</span><em>Folio {i.folio + 1}</em></button></li>)}
          </ul>
        </>
      )}
    </Modal>
  );
}

export function HelpDialog({ onClose }: { onClose: () => void }) {
  const rows: [string, string][] = [
    ['Ajouter un symbole', 'Touchez-le dans la bibliothèque, ou glissez-le vers le folio. Lâché sur un fil, il s’y insère.'],
    ['Poser un départ moteur complet', 'Dans Symboles, ouvrez « Ensembles » pour la puissance, puis « Blocs commande » pour son circuit de commande : les repères suivent.'],
    ['Déplacer ou copier un bloc', 'Touchez un de ses éléments, puis « Bloc ».'],
    ['Renommer', 'Touchez deux fois le symbole. Renommer une bobine renomme aussi ses contacts.'],
    ['Relier', 'Touchez un symbole puis tirez depuis l’un de ses points violets, ou utilisez l’outil Fil.'],
    ['Changer la couleur d’un fil', 'Touchez le fil, puis une pastille de couleur.'],
    ['Se déplacer', 'Un doigt dans le vide pour faire glisser le folio, deux doigts pour zoomer.'],
    ['Sélectionner plusieurs éléments', 'Appui long sur un élément puis touchez les autres, ou outil Zone.'],
    ['Simuler', 'Touchez les boutons, capteurs et disjoncteurs. Un poussoir reste actif tant que le doigt est posé.'],
    ['Simuler une carte Arduino ou ESP32', 'Touchez une broche raccordée pour la mettre à 1, puis à 0. Reliée à un servomoteur ou à un driver pas à pas, elle envoie des impulsions. L’ordre des broches des modules change selon les fabricants : fiez-vous à leur nom.'],
  ];
  const keys: [string, string][] = [['Annuler, rétablir', 'Ctrl Z, Ctrl Y'], ['Copier, coller, dupliquer', 'Ctrl C, Ctrl V, Ctrl D'], ['Pivoter', 'R'], ['Fil, sélection', 'W, V'], ['Supprimer', 'Suppr'], ['Simuler', 'Espace']];
  return (
    <Modal title="Aide" onClose={onClose} wide>
      <dl className="help">{rows.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
      <h3>Avec un clavier</h3>
      <dl className="keys">{keys.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
    </Modal>
  );
}

/** Saisie rapide du repère, en haut de l'écran pour rester visible au-dessus du clavier. */
export function RenameCard() {
  const id = useApp((s) => s.rename), p = useApp((s) => s.project)!, folio = p.folios[useApp((s) => s.folio)];
  const s = folio.syms.find((x) => x.id === id), t = folio.texts.find((x) => x.id === id), r = folio.frames.find((x) => x.id === id);
  if (!id || (!s && !t && !r)) return null;
  const def = s && getDef(p, s.def), targets = def?.family === 'slave' && !def.sim?.coil ? linkTargets(p, def) : [];
  return <RenameForm key={id} id={id} tag={s?.tag ?? t?.s ?? r!.label} label={s?.label ?? ''} value={s?.value ?? ''} kind={s ? 'sym' : t ? 'text' : 'frame'} name={def?.name ?? (t ? 'Texte' : 'Cadre')} targets={targets} />;
}
function RenameForm({ id, tag, label, value, kind, name, targets }: { id: string; tag: string; label: string; value: string; kind: 'sym' | 'text' | 'frame'; name: string; targets: string[] }) {
  const [v, setV] = useState({ tag, label, value });
  const close = () => useApp.setState({ rename: null });
  const ok = (t = v.tag) => {
    if (kind === 'text') { if (t.trim()) patchText(id, { s: t }); }
    else if (kind === 'frame') patchFrame(id, { label: t });
    else {
      if (v.label !== label || v.value !== value) patchSyms([id], { label: v.label.trim() || undefined, value: v.value.trim() || undefined });
      renameSym(id, t);
    }
    close();
  };
  return (
    <form className="rename" onSubmit={(e) => { e.preventDefault(); ok(); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
      <header><b>{name}</b><button type="button" className="ico" onClick={close} aria-label="Fermer"><X size={20} /></button></header>
      <div className="r-row">
        <label className="field main"><span>{kind === 'sym' ? 'Repère' : 'Texte'}</span><span className="in"><input id="rn-tag" value={v.tag} autoFocus autoComplete="off" autoCapitalize={kind === 'sym' ? 'characters' : 'sentences'} spellCheck={false} onFocus={(e) => e.target.select()} onChange={(e) => setV({ ...v, tag: e.target.value })} /></span></label>
        {kind === 'sym' && <>
          <label className="field"><span>Désignation</span><span className="in"><input id="rn-label" value={v.label} placeholder="Ex. Marche convoyeur" autoComplete="off" onChange={(e) => setV({ ...v, label: e.target.value })} /></span></label>
          <label className="field"><span>Calibre ou valeur</span><span className="in"><input id="rn-value" value={v.value} placeholder="Ex. 10 A courbe C" autoComplete="off" onChange={(e) => setV({ ...v, value: e.target.value })} /></span></label>
        </>}
        <button className="primary" type="submit" data-testid="rename-ok">Valider</button>
      </div>
      {targets.length > 0 && <div className="r-links"><span>Rattacher à</span>{targets.map((x) => <button type="button" key={x} className={x === v.tag ? 'chip on' : 'chip'} onClick={() => ok(x)}>{x}</button>)}</div>}
    </form>
  );
}

/** Fiche complète d'un appareil ou d'un fil. */
export function Inspector() {
  const p = useApp((s) => s.project)!, folio = p.folios[useApp((s) => s.folio)], sel = useApp((s) => s.sel);
  const s = sel.length === 1 ? folio.syms.find((x) => x.id === sel[0]) : undefined, w = sel.length === 1 ? folio.wires.find((x) => x.id === sel[0]) : undefined;
  const close = () => useApp.setState({ inspector: false });
  if (!s && !w) return null;
  const def = s && getDef(p, s.def), par = def?.params ?? [];
  const num = (v: string) => { const n = Number(v.replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : undefined; };
  return (
    <aside className="inspector" aria-label="Propriétés">
      <header><h2>{def?.name ?? 'Fil'}</h2><button className="ico" onClick={close} aria-label="Fermer"><X size={20} /></button></header>
      <div className="body">
        {s && def && (
          <>
            <Field id="i-tag" label="Repère" value={s.tag} onSave={(v) => renameSym(s.id, v)} />
            <Field id="i-label" label="Désignation" value={s.label ?? ''} placeholder="Ex. Marche convoyeur" onSave={(v) => patchSyms([s.id], { label: v.trim() || undefined })} />
            <Field id="i-value" label="Calibre ou valeur" value={s.value ?? ''} placeholder="Ex. 10 A courbe C" onSave={(v) => patchSyms([s.id], { value: v.trim() || undefined })} />
            <Field id="i-ref" label="Référence fabricant" value={s.ref ?? ''} placeholder="Ex. LC1D09B7" onSave={(v) => patchSyms([s.id], { ref: v.trim() || undefined })} />
            {par.includes('delay') && <Field id="i-delay" type="number" suffix="s" label={def.sim?.drive ? 'Durée de la rampe' : 'Temporisation'} value={String(s.params?.delay ?? def.defaults?.delay ?? 5)} onSave={(v) => patchParams(s.id, { delay: num(v) })} />}
            {par.includes('usec') && <Field id="i-usec" type="number" suffix="V" label="Tension de sortie" value={String(s.params?.usec ?? def.defaults?.usec ?? 24)} onSave={(v) => patchParams(s.id, { usec: num(v) })} />}
            {par.includes('un') && (
              <label className="field"><span>Tension de bobine (simulation)</span>
                <select id="i-un" value={s.params?.un ?? def.defaults?.un ?? ''} onChange={(e) => patchParams(s.id, { un: num(e.target.value) })}>{!def.defaults?.un && <option value="">Toute tension</option>}{[5, 12, 24, 48, 110, 230, 400].map((v) => <option key={v} value={v}>{v} V</option>)}</select></label>
            )}
            {par.includes('trig') && (
              <div className="field"><span>Déclenchement</span><Segmented label="Déclenchement" value={s.params?.trig ?? def.defaults?.trig ?? 'L'} onChange={(v) => patchParams(s.id, { trig: v })} options={[{ v: 'L', l: 'Niveau bas' }, { v: 'H', l: 'Niveau haut' }]} /></div>
            )}
            {par.includes('usb') && (
              <div className="field"><span>Alimentation par le port USB (simulation)</span><Segmented label="Port USB" value={s.params?.usb === undefined ? 'auto' : s.params.usb ? 'oui' : 'non'} onChange={(v) => patchParams(s.id, { usb: v === 'auto' ? undefined : v === 'oui' })} options={[{ v: 'auto', l: 'Auto' }, { v: 'oui', l: 'Branché' }, { v: 'non', l: 'Débranché' }]} /></div>
            )}
            {par.includes('lamp') && (
              <div className="field"><span>Couleur du voyant</span><div className="lamps">{(Object.keys(LAMP_COLORS) as LampColor[]).map((c) => <button key={c} title={LAMP_COLORS[c].name} aria-label={LAMP_COLORS[c].name} aria-pressed={(s.params?.lamp ?? def.defaults?.lamp) === c} style={{ background: LAMP_COLORS[c].hex }} onClick={() => patchParams(s.id, { lamp: c })} />)}</div></div>
            )}
            {def.terms.length > 0 && (
              <>
                <h3>Repères de bornes</h3>
                <div className="terms">{termPositions(def, s).map((t) => <Field key={t.i} id={`i-t${t.i}`} value={t.n} onSave={(v) => patchSyms([s.id], { terms: { ...s.terms, [t.i]: v } })} />)}</div>
              </>
            )}
          </>
        )}
        {w && (
          <>
            <Field id="i-num" label="Numéro du fil" value={w.num ?? ''} placeholder="Automatique" onSave={(v) => { patchWires([w.id], { num: v.trim() || undefined }, true); if (v && !p.opts.nums) toast('Activez « Numéroter les fils » pour l’afficher'); }} />
            <Field id="i-sec" label="Section" value={w.section ?? ''} placeholder="Ex. 1,5 mm²" onSave={(v) => patchWires([w.id], { section: v.trim() || undefined })} />
            <h3>Section courante</h3>
            <Segmented label="Section" value={w.section ?? ''} onChange={(v) => patchWires([w.id], { section: v }, true)} options={['0,75', '1', '1,5', '2,5', '4', '6'].map((x) => ({ v: `${x} mm²`, l: x }))} />
            <p className="note">Le numéro et la section choisie s'appliquent à tout le potentiel.</p>
          </>
        )}
      </div>
    </aside>
  );
}
