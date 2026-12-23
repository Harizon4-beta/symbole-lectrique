import type { Project } from '../model/types';
import { code, program } from '../plc/build';
import { Builder } from './builder';

/* Croquis Arduino livrés avec les modèles électroniques. */

const sketch = (text: string) => [program('A1', [code(text.trimStart(), 'Code')])];

/** Carte UNO R3 : écran, capteur, bouton, réglage, LED d'alerte, et relais d'une lampe 230 V. */
export const lampSketch = () => sketch(`
// Thermomètre à écran, et lampe 230 V commandée par un relais.
// S1 allume et éteint la lampe. RP1 règle l'alerte de température.

#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <DHT.h>

const int BOUTON = 2;     // S1, relié à GND
const int RELAIS = 3;     // K1, enclenché par un niveau haut
const int LED = 6;        // V1
const int REGLAGE = A0;   // RP1

Adafruit_SSD1306 ecran(128, 64, &Wire, -1);
DHT dht(10, DHT22);

bool lampe = false;
int bouton_avant = HIGH;
float temperature = 0;
float humidite = 0;
unsigned long heure_mesure = 0;
unsigned long heure_ecran = 0;

void setup() {
  Serial.begin(9600);
  pinMode(BOUTON, INPUT_PULLUP);
  pinMode(RELAIS, OUTPUT);
  pinMode(LED, OUTPUT);
  dht.begin();
  if (!ecran.begin(SSD1306_SWITCHCAPVCC, 0x3C)) Serial.println("Écran introuvable");
}

void loop() {
  // Chaque appui sur S1 change l'état de la lampe
  int bouton = digitalRead(BOUTON);
  if (bouton_avant == HIGH && bouton == LOW) {
    lampe = !lampe;
    Serial.println(lampe ? "Lampe allumée" : "Lampe éteinte");
    delay(30);   // fin des rebonds
  }
  bouton_avant = bouton;
  digitalWrite(RELAIS, lampe ? HIGH : LOW);

  // Une mesure toutes les 2 secondes : un DHT22 ne va pas plus vite
  if (millis() - heure_mesure >= 2000) {
    heure_mesure = millis();
    float t = dht.readTemperature();
    float h = dht.readHumidity();
    if (isnan(t) || isnan(h)) Serial.println("Capteur : pas de réponse");
    else {
      temperature = t;
      humidite = h;
      Serial.print(temperature, 1); Serial.print(" °C   ");
      Serial.print(humidite, 0); Serial.println(" %");
    }
  }

  // Alerte : réglage de 0 à 50 °C
  int alerte = map(analogRead(REGLAGE), 0, 1023, 0, 50);
  digitalWrite(LED, temperature > alerte ? HIGH : LOW);

  // L'écran est redessiné quatre fois par seconde
  if (millis() - heure_ecran >= 250) {
    heure_ecran = millis();
    ecran.clearDisplay();
    ecran.setTextColor(SSD1306_WHITE);
    ecran.setTextSize(2);
    ecran.setCursor(0, 0);
    ecran.print(temperature, 1); ecran.print(" C");
    ecran.setTextSize(1);
    ecran.setCursor(0, 24);
    ecran.print("Humidite : "); ecran.print(humidite, 0); ecran.print(" %");
    ecran.setCursor(0, 38);
    ecran.print("Alerte a : "); ecran.print(alerte); ecran.print(" C");
    ecran.setCursor(0, 52);
    ecran.print(lampe ? "Lampe allumee" : "Lampe eteinte");
    ecran.display();
  }
}
`);

/** ESP32-C3 : deux moteurs et un capteur de distance. */
export const robotSketch = () => sketch(`
// Petit robot à deux moteurs, qui s'écarte des obstacles.
// S2 : départ, puis arrêt.

#include <Wire.h>
#include <VL53L0X.h>

const int DEPART = 10;                          // S2, relié à GND
const int GAUCHE_AVANT = 4, GAUCHE_ARRIERE = 3;   // moteur M1
const int DROITE_AVANT = 1, DROITE_ARRIERE = 0;   // moteur M2
const int VITESSE = 200;                        // de 0 à 255
const int OBSTACLE = 250;                       // distance en mm

VL53L0X laser;

enum Etat { ARRET, AVANCE, RECULE, TOURNE };
Etat etat = ARRET;
unsigned long depuis = 0;     // début de l'état en cours
int distance = 0;
int bouton_avant = HIGH;

void setup() {
  Serial.begin(115200);
  pinMode(DEPART, INPUT_PULLUP);
  pinMode(GAUCHE_AVANT, OUTPUT);
  pinMode(GAUCHE_ARRIERE, OUTPUT);
  pinMode(DROITE_AVANT, OUTPUT);
  pinMode(DROITE_ARRIERE, OUTPUT);
  Wire.begin(8, 9);   // SDA, SCL
  laser.setTimeout(500);
  if (!laser.init()) Serial.println("Capteur de distance introuvable");
  laser.startContinuous();
}

void loop() {
  int bouton = digitalRead(DEPART);
  if (bouton_avant == HIGH && bouton == LOW) {
    passer(etat == ARRET ? AVANCE : ARRET);
    delay(30);   // fin des rebonds
  }
  bouton_avant = bouton;

  distance = laser.readRangeContinuousMillimeters();

  switch (etat) {
    case ARRET:
      moteurs(0, 0);
      break;
    case AVANCE:
      moteurs(VITESSE, VITESSE);
      if (distance < OBSTACLE) passer(RECULE);
      break;
    case RECULE:
      moteurs(-VITESSE, -VITESSE);
      if (millis() - depuis > 800) passer(TOURNE);
      break;
    case TOURNE:
      moteurs(VITESSE, -VITESSE);
      if (millis() - depuis > 600) passer(AVANCE);
      break;
  }
}

void passer(Etat e) {
  const char *noms[] = {"Arrêt", "Avance", "Recule", "Tourne"};
  etat = e;
  depuis = millis();
  Serial.print(noms[e]); Serial.print(", obstacle à "); Serial.print(distance); Serial.println(" mm");
}

// Vitesses de -255 (marche arrière) à 255 (marche avant)
void moteurs(int gauche, int droite) {
  analogWrite(GAUCHE_AVANT, gauche > 0 ? gauche : 0);
  analogWrite(GAUCHE_ARRIERE, gauche < 0 ? -gauche : 0);
  analogWrite(DROITE_AVANT, droite > 0 ? droite : 0);
  analogWrite(DROITE_ARRIERE, droite < 0 ? -droite : 0);
}
`);

/** Carrefour : deux feux tricolores et un bouton pour les piétons, sur une carte UNO. */
export function crossroads(): Project {
  const b = new Builder('Carrefour à feux');
  b.folio('Carte et feux');
  const gnd = (x: number, y: number) => b.s('pot-gnd', x, y, ''), a = b.s('mcu-uno', 380, 160, 'A1');
  const h1 = b.s('el-feu', 820, 260, 'H1', { label: 'Voie A' }), h2 = b.s('el-feu', 820, 400, 'H2', { label: 'Voie B' }), s1 = b.s('el-tact', 700, 540, 'S1', { label: 'Piéton' });
  for (let i = 0; i < 3; i++) b.w((['rouge', 'jaune', 'vert'] as const)[i], [a, 18 + i], [h1, i]).w((['rouge', 'jaune', 'vert'] as const)[i], [a, 24 + i], [h2, i]);
  b.w('noir', [h1, 3], [gnd(780, 340), 0], [780, 320]).w('noir', [h2, 3], [gnd(780, 480), 0], [780, 460]).w('noir', [a, 5], [gnd(340, 360), 0], [340, 340]);
  b.w('bleu', [a, 28], [s1, 0], [700, 480]).w('noir', [s1, 2], [gnd(700, 620), 0]);
  b.p.progs = sketch(`
// Carrefour à deux voies, avec un bouton pour les piétons.

const int FEU_A[] = {12, 11, 10};   // H1 : rouge, orange, vert
const int FEU_B[] = {6, 5, 4};      // H2 : rouge, orange, vert
const int PIETON = 2;               // S1, relié à GND

const int ROUGE = 0, ORANGE = 1, VERT = 2;

// Une phase : les deux feux, et sa durée en millisecondes
struct Phase { int a; int b; unsigned long duree; };
const Phase CYCLE[] = {
  {VERT, ROUGE, 8000},
  {ORANGE, ROUGE, 3000},
  {ROUGE, ROUGE, 1000},
  {ROUGE, VERT, 8000},
  {ROUGE, ORANGE, 3000},
  {ROUGE, ROUGE, 1000},
};
const int PHASES = sizeof(CYCLE) / sizeof(CYCLE[0]);

int phase = 0;
unsigned long debut = 0;   // début de la phase
bool demande = false;      // un piéton attend

void setup() {
  Serial.begin(9600);
  for (int i = 0; i < 3; i++) {
    pinMode(FEU_A[i], OUTPUT);
    pinMode(FEU_B[i], OUTPUT);
  }
  pinMode(PIETON, INPUT_PULLUP);
}

void loop() {
  montrer(FEU_A, CYCLE[phase].a);
  montrer(FEU_B, CYCLE[phase].b);

  if (digitalRead(PIETON) == LOW && !demande) {
    demande = true;
    Serial.println("Demande de passage");
  }

  // Une demande raccourcit le vert, qui dure au moins 2 secondes
  bool vert = CYCLE[phase].a == VERT || CYCLE[phase].b == VERT;
  unsigned long duree = vert && demande ? 2000 : CYCLE[phase].duree;
  if (millis() - debut >= duree) {
    if (vert) demande = false;
    phase = (phase + 1) % PHASES;
    debut = millis();
    Serial.print("Phase "); Serial.println(phase + 1);
  }
}

// Allume une seule couleur d'un feu
void montrer(const int feu[], int couleur) {
  for (int i = 0; i < 3; i++) digitalWrite(feu[i], i == couleur ? HIGH : LOW);
}
`);
  return b.p;
}
