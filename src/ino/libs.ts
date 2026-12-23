import { GFX_LIBS, GFX_NATIVES, fontHeader } from './gfx';
import { I2C_NATIVES, I2C_TEXT, type Fn } from './i2c';
import { MOVE_LIBS, MOVE_NATIVES } from './move';
import { SHOW_LIBS, SHOW_NATIVES } from './show';

/** Bibliothèques Arduino que la simulation connaît : fichier d'en-tête, et son texte dans la partie du C++ que l'application sait exécuter. */
const LIBS: Record<string, string> = {
  'Wire.h': I2C_TEXT, ...MOVE_LIBS, ...GFX_LIBS, ...SHOW_LIBS,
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
  SPIClass(int bus = 0) {}
#ifdef ESP32
  void begin(int8_t sck = -1, int8_t miso = -1, int8_t mosi = -1, int8_t ss = -1) {}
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
};
export const library = (name: string): string | undefined => LIBS[name] ?? fontHeader(name);
export const LIB_NAMES = Object.keys(LIBS);
export const LIB_NATIVES: Record<string, Fn> = { ...I2C_NATIVES, ...MOVE_NATIVES, ...GFX_NATIVES, ...SHOW_NATIVES };
