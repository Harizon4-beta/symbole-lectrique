import type { Board } from './board';
import type { Val } from './ops';
import { fixed, format, inBase, parseInteger, parseReal, printFloat, scanf } from './format';
import { AGAIN, Halt, type Vm } from './vm';

/* Fonctions internes de la carte. La clé est le nom de la fonction, « Classe.fonction » pour un objet dont `s[i]` est l'adresse, et ses types s'il en faut. */

type M = Vm<Board>;
type Fn = (m: M, s: any[], i: number, n: number) => Val | void | typeof AGAIN;
const bool = (b: boolean) => (b ? 1 : 0), single = (m: M) => !m.b.target.esp;
const one = (f: (x: number) => number): Fn => (_m, s, i) => f(s[i]), pair = (f: (x: number, y: number) => number): Fn => (_m, s, i) => f(s[i], s[i + 1]);
/** Hasard d'avr-libc : la même suite que sur une vraie carte. */
const next = (x: number) => { x ||= 123459876; const hi = Math.trunc(x / 127773), lo = x % 127773; x = 16807 * lo - 2836 * hi; return x < 0 ? x + 0x7fffffff : x; };
const put = (m: M, at: number, t: string) => { m.host.print(m, at, t); return t.length; };
const cmpText = (a: string, b: string) => { const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a.charCodeAt(i) - b.charCodeAt(i); return a.length > n ? a.charCodeAt(n) : b.length > n ? -b.charCodeAt(n) : 0; };
const lower = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase()), upper = (s: string) => s.replace(/[a-z]/g, (c) => c.toUpperCase());
/** Entier long écrit dans une base : l'ESP32 garde le signe, les cartes Arduino montrent les bits. */
const long = (m: M, v: number, base: number) => inBase(v < 0 && base !== 10 && single(m) ? v + 2 ** 32 : v, base, false);
const int = (v: bigint, max: number) => Number(v > BigInt(max) ? max : v < BigInt(-max - 1) ? -max - 1 : v);
const rest = (s: Val[], i: number, n: number, from: number) => s.slice(i + from, i + n);
/** Broches d'un port, et sorte de registre : 0 pour PIN, 1 pour DDR, 2 pour PORT. */
const port = (r: number): [number[], number] => [[[8, 9, 10, 11, 12, 13], [14, 15, 16, 17, 18, 19], [0, 1, 2, 3, 4, 5, 6, 7]][Math.floor(r / 3)], r % 3];

export const CORE_NATIVES: Record<string, Fn> = {
  /* ── Temps ── */
  millis: (m) => { m.us += 1; return Math.floor(m.us / 1000); },
  micros: (m) => { m.us += 2; return single(m) ? Math.floor(m.us / 4) * 4 : Math.floor(m.us); },
  esp_timer_get_time: (m) => BigInt(Math.floor(m.us)),
  delay: (m, s, i) => m.sleep(s[i] * 1000),
  vTaskDelay: (m, s, i) => m.sleep(s[i] * 1000),
  delayMicroseconds: (m, s, i) => m.sleep(s[i]), __usleep: (m, s, i) => m.sleep(s[i]),

  /* ── Broches ── */
  pinMode: (m, s, i) => m.host.mode(m, s[i], s[i + 1]),
  digitalWrite: (m, s, i) => { m.us += 3; m.host.write(m, s[i], s[i + 1] ? 1 : 0); },
  digitalRead: (m, s, i) => { m.us += 3; return m.host.read(m, s[i]); },
  analogRead: (m, s, i) => { const v = m.host.analog(m, s[i]); if (v !== AGAIN) m.us += single(m) ? 104 : 40; return v; },
  analogReadMilliVolts: (m, s, i) => { const v = m.host.analog(m, s[i]); return v === AGAIN ? v : Math.round((v as number) / m.host.adc * 3300); },
  analogReadResolution: (m, s, i) => { m.host.adc = 2 ** s[i] - 1; },
  analogWriteResolution: (m, s, i) => m.host.resolution(s[i], s[i + 1]),
  analogWriteFrequency: () => undefined,
  analogWrite: (m, s, i) => { m.us += 5; m.host.pwm(m, s[i], s[i + 1]); },
  ledcAttach: (m, s, i) => bool(m.host.attach(m, s[i], s[i + 1], s[i + 2])),
  ledcWrite: (m, s, i) => bool(m.host.ledc(m, s[i], s[i + 1])),
  ledcRead: (m, s, i) => m.host.duty(s[i]),
  ledcWriteTone: (m, s, i) => { m.host.tone(m, s[i], s[i + 1], 0); return s[i + 1]; },
  ledcDetach: (m, s, i) => { m.host.mode(m, s[i], 1); return 1; },
  rgbLedWrite: () => undefined,
  pulseIn: (m, s, i) => m.host.pulse(m, s[i], s[i + 1], s[i + 2]),
  tone: (m, s, i) => m.host.tone(m, s[i], s[i + 1], s[i + 2]),
  noTone: (m, s, i) => m.host.tone(m, s[i], 0, 0),
  attachInterrupt: (m, s, i) => m.host.watch(m, s[i], s[i + 1], s[i + 2]),
  detachInterrupt: (m, s, i) => m.host.watch(m, s[i], 0, 0),
  __mask: (m, s, i) => { m.masked = !!s[i]; },
  __alarm: (m, s, i) => m.host.timer(m, `h${s[i]}`, s[i + 1], Number(s[i + 4]), Number(s[i + 5]) || Infinity, s[i + 2], Number(s[i + 3])),
  // Registres des ports : pour chaque port, PIN lit les niveaux, DDR choisit les sorties, PORT commande les sorties et les résistances de rappel.
  __portGet: (m, s, i) => {
    const [pins, k] = port(s[i]);
    let v = 0;
    for (const [b, pin] of pins.entries()) {
      const p = m.host.ports.get(pin), out = p?.m === 'out';
      if (k === 1 ? out : k === 2 ? p?.m === 'up' || (out && p!.v >= 0.5) : false) v |= 1 << b;
      if (!k) { const l = m.host.read(m, pin); if (l === AGAIN) return AGAIN; if (l) v |= 1 << b; }
    }
    return v;
  },
  __portSet: (m, s, i) => {
    const [pins, k] = port(s[i]), v = s[i + 1], h = m.host;
    for (const [b, pin] of pins.entries()) {
      const p = h.ports.get(pin), out = p?.m === 'out', on = p?.m === 'up' || (out && p!.v >= 0.5), bit = (v >> b) & 1;
      if (k === 1) { if (!!bit !== out) h.set(m, pin, bit ? { m: 'out', v: Number(on) } : { m: on ? 'up' : 'in', v: 0 }); }
      else if (k === 2 || bit) { const w = k ? bit : Number(!on); if (out) h.write(m, pin, w); else if (!!w !== on) h.set(m, pin, { m: w ? 'up' : 'in', v: 0 }); }
    }
  },

  /* ── Hasard ── */
  random: (m, s, i) => {
    const h = m.host, k = Math.abs(s[i]);
    if (!k) return 0;
    if (single(m)) { h.seed = next(h.seed); return h.seed % s[i]; }
    if (!h.seeded) return Math.floor(Math.random() * 4294967296) % k;
    h.wide = BigInt.asUintN(64, h.wide * 6364136223846793005n + 1n);
    return Number((h.wide >> 32n) & 0x7fffffffn) % k;
  },
  randomSeed: (m, s, i) => { if (s[i]) { m.host.seed = s[i] % 0x7fffffff; m.host.wide = BigInt(s[i]); m.host.seeded = true; } },
  rand: (m) => { m.host.dice = next(m.host.dice); return m.host.dice & (single(m) ? 0x7fff : 0x7fffffff); },
  srand: (m, s, i) => { m.host.dice = s[i]; },
  esp_random: () => Math.floor(Math.random() * 4294967296),

  /* ── Calcul ── */
  __nan: () => NaN, __inf: () => Infinity,
  sin: one(Math.sin), cos: one(Math.cos), tan: one(Math.tan), asin: one(Math.asin), acos: one(Math.acos), atan: one(Math.atan), sinh: one(Math.sinh), cosh: one(Math.cosh), tanh: one(Math.tanh),
  exp: one(Math.exp), log: one(Math.log), log10: one(Math.log10), log2: one(Math.log2), sqrt: one(Math.sqrt), cbrt: one(Math.cbrt), floor: one(Math.floor), ceil: one(Math.ceil), trunc: one(Math.trunc), fabs: one(Math.abs),
  pow: pair((x, y) => (Math.abs(x) === 1 && !Number.isFinite(y) ? 1 : x ** y)), atan2: pair(Math.atan2), fmod: pair((x, y) => x % y), hypot: pair(Math.hypot),
  fmin: pair((x, y) => (Number.isNaN(x) ? y : Number.isNaN(y) ? x : Math.min(x, y))), fmax: pair((x, y) => (Number.isNaN(x) ? y : Number.isNaN(y) ? x : Math.max(x, y))),
  round: one((x) => Math.sign(x) * Math.floor(Math.abs(x) + 0.5)), lround: one((x) => Math.sign(x) * Math.floor(Math.abs(x) + 0.5)),
  lrint: one((x) => { const f = Math.floor(x), d = x - f; return d < 0.5 ? f : d > 0.5 ? f + 1 : f % 2 ? f + 1 : f; }),
  isnan: one((x) => bool(Number.isNaN(x))), isinf: one((x) => (x === Infinity ? 1 : x === -Infinity ? 1 : 0)),

  /* ── Mémoire et textes du C ── */
  malloc: (m, s, i) => m.malloc(s[i]), free: (m, s, i) => m.release(s[i]),
  realloc: (m, s, i) => { const p = s[i], a = m.malloc(s[i + 1]); if (a && p) { m.mem.copyWithin(a, p, p + Math.min(m.sizeOf(p), s[i + 1])); m.release(p); } return a; },
  memset: (m, s, i) => { m.check(s[i], s[i + 2]); m.mem.fill(s[i + 1], s[i], s[i] + s[i + 2]); return s[i]; },
  memcpy: (m, s, i) => { m.check(s[i], s[i + 2]); m.check(s[i + 1], s[i + 2]); m.mem.copyWithin(s[i], s[i + 1], s[i + 1] + s[i + 2]); return s[i]; },
  memcmp: (m, s, i) => { for (let k = 0; k < s[i + 2]; k++) { const d = m.mem[s[i] + k] - m.mem[s[i + 1] + k]; if (d) return d; } return 0; },
  strlen: (m, s, i) => m.cstr(s[i]).length,
  strcmp: (m, s, i) => cmpText(m.cstr(s[i]), m.cstr(s[i + 1])), strncmp: (m, s, i) => cmpText(m.cstr(s[i], s[i + 2]), m.cstr(s[i + 1], s[i + 2])),
  strcasecmp: (m, s, i) => cmpText(lower(m.cstr(s[i])), lower(m.cstr(s[i + 1]))), strncasecmp: (m, s, i) => cmpText(lower(m.cstr(s[i], s[i + 2])), lower(m.cstr(s[i + 1], s[i + 2]))),
  strcpy: (m, s, i) => { m.setStr(s[i], m.cstr(s[i + 1])); return s[i]; },
  strncpy: (m, s, i) => { const t = m.cstr(s[i + 1], s[i + 2]); m.check(s[i], s[i + 2]); for (let k = 0; k < s[i + 2]; k++) m.mem[s[i] + k] = t.charCodeAt(k) || 0; return s[i]; },
  strcat: (m, s, i) => { m.setStr(s[i] + m.cstr(s[i]).length, m.cstr(s[i + 1])); return s[i]; },
  strncat: (m, s, i) => { m.setStr(s[i] + m.cstr(s[i]).length, m.cstr(s[i + 1], s[i + 2])); return s[i]; },
  strchr: (m, s, i) => { const t = m.cstr(s[i]), k = `${t}\0`.indexOf(String.fromCharCode(s[i + 1] & 255)); return k < 0 ? 0 : s[i] + k; },
  strrchr: (m, s, i) => { const k = `${m.cstr(s[i])}\0`.lastIndexOf(String.fromCharCode(s[i + 1] & 255)); return k < 0 ? 0 : s[i] + k; },
  strstr: (m, s, i) => { const k = m.cstr(s[i]).indexOf(m.cstr(s[i + 1])); return k < 0 ? 0 : s[i] + k; },
  strpbrk: (m, s, i) => { const t = m.cstr(s[i]), w = m.cstr(s[i + 1]), k = [...t].findIndex((c) => w.includes(c)); return k < 0 ? 0 : s[i] + k; },
  strspn: (m, s, i) => { const t = m.cstr(s[i]), w = m.cstr(s[i + 1]), k = [...t].findIndex((c) => !w.includes(c)); return k < 0 ? t.length : k; },
  strcspn: (m, s, i) => { const t = m.cstr(s[i]), w = m.cstr(s[i + 1]), k = [...t].findIndex((c) => w.includes(c)); return k < 0 ? t.length : k; },
  atoi: (m, s, i) => Number(BigInt.asIntN(m.b.target.int * 8, parseInteger(m.cstr(s[i])).v)), atol: (m, s, i) => Number(BigInt.asIntN(32, parseInteger(m.cstr(s[i])).v)), atof: (m, s, i) => parseReal(m.cstr(s[i])).v,
  strtol: (m, s, i) => { const r = parseInteger(m.cstr(s[i]), s[i + 2]); if (s[i + 1]) m.put(m.b.target.esp ? 6 : 4, s[i + 1], s[i] + r.n); return int(r.v, 2147483647); },
  strtoul: (m, s, i) => { const r = parseInteger(m.cstr(s[i]), s[i + 2]); if (s[i + 1]) m.put(m.b.target.esp ? 6 : 4, s[i + 1], s[i] + r.n); return Number(BigInt.asUintN(32, r.v)); },
  strtod: (m, s, i) => { const r = parseReal(m.cstr(s[i])); if (s[i + 1]) m.put(m.b.target.esp ? 6 : 4, s[i + 1], s[i] + r.n); return r.v; },
  itoa: (m, s, i) => { m.setStr(s[i + 1], s[i + 2] === 10 ? String(s[i]) : inBase(s[i] < 0 ? s[i] + 2 ** (m.b.target.int * 8) : s[i], s[i + 2], false)); return s[i + 1]; },
  ltoa: (m, s, i) => { m.setStr(s[i + 1], long(m, s[i], s[i + 2])); return s[i + 1]; },
  ultoa: (m, s, i) => { m.setStr(s[i + 1], inBase(s[i], s[i + 2], false)); return s[i + 1]; },
  dtostrf: (m, s, i) => { m.setStr(s[i + 3], fixed(s[i], s[i + 1], s[i + 2], single(m))); return s[i + 3]; },
  sprintf: (m, s, i, n) => { const t = format(m as Vm, m.cstr(s[i + 1]), rest(s, i, n, 2), !single(m)); m.setStr(s[i], t); return t.length; },
  snprintf: (m, s, i, n) => { const t = format(m as Vm, m.cstr(s[i + 2]), rest(s, i, n, 3), !single(m)); if (s[i + 1]) m.setStr(s[i], t.slice(0, s[i + 1] - 1)); return t.length; },
  sscanf: (m, s, i, n) => scanf(m as Vm, m.cstr(s[i]), m.cstr(s[i + 1]), rest(s, i, n, 2) as number[], !single(m)),

  /* ── String ── */
  'String.__str': (m, s, i) => m.setText(s[i], m.cstr(s[i + 1])),
  'String.__chr': (m, s, i) => m.setText(s[i], String.fromCharCode(s[i + 1] & 255)),
  'String.__int': (m, s, i) => m.setText(s[i], long(m, s[i + 1], s[i + 2])),
  'String.__uns': (m, s, i) => m.setText(s[i], inBase(s[i + 1], s[i + 2], false)),
  'String.__ll': (m, s, i) => m.setText(s[i], s[i + 1].toString(s[i + 2])),
  'String.__ull': (m, s, i) => m.setText(s[i], s[i + 1].toString(s[i + 2])),
  'String.__flt': (m, s, i) => m.setText(s[i], fixed(s[i + 1], s[i + 2] + 2, s[i + 2], single(m))),
  'String.__sub': (m, s, i) => { let a = s[i + 2], b = s[i + 3]; const t = m.text(s[i + 1]); if (a > b) [a, b] = [b, a]; m.setText(s[i], a >= t.length ? '' : t.slice(a, Math.min(b, t.length))); },
  'String.length': (m, s, i) => m.text(s[i]).length,
  'String.concat': (m, s, i) => { const t = m.text(s[i + 1]); if (t) m.setText(s[i], m.text(s[i]) + t); return 1; },
  'String.compareTo': (m, s, i) => cmpText(m.text(s[i]), m.text(s[i + 1])),
  'String.equals': (m, s, i) => bool(m.text(s[i]) === m.text(s[i + 1])),
  'String.equalsIgnoreCase': (m, s, i) => bool(lower(m.text(s[i])) === lower(m.text(s[i + 1]))),
  'String.startsWith': (m, s, i) => bool(m.text(s[i]).startsWith(m.text(s[i + 1]), s[i + 2])),
  'String.endsWith': (m, s, i) => bool(m.text(s[i]).endsWith(m.text(s[i + 1]))),
  'String.charAt': (m, s, i) => m.text(s[i]).charCodeAt(s[i + 1]) || 0,
  'String.setCharAt': (m, s, i) => { const t = m.text(s[i]), k = s[i + 1]; if (k < t.length) m.setText(s[i], t.slice(0, k) + String.fromCharCode(s[i + 2] & 255) + t.slice(k + 1)); },
  'String.getBytes': (m, s, i) => { if (!s[i + 2] || !s[i + 1]) return; m.setStr(s[i + 1], m.text(s[i]).slice(s[i + 3], s[i + 3] + s[i + 2] - 1)); },
  'String.c_str': (m, s, i) => m.lend(m.text(s[i])),
  'String.indexOf(char,unsigned int)': (m, s, i) => m.text(s[i]).indexOf(String.fromCharCode(s[i + 1] & 255), s[i + 2]),
  'String.indexOf(const String&,unsigned int)': (m, s, i) => (s[i + 2] >= m.text(s[i]).length ? -1 : m.text(s[i]).indexOf(m.text(s[i + 1]), s[i + 2])),
  'String.lastIndexOf(char,unsigned int)': (m, s, i) => (s[i + 2] >= m.text(s[i]).length ? -1 : m.text(s[i]).lastIndexOf(String.fromCharCode(s[i + 1] & 255), s[i + 2])),
  'String.lastIndexOf(const String&,unsigned int)': (m, s, i) => { const a = m.text(s[i]), b = m.text(s[i + 1]); return !b || !a || b.length > a.length ? -1 : a.lastIndexOf(b, Math.min(s[i + 2], a.length - 1)); },
  'String.replace(char,char)': (m, s, i) => m.setText(s[i], m.text(s[i]).split(String.fromCharCode(s[i + 1] & 255)).join(String.fromCharCode(s[i + 2] & 255))),
  'String.replace(const String&,const String&)': (m, s, i) => { const f = m.text(s[i + 1]); if (f) m.setText(s[i], m.text(s[i]).split(f).join(m.text(s[i + 2]))); },
  'String.remove': (m, s, i) => { const t = m.text(s[i]); if (s[i + 1] < t.length && s[i + 2]) m.setText(s[i], t.slice(0, s[i + 1]) + t.slice(s[i + 1] + s[i + 2])); },
  'String.toLowerCase': (m, s, i) => m.setText(s[i], lower(m.text(s[i]))), 'String.toUpperCase': (m, s, i) => m.setText(s[i], upper(m.text(s[i]))),
  'String.trim': (m, s, i) => m.setText(s[i], m.text(s[i]).replace(/^[ \t-\r]+|[ \t-\r]+$/g, '')),
  'String.toInt': (m, s, i) => Number(BigInt.asIntN(32, parseInteger(m.text(s[i])).v)), 'String.toDouble': (m, s, i) => parseReal(m.text(s[i])).v,

  /* ── Affichage ── */
  'Print.write(unsigned char)': (m, s, i) => put(m, s[i], String.fromCharCode(s[i + 1])),
  'Print.write(const char*)': (m, s, i) => put(m, s[i], m.cstr(s[i + 1])),
  'Print.write(const unsigned char*,unsigned int)': (m, s, i) => { m.check(s[i + 1], s[i + 2]); let t = ''; for (let k = 0; k < s[i + 2]; k++) t += String.fromCharCode(m.mem[s[i + 1] + k]); return put(m, s[i], t); },
  'Print.__int': (m, s, i) => put(m, s[i], s[i + 2] === 10 ? String(s[i + 1]) : s[i + 2] === 0 && single(m) ? String.fromCharCode(s[i + 1] & 255) : inBase(s[i + 1] < 0 ? s[i + 1] + 2 ** 32 : s[i + 1], s[i + 2])),
  'Print.__uns': (m, s, i) => put(m, s[i], s[i + 2] === 0 && single(m) ? String.fromCharCode(s[i + 1] & 255) : inBase(s[i + 1], s[i + 2])),
  'Print.__ll': (m, s, i) => put(m, s[i], s[i + 2] === 10 ? String(s[i + 1]) : inBase(BigInt.asUintN(64, s[i + 1]), s[i + 2])),
  'Print.__ull': (m, s, i) => put(m, s[i], inBase(s[i + 1], s[i + 2])),
  'Print.__flt': (m, s, i) => put(m, s[i], printFloat(s[i + 1], s[i + 2], single(m))),
  'Print.__txt': (m, s, i) => put(m, s[i], m.text(s[i + 1])),
  'Print.printf': (m, s, i, n) => put(m, s[i], format(m as Vm, m.cstr(s[i + 1]), rest(s, i, n, 2), true)),

  /* ── Liaison série ── */
  'HardwareSerial.__open': (m, s, i) => m.host.openSerial(s[i], s[i + 1], ...(({ 1: m.host.model === 'c3' ? [18, 19] : [15, 16], 2: [19, 20] } as Record<number, number[]>)[s[i + 1]] ?? [])),
  'HardwareSerial.__pins': (m, s, i) => m.host.begin(m, s[i], s[i + 1], s[i + 2], s[i + 3]),
  'HardwareSerial.begin': (m, s, i) => m.host.begin(m, s[i], s[i + 1]),
  'HardwareSerial.end': (m, s, i) => m.host.begin(m, s[i], 0),
  'HardwareSerial.availableForWrite': () => 63,
  'HardwareSerial.flush': (m, s, i) => m.host.flush(m, s[i]),
  'Stream.available': (m, s, i) => m.host.input(m, s[i]).length,
  'Stream.read': (m, s, i) => { const q = m.host.input(m, s[i]); return q.length ? q.shift()! : -1; },
  'Stream.peek': (m, s, i) => m.host.input(m, s[i])[0] ?? -1,
  __serialHas: (m) => bool(m.host.typed()),
  'EspClass.getFreeHeap': (m) => m.freeBytes(), 'EspClass.restart': () => { throw new Halt('Le croquis a demandé un redémarrage (ESP.restart)'); },
};
