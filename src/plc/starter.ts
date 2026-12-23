import type { SymbolDef, SymInst } from '../model/types';
import type { Netlist, NetSym } from '../model/netlist';
import { MODELS, type Model } from '../ino/board';
import { insert, mask } from '../ino/insert';
import { recipeOf, resting, type Kind, type Piece, type Recipe, type Use } from '../ino/recipes';
import { ascii, pinCode } from './ino';
import type { Device } from './io';

/* Base d'un croquis tirée du câblage : chaque module raccordé apporte son code, chaque bouton et chaque sortie sa broche. */

/** Appareil raccordé à une carte. `at` : broche de la carte, par borne. */
export interface Module { s: SymInst; def: SymbolDef; at: Map<string, string>; recipe?: Recipe }
/** Bouton, capteur ou sortie raccordés à une broche. `low` : actif au niveau 0 ; `need` : rappel que la carte doit fournir, vers le plus ou vers le moins. */
interface Line { a: string; k: 'in' | 'out' | 'an'; x: NetSym; t: number; low: boolean; need?: 'p' | 'm' }
export interface Around { mods: Module[]; lines: Line[] }

const ANALOG = new Set(['sn-div:S', 'sn-acs:OUT', 'sn-zmpt:OUT']);
/** Une borne dont la résistance change par degrés donne une tension à mesurer. */
const analog = (x: NetSym, t: number) => ANALOG.has(`${x.def.id}:${x.def.terms[t].n}`) || !!x.def.sim?.rails?.some((s) => s.lvl && s.p === t) || new Set((x.def.sim?.contacts ?? []).flatMap((c) => (c.z && (c.a === t || c.b === t) ? [c.z] : []))).size > 2;
const gated = (x: NetSym, t: number) => {
  const s = x.def.sim;
  return !!s && (!!s.gates?.some((g) => g.a === t || g.low?.includes(t)) || !!s.pulse?.includes(t) || (!!s.coil && (s.coil.a === t || s.coil.b === t)) || (!!s.role && s.role !== 'passive' && !!s.loads?.some((l) => l.a === t || l.b === t)));
};

/** Ce qui est raccordé à une carte, directement ou à travers une résistance. */
export function around(net: Netlist, d: Device): Around {
  const uf = net.uf.clone(), me = net.syms.find((x) => x.s.id === d.head?.s.id), mods = new Map<string, Module>(), lines: Line[] = [];
  if (!me) return { mods: [], lines };
  for (const x of net.syms) for (const c of x.def.sim?.contacts ?? []) if (c.ch === -1 || (!x.def.sim!.by && c.nc && !c.z)) uf.union(x.nodes[c.a], x.nodes[c.b]);
  /** Côté d'une alimentation : plus ou moins. */
  const pole = new Map<number, 'p' | 'm'>(), touch = new Map<number, [NetSym, number][]>();
  for (const x of net.syms) {
    const sim = x.def.sim, put = (t: number, k: 'p' | 'm') => { if (t >= 0) pole.set(uf.find(x.nodes[t]), k); };
    for (const s of sim?.src ?? []) put(s.t, s.v > 0 ? 'p' : 'm');
    for (const s of [...(sim?.sec ? [sim.sec] : []), ...(sim?.rails ?? [])]) if (!('lvl' in s && s.lvl)) { put(s.p, 'p'); put(s.m, 'm'); }
    x.nodes.forEach((n, t) => { const r = uf.find(n); touch.set(r, [...(touch.get(r) ?? []), [x, t]]); });
  }
  const weak = (x: NetSym) => /^(r-1|l-1)$/.test(x.def.id);
  /** Parcourt ce qui touche un point, en passant les résistances. `contacts` : passe aussi les contacts. */
  const walk = (from: number, skip: NetSym, contacts: boolean, see: (x: NetSym, t: number) => void): Set<'p' | 'm'> => {
    const seen = new Set([from]), found = new Set<'p' | 'm'>();
    for (let ring = [from], n = 0; ring.length && n < 6; n++) ring = ring.flatMap((r) => {
      const k = pole.get(r);
      if (k) { found.add(k); return []; }
      return (touch.get(r) ?? []).flatMap(([x, t]) => {
        if (x === me || x === skip) return [];
        if (!weak(x)) see(x, t);
        const next = weak(x) ? [1 - t] : contacts ? (x.def.sim?.contacts ?? []).flatMap((c) => (c.a === t ? [c.b] : c.b === t ? [c.a] : [])) : [];
        return next.map((j) => uf.find(x.nodes[j])).filter((q) => !seen.has(q) && !!seen.add(q));
      });
    });
    return found;
  };
  for (const p of d.points) {
    const start = uf.find(me.nodes[p.t]), hits: [NetSym, number][] = [];
    if (pole.has(start)) continue;
    const pull = [...walk(start, me, false, (x, t) => { hits.push([x, t]); })][0];
    let line: Line | undefined;
    for (const [x, t] of hits) {
      if (x.def.cat === 'plan' || x.def.sim?.gpio) continue;
      const recipe = recipeOf(x.def.id), big = x.def.cat === 'electro' && x.nodes.length > 2;
      const ends = (x.def.sim?.contacts ?? []).filter((c) => (c.a === t || c.b === t) && c.ch !== -1 && (x.def.sim!.by || !c.nc || c.z));
      if (recipe || (big && !analog(x, t) && !ends.length && !gated(x, t))) {
        const m = mods.get(x.s.id) ?? { s: x.s, def: x.def, at: new Map<string, string>(), ...(recipe ? { recipe } : {}) };
        if (!m.at.has(x.def.terms[t].n)) m.at.set(x.def.terms[t].n, p.a);
        mods.set(x.s.id, m);
        line = undefined; hits.length = 0;
        break;
      }
      const base = { a: p.a, x, t };
      if (analog(x, t)) { line = { ...base, k: 'an', low: false }; break; }
      if (gated(x, t)) { if (!line) line = { ...base, k: 'out', low: x.def.id === 'q-pnp' || x.def.id === 'q-pmos' || (x.def.sim!.role === 'led' && x.def.terms[t].n === 'K') || (!!x.def.sim!.gates?.some((g) => g.low?.includes(t)) && (x.s.params?.trig ?? x.def.defaults?.trig) !== 'H') }; continue; }
      if (ends.length) {
        // Vers quelle alimentation le contact mène-t-il quand il est actionné ?
        const to = (nc: boolean) => ends.filter((c) => !!c.nc === nc).flatMap((c) => [...walk(uf.find(x.nodes[c.a === t ? c.b : c.a]), x, true, () => {})])[0], no = to(false), nc = to(true), rail = no ?? nc ?? (x.def.sim?.feed ? 'p' : 'm');
        // Fermé, il relie la broche à cette alimentation ; ouvert, il faut une résistance vers l'autre.
        line = { ...base, k: 'in', low: no ? no === 'm' : nc ? nc === 'p' : rail === 'm', ...(pull || (no && nc && no !== nc) || (x.def.sim?.feed && x.def.id !== 'sn-hall') ? {} : { need: rail === 'm' ? 'p' : 'm' }) };
        break;
      }
      if (x.def.id === 'd-led' && !line) line = { ...base, k: 'out', low: t === 1 };
    }
    if (line) lines.push(line);
  }
  return { mods: [...mods.values()], lines };
}

/* ── Broches libres ── */
const PINS: Record<Model, { d: string[]; int: string[]; pwm: string[]; an: string[] }> = {
  uno: { d: ['2', '3', '4', '5', '6', '7', '8', '9', '10', '12', '11', '13'], int: ['2', '3'], pwm: ['9', '10', '6', '5', '3', '11'], an: ['A0', 'A1', 'A2', 'A3'] },
  nano: { d: ['2', '3', '4', '5', '6', '7', '8', '9', '10', '12', '11', '13'], int: ['2', '3'], pwm: ['9', '10', '6', '5', '3', '11'], an: ['A0', 'A1', 'A2', 'A3', 'A6', 'A7'] },
  c3: { d: ['3', '4', '5', '6', '7', '10', '20', '21', '1', '0'], int: ['3', '4', '5', '6', '7', '10'], pwm: ['3', '4', '5', '6', '7', '10'], an: ['0', '1', '3', '4'] },
  s3: { d: ['4', '5', '6', '7', '15', '16', '17', '18', '10', '11', '12', '13', '14', '21'], int: ['4', '5', '6', '7', '15', '16'], pwm: ['4', '5', '6', '7', '15', '16'], an: ['4', '5', '6', '7', '1', '2'] },
  s3m: { d: ['4', '5', '6', '7', '10', '11', '12', '13', '1', '2', '3'], int: ['4', '5', '6', '7', '10', '11'], pwm: ['4', '5', '6', '7', '10', '11'], an: ['4', '5', '6', '7', '1', '2'] },
};
/** Noms déjà pris par les cartes ou par le langage. */
const TAKEN = /^(setup|loop|main|Serial\d?|Wire|SPI|EEPROM|tone|map|min|max|abs|int|long|byte|char|bool|float|word|String)$/;

/** Prépare l'ajout d'un morceau à un croquis : broches, noms, réglages. `busy` : broches de la carte déjà raccordées. */
export function use(text: string, model: Model, busy: Iterable<string>, m?: Module): Use {
  const m0 = mask(text), words = new Set(m0.match(/[A-Za-z_]\w*/g) ?? []), numbers = new Set(m0.match(/\b(?:A\d|\d{1,2})\b/g) ?? []), taken = new Set([...busy].map(pinCode)), given = new Map<string, string>(), tag = m?.s.tag ? ascii(m.s.tag) : '';
  const free = (kind: Kind) => { const l = PINS[model][kind], v = l.find((q) => !taken.has(q) && !numbers.has(q)) ?? l.find((q) => !taken.has(q)) ?? l[0]; taken.add(v); return v; };
  return {
    esp: MODELS[model].esp, tag: m ? [m.s.tag, m.s.label].filter(Boolean).join(', ') : '', real: !!m,
    has: (t) => !!m?.at.has(t),
    pin(t, kind = 'd') { const a = m?.at.get(t); if (a) return pinCode(a); let v = given.get(t); if (!v) given.set(t, v = free(kind)); return v; },
    name(base, own) {
      const n = own && tag ? `${base}_${tag}` : base;
      let v = n;
      for (let i = 2; words.has(v) || TAKEN.test(v); i++) v = i === 2 && tag && !own ? `${n}_${tag}` : `${n}_${i}`;
      words.add(v);
      return v;
    },
    param: (k) => (m?.s.params as Record<string, unknown> | undefined)?.[k] ?? (m?.def.defaults as Record<string, unknown> | undefined)?.[k],
  };
}

const PRE: Partial<Record<string, string>> = { push: 'bouton', toggle: 'contact', pos3: 'commutateur', multi: 'commutateur', slave: 'contact' };
const OUT: Partial<Record<string, string>> = { led: 'led', lamp: 'voyant', sound: 'buzzer', coil: 'relais', servo: 'servo' };
/** Boutons, capteurs simples et sorties : une constante par broche, et un exemple qui s'en sert. */
function plain(l: Line[], x: Use): Piece {
  if (!l.length) return {};
  const by = (q: Line) => l.filter((o) => o.x.s.id === q.x.s.id && o.k === q.k).length > 1, rows = l.map((q) => {
    const { s, def } = q.x, tag = ascii(s.tag) || '', term = by(q) ? `_${ascii(def.terms[q.t].n)}` : '', pre = q.k === 'an' ? (/pot|set/.test(def.id) ? 'potentiometre' : 'mesure') : q.k === 'out' ? OUT[def.sim?.role ?? ''] ?? (def.id === 'd-led' ? 'led' : 'sortie') : def.cat === 'capt' || /^sn-/.test(def.id) ? 'capteur' : PRE[def.sim?.by ?? ''] ?? 'contact';
    return { q, n: x.name(`${pre}${tag ? `_${tag}` : ''}${term}`), c: s.label || def.name };
  });
  const rank = { in: 0, an: 1, out: 2 }, sorted = [...rows].sort((a, b) => rank[a.q.k] - rank[b.q.k]), pad = Math.max(...sorted.map((r) => `const int ${r.n} = ${pinCode(r.q.a)};`.length));
  const decl = ['// Broches', ...sorted.map((r) => `${`const int ${r.n} = ${pinCode(r.q.a)};`.padEnd(pad)}   // ${r.c}${r.q.k === 'an' ? '' : r.q.low ? ', actif à LOW' : r.q.k === 'in' ? ', actif à HIGH' : ''}`)];
  const setup = sorted.flatMap((r) => {
    if (r.q.k === 'an') return [];
    if (r.q.k === 'out') return r.q.low ? resting(x, r.n, true) : [`pinMode(${r.n}, OUTPUT);`];
    return [`pinMode(${r.n}, ${r.q.need === 'p' ? 'INPUT_PULLUP' : r.q.need && x.esp ? 'INPUT_PULLDOWN' : 'INPUT'});${r.q.need === 'm' && !x.esp ? '   // prévoyez 10 kΩ entre cette broche et GND' : ''}`];
  });
  const ins = sorted.filter((r) => r.q.k === 'in'), outs = sorted.filter((r) => r.q.k === 'out'), ans = sorted.filter((r) => r.q.k === 'an'), loop: string[] = [];
  const read = (r: (typeof rows)[number]) => `digitalRead(${r.n}) == ${r.q.low ? 'LOW' : 'HIGH'}`, level = (r: (typeof rows)[number]) => (r.q.low ? 'LOW : HIGH' : 'HIGH : LOW');
  if (outs.length && ins.length) loop.push(`// Exemple à remplacer : ${ins[0].q.x.s.tag || ins[0].c} commande ${outs[0].q.x.s.tag || outs[0].c}`, `digitalWrite(${outs[0].n}, ${read(ins[0])} ? ${level(outs[0])});`);
  else if (outs.length && /^(led|voyant)/.test(outs[0].n)) loop.push(`// Exemple à remplacer : ${outs[0].q.x.s.tag || outs[0].c} clignote`, `digitalWrite(${outs[0].n}, millis() / 500 % 2 ? ${level(outs[0])});`);
  else if (outs.length) loop.push(`// digitalWrite(${outs[0].n}, ${outs[0].q.low ? 'LOW' : 'HIGH'});   // met en marche ${outs[0].q.x.s.tag || outs[0].c}`);
  const show = [...ans.map((r) => ({ r, v: `analogRead(${r.n})` })), ...(outs.length ? ins.slice(1) : ins).map((r) => ({ r, v: read(r) }))];
  if (show.length) {
    const h = x.name('heure_mesures');
    decl.push('', `unsigned long ${h} = 0;`);
    loop.push(...(loop.length ? [''] : []), '// Chaque demi-seconde, l’état des entrées dans le moniteur série', `if (millis() - ${h} >= 500) {`, `  ${h} = millis();`, ...show.map(({ r, v }, i) => `  Serial.print("${i ? '   ' : ''}${r.q.x.s.tag || r.c}${by(r.q) ? ` ${r.q.x.def.terms[r.q.t].n}` : ''} : "); Serial.print${i === show.length - 1 ? 'ln' : ''}(${v});`), '}');
  }
  return { decl, setup, loop };
}

/** Broches d'un bus : la bibliothèque les connaît. */
const BUS = /^(SDA|SCL|SCK|MOSI|MISO)$/;
/** Bornes que le code d'un module ne nomme pas : on en garde la broche. */
const rest = (m: Module, x: Use): Piece => ({ decl: [`// ${[m.s.tag, m.s.label ?? m.def.name].filter(Boolean).join(' : ')}`, ...[...m.at].map(([t, a]) => `const int ${x.name(ascii(t), true)} = ${pinCode(a)};`)] });

/** Croquis de départ d'une carte. */
export function starter(project: string, d: Device, model: Model, near: Around): string {
  const esp = MODELS[model].esp, baud = esp ? 115200 : 9600, busy = [...near.lines.map((l) => l.a), ...near.mods.flatMap((m) => [...m.at.values()])], head = `// Programme de ${d.tag} (${d.name}), projet « ${project.replace(/\s+/g, ' ')} »\n`;
  let t = `${head}\nvoid setup() {\n  Serial.begin(${baud});\n}\n\nvoid loop() {\n}\n`;
  if (!near.lines.length && !near.mods.length) {
    const led = model === 'c3' ? '8' : esp ? '' : '13';
    return insert(t, led ? { decl: [`const int led = ${led};   // LED de la carte`], setup: ['pinMode(led, OUTPUT);'], loop: ['digitalWrite(led, millis() / 500 % 2);   // clignote : 0,5 s allumée, 0,5 s éteinte'] } : { decl: ['unsigned long heure = 0;'], loop: ['if (millis() - heure >= 1000) {', '  heure = millis();', '  Serial.println("Bonjour");', '}'] }, baud).text;
  }
  // Les broches simples d'abord : leurs constantes sont en tête, leur exemple au début de loop().
  const x = use(t, model, busy);
  t = insert(t, plain(near.lines, x), baud).text;
  for (const m of near.mods) t = add(t, model, busy, m, baud).text;
  return t;
}
/** Ajoute le code d'un module raccordé. */
export function add(text: string, model: Model, busy: Iterable<string>, m: Module, baud = MODELS[model].esp ? 115200 : 9600) {
  const x = use(text, model, busy, m), asked = new Set<string>(), { pin } = x;
  if (!m.recipe) return insert(text, rest(m, x), baud);
  const p = m.recipe.make({ ...x, pin: (t, k) => { asked.add(t); return pin(t, k); } }), more = [...m.at].filter(([t]) => !asked.has(t) && !BUS.test(t));
  return insert(text, more.length ? { ...p, decl: [...(p.decl ?? []), ...more.map(([t, a]) => `const int ${x.name(ascii(t), true)} = ${pinCode(a)};   // borne ${t}, libre d’emploi`)] } : p, baud);
}
