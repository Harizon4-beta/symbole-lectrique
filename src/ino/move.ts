import type { Fn } from './i2c';

/* Bibliothèques qui font bouger : servomoteurs, moteurs pas à pas, carte à seize sorties. */

/** Une impulsion toutes les 20 ms : sa durée donne l'angle. */
const SERVO = `
class Servo {
  int _pin = -1, _us = 1500, _min = 544, _max = 2400;
  void __pulse(int pin, int us, int lo, int hi);
public:
  Servo() {}
  uint8_t attach(int pin) { return attach(pin, 544, 2400); }
#ifdef ESP32
#define __LOW 500
  uint8_t attach(int pin, int min, int max) { _pin = pin; _min = min < 500 ? 500 : min; _max = max > 2500 ? 2500 : max; __pulse(pin, _us, _min, _max); return 1; }
  void setPeriodHertz(int hertz) {}
  void setTimerWidth(int value) {}
  int readTimerWidth() { return 10; }
  void release() { detach(); }
#else
#define __LOW 544
  uint8_t attach(int pin, int min, int max) { _pin = pin; _min = min; _max = max; pinMode(pin, OUTPUT); __pulse(pin, _us, _min, _max); return 0; }
#endif
  void detach() { if (_pin >= 0) __pulse(_pin, 0, 0, 0); _pin = -1; }
  void write(int value) { writeMicroseconds(value < __LOW ? map(constrain(value, 0, 180), 0, 180, _min, _max) : value); }
  void writeMicroseconds(int value) { _us = constrain(value, _min, _max); if (_pin >= 0) __pulse(_pin, _us, _min, _max); }
  int readMicroseconds() { return _pin >= 0 ? _us : 0; }
  int read() { return map(readMicroseconds() + 1, _min, _max, 0, 180); }
  bool attached() { return _pin >= 0; }
};
#undef __LOW
`;
const STEPPER = `
class Stepper {
  int _p[5]; int _n, _steps, _at = 0; unsigned long _each = 0, _last = 0;
  void __set(int code) {
    static const uint8_t two[] = { 0b10, 0b11, 0b01, 0b00 }, four[] = { 0b0101, 0b0110, 0b1010, 0b1001 };
    static const uint8_t five[] = { 0b10110, 0b10010, 0b11010, 0b01010, 0b01011, 0b01001, 0b01101, 0b00101, 0b10101, 0b10100 };
    uint8_t v = _n == 2 ? two[code] : _n == 4 ? four[code] : five[code];
    for (int i = 0; i < _n; i++) digitalWrite(_p[i], (v >> i) & 1);
  }
  void __init(int steps, int n, int a, int b, int c, int d, int e) { _steps = steps; _n = n; _p[0] = a; _p[1] = b; _p[2] = c; _p[3] = d; _p[4] = e; for (int i = 0; i < n; i++) pinMode(_p[i], OUTPUT); }
public:
  Stepper(int number_of_steps, int a, int b) { __init(number_of_steps, 2, a, b, 0, 0, 0); }
  Stepper(int number_of_steps, int a, int b, int c, int d) { __init(number_of_steps, 4, a, b, c, d, 0); }
  Stepper(int number_of_steps, int a, int b, int c, int d, int e) { __init(number_of_steps, 5, a, b, c, d, e); }
  void setSpeed(long whatSpeed) { _each = 60000000L / _steps / whatSpeed; }
  void step(int number_of_steps) {
    bool up = number_of_steps > 0;
    for (int left = abs(number_of_steps); left > 0; left--) {
      unsigned long gone = micros() - _last;
      if (gone < _each) __usleep(_each - gone);
      _last = micros();
      if (up) { if (++_at == _steps) _at = 0; } else { if (_at == 0) _at = _steps; _at--; }
      __set(_at % (_n == 5 ? 10 : 4));
    }
  }
  int version() { return 5; }
};
`;
/** L'intervalle entre deux pas suit la rampe de David Austin (« Generate stepper-motor speed profiles in real time ») : c = c − 2c / (4n + 1). */
const ACCEL = `
class AccelStepper {
public:
  typedef enum { FUNCTION = 0, DRIVER = 1, FULL2WIRE = 2, FULL3WIRE = 3, FULL4WIRE = 4, HALF3WIRE = 6, HALF4WIRE = 8 } MotorInterfaceType;
private:
  uint8_t _kind, _p[4], _en = 0xff; bool _inv[4], _enInv = false, _up = false;
  long _at = 0, _to = 0, _ramp = 0;
  float _v = 0, _top = 1, _acc = 1, _first = 956000, _gap = 0, _least = 1000000;
  unsigned long _last = 0, _wait = 0; unsigned int _width = 1;
  void (*_fw)(); void (*_bw)();
  int __pins() { return _kind == 1 || _kind == 2 ? 2 : _kind == 3 || _kind == 6 ? 3 : _kind ? 4 : 0; }
  void __out(uint8_t mask) { for (int i = 0; i < __pins(); i++) digitalWrite(_p[i], ((mask >> i) & 1) ^ _inv[i]); }
  void __step() {
    static const uint8_t two[] = { 0b10, 0b11, 0b01, 0b00 }, four[] = { 0b0101, 0b0110, 0b1010, 0b1001 }, three[] = { 0b001, 0b011, 0b010, 0b110, 0b100, 0b101 }, eight[] = { 0b0001, 0b0101, 0b0100, 0b0110, 0b0010, 0b1010, 0b1000, 0b1001 };
    int six = (_at % 6 + 6) % 6;
    switch (_kind) {
      case 0: if (_up) _fw(); else _bw(); break;
      case 1: __out(_up ? 2 : 0); __out(_up ? 3 : 1); delayMicroseconds(_width); __out(_up ? 2 : 0); break;
      case 2: __out(two[_at & 3]); break;
      case 3: __out(three[six % 3 * 2]); break;
      case 6: __out(three[six]); break;
      case 8: __out(eight[_at & 7]); break;
      default: __out(four[_at & 3]);
    }
  }
  long __brake() { return (long)(_v * _v / (2.0 * _acc)); }
  void __plan() {
    long left = _to - _at, brake = __brake();
    if (left == 0 && brake <= 1) { _wait = 0; _v = 0; _ramp = 0; return; }
    bool ahead = left > 0;
    if (!ahead) left = -left;
    if (_ramp > 0) { if (brake >= left || _up != ahead) _ramp = -brake; }
    else if (_ramp < 0 && brake < left && _up == ahead) _ramp = -_ramp;
    if (_ramp == 0) { _gap = _first; _up = ahead; }
    else { _gap = _gap - 2.0 * _gap / (4.0 * _ramp + 1); if (_gap < _least) _gap = _least; }
    _ramp++;
    _wait = _gap;
    _v = 1000000.0 / _gap;
    if (!_up) _v = -_v;
  }
public:
  AccelStepper(uint8_t interface = 4, uint8_t pin1 = 2, uint8_t pin2 = 3, uint8_t pin3 = 4, uint8_t pin4 = 5, bool enable = true) {
    _kind = interface; _p[0] = pin1; _p[1] = pin2; _p[2] = pin3; _p[3] = pin4; _fw = NULL; _bw = NULL;
    for (int i = 0; i < 4; i++) _inv[i] = false;
    if (enable) enableOutputs();
  }
  AccelStepper(void (*forward)(), void (*backward)()) { _kind = 0; _fw = forward; _bw = backward; }
  void moveTo(long absolute) { if (_to != absolute) { _to = absolute; __plan(); } }
  void move(long relative) { moveTo(_at + relative); }
  bool runSpeed() {
    if (!_wait) return false;
    unsigned long now = micros();
    if (now - _last < _wait) return false;
    _at += _up ? 1 : -1;
    __step();
    _last = now;
    return true;
  }
  bool run() { if (runSpeed()) __plan(); return _v != 0.0 || _to != _at; }
  void setMaxSpeed(float speed) { if (speed < 0) speed = -speed; if (_top == speed) return; _top = speed; _least = 1000000.0 / speed; if (_ramp > 0) { _ramp = __brake(); __plan(); } }
  float maxSpeed() { return _top; }
  void setAcceleration(float acceleration) {
    if (acceleration == 0.0) return;
    if (acceleration < 0) acceleration = -acceleration;
    if (_acc == acceleration) return;
    _ramp = _ramp * (_acc / acceleration);
    _first = 676000.0 * sqrt(2.0 / acceleration);
    _acc = acceleration;
    __plan();
  }
  float acceleration() { return _acc; }
  void setSpeed(float speed) { speed = constrain(speed, -_top, _top); if (speed == _v) return; _wait = speed == 0.0 ? 0 : (unsigned long)fabs(1000000.0 / speed); _up = speed > 0; _v = speed; }
  float speed() { return _v; }
  long distanceToGo() { return _to - _at; }
  long targetPosition() { return _to; }
  long currentPosition() { return _at; }
  void setCurrentPosition(long position) { _to = _at = position; _ramp = 0; _wait = 0; _v = 0; }
  void runToPosition() { while (run()) { unsigned long gone = micros() - _last; if (gone + 8 < _wait) __usleep(_wait - gone - 8); } }
  bool runSpeedToPosition() { if (_to == _at) return false; _up = _to > _at; return runSpeed(); }
  void runToNewPosition(long position) { moveTo(position); runToPosition(); }
  void stop() { if (_v != 0.0) { long n = __brake() + 1; move(_v > 0 ? n : -n); } }
  bool isRunning() { return !(_v == 0.0 && _to == _at); }
  void enableOutputs() { for (int i = 0; i < __pins(); i++) pinMode(_p[i], OUTPUT); if (_en != 0xff) { pinMode(_en, OUTPUT); digitalWrite(_en, HIGH ^ _enInv); } }
  void disableOutputs() { __out(0); if (_en != 0xff) { pinMode(_en, OUTPUT); digitalWrite(_en, LOW ^ _enInv); } }
  void setMinPulseWidth(unsigned int minWidth) { _width = minWidth; }
  void setEnablePin(uint8_t enablePin = 0xff) { _en = enablePin; if (_en != 0xff) { pinMode(_en, OUTPUT); digitalWrite(_en, HIGH ^ _enInv); } }
  void setPinsInverted(bool directionInvert = false, bool stepInvert = false, bool enableInvert = false) { _inv[0] = stepInvert; _inv[1] = directionInvert; _enInv = enableInvert; }
  void setPinsInverted(bool a, bool b, bool c, bool d, bool enableInvert) { _inv[0] = a; _inv[1] = b; _inv[2] = c; _inv[3] = d; _enInv = enableInvert; }
};
`;
const MULTI = `
#include <AccelStepper.h>
#define MULTISTEPPER_MAX_STEPPERS 10
class MultiStepper {
  AccelStepper *_l[10]; uint8_t _n = 0;
public:
  MultiStepper() {}
  bool addStepper(AccelStepper &stepper) { if (_n >= 10) return false; _l[_n++] = &stepper; return true; }
  void moveTo(long absolute[]) {
    float longest = 0.0;
    for (uint8_t i = 0; i < _n; i++) { _l[i]->moveTo(absolute[i]); float t = fabs(_l[i]->distanceToGo() / _l[i]->maxSpeed()); if (t > longest) longest = t; }
    if (longest > 0.0) for (uint8_t i = 0; i < _n; i++) _l[i]->setSpeed(_l[i]->distanceToGo() / longest);
  }
  bool run() { bool on = false; for (uint8_t i = 0; i < _n; i++) if (_l[i]->distanceToGo() != 0) { _l[i]->runSpeed(); on = true; } return on; }
  void runSpeedToPosition() { while (run()) ; }
};
`;
const PCA = `
#include <Wire.h>
#define PCA9685_I2C_ADDRESS 0x40
#define FREQUENCY_OSCILLATOR 25000000
#define PCA9685_PRESCALE_MIN 3
#define PCA9685_PRESCALE_MAX 255
void __clock(uint32_t hz);
class Adafruit_PWMServoDriver {
  uint8_t _a; TwoWire *_w; uint32_t _hz = 25000000;
  uint8_t read8(uint8_t r) { _w->beginTransmission(_a); _w->write(r); _w->endTransmission(); _w->requestFrom(_a, 1); return _w->read(); }
  void write8(uint8_t r, uint8_t v) { _w->beginTransmission(_a); _w->write(r); _w->write(v); _w->endTransmission(); }
public:
  Adafruit_PWMServoDriver(uint8_t addr = 0x40) { _a = addr; _w = &Wire; }
  Adafruit_PWMServoDriver(uint8_t addr, TwoWire &i2c) { _a = addr; _w = &i2c; }
  bool begin(uint8_t prescale = 0) { if (!__i2c(_w, _a)) return false; reset(); setOscillatorFrequency(25000000); if (prescale) setExtClk(prescale); else setPWMFreq(1000); return true; }
  void reset() { write8(0, 0x80); delay(10); }
  void sleep() { write8(0, read8(0) | 0x10); delay(5); }
  void wakeup() { write8(0, read8(0) & ~0x10); }
  void setExtClk(uint8_t prescale) { uint8_t old = read8(0), s = (old & ~0x80) | 0x10; write8(0, s); write8(0, s | 0x40); write8(0xFE, prescale); delay(5); write8(0, (s & ~0x10) | 0xA0); }
  void setPWMFreq(float freq) {
    float v = _hz / (constrain(freq, 1.0, 3500.0) * 4096.0) + 0.5 - 1;
    uint8_t p = constrain(v, 3, 255), old = read8(0);
    write8(0, (old & ~0x80) | 0x10); write8(0xFE, p); write8(0, old); delay(5); write8(0, old | 0xA0);
  }
  void setOutputMode(bool totempole) { uint8_t old = read8(1); write8(1, totempole ? old | 4 : old & ~4); }
  uint8_t readPrescale() { return read8(0xFE); }
  uint16_t getPWM(uint8_t num, bool off = false) { _w->beginTransmission(_a); _w->write(6 + 4 * num + (off ? 2 : 0)); _w->endTransmission(); _w->requestFrom(_a, 2); uint16_t v = _w->read(); return v | (_w->read() << 8); }
  uint8_t setPWM(uint8_t num, uint16_t on, uint16_t off) { _w->beginTransmission(_a); _w->write(6 + 4 * num); _w->write(on); _w->write(on >> 8); _w->write(off); _w->write(off >> 8); return _w->endTransmission(); }
  void setPin(uint8_t num, uint16_t val, bool invert = false) {
    if (val > 4095) val = 4095;
    if (invert) val = 4095 - val;
    if (val == 4095) setPWM(num, 4096, 0); else if (val == 0) setPWM(num, 0, 4096); else setPWM(num, 0, val);
  }
  void writeMicroseconds(uint8_t num, uint16_t us) { double step = 1000000.0 * (readPrescale() + 1) / _hz; setPWM(num, 0, us / step); }
  void setOscillatorFrequency(uint32_t freq) { _hz = freq; __clock(freq); }
  uint32_t getOscillatorFrequency() { return _hz; }
};
`;
export const MOVE_LIBS: Record<string, string> = {
  'Servo.h': SERVO,
  'ESP32Servo.h': `
#ifndef ESP32
#error "ESP32Servo est faite pour les cartes ESP32. Avec un Arduino UNO ou Nano, écrivez #include <Servo.h>"
#endif
#include <Servo.h>
class ESP32PWM { public: static void allocateTimer(int n) {} };
`,
  'Stepper.h': STEPPER, 'AccelStepper.h': ACCEL, 'MultiStepper.h': MULTI, 'Adafruit_PWMServoDriver.h': PCA,
};
export const MOVE_NATIVES: Record<string, Fn> = {
  'Servo.__pulse': (m, s, i) => {
    const pin = s[i + 1], us = s[i + 2];
    // L'angle vaut 0° à la plus courte impulsion d'un servomoteur ordinaire, ou à celle que le croquis indique si elle est plus courte encore.
    const lo = Math.min(544, s[i + 3]), hi = Math.max(2400, s[i + 4]);
    m.host.set(m, pin, us ? { m: 'out', v: us / 20000, hz: 50, deg: Math.round(((us - lo) * 1800) / (hi - lo)) / 10 } : { m: 'out', v: 0 });
  },
  __clock: (m, s, i) => { m.host.keep('osc', () => ({ hz: 0 })).hz = s[i]; },
};
