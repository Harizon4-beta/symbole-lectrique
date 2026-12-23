import { describe, expect, it } from 'vitest';
import { bench } from './bench';

/** Croquis réduit à l'essentiel : `setup` et `loop`, avec ce qui les précède. */
const ino = (setup: string, loop = '', top = '') => `${top}\nvoid setup() {\n${setup}\n}\nvoid loop() {\n${loop}\n}\n`;

describe('croquis relié au schéma', () => {
  it('clignotement : la LED suit la broche, au bon rythme', () => {
    const b = bench({ A1: ['mcu-uno', { D13: 'a', GND: 'm' }], R1: ['r-1', { 1: 'a', 2: 'b' }, { value: '220 Ω' }], V1: ['el-led', { A: 'b', K: 'm' }] }, ino('pinMode(LED_BUILTIN, OUTPUT);', 'digitalWrite(LED_BUILTIN, HIGH);\n  delay(1000);\n  digitalWrite(LED_BUILTIN, LOW);\n  delay(500);'));
    const seen: boolean[] = [];
    for (let i = 0; i < 12; i++) { b.run(250); seen.push(b.lit('V1')); }
    expect(seen).toEqual([true, true, true, true, false, false, true, true, true, true, false, false].map((v, i) => (i % 6 === 3 ? v : v)));
    expect(b.f.warnings).toEqual([]);
  });
  it('bouton relié au GND avec INPUT_PULLUP', () => {
    const b = bench({ A1: ['mcu-uno', { D13: 'a', D2: 's', GND: 'm' }], S1: ['el-tact', { 1: 's', 3: 'm' }], R1: ['r-1', { 1: 'a', 2: 'b' }, { value: '220 Ω' }], V1: ['el-led', { A: 'b', K: 'm' }] },
      ino('pinMode(2, INPUT_PULLUP); pinMode(13, OUTPUT);', 'digitalWrite(13, digitalRead(2) == LOW);'));
    b.run(200);
    expect(b.lit('V1')).toBe(false);
    b.hold('S1'); b.run(100);
    expect(b.lit('V1')).toBe(true);
    b.free('S1'); b.run(100);
    expect(b.lit('V1')).toBe(false);
  });
  it('un appui très bref est vu par un croquis qui regarde son bouton de temps en temps', () => {
    const b = bench({ A1: ['mcu-uno', { D2: 's', GND: 'm' }], S1: ['el-tact', { 1: 's', 3: 'm' }] }, ino('pinMode(2, INPUT_PULLUP); Serial.begin(9600);', 'if (!digitalRead(2)) { n++; Serial.println(n); while (!digitalRead(2)); }\n  delay(20);', 'int n = 0;'));
    b.run(200);
    for (let i = 0; i < 3; i++) { b.tap('S1'); b.run(200); }
    expect(b.said).toBe('1\n2\n3\n');
  });
  it('potentiomètre et variation de lumière', () => {
    const b = bench({ A1: ['mcu-uno', { A0: 'c', D9: 'a', '5V': 'v', GND: 'm' }], RP1: ['r-pot3', { 1: 'v', 2: 'c', 3: 'm' }, { value: '10 kΩ' }], R1: ['r-1', { 1: 'a', 2: 'b' }, { value: '220 Ω' }], V1: ['el-led', { A: 'b', K: 'm' }] },
      ino('pinMode(9, OUTPUT); Serial.begin(9600);', 'int v = analogRead(A0);\n  analogWrite(9, v / 4);\n  Serial.println(v);\n  delay(100);'));
    b.run(300);
    const read = () => Number(b.said.trim().split('\n').pop());
    expect(read()).toBeGreaterThan(500); expect(read()).toBeLessThan(520);
    expect(b.pin('A1', 'D9')).toBe('50 %');
    expect(b.f.lit.get('V1')).toBeGreaterThan(0.3); expect(b.f.lit.get('V1')).toBeLessThan(0.8);
    b.tap('RP1'); b.tap('RP1'); b.run(300);
    expect(read()).toBe(1023);
    expect(b.pin('A1', 'D9')).toBe('1');
    b.tap('RP1'); b.run(300);
    expect(read()).toBe(0);
    expect(b.lit('V1')).toBe(false);
  });
  it('variation de lumière faite à la main', () => {
    const b = bench({ A1: ['mcu-uno', { D7: 'a', GND: 'm' }], R1: ['r-1', { 1: 'a', 2: 'b' }, { value: '220 Ω' }], V1: ['el-led', { A: 'b', K: 'm' }] }, ino('pinMode(7, OUTPUT);', 'digitalWrite(7, HIGH); delay(2); digitalWrite(7, LOW); delay(6);'));
    const lit: number[] = [];
    b.run(500);
    for (let i = 0; i < 10; i++) { b.run(50); lit.push(b.f.lit.get('V1') ?? 0); }
    expect(new Set(lit).size).toBe(1);
    expect(lit[0]).toBeGreaterThan(0); expect(lit[0]).toBeLessThan(0.6);
    expect(b.pin('A1', 'D7')).toBe('125 Hz');
  });
  it('ultrasons : distance mesurée, rien devant, TRIG oublié, ECHO en 5 V sur un ESP32', () => {
    const read = 'digitalWrite(9, LOW); delayMicroseconds(2); digitalWrite(9, HIGH); delayMicroseconds(10); digitalWrite(9, LOW);\n  long d = pulseIn(8, HIGH, 30000);\n  Serial.println(d == 0 ? -1 : d / 58);\n  delay(100);';
    const at = (loop: string, board = 'mcu-uno', p = 'D', v = '5V') => bench({ A1: [board, { [`${p}9`]: 't', [`${p}8`]: 'e', [v]: 'v', GND: 'm' }], B1: ['sn-sr04', { VCC: 'v', TRIG: 't', ECHO: 'e', GND: 'm' }] }, ino('pinMode(9, OUTPUT); pinMode(8, INPUT); Serial.begin(9600);', loop));
    const b = at(read);
    b.run(1000);
    const first = Number(b.said.trim().split('\n').pop());
    expect(first).toBeGreaterThan(0);
    const seen = new Set<number>([first]);
    for (let i = 0; i < 6; i++) { b.tap('B1'); b.run(400); seen.add(Number(b.said.trim().split('\n').pop())); }
    expect(seen.has(-1), [...seen].join()).toBe(true);
    expect(seen.size).toBeGreaterThan(3);
    expect(b.f.warnings).toEqual([]);
    const no = at('long d = pulseIn(8, HIGH, 30000); Serial.println(d); delay(100);');
    no.run(500);
    expect(no.f.warnings.join()).toMatch(/A1, ligne 6 : Le capteur B1 n’a pas reçu d’impulsion sur TRIG/);
    const esp = at(read, 'mcu-c3', 'GPIO');
    esp.run(500);
    expect(esp.f.warnings.join()).toMatch(/ECHO de B1 sort du 5 V, trop pour une broche d’ESP32/);
  });
  it('interruption : chaque appui est compté, même pendant une longue pause', () => {
    const b = bench({ A1: ['mcu-uno', { D2: 's', GND: 'm' }], S1: ['el-tact', { 1: 's', 3: 'm' }] },
      ino('pinMode(2, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(2), vu, FALLING); Serial.begin(9600);', 'delay(1000); Serial.println(n);', 'volatile int n = 0;\nvoid vu() { n++; }'));
    b.run(100);
    for (let i = 0; i < 4; i++) { b.tap('S1'); b.run(150); }
    b.run(600);
    expect(b.said).toBe('4\n');
  });
  it('clavier à 16 touches lu ligne par ligne, sans bibliothèque', () => {
    const b = bench({ A1: ['mcu-uno', { D9: 'r1', D8: 'r2', D7: 'r3', D6: 'r4', D5: 'c1', D4: 'c2', D3: 'c3', D2: 'c4' }], S1: ['el-pad', { R1: 'r1', R2: 'r2', R3: 'r3', R4: 'r4', C1: 'c1', C2: 'c2', C3: 'c3', C4: 'c4' }] },
      ino('for (byte i = 0; i < 4; i++) { pinMode(R[i], OUTPUT); digitalWrite(R[i], HIGH); pinMode(C[i], INPUT_PULLUP); } Serial.begin(9600);',
        'char k = 0;\n  for (byte r = 0; r < 4; r++) { digitalWrite(R[r], LOW); for (byte c = 0; c < 4; c++) if (!digitalRead(C[c])) k = K[r][c]; digitalWrite(R[r], HIGH); }\n  if (k && k != was) Serial.print(k);\n  was = k; delay(10);',
        'const byte R[4] = {9, 8, 7, 6}, C[4] = {5, 4, 3, 2};\nconst char K[4][5] = {"123A", "456B", "789C", "*0#D"};\nchar was = 0;'));
    b.run(200);
    for (const k of '123A456B789C*0#D') b.key('S1', k);
    expect(b.said).toBe('123A456B789C*0#D');
    expect(b.f.warnings).toEqual([]);
  });
  it('module relais et lampe 230 V', () => {
    const b = bench({ A1: ['mcu-uno', { D7: 'i', '5V': 'v', GND: 'm' }], K1: ['el-rel1', { VCC: 'v', GND: 'm', IN: 'i', COM: 'L1', NO: 'a' }], E1: ['h-lamp', { 0: 'a', 1: 'N' }] }, ino('pinMode(7, OUTPUT); digitalWrite(7, HIGH);', 'delay(300); digitalWrite(7, LOW); delay(300); digitalWrite(7, HIGH);'));
    const seen: boolean[] = [];
    b.run(150);
    for (let i = 0; i < 4; i++) { seen.push(b.lit('E1')); b.run(300); }
    expect(seen).toEqual([false, true, false, true]);
  });
  it('moteur pas à pas : driver A4988, puis 28BYJ-48 piloté bobine par bobine', () => {
    const u = bench({ A1: ['mcu-uno', { D3: 's', D4: 'd', '5V': 'v', GND: 'm' }], U1: ['el-a4988', { STEP: 's', DIR: 'd', VDD: 'v', 'GND': 'm', VMOT: '+12V', 'GND#1': 'm', '1A': 'a1', '1B': 'b1', '2A': 'a2', '2B': 'b2', RST: 'j', SLP: 'j' }], M1: ['ac-step', { 'A+': 'a1', 'A−': 'b1', 'B+': 'a2', 'B−': 'b2' }], X1: ['x-sec', { 0: 'm', 1: 'GND' }] },
      ino('pinMode(3, OUTPUT); pinMode(4, OUTPUT);', 'digitalWrite(4, (millis() / 1000) % 2);\n  digitalWrite(3, HIGH); delayMicroseconds(1000); digitalWrite(3, LOW); delayMicroseconds(1000);'));
    u.run(600);
    const one = u.dir('M1');
    u.run(1000);
    expect([one, u.dir('M1')].sort()).toEqual([-1, 1]);
    expect(u.info('M1')).toMatch(/Sens [12] · \d+ pas\/s/);
  });
  it('avertisseur : tone() pendant une durée', () => {
    const b = bench({ A1: ['mcu-uno', { D8: 'a', GND: 'm' }], P1: ['ac-spk', { '+': 'a', '−': 'm' }] }, ino('tone(8, 440, 300);'));
    b.run(200);
    expect([b.lit('P1'), b.says('P1'), b.pin('A1', 'D8')]).toEqual([true, '440 Hz', '440 Hz']);
    b.run(200);
    expect(b.lit('P1')).toBe(false);
  });
  it('perte d’alimentation : le croquis recommence au début', () => {
    const b = bench({ A1: ['mcu-uno', { VIN: 'v', GND: 'm' }], S1: ['sa-2', { 0: '+12V', 1: 'v' }], X1: ['x-sec', { 0: 'm', 1: 'GND' }] }, ino('Serial.begin(9600); Serial.println("ok");', 'delay(100); Serial.println(++n);', 'int n = 0;'));
    b.run(300);
    expect(b.said).toBe('');
    b.tap('S1'); b.run(350);
    expect(b.said).toBe('ok\n1\n2\n3\n');
    b.tap('S1'); b.run(100);
    expect(b.said).toBe('');
    b.tap('S1'); b.run(150);
    expect(b.said).toBe('ok\n1\n');
  });
  it('erreurs et conseils : la ligne est indiquée', () => {
    const at = (code: string) => { const b = bench({ A1: ['mcu-uno', {}] }, code); b.run(300); return b.f.warnings.join(' | '); };
    expect(at(ino('pinMode(13, OUTPUT)'))).toMatch(/A1, ligne \d+ : /);
    expect(at(ino('', 'digitalWrite(5, HIGH);'))).toMatch(/A1, ligne 6 : La broche 5 n’est pas une sortie/);
    expect(at('#include <Truc.h>\nvoid setup() {}\nvoid loop() {}')).toMatch(/A1, ligne 1 : La bibliothèque Truc\.h n’est pas simulée/);
    expect(at(ino('int d = 0; Serial.begin(9600); int t[3]; t[d + 40000] = 1;'))).toMatch(/A1, ligne \d+/);
  });
  it('moniteur série : le croquis lit ce qu’on lui envoie', () => {
    const b = bench({ A1: ['mcu-uno', {}] }, ino('Serial.begin(115200);', 'if (Serial.available()) { int v = Serial.parseInt(); if (v) { Serial.print("x2="); Serial.println(v * 2); } }'));
    b.run(100); b.code.send('21\n'); b.run(1500);
    expect(b.said).toBe('x2=42\n');
    expect(b.code.serial?.baud).toBe(115200);
  });
  it('variables montrées pendant la simulation', () => {
    const b = bench({ A1: ['mcu-uno', {}] }, ino('nom = "Léa";', 'n++; delay(10);', 'int n = 0; float t = 21.5; bool ok = true; String nom; const int BROCHE = 4; int tab[3] = {1, 2, 3}; char c = \'A\'; char mot[8] = "abc"; enum E { REPOS, MARCHE }; E etat = MARCHE; unsigned long dernier = 4000000000;'));
    b.run(95);
    expect(Object.fromEntries(b.code.values().map((v) => [v.n, v.v]))).toEqual({ n: '10', t: '21.5', ok: 'true', nom: '"Léa"', tab: '{1, 2, 3}', c: "'A'", mot: '"abc"', etat: 'MARCHE', dernier: '4000000000' });
  });
});
