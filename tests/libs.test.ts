import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bench } from './bench';
import { drawn } from './screen';

/*
 * Bibliothèques Arduino, essayées sur de vrais montages : pour chacun, le schéma, le croquis, et ce que l'on fait. « run » laisse passer le temps,
 * « tap », « hold », « free » et « key » touchent un appareil. Le résultat attendu est dans __snapshots__ : ce qu'écrit le croquis, puis les erreurs (!!),
 * les conseils (?), les écrans et les moteurs.
 */
type Act = ['run', number] | ['tap' | 'hold' | 'free', string] | ['key', string, string, number?];
const CASES: [name: string, parts: Parameters<typeof bench>[0], code: string, acts: Act[]][] = [
  ['Servo', { A1: ['mcu-uno', { D9: 'SIG', '5V': '+5V', GND: 'GND' }], M1: ['ac-servo', { SIG: 'SIG', 'V+': '+5V', GND: 'GND' }] }, `#include <Servo.h>
Servo s;
void setup() { Serial.begin(9600); Serial.println(s.attached()); s.attach(9); Serial.println(s.read()); s.write(30); Serial.println(s.read()); Serial.println(s.readMicroseconds()); }
void loop() { for (int a = 0; a <= 180; a += 45) { s.write(a); delay(500); } }`, [['run', 100], ['run', 500], ['run', 500], ['run', 500], ['run', 500], ['run', 500]]],
  ['Stepper', { A1: ['mcu-uno', { D8: 'i1', D9: 'i2', D10: 'i3', D11: 'i4', '5V': '+5V', GND: 'GND' }], M1: ['ac-28', { A: 'a', B: 'b', C: 'c', D: 'd', COM: 'v' }], U1: ['el-uln', { IN1: 'i1', IN2: 'i2', IN3: 'i3', IN4: 'i4', '−': 'GND', '+': '+5V', A: 'a', B: 'b', C: 'c', D: 'd', COM: 'v' }] }, `#include <Stepper.h>
Stepper m(2048, 8, 10, 9, 11);
void setup() { Serial.begin(9600); m.setSpeed(10); }
void loop() { Serial.println("tourne"); m.step(512); Serial.println("retour"); m.step(-512); delay(500); }`, [['run', 1000], ['run', 1200], ['run', 1200]]],
  ['Stepper (2)', { A1: ['mcu-uno', { D8: 'i1', D9: 'i2', D10: 'i3', D11: 'i4', '5V': '+5V', GND: 'GND' }], M1: ['ac-28', { A: 'a', B: 'b', C: 'c', D: 'd', COM: 'v' }], U1: ['el-uln', { IN1: 'i1', IN2: 'i2', IN3: 'i3', IN4: 'i4', '−': 'GND', '+': '+5V', A: 'a', B: 'b', C: 'c', D: 'd', COM: 'v' }] }, `#include <Stepper.h>
Stepper m(2048, 8, 9, 10, 11);
void setup() { Serial.begin(9600); m.setSpeed(10); }
void loop() { Serial.println("tourne"); m.step(512); Serial.println("retour"); m.step(-512); delay(500); }`, [['run', 1000], ['run', 1200], ['run', 1200]]],
  ['AccelStepper', { A1: ['mcu-uno', { D8: 'i1', D9: 'i2', D10: 'i3', D11: 'i4', '5V': '+5V', GND: 'GND' }], M1: ['ac-28', { A: 'a', B: 'b', C: 'c', D: 'd', COM: 'v' }], U1: ['el-uln', { IN1: 'i1', IN2: 'i2', IN3: 'i3', IN4: 'i4', '−': 'GND', '+': '+5V', A: 'a', B: 'b', C: 'c', D: 'd', COM: 'v' }] }, `#include <AccelStepper.h>
AccelStepper m(AccelStepper::HALF4WIRE, 8, 10, 9, 11);
void setup() { Serial.begin(115200); m.setMaxSpeed(1000); m.setAcceleration(500); m.moveTo(2000); }
unsigned long t;
void loop() { if (m.distanceToGo() == 0) { Serial.print(millis()); Serial.print(" "); Serial.println(m.currentPosition()); m.moveTo(-m.currentPosition()); } m.run(); }`, [['run', 1500], ['run', 9000]]],
  ['AccelStepper (2)', { A1: ['mcu-uno', { D3: 'st', D4: 'di', '5V': '+5V', GND: 'GND' }] }, `#include <AccelStepper.h>
AccelStepper m(1, 3, 4);
void setup() { Serial.begin(115200); m.setMaxSpeed(500); m.setAcceleration(1000); unsigned long t = millis(); m.runToNewPosition(1000); Serial.println(millis() - t); m.setSpeed(200); t = millis(); while (m.currentPosition() < 1200) m.runSpeed(); Serial.println(millis() - t); }
void loop() { }`, [['run', 6000]]],
  ['Adafruit_PWMServoDriver', { A1: ['mcu-uno', { SDA: 'sda', SCL: 'scl', '5V': '+5V', GND: 'GND' }], U2: ['el-pca', { SDA: 'sda', SCL: 'scl', VCC: '+5V', 'V+': '+5V', GND: 'GND', OE: 'GND', S0: 's0' }], M1: ['ac-servo', { SIG: 's0', 'V+': '+5V', GND: 'GND' }] }, `#include <Wire.h>
#include <Adafruit_PWMServoDriver.h>
Adafruit_PWMServoDriver pwm = Adafruit_PWMServoDriver();
void setup() { Serial.begin(9600); pwm.begin(); pwm.setOscillatorFrequency(27000000); pwm.setPWMFreq(50); delay(10); Serial.println(pwm.readPrescale()); pwm.setPWM(0, 0, 307); Serial.println(pwm.getPWM(0, true)); }
void loop() { delay(500); pwm.writeMicroseconds(0, 544); delay(500); pwm.writeMicroseconds(0, 2400); }`, [['run', 200], ['run', 500], ['run', 500]]],
  ['ESP32Servo', { A1: ['mcu-uno', {}] }, `#include <ESP32Servo.h>
void setup() {} void loop() {}`, [['run', 500]]],
  ['LiquidCrystal_I2C', { A1: ['mcu-uno', { SDA: 'sda', SCL: 'scl', '5V': '+5V', GND: 'GND' }], P1: ['ds-lcd', { SDA: 'sda', SCL: 'scl', VCC: '+5V', GND: 'GND' }] }, `#include <Wire.h>
#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd(0x27, 16, 2);
byte coeur[8] = {0b00000,0b01010,0b11111,0b11111,0b01110,0b00100,0b00000,0b00000};
void setup() { lcd.init(); lcd.backlight(); lcd.createChar(1, coeur); lcd.setCursor(0, 0); lcd.print("Temp: "); lcd.print(23.456, 1); lcd.print((char)223); lcd.print("C"); lcd.setCursor(3, 1); lcd.write(1); lcd.write(byte(1)); lcd.print(F("ok")); lcd.cursor(); }
void loop() { }`, [['run', 2500]]],
  ['LiquidCrystal_I2C (2)', { A1: ['mcu-uno', { SDA: 'sda', SCL: 'scl', '5V': '+5V', GND: 'GND' }], P1: ['ds-lcd', { SDA: 'sda', SCL: 'scl', VCC: '+5V', GND: 'GND' }] }, `#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd = LiquidCrystal_I2C(0x3F, 20, 4);
void setup() { lcd.begin(20, 4); lcd.print("Température é"); for (int i = 0; i < 4; i++) { lcd.setCursor(i, i); lcd.print("ligne "); lcd.print(i); } }
void loop() { }`, [['run', 2500]]],
  ['LiquidCrystal_I2C (3)', { A1: ['mcu-uno', { SDA: 'sda', SCL: 'scl', '5V': '+5V', GND: 'GND' }], P1: ['ds-lcd', { SDA: 'sda', SCL: 'scl', VCC: '+5V', GND: 'GND' }] }, `#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd(0x27, 16, 2);
void setup() { lcd.init(); lcd.backlight(); lcd.print("Un texte assez long pour defiler"); lcd.setCursor(0,1); lcd.print("deux"); }
void loop() { delay(300); lcd.scrollDisplayLeft(); }`, [['run', 3000]]],
  ['LiquidCrystal_I2C (4)', { A1: ['mcu-uno', { SDA: 'scl', SCL: 'sda', '5V': '+5V', GND: 'GND' }], P1: ['ds-lcd', { SDA: 'sda', SCL: 'scl', VCC: '+5V', GND: 'GND' }] }, `#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd(0x27, 16, 2);
void setup() { lcd.init(); lcd.backlight(); lcd.print("a"); }
void loop() { }`, [['run', 1500]]],
  ['Adafruit_SSD1306', { A1: ['mcu-uno', { SDA: 'sda', SCL: 'scl', '5V': '+5V', GND: 'GND' }], P1: ['ds-oled', { SDA: 'sda', SCL: 'scl', VCC: '+5V', GND: 'GND' }] }, `#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);
void setup() { Serial.begin(9600); if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) { Serial.println(F("SSD1306 allocation failed")); for (;;); }
 display.clearDisplay(); display.setTextColor(SSD1306_WHITE); display.setCursor(0, 0); display.println(F("Bonjour")); display.setTextSize(2); display.print(25.5); display.print("C");
 display.drawCircle(100, 30, 14, WHITE); display.fillTriangle(64, 62, 80, 40, 96, 62, WHITE); display.drawRoundRect(0, 40, 50, 20, 6, WHITE); display.fillRect(5, 45, 10, 10, INVERSE);
 int16_t x, y; uint16_t w, h; display.getTextBounds("Test", 0, 0, &x, &y, &w, &h); Serial.print(w); Serial.print("x"); Serial.println(h); display.display(); }
void loop() {}`, [['run', 500]]],
  ['TM1637Display', { A1: ['mcu-uno', { D2: 'clk', D3: 'dio', '5V': '+5V', GND: 'GND' }], P1: ['ds-tm', { CLK: 'clk', DIO: 'dio', VCC: '+5V', GND: 'GND' }] }, `#include <TM1637Display.h>
#define CLK 2
#define DIO 3
TM1637Display display(CLK, DIO);
void setup() { display.setBrightness(0x0f); display.showNumberDecEx(1234, 0b01000000, true); delay(200); display.showNumberDec(-42); }
void loop() {}`, [['run', 500]]],
  ['TM1637Display (2)', { A1: ['mcu-uno', { D3: 'clk', D2: 'dio', '5V': '+5V', GND: 'GND' }], P1: ['ds-tm', { CLK: 'clk', DIO: 'dio', VCC: '+5V', GND: 'GND' }] }, `#include <TM1637Display.h>
TM1637Display display(2, 3);
void setup() { display.showNumberDec(7); }
void loop() {}`, [['run', 500]]],
  ['Adafruit_NeoPixel', { A1: ['mcu-uno', { D6: 'din', '5V': '+5V', GND: 'GND' }], E1: ['el-neo', { DIN: 'din', '5V': '+5V', GND: 'GND' }] }, `#include <Adafruit_NeoPixel.h>
#define PIN 6
Adafruit_NeoPixel strip(8, PIN, NEO_GRB + NEO_KHZ800);
Adafruit_NeoPixel s2 = Adafruit_NeoPixel(3, PIN, NEO_GRB + NEO_KHZ800);
void setup() { Serial.begin(9600); strip.begin(); strip.setBrightness(50); strip.setPixelColor(0, strip.Color(255, 0, 0)); strip.setPixelColor(1, 0, 255, 0); strip.setPixelColor(2, 0x0000FF); strip.fill(strip.ColorHSV(10000), 4, 2); strip.show(); Serial.println(strip.getPixelColor(0), HEX); Serial.println(strip.gamma32(0x808080), HEX); Serial.println(Adafruit_NeoPixel::ColorHSV(40000, 200, 100), HEX); }
void loop() {}`, [['run', 500]]],
  ['FastLED', { A1: ['mcu-uno', { D6: 'din', '5V': '+5V', GND: 'GND' }], E1: ['el-neo', { DIN: 'din', '5V': '+5V', GND: 'GND' }] }, `#include <FastLED.h>
#define NUM_LEDS 10
#define DATA_PIN 6
CRGB leds[NUM_LEDS];
void setup() { Serial.begin(9600); FastLED.addLeds<WS2812B, DATA_PIN, GRB>(leds, NUM_LEDS); FastLED.setBrightness(255); fill_solid(leds, NUM_LEDS, CRGB::Blue); leds[0] = CRGB::Red; leds[1] = CRGB(0, 255, 0); leds[2] = CHSV(100, 255, 255); leds[3].setRGB(1, 2, 3); FastLED.show(); }
uint8_t hue = 0;
void loop() { EVERY_N_MILLISECONDS(100) { hue++; Serial.println(hue); } fadeToBlackBy(leds, NUM_LEDS, 20); fill_rainbow(leds, 3, hue, 7); FastLED.show(); FastLED.delay(20); }`, [['run', 500]]],
  ['Adafruit_ILI9341, Fonts/FreeSans12pt7b', { A1: ['mcu-uno', { D10: 'cs', D9: 'dc', D8: 'rst', D11: 'mosi', D13: 'sck', '5V': '+5V', GND: 'GND', '3V3': '+3V3' }], P1: ['ds-tft', { CS: 'cs', DC: 'dc', RST: 'rst', MOSI: 'mosi', SCK: 'sck', VCC: '+5V', GND: 'GND' }] }, `#include "SPI.h"
#include "Adafruit_GFX.h"
#include "Adafruit_ILI9341.h"
#include <Fonts/FreeSans12pt7b.h>
#define TFT_DC 9
#define TFT_CS 10
Adafruit_ILI9341 tft = Adafruit_ILI9341(TFT_CS, TFT_DC, 8);
void setup() { tft.begin(); tft.setRotation(1); tft.fillScreen(ILI9341_BLUE); tft.setFont(&FreeSans12pt7b); tft.setCursor(10, 40); tft.setTextColor(ILI9341_YELLOW); tft.print("Bonjour"); tft.fillCircle(200, 100, 30, tft.color565(255, 0, 0)); }
void loop() {}`, [['run', 3000]]],
  ['Adafruit_SSD1306, Fonts/FreeSansBold9pt7b', { A1: ['mcu-c3', { GPIO8: 'sda', GPIO9: 'scl', '3V3': '+3V3', GND: 'GND' }], P1: ['ds-oled', { SDA: 'sda', SCL: 'scl', VCC: '+3V3', GND: 'GND' }] }, `#include <Adafruit_SSD1306.h>
#include <Fonts/FreeSansBold9pt7b.h>
Adafruit_SSD1306 display(128, 64, &Wire, -1);
void setup() { display.begin(SSD1306_SWITCHCAPVCC, 0x3C); display.setFont(&FreeSansBold9pt7b); display.setTextColor(WHITE); display.setCursor(0, 20); display.print("Test 12"); display.display(); }
void loop() {}`, [['run', 500]]],
  ['OneWire, DallasTemperature', { A1: ['mcu-uno', { D2: 'dq', '5V': '+5V', GND: 'GND' }], T1: ['sn-ds18', { GND: 'GND', DQ: 'dq', VDD: '+5V' }], T2: ['sn-ds18', { GND: 'GND', DQ: 'dq', VDD: '+5V' }], R1: ['r-1', { 1: 'dq', 2: '+5V' }, { ref: '4,7 kΩ' }] }, `#include <OneWire.h>
#include <DallasTemperature.h>
#define ONE_WIRE_BUS 2
OneWire oneWire(ONE_WIRE_BUS);
DallasTemperature sensors(&oneWire);
void setup() { Serial.begin(9600); sensors.begin(); Serial.println(sensors.getDeviceCount()); Serial.println(sensors.getTempCByIndex(0)); unsigned long t = millis(); sensors.requestTemperatures(); Serial.println(millis() - t); Serial.println(sensors.getTempCByIndex(0)); Serial.println(sensors.getTempFByIndex(1)); Serial.println(sensors.getTempCByIndex(2)); DeviceAddress a; sensors.getAddress(a, 0); for (byte i = 0; i < 8; i++) { if (a[i] < 16) Serial.print('0'); Serial.print(a[i], HEX); } Serial.println(); sensors.setResolution(a, 9); t = millis(); sensors.requestTemperaturesByAddress(a); Serial.println(millis() - t); }
void loop() {}`, [['run', 3000]]],
  ['OneWire, DallasTemperature (2)', { A1: ['mcu-uno', { D2: 'dq', '5V': '+5V', GND: 'GND' }], T1: ['sn-ds18', { GND: 'GND', DQ: 'dq', VDD: '+5V' }] }, `#include <OneWire.h>
#include <DallasTemperature.h>
OneWire oneWire(2);
DallasTemperature sensors(&oneWire);
void setup() { Serial.begin(9600); sensors.begin(); sensors.requestTemperatures(); Serial.println(sensors.getTempCByIndex(0)); }
void loop() {}`, [['run', 1500]]],
  ['DHT', { A1: ['mcu-uno', { D2: 'd', '5V': '+5V', GND: 'GND' }], S1: ['sn-dht', { VCC: '+5V', DATA: 'd', GND: 'GND' }] }, `#include "DHT.h"
#define DHTPIN 2
#define DHTTYPE DHT22
DHT dht(DHTPIN, DHTTYPE);
void setup() { Serial.begin(9600); Serial.println(F("DHTxx test!")); dht.begin(); }
void loop() { delay(2000); float h = dht.readHumidity(); float t = dht.readTemperature(); float f = dht.readTemperature(true); if (isnan(h) || isnan(t) || isnan(f)) { Serial.println(F("Failed to read from DHT sensor!")); return; }
 float hif = dht.computeHeatIndex(f, h); float hic = dht.computeHeatIndex(t, h, false);
 Serial.print(F("Humidity: ")); Serial.print(h); Serial.print(F("%  Temperature: ")); Serial.print(t); Serial.print(F("°C ")); Serial.print(f); Serial.print(F("°F  Heat index: ")); Serial.print(hic); Serial.print(F("°C ")); Serial.print(hif); Serial.println(F("°F")); }`, [['run', 5000]]],
  ['DHT (2)', { A1: ['mcu-uno', { '5V': '+5V', GND: 'GND' }] }, `#include <DHT.h>
DHT dht(2, DHT11);
void setup() { Serial.begin(9600); dht.begin(); }
void loop() { Serial.println(dht.readTemperature()); delay(2000); }`, [['run', 3000]]],
  ['Adafruit_Sensor, DHT, DHT_U', { A1: ['mcu-uno', { D2: 'd', '5V': '+5V', GND: 'GND' }], S1: ['sn-dht', { VCC: '+5V', DATA: 'd', GND: 'GND' }] }, `#include <Adafruit_Sensor.h>
#include <DHT.h>
#include <DHT_U.h>
DHT_Unified dht(2, DHT22);
uint32_t delayMS;
void setup() { Serial.begin(9600); dht.begin(); sensor_t sensor; dht.temperature().getSensor(&sensor); dht.humidity().getSensor(&sensor); delayMS = sensor.min_delay / 1000; Serial.println(delayMS); }
void loop() { delay(delayMS); sensors_event_t event; dht.temperature().getEvent(&event); if (isnan(event.temperature)) Serial.println(F("Error")); else { Serial.print(F("T ")); Serial.println(event.temperature); } dht.humidity().getEvent(&event); Serial.println(event.relative_humidity); }`, [['run', 5000]]],
  ['Adafruit_Sensor, Adafruit_BME280', { A1: ['mcu-uno', { SDA: 'sda', SCL: 'scl', '5V': '+5V', GND: 'GND' }], S1: ['sn-bme', { VIN: '+5V', GND: 'GND', SCL: 'scl', SDA: 'sda' }] }, `#include <Wire.h>
#include <SPI.h>
#include <Adafruit_Sensor.h>
#include <Adafruit_BME280.h>
#define SEALEVELPRESSURE_HPA (1013.25)
Adafruit_BME280 bme;
void setup() { Serial.begin(9600); if (!bme.begin(0x76, &Wire)) { Serial.println("absent"); while (1) delay(10); } bme.setSampling(Adafruit_BME280::MODE_FORCED, Adafruit_BME280::SAMPLING_X1, Adafruit_BME280::SAMPLING_X1, Adafruit_BME280::SAMPLING_X1, Adafruit_BME280::FILTER_OFF); bme.takeForcedMeasurement(); Serial.println(bme.readTemperature()); Serial.println(bme.readPressure() / 100.0F); Serial.println(bme.readAltitude(SEALEVELPRESSURE_HPA)); Serial.println(bme.readHumidity()); }
void loop() {}`, [['run', 500]]],
  ['Adafruit_BMP280', { A1: ['mcu-uno', { SDA: 'sda', SCL: 'scl', '5V': '+5V', GND: 'GND' }], S1: ['sn-bme', { VIN: '+5V', GND: 'GND', SCL: 'scl', SDA: 'sda' }] }, `#include <Adafruit_BMP280.h>
Adafruit_BMP280 bmp;
void setup() { Serial.begin(9600); if (!bmp.begin()) Serial.println("absent"); }
void loop() {}`, [['run', 500]]],
  ['BH1750', { A1: ['mcu-uno', { SDA: 'sda', SCL: 'scl', '5V': '+5V', GND: 'GND' }], S1: ['sn-lux', { VCC: '+5V', GND: 'GND', SCL: 'scl', SDA: 'sda' }] }, `#include <Wire.h>
#include <BH1750.h>
BH1750 lightMeter;
void setup() { Serial.begin(9600); Wire.begin(); lightMeter.begin(); Serial.println(F("BH1750 Test begin")); }
void loop() { float lux = lightMeter.readLightLevel(); Serial.print("Light: "); Serial.print(lux); Serial.println(" lx"); delay(1000); }`, [['run', 1500]]],
  ['I2Cdev, MPU6050', { A1: ['mcu-uno', { SDA: 'sda', SCL: 'scl', '5V': '+5V', GND: 'GND' }], S1: ['sn-mpu', { VCC: '+5V', GND: 'GND', SCL: 'scl', SDA: 'sda' }] }, `#include "I2Cdev.h"
#include "MPU6050.h"
#if I2CDEV_IMPLEMENTATION == I2CDEV_ARDUINO_WIRE
#include "Wire.h"
#endif
MPU6050 accelgyro;
int16_t ax, ay, az, gx, gy, gz;
void setup() { Wire.begin(); Serial.begin(9600); accelgyro.initialize(); Serial.println(accelgyro.testConnection() ? "MPU6050 connection successful" : "MPU6050 connection failed"); accelgyro.getMotion6(&ax, &ay, &az, &gx, &gy, &gz); Serial.print(ax); Serial.print("\\t"); Serial.print(ay); Serial.print("\\t"); Serial.println(az); Serial.println(accelgyro.getTemperature() / 340.0 + 36.53); }
void loop() {}`, [['run', 500]]],
  ['Adafruit_MPU6050, Adafruit_Sensor', { A1: ['mcu-uno', { SDA: 'sda', SCL: 'scl', '5V': '+5V', GND: 'GND' }], S1: ['sn-mpu', { VCC: '+5V', GND: 'GND', SCL: 'scl', SDA: 'sda' }] }, `#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>
#include <Wire.h>
Adafruit_MPU6050 mpu;
void setup(void) { Serial.begin(115200); while (!Serial) delay(10); if (!mpu.begin()) { Serial.println("Failed to find MPU6050 chip"); while (1) { delay(10); } } mpu.setAccelerometerRange(MPU6050_RANGE_8_G); switch (mpu.getAccelerometerRange()) { case MPU6050_RANGE_2_G: Serial.println("+-2G"); break; case MPU6050_RANGE_8_G: Serial.println("+-8G"); break; } mpu.setGyroRange(MPU6050_RANGE_500_DEG); mpu.setFilterBandwidth(MPU6050_BAND_5_HZ); }
void loop() { sensors_event_t a, g, temp; mpu.getEvent(&a, &g, &temp); Serial.print("X: "); Serial.print(a.acceleration.x); Serial.print(", Y: "); Serial.print(a.acceleration.y); Serial.print(", Z: "); Serial.print(a.acceleration.z); Serial.println(" m/s^2"); Serial.println(temp.temperature); delay(500); }`, [['run', 700]]],
  ['MPU6050_light', { A1: ['mcu-uno', { SDA: 'sda', SCL: 'scl', '5V': '+5V', GND: 'GND' }], S1: ['sn-mpu', { VCC: '+5V', GND: 'GND', SCL: 'scl', SDA: 'sda' }] }, `#include "Wire.h"
#include <MPU6050_light.h>
MPU6050 mpu(Wire);
void setup() { Serial.begin(9600); Wire.begin(); byte status = mpu.begin(); Serial.println(status); mpu.calcOffsets(); mpu.update(); Serial.println(mpu.getAngleX()); Serial.println(mpu.getAngleY()); }
void loop() {}`, [['run', 1000]]],
  ['Adafruit_ADS1X15', { A1: ['mcu-uno', { SDA: 'sda', SCL: 'scl', '5V': '+5V', GND: 'GND' }], U1: ['sn-ads', { VDD: '+5V', GND: 'GND', SCL: 'scl', SDA: 'sda', A0: 'v0', A1: 'v1' }], R1: ['r-1', { 1: '+5V', 2: 'v0' }, { ref: '10 kΩ' }], R2: ['r-1', { 1: 'v0', 2: 'GND' }, { ref: '10 kΩ' }], R3: ['r-1', { 1: 'v1', 2: 'GND' }, { ref: '10 kΩ' }] }, `#include <Adafruit_ADS1X15.h>
Adafruit_ADS1115 ads;
void setup() { Serial.begin(9600); if (!ads.begin()) { Serial.println("Failed to initialize ADS."); while (1); } int16_t adc0 = ads.readADC_SingleEnded(0); Serial.print(adc0); Serial.print("  "); Serial.println(ads.computeVolts(adc0)); ads.setGain(GAIN_ONE); Serial.println(ads.readADC_SingleEnded(0)); Serial.println(ads.computeVolts(ads.readADC_Differential_0_1()), 3); }
void loop() {}`, [['run', 500]]],
  ['Adafruit_INA219', { A1: ['mcu-uno', { SDA: 'sda', SCL: 'scl', '5V': '+5V', GND: 'GND' }], U1: ['sn-ina', { VCC: '+5V', GND: 'GND', SCL: 'scl', SDA: 'sda', 'VIN+': '+5V', 'VIN−': 'ch' }], R1: ['r-1', { 1: 'ch', 2: 'GND' }, { ref: '100 Ω' }] }, `#include <Wire.h>
#include <Adafruit_INA219.h>
Adafruit_INA219 ina219;
void setup(void) { Serial.begin(9600); if (!ina219.begin()) { Serial.println("Failed to find INA219 chip"); while (1) { delay(10); } } float s = ina219.getShuntVoltage_mV(), b = ina219.getBusVoltage_V(); Serial.println(s); Serial.println(b); Serial.println(ina219.getCurrent_mA()); Serial.println(ina219.getPower_mW()); }
void loop(void) {}`, [['run', 500]]],
  ['Adafruit_TCS34725', { A1: ['mcu-uno', { SDA: 'sda', SCL: 'scl', '5V': '+5V', GND: 'GND' }], U1: ['sn-color', { VIN: '+5V', GND: 'GND', SCL: 'scl', SDA: 'sda' }] }, `#include <Wire.h>
#include "Adafruit_TCS34725.h"
Adafruit_TCS34725 tcs = Adafruit_TCS34725(TCS34725_INTEGRATIONTIME_614MS, TCS34725_GAIN_1X);
void setup(void) { Serial.begin(9600); if (tcs.begin()) Serial.println("Found sensor"); else { Serial.println("No TCS34725 found"); while (1); } uint16_t r, g, b, c; tcs.getRawData(&r, &g, &b, &c); Serial.print(r); Serial.print(" "); Serial.print(g); Serial.print(" "); Serial.print(b); Serial.print(" "); Serial.println(c); Serial.println(tcs.calculateColorTemperature(r, g, b)); Serial.println(tcs.calculateLux(r, g, b)); }
void loop(void) {}`, [['run', 2500]]],
  ['VL53L0X', { A1: ['mcu-uno', { SDA: 'sda', SCL: 'scl', '5V': '+5V', GND: 'GND' }], U1: ['sn-tof', { VIN: '+5V', GND: 'GND', SCL: 'scl', SDA: 'sda' }] }, `#include <Wire.h>
#include <VL53L0X.h>
VL53L0X sensor;
void setup() { Serial.begin(9600); Wire.begin(); sensor.setTimeout(500); if (!sensor.init()) { Serial.println("Failed to detect and initialize sensor!"); while (1) {} } sensor.startContinuous(); }
void loop() { Serial.print(sensor.readRangeContinuousMillimeters()); if (sensor.timeoutOccurred()) { Serial.print(" TIMEOUT"); } Serial.println(); }`, [['run', 200]]],
  ['Adafruit_VL53L0X', { A1: ['mcu-uno', { SDA: 'sda', SCL: 'scl', '5V': '+5V', GND: 'GND', D7: 'x1', D6: 'x2' }], U1: ['sn-tof', { VIN: '+5V', GND: 'GND', SCL: 'scl', SDA: 'sda', XSHUT: 'x1' }], U2: ['sn-tof', { VIN: '+5V', GND: 'GND', SCL: 'scl', SDA: 'sda', XSHUT: 'x2' }] }, `#include "Adafruit_VL53L0X.h"
Adafruit_VL53L0X lox1 = Adafruit_VL53L0X();
Adafruit_VL53L0X lox2 = Adafruit_VL53L0X();
VL53L0X_RangingMeasurementData_t measure1, measure2;
void setup() { Serial.begin(115200); pinMode(7, OUTPUT); pinMode(6, OUTPUT); digitalWrite(7, LOW); digitalWrite(6, LOW); delay(10); digitalWrite(7, HIGH); delay(10); if (!lox1.begin(0x30)) { Serial.println(F("Failed to boot first VL53L0X")); while (1); } delay(10); digitalWrite(6, HIGH); delay(10); if (!lox2.begin(0x31)) { Serial.println(F("Failed to boot second")); while (1); } lox1.rangingTest(&measure1, false); lox2.rangingTest(&measure2, false); if (measure1.RangeStatus != 4) Serial.println(measure1.RangeMilliMeter); else Serial.println("Out of range"); Serial.println(measure2.RangeMilliMeter); }
void loop() {}`, [['run', 600]]],
  ['NewPing', { A1: ['mcu-uno', { D12: 't', D11: 'e', '5V': '+5V', GND: 'GND' }], U1: ['sn-sr04', { VCC: '+5V', TRIG: 't', ECHO: 'e', GND: 'GND' }] }, `#include <NewPing.h>
#define TRIGGER_PIN 12
#define ECHO_PIN 11
#define MAX_DISTANCE 200
NewPing sonar(TRIGGER_PIN, ECHO_PIN, MAX_DISTANCE);
void setup() { Serial.begin(115200); Serial.println(sonar.ping_cm()); Serial.println(sonar.convert_cm(sonar.ping_median(5))); }
void loop() {}`, [['run', 600]]],
  ['Ultrasonic, HCSR04', { A1: ['mcu-uno', { D12: 't', D11: 'e', '5V': '+5V', GND: 'GND' }], U1: ['sn-sr04', { VCC: '+5V', TRIG: 't', ECHO: 'e', GND: 'GND' }] }, `#include <Ultrasonic.h>
#include <HCSR04.h>
Ultrasonic ultrasonic(12, 11);
UltraSonicDistanceSensor distanceSensor(12, 11);
void setup() { Serial.begin(9600); Serial.println(ultrasonic.read()); Serial.println(ultrasonic.read(INC)); delay(50); Serial.println(distanceSensor.measureDistanceCm()); }
void loop() {}`, [['run', 600]]],
  ['HX711', { A1: ['mcu-uno', { D2: 'dt', D3: 'sck', '5V': '+5V', GND: 'GND' }], U1: ['sn-hx', { 'E+': 'ep', 'E−': 'em', 'A−': 'am', 'A+': 'ap', GND: 'GND', DT: 'dt', SCK: 'sck', VCC: '+5V' }], L1: ['sn-load', { 'E+': 'ep', 'E−': 'em', 'A−': 'am', 'A+': 'ap' }] }, `#include "HX711.h"
const int LOADCELL_DOUT_PIN = 2;
const int LOADCELL_SCK_PIN = 3;
HX711 scale;
void setup() { Serial.begin(57600); scale.begin(LOADCELL_DOUT_PIN, LOADCELL_SCK_PIN); Serial.println(scale.read()); Serial.println(scale.read_average(20)); scale.set_scale(420.f); scale.tare(); Serial.println(scale.get_units(5), 1); }
void loop() { Serial.println(scale.get_units(10), 1); scale.power_down(); delay(1000); scale.power_up(); }`, [['run', 9000], ['tap', 'L1'], ['run', 4000]]],
  ['max6675', { A1: ['mcu-uno', { D6: 'sck', D5: 'cs', D4: 'so', '5V': '+5V', GND: 'GND' }], U1: ['sn-tc', { GND: 'GND', VCC: '+5V', SCK: 'sck', CS: 'cs', SO: 'so' }] }, `#include "max6675.h"
int thermoDO = 4, thermoCS = 5, thermoCLK = 6;
MAX6675 thermocouple(thermoCLK, thermoCS, thermoDO);
void setup() { Serial.begin(9600); Serial.println("MAX6675 test"); delay(500); }
void loop() { Serial.print("C = "); Serial.println(thermocouple.readCelsius()); Serial.print("F = "); Serial.println(thermocouple.readFahrenheit()); delay(1000); }`, [['run', 1200]]],
  ['RTClib', { A1: ['mcu-uno', { SDA: 'sda', SCL: 'scl', '5V': '+5V', GND: 'GND' }], U1: ['sn-rtc', { GND: 'GND', VCC: '+5V', SDA: 'sda', SCL: 'scl' }] }, `#include "RTClib.h"
RTC_DS3231 rtc;
char daysOfTheWeek[7][12] = {"Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"};
void setup () { Serial.begin(57600); if (! rtc.begin()) { Serial.println("Couldn't find RTC"); Serial.flush(); while (1) delay(10); } if (rtc.lostPower()) { Serial.println("RTC lost power, let's set the time!"); } rtc.adjust(DateTime(F(__DATE__), F(__TIME__))); rtc.adjust(DateTime(2024, 2, 28, 23, 59, 58)); }
void loop () { DateTime now = rtc.now(); Serial.print(now.year(), DEC); Serial.print('/'); Serial.print(now.month(), DEC); Serial.print('/'); Serial.print(now.day(), DEC); Serial.print(" ("); Serial.print(daysOfTheWeek[now.dayOfTheWeek()]); Serial.print(") "); Serial.print(now.hour(), DEC); Serial.print(':'); Serial.print(now.minute(), DEC); Serial.print(':'); Serial.print(now.second(), DEC); Serial.println(); Serial.println(now.unixtime()); DateTime future (now + TimeSpan(7,12,30,6)); Serial.println(future.timestamp()); char buf1[] = "hh:mm:ss DDD DD MMM YYYY"; Serial.println(now.toString(buf1)); Serial.print(rtc.getTemperature()); Serial.println(" C"); delay(3000); }`, [['run', 3500]]],
  ['EEPROM', { A1: ['mcu-uno', { '5V': '+5V', GND: 'GND' }] }, `#include <EEPROM.h>
struct Reglage { float seuil; int n; char nom[8]; };
void setup() { Serial.begin(9600); Serial.println(EEPROM.read(0)); EEPROM.write(0, 42); EEPROM.update(1, 7); EEPROM[2] = 9; EEPROM[2] += 3; byte v = EEPROM[2]; Serial.println(v); Serial.println(EEPROM.read(0) + EEPROM[1]); Reglage r = { 12.5, -3, "abc" }; EEPROM.put(10, r); Reglage q; EEPROM.get(10, q); Serial.println(q.seuil); Serial.println(q.n); Serial.println(q.nom); int c = 0; EEPROM.get(100, c); Serial.println(c); c++; EEPROM.put(100, c); Serial.println(EEPROM.length()); String s = "x"; EEPROM.put(30, s); EEPROM.write(1024, 3); }
void loop() {}`, [['run', 500]]],
  ['EEPROM (2)', { A1: ['mcu-c3', { '3V3': '+3V3', GND: 'GND' }] }, `#include <EEPROM.h>
#define EEPROM_SIZE 64
void setup() { Serial.begin(115200); EEPROM.begin(EEPROM_SIZE); Serial.println(EEPROM.read(0)); EEPROM.write(0, 5); EEPROM.commit(); EEPROM.writeInt(4, -1234); Serial.println(EEPROM.readInt(4)); EEPROM.writeString(10, "salut"); Serial.println(EEPROM.readString(10)); float f = 1.5; EEPROM.put(20, f); float g; EEPROM.get(20, g); Serial.println(g); }
void loop() {}`, [['run', 4000]]],
  ['EEPROM (3)', { A1: ['mcu-c3', { '3V3': '+3V3', GND: 'GND' }] }, `#include <EEPROM.h>
void setup() { EEPROM.write(0, 5); }
void loop() {}`, [['run', 500]]],
  ['Preferences', { A1: ['mcu-s3', { '3V3': '+3V3', GND: 'GND' }] }, `#include <Preferences.h>
Preferences preferences;
void setup() { Serial.begin(115200); preferences.begin("my-app", false); unsigned int counter = preferences.getUInt("counter", 0); counter++; Serial.printf("Current counter value: %u\\n", counter); preferences.putUInt("counter", counter); preferences.putString("nom", "Atelier"); preferences.putFloat("t", 21.5); preferences.putBool("ok", true); preferences.putLong64("grand", 1234567890123LL); Serial.println(preferences.getString("nom", "?")); Serial.println(preferences.getString("rien", "vide")); Serial.println(preferences.getFloat("t")); Serial.println(preferences.getBool("ok")); Serial.println(preferences.getLong64("grand")); Serial.println(preferences.isKey("zz")); preferences.end(); preferences.getInt("counter"); }
void loop() {}`, [['run', 500]]],
  ['Keypad', { A1: ['mcu-uno', { D9: 'r1', D8: 'r2', D7: 'r3', D6: 'r4', D5: 'c1', D4: 'c2', D3: 'c3', D2: 'c4', '5V': '+5V', GND: 'GND' }], S1: ['el-pad', { R1: 'r1', R2: 'r2', R3: 'r3', R4: 'r4', C1: 'c1', C2: 'c2', C3: 'c3', C4: 'c4' }] }, `#include <Keypad.h>
const byte ROWS = 4; const byte COLS = 4;
char hexaKeys[ROWS][COLS] = { {'1', '2', '3', 'A'}, {'4', '5', '6', 'B'}, {'7', '8', '9', 'C'}, {'*', '0', '#', 'D'} };
byte rowPins[ROWS] = {9, 8, 7, 6}; byte colPins[COLS] = {5, 4, 3, 2};
Keypad customKeypad = Keypad(makeKeymap(hexaKeys), rowPins, colPins, ROWS, COLS);
void setup() { Serial.begin(9600); }
void loop() { char customKey = customKeypad.getKey(); if (customKey) { Serial.println(customKey); } }`, [['run', 100], ['key', 'S1', '5'], ['key', 'S1', '#'], ['key', 'S1', 'A'], ['key', 'S1', '1', 700]]],
  ['Keypad (2)', { A1: ['mcu-uno', { D9: 'r1', D8: 'r2', D7: 'r3', D6: 'r4', D5: 'c1', D4: 'c2', D3: 'c3', D2: 'c4', '5V': '+5V', GND: 'GND' }], S1: ['el-pad', { R1: 'r1', R2: 'r2', R3: 'r3', R4: 'r4', C1: 'c1', C2: 'c2', C3: 'c3', C4: 'c4' }] }, `#include <Keypad.h>
const byte ROWS = 4; const byte COLS = 4;
char hexaKeys[ROWS][COLS] = { {'1', '2', '3', 'A'}, {'4', '5', '6', 'B'}, {'7', '8', '9', 'C'}, {'*', '0', '#', 'D'} };
byte rowPins[ROWS] = {5, 4, 3, 2}; byte colPins[COLS] = {9, 8, 7, 6};
Keypad customKeypad = Keypad(makeKeymap(hexaKeys), rowPins, colPins, ROWS, COLS);
void setup() { Serial.begin(9600); }
void loop() { char customKey = customKeypad.getKey(); if (customKey) { Serial.println(customKey); } }`, [['run', 100], ['key', 'S1', '5'], ['key', 'S1', '3']]],
  ['Keypad (3)', { A1: ['mcu-uno', { D9: 'r1', D8: 'r2', D7: 'r3', D6: 'r4', D5: 'c1', D4: 'c2', D3: 'c3', D2: 'c4', '5V': '+5V', GND: 'GND' }], S1: ['bp-no', { 0: 'r1', 1: 'c1' }], S2: ['bp-no', { 0: 'r2', 1: 'c3' }] }, `#include <Keypad.h>
const byte ROWS = 4; const byte COLS = 4;
char hexaKeys[ROWS][COLS] = { {'1', '2', '3', 'A'}, {'4', '5', '6', 'B'}, {'7', '8', '9', 'C'}, {'*', '0', '#', 'D'} };
byte rowPins[ROWS] = {9, 8, 7, 6}; byte colPins[COLS] = {5, 4, 3, 2};
Keypad customKeypad = Keypad(makeKeymap(hexaKeys), rowPins, colPins, ROWS, COLS);
void setup() { Serial.begin(9600); }
void loop() { char customKey = customKeypad.getKey(); if (customKey) { Serial.println(customKey); } }`, [['run', 100], ['hold', 'S1'], ['run', 150], ['free', 'S1'], ['run', 100], ['hold', 'S2'], ['run', 150], ['free', 'S2'], ['run', 100]]],
  ['Keypad (4)', { A1: ['mcu-uno', { D9: 'r1', D8: 'r2', D7: 'r3', D6: 'r4', D5: 'c1', D4: 'c2', D3: 'c3', D2: 'c4', '5V': '+5V', GND: 'GND' }], S1: ['el-pad', { R1: 'r1', R2: 'r2', R3: 'r3', R4: 'r4', C1: 'c1', C2: 'c2', C3: 'c3', C4: 'c4' }] }, `#include <Keypad.h>
const byte ROWS = 4; const byte COLS = 4;
char hexaKeys[ROWS][COLS] = { {'1', '2', '3', 'A'}, {'4', '5', '6', 'B'}, {'7', '8', '9', 'C'}, {'*', '0', '#', 'D'} };
byte rowPins[ROWS] = {9, 8, 7, 6}; byte colPins[COLS] = {5, 4, 3, 2};
Keypad customKeypad = Keypad(makeKeymap(hexaKeys), rowPins, colPins, ROWS, COLS);
void ev(KeypadEvent key) { switch (customKeypad.getState()) { case PRESSED: Serial.print("P"); break; case RELEASED: Serial.print("R"); break; case HOLD: Serial.print("H"); break; case IDLE: Serial.print("I"); } Serial.println(key); }
void setup() { Serial.begin(9600); customKeypad.addEventListener(ev); }
void loop() { char customKey = customKeypad.getKey(); if (customKey) { Serial.println(customKey); } }`, [['run', 100], ['key', 'S1', '9', 200], ['key', 'S1', '0', 900]]],
  ['IRremote', { A1: ['mcu-uno', { D11: 'o', '5V': '+5V', GND: 'GND' }], B1: ['co-ir', { OUT: 'o', VCC: '+5V', GND: 'GND' }] }, `#include <IRremote.h>
int RECV_PIN = 11;
IRrecv irrecv(RECV_PIN);
decode_results results;
void setup() { Serial.begin(9600); irrecv.enableIRIn(); }
void loop() { if (irrecv.decode(&results)) { Serial.println(results.value, HEX); switch (results.value) { case 0xFF30CF: Serial.println("un"); break; case 0xFFA25D: Serial.println("CH-"); break; } irrecv.resume(); } }`, [['run', 100], ['key', 'B1', '1', 100], ['key', 'B1', 'CH−', 100], ['key', 'B1', '9', 400]]],
  ['IRremote (2)', { A1: ['mcu-uno', { D2: 'o', '5V': '+5V', GND: 'GND' }], B1: ['co-ir', { OUT: 'o', VCC: '+5V', GND: 'GND' }] }, `#include <IRremote.hpp>
#define IR_RECEIVE_PIN 2
void setup() { Serial.begin(115200); IrReceiver.begin(IR_RECEIVE_PIN, ENABLE_LED_FEEDBACK); }
void loop() { if (IrReceiver.decode()) { Serial.println(IrReceiver.decodedIRData.decodedRawData, HEX); IrReceiver.printIRResultShort(&Serial); IrReceiver.printIRSendUsage(&Serial); if (IrReceiver.decodedIRData.command == 0x45) Serial.println("CH-"); IrReceiver.resume(); } delay(500); }`, [['run', 100], ['key', 'B1', 'CH−', 100], ['run', 700], ['key', 'B1', 'CH−', 300], ['run', 600]]],
  ['IRremote (3)', { A1: ['mcu-uno', { D2: 'o', '5V': '+5V', GND: 'GND' }], B1: ['co-ir', { OUT: 'o', VCC: '+5V', GND: 'GND' }] }, `#include <IRremote.h>
IRrecv r(2); decode_results x; int n = 0;
void setup() { Serial.begin(9600); r.enableIRIn(); }
void loop() { if (r.decode(&x)) { if (n++ < 3) Serial.println(x.value, HEX); delay(50); } }`, [['run', 100], ['key', 'B1', '2', 100], ['run', 400]]],
  ['MFRC522', { A1: ['mcu-uno', { D10: 'ss', D9: 'rst', D11: 'mo', D12: 'mi', D13: 'sck', '3V3': '+3V3', GND: 'GND' }], U1: ['co-rfid', { SDA: 'ss', SCK: 'sck', MOSI: 'mo', MISO: 'mi', GND: 'GND', RST: 'rst', '3V3': '+3V3' }] }, `#include <SPI.h>
#include <MFRC522.h>
#define SS_PIN 10
#define RST_PIN 9
MFRC522 rfid(SS_PIN, RST_PIN);
MFRC522::MIFARE_Key key;
void setup() { Serial.begin(9600); SPI.begin(); rfid.PCD_Init(); rfid.PCD_DumpVersionToSerial(); for (byte i = 0; i < 6; i++) key.keyByte[i] = 0xFF; }
void loop() {
  if (!rfid.PICC_IsNewCardPresent()) return;
  if (!rfid.PICC_ReadCardSerial()) return;
  MFRC522::PICC_Type piccType = rfid.PICC_GetType(rfid.uid.sak);
  Serial.println(rfid.PICC_GetTypeName(piccType));
  for (byte i = 0; i < rfid.uid.size; i++) { Serial.print(rfid.uid.uidByte[i] < 0x10 ? " 0" : " "); Serial.print(rfid.uid.uidByte[i], HEX); }
  Serial.println();
  MFRC522::StatusCode status = rfid.PCD_Authenticate(MFRC522::PICC_CMD_MF_AUTH_KEY_A, 4, &key, &(rfid.uid));
  if (status != MFRC522::STATUS_OK) { Serial.println(rfid.GetStatusCodeName(status)); return; }
  byte d[16] = {1, 2, 3}; Serial.println(rfid.GetStatusCodeName(rfid.MIFARE_Write(4, d, 16)));
  byte buffer[18]; byte size = sizeof(buffer); rfid.MIFARE_Read(4, buffer, &size); Serial.println(buffer[1]);
  rfid.PICC_HaltA(); rfid.PCD_StopCrypto1();
}`, [['run', 100], ['tap', 'U1'], ['run', 400], ['tap', 'U1'], ['run', 400]]],
  ['MFRC522 (2)', { A1: ['mcu-uno', { D10: 'ss', D9: 'rst', D11: 'mo', D12: 'mi', D13: 'sck', '3V3': '+3V3', GND: 'GND' }], U1: ['co-rfid', { SDA: 'ss', SCK: 'sck', MOSI: 'mo', MISO: 'mi', GND: 'GND', RST: 'rst', '3V3': '+3V3' }] }, `#include <SPI.h>
#include <MFRC522.h>
MFRC522 mfrc522(10, 9);
void setup() { Serial.begin(115200); while (!Serial); SPI.begin(); mfrc522.PCD_Init(); delay(4); }
void loop() { if ( ! mfrc522.PICC_IsNewCardPresent()) { return; } if ( ! mfrc522.PICC_ReadCardSerial()) { return; } mfrc522.PICC_DumpToSerial(&(mfrc522.uid)); }`, [['run', 100], ['tap', 'U1'], ['run', 1500]]],
  ['MFRC522 (3)', { A1: ['mcu-uno', { D10: 'ss', D8: 'rst', D11: 'mi', D12: 'mo', D13: 'sck', '3V3': '+3V3', GND: 'GND' }], U1: ['co-rfid', { SDA: 'ss', SCK: 'sck', MOSI: 'mo', MISO: 'mi', GND: 'GND', RST: 'rst', '3V3': '+3V3' }] }, `#include <SPI.h>
#include <MFRC522.h>
MFRC522 mfrc522(10, 9);
void setup() { Serial.begin(115200); SPI.begin(); mfrc522.PCD_Init(); mfrc522.PCD_DumpVersionToSerial(); }
void loop() { }`, [['run', 200]]],
  ['TimerOne, MsTimer2', { A1: ['mcu-uno', { '5V': '+5V', GND: 'GND' }] }, `#include <TimerOne.h>
#include <MsTimer2.h>
volatile unsigned long n = 0; int k = 0;
void blink() { n++; } void flash() { k++; }
void setup() { Serial.begin(9600); pinMode(9, OUTPUT); Timer1.initialize(10000); Timer1.attachInterrupt(blink); Timer1.pwm(9, 512); MsTimer2::set(100, flash); MsTimer2::start(); }
void loop() { delay(1000); noInterrupts(); unsigned long c = n; interrupts(); Serial.print(c); Serial.print(" "); Serial.println(k); }`, [['run', 3100]]],
  ['Ticker', { A1: ['mcu-c3', { '3V3': '+3V3', GND: 'GND' }] }, `#include <Ticker.h>
Ticker a, b, c; int n = 0; float deg;
void tick() { n++; } void with(int v) { Serial.printf("v=%d n=%d\\n", v, n); }
void setup() { Serial.begin(115200); a.attach(0.1, tick); b.attach_ms(500, with, 7); c.once(1.2, with, 9); }
void loop() { delay(10); if (n >= 20) { a.detach(); } }`, [['run', 2600]]],
  ['TinyGPS++, SoftwareSerial', { A1: ['mcu-uno', { D4: 'gt', D3: 'gr', '5V': '+5V', GND: 'GND' }], U1: ['sn-gps', { VCC: '+5V', RX: 'gr', TX: 'gt', GND: 'GND' }] }, `#include <TinyGPS++.h>
#include <SoftwareSerial.h>
static const int RXPin = 4, TXPin = 3; static const uint32_t GPSBaud = 9600;
TinyGPSPlus gps;
SoftwareSerial ss(RXPin, TXPin);
void setup() { Serial.begin(115200); ss.begin(GPSBaud); }
void loop() { while (ss.available() > 0) if (gps.encode(ss.read())) displayInfo(); if (millis() > 5000 && gps.charsProcessed() < 10) { Serial.println(F("No GPS detected: check wiring.")); while(true); } }
void displayInfo() { if (!gps.location.isUpdated()) return; Serial.print(F("Location: ")); if (gps.location.isValid()) { Serial.print(gps.location.lat(), 6); Serial.print(F(",")); Serial.print(gps.location.lng(), 6); } else Serial.print(F("INVALID")); Serial.print(F(" ")); if (gps.date.isValid()) { Serial.print(gps.date.year() > 2020); } if (gps.time.isValid()) { Serial.print(gps.time.minute() < 60); } Serial.print(" "); Serial.print(gps.altitude.meters()); Serial.print(" "); Serial.print(gps.satellites.value()); Serial.print(" "); Serial.println(gps.speed.kmph()); }`, [['run', 7000]]],
  ['SoftwareSerial', { A1: ['mcu-uno', { D4: 'gt', D3: 'gr', '5V': '+5V', GND: 'GND' }], U1: ['sn-gps', { VCC: '+5V', RX: 'gt', TX: 'gr', GND: 'GND' }] }, `#include <SoftwareSerial.h>
SoftwareSerial ss(4, 3);
void setup() { Serial.begin(115200); ss.begin(9600); }
void loop() { while (ss.available()) Serial.write(ss.read()); delay(1000); }`, [['run', 2000]]],
  ['SoftwareSerial (2)', { A1: ['mcu-uno', { D4: 'gt', D3: 'gr', '5V': '+5V', GND: 'GND' }], U1: ['sn-gps', { VCC: '+5V', RX: 'gr', TX: 'gt', GND: 'GND' }] }, `#include <SoftwareSerial.h>
SoftwareSerial ss(4, 3);
void setup() { Serial.begin(115200); ss.begin(9600); }
void loop() { while (ss.available()) Serial.write(ss.read()); delay(1000); }`, [['run', 3000]]],
  ['Encoder', { A1: ['mcu-uno', { D2: 'a', D3: 'b', '5V': '+5V', GND: 'GND' }], S1: ['el-enc', { CLK: 'a', DT: 'b', VCC: '+5V', GND: 'GND' }] }, `#include <Encoder.h>
Encoder myEnc(2, 3);
long oldPosition = -999;
void setup() { Serial.begin(9600); Serial.println("Basic Encoder Test:"); }
void loop() { long newPosition = myEnc.read(); if (newPosition != oldPosition) { oldPosition = newPosition; Serial.println(newPosition); } }`, [['run', 200], ['key', 'S1', '↻', 300], ['key', 'S1', '↻', 300], ['key', 'S1', '↺', 300], ['run', 300]]],
  ['ezButton, Bounce2', { A1: ['mcu-uno', { D2: 'a', D4: 'b', '5V': '+5V', GND: 'GND' }], S1: ['bp-no', { 0: 'a', 1: 'GND' }], S2: ['bp-no', { 0: 'b', 1: 'GND' }] }, `#include <ezButton.h>
#include <Bounce2.h>
ezButton button(2);
Bounce b = Bounce(); Bounce2::Button k = Bounce2::Button();
void setup() { Serial.begin(9600); button.setDebounceTime(50); b.attach(4, INPUT_PULLUP); b.interval(25); k.attach(4, INPUT_PULLUP); k.interval(5); k.setPressedState(LOW); }
void loop() { button.loop(); if (button.isPressed()) Serial.println("The button is pressed"); if (button.isReleased()) { Serial.println("The button is released"); Serial.println(button.getCount()); } b.update(); if (b.fell()) Serial.println("fell"); if (b.rose()) { Serial.println("rose"); Serial.println(b.previousDuration() > 100); } k.update(); if (k.pressed()) Serial.println("k"); }`, [['run', 200], ['hold', 'S1'], ['run', 200], ['free', 'S1'], ['run', 200], ['hold', 'S2'], ['run', 200], ['free', 'S2'], ['run', 200]]],
  ['sans bibliothèque', { A1: ['mcu-s3', { '3V3': '+3V3', GND: 'GND' }] }, `#define BTN_STOP_ALARM 0
hw_timer_t *timer = NULL;
volatile SemaphoreHandle_t timerSemaphore;
portMUX_TYPE timerMux = portMUX_INITIALIZER_UNLOCKED;
volatile uint32_t isrCounter = 0;
volatile uint32_t lastIsrAt = 0;
void ARDUINO_ISR_ATTR onTimer() {
  portENTER_CRITICAL_ISR(&timerMux);
  isrCounter = isrCounter + 1;
  lastIsrAt = millis();
  portEXIT_CRITICAL_ISR(&timerMux);
  xSemaphoreGiveFromISR(timerSemaphore, NULL);
}
void setup() {
  Serial.begin(115200);
  pinMode(BTN_STOP_ALARM, INPUT_PULLUP);
  timerSemaphore = xSemaphoreCreateBinary();
  timer = timerBegin(1000000);
  timerAttachInterrupt(timer, &onTimer);
  timerAlarm(timer, 1000000, true, 0);
}
void loop() {
  if (xSemaphoreTake(timerSemaphore, 0) == pdTRUE) {
    uint32_t isrCount = 0, isrTime = 0;
    portENTER_CRITICAL(&timerMux);
    isrCount = isrCounter;
    isrTime = lastIsrAt;
    portEXIT_CRITICAL(&timerMux);
    Serial.print("onTimer no. "); Serial.print(isrCount); Serial.print(" at "); Serial.print(isrTime); Serial.println(" ms");
    if (isrCount == 3) { timerEnd(timer); timer = NULL; }
  }
}`, [['run', 5000]]],
  ['sans bibliothèque (2)', { A1: ['mcu-c3', { '3V3': '+3V3', GND: 'GND' }] }, `hw_timer_t *t, *u; int n = 0;
void f(void *p) { (*(int *)p)++; } void g() { Serial.println("g"); }
void setup() { Serial.begin(115200); t = timerBegin(1000); timerAttachInterruptArg(t, f, &n); timerAlarm(t, 50, true, 4); u = timerBegin(1000000); timerAttachInterrupt(u, g); timerAlarm(u, 300000, false, 0); Serial.println(timerBegin(1000) == NULL); delay(500); Serial.println(n); Serial.println((long)timerReadMillis(u) > 490); timerStop(u); long a = timerRead(u); delay(100); Serial.println(a == (long)timerRead(u)); Serial.println(timerGetFrequency(t)); }
void loop() {}`, [['run', 1000]]],
  ['sans bibliothèque (3)', { A1: ['mcu-s3', { '3V3': '+3V3', GND: 'GND' }] }, `hw_timer_t *t; void f() {}
void setup() { t = timerBegin(0, 80, true); timerAttachInterrupt(t, &f, true); timerAlarmWrite(t, 1000000, true); timerAlarmEnable(t); ledcSetup(0, 5000, 8); ledcAttachPin(5, 0); }
void loop() {}`, [['run', 500]]],
  ['sans bibliothèque (4)', { A1: ['mcu-uno', { D13: 'a', D2: 'b', D8: 'c', '5V': '+5V', GND: 'GND' }], S1: ['el-tact', { 1: 'b', 3: 'GND' }] }, `void setup() { Serial.begin(9600); DDRB |= (1 << DDB5); PORTB |= _BV(PB5); Serial.println(DDRB, BIN); Serial.println(digitalRead(13)); PORTB &= ~(1 << PORTB5); Serial.println(PORTB & B00100000); PORTB ^= bit(5); Serial.println(PINB & 32); DDRD = B00000010; PORTD |= 1 << PD2; Serial.println(PIND, BIN); PINB = 32; Serial.println(PORTB, BIN); if (!(PIND & (1 << PIND2))) Serial.println("bas"); else Serial.println("haut"); uint8_t s = PORTB; Serial.println(s); pinMode(8, OUTPUT); Serial.println(DDRB, BIN); }
void loop() { static bool w = true; bool v = PIND & _BV(PIND2); if (v != w) { w = v; Serial.println(v ? "relache" : "appui"); } }`, [['run', 200], ['hold', 'S1'], ['run', 100], ['free', 'S1'], ['run', 100]]],
  ['WiFi, WebServer', { A1: ['mcu-s3', { '3V3': '+3V3', GND: 'GND' }] }, `#include <WiFi.h>
#include <WebServer.h>
WebServer server(80);
void setup() { WiFi.begin("a", "b"); while (WiFi.status() != WL_CONNECTED) delay(500); truc(3); }
void loop() { server.handleClient(); }`, [['run', 500]]],
  ['sans bibliothèque (5)', { A1: ['mcu-s3', { '3V3': '+3V3', GND: 'GND' }] }, `TaskHandle_t t1;
void tache(void *p) { for (;;) { vTaskDelay(100 / portTICK_PERIOD_MS); } }
void setup() { xTaskCreatePinnedToCore(tache, "t", 1000, NULL, 1, &t1, 0); dacWrite(25, 100); }
void loop() { }`, [['run', 500]]],
  ['avr/interrupt', { A1: ['mcu-uno', { '5V': '+5V', GND: 'GND' }] }, `#include <avr/interrupt.h>
ISR(TIMER1_COMPA_vect) { digitalWrite(13, !digitalRead(13)); }
void setup() { TCCR1A = 0; TCCR1B |= (1 << 3); }
void loop() { }`, [['run', 500]]],
  ['Wire', { A1: ['mcu-uno', { '5V': '+5V', GND: 'GND' }] }, `DeviceAddress a;
void setup() { IrReceiver.begin(2); EEPROM.write(0, 1); Wire.begin(); Timer1.initialize(); SPI.begin(); }
void loop() { }`, [['run', 500]]],
  ['sans bibliothèque (6)', { A1: ['mcu-uno', { '5V': '+5V', GND: 'GND' }] }, `TinyGPSPlus gps; ezButton b(3); Bounce2::Button k; MFRC522 r(1, 2); Adafruit_BME280 z;
void setup() { }
void loop() { }`, [['run', 500]]],
  ['avr/wdt', { A1: ['mcu-uno', { '5V': '+5V', GND: 'GND' }] }, `#include <avr/wdt.h>
void setup() { wdt_enable(WDTO_2S); }
void loop() { delay(1000); wdt_reset(); if (millis() > 4000) delay(3000); }`, [['run', 9000]]],
  ['sans bibliothèque (7)', { A1: ['mcu-uno', { '5V': '+5V', GND: 'GND' }] }, `void setup() { tone(8, 440); analogWrite(3, 100); }
void loop() { }`, [['run', 500]]],
  ['sans bibliothèque (8)', { A1: ['mcu-uno', { '5V': '+5V', GND: 'GND' }] }, `void setup() { digitalwrite(3, HIGH); serial.begin(9600); }
void loop() { }`, [['run', 500]]],
  ['Wire (2)', { A1: ['mcu-uno', { A4: 'sda', A5: 'scl', '5V': '+5V', GND: 'GND' }], P1: ['ds-oled', { GND: 'GND', VCC: '+5V', SCL: 'scl', SDA: 'sda' }], U2: ['sn-rtc', { GND: 'GND', VCC: '+5V', SCL: 'scl', SDA: 'sda' }] }, `#include <Wire.h>
void setup() { Wire.begin(); Serial.begin(9600); while (!Serial); Serial.println("\\nI2C Scanner"); }
void loop() { byte error, address; int nDevices; Serial.println("Scanning..."); nDevices = 0;
 for (address = 1; address < 127; address++) { Wire.beginTransmission(address); error = Wire.endTransmission(); if (error == 0) { Serial.print("I2C device found at address 0x"); if (address < 16) Serial.print("0"); Serial.print(address, HEX); Serial.println("  !"); nDevices++; } else if (error == 4) { Serial.print("Unknown error at address 0x"); Serial.println(address, HEX); } }
 if (nDevices == 0) Serial.println("No I2C devices found\\n"); else Serial.println("done\\n"); delay(5000); }`, [['run', 1500]]],
  ['Wire (3)', { A1: ['mcu-c3', { GPIO8: 'sda', GPIO9: 'scl', '3V3': '+3V3', GND: 'GND' }], P1: ['ds-oled', { GND: 'GND', VCC: '+3V3', SCL: 'scl', SDA: 'sda' }], U2: ['sn-rtc', { GND: 'GND', VCC: '+3V3', SCL: 'scl', SDA: 'sda' }] }, `#include <Wire.h>
void setup() { Wire.begin(); Serial.begin(9600); while (!Serial); Serial.println("\\nI2C Scanner"); }
void loop() { byte error, address; int nDevices; Serial.println("Scanning..."); nDevices = 0;
 for (address = 1; address < 127; address++) { Wire.beginTransmission(address); error = Wire.endTransmission(); if (error == 0) { Serial.print("I2C device found at address 0x"); if (address < 16) Serial.print("0"); Serial.print(address, HEX); Serial.println("  !"); nDevices++; } else if (error == 4) { Serial.print("Unknown error at address 0x"); Serial.println(address, HEX); } }
 if (nDevices == 0) Serial.println("No I2C devices found\\n"); else Serial.println("done\\n"); delay(5000); }`, [['run', 1500]]],
  ['Wire (4)', { A1: ['mcu-s3', { GPIO4: 'sda', GPIO5: 'scl', '3V3': '+3V3', GND: 'GND' }], P1: ['ds-oled', { GND: 'GND', VCC: '+3V3', SCL: 'scl', SDA: 'sda' }], U2: ['sn-rtc', { GND: 'GND', VCC: '+3V3', SCL: 'scl', SDA: 'sda' }] }, `#include <Wire.h>
void setup() { Wire.begin(4, 5); Serial.begin(9600); while (!Serial); Serial.println("\\nI2C Scanner"); }
void loop() { byte error, address; int nDevices; Serial.println("Scanning..."); nDevices = 0;
 for (address = 1; address < 127; address++) { Wire.beginTransmission(address); error = Wire.endTransmission(); if (error == 0) { Serial.print("I2C device found at address 0x"); if (address < 16) Serial.print("0"); Serial.print(address, HEX); Serial.println("  !"); nDevices++; } else if (error == 4) { Serial.print("Unknown error at address 0x"); Serial.println(address, HEX); } }
 if (nDevices == 0) Serial.println("No I2C devices found\\n"); else Serial.println("done\\n"); delay(5000); }`, [['run', 1500]]],
  ['Wire (5)', { A1: ['mcu-uno', { A4: 'sda', A5: 'scl', '5V': '+5V', GND: 'GND' }], U2: ['sn-rtc', { GND: 'GND', VCC: '+5V', SCL: 'scl', SDA: 'sda' }] }, `#include <Wire.h>
#define DS 0x68
byte bcd(byte v) { return ((v / 10 * 16) + (v % 10)); } byte dec(byte v) { return ((v / 16 * 10) + (v % 16)); }
void setup() { Wire.begin(); Serial.begin(9600); Wire.beginTransmission(DS); Wire.write(0); Wire.write(bcd(30)); Wire.write(bcd(42)); Wire.write(bcd(16)); Wire.write(bcd(5)); Wire.write(bcd(13)); Wire.write(bcd(10)); Wire.write(bcd(16)); Wire.endTransmission(); delay(2100);
 Wire.beginTransmission(DS); Wire.write(0); Wire.endTransmission(); Wire.requestFrom(DS, 7); byte s = dec(Wire.read() & 0x7f), m = dec(Wire.read()), h = dec(Wire.read() & 0x3f), dw = dec(Wire.read()), d = dec(Wire.read()), mo = dec(Wire.read()), y = dec(Wire.read()); Serial.print(h); Serial.print(":"); Serial.print(m); Serial.print(":"); Serial.print(s); Serial.print(" "); Serial.print(d); Serial.print("/"); Serial.print(mo); Serial.print("/"); Serial.println(y); }
void loop() {}`, [['run', 2500]]],
  ['Adafruit_SH110X', { A1: ['mcu-uno', { A4: 'sda', A5: 'scl', '5V': '+5V', GND: 'GND' }], P1: ['ds-oled', { GND: 'GND', VCC: '+5V', SCL: 'scl', SDA: 'sda' }] }, `#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SH110X.h>
Adafruit_SH1106G display = Adafruit_SH1106G(128, 64, &Wire, -1);
static const unsigned char PROGMEM logo[] = { 0b11111111, 0b10000001, 0b10111101, 0b10100101, 0b10100101, 0b10111101, 0b10000001, 0b11111111 };
void setup() { display.begin(0x3C, true); display.clearDisplay(); display.setTextSize(1); display.setTextColor(SH110X_WHITE); display.setCursor(0, 0); display.println("Hi"); display.drawBitmap(20, 0, logo, 8, 8, SH110X_WHITE); display.display(); Serial.begin(9600); Serial.println(display.getPixel(20, 0)); Serial.println(display.getPixel(21, 1)); }
void loop() {}`, [['run', 300]]],
  ['Adafruit_SSD1306, Fonts/FreeSans9pt7b', { A1: ['mcu-uno', { A4: 'sda', A5: 'scl', '5V': '+5V', GND: 'GND' }], P1: ['ds-oled', { GND: 'GND', VCC: '+5V', SCL: 'scl', SDA: 'sda' }] }, `#include <Adafruit_SSD1306.h>
#include <Fonts/FreeSans9pt7b.h>
Adafruit_SSD1306 display(128, 64, &Wire, -1);
void setup() { display.begin(SSD1306_SWITCHCAPVCC, 0x3C); display.clearDisplay(); display.setFont(&FreeSans9pt7b); display.setTextColor(WHITE); display.setCursor(0, 14); display.print("Ab"); display.display(); }
void loop() {}`, [['run', 300]]],
  ['Adafruit_ST7735', { A1: ['mcu-uno', { D10: 'cs', D9: 'rst', D8: 'dc', D11: 'mo', D13: 'sck', '5V': '+5V', GND: 'GND' }], P1: ['ds-tft', { VCC: '+5V', GND: 'GND', CS: 'cs', RST: 'rst', DC: 'dc', MOSI: 'mo', SCK: 'sck', LED: '+5V' }] }, `#include <Adafruit_GFX.h>
#include <Adafruit_ST7735.h>
#include <SPI.h>
#define TFT_CS 10
#define TFT_RST 9
#define TFT_DC 8
Adafruit_ST7735 tft = Adafruit_ST7735(TFT_CS, TFT_DC, TFT_RST);
void setup() { Serial.begin(9600); tft.initR(INITR_BLACKTAB); tft.fillScreen(ST77XX_BLACK); tft.setRotation(1); tft.setCursor(0, 0); tft.setTextColor(ST77XX_YELLOW); tft.print("ST"); tft.fillRect(20, 10, 5, 4, ST7735_RED); Serial.print(tft.width()); Serial.print("x"); Serial.println(tft.height()); }
void loop() {}`, [['run', 3000]]],
  ['Adafruit_ST7789', { A1: ['mcu-s3', { GPIO15: 'cs', GPIO16: 'rst', GPIO17: 'dc', GPIO6: 'mo', GPIO7: 'sck', '3V3': '+3V3', GND: 'GND' }], P1: ['ds-tft', { VCC: '+3V3', GND: 'GND', CS: 'cs', RST: 'rst', DC: 'dc', MOSI: 'mo', SCK: 'sck', LED: '+3V3' }] }, `#include <SPI.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ST7789.h>
Adafruit_ST7789 tft = Adafruit_ST7789(15, 17, 16);
void setup() { SPI.begin(7, -1, 6, 15); tft.init(240, 320); tft.fillScreen(ST77XX_BLUE); tft.drawPixel(3, 4, 0xFFFF); }
void loop() {}`, [['run', 2000]]],
  ['Adafruit_ST7789 (2)', { A1: ['mcu-s3', { GPIO15: 'cs', GPIO16: 'rst', GPIO17: 'dc', GPIO6: 'mo', GPIO7: 'sck', '3V3': '+3V3', GND: 'GND' }], P1: ['ds-tft', { VCC: '+3V3', GND: 'GND', CS: 'cs', RST: 'rst', DC: 'dc', MOSI: 'mo', SCK: 'sck', LED: '+3V3' }] }, `#include <SPI.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ST7789.h>
Adafruit_ST7789 tft = Adafruit_ST7789(15, 17, 16);
void setup() { tft.init(240, 320); tft.fillScreen(ST77XX_BLUE); }
void loop() {}`, [['run', 2000]]],
  ['AccelStepper, MultiStepper', { A1: ['mcu-uno', { D2: 's1', D5: 'd1', D3: 's2', D6: 'd2', '5V': '+5V', GND: 'GND' }] }, `#include <AccelStepper.h>
#include <MultiStepper.h>
AccelStepper a(AccelStepper::DRIVER, 2, 5), b(1, 3, 6); MultiStepper steppers;
void setup() { Serial.begin(9600); a.setMaxSpeed(1000); b.setMaxSpeed(1000); steppers.addStepper(a); steppers.addStepper(b); long p[2]; p[0] = 200; p[1] = -100; steppers.moveTo(p); steppers.runSpeedToPosition(); Serial.println(a.currentPosition()); Serial.println(b.currentPosition()); Serial.println(millis()); }
void loop() {}`, [['run', 1500]]],
  ['TinyGPSPlus', { A1: ['mcu-s3', { GPIO4: 'gt', GPIO5: 'gr', '3V3': '+3V3', GND: 'GND' }], U1: ['sn-gps', { VCC: '+3V3', RX: 'gr', TX: 'gt', GND: 'GND' }] }, `#include <TinyGPSPlus.h>
TinyGPSPlus gps;
void setup() { Serial.begin(115200); Serial2.begin(9600, SERIAL_8N1, 4, 5); }
void loop() { while (Serial2.available()) gps.encode(Serial2.read()); static uint32_t t; if (millis() - t > 2000) { t = millis(); Serial.println(gps.location.isValid() ? gps.location.lat() : -1.0, 4); Serial.println(gps.charsProcessed() > 50); } }`, [['run', 7000]]],
  ['Keypad (5)', { A1: ['mcu-s3', { GPIO4: 'r1', GPIO5: 'r2', GPIO6: 'r3', GPIO7: 'r4', GPIO15: 'c1', GPIO16: 'c2', GPIO17: 'c3', GPIO18: 'c4', '3V3': '+3V3', GND: 'GND' }], S1: ['el-pad', { R1: 'r1', R2: 'r2', R3: 'r3', R4: 'r4', C1: 'c1', C2: 'c2', C3: 'c3', C4: 'c4' }] }, `#include <Keypad.h>
const byte ROWS = 4, COLS = 4; char keys[ROWS][COLS] = { {'1','2','3','A'}, {'4','5','6','B'}, {'7','8','9','C'}, {'*','0','#','D'} };
byte rowPins[ROWS] = {4, 5, 6, 7}, colPins[COLS] = {15, 16, 17, 18};
Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, ROWS, COLS);
String saisie = "";
void setup() { Serial.begin(115200); }
void loop() { char k = keypad.getKey(); if (k) { if (k == '#') { Serial.println(saisie == "123" ? "OK" : "NON"); saisie = ""; } else saisie += k; } }`, [['run', 100], ['key', 'S1', '1'], ['key', 'S1', '2'], ['key', 'S1', '3'], ['key', 'S1', '#'], ['key', 'S1', '4'], ['key', 'S1', '5'], ['key', 'S1', '#']]],
  ['sans bibliothèque (9)', { A1: ['mcu-uno', {}] }, `int *p = 0; void f(int *q = 0) { Serial.println(q == 0); } class A { public: char *s; A(const char *t = 0, void *w = 0) { Serial.println(w == NULL); } }; A a; void setup() { Serial.begin(9600); f(); A b("x"); p = 0; int *r = 0; f(0); Serial.println(p == r); if (!r) Serial.println("nul"); r = NULL; void *v = 0; const char *z = 0; z = false ? "a" : 0; Serial.println(z == 0); } void loop() {}`, [['run', 500]]],
  ['sans bibliothèque (10)', { A1: ['mcu-uno', {}] }, `struct S { int toString; int constructor; }; int valueOf(int hasOwnProperty) { return hasOwnProperty + 1; } String toString(int n) { return String(n); } void setup() { Serial.begin(9600); S s; s.toString = 4; s.constructor = 5; Serial.println(s.toString + s.constructor); Serial.println(valueOf(3)); Serial.println(toString(12)); } void loop() {}`, [['run', 500]]],
  ['toString, constructor', { A1: ['mcu-uno', {}] }, `#include <toString>
#include <constructor>
void setup() {} void loop() {}`, [['run', 500]]],
  ['sans bibliothèque (11)', { A1: ['mcu-uno', {}] }, `void setup() { constructor(3); } void loop() {}`, [['run', 500]]],
  ['sans bibliothèque (12)', { A1: ['mcu-uno', {}] }, `void setup() { toString x; __proto__ = 3; } void loop() {}`, [['run', 500]]],
  ['sans bibliothèque (13)', { A1: ['mcu-uno', {}] }, `#define toString 5
#ifdef constructor
#error "non"
#endif
void setup() { Serial.begin(9600); Serial.println(toString); } void loop() {}`, [['run', 500]]],
];

/** Tout ce que montre un montage. */
function told(b: ReturnType<typeof bench>, parts: string[]) {
  const c = b.code;
  return [
    b.said + (c.fault ? `!! ${c.fault.line} : ${c.fault.msg}\n` : '') + c.hints.map((h) => `? ${h.line} : ${h.msg}\n`).join(''),
    ...[...b.f.screens].map(([id, s]) => `${id}\n${drawn(s)}`), ...parts.flatMap((k) => (b.info(k) ? [`${k} : ${b.info(k)}`] : [])),
  ].join('\n').trimEnd();
}

describe('bibliothèques Arduino', () => {
  // L'horloge des modules part de l'heure de la tablette.
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 4, 14, 10, 30, 0) }); });
  afterAll(() => { vi.useRealTimers(); });
  it.each(CASES)('%s', (_name, parts, code, acts) => {
    const b = bench(parts, code);
    for (const [k, ...a] of acts) (b[k] as (...x: unknown[]) => unknown)(...a);
    expect(told(b, Object.keys(parts))).toMatchSnapshot();
  });
});
