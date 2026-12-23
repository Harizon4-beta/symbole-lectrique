import { numbers, type Board, type Part, type Port } from './board';
import type { Val } from './ops';
import type { AGAIN, Vm } from './vm';

/*
 * Bus I2C : les modules raccordés aux broches SDA et SCL, leur adresse, et ce que répond chacun quand un croquis ou une bibliothèque
 * lui écrit. Un module décrit ici fonctionne donc aussi bien avec sa bibliothèque qu'avec Wire seul.
 */

export type M = Vm<Board>;
export type Fn = (m: M, s: any[], i: number, n: number) => Val | void | typeof AGAIN;

/** Ce qu'un module fait des octets qu'il reçoit, et ceux qu'il rend. */
interface Chip { write(m: M, b: number[]): void; read(m: M, n: number): number[] }
interface Kind { at(p: Part): number; make(p: Part, b: Board): Chip }

export class Bus {
  sda = -1; scl = -1; on = false; hz = 1e5; to = 0;
  /** Octets à envoyer, et octets reçus que le croquis n'a pas encore lus. */
  readonly out: number[] = [];
  readonly got: number[] = [];
}

export const hex = (n: number, w = 2) => `0x${n.toString(16).toUpperCase().padStart(w, '0')}`;
const pair = (v: number) => [(v >> 8) & 255, v & 255], int16 = (v: number) => Math.max(-32768, Math.min(32767, Math.round(v)));
const bcd = (n: number) => (Math.floor(n / 10) << 4) | n % 10, dec = (b: number) => (b >> 4) * 10 + (b & 15);

/** Module à registres d'un octet : le premier octet reçu choisit un registre, les suivants s'y écrivent. */
const small = (get: (m: M, r: number) => number, set: (m: M, r: number, v: number) => void = () => undefined): Chip => {
  let r = 0;
  return { write(m, [a, ...l]) { r = a; for (const v of l) set(m, r++, v); }, read: (m, n) => Array.from({ length: n }, () => get(m, r++) & 255) };
};
/** Module à registres de deux octets. */
const wide = (get: (m: M, r: number) => number, set: (m: M, r: number, v: number) => void): Chip => {
  let r = 0;
  return { write(m, [a, h, l]) { r = a; if (l !== undefined) set(m, r, (h << 8) | l); }, read: (m, n) => [...pair(get(m, r)), ...Array<number>(n).fill(255)].slice(0, n) };
};
const mute: Chip = { write: () => undefined, read: (_m, n) => Array<number>(n).fill(255) };
/** Broche de réglage d'une adresse, reliée au plus. */
const high = (p: Part, n: string) => p.volts(n) > 1.5;

/** Horloge : décalage entre l'heure du module et celle de la tablette, gardé par sa pile. */
export interface Clock { off: number }
export const clockOf = (b: Board, p: Part) => b.last(`rtc:${p.id}`, (): Clock => ({ off: 0 }));
const rtc = (p: Part, b: Board): Chip => {
  const c = clockOf(b, p), ram = new Uint8Array(256), now = (m: M) => new Date(b.date(m) + c.off);
  ram[0x0e] = 0x1c; ram[0x11] = 25;
  let r = 0;
  const get = (m: M, a: number) => {
    const d = now(m);
    switch (a) {
      case 0: return bcd(d.getUTCSeconds()); case 1: return bcd(d.getUTCMinutes()); case 2: return bcd(d.getUTCHours()); case 3: return d.getUTCDay() || 7;
      case 4: return bcd(d.getUTCDate()); case 5: return bcd(d.getUTCMonth() + 1) | (d.getUTCFullYear() > 1999 ? 0 : 0x80); case 6: return bcd(d.getUTCFullYear() % 100);
      default: return ram[a];
    }
  };
  return {
    write(m, [a, ...l]) {
      r = a;
      const f = [0, 1, 2, 3, 4, 5, 6].map((i) => get(m, i));
      let set = false;
      for (const v of l) { if (r < 7) { f[r] = v; set = true; } else ram[r] = v; r = (r + 1) & 255; }
      if (!set) return;
      // L'heure peut s'écrire sur 12 heures : le bit 6 le dit, le bit 5 vaut alors pour l'après-midi.
      const h = f[2] & 0x40 ? (dec(f[2] & 0x1f) % 12) + (f[2] & 0x20 ? 12 : 0) : dec(f[2] & 0x3f);
      c.off = Date.UTC(2000 + dec(f[6]), dec(f[5] & 0x1f) - 1, dec(f[4] & 0x3f), h, dec(f[1] & 0x7f), dec(f[0] & 0x7f)) - b.date(m);
    },
    read: (m, n) => Array.from({ length: n }, () => { const v = get(m, r); r = (r + 1) & 255; return v; }),
  };
};
/** Accéléromètre : l'inclinaison réglée au doigt donne la direction de la pesanteur. */
export const tilt = (p: Part): { x: number; y: number; g: [number, number, number] } => {
  const [x = 0, y = 0] = numbers(p.says), a = (x * Math.PI) / 180, b = (y * Math.PI) / 180;
  return { x, y, g: [-Math.sin(b), Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b)] };
};
const mpu = (p: Part): Chip => {
  const r = new Uint8Array(256);
  r[0x6b] = 0x40; r[0x75] = 0x68;
  return small((m, a) => {
    if (a < 0x3b || a > 0x48) return r[a];
    if (r[0x6b] & 0x40) { m.hint(`${p.tag} est endormi à la mise sous tension : écrivez 0 dans son registre 0x6B, ou appelez begin()`); return 0; }
    const k = (a - 0x3b) >> 1, v = k < 3 ? tilt(p).g[k] * (16384 >> ((r[0x1c] >> 3) & 3)) : k === 3 ? (25 - 36.53) * 340 : 0;
    return pair(int16(v))[(a - 0x3b) & 1];
  }, (_m, a, v) => { if (a === 0x6b && v & 0x80) { r.fill(0); r[0x6b] = 0x40; r[0x75] = 0x68; } else if (a !== 0x75) r[a] = v; });
};
const lux = (p: Part): Chip => {
  let mode = 0, mt = 69;
  return {
    write(_m, b) { for (const c of b) if (c === 0) mode = 0; else if ((c & 0xf0) === 0x10 || (c & 0xf0) === 0x20) mode = c; else if (c >> 3 === 8) mt = (mt & 31) | ((c & 7) << 5); else if (c >> 5 === 3) mt = (mt & 0xe0) | (c & 31); },
    read: (_m, n) => pair(mode ? Math.min(65535, Math.round((numbers(p.says)[0] ?? 0) * 1.2 * (mt / 69) * ((mode & 3) === 1 ? 2 : 1))) : 0).slice(0, n),
  };
};
/** Calibres de l'ADS1115, en volts. */
const PGA = [6.144, 4.096, 2.048, 1.024, 0.512, 0.256, 0.256, 0.256], MUX = [[0, 1], [0, 3], [1, 3], [2, 3], [0], [1], [2], [3]];
const ads = (p: Part): Chip => {
  const r = [0, 0x8583, 0x8000, 0x7fff];
  return wide((_m, a) => {
    if (a & 3) return r[a & 3];
    const [x, y] = MUX[(r[1] >> 12) & 7], v = p.volts(`A${x}`) - (y === undefined ? 0 : p.volts(`A${y}`));
    return int16((v / PGA[(r[1] >> 9) & 7]) * 32768);
  }, (_m, a, v) => { r[a & 3] = v; if ((a & 3) === 1) r[1] |= 0x8000; });
};
const ina = (p: Part): Chip => {
  const r = [0x399f, 0, 0, 0, 0, 0], shunt = () => int16((p.volts('VIN+') - p.volts('VIN−')) / 1e-5), bus = () => Math.max(0, Math.min(8191, Math.round(p.volts('VIN−') / 0.004)));
  const amps = () => int16((shunt() * r[5]) / 4096);
  return wide((_m, a) => (a === 1 ? shunt() : a === 2 ? (bus() << 3) | 2 : a === 3 ? Math.round((Math.abs(amps()) * bus()) / 5000) : a === 4 ? amps() : r[a] ?? 0), (_m, a, v) => { if (a === 0 && v & 0x8000) r[0] = 0x399f; else if (a === 0 || a === 5) r[a] = v; });
};
/** Seize sorties à impulsions réglables, de 0 à 4096 pas chacune. */
const pca = (p: Part, b: Board): Chip => {
  const r = new Uint8Array(256), out = new Map<string, Port>();
  let at = 0;
  r[0] = 0x11; r[1] = 4; r[0xfe] = 0x1e;
  b.outs.set(p.id, out);
  const show = () => {
    // Son horloge n'est pas exacte : on suppose vraie la fréquence que le croquis a mesurée.
    const hz = b.keep('osc', () => ({ hz: 25e6 })).hz / (4096 * (r[0xfe] + 1));
    for (let i = 0; i < 16; i++) {
      const [a, b0, c, d] = r.subarray(6 + 4 * i, 10 + 4 * i), on = a | ((b0 & 15) << 8), off = c | ((d & 15) << 8);
      const v = r[0] & 0x10 || d & 16 ? 0 : b0 & 16 ? 1 : ((off - on + 4096) % 4096) / 4096;
      out.set(`S${i}`, { m: 'out', v, hz: v > 0 && v < 1 ? hz : undefined });
    }
    b.turned = true;
  };
  return {
    write(m, [a, ...l]) {
      at = a;
      for (const v of l) {
        const q = at++ & 255;
        if (q >= 0xfa && q <= 0xfd) for (let k = 0; k < 16; k++) r[6 + 4 * k + q - 0xfa] = v;
        else if (q === 0xfe && !(r[0] & 0x10)) m.hint(`La fréquence de ${p.tag} ne se règle que pendant son sommeil`);
        else r[q] = v;
      }
      if (l.length) show();
    },
    read: (_m, n) => Array.from({ length: n }, () => r[at++ & 255]),
  };
};
/** Part de rouge, de vert et de bleu que renvoie l'objet présenté au capteur de couleur. */
export const TINT: Record<string, [number, number, number]> = { Rouge: [0.72, 0.15, 0.13], Vert: [0.22, 0.6, 0.24], Bleu: [0.14, 0.26, 0.66], Jaune: [0.8, 0.68, 0.18], Blanc: [0.95, 0.95, 0.92], Noir: [0.05, 0.05, 0.05] };
const tcs = (p: Part): Chip => {
  const r = new Uint8Array(32);
  r[1] = 255; r[0x12] = 0x44; r[0x13] = 1;
  const inner = small((_m, a) => {
    if (a < 0x14 || a > 0x1b) return r[a & 31];
    const t = TINT[p.says] ?? TINT.Noir, k = 256 - r[1], full = Math.min(65535, 1024 * k), scale = 14 * k * [1, 4, 16, 60][r[0x0f] & 3], w = (a - 0x14) >> 1;
    const v = r[0] & 2 ? Math.min(full, Math.round(scale * (w ? t[w - 1] : (t[0] + t[1] + t[2]) * 0.95))) : 0;
    return a & 1 ? v >> 8 : v & 255;
  }, (_m, a, v) => { r[a & 31] = v; });
  return { write: (m, [a, ...l]) => inner.write(m, [a & 31, ...l]), read: inner.read };
};

const KINDS: Record<string, Kind> = {
  'ds-lcd': { at: () => 0x27, make: () => mute },
  'ds-oled': { at: () => 0x3c, make: () => mute },
  'sn-rtc': { at: () => 0x68, make: rtc },
  'sn-mpu': { at: (p) => (high(p, 'AD0') ? 0x69 : 0x68), make: mpu },
  'sn-lux': { at: (p) => (high(p, 'ADDR') ? 0x5c : 0x23), make: lux },
  'sn-ads': { at: (p) => (high(p, 'ADDR') ? 0x49 : 0x48), make: ads },
  'sn-ina': { at: () => 0x40, make: ina },
  'el-pca': { at: () => 0x40, make: pca },
  'sn-color': { at: () => 0x29, make: tcs },
  'sn-tof': { at: () => 0x29, make: () => small((_m, a) => ({ 0xc0: 0xee, 0xc1: 0xaa, 0xc2: 0x10 })[a] ?? 0) },
  'sn-bme': { at: () => 0x76, make: () => small((_m, a) => (a === 0xd0 ? 0x60 : 0)) },
};
/** Adresses que prend l'interface d'un écran LCD, selon le modèle. */
const lcdAt = (a: number) => (a >= 0x20 && a <= 0x27) || (a >= 0x38 && a <= 0x3f);

/** Bus d'un objet Wire. */
export const busOf = (m: M, at: number) => m.host.keep(`bus:${at}`, () => new Bus());
/** Adresses changées par le croquis, ou celle d'un écran LCD une fois que le croquis l'a choisie. */
const moved = (b: Board) => b.keep('i2c', () => new Map<string, number>());

/** Modules alimentés et bien raccordés aux deux fils, avec leur adresse. */
export function modules(m: M, bus: Bus): { p: Part; a: number }[] {
  const { wires } = m.host, clk = new Set(wires.parts(bus.scl).filter((p) => p.n === 'SCL').map((p) => p.id)), own = moved(m.host), used = new Set(own.values());
  let free = 0x27;
  /** Un capteur VL53L0X dont XSHUT est à 0 dort, et reprend son adresse d'origine. */
  const asleep = (p: Part) => p.kind === 'sn-tof' && p.next('XSHUT').length > 0 && p.volts('XSHUT') < 1 && (own.delete(p.id), true);
  return wires.parts(bus.sda).filter((p) => p.n === 'SDA' && KINDS[p.kind] && clk.has(p.id) && p.on && !asleep(p)).map((p) => {
    let a = own.get(p.id) ?? KINDS[p.kind].at(p);
    if (p.kind === 'ds-lcd' && !own.has(p.id)) { while (used.has(free)) free--; a = free--; }
    return { p, a };
  });
}
/** Dit pourquoi rien ne répond à cette adresse. */
export function silent(m: M, bus: Bus, a: number) {
  const { wires } = m.host, sda = wires.parts(bus.sda), scl = wires.parts(bus.scl), pin = (n: number) => (m.host.spec.esp ? `GPIO${n}` : m.host.label(n));
  const swap = sda.find((p) => p.n === 'SCL' && scl.some((q) => q.id === p.id && q.n === 'SDA')), off = sda.find((p) => p.n === 'SDA' && !p.on && scl.some((q) => q.id === p.id && q.n === 'SCL')), l = modules(m, bus);
  if (swap) m.hint(`SDA et SCL de ${swap.tag} sont inversés : SDA va sur ${pin(bus.sda)}, et SCL sur ${pin(bus.scl)}`);
  else if (off && !l.length) m.hint(`${off.tag} n’est pas alimenté`);
  else m.hint(l.length ? `Aucun module I2C ne répond à l’adresse ${hex(a)}. Sur le bus : ${l.map((x) => `${x.p.tag} à l’adresse ${hex(x.a)}`).join(', ')}` : `Aucun module I2C n’est raccordé : SDA va sur ${pin(bus.sda)}, et SCL sur ${pin(bus.scl)}`);
}
/** Module qui répond à l'adresse `a`. `claim` : le croquis lui écrit vraiment, il ne cherche pas seulement les adresses. */
export function answer(m: M, bus: Bus, a: number, claim: boolean): Part | undefined {
  const l = modules(m, bus), hit = l.filter((x) => x.a === a);
  if (!hit.length && claim && lcdAt(a)) { const x = l.find((y) => y.p.kind === 'ds-lcd' && !moved(m.host).has(y.p.id)); if (x) hit.push(x); }
  if (claim && hit[0]?.p.kind === 'ds-lcd') moved(m.host).set(hit[0].p.id, a);
  if (hit.length > 1) m.hint(`${hit.map((x) => x.p.tag).join(' et ')} ont la même adresse ${hex(a)} : ils se gênent sur le même bus`);
  return hit[0]?.p;
}
export const readdress = (m: M, p: Part, a: number) => { moved(m.host).set(p.id, a); };
const chip = (m: M, p: Part) => m.host.keep(`chip:${p.id}`, () => KINDS[p.kind].make(p, m.host));
/** Durée d'un échange de `n` octets, adresse comprise. */
const wait = (m: M, bus: Bus, n: number) => m.sleep(((n + 1) * 9e6) / bus.hz);
const ready = (m: M, bus: Bus) => { if (!bus.on) m.hint('Le bus I2C n’est pas démarré : ajoutez Wire.begin(); dans setup()'); return bus.on; };

export const I2C_TEXT = `
class TwoWire : public Stream {
  void __open(); void __begin(int sda, int scl);
public:
  TwoWire(int n) { __open(); }
#ifdef ESP32
  bool begin() { __begin(-1, -1); return true; }
  bool begin(int sda, int scl, uint32_t frequency = 0) { __begin(sda, scl); if (frequency) setClock(frequency); return true; }
  bool setPins(int sda, int scl) { __begin(sda, scl); return true; }
  size_t setBufferSize(size_t n) { return n; }
#else
  void begin() { __begin(-1, -1); }
  void begin(int address) { begin(); }
#endif
  void end();
  void setClock(uint32_t frequency);
  void beginTransmission(int address);
  uint8_t endTransmission(bool stop = true);
  uint8_t requestFrom(int address, int quantity, int stop = 1);
  void onReceive(void (*function)(int)) {}
  void onRequest(void (*function)()) {}
};
TwoWire Wire(0);
#ifdef ESP32S3
TwoWire Wire1(1);
#endif
bool __i2c(TwoWire *w, int address);
`;
export const I2C_NATIVES: Record<string, Fn> = {
  'TwoWire.__open': (m, s, i) => {
    const bus = busOf(m, s[i]), max = m.host.spec.esp ? 128 : 32;
    m.host.route(s[i], (_m, t) => { for (const c of t) if (bus.out.length < max) bus.out.push(c.charCodeAt(0)); else m.hint(`Un envoi I2C ne dépasse pas ${max} octets : le reste est perdu`); }, bus.got);
  },
  'TwoWire.__begin': (m, s, i) => {
    const bus = busOf(m, s[i]), [sda, scl] = m.host.spec.esp ? [8, 9] : [18, 19];
    if (s[i + 1] >= 0 || !bus.on) { bus.sda = s[i + 1] >= 0 ? s[i + 1] : sda; bus.scl = s[i + 2] >= 0 ? s[i + 2] : scl; }
    bus.on = true;
  },
  'TwoWire.end': (m, s, i) => { busOf(m, s[i]).on = false; },
  'TwoWire.setClock': (m, s, i) => { busOf(m, s[i]).hz = Math.max(1e4, Math.min(1e6, s[i + 1])); },
  'TwoWire.beginTransmission': (m, s, i) => { const bus = busOf(m, s[i]); bus.to = s[i + 1]; bus.out.length = 0; },
  'TwoWire.endTransmission': (m, s, i) => {
    const bus = busOf(m, s[i]), b = bus.out.splice(0);
    if (!ready(m, bus)) return 4;
    if (bus.to > 127) m.hint(`Une adresse I2C va de 0x01 à 0x7F : ${hex(bus.to)} est trop grande. Essayez ${hex(bus.to >> 1)}`);
    wait(m, bus, b.length);
    const p = answer(m, bus, bus.to, b.length > 0);
    if (!p) { if (b.length) silent(m, bus, bus.to); return 2; }
    if (b.length) chip(m, p).write(m, b);
    return 0;
  },
  'TwoWire.requestFrom': (m, s, i) => {
    const bus = busOf(m, s[i]), a = s[i + 1], n = Math.min(s[i + 2], m.host.spec.esp ? 128 : 32);
    bus.got.length = 0;
    if (!ready(m, bus)) return 0;
    wait(m, bus, n);
    const p = answer(m, bus, a, true);
    if (!p) { silent(m, bus, a); return 0; }
    bus.got.push(...chip(m, p).read(m, n));
    return n;
  },
  /** Un module répond-il à cette adresse ? Appelée par le begin() des bibliothèques, qui démarrent aussi le bus. */
  __i2c: (m, s, i) => {
    const bus = busOf(m, s[i]);
    if (!bus.on) { [bus.sda, bus.scl] = m.host.spec.esp ? [8, 9] : [18, 19]; bus.on = true; }
    wait(m, bus, 0);
    if (answer(m, bus, s[i + 1], true)) return 1;
    silent(m, bus, s[i + 1]);
    return 0;
  },
};
/** Module de cette sorte à cette adresse du bus `at`, pour les bibliothèques qui lisent directement sa mesure. */
export function reach(m: M, at: number, a: number, kind: string): Part | undefined { const p = answer(m, busOf(m, at), a, true); return p?.kind === kind ? p : undefined; }
