import { describe, expect, it } from 'vitest';
import { MODELS, type Model } from '../src/ino/board';
import { homeOf, LIB_NAMES, LIB_NATIVES, library } from '../src/ino/libs';
import { CORE_NATIVES } from '../src/ino/natives';
import { build } from '../src/ino/sketch';

const EMPTY = 'void setup() {}\nvoid loop() {}\n';
/** Bibliothèques réservées à une famille de cartes : leur refus est voulu. */
const ONLY: Record<string, 'avr' | 'esp'> = { 'TimerOne.h': 'avr', 'MsTimer2.h': 'avr', 'avr/wdt.h': 'avr', 'Preferences.h': 'esp', 'Ticker.h': 'esp', 'ESP32Servo.h': 'esp' };

describe('texte des bibliothèques', () => {
  // Toutes les fonctions sont traduites, même celles dont le croquis ne se sert pas : une faute dans l'une d'elles se verrait ici.
  it.each(Object.keys(MODELS) as Model[])('se traduit en entier pour %s', (model) => {
    const bad: string[] = [];
    for (const n of [undefined, ...LIB_NAMES, 'Fonts/FreeMono9pt7b.h']) {
      const only = n && ONLY[n], no = only && (only === 'esp') !== MODELS[model].esp;
      const r = build(`${n ? `#include <${n}>\n` : ''}${EMPTY}`, model, true);
      if (no ? r.errors.length !== 1 || r.errors[0].line !== 1 : !r.code || r.errors.length || r.notes.length || r.missing.length) bad.push(`${n ?? 'aucune'} : ${JSON.stringify([...r.errors, ...r.notes].slice(0, 3))}`);
    }
    expect(bad.join('\n')).toBe('');
  });

  it('n’a pas de fonction interne inutile', () => {
    const text = LIB_NAMES.map((n) => library(n)).join('\n'), dead = Object.keys(LIB_NATIVES).filter((k) => { const n = /(?:.*\.)?([^.(]+)/.exec(k)![1]; return !new RegExp(`\\b${n.replace(/[~$]/g, '\\$&')}\\s*\\(`).test(text); });
    expect(dead).toEqual([]);
    expect(Object.keys(LIB_NATIVES).filter((k) => k in CORE_NATIVES)).toEqual([]);
  });

  it('dit d’où vient une classe oubliée', () => {
    for (const [n, h] of Object.entries({ Servo: 'Servo.h', LiquidCrystal_I2C: 'LiquidCrystal_I2C.h', DHT: 'DHT.h', DeviceAddress: 'DallasTemperature.h', Wire: 'Wire.h', SPI: 'SPI.h', EEPROM: 'EEPROM.h', IrReceiver: 'IRremote.h', Timer1: 'TimerOne.h', RTC_DS3231: 'RTClib.h', MFRC522: 'MFRC522.h', toString: undefined, constructor: undefined })) expect(homeOf(n), n).toBe(h);
  });
});

describe('messages d’un croquis', () => {
  const says = (text: string, model: Model = 'uno') => build(text, model).errors.map((e) => `${e.line} : ${e.msg}`);
  it('nomme la bibliothèque oubliée, la fonction remplacée, ou ce que l’application ne sait pas simuler', () => {
    expect(says(`Servo s;\n${EMPTY}`)).toEqual(['1 : « Servo » vient d’une bibliothèque : ajoutez #include <Servo.h> en haut du croquis']);
    expect(says('void setup() { EEPROM.write(0, 1); }\nvoid loop() {}')).toEqual(['1 : « EEPROM » vient d’une bibliothèque : ajoutez #include <EEPROM.h> en haut du croquis']);
    expect(says('void setup() { ledcSetup(0, 5000, 8); }\nvoid loop() {}', 'c3')[0]).toContain('écrivez ledcAttach(broche, fréquence, bits)');
    expect(says('void setup() { hw_timer_t *t = timerBegin(0, 80, true); }\nvoid loop() {}', 's3')[0]).toContain('« timerBegin » a changé avec la version 3');
    expect(says('void setup() { TCCR1A = 0; }\nvoid loop() {}')[0]).toContain('ne sait pas le simuler');
    expect(says('void setup() { digitalwrite(3, HIGH); }\nvoid loop() {}')).toEqual(['1 : La fonction « digitalwrite » n’existe pas. Vouliez-vous écrire « digitalWrite » ?']);
    const r = build(`#include <WiFi.h>\nWiFiClient c;\n${EMPTY}`, 's3');
    expect(r.missing).toEqual([{ name: 'WiFi.h', line: 1 }]);
    expect(says(`#include <Truc.h>\nTruc t;\n${EMPTY}`)[0]).toContain('vient peut-être de « Truc.h »');
  });
});
