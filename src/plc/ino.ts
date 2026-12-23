import { reads, writes, type St } from './compile';
import type { Ctx } from './context';
import { kindOf, type Kind } from './expr';
import type { Device } from './io';
import { ALWAYS, CLOCK, FIRST, NEVER } from './machine';
import { all, bodies, fold, today, uniq, writer, type Lang } from './text';

/*
 * Croquis Arduino tiré d'un programme en Ladder ou en GRAFCET. Il n'emploie que des tableaux, des fonctions et des types simples :
 * il se lit sans connaissance particulière, et convient à toutes les cartes. Chaque nom commence par ce qu'il désigne (e_, s_, m_, t_, c_) :
 * les cartes réservent déjà des noms comme B1, D2 ou T1.
 */
const TYPE: Record<Kind, string> = { bool: 'bool', int: 'int16_t', real: 'float', time: 'uint32_t' };
/** Un nom de variable n'a ni accent ni signe. */
export const ascii = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe').replace(/Œ/g, 'OE').replace(/æ/g, 'ae').replace(/ø/gi, 'o').replace(/ß/g, 'ss').replace(/[^A-Za-z0-9_]+/g, '_').replace(/__+/g, '_').replace(/^_+|_+$/g, '');
/** Broche telle qu'on l'écrit dans un programme : D13 est la broche 13, GPIO4 la broche 4, A0 garde son nom. */
export const pinCode = (a: string) => (a.startsWith('A') ? a : a.replace(/^\D+/, ''));
const text = (s: string) => s.replace(/\s+/g, ' ').replace(/\*\//g, '* /').trim();

const HELP: Record<string, string> = {
  ton: `// Retard à la montée : vrai quand l'entrée est vraie depuis « duree »
void ton(uint8_t t, bool entree, uint32_t duree) {
  if (!entree) { tempo_marche[t] = false; tempo_ecoule[t] = 0; }
  else if (!tempo_marche[t]) { tempo_marche[t] = true; tempo_debut[t] = maintenant; tempo_ecoule[t] = 0; }
  else tempo_ecoule[t] = min(maintenant - tempo_debut[t], duree);
  tempo_fini[t] = entree && tempo_ecoule[t] >= duree;
}`,
  tof: `// Retard à la retombée : reste vrai pendant « duree » après l'entrée
void tof(uint8_t t, bool entree, uint32_t duree) {
  if (entree) { tempo_fini[t] = true; tempo_marche[t] = false; tempo_ecoule[t] = 0; }
  else if (tempo_fini[t]) {
    if (!tempo_marche[t]) { tempo_marche[t] = true; tempo_debut[t] = maintenant; }
    tempo_ecoule[t] = min(maintenant - tempo_debut[t], duree);
    if (tempo_ecoule[t] >= duree) { tempo_fini[t] = false; tempo_marche[t] = false; }
  }
}`,
  tp: `// Impulsion : vrai pendant « duree » à partir du front montant de l'entrée
void tp(uint8_t t, bool entree, uint32_t duree) {
  if (entree && !tempo_avant[t] && !tempo_marche[t]) { tempo_marche[t] = true; tempo_debut[t] = maintenant; }
  if (tempo_marche[t]) {
    tempo_ecoule[t] = min(maintenant - tempo_debut[t], duree);
    if (tempo_ecoule[t] >= duree) tempo_marche[t] = false;
  } else if (!entree) tempo_ecoule[t] = 0;
  tempo_fini[t] = tempo_marche[t];
  tempo_avant[t] = entree;
}`,
  ctu: `// Compteur : ajoute 1 à chaque front montant, atteint à « cible »
void ctu(uint8_t c, bool entree, bool raz, int16_t cible) {
  if (raz) compte[c] = 0;
  else if (entree && !compte_avant[c] && compte[c] < 32767) compte[c]++;
  compte_avant[c] = entree;
  compte_fini[c] = compte[c] >= cible;
}`,
  ctd: `// Décompteur : retire 1 à chaque front montant, atteint à 0
void ctd(uint8_t c, bool entree, bool charge, int16_t depart) {
  if (charge) compte[c] = depart;
  else if (entree && !compte_avant[c] && compte[c] > -32768) compte[c]--;
  compte_avant[c] = entree;
  compte_fini[c] = compte[c] <= 0;
}`,
  cadence: `// Clignotement : vrai pendant la première moitié de chaque période
bool cadence(uint32_t periode) { return maintenant % periode < periode / 2; }`,
  borne: `// Garde un résultat dans les limites d'un entier de 16 bits
int16_t borne(int32_t v) { return v < -32768 ? -32768 : v > 32767 ? 32767 : v; }`,
  arrondi: `// Arrondit à l'entier le plus proche, dans les limites de 16 bits
int16_t arrondi(float v) { return v <= -32768 ? -32768 : v >= 32767 ? 32767 : lrint(v); }`,
  octet: `// Garde une valeur entre 0 et 255
uint8_t octet(int32_t v) { return v < 0 ? 0 : v > 255 ? 255 : v; }`,
};

export function inoText(c: Ctx, project: string, date = today()): string {
  const { code, names, prog } = c, one = uniq(), id = new Map<string, string>(), info = new Map(c.vars.map((v) => [v.a, v])), local = new Map(code.locals.map((l) => [l.n, l])), help = new Set<string>();
  const rd = new Set<string>(), wr = new Set<string>();
  for (const b of code.blocks) { reads(b.body, rd); writes(b.body, wr); }
  const used = new Set([...rd, ...wr]), points = c.dev?.points ?? [];
  const nice = (a: string) => ascii(names.name(a) ?? a.replace('.', '_')) || a.replace('.', '_');
  const give = (a: string, pre: string, n: string) => { const m = one(`${pre}${n}`); id.set(a, m); return m; };
  const note = (s?: string) => (s ? `   // ${text(s)}` : '');

  /* Broches, dans l'ordre de la carte. Une broche écrite par le programme est une sortie, même s'il la lit aussi. */
  const pins = points.flatMap((q) => {
    const num = used.has(`${q.a}:n`), bit = used.has(q.a), out = wr.has(q.a) || wr.has(`${q.a}:n`), v = info.get(q.a);
    if (!num && !bit) return [];
    const n = nice(q.a), pre = out ? 's_' : 'e_';
    return [{ q, out, pin: one(`pin_${n}`), up: !out && !!v?.up, c: [q.a, v?.c].filter(Boolean).join(' : '), bit: bit ? give(q.a, pre, n) : '', num: num ? give(`${q.a}:n`, pre, bit ? `${n}_valeur` : n) : '' }];
  });
  const mem = [...used].filter((a) => /^M/.test(a) && a !== ALWAYS && a !== NEVER && !(a in CLOCK)).sort().map((a) => ({ a, n: a === FIRST ? give(a, '', 'premier_cycle') : give(a, 'm_', nice(a)), t: kindOf(a), c: info.get(a)?.c }));
  const tempos = code.locals.filter((l) => l.t === 'ton' || l.t === 'tof' || l.t === 'tp'), counts = code.locals.filter((l) => l.t === 'ctu' || l.t === 'ctd');
  for (const l of tempos) { const m = /^#([dx])(\d+)$/.exec(l.n); give(l.n, 't_', m ? (m[1] === 'x' ? `etape_${m[2]}` : `retard_${m[2]}`) : nice(l.n)); }
  for (const l of counts) give(l.n, 'c_', nice(l.n));
  const NAME: Record<string, string> = { r: 'courant_', f: 'front_', t: 'franchie_', m: 'avant_', p: 'avant_etape_' };
  const bits = code.locals.filter((l) => l.t === 'bool' || l.t === 'int' || l.t === 'real');
  for (const l of bits) { const m = /^#([a-z])(.+)$/.exec(l.n); if (m) give(l.n, NAME[m[1]], m[2]); else if (l.n[0] === 'X') give(l.n, 'etape_', l.n.slice(1)); else give(l.n, 'c_', nice(l.n)); }

  const at = (a: string) => id.get(a) ?? a, ask = (f: string) => { help.add(f); return f; };
  const L: Lang = {
    v(a) {
      if (a === ALWAYS) return 'true';
      if (a === NEVER) return 'false';
      if (a in CLOCK) return `${ask('cadence')}(${CLOCK[a]})`;
      const m = /^([TCX]\d+)\.(ET|CV|T)$/.exec(a);
      if (m) return m[2] === 'T' ? `tempo_ecoule[${at(`#x${m[1].slice(1)}`)}]` : m[2] === 'ET' ? `tempo_ecoule[${at(m[1])}]` : local.get(m[1])?.t === 'int' ? at(m[1]) : `compte[${at(m[1])}]`;
      const t = local.get(a)?.t;
      return t === 'ton' || t === 'tof' || t === 'tp' ? `tempo_fini[${at(a)}]` : t === 'ctu' || t === 'ctd' ? `compte_fini[${at(a)}]` : at(a);
    },
    lit: (v, t) => (t === 'bool' ? (v ? 'true' : 'false') : t === 'time' ? `${v}UL` : t === 'real' ? `${/[.e]/.test(String(v)) ? v : `${v}.0`}f` : Math.abs(v) > 32767 ? `${v}L` : String(v)),
    not: '!', and: '&&', or: '||',
    cmp: { '=': '==', '<>': '!=', '<': '<', '>': '>', '<=': '<=', '>=': '>=' }, ari: { '+': '+', '-': '-', '*': '*', '/': '/', mod: '%' },
    wide: (s) => `(int32_t)${s}`,
    real: (s, from) => (from === 'dint' ? `(float)(${s})` : `(float)${s}`),
    narrow(s, from, byte) { const w = from === 'real' ? `${ask('arrondi')}(${s})` : from === 'time' ? `(int32_t)${s}` : s; return byte ? `${ask('octet')}(${w})` : from === 'real' ? w : `${ask('borne')}(${w})`; },
    time: (s) => (/^-?\d+$/.test(s) ? `${Math.max(0, Number(s))}UL` : `${s} > 0 ? ${s} : 0`),
  };
  const W = writer(L), emit = (l: St[], ind: string, out: string[]) => {
    const put = (s: string) => out.push(...fold(ind + s, `${ind}    `));
    for (const s of l) switch (s.k) {
      case 'note': if (out.length) out.push(''); out.push(`${ind}// ${text(s.s)}`); break;
      case 'let': { const t = `${L.v(s.to)} = ${W.value(s.to, s.x)};`, c = s.to.startsWith('#t') ? note(local.get(s.to)?.note) : ''; put(ind.length + t.length + c.length > 110 ? t : t + c); break; }
      case 'if': { const c = W.fixed(s.c); if (c !== undefined) { if (c) emit(s.y, ind, out); break; } } if (s.y.length === 1 && s.y[0].k === 'let') { put(`if (${W.ex(s.c)}) ${L.v(s.y[0].to)} = ${W.value(s.y[0].to, s.y[0].x)};`); break; } put(`if (${W.ex(s.c)}) {`); emit(s.y, `${ind}  `, out); out.push(`${ind}}`); break;
      case 'tim': put(`${ask(s.op)}(${at(s.t)}, ${W.ex(s.x)}, ${W.time(s.pt)});`); break;
      case 'cnt': put(`${ask(s.op)}(${at(s.c)}, ${W.ex(s.x)}, ${W.ex(s.r)}, ${W.int(s.pv)});`); break;
    }
  };
  /* Une fonction par partie, avec ses variables de travail. */
  const parts = code.blocks.filter((b) => b.body.some((s) => s.k !== 'note')).map((b) => {
    const part = prog.parts.find((x) => x.id === b.part)!, fn = one(`${part.k === 'sfc' ? 'grafcet' : 'ladder'}_${ascii(b.name) || 'programme'}`), body: string[] = [], tmp = new Set<string>();
    emit(b.body, '  ', body);
    for (const s of all(b.body)) if (s.k === 'let' && local.get(s.to)?.temp) tmp.add(at(s.to));
    return { fn, name: b.name, k: part.k, body: [...(tmp.size ? [...foldList(`  bool ${[...tmp].join(', ')};`), ''] : []), ...body] };
  });

  const out: string[] = [], block = (title: string, l: string[]) => { if (l.length) out.push('', `// ${title}`, ...l); }, col = (l: [string, string | undefined][]) => { const w = Math.max(...l.map(([s]) => s.length)); return l.map(([s, n]) => (n ? s + ' '.repeat(w - s.length) + note(n) : s)); };
  out.push('/*', `  Programme de ${text(prog.dev || 'la carte')}${c.dev ? ` (${text(c.dev.name)})` : ''}, projet « ${text(project)} »`, `  Écrit avec Schémélec le ${date}`, '',
    ...howTo(c.dev), '*/');
  block('Broches', col(pins.map((p) => [`const uint8_t ${p.pin} = ${pinCode(p.q.a)};`, p.c])));
  block('Entrées et sorties', col(pins.flatMap((p): [string, string | undefined][] => [...(p.bit ? [[`bool ${p.bit} = false;`, undefined] as [string, undefined]] : []), ...(p.num ? [[`${p.out ? 'uint8_t' : 'int16_t'} ${p.num} = 0;`, p.out ? 'de 0 à 255' : undefined] as [string, string | undefined]] : [])])));
  if (mem.length) block('Mémoires', col(mem.map((m) => [`${TYPE[m.t]} ${m.n} = ${m.a === FIRST ? 'true' : m.t === 'bool' ? 'false' : '0'};`, m.a === FIRST ? 'premier cycle après la mise en marche' : m.c])));
  const held = bits.filter((l) => !l.temp), step = held.filter((l) => /^X/.test(l.n)), rest = held.filter((l) => !step.includes(l));
  if (step.length) block('Étapes du GRAFCET', col(step.map((l) => [`bool ${at(l.n)} = ${l.init ? 'true' : 'false'};`, l.note?.replace(/^étape \d+(?: : )?/, '') || undefined])));
  if (rest.length) block('Mémoires de travail', col(rest.map((l) => [`${TYPE[l.t as Kind]} ${at(l.n)} = ${l.t === 'bool' ? 'false' : l.init ?? 0};`, info.get(l.n)?.c ?? l.note])));
  if (tempos.length) block('Temporisations', [...foldList(`enum { ${tempos.map((l) => at(l.n)).join(', ')}, NB_TEMPOS };`), `bool tempo_fini[NB_TEMPOS], tempo_marche[NB_TEMPOS]${help.has('tp') ? ', tempo_avant[NB_TEMPOS]' : ''};`, 'uint32_t tempo_debut[NB_TEMPOS], tempo_ecoule[NB_TEMPOS];']);
  if (counts.length) block('Compteurs', [...foldList(`enum { ${counts.map((l) => at(l.n)).join(', ')}, NB_COMPTEURS };`), 'int16_t compte[NB_COMPTEURS];', 'bool compte_fini[NB_COMPTEURS], compte_avant[NB_COMPTEURS];']);
  out.push('', `uint32_t maintenant = 0;   // heure du cycle en cours, en millisecondes`);
  for (const [k, s] of Object.entries(HELP)) if (help.has(k)) out.push('', ...s.split('\n'));
  for (const p of parts) out.push('', `// ${p.k === 'sfc' ? 'GRAFCET' : 'Ladder'} : ${text(p.name)}`, `void ${p.fn}() {`, ...p.body, '}');
  out.push('', 'void setup() {', ...pins.filter((p) => p.out || p.bit).map((p) => `  pinMode(${p.pin}, ${p.out ? 'OUTPUT' : p.up ? 'INPUT_PULLUP' : 'INPUT'});`), '}');
  out.push('', 'void loop() {', '  // Un cycle toutes les 10 ms, comme un automate : les rebonds des contacts sont ainsi filtrés.', '  if (millis() - maintenant < 10) return;', '  maintenant = millis();');
  const ins = pins.filter((p) => !p.out), outs = pins.filter((p) => p.out);
  if (ins.length) out.push('', '  // Lecture des entrées', ...ins.flatMap((p) => [...(p.bit ? [`  ${p.bit} = digitalRead(${p.pin}) == ${p.up ? 'LOW' : 'HIGH'};`] : []), ...(p.num ? [`  ${p.num} = analogRead(${p.pin});`] : [])]));
  out.push('', ...parts.map((p) => `  ${p.fn}();`));
  if (outs.length) out.push('', '  // Commande des sorties', ...outs.map((p) => (p.num && wr.has(`${p.q.a}:n`) ? `  analogWrite(${p.pin}, ${p.num});` : `  digitalWrite(${p.pin}, ${p.bit} ? HIGH : LOW);`)));
  if (used.has(FIRST)) out.push('', `  ${at(FIRST)} = false;`);
  out.push('}', '');
  return out.join('\n');
}
/** Carte à choisir dans l'IDE Arduino. Les noms sont ceux des fichiers boards.txt d'Arduino et d'Espressif. */
const IDE: Record<string, string> = { 'mcu-uno': 'Arduino UNO', 'mcu-nano': 'Arduino Nano', 'mcu-c3': 'ESP32C3 Dev Module', 'mcu-s3': 'ESP32S3 Dev Module', 'mcu-s3m': 'ESP32S3 Dev Module' };
/** Mode d'emploi, en tête de chaque croquis. */
export function howTo(d?: Device): string[] {
  const id = d?.head?.def.id ?? '', esp = id.startsWith('mcu-') && !/^mcu-(uno|nano)/.test(id), l = [
    'Ouvrez ce fichier dans l’IDE Arduino. Il propose de le ranger dans un dossier du même nom : acceptez.',
    ...(esp ? ['Gestionnaire de cartes : installez « esp32 » par Espressif Systems, si ce n’est pas fait.'] : []),
    `Menu Outils : choisissez la carte${IDE[id] ? ` « ${IDE[id]} »` : ''}${id === 'mcu-c3' || id === 'mcu-s3m' ? ', « USB CDC On Boot : Enabled »,' : ''} et le port.`,
    'Cliquez sur « Téléverser ».'];
  return l.map((s, i) => `  ${i + 1}. ${s}`);
}
/** Longue liste : coupée après une virgule. */
function foldList(s: string, max = 110): string[] {
  const out: string[] = [], l = s.split(', ');
  let line = '';
  l.forEach((x, i) => { const w = i < l.length - 1 ? `${x},` : x; if (line && line.length + w.length + 1 > max) { out.push(line); line = `    ${w}`; } else line = line ? `${line} ${w}` : w; });
  return [...out, line];
}
/** Le programme peut-il s'exporter ? Un programme incomplet donnerait un fichier faux. */
export const ready = (c: Ctx) => !c.issues.some((i) => i.level === 'error') && bodies(c.code).some((s) => s.k !== 'note');
