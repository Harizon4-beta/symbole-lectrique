import type { Project, WireColor } from '../model/types';
import { fr } from './catalog';
import { isPad } from './enclosures';
import type { Fit } from './choose';
import type { Cabinet, Item, Plan } from './layout';
import type { LinkNet, WireKind } from './links';

/** Point contrôlé. `ids` : symboles à montrer ; `color` : se corrige en recolorant les fils. */
export interface Check { box: string; level: 'ok' | 'info' | 'warn'; text: string; norm?: string; ids?: string[]; color?: boolean }

const list = (l: string[], n = 6) => { const u = [...new Set(l.filter(Boolean))]; return u.length > n ? `${u.slice(0, n).join(', ')}… (${u.length})` : u.join(', '); };
const up = (c: Cabinet, i: Item, at = 0.5) => c.base + c.h - i.y - i.h * at, m = (mm: number) => `${fr(Math.round(mm / 10) / 100)} m`, pct = (x: number) => `${Math.round(x * 100)} %`;
/** Couleurs attendues par la NF EN 60204-1 ; les autres teintes de phase restent admises. */
const WANT: Record<WireKind, { name: string; ok: WireColor[] }> = { ph: { name: 'noir', ok: ['noir', 'marron', 'gris', 'orange'] }, n: { name: 'bleu clair', ok: ['bleu'] }, ac: { name: 'rouge', ok: ['rouge', 'orange'] }, dc: { name: 'bleu', ok: ['bleu', 'orange'] }, pe: { name: 'vert/jaune', ok: ['vertjaune'] } };
const WHAT: Record<WireKind, string> = { ph: 'puissance', n: 'neutre', ac: 'commande en alternatif', dc: 'commande en continu', pe: 'terre' };
/** Module électronique : ses cordons de liaison n'ont pas de couleur imposée. */
const isToy = (f: Plan['fits'][number]) => f.g.m.def?.cat === 'electro';
/** Couleur conforme ; le commun « 0 V » reste admis en bleu, le primaire d'un transformateur en rouge. */
export const wellColored = (o: LinkNet) => !o.color || WANT[o.kind].ok.includes(o.color) || (o.kind === 'ac' && o.color === 'bleu' && (o.zero || /^(0\s?V|N\b)/i.test(o.name))) || (o.kind === 'ph' && o.color === 'rouge' && o.ends.some((e) => e.f?.product.look === 'transfo')) || (o.kind !== 'pe' && o.color !== 'vertjaune' && o.ends.some((e) => isToy(e.f)));

/** Montage d'électronique : sa très basse tension suit d'autres habitudes, rouge pour le plus et noir pour le moins. */
const isBench = (fits: Plan['fits']) => fits.filter(isToy).length * 2 > fits.length;
const isToyNet = (o: LinkNet) => o.kind === 'dc' && o.color !== 'vertjaune';
/** Dans un bâtiment, seuls le bleu clair et le vert/jaune sont réservés. */
const suits = (o: LinkNet, { homely: home, fits }: Pick<Plan, 'homely' | 'fits'>) => (home && o.kind !== 'pe' && o.color !== 'vertjaune' ? !o.color || (o.kind === 'n') === (o.color === 'bleu') : wellColored(o) || (isToyNet(o) && isBench(fits)));
/** Fils à recolorer pour suivre le code usuel. Rend le même projet s'il n'y a rien à changer. */
export function recolor(p: Project, plan: Plan): { p: Project; n: number } {
  const { links, net, homely: home } = plan, by = new Map(links.nets.map((o) => [o.root, o])); let n = 0;
  const folios = p.folios.map((f) => { let hit = false; const wires = f.wires.map((w) => { const at = net.wires.get(w.id), o = at === undefined ? undefined : by.get(net.uf.find(at)); if (!o || suits({ ...o, color: w.color }, plan)) return w; hit = true; n++; return { ...w, color: home && o.kind !== 'pe' && o.kind !== 'n' ? ('rouge' as const) : WANT[o.kind].ok[0] }; }); return hit ? { ...f, wires } : f; });
  return { p: n ? { ...p, folios } : p, n };
}

/** Contrôle d'une implantation. Les seuils viennent des NF EN 60204-1, NF EN IEC 61439-1 et NF C 15-100 ; ils sont indicatifs. */
export function checks(plan: Plan): Check[] {
  const { cabs, links, fits, net, homely: home } = plan;
  const out: Check[] = [], say = (box: string, level: Check['level'], text: string, norm?: string, ids?: string[], color = false) => out.push({ box, level, text, ...(norm ? { norm } : {}), ...(ids?.length ? { ids } : {}), ...(color ? { color } : {}) }), main = cabs[0];
  for (const c of cabs) {
    const e = c.enc, on = (...k: Item['on'][]) => c.items.filter((i) => k.includes(i.on)), gear = on('rail', 'plate'), dev = gear.filter((i) => i.look !== 'term' && i.look !== 'bar'), bench = dev.every((i) => /^(pcb|part|case)$/.test(i.look)), door = on('door').filter((i) => !i.id.endsWith('|poignée')), knob = c.items.find((i) => i.id.endsWith('|poignée')), terms = gear.filter((i) => i.look === 'term');
    if (!e) { if (c.kind === 'hydrau') say(c.key, 'ok', 'Distributeurs, pompe et réservoir séparés de l’armoire électrique.', 'NF EN 60204-1, § 11.2.2'); continue; }
    if (c.over) say(c.key, 'warn', `Le matériel ne tient pas dans ${e.name}. Choisissez une taille au-dessus ou créez un coffret auxiliaire.`);
    else if (dev.length || door.length) say(c.key, 'ok', `Tout le matériel tient dans ${e.name}${e.near ? ' (dimensions indicatives)' : ''}.`);
    const free = c.rails.filter((r) => r.spare).length;
    if (c.rails.length && dev.some((i) => i.on === 'rail')) { if (c.used > 0.8) say(c.key, 'info', `Les rails sont occupés à ${pct(c.used)} : il est d’usage de garder 20 % de réserve.`, home ? 'NF C 15-100' : undefined); else say(c.key, 'ok', `Réserve sur les rails : ${pct(1 - c.used)}${free ? `, dont ${free} rangée${free > 1 ? 's' : ''} libre${free > 1 ? 's' : ''}` : ''}.`, home ? 'NF C 15-100' : undefined); }
    if (c.ducts.length) { const f = Math.max(...c.ducts.map((d) => d.fill)); say(c.key, f > 0.7 ? 'warn' : 'ok', `Goulottes ${fr(c.ducts[0].v ? c.ducts[0].w : c.ducts[0].h)} × ${fr(c.ducts[0].d)} mm remplies au plus à ${pct(f)} (70 % admis).`); }
    // Hauteurs au-dessus du sol.
    const low = dev.filter((i) => up(c, i) < 400), high = dev.filter((i) => up(c, i) > 2000), lowT = terms.filter((i) => up(c, i) < 200), top = (l: Item[]) => list(l.map((i) => i.tag));
    const span = (l: Item[]) => { const y = l.map((i) => up(c, i)), a = m(Math.min(...y)), b = m(Math.max(...y)); return a === b ? `à ${a}` : `entre ${a} et ${b}`; };
    if (!home && !bench) { if (low.length || high.length) say(c.key, 'warn', `${top([...low, ...high])} : appareillage à placer entre 0,4 m et 2 m du sol.`, 'NF EN 60204-1, § 11.2.1'); else say(c.key, 'ok', `Appareillage ${span(dev)} du sol (0,4 à 2 m).`, 'NF EN 60204-1, § 11.2.1'); }
    if (home) { const y = dev.map((i) => up(c, i)); if (y.length) say(c.key, Math.min(...y) < 900 || Math.max(...y) > 1800 ? 'info' : 'ok', `Organes de manœuvre ${span(dev)} du sol (0,9 à 1,8 m).`, 'NF C 15-100'); }
    if (lowT.length) say(c.key, 'warn', 'Bornes à moins de 0,2 m du sol.', 'NF EN 60204-1, § 11.2.1');
    if (knob) { const h = up(c, knob); say(c.key, h > 1900 || h < 600 ? 'warn' : 'ok', `Poignée du sectionneur ${knob.tag} à ${m(h)} du sol (0,6 à 1,9 m, 1,7 m conseillé).`, 'NF EN 60204-1, § 5.3.4', knob.ids); }
    if (door.length && e.kind !== 'desk') { const bad = door.filter((i) => up(c, i) < 600 || up(c, i) > 2000); say(c.key, bad.length ? 'warn' : 'ok', bad.length ? `${top(bad)} : organes de service à placer entre 0,6 et 2 m du sol.` : `Commandes et voyants ${span(door)} du sol.`, 'NF EN 60204-1, § 10.1.2'); }
    const stop = door.filter((i) => i.look === 'mush' && i.col !== 'noir'); if (stop.length && e.kind !== 'desk') { const bad = stop.filter((i) => up(c, i) < 800 || up(c, i) > 1600); say(c.key, bad.length ? 'info' : 'ok', bad.length ? `${top(bad)} : arrêt d’urgence à rapprocher de la zone 0,8 à 1,6 m.` : `Arrêt d’urgence ${top(stop)} à portée de main, entre 0,8 et 1,6 m.`, 'NF EN IEC 61439-1, § 8.5.5', stop.flatMap((i) => i.ids)); }
    const idle = isPad(c) ? links.cables.filter((k) => (k.from === c.key || k.to === c.key) && k.cores.some((q) => q.kind === 'pe')) : []; if (idle.length) say(c.key, 'ok', `Boîte en matière isolante : le vert/jaune de ${list(idle.map((k) => k.id))} y reste isolé, en attente.`);
    if (door.length && e.kind !== 'buttons' && e.brand && e.kind !== 'junction') say(c.key, 'ok', 'Porte reliée à la terre par une tresse, côté charnières.', 'NF EN 60204-1, § 8.2.3');
    if (terms.length) { const kinds = new Set(terms.map((i) => i.tag)); if (kinds.size > 1) say(c.key, 'ok', `Bornes de puissance et de commande sur des borniers distincts : ${list([...kinds])}.`, 'NF EN 60204-1, § 11.2.2'); }
    // Échauffement, avec une température ambiante de 40 °C au plus.
    if (c.loss > 5) say(c.key, c.dT > 25 ? 'warn' : c.dT > 15 ? 'info' : 'ok', `Pertes estimées à ${fr(Math.round(c.loss))} W : intérieur ${fr(Math.round(c.dT))} °C au-dessus de l’ambiance${c.dT > 25 ? '. Prévoyez une ventilation ou un coffret plus grand.' : c.dT > 15 ? '. Une ventilation est à étudier.' : '.'}`, 'CEI 60890, simplifiée');
    if (dev.some((i) => i.look === 'drive') && dev.some((i) => i.look === 'plc')) say(c.key, 'ok', 'Variateur et automate sur des rangées différentes ; 50 mm libres au-dessus et au-dessous du variateur.');
    else if (dev.some((i) => i.look === 'drive')) say(c.key, 'ok', '50 mm libres au-dessus et au-dessous du variateur.');
  }
  // Verrouillages mécaniques : deux contacteurs identiques, côte à côte sur le même rail.
  for (const a of fits) for (const { key, gap, e } of a.locks ?? []) {
    const b = fits.find((f) => f.g.key === key)!, at = (f: Fit) => cabs.flatMap((c) => c.items.filter((i) => i.f === f).map((i) => ({ c, i })))[0], p = at(a), q = at(b), size = (f: Fit) => (f.product.a ? ` (${fr(f.product.a)} A)` : ''), who = `${a.g.m.s.tag || a.g.name} et ${b.g.m.s.tag || b.g.name}`, tell = (level: Check['level'], text: string) => say(p?.c.key ?? main?.key ?? '', level, text, 'NF EN 60204-1, § 9.3.4', [a, b].flatMap((f) => f.g.all.map((d) => d.s.id)));
    if (!p || !q || p.c !== q.c) tell('warn', `${who} : verrouillage mécanique impossible, les deux contacteurs ne sont pas dans le même coffret.`);
    else if ([a, b].some((f) => f.product.look !== 'contactor')) tell('warn', `${who} : aucun verrouillage mécanique connu pour ce type de contacteur.`);
    else if (Math.abs(p.i.y + p.i.h / 2 - q.i.y - q.i.h / 2) > 1 || Math.abs(Math.abs(p.i.x + p.i.w / 2 - q.i.x - q.i.w / 2) - (p.i.w + q.i.w) / 2 - gap) > 1) tell('warn', `${who} ne peuvent pas être côte à côte : un contacteur n’a que deux côtés, donc deux verrouillages mécaniques au plus.`);
    else if (a.product.a !== b.product.a && !a.own && !b.own) tell('warn', `${a.g.m.s.tag}${size(a)} et ${b.g.m.s.tag}${size(b)} : un verrouillage mécanique se monte entre deux contacteurs identiques.`);
    else if (e.ref) tell('ok', `${who} côte à côte, liés par leur verrouillage mécanique ${e.ref}.`);
    else tell('info', `${who} côte à côte. ${e.name}${/ : /.test(e.name) ? '' : ' : accessoire à choisir chez le fabricant'}.`);
  }
  // Tête d'installation : appareils que la tension du réseau atteint sans passer par un autre.
  const feed = links.cables.find((k) => k.feed), inlet = cabs.find((c) => c.key === feed?.from) ?? main;
  if (feed && inlet) {
    if (home) { const rc = cabs.flatMap((c) => c.items).filter((i) => i.look === 'rccb' || /différentiel/i.test(i.name)); if (rc.length) say(inlet.key, 'ok', `Protection différentielle : ${list(rc.map((i) => i.tag))}.`, 'NF C 15-100', rc.flatMap((i) => i.ids)); else say(inlet.key, 'warn', 'Aucun dispositif différentiel 30 mA dans le tableau.', 'NF C 15-100'); }
    else {
      const wide = net.uf.clone(); for (const y of net.syms) if (/^x-/.test(y.def.id)) for (const c of y.def.sim?.contacts ?? []) wide.union(y.nodes[c.a], y.nodes[c.b]);
      const hot = new Set(links.nets.filter((o) => o.feed && o.kind !== 'n' && o.kind !== 'pe').map((o) => wide.find(o.root))), taps = fits.filter((f) => !/^x-/.test(f.def) && links.nets.some((o) => hot.has(wide.find(o.root)) && o.ends.some((e) => e.f === f)));
      const isCut = (f: Fit) => f.product.look === 'switch' || f.def === 'q-sf3', isGuard = (f: Fit) => /^(gv|gvp|mcb|rccb|fuse)$/.test(f.product.look), cut = taps.filter(isCut), rest = taps.filter((f) => !isCut(f)), bare = rest.filter((f) => !isGuard(f));
      const who = (l: Fit[]) => { const u = [...new Set(l.map((f) => f.g.m.s.tag || f.g.name))]; return u.length > 1 && u.length < 7 ? `${u.slice(0, -1).join(', ')} et ${u[u.length - 1]}` : list(u); }, ids = (l: Fit[]) => l.flatMap((f) => f.g.all.map((d) => d.s.id)), norm = 'NF EN 60204-1, § 5.3', one = rest.length < 2;
      if (cut.length > 1) say(inlet.key, 'info', `L’arrivée se partage entre ${who(cut)} : aucun ne coupe toute l’installation. Un seul sectionneur général, en tête, est plus sûr.`, norm, ids(cut));
      else if (cut.length) say(inlet.key, 'ok', `Coupure générale par ${who(cut)}, en tête de l’arrivée.`, norm, ids(cut));
      if (cut.length && rest.length) say(inlet.key, 'info', `${who(rest)} : ${one ? 'raccordé' : 'raccordés'} avant ${who(cut)}, donc encore sous tension quand la coupure générale est ouverte. À réserver aux circuits qui doivent rester alimentés, avec une étiquette d’avertissement.`, 'NF EN 60204-1, § 5.3.5', ids(rest));
      if (!cut.length && (bare.length || !rest.length)) say(inlet.key, 'warn', `Aucun organe de coupure générale sur l’arrivée du réseau${bare.length ? ` : ${who(bare)} y ${bare.length > 1 ? 'sont raccordés' : 'est raccordé'} directement` : ''}.`, norm, ids(bare));
      else if (!cut.length) say(inlet.key, 'info', one ? `L’arrivée aboutit à ${who(rest)}. Ajoutez un interrupteur-sectionneur général, ou vérifiez que cet appareil convient au sectionnement.` : `L’arrivée se partage entre ${who(rest)}, sans organe qui coupe l’ensemble. Ajoutez un interrupteur-sectionneur général.`, norm, ids(rest));
    }
  }
  if (feed && !home && fits.some((f) => /^(motor|cyl|drive)$/.test(f.product.look)) && !net.syms.some((y) => /^au-/.test(y.def.id) || y.def.id === 'sec-rope')) say(main?.key ?? '', 'info', 'Aucun arrêt d’urgence sur le schéma. L’analyse des risques dit s’il est nécessaire.', 'NF EN 60204-1, § 9.2');
  // Schéma incomplet : ce qui manque sur le plan n'est pas passé sous silence.
  const bare = [...new Set(links.nets.filter((o) => o.bare && o.ends.length).map((o) => o.name).filter(Boolean))]; if (bare.length) say(main?.key ?? '', 'info', `Aucune alimentation dessinée pour ${list(bare)}. Ajoutez-la au schéma pour qu’elle figure dans ${home ? 'le tableau' : 'l’armoire'}.`);
  const held = new Set(fits.flatMap((f) => f.g.all.map((d) => d.s.id))), lone = net.syms.filter((y) => y.def.family === 'slave' && !held.has(y.s.id)), who = [...new Set(lone.map((y) => y.s.tag).filter(Boolean))]; if (lone.length) say('', 'warn', `Contacts dessinés sans leur appareil${who.length ? ` : ${list(who)}` : ''}. Dessinez l’appareil (bobine, relais thermique…) ou corrigez le repère pour qu’il figure sur le plan.`, undefined, lone.map((y) => y.s.id));
  // Couleurs et sections des conducteurs.
  const wires = links.nets.filter((o) => o.ends.length + (o.feed || o.kind === 'pe' ? 1 : 0) > 1 && o.color), off = wires.flatMap((o) => { const c = (o.colors ?? [o.color!]).find((x) => !suits({ ...o, color: x }, plan)); return c ? [{ ...o, color: c }] : []; }), names = (l: LinkNet[]) => list(l.map((o) => o.name).filter(Boolean), 4), ends = (l: LinkNet[]) => l.flatMap((o) => o.ends.map((e) => e.sym)); let fine = true;
  const earth = off.filter((o) => o.kind === 'pe'), other = off.filter((o) => o.kind !== 'pe' && o.color !== 'vertjaune');
  if (earth.length) { fine = false; say('', 'warn', `Terre : ${earth.length > 1 ? `${earth.length} liaisons ne sont pas` : 'une liaison n’est pas'} en vert/jaune.`, home ? 'NF C 15-100' : 'NF EN 60204-1, § 13.2.2', ends(earth), true); }
  if (!home && other.length) { fine = false; say('', 'info', `Fils hors du code couleur usuel : ${(['ph', 'n', 'ac', 'dc'] as WireKind[]).map((k) => [k, other.filter((o) => o.kind === k)] as const).filter(([, l]) => l.length).map(([k, l]) => `${WHAT[k]} en ${WANT[k].name} attendu${names(l) ? ` (${names(l)})` : ''}`).join(' ; ')}.`, 'NF EN 60204-1, § 13.2', ends(other), true); }
  if (home && other.length) { fine = false; say('', 'warn', `Bleu clair réservé au neutre : ${names(other) || (other.length > 1 ? `${other.length} liaisons à corriger` : 'une liaison à corriger')}.`, 'NF C 15-100', ends(other), true); }
  const green = off.filter((o) => o.kind !== 'pe' && o.color === 'vertjaune'); if (green.length) { fine = false; say('', 'warn', `Vert/jaune réservé à la terre : ${names(green) || 'une liaison à corriger'}.`, home ? 'NF C 15-100' : 'NF EN 60204-1, § 13.2.2', ends(green), true); }
  if (fine && wires.some((o) => !o.ends.every((e) => isToy(e.f)))) say('', 'ok', home ? 'Bleu clair réservé au neutre, vert/jaune à la terre.' : 'Couleurs des fils : puissance, commande et terre conformes au code usuel.', home ? 'NF C 15-100' : 'NF EN 60204-1, § 13.2');
  const thin = links.nets.filter((o) => o.min && o.mm2 < o.min * 0.99); if (thin.length) say('', 'warn', `Section trop faible pour la protection en amont : ${list(thin.map((o) => `${o.name || 'fil'} (${fr(o.mm2)} mm² au lieu de ${fr(o.min!)})`), 4)}.`, home ? 'NF C 15-100' : 'NF EN 60204-1, § 12.4', ends(thin)); else if (links.nets.some((o) => o.min)) say('', 'ok', 'Sections des conducteurs adaptées au calibre des protections.', home ? 'NF C 15-100' : 'NF EN 60204-1, § 12.4');
  const rank = { warn: 0, info: 1, ok: 2 }; return out.map((c, i) => [c, i] as const).sort(([a, i], [b, k]) => rank[a.level] - rank[b.level] || i - k).map(([c]) => c);
}
