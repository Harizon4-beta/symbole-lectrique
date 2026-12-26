import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { evalExpr, fmt } from '../core/expr';
import { app, type Ask, type Sel } from './app';
import { Icon } from './icons';

export function Group({ title, children, check, onCheck }: { title: string; children?: ComponentChildren; check?: boolean; onCheck?: (v: boolean) => void }) {
  return <section class="grp"><h3 onClick={onCheck && (() => onCheck(!check))}>{onCheck && <span class={'cb' + (check ? ' on' : '')} />}{title}</h3>{(check !== false) && children && <div class="grp-b">{children}</div>}</section>;
}
/** Valeur numérique : ouvre le pavé tactile ; accepte les calculs. */
export function Num({ label, value, unit = 'mm', onChange, min = 0, max, step, int, icon, strict = true }: { label: string; value: number; unit?: string; onChange: (v: number) => void; min?: number; max?: number; step?: number; int?: boolean; icon?: ComponentChildren; strict?: boolean }) {
  const st = step ?? (unit === '°' ? 5 : 1); const put = (v: number) => { v = +v.toFixed(6); if (strict && min === 0 && v <= 0) return; if (v < min || (max !== undefined && v > max)) return; onChange(v); };
  const open = (e: Event) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); app.set({ ask: { title: label, value, unit, int, min: strict && min === 0 ? 1e-9 : min, max, done: onChange, at: { x: r.right + 12, y: r.top } } }); };
  return <div class="num"><label>{icon}{label}</label><div class="num-r"><button class="st" aria-label={`Diminuer ${label}`} onClick={() => put(value - st)}>−</button><button class="val" onClick={open}>{fmt(value)}{unit && <i>{unit}</i>}</button><button class="st" aria-label={`Augmenter ${label}`} onClick={() => put(value + st)}>+</button></div></div>;
}
export function Select<T extends string>({ label, value, options, onChange }: { label?: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <label class="slct">{label && <span>{label}</span>}<select value={value} onChange={e => onChange((e.target as HTMLSelectElement).value as T)}>{options.map(([k, l]) => <option value={k} key={k}>{l}</option>)}</select></label>;
}
export function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) { return <div class="seg">{options.map(([k, l]) => <button key={k} class={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}</div>; }
export function Check({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) { return <button class="chk" role="checkbox" aria-checked={on} onClick={() => onChange(!on)}><span class={'cb' + (on ? ' on' : '')} />{label}</button>; }

export interface Picked { key: string; label: string; lost?: boolean; drop: () => void }
/** Zone de sélection : bleue quand elle attend un choix dans la vue. */
export function SelBox({ field, label, items, hint }: { field: string; label: string; items: Picked[]; hint: string }) {
  const on = app.cmd?.field === field;
  return <div class={'sbox' + (on ? ' on' : '')} onClick={() => { if (!on) app.focus(field); }}><div class="sbox-h">{label}{items.length > 1 && <em>{items.length}</em>}</div><div class="sbox-l">{items.length ? items.map(i => <div key={i.key} class={'sbox-i' + (i.lost ? ' lost' : '')}><span>{i.label}</span><button aria-label="Retirer" onClick={e => { e.stopPropagation(); i.drop(); }}>×</button></div>) : <p>{on ? hint : 'Touchez ici pour choisir'}</p>}</div></div>;
}
export const selItems = (sels: Sel[], drop: (i: number) => void): Picked[] => sels.map((s, i) => { const l = app.labelOf(s); return { key: i + l, label: l.endsWith('introuvable') ? l : sels.length > 1 && (s.k === 'edge' || s.k === 'face') ? `${l} ${i + 1}` : l, lost: l.endsWith('introuvable'), drop: () => drop(i) }; });

/** Ferme au toucher du fond, seulement si l'appui a commencé dessus. */
export const useVeil = (close: () => void) => { const dn = useRef(false); return { onPointerDown: (e: Event) => { dn.current = e.target === e.currentTarget; }, onClick: (e: Event) => { if (dn.current && e.target === e.currentTarget) close(); } }; };
/** Pavé numérique (cotes et paramètres). Le clavier physique fonctionne aussi. */
export function Pad({ ask }: { ask: Ask }) {
  const init = fmt(ask.value, 6); const [t, setT] = useState(init); const [fresh, setFresh] = useState(true); const [bad, setBad] = useState(''); const len = ask.unit === 'mm'; const ref = useRef<HTMLDivElement>(null);
  const close = () => app.set({ ask: null }); const veil = useVeil(close);
  const ok = () => { const v = evalExpr(t); if (v === null || !isFinite(v)) { setBad('Expression incorrecte'); return; } const w = ask.int ? Math.round(v) : v; if (ask.min !== undefined && w < ask.min) { setBad(ask.min <= 1e-9 && ask.min > 0 ? 'La valeur doit être positive' : `Minimum : ${fmt(ask.min)}`); return; } if (ask.max !== undefined && w > ask.max) { setBad(`Maximum : ${fmt(ask.max)}`); return; } close(); ask.done(w); };
  const key = (k: string) => { setBad(''); if (k === '⌫') { setT(fresh ? '' : t.slice(0, -1)); setFresh(false); return; } if (k === 'C') { setT(''); setFresh(false); return; } const op = '+−×÷)mcm'.includes(k); setT(fresh && !op ? k : t + k); setFresh(false); };
  useEffect(() => { const h = (e: KeyboardEvent) => { const m: Record<string, string> = { '*': '×', '/': '÷', '-': '−', '.': ',', Backspace: '⌫' }; const k = m[e.key] ?? e.key; if (e.key === 'Delete' && ask.remove) { close(); ask.remove(); } else if (e.key === 'Enter') ok(); else if (e.key === 'Escape') close(); else if (/^[0-9,+−×÷()⌫]$/.test(k) || (len && /^[cm]$/.test(k))) key(k); else return; e.preventDefault(); e.stopPropagation(); }; addEventListener('keydown', h, true); return () => removeEventListener('keydown', h, true); });
  const W = 292, H = len ? 424 : 372; const x = ask.at ? Math.min(ask.at.x, innerWidth - W - 10) : (innerWidth - W) / 2, y = ask.at ? Math.max(10, Math.min(ask.at.y - 40, innerHeight - H - 10)) : Math.max(10, (innerHeight - H) / 2); const v = evalExpr(t); const calc = /[+−×÷()mc]/.test(t.slice(1)) && v !== null;
  return <div class="veil clear" {...veil}><div class="pad" ref={ref} style={`left:${x}px;top:${y}px`} role="dialog" aria-label={ask.title}>
    <header><b>{ask.title}</b>{ask.remove && <button class="x" aria-label="Supprimer la cote" title="Supprimer la cote (Suppr)" onClick={() => { close(); ask.remove!(); }}><Icon n="trash" s={20} /></button>}<button class="x ok" aria-label="Valider" onClick={ok}><Icon n="ok" s={22} /></button><button class="x" aria-label="Annuler" onClick={close}><Icon n="cancel" s={20} /></button></header>
    <div class={'pad-v' + (fresh ? ' fresh' : '') + (bad ? ' bad' : '')}><span>{t || ' '}</span><i>{ask.unit}</i></div><div class="pad-n">{bad || ask.note || (calc ? `= ${fmt(v!, 4)} ${ask.unit}` : '\u00a0')}</div>
    <div class="keys">{['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '0', ',', '⌫', '+', '(', ')', 'C'].map(k => <button key={k} class={/[0-9,]/.test(k) ? '' : 'op'} onClick={() => key(k)}>{k}</button>)}<button class="go" onClick={ok}>OK</button>{len && ['m', 'cm'].map(k => <button key={k} class="op unit" aria-label={k === 'm' ? 'mètres' : 'centimètres'} onClick={() => key(k)}>{k}</button>)}</div>
  </div></div>;
}
export function Modal({ title, children, onClose, wide }: { title: string; children: ComponentChildren; onClose: () => void; wide?: boolean }) { return <div class="veil" {...useVeil(onClose)}><div class={'modal' + (wide ? ' wide' : '')} role="dialog" aria-label={title}><header><b>{title}</b><button class="x" aria-label="Fermer" onClick={onClose}><Icon n="cancel" s={18} /></button></header><div class="modal-b">{children}</div></div></div>; }
