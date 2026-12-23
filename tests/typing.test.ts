import { describe, expect, it } from 'vitest';
import { color } from '../src/ino/color';
import { close, enter, inside, remark, straight, tab, tidy, typed, type Put } from '../src/ino/typing';
import { hints } from '../src/ino/words';

/** « | » marque le curseur, « [ » et « ] » une sélection. */
function to(f: (t: string, a: number, b: number) => Put | undefined, s: string): string | undefined {
  const x = s.indexOf('['), y = s.indexOf(']'), i = s.indexOf('|'), t = s.replace(/[[\]|]/g, ''), p = x >= 0 ? f(t, x, y - 1) : f(t, i, i);
  if (!p) return undefined;
  const n = t.slice(0, p.a) + p.s, at = n.length - p.back, o = n + t.slice(p.b);
  return `${o.slice(0, at)}|${o.slice(at)}`;
}

describe('Aides à la frappe', () => {
  it.each([
    ['void loop() {|', 'void loop() {\n  |\n}'], ['void loop() {|}', 'void loop() {\n  |\n}'], ['void loop() {\n  if (a) {|\n}', 'void loop() {\n  if (a) {\n    |\n  }\n}'], ['{\n  if (a) {|\n  }\n}', '{\n  if (a) {\n    |\n  }\n}'],
    ['  a = 1;|', '  a = 1;\n  |'], ['  a|   b;', '  a\n  |b;'], ['    case 1:|', '    case 1:\n      |'], ['  if (a)|', '  if (a)\n    |'], ['  if (a)| b();', '  if (a)\n  |b();'], ['// {|', '// {\n|'], ['x = "{|"', 'x = "{\n|"'], ['  f(|', '  f(\n    |'],
  ])('entrée : %j', (a, b) => { expect(to(enter, a)).toBe(b); });
  it('l’accolade fermante se range sous le début du bloc', () => {
    expect(to(close, 'void loop() {\n  if (a) {\n    b;\n    |')).toBe('void loop() {\n  if (a) {\n    b;\n  }|');
    expect(to(close, 'a = {|')).toBeUndefined(); expect(to(close, '    |')).toBeUndefined();
  });
  it('tabulation', () => {
    expect(to((t, a, b) => tab(t, a, b, false), 'ab|')).toBe('ab  |'); expect(to((t, a, b) => tab(t, a, b, false), 'abc|')).toBe('abc |');
    expect(to((t, a, b) => tab(t, a, b, true), '    a|b')).toBe('  a|b'); expect(to((t, a, b) => tab(t, a, b, true), 'a|')).toBeUndefined();
    expect(tab('a\n\nb', 0, 4, false)).toMatchObject({ s: '  a\n\n  b', hold: true }); expect(tab('  a\n  b\nc', 0, 8, true)).toMatchObject({ s: 'a\nb', b: 7 });
  });
  it('met en commentaire, et en retire', () => {
    expect(to(remark, '  servo.write(45);|')).toBe('  // servo.write(45);|'); expect(to(remark, '  // servo.write(45);   // angle|')).toBe('  servo.write(45);   // angle|');
    expect(remark('  a;\n\n    b;', 0, 10).s).toBe('  // a;\n\n  //   b;'); expect(remark('  // a;\n\n  //   b;', 0, 18).s).toBe('  a;\n\n    b;');
  });
  it('sait si l’on est dans un texte ou un commentaire', () => {
    for (const [s, w] of [['a', ''], ['"a', '"'], ['"a"', ''], ['"a\\"', '"'], ["'a", "'"], ['// a', '/'], ['// a\n', ''], ['/* a\n b', '/'], ['/* a */', ''], ['/*/', '/'], ['x = "http://a', '"'], ['"a" // "b"', '/']]) expect(inside(s), s).toBe(w);
  });
  it('remplace la typographie des claviers', () => {
    for (const [pre, s, w] of [['print(', '“', '"'], ['print("Bonjour', '”', '"'], ['print("l', '’', '’'], ['c = ', '‘', "'"], ["c = 'a", '’', "'"], ['// l', '’', '’'], ['i', '—', '--'], ['a', '\u00a0', ' '], ['x = "http://a', '”', '"']]) expect(typed(pre, pre.length, s), pre).toBe(w);
    expect(straight('Serial.print(“Bonjour l’ami”); // l’été “a”\nchar c = ‘x’; i—;\u00a0a × b "déjà … là"')).toBe('Serial.print("Bonjour l’ami"); // l’été “a”\nchar c = \'x\'; i--; a * b "déjà … là"');
    expect(tidy('\ufeffa\r\n\t\tb\tc\rd')).toBe('a\n    b\tc\nd');
  });
});

describe('Mots proposés', () => {
  const S = '#include <LiquidCrystal_I2C.h>\n#include <AccelStepper.h>\nconst int bouton_S1 = 2;\nconst byte led_H1 = 13;\nLiquidCrystal_I2C lcd(0x27, 16, 2);\nstruct Point { int x; private: int z; };\nPoint ici;\nfloat distance(int voie, bool lisse) { return 0; }\nvoid setup() {\n}\nvoid loop() {\n  String texte;\n  |\n}\n';
  const at = (s: string, esp = false) => hints(S.replace('|', s), S.indexOf('|') + s.length, esp), names = (s: string, esp = false) => at(s, esp).list.map((w) => w.n);
  it('fonctions d’Arduino, du croquis et des bibliothèques', () => {
    expect(names('digitalW')).toEqual(['digitalWrite']); expect(names('di')[0]).toBe('distance'); expect(at('dist').list[0].ps).toEqual(['voie', 'lisse']); expect(names('bou')).toEqual(['bouton_S1']); expect(names('whi')).toEqual(['while']); expect(names('LiquidC')).toEqual(['LiquidCrystal_I2C']);
    expect(names('d')).toEqual([]);
  });
  it('fonctions d’un objet', () => {
    expect(names('lcd.set')).toEqual(['setCursor', 'setBacklight']); expect(names('lcd.')).toContain('print'); expect(names('texte.toI')).toEqual(['toInt']); expect(names('ici.')).toEqual(['x']); expect(names('AccelStepper::HALF')).toEqual(['HALF3WIRE', 'HALF4WIRE']);
    expect(names('Serial.printf')).toEqual([]); expect(names('Serial.print', true)).toContain('printf'); expect(names('inconnu.')).toEqual([]);
    // Les plus employées d'abord ; println() attend une valeur, comme print().
    expect(names('Serial.').slice(0, 3)).toEqual(['println', 'print', 'begin']); expect(at('Serial.println').list).toEqual([]); expect(at('Serial.printl').list[0].ps).toEqual(at('Serial.prin').list[1].ps); expect(at('Serial.printl').list[0].ps).toHaveLength(2);
  });
  it('paramètre en cours, et ses valeurs habituelles', () => {
    expect(at('pinMode(')).toMatchObject({ call: { n: 'pinMode', i: 0 } }); expect(names('pinMode(')).toEqual(['bouton_S1', 'led_H1']); expect(names('pinMode(led_H1, ')).toEqual(['OUTPUT', 'INPUT_PULLUP', 'INPUT']); expect(at('lcd.setCursor(0, ').call).toEqual({ n: 'setCursor', ps: ['col', 'row'], i: 1 });
    expect(at('distance(f(1, 2), ').call).toMatchObject({ n: 'distance', i: 1 }); expect(at('delay(100); ').call).toBeUndefined();
  });
  it('bibliothèques après #include, rien dans un texte ou un commentaire', () => {
    expect(hints('#include <dht', 13).list.map((w) => w.n)).toContain('DHT.h'); expect(names('"digital')).toEqual([]); expect(names('// digital')).toEqual([]);
    expect(hints('digitalWrite', 5).list).toEqual([]);
  });
});

describe('Couleurs', () => {
  const show = (l: string[]) => { let open = false; return l.map((s) => { const r = color(s, open); open = r.open; expect(r.bits.map((b) => b.s).join('')).toBe(s); return r.bits.filter((b) => b.h).map((b) => `${b.h}:${b.s}`).join(' '); }); };
  it('mots, nombres, textes et commentaires, même sur plusieurs lignes', () => {
    expect(show(['#include <DHT.h>  // x', 'const int a = 0x1F; /* début', 'suite */ if (digitalRead(2) == HIGH) f("a // b\\"");', "char c = '\\''; x += 3.14f;", ''])).toEqual(['p:#include s:<DHT.h> c:// x', 't:const t:int n:0x1F c:/* début', 'c:suite */ k:if f:digitalRead n:2 v:HIGH f:f s:"a // b\\""', "t:char s:'\\'' n:3.14f", '']);
  });
});
