import { LIB_BY_ID } from '../symbols/library';

/**
 * Catalogue par marque : références, calibres et encombrements (largeur × hauteur × profondeur, en mm) relevés dans les catalogues
 * et les fiches des fabricants. `near` : cotes indicatives ; `guess` : référence formée d'après le code de la gamme, à vérifier.
 */
export type Brand = 'schneider' | 'legrand' | 'festo' | 'rexroth' | 'siemens';
export const BRANDS: Record<Brand, string> = { schneider: 'Schneider Electric', legrand: 'Legrand', festo: 'Festo', rexroth: 'Bosch Rexroth', siemens: 'Siemens' };

/** Pose : sur rail, sur la platine, en façade (perçage Ø 22), sur une carte d'essai, ou hors du coffret. */
export type Mount = 'din' | 'plate' | 'door' | 'board' | 'field';
export type Color = 'rouge' | 'vert' | 'jaune' | 'bleu' | 'blanc' | 'orange' | 'noir' | 'gris';
/** Forme dessinée dans la vue 3D. */
export type Look =
  | 'mcb' | 'rccb' | 'fuse' | 'spd' | 'modul' | 'meter' | 'gv' | 'gvp' | 'contactor' | 'overload' | 'drive' | 'soft' | 'transfo' | 'psu' | 'switch' | 'relay' | 'slim' | 'plc' | 'ssr' | 'term'
  | 'push' | 'mush' | 'sel' | 'key' | 'lamp' | 'hmi' | 'dial'
  | 'motor' | 'pump' | 'fan' | 'limit' | 'm18' | 'photo' | 'press' | 'probe' | 'curtain' | 'safety' | 'rope' | 'pedal' | 'beacon' | 'tower' | 'horn' | 'bell' | 'wall' | 'sock' | 'light' | 'tube' | 'coil' | 'heater' | 'case' | 'panel'
  | 'vuvg' | 'pilot' | 'frl' | 'gauge' | 'cyl' | 'rodless' | 'grip' | 'rotary' | 'cup' | 'eject' | 'manual' | 'throttle' | 'ng6' | 'cart' | 'hpu' | 'tank' | 'acc' | 'comp' | 'hose' | 'pcb' | 'part' | 'bar';

/** Tension d'alimentation ou de commande admise : de, à, continue, alternative ou les deux. */
export type Volts = [from: number, to: number, kind: 'ac' | 'dc' | 'uc'];
export interface Extra { ref: string; name: string; qty?: number; brand?: Brand; /** repères des appareils qu'il relie, quand il y en a plusieurs */ tags?: string[] }
export interface Product {
  ref: string; brand?: Brand; range: string; name: string;
  w: number; h: number; d: number; mount: Mount; look: Look;
  /** Choix à faire dans la gamme : calibre, courbe, tension… */
  opts: [name: string, value: string][];
  /** Valeur à inscrire sur le schéma. */
  value?: string;
  /** Calibre en ampères, plage de réglage, puissance du moteur (kW) ou du transformateur (VA), sensibilité (mA), courbe, tension de sortie. */
  a?: number; lo?: number; hi?: number; kw?: number; va?: number; ma?: number; curve?: string; out?: number;
  /** Section du conducteur (mm²), alésage et course du vérin, nombre de contacts. */
  mm2?: number; bore?: number; stroke?: number; co?: number;
  u?: Volts; col?: Color;
  /** Puissance dissipée au calibre, en watts. */
  loss?: number;
  /** Pôles, modules ou voies : pour le dessin. */
  n?: number;
  /** Dégagements à respecter : au-dessus et au-dessous, puis de chaque côté. */
  gap?: [number, number];
  /** Accessoires indispensables : embase, commande sur porte… */
  plus?: Extra[];
  near?: boolean; guess?: boolean;
}
export interface Family { id: string; brand?: Brand; range: string; defs: string[]; make: (def: string) => Product[] }

export type Part = Partial<Product> & Pick<Product, 'ref' | 'name' | 'w' | 'h' | 'd'>;
export const FAMILIES: Family[] = [];
/** Ajoute une gamme : `mount` et `look` valent pour tous ses articles, sauf avis contraire. */
export function range(id: string, brand: Brand | undefined, name: string, defs: string, mount: Mount, look: Look, make: (def: string) => Part[]) {
  const memo = new Map<string, Product[]>();
  FAMILIES.push({ id, brand, range: name, defs: defs.trim().split(/\s+/), make: (def) => { let l = memo.get(def); if (!l) { l = make(def).map((x) => ({ mount, look, opts: [], ...x, brand, range: name })); memo.set(def, l); } return l; } });
}
export const num = (s: string) => Number(s.replace(',', '.'));
export const fr = (x: number) => String(Math.round(x * 100) / 100).replace('.', ',');
/** Table compacte : lignes séparées par « | », colonnes par des espaces. */
export const rows = (s: string) => s.trim().split(/\s*\|\s*/).map((r) => r.split(/\s+/));
export const volt = (u: number, k: string) => `${u} V ${k === 'dc' ? 'DC' : k === 'ac' ? 'AC' : 'AC/DC'}`;
/** Bobines : code, tension, nature. La première est proposée quand la tension n'est pas connue. */
type CoilRow = [code: string, u: number, k: 'ac' | 'dc' | 'uc'];
const coils = (s: string): CoilRow[] => rows(s).map(([c, u, k]) => [c, Number(u), k as 'ac']);
/** Une bobine de contacteur accepte 0,85 à 1,1 fois sa tension. */
const band = (u: number, k: 'ac' | 'dc' | 'uc'): Volts => [u * 0.85, u * 1.1, k];
const POLES: Record<string, number> = { 'q-mt1': 1, 'q-mt1n': 5, 'q-mt2': 2, 'q-mt3': 3, 'q-mt4': 4, 'q-id2': 2, 'q-id4': 4, 'q-dd2': 2, 'q-dd4': 4 };
const poleName = (n: number) => (n === 5 ? '1P+N' : `${n}P`);
/** Pertes d'un pôle de disjoncteur modulaire à son calibre, courbe C (fiche Legrand DX³). */
const POLE_W: Record<number, number> = { 1: 1.6, 2: 2, 3: 1.3, 4: 1.2, 6: 1.1, 10: 1.8, 16: 2, 20: 2.2, 25: 2.7, 32: 3.2, 40: 4, 50: 4.5, 63: 5.5 };

// ————— Schneider Electric : protection et sectionnement —————
range('ic60', 'schneider', 'Acti9 iC60N', 'q-mt1 q-mt1n q-mt2 q-mt3 q-mt4', 'din', 'mcb', (def) => {
  const p = POLES[def], uni = p === 5, code = uni ? { C: '776', D: '756' } : { C: `74${p}`, D: `75${p}`, B: `73${p}` };
  return Object.entries(code).flatMap(([c, k]) => (uni ? [2, 4, 6, 10, 16, 20, 25, 32, 40] : [1, 2, 4, 6, 10, 16, 20, 25, 32, 40, 50, 63]).map((a) => ({
    ref: `A9F${k}${String(a).padStart(2, '0')}`, name: `Disjoncteur ${poleName(p)} ${a} A courbe ${c}`, w: uni ? 36 : 18 * p, h: 85, d: 78.5, a, curve: c, n: uni ? 2 : p, value: `${a} A courbe ${c}`, loss: POLE_W[a] * (uni ? 1 : Math.min(3, p)),
    opts: [['Courbe', c], ['Calibre', `${a} A`]] as [string, string][],
  })));
});
range('iid', 'schneider', 'Acti9 iID', 'q-id2 q-id4', 'din', 'rccb', (def) => (['1 AC 30', '2 A 30', '14 AC 300'].flatMap((t) => { const [k, ty, ma] = t.split(' '), p = POLES[def]; return [25, 40, 63].map((a) => ({
  ref: `A9R${k.length > 1 ? k : k + '1'}${p}${a}`, name: `Interrupteur différentiel ${p}P ${a} A ${ma} mA type ${ty}`, w: 18 * p, h: 91, d: 73.5, near: true, guess: ma === '300', a, ma: Number(ma), curve: `type ${ty}`, n: p, value: `${a} A ${ma} mA type ${ty}`, loss: a / 16,
  opts: [['Type', ty], ['Sensibilité', `${ma} mA`], ['Calibre', `${a} A`]] as [string, string][],
})); })));
range('ic60h-rcbo', 'schneider', 'Acti9 iC60H différentiel', 'q-dd2', 'din', 'rccb', () => [6, 10, 16, 20, 25, 32, 40].map((a) => ({ ref: `A9D118${String(a).padStart(2, '0')}`, name: `Disjoncteur différentiel 1P+N ${a} A courbe C 30 mA type A`, w: 18, h: 115, d: 78.5, near: true, a, ma: 30, curve: 'C', n: 1, value: `${a} A 30 mA type A`, loss: POLE_W[a], opts: [['Calibre', `${a} A`]] })));
range('ic60-vigi', 'schneider', 'Acti9 iC60N + Vigi', 'q-dd4', 'din', 'rccb', () => [6, 10, 16, 20, 25, 32, 40, 50, 63].map((a) => ({
  ref: `A9F744${String(a).padStart(2, '0')}`, name: `Disjoncteur 4P ${a} A courbe C et bloc différentiel 30 mA type A`, w: 126, h: 91, d: 78.5, a, ma: 30, curve: 'C', n: 4, value: `${a} A 30 mA type A`, loss: POLE_W[a] * 3, opts: [['Calibre', `${a} A`]],
  plus: [{ ref: a <= 25 ? 'A9V51425' : 'A9V51463', name: `Bloc différentiel Vigi iC60 4P ${a <= 25 ? 25 : 63} A 30 mA type A` }],
})));
const GV = '01 0.1 0.16|02 0.16 0.25|03 0.25 0.4|04 0.4 0.63|05 0.63 1|06 1 1.6|07 1.6 2.5|08 2.5 4|10 4 6.3|14 6 10|16 9 14|20 13 18|21 17 23|22 20 25|32 24 32';
const span = (lo: number, hi: number) => `${fr(lo)} à ${fr(hi)} A`;
const motorCb = (pre: string, table: string, w: number, h: number, d: number, more: (hi: number) => Partial<Product> = () => ({})) => rows(table).map(([c, l, x]) => { const lo = Number(l), hi = Number(x); return { ref: pre + c, name: `Disjoncteur-moteur magnéto-thermique ${span(lo, hi)}`, w, h, d, lo, hi, n: 3, value: span(lo, hi), gap: [40, 0] as [number, number], loss: 7, opts: [['Réglage', span(lo, hi)]] as [string, string][], ...more(hi) }; });
range('gv2me', 'schneider', 'TeSys GV2ME', 'q-gv', 'din', 'gvp', () => motorCb('GV2ME', GV, 44.5, 89, 78.2));
range('gv2p', 'schneider', 'TeSys GV2P', 'q-gv', 'din', 'gv', () => motorCb('GV2P', GV, 44.5, 89, 97));
range('gv3p', 'schneider', 'TeSys GV3P', 'q-gv', 'din', 'gv', () => motorCb('GV3P', '13 9 13|18 12 18|25 17 25|32 23 32|40 30 40|50 37 50|65 48 65', 55, 132, 136, () => ({ gap: [40, 9], loss: 12 })));
range('gv2l', 'schneider', 'TeSys GV2L', 'q-mag3', 'din', 'gv', () => [...rows('03 0.4|04 0.63|05 1|06 1.6|07 2.5|08 4|10 6.3|14 10|16 14|20 18|22 25|32 32').map(([c, a]) => ['GV2L' + c, a, 44.5, 89, 97] as const), ...rows('40 40|50 50|65 65').map(([c, a]) => ['GV3L' + c, a, 55, 132, 136] as const)]
  .map(([ref, x, w, h, d]) => { const a = Number(x); return { ref, name: `Disjoncteur-moteur magnétique ${fr(a)} A`, w, h, d, a, n: 3, value: `${fr(a)} A`, gap: [40, w > 50 ? 9 : 0] as [number, number], loss: 5, opts: [['Calibre', `${fr(a)} A`]] as [string, string][] }; }));
/** Interrupteurs-sectionneurs montés au fond, avec axe et poignée rouge sur plastron jaune en façade. */
const VARIO = '0 25 60 74 60|1 32 60 74 60|2 40 60 74 60|3 63 60 83 65|4 80 60 83 65|5 125 90 125 90|6 175 90 125 90';
range('vario', 'schneider', 'TeSys Vario', 'q-is3 q-s3 q-is4', 'din', 'switch', (def) => rows(VARIO).map(([c, x, w, h, d]) => { const a = Number(x), four = def === 'q-is4'; return {
  ref: `VCCF${c}`, name: `Interrupteur-sectionneur ${four ? '3P + pôle neutre' : '3P'} ${a} A, poignée cadenassable rouge sur porte`, w: Number(w) + (four ? 14 : 0), h: Number(h), d: Number(d), near: four, a, n: four ? 4 : 3, value: `${a} A`, loss: a / 12, opts: [['Calibre', `${a} A`]] as [string, string][],
  ...(four ? { plus: [{ ref: '', name: 'Pôle neutre additionnel pour Vario' }] } : {}),
}; }));
range('ls1', 'schneider', 'TeSys LS1D, GK1', 'q-sf3', 'din', 'fuse', () => [{ ref: 'LS1D32', a: 32, w: 45, h: 89, d: 90, t: '10 × 38' }, { ref: 'GK1EK', a: 50, w: 88, h: 115, d: 98, t: '14 × 51', near: true }].map(({ t, ...x }) => ({ ...x, name: `Sectionneur porte-fusibles 3P ${x.a} A, fusibles ${t}`, n: 3, value: `${x.a} A`, loss: x.a / 4, opts: [['Calibre', `${x.a} A (${t})`]], plus: [{ ref: '', name: `Cartouches ${t} aM, au calibre du moteur`, qty: 3 }] })));
range('df', 'schneider', 'TeSys DF', 'f-1 f-pf f-3', 'din', 'fuse', (def) => (def === 'f-3' ? '103 32 52.5 83 64 10×38|143C 50 78.75 107 76.5 14×51|223C 125 105 126.5 76.5 22×58' : '101 32 17.5 83 64 10×38|141 50 26 107 76.5 14×51|221 125 35 126.5 76.5 22×58').split('|').map((r) => { const [c, a, w, h, d, t] = r.split(' '), n = def === 'f-3' ? 3 : 1; return {
  ref: `DF${c}`, name: `Porte-fusible ${n}P ${t.replace('×', ' × ')}`, w: Number(w), h: Number(h), d: Number(d), a: Number(a), n, loss: 3 * n, opts: [['Taille', `${t.replace('×', ' × ')} (${a} A maxi)`]] as [string, string][], plus: [{ ref: '', name: `Cartouche ${t.replace('×', ' × ')}, au calibre voulu`, qty: n }],
}; }));
range('iprd', 'schneider', 'Acti9 iPRD', 'f-pa', 'din', 'spd', () => [['A9L40600', '3P+N', 40, 4], ['A9L40500', '1P+N', 40, 2], ['A9L08601', '3P+N', 8, 4]].map(([ref, p, ka, n]) => ({ ref: String(ref), name: `Parafoudre type 2 ${p}, ${ka} kA`, w: 18 * Number(n), h: 85, d: 69, near: true, n: Number(n), value: `Type 2, ${ka} kA`, opts: [['Modèle', `${p} ${ka} kA`]] })));

// ————— Schneider Electric : contacteurs, relais thermiques, démarrage —————
const TESYS = coils('BD 24 dc|B7 24 ac|P7 230 ac|F7 110 ac|E7 48 ac|V7 400 ac|JD 12 dc|ED 48 dc|FD 110 dc');
const withCoil = (list: CoilRow[], f: (code: string, u: number, k: 'ac' | 'dc' | 'uc') => Part) => list.map(([c, u, k]) => { const x = f(c, u, k); return { ...x, u: band(u, k), name: `${x.name}, bobine ${volt(u, k)}`, opts: [...(x.opts ?? []), ['Bobine', volt(u, k)] as [string, string]] }; });
const LC1D = '09 9 4 45 77 86 95 0.2|12 12 5.5 45 77 86 95 0.36|18 18 7.5 45 77 86 95 0.8|25 25 11 45 85 92 101 1.25|32 32 15 45 85 92 101 2|38 38 18.5 45 85 92 101 3|40A 40 18.5 55 122 120 120 2.4|50A 50 22 55 122 120 120 3.7|65A 65 30 55 122 120 120 4.2|80 80 37 85 127 130 186 5.1|95 95 45 85 127 130 186 7.2|115 115 55 120 158 136 136 7.7|150 150 75 120 158 136 136 13.5';
const lc1d = (tail: Extra[] = [], what = 'Contacteur 3P') => rows(LC1D).flatMap(([c, a, kw, w, h, d, dc, ow]) => withCoil(TESYS, (code, _u, k) => ({
  ref: `LC1D${c}${code}`, name: `${what} ${a} A AC-3 (${fr(Number(kw))} kW à 400 V)`, w: Number(w), h: Number(h), d: Number(k === 'dc' ? dc : d), a: Number(a), kw: Number(kw), n: 3, co: 2, value: `${a} A`, loss: Number(ow) * 3 + (k === 'dc' ? 5.4 : 3), opts: [['Calibre', `${a} A`]], ...(tail.length ? { plus: tail } : {}),
})));
range('lc1d', 'schneider', 'TeSys D', 'km-coil km-3p km-full', 'din', 'contactor', () => lc1d());
range('lc1k', 'schneider', 'TeSys K', 'km-coil km-3p km-full', 'din', 'contactor', () => rows('0610 6 2.2|0910 9 4|1210 12 5.5|1610 16 7.5').flatMap(([c, a, kw]) => withCoil(coils('B7 24 ac|P7 230 ac|F7 110 ac|E7 48 ac|V7 400 ac'), (code) => ({
  ref: `LC1K${c}${code}`, name: `Mini-contacteur 3P ${a} A AC-3 (${fr(Number(kw))} kW à 400 V)`, w: 45, h: 58, d: 57, a: Number(a), kw: Number(kw), n: 3, co: 1, value: `${a} A`, loss: 4, opts: [['Calibre', `${a} A`]],
}))));
range('lc1d-lad6k', 'schneider', 'TeSys D à accrochage', 'k-mech', 'din', 'contactor', () => lc1d([{ ref: 'LAD6K10•', name: 'Bloc d’accrochage mécanique (compléter par le code de la tension)' }], 'Contacteur à accrochage 3P'));
range('lc1dt', 'schneider', 'TeSys D 4 pôles', 'km-4p', 'din', 'contactor', () => rows('T20 20 45 85 92|T25 25 45 85 92|T32 32 45 91 99|T40 40 45 91 99|T60A 60 70 122 120|T80A 80 70 122 120').flatMap(([c, a, w, h, d]) => withCoil(TESYS, (code, _u, k) => ({
  ref: `LC1D${c}${code}`, name: `Contacteur 4P ${a} A AC-1`, w: Number(w), h: Number(h), d: Number(d) + (k === 'dc' ? 9 : 0), a: Number(a), n: 4, co: 2, value: `${a} A AC-1`, loss: Number(a) / 5 + (k === 'dc' ? 5.4 : 3), opts: [['Calibre', `${a} A`]],
}))));
range('ict', 'schneider', 'Acti9 iCT', 'km-2p km-4p km-1p', 'din', 'modul', (def) => (def === 'km-4p' ? 'A9C20834 25 4 36|A9C20844 40 4 54|A9C20884 100 4 108' : def === 'km-2p' ? 'A9C20732 25 2 18|A9C20842 40 2 36' : 'GC1610M5 16 1 18|GC2510M5 25 1 18').split('|').map((r) => { const [ref, a, n, w] = r.split(' '); return {
  ref, name: `Contacteur modulaire ${n}P ${a} A, bobine 230 V AC`, w: Number(w), h: 85, d: 68, near: ref === 'A9C20884', a: Number(a), n: Number(n), u: band(230, 'ac'), value: `${a} A`, loss: Number(a) / 16 + 1.5, opts: [['Calibre', `${a} A`]] as [string, string][],
}; }));
const LRD = '01 0.1 0.16|02 0.16 0.25|03 0.25 0.4|04 0.4 0.63|05 0.63 1|06 1 1.6|07 1.6 2.5|08 2.5 4|10 4 6|12 5.5 8|14 7 10|16 9 13|21 12 18|22 16 24|32 23 32|35 30 38';
const thermal = (pre: string, table: string, w: number, h: number, d: number) => rows(table).map(([c, l, x]) => { const lo = Number(l), hi = Number(x); return { ref: pre + c, name: `Relais thermique 3P ${span(lo, hi)}`, w, h, d, lo, hi, n: 3, value: span(lo, hi), loss: 6, opts: [['Réglage', span(lo, hi)]] as [string, string][] }; });
range('lrd', 'schneider', 'TeSys LRD', 'f-th3', 'din', 'overload', () => [...thermal('LRD', LRD, 45, 66, 70), ...thermal('LRD', '340 30 40|350 37 50|365 48 65', 55, 75, 123), ...thermal('LRD', '3363 63 80|3365 80 104', 75, 109, 113).map((x) => ({ ...x, near: true }))]);
/** Variateurs : référence, kW, largeur, hauteur, profondeur, pertes. */
const drives = (table: string, net: string) => rows(table).map(([ref, k, w, h, d, l]) => { const kw = Number(k); return { ref, name: `Variateur ${fr(kw)} kW, réseau ${net}`, w: Number(w), h: Number(h), d: Number(d), kw, value: `${fr(kw)} kW`, loss: Number(l), gap: [50, 0] as [number, number], u: (net.startsWith('230') ? [200, 240, 'ac'] : [380, 500, 'ac']) as Volts, opts: [['Réseau', net], ['Moteur', `${fr(kw)} kW`]] as [string, string][] }; });
range('atv320', 'schneider', 'Altivar Machine ATV320', 'u-var', 'plate', 'drive', () => [
  ...drives('ATV320U04N4C 0.37 105 143 158 23|ATV320U06N4C 0.55 105 143 158 27|ATV320U07N4C 0.75 105 143 158 32|ATV320U11N4C 1.1 105 143 158 40|ATV320U15N4C 1.5 105 143 158 56|ATV320U22N4C 2.2 140 184 158 74|ATV320U30N4C 3 140 184 158 93|ATV320U40N4C 4 140 184 158 111|ATV320U55N4B 5.5 150 232 232 195|ATV320U75N4B 7.5 150 232 232 229|ATV320D11N4B 11 180 330 232 370|ATV320D15N4B 15 180 330 232 452', '400 V triphasé'),
  ...drives('ATV320U02M2C 0.18 72 143 109 17|ATV320U04M2C 0.37 72 143 128 30|ATV320U06M2C 0.55 72 143 138 33|ATV320U07M2C 0.75 72 143 138 45|ATV320U11M2C 1.1 105 142 158 61|ATV320U15M2C 1.5 105 142 158 76|ATV320U22M2C 2.2 105 142 158 99', '230 V monophasé'),
]);
range('atv12', 'schneider', 'Altivar ATV12', 'u-var', 'plate', 'drive', () => drives('ATV12H018M2 0.18 72 143 102 18|ATV12H037M2 0.37 72 143 121 27|ATV12H055M2 0.55 72 143 131 34|ATV12H075M2 0.75 72 143 131 44|ATV12HU15M2 1.5 105 142 156 72|ATV12HU22M2 2.2 105 142 156 93', '230 V monophasé'));
range('ats01', 'schneider', 'Altistart 01', 'u-soft', 'din', 'soft', () => rows('ATS01N206LT 6 2.2 124 2|ATS01N209LT 9 4 124 2|ATS01N212LT 12 5.5 124 2|ATS01N222QN 22 11 154 3|ATS01N232QN 32 15 154 3').map(([ref, a, k, h, l]) => ({ ref, name: `Démarreur-ralentisseur progressif ${a} A (${fr(Number(k))} kW à 400 V)`, w: 45, h: Number(h), d: 131, a: Number(a), kw: Number(k), value: `${fr(Number(k))} kW`, loss: Number(l), gap: [50, 0], opts: [['Calibre', `${a} A`]] })));
range('ssm1', 'schneider', 'Zelio SSM1', 'k-ssr', 'din', 'ssr', () => rows('SSM1A16BD 6 24 dc|SSM1A112BD 12 24 dc|SSM1A16P7 6 230 ac|SSM1A112P7 12 230 ac').map(([ref, a, u, k]) => ({ ref, name: `Relais statique monophasé ${a} A, commande ${volt(Number(u), k)}`, w: a === '6' ? 12 : 18, h: 76, d: 95, near: true, a: Number(a), u: band(Number(u), k as 'ac'), value: `${a} A`, loss: Number(a) * 1.2, opts: [['Calibre', `${a} A`], ['Commande', volt(Number(u), k)]] })));

// ————— Schneider Electric : relais, temporisations, alimentations, bornes —————
const RXM = coils('BD 24 dc|B7 24 ac|P7 230 ac|JD 12 dc|ED 48 dc|FD 110 dc|E7 48 ac|F7 120 ac');
range('rxm', 'schneider', 'Harmony RXM', 'ka-coil ka-full k-co', 'din', 'relay', () => rows('4 6 114|3 10 111|2 12 108').flatMap(([co, a, s]) => withCoil(RXM, (code) => ({
  ref: `RXM${co}AB2${code}`, name: `Relais embrochable ${co} OF ${a} A`, w: 27, h: 80, d: 78, near: true, co: Number(co), a: Number(a), loss: 1.2, opts: [['Contacts', `${co} OF ${a} A`]], plus: [{ ref: `RXZE2S${s}M`, name: `Embase à contacts séparés pour relais ${co} OF` }],
}))));
range('rsb', 'schneider', 'Harmony RSB', 'ka-coil ka-full k-co', 'din', 'relay', () => rows('2A080 2 8 RSZE1S48M|1A160 1 16 RSZE1S48M|1A120 1 12 RSZE1S35M').flatMap(([c, co, a, s]) => withCoil(coils('BD 24 dc|B7 24 ac|P7 230 ac'), (code) => ({
  ref: `RSB${c}${code}`, name: `Relais d’interface ${co} OF ${a} A`, w: 15.8, h: 78, d: 72, near: true, co: Number(co), a: Number(a), loss: 0.8, opts: [['Contacts', `${co} OF ${a} A`]], plus: [{ ref: s, name: 'Embase pour relais RSB' }],
}))));
range('cad', 'schneider', 'TeSys CAD', 'ka-coil', 'din', 'contactor', () => rows('32 3 2|50 5 0').flatMap(([c, no, nc]) => withCoil(TESYS, (code, _u, k) => ({ ref: `CAD${c}${code}`, name: `Contacteur auxiliaire ${no} NO${nc === '0' ? '' : ` + ${nc} NC`}`, w: 45, h: 77, d: k === 'dc' ? 95 : 86, n: 3, co: 5, loss: k === 'dc' ? 5.4 : 3, opts: [['Contacts', `${no} NO${nc === '0' ? '' : ` + ${nc} NC`}`]] }))));
const RE17: Record<string, [string, string]> = { 'kt-on': ['RE17RAMU', 'au travail'], 'kt-off': ['RE17RCMU', 'au repos'], 'ka-blink': ['RE17RLMU', 'clignotant'] };
range('re17', 'schneider', 'Harmony RE17', 'kt-on kt-off ka-blink', 'din', 'modul', (def) => [[...RE17[def], '1 fonction'], ['RE17RMMU', 'multifonction', 'multifonction']].map(([ref, f, o]) => ({ ref, name: `Relais temporisé ${f} 1 OF, 24 à 240 V AC/DC`, w: 17.5, h: 90, d: 72, near: true, co: 1, u: [20, 264, 'uc'], loss: 1.5, opts: [['Modèle', o]] })));
range('itl', 'schneider', 'Acti9 iTL', 'k-latch t-tl', 'din', 'modul', () => rows('A9C30811 1|A9C30812 2').map(([ref, n]) => ({ ref, name: `Télérupteur ${n}P 16 A, bobine 230 V AC`, w: 18, h: 84, d: 60, a: 16, n: Number(n), co: Number(n), u: band(230, 'ac'), loss: 1.5, opts: [['Pôles', `${n}P`]] })));
range('min', 'schneider', 'Acti9 MIN', 't-min', 'din', 'modul', () => [{ ref: 'CCT15232', name: 'Minuterie MINs 16 A, 0,5 à 20 min', w: 18, h: 85, d: 66, near: true, a: 16, u: band(230, 'ac'), loss: 1 }]);
range('ih', 'schneider', 'Acti9 IH', 't-clock', 'din', 'meter', () => [['CCT15854', 'IHP 1C digital hebdomadaire', 18], ['CCT15365', 'IH 24 h avec réserve de marche', 54], ['CCT15367', 'IH 7 jours avec réserve de marche', 54]].map(([ref, s, w]) => ({ ref: String(ref), name: `Interrupteur horaire ${s}`, w: Number(w), h: 85, d: 66, near: true, a: 16, u: band(230, 'ac'), loss: 1, opts: [['Modèle', String(s)]] })));
range('gy', 'schneider', 'TeSys GY', 't-jn', 'din', 'modul', () => rows('GY2520M5 2 18|GY2540M5 4 36').map(([ref, n, w]) => ({ ref, name: `Contacteur jour/nuit ${n}P 25 A, bobine 230 V AC`, w: Number(w), h: 85, d: 68, a: 25, n: Number(n), u: band(230, 'ac'), value: '25 A', loss: 3, opts: [['Pôles', `${n}P`]] })));
const TRANSFO = [['Secondaire', '24 V']] as [string, string][];
range('abl6', 'schneider', 'Modicon ABL6TS', 't-mono', 'plate', 'transfo', () => rows('02 25 66 90 55|04 40 78 90 68|06 63 78 90 80|10 100 85 94 86|16 160 106 109 81|25 250 120 122 85').map(([c, v, w, h, d]) => { const va = Number(v); return { ref: `ABL6TS${c}B`, name: `Transformateur de commande ${va} VA, 230-400 / 24 V`, w: Number(w), h: Number(h), d: Number(d), va, out: 24, value: `400/24 V ${va} VA`, loss: 4 + va * 0.09, opts: [...TRANSFO, ['Puissance', `${va} VA`]] }; }));
/** Alimentations 24 V DC : référence, ampères, largeur, hauteur, profondeur. */
const psu = (table: string, net: string, eff: number, near?: boolean): Part[] => rows(table).map(([ref, x, w, h, d]) => { const a = num(x); return { ref, name: `Alimentation 24 V DC ${fr(a)} A, réseau ${net}`, w: Number(w), h: Number(h), d: Number(d), near, a, out: 24, value: `24 V ${fr(a)} A`, loss: Math.round(a * 24 * (1 / eff - 1) * 10) / 10, gap: [30, 0], u: net === '230 V' ? [100, 240, 'ac'] : [380, 500, 'ac'], opts: [['Réseau', net === '230 V' ? '230 V monophasé' : '400 V triphasé'], ['Sortie', `${fr(a)} A`]] }; });
range('abls', 'schneider', 'Modicon ABLS, ABLU', 'g-24', 'din', 'psu', () => [...psu('ABLS1A24031 3.1 27 124 118|ABLS1A24050 5 40 124 118|ABLS1A24100 10 60 124 118|ABLS1A24200 20 86 124 131', '230 V', 0.88).map((x, i) => ({ ...x, near: i > 1 })), ...psu('ABLU3A24050 5 38 124 124|ABLU3A24100 10 50 124 124|ABLU3A24200 20 85 124 131|ABLU3A24400 40 110 124 146', '400 V', 0.92, true)]);
range('ablm', 'schneider', 'Modicon ABLM', 'g-24', 'din', 'psu', () => psu('ABLM1A24012 1.25 36 91 55.6|ABLM1A24025 2.5 53 91 55.6', '230 V', 0.86, true));
/** Bornes à vis : référence, section, pas, courant, puis hauteur et profondeur communes. */
const terms = (table: string, h: number, d: number): Part[] => rows(table).map(([ref, s, w, a, k]) => ({ ref, name: k === 'pe' ? `Borne de terre à vis ${s.replace('.', ',')} mm²` : k === 'sf' ? `Borne sectionnable porte-fusible ${s.replace('.', ',')} mm²` : `Borne de passage à vis ${s.replace('.', ',')} mm²`, w: Number(w), h: k === 'sf' ? h + 9 : h, d: k === 'sf' ? d + 25 : d, mm2: Number(s), a: Number(a), col: k === 'pe' ? 'vert' : k === 'n' ? 'bleu' : 'gris', opts: [['Section', `${s.replace('.', ',')} mm²`], ...(k === 'n' ? [['Couleur', 'bleu'] as [string, string]] : k ? [] : [['Couleur', 'gris'] as [string, string]])] }));
const termRows = (def: string, base: string, blue: string, pe: string, cut: string) => (def === 'x-pe' ? pe : def === 'x-sec' ? cut : `${base}|${blue}`);
range('nsytr', 'schneider', 'Linergy TR', 'x-1 x-3 x-pe x-sec', 'din', 'term', (def) => terms(termRows(def, 'NSYTRV22 2.5 5.2 24|NSYTRV42 4 6.2 32|NSYTRV62 6 8.2 41|NSYTRV102 10 10.2 57|NSYTRV162 16 12.2 76', 'NSYTRV22BL 2.5 5.2 24 n|NSYTRV42BL 4 6.2 32 n|NSYTRV62BL 6 8.2 41 n|NSYTRV102BL 10 10.2 57 n|NSYTRV162BL 16 12.2 76 n', 'NSYTRV22PE 2.5 5.2 24 pe|NSYTRV42PE 4 6.2 32 pe|NSYTRV62PE 6 8.2 41 pe|NSYTRV102PE 10 10.2 57 pe|NSYTRV162PE 16 12.2 76 pe', 'NSYTRV42SF5 4 8.2 6.3 sf'), 47.5, 47.7));

// ————— Schneider Electric : commande, signalisation, sécurité, capteurs —————
const XB = { w: 30, h: 30, d: 57 };
/** Boutons Ø 22 : référence, couleur, contacts. */
const heads = (table: string, what: string, more: Partial<Product> = {}): Part[] => rows(table).map(([ref, col, c]) => ({ ref, ...XB, name: `${what} ${col}, ${c.replace('+', ' + ')}`, col: col as Color, opts: [['Couleur', col]], ...more }));
range('xb4-bp', 'schneider', 'Harmony XB4', 'bp-no bp-nc bp-2', 'door', 'push', (def) => heads(def === 'bp-no' ? 'XB4BA31 vert NO|XB4BA21 noir NO|XB4BA11 blanc NO|XB4BA51 jaune NO|XB4BA61 bleu NO' : def === 'bp-nc' ? 'XB4BA42 rouge NC' : 'XB4BA35 vert NO+NC|XB4BA45 rouge NO+NC', 'Bouton-poussoir affleurant Ø 22'));
const LAMPU: CoilRow[] = [['B5', 24, 'uc'], ['M5', 230, 'ac'], ['G5', 110, 'ac']];
range('xb4-bpl', 'schneider', 'Harmony XB4', 'bp-lum', 'door', 'push', () => LAMPU.flatMap(([c, u, k]) => heads(`XB4BW33${c} vert NO+NC|XB4BW34${c} rouge NO+NC|XB4BW35${c} orange NO+NC|XB4BW31${c} blanc NO+NC|XB4BW36${c} bleu NO+NC`, 'Bouton lumineux LED Ø 22').map((x) => ({ ...x, name: `${x.name}, ${volt(u, k)}`, u: band(u, k), n: 1, opts: [...x.opts!, ['Tension', volt(u, k)] as [string, string]] }))));
range('xb4-lamp', 'schneider', 'Harmony XB4', 'h-lamp h-green h-white h-blink', 'door', 'lamp', () => ([['B', 24, 'uc'], ['M', 230, 'ac'], ['G', 110, 'ac']] as CoilRow[]).flatMap(([c, u, k]) => rows('4 rouge|3 vert|5 orange|1 blanc|6 bleu').map(([i, col]) => ({ ref: `XB4BV${c}${i}`, ...XB, name: `Voyant LED ${col} Ø 22, ${volt(u, k)}`, col: col as Color, u: band(u, k), loss: 0.5, opts: [['Couleur', col], ['Tension', volt(u, k)]] }))));
range('xb4-au', 'schneider', 'Harmony XB4', 'au-nc au-2 au-no', 'door', 'mush', (def) => [
  ...(def === 'au-nc' ? [['XB4BS8442', 'NC', 'tourner'], ['XB4BT842', 'NC', 'tirer']] : def === 'au-2' ? [['XB4BS8444', '2 NC', 'tourner']] : [['XB4BS8445', 'NO + NC', 'tourner'], ['XB4BT845', 'NO + NC', 'tirer']]),
  ...(def === 'au-nc' ? [['XB4BS9445', 'NO + NC', 'clé']] : [])].map(([ref, c, o]) => ({ ref, ...XB, w: 40, h: 40, d: 62, name: `Arrêt d’urgence Ø 40 rouge, déverrouillage ${o === 'tirer' ? 'pousser-tirer' : o === 'clé' ? 'par clé' : 'par rotation'}, ${c}`, col: 'rouge' as Color, opts: [['Déverrouillage', o === 'clé' ? 'Par clé' : o === 'tirer' ? 'Pousser-tirer' : 'Par rotation'] as [string, string]], plus: [{ ref: 'ZBY9130', name: 'Étiquette jaune Ø 60 « Arrêt d’urgence »' }] })));
range('xb4-pot', 'schneider', 'Harmony XB4', 'r-pot3', 'door', 'dial', () => [{ ref: 'XB4BD912R4K7', ...XB, name: 'Potentiomètre complet Ø 22, 4,7 kΩ', col: 'noir', value: '4,7 kΩ' }]);
range('xb4-mush', 'schneider', 'Harmony XB4', 'bp-mush', 'door', 'mush', () => [{ ref: 'XB4BC21', ...XB, w: 40, h: 40, name: 'Coup-de-poing Ø 40 noir à impulsion, NO (remplacer le contact par un ZBE102, NC)', col: 'noir', plus: [{ ref: 'ZBE102', name: 'Bloc de contact NC' }] }]);
range('xb4-sel', 'schneider', 'Harmony XB4', 'sa-2 sa-2nc sa-3 sa-man', 'door', 'sel', (def) => (def === 'sa-3' ? [['XB4BD33', '3 positions fixes, 2 NO', 'Fixes'], ['XB4BD53', '3 positions à rappel au centre, 2 NO', 'À rappel']] : def === 'sa-2nc' ? [['XB4BD25', '2 positions fixes, NO + NC', 'Fixes']] : [['XB4BD21', '2 positions fixes, NO', 'Fixes'], ['XB4BD41', '2 positions à rappel, NO', 'À rappel']]).map(([ref, s, o]) => ({ ref, ...XB, name: `Commutateur à manette noire ${s}`, col: 'noir' as Color, n: def === 'sa-3' ? 3 : 2, opts: [['Positions', o] as [string, string]] })));
range('xb4-key', 'schneider', 'Harmony XB4', 'sa-key', 'door', 'key', () => [['XB4BG21', '2 positions fixes, NO', '2'], ['XB4BG33', '3 positions fixes, 2 NO', '3']].map(([ref, s, n]) => ({ ref, ...XB, name: `Commutateur à clé n° 455 ${s}`, col: 'gris' as Color, n: Number(n), opts: [['Positions', n] as [string, string]] })));
range('xps', 'schneider', 'Preventa XPS', 'xps-uaf xps-af xps-afl xps-ac sec-rel', 'din', 'slim', (def) => { const ref = ({ 'xps-uaf': 'XPSUAF13AP', 'xps-af': 'XPSAF5130', 'xps-afl': 'XPSAFL5130', 'xps-ac': 'XPSAC5121' } as Record<string, string>)[def] ?? 'XPSUAF13AP'; return [{ ref, name: 'Module de sécurité', w: 22.5, h: 119, d: 117, near: def !== 'xps-uaf' && def !== 'sec-rel', loss: 3 }]; });
range('xusl', 'schneider', 'Preventa XUSL', 'bi-e bi-r xusl-e xusl-r', 'field', 'curtain', () => [{ ref: '', name: 'Barrière immatérielle, émetteur et récepteur', w: 40, h: 900, d: 45, near: true }]);
range('xck', 'schneider', 'OsiSense XCKN', 'b-fc-no b-fc-nc b-cam-no', 'field', 'limit', () => [['XCKN2118P20', 'levier à galet'], ['XCKN2145P20', 'levier à longueur variable']].map(([ref, s]) => ({ ref, name: `Interrupteur de position à ${s}, NC + NO`, w: 31, h: 65, d: 30, opts: [['Tête', s] as [string, string]] })));
range('xs', 'schneider', 'OsiSense XS', 'b-ind-no b-ind-nc b-ind-3', 'field', 'm18', (def) => rows(def === 'b-ind-nc' ? 'XS618B1PBL2 18 8|XS612B1PBL2 12 4' : 'XS618B1PAL2 18 8|XS612B1PAL2 12 4|XS630B1PAL2 30 15').map(([ref, m, s]) => ({ ref, name: `Détecteur inductif M${m} PNP ${def === 'b-ind-nc' ? 'NC' : 'NO'}, portée ${s} mm`, w: Number(m), h: 62, d: Number(m), near: true, u: [10, 30, 'dc'], opts: [['Diamètre', `M${m}`]] })));
range('xub', 'schneider', 'OsiSense XU', 'b-opt-no b-opt-nc b-opt-3', 'field', 'm18', (def) => [{ ref: def === 'b-opt-nc' ? 'XUB5APBNM12' : 'XUB5APANM12', name: `Détecteur photoélectrique M18 PNP ${def === 'b-opt-nc' ? 'NC' : 'NO'}, système proximité`, w: 18, h: 78, d: 18, near: true, col: 'noir', u: [10, 30, 'dc'] }]);
range('xt', undefined, 'Capteurs', 'b-cap-no b-cap-nc b-cap-3 b-us-no', 'field', 'm18', (def) => [{ ref: '', name: def === 'b-us-no' ? 'Détecteur à ultrasons M18' : 'Détecteur capacitif M18', w: 18, h: 70, d: 18, near: true, col: 'bleu' }]);
range('xml', undefined, 'Capteurs', 'b-p-no b-p-nc b-ma b-ana fl-ps fl-psd fl-pt pn-vs', 'field', 'press', (def) => [{ ref: '', name: ({ 'b-ma': 'Transmetteur 4-20 mA', 'b-ana': 'Capteur analogique 0-10 V', 'fl-psd': 'Pressostat électronique', 'fl-pt': 'Transmetteur de pression', 'pn-vs': 'Vacuostat' } as Record<string, string>)[def] ?? 'Pressostat', w: 35, h: 90, d: 45, near: true }]);

// ————— Legrand : protection et sectionnement —————
const DX: Record<string, Record<string, string>> = {
  'q-mt1n': { C: '406862 2|406865 6|406867 10|406869 16|406870 20|406871 25|406872 32' },
  'q-mt1': { C: '407646 1|407647 2|407649 4|407650 6|407652 10|407654 16|407655 20|407656 25|407657 32|407658 40|407659 50|407660 63' },
  'q-mt2': { C: '407776 1|407777 2|407778 3|407779 4|407780 6|407781 8|407782 10|407784 16|407785 20|407786 25|407787 32|407788 40|407789 50|407790 63', D: '408008 1|408009 2|408010 3|408011 4|408012 6|408013 8|408014 10|408015 16|408016 20|408017 25|408018 32|408019 40|408020 50|408021 63' },
  'q-mt3': { C: '407821 1|407822 2|407823 3|407824 4|407825 6|407827 10|407829 16|407830 20|407831 25|407832 32|407833 40|407834 50|407835 63', D: '408053 1|408054 2|408055 3|408056 4|408057 6|408058 10|408059 16|408060 20|408061 25|408062 32|408063 40|408064 50|408065 63' },
  'q-mt4': { C: '407890 1|407891 2|407892 3|407893 4|407894 6|407896 10|407898 16|407899 20|407900 25|407901 32|407902 40|407903 50|407904 63', D: '408111 1|408112 2|408113 3|408114 4|408115 6|408116 10|408117 16|408118 20|408119 25|408120 32|408121 40|408122 50|408123 63' },
};
range('dx3', 'legrand', 'DX³', 'q-mt1 q-mt2 q-mt3 q-mt4 q-mt1n', 'din', 'mcb', (def) => Object.entries(DX[def]).flatMap(([c, t]) => rows(t).map(([ref, x]) => {
  const a = Number(x), p = POLES[def], uni = p === 5; return { ref, name: `Disjoncteur ${poleName(p)} ${a} A courbe ${c}`, w: uni ? 17.8 : 17.8 * p, h: 94.8, d: 76.5, a, curve: c, n: uni ? 1 : p, value: `${a} A courbe ${c}`, loss: (POLE_W[a] ?? 1.5) * (uni ? 1 : Math.min(3, p)), opts: [['Courbe', c], ['Calibre', `${a} A`]] as [string, string][] };
})));
range('dx3id', 'legrand', 'DX³-ID', 'q-id2 q-id4', 'din', 'rccb', (def) => (def === 'q-id2' ? [['AC', 30, '411504 25|411505 40|411506 63|411507 80'], ['A', 30, '411554 25|411555 40|411556 63|411557 80'], ['F', 30, '411590 25|411591 40|411592 63']] : [['AC', 30, '411660 25|411661 40|411662 63'], ['A', 30, '411674 25|411675 40|411676 63'], ['AC', 300, '411664 25|411665 40|411666 63'], ['A', 300, '411684 25|411685 40|411686 63']]).flatMap(([ty, ma, t]) => rows(String(t)).map(([ref, a]) => ({
  ref, name: `Interrupteur différentiel ${POLES[def]}P ${a} A ${ma} mA type ${ty}`, w: 17.8 * POLES[def], h: def === 'q-id2' ? 94.8 : 83, d: 76.5, a: Number(a), ma: Number(ma), curve: `type ${ty}`, n: POLES[def], value: `${a} A ${ma} mA type ${ty}`, loss: Number(a) / 16, opts: [['Type', String(ty)], ['Sensibilité', `${ma} mA`], ['Calibre', `${a} A`]] as [string, string][],
}))));
range('dx3d', 'legrand', 'DX³ différentiel', 'q-dd4', 'din', 'rccb', () => rows('411185 10 4|411186 16 4|411187 20 4|411188 25 4|411189 32 4|411190 40 7|411191 50 7|411192 63 7').map(([ref, a, m]) => ({ ref, name: `Disjoncteur différentiel 4P ${a} A courbe C 30 mA type AC`, w: 17.8 * Number(m), h: 94.8, d: 76.5, a: Number(a), ma: 30, curve: 'C', n: 4, value: `${a} A 30 mA`, loss: POLE_W[Number(a)] * 3, opts: [['Calibre', `${a} A`]] })));
const MPX = '00 0.1 0.16|01 0.16 0.25|02 0.25 0.4|03 0.4 0.63|04 0.63 1|05 1 1.6|06 1.6 2.5|07 2.5 4|08 4 6|09 5 8|10 6 10|11 9 13|12 11 17|13 14 22|14 18 26|15 22 32';
const mpxLoss = (hi: number) => ({ loss: hi <= 1.6 ? 4.4 : 7.4 });
range('mpx32s', 'legrand', 'MPX³ 32S', 'q-gv', 'din', 'gvp', () => motorCb('4173', MPX, 45, 94, 75, mpxLoss));
range('mpx32h', 'legrand', 'MPX³ 32H', 'q-gv', 'din', 'gv', () => motorCb('4173', MPX.replace(/(^|\|)(\d\d)/g, (_, s, c) => `${s}${20 + Number(c)}`), 45, 94, 99.6, mpxLoss));
range('mpx63h', 'legrand', 'MPX³ 63H, 100H', 'q-gv', 'din', 'gv', () => [...motorCb('4173', '60 6 10|61 9 13|62 11 17|63 14 22|64 18 26|65 22 32|66 28 40|67 34 50|68 45 63', 55, 140, 144.6, () => ({ loss: 10 })), ...motorCb('4173', '77 55 75|78 70 90|79 80 100', 70, 165, 171, () => ({ loss: 20 }))]);
range('mpx32ma', 'legrand', 'MPX³ 32MA', 'q-mag3', 'din', 'gv', () => '0.16 0.25 0.4 0.63 1 1.6 2.5 4 6 8 10 13 17 22 26 32'.split(' ').map((x, i) => ({ ref: String(417340 + i), name: `Disjoncteur-moteur magnétique ${fr(Number(x))} A`, w: 45, h: 94, d: 99.6, a: Number(x), n: 3, value: `${fr(Number(x))} A`, loss: 5, gap: [40, 0], opts: [['Calibre', `${fr(Number(x))} A`]] })));
range('vistop', 'legrand', 'Vistop', 'q-is3 q-s3 q-is4', 'din', 'switch', (def) => rows(def === 'q-is4' ? '022302 32 72|022315 63 90|022322 100 125|022339 125 125|022353 160 150' : '022300 32 72|022312 63 80|022320 100 107|022334 125 107|022351 160 125').map(([ref, x, w]) => { const a = Number(x), n = def === 'q-is4' ? 4 : 3; return { ref, name: `Interrupteur-sectionneur ${n}P ${a} A, commande frontale à poignée rouge`, w: Number(w), h: a > 63 ? 110 : 92, d: 77, near: true, a, n, value: `${a} A`, loss: a / 12, opts: [['Calibre', `${a} A`]] as [string, string][] }; }));
range('lgfuse', 'legrand', 'Coupe-circuit sectionneurs', 'f-1 f-pf f-3 q-sf3', 'din', 'fuse', (def) => [{ n: def === 'f-1' || def === 'f-pf' ? 1 : 3 }].map(({ n }) => ({ ref: n === 1 ? '005808' : '005838', name: `Coupe-circuit sectionneur ${n}P pour cartouches 10 × 38`, w: 17.8 * n, h: 83, d: 60, near: true, a: 32, n, loss: 3 * n, opts: [['Taille', '10 × 38 (32 A maxi)']], plus: [{ ref: '', name: 'Cartouche 10 × 38, au calibre voulu', qty: n }] })));
range('lgspd', 'legrand', 'Parafoudres', 'f-pa', 'din', 'spd', () => rows('412245 3P+N 4|412244 1P+N 2|412242 3P 3').map(([ref, p, n]) => ({ ref, name: `Parafoudre type 2 ${p}`, w: Math.round(17.8 * Number(n)), h: ref === '412245' ? 97.2 : 94.8, d: 76.5, n: Number(n), value: 'Type 2', opts: [['Pôles', p]] })));

// ————— Legrand : contacteurs, relais, transformateurs, alimentations, bornes —————
const CTX = coils('1 24 dc|0 24 ac|6 230 ac|4 110 ac|2 48 ac|3 48 dc|9 415 ac');
range('ctx3', 'legrand', 'CTX³', 'km-coil km-3p km-full k-mech', 'din', 'contactor', () => rows('41608 9 4 45 73.5 87.4 103.6 0.2|41609 12 5.5 45 73.5 87.4 103.6 0.4|41610 18 7.5 45 73.5 87.4 103.6 0.8|41611 22 11 45 73.5 87.4 103.6 1.2|41612 32 15 45 83 90 117 2|41613 40 18.5 45 83 90 117 3|41615 50 22 55 106 119 146 3.7|41617 65 30 55 106 119 146 4.2|41619 75 37 70 140 136 172 5|41621 85 45 70 140 136 172 6|41623 100 55 70 140 136 172 7').flatMap(([c, a, kw, w, h, d, dc, l]) => withCoil(CTX, (code, _u, k) => ({
  ref: c + code, name: `Contacteur 3P ${a} A AC-3 (${fr(Number(kw))} kW à 400 V)`, w: Number(w), h: Number(h), d: Number(k === 'dc' ? dc : d), a: Number(a), kw: Number(kw), n: 3, co: Number(a) > 22 ? 4 : 2, value: `${a} A`, loss: Number(l) * 3 + (k === 'dc' ? 5 : 3), opts: [['Calibre', `${a} A`]],
}))));
range('ctx3mini', 'legrand', 'CTX³ mini', 'km-coil km-3p km-full', 'din', 'contactor', () => rows('41700 6 2.2|41702 9 4|41704 12 5.5|41706 16 7.5').flatMap(([c, a, kw]) => withCoil(coils('1 24 dc|0 24 ac|6 230 ac|4 110 ac|9 415 ac'), (code, _u, k) => ({
  ref: c + code, name: `Mini-contacteur 3P ${a} A AC-3 (${fr(Number(kw))} kW à 400 V)`, w: 45, h: 58, d: k === 'dc' ? 69 : 57, a: Number(a), kw: Number(kw), n: 3, co: 1, value: `${a} A`, loss: 4, opts: [['Calibre', `${a} A`]],
}))));
range('rtx3', 'legrand', 'RTX³', 'f-th3', 'din', 'overload', () => [...thermal('4166', '60 0.1 0.16|61 0.16 0.25|62 0.25 0.4|63 0.4 0.63|64 0.63 1|65 1 1.6|66 1.6 2.5|67 2.5 4|68 4 6|69 5 8|70 6 9|71 7 10|72 9 13|73 12 18|74 16 22|75 18 25|76 22 32|77 28 40', 45, 75, 86).map((x) => ({ ...x, near: true })), ...thermal('4167', '09 34 50|10 45 65', 55, 82, 110).map((x) => ({ ...x, near: true })), ...thermal('4167', '48 54 75|49 63 85|50 70 95|51 80 100', 70, 97, 125).map((x) => ({ ...x, near: true }))]);
range('cx3', 'legrand', 'CX³', 'km-2p km-4p km-1p km-3p', 'din', 'modul', (def) => rows(def === 'km-4p' ? '412551 25 4 2|412553 40 4 3|412556 63 4 3' : def === 'km-3p' ? '412549 40 3 3|412550 63 3 3' : '412544 25 2 1|412545 40 2 2|412547 63 2 2').map(([ref, a, n, m]) => ({ ref, name: `Contacteur de puissance modulaire ${n}P ${a} A, bobine 230 V AC`, w: 17.8 * Number(m), h: 94.9, d: 66, near: true, a: Number(a), n: Number(n), u: band(230, 'ac'), value: `${a} A`, loss: Number(a) / 16 + 1.5, opts: [['Calibre', `${a} A`]] })));
const LGT: Record<string, [string, string]> = { 'kt-on': ['004740', 'au travail'], 'kt-off': ['004741', 'au repos'], 'ka-blink': ['004742', 'clignotant'] };
range('lgtempo', 'legrand', 'Relais temporisés modulaires', 'kt-on kt-off ka-blink', 'din', 'modul', (def) => [[...LGT[def], '1 fonction'], ['004744', 'multifonction', 'multifonction']].map(([ref, f, o]) => ({ ref, name: `Relais temporisé modulaire ${f}`, w: 17.8, h: 83, d: 60, near: true, co: 1, loss: 1.5, opts: [['Modèle', o]] })));
range('lgtl', 'legrand', 'Télérupteurs CX³', 'k-latch t-tl', 'din', 'modul', () => rows('412408 1 230|412412 2 230|412416 4 230|412405 1 24').map(([ref, n, u]) => ({ ref, name: `Télérupteur ${n}P 16 A, bobine ${volt(Number(u), 'ac')}`, w: n === '4' ? 35.6 : 17.8, h: 95, d: 66, near: true, a: 16, n: Number(n), co: Number(n), u: band(Number(u), 'ac'), loss: 1.5, opts: [['Pôles', `${n}P`], ['Bobine', volt(Number(u), 'ac')]] })));
range('lgmin', 'legrand', 'Minuteries', 't-min', 'din', 'modul', () => rows('412602 simple|004704 multifonction').map(([ref, s]) => ({ ref, name: `Minuterie modulaire ${s}`, w: 17.8, h: 83, d: 70, near: true, a: 16, u: band(230, 'ac'), loss: 1, opts: [['Modèle', s]] })));
range('lgih', 'legrand', 'Interrupteurs horaires', 't-clock', 'din', 'meter', () => rows('412823 journalier 3|412828 hebdomadaire 3|412654 digital 2|412681 digital 1').map(([ref, s, m]) => ({ ref, name: `Interrupteur horaire ${s}, ${m} module${m === '1' ? '' : 's'}`, w: 17.8 * Number(m), h: 83, d: 60, a: 16, u: band(230, 'ac'), loss: 1, opts: [['Modèle', `${s} (${m} mod.)`]] })));
range('lgcrep', 'legrand', 'Interrupteur crépusculaire', 't-crep', 'din', 'modul', () => [{ ref: '412623', name: 'Interrupteur crépusculaire modulaire 16 A, avec cellule', w: 17.8, h: 85, d: 60, a: 16, u: band(230, 'ac'), loss: 1 }]);
range('lgjn', 'legrand', 'Contacteur jour/nuit', 't-jn', 'din', 'modul', () => [{ ref: '412501', name: 'Contacteur jour/nuit 2P 25 A, bobine 230 V AC', w: 17.8, h: 94.9, d: 66, near: true, guess: true, a: 25, n: 2, u: band(230, 'ac'), value: '25 A', loss: 3 }]);
range('lgtr', 'legrand', 'Transformateurs de commande et de sécurité', 't-mono', 'plate', 'transfo', () => rows('044211 40 94 78 113|044212 63 94 85 113|044213 100 94 94 113|044214 160 94 112 113|044215 250 106 123 115|044216 400 120 140 140|044217 630 132 155 175|044218 1000 150 199 206').map(([ref, v, w, h, d]) => { const va = Number(v); return { ref, name: `Transformateur de commande et de sécurité ${va} VA, 230-400 / 24 V`, w: Number(w), h: Number(h), d: Number(d), va, out: 24, value: `400/24 V ${va} VA`, loss: 4 + va * 0.09, opts: [...TRANSFO, ['Puissance', `${va} VA`]] }; }));
range('lgpsu', 'legrand', 'Alimentations stabilisées', 'g-24', 'din', 'psu', () => [...psu('146605 0.8 23 90 100|146606 1.7 40 90 100|146607 2.5 40 90 100|146622 3.1 32 125 102|146623 5 40 125 113|146624 10 63 125 113|146625 20 86 125 113|146626 40 110 125 150', '230 V', 0.89), ...psu('146663 5 40 125 113|146664 10 63 125 113|146665 20 86 125 113', '400 V', 0.9)]);
range('viking', 'legrand', 'Viking 3', 'x-1 x-3 x-pe', 'din', 'term', (def) => terms(termRows(def, '037160 2.5 5 24|037161 4 6 32|037162 6 8 41|037163 10 10 57|037164 16 12 76', '037100 2.5 5 24 n|037101 4 6 32 n|037102 6 8 41 n|037103 10 10 57 n|037104 16 12 76 n', '037177 4 6 32 pe|037178 6 8 41 pe|037198 16 12 76 pe', ''), 46.5, 52.5));

// ————— Legrand : commande et signalisation Osmoz —————
const OS = { w: 30, h: 30, d: 50 };
const osmoz = (table: string, what: string, more: Partial<Product> = {}): Part[] => rows(table).map(([ref, col]) => ({ ref, ...OS, near: true, name: `${what} ${col}`, col: col as Color, opts: [['Couleur', col]], ...more }));
range('osmoz-bp', 'legrand', 'Osmoz', 'bp-no bp-nc bp-2', 'door', 'push', (def) => osmoz(def === 'bp-nc' ? '023701 rouge|023706 noir' : '023702 vert|023706 noir|023703 bleu|023704 jaune|023701 rouge', 'Bouton-poussoir affleurant Ø 22 complet'));
range('osmoz-bpl', 'legrand', 'Osmoz', 'bp-lum', 'door', 'push', () => [...osmoz('023752 vert|023751 rouge|023750 blanc|023753 bleu|023754 jaune', 'Bouton lumineux Ø 22 complet 24 V').map((x) => ({ ...x, n: 1, u: band(24, 'uc'), opts: [...x.opts!, ['Tension', '24 V']] as [string, string][] })), ...osmoz('023759 vert|023758 rouge', 'Bouton lumineux Ø 22 complet 230 V').map((x) => ({ ...x, n: 1, u: band(230, 'ac'), opts: [...x.opts!, ['Tension', '230 V']] as [string, string][] }))]);
range('osmoz-lamp', 'legrand', 'Osmoz', 'h-lamp h-green h-white h-blink', 'door', 'lamp', () => ([['0237', 7, 24, 'uc'], ['0237', 9, 230, 'ac']] as const).flatMap(([p, d, u, k]) => rows('1 rouge|2 vert|4 jaune|0 blanc|3 bleu').map(([i, col]) => ({ ref: `${p}${d}${i}`, ...OS, near: true, name: `Voyant ${col} Ø 22 complet, ${volt(u, k)}`, col: col as Color, u: band(u, k), loss: 0.5, opts: [['Couleur', col], ['Tension', volt(u, k)]] as [string, string][] }))));
range('osmoz-au', 'legrand', 'Osmoz', 'au-nc au-2 au-no', 'door', 'mush', () => rows('023720 rotation|023721 pousser-tirer|023722 clé').map(([ref, s]) => ({ ref, ...OS, w: 40, h: 40, near: true, name: `Arrêt d’urgence Ø 40 rouge complet, déverrouillage ${s === 'clé' ? 'par clé' : s === 'rotation' ? 'par rotation' : s}`, col: 'rouge', opts: [['Déverrouillage', s === 'clé' ? 'Par clé' : s === 'rotation' ? 'Par rotation' : 'Pousser-tirer']] })));
range('osmoz-mush', 'legrand', 'Osmoz', 'bp-mush', 'door', 'mush', () => [{ ref: '023716', ...OS, w: 40, h: 40, near: true, name: 'Coup-de-poing Ø 40 à impulsion complet', col: 'rouge' }]);
range('osmoz-sel', 'legrand', 'Osmoz', 'sa-2 sa-2nc sa-3 sa-man', 'door', 'sel', (def) => (def === 'sa-3' ? [['023731', '3 positions fixes', 'Fixes'], ['023732', '3 positions à rappel', 'À rappel']] : [['023730', '2 positions fixes', 'Fixes']]).map(([ref, s, o]) => ({ ref, ...OS, near: true, name: `Bouton tournant ${s} complet`, col: 'noir' as Color, n: def === 'sa-3' ? 3 : 2, opts: [['Positions', o] as [string, string]] })));
range('osmoz-key', 'legrand', 'Osmoz', 'sa-key', 'door', 'key', () => [{ ref: '023738', ...OS, near: true, name: 'Bouton à clé 2 positions complet', col: 'gris', n: 2 }]);
range('lghorn', 'legrand', 'Avertisseurs sonores', 'h-horn h-siren h-buzz h-bell', 'field', 'horn', (def) => rows(def === 'h-siren' ? '041533 24 dc 73 103 60|041539 230 ac 73 103 60' : def === 'h-buzz' ? '041525 24 uc 43 43 75' : '041520 24 dc 124 145.5 60|041523 230 ac 124 145.5 60').map(([ref, u, k, w, h, d]) => ({ ref, name: `${def === 'h-siren' ? 'Sirène électromécanique' : def === 'h-buzz' ? 'Buzzer industriel 75 dB' : 'Avertisseur sonore 100 dB'}, ${volt(Number(u), k)}`, w: Number(w), h: Number(h), d: Number(d), u: band(Number(u), k as 'ac'), opts: [['Tension', volt(Number(u), k)]] })));
range('lgbell', 'legrand', 'Sonneries modulaires', 'h-bell h-buzz', 'din', 'modul', (def) => (def === 'h-bell' ? '004107 230 Sonnerie' : '004111 24 Ronfleur|004113 230 Ronfleur').split('|').map((r) => { const [ref, u, s] = r.split(' '); return { ref, name: `${s} modulaire ${u} V AC`, w: 17.8, h: 94.8, d: 77.8, u: band(Number(u), 'ac'), loss: 1, opts: [['Tension', `${u} V AC`]] as [string, string][] }; }));
range('lgfeu', 'legrand', 'Feux à LED', 'h-gyro', 'field', 'beacon', () => [{ ref: '041393', name: 'Feu à LED fixe, clignotant ou tournant rouge', w: 92, h: 107.5, d: 92, col: 'rouge' }]);
range('lgmeter', 'legrand', 'Mesure modulaire', 'p-hour p-amp p-volt p-kwh', 'din', 'meter', (def) => (def === 'p-hour' ? '004694 35 Compteur horaire modulaire 230 V AC;230 ac|004691 35 Compteur horaire modulaire 24 V AC;24 ac' : def === 'p-kwh' ? '412090 71.2 Compteur d’énergie triphasé direct 63 A|004670 17.8 Compteur d’énergie monophasé 32 A' : def === 'p-amp' ? '004602 72 Ampèremètre analogique modulaire 0-30 A|004663 72 Ampèremètre ou voltmètre digital modulaire' : '004663 72 Ampèremètre ou voltmètre digital modulaire').split('|').map((r) => { const [t, v] = r.split(';'), [ref, w, ...s] = t.split(' '), [u, k] = v?.split(' ') ?? []; return { ref, name: s.join(' '), w: Number(w), h: 83, d: 66, near: true, loss: 1, ...(u ? { u: band(Number(u), k as 'ac') } : {}), opts: [['Modèle', s.join(' ')]] as [string, string][] }; }));

// ————— Siemens : S7-1200 —————
const S7W: Record<string, [w: number, h: number, d: number, name: string, loss: number]> = {
  '1211': [90, 100, 75, 'CPU', 10], '1212': [90, 100, 75, 'CPU', 11], '1214': [110, 100, 75, 'CPU', 14], '1215': [130, 100, 75, 'CPU', 14],
  'sm1221': [45, 100, 75, 'Module d’entrées', 2], 'sm1222': [45, 100, 75, 'Module de sorties', 5], 'sm1223': [45, 100, 75, 'Module d’entrées-sorties', 6], 'sm1231': [45, 100, 75, 'Module d’entrées analogiques', 2], 'sm1234': [45, 100, 75, 'Module d’entrées-sorties analogiques', 2],
  'sb1232': [38, 62, 21, 'Signal Board, sur la CPU', 1.5], 'pm1207': [70, 100, 75, 'Alimentation', 9], 'csm1277': [45, 100, 76, 'Commutateur Ethernet', 2],
};
/** Symboles S7-1200 : la référence est celle du symbole, l'encombrement celui du manuel système. */
const S7ID = `${['1211', '1212', '1214', '1215'].flatMap((m) => ['acr', 'dcd', 'dcr'].map((v) => `s7-${m}-${v}`)).join(' ')} s7-sm1221-8 s7-sm1221-16 s7-sm1222-8 s7-sm1223-8r s7-sm1223-8t s7-sm1223-16r s7-sm1231-4 s7-sm1234 s7-sb1232 s7-pm1207 s7-csm1277`;
range('s7', 'siemens', 'SIMATIC S7-1200', S7ID, 'din', 'plc', (def) => { const [w, h, d, , loss] = S7W[def.split('-')[1]], y = LIB_BY_ID[def]; return [{ ref: y.ref ?? '', name: y.name, w: def.endsWith('16r') ? 70 : w, h, d, loss, gap: [25, 0] }]; });
range('s7-any', 'siemens', 'SIMATIC S7-1200', 'a-cpu', 'din', 'plc', () => rows('214-1AG40-0XB0 1214C DC/DC/DC 110|214-1BG40-0XB0 1214C AC/DC/Relais 110|214-1HG40-0XB0 1214C DC/DC/Relais 110|212-1BE40-0XB0 1212C AC/DC/Relais 90|215-1AG40-0XB0 1215C DC/DC/DC 130').map(([r, m, t, w]) => ({ ref: `6ES7 ${r}`, name: `CPU ${m} ${t}`, w: Number(w), h: 100, d: 75, loss: 14, gap: [25, 0], opts: [['Modèle', `${m} ${t}`]] })));
range('s7-in', 'siemens', 'SIMATIC S7-1200', 'a-in', 'din', 'plc', () => [{ ref: '6ES7 221-1BF32-0XB0', name: 'Module SM 1221, 8 entrées 24 V DC', w: 45, h: 100, d: 75, loss: 2, gap: [25, 0] }]);
range('s7-out', 'siemens', 'SIMATIC S7-1200', 'a-out', 'din', 'plc', () => [{ ref: '6ES7 222-1HF32-0XB0', name: 'Module SM 1222, 8 sorties relais', w: 45, h: 100, d: 75, loss: 5, gap: [25, 0] }]);
range('ktp', 'siemens', 'SIMATIC HMI Basic', 's7-ktp700', 'door', 'hmi', () => [{ ref: '6AV2 123-2GB03-0AX0', name: 'Pupitre KTP700 Basic, écran tactile 7″', w: 214, h: 158, d: 39, loss: 5.5 }]);
