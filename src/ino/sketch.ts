import { MODELS, type Board, type Model } from './board';
import { Checker, type Built } from './check';
import { Fault, Pre, scan, type Note, type Tok } from './lex';
import { LIB_NATIVES, library } from './libs';
import { CORE_NATIVES } from './natives';
import { Parser } from './parse';
import { CORE, PINS } from './prelude';
import { show, targetOf, type Fn } from './types';
import type { Native } from './vm';

/** Résultat de la lecture d'un croquis. `code` manque s'il contient une erreur ; `missing` : bibliothèques qui ne sont pas simulées. */
export interface Result { errors: Note[]; notes: Note[]; missing: { name: string; line: number }[]; code?: Built }

/* Fonctions internes, dans un ordre fixe : le code traduit les désigne par leur rang. */
const NATIVES: Record<string, Native> = { ...CORE_NATIVES, ...LIB_NATIVES } as unknown as Record<string, Native>;
export const KEYS = Object.keys(NATIVES);
const RANK = new Map(KEYS.map((k, i) => [k, i]));
export const natives: Native[] = KEYS.map((k) => NATIVES[k]);
/** Fonction interne qui réalise `f`. */
function rank(f: Fn): number {
  const n = f.rec ? `${f.rec.n}.${f.n}` : f.n, r = RANK.get(`${n}(${f.ps.map((p) => show(p.t)).join(',')})`) ?? RANK.get(n);
  if (r === undefined) throw new Error(`Fonction interne absente : ${n}(${f.ps.map((p) => show(p.t)).join(',')})`);
  return r;
}

let core: Tok[] | undefined;
const headers = new Map<string, Tok[]>();
/** Fichiers d'en-tête toujours présents : ce qu'ils apportent est déjà là. */
const PLAIN = new Set(['Arduino.h', 'WProgram.h', 'stdint.h', 'stdlib.h', 'string.h', 'stdio.h', 'math.h', 'ctype.h', 'stdbool.h', 'stddef.h', 'limits.h', 'float.h', 'inttypes.h', 'avr/pgmspace.h', 'pgmspace.h', 'binary.h', 'WString.h', 'Print.h', 'Stream.h', 'HardwareSerial.h', 'cmath', 'cstdint', 'cstdlib', 'cstring', 'cstdio', 'algorithm', 'assert.h', 'math.hpp', 'avr/interrupt.h', 'avr/io.h', 'util/delay.h', 'util/atomic.h', 'esp32-hal-ledc.h', 'esp32-hal-timer.h', 'esp_timer.h', 'driver/gpio.h', 'driver/adc.h', 'soc/soc.h', 'soc/rtc_cntl_reg.h', 'freertos/FreeRTOS.h', 'freertos/semphr.h', 'Adafruit_I2CDevice.h', 'Adafruit_SPIDevice.h', 'Adafruit_BusIO_Register.h']);

/** `all` : vérifie aussi les fonctions des bibliothèques dont le croquis ne se sert pas. */
export function build(text: string, model: Model, all = false): Result {
  const { esp } = MODELS[model], out: Result = { errors: [], notes: [], missing: [] };
  core ??= scan(CORE, 1);
  const pre = new Pre((n) => { if (PLAIN.has(n)) return []; const s = library(n); if (s === undefined) return null; let t = headers.get(n); if (!t) headers.set(n, t = scan(s, 1)); return t; });
  for (const [k, v] of esp ? [['ESP32', '1'], ['ARDUINO_ARCH_ESP32', '1'], [model === 'c3' ? 'ESP32C3' : 'ESP32S3', '1'], ['__cpu', model === 'c3' ? '160' : '240'], ['__chip', model === 'c3' ? '"ESP32-C3"' : '"ESP32-S3"']] : [['__AVR__', '1'], ['ARDUINO_ARCH_AVR', '1'], ['__AVR_ATmega328P__', '1'], [model === 'uno' ? 'ARDUINO_AVR_UNO' : 'ARDUINO_AVR_NANO', '1']]) pre.define(k, v);
  // Date et heure de la traduction, comme les donne le compilateur : « Dec 25 2026 » et « 08:30:00 ».
  const now = new Date(), two = (n: number) => String(n).padStart(2, '0');
  pre.define('__DATE__', `"${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][now.getMonth()]} ${String(now.getDate()).padStart(2)} ${now.getFullYear()}"`);
  pre.define('__TIME__', `"${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}"`);
  try {
    const toks = [...pre.run(core), ...pre.run(scan(PINS[esp ? (model === 'c3' ? 'c3' : 's3') : 'uno'], 1))], known = new Set(pre.macros.keys());
    toks.push(...pre.run(scan(text)));
    out.missing = pre.missing.map((x) => ({ name: x.name, line: x.p.line }));
    const lost = out.missing.map((x) => x.name), parser = new Parser(toks, targetOf(esp), lost), items = parser.items(), check = new Checker(parser.num, parser.g, rank, [...known].filter((k) => !k.startsWith('_')), lost);
    const code = check.run(items, all);
    out.errors = check.errors; out.notes = [...pre.notes, ...parser.notes, ...check.notes];
    if (!out.errors.length) out.code = code;
  } catch (e) {
    if (!(e instanceof Fault)) throw e;
    out.errors.push({ msg: e.msg, line: e.line, col: e.col, len: e.len });
    out.notes = pre.notes;
  }
  out.errors.sort((a, b) => a.line - b.line || a.col - b.col); out.notes.sort((a, b) => a.line - b.line || a.col - b.col);
  return out;
}
export type { Board };
