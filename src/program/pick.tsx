import { Delete, Keyboard, Plus, Search, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { freeMemory } from '../plc/cite';
import { address, duration, durText, isWord, kindOf, nameOf, normal, parseCond, parseNum, shown, zoneOf } from '../plc/expr';
import { goodName } from '../plc/io';
import { CALC, COMPARE, type Want } from '../plc/ladder';
import { ARI, SIGNS } from '../plc/layout';
import { Field, Segmented } from '../ui/bits';
import { patchVar } from '../store/prog';
import { choices, type Choice, type Ctx } from './context';

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Une adresse convient-elle à un champ ? */
export function suits(a: string, want: Want): boolean {
  const z = zoneOf(a), k = kindOf(a, want !== 'bit' && want !== 'coil' && want !== 'cond');
  if (want === 'bit' || want === 'cond') return k === 'bool';
  if (want === 'coil') return k === 'bool' && (z === 'Q' || z === 'M' || z === 'pin');
  if (want === 'num') return k !== 'bool';
  return want === 'dest' && ((isWord(a) && z !== 'I') || z === 'pin' || /^C\d+$/.test(a));
}

/** Choix d'une variable : celles du câblage d'abord, sinon une adresse tapée ou une nouvelle mémoire. */
export function VarList({ ctx, want, value, onPick }: { ctx: Ctx; want: Want; value?: string; /** `n` : nom d'une mémoire que l'on vient de créer */ onPick: (a: string, n?: string) => void }) {
  const [q, setQ] = useState(''), [fresh, setFresh] = useState(false), groups = useMemo(() => choices(ctx, want), [ctx, want]);
  const words = plain(q).split(/\s+/).filter(Boolean), hit = (x: Choice) => { const t = plain(`${x.n ?? ''} ${x.a} ${x.c ?? ''}`); return words.every((w) => t.includes(w)); };
  const list = words.length ? groups.map((g) => ({ ...g, list: g.list.filter(hit) })).filter((g) => g.list.length) : groups;
  const typed = address(q.replace(/\s/g, '')), direct = typed && suits(typed, want) && !groups.some((g) => g.list.some((x) => x.a === typed)) ? typed : undefined;
  const name = goodName(q), can = !!q.trim() && !typed && !ctx.names.find(name), num = want === 'num' || want === 'dest';
  const make = (kind: 'bit' | 'int' | 'real', n?: string) => onPick(freeMemory(kind, [...ctx.cites.keys(), ...Object.keys(ctx.prog.vars)]), n);
  return (
    <div className="vlist">
      <label className="search"><Search size={19} /><input type="search" value={q} placeholder="Nom ou adresse" aria-label="Chercher une variable" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); const f = list[0]?.list[0]; if (direct) onPick(direct); else if (f) onPick(f.a); }} />{q && <button type="button" onClick={() => setQ('')} aria-label="Effacer"><X size={18} /></button>}</label>
      {direct && <button className="vrow new" data-var={direct} onClick={() => onPick(direct)}><span><b>Utiliser {direct}</b></span></button>}
      {can && !num && <button className="vrow new" onClick={() => make('bit', name)}><span><b>Créer la mémoire « {name} »</b></span></button>}
      {can && num && <div className="two"><button className="vrow new" onClick={() => make('int', name)}><span><b>« {name} »</b><small>Nombre entier</small></span></button><button className="vrow new" onClick={() => make('real', name)}><span><b>« {name} »</b><small>Nombre décimal</small></span></button></div>}
      {list.map((g) => (
        <section key={g.name}>
          <h3>{g.name}</h3>
          {g.list.map((x) => (
            <button key={x.a} className={x.a === value ? 'vrow on' : 'vrow'} data-var={x.a} onClick={() => onPick(x.a)}>
              <span><b>{x.n ?? x.a}</b>{(x.c || x.nc) && <small>{x.c}{x.nc && `${x.c ? '. ' : ''}Contact NF : à 1 au repos`}</small>}</span>{x.n && <em>{x.a}</em>}
            </button>
          ))}
        </section>
      ))}
      {!list.length && !direct && !can && <p className="empty">Aucune variable ne correspond.</p>}
      {!words.length && (want === 'bit' || want === 'cond' || want === 'coil') && <button className="vrow new" data-testid="new-mem" onClick={() => make('bit')}><Plus size={18} /><span><b>Nouvelle mémoire</b><small>Tapez son nom ci-dessus pour la nommer</small></span></button>}
      {!words.length && num && (fresh
        ? <div className="two"><button className="mini" onClick={() => make('int')}>Entier</button><button className="mini" onClick={() => make('real')}>Décimal</button></div>
        : <button className="vrow new" data-testid="new-word" onClick={() => setFresh(true)}><Plus size={18} /><span><b>Nouveau mot</b><small>Nombre entier ou décimal gardé en mémoire</small></span></button>)}
    </div>
  );
}

/** Durée : valeurs courantes, ou saisie libre. Un nombre seul compte des secondes. */
export function DurField({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [err, setErr] = useState(''), quick = [500, 1000, 2000, 3000, 5000, 10000, 30000, 60000], now = duration(value);
  const save = (s: string) => {
    const t = s.trim(), v = /^\d+([.,]\d+)?$/.test(t) ? duration(`${t}s`) : duration(t);
    if (v === undefined) { setErr(t ? 'Durée attendue, par exemple 2,5s ou 1min30s' : ''); return; }
    setErr(''); onSave(durText(v));
  };
  return (
    <>
      <div className="chips quick">{quick.map((d) => <button key={d} className={d === now ? 'chip on' : 'chip'} data-dur={d} onClick={() => save(durText(d))}>{durText(d)}</button>)}</div>
      <Field id="dur" label="Autre durée" value={value} placeholder="Ex. 2,5s" onSave={save} />
      {err && <p className="err">{err}</p>}
    </>
  );
}

/** Nombre : une valeur, un calcul ou une variable. */
export function NumField({ ctx, value, onSave }: { ctx: Ctx; value: string; onSave: (v: string, n?: string, a?: string) => void }) {
  const [mode, setMode] = useState<'val' | 'var'>(value && !/^-?[\d.,]+$/.test(value.trim()) ? 'var' : value ? 'val' : 'var'), [err, setErr] = useState('');
  const save = (s: string) => { const r = parseNum(s, ctx.names); if (s.trim() && !r.x) { setErr(r.err ?? 'Nombre attendu'); return; } setErr(''); onSave(normal(s, ctx.names, parseNum)); };
  return (
    <>
      <Segmented label="Nature" value={mode} onChange={setMode} options={[{ v: 'var', l: 'Variable' }, { v: 'val', l: 'Valeur' }]} />
      {mode === 'val' ? <div className="gap-t"><Field id="num" label="Nombre ou calcul" value={shown(value, ctx.names, parseNum)} placeholder="Ex. 10, 2,5 ou C1 + 1" onSave={save} auto />{err && <p className="err">{err}</p>}</div>
        : <div className="gap-t"><VarList ctx={ctx} want="num" value={value} onPick={(a, n) => onSave(a, n, a)} /></div>}
    </>
  );
}
export function OpField({ want, value, onSave }: { want: 'cmp' | 'ari'; value: string; onSave: (v: string) => void }) {
  const text: Record<string, string> = { '=': 'égal à', '<>': 'différent de', '>': 'supérieur à', '>=': 'supérieur ou égal', '<': 'inférieur à', '<=': 'inférieur ou égal', '+': 'plus', '-': 'moins', '*': 'fois', '/': 'divisé par', mod: 'reste de la division' };
  return <div className="opsel">{(want === 'cmp' ? COMPARE : CALC).map((o) => <button key={o} className={o === value ? 'chip on' : 'chip'} data-op={o} onClick={() => onSave(o)}><b>{want === 'cmp' ? SIGNS[o] : ARI[o]}</b>{text[o]}</button>)}</div>;
}

/** Condition : réceptivité, condition d'une action. Elle se compose au doigt, sans clavier, ou se tape. */
export function CondField({ ctx, value, onSave, label, hint }: { ctx: Ctx; value: string; onSave: (v: string) => void; label: string; hint?: string }) {
  const text = shown(value, ctx.names), [v, setV] = useState(text), [keys, setKeys] = useState(false), [pad, setPad] = useState<'var' | 'time' | 'num'>('var');
  /** `at` : où remettre le curseur ; `used` : le curseur a été placé. */
  const box = useRef<HTMLTextAreaElement>(null), at = useRef<number | null>(text.length), used = useRef(false), sent = useRef(value), last = useRef({ v, onSave });
  last.current = { v, onSave };
  useEffect(() => { if (value !== sent.current) { sent.current = value; setV(shown(value, ctx.names)); } }, [value, ctx.names]);
  const p = parseCond(v, ctx.names);
  const save = (s: string) => { const n = normal(s, ctx.names); if (n !== sent.current) { sent.current = n; last.current.onSave(n); } };
  // Fermé sans valider : ce qui est écrit est gardé.
  const names = useRef(ctx.names);
  names.current = ctx.names;
  useEffect(() => () => { const n = normal(last.current.v, names.current); if (n !== sent.current) last.current.onSave(n); }, []);
  useLayoutEffect(() => { const b = box.current; if (b && at.current !== null) { b.focus({ preventScroll: true }); b.setSelectionRange(at.current, at.current); at.current = null; used.current = true; } if (b) { b.style.height = '0'; b.style.height = `${b.scrollHeight + 4}px`; } }, [v]);
  /** Écrit à l'endroit du curseur. Deux variables à la suite sont reliées par un ET. */
  const put = (s: string, kind: 'var' | 'op' | 'open' | 'close') => {
    const b = box.current!, i = used.current ? b.selectionStart : v.length, j = used.current ? b.selectionEnd : i, pre = v.slice(0, i), post = v.slice(j);
    const need = (kind === 'var' || kind === 'open') && /[\p{L}\d_)\]]\s*$/u.test(pre) && !/(?:^|[^\p{L}\d_])(ET|OU|NON)\s*$/iu.test(pre) && !/\/\s*$/.test(pre);
    const head = need ? `${pre.trimEnd()} . ` : kind === 'op' ? `${pre.trimEnd()} ` : pre, t = head + s + (kind === 'op' ? ' ' : '');
    write(t + (kind === 'op' ? post.trimStart() : post), t.length);
  };
  /** Ce qui se lit est enregistré aussitôt : le dessin suit. */
  const write = (s: string, i: number) => { at.current = i; setV(s); if (!s.trim() || parseCond(s, ctx.names).x) save(s); };
  const back = () => {
    const b = box.current!, j = used.current ? b.selectionEnd : v.length, i = used.current ? b.selectionStart : j, pre = i < j ? v.slice(0, i) : v.slice(0, j).replace(/([\p{L}\d_.]+|[^\p{L}\d_\s]|\s)\s*$/u, '').replace(/\s+$/, (m) => (m ? ' ' : ''));
    write(pre + v.slice(j), pre.length);
  };
  const OP: [string, string, 'op' | 'open' | 'close' | 'var', string][] = [['ET', '.', 'op', 'ET'], ['OU', '+', 'op', 'OU'], ['NON', '/', 'open', 'NON'], ['(', '(', 'open', 'Parenthèse'], [')', ')', 'close', 'Fermer la parenthèse'], ['↑', '↑', 'open', 'Front montant'], ['↓', '↓', 'open', 'Front descendant']];
  return (
    <div className="cond" onPointerDown={(e) => { if ((e.target as HTMLElement).closest('button')) e.preventDefault(); }}>
      <label className="field"><span>{label}</span><span className="in"><textarea ref={box} rows={1} value={v} data-testid="cond" onFocus={() => { used.current = true; }} inputMode={keys ? 'text' : 'none'} placeholder="Ex. S1 . S2" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
        onChange={(e) => setV(e.target.value.replace(/\n/g, ' '))} onBlur={() => save(v)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(v); } }} />
        <button type="button" className={keys ? 'ico on' : 'ico'} onClick={() => { setKeys(!keys); setTimeout(() => { box.current?.blur(); box.current?.focus(); }, 30); }} aria-label="Clavier" title="Clavier" aria-pressed={keys}><Keyboard size={20} /></button></span></label>
      {v.trim() ? p.err && <p className="err">{p.err}</p> : hint && <p className="note">{hint}</p>}
      <div className="opbar">
        {OP.map(([l, s, k, t]) => <button key={l} data-key={s} title={t} aria-label={t} onClick={() => put(s, k)}>{l}</button>)}
        <button title="Effacer" aria-label="Effacer" data-key="back" onClick={back}><Delete size={19} /></button>
      </div>
      <Segmented label="À insérer" value={pad} onChange={setPad} options={[{ v: 'var', l: 'Variable' }, { v: 'time', l: 'Durée' }, { v: 'num', l: 'Comparer' }]} />
      <div className="gap-t">
        {pad === 'var' ? <VarList ctx={ctx} want="cond" onPick={(a, n) => { if (n) patchVar(ctx.prog.id, a, { n }); put(n ?? nameOf(a, ctx.names), 'var'); }} />
          : pad === 'time' ? <TimePad ctx={ctx} onPick={(s) => { put(s, 'var'); setPad('var'); }} /> : <CmpPad ctx={ctx} onPick={(s) => { put(s, 'var'); setPad('var'); }} />}
      </div>
    </div>
  );
}
/** « 3s/X2 » : 3 secondes après l'activation de l'étape 2. */
function TimePad({ ctx, onPick }: { ctx: Ctx; onPick: (s: string) => void }) {
  const l = choices(ctx, 'bit').find((g) => g.name === 'Étapes')?.list ?? [], [x, setX] = useState(l[0]?.a ?? ''), [d, setD] = useState('3s');
  return (
    <>
      <p className="note">Vrai quand l’étape est active depuis cette durée.</p>
      <div className="chips quick">{l.map((s) => <button key={s.a} className={s.a === x ? 'chip on' : 'chip'} onClick={() => setX(s.a)}>{s.a}</button>)}</div>
      <DurField value={d} onSave={setD} />
      <button className="primary" disabled={!x} data-testid="put-time" onClick={() => onPick(`${d}/${x}`)}>Insérer {d}/{x}</button>
    </>
  );
}
function CmpPad({ ctx, onPick }: { ctx: Ctx; onPick: (s: string) => void }) {
  const [a, setA] = useState(''), [f, setF] = useState('>='), [b, setB] = useState('10'), [open, setOpen] = useState(true), ok = !!a && !!parseCond(`[${a} ${f} ${b}]`, ctx.names).x;
  return (
    <>
      {open ? <VarList ctx={ctx} want="num" onPick={(v) => { setA(v); setOpen(false); if (kindOf(v) === 'time') setB('3s'); }} /> : <button className="vrow on" onClick={() => setOpen(true)}><span><b>{nameOf(a, ctx.names)}</b><small>Toucher pour changer</small></span></button>}
      {!open && <><div className="chips quick">{COMPARE.map((o) => <button key={o} className={o === f ? 'chip on' : 'chip'} onClick={() => setF(o)}>{SIGNS[o]}</button>)}</div>
        <Field id="cmp-b" label="Comparé à" value={b} placeholder="Ex. 10" onSave={(v) => setB(v.trim())} />
        <button className="primary" disabled={!ok} data-testid="put-cmp" onClick={() => onPick(`[${nameOf(a, ctx.names)} ${f} ${b}]`)}>Insérer la comparaison</button></>}
    </>
  );
}
