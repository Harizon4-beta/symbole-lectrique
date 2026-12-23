/**
 * Module de sécurité : deux relais internes K1 et K2, chacun tenu par sa voie, lancés ensemble par la boucle de départ.
 * Le récepteur d'une barrière immatérielle suit la même logique : ses deux sorties sont tenues par le faisceau.
 */
export interface Guard {
  k1: boolean; k2: boolean;
  /** Boucles de départ fermées au pas précédent. */
  was: (boolean | undefined)[];
  /** Ce qui empêche les sorties de se fermer, en quelques mots. */
  note: string;
}
export const newGuard = (): Guard => ({ k1: false, k2: false, was: [], note: '' });
export const isOn = (g: Guard) => g.k1 && g.k2;

/** Départ dès que la boucle est fermée, à l'instant où elle se ferme, ou quand le bouton est relâché. */
export type Go = 'now' | 'press' | 'release';
export interface Seen {
  /** Appareil sous tension, réglage valable. */
  ok: boolean;
  /** Voies fermées. */
  ch: boolean[];
  loops: { closed: boolean; go: Go }[];
}

/** Avance d'un pas ; vrai si un relais a bougé. */
export function advance(g: Guard, s: Seen): boolean {
  const { k1, k2, was } = g, [a = true, b = true] = s.ch;
  const go = s.loops.some((l, i) => (l.go === 'now' ? l.closed : l.go === 'press' ? l.closed && was[i] === false : !l.closed && was[i] === true));
  g.was = s.loops.map((l) => l.closed);
  if (!s.ok || !a) g.k1 = false;
  if (!s.ok || !b) g.k2 = false;
  // Les deux relais doivent être retombés pour repartir : une voie restée fermée interdit le réarmement.
  if (s.ok && a && b && go && !k1 && !k2) g.k1 = g.k2 = true;
  return g.k1 !== k1 || g.k2 !== k2;
}
