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

/** Ce que le schéma offre à la carte. Les broches sont désignées par leur numéro dans le programme : A0 est la broche 14 d'un Arduino UNO. */
export interface Wires {
  /** Niveau lu sur une broche : 0 ou 1. */
  level(pin: number): number;
  /** Tension d'une broche, de 0 à 1 par rapport à l'alimentation. */
  volts(pin: number): number;
}
/** Broche telle que le programme la commande. `v` : niveau de 0 à 1 ; entre les deux, des impulsions de fréquence `hz`. `end` : fin d'un son, en µs. */
export interface Port { mode: 'in' | 'up' | 'down' | 'out'; v: number; hz?: number; deg?: number; end?: number }
interface Wave { rises: number[]; since: number; high: number; from: number }
interface Uart { n: number; baud: number; busy: number; log: string; count: number; input: number[] }
interface Watch { f: number; mode: number; was: number }

export class Board {
  readonly spec: Spec;
  readonly ports = new Map<number, Port>();
  /** Une broche a changé depuis le dernier calcul du schéma. */
  dirty = false;
  adc: number;
  /** Suites de nombres au hasard : celle d'une carte Arduino, et celle d'un ESP32 après randomSeed(). */
  seed = 1; wide = 1n; seeded = false; dice = 1;
  private waves = new Map<number, Wave>();
  private watched = new Map<number, Watch>();
  private uarts = new Map<number, Uart>();
  private bits = new Map<number, number>();

  constructor(readonly model: Model, readonly wires: Wires) { this.spec = MODELS[model]; this.adc = this.spec.adcMax; }
  reset() {
    this.ports.clear(); this.waves.clear(); this.watched.clear(); this.uarts.clear(); this.bits.clear();
    this.dirty = true; this.adc = this.spec.adcMax; this.seed = this.dice = 1; this.wide = 1n; this.seeded = false;
  }

  /* ── Broches ── */
  private port(m: Vm<Board>, pin: number): Port {
    let p = this.ports.get(pin);
    if (!p) {
      this.ports.set(pin, p = { mode: 'in', v: 0 });
      if (!this.spec.pins.includes(pin)) m.hint(this.spec.esp && (pin === 30 || pin === 97) ? `LED_BUILTIN désigne une LED RGB que cette carte n’a pas toujours : ${this.model === 'c3' ? 'la petite LED bleue est sur la broche 8, et s’allume avec LOW' : 'indiquez le numéro de la broche'}` : `La broche ${pin} n’existe pas sur cette carte`);
    }
    return p;
  }
  private set(m: Vm<Board>, pin: number, p: Port) {
    const was = this.port(m, pin);
    if (was.mode === p.mode && was.v === p.v && was.hz === p.hz && was.deg === p.deg) { was.end = p.end; return; }
    this.ports.set(pin, p); this.dirty = true;
  }
  mode(m: Vm<Board>, pin: number, k: number) {
    const p = this.port(m, pin), mode = this.spec.esp ? (k & 2 ? 'out' : k & 4 ? 'up' : k & 8 ? 'down' : 'in') : k === 1 ? 'out' : k === 2 ? 'up' : 'in';
    this.set(m, pin, { mode, v: mode === 'out' ? (p.v >= 0.5 || p.mode === 'up' ? (this.spec.esp && p.mode !== 'out' ? 0 : 1) : 0) : 0 });
  }
  write(m: Vm<Board>, pin: number, v: number) {
    const p = this.port(m, pin);
    if (p.mode !== 'out') {
      m.hint(`La broche ${this.label(pin)} n’est pas une sortie : ajoutez pinMode(${this.label(pin)}, OUTPUT) dans setup()`);
      // Sur une carte Arduino, écrire 1 sur une entrée branche seulement sa résistance de rappel.
      if (!this.spec.esp) this.set(m, pin, { mode: v ? 'up' : 'in', v: 0 });
      return;
    }
    if (p.v !== v) this.edge(m, pin, v);
    this.set(m, pin, { mode: 'out', v });
  }
  /** Nom d'une broche dans le programme. */
  private label(pin: number) { return !this.spec.esp && pin >= 14 ? `A${pin - 14}` : String(pin); }
  read(m: Vm<Board>, pin: number): number | typeof AGAIN {
    const p = this.port(m, pin);
    if (p.mode === 'out') return p.v >= 0.5 ? 1 : 0;
    if (this.stale(m)) return AGAIN;
    return this.wires.level(pin);
  }
  /** Le schéma doit être recalculé avant de lire une entrée. */
  private stale(m: Vm<Board>) { if (!this.dirty) return false; this.dirty = false; m.sync = true; return true; }
  analog(m: Vm<Board>, pin: number): number | typeof AGAIN {
    const p = !this.spec.esp && pin < 14 ? pin + 14 : pin;
    if (!this.spec.adc.includes(p)) { m.hint(`La broche ${this.label(p)} ne sait pas mesurer une tension`); return 0; }
    if (this.stale(m)) return AGAIN;
    return Math.max(0, Math.min(this.adc, Math.round(this.wires.volts(p) * this.adc)));
  }
  pwm(m: Vm<Board>, pin: number, v: number) {
    if (this.spec.esp) { const b = this.bits.get(pin) ?? 8, top = 2 ** b - 1; this.set(m, pin, { mode: 'out', v: Math.max(0, Math.min(1, v / top)), hz: v > 0 && v < top ? this.ports.get(pin)?.hz ?? 1000 : undefined }); return; }
    const k = v === 255 ? 255 : v & 255;
    if (!this.spec.pwm.includes(pin)) { m.hint(`La broche ${this.label(pin)} ne produit pas d’impulsions réglables : analogWrite n’y donne que 0 ou 1. Utilisez 3, 5, 6, 9, 10 ou 11`); this.set(m, pin, { mode: 'out', v: v >= 128 ? 1 : 0 }); return; }
    this.waves.delete(pin);
    this.set(m, pin, { mode: 'out', v: k / 255, hz: k > 0 && k < 255 ? (pin === 5 || pin === 6 ? 980 : 490) : undefined });
  }
  resolution(pin: number, bits: number) { this.bits.set(pin, bits); }
  attach(m: Vm<Board>, pin: number, hz: number, bits: number) { this.bits.set(pin, bits); this.set(m, pin, { mode: 'out', v: 0, hz }); return this.spec.pins.includes(pin); }
  ledc(m: Vm<Board>, pin: number, duty: number) {
    if (!this.bits.has(pin)) { m.hint(`ledcWrite(${pin}, …) : appelez d’abord ledcAttach(${pin}, fréquence, bits)`); return false; }
    const top = 2 ** this.bits.get(pin)!;
    this.set(m, pin, { mode: 'out', v: Math.min(1, duty >= top - 1 ? 1 : duty / top), hz: this.port(m, pin).hz });
    return true;
  }
  duty(pin: number) { return Math.round((this.ports.get(pin)?.v ?? 0) * 2 ** (this.bits.get(pin) ?? 8)); }
  tone(m: Vm<Board>, pin: number, hz: number, ms: number) { this.set(m, pin, hz ? { mode: 'out', v: 0.5, hz, end: ms ? m.us + ms * 1000 : undefined } : { mode: 'out', v: 0 }); }
  pulse(m: Vm<Board>, _pin: number, _state: number, timeout: number): number { m.sleep(timeout); return 0; }

  /** Changement d'une sortie : retient les plus récents, pour reconnaître des impulsions. */
  private edge(m: Vm<Board>, pin: number, v: number) {
    let w = this.waves.get(pin);
    if (!w) this.waves.set(pin, w = { rises: [], since: m.us, high: 0, from: m.us });
    if (v) { w.rises.push(m.us); if (w.rises.length > 400) w.rises.shift(); } else w.high += m.us - w.since;
    w.since = m.us;
  }

  /* ── Interruptions ── */
  watch(m: Vm<Board>, n: number, f: number, mode: number) {
    const pin = this.spec.esp ? n : n === 0 ? 2 : n === 1 ? 3 : -1;
    if (pin < 0) { m.hint('Cette broche ne déclenche pas d’interruption : sur cette carte, seules 2 et 3 le peuvent, avec digitalPinToInterrupt(2)'); return; }
    if (f) this.watched.set(pin, { f, mode, was: this.wires.level(pin) }); else this.watched.delete(pin);
  }
  /** Regarde les broches surveillées, après un calcul du schéma. */
  poll(m: Vm<Board>) {
    const [change, fall, rise] = this.spec.esp ? [3, 2, 1] : [1, 2, 3];
    for (const [pin, w] of this.watched) {
      const v = this.wires.level(pin);
      if (v === w.was) continue;
      w.was = v;
      if (w.mode === change || w.mode === (v ? rise : fall)) m.interrupt(w.f);
    }
  }

  /* ── Liaison série ── */
  openSerial(at: number, n: number) { this.uarts.set(at, { n, baud: 0, busy: 0, log: '', count: 0, input: [] }); }
  begin(m: Vm<Board>, at: number, baud: number) { const u = this.uarts.get(at); if (u) { u.baud = baud; u.busy = m.us; } }
  print(m: Vm<Board>, at: number, s: string) {
    const u = this.uarts.get(at);
    if (!u) return;
    if (!u.baud) { m.hint('Rien ne s’affiche : ajoutez Serial.begin(9600); dans setup()'); return; }
    u.log = (u.log + s).slice(-20000); u.count += s.length;
    // La carte envoie les caractères un par un : quand sa réserve de 64 caractères est pleine, le programme attend.
    const each = 1e7 / Math.min(1e6, Math.max(300, u.baud));
    u.busy = Math.max(u.busy, m.us) + s.length * each;
    if (u.busy - m.us > 64 * each) m.sleep(u.busy - m.us - 64 * each);
  }
  flush(m: Vm<Board>, at: number) { const u = this.uarts.get(at); if (u) m.sleep(u.busy - m.us); }
  input(_m: Vm<Board>, at: number): number[] { return this.uarts.get(at)?.input ?? []; }
  /** Moniteur série : le port de la prise USB. */
  get usb(): Uart | undefined { for (const u of this.uarts.values()) if (!u.n) return u; return undefined; }
  typed() { return !!this.usb?.input.length; }
}
