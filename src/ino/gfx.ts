import type { Part } from './board';
import { FONT } from './font';
import { answer, busOf, silent, type Fn, type M } from './i2c';
import type { Val } from './ops';

/*
 * Écrans à points. Les tracés donnent la même image, au point près, que la bibliothèque Adafruit_GFX, dont ils reprennent les méthodes :
 * licence BSD, Copyright (c) 2012 Adafruit Industries (src/assets/LICENCE-Adafruit-GFX.txt).
 */

const div = (a: number, b: number) => Math.trunc(a / b), i8 = (v: number) => (v << 24) >> 24;
/** Police du croquis, lue dans la mémoire de la carte. */
interface Face { first: number; last: number; line: number; glyph(c: number): { bits: number; w: number; h: number; adv: number; dx: number; dy: number }; bits: number; cap: number }

export class Gfx {
  rot = 0; x = 0; y = 0; fg = 0xffff; bg = 0xffff; sx = 1; sy = 1; wrap = true; cp = false; face?: Face;
  /** Points dessinés depuis le début de l'appel en cours : ils en donnent la durée. */
  n = 0;
  constructor(readonly W: number, readonly H: number, readonly dot: (m: M, x: number, y: number, c: number) => void) {}
  get w() { return this.rot & 1 ? this.H : this.W; }
  get h() { return this.rot & 1 ? this.W : this.H; }

  px(m: M, x: number, y: number, c: number) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const { W, H } = this;
    this.n++;
    switch (this.rot) {
      case 0: this.dot(m, x, y, c); break;
      case 1: this.dot(m, W - 1 - y, x, c); break;
      case 2: this.dot(m, W - 1 - x, H - 1 - y, c); break;
      default: this.dot(m, y, H - 1 - x, c);
    }
  }
  fill(m: M, x: number, y: number, w: number, h: number, c: number) {
    const x1 = Math.min(this.w, x + w), y1 = Math.min(this.h, y + h);
    for (let j = Math.max(0, y); j < y1; j++) for (let i = Math.max(0, x); i < x1; i++) this.px(m, i, j, c);
  }
  line(m: M, x0: number, y0: number, x1: number, y1: number, c: number) {
    const steep = Math.abs(y1 - y0) > Math.abs(x1 - x0);
    if (steep) { [x0, y0] = [y0, x0]; [x1, y1] = [y1, x1]; }
    if (x0 > x1) { [x0, x1] = [x1, x0]; [y0, y1] = [y1, y0]; }
    const dx = x1 - x0, dy = Math.abs(y1 - y0), up = y0 < y1 ? 1 : -1;
    for (let e = div(dx, 2); x0 <= x1; x0++) { if (steep) this.px(m, y0, x0, c); else this.px(m, x0, y0, c); e -= dy; if (e < 0) { y0 += up; e += dx; } }
  }
  rect(m: M, x: number, y: number, w: number, h: number, c: number) { this.fill(m, x, y, w, 1, c); this.fill(m, x, y + h - 1, w, 1, c); this.fill(m, x, y, 1, h, c); this.fill(m, x + w - 1, y, 1, h, c); }
  /** Quart de cercle, un octant après l'autre : `each` reçoit les points successifs. */
  private arc(r: number, each: (x: number, y: number) => void) {
    let f = 1 - r, dx = 1, dy = -2 * r, x = 0, y = r;
    while (x < y) { if (f >= 0) { y--; dy += 2; f += dy; } x++; dx += 2; f += dx; each(x, y); }
  }
  circle(m: M, x: number, y: number, r: number, c: number) {
    this.px(m, x, y + r, c); this.px(m, x, y - r, c); this.px(m, x + r, y, c); this.px(m, x - r, y, c);
    this.corner(m, x, y, r, 15, c);
  }
  corner(m: M, x0: number, y0: number, r: number, k: number, c: number) {
    this.arc(r, (x, y) => {
      if (k & 4) { this.px(m, x0 + x, y0 + y, c); this.px(m, x0 + y, y0 + x, c); }
      if (k & 2) { this.px(m, x0 + x, y0 - y, c); this.px(m, x0 + y, y0 - x, c); }
      if (k & 8) { this.px(m, x0 - y, y0 + x, c); this.px(m, x0 - x, y0 + y, c); }
      if (k & 1) { this.px(m, x0 - y, y0 - x, c); this.px(m, x0 - x, y0 - y, c); }
    });
  }
  /** Moitiés pleines d'un disque, écartées de `gap` points. */
  half(m: M, x0: number, y0: number, r: number, k: number, gap: number, c: number) {
    let px = 0, py = r;
    gap++;
    const bar = (x: number, h: number) => { if (k & 1) this.fill(m, x0 + x, y0 - h, 1, 2 * h + gap, c); if (k & 2) this.fill(m, x0 - x, y0 - h, 1, 2 * h + gap, c); };
    this.arc(r, (x, y) => { if (x < y + 1) bar(x, y); if (y !== py) { bar(py, px); py = y; } px = x; });
  }
  disc(m: M, x: number, y: number, r: number, c: number) { this.fill(m, x, y - r, 1, 2 * r + 1, c); this.half(m, x, y, r, 3, 0, c); }
  round(m: M, x: number, y: number, w: number, h: number, r: number, c: number) {
    r = Math.min(r, div(Math.min(w, h), 2));
    this.fill(m, x + r, y, w - 2 * r, 1, c); this.fill(m, x + r, y + h - 1, w - 2 * r, 1, c); this.fill(m, x, y + r, 1, h - 2 * r, c); this.fill(m, x + w - 1, y + r, 1, h - 2 * r, c);
    this.corner(m, x + r, y + r, r, 1, c); this.corner(m, x + w - r - 1, y + r, r, 2, c); this.corner(m, x + w - r - 1, y + h - r - 1, r, 4, c); this.corner(m, x + r, y + h - r - 1, r, 8, c);
  }
  plate(m: M, x: number, y: number, w: number, h: number, r: number, c: number) {
    r = Math.min(r, div(Math.min(w, h), 2));
    this.fill(m, x + r, y, w - 2 * r, h, c);
    this.half(m, x + w - r - 1, y + r, r, 1, h - 2 * r - 1, c); this.half(m, x + r, y + r, r, 2, h - 2 * r - 1, c);
  }
  ellipse(m: M, x0: number, y0: number, a: number, b: number, c: number, full: boolean) {
    const a2 = a * a, b2 = b * b, four = (x: number, y: number) => { if (full) { this.fill(m, x0 - x, y0 + y, 2 * x + 1, 1, c); this.fill(m, x0 - x, y0 - y, 2 * x + 1, 1, c); } else for (const [p, q] of [[x, y], [-x, y], [x, -y], [-x, -y]]) this.px(m, x0 + p, y0 + q, c); };
    let x = 0, y = b, d = b2 - a2 * b + div(a2, 4);
    while (2 * b2 * x < 2 * a2 * y) {
      if (!full) four(x, y);
      x++;
      if (d < 0) d += b2 + 2 * b2 * x; else { d += b2 + 2 * b2 * x - 2 * a2 * y; if (full) four(x - 1, y); y--; }
    }
    d = Math.floor((b2 * (2 * x + 1) * (2 * x + 1)) / 4) + a2 * (y - 1) * (y - 1) - a2 * b2;
    while (y >= 0) { four(x, y); y--; if (d > 0) d += a2 - 2 * a2 * y; else { d += a2 + 2 * b2 * x - 2 * a2 * y; x++; } }
  }
  wedge(m: M, x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: number) {
    if (y0 > y1) { [y0, y1] = [y1, y0]; [x0, x1] = [x1, x0]; }
    if (y1 > y2) { [y2, y1] = [y1, y2]; [x2, x1] = [x1, x2]; }
    if (y0 > y1) { [y0, y1] = [y1, y0]; [x0, x1] = [x1, x0]; }
    if (y0 === y2) { const a = Math.min(x0, x1, x2), b = Math.max(x0, x1, x2); this.fill(m, a, y0, b - a + 1, 1, c); return; }
    const last = y1 === y2 ? y1 : y1 - 1, row = (y: number, a: number, b: number) => this.fill(m, Math.min(a, b), y, Math.abs(b - a) + 1, 1, c);
    let y = y0;
    for (; y <= last; y++) row(y, x0 + div((x1 - x0) * (y - y0), y1 - y0), x0 + div((x2 - x0) * (y - y0), y2 - y0));
    for (; y <= y2; y++) row(y, x1 + div((x2 - x1) * (y - y1), y2 - y1), x0 + div((x2 - x0) * (y - y0), y2 - y0));
  }
  /** Image d'un bit par point. `lsb` : le point de gauche est dans le bit 0. */
  image(m: M, x: number, y: number, at: number, w: number, h: number, c: number, bg: number | undefined, lsb: boolean) {
    const row = (w + 7) >> 3;
    m.check(at, row * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const b = m.mem[at + j * row + (i >> 3)], on = (lsb ? b >> (i & 7) : b >> (7 - (i & 7))) & 1; if (on) this.px(m, x + i, y + j, c); else if (bg !== undefined) this.px(m, x + i, y + j, bg); }
  }

  /* ── Textes ── */
  /** Caractère de la police ordinaire, de 5 colonnes de 8 points. */
  private plain(m: M, x: number, y: number, c: number, fg: number, bg: number, sx: number, sy: number) {
    if (x >= this.w || y >= this.h || x + 6 * sx - 1 < 0 || y + 8 * sy - 1 < 0) return;
    if (!this.cp && c >= 176) c++;
    for (let i = 0; i < 5; i++) for (let j = 0, l = FONT[c * 5 + i] ?? 0; j < 8; j++, l >>= 1) if (l & 1) this.fill(m, x + i * sx, y + j * sy, sx, sy, fg); else if (bg !== fg) this.fill(m, x + i * sx, y + j * sy, sx, sy, bg);
    if (bg !== fg) this.fill(m, x + 5 * sx, y, sx, 8 * sy, bg);
  }
  char(m: M, x: number, y: number, c: number, fg: number, bg: number, sx: number, sy: number) {
    c &= 255;
    const f = this.face;
    if (!f) { this.plain(m, x, y, c, fg, bg, sx, sy); return; }
    const g = f.glyph(c - f.first);
    for (let b = 0, k = 0, i = f.bits + g.bits, v = 0; k < g.h; k++) for (let j = 0; j < g.w; j++) {
      let on: number;
      // Police remplacée : la police ordinaire, agrandie à la même taille.
      if (!f.bits) { const col = Math.floor((j * 5) / g.w), line = Math.floor((k * 8) / g.h); on = (FONT[c * 5 + col] >> line) & 1; } else { if (!(b++ & 7)) v = m.mem[i++]; on = v & 128; v <<= 1; }
      if (on) this.fill(m, x + (g.dx + j) * sx, y + (g.dy + k) * sy, sx, sy, fg);
    }
  }
  /** Avance le curseur d'un caractère, et le dessine si `draw`. */
  write(m: M, c: number) {
    const f = this.face, { sx, sy } = this;
    if (c === 10) { this.x = 0; this.y += sy * (f?.line ?? 8); return; }
    if (c === 13) return;
    if (!f) {
      if (this.wrap && this.x + sx * 6 > this.w) { this.x = 0; this.y += sy * 8; }
      this.char(m, this.x, this.y, c, this.fg, this.bg, sx, sy);
      this.x += sx * 6;
    } else if (c >= f.first && c <= f.last) {
      const g = f.glyph(c - f.first);
      if (g.w && g.h) { if (this.wrap && this.x + sx * (g.dx + g.w) > this.w) { this.x = 0; this.y += sy * f.line; } this.char(m, this.x, this.y, c, this.fg, this.bg, sx, sy); }
      this.x += g.adv * sx;
    }
  }
  /** Place qu'occuperait un texte : x, y, largeur, hauteur. */
  bounds(s: string, x: number, y: number): number[] {
    const f = this.face, { sx, sy } = this;
    let a = 0x7fff, b = 0x7fff, c = -1, d = -1;
    const [bx, by] = [x, y], box = (x1: number, y1: number, x2: number, y2: number) => { a = Math.min(a, x1); b = Math.min(b, y1); c = Math.max(c, x2); d = Math.max(d, y2); };
    for (const ch of s) {
      const k = ch.charCodeAt(0);
      if (k === 10) { x = 0; y += sy * (f?.line ?? 8); continue; }
      if (k === 13) continue;
      if (!f) { if (this.wrap && x + sx * 6 > this.w) { x = 0; y += sy * 8; } box(x, y, x + sx * 6 - 1, y + sy * 8 - 1); x += sx * 6; continue; }
      if (k < f.first || k > f.last) continue;
      const g = f.glyph(k - f.first);
      if (this.wrap && x + (g.dx + g.w) * sx > this.w) { x = 0; y += sy * f.line; }
      box(x + g.dx * sx, y + g.dy * sy, x + (g.dx + g.w) * sx - 1, y + (g.dy + g.h) * sy - 1);
      x += g.adv * sx;
    }
    return [c >= a ? a : bx, d >= b ? b : by, c >= a ? c - a + 1 : 0, d >= b ? d - b + 1 : 0];
  }
  setFont(m: M, at: number) {
    if (!!at !== !!this.face) this.y += (at ? 6 : -6) * this.sy;
    if (!at) { this.face = undefined; return; }
    const { esp } = m.b.target, p = (a: number) => Number(m.get(esp ? 6 : 4, a)), w = esp ? 4 : 2, bits = p(at), glyphs = p(at + w), first = Number(m.get(4, at + 2 * w)), last = Number(m.get(4, at + 2 * w + 2)), line = m.mem[at + 2 * w + 4];
    if (!glyphs) {
      m.hint('Cette police est remplacée à l’écran par une autre, de la même taille');
      const cap = Math.max(5, Math.round(line * 0.59)), adv = Math.max(4, Math.round(line * 0.47));
      this.face = { first, last, line, bits: 0, cap, glyph: (c) => (c ? { bits: 0, w: adv - 1, h: Math.round((cap * 8) / 7), adv, dx: 0, dy: 1 - cap } : { bits: 0, w: 0, h: 0, adv: Math.round(adv / 2), dx: 0, dy: 0 }) };
      return;
    }
    const size = esp ? 8 : 7;
    this.face = { first, last, line, bits, cap: 0, glyph: (c) => { const a = glyphs + c * size, b = m.mem; return { bits: b[a] | (b[a + 1] << 8), w: b[a + 2], h: b[a + 3], adv: b[a + 4], dx: i8(b[a + 5]), dy: i8(b[a + 6]) }; } };
  }
}

/** Écran d'un croquis : son dessin, et comment l'envoyer au module. */
interface Pane { gfx: Gfx; buf: number; invert: boolean; done(m: M): void }
const pane = (m: M, at: number) => m.host.kept.get(`gfx:${at}`) as Pane;
/** Fonction de dessin : ses valeurs suivent l'adresse de l'écran. */
const draw = (f: (g: Gfx, m: M, v: number[]) => Val | void): Fn => (m, s, i, n) => {
  const p = pane(m, s[i]), g = p.gfx;
  g.n = 0;
  const r = f(g, m, s.slice(i + 1, i + n));
  if (g.n) { m.us += m.host.spec.esp ? 2 + g.n * 0.1 : 20 + g.n * 2; p.done(m); }
  return r;
};
const text = (m: M, at: number, s: string) => {
  const p = pane(m, at), g = p.gfx;
  g.n = 0;
  if (g.W * g.H <= 128 * 64 && g.fg === 0xffff) m.hint('Le texte reste invisible : appelez setTextColor(SSD1306_WHITE) avant print');
  if (/[\xc2-\xf4][\x80-\xbf]/.test(s)) m.hint('Cet écran ne connaît pas les lettres accentuées, et affiche d’autres signes à la place : écrivez le texte sans accents');
  for (const c of s) g.write(m, c.charCodeAt(0));
  m.us += m.host.spec.esp ? 5 * s.length : 250 * s.length;
  p.done(m);
};
const open = (m: M, at: number, w: number, h: number, dot: (p: Pane) => Gfx['dot'], done: (m: M) => void) => {
  const p = { buf: 0, invert: false, done } as Pane;
  p.gfx = new Gfx(w, h, dot(p));
  m.host.kept.set(`gfx:${at}`, p);
  m.host.route(at, (q, s) => text(q, at, s));
  return p;
};
const box: Fn = (m, s, i) => { const g = pane(m, s[i]).gfx, b = g.bounds(m.cstr(s[i + 1]), s[i + 2], s[i + 3]); b.forEach((v, k) => { if (s[i + 4 + k]) m.put(k < 2 ? 3 : 4, s[i + 4 + k], v); }); };

const GFX = `
typedef struct { uint16_t bitmapOffset; uint8_t width; uint8_t height; uint8_t xAdvance; int8_t xOffset; int8_t yOffset; } GFXglyph;
typedef struct { uint8_t *bitmap; GFXglyph *glyph; uint16_t first; uint16_t last; uint8_t yAdvance; } GFXfont;
class Adafruit_GFX : public Print {
  void __bounds(const char *s, int16_t x, int16_t y, int16_t *x1, int16_t *y1, uint16_t *w, uint16_t *h);
public:
  void drawPixel(int16_t x, int16_t y, uint16_t color);
  void drawLine(int16_t x0, int16_t y0, int16_t x1, int16_t y1, uint16_t color);
  void drawFastHLine(int16_t x, int16_t y, int16_t w, uint16_t color) { fillRect(x, y, w, 1, color); }
  void drawFastVLine(int16_t x, int16_t y, int16_t h, uint16_t color) { fillRect(x, y, 1, h, color); }
  void drawRect(int16_t x, int16_t y, int16_t w, int16_t h, uint16_t color);
  void fillRect(int16_t x, int16_t y, int16_t w, int16_t h, uint16_t color);
  void fillScreen(uint16_t color) { fillRect(0, 0, width(), height(), color); }
  void drawCircle(int16_t x0, int16_t y0, int16_t r, uint16_t color);
  void fillCircle(int16_t x0, int16_t y0, int16_t r, uint16_t color);
  void drawCircleHelper(int16_t x0, int16_t y0, int16_t r, uint8_t cornername, uint16_t color);
  void fillCircleHelper(int16_t x0, int16_t y0, int16_t r, uint8_t cornername, int16_t delta, uint16_t color);
  void drawEllipse(int16_t x0, int16_t y0, int16_t rw, int16_t rh, uint16_t color);
  void fillEllipse(int16_t x0, int16_t y0, int16_t rw, int16_t rh, uint16_t color);
  void drawTriangle(int16_t x0, int16_t y0, int16_t x1, int16_t y1, int16_t x2, int16_t y2, uint16_t color) { drawLine(x0, y0, x1, y1, color); drawLine(x1, y1, x2, y2, color); drawLine(x2, y2, x0, y0, color); }
  void fillTriangle(int16_t x0, int16_t y0, int16_t x1, int16_t y1, int16_t x2, int16_t y2, uint16_t color);
  void drawRoundRect(int16_t x0, int16_t y0, int16_t w, int16_t h, int16_t radius, uint16_t color);
  void fillRoundRect(int16_t x0, int16_t y0, int16_t w, int16_t h, int16_t radius, uint16_t color);
  void drawBitmap(int16_t x, int16_t y, const uint8_t *bitmap, int16_t w, int16_t h, uint16_t color);
  void drawBitmap(int16_t x, int16_t y, const uint8_t *bitmap, int16_t w, int16_t h, uint16_t color, uint16_t bg);
  void drawXBitmap(int16_t x, int16_t y, const uint8_t *bitmap, int16_t w, int16_t h, uint16_t color);
  void drawRGBBitmap(int16_t x, int16_t y, const uint16_t *bitmap, int16_t w, int16_t h);
  void drawChar(int16_t x, int16_t y, unsigned char c, uint16_t color, uint16_t bg, uint8_t size) { drawChar(x, y, c, color, bg, size, size); }
  void drawChar(int16_t x, int16_t y, unsigned char c, uint16_t color, uint16_t bg, uint8_t size_x, uint8_t size_y);
  void getTextBounds(const char *s, int16_t x, int16_t y, int16_t *x1, int16_t *y1, uint16_t *w, uint16_t *h) { __bounds(s, x, y, x1, y1, w, h); }
  void getTextBounds(const String &s, int16_t x, int16_t y, int16_t *x1, int16_t *y1, uint16_t *w, uint16_t *h) { __bounds(s.c_str(), x, y, x1, y1, w, h); }
  void getTextBounds(const __FlashStringHelper *s, int16_t x, int16_t y, int16_t *x1, int16_t *y1, uint16_t *w, uint16_t *h) { __bounds((const char *)s, x, y, x1, y1, w, h); }
  void setTextSize(uint8_t s) { setTextSize(s, s); }
  void setTextSize(uint8_t sx, uint8_t sy);
  void setFont(const GFXfont *f = NULL);
  void setCursor(int16_t x, int16_t y);
  void setTextColor(uint16_t c) { setTextColor(c, c); }
  void setTextColor(uint16_t c, uint16_t bg);
  void setTextWrap(bool w);
  void cp437(bool x = true);
  void setRotation(uint8_t r);
  uint8_t getRotation() const;
  int16_t width() const; int16_t height() const; int16_t getCursorX() const; int16_t getCursorY() const;
  void startWrite() {}
  void endWrite() {}
  void writePixel(int16_t x, int16_t y, uint16_t color) { drawPixel(x, y, color); }
  void writeFillRect(int16_t x, int16_t y, int16_t w, int16_t h, uint16_t color) { fillRect(x, y, w, h, color); }
};
`;
/** Adresse d'un écran OLED : 0x3C pour ces modules. Avec 128 × 64 points, la bibliothèque prend 0x3D si rien n'est indiqué. */
const OLED = `
#include <Wire.h>
#include <SPI.h>
#include <Adafruit_GFX.h>
#define SSD1306_BLACK 0
#define SSD1306_WHITE 1
#define SSD1306_INVERSE 2
#define BLACK 0
#define WHITE 1
#define INVERSE 2
#define SSD1306_EXTERNALVCC 0x01
#define SSD1306_SWITCHCAPVCC 0x02
#define SSD1306_DISPLAYOFF 0xAE
#define SSD1306_DISPLAYON 0xAF
#define SSD1306_SETCONTRAST 0x81
#define SSD1306_LCDWIDTH 128
#define SSD1306_LCDHEIGHT 64
class Adafruit_SSD1306 : public Adafruit_GFX {
protected:
  uint8_t _w, _h, _a; int8_t _rst; TwoWire *_wire;
  void __open(int w, int h); bool __begin(TwoWire *wire, int a); void __show(TwoWire *wire, int a);
public:
  Adafruit_SSD1306(uint8_t w, uint8_t h, TwoWire *twi = &Wire, int8_t rst_pin = -1, uint32_t clkDuring = 400000UL, uint32_t clkAfter = 100000UL) { _w = w; _h = h; _wire = twi; _rst = rst_pin; __open(w, h); }
  Adafruit_SSD1306(int8_t rst_pin = -1) { _w = 128; _h = 64; _wire = &Wire; _rst = rst_pin; __open(128, 64); }
  bool begin(uint8_t switchvcc = SSD1306_SWITCHCAPVCC, uint8_t i2caddr = 0, bool reset = true, bool periphBegin = true) {
    _a = i2caddr ? i2caddr : _h == 32 ? 0x3C : 0x3D;
    if (!__begin(_wire, _a)) return false;
    if (reset && _rst >= 0) { pinMode(_rst, OUTPUT); digitalWrite(_rst, HIGH); delay(1); digitalWrite(_rst, LOW); delay(10); digitalWrite(_rst, HIGH); }
    return true;
  }
  void display() { __show(_wire, _a); }
  void clearDisplay();
  void invertDisplay(bool i);
  void dim(bool dim) {}
  bool getPixel(int16_t x, int16_t y);
  uint8_t *getBuffer();
  void ssd1306_command(uint8_t c) {}
  void startscrollright(uint8_t start, uint8_t stop) {}
  void startscrollleft(uint8_t start, uint8_t stop) {}
  void startscrolldiagright(uint8_t start, uint8_t stop) {}
  void startscrolldiagleft(uint8_t start, uint8_t stop) {}
  void stopscroll() {}
};
`;
const SH = `
#include <Adafruit_SSD1306.h>
#define SH110X_BLACK 0
#define SH110X_WHITE 1
#define SH110X_INVERSE 2
class Adafruit_SH1106G : public Adafruit_SSD1306 {
public:
  Adafruit_SH1106G(uint16_t w, uint16_t h, TwoWire *twi = &Wire, int16_t rst_pin = -1, uint32_t preclk = 400000, uint32_t postclk = 100000) : Adafruit_SSD1306(w, h, twi, rst_pin) {}
  bool begin(uint8_t i2caddr = 0x3C, bool reset = true) { return Adafruit_SSD1306::begin(SSD1306_SWITCHCAPVCC, i2caddr, reset); }
  void setContrast(uint8_t contrast) {}
  void oled_command(uint8_t c) {}
};
`;
const TFT = (cls: string, w: number, h: number, colors: string, more: string) => `
#include <SPI.h>
#include <Adafruit_GFX.h>
${colors}
class ${cls} : public Adafruit_GFX {
  int8_t _cs, _dc, _rst, _mosi, _sck; SPIClass *_bus = NULL;
  void __open(int w, int h);
  bool __panel(int cs, int dc, int mosi, int sck);
  void __init(int cs, int dc, int mosi, int sck, int rst) { _cs = cs; _dc = dc; _mosi = mosi; _sck = sck; _rst = rst; __open(${w}, ${h}); }
public:
  ${cls}(int8_t cs, int8_t dc, int8_t rst = -1) { __init(cs, dc, MOSI, SCK, rst); _bus = &SPI; }
  ${cls}(int8_t cs, int8_t dc, int8_t mosi, int8_t sclk, int8_t rst) { __init(cs, dc, mosi, sclk, rst); }
  ${cls}(int8_t cs, int8_t dc, int8_t mosi, int8_t sclk, int8_t rst, int8_t miso) { __init(cs, dc, mosi, sclk, rst); }
  ${cls}(SPIClass *spi, int8_t cs, int8_t dc, int8_t rst = -1) { __init(cs, dc, MOSI, SCK, rst); _bus = spi; }
  void __start() { if (_bus) { _mosi = _bus->__mosi; _sck = _bus->__sck; } pinMode(_cs, OUTPUT); digitalWrite(_cs, HIGH); pinMode(_dc, OUTPUT); digitalWrite(_dc, HIGH); if (_rst >= 0) { pinMode(_rst, OUTPUT); digitalWrite(_rst, HIGH); } __panel(_cs, _dc, _mosi, _sck); delay(150); }
  static uint16_t color565(uint8_t r, uint8_t g, uint8_t b) { return ((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3); }
  void invertDisplay(bool i) {}
  void setSPISpeed(uint32_t freq) {}
${more}
};
`;
const COLORS: Record<string, number> = { BLACK: 0, WHITE: 0xffff, RED: 0xf800, GREEN: 0x07e0, BLUE: 0x001f, CYAN: 0x07ff, MAGENTA: 0xf81f, YELLOW: 0xffe0, ORANGE: 0xfd20 };
const names = (p: string, more: Record<string, number> = {}) => Object.entries({ ...COLORS, ...more }).map(([k, v]) => `#define ${p}_${k} 0x${v.toString(16)}`).join('\n');

export const GFX_LIBS: Record<string, string> = {
  'Adafruit_GFX.h': GFX, 'gfxfont.h': '#include <Adafruit_GFX.h>', 'Adafruit_SSD1306.h': OLED, 'Adafruit_SH110X.h': SH,
  'Adafruit_ILI9341.h': TFT('Adafruit_ILI9341', 240, 320, `#define ILI9341_TFTWIDTH 240\n#define ILI9341_TFTHEIGHT 320\n${names('ILI9341', { NAVY: 0x000f, DARKGREEN: 0x03e0, DARKCYAN: 0x03ef, MAROON: 0x7800, PURPLE: 0x780f, OLIVE: 0x7be0, LIGHTGREY: 0xc618, DARKGREY: 0x7bef, GREENYELLOW: 0xafe5, PINK: 0xfc18 })}`, '  void begin(uint32_t freq = 0) { __start(); }\n  uint8_t readcommand8(uint8_t reg, uint8_t index = 0) { return 0; }'),
  'Adafruit_ST7735.h': TFT('Adafruit_ST7735', 128, 160, `#define INITR_GREENTAB 0x00\n#define INITR_REDTAB 0x01\n#define INITR_BLACKTAB 0x02\n#define ST7735_TFTWIDTH_128 128\n#define ST7735_TFTHEIGHT_160 160\n${names('ST77XX')}\n${names('ST7735')}`, '  void initR(uint8_t options = INITR_GREENTAB) { __start(); }\n  void initB() { __start(); }'),
  'Adafruit_ST7789.h': TFT('Adafruit_ST7789', 240, 320, `${names('ST77XX')}`, '  void init(uint16_t w, uint16_t h, uint8_t mode = 0) { __open(w, h); __start(); }'),
};
/** Police fournie avec Adafruit_GFX : l'application n'en a pas les dessins, elle en garde la taille. */
export function fontHeader(name: string): string | undefined {
  const n = /^Fonts\/(\w+)\.h$/.exec(name)?.[1], pt = n && Number(/(\d+)pt/.exec(n)?.[1] ?? 0);
  return n && `#include <Adafruit_GFX.h>\nconst GFXfont ${n} PROGMEM = { NULL, NULL, 32, 126, ${pt ? Math.round(pt * (/Mono/.test(n) ? 1.96 : 2.34)) : 7} };`;
}

/** Module à écran TFT raccordé à ces broches. */
function tft(m: M, cs: number, dc: number, mosi: number, sck: number): Part | undefined {
  const want: [number, string][] = [[cs, 'CS'], [dc, 'DC'], [mosi, 'MOSI'], [sck, 'SCK']], on = (pin: number, n: string) => m.host.wires.parts(pin).find((x) => x.kind === 'ds-tft' && x.n === n);
  const p = want.map(([pin, n]) => on(pin, n)).find(Boolean), bad = p && want.find(([pin, n]) => on(pin, n)?.id !== p.id);
  if (!p) m.hint(`Aucun écran TFT n’est raccordé à ces broches : CS va sur ${m.host.label(cs)}, DC sur ${m.host.label(dc)}, MOSI sur ${m.host.label(mosi)} et SCK sur ${m.host.label(sck)}`);
  else if (bad) m.hint(`${p.tag} : la borne ${bad[1]} doit aller sur la broche ${m.host.label(bad[0])}`);
  else if (!p.on) m.hint(`${p.tag} n’est pas alimenté`);
  return p && !bad && p.on ? p : undefined;
}
const openTft: Fn = (m, s, i) => {
  const px = new Uint16Array(s[i + 1] * s[i + 2]), at = s[i], w = s[i + 1], h = s[i + 2], p = open(m, at, w, h, () => (_m, x, y, c) => { px[y * w + x] = c; }, (q) => {
    const id = q.host.kept.get(`tft:${at}`) as string | undefined;
    if (!id) return;
    // Chaque point voyage sur deux octets.
    q.us += p.gfx.n * (q.host.spec.esp ? 0.4 : 2);
    q.host.show(id, { k: 'pix', w, h, px, rot: p.gfx.rot, n: q.host.rev });
  });
};
const panel: Fn = (m, s, i) => { const p = tft(m, s[i + 1], s[i + 2], s[i + 3], s[i + 4]); if (p) m.host.kept.set(`tft:${s[i]}`, p.id); return p ? 1 : 0; };

export const GFX_NATIVES: Record<string, Fn> = {
  'Adafruit_GFX.drawPixel': draw((g, m, [x, y, c]) => g.px(m, x, y, c)),
  'Adafruit_GFX.drawLine': draw((g, m, [a, b, c, d, k]) => g.line(m, a, b, c, d, k)),
  'Adafruit_GFX.drawRect': draw((g, m, [x, y, w, h, c]) => g.rect(m, x, y, w, h, c)), 'Adafruit_GFX.fillRect': draw((g, m, [x, y, w, h, c]) => g.fill(m, x, y, w, h, c)),
  'Adafruit_GFX.drawCircle': draw((g, m, [x, y, r, c]) => g.circle(m, x, y, r, c)), 'Adafruit_GFX.fillCircle': draw((g, m, [x, y, r, c]) => g.disc(m, x, y, r, c)),
  'Adafruit_GFX.drawCircleHelper': draw((g, m, [x, y, r, k, c]) => g.corner(m, x, y, r, k, c)), 'Adafruit_GFX.fillCircleHelper': draw((g, m, [x, y, r, k, d, c]) => g.half(m, x, y, r, k, d, c)),
  'Adafruit_GFX.drawEllipse': draw((g, m, [x, y, a, b, c]) => g.ellipse(m, x, y, a, b, c, false)), 'Adafruit_GFX.fillEllipse': draw((g, m, [x, y, a, b, c]) => g.ellipse(m, x, y, a, b, c, true)),
  'Adafruit_GFX.fillTriangle': draw((g, m, [a, b, c, d, e, f, k]) => g.wedge(m, a, b, c, d, e, f, k)),
  'Adafruit_GFX.drawRoundRect': draw((g, m, [x, y, w, h, r, c]) => g.round(m, x, y, w, h, r, c)), 'Adafruit_GFX.fillRoundRect': draw((g, m, [x, y, w, h, r, c]) => g.plate(m, x, y, w, h, r, c)),
  'Adafruit_GFX.drawBitmap': draw((g, m, [x, y, b, w, h, c, bg]) => g.image(m, x, y, b, w, h, c, bg, false)), 'Adafruit_GFX.drawXBitmap': draw((g, m, [x, y, b, w, h, c]) => g.image(m, x, y, b, w, h, c, undefined, true)),
  'Adafruit_GFX.drawRGBBitmap': draw((g, m, [x, y, b, w, h]) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) g.px(m, x + i, y + j, Number(m.get(4, b + 2 * (j * w + i)))); }),
  'Adafruit_GFX.drawChar': draw((g, m, [x, y, c, fg, bg, sx, sy]) => g.char(m, x, y, c, fg, bg, sx, sy)),
  'Adafruit_GFX.__bounds': box,
  'Adafruit_GFX.setTextSize': draw((g, _m, [x, y]) => { g.sx = x || 1; g.sy = y || 1; }), 'Adafruit_GFX.setFont': draw((g, m, [f]) => g.setFont(m, f)),
  'Adafruit_GFX.setCursor': draw((g, _m, [x, y]) => { g.x = x; g.y = y; }), 'Adafruit_GFX.setTextColor': draw((g, _m, [c, b]) => { g.fg = c; g.bg = b; }),
  'Adafruit_GFX.setTextWrap': draw((g, _m, [w]) => { g.wrap = !!w; }), 'Adafruit_GFX.cp437': draw((g, _m, [x]) => { g.cp = !!x; }), 'Adafruit_GFX.setRotation': draw((g, _m, [r]) => { g.rot = r & 3; }),
  'Adafruit_GFX.getRotation': draw((g) => g.rot), 'Adafruit_GFX.width': draw((g) => g.w), 'Adafruit_GFX.height': draw((g) => g.h), 'Adafruit_GFX.getCursorX': draw((g) => g.x), 'Adafruit_GFX.getCursorY': draw((g) => g.y),

  'Adafruit_SSD1306.__open': (m, s, i) => {
    const w = s[i + 1];
    open(m, s[i], w, s[i + 2], (p) => (q, x, y, c) => { const a = p.buf + x + (y >> 3) * w, b = 1 << (y & 7); if (p.buf) { if (c === 1) q.mem[a] |= b; else if (c === 0) q.mem[a] &= ~b; else if (c === 2) q.mem[a] ^= b; } }, () => undefined);
  },
  'Adafruit_SSD1306.__begin': (m, s, i) => {
    const p = pane(m, s[i]), g = p.gfx, size = (g.W * g.H) >> 3, bus = busOf(m, s[i + 1]);
    p.buf ||= m.malloc(size);
    if (!p.buf) { m.hint(`Il ne reste pas ${size} octets de mémoire pour l’image de l’écran`); return 0; }
    m.mem.fill(0, p.buf, p.buf + size);
    if (!bus.on) { [bus.sda, bus.scl] = m.host.spec.esp ? [8, 9] : [18, 19]; bus.on = true; }
    if (!answer(m, bus, s[i + 2], true)) silent(m, bus, s[i + 2]);
    m.sleep(3000);
    return 1;
  },
  'Adafruit_SSD1306.__show': (m, s, i) => {
    const p = pane(m, s[i]), { W, H } = p.gfx, size = (W * H) >> 3;
    if (!p.buf) { m.hint('L’écran n’est pas démarré : appelez begin(SSD1306_SWITCHCAPVCC, 0x3C) dans setup()'); return; }
    // Le bus passe à 400 kHz le temps d'envoyer l'image.
    m.sleep(size * 24);
    const part = answer(m, busOf(m, s[i + 1]), s[i + 2], true);
    if (part?.kind === 'ds-oled') m.host.show(part.id, { k: 'dots', w: W, h: H, bits: m.mem.slice(p.buf, p.buf + size), invert: p.invert });
  },
  'Adafruit_SSD1306.clearDisplay': (m, s, i) => { const p = pane(m, s[i]), { W, H } = p.gfx; if (p.buf) m.mem.fill(0, p.buf, p.buf + ((W * H) >> 3)); m.us += 60; },
  'Adafruit_SSD1306.invertDisplay': (m, s, i) => { const p = pane(m, s[i]); p.invert = !!s[i + 1]; for (const [id, q] of m.host.screens) if (q.k === 'dots') m.host.show(id, { ...q, invert: p.invert }); },
  'Adafruit_SSD1306.getPixel': (m, s, i) => {
    const p = pane(m, s[i]), { W, H, rot } = p.gfx;
    let v = 0;
    const look = new Gfx(W, H, (_m, x, y) => { v = (m.mem[p.buf + x + (y >> 3) * W] >> (y & 7)) & 1; });
    look.rot = rot;
    if (p.buf) look.px(m, s[i + 1], s[i + 2], 0);
    return v;
  },
  'Adafruit_SSD1306.getBuffer': (m, s, i) => pane(m, s[i]).buf,
  'Adafruit_ILI9341.__open': openTft, 'Adafruit_ILI9341.__panel': panel, 'Adafruit_ST7735.__open': openTft, 'Adafruit_ST7735.__panel': panel, 'Adafruit_ST7789.__open': openTft, 'Adafruit_ST7789.__panel': panel,
};
