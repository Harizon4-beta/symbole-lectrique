import { Box, Cable, CircleAlert, CircleCheck, Cpu, EthernetPort, FileImage, FileJson, FileText, LoaderCircle, Printer, Ruler, Shapes, Spline, SquareTerminal, Table, Table2, TriangleAlert, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { check, isFluid, linkHint, linkTargets, partners, settingOf } from '../model/devices';
import { LAMP_COLORS } from '../model/colors';
import type { LampColor, Mark, Project, Range, SymbolDef, SymInst } from '../model/types';
import { termPositions } from '../model/geom';
import { pipesOf } from '../model/netlist';
import { getDef } from '../symbols/registry';
import { android, handOver } from '../android';
import { programIssues } from '../plc/context';
import { adrOf, devices, isProgrammable, rangesOf } from '../plc/io';
import { openPart, programOf } from '../store/prog';
import { blobOf, bomCsv, cablesCsv, projectFile, saveFile, slug, termsCsv, wiresCsv } from '../export/files';
import { BOXES } from '../plan/boxes';
import { has3d } from '../plan/gl';
import { planOf } from '../plan/layout';
import { everyCab, titleOf } from '../plan/lists';
import { Material, See3d } from '../plan/PartPicker';
import { photos } from '../plan/photo';
import { planApi } from '../plan/PlanView';
import { planSheets } from '../plan/sheets';
import { programFiles } from '../export/program';
import { focusOn, patchFrame, patchParams, patchProject, patchSyms, patchText, patchWires, renameSym, setValue, toast, useApp } from '../store/app';
import { Field, Modal, Segmented, Switch } from './bits';

export function ExportDialog({ p, folio, onClose }: { p: Project; folio: number; onClose: () => void }) {
  const [busy, setBusy] = useState(''), view = useApp((s) => s.view), at = useApp((s) => s.plan?.at), joint = p.plan?.pdf !== false;
  const o = useMemo(() => planOf(p), [p]), cabs = everyCab(o), sheets = useMemo(() => (cabs.length ? planSheets(p, has3d()).length : 0), [p, cabs.length]), one = cabs.find((c) => c.key === at);
  const inHost = !!(globalThis as { claude?: unknown }).claude;
  const name = slug(p.name);
  const go = (id: string, fn: () => Promise<unknown>) => async () => {
    setBusy(id);
    try { await fn(); } catch { toast("L'export a échoué. Réessayez ou choisissez un autre format."); }
    setBusy('');
  };
  const lib = () => import('../export/render');
  const items = [
    { id: 'pdf', icon: FileText, t: 'PDF', d: `Dossier complet, ${p.folios.length} folio${p.folios.length > 1 ? 's' : ''}${sheets && joint ? ` et ${sheets} page${sheets > 1 ? 's' : ''} d’implantation` : ''}, vectoriel`, fn: async () => saveFile(`${name}.pdf`, await (await lib()).pdfBlob(p)) },
    { id: 'png', icon: FileImage, t: 'Image PNG', d: `Folio ${folio + 1}, haute définition`, fn: async () => saveFile(`${name}-folio-${folio + 1}.png`, await (await lib()).pngBlob(p, folio)) },
    { id: 'svg', icon: Shapes, t: 'SVG', d: `Folio ${folio + 1}, modifiable dans un logiciel de dessin`, fn: async () => saveFile(`${name}-folio-${folio + 1}.svg`, (await lib()).svgText(p, folio), 'image/svg+xml') },
    { id: 'csv', icon: Table, t: 'Nomenclature', d: 'Liste du matériel pour Excel (CSV)', fn: () => saveFile(`${name}-nomenclature.csv`, bomCsv(p), 'text/csv;charset=utf-8') },
    { id: 'json', icon: FileJson, t: 'Fichier projet', d: 'Sauvegarde à rouvrir sur une autre tablette', fn: () => saveFile(`${name}.schemelec.json`, projectFile(p), 'application/json') },
    ...(inHost ? [] : [{ id: 'print', icon: Printer, t: 'Imprimer', d: android ? 'Dossier complet, sur une imprimante reliée à la tablette' : 'Ouvre le PDF pour l’impression', fn: async () => { const b = await (await lib()).pdfBlob(p); if (android) { await (await handOver(`${name}.pdf`, b, p.format))('print'); return; } const u = URL.createObjectURL(b); if (!window.open(u, '_blank')) await saveFile(`${name}.pdf`, b); } }]),
  ];
  const csv = 'text/csv;charset=utf-8', shot = at === undefined ? undefined : planApi.current?.shot;
  const plans = !cabs.length ? [] : [
    ...(has3d() ? [{ id: 'vue', icon: Box, t: 'Image 3D', d: shot ? 'La vue affichée, en haute définition (PNG)' : 'Vue d’ensemble, en haute définition (PNG)', fn: async () => { const url = shot ? shot() : (await photos(p, [{ at: '', w: 2400, h: 1500 }], 'image/png')).get(''); if (!url) throw new Error('3D'); await saveFile(`${name}-vue-3d.png`, blobOf(url)); } }] : []),
    { id: 'plans', icon: FileText, t: 'Plans d’implantation', d: `Vues cotées, perçages, câbles et borniers, ${sheets} page${sheets > 1 ? 's' : ''} (PDF)`, fn: async () => saveFile(`${name}-implantation.pdf`, await (await lib()).pdfBlob(p, true)) },
    { id: 'cote', icon: Ruler, t: 'Plan coté à l’échelle 1', d: `${one ? titleOf(one) : 'Élévation de l’ensemble'}, pour un logiciel de dessin (SVG)`, fn: async () => saveFile(`${name}-plan${one ? `-${slug(one.tag || one.title)}` : ''}.svg`, (await lib()).planSvg(p, at ?? ''), 'image/svg+xml') },
    ...(o.cabs.some((c) => c.strands.some((s) => !s.cable)) ? [{ id: 'fils', icon: Spline, t: 'Liste des fils', d: 'Couleur, section, longueur, départ et arrivée (CSV)', fn: async () => saveFile(`${name}-fils.csv`, wiresCsv(p), csv) }] : []),
    ...(o.links.cables.length ? [{ id: 'cables', icon: Cable, t: 'Carnet de câbles', d: 'Composition, presse-étoupes et conducteurs (CSV)', fn: async () => saveFile(`${name}-cables.csv`, cablesCsv(p), csv) }] : []),
    ...(o.cabs.some((c) => c.items.some((i) => i.look === 'term')) ? [{ id: 'bornes', icon: EthernetPort, t: 'Borniers', d: 'Raccordement de chaque borne (CSV)', fn: async () => saveFile(`${name}-borniers.csv`, termsCsv(p), csv) }] : []),
  ];
  // Le programme affiché passe devant le schéma.
  const progs = useMemo(() => programFiles(p).sort((a, b) => Number(b.prog === view?.prog) - Number(a.prog === view?.prog)), [p, view]);
  const button = (id: string, Icon: typeof FileText, t: string, d: string, onClick: () => void, bad = false) => (
    <button key={id} data-export={id.replace(/-.*/, '')} className={bad ? 'bad' : undefined} disabled={!!busy} onClick={onClick}>
      {busy === id ? <LoaderCircle className="turn" size={26} /> : <Icon size={26} />}<span><b>{t}</b><small>{d}</small></span>
    </button>
  );
  const sheet = <div key="s"><div className="exports">{items.map((x) => button(x.id, x.icon, x.t, x.d, go(x.id, x.fn)))}</div>{sheets > 0 && <Switch on={joint} label="Joindre l’implantation au dossier PDF" hint="Vue 3D, plans cotés, câbles et borniers" onChange={(on) => patchProject({ plan: { ...p.plan, pdf: on ? undefined : false } })} />}</div>;
  const place = <div className="exports" key="i">{plans.map((x) => button(x.id, x.icon, x.t, x.d, go(x.id, x.fn)))}</div>;
  const code = <div className="exports" key="p">{progs.map((x) => button(x.id, !x.text ? CircleAlert : x.id.startsWith('var') ? Table2 : Cpu, x.t, x.d, x.text ? go(x.id, async () => saveFile(x.name, x.text!(), x.type)) : () => openPart(x.prog, x.at.part, x.at.id), !x.text))}</div>;
  const title = (t: string) => <h3 key={t} className="ex-t">{t}</h3>, many = new Set(progs.map((x) => x.prog)).size > 1 ? 'Programmes' : 'Programme';
  return (
    <Modal title="Exporter" onClose={onClose}>
      {!progs.length && !plans.length ? sheet : [['Schéma', sheet, 1] as const, ...(plans.length ? [['Implantation', place, at !== undefined ? 0 : 2] as const] : []), ...(progs.length ? [[many, code, view ? 0 : 3] as const] : [])].sort((a, b) => a[2] - b[2]).flatMap(([t, e]) => [title(t), e])}
    </Modal>
  );
}

export function CheckDialog({ p, onClose }: { p: Project; onClose: () => void }) {
  // Les erreurs du schéma, puis celles des programmes ; ensuite, ce qui mérite un coup d'œil.
  const list = useMemo(() => [...check(p).map((i) => ({ ...i, at: `Folio ${i.folio + 1}`, go: () => focusOn(i.folio, i.ids) })), ...programIssues(p).map((i) => ({ ...i, at: i.where, go: () => openPart(i.prog, i.part, i.id || undefined) }))].sort((a, b) => Number(b.level === 'error') - Number(a.level === 'error')), [p]);
  const err = list.filter((i) => i.level === 'error').length, warn = list.length - err;
  return (
    <Modal title="Vérification" onClose={onClose}>
      {!list.length ? <div className="ok-box"><CircleCheck size={44} /><b>Aucun défaut détecté</b><p>Les bornes sont raccordées, les repères sont uniques{p.progs?.length ? ', chaque contact a sa bobine et les programmes sont complets' : ' et chaque contact a sa bobine'}.</p></div> : (
        <>
          <p className="note">{err > 0 && `${err} erreur${err > 1 ? 's' : ''}`}{err > 0 && warn > 0 && ' et '}{warn > 0 && `${warn} point${warn > 1 ? 's' : ''} à vérifier`}. Touchez une ligne pour voir l'endroit concerné.</p>
          <ul className="issues">
            {list.map((i, n) => <li key={n}><button className={i.level} onClick={i.go}>{i.level === 'error' ? <CircleAlert size={20} /> : <TriangleAlert size={20} />}<span>{i.msg}</span><em>{i.at}</em></button></li>)}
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
    ['Continuer un circuit sur un autre folio', 'Posez un « Renvoi de folio : départ » au bout du fil, puis touchez « Créer l’arrivée ». Chacun affiche où se trouve l’autre (folio, colonne, ligne) et y conduit, même dans le dossier PDF.'],
    ['Voir l’armoire en 3D', 'Touchez « Vue 3D ». Un doigt tourne autour, deux doigts déplacent et zooment. Touchez un appareil, un fil ou un câble pour ouvrir sa fiche. « Plan coté » donne les mêmes coffrets de face, avec leurs cotes et leurs perçages.'],
    ['Déporter un pupitre ou un coffret', 'Panneau « Texte » : choisissez pupitre, boîte à boutons, boîte de jonction, coffret électrique, pneumatique ou centrale hydraulique, puis tracez son contour sur le folio. Ce qu’il entoure passe dans ce coffret, avec son câble de liaison. Deux cadres de même nom forment un seul coffret.'],
    ['Choisir une marque et une référence', 'Dans les propriétés d’un appareil, rubrique « Matériel » : marque, gamme et calibre donnent la référence. Vous pouvez aussi la saisir. Contacts auxiliaires et verrouillage mécanique entre deux contacteurs s’ajoutent d’eux-mêmes. « Matériel », dans la barre de gauche, propose Schneider ou Legrand pour tout le projet.'],
    ['Choisir ses borniers', 'Dessinez les bornes sur le folio : l’armoire reprend leur repère et leur ordre, avec le numéro de fil de chaque côté. Sans borne dessinée, une borne est ajoutée pour chaque conducteur qui sort du coffret.'],
    ['Contrôler le câblage de l’armoire', '« Normes », dans la vue 3D, liste ce qui est à corriger et ce qui est conforme. Ces contrôles sont indicatifs : ils ne remplacent pas les normes ni l’avis d’une personne compétente.'],
    ['Préparer le montage', 'Dans « Exporter » : plans d’implantation, plan de perçage à l’échelle 1, listes des fils à couper, des câbles et des bornes. Les longueurs des câbles hors des coffrets se relèvent sur place.'],
    ['Se déplacer', 'Un doigt dans le vide pour faire glisser le folio, deux doigts pour zoomer.'],
    ['Sélectionner plusieurs éléments', 'Appui long sur un élément puis touchez les autres, ou outil Zone.'],
    ['Simuler', 'Touchez les boutons, capteurs et disjoncteurs. Un poussoir reste actif tant que le doigt est posé.'],
    ['Relier un circuit d’air ou d’huile au schéma électrique', 'Donnez le même repère à la bobine YV1 et à son distributeur, au capteur B1 et à son vérin, au moteur M1 et à sa pompe : ils fonctionnent ensemble pendant la simulation. Sans schéma électrique, touchez le distributeur pour l’actionner.'],
    ['Simuler une carte Arduino ou ESP32', 'Écrivez son croquis : écrans, capteurs, moteurs et clavier réagissent sur le folio. Sans programme, touchez une broche raccordée pour la mettre à 1, puis à 0. L’ordre des broches des modules change selon les fabricants : fiez-vous à leur nom.'],
    ['Programmer un automate ou une carte', 'Panneau « Programme » : choisissez l’appareil, puis Ladder, GRAFCET ou code Arduino. Le bouton aux deux volets montre le programme à côté du schéma, et la simulation les fait vivre ensemble.'],
    ['Ladder et GRAFCET', 'Touchez un « + » pour ajouter un contact, une bobine, une étape ou une transition ; touchez un élément pour le régler. Les variables portent les repères du schéma.'],
    ['Croquis Arduino', 'Il part du câblage de la carte. « Insérer » ajoute écrans, capteurs et moteurs avec leurs broches ; les mots proposés au-dessus du clavier évitent les fautes de frappe. En simulation, le moniteur série et les variables s’affichent à côté du code.'],
    ['Passer le programme dans TIA Portal', 'Exportez les variables et la source SCL. Dans TIA Portal, importez d’abord la table de variables, ajoutez la source dans « Fichiers sources externes », puis « Générer des blocs à partir de la source ».'],
    ['Charger une carte', 'Exportez le croquis (.ino), ouvrez-le dans l’IDE Arduino et installez les bibliothèques citées en haut du fichier.'],
    ['Barrière immatérielle et module Preventa', 'L’émetteur et le récepteur portent le même repère. En simulation, touchez l’un des deux pour couper le faisceau. La simulation ne valide pas une fonction de sécurité : suivez la notice du fabricant.'],
  ];
  const keys: [string, string][] = [['Annuler, rétablir', 'Ctrl Z, Ctrl Y'], ['Copier, coller, dupliquer', 'Ctrl C, Ctrl V, Ctrl D'], ['Pivoter', 'R'], ['Fil, sélection', 'W, V'], ['Supprimer', 'Suppr'], ['Simuler', 'Espace']];
  return (
    <Modal title="Aide" onClose={onClose} wide>
      <dl className="help">{rows.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
      <h3>Avec un clavier</h3>
      <dl className="keys">{keys.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
      <p className="note" data-testid="version">Schémélec, version {__VERSION__}</p>
    </Modal>
  );
}

/** Exemple de valeur, selon l'appareil. */
const example = (d?: SymbolDef) => (d?.defaults?.bar ? `Ex. ${String(d.defaults.bar).replace('.', ',')} bar` : d?.sim?.fluid?.cyl ? 'Ex. Ø 32, course 100' : d && isFluid(d) ? 'Ex. G 1/4' : d?.sim?.ohm ? 'Ex. 4,7 kΩ' : 'Ex. 10 A courbe C');

/** Saisie rapide du repère, en haut de l'écran pour rester visible au-dessus du clavier. */
export function RenameCard() {
  const id = useApp((s) => s.rename), p = useApp((s) => s.project)!, folio = p.folios[useApp((s) => s.folio)];
  const s = folio.syms.find((x) => x.id === id), t = folio.texts.find((x) => x.id === id), r = folio.frames.find((x) => x.id === id);
  if (!id || (!s && !t && !r)) return null;
  const def = s && getDef(p, s.def), targets = def ? linkTargets(p, def) : [];
  return <RenameForm key={id} id={id} tag={s?.tag ?? t?.s ?? r!.label} label={s?.label ?? ''} value={s?.value ?? ''} kind={s ? 'sym' : t ? 'text' : 'frame'} name={def?.name ?? (t ? 'Texte' : r!.box ? BOXES[r!.box].name : 'Cadre')} targets={targets} eg={example(def)} organs={def?.marks ?? []} marks={(def?.marks ?? []).map((_, i) => s?.params?.marks?.[i] ?? '')} />;
}
function RenameForm({ id, tag, label, value, kind, name, targets, eg, organs, marks }: { id: string; tag: string; label: string; value: string; kind: 'sym' | 'text' | 'frame'; name: string; targets: string[]; eg: string; organs: Mark[]; marks: string[] }) {
  const [v, setV] = useState({ tag, label, value, marks });
  const close = () => useApp.setState({ rename: null });
  const ok = (t = v.tag) => {
    if (kind === 'text') { if (t.trim()) patchText(id, { s: t }); }
    else if (kind === 'frame') patchFrame(id, { label: t });
    else {
      if (v.label !== label || v.value !== value) setValue(id, v.value, { label: v.label.trim() || undefined });
      renameSym(id, t);
      v.marks.forEach((m, i) => { if (m.trim() !== marks[i]) renameSym(id, m, i); });
    }
    close();
  };
  return (
    <form className="rename" onSubmit={(e) => { e.preventDefault(); ok(); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
      <header><b>{name}</b><button type="button" className="ico" onClick={close} aria-label="Fermer"><X size={20} /></button></header>
      <div className="r-row">
        <label className="field main"><span>{kind === 'sym' ? 'Repère' : 'Texte'}</span><span className="in"><input id="rn-tag" value={v.tag} autoFocus autoComplete="off" autoCorrect="off" autoCapitalize={kind === 'sym' ? 'characters' : 'sentences'} spellCheck={false} onFocus={(e) => e.target.select()} onChange={(e) => setV({ ...v, tag: e.target.value })} /></span></label>
        {kind === 'sym' && <>
          <label className="field"><span>Désignation</span><span className="in"><input id="rn-label" value={v.label} placeholder="Ex. Marche convoyeur" autoComplete="off" autoCorrect="off" onChange={(e) => setV({ ...v, label: e.target.value })} /></span></label>
          <label className="field"><span>Calibre ou valeur</span><span className="in"><input id="rn-value" value={v.value} placeholder={eg} autoComplete="off" autoCorrect="off" onChange={(e) => setV({ ...v, value: e.target.value })} /></span></label>
        </>}
        {organs.length > 0 && <i className="brk" />}
        {organs.map((o, i) => <label key={i} className="field organ"><span>{o.name}</span><span className="in"><input id={`rn-m${i}`} value={v.marks[i]} autoComplete="off" autoCorrect="off" autoCapitalize="characters" spellCheck={false} onFocus={(e) => e.target.select()} onChange={(e) => setV({ ...v, marks: v.marks.map((m, j) => (j === i ? e.target.value : m)) })} /></span></label>)}
        <button className="primary" type="submit" data-testid="rename-ok">Valider</button>
      </div>
      {targets.length > 0 && <div className="r-links"><span>Rattacher à</span>{targets.map((x) => <button type="button" key={x} className={x === v.tag ? 'chip on' : 'chip'} onClick={() => ok(x)}>{x}</button>)}</div>}
    </form>
  );
}

const RANGES: { v: Range; l: string }[] = [{ v: 'U', l: '±10 V' }, { v: 'I', l: '0-20 mA' }, { v: 'I4', l: '4-20 mA' }];
/** Module d'automate : adresses, gammes des voies analogiques et unité centrale. */
function PlcFields({ p, s, def }: { p: Project; s: SymInst; def: SymbolDef }) {
  const par = def.params ?? [], heads = devices(p).filter((d) => d.head && d.kind !== 'board'), mine = heads.find((d) => d.syms.some((x) => x.s.id === s.id));
  const word = !!def.sim!.plc!.ai || !!def.sim!.plc!.aq;
  const save = (v: string) => {
    const n = Number(v.trim());
    if (/^\d+$/.test(v.trim()) && n < 1024) patchParams(s.id, { adr: n }); else toast('Adresse à saisir en chiffres, de 0 à 1023');
  };
  return (
    <>
      <Field id="i-adr" label={word ? 'Adresse du premier mot' : 'Adresse du premier octet'} value={String(adrOf({ s, def }))} onSave={save} />
      <p className="note" data-testid="ranges">{rangesOf(s, def).join(', ')}</p>
      {(['ai', 'aq'] as const).filter((k) => par.includes(k)).map((k) => (
        <div key={k} className="field"><span>{k === 'ai' ? 'Entrées analogiques' : 'Sorties analogiques'}</span><Segmented label={k === 'ai' ? 'Entrées analogiques' : 'Sorties analogiques'} value={s.params?.[k] ?? def.defaults?.[k] ?? 'U'} onChange={(v) => patchParams(s.id, { [k]: v })} options={RANGES} /></div>
      ))}
      {heads.length > 1 && <div className="field"><span>Rattaché à</span><div className="chips">{heads.map((d) => <button key={d.head!.s.id} className={d === mine ? 'chip on' : 'chip'} aria-pressed={d === mine} onClick={() => patchParams(s.id, { cpu: d.tag })}>{d.tag || d.name}</button>)}</div></div>}
    </>
  );
}

/** Fiche complète d'un appareil ou d'un fil. */
export function Inspector() {
  const p = useApp((s) => s.project)!, folio = p.folios[useApp((s) => s.folio)], sel = useApp((s) => s.sel);
  const s = sel.length === 1 ? folio.syms.find((x) => x.id === sel[0]) : undefined, w = sel.length === 1 ? folio.wires.find((x) => x.id === sel[0]) : undefined;
  const close = () => useApp.setState({ inspector: false });
  if (!s && !w) return null;
  const def = s && getDef(p, s.def), par = def?.params ?? [];
  const pipe = !!w && pipesOf((id) => getDef(p, id), folio).has(w.id);
  const num = (v: string) => { const n = Number(v.replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : undefined; };
  return (
    <aside className="inspector" aria-label="Propriétés">
      <header><h2>{def?.name ?? (pipe ? 'Conduite' : 'Fil')}</h2><button className="ico" onClick={close} aria-label="Fermer"><X size={20} /></button></header>
      <div className="body">
        {s && def && (
          <>
            <Field id="i-tag" label="Repère" value={s.tag} onSave={(v) => renameSym(s.id, v)} />
            <Field id="i-label" label="Désignation" value={s.label ?? ''} placeholder="Ex. Marche convoyeur" onSave={(v) => patchSyms([s.id], { label: v.trim() || undefined })} />
            <Field id="i-value" label="Calibre ou valeur" value={s.value ?? ''} placeholder={example(def)} onSave={(v) => setValue(s.id, v)} />
            <Field id="i-ref" label="Référence fabricant" value={s.ref ?? ''} placeholder={def.ref ?? (isFluid(def) ? 'Référence du catalogue' : 'Ex. LC1D09B7')} onSave={(v) => patchSyms([s.id], { ref: v.trim() || undefined })} />
            <Material s={s} />
            <See3d s={s} />
            {def.marks && <h3>Repères des organes</h3>}
            {def.marks?.map((m, i) => {
              const marks = s.params?.marks ?? [], now = marks[i] ?? '', free = partners(p, m.pre).filter((x) => !marks.includes(x)).slice(0, 6);
              return (
                <div key={i} className="mark">
                  <Field id={`i-m${i}`} label={m.name} value={now} onSave={(v) => renameSym(s.id, v, i)} />
                  {free.length > 0 && <div className="chips">{free.map((x) => <button key={x} className="chip" onClick={() => renameSym(s.id, x, i)}>{x}</button>)}</div>}
                </div>
              );
            })}
            {isProgrammable(def) && <button className="secondary" onClick={() => programOf(s.id)}><SquareTerminal size={19} />Programmer</button>}
            {linkHint(def) && <p className="note">{linkHint(def)}</p>}
            {def.note && <div className="notes">{def.note.split('\n').map((l) => <p className="note" key={l}>{l}</p>)}</div>}
            {par.includes('edge') && (
              <div className="field"><span>Départ</span><Segmented label="Départ" value={(s.params?.edge ?? def.defaults?.edge) ? 'edge' : 'now'} onChange={(v) => patchParams(s.id, { edge: v === 'edge' || undefined })} options={[{ v: 'now', l: 'Immédiat' }, { v: 'edge', l: 'Au relâchement' }]} /></div>
            )}
            {par.includes('bar') && <Field id="i-bar" suffix="bar" label={def.sim?.fluid?.src ? 'Pression fournie' : def.sim?.fluid?.read?.sw ? 'Seuil du contact' : def.sim?.fluid?.read ? 'Pleine échelle' : 'Pression réglée'} value={String(s.params?.bar ?? def.defaults!.bar).replace('.', ',')} onSave={(v) => { const set = settingOf(def, v); if (set) patchParams(s.id, set); else toast('Pression à saisir en bar, par exemple 6 ou 4,5'); }} />}
            {par.includes('adr') && <PlcFields p={p} s={s} def={def} />}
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
                <h3>{isFluid(def) ? 'Repères des orifices' : 'Repères de bornes'}</h3>
                <div className="terms">{termPositions(def, s).map((t) => <Field key={t.i} id={`i-t${t.i}`} value={t.n} onSave={(v) => patchSyms([s.id], { terms: { ...s.terms, [t.i]: v } })} />)}</div>
              </>
            )}
          </>
        )}
        {w && (
          <>
            {pipe && <Switch on={!!w.dash} onChange={(v) => patchWires([w.id], { dash: v || undefined })} label="Pilotage ou drain" hint="Trait interrompu" />}
            <Field id="i-num" label={pipe ? 'Numéro de la conduite' : 'Numéro du fil'} value={w.num ?? ''} placeholder={pipe ? 'Aucun' : 'Automatique'} onSave={(v) => { patchWires([w.id], { num: v.trim() || undefined }, true); if (v && !p.opts.nums) toast('Activez « Numéroter les fils » pour l’afficher'); }} />
            <Field id="i-sec" label={pipe ? 'Tuyau' : 'Section'} value={w.section ?? ''} placeholder={pipe ? 'Ex. Ø 8 mm' : 'Ex. 1,5 mm²'} onSave={(v) => patchWires([w.id], { section: v.trim() || undefined })} />
            <h3>{pipe ? 'Diamètre extérieur courant (mm)' : 'Section courante'}</h3>
            <Segmented label={pipe ? 'Diamètre' : 'Section'} value={w.section ?? ''} onChange={(v) => patchWires([w.id], { section: v }, true)} options={pipe ? ['4', '6', '8', '10', '12', '16'].map((x) => ({ v: `Ø ${x} mm`, l: x })) : ['0,75', '1', '1,5', '2,5', '4', '6'].map((x) => ({ v: `${x} mm²`, l: x }))} />
            <p className="note">{pipe ? "Le numéro et le diamètre choisi s'appliquent à toute la conduite." : "Le numéro et la section choisie s'appliquent à tout le potentiel."}</p>
          </>
        )}
      </div>
    </aside>
  );
}
