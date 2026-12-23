import type { Part } from './board';
import type { Fn, M } from './i2c';
import type { Val } from './ops';

/* Bibliothèques du clavier, de la télécommande, des badges, des mémoires, des minuteries et des liaisons série. */

/* ── Mémoires gardées sans courant ── */
const EEPROM = `
uint8_t __eeRead(int i); void __eeWrite(int i, uint8_t v); void __eeText();
#ifndef ESP32
#define E2END 0x3FF
struct EERef {
  int index;
  EERef(const int i) { index = i; }
  uint8_t operator*() const { return __eeRead(index); }
  operator uint8_t() const { return __eeRead(index); }
  EERef &operator=(const EERef &ref) { __eeWrite(index, __eeRead(ref.index)); return *this; }
  EERef &operator=(uint8_t in) { __eeWrite(index, in); return *this; }
${['+', '-', '*', '/', '%', '&', '|', '^', '<<', '>>'].map((o) => `  EERef &operator${o}=(uint8_t in) { __eeWrite(index, __eeRead(index) ${o} in); return *this; }`).join('\n')}
  EERef &update(uint8_t in) { if (__eeRead(index) != in) __eeWrite(index, in); return *this; }
  EERef &operator++() { return *this += 1; }
  EERef &operator--() { return *this -= 1; }
  uint8_t operator++(int) { uint8_t v = __eeRead(index); __eeWrite(index, v + 1); return v; }
  uint8_t operator--(int) { uint8_t v = __eeRead(index); __eeWrite(index, v - 1); return v; }
};
struct EEPtr {
  int index;
  EEPtr(const int i) { index = i; }
  operator int() const { return index; }
  EEPtr &operator=(int in) { index = in; return *this; }
  bool operator!=(const EEPtr &ptr) { return index != ptr.index; }
  EERef operator*() { return EERef(index); }
  EEPtr &operator++() { ++index; return *this; }
  EEPtr &operator--() { --index; return *this; }
  EEPtr operator++(int) { return index++; }
  EEPtr operator--(int) { return index--; }
};
#else
bool __eeOpen(size_t size); bool __eeSave(); size_t __eeSize();
#endif
class EEPROMClass {
public:
  uint8_t read(int idx) { return __eeRead(idx); }
  void write(int idx, uint8_t val) { __eeWrite(idx, val); }
#ifndef ESP32
  EERef operator[](const int idx) { return EERef(idx); }
  void update(int idx, uint8_t val) { if (__eeRead(idx) != val) __eeWrite(idx, val); }
  uint16_t length() { return 1024; }
  EEPtr begin() { return EEPtr(0); }
  EEPtr end() { return EEPtr(1024); }
#else
  bool begin(size_t size) { return __eeOpen(size); }
  bool commit() { return __eeSave(); }
  void end() { __eeSave(); }
  uint16_t length() { return __eeSize(); }
${[['Byte', 'uint8_t'], ['Char', 'int8_t'], ['UChar', 'uint8_t'], ['Short', 'int16_t'], ['UShort', 'uint16_t'], ['Int', 'int32_t'], ['UInt', 'uint32_t'], ['Long', 'int32_t'], ['ULong', 'uint32_t'], ['Float', 'float'], ['Double', 'double'], ['Bool', 'bool']].map(([n, t]) => `  ${t} read${n}(int a) { ${t} v = 0; get(a, v); return v; }\n  size_t write${n}(int a, ${t} v) { put(a, v); return sizeof(${t}); }`).join('\n')}
  String readString(int a) { String s; for (char c; (c = __eeRead(a)) && a < length(); a++) s += c; return s; }
  size_t writeString(int a, const char *v) { size_t n = strlen(v); for (size_t i = 0; i <= n; i++) __eeWrite(a + i, v[i]); return n; }
  size_t writeString(int a, const String &v) { return writeString(a, v.c_str()); }
#endif
  template <typename T> T &get(int idx, T &t) { uint8_t *p = (uint8_t *)&t; for (int i = 0; i < (int)sizeof(T); i++) p[i] = __eeRead(idx + i); return t; }
  template <typename T> const T &put(int idx, const T &t) { const uint8_t *p = (const uint8_t *)&t; for (int i = 0; i < (int)sizeof(T); i++) if (__eeRead(idx + i) != p[i]) __eeWrite(idx + i, p[i]); return t; }
  void put(int idx, const String &t) { __eeText(); }
  void get(int idx, String &t) { __eeText(); }
};
EEPROMClass EEPROM;
`;
const INTS = [['Char', 'int8_t'], ['UChar', 'uint8_t'], ['Short', 'int16_t'], ['UShort', 'uint16_t'], ['Int', 'int32_t'], ['UInt', 'uint32_t'], ['Long', 'int32_t'], ['ULong', 'uint32_t'], ['Long64', 'int64_t'], ['ULong64', 'uint64_t'], ['Bool', 'bool']];
const PREFS = `
#ifndef ESP32
#error "Preferences.h n’existe que sur les cartes ESP32 : ici, utilisez EEPROM.h"
#endif
class Preferences {
  bool __open(const char *name, bool ro); void __close(); bool __wipe(const char *key); bool __has(const char *key);
  size_t __puti(const char *k, long long v, int n); size_t __putf(const char *k, double v, int n); size_t __puts(const char *k, const char *v);
  long long __geti(const char *k, long long d); double __getf(const char *k, double d); bool __gets(const char *k, String &out);
public:
  bool begin(const char *name, bool readOnly = false, const char *partition_label = NULL) { return __open(name, readOnly); }
  void end() { __close(); }
  bool clear() { return __wipe(NULL); }
  bool remove(const char *key) { return __wipe(key); }
  bool isKey(const char *key) { return __has(key); }
${INTS.map(([n, t]) => `  size_t put${n}(const char *key, ${t} v) { return __puti(key, v, sizeof(${t})); }\n  ${t} get${n}(const char *key, ${t} d = 0) { return __geti(key, d); }`).join('\n')}
${[['Float', 'float'], ['Double', 'double']].map(([n, t]) => `  size_t put${n}(const char *key, ${t} v) { return __putf(key, v, sizeof(${t})); }\n  ${t} get${n}(const char *key, ${t} d = NAN) { return __getf(key, d); }`).join('\n')}
  size_t putString(const char *key, const char *v) { return __puts(key, v); }
  size_t putString(const char *key, const String &v) { return __puts(key, v.c_str()); }
  String getString(const char *key, const String &d = String()) { String s; return __gets(key, s) ? s : d; }
  size_t getStringLength(const char *key) { String s; __gets(key, s); return s.length(); }
  size_t freeEntries() { return 500; }
};
`;

/* ── Clavier matriciel ── */
const KEYPAD = `
#define OPEN LOW
#define CLOSED HIGH
#define LIST_MAX 10
#define MAPSIZE 10
#define makeKeymap(x) ((char*)x)
typedef char KeypadEvent;
typedef enum { IDLE, PRESSED, HOLD, RELEASED } KeyState;
const char NO_KEY = '\\0';
class Key {
public:
  char kchar = NO_KEY; int kcode = -1; KeyState kstate = IDLE; bool stateChanged = false;
  Key() {}
  Key(char c) { kchar = c; }
  void key_update(char c, KeyState s, bool changed) { kchar = c; kstate = s; stateChanged = changed; }
};
/** Rang de la touche enfoncée sur le clavier raccordé à ces broches, -1 si aucune ne l'est, -2 si les fils vont ailleurs : le croquis les lit alors un par un. */
int __pad(const byte *rows, byte nr, const byte *cols, byte nc);
class Keypad : public Key {
  char *_map; byte *_r, *_c; byte _nr, _nc; bool _set = false, _solo = false; unsigned int _deb = 10, _long = 500; unsigned long _last = 0;
  void (*_on)(char) = NULL;
  void __go(byte i, KeyState s) { key[i].kstate = s; key[i].stateChanged = true; if (_on && (!_solo || i == 0)) { kchar = key[i].kchar; _on(key[i].kchar); } }
  void __step(byte i, bool down) {
    KeyState s = key[i].kstate;
    key[i].stateChanged = false;
    if (s == IDLE) { if (down) { __go(i, PRESSED); holdTimer = millis(); } }
    else if (s == PRESSED && millis() - holdTimer > _long) __go(i, HOLD);
    else if (s == RELEASED) __go(i, IDLE);
    else if (!down) __go(i, RELEASED);
  }
  void __see(int code, bool down) {
    byte free_ = LIST_MAX;
    for (byte i = 0; i < LIST_MAX; i++) { if (key[i].kcode == code) { __step(i, down); return; } if (key[i].kchar == NO_KEY && free_ == LIST_MAX) free_ = i; }
    if (down && free_ < LIST_MAX) { key[free_].kchar = _map[code]; key[free_].kcode = code; key[free_].kstate = IDLE; __step(free_, true); }
  }
public:
  Key key[LIST_MAX]; unsigned long holdTimer = 0;
  Keypad(char *userKeymap, byte *row, byte *col, byte numRows, byte numCols) { _map = userKeymap; _r = row; _c = col; _nr = numRows; _nc = numCols; }
  void begin(char *userKeymap) { _map = userKeymap; }
  bool getKeys() {
    if (millis() - _last <= _deb) return false;
    if (!_set) { _set = true; for (byte r = 0; r < _nr; r++) pinMode(_r[r], INPUT_PULLUP); }
    for (byte i = 0; i < LIST_MAX; i++) if (key[i].kstate == IDLE) { key[i].kchar = NO_KEY; key[i].kcode = -1; key[i].stateChanged = false; }
    int hit = __pad(_r, _nr, _c, _nc);
    if (hit != -2) { for (byte i = 0; i < LIST_MAX; i++) if (key[i].kcode >= 0 && key[i].kcode != hit) __see(key[i].kcode, false); if (hit >= 0) __see(hit, true); }
    else for (byte c = 0; c < _nc; c++) {
      pinMode(_c[c], OUTPUT); digitalWrite(_c[c], LOW);
      for (byte r = 0; r < _nr; r++) __see(r * _nc + c, !digitalRead(_r[r]));
      digitalWrite(_c[c], HIGH); pinMode(_c[c], INPUT);
    }
    _last = millis();
    for (byte i = 0; i < LIST_MAX; i++) if (key[i].stateChanged) return true;
    return false;
  }
  char getKey() { _solo = true; if (getKeys() && key[0].stateChanged && key[0].kstate == PRESSED) return key[0].kchar; _solo = false; return NO_KEY; }
  KeyState getState() { return key[0].kstate; }
  char waitForKey() { char c; while ((c = getKey()) == NO_KEY) delay(1); return c; }
  bool isPressed(char c) { for (byte i = 0; i < LIST_MAX; i++) if (key[i].kchar == c && key[i].kstate == PRESSED && key[i].stateChanged) return true; return false; }
  bool keyStateChanged() { return key[0].stateChanged; }
  byte numKeys() { return LIST_MAX; }
  int findInList(char c) { for (byte i = 0; i < LIST_MAX; i++) if (key[i].kchar == c) return i; return -1; }
  int findInList(int code) { for (byte i = 0; i < LIST_MAX; i++) if (key[i].kcode == code) return i; return -1; }
  void setDebounceTime(unsigned int ms) { _deb = ms < 1 ? 1 : ms; }
  void setHoldTime(unsigned int ms) { _long = ms; }
  void addEventListener(void (*listener)(char)) { _on = listener; }
};
`;

/* ── Boutons ── */
const EZ = `
#define COUNT_FALLING 0
#define COUNT_RISING 1
#define COUNT_BOTH 2
#define INTERNAL_PULLUP INPUT_PULLUP
#ifdef INPUT_PULLDOWN
#define INTERNAL_PULLDOWN INPUT_PULLDOWN
#else
#define INTERNAL_PULLDOWN INPUT
#endif
#define EXTERNAL_PULLUP 0xFE
#define EXTERNAL_PULLDOWN 0xFF
class ezButton {
  int _pin; unsigned long _deb = 0, _t = 0, _n = 0; int _mode = COUNT_FALLING, _was, _now, _raw, _down = LOW;
  void __init(int pin, int mode) { _pin = pin; pinMode(pin, mode == EXTERNAL_PULLUP || mode == EXTERNAL_PULLDOWN ? INPUT : mode); _down = mode == INTERNAL_PULLDOWN || mode == EXTERNAL_PULLDOWN ? HIGH : LOW; _was = _now = _raw = digitalRead(pin); }
public:
  ezButton(int pin) { __init(pin, INPUT_PULLUP); }
  ezButton(int pin, int mode) { __init(pin, mode); }
  void setDebounceTime(unsigned long time) { _deb = time; }
  int getState() { return _now; }
  int getStateRaw() { return digitalRead(_pin); }
  bool isPressed() { return _was != _down && _now == _down; }
  bool isReleased() { return _was == _down && _now != _down; }
  void setCountMode(int mode) { _mode = mode; }
  unsigned long getCount() { return _n; }
  void resetCount() { _n = 0; }
  void loop() {
    int v = digitalRead(_pin); unsigned long t = millis();
    if (v != _raw) { _t = t; _raw = v; }
    if (t - _t >= _deb) { _was = _now; _now = v; }
    if (_was != _now && (_mode == COUNT_BOTH || (_mode == COUNT_FALLING) == (_now == LOW))) _n++;
  }
};
`;
const BOUNCE = `
class Debouncer {
protected:
  int _pin = 0; unsigned long _t = 0, _since = 0, _before = 0; uint16_t _ms = 10; bool _v = false, _raw = false, _new = false;
  void __start() { _new = false; _v = _raw = digitalRead(_pin); _t = millis(); }
public:
  void interval(uint16_t interval_millis) { _ms = interval_millis; }
  bool update() {
    bool v = digitalRead(_pin);
    _new = false;
    if (v != _raw) { _t = millis(); _raw = v; }
    else if (millis() - _t >= _ms && v != _v) { _t = millis(); _v = v; _new = true; _before = millis() - _since; _since = millis(); }
    return _new;
  }
  bool read() const { return _v; }
  bool fell() const { return !_v && _new; }
  bool rose() const { return _v && _new; }
  bool changed() const { return _new; }
  unsigned long currentDuration() const { return millis() - _since; }
  unsigned long previousDuration() const { return _before; }
  unsigned long duration() const { return currentDuration(); }
};
class Bounce : public Debouncer {
public:
  Bounce() {}
  Bounce(int pin, unsigned long interval_millis) { attach(pin); interval(interval_millis); }
  void attach(int pin) { _pin = pin; __start(); }
  void attach(int pin, int mode) { pinMode(pin, mode); attach(pin); }
  int getPin() const { return _pin; }
  bool risingEdge() const { return rose(); }
  bool fallingEdge() const { return fell(); }
};
class Bounce2 {
public:
  class Button : public Bounce {
    bool _on = true;
  public:
    Button() {}
    void setPressedState(bool state) { _on = state; }
    bool getPressedState() const { return _on; }
    bool isPressed() const { return read() == _on; }
    bool pressed() const { return changed() && isPressed(); }
    bool released() const { return changed() && !isPressed(); }
  };
};
`;
const ENCODER = `
class Encoder {
  int __id = 0; void __open(int a, int b); long __count(); void __store(long v);
public:
  Encoder() {}
  Encoder(uint8_t pin1, uint8_t pin2) { begin(pin1, pin2); }
  void begin(uint8_t pin1, uint8_t pin2) { pinMode(pin1, INPUT_PULLUP); pinMode(pin2, INPUT_PULLUP); __open(pin1, pin2); }
  int32_t read() { return __count(); }
  int32_t readAndReset() { int32_t v = __count(); __store(0); return v; }
  void write(int32_t p) { __store(p); }
};
`;

/* ── Télécommande infrarouge ── */
const IR = `
#define IR_REMOTE_VERSION "4.4"
typedef enum { UNKNOWN = 0, PULSE_WIDTH, PULSE_DISTANCE, APPLE, DENON, JVC, LG, NEC, NEC2, ONKYO, PANASONIC, KASEIKYO, KASEIKYO_DENON, KASEIKYO_SHARP, KASEIKYO_JVC, KASEIKYO_MITSUBISHI, RC5, RC6, RC6A, SAMSUNG, SAMSUNGLG, SAMSUNG48, SHARP, SONY, BANG_OLUFSEN, BOSEWAVE, LEGO_PF, MAGIQUEST, WHYNTER, MARANTZ, FAST, OPENLASIR, OTHER } decode_type_t;
#define ENABLE_LED_FEEDBACK true
#define DISABLE_LED_FEEDBACK false
#define USE_DEFAULT_FEEDBACK_LED_PIN 0
#define REPEAT 0xFFFFFFFF
#define IRDATA_FLAGS_EMPTY 0x00
#define IRDATA_FLAGS_IS_REPEAT 0x01
#define IRDATA_FLAGS_IS_AUTO_REPEAT 0x02
#define IRDATA_FLAGS_PARITY_FAILED 0x04
#define IRDATA_FLAGS_WAS_OVERFLOW 0x40
struct IRData { decode_type_t protocol; uint16_t address; uint16_t command; uint16_t extra; uint32_t decodedRawData; uint16_t numberOfBits; uint8_t flags; };
struct decode_results { decode_type_t decode_type; uint16_t address; uint32_t value; uint8_t bits; bool isRepeat; bool overflow; };
/** Trame reçue : numéro de commande, +256 si c'est une répétition, -1 si rien n'est arrivé. */
int __ir(int pin); void __irNext(int pin);
const char *getProtocolString(decode_type_t p) { return p == NEC ? "NEC" : "UNKNOWN"; }
class IRrecv {
  int _pin = -1; bool _on = false;
public:
  IRData decodedIRData;
  IRrecv() {}
  IRrecv(uint_fast8_t pin) { _pin = pin; }
  IRrecv(uint_fast8_t pin, uint_fast8_t led) { _pin = pin; }
  void setReceivePin(uint_fast8_t pin) { _pin = pin; }
  void begin(uint_fast8_t pin, bool led = false, uint_fast8_t ledPin = 0) { _pin = pin; start(); }
  void start() { pinMode(_pin, INPUT); _on = true; }
  void enableIRIn() { start(); }
  void disableIRIn() { _on = false; }
  void stop() { _on = false; }
  void end() { _on = false; }
  void blink13(bool on) {}
  bool isIdle() { return true; }
  bool decode() {
    if (!_on) return false;
    int c = __ir(_pin);
    if (c < 0) return false;
    uint32_t v = c & 255, n = ~c & 255;
    decodedIRData.protocol = NEC; decodedIRData.address = 0; decodedIRData.command = v; decodedIRData.extra = 0; decodedIRData.numberOfBits = c > 255 ? 0 : 32;
    decodedIRData.flags = c > 255 ? IRDATA_FLAGS_IS_REPEAT : IRDATA_FLAGS_EMPTY;
    decodedIRData.decodedRawData = c > 255 ? 0 : (n << 24) | (v << 16) | 0xFF00;
    return true;
  }
  bool decode(decode_results *r) {
    if (!decode()) return false;
    uint32_t v = decodedIRData.decodedRawData, m = 0;
    for (int i = 0; i < 32; i++) { m = (m << 1) | (v & 1); v >>= 1; }
    r->isRepeat = decodedIRData.flags; r->decode_type = NEC; r->address = 0; r->bits = decodedIRData.numberOfBits; r->overflow = false; r->value = r->isRepeat ? REPEAT : m;
    return true;
  }
  void resume() { __irNext(_pin); }
  bool available() { return decode(); }
  IRData *read() { return decode() ? &decodedIRData : NULL; }
  bool printIRResultShort(Print *out, bool gaps = true) {
    out->print(F("Protocol=NEC Address=0x0 Command=0x")); out->print(decodedIRData.command, HEX);
    if (decodedIRData.flags) out->println(F(" Repeat gap=40050us"));
    else { out->print(F(" Raw-Data=0x")); out->print(decodedIRData.decodedRawData, HEX); out->println(F(" 32 bits LSB first")); }
    return true;
  }
  void printIRSendUsage(Print *out) { out->print(F("Send with: IrSender.sendNEC(0x0, 0x")); out->print(decodedIRData.command, HEX); out->println(F(", <numberOfRepeats>);")); }
  void printIRResultMinimal(Print *out) { out->print(F("P=7 A=0x0 C=0x")); out->print(decodedIRData.command, HEX); }
  const char *getProtocolString() { return "NEC"; }
  static void printActiveIRProtocols(Print *out) { out->print(F("NEC/NEC2/Onkyo/Apple")); }
};
class IRsend {
  int _pin = 3;
public:
  IRsend() {}
  IRsend(uint_fast8_t pin) { _pin = pin; }
  void begin() { pinMode(_pin, OUTPUT); }
  void begin(uint_fast8_t pin) { _pin = pin; begin(); }
  void begin(uint_fast8_t pin, bool led, uint_fast8_t ledPin = 0) { begin(pin); }
  void sendNEC(uint16_t address, uint8_t command, int repeats) { begin(); tone(_pin, 38000, 68); delay(68 + 110 * repeats); }
  void sendNEC(uint32_t data, uint8_t bits) { sendNEC((uint16_t)0, (uint8_t)0, 0); }
};
void printActiveIRProtocols(Print *out) { IRrecv::printActiveIRProtocols(out); }
IRrecv IrReceiver;
IRsend IrSender;
`;
/** Commandes de la petite télécommande à 21 touches, dans l'ordre où elles sont dessinées. */
const REMOTE = [0x45, 0x46, 0x47, 0x44, 0x40, 0x43, 0x07, 0x15, 0x09, 0x16, 0x19, 0x0d, 0x0c, 0x18, 0x5e, 0x08, 0x1c, 0x5a, 0x42, 0x52, 0x4a];
/** Récepteur : une trame à l'appui, puis une répétition toutes les 110 ms tant que la touche reste enfoncée. */
class Ear { key = 0; t = 0; n = 0; free = 0; got = -1; reads = 0; last = 0 }
function ear(m: M, pin: number): Ear {
  const b = m.host, e = b.keep(`ir:${pin}`, () => new Ear());
  const look = (x: M) => {
    const p = x.host.near(pin, 'co-ir'), at = p?.on ? p.at : 0;
    if (at !== e.key) { if (at) { e.t = x.us; e.n = 0; e.last = at; } e.key = at; }
    for (;;) {
      const start = e.t + e.n * 110000, end = start + (e.n ? 12000 : 68000);
      if (!e.last || end > x.us || (e.n && !e.key)) break;
      if (e.got < 0 && start >= e.free) { e.got = REMOTE[e.last - 1] + (e.n ? 256 : 0); e.reads = 0; }
      e.n++;
    }
  };
  if (!b.ticks.has(`ir:${pin}`)) { b.ticks.set(`ir:${pin}`, look); e.free = m.us; }
  look(m);
  return e;
}

/* ── Lecteur de badges ── */
const RFID = `
#include <SPI.h>
void __rfidOpen(int ss, int rst, int sck, int mosi, int miso); bool __rfidOk(int ss); bool __rfidCall(int ss, bool wake); bool __rfidPick(int ss, uint8_t *uid); void __rfidHalt(int ss);
int __rfidAuth(int ss, int cmd, int block, const uint8_t *key); int __rfidRead(int ss, int block, uint8_t *to); int __rfidWrite(int ss, int block, const uint8_t *from); void __rfidStop(int ss);
class MFRC522 {
  int _ss = -1, _rst = -1;
public:
  enum PCD_Register { CommandReg = 0x02, ComIEnReg = 0x04, ComIrqReg = 0x08, DivIrqReg = 0x0A, ErrorReg = 0x0C, Status1Reg = 0x0E, Status2Reg = 0x10, FIFODataReg = 0x12, FIFOLevelReg = 0x14, ControlReg = 0x18, BitFramingReg = 0x1A, CollReg = 0x1C, ModeReg = 0x22, TxControlReg = 0x28, TxASKReg = 0x2A, RFCfgReg = 0x4C, TModeReg = 0x54, TPrescalerReg = 0x56, TReloadRegH = 0x58, TReloadRegL = 0x5A, VersionReg = 0x6E };
  enum PCD_Command { PCD_Idle = 0x00, PCD_Mem = 0x01, PCD_CalcCRC = 0x03, PCD_Transmit = 0x04, PCD_Receive = 0x08, PCD_Transceive = 0x0C, PCD_MFAuthent = 0x0E, PCD_SoftReset = 0x0F };
  enum PCD_RxGain { RxGain_18dB = 0x00, RxGain_23dB = 0x10, RxGain_33dB = 0x40, RxGain_38dB = 0x50, RxGain_43dB = 0x60, RxGain_48dB = 0x70, RxGain_min = 0x00, RxGain_avg = 0x40, RxGain_max = 0x70 };
  enum PICC_Command { PICC_CMD_REQA = 0x26, PICC_CMD_WUPA = 0x52, PICC_CMD_HLTA = 0x50, PICC_CMD_MF_AUTH_KEY_A = 0x60, PICC_CMD_MF_AUTH_KEY_B = 0x61, PICC_CMD_MF_READ = 0x30, PICC_CMD_MF_WRITE = 0xA0 };
  enum MIFARE_Misc { MF_ACK = 0xA, MF_KEY_SIZE = 6 };
  enum PICC_Type { PICC_TYPE_UNKNOWN, PICC_TYPE_ISO_14443_4, PICC_TYPE_ISO_18092, PICC_TYPE_MIFARE_MINI, PICC_TYPE_MIFARE_1K, PICC_TYPE_MIFARE_4K, PICC_TYPE_MIFARE_UL, PICC_TYPE_MIFARE_PLUS, PICC_TYPE_MIFARE_DESFIRE, PICC_TYPE_TNP3XXX, PICC_TYPE_NOT_COMPLETE = 0xff };
  enum StatusCode { STATUS_OK, STATUS_ERROR, STATUS_COLLISION, STATUS_TIMEOUT, STATUS_NO_ROOM, STATUS_INTERNAL_ERROR, STATUS_INVALID, STATUS_CRC_WRONG, STATUS_MIFARE_NACK = 0xff };
  typedef struct { byte size; byte uidByte[10]; byte sak; } Uid;
  typedef struct { byte keyByte[6]; } MIFARE_Key;
  Uid uid;
  MFRC522() {}
  MFRC522(byte resetPowerDownPin) { _ss = SS; _rst = resetPowerDownPin; }
  MFRC522(byte chipSelectPin, byte resetPowerDownPin) { _ss = chipSelectPin; _rst = resetPowerDownPin; }
  void PCD_Init() { pinMode(_ss, OUTPUT); digitalWrite(_ss, HIGH); if (_rst != 255) { pinMode(_rst, OUTPUT); digitalWrite(_rst, HIGH); } delay(50); __rfidOpen(_ss, _rst, SPI.__sck, SPI.__mosi, SPI.__miso); }
  void PCD_Init(byte resetPowerDownPin) { _rst = resetPowerDownPin; PCD_Init(); }
  void PCD_Init(byte chipSelectPin, byte resetPowerDownPin) { _ss = chipSelectPin; _rst = resetPowerDownPin; PCD_Init(); }
  void PCD_Reset() { delay(50); }
  void PCD_AntennaOn() {}
  void PCD_AntennaOff() {}
  byte PCD_GetAntennaGain() { return RxGain_33dB; }
  void PCD_SetAntennaGain(byte mask) {}
  bool PCD_PerformSelfTest() { return __rfidOk(_ss); }
  byte PCD_ReadRegister(PCD_Register reg) { return reg == VersionReg && __rfidOk(_ss) ? 0x92 : 0; }
  void PCD_WriteRegister(PCD_Register reg, byte value) {}
  bool PICC_IsNewCardPresent() { return __rfidCall(_ss, false); }
  StatusCode PICC_WakeupA(byte *bufferATQA, byte *bufferSize) { return __rfidCall(_ss, true) ? STATUS_OK : STATUS_TIMEOUT; }
  StatusCode PICC_RequestA(byte *bufferATQA, byte *bufferSize) { return __rfidCall(_ss, false) ? STATUS_OK : STATUS_TIMEOUT; }
  bool PICC_ReadCardSerial() { if (!__rfidPick(_ss, uid.uidByte)) return false; uid.size = 4; uid.sak = 0x08; return true; }
  StatusCode PICC_Select(Uid *u, byte validBits = 0) { if (!__rfidPick(_ss, u->uidByte)) return STATUS_TIMEOUT; u->size = 4; u->sak = 0x08; return STATUS_OK; }
  StatusCode PICC_HaltA() { __rfidHalt(_ss); return STATUS_OK; }
  StatusCode PCD_Authenticate(byte command, byte blockAddr, MIFARE_Key *key, Uid *u) { return (StatusCode)__rfidAuth(_ss, command, blockAddr, key->keyByte); }
  void PCD_StopCrypto1() { __rfidStop(_ss); }
  StatusCode MIFARE_Read(byte blockAddr, byte *buffer, byte *bufferSize) { if (buffer == nullptr || *bufferSize < 18) return STATUS_NO_ROOM; *bufferSize = 18; return (StatusCode)__rfidRead(_ss, blockAddr, buffer); }
  StatusCode MIFARE_Write(byte blockAddr, byte *buffer, byte bufferSize) { if (buffer == nullptr || bufferSize < 16) return STATUS_INVALID; return (StatusCode)__rfidWrite(_ss, blockAddr, buffer); }
  static PICC_Type PICC_GetType(byte sak) { switch (sak & 0x7F) { case 0x04: return PICC_TYPE_NOT_COMPLETE; case 0x09: return PICC_TYPE_MIFARE_MINI; case 0x08: return PICC_TYPE_MIFARE_1K; case 0x18: return PICC_TYPE_MIFARE_4K; case 0x00: return PICC_TYPE_MIFARE_UL; default: return PICC_TYPE_UNKNOWN; } }
  static const __FlashStringHelper *PICC_GetTypeName(PICC_Type type) { switch (type) { case PICC_TYPE_MIFARE_MINI: return F("MIFARE Mini, 320 bytes"); case PICC_TYPE_MIFARE_1K: return F("MIFARE 1KB"); case PICC_TYPE_MIFARE_4K: return F("MIFARE 4KB"); case PICC_TYPE_MIFARE_UL: return F("MIFARE Ultralight or Ultralight C"); default: return F("Unknown type"); } }
  static const __FlashStringHelper *GetStatusCodeName(StatusCode code) { switch (code) { case STATUS_OK: return F("Success."); case STATUS_ERROR: return F("Error in communication."); case STATUS_TIMEOUT: return F("Timeout in communication."); case STATUS_NO_ROOM: return F("A buffer is not big enough."); case STATUS_INVALID: return F("Invalid argument."); case STATUS_MIFARE_NACK: return F("A MIFARE PICC responded with NAK."); default: return F("Unknown error"); } }
  void PCD_DumpVersionToSerial() {
    byte v = PCD_ReadRegister(VersionReg);
    Serial.print(F("Firmware Version: 0x")); Serial.print(v, HEX);
    if (v == 0x92) Serial.println(F(" = v2.0")); else { Serial.println(F(" = (unknown)")); Serial.println(F("WARNING: Communication failure, is the MFRC522 properly connected?")); }
  }
  void PICC_DumpDetailsToSerial(Uid *u) {
    Serial.print(F("Card UID:"));
    for (byte i = 0; i < u->size; i++) { Serial.print(u->uidByte[i] < 0x10 ? F(" 0") : F(" ")); Serial.print(u->uidByte[i], HEX); }
    Serial.println();
    Serial.print(F("Card SAK: ")); if (u->sak < 0x10) Serial.print(F("0")); Serial.println(u->sak, HEX);
    Serial.print(F("PICC type: ")); Serial.println(PICC_GetTypeName(PICC_GetType(u->sak)));
  }
  void PICC_DumpToSerial(Uid *u) {
    MIFARE_Key key; for (byte i = 0; i < 6; i++) key.keyByte[i] = 0xFF;
    PICC_DumpDetailsToSerial(u);
    PICC_DumpMifareClassicToSerial(u, PICC_TYPE_MIFARE_1K, &key);
    Serial.println();
    PICC_HaltA();
  }
  void PICC_DumpMifareClassicToSerial(Uid *u, PICC_Type piccType, MIFARE_Key *key) {
    Serial.println(F("Sector Block   0  1  2  3   4  5  6  7   8  9 10 11  12 13 14 15  AccessBits"));
    for (int8_t i = 15; i >= 0; i--) PICC_DumpMifareClassicSectorToSerial(u, key, i);
    PICC_HaltA(); PCD_StopCrypto1();
  }
  void PICC_DumpMifareClassicSectorToSerial(Uid *u, MIFARE_Key *key, byte sector) {
    byte b[18];
    for (int8_t k = 3; k >= 0; k--) {
      byte at = sector * 4 + k, n = sizeof(b);
      if (k == 3) { Serial.print(sector < 10 ? F("   ") : F("  ")); Serial.print(sector); Serial.print(F("   ")); } else Serial.print(F("       "));
      Serial.print(at < 10 ? F("   ") : F("  ")); Serial.print(at); Serial.print(F("  "));
      if (k == 3) { StatusCode s = PCD_Authenticate(PICC_CMD_MF_AUTH_KEY_A, at, key, u); if (s != STATUS_OK) { Serial.print(F("PCD_Authenticate() failed: ")); Serial.println(GetStatusCodeName(s)); return; } }
      if (MIFARE_Read(at, b, &n) != STATUS_OK) { Serial.println(F("MIFARE_Read() failed")); continue; }
      for (byte i = 0; i < 16; i++) { Serial.print(b[i] < 0x10 ? F(" 0") : F(" ")); Serial.print(b[i], HEX); if (i % 4 == 3) Serial.print(F(" ")); }
      Serial.println(k == 3 ? F(" [ 0 0 1 ] ") : F(" [ 0 0 0 ] "));
    }
  }
};
`;
/** Badges de la simulation : leur numéro, et leur mémoire de 64 blocs. */
const TAGS = [[0xa3, 0x5f, 0x1c, 0x08], [0xc4, 0x21, 0x7b, 0x90], [0x04, 0x9e, 0x62, 0xb1]];
class Reader { id = ''; at = 0; state = 'idle'; open = -1 }
const reader = (m: M, ss: number) => m.host.keep(`rfid:${ss}`, () => new Reader());
/** Badge posé devant le lecteur : 0 s'il n'y en a pas, ou si le lecteur ne répond pas. */
function badge(m: M, ss: number): Reader | undefined {
  const r = reader(m, ss), p = m.host.near(ss, 'co-rfid'), at = r.id && p?.on ? p.at : 0;
  if (at !== r.at) { r.at = at; r.state = 'idle'; r.open = -1; }
  return at ? r : undefined;
}
const disk = (m: M, r: Reader) => m.host.last(`tag:${r.at}`, () => {
  const b = new Uint8Array(1024), id = TAGS[r.at - 1];
  b.set([...id, id.reduce((a, c) => a ^ c, 0), 0x08, 0x04, 0x00, 0x62, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69]);
  for (let s = 0; s < 16; s++) b.set([255, 255, 255, 255, 255, 255, 0xff, 0x07, 0x80, 0x69, 255, 255, 255, 255, 255, 255], s * 64 + 48);
  return b;
});

/* ── Minuteries ── */
const TIMER1 = `
#ifdef ESP32
#error "TimerOne.h est faite pour les cartes Arduino : sur un ESP32, utilisez Ticker.h ou timerBegin()"
#endif
void __tick(int id, void (*f)(), unsigned long us, long times); void __untick(int id); bool __ticking(int id); void __wave(int pin, unsigned int duty, unsigned long us);
class TimerOne {
  unsigned long _us = 1000000; void (*_f)() = NULL;
public:
  void initialize(unsigned long microseconds = 1000000) { setPeriod(microseconds); }
  void setPeriod(unsigned long microseconds) { _us = microseconds; start(); }
  void start() { if (_f) __tick(1, _f, _us, -1); }
  void restart() { start(); }
  void resume() { start(); }
  void stop() { __untick(1); }
  void attachInterrupt(void (*isr)()) { _f = isr; start(); }
  void attachInterrupt(void (*isr)(), unsigned long microseconds) { _us = microseconds; attachInterrupt(isr); }
  void detachInterrupt() { _f = NULL; __untick(1); }
  void pwm(char pin, unsigned int duty) { __wave(pin, duty, _us); }
  void pwm(char pin, unsigned int duty, unsigned long microseconds) { _us = microseconds; __wave(pin, duty, _us); }
  void setPwmDuty(char pin, unsigned int duty) { __wave(pin, duty, _us); }
  void disablePwm(char pin) { digitalWrite(pin, LOW); }
};
TimerOne Timer1;
`;
const MST2 = `
#include <TimerOne.h>
class MsTimer2 {
public:
  static unsigned long _ms; static void (*_f)();
  static void set(unsigned long ms, void (*f)()) { _ms = ms; _f = f; }
  static void start() { __tick(2, _f, _ms * 1000, -1); }
  static void stop() { __untick(2); }
};
unsigned long MsTimer2::_ms = 1000;
void (*MsTimer2::_f)() = NULL;
`;
const TICKER = `
#ifndef ESP32
#error "Ticker.h n’est simulée que sur les cartes ESP32. Sur une carte Arduino, utilisez TimerOne.h ou MsTimer2.h"
#endif
class Ticker {
  void __tie(void (*f)(), uint64_t us, bool repeat); void __arg(void (*f)(long), long arg, uint64_t us, bool repeat);
public:
  void attach(float seconds, void (*f)()) { __tie(f, 1000000ULL * seconds, true); }
  void attach_ms(uint64_t ms, void (*f)()) { __tie(f, ms * 1000, true); }
  void attach_us(uint64_t us, void (*f)()) { __tie(f, us, true); }
  void once(float seconds, void (*f)()) { __tie(f, 1000000ULL * seconds, false); }
  void once_ms(uint64_t ms, void (*f)()) { __tie(f, ms * 1000, false); }
  void once_us(uint64_t us, void (*f)()) { __tie(f, us, false); }
  template <typename T> void attach(float seconds, void (*f)(T), T arg) { __arg((void (*)(long))f, (long)arg, 1000000ULL * seconds, true); }
  template <typename T> void attach_ms(uint64_t ms, void (*f)(T), T arg) { __arg((void (*)(long))f, (long)arg, ms * 1000, true); }
  template <typename T> void once(float seconds, void (*f)(T), T arg) { __arg((void (*)(long))f, (long)arg, 1000000ULL * seconds, false); }
  template <typename T> void once_ms(uint64_t ms, void (*f)(T), T arg) { __arg((void (*)(long))f, (long)arg, ms * 1000, false); }
  void detach(); bool active();
};
`;

const WDT = `
#ifdef ESP32
#error "avr/wdt.h n’existe que sur les cartes Arduino"
#endif
#define WDTO_15MS 0
#define WDTO_30MS 1
#define WDTO_60MS 2
#define WDTO_120MS 3
#define WDTO_250MS 4
#define WDTO_500MS 5
#define WDTO_1S 6
#define WDTO_2S 7
#define WDTO_4S 8
#define WDTO_8S 9
void wdt_enable(uint8_t timeout); void wdt_reset(); void wdt_disable();
`;

/* ── Liaisons série ── */
const SOFT = `
class SoftwareSerial : public Stream {
  void __open(int rx, int tx); void __start(long speed);
  int8_t _rx, _tx;
public:
  SoftwareSerial(uint8_t receivePin, uint8_t transmitPin, bool inverse_logic = false) { _rx = receivePin; _tx = transmitPin; __open(receivePin, transmitPin); }
  void begin(long speed) { pinMode(_tx, OUTPUT); digitalWrite(_tx, HIGH); pinMode(_rx, INPUT_PULLUP); __start(speed); }
  void end() { __start(0); }
  bool listen() { return true; }
  bool isListening() { return true; }
  bool stopListening() { return true; }
  bool overflow() { return false; }
  void flush() {}
  operator bool() { return true; }
};
`;
const GPS = `
#define _GPS_VERSION "1.1.0"
double __gps(const void *g, int k); int __gpsState(const void *g, int k); uint32_t __gpsAge(const void *g, int k); bool __gpsFeed(const void *g, char c); uint32_t __gpsCount(const void *g, int k);
struct __GpsField { const void *_g = NULL; int _k = 0; bool isValid() const { return __gpsState(_g, _k) & 1; } bool isUpdated() const { return __gpsState(_g, _k) & 2; } uint32_t age() const { return __gpsAge(_g, _k); } };
struct TinyGPSLocation : public __GpsField { double lat() { return __gps(_g, 0); } double lng() { return __gps(_g, 1); } };
struct TinyGPSDate : public __GpsField { uint32_t value() { return __gps(_g, 2); } uint16_t year() { return value() % 100 + 2000; } uint8_t month() { return value() / 100 % 100; } uint8_t day() { return value() / 10000; } };
struct TinyGPSTime : public __GpsField { uint32_t value() { return __gps(_g, 3); } uint8_t hour() { return value() / 1000000; } uint8_t minute() { return value() / 10000 % 100; } uint8_t second() { return value() / 100 % 100; } uint8_t centisecond() { return value() % 100; } };
struct TinyGPSSpeed : public __GpsField { int32_t value() { return __gps(_g, 4) * 100; } double knots() { return __gps(_g, 4); } double mph() { return 1.15077945 * __gps(_g, 4); } double mps() { return 0.51444444 * __gps(_g, 4); } double kmph() { return 1.852 * __gps(_g, 4); } };
struct TinyGPSCourse : public __GpsField { int32_t value() { return __gps(_g, 5) * 100; } double deg() { return __gps(_g, 5); } };
struct TinyGPSAltitude : public __GpsField { int32_t value() { return __gps(_g, 6) * 100; } double meters() { return __gps(_g, 6); } double miles() { return 0.00062137112 * __gps(_g, 6); } double kilometers() { return 0.001 * __gps(_g, 6); } double feet() { return 3.2808399 * __gps(_g, 6); } };
struct TinyGPSInteger : public __GpsField { uint32_t value() { return __gps(_g, 7); } };
struct TinyGPSHDOP : public __GpsField { int32_t value() { return __gps(_g, 8) * 100; } double hdop() { return __gps(_g, 8); } };
class TinyGPSPlus {
public:
  TinyGPSLocation location; TinyGPSDate date; TinyGPSTime time; TinyGPSSpeed speed; TinyGPSCourse course; TinyGPSAltitude altitude; TinyGPSInteger satellites; TinyGPSHDOP hdop;
  bool encode(char c) {
    location._g = date._g = time._g = speed._g = course._g = altitude._g = satellites._g = hdop._g = this;
    date._k = 2; time._k = 3; speed._k = 4; course._k = 5; altitude._k = 6; satellites._k = 7; hdop._k = 8;
    return __gpsFeed(this, c);
  }
  TinyGPSPlus &operator<<(char c) { encode(c); return *this; }
  static const char *libraryVersion() { return _GPS_VERSION; }
  static double distanceBetween(double lat1, double long1, double lat2, double long2) {
    double a = radians(lat1), b = radians(lat2), s = sin((b - a) / 2), t = sin(radians(long2 - long1) / 2), h = s * s + cos(a) * cos(b) * t * t;
    return 2 * 6371009.0 * asin(sqrt(h));
  }
  static double courseTo(double lat1, double long1, double lat2, double long2) {
    double d = radians(long2 - long1), a = radians(lat1), b = radians(lat2), r = degrees(atan2(sin(d) * cos(b), cos(a) * sin(b) - sin(a) * cos(b) * cos(d)));
    return r < 0 ? r + 360 : r;
  }
  static const char *cardinal(double course) { static const char *names[] = { "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW" }; return names[(int)((course + 11.25) / 22.5) % 16]; }
  uint32_t charsProcessed() const { return __gpsCount(this, 0); }
  uint32_t sentencesWithFix() const { return __gpsCount(this, 1); }
  uint32_t passedChecksum() const { return __gpsCount(this, 2); }
  uint32_t failedChecksum() const { return __gpsCount(this, 3); }
};
`;
/** Lecture des phrases d'un récepteur GPS. */
class Fix { line = ''; v: number[] = []; ok: boolean[] = []; fresh: boolean[] = []; at: number[] = []; n = [0, 0, 0, 0] }
const fix = (m: M, g: number) => m.host.keep(`gps:${g}`, () => new Fix());
const angle = (s: string, side: string) => { const v = Number(s), d = Math.floor(v / 100); return (d + (v - d * 100) / 60) * (/[SW]/.test(side) ? -1 : 1); };
function phrase(m: M, f: Fix): boolean {
  const [, body, sum] = /^\$(.*)\*([0-9A-F]{2})$/.exec(f.line) ?? [];
  if (body === undefined) return false;
  if ([...body].reduce((x, c) => x ^ c.charCodeAt(0), 0) !== parseInt(sum, 16)) { f.n[3]++; return false; }
  f.n[2]++;
  const t = body.split(','), kind = t[0].slice(2), good = kind === 'RMC' ? t[2] === 'A' : t[6] > '0';
  const set = (k: number, v: number, on = true) => { if (on && Number.isFinite(v)) { f.v[k] = v; f.ok[k] = f.fresh[k] = true; f.at[k] = m.us; } };
  if (kind !== 'RMC' && kind !== 'GGA') return true;
  set(3, Math.round(Number(t[1]) * 100), !!t[1]);
  const p = kind === 'RMC' ? 3 : 2;
  if (good) { f.n[1]++; set(0, angle(t[p], t[p + 1])); set(1, angle(t[p + 2], t[p + 3])); }
  if (kind === 'RMC') { set(2, Number(t[9]), !!t[9]); if (good) { set(4, Number(t[7])); set(5, Number(t[8]), !!t[8]); } } else { set(7, Number(t[7]), !!t[7]); set(8, Number(t[8]), !!t[8]); if (good) set(6, Number(t[9])); }
  return true;
}

export const KIT_LIBS: Record<string, string> = {
  'EEPROM.h': EEPROM, 'Preferences.h': PREFS, 'Keypad.h': KEYPAD, 'Key.h': '#include <Keypad.h>', 'ezButton.h': EZ, 'Bounce2.h': BOUNCE, 'Encoder.h': ENCODER, 'IRremote.h': IR, 'IRremote.hpp': '#include <IRremote.h>',
  'MFRC522.h': RFID, 'TimerOne.h': TIMER1, 'MsTimer2.h': MST2, 'avr/wdt.h': WDT, 'Ticker.h': TICKER, 'SoftwareSerial.h': SOFT, 'TinyGPS++.h': GPS, 'TinyGPSPlus.h': '#include <TinyGPS++.h>',
};

/* Mémoire EEPROM : `rom` est gardée sans courant ; sur un ESP32, `ram` est la copie sur laquelle travaille le croquis jusqu'à commit(). */
interface Rom { rom: Uint8Array; wear: Uint16Array }
interface Ram { b?: Uint8Array; dirty: number }
const rom = (m: M) => m.host.last('eeprom', (): Rom => ({ rom: new Uint8Array(m.b.target.esp ? 4096 : 1024).fill(255), wear: new Uint16Array(1024) }));
const ram = (m: M) => m.host.keep('eeprom', (): Ram => ({ dirty: 0 }));
const store = (m: M) => m.host.last('nvs', () => new Map<string, Val | string>());
const space = (m: M, at: number) => m.host.keep(`prefs:${at}`, () => ({ n: '', ro: false }));
/** Clé rangée par Preferences, ou rien si begin() manque. */
function slot(m: M, at: number, k: number, put = false): string | undefined {
  const s = space(m, at), key = m.cstr(k);
  if (!s.n) { m.hint('Appelez d’abord begin("nom", false) : sans lui, rien n’est lu ni gardé'); return undefined; }
  if (key.length > 15) { m.hint(`La clé « ${key} » est trop longue : 15 caractères au plus`); return undefined; }
  if (put && s.ro) { m.hint('Cette mémoire est ouverte en lecture seule : mettez false en deuxième valeur de begin()'); return undefined; }
  return `${s.n}/${key}`;
}
/** Lecteur RC522 raccordé à la broche SS, si tous ses fils sont à leur place. */
const linkRfid = (m: M, ss: number, l: [number, string][]): Part | undefined => {
  const p = m.host.near(ss, 'co-rfid'), wrong = l.filter(([pin, n]) => pin >= 0 && pin !== 255 && !m.host.wires.parts(pin).some((x) => x.id === p?.id && x.n === n));
  if (!p) m.hint(`Aucun lecteur RC522 n’est raccordé : sa borne SDA (SS) va sur la broche ${m.host.label(ss)}`);
  else if (wrong.length) m.hint(`${p.tag} : ${wrong.map(([pin, n]) => `${n === 'SDA' ? 'SDA (SS)' : n} va sur la broche ${m.host.label(pin)}`).join(', ')}`);
  else if (!p.on) m.hint(`${p.tag} n’est pas alimenté : il lui faut 3,3 V sur sa borne 3V3`);
  else return p;
  return undefined;
};

export const KIT_NATIVES: Record<string, Fn> = {
  __eeRead: (m, s, i) => {
    const a = s[i], esp = m.b.target.esp, b = esp ? ram(m).b : rom(m).rom;
    if (!b) { m.hint('Ajoutez EEPROM.begin(taille); dans setup() : sans lui, rien n’est lu ni gardé'); return 0; }
    if (a < 0 || a >= b.length) { m.hint(`L’adresse ${a} n’existe pas : cette mémoire va de 0 à ${b.length - 1}`); return esp ? 0 : b[a & 1023]; }
    return b[a];
  },
  __eeWrite: (m, s, i) => {
    const a = s[i], v = s[i + 1];
    if (m.b.target.esp) {
      const r = ram(m);
      if (!r.b) m.hint('Ajoutez EEPROM.begin(taille); dans setup() : sans lui, rien n’est lu ni gardé'); else if (a < 0 || a >= r.b.length) m.hint(`L’adresse ${a} n’existe pas : cette mémoire va de 0 à ${r.b.length - 1}`);
      else if (r.b[a] !== v) {
        r.b[a] = v;
        if (!r.dirty) { const line = m.line(); r.dirty = m.us; m.host.ticks.set('eeprom', (x) => { if (r.dirty && x.us - r.dirty > 3e6) x.hint('Ajoutez EEPROM.commit(); après l’écriture : sans lui, rien n’est gardé', line); }); }
      }
      return;
    }
    const r = rom(m), k = a & 1023;
    if (a < 0 || a > 1023) m.hint(`L’adresse ${a} n’existe pas : cette mémoire va de 0 à 1023`);
    m.sleep(3300); r.rom[k] = v;
    if (++r.wear[k] === 1000) m.hint(`L’adresse ${k} vient d’être écrite 1000 fois : une EEPROM s’use après 100 000 écritures. N’écrivez que lorsque la valeur change`);
  },
  __eeText: (m) => m.hint('put et get ne gardent pas un String : utilisez un tableau de caractères, par exemple char nom[20]'),
  __eeOpen: (m, s, i) => { const r = ram(m); if (s[i] < 1 || s[i] > 4096) return 0; r.b = rom(m).rom.slice(0, s[i]); return 1; },
  __eeSave: (m) => { const r = ram(m); if (!r.b) return 0; if (r.dirty) { m.sleep(20000); rom(m).rom.set(r.b); r.dirty = 0; } return 1; },
  __eeSize: (m) => ram(m).b?.length ?? 0,
  'Preferences.__open': (m, s, i) => { const p = space(m, s[i]); p.n = m.cstr(s[i + 1]).slice(0, 15); p.ro = !!s[i + 2]; return p.n ? 1 : 0; },
  'Preferences.__close': (m, s, i) => { space(m, s[i]).n = ''; },
  'Preferences.__has': (m, s, i) => (store(m).has(slot(m, s[i], s[i + 1]) ?? '') ? 1 : 0),
  'Preferences.__wipe': (m, s, i) => {
    if (s[i + 1]) return store(m).delete(slot(m, s[i], s[i + 1], true) ?? '') ? 1 : 0;
    const n = space(m, s[i]).n;
    for (const k of [...store(m).keys()]) if (n && k.startsWith(`${n}/`)) store(m).delete(k);
    return n ? 1 : 0;
  },
  'Preferences.__puti': (m, s, i) => { const k = slot(m, s[i], s[i + 1], true); if (!k) return 0; store(m).set(k, s[i + 2]); m.sleep(300); return s[i + 3]; },
  'Preferences.__putf': (m, s, i) => { const k = slot(m, s[i], s[i + 1], true); if (!k) return 0; store(m).set(k, s[i + 2]); m.sleep(300); return s[i + 3]; },
  'Preferences.__puts': (m, s, i) => { const k = slot(m, s[i], s[i + 1], true); if (!k) return 0; const t = m.cstr(s[i + 2]); store(m).set(k, `"${t}`); m.sleep(300); return t.length; },
  'Preferences.__geti': (m, s, i) => { const v = store(m).get(slot(m, s[i], s[i + 1]) ?? ''); return typeof v === 'bigint' ? v : s[i + 2]; },
  'Preferences.__getf': (m, s, i) => { const v = store(m).get(slot(m, s[i], s[i + 1]) ?? ''); return typeof v === 'number' ? v : s[i + 2]; },
  'Preferences.__gets': (m, s, i) => { const v = store(m).get(slot(m, s[i], s[i + 1]) ?? ''); if (typeof v !== 'string') return 0; m.setText(s[i + 2], v.slice(1)); return 1; },

  __pad: (m, s, i) => {
    const [rows, nr, cols, nc] = s.slice(i, i + 4) as number[], h = m.host, at = (a: number) => h.near(m.mem[a], 'el-pad'), pad = at(rows);
    if (!pad) return -2;
    const R = Array.from({ length: nr }, (_, k) => at(rows + k)), C = Array.from({ length: nc }, (_, k) => at(cols + k));
    if ([...R, ...C].some((p) => p?.id !== pad.id)) return -2;
    if (R.every((p) => p!.n[0] === 'C') && C.every((p) => p!.n[0] === 'R')) m.hint(`${pad.tag} : les broches des lignes et des colonnes sont échangées, les touches seront lues de travers`);
    m.us += 400;
    if (!pad.at) return -1;
    const r = `R${((pad.at - 1) >> 2) + 1}`, c = `C${((pad.at - 1) & 3) + 1}`;
    for (let a = 0; a < nr; a++) for (let b = 0; b < nc; b++) if ((R[a]!.n === r && C[b]!.n === c) || (R[a]!.n === c && C[b]!.n === r)) return a * nc + b;
    return -1;
  },
  'Encoder.__open': (m, s, i) => {
    const [at, a, b] = s.slice(i, i + 3) as number[], h = m.host, e = h.keep(`enc:${at}`, () => ({ n: 0, was: -1 }));
    // Un cran fait passer par quatre états, qui se suivent dans cet ordre.
    const look = () => { const v = [0, 1, 3, 2].indexOf(h.wires.level(a) * 2 + h.wires.level(b)), d = (v - e.was + 4) & 3; if (e.was >= 0) e.n += d === 1 ? 1 : d === 3 ? -1 : 0; e.was = v; };
    h.inputs.set(a, false); h.inputs.set(b, false); h.ticks.set(`enc:${at}`, look);
  },
  'Encoder.__count': (m, s, i) => m.host.keep(`enc:${s[i]}`, () => ({ n: 0, was: -1 })).n,
  'Encoder.__store': (m, s, i) => { m.host.keep(`enc:${s[i]}`, () => ({ n: 0, was: -1 })).n = s[i + 1]; },

  __ir: (m, s, i) => {
    const p = m.host.near(s[i], 'co-ir'), e = ear(m, s[i]);
    if (!p) m.hint(`Aucun récepteur infrarouge n’est raccordé à la broche ${m.host.label(s[i])}`); else if (p.n !== 'OUT') m.hint(`La broche ${m.host.label(s[i])} est raccordée à ${p.n} de ${p.tag} : le signal sort par OUT`); else if (!p.on) m.hint(`${p.tag} n’est pas alimenté`);
    if (e.got >= 0 && ++e.reads === 4) m.hint('Appelez resume() après chaque lecture : sans lui, la même touche est lue sans fin et les suivantes sont perdues');
    return e.got;
  },
  __irNext: (m, s, i) => { const e = ear(m, s[i]); e.got = -1; e.free = m.us; },

  __rfidOpen: (m, s, i) => { const [ss, rst, sck, mosi, miso] = s.slice(i, i + 5) as number[]; reader(m, ss).id = linkRfid(m, ss, [[ss, 'SDA'], [rst, 'RST'], [sck, 'SCK'], [mosi, 'MOSI'], [miso, 'MISO']])?.id ?? ''; },
  __rfidOk: (m, s, i) => (reader(m, s[i]).id && m.host.near(s[i], 'co-rfid')?.on ? 1 : 0),
  __rfidCall: (m, s, i) => {
    if (!m.host.kept.has(`rfid:${s[i]}`)) m.hint('Appelez PCD_Init() dans setup() : sans lui, le lecteur ne démarre pas');
    const r = badge(m, s[i]);
    m.sleep(r ? 1500 : 25000);
    if (!r || (r.state === 'halt' && !s[i + 1])) return 0;
    // Un badge déjà choisi ignore un premier appel, puis répond au suivant.
    if (r.state === 'on') { r.state = 'idle'; r.open = -1; return 0; }
    r.state = 'ready';
    return 1;
  },
  __rfidPick: (m, s, i) => { const r = badge(m, s[i]); m.sleep(4000); if (!r || r.state !== 'ready') return 0; r.state = 'on'; r.open = -1; TAGS[r.at - 1].forEach((b, k) => { m.put(2, s[i + 1] + k, b); }); return 1; },
  __rfidHalt: (m, s, i) => { const r = badge(m, s[i]); if (r) { r.state = 'halt'; r.open = -1; } },
  __rfidStop: (m, s, i) => { reader(m, s[i]).open = -1; },
  __rfidAuth: (m, s, i) => {
    const r = badge(m, s[i]), k = (s[i + 2] >> 2) * 64 + 48 + (s[i + 1] === 0x61 ? 10 : 0);
    m.sleep(5000);
    if (!r || r.state !== 'on' || s[i + 2] > 63) return 3;
    const d = disk(m, r);
    for (let j = 0; j < 6; j++) if (d[k + j] !== m.get(2, s[i + 3] + j)) { r.state = 'idle'; r.open = -1; return 3; }
    r.open = s[i + 2] >> 2;
    return 0;
  },
  __rfidRead: (m, s, i) => {
    const r = badge(m, s[i]), b = s[i + 1];
    m.sleep(4000);
    if (!r || r.state !== 'on') return 3;
    if (r.open !== b >> 2) { m.hint(`Le bloc ${b} est fermé : appelez d’abord PCD_Authenticate pour lui`); return 3; }
    m.check(s[i + 2], 18);
    // La clé A ne se relit jamais.
    const l = [...disk(m, r).slice(b * 16, b * 16 + 16)].map((v, j) => (b % 4 === 3 && j < 6 ? 0 : v));
    let c = 0x6363;
    for (const v of l) { let x = (v ^ c) & 255; x = (x ^ (x << 4)) & 255; c = ((c >> 8) ^ (x << 8) ^ (x << 3) ^ (x >> 4)) & 0xffff; }
    [...l, c & 255, c >> 8].forEach((v, j) => { m.mem[s[i + 2] + j] = v; });
    return 0;
  },
  __rfidWrite: (m, s, i) => {
    const r = badge(m, s[i]), b = s[i + 1];
    m.sleep(9000);
    if (!r || r.state !== 'on') return 3;
    if (r.open !== b >> 2) { m.hint(`Le bloc ${b} est fermé : appelez d’abord PCD_Authenticate pour lui`); return 3; }
    if (!b) { m.hint('Le bloc 0 contient le numéro du badge : il ne se modifie pas'); return 255; }
    if (b % 4 === 3) m.hint(`Le bloc ${b} contient les clés du secteur : une erreur à cet endroit rend le badge inutilisable`);
    m.check(s[i + 2], 16);
    disk(m, r).set(m.mem.slice(s[i + 2], s[i + 2] + 16), b * 16);
    return 0;
  },

  __tick: (m, s, i) => m.host.timer(m, `t${s[i]}`, s[i + 1], s[i + 2], s[i + 3] < 0 ? Infinity : s[i + 3]),
  __untick: (m, s, i) => m.host.timer(m, `t${s[i]}`, 0),
  __ticking: (m, s, i) => (m.host.timing(`t${s[i]}`) ? 1 : 0),
  __wave: (m, s, i) => {
    const pin = s[i] & 255;
    if (pin !== 9 && pin !== 10) { m.hint(`Timer1 ne produit des impulsions que sur les broches 9 et 10, pas sur ${m.host.label(pin)}`); return; }
    const d = Math.min(1023, s[i + 1]);
    m.host.set(m, pin, { m: 'out', v: d / 1023, hz: d > 0 && d < 1023 ? Number((1e6 / s[i + 2]).toPrecision(3)) : undefined });
  },
  // Chien de garde : une vraie carte redémarre s'il n'est pas remis à zéro à temps.
  wdt_enable: (m, s, i) => {
    const w = m.host.keep('wdt', () => ({ t: 0 })), max = 16000 * 2 ** s[i];
    w.t = m.us;
    m.host.ticks.set('wdt', (x) => { if (x.us - w.t > max) { w.t = x.us; x.hint(`Le chien de garde aurait redémarré la carte : appelez wdt_reset() plus souvent, au moins toutes les ${max < 1e6 ? `${Math.round(max / 1000)} ms` : `${Math.floor(max / 1e6)} s`}`); } });
  },
  wdt_reset: (m) => { m.host.keep('wdt', () => ({ t: 0 })).t = m.us; },
  wdt_disable: (m) => { m.host.ticks.delete('wdt'); },
  'Ticker.__tie': (m, s, i) => m.host.timer(m, `k${s[i]}`, s[i + 1], Number(s[i + 2]), s[i + 3] ? Infinity : 1),
  'Ticker.__arg': (m, s, i) => m.host.timer(m, `k${s[i]}`, s[i + 1], Number(s[i + 3]), s[i + 4] ? Infinity : 1, s[i + 2]),
  'Ticker.detach': (m, s, i) => m.host.timer(m, `k${s[i]}`, 0),
  'Ticker.active': (m, s, i) => (m.host.timing(`k${s[i]}`) ? 1 : 0),

  'SoftwareSerial.__open': (m, s, i) => m.host.openSerial(s[i], 9, s[i + 1], s[i + 2]),
  'SoftwareSerial.__start': (m, s, i) => m.host.begin(m, s[i], s[i + 1]),

  __gps: (m, s, i) => { const f = fix(m, s[i]); f.fresh[s[i + 1] < 2 ? 0 : s[i + 1]] = false; return f.v[s[i + 1]] ?? 0; },
  __gpsState: (m, s, i) => { const f = fix(m, s[i]), k = s[i + 1]; return (f.ok[k] ? 1 : 0) + (f.fresh[k] ? 2 : 0); },
  __gpsAge: (m, s, i) => { const f = fix(m, s[i]), k = s[i + 1]; return f.ok[k] ? Math.floor((m.us - f.at[k]) / 1000) : 0xffffffff; },
  __gpsCount: (m, s, i) => fix(m, s[i]).n[s[i + 1]],
  __gpsFeed: (m, s, i) => {
    const f = fix(m, s[i]), c = String.fromCharCode(s[i + 1] & 255);
    f.n[0]++;
    if (c === '$') f.line = '';
    if (c !== '\r' && c !== '\n') { if (f.line.length < 100) f.line += c; return 0; }
    const ok = !!f.line && phrase(m, f);
    f.line = '';
    return ok ? 1 : 0;
  },
};
