import { X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { undo, useApp } from '../store/app';

/** Champ texte qui n'enregistre qu'à la validation (Entrée ou sortie du champ). */
export function Field({ label, value, onSave, placeholder, list, id, type = 'text', suffix, auto }: {
  label?: string; value: string; onSave: (v: string) => void; placeholder?: string; list?: string[]; id?: string; type?: 'text' | 'number'; suffix?: string; auto?: boolean;
}) {
  const [v, setV] = useState(value);
  const [focus, setFocus] = useState(false);
  useEffect(() => { if (!focus) setV(value); }, [value, focus]);
  const save = () => { setFocus(false); if (v !== value) onSave(v); };
  return (
    <label className="field">
      {label && <span>{label}</span>}
      <span className="in">
        <input id={id} type={type} inputMode={type === 'number' ? 'decimal' : undefined} value={v} placeholder={placeholder} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} list={list ? `${id}-l` : undefined} autoFocus={auto}
          onFocus={() => setFocus(true)} onChange={(e) => setV(e.target.value)} onBlur={save}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setV(value); e.stopPropagation(); } }} />
        {suffix && <em>{suffix}</em>}
      </span>
      {list && <datalist id={`${id}-l`}>{list.map((x) => <option key={x} value={x} />)}</datalist>}
    </label>
  );
}

export function Switch({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" className="switch" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span>{label}{hint && <small>{hint}</small>}</span><i />
    </button>
  );
}

export function Segmented<T extends string | number>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { v: T; l: ReactNode }[]; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => <button key={o.v} type="button" role="radio" aria-checked={o.v === value} onClick={() => onChange(o.v)}>{o.l}</button>)}
    </div>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="veil" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={wide ? 'modal wide' : 'modal'} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <header><h2>{title}</h2><button className="ico" onClick={onClose} aria-label="Fermer"><X size={22} /></button></header>
        <div className="body">{children}</div>
      </div>
    </div>
  );
}

export function Logo({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <rect width="48" height="48" rx="13" fill="#fff" />
      <path d="M24 7v11M24 41V30M24 30L14 17" stroke="#7d2ae8" strokeWidth="4.4" strokeLinecap="round" fill="none" />
      <circle cx="24" cy="18" r="3.2" fill="#00c4cc" /><circle cx="24" cy="30" r="3.2" fill="#00c4cc" />
    </svg>
  );
}

export function Toast() {
  const t = useApp((s) => s.toast);
  return t && <div className="toast" role="status" key={t.id}><span>{t.msg}</span>{t.undo && <button onClick={undo}>Annuler</button>}{t.actions?.map((a) => <button key={a.label} onClick={a.run}>{a.label}</button>)}</div>;
}
