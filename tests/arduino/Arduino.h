// Remplace les cartes pour les essais : broches et horloge sont des tableaux que l'essai règle et relit.
#pragma once
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define HIGH 0x1
#define LOW 0x0
#define INPUT 0x0
#define OUTPUT 0x1
#define INPUT_PULLUP 0x2
#define min(a, b) ((a) < (b) ? (a) : (b))
#define max(a, b) ((a) > (b) ? (a) : (b))
typedef uint8_t byte;
typedef bool boolean;
static const uint8_t A0 = 14, A1 = 15, A2 = 16, A3 = 17, A4 = 18, A5 = 19;
// Des noms que les cartes prennent déjà : un croquis qui les emploierait ne se compilerait pas.
#define B1 1
#define B0 0
#define F(x) x
static const uint8_t T1 = 0, T2 = 2, SDA = 18, SCL = 19, D1 = 1, D2 = 2;

struct Pin { int mode, level, value; };
extern Pin board[32];
extern uint32_t clock_ms;
inline unsigned long millis() { return clock_ms; }
inline void pinMode(uint8_t p, uint8_t m) { board[p].mode = m; }
inline int digitalRead(uint8_t p) { return board[p].mode == OUTPUT ? board[p].value > 127 : board[p].level; }
inline void digitalWrite(uint8_t p, uint8_t v) { board[p].value = v ? 255 : 0; }
inline int analogRead(uint8_t p) { return board[p].level; }
inline void analogWrite(uint8_t p, int v) { board[p].mode = OUTPUT; board[p].value = v; }
