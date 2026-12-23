import type { Val } from './ops';
import { AGAIN, type Vm } from './vm';

/** Cartes programmables : `pins` : broches qui existent ; `adc` : broches qui mesurent une tension ; `pwm` : broches qui produisent des impulsions réglables. */
export type Model = 'uno' | 'nano' | 'c3' | 's3' | 's3m';
interface Spec { esp: boolean; pins: number[]; adc: number[]; pwm: number[]; adcMax: number }
const span = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const AVR_PWM = [3, 5, 6, 9, 10, 11], S3 = [...span(0, 21), ...span(35, 48)];
export const MODELS: Record<Model, Spec> = {
  uno: { esp: false, pins: span(0, 19), adc: span(14, 19), pwm: AVR_PWM, adcMax: 1023 },
  nano: { esp: false, pins: span(0, 21), adc: span(14, 21), pwm: AVR_PWM, adcMax: 1023 },
  c3: { esp: true, pins: span(0, 21), adc: span(0, 5), pwm: span(0, 21), adcMax: 4095 },
  s3: { esp: true, pins: S3, adc: span(1, 20), pwm: S3, adcMax: 4095 },
  s3m: { esp: true, pins: S3, adc: span(1, 20), pwm: S3, adcMax: 4095 },
};

/**
 * Appareil du schéma raccordé à une broche. `kind` : son symbole ; `n` : la borne raccordée ; `on` : il est alimenté ; `at`, `says` : réglage choisi au doigt,
 * par exemple 2 et « 25 °C · 60 % » ; `far` : une résistance les sépare ; `volts(n)` : tension d'une de ses bornes ; `next(n)` : ce qui y est raccordé.
 */
export interface Part { id: string; tag: string; kind: string; n: string; on: boolean; at: number; says: string; far: boolean; volts(n: string): number; next(n: string): Part[] }
/** Ce que le schéma offre à la carte. Les broches sont désignées par leur numéro dans le programme : A0 est la broche 14 d'un Arduino UNO. */
export interface Wires {
  /** Niveau lu sur une broche : 0 ou 1. */
  level(pin: number): number;
  /** Tension d'une broche, de 0 à 1 par rapport à l'alimentation. */
  volts(pin: number): number;
  /** Une broche commandée agit-elle sur une broche lue, à travers un clavier par exemple ? */
  linked(out: number, pin: number): boolean;
  parts(pin: number): Part[];
  /** Impulsions qui arrivent sur une broche. */
  beat(pin: number): Port | undefined;
}
/** Carte posée seule sur la table. */
export const BARE: Wires = { level: () => 0, volts: () => 0, linked: () => false, parts: () => [], beat: () => undefined };
/**
 * Broche telle que le programme la commande. `v` : niveau de 0 à 1 ; entre les deux, des impulsions de fréquence `hz`. `deg` : angle demandé à un servomoteur ;
 * `tag` : liaison de données ; `at` : instant de la dernière impulsion ; `end` : fin d'un son, en µs.
 */
export interface Port { m: 'in' | 'up' | 'down' | 'out'; v: number; hz?: number; deg?: number; tag?: string; at?: number; end?: number }
/** Ce que montre un écran : l'image d'un module, à dessiner sur le schéma. */
export type Screen =
  | { k: 'lcd'; cols: number; rows: number; cells: number[]; cg: number[]; light: boolean; cursor: number }
  | { k: 'dots'; w: number; h: number; bits: Uint8Array; invert: boolean }
  | { k: 'pix'; w: number; h: number; px: Uint16Array; rot: number; n: number }
  | { k: 'digits'; segs: number[]; bright: number }
  | { k: 'leds'; rgb: string[] };
interface Edge { t: number; v: number }
/** Liaison série. `n` : 0 pour la prise USB ; `rx`, `tx` : ses broches ; `t` : dernière réception servie, en µs. */
interface Uart { n: number; baud: number; busy: number; log: string; count: number; input: number[]; rx: number; tx: number; t: number }
interface Timer { f: number; a?: Val; at: number; every: number; left: number }
interface Watch { f: number; mode: number; was: number }
type M = Vm<Board>;
const same = (a: Port | undefined, b: Port) => !!a && a.m === b.m && a.v === b.v && a.hz === b.hz && a.deg === b.deg && a.tag === b.tag;
/** Durée d'écho d'un capteur à ultrasons, en µs par centimètre, et sans obstacle. */
const ECHO = 58.3, NO_ECHO = 38000;

export class Board {
  readonly spec: Spec;
  /** Commande de chaque broche, et ce qu'en voit le schéma : des changements rapprochés y deviennent des impulsions. */
  readonly ports = new Map<number, Port>();
  private shown = new Map<number, Port>();
  /** Broches changées depuis le dernier calcul du schéma. */
  private dirty = new Set<number>();
  /** Broches lues par le programme ; vrai si c'est pour en mesurer la tension. */
  readonly inputs = new Map<number, boolean>();
  /** Le schéma a déjà été recalculé bien des fois pendant cette tranche de temps : on lit ce que l'on sait. */
  calm = false;
  adc: number;
  /** Suites de nombres au hasard : celle d'une carte Arduino, et celle d'un ESP32 après randomSeed(). */
  seed = 1; wide = 1n; seeded = false; dice = 1;
  /** Écrans, et bornes commandées à travers un module. `rev` change avec les premiers, `turned` dit que les secondes viennent de changer. */
  readonly screens = new Map<string, Screen>();
  readonly outs = new Map<string, Map<string, Port>>();
  rev = 0;
  turned = false;
  /** Objets d'un croquis tenus par une bibliothèque : `at` est leur adresse. */
  readonly kept = new Map<string, unknown>();
  /** Ce qui survit à une coupure de courant : mémoire EEPROM, heure d'une horloge à pile. */
  private readonly saved = new Map<string, unknown>();
  /** Heure de la tablette au début de la simulation, et instant de la mise sous tension, en ms. */
  clock = Date.now() - new Date().getTimezoneOffset() * 60000;
  t0 = 0;
  private edges = new Map<number, Edge[]>();
  private watched = new Map<number, Watch>();
  private uarts = new Map<number, Uart>();
  private sinks = new Map<number, (m: M, s: string) => void>();
  private queues = new Map<number, number[]>();
  private bits = new Map<number, number>();
  private timers = new Map<string, Timer>();
  /** Appelés après chaque calcul du schéma : modules qui parlent d'eux-mêmes. */
  readonly ticks = new Map<string, (m: M) => void>();

  constructor(readonly model: Model, readonly wires: Wires = BARE) { this.spec = MODELS[model]; this.adc = this.spec.adcMax; }
  reset() {
    for (const l of [this.early, this.ports, this.shown, this.dirty, this.inputs, this.screens, this.outs, this.kept, this.edges, this.watched, this.uarts, this.sinks, this.queues, this.bits, this.timers, this.ticks]) l.clear();
    this.adc = this.spec.adcMax; this.seed = this.dice = 1; this.wide = 1n; this.seeded = this.calm = this.turned = false; this.rev++;
  }

  /* ── Broches ── */
  private port(m: M, pin: number): Port {
    let p = this.ports.get(pin);
    if (!p) {
      this.ports.set(pin, p = { m: 'in', v: 0 }); this.dirty.add(pin);
      if (!this.spec.pins.includes(pin)) m.hint(this.spec.esp && (pin === 30 || pin === 97) ? `LED_BUILTIN désigne une LED RGB que cette carte n’a pas toujours : ${this.model === 'c3' ? 'la petite LED bleue est sur la broche 8, et s’allume avec LOW' : 'indiquez le numéro de la broche'}` : `La broche ${pin} n’existe pas sur cette carte`);
    }
    return p;
  }
  /** Commande une broche. */
  set(m: M, pin: number, p: Port) { const was = this.port(m, pin); this.ports.set(pin, p); if (!same(was, p)) this.dirty.add(pin); }
  /** Broche vue par le schéma. */
  seen(pin: number): Port | undefined { return this.shown.get(pin); }
  mode(m: M, pin: number, k: number) {
    const p = this.port(m, pin), mode = this.spec.esp ? (k & 2 ? 'out' : k & 4 ? 'up' : k & 8 ? 'down' : 'in') : k === 1 ? 'out' : k === 2 ? 'up' : 'in';
    this.set(m, pin, { m: mode, v: mode === 'out' ? (p.v >= 0.5 || p.m === 'up' ? (this.spec.esp && p.m !== 'out' ? 0 : 1) : 0) : 0 });
  }
  write(m: M, pin: number, v: number) {
    const p = this.port(m, pin);
    if (p.m !== 'out') {
      // Sur une carte Arduino, écrire 1 sur une entrée branche sa résistance de rappel. C'est aussi la façon de choisir le niveau d'une sortie avant de la mettre en service : on attend un peu avant d'en faire la remarque.
      if (this.spec.esp || this.early.has(pin)) { this.early.delete(pin); this.dumb(m, pin); } else this.early.set(pin, { t: m.us, line: m.line() });
      if (!this.spec.esp) this.set(m, pin, { m: v ? 'up' : 'in', v: 0 });
      return;
    }
    if (p.v === v && !p.hz) return;
    let l = this.edges.get(pin);
    if (!l) this.edges.set(pin, l = []);
    if (l.length > 160) l.splice(0, 80);
    l.push({ t: m.us, v });
    this.set(m, pin, { m: 'out', v });
  }
  /** Broches écrites avant d'être des sorties. */
  private early = new Map<number, { t: number; line: number }>();
  private dumb(m: M, pin: number, line?: number) { m.hint(`La broche ${this.label(pin)} n’est pas une sortie : ajoutez pinMode(${this.label(pin)}, OUTPUT) dans setup()`, line); }
  /** Nom d'une broche dans le programme. */
  label(pin: number) { return !this.spec.esp && pin >= 14 ? `A${pin - 14}` : String(pin); }
  read(m: M, pin: number): number | typeof AGAIN {
    const p = this.port(m, pin);
    if (p.m === 'out') return p.v >= 0.5 ? 1 : 0;
    if (!this.inputs.has(pin)) this.inputs.set(pin, false);
    if (this.stale(m, pin)) return AGAIN;
    const e = this.echo(m, pin);
    return e ? Number(m.us >= e.from && m.us < e.to) : this.wires.level(pin);
  }
  /** Le schéma doit être recalculé avant de lire cette broche : une autre, qui agit sur elle, vient de changer. */
  private stale(m: M, pin: number) {
    if (this.calm) return false;
    for (const d of this.dirty) if (d === pin || this.wires.linked(d, pin)) { m.sync = true; return true; }
    return false;
  }
  analog(m: M, pin: number): number | typeof AGAIN {
    const p = !this.spec.esp && pin < 14 ? pin + 14 : pin;
    if (!this.spec.adc.includes(p)) { m.hint(`La broche ${this.label(p)} ne sait pas mesurer une tension`); return 0; }
    this.port(m, p); this.inputs.set(p, true);
    if (this.stale(m, p)) return AGAIN;
    return Math.max(0, Math.min(this.adc, Math.round(this.wires.volts(p) * this.adc)));
  }
  pwm(m: M, pin: number, v: number) {
    this.edges.delete(pin);
    if (this.spec.esp) { const b = this.bits.get(pin) ?? 8, top = 2 ** b - 1; this.set(m, pin, { m: 'out', v: Math.max(0, Math.min(1, v / top)), hz: v > 0 && v < top ? this.ports.get(pin)?.hz ?? 1000 : undefined }); return; }
    const k = v === 255 ? 255 : v & 255;
    if (!this.spec.pwm.includes(pin)) { m.hint(`La broche ${this.label(pin)} ne produit pas d’impulsions réglables : analogWrite n’y donne que 0 ou 1. Utilisez 3, 5, 6, 9, 10 ou 11`); this.set(m, pin, { m: 'out', v: v >= 128 ? 1 : 0 }); return; }
    if ((pin === 9 || pin === 10) && [...this.ports.values()].some((p) => p.deg !== undefined)) { m.hint(`Avec la bibliothèque Servo, analogWrite ne fonctionne plus sur les broches 9 et 10 : prenez 3, 5, 6 ou 11`); this.set(m, pin, { m: 'out', v: v >= 128 ? 1 : 0 }); return; }
    if (pin === 3 || pin === 11) {
      if (this.timing('t2')) m.hint(`MsTimer2 occupe la minuterie des broches 3 et 11 : analogWrite n’y fonctionne plus`);
      else if ([...this.ports.values()].some((p) => p.tag && p.hz)) m.hint(`Pendant que tone() joue, analogWrite ne fonctionne pas sur les broches 3 et 11`);
    } else if ((pin === 9 || pin === 10) && this.timing('t1')) m.hint(`TimerOne occupe la minuterie des broches 9 et 10 : écrivez Timer1.pwm(${pin}, valeur) au lieu d’analogWrite`);
    this.set(m, pin, { m: 'out', v: k / 255, hz: k > 0 && k < 255 ? (pin === 5 || pin === 6 ? 980 : 490) : undefined });
  }
  resolution(pin: number, bits: number) { this.bits.set(pin, bits); }
  attach(m: M, pin: number, hz: number, bits: number) { this.bits.set(pin, bits); this.set(m, pin, { m: 'out', v: 0, hz }); return this.spec.pins.includes(pin); }
  ledc(m: M, pin: number, duty: number) {
    if (!this.bits.has(pin)) { m.hint(`ledcWrite(${pin}, …) : appelez d’abord ledcAttach(${pin}, fréquence, bits)`); return false; }
    const top = 2 ** this.bits.get(pin)!;
    this.set(m, pin, { m: 'out', v: Math.min(1, duty >= top - 1 ? 1 : duty / top), hz: this.port(m, pin).hz });
    return true;
  }
  duty(pin: number) { return Math.round((this.ports.get(pin)?.v ?? 0) * 2 ** (this.bits.get(pin) ?? 8)); }
  tone(m: M, pin: number, hz: number, ms: number) { this.edges.delete(pin); this.set(m, pin, hz ? { m: 'out', v: 0.5, hz, tag: `${hz} Hz`, end: ms ? m.us + ms * 1000 : undefined } : { m: 'out', v: 0 }); }

  /** Impulsion reçue, en µs : écho d'un capteur à ultrasons, ou signal d'une autre broche. */
  pulse(m: M, pin: number, state: number, timeout: number): number {
    if (this.port(m, pin).m === 'out') m.hint(`pulseIn mesure une entrée : la broche ${this.label(pin)} est une sortie`);
    if (!this.inputs.has(pin)) this.inputs.set(pin, false);
    const e = this.echo(m, pin), b = e ? undefined : this.wires.beat(pin), w = b?.hz ? (state ? b.v : 1 - b.v) * (1e6 / b.hz) : 0;
    if (e && state && e.to - e.from <= timeout && e.from >= m.us) { m.sleep(e.to - m.us); return Math.round(e.to - e.from); }
    if (w && w < timeout) { m.sleep(1e6 / b!.hz!); return Math.round(w); }
    if (!e) {
      const p = this.near(pin, 'sn-sr04');
      if (p?.n === 'ECHO') m.hint(p.on ? `Le capteur ${p.tag} n’a pas reçu d’impulsion sur TRIG : mettez TRIG à HIGH pendant 10 µs, puis à LOW, juste avant pulseIn` : `Le capteur ${p.tag} n’est pas alimenté`);
      else if (p) m.hint(`pulseIn lit la broche ${this.label(pin)}, raccordée à ${p.n} : ECHO est sur une autre broche`);
    }
    m.sleep(timeout);
    return 0;
  }
  /** Écho en cours sur une broche raccordée à un capteur à ultrasons : de quand à quand elle est à 1. */
  private echo(m: M, pin: number): { from: number; to: number } | undefined {
    const p = this.wires.parts(pin).find((x) => x.kind === 'sn-sr04' && x.n === 'ECHO');
    if (!p?.on) return undefined;
    for (const [q, l] of this.edges) {
      const e = l[l.length - 1];
      if (!e || e.v || l.length < 2 || m.us - e.t > 60000 || !this.wires.parts(q).some((x) => x.id === p.id && x.n === 'TRIG')) continue;
      if (this.spec.esp && !p.far) m.hint(`ECHO de ${p.tag} sort du 5 V, trop pour une broche d’ESP32 : placez un diviseur de tension (1 kΩ et 2 kΩ)`);
      const cm = numbers(p.says)[0], us = cm === undefined ? NO_ECHO : cm * ECHO;
      return { from: e.t + 450, to: e.t + 450 + us };
    }
    return undefined;
  }

  /* ── Ce que voit le schéma ── */
  /** À la fin d'une tranche de temps. Vrai si le schéma doit être recalculé. */
  settle(m: M): boolean {
    let moved = this.turned;
    this.turned = false;
    for (const [pin, p] of this.ports) if (p.end && m.us >= p.end) this.set(m, pin, { m: 'out', v: 0 });
    for (const [pin, e] of this.early) if (this.ports.get(pin)?.m === 'out') this.early.delete(pin); else if (m.us - e.t > 2e6) { this.early.delete(pin); this.dumb(m, pin, e.line); }
    for (const pin of new Set([...this.dirty, ...this.edges.keys()])) {
      const p = this.waves(pin, m.us) ?? this.ports.get(pin)!;
      if (same(this.shown.get(pin), p)) { this.shown.set(pin, p); continue; }
      this.shown.set(pin, p); moved = true;
    }
    this.dirty.clear();
    return moved;
  }
  /** Changements assez rapprochés pour former des impulsions : avance d'un moteur pas à pas, variation de lumière faite à la main… */
  private waves(pin: number, now: number): Port | undefined {
    const l = this.edges.get(pin), p = this.ports.get(pin)!;
    if (!l || l.length < 3 || p.m !== 'out' || p.hz) return undefined;
    const near = l.filter((e) => e.t >= now - 150000), up = near.filter((e) => e.v).length > 1 ? near : l.slice(-4), a = up.findIndex((e) => e.v), z = up.length - 1 - [...up].reverse().findIndex((e) => e.v);
    if (a < 0 || z <= a) return undefined;
    let high = 0, n = 0;
    for (let i = a; i < z; i++) if (up[i].v) { high += up[i + 1].t - up[i].t; n++; }
    const each = (up[z].t - up[a].t) / n, on = high / n;
    // Un clignotement lent se voit tel quel ; une impulsion brève, même lente, ne se verrait pas.
    if (!each || each > 5e5 || now - l[l.length - 1].t > 1.5 * each + 12000 || (each > 5e4 && on >= 8000 && each - on >= 8000)) return undefined;
    // Une broche qui sert à en lire une autre garde son niveau réel.
    for (const q of this.inputs.keys()) if (q !== pin && this.wires.linked(pin, q)) return undefined;
    const hz = Number((1e6 / each).toPrecision(3));
    return { m: 'out', v: Math.max(0.001, Math.min(0.999, Number((on / each).toPrecision(3)))), hz, tag: `${Math.round(hz)} Hz`, at: up[z].t };
  }

  /* ── Interruptions ── */
  watch(m: M, n: number, f: number, mode: number) {
    const pin = this.spec.esp ? n : n === 0 ? 2 : n === 1 ? 3 : -1;
    if (pin < 0) { m.hint('Cette broche ne déclenche pas d’interruption : sur cette carte, seules 2 et 3 le peuvent, avec digitalPinToInterrupt(2)'); return; }
    if (!f) { this.watched.delete(pin); return; }
    this.port(m, pin);
    if (!this.inputs.has(pin)) this.inputs.set(pin, false);
    this.watched.set(pin, { f, mode, was: -1 });
  }
  /** Regarde les broches surveillées, après un calcul du schéma. */
  poll(m: M) {
    for (const f of this.ticks.values()) f(m);
    const [change, fall, rise] = this.spec.esp ? [3, 2, 1] : [1, 2, 3];
    for (const [pin, w] of this.watched) {
      const v = this.wires.level(pin), was = w.was;
      w.was = v;
      if (was >= 0 && v !== was && (w.mode === change || w.mode === (v ? rise : fall))) m.interrupt(w.f);
    }
  }

  /** Minuterie : appelle `f` toutes les `every` µs, `left` fois, et la première fois après `first` µs. Sans `f`, elle s'arrête. */
  timer(m: M, key: string, f: number, every = 0, left = Infinity, a?: Val, first = every) {
    if (f) { const n = Math.max(20, every); this.timers.set(key, { f, a, every: n, at: m.us + Math.max(first, 5), left }); } else this.timers.delete(key);
    m.strike = () => {
      for (const [k, t] of this.timers) if (t.at <= m.us) { m.interrupt(t.f, t.a); if (--t.left > 0) t.at += (Math.floor((m.us - t.at) / t.every) + 1) * t.every; else this.timers.delete(k); }
      m.bell = Math.min(...[...this.timers.values()].map((t) => t.at));
    };
    m.bell = Math.min(...[...this.timers.values()].map((t) => t.at));
  }
  timing(key: string) { return this.timers.has(key); }

  /* ── Liaison série ── */
  openSerial(at: number, n: number, rx = -1, tx = -1) { this.uarts.set(at, { n, baud: 0, busy: 0, log: '', count: 0, input: [], rx, tx, t: 0 }); }
  begin(m: M, at: number, baud: number, rx = -1, tx = -1) {
    const u = this.uarts.get(at);
    if (!u) return;
    u.baud = baud; u.busy = u.t = m.us;
    if (rx >= 0) u.rx = rx;
    if (tx >= 0) u.tx = tx;
    if (u.n) this.ticks.set(`uart:${at}`, (x) => this.hear(x, u));
  }
  /** Module qui parle sur la broche de réception d'une liaison série : un récepteur GPS envoie chaque seconde ce qu'il sait. */
  private hear(m: M, u: Uart) {
    const p = this.near(u.rx, 'sn-gps', 'co-bt'), from = u.t;
    u.t = m.us;
    if (!u.baud || !p) return;
    if (/^RX/.test(p.n)) { m.hint(`La broche ${this.label(u.rx)}, qui reçoit, est raccordée à ${p.n} de ${p.tag} : croisez les deux fils, car l’un écoute ce que l’autre envoie`); return; }
    if (!p.on) { m.hint(`${p.tag} n’est pas alimenté`); return; }
    if (u.baud !== 9600) { m.hint(`${p.tag} parle à 9600 bauds : ouvrez cette liaison avec begin(9600)`); return; }
    if (p.kind !== 'sn-gps') return;
    const max = this.spec.esp ? 256 : 64;
    // Le GPS donne l'heure universelle.
    const utc = this.clock + this.t0 + new Date().getTimezoneOffset() * 60000;
    for (let k = Math.floor(from / 1e6); k * 1e6 <= m.us; k++) for (const c of nmea(utc + k * 1000, k > 3).slice(Math.max(0, Math.floor((from - k * 1e6) * 0.00096)), Math.max(0, Math.floor((m.us - k * 1e6) * 0.00096)))) {
      if (u.input.length < max) u.input.push(c.charCodeAt(0)); else m.hint(`Des caractères envoyés par ${p.tag} sont perdus : le croquis ne les lit pas assez souvent. Évitez delay() dans loop()`);
    }
  }
  print(m: M, at: number, s: string) {
    const u = this.uarts.get(at);
    if (!u) { this.sinks.get(at)?.(m, s); return; }
    if (!u.baud) { m.hint('Rien ne s’affiche : ajoutez Serial.begin(9600); dans setup()'); return; }
    u.log = (u.log + s).slice(-20000); u.count += s.length;
    // La carte envoie les caractères un par un : quand sa réserve de 64 caractères est pleine, le programme attend.
    const each = 1e7 / Math.min(1e6, Math.max(300, u.baud));
    u.busy = Math.max(u.busy, m.us) + s.length * each;
    if (u.busy - m.us > 64 * each) m.sleep(u.busy - m.us - 64 * each);
  }
  /** Fait suivre à une bibliothèque ce que le croquis écrit sur l'objet rangé en `at` : écran, liaison I2C… `queue` : ce qu'il y lira. */
  route(at: number, sink: (m: M, s: string) => void, queue?: number[]) { this.sinks.set(at, sink); if (queue) this.queues.set(at, queue); }
  flush(m: M, at: number) { const u = this.uarts.get(at); if (u) m.sleep(u.busy - m.us); }
  input(_m: M, at: number): number[] { return this.uarts.get(at)?.input ?? this.queues.get(at) ?? []; }
  /** Moniteur série : le port de la prise USB. */
  get usb(): Uart | undefined { for (const u of this.uarts.values()) if (!u.n) return u; return undefined; }
  /** Autres liaisons série ouvertes, avec le nom du module raccordé : module Bluetooth, RS485, autre carte… Un récepteur GPS parle seul : il n'y a rien à y écrire. */
  get links() {
    return [...this.uarts].filter(([, u]) => u.n && u.baud).flatMap(([id, u]) => {
      const p = [...this.wires.parts(u.tx), ...this.wires.parts(u.rx)].find((x) => /^(co|sn|mcu)-/.test(x.kind));
      return p?.kind === 'sn-gps' ? [] : [{ id, u, name: p?.tag ?? `Broches ${this.label(u.rx)} et ${this.label(u.tx)}` }];
    });
  }
  typed() { return !!this.usb?.input.length; }

  /* ── Appareils raccordés ── */
  /** Appareil d'une de ces sortes raccordé à la broche. */
  near(pin: number, ...kinds: string[]): Part | undefined { return this.wires.parts(pin).find((p) => kinds.includes(p.kind)); }
  /** Garde un objet d'une bibliothèque d'un appel à l'autre. */
  keep<T>(key: string, make: () => T): T { let v = this.kept.get(key) as T | undefined; if (v === undefined) this.kept.set(key, v = make()); return v; }
  /** Garde une donnée même après une coupure de courant. */
  last<T>(key: string, make: () => T): T { let v = this.saved.get(key) as T | undefined; if (v === undefined) this.saved.set(key, v = make()); return v; }
  /** Heure et date, en ms comme Date.UTC. */
  date(m: M) { return this.clock + this.t0 + m.us / 1000; }
  show(id: string, s: Screen) { this.screens.set(id, s); this.rev++; }
}
/** Ce qu'envoie un récepteur GPS à l'heure `t` : position, altitude, date et vitesse. Il lui faut un moment pour trouver ses satellites. */
function nmea(t: number, fix: boolean): string {
  const d = new Date(t), two = (n: number) => String(n).padStart(2, '0'), h = `${two(d.getUTCHours())}${two(d.getUTCMinutes())}${two(d.getUTCSeconds())}.00`, at = '4851.50400,N,00217.67000,E';
  return [
    fix ? `GPRMC,${h},A,${at},0.050,,${two(d.getUTCDate())}${two(d.getUTCMonth() + 1)}${two(d.getUTCFullYear() % 100)},,,A` : `GPRMC,${h},V,,,,,,,,,,N`,
    fix ? `GPGGA,${h},${at},1,08,1.01,35.0,M,46.1,M,,` : `GPGGA,${h},,,,,0,00,99.99,,,,,,`,
  ].map((s) => `$${s}*${[...s].reduce((x, c) => x ^ c.charCodeAt(0), 0).toString(16).toUpperCase().padStart(2, '0')}\r\n`).join('');
}
/** Nombres écrits dans le réglage d'un capteur : « 25 °C · 60 % » donne 25 et 60. */
export const numbers = (s: string) => (s.match(/[-−]?\d+(?:,\d+)?/g) ?? []).map((n) => Number(n.replace('−', '-').replace(',', '.')));
