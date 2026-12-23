import { GFX_LIBS, GFX_NATIVES, fontHeader } from './gfx';
import { I2C_NATIVES, I2C_TEXT, type Fn } from './i2c';
import { KIT_LIBS, KIT_NATIVES } from './kit';
import { MOVE_LIBS, MOVE_NATIVES } from './move';
import { SENSE_LIBS, SENSE_NATIVES } from './sense';
import { SHOW_LIBS, SHOW_NATIVES } from './show';
import { dict } from './types';

/** Bibliothèques Arduino que la simulation connaît : fichier d'en-tête, et son texte dans la partie du C++ que l'application sait exécuter. */
const LIBS = dict<string>({
  'Wire.h': I2C_TEXT, ...MOVE_LIBS, ...GFX_LIBS, ...SHOW_LIBS, ...SENSE_LIBS, ...KIT_LIBS,
  'SPI.h': `
#define SPI_MODE0 0x00
#define SPI_MODE1 0x04
#define SPI_MODE2 0x08
#define SPI_MODE3 0x0C
#define SPI_CLOCK_DIV2 0x04
#define SPI_CLOCK_DIV4 0x00
#define SPI_CLOCK_DIV8 0x05
#define SPI_CLOCK_DIV16 0x01
class SPISettings { public: SPISettings() {} SPISettings(uint32_t clock, uint8_t bitOrder, uint8_t dataMode) {} };
class SPIClass {
public:
  int8_t __sck = SCK, __miso = MISO, __mosi = MOSI;
  SPIClass(int bus = 0) {}
#ifdef ESP32
  void begin(int8_t sck = -1, int8_t miso = -1, int8_t mosi = -1, int8_t ss = -1) { if (sck >= 0) __sck = sck; if (miso >= 0) __miso = miso; if (mosi >= 0) __mosi = mosi; }
#else
  void begin() { pinMode(SS, OUTPUT); pinMode(MOSI, OUTPUT); pinMode(SCK, OUTPUT); }
#endif
  void end() {}
  void beginTransaction(const SPISettings &settings) {}
  void endTransaction() {}
  uint8_t transfer(uint8_t data) { delayMicroseconds(2); return 0; }
  uint16_t transfer16(uint16_t data) { delayMicroseconds(4); return 0; }
  void transfer(void *buf, size_t count) { delayMicroseconds(2 * count); }
  void setBitOrder(uint8_t bitOrder) {}
  void setDataMode(uint8_t dataMode) {}
  void setClockDivider(uint8_t clockDiv) {}
  void setFrequency(uint32_t freq) {}
};
SPIClass SPI;
`,
});
let homes: Map<string, string> | undefined;
/** Bibliothèque qui apporte une classe, un type ou un objet. */
export function homeOf(n: string): string | undefined {
  if (!homes) {
    homes = new Map();
    for (const [f, t = ''] of Object.entries(LIBS)) if (!f.startsWith('__')) for (const m of t.matchAll(/^(?:class|struct) (\w+)\b(?! *;)|^(?!return|typedef|void)[A-Za-z_]\w* ([A-Z]\w*)(?:\(.*\))?;$|^typedef .*?\b(\w+)(?:\[\d+\])?;$/gm)) { const k = m[1] ?? m[2] ?? m[3]; if (!homes.has(k)) homes.set(k, f); }
  }
  return homes.get(n);
}
export const library = (name: string): string | undefined => LIBS[name] ?? fontHeader(name);
export const LIB_NAMES = Object.keys(LIBS);
export const LIB_NATIVES: Record<string, Fn> = { ...I2C_NATIVES, ...MOVE_NATIVES, ...GFX_NATIVES, ...SHOW_NATIVES, ...SENSE_NATIVES, ...KIT_NATIVES };
