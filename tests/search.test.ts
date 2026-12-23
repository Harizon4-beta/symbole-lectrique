import { describe, expect, it } from 'vitest';
import { BLOCKS } from '../src/symbols/blocks';
import { LIBRARY, LIB_BY_ID } from '../src/symbols/library';
import { entry, search, symbolEntry } from '../src/ui/search';

const index = LIBRARY.map(symbolEntry);
const ids = (q: string) => search(q, index)!.map((d) => d.id), names = (q: string) => search(q, index)!.map((d) => d.name);

describe('recherche', () => {
  it('le meilleur résultat vient en premier', () => {
    const first: [string, string][] = [
      ['arduino uno', 'mcu-uno'], ['nano', 'mcu-nano'], ['esp32 c3', 'mcu-c3'], ['ESP32-S3', 'mcu-s3'], ['c3 super mini', 'mcu-c3'], ['potentiometre', 'r-pot3'], ['bouton 2 positions', 'sa-2'], ['bouton 3 positions', 'sa-3'],
      ['commutateur 3 positions', 'sa-3'], ['HC-SR04', 'sn-sr04'], ['hcsr04', 'sn-sr04'], ['hc sr04', 'sn-sr04'], ['dht22', 'sn-dht'], ['capteur de couleur', 'sn-color'], ['gps', 'sn-gps'], ['codeur incrémental', 'sn-coder'], ['fourche optique', 'sn-fork'], ['effet hall', 'sn-hall'],
      ['moteur pas à pas', 'ac-step'], ['l298n', 'el-l298'], ['relais statique', 'k-ssr'], ['variateur', 'u-var'], ['servo', 'ac-servo'], ['led', 'd-led'], ['7 segments', 'el-7seg'], ['7805', 'g-78'],
      ['module préventat', 'xps-uaf'], ['XPSAF5130', 'xps-af'], ['xpsafl', 'xps-afl'], ['barrière immatérielle', 'bi-e'], ['barrière immatériel emetteur', 'bi-e'], ['barriere immaterielle recepteur', 'bi-r'], ['relais de sécurité', 'sec-rel'],
      ['verin double effet', 'fl-cyl2'], ['électrodistributeur 5/2', 'pn-52-ev'], ['4/3 centre tandem', 'hy-43g-ev'], ['pompe', 'm-pump'], ['limiteur de pression', 'hy-relief'], ['manometre', 'fl-gauge'], ['soupape de sequence', 'hy-seq'], ['valve de sequence', 'hy-seq'],
      ['servovalve', 'hy-43-prop'], ['groupe de conditionnement', 'pn-frls'], ['amortisseur', 'fl-cyl2a'], ['silencieux', 'pn-sil'], ['ventouse', 'pn-cup'], ['ILS', 'b-mag-no'], ['capteur de distance', 'sn-tof'], ['capteur inductif', 'b-ind-no'], ['capteur photoélectrique', 'b-opt-no'], ['ET', 'pn-and'], ['OU', 'pn-or'], ['pont en H', 'el-l298'],
      ['pompe hydraulique', 'hy-pump'], ['module 8 relais', 'el-rel8'], ['step down', 'g-buck'], ['step-up', 'g-boost'], ['prise 16A', 't-pc'], ['distributeur 5/2 a poussoir', 'pn-52-bp'], ['distributeur 5/2 à poussoir', 'pn-52-bp'], ['capteur de pression 4 a 20 mA', 'fl-pt'], ['4 à 20 mA', 'b-ma'], ['s7 1200', 's7-1211-acr'], ['S7-1200', 's7-1211-acr'], ['cpu 1214c', 's7-1214-acr'], ['1214C DC/DC/DC', 's7-1214-dcd'], ['sm1223', 's7-sm1223-8r'], ['automate', 'a-cpu'], ['KTP700', 's7-ktp700'], ['capteur 0-10 V', 'b-ana'], ['contact à fermeture', 'k-no'], ['alimentation 24 VDC', 'g-24'], ['potentiomètre linéaire', 'r-pot3'], ['joystick 2 axes', 'el-joy'], ['arret d’urgence', 'au-nc'], ["arrêt d'urgence", 'au-nc'],
    ];
    expect(first.filter(([q, id]) => ids(q)[0] !== id).map(([q, id]) => `${q} : ${ids(q).slice(0, 3)} au lieu de ${id}`)).toEqual([]);
  });

  it('un pluriel trouve autant que le singulier', () => {
    for (const w of ['pompe', 'compresseur', 'manomètre', 'électrovanne', 'vérin', 'relais', 'capteur', 'bouton', 'moteur', 'filtre', 'driver', 'contact']) {
      const one = ids(w), many = ids(w.endsWith('s') ? w : `${w}s`);
      expect(one.length, w).toBeGreaterThan(0);
      expect(one.filter((x) => !many.includes(x)), w).toEqual([]);
    }
    expect(ids('signaux')).toEqual(ids('signal'));
  });

  it('un nombre est un nombre entier, pas un morceau d’un autre', () => {
    expect(names('distributeur 5/2').slice(0, 7).every((n) => n.includes('5/2'))).toBe(true);
    expect(ids('5/2').every((i) => /5\/2/.test(`${LIB_BY_ID[i].name} ${LIB_BY_ID[i].keys}`))).toBe(true);
    expect(ids('24V')).toEqual(ids('24 V'));
    expect(ids('3.3v')).toEqual(ids('3,3 V'));
    expect(ids('+24V').slice(0, 1)).toEqual(['pot-24']);
    expect(ids('4-20 mA')).toContain('fl-pt');
  });

  it('un mot court ne se cherche pas à l’intérieur des autres', () => {
    expect(names('ILS').some((n) => /fils/.test(n))).toBe(false);
    expect(ids('pir')).not.toContain('pn-ejec');
    expect(ids('servo').slice(0, 2)).toEqual(['ac-servo', 'el-pca']);
    // « Réservoir » contient « servo » : il passe après, et sa rubrique ne compte pas.
    expect(ids('servo').length).toBeLessThan(8);
    // Entre deux autres mots, un mot de liaison ne compte pas ; après un nombre, « A » est une unité.
    expect(ids('capteurs de la temperature')).toEqual(ids('capteur temperature'));
    expect(ids('16 A').length).toBeGreaterThan(0);
    expect(ids('16 A').every((i) => /16 ?A/i.test(`${LIB_BY_ID[i].name} ${LIB_BY_ID[i].keys}`))).toBe(true);
  });

  it('« capteur » trouve aussi les détecteurs industriels, « NF » les contacts notés NC', () => {
    const found = ids('capteur');
    expect(LIBRARY.filter((d) => (d.cat === 'capt' || /^Capteurs/.test(d.sub ?? '')) && !found.includes(d.id)).map((d) => d.name)).toEqual([]);
    expect(ids('fin de course NF')[0]).toBe('b-fc-nc');
    expect(ids('distributeur 3/2 nc')).toEqual(ids('distributeur 3/2 NF'));
  });

  it('l’orthographe n’est pas un obstacle', () => {
    for (const q of ['magnéto-thermique', 'magneto thermique', 'magnéthothermique', 'MAGNETOTHERMIQUE']) expect(ids(q), q).toEqual(ids('magnéto-thermique'));
    expect(search('étoile triangle', BLOCKS.map((b) => entry(b, b.name, b.hint, b.keys)))!.length).toBeGreaterThan(1);
    expect(search('  ', index)).toBeNull();
    expect(search('zzz', index)).toEqual([]);
  });

  it('chaque symbole se trouve par son nom', () => {
    expect(LIBRARY.filter((d) => !search(d.name, index)!.slice(0, 12).includes(d)).map((d) => d.name)).toEqual([]);
  });
});
