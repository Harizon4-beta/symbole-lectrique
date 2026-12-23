/*
 * Fonctions et classes présentes dans tout croquis, écrites en C++ comme sur la carte. Une fonction sans corps est réalisée en TypeScript
 * (natives.ts). Les noms qui commencent par deux soulignés sont internes.
 */
const TYPES = `
typedef signed char int8_t; typedef unsigned char uint8_t; typedef long int32_t; typedef unsigned long uint32_t; typedef long long int64_t; typedef unsigned long long uint64_t;
#ifdef ESP32
typedef short int16_t; typedef unsigned short uint16_t;
#else
typedef int int16_t; typedef unsigned int uint16_t;
#endif
typedef unsigned int size_t; typedef int ssize_t; typedef int intptr_t; typedef unsigned int uintptr_t; typedef int ptrdiff_t;
typedef int8_t int_least8_t; typedef uint8_t uint_least8_t; typedef int8_t int_fast8_t; typedef uint8_t uint_fast8_t;
typedef bool boolean; typedef uint8_t byte; typedef unsigned int word;
#define INT8_MAX 127
#define INT8_MIN (-128)
#define UINT8_MAX 255
#define INT16_MAX 32767
#define INT16_MIN (-32767 - 1)
#define UINT16_MAX 65535U
#define INT32_MAX 2147483647L
#define INT32_MIN (-2147483647L - 1L)
#define UINT32_MAX 4294967295UL
#ifdef ESP32
#define INT_MAX 2147483647
#define UINT_MAX 4294967295U
#else
#define INT_MAX 32767
#define UINT_MAX 65535U
#endif
#define INT_MIN (-INT_MAX - 1)
#define LONG_MAX 2147483647L
#define LONG_MIN (-2147483647L - 1L)
#define ULONG_MAX 4294967295UL
#define RAND_MAX INT_MAX
#define NAN __nan()
#define INFINITY __inf()
`;
const DEFS = `
#define HIGH 0x1
#define LOW 0x0
#define PI 3.1415926535897932384626433832795
#define HALF_PI 1.5707963267948966192313216916398
#define TWO_PI 6.283185307179586476925286766559
#define DEG_TO_RAD 0.017453292519943295769236907684886
#define RAD_TO_DEG 57.295779513082320876798154814105
#define EULER 2.718281828459045235360287471352
#define M_PI 3.14159265358979323846
#define M_PI_2 1.57079632679489661923
#define M_E 2.7182818284590452354
#define LSBFIRST 0
#define MSBFIRST 1
#define DEC 10
#define HEX 16
#define OCT 8
#define BIN 2
#define constrain(amt,low,high) ((amt)<(low)?(low):((amt)>(high)?(high):(amt)))
#define radians(deg) ((deg)*DEG_TO_RAD)
#define degrees(rad) ((rad)*RAD_TO_DEG)
#define sq(x) ((x)*(x))
#define interrupts() __mask(false)
#define noInterrupts() __mask(true)
#define sei() __mask(false)
#define cli() __mask(true)
#define lowByte(w) ((uint8_t)((w) & 0xff))
#define highByte(w) ((uint8_t)((w) >> 8))
#define bitRead(value, bit) (((value) >> (bit)) & 0x01)
#define bitSet(value, bit) ((value) |= (1UL << (bit)))
#define bitClear(value, bit) ((value) &= ~(1UL << (bit)))
#define bitToggle(value, bit) ((value) ^= (1UL << (bit)))
#define bitWrite(value, bit, bitvalue) ((bitvalue) ? bitSet(value, bit) : bitClear(value, bit))
#define bit(b) (1UL << (b))
#define _BV(b) (1UL << (b))
#define word(...) makeWord(__VA_ARGS__)
#define F(s) ((const __FlashStringHelper *)(__progmem s))
#define PSTR(s) (__progmem s)
#define PGM_P const char *
#define pgm_read_byte(p) (*(const uint8_t *)(p))
#define pgm_read_word(p) (*(const uint16_t *)(p))
#define pgm_read_dword(p) (*(const uint32_t *)(p))
#define pgm_read_float(p) (*(const float *)(p))
#define pgm_read_ptr(p) (*(void * const *)(p))
#define pgm_read_byte_near(p) pgm_read_byte(p)
#define pgm_read_word_near(p) pgm_read_word(p)
#define SERIAL_8N1 0x06
#define SERIAL_8E1 0x26
#define SERIAL_8O1 0x36
#define SERIAL_8N2 0x0E
#define SERIAL_7E1 0x24
#define IRAM_ATTR
#define ICACHE_RAM_ATTR
#define DRAM_ATTR
#define RTC_DATA_ATTR
#define ARDUINO 10819
#define assert(x)
#ifdef ESP32
#define INPUT 0x01
#define OUTPUT 0x03
#define PULLUP 0x04
#define INPUT_PULLUP 0x05
#define PULLDOWN 0x08
#define INPUT_PULLDOWN 0x09
#define OUTPUT_OPEN_DRAIN 0x13
#define RISING 0x01
#define FALLING 0x02
#define CHANGE 0x03
#define NOT_AN_INTERRUPT -1
#define digitalPinToInterrupt(p) (p)
#define digitalPinHasPWM(p) true
#define portTICK_PERIOD_MS 1
#define portMAX_DELAY 0xffffffffUL
#define pdMS_TO_TICKS(ms) (ms)
#else
#define INPUT 0x0
#define OUTPUT 0x1
#define INPUT_PULLUP 0x2
#define CHANGE 1
#define FALLING 2
#define RISING 3
#define DEFAULT 1
#define EXTERNAL 0
#define INTERNAL 3
#define F_CPU 16000000L
#define LED_BUILTIN 13
#define NUM_DIGITAL_PINS 20
#define NOT_AN_INTERRUPT -1
#define digitalPinToInterrupt(p) ((p) == 2 ? 0 : ((p) == 3 ? 1 : NOT_AN_INTERRUPT))
#define digitalPinHasPWM(p) ((p) == 3 || (p) == 5 || (p) == 6 || (p) == 9 || (p) == 10 || (p) == 11)
#define min(a,b) ((a)<(b)?(a):(b))
#define max(a,b) ((a)>(b)?(a):(b))
#define abs(x) ((x)>0?(x):-(x))
#define round(x) ((x)>=0?(long)((x)+0.5):(long)((x)-0.5))
#endif
`;
const BASE = `
#ifdef ESP32
uint16_t analogRead(uint8_t pin);
uint32_t analogReadMilliVolts(uint8_t pin);
void analogReadResolution(uint8_t bits);
void analogWriteResolution(uint8_t pin, uint8_t bits);
void analogWriteFrequency(uint8_t pin, uint32_t freq);
bool ledcAttach(uint8_t pin, uint32_t freq, uint8_t resolution);
bool ledcAttachChannel(uint8_t pin, uint32_t freq, uint8_t resolution, uint8_t channel) { return ledcAttach(pin, freq, resolution); }
bool ledcWrite(uint8_t pin, uint32_t duty);
uint32_t ledcRead(uint8_t pin);
uint32_t ledcWriteTone(uint8_t pin, uint32_t freq);
bool ledcDetach(uint8_t pin);
void rgbLedWrite(uint8_t pin, uint8_t red, uint8_t green, uint8_t blue);
void neopixelWrite(uint8_t pin, uint8_t red, uint8_t green, uint8_t blue) { rgbLedWrite(pin, red, green, blue); }
int64_t esp_timer_get_time();
uint32_t esp_random();
float temperatureRead() { return 42.0f; }
void vTaskDelay(uint32_t ticks);
#else
int analogRead(uint8_t pin);
void analogReference(uint8_t mode) {}
#endif
void pinMode(uint8_t pin, uint8_t mode);
void digitalWrite(uint8_t pin, uint8_t value);
int digitalRead(uint8_t pin);
void analogWrite(uint8_t pin, int value);
unsigned long millis();
unsigned long micros();
void delay(unsigned long ms);
void delayMicroseconds(unsigned int us);
void __usleep(unsigned long us);
void yield() {}
unsigned long pulseIn(uint8_t pin, uint8_t state, unsigned long timeout = 1000000L);
unsigned long pulseInLong(uint8_t pin, uint8_t state, unsigned long timeout = 1000000L) { return pulseIn(pin, state, timeout); }
void tone(uint8_t pin, unsigned int frequency, unsigned long duration = 0);
void noTone(uint8_t pin);
void attachInterrupt(uint8_t interrupt, void (*function)(), int mode);
void detachInterrupt(uint8_t interrupt);
void __mask(bool on);
bool __serialHas();
void shiftOut(uint8_t dataPin, uint8_t clockPin, uint8_t bitOrder, uint8_t value) {
  for (uint8_t i = 0; i < 8; i++) { digitalWrite(dataPin, bitOrder == LSBFIRST ? (value >> i) & 1 : (value >> (7 - i)) & 1); digitalWrite(clockPin, HIGH); digitalWrite(clockPin, LOW); }
}
uint8_t shiftIn(uint8_t dataPin, uint8_t clockPin, uint8_t bitOrder) {
  uint8_t v = 0;
  for (uint8_t i = 0; i < 8; i++) { digitalWrite(clockPin, HIGH); if (digitalRead(dataPin)) v |= 1 << (bitOrder == LSBFIRST ? i : 7 - i); digitalWrite(clockPin, LOW); }
  return v;
}
long random(long max);
long random(long min, long max) { return min >= max ? min : random(max - min) + min; }
void randomSeed(unsigned long seed);
int rand();
void srand(unsigned int seed);
#ifdef ESP32
long map(long x, long in_min, long in_max, long out_min, long out_max) { return in_max == in_min ? -1 : (x - in_min) * (out_max - out_min) / (in_max - in_min) + out_min; }
#else
long map(long x, long in_min, long in_max, long out_min, long out_max) { return (x - in_min) * (out_max - out_min) / (in_max - in_min) + out_min; }
#endif
uint16_t makeWord(uint16_t w) { return w; }
uint16_t makeWord(uint8_t h, uint8_t l) { return (h << 8) | l; }

double __nan(); double __inf();
#define __M1(f) double f(double x);
__M1(sin) __M1(cos) __M1(tan) __M1(asin) __M1(acos) __M1(atan) __M1(sinh) __M1(cosh) __M1(tanh) __M1(exp) __M1(log) __M1(log10) __M1(log2) __M1(sqrt) __M1(cbrt) __M1(floor) __M1(ceil) __M1(trunc) __M1(fabs)
double pow(double x, double y); double atan2(double y, double x); double fmod(double x, double y); double hypot(double x, double y); double fmin(double x, double y); double fmax(double x, double y);
double ldexp(double x, int e) { return x * pow(2, e); }
double square(double x) { return x * x; }
long lround(double x); long lrint(double x);
bool isnan(double x); bool isinf(double x); bool isfinite(double x) { return !isnan(x) && !isinf(x); }
#ifdef ESP32
#define __M2(N) float N(float x); float N##f(float x) { return N(x); }
__M2(sin) __M2(cos) __M2(tan) __M2(asin) __M2(acos) __M2(atan) __M2(exp) __M2(log) __M2(log10) __M2(sqrt) __M2(cbrt) __M2(floor) __M2(ceil) __M2(trunc) __M2(fabs)
double pow(float x, int y) { return pow((double)x, (double)y); }
double pow(int x, float y) { return pow((double)x, (double)y); }
float pow(float x, float y); float powf(float x, float y) { return pow(x, y); }
float atan2(float y, float x); float atan2f(float y, float x) { return atan2(y, x); }
float fmod(float x, float y); float fmodf(float x, float y) { return fmod(x, y); }
double round(double x); float round(float x); float roundf(float x) { return round(x); }
double round(int x) { return x; }
double round(long x) { return x; }
int abs(int x) { return x < 0 ? -x : x; }
long abs(long x) { return x < 0 ? -x : x; }
long long abs(long long x) { return x < 0 ? -x : x; }
double abs(double x) { return fabs(x); }
float abs(float x) { return fabs(x); }
#else
#define sinf sin
#define cosf cos
#define tanf tan
#define asinf asin
#define acosf acos
#define atanf atan
#define atan2f atan2
#define sqrtf sqrt
#define powf pow
#define fabsf fabs
#define floorf floor
#define ceilf ceil
#define truncf trunc
#define fmodf fmod
#define expf exp
#define logf log
#define log10f log10
#define hypotf hypot
#define roundf round
#endif
long labs(long x) { return x < 0 ? -x : x; }

bool isDigit(int c) { return c >= '0' && c <= '9'; }
bool isUpperCase(int c) { return c >= 'A' && c <= 'Z'; }
bool isLowerCase(int c) { return c >= 'a' && c <= 'z'; }
bool isAlpha(int c) { return isUpperCase(c) || isLowerCase(c); }
bool isAlphaNumeric(int c) { return isAlpha(c) || isDigit(c); }
bool isHexadecimalDigit(int c) { return isDigit(c) || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F'); }
bool isSpace(int c) { return c == ' ' || (c >= 9 && c <= 13); }
bool isWhitespace(int c) { return c == ' ' || c == '\\t'; }
bool isControl(int c) { return (c >= 0 && c < 32) || c == 127; }
bool isPrintable(int c) { return c >= 32 && c < 127; }
bool isGraph(int c) { return c > 32 && c < 127; }
bool isPunct(int c) { return isGraph(c) && !isAlphaNumeric(c); }
bool isAscii(int c) { return c >= 0 && c < 128; }
int toAscii(int c) { return c & 0x7f; }
int toLowerCase(int c) { return isUpperCase(c) ? c + 32 : c; }
int toUpperCase(int c) { return isLowerCase(c) ? c - 32 : c; }
int isdigit(int c) { return isDigit(c); }
int isalpha(int c) { return isAlpha(c); }
int isalnum(int c) { return isAlphaNumeric(c); }
int isspace(int c) { return isSpace(c); }
int isupper(int c) { return isUpperCase(c); }
int islower(int c) { return isLowerCase(c); }
int isxdigit(int c) { return isHexadecimalDigit(c); }
int isprint(int c) { return isPrintable(c); }
int ispunct(int c) { return isPunct(c); }
int tolower(int c) { return toLowerCase(c); }
int toupper(int c) { return toUpperCase(c); }

void *malloc(size_t n); void free(void *p); void *realloc(void *p, size_t n);
void *calloc(size_t n, size_t size) { void *p = malloc(n * size); if (p) memset(p, 0, n * size); return p; }
void *memset(void *p, int v, size_t n); void *memcpy(void *to, const void *from, size_t n); int memcmp(const void *a, const void *b, size_t n);
void *memmove(void *to, const void *from, size_t n) { return memcpy(to, from, n); }
size_t strlen(const char *s); int strcmp(const char *a, const char *b); int strncmp(const char *a, const char *b, size_t n); int strcasecmp(const char *a, const char *b); int strncasecmp(const char *a, const char *b, size_t n);
char *strcpy(char *to, const char *from); char *strncpy(char *to, const char *from, size_t n); char *strcat(char *to, const char *from); char *strncat(char *to, const char *from, size_t n);
char *strchr(const char *s, int c); char *strrchr(const char *s, int c); char *strstr(const char *s, const char *what); char *strpbrk(const char *s, const char *set); size_t strspn(const char *s, const char *set); size_t strcspn(const char *s, const char *set);
char *strtok_r(char *s, const char *sep, char **last) {
  if (!s) s = *last;
  if (!s) return NULL;
  s += strspn(s, sep);
  if (!*s) { *last = NULL; return NULL; }
  char *e = s + strcspn(s, sep);
  if (*e) { *e = 0; *last = e + 1; } else *last = NULL;
  return s;
}
char *__tok;
char *strtok(char *s, const char *sep) { return strtok_r(s, sep, &__tok); }
char *strdup(const char *s) { char *p = (char *)malloc(strlen(s) + 1); if (p) strcpy(p, s); return p; }
int atoi(const char *s); long atol(const char *s); double atof(const char *s);
long strtol(const char *s, char **end, int base); unsigned long strtoul(const char *s, char **end, int base); double strtod(const char *s, char **end);
char *ltoa(long v, char *s, int base); char *ultoa(unsigned long v, char *s, int base); char *itoa(int v, char *s, int base); char *utoa(unsigned int v, char *s, int base) { return ultoa(v, s, base); }
#ifdef ESP32
char *dtostrf(double v, signed int width, unsigned int prec, char *s);
#else
char *dtostrf(double v, signed char width, unsigned char prec, char *s);
#endif
int sprintf(char *s, const char *format, ...); int snprintf(char *s, size_t n, const char *format, ...); int sscanf(const char *s, const char *format, ...);
#define sprintf_P sprintf
#define snprintf_P snprintf
#define strcpy_P strcpy
#define strncpy_P strncpy
#define strcat_P strcat
#define strcmp_P strcmp
#define strlen_P strlen
#define memcpy_P memcpy
int __heap_start, __bss_end;
void *__brkval;
`;
const TEXT = `
class __FlashStringHelper;
class String {
  unsigned long h;
#ifdef ESP32
  unsigned long __pad[3];
#else
  unsigned int __pad;
#endif
public:
  void __str(const char *s); void __chr(char c); void __int(long n, int base); void __uns(unsigned long n, int base); void __flt(double v, int prec); void __sub(const String &s, unsigned int a, unsigned int b);
  String(const char *s = "") { __str(s); }
  String(const __FlashStringHelper *s) { __str((const char *)s); }
  explicit String(char c) { __chr(c); }
  explicit String(unsigned char n, unsigned char base = 10) { __uns(n, base); }
  explicit String(int n, unsigned char base = 10) { if (base == 10) __int(n, 10); else __uns((unsigned int)n, base); }
  explicit String(unsigned int n, unsigned char base = 10) { __uns(n, base); }
  explicit String(long n, unsigned char base = 10) { __int(n, base); }
  explicit String(unsigned long n, unsigned char base = 10) { __uns(n, base); }
  explicit String(float v, unsigned int prec = 2) { __flt(v, prec); }
  explicit String(double v, unsigned int prec = 2) { __flt(v, prec); }
#ifdef ESP32
  void __ll(long long n, int base); void __ull(unsigned long long n, int base);
  String(const char *s, unsigned int length) { String t(s); __sub(t, 0, length); }
  explicit String(long long n, unsigned char base = 10) { __ll(n, base); }
  explicit String(unsigned long long n, unsigned char base = 10) { __ull(n, base); }
  bool isEmpty() const { return length() == 0; }
  void clear() { h = 0; }
  bool concat(long long n) { return concat(String(n)); }
  bool concat(unsigned long long n) { return concat(String(n)); }
#endif
  explicit operator bool() const { return true; }
  bool reserve(unsigned int size) { return true; }
  unsigned int length() const;
  bool concat(const String &s);
#define __CAT(T) bool concat(T v) { return concat(String(v)); }
#define __EACH(M) M(const char *) M(const __FlashStringHelper *) M(char) M(unsigned char) M(int) M(unsigned int) M(long) M(unsigned long) M(float) M(double)
  __EACH(__CAT)
#define __ADD(T) String &operator+=(T v) { concat(v); return *this; }
  __EACH(__ADD) __ADD(const String &)
#ifdef ESP32
  __ADD(long long) __ADD(unsigned long long)
#endif
  int compareTo(const String &s) const; bool equals(const String &s) const; bool equalsIgnoreCase(const String &s) const;
  bool equals(const char *s) const { return equals(String(s)); }
  bool operator==(const String &s) const { return equals(s); }
  bool operator==(const char *s) const { return equals(s); }
  bool operator!=(const String &s) const { return !equals(s); }
  bool operator!=(const char *s) const { return !equals(s); }
  bool operator<(const String &s) const { return compareTo(s) < 0; }
  bool operator>(const String &s) const { return compareTo(s) > 0; }
  bool operator<=(const String &s) const { return compareTo(s) <= 0; }
  bool operator>=(const String &s) const { return compareTo(s) >= 0; }
  bool startsWith(const String &prefix) const { return startsWith(prefix, 0); }
  bool startsWith(const String &prefix, unsigned int offset) const;
  bool endsWith(const String &suffix) const;
  char charAt(unsigned int index) const; void setCharAt(unsigned int index, char c);
  char operator[](unsigned int index) const { return charAt(index); }
  void getBytes(unsigned char *buf, unsigned int bufsize, unsigned int index = 0) const;
  void toCharArray(char *buf, unsigned int bufsize, unsigned int index = 0) const { getBytes((unsigned char *)buf, bufsize, index); }
  const char *c_str() const;
  int indexOf(char c, unsigned int from) const; int indexOf(const String &s, unsigned int from) const;
  int indexOf(char c) const { return indexOf(c, 0); }
  int indexOf(const String &s) const { return indexOf(s, 0); }
  int lastIndexOf(char c, unsigned int from) const; int lastIndexOf(const String &s, unsigned int from) const;
  int lastIndexOf(char c) const { return lastIndexOf(c, length() - 1); }
  int lastIndexOf(const String &s) const { return lastIndexOf(s, length() - s.length()); }
  String substring(unsigned int beginIndex) const { return substring(beginIndex, length()); }
  String substring(unsigned int beginIndex, unsigned int endIndex) const { String r; r.__sub(*this, beginIndex, endIndex); return r; }
  void replace(char find, char replace); void replace(const String &find, const String &replace);
  void remove(unsigned int index) { remove(index, (unsigned int)-1); }
  void remove(unsigned int index, unsigned int count); void toLowerCase(); void toUpperCase(); void trim();
  long toInt() const; double toDouble() const;
  float toFloat() const { return toDouble(); }
};
class StringSumHelper : public String {
public:
#define __SUM(T) StringSumHelper(T v) : String(v) {}
  __EACH(__SUM) __SUM(const String &)
#ifdef ESP32
  __SUM(long long) __SUM(unsigned long long)
#endif
};
#define __PLUS(T) StringSumHelper operator+(const StringSumHelper &a, T b) { StringSumHelper r(a); r.concat(b); return r; }
__EACH(__PLUS) __PLUS(const String &)
#ifdef ESP32
__PLUS(long long) __PLUS(unsigned long long)
#endif

class Print;
class Printable;
class Print {
public:
  size_t write(uint8_t c); size_t write(const char *s); size_t write(const uint8_t *b, size_t n);
  size_t write(const char *b, size_t n) { return write((const uint8_t *)b, n); }
  size_t write(int n) { return write((uint8_t)n); }
  size_t write(unsigned int n) { return write((uint8_t)n); }
  size_t write(long n) { return write((uint8_t)n); }
  size_t write(unsigned long n) { return write((uint8_t)n); }
  size_t __int(long n, int base); size_t __uns(unsigned long n, int base); size_t __flt(double v, int prec); size_t __txt(const String &s);
  size_t print(const __FlashStringHelper *s) { return write((const char *)s); }
  size_t print(const String &s) { return __txt(s); }
  size_t print(const char s[]) { return write(s); }
  size_t print(char c) { return write((uint8_t)c); }
  size_t print(unsigned char n, int base = DEC) { return __uns(n, base); }
  size_t print(int n, int base = DEC) { return __int(n, base); }
  size_t print(unsigned int n, int base = DEC) { return __uns(n, base); }
  size_t print(long n, int base = DEC) { return __int(n, base); }
  size_t print(unsigned long n, int base = DEC) { return __uns(n, base); }
  size_t print(double n, int digits = 2) { return __flt(n, digits); }
#ifdef ESP32
  size_t __ll(long long n, int base); size_t __ull(unsigned long long n, int base);
  size_t print(long long n, int base = DEC) { return __ll(n, base); }
  size_t print(unsigned long long n, int base = DEC) { return __ull(n, base); }
  size_t printf(const char *format, ...);
#endif
  size_t println() { return write("\\r\\n"); }
#define __LN(T) size_t println(T v) { size_t n = print(v); return n + println(); }
#define __LN2(T) size_t println(T v, int f) { size_t n = print(v, f); return n + println(); }
#define __NUMS(M) M(unsigned char) M(int) M(unsigned int) M(long) M(unsigned long) M(double)
  __LN(const __FlashStringHelper *) __LN(const String &) __LN(const char *) __LN(char) __NUMS(__LN) __NUMS(__LN2)
#ifdef ESP32
  __LN(long long) __LN(unsigned long long) __LN2(long long) __LN2(unsigned long long)
#endif
  void flush() {}
};
enum LookaheadMode { SKIP_ALL, SKIP_NONE, SKIP_WHITESPACE };
class Stream : public Print {
protected:
  unsigned long _timeout = 1000;
  int timedRead() { unsigned long t = millis(); do { int c = read(); if (c >= 0) return c; delayMicroseconds(50); } while (millis() - t < _timeout); return -1; }
  int timedPeek() { unsigned long t = millis(); do { int c = peek(); if (c >= 0) return c; delayMicroseconds(50); } while (millis() - t < _timeout); return -1; }
  int __digit(LookaheadMode look, bool point) {
    for (;;) {
      int c = timedPeek();
      if (c < 0 || c == '-' || (c >= '0' && c <= '9') || (point && c == '.')) return c;
      if (look == SKIP_NONE || (look == SKIP_WHITESPACE && c != ' ' && c != '\\t' && c != '\\r' && c != '\\n')) return -1;
      read();
    }
  }
public:
  int available(); int read(); int peek();
  void setTimeout(unsigned long timeout) { _timeout = timeout; }
  unsigned long getTimeout() { return _timeout; }
  long parseInt(LookaheadMode look = SKIP_ALL, char ignore = 1) {
    int c = __digit(look, false);
    bool neg = false; long v = 0;
    if (c < 0) return 0;
    do { if (c == '-') neg = true; else if (c != ignore) v = v * 10 + c - '0'; read(); c = timedPeek(); } while ((c >= '0' && c <= '9') || c == ignore);
    return neg ? -v : v;
  }
  float parseFloat(LookaheadMode look = SKIP_ALL, char ignore = 1) {
    int c = __digit(look, true);
    bool neg = false, point = false; long v = 0; float k = 1.0;
    if (c < 0) return 0;
    do { if (c == '-') neg = true; else if (c == '.') point = true; else if (c != ignore) { v = v * 10 + c - '0'; if (point) k *= 0.1; } read(); c = timedPeek(); } while ((c >= '0' && c <= '9') || (c == '.' && !point) || c == ignore);
    if (neg) v = -v;
    return point ? v * k : v;
  }
  size_t readBytes(char *buffer, size_t length) { size_t n = 0; while (n < length) { int c = timedRead(); if (c < 0) break; buffer[n++] = c; } return n; }
  size_t readBytes(uint8_t *buffer, size_t length) { return readBytes((char *)buffer, length); }
  size_t readBytesUntil(char terminator, char *buffer, size_t length) { size_t n = 0; while (n < length) { int c = timedRead(); if (c < 0 || c == terminator) break; buffer[n++] = c; } return n; }
  size_t readBytesUntil(char terminator, uint8_t *buffer, size_t length) { return readBytesUntil(terminator, (char *)buffer, length); }
  String readString() { String s; int c; while ((c = timedRead()) >= 0) s += (char)c; return s; }
  String readStringUntil(char terminator) { String s; int c; while ((c = timedRead()) >= 0 && c != terminator) s += (char)c; return s; }
  bool findUntil(const char *target, const char *terminator) {
    String w, a(target), b(terminator);
    for (;;) {
      int c = timedRead();
      if (c < 0) return false;
      w += (char)c;
      if (w.endsWith(a)) return true;
      if (b.length() && w.endsWith(b)) return false;
      if (w.length() > 120) w.remove(0, 60);
    }
  }
  bool find(const char *target) { return findUntil(target, ""); }
  bool find(char target) { char s[2] = { target, 0 }; return find(s); }
};
class HardwareSerial : public Stream {
public:
  void __open(int n);
  HardwareSerial(int n) { __open(n); }
  void begin(unsigned long baud); void end(); int availableForWrite(); void flush();
  void __pins(unsigned long baud, int rx, int tx);
  void begin(unsigned long baud, int config, int rx = -1, int tx = -1) { __pins(baud, rx, tx); }
  operator bool() { return true; }
#ifdef ESP32
  void setDebugOutput(bool on) {}
  void setTxTimeoutMs(uint32_t ms) {}
  size_t setRxBufferSize(size_t n) { return n; }
#endif
};
HardwareSerial Serial(0);
#ifdef ESP32
HardwareSerial Serial0(3), Serial1(1);
#ifdef ESP32S3
HardwareSerial Serial2(2);
#endif
class EspClass {
public:
  uint32_t getFreeHeap(); void restart();
  uint32_t getHeapSize() { return 327680; }
  uint32_t getCpuFreqMHz() { return __cpu; }
  const char *getChipModel() { return __chip; }
  uint64_t getEfuseMac() { return 0x24A1B2C3D4E5ULL; }
  const char *getSdkVersion() { return "v5"; }
};
EspClass ESP;
#endif
`;
/* Minuteries d'un ESP32, et registres des ports d'un ATmega328P : l'adresse d'un port n'existe pas, seule sa valeur se lit et s'écrit. */
const CHIP = `
#ifdef ESP32
#define ARDUINO_ISR_ATTR
#define portMUX_TYPE int
#define portMUX_INITIALIZER_UNLOCKED 0
#define portENTER_CRITICAL(m)
#define portEXIT_CRITICAL(m)
#define portENTER_CRITICAL_ISR(m)
#define portEXIT_CRITICAL_ISR(m)
#define portYIELD_FROM_ISR(...)
#define pdTRUE 1
#define pdFALSE 0
#define pdPASS 1
#define pdFAIL 0
typedef int BaseType_t; typedef unsigned int UBaseType_t; typedef uint32_t TickType_t;
typedef enum { ADC_0db, ADC_2_5db, ADC_6db, ADC_11db } adc_attenuation_t;
void analogSetAttenuation(adc_attenuation_t attenuation) {}
void analogSetPinAttenuation(uint8_t pin, adc_attenuation_t attenuation) {}
struct hw_timer_t { uint32_t hz; uint64_t from; uint64_t kept; uint64_t end; uint64_t times; void (*f)(void *); void *a; uint8_t id; bool run; bool rep; };
bool __used[4];
void __alarm(int id, void (*f)(void *), void *a, uint64_t first, uint64_t every, uint64_t times);
uint64_t timerRead(hw_timer_t *t) { if (!t->run) return t->kept; uint64_t n = (esp_timer_get_time() - t->from) * t->hz / 1000000ULL; return t->rep && t->end ? n % t->end : n; }
void __arm(hw_timer_t *t) { uint64_t c = timerRead(t); __alarm(t->id, t->run && t->end ? t->f : NULL, t->a, c < t->end ? (t->end - c) * 1000000ULL / t->hz : 0, t->end * 1000000ULL / t->hz, t->rep ? t->times : 1); }
hw_timer_t *timerBegin(uint32_t frequency) {
#ifdef ESP32C3
  int n = 2;
#else
  int n = 4;
#endif
  for (int i = 0; i < n; i++) if (!__used[i]) { __used[i] = true; hw_timer_t *t = new hw_timer_t(); t->id = i; t->hz = frequency; t->run = true; t->from = esp_timer_get_time(); return t; }
  return NULL;
}
void timerWrite(hw_timer_t *t, uint64_t val) { t->kept = val; t->from = esp_timer_get_time() - val * 1000000ULL / t->hz; __arm(t); }
void timerStop(hw_timer_t *t) { t->kept = timerRead(t); t->run = false; __arm(t); }
void timerStart(hw_timer_t *t) { if (!t->run) { t->run = true; timerWrite(t, t->kept); } }
void timerRestart(hw_timer_t *t) { timerWrite(t, 0); }
void timerAlarm(hw_timer_t *t, uint64_t alarm_value, bool autoreload, uint64_t reload_count) { t->end = alarm_value; t->rep = autoreload; t->times = reload_count; __arm(t); }
void timerAttachInterrupt(hw_timer_t *t, void (*userFunc)()) { t->f = (void (*)(void *))userFunc; t->a = NULL; __arm(t); }
void timerAttachInterruptArg(hw_timer_t *t, void (*userFunc)(void *), void *arg) { t->f = userFunc; t->a = arg; __arm(t); }
void timerDetachInterrupt(hw_timer_t *t) { t->f = NULL; __arm(t); }
void timerEnd(hw_timer_t *t) { timerDetachInterrupt(t); __used[t->id] = false; delete t; }
uint64_t timerReadMicros(hw_timer_t *t) { return timerRead(t) * 1000000ULL / t->hz; }
uint64_t timerReadMillis(hw_timer_t *t) { return timerRead(t) * 1000ULL / t->hz; }
double timerReadSeconds(hw_timer_t *t) { return (double)timerRead(t) / t->hz; }
uint32_t timerGetFrequency(hw_timer_t *t) { return t->hz; }
struct __Sem { int n; int max; };
typedef __Sem *SemaphoreHandle_t;
SemaphoreHandle_t xSemaphoreCreateCounting(int max, int n) { __Sem *s = new __Sem; s->n = n; s->max = max; return s; }
SemaphoreHandle_t xSemaphoreCreateBinary() { return xSemaphoreCreateCounting(1, 0); }
SemaphoreHandle_t xSemaphoreCreateMutex() { return xSemaphoreCreateCounting(1, 1); }
BaseType_t xSemaphoreTake(SemaphoreHandle_t s, TickType_t wait) { uint32_t t = millis(); while (!s->n) { if (millis() - t >= wait) return pdFALSE; vTaskDelay(1); } s->n--; return pdTRUE; }
BaseType_t xSemaphoreGive(SemaphoreHandle_t s) { if (s->n >= s->max) return pdFALSE; s->n++; return pdTRUE; }
#define xSemaphoreGiveFromISR(s, w) xSemaphoreGive(s)
#else
uint8_t __portGet(uint8_t r); void __portSet(uint8_t r, uint8_t v);
class __Port {
  uint8_t r;
public:
  __Port(uint8_t n) { r = n; }
  operator uint8_t() const { return __portGet(r); }
  __Port &operator=(uint8_t v) { __portSet(r, v); return *this; }
  __Port &operator=(const __Port &p) { __portSet(r, __portGet(p.r)); return *this; }
  __Port &operator|=(uint8_t v) { __portSet(r, __portGet(r) | v); return *this; }
  __Port &operator&=(uint8_t v) { __portSet(r, __portGet(r) & v); return *this; }
  __Port &operator^=(uint8_t v) { __portSet(r, __portGet(r) ^ v); return *this; }
};
#define PINB __Port(0)
#define DDRB __Port(1)
#define PORTB __Port(2)
#define PINC __Port(3)
#define DDRC __Port(4)
#define PORTC __Port(5)
#define PIND __Port(6)
#define DDRD __Port(7)
#define PORTD __Port(8)
${[...'BCD'].map((p) => Array.from({ length: p === 'B' ? 6 : p === 'C' ? 6 : 8 }, (_, k) => `#define P${p}${k} ${k}\n#define DD${p}${k} ${k}\n#define PORT${p}${k} ${k}\n#define PIN${p}${k} ${k}`).join('\n')).join('\n')}
#endif
`;
export const CORE = TYPES + DEFS + BASE + TEXT + CHIP;
/** Broches nommées, différentes sur chaque carte. */
export const PINS: Record<string, string> = {
  uno: 'static const uint8_t SS = 10, MOSI = 11, MISO = 12, SCK = 13, SDA = 18, SCL = 19, A0 = 14, A1 = 15, A2 = 16, A3 = 17, A4 = 18, A5 = 19, A6 = 20, A7 = 21;',
  c3: 'static const uint8_t TX = 21, RX = 20, SDA = 8, SCL = 9, SS = 7, MOSI = 6, MISO = 5, SCK = 4, A0 = 0, A1 = 1, A2 = 2, A3 = 3, A4 = 4, A5 = 5, LED_BUILTIN = 30, RGB_BUILTIN = 30;',
  s3: 'static const uint8_t TX = 43, RX = 44, SDA = 8, SCL = 9, SS = 10, MOSI = 11, MISO = 13, SCK = 12, A0 = 1, A1 = 2, A2 = 3, A3 = 4, A4 = 5, A5 = 6, A6 = 7, A7 = 8, A8 = 9, A9 = 10, A10 = 11, A11 = 12, A12 = 13, A13 = 14, A14 = 15, A15 = 16, A16 = 17, A17 = 18, A18 = 19, A19 = 20, LED_BUILTIN = 97, RGB_BUILTIN = 97;',
};
