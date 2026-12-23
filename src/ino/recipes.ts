/*
 * Morceaux de code prêts à insérer dans un croquis. Chacun se suffit à lui-même : il se place dans un croquis déjà commencé
 * sans rien y casser, ne bloque pas la boucle, et se retire sans laisser de trace ailleurs. Aucun ne met en mouvement de lui-même
 * un moteur ou un relais : l'exemple est alors en commentaire, à activer quand on est prêt.
 */

/** Ce qu'un morceau ajoute, et où : bibliothèques, déclarations, fonctions, fin de setup(), fin de loop(). */
export interface Piece { inc?: string[]; decl?: string[]; fns?: string[]; setup?: string[]; loop?: string[] }
/** Sorte de broche : quelconque, à impulsions réglables, à interruption, analogique. */
export type Kind = 'd' | 'pwm' | 'int' | 'an';
/** Ce dont un morceau dispose : les broches de son module, et des noms encore libres. */
export interface Use {
  esp: boolean;
  /** Repère du module pour les commentaires : « B1 : », ou rien. */
  tag: string;
  /** Broche raccordée à cette borne ; à défaut, une broche libre qui convient. */
  pin(term: string, kind?: Kind): string;
  /** La borne est-elle raccordée ? */
  has(term: string): boolean;
  /** Le module est sur le schéma : ses bornes non raccordées ne servent pas. */
  real: boolean;
  /** Nom libre dans le croquis ; `own` : suivi du repère du module. */
  name(base: string, own?: boolean): string;
  /** Réglage de la fiche du symbole. */
  param(k: string): unknown;
}
export type RecipeGroup = 'Commande' | 'Capteurs' | 'Affichage' | 'Moteurs et sorties' | 'Communication' | 'Programme' | 'Langage';
export interface Recipe { id: string; t: string; d: string; g: RecipeGroup; keys?: string; /** symboles concernés */ of?: string[]; make(x: Use): Piece }

const list: Recipe[] = [];
const add = (g: RecipeGroup, id: string, t: string, d: string, make: Recipe['make'], of?: string[], keys?: string) => { list.push({ id, t, d, g, make, ...(of ? { of } : {}), ...(keys ? { keys } : {}) }); };
/** Répète quelque chose sans bloquer la boucle. */
const every = (x: Use, what: string, ms: number, l: string[]): { decl: string[]; loop: string[] } => {
  const h = x.name(`heure_${what}`, true);
  return { decl: [`unsigned long ${h} = 0;`], loop: [`if (millis() - ${h} >= ${ms}) {`, `  ${h} = millis();`, ...l.map((s) => `  ${s}`), '}'] };
};
/** Broches du bus I2C, à rappeler tant que le module n'est pas raccordé. */
const wires = (x: Use) => (x.real ? [] : [`// SDA sur ${x.esp ? 8 : 'A4'}, SCL sur ${x.esp ? 9 : 'A5'}`]);
/** Bus I2C : un ESP32 accepte d'autres broches que les siennes, à condition de les nommer. */
const i2c = (x: Use, always = false): string[] => (x.esp && x.has('SDA') && x.has('SCL') ? [`Wire.begin(${x.pin('SDA')}, ${x.pin('SCL')});   // SDA, SCL`] : always ? ['Wire.begin();'] : []);
const spi = (x: Use, miso: string, mosi: string, sck: string, ss: string): string[] => (x.esp && x.real && x.has(sck) ? [`SPI.begin(${x.pin(sck)}, ${x.has(miso) ? x.pin(miso) : -1}, ${x.has(mosi) ? x.pin(mosi) : -1}, ${ss});   // SCK, MISO, MOSI, SS`] : []);
const say = (label: string, v: string, unit = '') => `Serial.print("${label} : "); Serial.print(${v}); Serial.println("${unit && ` ${unit}`}");`;
/** Sortie mise au repos sans à-coup : une carte Arduino retient le niveau avant même de devenir une sortie, un ESP32 seulement après. */
export const resting = (x: Pick<Use, 'esp'>, n: string, low: boolean): string[] => { const l = [`digitalWrite(${n}, ${low ? 'HIGH' : 'LOW'});   // au repos`, `pinMode(${n}, OUTPUT);`]; return x.esp ? l.reverse() : l; };
/** Titre d'un morceau : « // B1 : capteur… ». */
const title = (x: Use, s: string) => `// ${x.tag ? `${x.tag} : ${s}` : s[0].toUpperCase() + s.slice(1)}`;

/* ── Commande ── */
add('Commande', 'bouton', 'Bouton-poussoir', 'Lu sans résistance : le bouton va à GND', (x) => {
  const p = x.name('bouton', true), v = x.name('appui', true);
  return { decl: [`const int ${p} = ${x.pin('1')};   // entre la broche et GND`], setup: [`pinMode(${p}, INPUT_PULLUP);`], loop: [`bool ${v} = digitalRead(${p}) == LOW;   // vrai tant qu’on appuie`, `if (${v}) {`, '  // à compléter', '}'] };
}, undefined, 'interrupteur contact entrée poussoir');
add('Commande', 'bascule', 'Bouton marche / arrêt', 'Un appui allume, le suivant éteint', (x) => {
  const b = x.name('bouton', true), s = x.name('sortie', true), on = x.name('marche', true), was = x.name('avant', true), h = x.name('heure_appui', true), v = x.name('appui', true);
  return {
    decl: [`const int ${b} = ${x.pin('1')};   // entre la broche et GND`, `const int ${s} = ${x.pin('2')};`, `bool ${on} = false, ${was} = false;`, `unsigned long ${h} = 0;`],
    setup: [`pinMode(${b}, INPUT_PULLUP);`, `pinMode(${s}, OUTPUT);`],
    loop: ['// Un appui change l’état ; les rebonds du contact sont ignorés pendant 50 ms', `bool ${v} = digitalRead(${b}) == LOW;`, `if (${v} != ${was} && millis() - ${h} > 50) {`, `  ${h} = millis();`, `  ${was} = ${v};`, `  if (${v}) ${on} = !${on};`, '}', `digitalWrite(${s}, ${on} ? HIGH : LOW);`],
  };
}, undefined, 'télérupteur anti-rebond bascule toggle');
add('Commande', 'maintien', 'Marche / arrêt à deux boutons', 'Auto-maintien : l’arrêt est prioritaire', (x) => {
  const m = x.name('bouton_marche', true), a = x.name('bouton_arret', true), k = x.name('contacteur', true), on = x.name('en_marche', true);
  return {
    decl: [`const int ${m} = ${x.pin('1')};   // contact NO entre la broche et GND`, `const int ${a} = ${x.pin('2')};   // contact NF entre la broche et GND`, `const int ${k} = ${x.pin('3')};`, `bool ${on} = false;`],
    setup: [`pinMode(${m}, INPUT_PULLUP);`, `pinMode(${a}, INPUT_PULLUP);`, `pinMode(${k}, OUTPUT);`],
    loop: [`if (digitalRead(${m}) == LOW) ${on} = true;`, `if (digitalRead(${a}) == HIGH) ${on} = false;   // bouton d’arrêt appuyé, ou fil coupé`, `digitalWrite(${k}, ${on} ? HIGH : LOW);`],
  };
}, undefined, 'contacteur auto-maintien démarreur moteur arrêt');
add('Commande', 'pot', 'Potentiomètre', 'Mesure de 0 à 100 %', (x) => {
  const p = x.name('potentiometre', true), v = x.name('reglage', true), e = every(x, 'mesure', 500, [`int ${v} = map(analogRead(${p}), 0, ${x.esp ? 4095 : 1023}, 0, 100);`, say('Réglage', v, '%')]);
  return { decl: [`const int ${p} = ${x.pin('2', 'an')};`, ...e.decl], loop: e.loop };
}, undefined, 'consigne analogique analogread');
add('Commande', 'clavier', 'Clavier 4 × 4', 'Bibliothèque Keypad', (x) => {
  const t = x.name('touches', true), l = x.name('lignes', true), c = x.name('colonnes', true), k = x.name('clavier'), v = x.name('touche', true), pins = (s: string) => [1, 2, 3, 4].map((i) => x.pin(`${s}${i}`)).join(', ');
  return {
    inc: ['Keypad.h'],
    decl: [title(x, 'clavier 4 × 4'), `char ${t}[4][4] = {`, "  {'1', '2', '3', 'A'},", "  {'4', '5', '6', 'B'},", "  {'7', '8', '9', 'C'},", "  {'*', '0', '#', 'D'}", '};', `byte ${l}[4] = {${pins('R')}};`, `byte ${c}[4] = {${pins('C')}};`, `Keypad ${k}(makeKeymap(${t}), ${l}, ${c}, 4, 4);`],
    loop: [`char ${v} = ${k}.getKey();`, `if (${v}) {`, `  Serial.print("Touche : "); Serial.println(${v});`, '}'],
  };
}, ['el-pad'], 'digicode code touches');
add('Commande', 'codeur', 'Encodeur rotatif', 'Bibliothèque Encoder', (x) => {
  const e = x.name('codeur'), pos = x.name('position', true), n = x.name('lu', true), sw = x.has('SW') || !x.real ? x.name('bouton_codeur') : '', a = x.has('A') || x.has('B') ? ['A', 'B'] : ['CLK', 'DT'];
  return {
    inc: ['Encoder.h'],
    decl: [title(x, 'encodeur rotatif'), `Encoder ${e}(${x.pin(a[0], 'int')}, ${x.pin(a[1], 'int')});`, `long ${pos} = 0;`, ...(sw ? [`const int ${sw} = ${x.pin('SW')};`] : [])],
    setup: sw ? [`pinMode(${sw}, INPUT_PULLUP);`] : [],
    loop: [`long ${n} = ${e}.read() / 4;   // quatre impulsions par cran`, `if (${n} != ${pos}) {`, `  ${pos} = ${n};`, `  Serial.print("Position : "); Serial.println(${pos});`, '}', ...(sw ? [`if (digitalRead(${sw}) == LOW) ${e}.write(0);   // un appui remet à zéro`] : [])],
  };
}, ['el-enc', 'sn-coder'], 'codeur incrémental bouton rotatif menu');
add('Commande', 'manette', 'Joystick', 'Deux axes et un bouton', (x) => {
  const h = x.name('axe_x', true), v = x.name('axe_y', true), b = x.has('SW') || !x.real ? x.name('bouton_axe', true) : '';
  const e = every(x, 'axes', 200, [`Serial.print("X : "); Serial.print(analogRead(${h}));`, `Serial.print("   Y : "); Serial.print(analogRead(${v}));`, ...(b ? [`Serial.println(digitalRead(${b}) == LOW ? "   appuyé" : "");`] : ['Serial.println();'])]);
  return { decl: [title(x, 'joystick'), `const int ${h} = ${x.pin('VRX', 'an')};`, `const int ${v} = ${x.pin('VRY', 'an')};`, ...(b ? [`const int ${b} = ${x.pin('SW')};`] : []), ...e.decl], setup: b ? [`pinMode(${b}, INPUT_PULLUP);`] : [], loop: e.loop };
}, ['el-joy'], 'manette axes analogique');
add('Commande', 'telecommande', 'Télécommande infrarouge', 'Bibliothèque IRremote', (x) => {
  const p = x.name('recepteur_ir', true);
  return {
    inc: ['IRremote.hpp'], decl: [title(x, 'récepteur infrarouge'), `const int ${p} = ${x.pin('OUT')};`], setup: [`IrReceiver.begin(${p});`],
    loop: ['if (IrReceiver.decode()) {', '  Serial.print("Touche : 0x"); Serial.println(IrReceiver.decodedIRData.command, HEX);', '  IrReceiver.resume();', '}'],
  };
}, ['co-ir'], 'ir infrarouge télécommande');

/* ── Capteurs ── */
add('Capteurs', 'ultrason', 'Distance à ultrasons (HC-SR04)', 'Sans bibliothèque', (x) => {
  const t = x.name('trig', true), r = x.name('echo', true), f = x.name('distance', true), d = x.name('cm', true), e = every(x, 'distance', 500, [`float ${d} = ${f}();`, say('Distance', d, 'cm')]);
  return {
    decl: [title(x, 'capteur à ultrasons'), `const int ${t} = ${x.pin('TRIG')};`, `const int ${r} = ${x.pin('ECHO')};`, ...e.decl], setup: [`pinMode(${t}, OUTPUT);`, `pinMode(${r}, INPUT);`], loop: e.loop,
    fns: ['// Distance en centimètres, ou -1 si rien n’est en vue', `float ${f}() {`, `  digitalWrite(${t}, LOW);`, '  delayMicroseconds(2);', `  digitalWrite(${t}, HIGH);`, '  delayMicroseconds(10);', `  digitalWrite(${t}, LOW);`, `  unsigned long duree = pulseIn(${r}, HIGH, 30000);`, '  return duree > 0 ? duree * 0.0343 / 2 : -1;', '}'],
  };
}, ['sn-sr04'], 'niveau cuve obstacle sr04');
add('Capteurs', 'laser', 'Distance laser (VL53L0X)', 'Bibliothèque VL53L0X de Pololu', (x) => {
  const o = x.name('laser'), v = x.name('mm', true), e = every(x, 'laser', 200, [`int ${v} = ${o}.readRangeContinuousMillimeters();`, `if (${o}.timeoutOccurred()) Serial.println("Capteur laser : pas de réponse");`, `else { ${say('Distance', v, 'mm')} }`]);
  return { inc: ['Wire.h', 'VL53L0X.h'], decl: [title(x, 'capteur de distance laser'), ...wires(x), `VL53L0X ${o};`, ...e.decl], setup: [...i2c(x, true), `${o}.setTimeout(500);`, `if (!${o}.init()) Serial.println("Capteur laser introuvable");`, `${o}.startContinuous();`], loop: e.loop };
}, ['sn-tof'], 'distance tof');
add('Capteurs', 'dht', 'Température et humidité (DHT22, DHT11)', 'Bibliothèque DHT sensor library', (x) => {
  const o = x.name('dht'), t = x.name('temperature', true), h = x.name('humidite', true);
  const e = every(x, 'dht', 2000, [`float ${t} = ${o}.readTemperature();`, `float ${h} = ${o}.readHumidity();`, `if (isnan(${t})) Serial.println("Capteur DHT : pas de réponse");`, 'else {', `  Serial.print("Température : "); Serial.print(${t}, 1);`, `  Serial.print(" °C   Humidité : "); Serial.print(${h}, 0); Serial.println(" %");`, '}']);
  return { inc: ['DHT.h'], decl: [title(x, 'température et humidité ; écrivez DHT11 pour le modèle bleu'), `DHT ${o}(${x.pin('DATA')}, DHT22);`, ...e.decl], setup: [`${o}.begin();`], loop: e.loop };
}, ['sn-dht'], 'thermostat hygrométrie');
add('Capteurs', 'ds18', 'Sonde de température (DS18B20)', 'Bibliothèques OneWire et DallasTemperature', (x) => {
  const w = x.name('fil', true), o = x.name('sonde'), t = x.name('degres', true);
  const e = every(x, 'sonde', 1000, [`float ${t} = ${o}.getTempCByIndex(0);   // mesure lancée une seconde plus tôt`, `if (${t} == DEVICE_DISCONNECTED_C) Serial.println("Sonde DS18B20 : pas de réponse");`, `else { ${say('Température', t, '°C')} }`, `${o}.requestTemperatures();`]);
  return { inc: ['OneWire.h', 'DallasTemperature.h'], decl: [title(x, 'sonde de température, avec 4,7 kΩ entre DQ et l’alimentation'), `OneWire ${w}(${x.pin('DQ')});`, `DallasTemperature ${o}(&${w});`, ...e.decl], setup: [`${o}.begin();`, `${o}.setWaitForConversion(false);   // la mesure dure 0,75 s : on n’attend pas`, `${o}.requestTemperatures();`], loop: e.loop };
}, ['sn-ds18'], 'température dallas eau');
add('Capteurs', 'bme', 'Température, pression, humidité (BME280)', 'Bibliothèque Adafruit BME280', (x) => {
  const o = x.name('bme'), e = every(x, 'bme', 1000, [say('Température', `${o}.readTemperature()`, '°C'), say('Humidité', `${o}.readHumidity()`, '%'), say('Pression', `${o}.readPressure() / 100`, 'hPa')]);
  return { inc: ['Wire.h', 'Adafruit_BME280.h'], decl: [title(x, 'température, pression, humidité'), ...wires(x), `Adafruit_BME280 ${o};`, ...e.decl], setup: [...i2c(x), `if (!${o}.begin(0x76)) Serial.println("BME280 introuvable : essayez l’adresse 0x77");`], loop: e.loop };
}, ['sn-bme'], 'météo baromètre altitude');
add('Capteurs', 'lux', 'Lumière en lux (BH1750)', 'Bibliothèque BH1750', (x) => {
  const o = x.name('luxmetre'), e = every(x, 'lux', 500, [say('Lumière', `${o}.readLightLevel()`, 'lx')]);
  return { inc: ['Wire.h', 'BH1750.h'], decl: [title(x, 'luxmètre'), ...wires(x), `BH1750 ${o};`, ...e.decl], setup: [...i2c(x, true), `${o}.begin();`], loop: e.loop };
}, ['sn-lux'], 'luminosité éclairage');
add('Capteurs', 'ina', 'Courant et tension (INA219)', 'Bibliothèque Adafruit INA219', (x) => {
  const o = x.name('ina219'), e = every(x, 'courant', 500, [say('Tension', `${o}.getBusVoltage_V()`, 'V'), say('Courant', `${o}.getCurrent_mA()`, 'mA')]);
  return { inc: ['Wire.h', 'Adafruit_INA219.h'], decl: [title(x, 'mesure de courant et de tension'), ...wires(x), `Adafruit_INA219 ${o};`, ...e.decl], setup: [...i2c(x), `if (!${o}.begin()) Serial.println("INA219 introuvable");`], loop: e.loop };
}, ['sn-ina'], 'ampère volt puissance');
add('Capteurs', 'pesage', 'Pesage (HX711)', 'Bibliothèque HX711', (x) => {
  const o = x.name('balance'), e = every(x, 'pesage', 500, [`if (${o}.is_ready()) { ${say('Masse', `${o}.get_units(), 1`, 'g')} }`]);
  return { inc: ['HX711.h'], decl: [title(x, 'balance'), `HX711 ${o};`, ...e.decl], setup: [`${o}.begin(${x.pin('DT')}, ${x.pin('SCK')});`, `${o}.set_scale(420);   // à régler avec une masse connue`, `${o}.tare();            // rien sur la balance au démarrage`], loop: e.loop };
}, ['sn-hx'], 'poids balance masse');
add('Capteurs', 'mpu', 'Accéléromètre et gyroscope (MPU6050)', 'Bibliothèque Adafruit MPU6050', (x) => {
  const o = x.name('mpu'), a = x.name('acceleration', true), g = x.name('rotation', true), t = x.name('chaleur', true);
  const e = every(x, 'mpu', 200, [`sensors_event_t ${a}, ${g}, ${t};`, `${o}.getEvent(&${a}, &${g}, &${t});`, `Serial.print("X "); Serial.print(${a}.acceleration.x);`, `Serial.print("   Y "); Serial.print(${a}.acceleration.y);`, `Serial.print("   Z "); Serial.print(${a}.acceleration.z);`, 'Serial.println(" m/s²");']);
  return { inc: ['Wire.h', 'Adafruit_MPU6050.h', 'Adafruit_Sensor.h'], decl: [title(x, 'accéléromètre et gyroscope'), ...wires(x), `Adafruit_MPU6050 ${o};`, ...e.decl], setup: [...i2c(x), `if (!${o}.begin()) Serial.println("MPU6050 introuvable");`], loop: e.loop };
}, ['sn-mpu'], 'inclinaison accélération angle');
add('Capteurs', 'thermocouple', 'Thermocouple (MAX6675)', 'Bibliothèque MAX6675', (x) => {
  const o = x.name('thermocouple'), e = every(x, 'four', 500, [say('Température', `${o}.readCelsius()`, '°C')]);
  return { inc: ['max6675.h'], decl: [title(x, 'thermocouple K'), `MAX6675 ${o}(${x.pin('SCK')}, ${x.pin('CS')}, ${x.pin('SO')});   // SCK, CS, SO`, ...e.decl], loop: e.loop };
}, ['sn-tc'], 'four haute température');
add('Capteurs', 'couleur', 'Couleur (TCS34725)', 'Bibliothèque Adafruit TCS34725', (x) => {
  const o = x.name('tcs'), [r, g, b, c] = ['rouge', 'vert', 'bleu', 'clair'].map((s) => x.name(s, true));
  const e = every(x, 'couleur', 500, [`uint16_t ${r}, ${g}, ${b}, ${c};`, `${o}.getRawData(&${r}, &${g}, &${b}, &${c});`, `Serial.print("R "); Serial.print(${r});`, `Serial.print("   V "); Serial.print(${g});`, `Serial.print("   B "); Serial.println(${b});`]);
  return { inc: ['Wire.h', 'Adafruit_TCS34725.h'], decl: [title(x, 'capteur de couleur'), ...wires(x), `Adafruit_TCS34725 ${o}(TCS34725_INTEGRATIONTIME_50MS, TCS34725_GAIN_4X);`, ...e.decl], setup: [...i2c(x), `if (!${o}.begin()) Serial.println("TCS34725 introuvable");`], loop: e.loop };
}, ['sn-color'], 'rgb rvb');
add('Capteurs', 'horloge', 'Horloge (DS3231)', 'Bibliothèque RTClib', (x) => {
  const o = x.name('rtc'), t = x.name('date', true), s = x.name('texte', true), e = every(x, 'horloge', 1000, [`DateTime ${t} = ${o}.now();`, `char ${s}[] = "DD/MM/YYYY hh:mm:ss";`, `Serial.println(${t}.toString(${s}));`]);
  return { inc: ['Wire.h', 'RTClib.h'], decl: [title(x, 'horloge ; écrivez RTC_DS1307 pour ce modèle'), ...wires(x), `RTC_DS3231 ${o};`, ...e.decl], setup: [...i2c(x), `if (!${o}.begin()) Serial.println("Horloge introuvable");`, `if (${o}.lostPower()) ${o}.adjust(DateTime(F(__DATE__), F(__TIME__)));   // mise à l’heure après un changement de pile`], loop: e.loop };
}, ['sn-rtc'], 'heure date rtc ds1307');
add('Capteurs', 'ads', 'Convertisseur analogique (ADS1115)', 'Bibliothèque Adafruit ADS1X15', (x) => {
  const o = x.name('ads'), l = [0, 1, 2, 3].filter((i) => x.has(`A${i}`)), e = every(x, 'ads', 500, (l.length ? l : [0]).map((i) => say(`Voie A${i}`, `${o}.computeVolts(${o}.readADC_SingleEnded(${i})), 3`, 'V')));
  return { inc: ['Wire.h', 'Adafruit_ADS1X15.h'], decl: [title(x, 'convertisseur analogique 16 bits'), ...wires(x), `Adafruit_ADS1115 ${o};`, ...e.decl], setup: [...i2c(x), `if (!${o}.begin()) Serial.println("ADS1115 introuvable");`], loop: e.loop };
}, ['sn-ads'], 'mesure tension 4-20 ma');
add('Capteurs', 'gps', 'GPS (NEO-6M)', 'Bibliothèque TinyGPSPlus', (x) => {
  const o = x.name('gps'), s = x.name('serie_gps'), rx = x.pin('TX'), tx = x.pin('RX'), e = every(x, 'gps', 1000, [`if (${o}.location.isValid()) {`, `  Serial.print("Latitude : "); Serial.print(${o}.location.lat(), 6);`, `  Serial.print("   Longitude : "); Serial.println(${o}.location.lng(), 6);`, '}', 'else Serial.println("Recherche des satellites");']);
  return {
    inc: [...(x.esp ? [] : ['SoftwareSerial.h']), 'TinyGPSPlus.h'], decl: [title(x, 'récepteur GPS'), `TinyGPSPlus ${o};`, x.esp ? `HardwareSerial ${s}(1);` : `SoftwareSerial ${s}(${rx}, ${tx});   // fils TX et RX du GPS`, ...e.decl],
    setup: [x.esp ? `${s}.begin(9600, SERIAL_8N1, ${rx}, ${tx});   // fils TX et RX du GPS` : `${s}.begin(9600);`], loop: [`while (${s}.available()) ${o}.encode(${s}.read());`, ...e.loop],
  };
}, ['sn-gps'], 'position satellite');
add('Capteurs', 'debit', 'Débitmètre à impulsions', 'Impulsions comptées par interruption', (x) => {
  const p = x.name('debitmetre', true), n = x.name('impulsions', true), f = x.name('compter', true), c = x.name('comptees', true);
  const e = every(x, 'debit', 1000, ['noInterrupts();', `unsigned int ${c} = ${n};`, `${n} = 0;`, 'interrupts();', say('Débit', `${c} / 7.5`, 'L/min')]);
  return { decl: [title(x, 'débitmètre YF-S201, 7,5 impulsions par seconde pour 1 L/min'), `const int ${p} = ${x.pin('OUT', 'int')};`, `volatile unsigned int ${n} = 0;`, ...e.decl], fns: [`void ${x.esp ? 'IRAM_ATTR ' : ''}${f}() { ${n}++; }`], setup: [`pinMode(${p}, INPUT_PULLUP);`, `attachInterrupt(digitalPinToInterrupt(${p}), ${f}, RISING);`], loop: e.loop };
}, ['sn-flow'], 'eau débit litre compteur');

/* ── Affichage ── */
add('Affichage', 'lcd', 'Écran LCD 16 × 2 (I2C)', 'Bibliothèque LiquidCrystal I2C', (x) => {
  const o = x.name('lcd'), e = every(x, 'lcd', 500, [`${o}.setCursor(0, 1);   // colonne, ligne`, `${o}.print("Temps : ");`, `${o}.print(millis() / 1000);`, `${o}.print(" s ");`]);
  return { inc: ['Wire.h', 'LiquidCrystal_I2C.h'], decl: [title(x, 'écran LCD ; adresse 0x27 ou 0x3F'), ...wires(x), `LiquidCrystal_I2C ${o}(0x27, 16, 2);`, ...e.decl], setup: [...i2c(x), `${o}.init();`, `${o}.backlight();`, `${o}.print("Bonjour");`], loop: e.loop };
}, ['ds-lcd'], 'écran texte 1602 2004');
add('Affichage', 'oled', 'Écran OLED 128 × 64 (SSD1306)', 'Bibliothèque Adafruit SSD1306', (x) => {
  const o = x.name('oled'), e = every(x, 'oled', 500, [`${o}.clearDisplay();`, `${o}.setTextColor(SSD1306_WHITE);`, `${o}.setTextSize(2);`, `${o}.setCursor(0, 0);`, `${o}.print("Bonjour");`, `${o}.setTextSize(1);`, `${o}.setCursor(0, 30);`, `${o}.print("Temps : "); ${o}.print(millis() / 1000); ${o}.print(" s");`, `${o}.display();   // rien ne s’affiche avant cette ligne`]);
  return { inc: ['Wire.h', 'Adafruit_GFX.h', 'Adafruit_SSD1306.h'], decl: [title(x, 'écran OLED'), ...wires(x), `Adafruit_SSD1306 ${o}(128, 64, &Wire, -1);`, ...e.decl], setup: [...i2c(x), `if (!${o}.begin(SSD1306_SWITCHCAPVCC, 0x3C)) Serial.println("Écran OLED introuvable");`], loop: e.loop };
}, ['ds-oled'], 'écran graphique');
add('Affichage', 'tft', 'Écran TFT couleur (ILI9341)', 'Bibliothèque Adafruit ILI9341', (x) => {
  const o = x.name('tft'), cs = x.name('tft_cs'), dc = x.name('tft_dc'), rst = x.name('tft_rst'), e = every(x, 'tft', 1000, [`${o}.setCursor(20, 70);`, `${o}.print(millis() / 1000); ${o}.print(" s  ");`]);
  return { inc: ['SPI.h', 'Adafruit_GFX.h', 'Adafruit_ILI9341.h'], decl: [title(x, 'écran TFT couleur'), `const int ${cs} = ${x.pin('CS')}, ${dc} = ${x.pin('DC')}, ${rst} = ${x.has('RST') || !x.real ? x.pin('RST') : -1};`, `Adafruit_ILI9341 ${o}(${cs}, ${dc}, ${rst});`, ...e.decl], setup: [...spi(x, 'MISO', 'MOSI', 'SCK', cs), `${o}.begin();`, `${o}.setRotation(1);`, `${o}.fillScreen(ILI9341_BLACK);`, `${o}.setTextColor(ILI9341_YELLOW, ILI9341_BLACK);`, `${o}.setTextSize(3);`, `${o}.setCursor(20, 20);`, `${o}.print("Bonjour");`], loop: e.loop };
}, ['ds-tft'], 'écran couleur graphique');
add('Affichage', 'chiffres', 'Afficheur 4 chiffres (TM1637)', 'Bibliothèque TM1637Display', (x) => {
  const o = x.name('afficheur'), e = every(x, 'afficheur', 200, [`${o}.showNumberDec(millis() / 1000);`]);
  return { inc: ['TM1637Display.h'], decl: [title(x, 'afficheur 4 chiffres'), `TM1637Display ${o}(${x.pin('CLK')}, ${x.pin('DIO')});   // CLK, DIO`, ...e.decl], setup: [`${o}.setBrightness(5);   // de 0 à 7`], loop: e.loop };
}, ['ds-tm'], '7 segments horloge compteur');
add('Affichage', 'neopixel', 'Ruban de LED (WS2812B)', 'Bibliothèque Adafruit NeoPixel', (x) => {
  const o = x.name('ruban'), i = 'i', e = every(x, 'ruban', 40, [`for (int ${i} = 0; ${i} < ${o}.numPixels(); ${i}++) ${o}.setPixelColor(${i}, ${o}.ColorHSV(millis() * 20 + ${i} * 8000L));`, `${o}.show();`]);
  return { inc: ['Adafruit_NeoPixel.h'], decl: [title(x, 'ruban de 8 LED'), `Adafruit_NeoPixel ${o}(8, ${x.pin('DIN')}, NEO_GRB + NEO_KHZ800);`, ...e.decl], setup: [`${o}.begin();`, `${o}.setBrightness(80);   // de 0 à 255`], loop: ['// Arc-en-ciel ; une seule couleur : ruban.setPixelColor(numéro, rouge, vert, bleu)', ...e.loop] };
}, ['el-neo'], 'neopixel led adressable couleur');
add('Affichage', 'rvb', 'LED RVB', 'Trois sorties réglables', (x) => {
  const l = (['R', 'G', 'B'] as const).map((t, i) => [t, x.name(['led_rouge', 'led_verte', 'led_bleue'][i], true)] as const), f = x.name('couleur', true);
  return { decl: [title(x, 'LED RVB'), ...l.map(([t, n]) => `const int ${n} = ${x.pin(t, 'pwm')};`)], fns: ['// Chaque valeur va de 0 à 255', `void ${f}(int r, int v, int b) {`, ...l.map(([, n], i) => `  analogWrite(${n}, ${'rvb'[i]});`), '}'], setup: l.map(([, n]) => `pinMode(${n}, OUTPUT);`), loop: [`${f}(255, 80, 0);   // orange`] };
}, ['el-rgb'], 'led couleur pwm');
add('Affichage', 'feux', 'Feu tricolore', 'Vert, orange, rouge, sans bloquer', (x) => {
  const [r, y, g] = ['feu_rouge', 'feu_orange', 'feu_vert'].map((s) => x.name(s, true)), t = x.name('temps_feu', true);
  return {
    decl: [title(x, 'feu tricolore'), `const int ${r} = ${x.pin('R')};`, `const int ${y} = ${x.pin('Y')};`, `const int ${g} = ${x.pin('G')};`], setup: [r, y, g].map((n) => `pinMode(${n}, OUTPUT);`),
    loop: ['// Cycle de 12 s : 5 s de vert, 2 s d’orange, 5 s de rouge', `unsigned long ${t} = millis() % 12000;`, `digitalWrite(${g}, ${t} < 5000);`, `digitalWrite(${y}, ${t} >= 5000 && ${t} < 7000);`, `digitalWrite(${r}, ${t} >= 7000);`],
  };
}, ['el-feu'], 'carrefour circulation');
add('Affichage', 'segments', 'Afficheur 7 segments', 'Un chiffre, sur sept sorties', (x) => {
  const s = x.name('segments', true), c = x.name('chiffres', true), f = x.name('afficher', true);
  return {
    decl: [title(x, 'afficheur 7 segments, segments A à G'), `const int ${s}[7] = {${[...'ABCDEFG'].map((t) => x.pin(t)).join(', ')}};`, `const byte ${c}[10] = {0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F};`],
    fns: ['// Affiche un chiffre de 0 à 9', `void ${f}(int n) {`, `  for (int i = 0; i < 7; i++) digitalWrite(${s}[i], bitRead(${c}[n], i));`, '}'], setup: [`for (int i = 0; i < 7; i++) pinMode(${s}[i], OUTPUT);`], loop: [`${f}(millis() / 1000 % 10);`],
  };
}, ['el-7seg'], 'chiffre compteur');

/* ── Moteurs et sorties ── */
add('Moteurs et sorties', 'sortie', 'LED, relais ou voyant', 'Une sortie qui clignote', (x) => {
  const p = x.name('sortie', true);
  return { decl: [`const int ${p} = ${x.pin('1')};`], setup: [`pinMode(${p}, OUTPUT);`], loop: [`digitalWrite(${p}, millis() / 500 % 2);   // clignote : 0,5 s allumé, 0,5 s éteint`] };
}, undefined, 'led lampe voyant relais clignoter blink');
add('Moteurs et sorties', 'gradation', 'Sortie progressive (PWM)', 'De 0 à 100 % : LED, moteur, MOSFET', (x) => {
  const p = x.name('puissance', true);
  return { decl: [`const int ${p} = ${x.pin('1', 'pwm')};`], setup: [`pinMode(${p}, OUTPUT);`], loop: [`analogWrite(${p}, 128);   // de 0 (arrêt) à 255 (maximum)`] };
}, undefined, 'variation gradateur intensité vitesse analogwrite');
add('Moteurs et sorties', 'relais', 'Module relais', 'Enclenché par un niveau bas ou haut', (x) => {
  const pins = ['IN', 'IN1', 'IN2', 'IN3', 'IN4', 'IN5', 'IN6', 'IN7', 'IN8', 'CH1'].filter((t) => x.has(t)), l = (pins.length ? pins : ['IN']).map((t) => ({ t, n: x.name(pins.length > 1 ? `relais_${t.replace(/\D/g, '')}` : 'relais', true) })), f = x.name('relais_marche', true), low = x.param('trig') !== 'H';
  return {
    decl: [title(x, `module relais, enclenché par un niveau ${low ? 'bas' : 'haut'}`), ...l.map((q) => `const int ${q.n} = ${x.pin(q.t)};`)],
    fns: ['// Enclenche ou relâche un relais', `void ${f}(int broche, bool marche) { digitalWrite(broche, marche ? ${low ? 'LOW : HIGH' : 'HIGH : LOW'}); }`],
    setup: l.flatMap((q) => resting(x, q.n, low)),
    loop: [`// ${f}(${l[0].n}, true);    // enclenche`, `// ${f}(${l[0].n}, false);   // relâche`],
  };
}, ['el-rel1', 'el-rel2', 'el-rel4', 'el-rel8', 'el-ssr'], 'relais contacteur puissance');
add('Moteurs et sorties', 'servo', 'Servomoteur', 'Bibliothèque Servo', (x) => {
  const o = x.name('servo');
  return { inc: [x.esp ? 'ESP32Servo.h' : 'Servo.h'], decl: [title(x, 'servomoteur'), `Servo ${o};`], setup: [`${o}.attach(${x.pin('SIG', 'pwm')});`, `${o}.write(90);   // au milieu`], loop: [`// ${o}.write(45);   // angle de 0 à 180°`] };
}, ['ac-servo'], 'angle sg90 mg996r');
add('Moteurs et sorties', 'pas', 'Moteur pas à pas (A4988, DRV8825, TB6600)', 'Bibliothèque AccelStepper', (x) => {
  const o = x.name('moteur'), en = x.has('EN') ? 'EN' : x.has('ENA+') ? 'ENA+' : x.has('ENA−') ? 'ENA−' : '', step = x.has('PUL+') ? 'PUL+' : x.has('PUL−') ? 'PUL−' : 'STEP', dir = x.has('DIR+') ? 'DIR+' : x.has('DIR−') ? 'DIR−' : 'DIR', e = en ? x.name('validation', true) : '';
  return {
    inc: ['AccelStepper.h'], decl: [title(x, 'moteur pas à pas'), `AccelStepper ${o}(AccelStepper::DRIVER, ${x.pin(step)}, ${x.pin(dir)});   // impulsion, sens`, ...(e ? [`const int ${e} = ${x.pin(en)};`] : [])],
    setup: [...(e ? [`pinMode(${e}, OUTPUT);`, `digitalWrite(${e}, ${en === 'ENA−' ? 'HIGH' : 'LOW'});   // driver en service`] : []), `${o}.setMaxSpeed(800);        // pas par seconde`, `${o}.setAcceleration(400);`],
    loop: [`// ${o}.moveTo(200);   // va au pas 200, un tour pour un moteur de 1,8°`, `${o}.run();   // à appeler aussi souvent que possible : pas de delay()`],
  };
}, ['el-a4988', 'el-drv88', 'el-tb6600'], 'stepper nema17 driver');
add('Moteurs et sorties', 'uln', 'Moteur 28BYJ-48 (ULN2003)', 'Bibliothèque AccelStepper', (x) => {
  const o = x.name('moteur');
  return { inc: ['AccelStepper.h'], decl: [title(x, 'moteur 28BYJ-48, 4096 demi-pas par tour'), `AccelStepper ${o}(AccelStepper::HALF4WIRE, ${['IN1', 'IN3', 'IN2', 'IN4'].map((t) => x.pin(t)).join(', ')});   // IN1, IN3, IN2, IN4 : cet ordre est normal`], setup: [`${o}.setMaxSpeed(1000);`, `${o}.setAcceleration(500);`], loop: [`// ${o}.moveTo(1024);   // un quart de tour`, `${o}.run();   // à appeler aussi souvent que possible : pas de delay()`] };
}, ['el-uln'], 'pas à pas stepper');
/** Moteur à courant continu derrière un pont : une fonction qui prend la vitesse de -255 à 255. */
const bridge = (x: Use, what: string, l: { t: string; en: string; a: string; b: string }[], more: Piece = {}): Piece => {
  const used = l.filter((m) => x.has(m.a) || x.has(m.b)), all = used.length ? used : l.slice(0, 1), out: Required<Piece> = { inc: [], decl: [title(x, what), ...(more.decl ?? [])], fns: [], setup: [...(more.setup ?? [])], loop: [] };
  for (const m of all) {
    const f = x.name(all.length > 1 ? `moteur_${m.t}` : 'moteur', true), a = x.name(`${f}_avant`), b = x.name(`${f}_arriere`), e = x.has(m.en) || !x.real ? x.name(`${f}_vitesse`) : '';
    out.decl.push(`const int ${a} = ${x.pin(m.a, e ? 'd' : 'pwm')};`, `const int ${b} = ${x.pin(m.b, e ? 'd' : 'pwm')};`, ...(e ? [`const int ${e} = ${x.pin(m.en, 'pwm')};`] : []));
    out.setup.push(`pinMode(${a}, OUTPUT);`, `pinMode(${b}, OUTPUT);`, ...(e ? [`pinMode(${e}, OUTPUT);`] : []));
    out.fns.push(...(out.fns.length ? [''] : []), '// Vitesse de -255 (marche arrière) à 255 (marche avant) ; 0 : arrêt', `void ${f}(int vitesse) {`, ...(e ? [`  digitalWrite(${a}, vitesse > 0);`, `  digitalWrite(${b}, vitesse < 0);`, `  analogWrite(${e}, abs(vitesse));`] : [`  analogWrite(${a}, vitesse > 0 ? vitesse : 0);`, `  analogWrite(${b}, vitesse < 0 ? -vitesse : 0);`]), '}');
    out.loop.push(`// ${f}(200);   // marche avant ; -200 : marche arrière ; 0 : arrêt`);
  }
  return out;
};
add('Moteurs et sorties', 'l298', 'Moteur DC à deux sens (L298N)', 'Vitesse et sens, sans bibliothèque', (x) => bridge(x, 'pont en H L298N', [{ t: 'A', en: 'ENA', a: 'IN1', b: 'IN2' }, { t: 'B', en: 'ENB', a: 'IN3', b: 'IN4' }]), ['el-l298'], 'pont en h hacheur');
add('Moteurs et sorties', 'tb6612', 'Moteur DC à deux sens (TB6612FNG)', 'Vitesse et sens, sans bibliothèque', (x) => { const s = x.has('STBY') ? x.name('veille', true) : ''; return bridge(x, 'double pont TB6612FNG', [{ t: 'A', en: 'PWMA', a: 'AIN1', b: 'AIN2' }, { t: 'B', en: 'PWMB', a: 'BIN1', b: 'BIN2' }], s ? { decl: [`const int ${s} = ${x.pin('STBY')};`], setup: [`pinMode(${s}, OUTPUT);`, `digitalWrite(${s}, HIGH);   // sort de la veille`] } : {}); }, ['el-tb66'], 'pont en h');
add('Moteurs et sorties', 'bts7960', 'Moteur DC de puissance (BTS7960)', 'Vitesse et sens, sans bibliothèque', (x) => { const en = ['R_EN', 'L_EN'].filter((t) => x.has(t)).map((t) => [t, x.name(t === 'R_EN' ? 'validation_droite' : 'validation_gauche', true)]); return bridge(x, 'pont de puissance BTS7960', [{ t: '', en: '-', a: 'RPWM', b: 'LPWM' }], { decl: en.map(([t, n]) => `const int ${n} = ${x.pin(t)};`), setup: en.flatMap(([, n]) => [`pinMode(${n}, OUTPUT);`, `digitalWrite(${n}, HIGH);`]) }); }, ['el-bts'], 'pont en h ibt-2 43 a');
add('Moteurs et sorties', 'pca', 'Seize servomoteurs (PCA9685)', 'Bibliothèque Adafruit PWM Servo Driver', (x) => {
  const o = x.name('servos');
  return { inc: ['Wire.h', 'Adafruit_PWMServoDriver.h'], decl: [title(x, 'driver de 16 servomoteurs'), ...wires(x), `Adafruit_PWMServoDriver ${o};`], setup: [...i2c(x), `${o}.begin();`, `${o}.setPWMFreq(50);`], loop: [`// ${o}.writeMicroseconds(0, 1500);   // voie de 0 à 15 ; 1000 µs à gauche, 2000 µs à droite`] };
}, ['el-pca'], 'servo bras robot');
add('Moteurs et sorties', 'esc', 'Moteur brushless (ESC)', 'Commandé comme un servomoteur', (x) => {
  const o = x.name('esc');
  return { inc: [x.esp ? 'ESP32Servo.h' : 'Servo.h'], decl: [title(x, 'contrôleur de moteur brushless'), `Servo ${o};`], setup: [`${o}.attach(${x.pin('SIG', 'pwm')}, 1000, 2000);`, `${o}.writeMicroseconds(1000);   // gaz à zéro : l’ESC s’arme`, 'delay(3000);'], loop: [`// ${o}.writeMicroseconds(1200);   // 1000 : arrêt, 2000 : pleine puissance ; hélice démontée pour les essais`] };
}, ['el-esc'], 'drone hélice bldc');
add('Moteurs et sorties', 'son', 'Buzzer passif', 'Une note avec tone()', (x) => {
  const p = x.name('buzzer', true), e = every(x, 'bip', 1000, [`tone(${p}, 880, 200);   // fréquence en Hz, durée en ms`]);
  return { decl: [`const int ${p} = ${x.pin('+')};`, ...e.decl], loop: e.loop };
}, ['ac-spk'], 'bip alarme mélodie haut-parleur tone');

/* ── Communication ── */
add('Communication', 'bluetooth', 'Bluetooth (HC-05)', 'Relie le module au moniteur série', (x) => {
  const s = x.name('bluetooth'), rx = x.pin('TXD'), tx = x.pin('RXD');
  return { inc: x.esp ? [] : ['SoftwareSerial.h'], decl: [title(x, 'module Bluetooth'), x.esp ? `HardwareSerial ${s}(1);` : `SoftwareSerial ${s}(${rx}, ${tx});   // fils TXD et RXD du module`], setup: [x.esp ? `${s}.begin(9600, SERIAL_8N1, ${rx}, ${tx});   // fils TXD et RXD du module` : `${s}.begin(9600);`, `${s}.println("Connecté");`], loop: ['// Ce qui arrive d’un côté repart de l’autre', `if (${s}.available()) Serial.write(${s}.read());`, `if (Serial.available()) ${s}.write(Serial.read());`] };
}, ['co-bt'], 'hc-05 hc-06 téléphone');
add('Communication', 'rfid', 'Lecteur de badges (RC522)', 'Bibliothèque MFRC522', (x) => {
  const o = x.name('lecteur'), ss = x.name('rfid_sda'), rst = x.name('rfid_rst');
  return { inc: ['SPI.h', 'MFRC522.h'], decl: [title(x, 'lecteur RFID'), `const int ${ss} = ${x.pin('SDA')}, ${rst} = ${x.pin('RST')};`, `MFRC522 ${o}(${ss}, ${rst});`], setup: [spi(x, 'MISO', 'MOSI', 'SCK', ss)[0] ?? 'SPI.begin();', `${o}.PCD_Init();`], loop: [`if (${o}.PICC_IsNewCardPresent() && ${o}.PICC_ReadCardSerial()) {`, '  Serial.print("Badge :");', `  for (byte i = 0; i < ${o}.uid.size; i++) {`, `    Serial.print(${o}.uid.uidByte[i] < 16 ? " 0" : " ");`, `    Serial.print(${o}.uid.uidByte[i], HEX);`, '  }', '  Serial.println();', `  ${o}.PICC_HaltA();`, '}'] };
}, ['co-rfid'], 'badge carte accès');
add('Communication', 'rs485', 'Liaison RS-485 (MAX485)', 'Envoi et réception sur deux fils', (x) => {
  const s = x.name('rs485'), de = x.has('DE') || x.has('RE') || !x.real ? x.name('rs485_envoi') : '', rx = x.pin('RO'), tx = x.pin('DI'), f = x.name('envoyer_rs485');
  return {
    inc: x.esp ? [] : ['SoftwareSerial.h'], decl: [title(x, 'interface RS-485'), x.esp ? `HardwareSerial ${s}(1);` : `SoftwareSerial ${s}(${rx}, ${tx});   // RO, DI`, ...(de ? [`const int ${de} = ${x.pin(x.has('DE') || !x.real ? 'DE' : 'RE')};   // DE et RE reliés : HIGH pour envoyer`] : [])],
    fns: [`void ${f}(const char *message) {`, ...(de ? [`  digitalWrite(${de}, HIGH);`] : []), `  ${s}.println(message);`, ...(de ? [`  ${s}.flush();`, `  digitalWrite(${de}, LOW);`] : []), '}'],
    setup: [...(de ? [`pinMode(${de}, OUTPUT);`] : []), x.esp ? `${s}.begin(9600, SERIAL_8N1, ${rx}, ${tx});` : `${s}.begin(9600);`, `${f}("Bonjour");`], loop: [`while (${s}.available()) Serial.write(${s}.read());`],
  };
}, ['co-485'], 'modbus bus industriel');
add('Communication', 'ordres', 'Commandes tapées au moniteur série', 'Écrivez « marche » ou « arret »', (x) => {
  const v = x.name('ordre', true);
  return { loop: ['if (Serial.available()) {', `  String ${v} = Serial.readStringUntil('\\n');`, `  ${v}.trim();`, `  if (${v} == "marche") Serial.println("Mise en marche");`, `  else if (${v} == "arret") Serial.println("Arrêt");`, '  else Serial.println("Commandes : marche, arret");', '}'] };
}, undefined, 'serial lire texte message');

/* ── Programme ── */
add('Programme', 'chrono', 'Répéter sans bloquer', 'Toutes les secondes, avec millis()', (x) => every(x, 'action', 1000, ['// à compléter : cette partie s’exécute une fois par seconde']), undefined, 'minuterie temps delay millis intervalle');
add('Programme', 'retard', 'Temporisation', 'Vrai après 3 s de maintien', (x) => {
  const c = x.name('contact', true), h = x.name('debut', true), f = x.name('fini', true);
  return { decl: [`const int ${c} = ${x.pin('1')};   // entre la broche et GND`, `unsigned long ${h} = 0;`], setup: [`pinMode(${c}, INPUT_PULLUP);`], loop: [`if (digitalRead(${c}) == HIGH) ${h} = millis();   // contact ouvert : le décompte repart`, `bool ${f} = millis() - ${h} >= 3000;`, `if (${f}) {`, '  // à compléter : contact fermé depuis 3 s', '}'] };
}, undefined, 'tempo relais temporisé ton');
add('Programme', 'etapes', 'Étapes', 'Un cycle étape par étape', (x) => {
  const e = x.name('etape', true), h = x.name('debut_etape', true), f = x.name('aller', true);
  return { decl: [`int ${e} = 0;   // étape en cours`, `unsigned long ${h} = 0;`], fns: [`void ${f}(int suivante) {`, `  ${e} = suivante;`, `  ${h} = millis();`, '}'], loop: [`switch (${e}) {`, '  case 0:   // attente', `    if (millis() - ${h} >= 1000) ${f}(1);`, '    break;', '  case 1:   // travail', `    if (millis() - ${h} >= 2000) ${f}(0);`, '    break;', '}'] };
}, undefined, 'grafcet machine à états switch séquence cycle');
add('Programme', 'moyenne', 'Mesure lissée', 'Moyenne de 16 lectures', (x) => {
  const f = x.name('mesure_lissee', true), p = x.pin('1', 'an');
  return { fns: [`// Moyenne de 16 lectures : la valeur ne saute plus`, `int ${f}(int broche) {`, '  long somme = 0;', '  for (int i = 0; i < 16; i++) somme += analogRead(broche);', '  return somme / 16;', '}'], ...every(x, 'lissage', 500, [`Serial.println(${f}(${p}));`]) };
}, undefined, 'filtre moyenne analogique');
add('Programme', 'seuils', 'Régulation à deux seuils', 'Marche sous 20 °C, arrêt au-dessus de 22 °C', (x) => {
  const on = x.name('chauffe', true), k = x.name('chauffage', true), t = x.name('mesure', true), s = x.name('capteur', true);
  return { decl: [`const int ${s} = ${x.pin('1', 'an')};   // LM35 : 10 mV par degré`, `const int ${k} = ${x.pin('2')};`, `bool ${on} = false;`], setup: [`pinMode(${k}, OUTPUT);`], loop: [`float ${t} = analogRead(${s}) * ${x.esp ? '3.3 / 4095' : '5.0 / 1023'} * 100;`, `if (${t} < 20) ${on} = true;`, `if (${t} > 22) ${on} = false;`, `digitalWrite(${k}, ${on} ? HIGH : LOW);`] };
}, undefined, 'thermostat hystérésis chauffage niveau');
add('Programme', 'memoire', 'Garder une valeur sans courant', 'Mémoire EEPROM, ou Preferences sur ESP32', (x) => {
  const n = x.name('demarrages', true), m = x.name('memoire');
  return x.esp
    ? { inc: ['Preferences.h'], decl: [`Preferences ${m};`, `int ${n} = 0;`], setup: [`${m}.begin("reglages", false);`, `${n} = ${m}.getInt("demarrages", 0) + 1;`, `${m}.putInt("demarrages", ${n});`, `Serial.print("Démarrage n° "); Serial.println(${n});`] }
    : { inc: ['EEPROM.h'], decl: [`int ${n} = 0;`], setup: [`EEPROM.get(0, ${n});   // adresse 0`, `if (${n} < 0) ${n} = 0;   // mémoire encore vierge`, `${n}++;`, `EEPROM.put(0, ${n});   // 100 000 écritures au plus : jamais à chaque tour de loop()`, `Serial.print("Démarrage n° "); Serial.println(${n});`] };
}, undefined, 'eeprom preferences sauvegarder réglage');
add('Programme', 'interruption', 'Interruption', 'Compte des impulsions rapides', (x) => {
  const p = x.name('impulsion', true), n = x.name('nombre', true), f = x.name('sur_impulsion', true), e = every(x, 'compte', 1000, [`Serial.println(${n});`]);
  return { decl: [`const int ${p} = ${x.pin('1', 'int')};`, `volatile unsigned long ${n} = 0;   // « volatile » : modifiée par une interruption`, ...e.decl], fns: [`void ${x.esp ? 'IRAM_ATTR ' : ''}${f}() { ${n}++; }`], setup: [`pinMode(${p}, INPUT_PULLUP);`, `attachInterrupt(digitalPinToInterrupt(${p}), ${f}, FALLING);`], loop: e.loop };
}, undefined, 'compteur attachinterrupt vitesse');

/* ── Langage ── */
const raw = (id: string, t: string, d: string, loop: string[], keys = '') => add('Langage', id, t, d, () => ({ loop }), undefined, keys);
raw('si', 'Si… sinon', 'if / else', ['if (digitalRead(2) == LOW) {', '  // à compléter', '} else {', '  // à compléter', '}'], 'condition test');
raw('pour', 'Répéter 10 fois', 'for', ['for (int i = 0; i < 10; i++) {', '  // à compléter', '}'], 'boucle');
raw('tantque', 'Tant que', 'while', ['while (digitalRead(2) == LOW) {', '  // à compléter', '}'], 'boucle attendre');
raw('selon', 'Selon la valeur', 'switch', ['switch (digitalRead(2)) {', '  case LOW:', '    // à compléter', '    break;', '  default:', '    // à compléter', '    break;', '}'], 'cas choix');
add('Langage', 'fonction', 'Une fonction', 'Un calcul qui sert plusieurs fois', (x) => ({ fns: ['// Remarque : une fonction se place après loop()', `int ${x.name('au_carre')}(int valeur) {`, '  return valeur * valeur;', '}'] }), undefined, 'void return');

export const RECIPES: readonly Recipe[] = list;
/** Morceau de code d'un module du schéma. */
export const recipeOf = (def: string) => RECIPES.find((r) => r.of?.includes(def));
