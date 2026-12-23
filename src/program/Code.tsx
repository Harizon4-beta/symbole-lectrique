import { ArrowDown, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUp, Check, CircleAlert, Eraser, IndentDecrease, IndentIncrease, MessageSquareCode, Plus, Search, SendHorizontal, TriangleAlert, X } from 'lucide-react';
import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as RKE, type ReactNode, type RefObject } from 'react';
import { MODELS } from '../ino/board';
import { color } from '../ino/color';
import { body as bodyOf, fresh, insert, mask } from '../ino/insert';
import { RECIPES, type Recipe, type RecipeGroup } from '../ino/recipes';
import { close, enter, remark, straight, tab, tidy, typed, type Put } from '../ino/typing';
import { hints, type Word } from '../ino/words';
import { add, use, type Module } from '../plc/starter';
import type { CodePart } from '../plc/types';
import { modelOf, type CodeLive } from '../sim/card';
import { patchCode } from '../store/prog';
import { hold, redo, settle, toast, undo, useApp } from '../store/app';
import type { Ctx } from './context';
import { useStable } from './hooks';

const set = useApp.setState;
type Level = 'error' | 'warn';
interface Mark { line: number; level: Level; msg: string }
/** Dernière place du curseur, par croquis. */
const carets = new Map<string, number>();

/* ── Feuille de code ── */
const Row = memo(function Row({ s, open }: { s: string; open: boolean }) { return <div>{color(s, open).bits.map((b, i) => (b.h ? <span key={i} className={`h-${b.h}`}>{b.s}</span> : b.s))}</div>; });
/** Lignes numérotées et en couleur. Les repères se placent derrière le texte. */
function Paper({ text, zoom, marks, fresh: lit, children }: { text: string; zoom: number; marks: Mark[]; fresh?: Set<number>; children?: ReactNode }) {
  const lines = useMemo(() => text.split('\n'), [text]);
  const open = useMemo(() => { let on = false; return lines.map((l) => { const was = on; on = color(l, was).open; return was; }); }, [lines]);
  const wide = useMemo(() => lines.reduce((n, l) => Math.max(n, l.length), 0), [lines]), size = 15 * zoom, high = Math.round(24 * zoom), digits = Math.max(2, String(lines.length).length);
  return (
    <div className="ed" style={{ fontSize: size, lineHeight: `${high}px`, width: `calc(${wide + digits + 6}ch + 40px)`, ['--lh' as string]: `${high}px`, ['--gw' as string]: `calc(${digits}ch + 22px)` }}>
      {marks.map((m) => <i key={`${m.line}${m.level}`} className={`mk ${m.level}`} data-mark={m.line} style={{ top: (m.line - 1) * high }} />)}
      {lit && [...lit].map((n) => <i key={n} className="mk lit" style={{ top: (n - 1) * high }} />)}
      <pre className="ed-n" aria-hidden="true">{lines.map((_, i) => `${i + 1}\n`).join('')}</pre>
      <pre className="ed-t" aria-hidden={children ? 'true' : undefined}>{lines.map((l, i) => <Row key={i} s={l} open={open[i]} />)}</pre>
      {children}
    </div>
  );
}
/** Place un caractère dans la partie visible. `mid` : au milieu, si on l'y amène de loin. */
function reveal(b: HTMLElement, text: string, at: number, mid = false) {
  const e = b.querySelector<HTMLElement>('.ed'), n = b.querySelector<HTMLElement>('.ed-n');
  if (!e || !n) return;
  const pre = text.slice(0, at), line = pre.split('\n').length - 1, col = pre.length - pre.lastIndexOf('\n') - 1, high = parseFloat(e.style.lineHeight), box = b.getBoundingClientRect(), top = e.getBoundingClientRect().top - box.top + b.scrollTop + line * high;
  const cw = (parseFloat(e.style.fontSize) || 15) * 0.602, x = n.offsetWidth + col * cw;
  if (top < b.scrollTop + 4 || top + high > b.scrollTop + b.clientHeight - 8) b.scrollTop = mid ? top - b.clientHeight * 0.4 : top < b.scrollTop + 4 ? top - 8 : top + high - b.clientHeight + 12;
  if (x < b.scrollLeft + n.offsetWidth + 8) b.scrollLeft = Math.max(0, x - n.offsetWidth - 40); else if (x > b.scrollLeft + b.clientWidth - 24) b.scrollLeft = x - b.clientWidth + 80;
}
const lineAt = (t: string, i: number) => t.slice(0, i).split('\n').length;
const startOf = (t: string, line: number) => { let i = 0; for (let n = 1; n < line; n++) { const j = t.indexOf('\n', i); if (j < 0) return t.length; i = j + 1; } return i; };

/* ── Éditeur ── */
const KEYS = ['(', ')', ';', '{', '}', '=', '"', ',', '.', '<', '>', '!', '&&', '||', '[', ']', '+', '-', '*', '/', '%', '_', ':', '\'', '#'];

/** Croquis en cours d'écriture. Le texte vit dans une zone de saisie transparente, posée sur le même texte en couleur. */
export function CodeEditor({ ctx, part, zoom, body }: { ctx: Ctx; part: CodePart; zoom: number; body: RefObject<HTMLDivElement | null> }) {
  const { prog } = ctx, esp = MODELS[modelOf(ctx.dev)].esp, aim = useApp((s) => s.aim), sheet = useApp((s) => !!s.tune);
  const box = useRef<HTMLTextAreaElement>(null), [text, setText] = useState(part.text), [at, setAt] = useState(-1), [lit, setLit] = useState<Set<number>>();
  /** `now` : texte à l'écran ; `sent` : texte du projet ; `own` : une action que l'éditeur fait lui-même ; `mix` : le clavier de la tablette compose un mot. */
  const now = useRef(part.text), sent = useRef(part.text), own = useRef(false), mix = useRef(false), timer = useRef<ReturnType<typeof setTimeout>>(undefined), goal = useRef(-1);
  const f = useStable({
    save: () => { clearTimeout(timer.current); hold(null); if (now.current !== sent.current) { sent.current = now.current; patchCode(prog.id, part.id, now.current); } },
    track: () => { const t = box.current; if (!t) return; const on = document.activeElement === t; if (on) carets.set(part.id, t.selectionEnd); setAt(on && t.selectionStart === t.selectionEnd ? t.selectionEnd : -1); },
    changed: () => {
      const t = box.current!;
      t.scrollTop = t.scrollLeft = 0;
      now.current = t.value; setText(t.value); setLit(undefined); f.track();
      clearTimeout(timer.current); timer.current = setTimeout(f.save, 700); hold(f.save);
    },
    /** Termine le mot que compose le clavier de la tablette : il le réécrirait par-dessus ce qui suit. */
    seal: () => { const t = box.current!, a = t.selectionStart, b = t.selectionEnd; if (!mix.current) return; own.current = true; t.blur(); t.focus({ preventScroll: true }); t.setSelectionRange(a, b); own.current = mix.current = false; },
    /** Écrit comme au clavier : la zone de saisie garde son curseur, et son historique. */
    put: (p: Put) => {
      const t = box.current!;
      f.focus(); f.seal();
      t.setSelectionRange(p.a, p.b);
      own.current = true;
      let ok = false;
      try { ok = p.s ? document.execCommand('insertText', false, p.s) : p.a === p.b || document.execCommand('delete'); } catch { /* navigateur sans cette commande */ }
      if (!ok || t.value.slice(p.a, p.a + p.s.length) !== p.s) t.setRangeText(p.s, p.a, Math.max(p.a, t.selectionEnd), 'end');
      own.current = false;
      const e = p.a + p.s.length;
      t.setSelectionRange(p.hold ? p.a : e - p.back, p.hold ? e : e - p.back);
      f.changed(); reveal(body.current!, t.value, e - p.back);
    },
    focus: () => { const t = box.current!; if (document.activeElement === t) return; t.focus({ preventScroll: true }); const i = Math.min(carets.get(part.id) ?? bodyEnd(t.value), t.value.length); t.setSelectionRange(i, i); },
    /** Déplace le curseur : le doigt manque de précision. */
    move: (dx: number, dy: number) => {
      f.focus(); f.seal();
      const t = box.current!, v = t.value, i = dx < 0 ? t.selectionStart : t.selectionEnd;
      let j = Math.max(0, Math.min(v.length, i + dx));
      if (dy) {
        const s = v.lastIndexOf('\n', i - 1) + 1, col = goal.current >= 0 ? goal.current : i - s;
        goal.current = col;
        if (dy < 0) { if (s) { const q = v.lastIndexOf('\n', s - 2) + 1; j = Math.min(q + col, s - 1); } else j = 0; } else { const q = v.indexOf('\n', i); j = q < 0 ? v.length : Math.min(q + 1 + col, v.indexOf('\n', q + 1) < 0 ? v.length : v.indexOf('\n', q + 1)); }
      } else goal.current = -1;
      t.setSelectionRange(j, j); f.track(); reveal(body.current!, v, j);
    },
    show: (i: number, focus: boolean) => { const t = box.current!; carets.set(part.id, i); if (focus) t.focus({ preventScroll: true }); t.setSelectionRange(i, i); f.track(); reveal(body.current!, t.value, i, true); },
  });
  // Le croquis a changé ailleurs : annulation, morceau inséré, fichier ouvert.
  useLayoutEffect(() => {
    if (part.text === sent.current) return;
    const was = now.current, t = box.current!, l = fresh(was, part.text);
    let i = 0;
    while (i < was.length && was[i] === part.text[i]) i++;
    sent.current = now.current = t.value = part.text;
    carets.set(part.id, i);
    setText(part.text); setLit(l.size && l.size < 200 ? l : undefined);
    if (document.activeElement === t) t.setSelectionRange(i, i);
    f.track();
  }, [part.text, part.id, f]);
  useEffect(() => { if (!lit) return; const id = setTimeout(() => setLit(undefined), 2600); return () => clearTimeout(id); }, [lit]);
  // Ligne demandée par un message, ou par un morceau que l'on vient d'insérer.
  useEffect(() => { const m = aim && /^L(\d+)(?::(\d+))?$/.exec(aim.id); if (m) f.show(Math.min(now.current.length, startOf(now.current, Number(m[1])) + Number(m[2] ?? 1) - 1), matchMedia('(pointer: fine)').matches); }, [aim, f]);
  useEffect(() => {
    const t = box.current!;
    const before = (e: InputEvent) => {
      // Un mot en cours de composition au clavier de la tablette arrive par des événements que l'on ne peut pas refuser.
      if (own.current || !e.cancelable) return;
      const v = t.value, a = t.selectionStart, b = t.selectionEnd, s = e.data ?? '';
      const p = /^insert(LineBreak|Paragraph)$/.test(e.inputType) || (e.inputType === 'insertText' && s === '\n') ? enter(v, a, b) : e.inputType !== 'insertText' ? undefined : s === '}' ? close(v, a, b) : typed(v, a, s) !== s ? { a, b, s: typed(v, a, s), back: 0 } : undefined;
      if (p) { e.preventDefault(); f.put(p); }
    };
    const track = () => { if (document.activeElement === t) f.track(); };
    t.addEventListener('beforeinput', before); document.addEventListener('selectionchange', track);
    return () => { t.removeEventListener('beforeinput', before); document.removeEventListener('selectionchange', track); };
  }, [f]);
  useEffect(() => () => f.save(), [f]);
  // La place se réduit quand le clavier s'ouvre ou qu'un message apparaît : la ligne que l'on tape reste visible.
  useEffect(() => {
    const b = body.current!;
    let h = b.clientHeight;
    const o = new ResizeObserver(() => { const less = b.clientHeight < h, t = box.current; h = b.clientHeight; if (less && t && document.activeElement === t) reveal(b, t.value, t.selectionEnd); });
    o.observe(b);
    return () => o.disconnect();
  }, [body]);
  // Sur iPad, le clavier recouvre la page sans la réduire.
  useEffect(() => {
    const v = window.visualViewport, e = body.current!.parentElement!;
    if (!v) return;
    const fit = () => { const r = e.getBoundingClientRect(), cut = v.scale > 1.01 ? 0 : Math.max(0, Math.round(r.bottom + (parseFloat(e.style.marginBottom) || 0) - v.offsetTop - v.height)); e.style.marginBottom = cut > 80 ? `${cut}px` : ''; };
    v.addEventListener('resize', fit); v.addEventListener('scroll', fit);
    return () => { v.removeEventListener('resize', fit); v.removeEventListener('scroll', fit); };
  }, [body]);

  const key = (e: RKE<HTMLTextAreaElement>) => {
    const t = e.currentTarget, v = t.value, a = t.selectionStart, b = t.selectionEnd, c = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey, go = (g: () => void) => { e.preventDefault(); g(); };
    if (!/^arrow(up|down)$/.test(c)) goal.current = -1;
    if (e.nativeEvent.isComposing) return;
    if (c === 'tab') { if (!e.shiftKey && a === b && tips?.list.length && a > tips.from) return go(() => pick(tips.list[0])); const p = tab(v, a, b, e.shiftKey); return go(() => p && f.put(p)); }
    if (mod && c === 'z') return go(e.shiftKey ? redo : undo);
    if (mod && c === 'y') return go(redo);
    if (mod && c === 's') return go(f.save);
    if (mod && (c === '/' || c === ':')) return go(() => f.put(remark(v, a, b)));
    if (c === 'escape') go(() => t.blur());
  };
  const tips = useMemo(() => (at < 0 || sheet ? undefined : hints(text, at, esp)), [text, at, esp, sheet]);
  const pick = (w: Word) => {
    const t = box.current!, v = t.value, from = tips!.from, line = v.slice(v.lastIndexOf('\n', from - 1) + 1, from), rest = v.slice(at, v.indexOf('\n', at) < 0 ? v.length : v.indexOf('\n', at)), inc = /^\s*#\s*include\s*([<"]?)$/.exec(line);
    if (inc) return f.put({ a: from, b: at, s: `${inc[1] ? '' : '<'}${w.n}${/^[>"]/.test(rest) ? '' : inc[1] === '"' ? '"' : '>'}`, back: 0 });
    // Une fonction arrive avec ses parenthèses, et son point-virgule si elle forme une instruction à elle seule.
    if (w.ps && !/^\s*\(/.test(rest)) { const alone = /^\s*(?:[A-Za-z_]\w*\s*(?:\.|->)\s*)?$/.test(line) && !rest.trim(); return f.put({ a: from, b: at, s: `${w.n}()${alone ? ';' : ''}`, back: w.ps.length ? (alone ? 2 : 1) : 0 }); }
    const c = tips!.call, next = c && /^\)?;?$/.test(rest.trim()) && (NEED[c.n] ?? 0) > c.i + 1;
    f.put({ a: from, b: at, s: next ? `${w.n}, ` : w.n, back: 0 });
    // Dernier paramètre : le curseur sort des parenthèses.
    if (c && !next && NEED[c.n] === c.i + 1 && /^\);?$/.test(rest)) { const i = from + w.n.length + rest.length; t.setSelectionRange(i, i); f.track(); }
  };
  const marks = useMemo(() => {
    const l = text.split('\n'), was = part.text.split('\n'), out = new Map<number, Mark>();
    for (const i of ctx.issues) { const n = i.part === part.id ? Number(/^L(\d+)/.exec(i.id)?.[1]) : 0; if (n && l[n - 1] === was[n - 1] && out.get(n)?.level !== 'error') out.set(n, { line: n, level: i.level, msg: i.msg }); }
    return [...out.values()];
  }, [ctx.issues, text, part.text, part.id]);
  const cur = at < 0 ? -1 : lineAt(text, at), note = marks.find((m) => m.line === cur) ?? marks.find((m) => m.level === 'error') ?? marks[0];
  return (
    <>
      <div className="prog-s code" ref={body}>
        <Paper text={text} zoom={zoom} marks={marks} fresh={lit}>
          <textarea ref={box} defaultValue={part.text} data-testid="code" aria-label={`Code de ${prog.dev}`} wrap="off" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
            onInput={() => { if (!own.current) f.changed(); }} onKeyDown={key} onFocus={() => { if (own.current) return; f.track(); set({ tune: null }); }} onBlur={() => { if (own.current) return; f.save(); setAt(-1); }}
            onCompositionStart={() => { mix.current = true; }} onCompositionEnd={() => { mix.current = false; }} onClick={() => { goal.current = -1; f.track(); }}
            onPaste={(e) => { const s = e.clipboardData.getData('text/plain'), c = tidy(straight(s)); if (!s || c === s) return; e.preventDefault(); f.put({ a: e.currentTarget.selectionStart, b: e.currentTarget.selectionEnd, s: c, back: 0 }); }} />
        </Paper>
        {!text.trim() && <p className="ed-empty">Ce croquis est vide. « Insérer » propose des morceaux de code prêts à l’emploi.</p>}
      </div>
      {note && !sheet && <button className={`ed-msg ${note.level}`} data-testid="code-msg" onPointerDown={(e) => { if (at >= 0) e.preventDefault(); }} onClick={() => (note.line === cur ? set({ tune: { id: 'check' } }) : f.show(startOf(text, note.line), at >= 0))}>{note.level === 'error' ? <CircleAlert size={18} /> : <TriangleAlert size={18} />}<span>{note.msg}</span>{marks.length > 1 && <em>{marks.length} lignes</em>}</button>}
      <div className="ekeys" onPointerDown={(e) => { if ((e.target as HTMLElement).closest('button')) e.preventDefault(); }}>
        <button className="add" data-testid="code-insert" onClick={() => { box.current!.blur(); settle(); set({ tune: { id: 'add' } }); }}><Plus size={19} />Insérer</button>
        <div className="row" data-testid="code-keys">
          {tips?.call && <span className="sign">{tips.call.n}({tips.call.ps.map((p, i) => <Fragment key={i}>{i > 0 && ', '}{i === tips.call!.i ? <b>{p}</b> : p}</Fragment>)})</span>}
          {tips?.list.map((w) => <button key={w.n} className="word" data-word={w.n} onClick={() => pick(w)}>{w.n}{w.ps ? '()' : ''}</button>)}
          {[[ArrowLeft, 'À gauche', -1, 0], [ArrowRight, 'À droite', 1, 0], [ArrowUp, 'Ligne au-dessus', 0, -1], [ArrowDown, 'Ligne au-dessous', 0, 1]].map(([I, l, x, y]) => { const Icon = I as typeof ArrowLeft; return <button key={l as string} aria-label={l as string} title={l as string} data-move={`${x}${y}`} onClick={() => f.move(x as number, y as number)}><Icon size={19} /></button>; })}
          {KEYS.map((k) => <button key={k} data-key={k} onClick={() => { f.focus(); const t = box.current!, a = t.selectionStart, b = t.selectionEnd; f.put((k === '}' && close(t.value, a, b)) || { a, b, s: k, back: 0 }); }}>{k}</button>)}
          {[[IndentIncrease, 'Augmenter le retrait', 0], [IndentDecrease, 'Diminuer le retrait', 1], [MessageSquareCode, 'Mettre la ligne en commentaire, ou l’en retirer', 2]].map(([I, l, n]) => { const Icon = I as typeof ArrowLeft; return <button key={l as string} aria-label={l as string} title={l as string} data-line={n as number} onClick={() => { f.focus(); const t = box.current!, v = t.value, a = t.selectionStart, b = t.selectionEnd, s = v.lastIndexOf('\n', a - 1) + 1, p = n === 2 ? remark(v, a, b) : n ? tab(v, a, b, true) : v.slice(a, b).includes('\n') ? tab(v, a, b, false) : { a: s, b: s, s: '  ', back: 0 }; if (p) { f.put(p); if (!n && p.a === s && p.b === s) { t.setSelectionRange(a + 2, a + 2); f.track(); } } }}><Icon size={19} /></button>; })}
        </div>
      </div>
    </>
  );
}
/** Paramètres indispensables des fonctions dont les valeurs sont proposées. */
const NEED: Record<string, number> = { pinMode: 2, digitalWrite: 2, digitalRead: 1, analogRead: 1, analogWrite: 2, tone: 2, noTone: 1, pulseIn: 2, attachInterrupt: 3, digitalPinToInterrupt: 1, shiftOut: 4 };
/** Fin de loop() : là où l'on ajoute d'ordinaire. */
const bodyEnd = (t: string) => { const b = bodyOf(mask(t), 'loop'); return b ? Math.max(b.open + 1, t.slice(0, b.close).trimEnd().length) : t.length; };

/* ── Feuille « Insérer » ── */
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const ORDER: RecipeGroup[] = ['Commande', 'Capteurs', 'Affichage', 'Moteurs et sorties', 'Communication', 'Programme', 'Langage'];
/** Morceaux de code à insérer : d'abord ceux des appareils raccordés, avec leurs broches. */
export function CodeInsert({ ctx, part }: { ctx: Ctx; part: CodePart }) {
  const [q, setQ] = useState(''), { dev, p, prog } = ctx, model = modelOf(dev), near = useMemo(() => (dev ? ctx.near(dev) : { mods: [], lines: [] }), [ctx, dev]);
  const words = plain(q).split(/\s+/).filter(Boolean), hit = (r: Recipe) => { const t = plain(`${r.t} ${r.d} ${r.keys ?? ''} ${r.g}`); return words.every((w) => t.includes(w)); };
  const busy = [...near.lines.map((l) => l.a), ...near.mods.flatMap((m) => [...m.at.values()])];
  const done = (r: { text: string; at: number }, what: string) => {
    patchCode(prog.id, part.id, r.text, true);
    set((s) => ({ tune: null, aim: { id: `L${lineAt(r.text, r.at)}:1`, n: (s.aim?.n ?? 0) + 1 } }));
    toast(`${what} : ajouté au croquis`, true);
  };
  const module = (m: Module) => done(add(part.text, model, busy, m), m.s.tag || m.def.name);
  const recipe = (r: Recipe) => {
    const x = use(part.text, model, busy), piece = r.make(x), i = carets.get(part.id), at = r.g === 'Langage' && piece.loop && i !== undefined ? i : -1;
    // Une instruction seule va là où se trouve le curseur, s'il est dans une fonction.
    if (at >= 0 && depth(part.text, at) > 0) {
      const s = part.text.lastIndexOf('\n', at - 1) + 1, e = part.text.indexOf('\n', at) < 0 ? part.text.length : part.text.indexOf('\n', at), l = part.text.slice(s, e), void0 = !l.trim(), ind = void0 ? '  '.repeat(depth(part.text, s)) : /^\s*/.exec(l)![0] + (/\{\s*$/.test(mask(part.text.slice(0, e)).slice(s)) ? '  ' : '');
      const t = piece.loop!.map((y) => (y ? ind + y : '')).join('\n');
      return done({ text: void0 ? part.text.slice(0, s) + t + part.text.slice(e) : `${part.text.slice(0, e)}\n${t}${part.text.slice(e)}`, at: void0 ? s : e + 1 }, r.t);
    }
    done(insert(part.text, piece, MODELS[model].esp ? 115200 : 9600), r.t);
  };
  const mods = near.mods.filter((m) => { const t = plain(`${m.s.tag} ${m.s.label ?? ''} ${m.def.name} ${m.recipe?.t ?? ''}`); return words.every((w) => t.includes(w)); }), all = RECIPES.filter(hit);
  return (
    <div className="vlist">
      <label className="search"><Search size={19} /><input type="search" value={q} placeholder="Écran, moteur, temporisation…" aria-label="Chercher un morceau de code" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} onChange={(e) => setQ(e.target.value)} />{q && <button type="button" onClick={() => setQ('')} aria-label="Effacer"><X size={18} /></button>}</label>
      {mods.length > 0 && (
        <section>
          <h3>Raccordé à {dev!.tag}</h3>
          {mods.map((m) => { const there = part.text.includes(`// ${[m.s.tag, m.s.label].filter(Boolean).join(', ')} :`); return <button key={m.s.id} className="vrow" data-module={m.s.tag} onClick={() => module(m)}><span><b>{m.s.tag ? `${m.s.tag} : ` : ''}{m.recipe?.t ?? m.def.name}</b><small>{[...m.at].map(([t, a]) => `${t} sur ${a}`).join(', ')}</small></span>{there && <em className="there"><Check size={16} />Déjà là</em>}</button>; })}
        </section>
      )}
      {ORDER.map((g) => { const l = all.filter((r) => r.g === g); return l.length ? <section key={g}><h3>{g}</h3><div className="rgrid">{l.map((r) => <button key={r.id} className="vrow" data-recipe={r.id} onClick={() => recipe(r)}><span><b>{r.t}</b><small>{r.d}</small></span></button>)}</div></section> : null; })}
      {!mods.length && !all.length && <p className="empty">Aucun morceau de code ne correspond.</p>}
      <p className="note">Un morceau se place tout seul : bibliothèques en haut, broches avant setup(), actions dans loop(). {near.mods.length || near.lines.length ? 'Les broches viennent du schéma.' : `Ses broches sont libres : raccordez ${p.folios.length ? 'le module' : 'un module'} sur le schéma pour qu’elles en viennent.`}</p>
    </div>
  );
}
/** Nombre d'accolades ouvertes à cet endroit. */
const depth = (t: string, i: number) => { let n = 0; for (const c of mask(t.slice(0, i))) if (c === '{') n++; else if (c === '}') n--; return n; };

/* ── Pendant la simulation ── */
/** Croquis en cours d'exécution, et ses liaisons série. `side` : l'un à côté de l'autre ; `tight` : un seul à la fois. */
export function CodeRun({ part, live, run, zoom, body, side, tight }: { part: CodePart; live?: CodeLive; run: boolean; zoom: number; body: RefObject<HTMLDivElement | null>; side: boolean; tight: boolean }) {
  const links = live?.links ?? [], [tabNow, setTab] = useState<string>(), [read, setRead] = useState<string[]>([]), usb = live?.serial, fault = live?.fault, notes = live?.hints ?? [];
  const tabs = [...(tight ? [['code', 'Code']] : []), ['usb', 'Moniteur série'], ...links.map((l) => [`l${l.id}`, l.name]), ['vars', 'Variables']], now = tabs.some(([k]) => k === tabNow) ? tabNow! : tight && !usb ? 'code' : 'usb';
  const marks: Mark[] = [...(fault ? [{ line: fault.line, level: 'error' as const, msg: fault.msg }] : []), ...notes.filter((h) => h.line > 0 && h.line !== fault?.line).map((h) => ({ line: h.line, level: 'warn' as const, msg: h.msg }))];
  const says = marks.filter((m) => !read.includes(m.msg));
  const at = fault?.line, link = links.find((l) => `l${l.id}` === now), wire = now === 'usb' ? usb : link;
  useEffect(() => { if (at && body.current) reveal(body.current, part.text, startOf(part.text, at), true); }, [at, body, part.text]);
  const goto = (line: number) => { if (tight) setTab('code'); setTimeout(() => body.current && reveal(body.current, part.text, startOf(part.text, line), true)); };
  return (
    <div className={`run-b${side ? ' side' : ''}${tight ? ' tight' : ''}`}>
      <div className={`prog-s code${tight && now !== 'code' ? ' out' : ''}`} ref={body}><Paper text={part.text} zoom={zoom} marks={marks} /></div>
      <section className="mon" aria-label="Moniteur">
        <div className="mon-h" role="tablist">{tabs.map(([k, n]) => <button key={k} role="tab" aria-selected={k === now} data-mon={k} onClick={() => setTab(k)}>{n}</button>)}</div>
        {says.slice(0, 1).map((m) => <div key={`${m.line}${m.msg}`} className={`mon-n ${m.level}`}><button onClick={() => goto(m.line)}>{m.level === 'error' ? <CircleAlert size={19} /> : <TriangleAlert size={19} />}<span>{m.level === 'error' ? 'Arrêté, ligne' : 'Ligne'} {m.line} : {m.msg}.</span></button>{m.level === 'warn' && <button className="ico" aria-label="Masquer ce message" onClick={() => setRead([...read, m.msg])}><X size={18} /></button>}</div>)}
        {now === 'vars' ? <Values live={live} run={run} /> : now !== 'code' && <Terminal key={now} wire={wire} usb={now === 'usb'} name={link?.name} run={run && !fault} onSend={(s) => live?.send(s, link?.id)} />}
      </section>
    </div>
  );
}
const ENDS = [['\n', '+ fin de ligne'], ['\r\n', '+ retour et fin de ligne'], ['\r', '+ retour chariot'], ['', 'sans rien ajouter']] as const;
let ending = '\n';
function Terminal({ wire, usb, name, run, onSend }: { wire?: { baud: number; text: string; count: number }; usb: boolean; name?: string; run: boolean; onSend: (s: string) => void }) {
  const [v, setV] = useState(''), [end, setEnd] = useState(ending), [from, setFrom] = useState(0), [stick, setStick] = useState(true), out = useRef<HTMLPreElement>(null);
  const all = wire?.text ?? '', left = Math.max(0, (wire?.count ?? 0) - from), text = from && left < all.length ? all.slice(all.length - left) : all;
  // Le croquis vient d'être relancé : son compte repart de zéro.
  useEffect(() => { if ((wire?.count ?? 0) < from) setFrom(0); }, [wire?.count, from]);
  useLayoutEffect(() => { const e = out.current; if (e && stick) e.scrollTop = e.scrollHeight; }, [text, stick]);
  const send = () => { if (!run || !wire) return; onSend(v + end); setV(''); setStick(true); };
  return (
    <>
      {wire ? <pre className="mon-t" ref={out} tabIndex={0} data-testid="serial" onScroll={(e) => { const t = e.currentTarget; setStick(t.scrollHeight - t.scrollTop - t.clientHeight < 24); }}>{text}</pre>
        : <p className="mon-e">{!run ? 'La carte est arrêtée.' : usb ? 'Rien à lire : ce croquis n’ouvre pas la liaison série. Ajoutez Serial.begin(9600); dans setup().' : 'Liaison fermée.'}</p>}
      {wire && !stick && <button className="mon-f" onClick={() => setStick(true)}><ArrowDownToLine size={17} />Suivre</button>}
      <form className="mon-s" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input value={v} disabled={!wire || !run} placeholder={usb ? 'Message au croquis' : `Message reçu par ${name}`} aria-label="Message à envoyer" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="send" data-testid="serial-in" onChange={(e) => setV(e.target.value)} />
        <button className="ico" aria-label="Envoyer" title="Envoyer" disabled={!wire || !run} data-testid="serial-send"><SendHorizontal size={20} /></button>
        <button type="button" className="ico" aria-label="Effacer" title="Effacer" disabled={!text} onClick={() => setFrom(wire!.count)}><Eraser size={19} /></button>
      </form>
      <div className="mon-o"><select value={end} aria-label="Fin des messages envoyés" onChange={(e) => { ending = e.target.value; setEnd(ending); }}>{ENDS.map(([k, n]) => <option key={n} value={k}>{n}</option>)}</select>{wire && wire.baud > 0 && <span>{wire.baud} bauds</span>}</div>
    </>
  );
}
function Values({ live, run }: { live?: CodeLive; run: boolean }) {
  const l = run ? live?.values() ?? [] : [];
  return l.length ? <dl className="mon-v">{l.map((x, i) => <div key={i}><dt>{x.n}</dt><dd>{x.v}</dd></div>)}</dl> : <p className="mon-e">{run ? 'Ce croquis n’a pas de variable globale.' : 'La carte est arrêtée.'}</p>;
}

/** Copie un texte. Le second moyen sert là où le premier est refusé. */
export async function copyText(s: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(s); return true; } catch { /* refusé */ }
  const t = document.createElement('textarea');
  t.value = s; t.style.cssText = 'position:fixed;top:0;opacity:0'; document.body.append(t); t.select();
  try { return document.execCommand('copy'); } catch { return false; } finally { t.remove(); }
}
export const readSketch = async (f: File): Promise<string | undefined> => { const s = f.size < 400000 ? tidy(await f.text()) : ''; return s.trim() && !s.includes('\u0000') ? s : undefined; };
