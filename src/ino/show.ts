import type { Part } from './board';
import { answer, busOf, silent, type Fn, type M } from './i2c';

/* Écrans à caractères, afficheurs à chiffres et rubans de LED adressables. */

/** Contrôleur HD44780 d'un écran LCD : 40 cases par ligne, dont l'écran montre une fenêtre, et huit caractères à dessiner soi-même. */
class Hd {
  readonly dd = new Uint8Array(128).fill(32);
  readonly cg = new Uint8Array(64);
  private at = 0; private draw = false; private drawn = 0; private up = true; private slide = false; private shift = 0; private on = false; private cur = 0;
  light = false; cols = 16; rows = 2; part = '';
  reset(cols: number, rows: number) { this.cols = cols; this.rows = rows; this.command(1); this.on = true; this.cur = 0; this.up = true; this.slide = false; }
  private step(d: number) { const a = this.at + d; this.at = a === 0x28 ? 0x40 : a === 0x68 ? 0 : a === 0x3f ? 0x27 : a < 0 ? 0x67 : a & 127; }
  command(c: number) {
    if (c & 0x80) { this.at = c & 127; this.draw = false; }
    else if (c & 0x40) { this.at = c & 63; this.draw = true; this.drawn = 0; }
    else if (c & 0x20) return;
    else if (c & 0x10) { const right = c & 4; if (c & 8) this.shift = (this.shift + (right ? 39 : 1)) % 40; else this.step(right ? 1 : -1); }
    else if (c & 8) { this.on = !!(c & 4); this.cur = c & 3; }
    else if (c & 4) { this.up = !!(c & 2); this.slide = !!(c & 1); }
    else if (c & 2) { this.at = this.shift = 0; this.draw = false; }
    else if (c & 1) { this.dd.fill(32); this.at = this.shift = 0; this.draw = false; this.up = true; }
  }
  data(c: number) {
    if (this.draw) { this.cg[this.at] = c; this.at = (this.at + 1) & 63; this.drawn++; return; }
    this.dd[this.at] = c;
    this.step(this.up ? 1 : -1);
    if (this.slide) this.shift = (this.shift + (this.up ? 1 : 39)) % 40;
  }
  /** Un caractère se dessine en huit octets : la suite n'est plus un dessin, mais un texte écrit au mauvais endroit. */
  get astray() { return this.draw && this.drawn > 8; }
  show(m: M) {
    if (!this.part) return;
    const { cols, rows, shift } = this, cells: number[] = [];
    let cursor = -1;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const a = (r & 1 ? 0x40 : 0) + ((c + (r > 1 ? cols : 0) + shift) % 40); if (a === this.at && this.on && this.cur && !this.draw) cursor = r * cols + c; cells.push(this.on ? this.dd[a] : 32); }
    m.host.show(this.part, { k: 'lcd', cols, rows, cells, cg: [...this.cg], light: this.light, cursor });
  }
}
const lcdOf = (m: M, at: number) => m.host.keep(`lcd:${at}`, () => new Hd());
/** Durée d'un octet envoyé à l'écran par son interface I2C. */
const BYTE = 1300;

const LCD = `
#include <Wire.h>
#define LCD_BACKLIGHT 0x08
#define LCD_NOBACKLIGHT 0x00
#define LCD_5x8DOTS 0x00
#define LCD_5x10DOTS 0x04
class LiquidCrystal_I2C : public Print {
  uint8_t _a, _cols, _rows, _on, _way;
  void __open(); void __begin(TwoWire *wire, int address, int cols, int rows); void __light(bool on);
public:
  LiquidCrystal_I2C(uint8_t lcd_Addr, uint8_t lcd_cols, uint8_t lcd_rows) { _a = lcd_Addr; _cols = lcd_cols; _rows = lcd_rows; __open(); }
  void init() { begin(_cols, _rows); }
  void begin() { init(); }
  void begin(uint8_t cols, uint8_t rows, uint8_t charsize = LCD_5x8DOTS) { _cols = cols; _rows = rows; _on = 4; _way = 2; __begin(&Wire, _a, cols, rows); }
  void oled_init() { init(); }
  void command(uint8_t value);
  void clear() { command(1); delayMicroseconds(2000); }
  void home() { command(2); delayMicroseconds(2000); }
  void setCursor(uint8_t col, uint8_t row) { if (row >= _rows) row = _rows - 1; command(0x80 | (col + (row & 1 ? 0x40 : 0) + (row > 1 ? _cols : 0))); }
  void noDisplay() { _on &= ~4; command(8 | _on); }
  void display() { _on |= 4; command(8 | _on); }
  void noCursor() { _on &= ~2; command(8 | _on); }
  void cursor() { _on |= 2; command(8 | _on); }
  void noBlink() { _on &= ~1; command(8 | _on); }
  void blink() { _on |= 1; command(8 | _on); }
  void scrollDisplayLeft() { command(0x18); }
  void scrollDisplayRight() { command(0x1C); }
  void leftToRight() { _way |= 2; command(4 | _way); }
  void rightToLeft() { _way &= ~2; command(4 | _way); }
  void autoscroll() { _way |= 1; command(4 | _way); }
  void noAutoscroll() { _way &= ~1; command(4 | _way); }
  void createChar(uint8_t location, const uint8_t *charmap) { command(0x40 | ((location & 7) << 3)); for (int i = 0; i < 8; i++) write(charmap[i]); }
  void createChar(uint8_t location, const char *charmap) { createChar(location, (const uint8_t *)charmap); }
  void backlight() { __light(true); }
  void noBacklight() { __light(false); }
  void setBacklight(uint8_t value) { __light(value != 0); }
  void on() { display(); backlight(); }
  void off() { noDisplay(); noBacklight(); }
  void blink_on() { blink(); }
  void blink_off() { noBlink(); }
  void cursor_on() { cursor(); }
  void cursor_off() { noCursor(); }
  void load_custom_character(uint8_t char_num, uint8_t *rows) { createChar(char_num, rows); }
  void printstr(const char s[]) { print(s); }
};
`;
const TM = `
#define SEG_A 0b00000001
#define SEG_B 0b00000010
#define SEG_C 0b00000100
#define SEG_D 0b00001000
#define SEG_E 0b00010000
#define SEG_F 0b00100000
#define SEG_G 0b01000000
#define SEG_DP 0b10000000
class TM1637Display {
  uint8_t _clk, _dio, _bright;
  void __send(int clk, int dio, const uint8_t *segments, int n, int pos, int bright);
  void __number(int base, uint16_t num, bool neg, uint8_t dots, bool zero, uint8_t length, uint8_t pos) {
    uint8_t d[4];
    if (length > 4) length = 4;
    bool blank = false;
    for (int i = length - 1; i >= 0; i--) {
      uint8_t k = num % base;
      if (blank) d[i] = neg ? SEG_G : 0; else d[i] = encodeDigit(k);
      if (blank) neg = false;
      num /= base;
      if (num == 0 && !zero) blank = true;
    }
    for (int i = 0; i < length; i++) { d[i] |= dots & 0x80; dots <<= 1; }
    setSegments(d, length, pos);
  }
public:
  TM1637Display(uint8_t pinClk, uint8_t pinDIO, unsigned int bitDelay = 100) { _clk = pinClk; _dio = pinDIO; _bright = 0; pinMode(_clk, INPUT); pinMode(_dio, INPUT); }
  void setBrightness(uint8_t brightness, bool on = true) { _bright = (brightness & 7) | (on ? 8 : 0); }
  void setSegments(const uint8_t segments[], uint8_t length = 4, uint8_t pos = 0) { __send(_clk, _dio, segments, length, pos, _bright); }
  void clear() { uint8_t d[4] = { 0, 0, 0, 0 }; setSegments(d); }
  void showNumberDec(int num, bool leading_zero = false, uint8_t length = 4, uint8_t pos = 0) { showNumberDecEx(num, 0, leading_zero, length, pos); }
  void showNumberDecEx(int num, uint8_t dots = 0, bool leading_zero = false, uint8_t length = 4, uint8_t pos = 0) { __number(10, num < 0 ? -num : num, num < 0, dots, leading_zero, length, pos); }
  void showNumberHexEx(uint16_t num, uint8_t dots = 0, bool leading_zero = false, uint8_t length = 4, uint8_t pos = 0) { __number(16, num, false, dots, leading_zero, length, pos); }
  static uint8_t encodeDigit(uint8_t digit) {
    static const uint8_t t[] = { 0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f, 0x77, 0x7c, 0x39, 0x5e, 0x79, 0x71 };
    return t[digit & 15];
  }
};
`;
/** Ordre des couleurs d'un ruban : rang du rouge, du vert, du bleu et du blanc parmi les octets de chaque LED. */
const order = () => ['RGB', 'RBG', 'GRB', 'GBR', 'BRG', 'BGR'].map((o) => { const [r, g, b] = [...'RGB'].map((c) => o.indexOf(c)); return `#define NEO_${o} ${(r << 6) | (r << 4) | (g << 2) | b}`; })
  .concat(['GRBW', 'RGBW'].map((o) => { const [w, r, g, b] = [...'WRGB'].map((c) => o.indexOf(c)); return `#define NEO_${o} ${(w << 6) | (r << 4) | (g << 2) | b}`; })).join('\n');
const NEO = `
${order()}
#define NEO_KHZ800 0x0000
#define NEO_KHZ400 0x0100
typedef uint16_t neoPixelType;
uint8_t __gamma(uint8_t x); uint8_t __sine(uint8_t x);
class Adafruit_NeoPixel {
  uint16_t _n; int16_t _pin; neoPixelType _t; uint8_t _b; uint8_t *_p;
  void __show(int pin, const uint8_t *pixels, int n, int each);
  int __each() const { return ((_t >> 6) & 3) == ((_t >> 4) & 3) ? 3 : 4; }
  void __make() { int n = _n * __each(); _p = n ? (uint8_t *)calloc(n, 1) : NULL; if (!_p) _n = 0; }
public:
  Adafruit_NeoPixel(uint16_t n, int16_t pin = 6, neoPixelType type = NEO_GRB + NEO_KHZ800) { _n = n; _pin = pin; _t = type; _b = 0; __make(); }
  Adafruit_NeoPixel() { _n = 0; _pin = -1; _t = NEO_GRB; _b = 0; _p = NULL; }
  bool begin() { pinMode(_pin, OUTPUT); digitalWrite(_pin, LOW); return true; }
  void show() { __show(_pin, _p, _n, __each()); }
  void setPin(int16_t p) { _pin = p; }
  void updateLength(uint16_t n) { free(_p); _n = n; __make(); }
  void updateType(neoPixelType t) { free(_p); _t = t; __make(); }
  void setPixelColor(uint16_t n, uint8_t r, uint8_t g, uint8_t b) { setPixelColor(n, r, g, b, 0); }
  void setPixelColor(uint16_t n, uint8_t r, uint8_t g, uint8_t b, uint8_t w) {
    if (n >= _n) return;
    if (_b) { r = (r * _b) >> 8; g = (g * _b) >> 8; b = (b * _b) >> 8; w = (w * _b) >> 8; }
    uint8_t *p = _p + n * __each();
    if (__each() == 4) p[(_t >> 6) & 3] = w;
    p[(_t >> 4) & 3] = r; p[(_t >> 2) & 3] = g; p[_t & 3] = b;
  }
  void setPixelColor(uint16_t n, uint32_t c) { setPixelColor(n, (uint8_t)(c >> 16), (uint8_t)(c >> 8), (uint8_t)c, (uint8_t)(c >> 24)); }
  uint32_t getPixelColor(uint16_t n) const {
    if (n >= _n) return 0;
    uint8_t *p = _p + n * __each();
    uint32_t w = __each() == 4 ? p[(_t >> 6) & 3] : 0, r = p[(_t >> 4) & 3], g = p[(_t >> 2) & 3], b = p[_t & 3];
    if (_b) { w = (w << 8) / _b; r = (r << 8) / _b; g = (g << 8) / _b; b = (b << 8) / _b; }
    return (w << 24) | (r << 16) | (g << 8) | b;
  }
  void fill(uint32_t c = 0, uint16_t first = 0, uint16_t count = 0) { uint16_t end = count ? first + count : _n; if (end > _n) end = _n; for (uint16_t i = first; i < end; i++) setPixelColor(i, c); }
  void clear() { if (_p) memset(_p, 0, _n * __each()); }
  void setBrightness(uint8_t b) {
    uint8_t now = b + 1;
    if (now == _b) return;
    uint8_t was = _b - 1;
    uint16_t k = was == 0 ? 0 : b == 255 ? 65535 / was : (((uint16_t)now << 8) - 1) / was;
    for (int i = 0; i < _n * __each(); i++) _p[i] = ((uint32_t)_p[i] * k) >> 8;
    _b = now;
  }
  uint8_t getBrightness() const { return _b - 1; }
  uint8_t *getPixels() const { return _p; }
  int16_t getPin() const { return _pin; }
  uint16_t numPixels() const { return _n; }
  bool canShow() { return true; }
  static uint8_t sine8(uint8_t x) { return __sine(x); }
  static uint8_t gamma8(uint8_t x) { return __gamma(x); }
  static uint32_t gamma32(uint32_t x) { return ((uint32_t)__gamma(x >> 24) << 24) | ((uint32_t)__gamma(x >> 16) << 16) | ((uint32_t)__gamma(x >> 8) << 8) | __gamma(x); }
  static uint32_t Color(uint8_t r, uint8_t g, uint8_t b) { return ((uint32_t)r << 16) | ((uint32_t)g << 8) | b; }
  static uint32_t Color(uint8_t r, uint8_t g, uint8_t b, uint8_t w) { return ((uint32_t)w << 24) | ((uint32_t)r << 16) | ((uint32_t)g << 8) | b; }
  static uint32_t ColorHSV(uint16_t hue, uint8_t sat = 255, uint8_t val = 255) {
    int h = (hue * 1530UL + 32768) / 65536, r = 0, g = 0, b = 0;
    if (h < 255) { r = 255; g = h; } else if (h < 510) { r = 510 - h; g = 255; } else if (h < 765) { g = 255; b = h - 510; } else if (h < 1020) { g = 1020 - h; b = 255; }
    else if (h < 1275) { r = h - 1020; b = 255; } else if (h < 1530) { r = 255; b = 1530 - h; } else r = 255;
    uint32_t v = 1 + val; uint16_t s = 1 + sat; uint8_t w = 255 - sat;
    return (((uint32_t)((((uint32_t)r * s) >> 8) + w) * v & 0xff00) << 8) | ((uint32_t)((((uint32_t)g * s) >> 8) + w) * v & 0xff00) | (((uint32_t)((((uint32_t)b * s) >> 8) + w) * v) >> 8);
  }
  void rainbow(uint16_t first_hue = 0, int8_t reps = 1, uint8_t saturation = 255, uint8_t brightness = 255, bool gammify = true) {
    for (uint16_t i = 0; i < _n; i++) { uint16_t hue = first_hue + (i * (long)reps * 65536) / _n; uint32_t c = ColorHSV(hue, saturation, brightness); if (gammify) c = gamma32(c); setPixelColor(i, c); }
  }
};
`;
/** FastLED : ce qu'en utilisent les croquis courants. Les paramètres entre < > deviennent les premières valeurs de addLeds. */
const FAST = `
#include <Adafruit_NeoPixel.h>
enum EOrder { RGB = 0012, RBG = 0021, GRB = 0102, GBR = 0120, BRG = 0201, BGR = 0210 };
enum __Chip { WS2812B, WS2812, WS2811, NEOPIXEL, SK6812, WS2813, TM1809 };
enum LEDColorCorrection { TypicalSMD5050 = 0xFFB0F0, TypicalLEDStrip = 0xFFB0F0, Typical8mmPixel = 0xFFE08C, UncorrectedColor = 0xFFFFFF };
uint8_t scale8(uint8_t i, uint8_t scale) { return ((uint16_t)i * (1 + (uint16_t)scale)) >> 8; }
uint8_t scale8_video(uint8_t i, uint8_t scale) { return (((int)i * (int)scale) >> 8) + ((i && scale) ? 1 : 0); }
uint8_t qadd8(uint8_t a, uint8_t b) { unsigned int t = a + b; return t > 255 ? 255 : t; }
uint8_t qsub8(uint8_t a, uint8_t b) { return a > b ? a - b : 0; }
uint8_t random8() { return random(256); }
uint8_t random8(uint8_t lim) { return random(lim); }
uint8_t random8(uint8_t min, uint8_t lim) { return random(min, lim); }
uint16_t random16() { return random(65536L); }
uint16_t random16(uint16_t lim) { return random(lim); }
uint8_t sin8(uint8_t x) { return __sine(x); }
uint8_t cos8(uint8_t x) { return __sine(x + 64); }
uint16_t beat16(uint16_t bpm, uint32_t base = 0) { return ((millis() - base) * bpm * 280) >> 8; }
uint8_t beat8(uint16_t bpm, uint32_t base = 0) { return beat16(bpm, base) >> 8; }
uint8_t beatsin8(uint16_t bpm, uint8_t low = 0, uint8_t high = 255, uint32_t base = 0, uint8_t phase = 0) { return low + scale8(__sine(beat8(bpm, base) + phase), high - low); }
uint16_t beatsin16(uint16_t bpm, uint16_t low = 0, uint16_t high = 65535, uint32_t base = 0, uint16_t phase = 0) { return low + (((uint32_t)__sine((beat16(bpm, base) + phase) >> 8) * 257 * (uint32_t)(high - low)) >> 16); }
struct CHSV { uint8_t hue, sat, val; CHSV() {} CHSV(uint8_t h, uint8_t s, uint8_t v) { hue = h; sat = s; val = v; } };
struct CRGB {
  uint8_t r, g, b;
  enum { Black = 0x000000, White = 0xFFFFFF, Red = 0xFF0000, Green = 0x008000, Lime = 0x00FF00, Blue = 0x0000FF, Yellow = 0xFFFF00, Cyan = 0x00FFFF, Aqua = 0x00FFFF, Magenta = 0xFF00FF, Fuchsia = 0xFF00FF, Orange = 0xFFA500, OrangeRed = 0xFF4500, Purple = 0x800080,
    Violet = 0xEE82EE, Pink = 0xFFC0CB, DeepPink = 0xFF1493, HotPink = 0xFF69B4, Gold = 0xFFD700, Gray = 0x808080, Grey = 0x808080, Silver = 0xC0C0C0, Brown = 0xA52A2A, Navy = 0x000080, Teal = 0x008080, Turquoise = 0x40E0D0, SkyBlue = 0x87CEEB, DeepSkyBlue = 0x00BFFF,
    DarkBlue = 0x00008B, DarkGreen = 0x006400, DarkRed = 0x8B0000, DarkOrange = 0xFF8C00, Indigo = 0x4B0082, Maroon = 0x800000, Olive = 0x808000, Crimson = 0xDC143C, Coral = 0xFF7F50, Salmon = 0xFA8072, ForestGreen = 0x228B22, SeaGreen = 0x2E8B57, FairyLight = 0xFFE42D };
  CRGB() {}
  CRGB(uint8_t red, uint8_t green, uint8_t blue) { r = red; g = green; b = blue; }
  CRGB(uint32_t c) { r = c >> 16; g = c >> 8; b = c; }
  CRGB(const CHSV &c) { setHSV(c.hue, c.sat, c.val); }
  CRGB &setRGB(uint8_t red, uint8_t green, uint8_t blue) { r = red; g = green; b = blue; return *this; }
  CRGB &setHSV(uint8_t h, uint8_t s, uint8_t v) {
    uint8_t f = (h & 31) * 8, third = f / 3, two = f * 2 / 3;
    switch (h >> 5) {
      case 0: r = 255 - third; g = third; b = 0; break;
      case 1: r = 171; g = 85 + third; b = 0; break;
      case 2: r = 171 - two; g = 170 + third; b = 0; break;
      case 3: r = 0; g = 255 - third; b = third; break;
      case 4: r = 0; g = 171 - two; b = 85 + two; break;
      case 5: r = third; g = 0; b = 255 - third; break;
      case 6: r = 85 + third; g = 0; b = 171 - third; break;
      default: r = 170 + third; g = 0; b = 85 - third;
    }
    if (s != 255) { uint8_t w = 255 - s; w = scale8_video(w, w); uint8_t k = 255 - w; r = scale8(r, k) + w; g = scale8(g, k) + w; b = scale8(b, k) + w; }
    if (v != 255) { v = scale8_video(v, v); r = scale8(r, v); g = scale8(g, v); b = scale8(b, v); }
    return *this;
  }
  CRGB &operator=(uint32_t c) { r = c >> 16; g = c >> 8; b = c; return *this; }
  CRGB &operator=(const CHSV &c) { return setHSV(c.hue, c.sat, c.val); }
  CRGB &operator+=(const CRGB &o) { r = qadd8(r, o.r); g = qadd8(g, o.g); b = qadd8(b, o.b); return *this; }
  CRGB &operator-=(const CRGB &o) { r = qsub8(r, o.r); g = qsub8(g, o.g); b = qsub8(b, o.b); return *this; }
  CRGB &operator|=(const CRGB &o) { if (o.r > r) r = o.r; if (o.g > g) g = o.g; if (o.b > b) b = o.b; return *this; }
  CRGB &nscale8(uint8_t k) { r = scale8(r, k); g = scale8(g, k); b = scale8(b, k); return *this; }
  CRGB &fadeToBlackBy(uint8_t k) { return nscale8(255 - k); }
  CRGB &operator%=(uint8_t k) { r = scale8_video(r, k); g = scale8_video(g, k); b = scale8_video(b, k); return *this; }
  operator bool() const { return r || g || b; }
  uint8_t getAverageLight() const { return (r + g + b) / 3; }
};
bool operator==(const CRGB &a, const CRGB &b) { return a.r == b.r && a.g == b.g && a.b == b.b; }
bool operator!=(const CRGB &a, const CRGB &b) { return !(a == b); }
CRGB operator+(const CRGB &a, const CRGB &b) { CRGB c = a; c += b; return c; }
CRGB blend(const CRGB &a, const CRGB &b, uint8_t k) { return CRGB((uint8_t)(a.r + (((int)b.r - a.r) * k) / 255), (uint8_t)(a.g + (((int)b.g - a.g) * k) / 255), (uint8_t)(a.b + (((int)b.b - a.b) * k) / 255)); }
void fill_solid(CRGB *leds, int n, const CRGB &c) { for (int i = 0; i < n; i++) leds[i] = c; }
void fill_rainbow(CRGB *leds, int n, uint8_t hue, uint8_t delta = 5) { for (int i = 0; i < n; i++) { leds[i].setHSV(hue, 240, 255); hue += delta; } }
void fill_gradient_RGB(CRGB *leds, int n, const CRGB &a, const CRGB &b) { for (int i = 0; i < n; i++) leds[i] = blend(a, b, n > 1 ? i * 255L / (n - 1) : 0); }
void nscale8(CRGB *leds, int n, uint8_t k) { for (int i = 0; i < n; i++) leds[i].nscale8(k); }
void fadeToBlackBy(CRGB *leds, int n, uint8_t k) { nscale8(leds, n, 255 - k); }
class CFastLED {
  CRGB *_l[4]; int _n[4]; int _pin[4]; int _o[4]; int _k = 0; uint8_t _b = 255;
  void __show(int pin, const uint8_t *leds, int n, int order, int bright);
public:
  CFastLED &addLeds(int chip, int pin, int order, CRGB *leds, int n) { if (_k < 4) { _l[_k] = leds; _n[_k] = n; _pin[_k] = pin; _o[_k] = order; _k++; pinMode(pin, OUTPUT); } return *this; }
  CFastLED &addLeds(int chip, int pin, CRGB *leds, int n) { return addLeds(chip, pin, chip == NEOPIXEL ? GRB : RGB, leds, n); }
  CFastLED &setCorrection(uint32_t c) { return *this; }
  CFastLED &setTemperature(uint32_t c) { return *this; }
  CFastLED &setDither(uint8_t mode = 1) { return *this; }
  void setMaxPowerInVoltsAndMilliamps(uint8_t volts, uint32_t mA) {}
  void setBrightness(uint8_t b) { _b = b; }
  uint8_t getBrightness() { return _b; }
  void show() { show(_b); }
  void show(uint8_t b) { for (int i = 0; i < _k; i++) __show(_pin[i], (const uint8_t *)_l[i], _n[i], _o[i], b); }
  void clear(bool write = false) { for (int i = 0; i < _k; i++) memset(_l[i], 0, _n[i] * 3); if (write) show(); }
  void delay(unsigned long ms) { show(); __usleep(ms * 1000); }
  int size() { return _k ? _n[0] : 0; }
  CRGB *leds() { return _l[0]; }
};
CFastLED FastLED;
#define EVERY_N_MILLISECONDS(n) for (static unsigned long __t = 0; millis() - __t >= (n); __t = millis())
#define EVERY_N_MILLIS(n) EVERY_N_MILLISECONDS(n)
#define EVERY_N_SECONDS(n) EVERY_N_MILLISECONDS((n) * 1000UL)
`;
export const SHOW_LIBS: Record<string, string> = { 'LiquidCrystal_I2C.h': LCD, 'TM1637Display.h': TM, 'Adafruit_NeoPixel.h': NEO, 'FastLED.h': FAST };

/** Ruban dont l'entrée est raccordée à la broche. */
function strip(m: M, pin: number): Part | undefined {
  const p = m.host.near(pin, 'el-neo'), l = m.host.label(pin);
  if (!p) m.hint(`Aucun ruban de LED n’est raccordé à la broche ${l}`);
  else if (p.n !== 'DIN') m.hint(`La broche ${l} est raccordée à ${p.n} de ${p.tag} : les couleurs entrent par DIN`);
  else if (!p.on) m.hint(`${p.tag} n’est pas alimenté`);
  else return p;
  return undefined;
}
/** Envoie les couleurs à un ruban WS2812B, qui attend le vert, le rouge puis le bleu. */
function send(m: M, pin: number, n: number, at: (i: number) => [number, number, number]) {
  const p = strip(m, pin), hex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  m.sleep(30 * n + 50);
  if (p) m.host.show(p.id, { k: 'leds', rgb: Array.from({ length: Math.min(n, 300) }, (_, i) => { const [g, r, b] = at(i); return `#${hex(r)}${hex(g)}${hex(b)}`; }) });
}
export const SHOW_NATIVES: Record<string, Fn> = {
  'LiquidCrystal_I2C.__open': (m, s, i) => {
    const h = lcdOf(m, s[i]);
    m.host.route(s[i], (q, t) => {
      if (/[\xc2-\xf4][\x80-\xbf]/.test(t)) q.hint('Un écran LCD ne connaît pas les lettres accentuées, et affiche d’autres signes à la place : écrivez le texte sans accents, et (char)223 pour le signe °');
      for (const c of t) h.data(c.charCodeAt(0));
      if (h.astray) q.hint('Après createChar(), l’écran attend encore un dessin : ce texte ne s’affiche pas. Placez d’abord le curseur avec setCursor()');
      q.sleep(BYTE * t.length);
      h.show(q);
    });
  },
  'LiquidCrystal_I2C.__begin': (m, s, i) => {
    const h = lcdOf(m, s[i]), bus = busOf(m, s[i + 1]);
    if (!bus.on) { [bus.sda, bus.scl] = m.host.spec.esp ? [8, 9] : [18, 19]; bus.on = true; }
    const p = answer(m, bus, s[i + 2], true);
    if (!p) silent(m, bus, s[i + 2]);
    h.part = p?.kind === 'ds-lcd' ? p.id : '';
    h.reset(s[i + 3], s[i + 4]);
    // Il faut 50 ms à l'écran pour démarrer, et une seconde de plus à la bibliothèque.
    m.sleep(1065000);
    h.show(m);
  },
  'LiquidCrystal_I2C.command': (m, s, i) => { const h = lcdOf(m, s[i]); h.command(s[i + 1]); m.sleep(BYTE); h.show(m); },
  'LiquidCrystal_I2C.__light': (m, s, i) => { const h = lcdOf(m, s[i]); h.light = !!s[i + 1]; m.sleep(200); h.show(m); },
  'TM1637Display.__send': (m, s, i) => {
    const [clk, dio, at, n, pos, bright] = s.slice(i + 1, i + 7) as number[], p = m.host.near(clk, 'ds-tm'), q = m.host.near(dio, 'ds-tm'), l = (x: number) => m.host.label(x);
    m.sleep(9000 + 2000 * n);
    if (!p || p.id !== q?.id) { m.hint(`Aucun afficheur à 4 chiffres n’est raccordé à ces broches : CLK va sur ${l(clk)}, et DIO sur ${l(dio)}`); return; }
    if (p.n !== 'CLK' || q.n !== 'DIO') { m.hint(`CLK et DIO de ${p.tag} sont inversés : CLK va sur ${l(clk)}, et DIO sur ${l(dio)}`); return; }
    if (!p.on) { m.hint(`${p.tag} n’est pas alimenté`); return; }
    if (!(bright & 8)) m.hint('L’afficheur reste éteint : appelez setBrightness(5) dans setup()');
    const segs = m.host.keep(`tm:${p.id}`, () => [0, 0, 0, 0]);
    for (let k = 0; k < n && pos + k < 4; k++) segs[pos + k] = m.mem[at + k];
    m.host.show(p.id, { k: 'digits', segs: [...segs], bright: bright & 8 ? (bright & 7) + 1 : 0 });
  },
  'Adafruit_NeoPixel.__show': (m, s, i) => { const at = s[i + 2], b = m.mem; send(m, s[i + 1], Math.floor((s[i + 3] * s[i + 4]) / 3), (k) => [b[at + 3 * k], b[at + 3 * k + 1], b[at + 3 * k + 2]]); },
  'CFastLED.__show': (m, s, i) => { const at = s[i + 2], o = s[i + 4], k = s[i + 5] / 255, b = m.mem; send(m, s[i + 1], s[i + 3], (j) => [6, 3, 0].map((d) => b[at + 3 * j + ((o >> d) & 3)] * k) as [number, number, number]); },
  __gamma: (_m, s, i) => Math.floor((s[i] / 255) ** 2.6 * 255 + 0.5),
  __sine: (_m, s, i) => Math.floor((Math.sin((s[i] / 128) * Math.PI) + 1) * 127.5 + 0.5),
};
