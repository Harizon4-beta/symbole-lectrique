import { homeOf } from './libs';
import { faultAt, Fault, type Note, type Tok } from './lex';
import { F32, constant, dict, numbers, ptr, recOf, same, show, sign, VOID, type Arr, type Enum, type Ex, type Fn, type Init, type Item, type Nums, type Param, type Rec, type St, type T, type Target, type VarDecl } from './types';

/* Analyse d'un croquis : de la suite de mots à l'arbre des fonctions, instructions et expressions. S'arrête à la première erreur d'écriture. */

const BASE = new Set(['void', 'bool', 'char', 'short', 'int', 'long', 'signed', 'unsigned', 'float', 'double', 'auto']);
const SPEC = new Set([...BASE, 'struct', 'class', 'union', 'enum', 'const', 'volatile', 'static', 'extern', 'inline', 'constexpr', 'register', 'mutable', 'virtual', 'explicit', 'typename', 'typedef']);
const WORDS = new Set([...SPEC, 'if', 'else', 'while', 'do', 'for', 'switch', 'case', 'default', 'break', 'continue', 'return', 'goto', 'new', 'delete', 'sizeof', 'this', 'true', 'false', 'nullptr', 'NULL', 'operator', 'public', 'private', 'protected', 'friend', 'template', 'using', 'namespace', 'throw', 'try', 'catch', 'asm', 'static_cast', 'reinterpret_cast', 'const_cast', 'dynamic_cast']);
const LEVELS = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
const SETS = ['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='];
const ALT = dict({ and: '&&', or: '||', not: '!', xor: '^', bitand: '&', bitor: '|', compl: '~', not_eq: '!=' });
/** Bibliothèque qui apporte une classe, pour l'annoncer quand elle manque. */
/** Ce qui existe sur une vraie carte sans que l'application sache le simuler : réseau, tâches, sommeil, registres des minuteries… */
const FAR = new Set((
  'WiFi WiFiClient WiFiClientSecure WiFiServer WiFiUDP WebServer AsyncWebServer HTTPClient MDNS NTPClient PubSubClient BluetoothSerial BLEDevice BLEServer BLECharacteristic esp_now_init esp_now_send ArduinoOTA configTime getLocalTime SPIFFS LittleFS SD File '
  + 'TaskHandle_t QueueHandle_t EventGroupHandle_t xTaskCreate xTaskCreatePinnedToCore vTaskDelete vTaskSuspend vTaskResume vTaskDelayUntil xTaskGetTickCount xPortGetCoreID xQueueCreate xQueueSend xQueueReceive xQueueSendFromISR xTaskNotifyGive ulTaskNotifyTake '
  + 'esp_deep_sleep_start esp_deep_sleep esp_light_sleep_start esp_sleep_enable_timer_wakeup esp_sleep_enable_ext0_wakeup esp_sleep_enable_ext1_wakeup esp_sleep_enable_gpio_wakeup esp_sleep_get_wakeup_cause esp_task_wdt_init esp_task_wdt_reset touchRead touchAttachInterrupt i2s_driver_install '
  + 'ISR EMPTY_INTERRUPT TCCR0A TCCR0B TCCR1A TCCR1B TCCR1C TCCR2A TCCR2B TCNT0 TCNT1 TCNT2 OCR0A OCR0B OCR1A OCR1B OCR2A OCR2B ICR1 TIMSK0 TIMSK1 TIMSK2 TIFR0 TIFR1 TIFR2 GTCCR ADMUX ADCSRA ADCSRB ADC ADCL ADCH DIDR0 SPCR SPDR SPSR TWBR TWCR TWDR TWSR TWAR '
  + 'UBRR0 UBRR0H UBRR0L UCSR0A UCSR0B UCSR0C UDR0 PCICR PCIFR PCMSK0 PCMSK1 PCMSK2 EICRA EIMSK EIFR MCUCR MCUSR SMCR SREG WDTCSR PRR set_sleep_mode sleep_enable sleep_disable sleep_cpu sleep_mode sleep_bod_disable LowPower portOutputRegister portInputRegister portModeRegister digitalPinToBitMask digitalPinToPort'
).split(' '));
/** Fonctions des cartes ESP32 remplacées dans la version 3 de « esp32 by Espressif ». */
const NEW3 = dict({ ledcSetup: 'ledcAttach(broche, fréquence, bits)', ledcAttachPin: 'ledcAttach(broche, fréquence, bits)', ledcDetachPin: 'ledcDetach(broche)', timerAlarmWrite: 'timerAlarm(minuterie, durée, true, 0)', timerAlarmEnable: 'timerAlarm(minuterie, durée, true, 0), qui la lance aussi', timerAlarmDisable: 'timerStop(minuterie)' });
/** Celles qui ont gardé leur nom, mais pas leurs valeurs. */
const SHORT3 = dict({ timerBegin: 'timerBegin(1000000), qui compte en microsecondes', timerAttachInterrupt: 'timerAttachInterrupt(minuterie, fonction)' });
export const renewed = (n: string) => SHORT3[n];
/** Pourquoi un nom manque : sa bibliothèque n'est pas demandée, ou l'application ne le connaît pas. `lost` : bibliothèques demandées mais non simulées. */
export function absent(n: string, esp: boolean, lost: string[]): string | undefined {
  const h = homeOf(n);
  if (h) return `« ${n} » vient d’une bibliothèque : ajoutez #include <${h}> en haut du croquis`;
  if (esp && NEW3[n]) return `« ${n} » n’existe plus depuis la version 3 des cartes ESP32 : écrivez ${NEW3[n]}`;
  if (esp && n === 'dacWrite') return 'Cette carte n’a pas de sortie analogique : utilisez analogWrite, qui produit des impulsions';
  if (FAR.has(n)) return `« ${n} » : l’application ne sait pas le simuler. Exporté, ce croquis reste utilisable sur la vraie carte`;
  return lost.length ? `« ${n} » vient peut-être de ${lost.map((x) => `« ${x} »`).join(' ou ')}, que l’application ne sait pas simuler` : undefined;
}

/** Nombre de lettres à changer pour passer d'un mot à l'autre. */
function gap(a: string, b: string): number {
  let r = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) r = r.reduce<number[]>((q, up, j) => { q.push(j ? Math.min(up + 1, q[j - 1] + 1, r[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) : i); return q; }, []);
  return r[b.length];
}
/** Nom connu qui ressemble le plus à celui-ci : casse oubliée, lettre de trop ou manquante. */
export function nearest(n: string, known: Iterable<string>): string | undefined {
  let best: string | undefined, d = Math.min(2, Math.floor(n.length / 3)) + 0.5;
  for (const k of known) {
    if (Math.abs(k.length - n.length) > 2 || k === n) continue;
    const x = k.toLowerCase() === n.toLowerCase() ? 0.1 : gap(n.toLowerCase(), k.toLowerCase());
    if (x < d) { d = x; best = k; }
  }
  return best;
}

interface Spec { t?: T; stat: boolean; ext: boolean; def: boolean; expl: boolean; p: Tok }
interface Named { n: string; t: T; p: Tok; ps?: Param[]; rest?: boolean; c?: Rec }

export class Parser {
  readonly notes: Note[] = [];
  readonly num: Nums;
  private i = 0;
  private t: Tok[];
  /** Types connus à cet endroit ; `null` : ce nom désigne ici une variable. */
  private scopes: Map<string, T | null>[] = [new Map()];
  /** Classe en cours, et accolades ouvertes. */
  private rec?: Rec;
  private open: Tok[] = [];
  private fnName = '';
  /** Le mot PROGMEM accompagne la variable en cours. */
  private flash = false;

  constructor(toks: Tok[], readonly g: Target, private lost: string[] = []) {
    this.num = numbers(g);
    this.t = [];
    for (let i = 0; i < toks.length; i++) {
      const x = toks[i];
      // « std:: » ne change rien ici.
      if (x.k === 'id' && x.v === 'std' && toks[i + 1]?.v === '::') { i++; continue; }
      const alt = x.k === 'id' && ALT[x.v];
      this.t.push(alt ? { ...x, k: 'op', v: alt } : x);
    }
    const e = this.t[this.t.length - 1];
    this.t.push({ k: 'end', v: '', line: e?.line ?? 1, col: (e?.col ?? 0) + (e?.len ?? 1), len: 1, f: e?.f ?? 0, sp: false, bol: true });
  }

  /* ── Lecture des mots ── */
  private get tok() { return this.t[this.i]; }
  private peek(n: number) { return this.t[Math.min(this.i + n, this.t.length - 1)]; }
  private is(v: string, n = 0) { const x = this.peek(n); return x.v === v && (x.k === 'op' || x.k === 'id'); }
  private eat(v: string) { return this.is(v) ? this.t[this.i++] : undefined; }
  private what(p = this.tok) { return p.k === 'end' ? 'la fin du croquis' : p.k === 'str' ? `le texte "${p.v.length > 18 ? `${p.v.slice(0, 16)}…` : p.v}"` : p.k === 'chr' ? `'${p.v}'` : `« ${p.v} »`; }
  private bad(p = this.tok, more = ''): Fault {
    if (p.k === 'end') return this.unclosed() ?? faultAt(p, 'Le croquis s’arrête trop tôt');
    return faultAt(p, `${this.what(p).replace(/^l/, 'L')} n’est pas attendu ici${more}`);
  }
  private unclosed() { const o = this.open[this.open.length - 1]; return o && faultAt(o, `Il manque une accolade } : celle-ci${this.fnName ? `, dans « ${this.fnName} »,` : ''} n’est jamais fermée`); }
  private need(v: string, after?: string): Tok {
    const x = this.eat(v);
    if (x) return x;
    if (v === ';') throw this.semi();
    const q = this.t[Math.max(0, this.i - 1)], n = { '(': 'une parenthèse (', ')': 'une parenthèse )', '{': 'une accolade {', '}': 'une accolade }', ']': 'un crochet ]', ':': 'deux-points :' }[v] ?? v;
    if (this.tok.k === 'end' && v === '}') throw this.unclosed() ?? this.bad();
    throw new Fault(`Il manque ${n}${after ? ` ${after}` : ''}${this.tok.line === q.line && this.tok.k !== 'end' ? `, avant ${this.what()}` : ''}`, q.line, q.col + q.len);
  }
  /** Point-virgule manquant : montré à la fin de l'instruction, et non au début de la suivante. */
  private semi(): Fault {
    const q = this.t[Math.max(0, this.i - 1)], n = this.tok;
    if (n.line > q.line || n.k === 'end' || this.is('}')) return new Fault('Il manque un point-virgule ; à la fin de cette ligne', q.line, q.col + q.len);
    if (n.v === ')' && n.k === 'op') return faultAt(n, 'Il y a une parenthèse ) de trop');
    if (n.v === ']' && n.k === 'op') return faultAt(n, 'Il y a un crochet ] de trop');
    return faultAt(n, `${this.what().replace(/^l/, 'L')} n’est pas attendu ici : il manque un signe, une virgule ou un point-virgule juste avant`);
  }
  private note(p: Tok, msg: string) { if (!p.f) this.notes.push({ msg, line: p.line, col: p.col, len: p.len }); }
  private no(p: Tok, what: string): Fault { return faultAt(p, `${what} : l’application ne sait pas l’exécuter. Le croquis peut quand même s’exporter`); }

  /* ── Noms de types ── */
  private find(n: string): T | null | undefined { for (let i = this.scopes.length - 1; i >= 0; i--) { const t = this.scopes[i].get(n); if (t !== undefined) return t; } return undefined; }
  private set(n: string, t: T | null) { if (n) this.scopes[this.scopes.length - 1].set(n, t); }
  private in<R>(f: () => R): R { this.scopes.push(new Map()); try { return f(); } finally { this.scopes.pop(); } }
  /** Type nommé à cet endroit, y compris « Classe::Type ». */
  private named(n = 0): { t: T; len: number } | undefined {
    const p = this.peek(n);
    if (p.k !== 'id') return undefined;
    if (this.is('::', n + 1) && this.peek(n + 2).k === 'id') { const t = this.find(`${p.v}::${this.peek(n + 2).v}`); if (t) return { t, len: 3 }; }
    const t = this.find(p.v) ?? (this.rec && this.find(`${this.rec.n}::${p.v}`));
    return t ? { t, len: 1 } : undefined;
  }
  /** Un type commence-t-il ici ? */
  private isType(n = 0): boolean { const p = this.peek(n); return p.k === 'id' && ((SPEC.has(p.v) && p.v !== 'typedef') || !!this.named(n)); }
  /** Une déclaration commence-t-elle ici ? */
  private isDecl(): boolean {
    const p = this.tok;
    if (p.k !== 'id') return false;
    if (SPEC.has(p.v)) return !(BASE.has(p.v) && p.v !== 'void' && (this.is('{', 1) || (this.is('(', 1) && !this.is('*', 2))));
    const m = this.named();
    if (!m) return false;
    const x = this.peek(m.len);
    return x.k === 'id' || x.v === '*' || x.v === '&' || x.v === '&&' || (x.v === '(' && this.is('*', m.len + 1) && this.is(')', m.len + 3));
  }
  /** « Truc machin » où « Truc » n'est pas un type connu. */
  private unknown(): Fault | undefined {
    const p = this.tok, q = this.peek(1);
    if (p.k !== 'id' || WORDS.has(p.v) || this.named()) return undefined;
    if (/^els?e?if$/.test(p.v)) return faultAt(p, 'Écrivez « else if » en deux mots');
    if (q.v === '<' && this.peek(2).k === 'id' && this.is('>', 3)) return this.noType(p);
    if (q.line > p.line && !WORDS.has(q.v) && (q.k === 'id' || q.v === '}')) return faultAt(p, `L’instruction « ${p.v} » n’est pas finie : il manque la suite, ou « ; »`);
    if (q.k !== 'id' || WORDS.has(q.v)) return undefined;
    return /^[;=,([{:)]$/.test(this.peek(2).v) ? this.noType(p) : faultAt(q, `Il manque un signe entre « ${p.v} » et « ${q.v} »`);
  }
  private noType(p: Tok): Fault {
    const no = absent(p.v, this.g.esp, this.lost);
    if (no) return faultAt(p, no);
    const n = nearest(p.v, [...SPEC, ...this.scopes.flatMap((s) => [...s].flatMap(([k, t]) => (t && !k.startsWith('_') ? [k] : [])))]);
    return faultAt(p, `« ${p.v} » n’est pas un type connu${n ? `. Vouliez-vous écrire « ${n} » ?` : ' : il manque peut-être une bibliothèque (#include)'}`);
  }

  /* ── Types ── */
  private skipAttr() {
    for (;;) {
      if (this.eat('PROGMEM')) { this.flash = true; continue; }
      if (this.is('__attribute__')) { this.i++; let d = 0; do { if (this.is('(')) d++; else if (this.is(')')) d--; if (this.tok.k === 'end') throw this.bad(); this.i++; } while (d); }
      else if (this.is('[') && this.is('[', 1)) { while (!(this.is(']') && this.is(']', 1))) { if (this.tok.k === 'end') throw this.bad(); this.i++; } this.i += 2; } else return;
    }
  }
  private spec(): Spec {
    const s: Spec = { stat: false, ext: false, def: false, expl: false, p: this.tok }, w: string[] = [];
    let cst = false, t: T | undefined;
    for (;;) {
      this.skipAttr();
      const p = this.tok;
      if (p.k !== 'id') break;
      if (BASE.has(p.v)) { if (t) break; w.push(p.v); this.i++; continue; }
      if (p.v === 'const' || p.v === 'constexpr') { cst = true; this.i++; continue; }
      if (p.v === 'static') { s.stat = true; this.i++; continue; }
      if (p.v === 'extern') { s.ext = true; this.i++; if (this.tok.k === 'str') this.i++; continue; }
      if (p.v === 'typedef') { s.def = true; this.i++; continue; }
      if (p.v === 'explicit') { s.expl = true; this.i++; continue; }
      if (p.v === 'virtual') throw this.no(p, 'Fonction virtuelle');
      if (p.v === 'volatile' || p.v === 'inline' || p.v === 'register' || p.v === 'mutable' || p.v === 'typename') { this.i++; continue; }
      if (t || w.length) break;
      if (p.v === 'struct' || p.v === 'class' || p.v === 'union') { t = this.record(); continue; }
      if (p.v === 'enum') { t = this.enumeration(); continue; }
      const m = this.named();
      if (!m) break;
      t = m.t; this.i += m.len;
      if (this.is('<')) throw this.no(this.tok, 'Modèle de classe (<…>)');
    }
    if (w.length) t = this.base(w, s.p);
    if (t) s.t = cst ? constant(t) : t;
    return s;
  }
  private base(w: string[], p: Tok): T {
    const n = this.num, c = (x: string) => w.filter((y) => y === x).length, u = c('unsigned') > 0, l = c('long'), only = (...k: string[]) => w.every((x) => k.includes(x));
    if (w.length === 1 && w[0] === 'void') return VOID;
    if (w.length === 1 && w[0] === 'auto') return { k: 'auto' };
    if (w.length === 1 && w[0] === 'bool') return n.bool;
    if (w.length === 1 && w[0] === 'float') return n.float;
    if (c('double') === 1 && only('double', 'long')) return n.double;
    if (c('char') === 1 && only('char', 'signed', 'unsigned')) return u ? n.uchar : c('signed') ? n.schar : n.char;
    if (c('int') <= 1 && c('short') <= 1 && l <= 2 && !(l && c('short')) && only('int', 'long', 'short', 'signed', 'unsigned')) return c('short') ? (u ? n.ushort : n.short) : l === 2 ? (u ? n.ullong : n.llong) : l ? (u ? n.ulong : n.long) : u ? n.uint : n.int;
    throw faultAt(p, `« ${w.join(' ')} » n’est pas un type`);
  }
  /** Type seul, comme dans une conversion ou sizeof. */
  private type(): T { const p = this.tok, s = this.spec(); if (!s.t) throw this.noType(p); const d = this.declarator(s.t, true); return d.t; }

  /** Pointeurs, nom, tableaux et paramètres qui entourent un nom. */
  private declarator(t: T, abstract = false): Named {
    for (;;) {
      this.skipAttr();
      if (this.eat('*')) t = ptr(t);
      else if (this.eat('&') ?? this.eat('&&')) t = { k: 'ref', to: t };
      else if (this.is('const')) { this.i++; t = constant(t); }
      else if (!this.eat('volatile')) break;
    }
    // Pointeur de fonction : void (*nom)(int), void (*tableau[3])().
    if (this.is('(') && this.is('*', 1)) {
      this.i += 2;
      this.eat('const') ?? this.eat('volatile');
      const p = this.tok, { n, c } = p.k === 'id' ? this.member_(this.t[this.i++]) : { n: '', c: undefined }, dims = this.dims();
      this.need(')');
      const q = this.params();
      let f: T = ptr({ k: 'fn', ret: t, args: q.ps.map((x) => x.t), rest: q.rest });
      for (const d of dims.reverse()) f = { k: 'arr', of: f, n: -1, dim: d };
      if (!n && !abstract) throw this.bad(p);
      return { n, t: f, p, c };
    }
    const p = this.tok;
    let n = '', c: Rec | undefined;
    if (p.k === 'id' && !WORDS.has(p.v)) {
      this.i++;
      ({ n, c } = this.member_(p));
      if (/^B[01]{1,8}$/.test(n) && !p.f) throw faultAt(p, `« ${n} » est déjà pris par Arduino : c’est le nombre binaire ${n.slice(1)}. Choisissez un autre nom`);
    } else if (p.v === 'operator' && p.k === 'id') n = this.operator();
    else if (!abstract) {
      if (p.k === 'id') throw faultAt(p, `« ${p.v} » est un mot du langage : il ne peut pas servir de nom`);
      if (p.k === 'num') throw faultAt(p, 'Un nom ne peut pas commencer par un chiffre');
      throw p.k === 'end' ? this.bad() : faultAt(p, `Il manque un nom avant ${this.what(p)}`);
    }
    if (this.is('[')) for (const d of this.dims().reverse()) t = { k: 'arr', of: t, n: -1, dim: d } satisfies Arr;
    if (!abstract) this.skipAttr();
    return { n, t, p, c };
  }
  /** Nom, ou membre d'une classe : « Compteur::total ». */
  private member_(p: Tok): { n: string; c?: Rec } {
    let n = p.v, c: Rec | undefined;
    while (this.is('::')) {
      const r = this.find(n);
      if (r?.k !== 'rec') throw faultAt(p, `« ${n} » n’est pas une classe connue`);
      c = recOf(r); this.i++;
      const d = this.eat('~') ? '~' : '';
      n = d + (this.is('operator') ? this.operator() : this.name());
    }
    return { n, c };
  }
  private dims(): (Ex | undefined)[] { const l: (Ex | undefined)[] = []; while (this.eat('[')) { l.push(this.is(']') ? undefined : this.assign()); this.need(']'); } return l; }
  private name() { const p = this.tok; if (p.k !== 'id' || WORDS.has(p.v)) throw this.bad(p); this.i++; return p.v; }
  private operator(): string {
    this.i++;
    const p = this.t[this.i++];
    if (p.v === '(' || p.v === '[') { this.need(p.v === '(' ? ')' : ']'); return `operator${p.v}${p.v === '(' ? ')' : ']'}`; }
    return `operator${p.v}`;
  }
  private params(): { ps: Param[]; rest: boolean } {
    const ps: Param[] = [];
    let rest = false;
    this.need('(');
    if (this.is('void') && this.is(')', 1)) this.i++;
    while (!this.is(')')) {
      if (this.eat('...')) { rest = true; break; }
      const p = this.tok, s = this.spec();
      if (!s.t) throw p.k === 'id' && !WORDS.has(p.v) ? (this.peek(1).k === 'id' ? this.noType(p) : faultAt(p, `Il faut écrire le type de « ${p.v} », par exemple « int ${p.v} »`)) : this.bad(p);
      const d = this.declarator(s.t, true);
      // Un tableau passé à une fonction est un pointeur sur sa première case.
      const t: T = d.t.k === 'arr' ? ptr(d.t.of) : d.t.k === 'fn' ? ptr(d.t) : d.t;
      ps.push({ n: d.n, t, def: this.eat('=') ? this.assign() : undefined, p: d.n ? d.p : p });
      if (!this.eat(',')) { if (!this.is(')') && this.is(';')) throw faultAt(this.tok, 'Les paramètres se séparent par des virgules'); break; }
    }
    this.need(')', 'à la fin des paramètres');
    return { ps, rest };
  }

  private enumeration(): T {
    const p = this.t[this.i++], scoped = !!(this.eat('class') ?? this.eat('struct')), n = this.tok.k === 'id' && !WORDS.has(this.tok.v) ? this.t[this.i++].v : '';
    let under: T | undefined;
    if (this.eat(':')) under = this.spec().t;
    if (!this.is('{')) { const t = this.find(n); if (t && !under) return t; if (this.is(';')) return this.num.int; throw this.bad(); }
    const t = { ...(under?.k === 'num' ? under : this.num.int), n: n || 'enum' }, e: Enum = { n, scoped, t, l: [], p, fixed: under?.k === 'num' };
    t.en = e;
    this.i++;
    while (!this.is('}')) {
      const q = this.tok, m = this.name();
      e.l.push({ n: m, x: this.eat('=') ? this.assign() : undefined, p: q });
      this.set(m, null);
      if (!this.eat(',') && !this.is('}')) throw faultAt(this.tok, 'Les valeurs d’une énumération se séparent par des virgules');
    }
    this.i++;
    this.define(n, t);
    (this.rec && !this.fnName ? this.rec.enums : this.enums).push(e);
    return t;
  }
  /** Énumérations et structures rencontrées dans la déclaration en cours. */
  private enums: Enum[] = [];
  private recs: Rec[] = [];
  /** Un type écrit dans une classe se nomme aussi « Classe::Type ». */
  private define(n: string, t: T) { if (!n) return; this.set(n, t); if (this.rec) this.scopes[0].set(`${this.rec.n}::${n}`, t); }

  private record(): T {
    const union = this.is('union'), cls = this.is('class');
    this.i++;
    this.skipAttr();
    const p = this.tok, n = p.k === 'id' && !WORDS.has(p.v) ? this.t[this.i++].v : '', was = n ? this.scopes[this.scopes.length - 1].get(n) ?? (this.is('{') || this.is(':') ? undefined : this.find(n)) : undefined;
    const r: Rec = was?.k === 'rec' && !recOf(was).done ? recOf(was) : { k: 'rec', n, p, lib: !!p.f, union, fields: [], fns: [], size: 0, align: 1, done: false, statics: [], enums: [] };
    if (!this.is('{') && !this.is(':')) { if (was) return was; if (n) this.define(n, r); return r; }
    if (was?.k === 'rec' && recOf(was).done) throw faultAt(p, `« ${n} » existe déjà`);
    r.p = p;
    this.define(n, r);
    if (this.eat(':')) {
      while (this.eat('public') ?? this.eat('private') ?? this.eat('protected') ?? this.eat('virtual'));
      const q = this.tok, b = this.named();
      if (!b || b.t.k !== 'rec') throw this.noType(q);
      this.i += b.len; r.base = recOf(b.t);
      if (this.is(',')) throw this.no(this.tok, 'Classe qui hérite de plusieurs autres');
    }
    const up = this.rec, o = this.need('{');
    this.rec = r; this.open.push(o);
    let priv = cls;
    this.in(() => {
      for (const f of r.fields) this.set(f.n, null);
      while (!this.is('}')) {
        const v = this.tok;
        if (v.k === 'end') throw this.unclosed()!;
        if ((v.v === 'public' || v.v === 'private' || v.v === 'protected') && this.is(':', 1)) { priv = v.v !== 'public'; this.i += 2; continue; }
        if (this.eat(';')) continue;
        if (v.v === 'friend') { while (!this.is(';') && !this.is('{')) { if (this.tok.k === 'end') throw this.bad(); this.i++; } this.i++; continue; }
        if (v.v === 'template') { r.fns.push(this.model(r, priv)); continue; }
        if (v.v === 'using') { this.using(); continue; }
        this.member(r, priv);
      }
    });
    this.i++; this.open.pop();
    this.rec = up; r.done = true;
    this.recs.push(r);
    return r;
  }
  private member(r: Rec, priv: boolean) {
    const p = this.tok, dtor = this.is('~');
    if (dtor) this.i++;
    // Constructeur ou destructeur : le nom de la classe, sans type devant.
    const s: Spec = dtor ? { stat: false, ext: false, def: false, expl: false, p } : this.specTo(r);
    if (!s.t && this.tok.k === 'id' && this.tok.v === r.n && this.is('(', 1)) {
      const q = this.t[this.i++];
      this.finish(this.fn(`${dtor ? '~' : ''}${r.n}`, VOID, q, r, s, priv), r);
      return;
    }
    if (!s.t && this.is('operator')) { const q = this.t[this.i++], t = this.type(); this.finish(this.fn(`operator ${show(t)}`, t, q, r, s, priv), r); return; }
    if (!s.t) throw this.unknown() ?? (p.k === 'id' && !WORDS.has(p.v) ? this.noType(p) : this.bad(p));
    if (this.is(';')) { this.i++; if (s.t.k === 'rec' && !s.t.n) this.spill(r, s.t, p); return; }
    for (;;) {
      const d = this.declarator(s.t);
      if (this.is('(') && d.t.k !== 'arr') { this.finish(this.fn(d.n, d.t, d.p, r, s, priv), r); return; }
      if (s.def) { if (d.t.k === 'rec' && !d.t.n) d.t.n = d.n; this.define(d.n, d.t); } else {
        if (this.is(':')) throw this.no(this.tok, 'Champ de bits');
        const init = this.init();
        if (s.stat) r.statics.push({ n: `${r.n}::${d.n}`, t: d.t, init, stat: true, ext: false, p: d.p });
        else { if (r.fields.some((f) => f.n === d.n)) throw faultAt(d.p, `« ${d.n} » est déjà déclaré dans cette structure`); r.fields.push({ n: d.n, t: d.t, off: 0, init, p: d.p, priv }); }
        this.set(d.n, null);
      }
      if (!this.eat(',')) break;
    }
    this.need(';');
  }
  /** Structure sans nom écrite dans une autre : ses membres se lisent directement. */
  private spill(r: Rec, x: Rec, p: Tok) { r.fields.push({ n: '', t: x, off: 0, p }); }
  /** Un constructeur commence par le nom de sa classe, qui est aussi un type : il ne doit pas être pris pour le type d'un membre. */
  private specTo(r: Rec): Spec {
    const s: Spec = { stat: false, ext: false, def: false, expl: false, p: this.tok };
    let j = 0;
    while (['explicit', 'inline', 'constexpr'].includes(this.peek(j).v)) j++;
    if (this.peek(j).k === 'id' && this.peek(j).v === r.n && this.is('(', j + 1)) { s.expl = this.t.slice(this.i, this.i + j).some((x) => x.v === 'explicit'); this.i += j; return s; }
    return this.spec();
  }
  /** Fonction, à partir de sa parenthèse ouvrante. */
  private fn(n: string, ret: T, p: Tok, rec: Rec | undefined, s: Spec, priv = false): Fn {
    const { ps, rest } = this.params(), f: Fn = { n, ret, ps, rest, p, rec, stat: s.stat, expl: s.expl, lib: !!p.f, inits: [], id: -1, priv };
    for (;;) { if (this.eat('const')) f.cst = true; else if (!(this.eat('override') ?? this.eat('final') ?? this.eat('noexcept'))) break; }
    this.skipAttr();
    if (this.eat('->')) f.ret = this.type();
    if (this.is('=') && this.is('0', 1)) throw this.no(this.tok, 'Fonction virtuelle');
    if (this.is('=') && (this.is('default', 1) || this.is('delete', 1))) { f.gone = this.is('delete', 1); this.i += 2; if (!f.gone) f.body = { k: 'block', l: [], p, end: p }; }
    return f;
  }
  /** Corps d'une fonction, ou point-virgule. */
  private finish(f: Fn, r?: Rec) {
    if (r) r.fns.push(f);
    if (this.is(':') && f.n === f.rec?.n) {
      this.i++;
      do {
        const p = this.tok, m = this.named(), n = m?.t.k === 'rec' ? (this.i += m.len, recOf(m.t).n) : this.name(), list = this.is('{');
        if (list) this.i++; else this.need('(');
        f.inits.push({ n, l: this.args(list ? '}' : ')'), p });
      } while (this.eat(','));
    }
    if (this.is('{')) this.body(f); else if (!f.body || f.gone) this.need(';'); else this.eat(';');
  }
  /** Noms des modèles de fonctions déjà lus. */
  private models = new Set<string>();
  /** Modèle de fonction, « template <typename T> … ». Il se relit avec les vrais types à chaque nouvel emploi. */
  private model(rec?: Rec, priv = false): Fn {
    const p = this.t[this.i++], tps: string[] = [];
    this.need('<');
    while (!this.is('>')) {
      if (!(this.eat('typename') ?? this.eat('class'))) throw this.no(this.tok, 'Modèle (template) réglé par une valeur');
      tps.push(this.name());
      if (this.eat('=')) this.type();
      if (!this.eat(',')) break;
    }
    this.need('>');
    if (this.is('class') || this.is('struct')) throw this.no(p, 'Modèle de classe (template)');
    const at = this.i, once = (l?: T[]): Fn => this.in(() => {
      tps.forEach((n, i) => this.set(n, l?.[i] ?? { k: 'auto', n }));
      const q = this.tok, s = this.spec();
      if (!s.t) throw this.unknown() ?? this.bad(q);
      const d = this.declarator(s.t);
      if (d.c || !this.is('(')) throw this.no(q, 'Modèle (template)');
      this.models.add(d.n);
      const f = this.fn(d.n, d.t, d.p, rec, s, priv);
      this.finish(f);
      return f;
    });
    const f = once();
    f.tps = tps;
    f.make = (l) => {
      const { i, scopes, rec: r, fnName, open, notes } = this;
      this.i = at; this.scopes = [scopes[0]]; this.rec = rec; this.fnName = ''; this.open = [];
      const n = notes.length;
      try { return once(l); } finally { this.i = i; this.scopes = scopes; this.rec = r; this.fnName = fnName; this.open = open; notes.length = n; }
    };
    return f;
  }
  private body(f: Fn) {
    const up = this.fnName, rec = this.rec;
    this.fnName = f.rec && f.n !== f.rec.n ? `${f.rec.n}::${f.n}` : f.n;
    if (f.rec) this.rec = f.rec;
    this.in(() => {
      for (const x of f.rec?.fields ?? []) this.set(x.n, null);
      for (const x of f.ps) if (x.n) this.set(x.n, null);
      f.body = this.block();
    });
    f.end = this.t[this.i - 1];
    this.fnName = up; this.rec = rec;
  }

  /* ── Croquis ── */
  items(): Item[] {
    const out: Item[] = [];
    while (this.tok.k !== 'end') {
      const p = this.tok;
      if (this.eat(';')) continue;
      if (this.is('}')) throw faultAt(p, 'Il y a une accolade } de trop, ou il manque une accolade { plus haut');
      if (this.is('using')) { this.using(); continue; }
      if (this.is('template')) { out.push({ k: 'fn', f: this.model() }); continue; }
      if (this.is('namespace')) throw this.no(p, 'Espace de noms (namespace)');
      if (this.is('extern') && this.peek(1).k === 'str' && this.is('{', 2)) { this.i += 3; continue; }
      if (this.is('ISR') && this.is('(', 1)) throw this.no(p, 'Interruption écrite avec ISR(…)');
      this.top(out);
    }
    return out;
  }
  private using() {
    this.i++;
    if (this.eat('namespace')) { this.name(); this.need(';'); return; }
    const n = this.name();
    if (this.eat('=')) this.define(n, this.type()); else while (!this.is(';')) { if (this.tok.k === 'end') throw this.bad(); this.i++; }
    this.need(';');
  }
  /** Types écrits dans une déclaration, à ranger avant elle. */
  /** Types lus depuis `e` énumérations et `r` structures : ceux d'une classe encore ouverte ne reviennent pas à ses fonctions. */
  private flush(out: Item[], e = 0, r = 0) { for (const x of this.enums.splice(e)) out.push({ k: 'enum', e: x }); for (const x of this.recs.splice(r)) out.push({ k: 'rec', r: x }); }
  private top(out: Item[]) {
    const p = this.tok;
    // Constructeur, destructeur ou opérateur écrit hors de sa classe : Classe::Classe(…).
    if (p.k === 'id' && this.is('::', 1)) {
      const r = this.find(p.v);
      if (r?.k === 'rec' && (this.is('~', 2) || this.is('operator', 2) || (this.is(p.v, 2) && this.is('(', 3)))) {
        const c = recOf(r), d = this.is('~', 2), s: Spec = { stat: false, ext: false, def: false, expl: false, p };
        this.i += d ? 4 : 3;
        const t = this.is('(') ? undefined : this.type();
        this.outside(this.fn(t ? `operator ${show(t)}` : `${d ? '~' : ''}${c.n}`, t ?? VOID, this.peek(-1), c, s), c);
        return;
      }
    }
    if (p.k !== 'id') throw p.k === 'op' && p.v === '{' ? faultAt(p, 'Cette accolade { n’appartient à aucune fonction') : this.bad(p);
    this.flash = false;
    const s = this.spec();
    this.flush(out);
    if (!s.t) {
      const e = this.unknown();
      if (e) throw e;
      if (WORDS.has(p.v)) throw faultAt(p, `« ${p.v} » doit se trouver dans une fonction, par exemple loop()`);
      if (this.is('(', 1)) throw faultAt(p, this.after() === '{' ? `Il manque le type de la fonction : écrivez « void ${p.v}(…) »` : `Cette instruction doit se trouver dans une fonction, par exemple setup() ou loop()`);
      throw this.is('=', 1) || this.is('.', 1) || this.is('[', 1) ? faultAt(p, `Cette instruction doit se trouver dans une fonction. Pour créer une variable, écrivez son type : « int ${p.v} »`) : this.bad(p);
    }
    if (this.eat(';')) return;
    if (this.is('{') || this.is('=')) throw faultAt(this.tok, `Il manque un nom avant ${this.what()}`);
    for (let first = true; ; first = false) {
      const d = this.declarator(s.t), flash = this.flash;
      if (s.def) { if (d.t.k === 'rec' && !d.t.n) d.t.n = d.n; if (d.t.k === 'num' && d.t.en && !d.t.en.n) { d.t.en.n = d.n; d.t.n = d.n; } this.set(d.n, d.t); }
      else if (first && this.is('(') && (d.c || this.isParams(d.t))) {
        if (d.c) { this.rec = d.c; const f = this.fn(d.n, d.t, d.p, d.c, s); this.rec = undefined; this.outside(f, d.c); return; }
        const f = this.fn(d.n, d.t, d.p, undefined, s);
        this.finish(f);
        out.push({ k: 'fn', f });
        return;
      } else {
        const n = d.c ? `${d.c.n}::${d.n}` : d.n;
        if (!d.c) this.set(n, null);
        out.push({ k: 'var', d: { n, t: d.t, init: this.init(), stat: s.stat, ext: s.ext, flash, p: d.p } });
      }
      if (!this.eat(',')) break;
    }
    this.need(';');
  }
  /** Fonction d'une classe, écrite après elle : rejoint sa déclaration. */
  private outside(f: Fn, c: Rec) {
    const d = c.fns.find((x) => x.n === f.n && x.ps.length === f.ps.length && !x.cst === !f.cst && x.ps.every((q, i) => same(q.t, f.ps[i].t)));
    if (!d) { const o = c.fns.find((x) => x.n === f.n); throw faultAt(f.p, o ? `La classe « ${c.n} » annonce ${sign(o)}, avec d’autres paramètres` : `La classe « ${c.n} » n’annonce pas de fonction « ${f.n} »`); }
    if (d.body && !f.gone) throw faultAt(f.p, `« ${sign(f)} » est déjà écrite`);
    f.ps.forEach((q, i) => { q.def ??= d.ps[i].def; });
    this.finish(f);
    c.fns.splice(c.fns.indexOf(d), 1, Object.assign(f, { stat: d.stat, expl: d.expl, priv: d.priv }));
  }
  /** La parenthèse ouvre-t-elle une liste de paramètres, plutôt que les valeurs données à un constructeur ? */
  private isParams(t: T): boolean {
    if (t.k === 'void' || this.is(')', 1) || this.is('...', 1)) return true;
    if (this.isType(1)) { const m = this.named(1), k = 1 + (m?.len ?? 1), x = this.peek(k); return x.v !== '::' && !(x.v === '(' && !this.is('*', k + 1)); }
    return this.after() === '{';
  }
  /** Ce qui suit la parenthèse fermante qui répond à la prochaine parenthèse ouvrante. */
  private after(): string { let j = 0, d = 0; for (; ; j++) { const x = this.peek(j); if (x.k === 'end') return ''; if (x.k !== 'op') continue; if (x.v === '(') d++; else if (x.v === ')' && !--d) return this.peek(j + 1).v; else if (x.v === ';' && !d) return ''; } }
  private init(): Init | undefined {
    if (this.eat('=')) return { k: 'eq', x: this.value() };
    if (this.is('{')) return { k: 'eq', x: this.list() };
    if (this.eat('(')) return { k: 'args', l: this.args(')') };
    return undefined;
  }

  /* ── Instructions ── */
  block(): St {
    const p = this.need('{');
    this.open.push(p);
    const l = this.in(() => {
      const l: St[] = [];
      while (!this.is('}')) { if (this.tok.k === 'end') throw this.unclosed()!; l.push(...this.stmt()); }
      return l;
    });
    this.open.pop();
    return { k: 'block', l, p, end: this.t[this.i++] };
  }
  /** Instruction seule, après if, else, for ou while. */
  private one(): St { const p = this.tok, l = this.in(() => this.stmt()); return l.length === 1 ? l[0] : { k: 'block', l, p, end: this.t[this.i - 1] }; }
  private cond(after: string): Ex {
    this.need('(', `après « ${after} »`);
    if (this.is(')')) throw faultAt(this.tok, `Il manque la condition entre les parenthèses de « ${after} »`);
    if (this.isDecl()) throw this.no(this.tok, 'Variable déclarée dans une condition');
    const x = this.expr();
    if (x.k === 'set' && x.f === '=' && x.b.k !== 'call' && !this.paren) this.note(x.p, 'Un seul signe = donne une valeur. Pour comparer, écrivez ==');
    this.need(')', `à la fin de la condition de « ${after} »`);
    return x;
  }
  private stmt(): St[] {
    const p = this.tok, one = (s: St) => [s];
    if (p.k === 'op') {
      if (p.v === '{') return one(this.block());
      if (p.v === ';') { this.i++; return one({ k: 'ex', p }); }
      if (p.v === ')') throw faultAt(p, 'Il y a une parenthèse ) de trop');
    }
    if (p.k === 'id') switch (p.v) {
      case 'if': {
        this.i++;
        const c = this.cond('if');
        if (this.is(';') && !this.tok.f) this.note(this.tok, 'Ce point-virgule termine le if : ce qui suit s’exécute toujours');
        const y = this.one(), n = this.eat('else') ? this.one() : undefined;
        return one({ k: 'if', c, y, n, p });
      }
      case 'else': throw faultAt(p, 'Ce « else » ne suit aucun « if » : vérifiez les accolades et les points-virgules juste avant');
      case 'while': { this.i++; const c = this.cond('while'); if (this.is(';') && this.is('{', 1)) this.note(this.tok, 'Ce point-virgule termine le while : le bloc qui suit ne se répète pas'); return one({ k: 'while', c, b: this.one(), p }); }
      case 'do': { this.i++; const b = this.one(); if (!this.eat('while')) throw this.bad(this.tok, ' : après « do { … } », il faut « while (…); »'); const c = this.cond('while'); this.need(';'); return one({ k: 'do', b, c, p }); }
      case 'for': return one(this.in(() => this.loop(p)));
      case 'switch': {
        this.i++;
        const x = this.cond('switch');
        if (!this.is('{')) throw this.bad(this.tok, ' : il faut une accolade { après « switch (…) »');
        return one({ k: 'switch', x, b: this.block(), p });
      }
      case 'case': {
        this.i++;
        const x = this.ternary(), to = this.eat('...') ? this.ternary() : undefined;
        if (!this.eat(':')) throw this.is(';') ? faultAt(this.tok, 'Après « case », il faut deux-points : et non un point-virgule') : this.is(',') ? faultAt(this.tok, 'Une seule valeur par « case » : écrivez « case 1: case 2: »') : new Fault('Il manque deux-points : après la valeur de « case »', this.peek(-1).line, this.peek(-1).col + this.peek(-1).len);
        return one({ k: 'case', x, to, p });
      }
      case 'default': this.i++; if (!this.eat(':')) throw faultAt(p, 'Il manque deux-points : après « default »'); return one({ k: 'case', p });
      case 'break': case 'continue': this.i++; this.need(';'); return one({ k: p.v, p });
      case 'return': { this.i++; const x = this.is(';') || this.is('}') ? undefined : this.value(); this.need(';'); return one({ k: 'return', x, p }); }
      case 'goto': throw this.no(p, 'Saut avec goto');
      case 'try': case 'throw': throw this.no(p, `« ${p.v} »`);
      case 'asm': case '__asm__': throw this.no(p, 'Assembleur');
      case 'using': this.using(); return [];
      case 'public': case 'private': case 'protected': throw this.bad(p);
    }
    if (p.k === 'id' && (p.v === 'typedef' || this.isDecl())) return this.local();
    const e = this.unknown();
    if (e) throw e;
    if (p.k === 'id' && !WORDS.has(p.v) && this.is(':', 1) && !this.is(':', 2)) throw this.no(p, 'Étiquette pour goto');
    const x = this.expr();
    this.need(';');
    if (!p.f && ((x.k === 'bin' && x.f === '==') || (x.k === 'bin' && x.f === ',' && x.a.k === 'bin' && x.a.f === '=='))) this.note(x.p, 'Cette ligne compare et ne change rien. Pour donner une valeur, écrivez un seul =');
    else if (!p.f && (x.k === 'id' || x.k === 'dot')) this.note(x.p, x.k === 'id' ? `Cette ligne ne fait rien. Pour appeler une fonction, écrivez « ${x.n}(); »` : `Cette ligne ne fait rien. Pour appeler la fonction, écrivez « ${x.n}(); »`);
    return one({ k: 'ex', x, p });
  }
  private loop(p: Tok): St {
    this.i++;
    this.need('(', 'après « for »');
    const three = () => (this.is(',') || this.is(')') || this.tok.k === 'id' ? faultAt(this.tok, 'Dans un for, les trois parties se séparent par des points-virgules : for (int i = 0; i < 10; i++)') : this.semi());
    let i: St | undefined;
    if (!this.is(';')) {
      if (this.isDecl()) {
        const q = this.tok, s = this.spec(), l: VarDecl[] = [];
        do {
          const d = this.declarator(s.t!);
          this.set(d.n, null);
          if (this.eat(':')) { const x = this.expr(); this.need(')', 'à la fin de « for (…) »'); return { k: 'each', d: { n: d.n, t: d.t, stat: false, ext: false, p: d.p }, x, b: this.one(), p }; }
          l.push({ n: d.n, t: d.t, init: this.init(), stat: s.stat, ext: false, p: d.p });
        } while (this.eat(','));
        i = { k: 'var', l, p: q };
      } else { const e = this.unknown(); if (e) throw e; const x = this.expr(); i = { k: 'ex', x, p: x.p }; }
    }
    if (!this.eat(';')) throw three();
    const c = this.is(';') ? undefined : this.expr();
    if (!this.eat(';')) throw three();
    const s = this.is(')') ? undefined : this.expr();
    this.need(')', 'à la fin de « for (…) »');
    if (this.is(';') && this.is('{', 1)) this.note(this.tok, 'Ce point-virgule termine le for : le bloc qui suit ne se répète pas');
    return { k: 'for', i, c, s, b: this.one(), p };
  }
  private local(): St[] {
    this.flash = false;
    const p = this.tok, en = this.enums.length, re = this.recs.length, s = this.spec(), out: Item[] = [], l: VarDecl[] = [];
    this.flush(out, en, re);
    const pre: St[] = out.map((x) => (x.k === 'rec' ? { k: 'rec', r: x.r, p } : { k: 'enum', e: (x as { e: Enum }).e, p }));
    if (!s.t) throw this.unknown() ?? this.bad(p);
    if (this.eat(';')) return pre;
    do {
      const d = this.declarator(s.t);
      if (s.def) { if (d.t.k === 'rec' && !d.t.n) d.t.n = d.n; this.set(d.n, d.t); continue; }
      if (this.is('(') && d.t.k !== 'arr' && this.isParams(d.t)) {
        const q = this.tok, e = this.after();
        if (e === '{') throw faultAt(d.p, `Une fonction ne peut pas s’écrire dans une autre : il manque sans doute une accolade } à la fin de « ${this.fnName} », avant cette ligne`);
        this.params();
        if (d.t.k === 'rec') throw faultAt(q, `Pour créer « ${d.n} » sans valeur, écrivez « ${d.t.n} ${d.n}; », sans parenthèses`);
        continue; // simple annonce d'une fonction
      }
      this.set(d.n, null);
      l.push({ n: d.n, t: d.t, init: this.init(), stat: s.stat, ext: s.ext, flash: this.flash, p: d.p });
    } while (this.eat(','));
    this.need(';');
    return l.length ? [...pre, { k: 'var', l, p }] : pre;
  }

  /* ── Expressions ── */
  /** La dernière expression lue était-elle entre parenthèses ? */
  private paren = false;
  expr(): Ex { let x = this.assign(); while (this.is(',')) { const p = this.t[this.i++]; x = { k: 'bin', f: ',', a: x, b: this.assign(), p }; this.paren = false; } return x; }
  /** Valeur simple, ou liste entre accolades. */
  private value(): Ex { return this.is('{') ? this.list() : this.assign(); }
  private list(): Ex {
    const p = this.need('{'), l: { n?: string; x: Ex }[] = [];
    while (!this.is('}')) {
      let n: string | undefined;
      if (this.is('.') && this.peek(1).k === 'id' && this.is('=', 2)) { n = this.peek(1).v; this.i += 3; }
      l.push({ n, x: this.value() });
      if (!this.eat(',') && !this.is('}')) throw this.is(';') ? faultAt(this.tok, 'Il manque une accolade } à la fin de cette liste') : faultAt(this.tok, 'Il manque une virgule avant cette valeur');
    }
    return { k: 'list', l, p, end: this.t[this.i++] };
  }
  private args(end: string): Ex[] {
    const l: Ex[] = [];
    while (!this.is(end)) {
      l.push(this.value());
      if (!this.eat(',')) { if (!this.is(end) && end === ')' && !this.is(';') && this.tok.line === this.peek(-1).line && this.tok.k !== 'op') throw faultAt(this.tok, `Il manque une virgule avant ${this.what()}`); break; }
      if (this.is(end)) throw faultAt(this.tok, 'Il manque une valeur après la virgule');
    }
    this.need(end);
    return l;
  }
  private assign(): Ex {
    const a = this.ternary(), p = this.tok;
    if (p.k !== 'op' || !SETS.includes(p.v)) return a;
    this.i++;
    const b = p.v === '=' ? this.value() : this.assign();
    this.paren = false;
    return { k: 'set', f: p.v, a, b, p };
  }
  private ternary(): Ex {
    const c = this.binary(0), p = this.tok;
    if (!this.eat('?')) return c;
    const a = this.expr();
    this.need(':', 'dans « condition ? valeur : autre valeur »');
    const b = this.assign();
    this.paren = false;
    return { k: 'if', c, a, b, p };
  }
  private binary(k: number): Ex {
    if (k === LEVELS.length) return this.unary();
    let a = this.binary(k + 1);
    for (;;) {
      const p = this.tok;
      if (p.k !== 'op' || !LEVELS[k].includes(p.v)) return a;
      this.i++;
      if (this.is('=') && (p.v === '<' || p.v === '>')) throw faultAt(this.tok, `Écrivez « ${p.v}= » sans espace`);
      // Deux comparaisons de suite ne comparent pas ce qu'on croit : 0 < x < 10.
      if (k === 6 && a.k === 'bin' && LEVELS[6].includes(a.f) && !this.paren) this.note(p, 'Deux comparaisons à la suite ne donnent pas un encadrement : écrivez « a < x && x < b »');
      const b = this.binary(k + 1);
      this.paren = false;
      a = { k: 'bin', f: p.v, a, b, p };
    }
  }
  private unary(): Ex {
    const p = this.tok;
    this.paren = false;
    if (p.k === 'op') {
      if (p.v === '++' || p.v === '--' || p.v === '!' || p.v === '-' || p.v === '+' || p.v === '~' || p.v === '*' || p.v === '&') { this.i++; const x = this.unary(); this.paren = false; return { k: 'un', f: p.v, x, p }; }
      if (p.v === '=' && this.is('>', 1)) throw faultAt(p, 'Écrivez >= et non =>');
      if (p.v === '=' && this.is('<', 1)) throw faultAt(p, 'Écrivez <= et non =<');
      if (p.v === '=') throw faultAt(p, 'Il manque une valeur avant ce signe =');
      if (p.v === '(' && this.isType(1) && this.isCast()) {
        this.i++;
        const t = this.type();
        this.need(')');
        const x = this.unary();
        this.paren = false;
        return { k: 'cast', t, x, p };
      }
    }
    if (p.k === 'id') {
      if (p.v === 'sizeof') {
        this.i++;
        if (this.is('(') && this.isType(1)) { this.i++; const t = this.type(); this.need(')'); return { k: 'size', t, p }; }
        return { k: 'size', x: this.unary(), p };
      }
      if (p.v === 'new') return this.create(p);
      if (p.v === 'delete') { this.i++; if (this.eat('[')) this.need(']'); return { k: 'del', x: this.unary(), p }; }
    }
    return this.postfix(this.primary());
  }
  /** « (Type) » suivi d'une valeur, et non un appel comme « (Type(3)) ». */
  private isCast(): boolean {
    let j = 1;
    while (this.peek(j).k === 'id' && (SPEC.has(this.peek(j).v) || this.named(j))) j += SPEC.has(this.peek(j).v) ? 1 : this.named(j)!.len;
    for (;;) { const x = this.peek(j); if (x.k === 'op' && (x.v === '*' || x.v === '&')) j++; else if (x.k === 'id' && (x.v === 'const' || x.v === 'volatile')) j++; else break; }
    return this.is(')', j) || (this.is('(', j) && this.is('*', j + 1) && this.is(')', j + 2));
  }
  private create(p: Tok): Ex {
    this.i++;
    const q = this.tok, s = this.spec();
    if (!s.t) throw this.noType(q);
    let t = s.t;
    while (this.eat('*')) t = ptr(t);
    if (this.eat('[')) { const n = this.expr(); this.need(']'); if (this.is('(') && this.is(')', 1)) this.i += 2; else if (this.is('{') && this.is('}', 1)) this.i += 2; return { k: 'new', t, n, l: [], p }; }
    return { k: 'new', t, l: this.eat('(') ? this.args(')') : this.eat('{') ? this.args('}') : [], p };
  }
  private postfix(x: Ex): Ex {
    for (;;) {
      const p = this.tok;
      if (p.k !== 'op') return x;
      if (p.v === '(') { this.i++; x = { k: 'call', f: x, l: this.args(')'), p: x.p }; }
      else if (p.v === '[') { this.i++; if (this.is(']')) throw faultAt(this.tok, 'Il manque le numéro de la case entre les crochets'); const i = this.expr(); this.need(']'); x = { k: 'idx', x, i, p }; }
      else if (p.v === '.' || p.v === '->') {
        this.i++;
        const q = this.tok;
        if (q.k !== 'id') throw faultAt(p, `Il manque un nom après ${p.v === '.' ? 'le point' : 'la flèche'}`);
        this.i++;
        x = { k: 'dot', x, n: this.eat('::') ? this.name() : q.v, arrow: p.v === '->', p: q };
      } else if (p.v === '++' || p.v === '--') { this.i++; x = { k: 'post', f: p.v, x, p }; }
      else if (p.v === '<' && x.k === 'dot' && x.n === 'addLeds') {
        // Bibliothèque FastLED : les réglages entre < > sont des valeurs comme les autres.
        const l: Ex[] = [];
        this.i++;
        do l.push(this.binary(7)); while (this.eat(','));
        this.need('>'); this.need('(');
        x = { k: 'call', f: x, l: [...l, ...this.args(')')], p: x.p };
      } else if (p.v === '<' && (x.k === 'id' || x.k === 'dot') && this.models.has(x.n) && this.isType(1)) {
        const given: T[] = [];
        this.i++;
        do given.push(this.type()); while (this.eat(','));
        this.need('>'); this.need('(');
        x = { k: 'call', f: x, l: this.args(')'), given, p: x.p };
      } else return x;
      this.paren = false;
    }
  }
  private primary(): Ex {
    const p = this.tok;
    switch (p.k) {
      case 'num': this.i++; return this.number(p);
      case 'chr': this.i++; return { k: 'num', v: this.g.signed ? (p.v.charCodeAt(0) << 24) >> 24 : p.v.charCodeAt(0), t: this.num.char, p };
      case 'str': { let v = ''; while (this.tok.k === 'str') v += this.t[this.i++].v; return { k: 'str', v, p }; }
      case 'op':
        if (p.v === '(') { this.i++; if (this.is(')')) throw faultAt(this.tok, 'Il manque une valeur entre les parenthèses'); const x = this.expr(); this.need(')'); this.paren = true; return x; }
        if (p.v === '[') return this.lambda(p);
        if (p.v === '::') { this.i++; return { k: 'id', n: this.name(), p: this.peek(-1), glob: true }; }
        if (p.v === ')' || p.v === ';' || p.v === ',' || p.v === ']' || p.v === '}') { const q = this.peek(-1); throw faultAt(p, q.k === 'op' && q.v !== ')' && q.v !== ']' ? `Il manque une valeur après « ${q.v} »` : `Il manque une valeur avant ${this.what()}`); }
        throw this.bad(p);
      case 'end': throw this.bad(p);
    }
    switch (p.v) {
      case 'true': case 'false': this.i++; return { k: 'num', v: p.v === 'true' ? 1 : 0, t: this.num.bool, p };
      case 'nullptr': case 'NULL': this.i++; return { k: 'nil', p };
      case 'this': this.i++; return { k: 'this', p };
      case '__progmem': { this.i++; const x = this.primary(); return x.k === 'str' ? { ...x, flash: true } : x; }
      case 'static_cast': case 'reinterpret_cast': case 'const_cast': { this.i++; this.need('<'); const t = this.type(); this.need('>'); this.need('('); const x = this.expr(); this.need(')'); return { k: 'cast', t, x, p }; }
      case 'dynamic_cast': throw this.no(p, 'dynamic_cast');
      case 'operator': throw this.bad(p);
    }
    const m = SPEC.has(p.v) ? undefined : this.named();
    if (BASE.has(p.v) || (m && !(this.is('::', m.len) && m.t.k !== 'num'))) {
      const c = this.i;
      const t = m ? m.t : this.spec().t!;
      if (m) this.i += m.len;
      if (this.eat('(')) return { k: 'make', t, l: this.args(')'), p };
      if (this.is('{')) return { k: 'make', t, l: [this.list()], p };
      if (this.is('::')) { this.i++; return { k: 'scope', c: t.k === 'num' && t.en ? t.en.n : p.v, n: this.name(), p, t }; }
      this.i = c;
      throw this.peek(1).k === 'id' ? faultAt(p, `Une variable ne se déclare pas à cet endroit`) : faultAt(p, `« ${p.v} » est un type : il ne peut pas servir de valeur`);
    }
    if (WORDS.has(p.v)) throw this.bad(p);
    this.i++;
    if (this.is('::')) {
      this.i++;
      const t = this.find(p.v);
      const q = this.tok;
      if (q.k !== 'id') throw this.bad(q);
      this.i++;
      if (!t) throw this.noType(p);
      return { k: 'scope', c: p.v, n: q.v, p: { ...q, col: p.line === q.line ? p.col : q.col, len: p.line === q.line ? q.col + q.len - p.col : q.len }, t };
    }
    return { k: 'id', n: p.v, p };
  }
  private lambda(p: Tok): Ex {
    this.i++;
    const cap = this.tok;
    let some = false;
    while (!this.is(']')) { if (this.tok.k === 'end' || this.is(';')) throw this.bad(p); some = true; this.i++; }
    this.i++;
    const { ps, rest } = this.is('(') ? this.params() : { ps: [], rest: false }, f: Fn = { n: 'lambda', ret: { k: 'auto' }, ps, rest, p, stat: false, expl: false, lib: !!p.f, inits: [], id: -1, cap: some ? cap : undefined };
    this.eat('mutable');
    if (this.eat('->')) f.ret = this.type();
    this.body(f);
    return { k: 'fn', f, p };
  }
  private number(p: Tok): Ex {
    const s = p.v.replace(/'/g, ''), n = this.num, bad = (m = 'Ce nombre est mal écrit') => faultAt(p, m);
    const f = /^(\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?([fFlL]?)$/.exec(s);
    if (f && /[.eE]/.test(s)) { const v = Number(s.replace(/[fFlL]$/, '')); return { k: 'num', v: /[fF]$/.test(s) || n.double.r === F32 ? Math.fround(v) : v, t: /[fF]$/.test(s) ? n.float : n.double, p }; }
    const m = /^(0[xX][\da-fA-F]+|0[bB][01]+|\d+)([uUlL]*)$/.exec(s);
    if (!m || !/^([uU]?([lL]|ll|LL)?|([lL]|ll|LL)[uU]?)$/.test(m[2])) {
      if (/^\d+,\d/.test(s) || /^\d+[a-zA-Z_]/.test(s)) throw bad(/^\d+[fF]$/.test(s) ? `Écrivez ${s.slice(0, -1)}.0f` : /^\d+(?:[a-zA-Z_])/.test(s) && !/^\d+[eE]/.test(s) ? `« ${p.v} » : un nom ne peut pas commencer par un chiffre` : undefined);
      throw bad();
    }
    let v: bigint;
    if (/^0\d/.test(m[1])) { if (/[89]/.test(m[1])) throw bad('Un nombre qui commence par 0 s’écrit en octal, avec des chiffres de 0 à 7. Retirez ce zéro'); v = BigInt(`0o${m[1]}`); if (v > 7n) this.note(p, `Un nombre qui commence par 0 est lu en octal : ${m[1]} vaut ${v}`); } else v = BigInt(m[1]);
    const dec = /^[1-9]/.test(m[1]) || m[1] === '0', u = /u/i.test(m[2]), l = (m[2].match(/l/gi) ?? []).length, bits = (t: { r: number }, sg: boolean) => { const b = { 3: 16, 4: 16, 5: 32, 6: 32, 7: 64, 8: 64 }[t.r]!; return v < 1n << BigInt(sg ? b - 1 : b); };
    const list = [n.int, n.uint, n.long, n.ulong, n.llong, n.ullong].filter((_, i) => i >= l * 2 && (i % 2 ? u || !dec : !u)), t = list.find((x) => bits(x, x.r % 2 === 1));
    if (!t) throw bad('Ce nombre est trop grand');
    return { k: 'num', v: t.r >= 7 ? v : Number(v), t, p };
  }
}
