import { numbers, type Part } from './board';
import { answer, busOf, readdress, silent, type Fn, type M } from './i2c';

/* Bibliothèques des capteurs. Leur mesure est celle que l'on règle au doigt sur le schéma. */

/** Mesures d'un capteur, dans l'ordre où elles sont écrites ; rien s'il est hors de portée. */
const of = (p: Part) => (/^(Rien|Coupé)/.test(p.says) ? [] : numbers(p.says));
/** Capteur d'une sorte raccordé à une broche par la bonne borne. */
function onPin(m: M, pin: number, kind: string, term: string, what: string): Part | undefined {
  const p = m.host.near(pin, kind), l = m.host.label(pin);
  if (!p) m.hint(`${what} n’est raccordé à la broche ${l}`);
  else if (p.n !== term) m.hint(`La broche ${l} est raccordée à ${p.n} de ${p.tag} : elle va sur ${term}`);
  else if (!p.on) m.hint(`${p.tag} n’est pas alimenté`);
  else return p;
  return undefined;
}

/* ── Un fil : sondes DS18B20 ── */
interface Probe { id: string; rom: number[]; pad: number[]; kept: number[]; at: number; raw: number }
class OneW { stage = 'rom'; sel: Probe[] = []; out: number[] = []; into: number[] = []; idx = 0; all = new Map<string, Probe>() }
const crc = (l: number[]) => l.reduce((c, b) => { for (let i = 0; i < 8; i++) { const x = (c ^ b) & 1; c >>= 1; if (x) c ^= 0x8c; b >>= 1; } return c; }, 0);
/** Numéro de série, tiré du nom du composant : il ne change pas d'une simulation à l'autre. */
const serial = (id: string) => { let h = 2166136261; for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; const l = [0x28, 0xff, h & 255, (h >> 8) & 255, (h >> 16) & 255, h >>> 24, 0x04]; return [...l, crc(l)]; };
const bits = (r: number[]) => r.map((b) => Array.from({ length: 8 }, (_, i) => (b >> i) & 1).join('')).join('');
const line = (m: M, pin: number) => m.host.keep(`ow:${pin}`, () => new OneW());
/** Sondes alimentées sur ce fil, dans l'ordre où une recherche les trouve. */
function probes(m: M, pin: number): Probe[] {
  const w = line(m, pin);
  return m.host.wires.parts(pin).filter((p) => p.kind === 'sn-ds18' && p.n === 'DQ' && p.on).map((p) => {
    let q = w.all.get(p.id);
    if (!q) w.all.set(p.id, q = { id: p.id, rom: serial(p.id), pad: [0x50, 0x05, 0x4b, 0x46, 0x7f], kept: [0x4b, 0x46, 0x7f], at: -1, raw: 0 });
    // Une conversion est terminée : sa mesure remplace la précédente.
    if (q.at >= 0 && m.us >= q.at) { q.at = -1; const cut = 3 - ((q.pad[4] >> 5) & 3), v = (q.raw >> cut) << cut; q.pad[0] = v & 255; q.pad[1] = (v >> 8) & 255; }
    return q;
  }).sort((a, b) => (bits(a.rom) < bits(b.rom) ? -1 : 1));
}
function tell(m: M, pin: number, v: number) {
  const w = line(m, pin), l = probes(m, pin);
  if (w.stage === 'rom') {
    w.into = [];
    if (v === 0xcc) { w.sel = l; w.stage = 'do'; } else if (v === 0x55) w.stage = 'match'; else if (v === 0x33) { w.sel = l; w.out = l.length === 1 ? [...l[0].rom] : []; w.stage = ''; }
    return;
  }
  if (w.stage === 'match') { w.into.push(v); if (w.into.length === 8) { w.sel = l.filter((q) => q.rom.every((b, i) => b === w.into[i])); w.stage = 'do'; } return; }
  if (w.stage === 'pad') { w.into.push(v); if (w.into.length === 3) { for (const q of w.sel) { q.pad[2] = w.into[0]; q.pad[3] = w.into[1]; q.pad[4] = (w.into[2] & 0x60) | 0x1f; } w.stage = ''; } return; }
  if (w.stage !== 'do') return;
  w.stage = '';
  switch (v) {
    case 0x44: for (const q of w.sel) { const p = m.host.wires.parts(pin).find((x) => x.id === q.id)!; q.raw = Math.round((numbers(p.says)[0] ?? 0) * 16); q.at = m.us + 750000 / 2 ** (3 - ((q.pad[4] >> 5) & 3)); } break;
    case 0xbe: { const l2 = w.sel.map((q) => { const r = [...q.pad, 0xff, 0x0c, 0x10]; return [...r, crc(r)]; }); w.out = l2.length ? l2[0].map((_, i) => l2.reduce((a, r) => a & r[i], 255)) : []; break; }
    case 0x4e: w.stage = 'pad'; w.into = []; break;
    case 0x48: for (const q of w.sel) q.kept = q.pad.slice(2); break;
    case 0xb8: for (const q of w.sel) q.pad.splice(2, 3, ...q.kept); break;
    default:
  }
}
const ONEWIRE = `
class OneWire {
  int _pin = -1;
  bool __reset(int pin, bool high); void __write(int pin, int v); int __read(int pin); bool __search(int pin, uint8_t *addr); void __rewind(int pin); bool __bit(int pin);
public:
  OneWire() {}
  OneWire(uint8_t pin) { begin(pin); }
  void begin(uint8_t pin) { _pin = pin; pinMode(pin, INPUT); }
  uint8_t reset() { pinMode(_pin, INPUT); bool high = digitalRead(_pin); return __reset(_pin, high); }
  void write(uint8_t v, uint8_t power = 0) { __write(_pin, v); }
  void write_bytes(const uint8_t *buf, uint16_t count, bool power = 0) { for (uint16_t i = 0; i < count; i++) write(buf[i]); }
  uint8_t read() { return __read(_pin); }
  void read_bytes(uint8_t *buf, uint16_t count) { for (uint16_t i = 0; i < count; i++) buf[i] = read(); }
  void write_bit(uint8_t v) { delayMicroseconds(65); }
  uint8_t read_bit() { return __bit(_pin); }
  void select(const uint8_t rom[8]) { write(0x55); for (uint8_t i = 0; i < 8; i++) write(rom[i]); }
  void skip() { write(0xCC); }
  void depower() {}
  void reset_search() { __rewind(_pin); }
  void target_search(uint8_t family_code) { __rewind(_pin); }
  bool search(uint8_t *newAddr, bool search_mode = true) { if (!reset()) { __rewind(_pin); return false; } return __search(_pin, newAddr); }
  static uint8_t crc8(const uint8_t *addr, uint8_t len) {
    uint8_t c = 0;
    while (len--) { uint8_t b = *addr++; for (uint8_t i = 0; i < 8; i++) { uint8_t x = (c ^ b) & 1; c >>= 1; if (x) c ^= 0x8C; b >>= 1; } }
    return c;
  }
};
`;
const DALLAS = `
#include <OneWire.h>
#define DS18B20MODEL 0x28
#define DS18S20MODEL 0x10
#define DEVICE_DISCONNECTED_C -127
#define DEVICE_DISCONNECTED_F -196.6
#define DEVICE_DISCONNECTED_RAW -7040
typedef uint8_t DeviceAddress[8];
class DallasTemperature {
public:
  struct request_t { bool result; unsigned long timestamp; operator bool() { return result; } };
private:
  OneWire *_w; uint8_t _n = 0, _bits = 9; bool _wait = true, _check = true;
public:
  DallasTemperature() { _w = NULL; }
  DallasTemperature(OneWire *wire) { _w = wire; }
  void setOneWire(OneWire *wire) { _w = wire; }
  void begin() { DeviceAddress a; _n = 0; _w->reset_search(); while (_n < 255 && _w->search(a)) if (validAddress(a)) { _n++; uint8_t b = getResolution(a); if (b > _bits) _bits = b; } }
  uint8_t getDeviceCount() { return _n; }
  uint8_t getDS18Count() { return _n; }
  bool verifyDeviceCount() { uint8_t was = _n; begin(); return _n >= was; }
  bool validAddress(const uint8_t *a) { return OneWire::crc8(a, 7) == a[7]; }
  bool validFamily(const uint8_t *a) { return a[0] == DS18B20MODEL || a[0] == DS18S20MODEL || a[0] == 0x22 || a[0] == 0x3B || a[0] == 0x42; }
  bool getAddress(uint8_t *a, uint8_t index) { if (index >= _n) return false; uint8_t k = 0; _w->reset_search(); while (k <= index && _w->search(a)) { if (k == index && validAddress(a)) return true; k++; } return false; }
  bool readScratchPad(const uint8_t *a, uint8_t *pad) { if (!_w->reset()) return false; _w->select(a); _w->write(0xBE); for (uint8_t i = 0; i < 9; i++) pad[i] = _w->read(); return _w->reset() == 1; }
  void writeScratchPad(const uint8_t *a, const uint8_t *pad) { _w->reset(); _w->select(a); _w->write(0x4E); _w->write(pad[2]); _w->write(pad[3]); _w->write(pad[4]); _w->reset(); }
  bool isConnected(const uint8_t *a, uint8_t *pad) { bool ok = readScratchPad(a, pad), zero = true; for (uint8_t i = 0; i < 9; i++) if (pad[i]) zero = false; return ok && !zero && OneWire::crc8(pad, 8) == pad[8]; }
  bool isConnected(const uint8_t *a) { uint8_t pad[9]; return isConnected(a, pad); }
  bool readPowerSupply(const uint8_t *a = nullptr) { return false; }
  bool isParasitePowerMode() { return false; }
  uint8_t getResolution() { return _bits; }
  uint8_t getResolution(const uint8_t *a) { uint8_t pad[9]; return isConnected(a, pad) ? 9 + ((pad[4] >> 5) & 3) : 0; }
  bool setResolution(const uint8_t *a, uint8_t bits, bool skip = false) { uint8_t pad[9]; if (!isConnected(a, pad)) return false; bits = constrain(bits, 9, 12); pad[4] = ((bits - 9) << 5) | 0x1F; writeScratchPad(a, pad); if (bits > _bits) _bits = bits; return true; }
  void setResolution(uint8_t bits) { _bits = constrain(bits, 9, 12); DeviceAddress a; for (uint8_t i = 0; i < _n; i++) if (getAddress(a, i)) setResolution(a, _bits, true); }
  void setWaitForConversion(bool on) { _wait = on; }
  bool getWaitForConversion() { return _wait; }
  void setCheckForConversion(bool on) { _check = on; }
  bool getCheckForConversion() { return _check; }
  bool isConversionComplete() { return _w->read_bit() == 1; }
  static uint16_t millisToWaitForConversion(uint8_t bits) { return bits == 9 ? 94 : bits == 10 ? 188 : bits == 11 ? 375 : 750; }
  uint16_t millisToWaitForConversion() { return millisToWaitForConversion(_bits); }
  void blockTillConversionComplete(uint8_t bits) { unsigned long t = millis(); if (_check) { while (!isConversionComplete() && millis() - t < millisToWaitForConversion(bits)) delay(1); } else delay(millisToWaitForConversion(bits)); }
  request_t requestTemperatures() { request_t r; r.result = true; _w->reset(); _w->skip(); _w->write(0x44); r.timestamp = millis(); if (_wait) blockTillConversionComplete(_bits); return r; }
  request_t requestTemperaturesByAddress(const uint8_t *a) { request_t r; uint8_t b = getResolution(a); r.result = b != 0; r.timestamp = millis(); if (!b) return r; _w->reset(); _w->select(a); _w->write(0x44); if (_wait) blockTillConversionComplete(b); return r; }
  request_t requestTemperaturesByIndex(uint8_t index) { DeviceAddress a; getAddress(a, index); return requestTemperaturesByAddress(a); }
  int32_t getTemp(const uint8_t *a, byte retryCount = 0) { uint8_t pad[9]; if (!isConnected(a, pad)) return DEVICE_DISCONNECTED_RAW; int16_t v = ((int16_t)(int8_t)pad[1] << 8) | pad[0]; return (int32_t)v * 8; }
  float getTempC(const uint8_t *a, byte retryCount = 0) { return rawToCelsius(getTemp(a)); }
  float getTempF(const uint8_t *a) { return rawToFahrenheit(getTemp(a)); }
  float getTempCByIndex(uint8_t index) { DeviceAddress a; return getAddress(a, index) ? getTempC(a) : DEVICE_DISCONNECTED_C; }
  float getTempFByIndex(uint8_t index) { DeviceAddress a; return getAddress(a, index) ? getTempF(a) : DEVICE_DISCONNECTED_F; }
  static float toFahrenheit(float celsius) { return celsius * 1.8f + 32.0f; }
  static float toCelsius(float fahrenheit) { return (fahrenheit - 32.0f) * 0.555555556f; }
  static float rawToCelsius(int32_t raw) { return raw <= DEVICE_DISCONNECTED_RAW ? DEVICE_DISCONNECTED_C : (float)raw * 0.0078125f; }
  static float rawToFahrenheit(int32_t raw) { return raw <= DEVICE_DISCONNECTED_RAW ? DEVICE_DISCONNECTED_F : (float)raw * 0.0140625f + 32.0f; }
};
`;

/* ── Température et humidité ── */
const EVENT = `
#define SENSORS_GRAVITY_EARTH (9.80665F)
#define SENSORS_GRAVITY_STANDARD (SENSORS_GRAVITY_EARTH)
#define SENSORS_PRESSURE_SEALEVELHPA (1013.25F)
#define SENSORS_DPS_TO_RADS (0.017453293F)
#define SENSORS_RADS_TO_DPS (57.29577793F)
typedef struct { float x; float y; float z; float roll; float pitch; float heading; } sensors_vec_t;
typedef struct { int32_t version; int32_t sensor_id; int32_t type; int32_t timestamp; sensors_vec_t acceleration; sensors_vec_t gyro; sensors_vec_t magnetic; float temperature; float relative_humidity; float pressure; float light; float distance; float current; float voltage; } sensors_event_t;
typedef struct { char name[12]; int32_t version; int32_t sensor_id; int32_t type; float max_value; float min_value; float resolution; int32_t min_delay; } sensor_t;
`;
const DHT = `
static const uint8_t DHT11 = 11, DHT12 = 12, DHT21 = 21, DHT22 = 22, AM2301 = 21;
/** Mesure n° k du capteur DHT de cette broche, ou NAN. */
float __dht(int pin, int type, int k);
class DHT {
  uint8_t _pin, _type; unsigned long _last = 0; bool _ok = false; float _t = NAN, _h = NAN;
public:
  DHT(uint8_t pin, uint8_t type, uint8_t count = 6) { _pin = pin; _type = type; }
  void begin(uint8_t usec = 55) { pinMode(_pin, INPUT_PULLUP); _last = millis() - 2000; }
  bool read(bool force = false) {
    unsigned long now = millis();
    if (!force && now - _last < 2000) return _ok;
    _last = now;
    _t = __dht(_pin, _type, 0); _h = __dht(_pin, _type, 1);
    delay(_type == 11 ? 26 : 7);
    return _ok = !isnan(_t);
  }
  float readTemperature(bool S = false, bool force = false) { if (!read(force)) return NAN; return S ? convertCtoF(_t) : _t; }
  float readHumidity(bool force = false) { return read(force) ? _h : NAN; }
  float convertCtoF(float c) { return c * 1.8 + 32; }
  float convertFtoC(float f) { return (f - 32) * 0.55555; }
  float computeHeatIndex(bool isFahrenheit = true) { return computeHeatIndex(readTemperature(isFahrenheit), readHumidity(), isFahrenheit); }
  float computeHeatIndex(float temperature, float percentHumidity, bool isFahrenheit = true) {
    float t = isFahrenheit ? temperature : convertCtoF(temperature), r = percentHumidity, h = 0.5 * (t + 61.0 + (t - 68.0) * 1.2 + r * 0.094);
    if (h > 79) {
      h = -42.379 + 2.04901523 * t + 10.14333127 * r - 0.22475541 * t * r - 0.00683783 * t * t - 0.05481717 * r * r + 0.00122874 * t * t * r + 0.00085282 * t * r * r - 0.00000199 * t * t * r * r;
      if (r < 13 && t >= 80.0 && t <= 112.0) h -= (13.0 - r) * 0.25 * sqrt((17.0 - fabs(t - 95.0)) * 0.05882);
      else if (r > 85.0 && t >= 80.0 && t <= 87.0) h += (r - 85.0) * 0.1 * ((87.0 - t) * 0.2);
    }
    return isFahrenheit ? h : convertFtoC(h);
  }
};
`;
const DHT_U = `
#include <Adafruit_Sensor.h>
#include <DHT.h>
class DHT_Unified {
public:
  class Temperature { public: DHT *_d; bool getEvent(sensors_event_t *event) { event->temperature = _d->readTemperature(); return true; } void getSensor(sensor_t *sensor) { sensor->min_delay = 2000000L; } };
  class Humidity { public: DHT *_d; bool getEvent(sensors_event_t *event) { event->relative_humidity = _d->readHumidity(); return true; } void getSensor(sensor_t *sensor) { sensor->min_delay = 2000000L; } };
private:
  DHT _dht; Temperature _temp; Humidity _hum;
public:
  DHT_Unified(uint8_t pin, uint8_t type, uint8_t count = 6) : _dht(pin, type) { _temp._d = &_dht; _hum._d = &_dht; }
  void begin() { _dht.begin(); }
  Temperature temperature() { return _temp; }
  Humidity humidity() { return _hum; }
};
`;
const DHTESP = `
#include <DHT.h>
struct TempAndHumidity { float temperature; float humidity; };
class DHTesp {
  int _pin = 0; int _type = 22; int _err = 0;
public:
  typedef enum { AUTO_DETECT, DHT11, DHT22, AM2302, RHT03 } DHT_MODEL_t;
  typedef enum { ERROR_NONE = 0, ERROR_TIMEOUT, ERROR_CHECKSUM } DHT_ERROR_t;
  void setup(uint8_t pin, DHT_MODEL_t model = AUTO_DETECT) { _pin = pin; _type = model == DHTesp::DHT11 ? 11 : 22; pinMode(pin, INPUT_PULLUP); }
  TempAndHumidity getTempAndHumidity() { TempAndHumidity r; r.temperature = __dht(_pin, _type, 0); r.humidity = __dht(_pin, _type, 1); _err = isnan(r.temperature); delay(20); return r; }
  float getTemperature() { return getTempAndHumidity().temperature; }
  float getHumidity() { return getTempAndHumidity().humidity; }
  int getStatus() { return _err; }
  const char *getStatusString() { return _err ? "TIMEOUT" : "OK"; }
  int getMinimumSamplingPeriod() { return _type == 11 ? 1000 : 2000; }
  static float toFahrenheit(float c) { return 1.8 * c + 32.0; }
};
`;
/** Capteurs dont la bibliothèque fait de longs calculs : on lit directement leur mesure sur le bus. `k` : son rang. */
const BME = `
#include <Wire.h>
#include <Adafruit_Sensor.h>
float __onBus(TwoWire *wire, int address, const char *kind, int k);
#define __BMX(NAME, HUM) \\
class NAME { \\
  uint8_t _a = 0x77; TwoWire *_w = &Wire; float _off = 0; \\
public: \\
  enum sensor_sampling { SAMPLING_NONE = 0, SAMPLING_X1 = 1, SAMPLING_X2 = 2, SAMPLING_X4 = 3, SAMPLING_X8 = 4, SAMPLING_X16 = 5 }; \\
  enum sensor_mode { MODE_SLEEP = 0, MODE_FORCED = 1, MODE_NORMAL = 3, MODE_SOFT_RESET_CODE = 0xB6 }; \\
  enum sensor_filter { FILTER_OFF = 0, FILTER_X2 = 1, FILTER_X4 = 2, FILTER_X8 = 3, FILTER_X16 = 4 }; \\
  enum standby_duration { STANDBY_MS_0_5 = 0, STANDBY_MS_1 = 0, STANDBY_MS_10 = 6, STANDBY_MS_20 = 7, STANDBY_MS_62_5 = 1, STANDBY_MS_63 = 1, STANDBY_MS_125 = 2, STANDBY_MS_250 = 3, STANDBY_MS_500 = 4, STANDBY_MS_1000 = 5, STANDBY_MS_2000 = 6, STANDBY_MS_4000 = 7 }; \\
  NAME() {} \\
  NAME(TwoWire *wire) { _w = wire; } \\
  bool __start(uint8_t addr) { _a = addr; if (!__i2c(_w, addr)) return false; delay(110); return true; } \\
  float readTemperature() { return __onBus(_w, _a, "sn-bme", 0) + _off; } \\
  float readPressure() { return __onBus(_w, _a, "sn-bme", 1) * 100.0F; } \\
  float readAltitude(float seaLevel = 1013.25) { return 44330.0 * (1.0 - pow(readPressure() / 100.0F / seaLevel, 0.1903)); } \\
  float seaLevelForAltitude(float altitude, float pressure) { return pressure / pow(1.0 - altitude / 44330.0, 5.255); } \\
  bool takeForcedMeasurement() { delay(10); return true; } \\
  void setTemperatureCompensation(float adjustment) { _off = adjustment; } \\
  HUM \\
};
__BMX(Adafruit_BME280, bool begin(uint8_t addr = 0x77, TwoWire *wire = &Wire) { _w = wire; return __start(addr); } uint32_t sensorID() { return 0x60; } float readHumidity() { return __onBus(_w, _a, "sn-bme", 2); } void setSampling(int mode = 3, int t = 5, int p = 5, int h = 5, int filter = 0, int duration = 0) {})
__BMX(Adafruit_BMP280, bool begin(uint8_t addr = 0x77, uint8_t chipid = 0x58) { return __start(addr); } uint8_t sensorID() { return 0x58; } void setSampling(int mode = 3, int t = 5, int p = 5, int filter = 0, int duration = 0) {})
`;
const LUX = `
#include <Wire.h>
#define BH1750_DEFAULT_MTREG 69
class BH1750 {
public:
  enum Mode { UNCONFIGURED = 0, CONTINUOUS_HIGH_RES_MODE = 0x10, CONTINUOUS_HIGH_RES_MODE_2 = 0x11, CONTINUOUS_LOW_RES_MODE = 0x13, ONE_TIME_HIGH_RES_MODE = 0x20, ONE_TIME_HIGH_RES_MODE_2 = 0x21, ONE_TIME_LOW_RES_MODE = 0x23 };
private:
  uint8_t _a; TwoWire *_w; Mode _mode = UNCONFIGURED; uint8_t _mt = 69; unsigned long _last = 0;
  bool __send(uint8_t v) { _w->beginTransmission(_a); _w->write(v); return _w->endTransmission() == 0; }
public:
  BH1750(byte addr = 0x23) { _a = addr; _w = &Wire; }
  bool begin(Mode mode = CONTINUOUS_HIGH_RES_MODE, byte addr = 0x23, TwoWire *i2c = nullptr) { if (i2c) _w = i2c; if (addr != 0x23) _a = addr; return configure(mode) && setMTreg(69); }
  bool configure(Mode mode) { if (!__send(mode)) return false; _mode = mode; _last = millis(); delay(10); return true; }
  bool setMTreg(byte v) { if (v < 31 || v > 254) return false; _mt = v; bool ok = __send(0x40 | (v >> 5)) && __send(0x60 | (v & 31)) && __send(_mode); _last = millis(); delay(10); return ok; }
  bool measurementReady(bool maxWait = false) { unsigned long need = (_mode & 3) == 3 ? 16 : 120; return millis() - _last >= need * _mt / 69; }
  float readLightLevel() {
    if (_mode == UNCONFIGURED) return -2.0;
    if (_w->requestFrom(_a, 2) != 2) return -1.0;
    unsigned int v = _w->read(); v = (v << 8) | _w->read();
    _last = millis();
    float lux = v;
    if (_mt != 69) lux *= 69.0 / _mt;
    if ((_mode & 3) == 1) lux /= 2;
    return lux / 1.2;
  }
};
`;

/* ── Accéléromètre MPU6050 ── */
const MPU = `
#include <Wire.h>
/** Accès aux registres, commun aux bibliothèques qui connaissent ce capteur. */
class __Mpu {
public:
  uint8_t _a = 0x68; TwoWire *_w = &Wire; int16_t _r[7];
  void __set(uint8_t reg, uint8_t v) { _w->beginTransmission(_a); _w->write(reg); _w->write(v); _w->endTransmission(); }
  uint8_t __get(uint8_t reg) { _w->beginTransmission(_a); _w->write(reg); _w->endTransmission(false); _w->requestFrom(_a, 1); return _w->read(); }
  void __all() { _w->beginTransmission(_a); _w->write(0x3B); _w->endTransmission(false); _w->requestFrom(_a, 14); for (int i = 0; i < 7; i++) { int h = _w->read(); _r[i] = (int16_t)((h << 8) | (_w->read() & 255)); } }
};
`;
const MPU6050 = `
#include <__Mpu.h>
#define MPU6050_ADDRESS_AD0_LOW 0x68
#define MPU6050_ADDRESS_AD0_HIGH 0x69
#define MPU6050_DEFAULT_ADDRESS 0x68
#define MPU6050_GYRO_FS_250 0
#define MPU6050_GYRO_FS_500 1
#define MPU6050_GYRO_FS_1000 2
#define MPU6050_GYRO_FS_2000 3
#define MPU6050_ACCEL_FS_2 0
#define MPU6050_ACCEL_FS_4 1
#define MPU6050_ACCEL_FS_8 2
#define MPU6050_ACCEL_FS_16 3
class MPU6050 : public __Mpu {
public:
  MPU6050(uint8_t address = 0x68, void *wireObj = 0) { _a = address; }
  void initialize() { __set(0x6B, 1); setFullScaleGyroRange(0); setFullScaleAccelRange(0); }
  bool testConnection() { return getDeviceID() == 0x34; }
  uint8_t getDeviceID() { return (__get(0x75) >> 1) & 0x3F; }
  void setSleepEnabled(bool on) { __set(0x6B, on ? 0x41 : 1); }
  void setClockSource(uint8_t source) {}
  void setFullScaleGyroRange(uint8_t range) { __set(0x1B, range << 3); }
  void setFullScaleAccelRange(uint8_t range) { __set(0x1C, range << 3); }
  uint8_t getFullScaleGyroRange() { return (__get(0x1B) >> 3) & 3; }
  uint8_t getFullScaleAccelRange() { return (__get(0x1C) >> 3) & 3; }
  void setDLPFMode(uint8_t mode) { __set(0x1A, mode); }
  void setRate(uint8_t rate) { __set(0x19, rate); }
  void getMotion6(int16_t *ax, int16_t *ay, int16_t *az, int16_t *gx, int16_t *gy, int16_t *gz) { __all(); *ax = _r[0]; *ay = _r[1]; *az = _r[2]; *gx = _r[4]; *gy = _r[5]; *gz = _r[6]; }
  void getAcceleration(int16_t *x, int16_t *y, int16_t *z) { __all(); *x = _r[0]; *y = _r[1]; *z = _r[2]; }
  void getRotation(int16_t *x, int16_t *y, int16_t *z) { __all(); *x = _r[4]; *y = _r[5]; *z = _r[6]; }
  int16_t getAccelerationX() { __all(); return _r[0]; }
  int16_t getAccelerationY() { __all(); return _r[1]; }
  int16_t getAccelerationZ() { __all(); return _r[2]; }
  int16_t getRotationX() { __all(); return _r[4]; }
  int16_t getRotationY() { __all(); return _r[5]; }
  int16_t getRotationZ() { __all(); return _r[6]; }
  int16_t getTemperature() { __all(); return _r[3]; }
  void setXAccelOffset(int16_t offset) {}
  void setYAccelOffset(int16_t offset) {}
  void setZAccelOffset(int16_t offset) {}
  void setXGyroOffset(int16_t offset) {}
  void setYGyroOffset(int16_t offset) {}
  void setZGyroOffset(int16_t offset) {}
};
`;
const ADA_MPU = `
#include <__Mpu.h>
#include <Adafruit_Sensor.h>
#define MPU6050_I2CADDR_DEFAULT 0x68
typedef enum { MPU6050_RANGE_2_G, MPU6050_RANGE_4_G, MPU6050_RANGE_8_G, MPU6050_RANGE_16_G } mpu6050_accel_range_t;
typedef enum { MPU6050_RANGE_250_DEG, MPU6050_RANGE_500_DEG, MPU6050_RANGE_1000_DEG, MPU6050_RANGE_2000_DEG } mpu6050_gyro_range_t;
typedef enum { MPU6050_BAND_260_HZ, MPU6050_BAND_184_HZ, MPU6050_BAND_94_HZ, MPU6050_BAND_44_HZ, MPU6050_BAND_21_HZ, MPU6050_BAND_10_HZ, MPU6050_BAND_5_HZ } mpu6050_bandwidth_t;
class Adafruit_MPU6050 : public __Mpu {
  int _g = 0, _d = 1, _b = 0;
public:
  bool begin(uint8_t i2c_addr = 0x68, TwoWire *wire = &Wire, int32_t sensorID = 0) { _a = i2c_addr; _w = wire; if (!__i2c(_w, _a) || __get(0x75) != 0x68) return false; __set(0x6B, 0x80); delay(200); setGyroRange(MPU6050_RANGE_500_DEG); setAccelerometerRange(MPU6050_RANGE_2_G); __set(0x6B, 1); delay(100); return true; }
  void setAccelerometerRange(mpu6050_accel_range_t range) { _g = range; __set(0x1C, range << 3); }
  mpu6050_accel_range_t getAccelerometerRange() { return (mpu6050_accel_range_t)_g; }
  void setGyroRange(mpu6050_gyro_range_t range) { _d = range; __set(0x1B, range << 3); }
  mpu6050_gyro_range_t getGyroRange() { return (mpu6050_gyro_range_t)_d; }
  void setFilterBandwidth(mpu6050_bandwidth_t bandwidth) { _b = bandwidth; __set(0x1A, bandwidth); }
  mpu6050_bandwidth_t getFilterBandwidth() { return (mpu6050_bandwidth_t)_b; }
  bool enableSleep(bool on) { __set(0x6B, on ? 0x41 : 1); return true; }
  bool getEvent(sensors_event_t *accel, sensors_event_t *gyro, sensors_event_t *temp) {
    __all();
    float g = 9.80665F / (16384 >> _g), d = 0.017453293F * (1 << _d) / 131.0F;
    accel->acceleration.x = _r[0] * g; accel->acceleration.y = _r[1] * g; accel->acceleration.z = _r[2] * g;
    gyro->gyro.x = _r[4] * d; gyro->gyro.y = _r[5] * d; gyro->gyro.z = _r[6] * d;
    temp->temperature = _r[3] / 340.0 + 36.53;
    accel->timestamp = gyro->timestamp = temp->timestamp = millis();
    return true;
  }
};
`;
const MPU_LIGHT = `
#include <__Mpu.h>
#define __ANGLES \\
  float getAccX() { return _r[0] / 16384.0; } \\
  float getAccY() { return _r[1] / 16384.0; } \\
  float getAccZ() { return _r[2] / 16384.0; } \\
  float getGyroX() { return _r[4] / 131.0; } \\
  float getGyroY() { return _r[5] / 131.0; } \\
  float getGyroZ() { return _r[6] / 131.0; } \\
  float getAccAngleX() { return atan2(getAccY(), sqrt(getAccZ() * getAccZ() + getAccX() * getAccX()) * (getAccZ() < 0 ? -1 : 1)) * RAD_TO_DEG; } \\
  float getAccAngleY() { return -atan2(getAccX(), sqrt(getAccZ() * getAccZ() + getAccY() * getAccY())) * RAD_TO_DEG; } \\
  float getAngleX() { return getAccAngleX(); } \\
  float getAngleY() { return getAccAngleY(); } \\
  float getAngleZ() { return 0; } \\
  void update() { __all(); }
class MPU6050 : public __Mpu {
public:
  MPU6050(TwoWire &w) { _w = &w; }
  void setAddress(uint8_t addr) { _a = addr; }
  byte begin(int gyro_config_num = 1, int acc_config_num = 0) { if (!__i2c(_w, _a)) return 2; __set(0x6B, 0); return 0; }
  void calcOffsets(bool is_calc_gyro = true, bool is_calc_acc = true) { delay(500); }
  void calcGyroOffsets() { delay(500); }
  void calcAccOffsets() { delay(500); }
  float getTemp() { return _r[3] / 340.0 + 36.53; }
  __ANGLES
};
`;

/* ── Conversion analogique, courant, couleur ── */
const ADS = `
#include <Wire.h>
#define ADS1X15_ADDRESS 0x48
#define ADS1X15_REG_CONFIG_MUX_DIFF_0_1 0x0000
#define ADS1X15_REG_CONFIG_MUX_DIFF_0_3 0x1000
#define ADS1X15_REG_CONFIG_MUX_DIFF_1_3 0x2000
#define ADS1X15_REG_CONFIG_MUX_DIFF_2_3 0x3000
#define ADS1X15_REG_CONFIG_MUX_SINGLE_0 0x4000
#define ADS1X15_REG_CONFIG_MUX_SINGLE_1 0x5000
#define ADS1X15_REG_CONFIG_MUX_SINGLE_2 0x6000
#define ADS1X15_REG_CONFIG_MUX_SINGLE_3 0x7000
typedef enum { GAIN_TWOTHIRDS = 0x0000, GAIN_ONE = 0x0200, GAIN_TWO = 0x0400, GAIN_FOUR = 0x0600, GAIN_EIGHT = 0x0800, GAIN_SIXTEEN = 0x0A00 } adsGain_t;
#define RATE_ADS1015_128SPS 0x0000
#define RATE_ADS1015_1600SPS 0x0080
#define RATE_ADS1015_3300SPS 0x00C0
#define RATE_ADS1115_8SPS 0x0000
#define RATE_ADS1115_16SPS 0x0020
#define RATE_ADS1115_32SPS 0x0040
#define RATE_ADS1115_64SPS 0x0060
#define RATE_ADS1115_128SPS 0x0080
#define RATE_ADS1115_250SPS 0x00A0
#define RATE_ADS1115_475SPS 0x00C0
#define RATE_ADS1115_860SPS 0x00E0
class Adafruit_ADS1X15 {
protected:
  uint8_t _a = 0x48, _shift = 0; TwoWire *_w = &Wire; adsGain_t _gain = GAIN_TWOTHIRDS; uint16_t _rate = 0x80; unsigned long _end = 0;
  void __put(uint8_t reg, uint16_t v) { _w->beginTransmission(_a); _w->write(reg); _w->write(v >> 8); _w->write(v & 255); _w->endTransmission(); }
  uint16_t __take(uint8_t reg) { _w->beginTransmission(_a); _w->write(reg); _w->endTransmission(); _w->requestFrom(_a, 2); uint16_t v = _w->read() & 255; return (v << 8) | (_w->read() & 255); }
  int16_t __measure(uint16_t mux) { startADCReading(mux, false); while (!conversionComplete()) delayMicroseconds(200); return getLastConversionResults(); }
public:
  bool begin(uint8_t i2c_addr = 0x48, TwoWire *wire = &Wire) { _a = i2c_addr; _w = wire; return __i2c(_w, _a); }
  void setGain(adsGain_t gain) { _gain = gain; }
  adsGain_t getGain() { return _gain; }
  void setDataRate(uint16_t rate) { _rate = rate; }
  uint16_t getDataRate() { return _rate; }
  void startADCReading(uint16_t mux, bool continuous) {
    static const uint16_t slow[] = { 125, 63, 32, 16, 8, 4, 3, 2 };
    __put(1, 0x8003 | (continuous ? 0 : 0x0100) | _gain | _rate | mux);
    _end = micros() + (_shift ? 700UL : slow[(_rate >> 5) & 7] * 1000UL);
  }
  bool conversionComplete() { return (long)(micros() - _end) >= 0; }
  int16_t getLastConversionResults() { return (int16_t)__take(0) >> _shift; }
  int16_t readADC_SingleEnded(uint8_t channel) { return channel > 3 ? 0 : __measure(0x4000 + 0x1000 * channel); }
  int16_t readADC_Differential_0_1() { return __measure(0x0000); }
  int16_t readADC_Differential_0_3() { return __measure(0x1000); }
  int16_t readADC_Differential_1_3() { return __measure(0x2000); }
  int16_t readADC_Differential_2_3() { return __measure(0x3000); }
  void startComparator_SingleEnded(uint8_t channel, int16_t threshold) { startADCReading(0x4000 + 0x1000 * channel, true); }
  float getFsRange() { switch (_gain) { case GAIN_TWOTHIRDS: return 6.144f; case GAIN_ONE: return 4.096f; case GAIN_TWO: return 2.048f; case GAIN_FOUR: return 1.024f; case GAIN_EIGHT: return 0.512f; default: return 0.256f; } }
  float computeVolts(int16_t counts) { return counts * (getFsRange() / (32768 >> _shift)); }
};
class Adafruit_ADS1115 : public Adafruit_ADS1X15 { public: Adafruit_ADS1115(uint8_t addr = 0x48) { _a = addr; } };
class Adafruit_ADS1015 : public Adafruit_ADS1X15 { public: Adafruit_ADS1015(uint8_t addr = 0x48) { _a = addr; _shift = 4; } };
`;
const INA = `
#include <Wire.h>
#define INA219_ADDRESS 0x40
class Adafruit_INA219 {
  uint8_t _a; TwoWire *_w = &Wire; uint16_t _cal = 4096; float _div = 10, _mul = 2; bool _ok = true;
  void __put(uint8_t reg, uint16_t v) { _w->beginTransmission(_a); _w->write(reg); _w->write(v >> 8); _w->write(v & 255); _ok = _w->endTransmission() == 0; }
  int16_t __take(uint8_t reg) { _w->beginTransmission(_a); _w->write(reg); _w->endTransmission(); _ok = _w->requestFrom(_a, 2) == 2; if (!_ok) return 0; uint16_t v = _w->read(); return (int16_t)((v << 8) | _w->read()); }
  void __mode(uint16_t cal, float div, float mul, uint16_t config) { _cal = cal; _div = div; _mul = mul; __put(5, cal); __put(0, config); }
public:
  Adafruit_INA219(uint8_t addr = 0x40) { _a = addr; }
  bool begin(TwoWire *wire = &Wire) { _w = wire; if (!__i2c(_w, _a)) return false; setCalibration_32V_2A(); return true; }
  void setCalibration_32V_2A() { __mode(4096, 10, 2, 0x399F); }
  void setCalibration_32V_1A() { __mode(10240, 25, 0.8f, 0x399F); }
  void setCalibration_16V_400mA() { __mode(8192, 20, 1.0f, 0x019F); }
  float getBusVoltage_V() { return ((uint16_t)__take(2) >> 3) * 4 * 0.001; }
  float getShuntVoltage_mV() { return __take(1) * 0.01; }
  float getCurrent_mA() { __put(5, _cal); return __take(4) / _div; }
  float getPower_mW() { __put(5, _cal); return __take(3) * _mul; }
  void powerSave(bool on) {}
  bool success() { return _ok; }
};
`;
const TCS = `
#include <Wire.h>
#define TCS34725_ADDRESS 0x29
${[[0xff, '2_4'], [0xf6, 24], [0xeb, 50], [0xe7, 60], [0xd6, 101], [0xce, 120], [0xc0, 154], [0xb5, 180], [0xad, 199], [0x9c, 240], [0x83, 300], [0x6a, 360], [0x59, 401], [0x51, 420], [0x38, 480], [0x30, 499], [0x1f, 540], [0x06, 600], [0, 614]].map(([v, n]) => `#define TCS34725_INTEGRATIONTIME_${n}MS ${v}`).join('\n')}
#define TCS34725_INTEGRATIONTIME_700MS 0
typedef enum { TCS34725_GAIN_1X = 0, TCS34725_GAIN_4X = 1, TCS34725_GAIN_16X = 2, TCS34725_GAIN_60X = 3 } tcs34725Gain_t;
class Adafruit_TCS34725 {
  uint8_t _a = 0x29, _it; tcs34725Gain_t _g; TwoWire *_w = &Wire;
  void write8(uint8_t reg, uint8_t v) { _w->beginTransmission(_a); _w->write(0x80 | reg); _w->write(v); _w->endTransmission(); }
  uint8_t read8(uint8_t reg) { _w->beginTransmission(_a); _w->write(0x80 | reg); _w->endTransmission(); _w->requestFrom(_a, 1); return _w->read(); }
  uint16_t read16(uint8_t reg) { _w->beginTransmission(_a); _w->write(0xA0 | reg); _w->endTransmission(); _w->requestFrom(_a, 2); uint16_t v = _w->read() & 255; return v | ((uint16_t)_w->read() << 8); }
public:
  Adafruit_TCS34725(uint8_t it = 0xFF, tcs34725Gain_t gain = TCS34725_GAIN_1X) { _it = it; _g = gain; }
  bool begin(uint8_t addr = 0x29, TwoWire *wire = &Wire) { _a = addr; _w = wire; if (!__i2c(_w, _a) || read8(0x12) != 0x44) return false; setIntegrationTime(_it); setGain(_g); enable(); return true; }
  void setIntegrationTime(uint8_t it) { _it = it; write8(1, it); }
  void setGain(tcs34725Gain_t gain) { _g = gain; write8(0x0F, gain); }
  void enable() { write8(0, 1); delay(3); write8(0, 3); __usleep((256UL - _it) * 2880); }
  void disable() { write8(0, read8(0) & ~3); }
  void getRawData(uint16_t *r, uint16_t *g, uint16_t *b, uint16_t *c) { *c = read16(0x14); *r = read16(0x16); *g = read16(0x18); *b = read16(0x1A); __usleep((256UL - _it) * 2880); }
  void getRawDataOneShot(uint16_t *r, uint16_t *g, uint16_t *b, uint16_t *c) { enable(); getRawData(r, g, b, c); disable(); }
  void getRGB(float *r, float *g, float *b) { uint16_t x, y, z, c; getRawData(&x, &y, &z, &c); if (c == 0) { *r = *g = *b = 0; return; } *r = (float)x / c * 255.0; *g = (float)y / c * 255.0; *b = (float)z / c * 255.0; }
  uint16_t calculateColorTemperature(uint16_t r, uint16_t g, uint16_t b) {
    if (r == 0 && g == 0 && b == 0) return 0;
    float X = -0.14282F * r + 1.54924F * g + -0.95641F * b, Y = -0.32466F * r + 1.57837F * g + -0.73191F * b, Z = -0.68202F * r + 0.77073F * g + 0.56332F * b, x = X / (X + Y + Z), y = Y / (X + Y + Z), n = (x - 0.3320F) / (0.1858F - y);
    return 449.0F * n * n * n + 3525.0F * n * n + 6823.3F * n + 5520.33F;
  }
  uint16_t calculateColorTemperature_dn40(uint16_t r, uint16_t g, uint16_t b, uint16_t c) { if (c == 0) return 0; uint16_t ir = r + g + b > c ? (r + g + b - c) / 2 : 0, r2 = r - ir, b2 = b - ir; return r2 == 0 ? 0 : 3810 * (uint32_t)b2 / (uint32_t)r2 + 1391; }
  uint16_t calculateLux(uint16_t r, uint16_t g, uint16_t b) { return (uint16_t)(-0.32466F * r + 1.57837F * g + -0.73191F * b); }
  void setInterrupt(bool flag) {}
  void clearInterrupt() {}
};
`;

/* ── Distance ── */
const TOF = `
#include <Wire.h>
int __tof(TwoWire *wire, int address); void __move(TwoWire *wire, int from, int to);
class VL53L0X {
  uint8_t _a = 0x29; TwoWire *_w = &Wire; uint16_t _limit = 0; uint32_t _each = 33000; bool _late = false;
public:
  enum vcselPeriodType { VcselPeriodPreRange, VcselPeriodFinalRange };
  uint8_t last_status = 0;
  void setBus(TwoWire *bus) { _w = bus; }
  TwoWire *getBus() { return _w; }
  void setAddress(uint8_t new_addr) { __move(_w, _a, new_addr); _a = new_addr; }
  uint8_t getAddress() { return _a; }
  bool init(bool io_2v8 = true) { _w->beginTransmission(_a); _w->write(0xC0); if (_w->endTransmission() != 0) return false; delay(40); return true; }
  bool setSignalRateLimit(float limit_Mcps) { return true; }
  float getSignalRateLimit() { return 0.25; }
  bool setMeasurementTimingBudget(uint32_t budget_us) { if (budget_us < 20000) return false; _each = budget_us; return true; }
  uint32_t getMeasurementTimingBudget() { return _each; }
  bool setVcselPulsePeriod(vcselPeriodType type, uint8_t period_pclks) { return true; }
  void startContinuous(uint32_t period_ms = 0) { if (period_ms * 1000 > _each) _each = period_ms * 1000; }
  void stopContinuous() {}
  uint16_t readRangeContinuousMillimeters() { __usleep(_each); int d = __tof(_w, _a); if (d < 0) { _late = true; if (_limit) delay(_limit); return 65535; } return d; }
  uint16_t readRangeSingleMillimeters() { return readRangeContinuousMillimeters(); }
  void setTimeout(uint16_t timeout) { _limit = timeout; }
  uint16_t getTimeout() { return _limit; }
  bool timeoutOccurred() { bool late = _late; _late = false; return late; }
};
`;
const ADA_TOF = `
#include <Wire.h>
#include <VL53L0X.h>
#define VL53L0X_I2C_ADDR 0x29
typedef struct { uint32_t TimeStamp; uint16_t RangeMilliMeter; uint16_t RangeDMaxMilliMeter; uint8_t RangeStatus; } VL53L0X_RangingMeasurementData_t;
class Adafruit_VL53L0X {
  VL53L0X _s; uint8_t _state = 0; unsigned long _next = 0;
public:
  typedef enum { VL53L0X_SENSE_DEFAULT = 0, VL53L0X_SENSE_LONG_RANGE, VL53L0X_SENSE_HIGH_SPEED, VL53L0X_SENSE_HIGH_ACCURACY } VL53L0X_Sense_config_t;
  bool begin(uint8_t i2c_addr = 0x29, bool debug = false, TwoWire *i2c = &Wire, VL53L0X_Sense_config_t config = VL53L0X_SENSE_DEFAULT) { _s.setBus(i2c); if (!__i2c(i2c, 0x29)) return false; if (i2c_addr != 0x29) _s.setAddress(i2c_addr); return _s.init(); }
  bool setAddress(uint8_t newAddr) { _s.setAddress(newAddr); return true; }
  void rangingTest(VL53L0X_RangingMeasurementData_t *data, bool debug = false) { uint16_t d = _s.readRangeSingleMillimeters(); data->RangeStatus = _state = d >= 8190 ? 4 : 0; data->RangeMilliMeter = d; data->TimeStamp = millis(); }
  void getSingleRangingMeasurement(VL53L0X_RangingMeasurementData_t *data, bool debug = false) { rangingTest(data, debug); }
  uint16_t readRange() { uint16_t d = _s.readRangeSingleMillimeters(); _state = d >= 8190 ? 4 : 0; return d; }
  uint8_t readRangeStatus() { return _state; }
  bool startRangeContinuous(uint16_t period_ms = 50) { _s.startContinuous(period_ms); return true; }
  void stopRangeContinuous() {}
  bool isRangeComplete() { if (millis() < _next) return false; _next = millis() + 50; return true; }
  bool waitRangeComplete() { return true; }
  uint16_t readRangeResult() { return readRange(); }
  bool timeoutOccurred() { return _s.timeoutOccurred(); }
};
`;
const NEWPING = `
#define US_ROUNDTRIP_CM 57
#define US_ROUNDTRIP_IN 146
#define MAX_SENSOR_DISTANCE 500
#define NO_ECHO 0
class NewPing {
  uint8_t _t, _e; unsigned int _max;
public:
  NewPing(uint8_t trigger_pin, uint8_t echo_pin, unsigned int max_cm_distance = 500) { _t = trigger_pin; _e = echo_pin; _max = min(max_cm_distance + 1, 501U) * US_ROUNDTRIP_CM; pinMode(_e, INPUT); pinMode(_t, OUTPUT); }
  unsigned int ping(unsigned int max_cm_distance = 0) {
    unsigned int lim = max_cm_distance ? min(max_cm_distance + 1, 501U) * US_ROUNDTRIP_CM : _max;
    digitalWrite(_t, LOW); delayMicroseconds(4); digitalWrite(_t, HIGH); delayMicroseconds(10); digitalWrite(_t, LOW);
    unsigned long us = pulseIn(_e, HIGH, lim);
    return us >= lim ? NO_ECHO : us;
  }
  unsigned long ping_cm(unsigned int max_cm_distance = 0) { return convert_cm(ping(max_cm_distance)); }
  unsigned long ping_in(unsigned int max_cm_distance = 0) { return convert_in(ping(max_cm_distance)); }
  unsigned long ping_median(uint8_t it = 5, unsigned int max_cm_distance = 0) { unsigned int last = 0; for (uint8_t i = 0; i < it; i++) { unsigned int d = ping(max_cm_distance); if (d) last = d; delay(29); } return last; }
  static unsigned int convert_cm(unsigned int echoTime) { unsigned int d = (echoTime + US_ROUNDTRIP_CM / 2) / US_ROUNDTRIP_CM; return d ? d : (echoTime ? 1 : 0); }
  static unsigned int convert_in(unsigned int echoTime) { unsigned int d = (echoTime + US_ROUNDTRIP_IN / 2) / US_ROUNDTRIP_IN; return d ? d : (echoTime ? 1 : 0); }
};
`;
const ULTRA = `
#define CM 28
#define INC 71
class Ultrasonic {
  uint8_t _t, _e; unsigned long _lim;
public:
  Ultrasonic(uint8_t sigPin) { _t = _e = sigPin; _lim = 20000; pinMode(_t, OUTPUT); }
  Ultrasonic(uint8_t trigPin, uint8_t echoPin, unsigned long timeOut = 20000UL) { _t = trigPin; _e = echoPin; _lim = timeOut; pinMode(_t, OUTPUT); pinMode(_e, INPUT); }
  unsigned int timing() { digitalWrite(_t, LOW); delayMicroseconds(2); digitalWrite(_t, HIGH); delayMicroseconds(10); digitalWrite(_t, LOW); return pulseIn(_e, HIGH, _lim); }
  unsigned int read(uint8_t und = CM) { return timing() / und / 2; }
  unsigned int distanceRead(uint8_t und = CM) { return read(und); }
  void setTimeout(unsigned long timeOut) { _lim = timeOut; }
  void setMaxDistance(unsigned long dist) { _lim = dist * CM * 2; }
};
`;
const HCSR = `
class UltraSonicDistanceSensor {
  int _t, _e; unsigned int _max; unsigned long _lim;
public:
  UltraSonicDistanceSensor(uint8_t triggerPin, uint8_t echoPin, unsigned short maxDistanceCm = 400, unsigned long maxTimeoutMicroSec = 0) { _t = triggerPin; _e = echoPin; _max = maxDistanceCm; _lim = maxTimeoutMicroSec; pinMode(_t, OUTPUT); pinMode(_e, INPUT); }
  float measureDistanceCm() { return measureDistanceCm(19.307); }
  float measureDistanceCm(float temperature) {
    digitalWrite(_t, LOW); delayMicroseconds(2); digitalWrite(_t, HIGH); delayMicroseconds(10); digitalWrite(_t, LOW);
    float speed = 0.03313 + 0.0000606 * temperature, us = pulseIn(_e, HIGH, _lim ? _lim : (unsigned long)(2.5 * _max / speed)), d = us / 2.0 * speed;
    return d == 0 || d > _max ? -1.0 : d;
  }
};
`;

/* ── Pesage, thermocouple ── */
const HX = `
bool __hxReady(int dout, int sck); long __hx(int dout, int sck);
class HX711 {
  uint8_t _d = 0, _s = 0; long _off = 0; float _k = 1; unsigned long _next = 0; bool _down = false;
public:
  HX711() {}
  void begin(byte dout, byte pd_sck, byte gain = 128) { _d = dout; _s = pd_sck; pinMode(_s, OUTPUT); pinMode(_d, INPUT); }
  void set_gain(byte gain = 128) {}
  bool is_ready() { return !_down && (long)(millis() - _next) >= 0 && __hxReady(_d, _s); }
  void wait_ready(unsigned long delay_ms = 0) { while (!is_ready()) delay(delay_ms ? delay_ms : 1); }
  bool wait_ready_retry(int retries = 3, unsigned long delay_ms = 0) { for (int i = 0; i < retries; i++) { if (is_ready()) return true; delay(delay_ms); } return false; }
  bool wait_ready_timeout(unsigned long timeout = 1000, unsigned long delay_ms = 0) { unsigned long t = millis(); while (millis() - t < timeout) { if (is_ready()) return true; delay(delay_ms ? delay_ms : 1); } return false; }
  long read() { wait_ready(); long v = __hx(_d, _s); _next = millis() + 100; return v; }
  long read_average(byte times = 10) { long sum = 0; for (byte i = 0; i < times; i++) sum += read(); return sum / times; }
  double get_value(byte times = 1) { return read_average(times) - _off; }
  float get_units(byte times = 1) { return get_value(times) / _k; }
  void tare(byte times = 10) { set_offset(read_average(times)); }
  void set_scale(float scale = 1.f) { _k = scale; }
  float get_scale() { return _k; }
  void set_offset(long offset = 0) { _off = offset; }
  long get_offset() { return _off; }
  void power_down() { _down = true; }
  void power_up() { _down = false; _next = millis() + 400; }
};
`;
const K6675 = `
float __thermo(int sck, int cs, int so);
class MAX6675 {
  int8_t _s, _c, _m; float _v = NAN; unsigned long _next = 0;
public:
  MAX6675(int8_t SCLK, int8_t CS, int8_t MISO) { _s = SCLK; _c = CS; _m = MISO; pinMode(_c, OUTPUT); pinMode(_s, OUTPUT); pinMode(_m, INPUT); digitalWrite(_c, HIGH); }
  float readCelsius() { if ((long)(millis() - _next) >= 0) { _v = __thermo(_s, _c, _m); _next = millis() + 170; } delayMicroseconds(700); return _v; }
  float readFahrenheit() { return readCelsius() * 9.0 / 5.0 + 32; }
};
`;

/* ── Horloges ── */
const RTC = `
#include <Wire.h>
#define SECONDS_PER_DAY 86400L
#define SECONDS_FROM_1970_TO_2000 946684800
class TimeSpan {
protected:
  int32_t _s;
public:
  TimeSpan(int32_t seconds = 0) { _s = seconds; }
  TimeSpan(int16_t days, int8_t hours, int8_t minutes, int8_t seconds) { _s = (int32_t)days * 86400L + (int32_t)hours * 3600 + (int32_t)minutes * 60 + seconds; }
  int16_t days() const { return _s / 86400L; }
  int8_t hours() const { return _s / 3600 % 24; }
  int8_t minutes() const { return _s / 60 % 60; }
  int8_t seconds() const { return _s % 60; }
  int32_t totalseconds() const { return _s; }
  TimeSpan operator+(const TimeSpan &right) const { return TimeSpan(_s + right._s); }
  TimeSpan operator-(const TimeSpan &right) const { return TimeSpan(_s - right._s); }
};
class DateTime {
protected:
  uint8_t _y, _m, _d, _hh, _mm, _ss;
  static uint8_t __len(uint8_t y, uint8_t m) { return m == 2 ? (y % 4 ? 28 : 29) : m == 4 || m == 6 || m == 9 || m == 11 ? 30 : 31; }
  static uint8_t __two(const char *p) { return (p[0] >= '0' && p[0] <= '9' ? (p[0] - '0') * 10 : 0) + p[1] - '0'; }
  uint16_t __days() const { uint16_t n = _d; for (uint8_t i = 1; i < _m; i++) n += __len(_y, i); return n + 365 * (uint16_t)_y + (_y + 3) / 4 - 1; }
  void __date(const char *date, const char *time) {
    static const char names[] = "JanFebMarAprMayJunJulAugSepOctNovDec";
    _y = __two(date + 9); _d = __two(date + 4); _m = 1;
    for (uint8_t i = 0; i < 12; i++) if (strncmp(names + 3 * i, date, 3) == 0) _m = i + 1;
    _hh = __two(time); _mm = __two(time + 3); _ss = __two(time + 6);
  }
public:
  enum timestampOpt { TIMESTAMP_FULL, TIMESTAMP_TIME, TIMESTAMP_DATE };
  DateTime(uint32_t t = 946684800) {
    t -= 946684800;
    _ss = t % 60; t /= 60; _mm = t % 60; t /= 60; _hh = t % 24;
    uint16_t days = t / 24;
    for (_y = 0;; _y++) { uint16_t n = _y % 4 ? 365 : 366; if (days < n) break; days -= n; }
    for (_m = 1; _m < 12; _m++) { uint8_t n = __len(_y, _m); if (days < n) break; days -= n; }
    _d = days + 1;
  }
  DateTime(uint16_t year, uint8_t month, uint8_t day, uint8_t hour = 0, uint8_t min = 0, uint8_t sec = 0) { _y = year >= 2000 ? year - 2000 : year; _m = month; _d = day; _hh = hour; _mm = min; _ss = sec; }
  DateTime(const char *date, const char *time) { __date(date, time); }
  DateTime(const __FlashStringHelper *date, const __FlashStringHelper *time) { __date((const char *)date, (const char *)time); }
  DateTime(const char *iso) { _y = __two(iso + 2); _m = __two(iso + 5); _d = __two(iso + 8); _hh = __two(iso + 11); _mm = __two(iso + 14); _ss = __two(iso + 17); }
  bool isValid() const { return _y < 100 && _m >= 1 && _m <= 12 && _d >= 1 && _d <= __len(_y, _m) && _hh < 24 && _mm < 60 && _ss < 60; }
  uint16_t year() const { return 2000U + _y; }
  uint8_t month() const { return _m; }
  uint8_t day() const { return _d; }
  uint8_t hour() const { return _hh; }
  uint8_t twelveHour() const { return _hh == 0 || _hh == 12 ? 12 : _hh % 12; }
  uint8_t isPM() const { return _hh >= 12; }
  uint8_t minute() const { return _mm; }
  uint8_t second() const { return _ss; }
  uint8_t dayOfTheWeek() const { return (__days() + 6) % 7; }
  uint32_t secondstime() const { return ((__days() * 24UL + _hh) * 60 + _mm) * 60 + _ss; }
  uint32_t unixtime() const { return secondstime() + 946684800; }
  char *toString(char *buffer) const {
    static const char months[] = "JanFebMarAprMayJunJulAugSepOctNovDec", days[] = "SunMonTueWedThuFriSat";
    bool pm = strstr(buffer, "ap") || strstr(buffer, "AP");
    for (int i = 0; buffer[i]; i++) {
      char *p = buffer + i;
      if (!strncmp(p, "hh", 2)) { int h = pm ? twelveHour() : _hh; p[0] = '0' + h / 10; p[1] = '0' + h % 10; }
      if (!strncmp(p, "mm", 2)) { p[0] = '0' + _mm / 10; p[1] = '0' + _mm % 10; }
      if (!strncmp(p, "ss", 2)) { p[0] = '0' + _ss / 10; p[1] = '0' + _ss % 10; }
      if (!strncmp(p, "DDD", 3)) memcpy(p, days + 3 * dayOfTheWeek(), 3);
      else if (!strncmp(p, "DD", 2)) { p[0] = '0' + _d / 10; p[1] = '0' + _d % 10; }
      if (!strncmp(p, "MMM", 3)) memcpy(p, months + 3 * (_m - 1), 3);
      else if (!strncmp(p, "MM", 2)) { p[0] = '0' + _m / 10; p[1] = '0' + _m % 10; }
      if (!strncmp(p, "YYYY", 4)) { p[0] = '2'; p[1] = '0'; p[2] = '0' + _y / 10 % 10; p[3] = '0' + _y % 10; }
      else if (!strncmp(p, "YY", 2)) { p[0] = '0' + _y / 10 % 10; p[1] = '0' + _y % 10; }
      if (!strncmp(p, "AP", 2)) { p[0] = _hh >= 12 ? 'P' : 'A'; p[1] = 'M'; }
      else if (!strncmp(p, "ap", 2)) { p[0] = _hh >= 12 ? 'p' : 'a'; p[1] = 'm'; }
    }
    return buffer;
  }
  String timestamp(timestampOpt opt = TIMESTAMP_FULL) const {
    char b[25];
    if (opt == TIMESTAMP_TIME) sprintf(b, "%02d:%02d:%02d", _hh, _mm, _ss);
    else if (opt == TIMESTAMP_DATE) sprintf(b, "%u-%02d-%02d", 2000U + _y, _m, _d);
    else sprintf(b, "%u-%02d-%02dT%02d:%02d:%02d", 2000U + _y, _m, _d, _hh, _mm, _ss);
    return String(b);
  }
  DateTime operator+(const TimeSpan &span) const { return DateTime(unixtime() + span.totalseconds()); }
  DateTime operator-(const TimeSpan &span) const { return DateTime(unixtime() - span.totalseconds()); }
  TimeSpan operator-(const DateTime &right) const { return TimeSpan(unixtime() - right.unixtime()); }
  bool operator<(const DateTime &right) const { return unixtime() < right.unixtime(); }
  bool operator>(const DateTime &right) const { return right < *this; }
  bool operator<=(const DateTime &right) const { return !(*this > right); }
  bool operator>=(const DateTime &right) const { return !(*this < right); }
  bool operator==(const DateTime &right) const { return unixtime() == right.unixtime(); }
  bool operator!=(const DateTime &right) const { return !(*this == right); }
};
enum Ds1307SqwPinMode { DS1307_OFF = 0x00, DS1307_ON = 0x80, DS1307_SquareWave1HZ = 0x10, DS1307_SquareWave4kHz = 0x11, DS1307_SquareWave8kHz = 0x12, DS1307_SquareWave32kHz = 0x13 };
enum Ds3231SqwPinMode { DS3231_OFF = 0x1C, DS3231_SquareWave1Hz = 0x00, DS3231_SquareWave1kHz = 0x08, DS3231_SquareWave4kHz = 0x10, DS3231_SquareWave8kHz = 0x18 };
enum Ds3231Alarm1Mode { DS3231_A1_PerSecond = 0x0F, DS3231_A1_Second = 0x0E, DS3231_A1_Minute = 0x0C, DS3231_A1_Hour = 0x08, DS3231_A1_Date = 0x00, DS3231_A1_Day = 0x10 };
enum Ds3231Alarm2Mode { DS3231_A2_PerMinute = 0x7, DS3231_A2_Minute = 0x6, DS3231_A2_Hour = 0x4, DS3231_A2_Date = 0x0, DS3231_A2_Day = 0x8 };
class RTC_I2C {
protected:
  TwoWire *_w = &Wire;
  static uint8_t __in(uint8_t v) { return v - 6 * (v >> 4); }
  static uint8_t __bcd(uint8_t v) { return v + 6 * (v / 10); }
  uint8_t __get(uint8_t reg) { _w->beginTransmission(0x68); _w->write(reg); _w->endTransmission(); _w->requestFrom(0x68, 1); return _w->read(); }
  void __set(uint8_t reg, uint8_t v) { _w->beginTransmission(0x68); _w->write(reg); _w->write(v); _w->endTransmission(); }
public:
  bool begin(TwoWire *wire = &Wire) { _w = wire; return __i2c(_w, 0x68); }
  void adjust(const DateTime &dt) {
    _w->beginTransmission(0x68); _w->write(0);
    _w->write(__bcd(dt.second())); _w->write(__bcd(dt.minute())); _w->write(__bcd(dt.hour())); _w->write(dt.dayOfTheWeek() ? dt.dayOfTheWeek() : 7);
    _w->write(__bcd(dt.day())); _w->write(__bcd(dt.month())); _w->write(__bcd(dt.year() - 2000)); _w->endTransmission();
  }
  DateTime now() {
    uint8_t b[7];
    _w->beginTransmission(0x68); _w->write(0); _w->endTransmission(); _w->requestFrom(0x68, 7);
    for (uint8_t i = 0; i < 7; i++) b[i] = _w->read();
    return DateTime((uint16_t)(__in(b[6]) + 2000U), __in(b[5] & 0x7F), __in(b[4]), __in(b[2]), __in(b[1]), __in(b[0] & 0x7F));
  }
};
class RTC_DS1307 : public RTC_I2C {
public:
  uint8_t isrunning() { return !(__get(0) >> 7); }
  Ds1307SqwPinMode readSqwPinMode() { return DS1307_OFF; }
  void writeSqwPinMode(Ds1307SqwPinMode mode) {}
  uint8_t readnvram(uint8_t address) { return __get(0x20 + address); }
  void writenvram(uint8_t address, uint8_t data) { __set(0x20 + address, data); }
};
class RTC_DS3231 : public RTC_I2C {
  uint8_t _al = 0; DateTime _a1, _a2; int _m1 = 0, _m2 = 0; uint32_t _seen = 0; uint8_t _on = 0;
  bool __at(const DateTime &t, const DateTime &a, int mode, bool first) {
    if (first && mode == DS3231_A1_PerSecond) return true;
    if (first ? t.second() != a.second() : t.second() != 0) return false;
    if (mode == (first ? DS3231_A1_Second : DS3231_A2_PerMinute)) return true;
    if (t.minute() != a.minute()) return false;
    if (mode == (first ? DS3231_A1_Minute : DS3231_A2_Minute)) return true;
    if (t.hour() != a.hour()) return false;
    if (mode == (first ? DS3231_A1_Hour : DS3231_A2_Hour)) return true;
    return mode == 0 ? t.day() == a.day() : t.dayOfTheWeek() == a.dayOfTheWeek();
  }
  void __scan() { uint32_t now_ = now().unixtime(); if (now_ - _seen > 60) _seen = now_ - 1; while (_seen < now_) { _seen++; DateTime t(_seen); if ((_on & 1) && __at(t, _a1, _m1, true)) _al |= 1; if ((_on & 2) && __at(t, _a2, _m2, false)) _al |= 2; } }
public:
  bool lostPower() { return __get(0x0F) >> 7; }
  float getTemperature() { return (int8_t)__get(0x11) + (__get(0x12) >> 6) * 0.25f; }
  Ds3231SqwPinMode readSqwPinMode() { return (Ds3231SqwPinMode)(__get(0x0E) & 0x1C); }
  void writeSqwPinMode(Ds3231SqwPinMode mode) { __set(0x0E, mode); }
  bool setAlarm1(const DateTime &dt, Ds3231Alarm1Mode mode) { _a1 = dt; _m1 = mode; _on |= 1; _seen = now().unixtime(); return true; }
  bool setAlarm2(const DateTime &dt, Ds3231Alarm2Mode mode) { _a2 = dt; _m2 = mode; _on |= 2; _seen = now().unixtime(); return true; }
  void disableAlarm(uint8_t n) { _on &= ~n; }
  void clearAlarm(uint8_t n) { _al &= ~n; }
  bool alarmFired(uint8_t n) { __scan(); return _al & n; }
  void enable32K() {}
  void disable32K() {}
};
class RTC_Millis {
  uint32_t _u, _t;
public:
  void begin(const DateTime &dt) { adjust(dt); }
  void adjust(const DateTime &dt) { _t = millis(); _u = dt.unixtime(); }
  DateTime now() { uint32_t n = (millis() - _t) / 1000; return DateTime(_u + n); }
};
class RTC_Micros {
  uint32_t _u, _t;
public:
  void begin(const DateTime &dt) { adjust(dt); }
  void adjust(const DateTime &dt) { _t = millis(); _u = dt.unixtime(); }
  DateTime now() { uint32_t n = (millis() - _t) / 1000; return DateTime(_u + n); }
};
`;

export const SENSE_LIBS: Record<string, string> = {
  'OneWire.h': ONEWIRE, 'DallasTemperature.h': DALLAS, 'Adafruit_Sensor.h': EVENT, 'DHT.h': DHT, 'DHT_U.h': DHT_U, 'DHTesp.h': DHTESP, 'Adafruit_BME280.h': BME, 'Adafruit_BMP280.h': '#include <Adafruit_BME280.h>', 'BH1750.h': LUX,
  '__Mpu.h': MPU, 'I2Cdev.h': '#include <Wire.h>', 'MPU6050.h': MPU6050, 'Adafruit_MPU6050.h': ADA_MPU, 'MPU6050_light.h': MPU_LIGHT, 'MPU6050_tockn.h': MPU_LIGHT.replace('byte begin(int gyro_config_num = 1, int acc_config_num = 0) { if (!__i2c(_w, _a)) return 2; __set(0x6B, 0); return 0; }', 'void begin() { __set(0x6B, 0); }').replace('void calcGyroOffsets()', 'void calcGyroOffsets(bool console = false, uint16_t delayBefore = 1000, uint16_t delayAfter = 3000)'),
  'Adafruit_ADS1X15.h': ADS, 'Adafruit_ADS1015.h': '#include <Adafruit_ADS1X15.h>', 'Adafruit_INA219.h': INA, 'Adafruit_TCS34725.h': TCS, 'VL53L0X.h': TOF, 'Adafruit_VL53L0X.h': ADA_TOF,
  'NewPing.h': NEWPING, 'Ultrasonic.h': ULTRA, 'HCSR04.h': HCSR, 'HX711.h': HX, 'max6675.h': K6675, 'RTClib.h': RTC,
};

/** Amplificateur HX711 raccordé à ces deux broches. */
function scale(m: M, dt: number, sck: number): Part | undefined {
  const p = onPin(m, dt, 'sn-hx', 'DT', 'Aucun amplificateur HX711'), q = p && m.host.near(sck, 'sn-hx');
  if (p && (q?.id !== p.id || q.n !== 'SCK')) { m.hint(`SCK de ${p.tag} doit aller sur la broche ${m.host.label(sck)}`); return undefined; }
  return p;
}
export const SENSE_NATIVES: Record<string, Fn> = {
  'OneWire.__reset': (m, s, i) => {
    const pin = s[i + 1], w = line(m, pin), all = m.host.wires.parts(pin).filter((p) => p.kind === 'sn-ds18'), l = m.host.label(pin);
    m.sleep(960);
    w.stage = 'rom'; w.sel = []; w.out = [];
    if (!all.length) m.hint(`Aucune sonde DS18B20 n’est raccordée à la broche ${l}`);
    else if (all.every((p) => p.n !== 'DQ')) m.hint(`La broche ${l} est raccordée à ${all[0].n} de ${all[0].tag} : la mesure sort par DQ`);
    else if (!s[i + 2]) m.hint(`Il manque la résistance de 4,7 kΩ entre DQ et le + : sans elle, ${all.map((p) => p.tag).join(' et ')} ne répond pas`);
    else { const off = all.find((p) => !p.on); if (off) m.hint(`${off.tag} n’est pas alimenté`); return probes(m, pin).length ? 1 : 0; }
    return 0;
  },
  'OneWire.__write': (m, s, i) => { m.sleep(520); tell(m, s[i + 1], s[i + 2]); },
  'OneWire.__read': (m, s, i) => { m.sleep(520); return line(m, s[i + 1]).out.shift() ?? 255; },
  'OneWire.__bit': (m, s, i) => { m.sleep(65); const w = line(m, s[i + 1]); probes(m, s[i + 1]); return w.sel.some((q) => q.at >= 0) ? 0 : 1; },
  'OneWire.__rewind': (m, s, i) => { line(m, s[i + 1]).idx = 0; },
  'OneWire.__search': (m, s, i) => { const w = line(m, s[i + 1]), l = probes(m, s[i + 1]), q = l[w.idx]; m.sleep(13000); if (!q) { w.idx = 0; return 0; } w.idx++; m.check(s[i + 2], 8); q.rom.forEach((b, k) => { m.mem[s[i + 2] + k] = b; }); return 1; },
  __dht: (m, s, i) => { const p = onPin(m, s[i], 'sn-dht', 'DATA', 'Aucun capteur DHT'), v = p ? of(p)[s[i + 2]] ?? NaN : NaN; return s[i + 1] === 11 ? Math.round(v) : v; },
  __onBus: (m, s, i) => {
    const bus = busOf(m, s[i]), p = answer(m, bus, s[i + 1], true);
    m.sleep(900);
    if (p?.kind !== m.cstr(s[i + 2])) { silent(m, bus, s[i + 1]); return NaN; }
    return of(p)[s[i + 3]] ?? NaN;
  },
  __tof: (m, s, i) => { const bus = busOf(m, s[i]), p = answer(m, bus, s[i + 1], true); if (p?.kind !== 'sn-tof') { silent(m, bus, s[i + 1]); return -1; } return Math.min(8190, of(p)[0] ?? 8190); },
  __move: (m, s, i) => { const p = answer(m, busOf(m, s[i]), s[i + 1], true); if (p) readdress(m, p, s[i + 2] & 127); },
  __hxReady: (m, s, i) => (scale(m, s[i], s[i + 1]) ? 1 : 0),
  /** Une cellule de 5 kg donne environ 420 points par gramme. */
  __hx: (m, s, i) => {
    const p = scale(m, s[i], s[i + 1]);
    m.sleep(60);
    const c = p?.next('A+').find((x) => x.kind === 'sn-load' && /^A/.test(x.n)), d = p?.next('A−').find((x) => x.kind === 'sn-load' && /^A/.test(x.n));
    if (!p || !c || c.id !== d?.id) { if (p) m.hint(`Aucune cellule de charge n’est raccordée à A+ et A− de ${p.tag}`); return 0; }
    if (p.volts('VCC') > 2 && c.volts('E+') - c.volts('E−') < 2) m.hint(`La cellule ${c.tag} n’est pas alimentée : reliez-la à E+ et E− de ${p.tag}`);
    return Math.round((c.n === 'A+' ? 1 : -1) * (numbers(c.says)[0] ?? 0) * 420) + 84200;
  },
  __thermo: (m, s, i) => {
    const p = onPin(m, s[i + 2], 'sn-tc', 'SO', 'Aucun module MAX6675'), at = (k: number, n: string) => m.host.near(s[i + k], 'sn-tc')?.n === n;
    if (!p) return NaN;
    if (!at(0, 'SCK') || !at(1, 'CS')) { m.hint(`${p.tag} : SCK va sur la broche ${m.host.label(s[i])}, et CS sur la broche ${m.host.label(s[i + 1])}`); return NaN; }
    return Math.floor((of(p)[0] ?? NaN) * 4) / 4;
  },
};
