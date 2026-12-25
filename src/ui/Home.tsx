import { Copy, Download, FileUp, FolderOpen, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { Format, Project } from '../model/types';
import { buildNetlist } from '../model/netlist';
import { crossRefs } from '../model/devices';
import { sheetOf } from '../model/sheet';
import { FolioContent, SheetFrame } from '../render/FolioSvg';
import { emptyProject, TEMPLATES } from '../templates';
import { createProject, duplicateProject, importProject, openProject, removeProject, renameProject, toast, useApp } from '../store/app';
import { durable } from '../store/storage';
import { projectFile, saveFile, slug } from '../export/files';
import { LIBRARY } from '../symbols/library';
import { Logo, Segmented, Toast } from './bits';
import { Install } from './Install';

const Sheet = memo(function Sheet({ p, i = 0 }: { p: Project; i?: number }) {
  const s = sheetOf(p.format), dots = useMemo(() => buildNetlist(p).dots[i], [p, i]), refs = useMemo(() => crossRefs(p), [p]);
  return <svg viewBox={`0 0 ${s.w} ${s.h}`} aria-hidden="true"><SheetFrame p={p} index={i} /><FolioContent p={p} f={p.folios[i]} dots={dots} refs={refs} /></svg>;
});

const ago = (t: number) => {
  const d = new Date(t), day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), n = Math.round((day(new Date()) - day(d)) / 864e5);
  const h = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return n === 0 ? `Aujourd'hui à ${h}` : n === 1 ? `Hier à ${h}` : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
};

function ProjectCard({ p }: { p: Project }) {
  const [menu, setMenu] = useState(false), [mode, setMode] = useState<'' | 'name' | 'del'>('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const f = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setMenu(false); };
    window.addEventListener('pointerdown', f);
    return () => window.removeEventListener('pointerdown', f);
  }, [menu]);
  const act = (fn: () => unknown) => () => { setMenu(false); fn(); };
  return (
    <div className={menu ? 'card open' : 'card'} ref={ref} data-project={p.id}>
      <button className="pic" onClick={() => openProject(p)} aria-label={`Ouvrir ${p.name}`}><Sheet p={p} /></button>
      <div className="meta">
        {mode === 'name' ? (
          <form onSubmit={(e) => { e.preventDefault(); const v = new FormData(e.currentTarget).get('n') as string; setMode(''); if (v.trim()) void renameProject(p, v.trim()); }}>
            <input id={`n-${p.id}`} name="n" autoComplete="off" autoCorrect="off" defaultValue={p.name} autoFocus onFocus={(e) => e.target.select()} aria-label="Nom du projet" onKeyDown={(e) => { if (e.key === 'Escape') setMode(''); }} /><button className="mini strong">OK</button>
          </form>
        ) : mode === 'del' ? (
          <div className="ask"><b>Supprimer ce projet ?</b><button className="mini danger" onClick={() => { void removeProject(p.id).then(() => toast('Projet supprimé')); }}>Supprimer</button><button className="mini" onClick={() => setMode('')}>Garder</button></div>
        ) : (
          <>
            <span><b>{p.name}</b><small>{ago(p.updated)}, {p.folios.length} folio{p.folios.length > 1 ? 's' : ''}</small></span>
            <button className="ico" onClick={() => setMenu(!menu)} aria-label={`Options de ${p.name}`} aria-expanded={menu}><MoreHorizontal size={22} /></button>
          </>
        )}
      </div>
      {menu && (
        <div className="menu" role="menu">
          <button onClick={act(() => setMode('name'))}><Pencil size={18} /> Renommer</button>
          <button onClick={act(() => void duplicateProject(p))}><Copy size={18} /> Dupliquer</button>
          <button onClick={act(() => void saveFile(`${slug(p.name)}.schemelec.json`, projectFile(p), 'application/json'))}><Download size={18} /> Enregistrer le fichier</button>
          <button className="danger" onClick={act(() => setMode('del'))}><Trash2 size={18} /> Supprimer</button>
        </div>
      )}
    </div>
  );
}

export function Home() {
  const projects = useApp((s) => s.projects);
  const [format, setFormat] = useState<Format>('A4');
  const file = useRef<HTMLInputElement>(null);
  const samples = useMemo(() => TEMPLATES.map((t) => ({ t, p: t.make() })), []);
  const blank = () => createProject(emptyProject(`Schéma ${projects.length + 1}`, format));
  const read = async (f?: File) => {
    if (!f) return;
    try { openProject(await importProject(await f.text())); } catch { toast("Ce fichier n'est pas un projet Schémélec."); }
  };
  return (
    <div className="home" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void read(e.dataTransfer.files[0]); }}>
      <header className="hero">
        <div className="brand"><Logo size={40} /><b>Schémélec</b><button className="ghost" onClick={() => file.current?.click()}><FileUp size={18} /> Ouvrir un fichier</button></div>
        <div className="lead">
          <div>
            <h1>Que souhaitez-vous câbler aujourd'hui ?</h1>
            <p>{LIBRARY.length} symboles électriques, électroniques, pneumatiques et hydrauliques, des fils en couleur, une simulation au doigt et l'armoire en 3D.</p>
            <div className="start">
              <button className="white" data-testid="new-project" onClick={blank}><Plus size={22} /> Nouveau schéma</button>
              <Segmented label="Format du folio" value={format} onChange={setFormat} options={[{ v: 'A4', l: 'A4' }, { v: 'A3', l: 'A3' }]} />
            </div>
          </div>
          <div className="sheets" aria-hidden="true"><Sheet p={samples[2].p} /><Sheet p={samples[0].p} i={1} /></div>
        </div>
        <input ref={file} id="import" type="file" accept=".json,application/json" hidden onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />
      </header>
      <main>
        <Install />
        {!durable && <p className="warnbar" role="alert">Ce navigateur bloque l'enregistrement. Exportez votre fichier projet avant de quitter.</p>}
        {projects.length > 0 && (
          <section><h2>Mes projets</h2><div className="cards">{projects.map((p) => <ProjectCard key={p.id} p={p} />)}</div></section>
        )}
        <section>
          <h2>Partir d'un modèle</h2>
          <div className="cards">
            {samples.map(({ t, p }) => (
              <div className="card" key={t.id}>
                <button className="pic" data-template={t.id} onClick={() => createProject(t.make(), t.folio ?? 0)} aria-label={`Créer : ${t.name}`}><Sheet p={p} i={t.folio ?? 0} /></button>
                <div className="meta"><span><b>{t.name}</b><small>{t.desc}</small></span><em>{t.tag}</em></div>
              </div>
            ))}
          </div>
        </section>
        {!projects.length && <p className="note"><FolderOpen size={16} /> Vos projets s'enregistrent automatiquement sur cet appareil et apparaîtront ici.</p>}
      </main>
      <Toast />
    </div>
  );
}
