import { address, and, isPin, kindOf, NO, not, num, numeric, or, parseCond, parseNum, ref, varsOf, YES, type Ex, type Kind } from './expr';
import type { LadItem, LadPart, LadSer, Part, Program, SfcAction, SfcPart, SfcSeq, SfcStep } from './types';

/**
 * Traduction d'un programme en instructions simples, communes à la simulation et aux exports SCL et Arduino :
 * les trois font donc la même chose.
 * Variables : une adresse, une étape (`X1`, `X1.T`), une temporisation (`T1`, `T1.ET`), un compteur (`C1`, `C1.CV`), une broche lue comme un nombre (`A0:n`),
 * ou une variable interne (`#…`).
 */
export type St =
  | { k: 'let'; to: string; x: Ex }
  | { k: 'if'; c: Ex; y: St[] }
  | { k: 'tim'; op: 'ton' | 'tof' | 'tp'; t: string; x: Ex; pt: Ex }
  | { k: 'cnt'; op: 'ctu' | 'ctd'; c: string; x: Ex; r: Ex; pv: Ex }
  | { k: 'note'; s: string };
export interface Local { n: string; t: Kind | 'ton' | 'tof' | 'tp' | 'ctu' | 'ctd'; init?: number; temp?: boolean; note?: string }
/** Erreur : `id` est l'élément à montrer. */
export interface Fault { part: string; id: string; msg: string }
export interface Block { part: string; name: string; body: St[] }
/** Transition d'un GRAFCET : elle va des étapes `from` aux étapes `to`. */
export interface Link { id: string; c: string; from: number[]; to: number[] }
export interface Code { locals: Local[]; blocks: Block[]; faults: Fault[] }

/** Nœuds d'une ligne de Ladder, dans l'ordre. */
export function* items(s: LadSer): Generator<LadItem> { for (const n of s.n) if (n.k === 'it') yield n; else for (const b of n.n) yield* items(b); }
/** Étapes d'un GRAFCET, de haut en bas. */
export function* steps(s: SfcSeq): Generator<SfcStep> { for (const n of s) if (n.k === 'step') yield n; else if (n.k === 'or' || n.k === 'and') for (const b of n.b) yield* steps(b); }

/** Étapes et transitions d'un GRAFCET mis à plat. */
export function flat(seq: SfcSeq): { steps: SfcStep[]; links: Link[]; faults: Omit<Fault, 'part'>[] } {
  const links: Link[] = [], faults: Omit<Fault, 'part'>[] = [], all = [...steps(seq)];
  /** Ce qui précède : étapes à quitter, transitions à prolonger, ou rien. */
  type At = { from: number[] } | { wait: Link[] } | null;
  const enter = (at: At, id: string, n: number) => { if (at && 'wait' in at) at.wait.forEach((l) => l.to.push(n)); else if (at) faults.push({ id, msg: 'Il manque une transition avant cette étape' }); };
  const walk = (s: SfcSeq, start: At): At => {
    let at = start;
    for (const n of s) {
      if (n.k === 'step') { enter(at, n.id, n.n); at = { from: [n.n] }; }
      else if (n.k === 'go') {
        if (!all.some((x) => x.n === n.to)) faults.push({ id: n.id, msg: `Renvoi vers l’étape ${n.to}, qui n’existe pas` });
        enter(at, n.id, n.to); at = null;
      } else if (n.k === 'and') at = { from: n.b.flatMap((b) => { const e = walk(b, at); return e && 'from' in e ? e.from : []; }) };
      else if (n.k === 'tr') {
        const l: Link = { id: n.id, c: n.c, from: at && 'from' in at ? at.from : [], to: [] };
        if (!l.from.length) faults.push({ id: n.id, msg: 'Il manque une étape avant cette transition' });
        links.push(l); at = { wait: [l] };
      } else {
        const here = at, ends = n.b.map((b) => walk(b, here));
        at = { wait: ends.flatMap((e) => (e && 'wait' in e ? e.wait : [])) };
      }
    }
    return at;
  };
  walk(seq, null);
  for (const l of links) if (!l.to.length) faults.push({ id: l.id, msg: 'Cette transition ne mène nulle part : ajoutez une étape ou un renvoi' });
  return { steps: all, links, faults };
}

export function compile(prog: Pick<Program, 'parts'>): Code {
  const locals = new Map<string, Local>(), blocks: Block[] = [], faults: Fault[] = [];
  let out: St[] = [], part = '', count = { r: 0, f: 0, d: 0 };
  const own = (l: Local) => { if (!locals.has(l.n)) locals.set(l.n, l); return ref(l.n); };
  const fault = (id: string, msg: string) => { faults.push({ part, id, msg }); };
  const simple = (x: Ex) => x.k === 'var' || x.k === 'num';
  /** Range une expression dans une variable temporaire, pour ne la calculer qu'une fois. */
  const keep = (x: Ex): Ex => {
    if (simple(x)) return x;
    const t = own({ n: `#r${++count.r}`, t: 'bool', temp: true });
    out.push({ k: 'let', to: `#r${count.r}`, x });
    return t;
  };
  /** Sort les fronts et les retards d'une expression : chacun a sa mémoire, tenue à jour à chaque cycle. */
  const lower = (x: Ex): Ex => {
    switch (x.k) {
      case 'not': return not(lower(x.x));
      case 'and': return and(...x.l.map(lower));
      case 'or': return or(...x.l.map(lower));
      case 'edge': {
        const c = keep(lower(x.x)), n = ++count.f, was = own({ n: `#m${n}`, t: 'bool', note: 'état au cycle précédent' }), f = own({ n: `#f${n}`, t: 'bool', temp: true, note: `front ${x.up ? 'montant' : 'descendant'}` });
        out.push({ k: 'let', to: `#f${n}`, x: x.up ? and(c, not(was)) : and(not(c), was) }, { k: 'let', to: `#m${n}`, x: c });
        return f;
      }
      case 'late': {
        let c = lower(x.x);
        if (x.on && c.k === 'var' && /^X\d+$/.test(c.a)) c = { k: 'cmp', f: '>=', a: ref(`${c.a}.T`), b: num(x.on, 'time') };
        else if (x.on) c = timer('ton', c, x.on);
        return x.off ? timer('tof', c, x.off) : c;
      }
      case 'cmp': { const y: Ex = { ...x, a: numeric(x.a), b: numeric(x.b) }; return and(...divisors(y), y); }
      default: return x;
    }
  };
  const timer = (op: 'ton' | 'tof', x: Ex, ms: number): Ex => { const t = `#d${++count.d}`; own({ n: t, t: op }); out.push({ k: 'tim', op, t, x, pt: num(ms, 'time') }); return ref(t); };
  /** Condition d'un élément ; `null` si elle est fausse ou incomplète. */
  const cond = (s: string | undefined, id: string, what: string): Ex | null => {
    const p = parseCond(s ?? '');
    if (p.err || !p.x) { fault(id, p.err ?? `${what} à compléter`); return null; }
    return p.x;
  };
  const number = (s: string | undefined, id: string, what: string): Ex | null => {
    const p = parseNum(s ?? '');
    if (p.err || !p.x) { fault(id, p.err ?? `${what} à compléter`); return null; }
    return numeric(p.x);
  };
  /** Affectation d'un nombre. Un diviseur nul laisse l'ancienne valeur. */
  const assign = (to: string, x: Ex): St => { const d = divisors(x), s: St = { k: 'let', to, x }; return d.length ? { k: 'if', c: and(...d), y: [s] } : s; };
  /** Variable d'un élément, de la bonne nature. */
  const bit = (s: string | undefined, id: string, write = false): string | null => {
    const a = s && address(s);
    if (!a) { fault(id, s ? `${s} n’est pas une adresse` : 'Variable à choisir'); return null; }
    if (kindOf(a) !== 'bool') { fault(id, `${a} n’est pas un bit`); return null; }
    if (write && /^[ITCX]/.test(a)) { fault(id, a[0] === 'I' ? `${a} est une entrée : le programme ne peut pas l’écrire` : a[0] === 'X' ? `${a} suit le GRAFCET : le Ladder ne peut pas l’écrire` : `${a} ne s’écrit pas directement`); return null; }
    return a;
  };
  const target = (s: string | undefined, id: string): string | null => {
    const a = s && address(s);
    if (!a) { fault(id, s ? `${s} n’est pas une adresse` : 'Résultat à choisir'); return null; }
    const k = kindOf(a, true);
    if (k === 'bool' || k === 'time' || /^IW/.test(a)) { fault(id, `${a} ne peut pas recevoir un nombre`); return null; }
    return /^C\d+$/.test(a) ? `${a}.CV` : isPin(a) ? `${a}:n` : a;
  };
  /** Une temporisation ou un compteur n'a qu'une boîte dans le programme. */
  const seen = new Set<string>();
  const instance = (it: LadItem, l: 'T' | 'C'): string | null => {
    const a = it.v && address(it.v);
    if (!a || !new RegExp(`^${l}\\d+$`).test(a)) { fault(it.id, l === 'T' ? 'Temporisation à nommer : T1, T2…' : 'Compteur à nommer : C1, C2…'); return null; }
    if (seen.has(a)) { fault(it.id, `${a} est déjà utilisé${l === 'T' ? 'e par une autre temporisation' : ' par un autre compteur'}`); return null; }
    seen.add(a);
    return a;
  };

  /* ── Ladder ── */
  const pure = (s: LadSer): boolean => s.n.every((n) => (n.k === 'par' ? n.n.every(pure) : ['no', 'nc', 'not', 'cmp'].includes(n.op)));
  /** Suit le courant dans une série. `used` : le résultat sert encore après. */
  const series = (s: LadSer, power: Ex, used: boolean): Ex => {
    let x = power;
    s.n.forEach((n, i) => {
      const after = used || i < s.n.length - 1;
      if (n.k === 'it') { x = item(n, x, after); return; }
      if (n.n.every(pure)) { x = and(x, or(...n.n.map((b) => series(b, YES, true)))); return; }
      // Des bobines ou des boîtes dans les branches : toutes reçoivent le même courant.
      x = keep(x);
      const ends = n.n.map((b) => { const e = series(b, x, after); return after && !simple(e) ? keep(e) : e; });
      x = or(...ends);
    });
    return x;
  };
  const item = (it: LadItem, x: Ex, used: boolean): Ex => {
    const { op, id } = it;
    if (op === 'no' || op === 'nc') { const a = bit(it.v, id); return a ? and(x, op === 'no' ? ref(a) : not(ref(a))) : NO; }
    if (op === 'p' || op === 'n') { const a = bit(it.v, id); return a ? and(x, lower({ k: 'edge', up: op === 'p', x: ref(a) })) : NO; }
    if (op === 'not') return not(x);
    if (op === 'cmp') {
      const a = number(it.a, id, 'Comparaison'), b = a && number(it.b, id, 'Comparaison');
      if (!a || !b) return NO;
      const p = parseCond(`[${it.a} ${it.f ?? '='} ${it.b}]`);
      if (!p.x) { fault(id, p.err!); return NO; }
      return and(x, lower(p.x));
    }
    if (op === 'out' || op === 'nout' || op === 'set' || op === 'rst') {
      const a = bit(it.v, id, true);
      if (!a) return x;
      const c = used ? keep(x) : x;
      if (op === 'out' || op === 'nout') out.push({ k: 'let', to: a, x: op === 'out' ? c : not(c) });
      else out.push({ k: 'if', c, y: [{ k: 'let', to: a, x: op === 'set' ? YES : NO }] });
      return c;
    }
    if (op === 'ton' || op === 'tof' || op === 'tp') {
      const t = instance(it, 'T'), pt = number(it.a, id, 'Durée');
      if (!t || !pt) return NO;
      const k = pt.k === 'num' ? pt.t : kindOf(pt.k === 'var' ? pt.a : '', true);
      if (pt.k === 'num' ? k !== 'time' : k !== 'int' && k !== 'time') { fault(id, 'Durée attendue, par exemple 5s ou 500ms'); return NO; }
      own({ n: t, t: op });
      out.push({ k: 'tim', op, t, x, pt });
      return ref(t);
    }
    if (op === 'ctu' || op === 'ctd') {
      const c = instance(it, 'C'), pv = number(it.a, id, 'Valeur à atteindre'), r = it.b?.trim() ? cond(it.b, id, 'Remise à zéro') : NO;
      if (!c || !pv || !r) return NO;
      const cu = simple(x) ? x : keep(x), rst = lower(r);
      own({ n: c, t: op });
      out.push({ k: 'cnt', op, c, x: cu, r: rst, pv });
      return ref(c);
    }
    // Boîtes de calcul : exécutées quand le courant arrive, elles le laissent passer.
    const to = target(it.v, id);
    let val: Ex | null;
    if (op === 'mov') val = number(it.a, id, 'Valeur');
    else if (op === 'calc') { val = null; const a = number(it.a, id, 'Calcul'), b = a && number(it.b, id, 'Calcul'); if (a && b) { const p = parseNum(`(${it.a}) ${it.f ?? '+'} (${it.b})`); if (p.x) val = numeric(p.x); else fault(id, p.err!); } }
    else {
      const a = number(it.a, id, 'Entrée'), lo = a && number(it.b, id, 'Minimum'), hi = lo && number(it.c, id, 'Maximum');
      val = a && lo && hi ? scaled(a, lo, hi, Number(it.f) || 27648) : null;
    }
    if (!to || !val) return x;
    const c = used ? keep(x) : x;
    out.push({ k: 'if', c, y: [assign(to, val)] });
    return c;
  };

  const ladder = (p: LadPart) => {
    p.rungs.forEach((r, i) => {
      if (!r.net.n.length) return;
      out.push({ k: 'note', s: `Réseau ${i + 1}${r.title ? ` : ${r.title}` : ''}` });
      if (![...items(r.net)].some((it) => !['no', 'nc', 'p', 'n', 'not', 'cmp'].includes(it.op))) { fault(r.id, 'Ligne sans bobine ni bloc : elle n’a pas d’effet'); return; }
      const mark = out.length, before = faults.length;
      series(r.net, YES, false);
      // Une ligne incomplète ne s'exécute pas : mieux vaut rien qu'un demi-résultat.
      if (faults.length > before) out.length = mark;
    });
  };

  /* ── GRAFCET ── */
  /** Actions continues : une sortie commandée par plusieurs GRAFCET est écrite une seule fois, par le dernier. */
  const on = new Map<string, Ex[]>(), last = new Map<string, string>();
  for (const q of prog.parts) if (q.k === 'sfc') for (const s of steps(q.seq)) for (const a of s.acts) if (a.k === 'on' && a.v) last.set(address(a.v) ?? '', q.id);
  const grafcet = (p: SfcPart, all: Part[]) => {
    const g = flat(p.seq), x = (n: number) => ref(`X${n}`);
    for (const f of g.faults) faults.push({ part, ...f });
    if (!g.steps.some((s) => s.init)) fault(g.steps[0]?.id ?? p.id, 'Aucune étape initiale : ce GRAFCET ne démarrera pas');
    for (const s of g.steps) {
      if (locals.has(`X${s.n}`)) { fault(s.id, `Deux étapes portent le numéro ${s.n}`); continue; }
      own({ n: `X${s.n}`, t: 'bool', init: s.init ? 1 : 0, note: s.label ? `étape ${s.n} : ${s.label}` : `étape ${s.n}` });
    }
    out.push({ k: 'note', s: 'Transitions franchies' });
    const fired = g.links.map((l, i) => {
      const c = cond(l.c, l.id, 'Réceptivité');
      const n = `#t${p.name === all[0].name && all.length === 1 ? '' : `${all.indexOf(p) + 1}_`}${i + 1}`;
      own({ n, t: 'bool', temp: true, note: `transition ${l.from.join(' et ')} vers ${l.to.join(' et ')}` });
      out.push({ k: 'let', to: n, x: c ? and(...l.from.map(x), lower(c)) : NO });
      return ref(n);
    });
    const events = g.steps.filter((s) => s.acts.some((a) => ['set', 'rst', 'let'].includes(a.k)));
    out.push({ k: 'note', s: 'Évolution : une étape à la fois activée et désactivée reste active' });
    for (const s of g.steps) {
      const quit = g.links.flatMap((l, i) => (l.from.includes(s.n) ? [fired[i]] : [])), enter = g.links.flatMap((l, i) => (l.to.includes(s.n) ? [fired[i]] : []));
      if (quit.length || enter.length) out.push({ k: 'let', to: `X${s.n}`, x: or(...enter, and(x(s.n), not(or(...quit)))) });
    }
    // Forçage par un autre GRAFCET : la situation est imposée tant que l'étape qui force est active.
    for (const q of all) if (q.k === 'sfc') for (const s of steps(q.seq)) for (const a of s.acts) if (a.k === 'force' && a.v === p.id) {
      if (q === p) { fault(a.id, 'Un GRAFCET ne se force pas lui-même'); continue; }
      const want = situation(a.x ?? 'INIT', g.steps);
      if (!want) { faults.push({ part: q.id, id: a.id, msg: `Situation à forcer : INIT, vide, ou des numéros d’étapes de ${p.name}` }); continue; }
      out.push({ k: 'note', s: `Forçage par l’étape ${s.n}` }, { k: 'if', c: x(s.n), y: g.steps.map((e) => ({ k: 'let', to: `X${e.n}`, x: want.includes(e.n) ? YES : NO })) });
    }
    if (events.length) {
      out.push({ k: 'note', s: 'Actions à l’activation et à la désactivation' });
      for (const s of events) {
        const was = own({ n: `#p${s.n}`, t: 'bool', note: `étape ${s.n} au cycle précédent` });
        for (const off of [false, true]) {
          const y = s.acts.filter((a) => !!a.off === off).flatMap((a) => event(a));
          if (y.length) out.push({ k: 'if', c: off ? and(not(x(s.n)), was) : and(x(s.n), not(was)), y });
        }
      }
      for (const s of events) out.push({ k: 'let', to: `#p${s.n}`, x: x(s.n) });
    }
    for (const s of g.steps) for (const a of s.acts) if (a.k === 'on') {
      const v = bit(a.v, a.id, true), c = a.if?.trim() ? cond(a.if, a.id, 'Condition') : YES;
      if (v && c) on.set(v, [...(on.get(v) ?? []), and(x(s.n), lower(c))]);
    }
    const ready = [...on].filter(([v]) => last.get(v) === p.id);
    if (ready.length) out.push({ k: 'note', s: 'Actions continues' });
    for (const [v, l] of ready) out.push({ k: 'let', to: v, x: or(...l) });
  };
  const event = (a: SfcAction): St[] => {
    if (a.k === 'set' || a.k === 'rst') { const v = bit(a.v, a.id, true); return v ? [{ k: 'let', to: v, x: a.k === 'set' ? YES : NO }] : []; }
    if (a.k !== 'let') return [];
    const v = target(a.v, a.id), n = number(a.x, a.id, 'Valeur');
    return v && n ? [assign(v, n)] : [];
  };

  const parts = prog.parts.filter((p) => p.k !== 'code');
  // Les boîtes des Ladder et les étapes sont connues avant tout calcul : leurs contacts peuvent les précéder.
  for (const p of parts) {
    part = p.id; out = [];
    if (p.k === 'lad') ladder(p); else if (p.k === 'sfc') grafcet(p, parts);
    blocks.push({ part, name: p.name, body: out });
  }
  finish(blocks, locals, faults, prog.parts);
  return { locals: [...locals.values()], blocks, faults };
}

/** Situation d'un forçage : numéros des étapes actives. */
export function situation(s: string, all: SfcStep[]): number[] | null {
  const t = s.trim().toUpperCase();
  if (t === 'INIT' || t === '') return all.filter((e) => e.init).map((e) => e.n);
  if (t === 'VIDE' || t === '{}') return [];
  const l = t.replace(/^\{|\}$/g, '').split(/[\s,;]+/).map(Number);
  return l.every((n) => all.some((e) => e.n === n)) ? l : null;
}
/** Mise à l'échelle : 0 à `full` devient `lo` à `hi`. */
const scaled = (a: Ex, lo: Ex, hi: Ex, full: number): Ex => ({ k: 'ari', f: '+', a: { k: 'ari', f: '*', a: { k: 'ari', f: '/', a, b: num(full, 'real') }, b: { k: 'ari', f: '-', a: hi, b: lo } }, b: lo });

/** Conditions pour qu'aucune division ne se fasse par zéro. */
function divisors(x: Ex): Ex[] {
  if (x.k === 'cmp') return [...divisors(x.a), ...divisors(x.b)];
  if (x.k !== 'ari') return [];
  return [...divisors(x.a), ...divisors(x.b), ...((x.f === '/' || x.f === 'mod') && x.b.k !== 'num' ? [{ k: 'cmp', f: '<>', a: x.b, b: num(0) } as Ex] : [])];
}

/** Variables lues par des instructions. */
export function reads(body: St[], out = new Set<string>()): Set<string> {
  for (const s of body) {
    if (s.k === 'let') varsOf(s.x, out);
    else if (s.k === 'if') { varsOf(s.c, out); reads(s.y, out); }
    else if (s.k === 'tim') { varsOf(s.x, out); varsOf(s.pt, out); }
    else if (s.k === 'cnt') { varsOf(s.x, out); varsOf(s.r, out); varsOf(s.pv, out); }
  }
  return out;
}
/** Variables écrites par des instructions. */
export function writes(body: St[], out = new Set<string>()): Set<string> { for (const s of body) if (s.k === 'let') out.add(s.to); else if (s.k === 'if') writes(s.y, out); return out; }

/** Temps des étapes, compteurs de GRAFCET, et variables citées sans exister. */
function finish(blocks: Block[], locals: Map<string, Local>, faults: Fault[], parts: Part[]) {
  const used = new Set(blocks.flatMap((b) => [...reads(b.body), ...writes(b.body)]));
  for (const a of used) {
    const m = /^([TCX]\d+)(\.\w+)?$/.exec(a);
    if (!m) continue;
    if (m[1][0] === 'C' && !locals.has(m[1]) && blocks.some((b) => writes(b.body).has(`${m[1]}.CV`))) locals.set(m[1], { n: m[1], t: 'int', init: 0, note: 'compteur' });
    if (!locals.has(m[1])) faults.push({ ...where(m[1], parts), msg: m[1][0] === 'X' ? `L’étape ${m[1]} n’existe pas` : m[1][0] === 'T' ? `La temporisation ${m[1]} n’existe pas` : `Le compteur ${m[1]} n’existe pas` });
  }
  const timed = [...used].filter((a) => /^X\d+\.T$/.test(a) && locals.has(a.slice(0, -2))).map((a) => a.slice(1, -2));
  // Le temps d'une étape se mesure dans la partie qui la contient, avant les réceptivités.
  for (const n of timed) {
    locals.set(`#x${n}`, { n: `#x${n}`, t: 'ton', note: `temps de l’étape ${n}` });
    const b = blocks.find((q) => writes(q.body).has(`X${n}`)) ?? blocks[0];
    b.body.unshift({ k: 'tim', op: 'ton', t: `#x${n}`, x: ref(`X${n}`), pt: num(86400000, 'time') });
  }
}
/** Premier élément qui cite une variable. */
function where(a: string, parts: Part[]): { part: string; id: string } {
  const hit = (s?: string) => !!s && new RegExp(`(^|[^\\p{L}\\d_])${a}(?![\\d\\p{L}_])`, 'iu').test(s);
  for (const p of parts) {
    if (p.k === 'lad') for (const r of p.rungs) for (const it of items(r.net)) if ([it.v, it.a, it.b, it.c].some(hit)) return { part: p.id, id: it.id };
    if (p.k !== 'sfc') continue;
    const l = flat(p.seq).links.find((t) => hit(t.c));
    if (l) return { part: p.id, id: l.id };
    for (const s of steps(p.seq)) for (const q of s.acts) if ([q.v, q.x, q.if].some(hit)) return { part: p.id, id: q.id };
  }
  return { part: parts[0]?.id ?? '', id: '' };
}
