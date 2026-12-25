/**
 * Parcours complets dans un vrai navigateur, au doigt, sur un écran de tablette.
 *   npm run build && npm run e2e            (SHOTS=dossier pour garder des captures, ONLY=edition,dossier,renvois,ensembles,fluides,programme,arduino,securite,android,modeles,implantation,ecrans pour choisir)
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { preview } from 'vite';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
// Le port suivant est pris si celui-ci est occupé : plusieurs groupes peuvent tourner en même temps.
const server = process.env.URL ? null : await preview({ preview: { port: 4179 }, logLevel: 'silent' });
const URL_ = process.env.URL ?? server.resolvedUrls.local[0];

const browser = await chromium.launch();
let failed = 0;

async function open(viewport = { width: 1180, height: 820 }, extra = {}, init) {
  const ctx = await browser.newContext({ viewport, hasTouch: true, locale: 'fr-FR', acceptDownloads: true, ...extra });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage(), problems = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => problems.push(`exception : ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console : ${m.text()}`); });
  await page.goto(URL_);
  await page.waitForSelector('.home');
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ x: p.x, y: p.y, id })) });
  const u = {
    ctx, page, problems,
    shot: (n) => (shots ? page.waitForTimeout(250).then(() => page.screenshot({ path: `${shots}/${n}.png` })) : null),
    /** coordonnées du folio vers l'écran */
    async at(x, y) {
      return page.evaluate(([x, y]) => {
        const c = document.querySelector('.canvas'), r = c.getBoundingClientRect(), m = c.querySelector('svg > g').transform.baseVal[0].matrix;
        return { x: r.left + m.e + x * m.a, y: r.top + m.f + y * m.d };
      }, [x, y]);
    },
    async tap(x, y) { const p = await u.at(x, y); await touch('touchStart', [p]); await touch('touchEnd', []); await page.waitForTimeout(40); },
    async hold(x, y, ms = 700) { const p = await u.at(x, y); await touch('touchStart', [p]); await page.waitForTimeout(ms); await touch('touchEnd', []); await page.waitForTimeout(40); },
    async press(x, y) { await touch('touchStart', [await u.at(x, y)]); await page.waitForTimeout(140); },
    async release() { await touch('touchEnd', []); await page.waitForTimeout(140); },
    async swipe(a, b, n = 8) {
      await touch('touchStart', [a]);
      for (let i = 1; i <= n; i++) { await touch('touchMove', [{ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }]); await page.waitForTimeout(12); }
      await touch('touchEnd', []);
      await page.waitForTimeout(60);
    },
    async drag(x1, y1, x2, y2) { await u.swipe(await u.at(x1, y1), await u.at(x2, y2)); },
    async pinch(cx, cy, d1, d2) {
      const f = (d) => [{ x: cx - d, y: cy }, { x: cx + d, y: cy }];
      await touch('touchStart', f(d1));
      for (let i = 1; i <= 8; i++) await touch('touchMove', f(d1 + ((d2 - d1) * i) / 8));
      await touch('touchEnd', []);
      await page.waitForTimeout(60);
    },
    /** projet tel qu'il est réellement enregistré */
    async saved() {
      await page.waitForSelector('.saved.ok', { state: 'attached' });
      return page.evaluate(async () => {
        const db = await new Promise((r) => { const q = indexedDB.open('schemelec'); q.onsuccess = () => r(q.result); });
        const get = (s, k) => new Promise((r) => { const q = db.transaction(s).objectStore(s).get(k); q.onsuccess = () => r(q.result); });
        const p = await get('projects', await get('kv', 'last'));
        db.close();
        return p;
      });
    },
    async add(id, cat) {
      if (!(await page.$('#sym-search'))) await page.tap('[data-panel=symbols]');
      if (cat) { const back = await page.$('.p-head [aria-label=Retour]'); if (back) await back.tap(); await page.tap(`[data-cat=${cat}]`); }
      await page.tap(`[data-sym="${id}"]`);
      await page.waitForTimeout(40);
    },
  };
  return u;
}
async function scenario(u, name, fn) {
  const n = u.problems.length;
  try { await fn(); if (u.problems.length > n) throw new Error(u.problems.slice(n).join('\n')); console.log(`✓ ${name}`); } catch (e) { failed++; await u.shot(`echec-${name.slice(0, 20).replace(/\W+/g, '-')}`)?.catch(() => undefined); console.log(`✗ ${name}\n   ${e.stack}`); }
}

async function edition() {
const u = await open(), { page } = u;

await scenario(u, 'créer un schéma vierge et enchaîner des symboles au toucher', async () => {
  await page.tap('[data-testid=new-project]');
  await page.waitForSelector('.editor');
  await u.add('bp-nc', 'cmd');
  await u.add('bp-no');
  await u.add('km-coil', 'pre');
  const p = await u.saved(), f = p.folios[0];
  assert.deepEqual(f.syms.map((s) => s.tag), ['S1', 'S2', 'KM1']);
  assert.equal(f.wires.length, 2, 'les symboles enchaînés sont raccordés');
  await u.shot('10-chaine');
});

await scenario(u, 'renommer un composant par double toucher', async () => {
  const s = (await u.saved()).folios[0].syms[1];
  await page.tap('[data-tool=select]');
  await u.tap(s.x, s.y + 30); await u.tap(s.x, s.y + 30);
  await page.waitForSelector('.rename');
  await page.fill('#rn-tag', 'S10');
  await page.fill('#rn-label', 'Marche convoyeur');
  await page.fill('#rn-value', '1 NO vert');
  await u.shot('11-renommer');
  await page.tap('[data-testid=rename-ok]');
  const n = (await u.saved()).folios[0].syms[1];
  assert.deepEqual([n.tag, n.label, n.value], ['S10', 'Marche convoyeur', '1 NO vert']);
});

await scenario(u, 'changer la couleur d’un fil, dont vert et jaune', async () => {
  const w = (await u.saved()).folios[0].wires[0], a = w.pts[0], b = w.pts[1];
  await u.tap((a.x + b.x) / 2, (a.y + b.y) / 2);
  await page.waitForSelector('.selbar .swatches');
  for (const [name, id] of [['Rouge', 'rouge'], ['Bleu', 'bleu'], ['Noir', 'noir'], ['Vert', 'vert'], ['Jaune', 'jaune'], ['Vert/jaune', 'vertjaune']]) {
    await page.tap(`.selbar .sw[title="${name}"]`);
    assert.equal((await u.saved()).folios[0].wires[0].color, id);
  }
  await u.shot('12-couleur');
});

await scenario(u, 'glisser un symbole depuis la bibliothèque', async () => {
  await page.tap('[data-panel=symbols]').catch(() => undefined);
  if (!(await page.$('#sym-search'))) await page.tap('[data-panel=symbols]');
  await page.fill('#sym-search', 'voyant');
  const n = (await u.saved()).folios[0].syms.length;
  const box = await (await page.waitForSelector('[data-sym="h-lamp"], [data-sym="h-green"]')).boundingBox();
  const to = await u.at(860, 400);
  await u.swipe({ x: box.x + 40, y: box.y + 40 }, { x: to.x, y: to.y + 56 }, 14);
  const f = (await u.saved()).folios[0];
  assert.equal(f.syms.length, n + 1);
  const s = f.syms.at(-1);
  assert.ok(Math.abs(s.x - 860) <= 20 && Math.abs(s.y + 30 - 400) <= 40, `posé en ${s.x},${s.y}`);
  await page.fill('#sym-search', '');
});

await scenario(u, 'lâcher en plein mouvement : le composant va là où le doigt se lève', async () => {
  const cdp = await u.ctx.newCDPSession(page);
  const ev = (type, p, buttons) => cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', buttons, clickCount: 1 });
  // Le dernier déplacement signalé s'arrête en chemin, comme sur une tablette lente.
  const lancer = async (a, b, c) => { await ev('mouseMoved', a, 0); await ev('mousePressed', a, 1); await ev('mouseMoved', { x: a.x + 12, y: a.y }, 1); await ev('mouseMoved', b, 1); await ev('mouseReleased', c, 0); await page.waitForTimeout(80); };
  const last = async () => (await u.saved()).folios[0].syms.at(-1);
  await page.fill('#sym-search', 'poussoir'); await page.waitForTimeout(200);
  const t = await (await page.waitForSelector('[data-sym="bp-no"]')).boundingBox(), n = (await u.saved()).folios[0].syms.length;
  const but = { x: 760, y: 560 };
  await lancer({ x: t.x + 30, y: t.y + 30 }, { x: 620, y: 300 }, but);
  assert.equal((await u.saved()).folios[0].syms.length, n + 1);
  const s = await last(), box = await u.at(s.x, s.y + 30);
  assert.ok(Math.hypot(box.x - but.x, box.y - but.y) < 45, `posé en ${s.x},${s.y}`);
  await lancer(box, await u.at(s.x + 40, s.y + 30), await u.at(s.x + 100, s.y + 70));
  const m = await last();
  assert.deepEqual([m.id, m.x, m.y], [s.id, s.x + 100, s.y + 40]);
  await page.tap('[aria-label=Annuler]'); await page.tap('[aria-label=Annuler]');
  assert.equal((await u.saved()).folios[0].syms.length, n);
  await page.fill('#sym-search', '');
});

await scenario(u, 'tracer un fil d’une borne à l’autre', async () => {
  const f = (await u.saved()).folios[0], lamp = f.syms.at(-1), coil = f.syms[2];
  await page.tap('[data-panel=wires]');
  await page.tap('.wirec[data-color=bleu]');
  await u.drag(coil.x, coil.y + 60, lamp.x, lamp.y + 60);
  const g = (await u.saved()).folios[0], w = g.wires.at(-1);
  assert.equal(g.wires.length, f.wires.length + 1);
  assert.equal(w.color, 'bleu');
  assert.deepEqual([w.pts[0], w.pts.at(-1)], [{ x: coil.x, y: coil.y + 60 }, { x: lamp.x, y: lamp.y + 60 }]);
  // En deux touchers également
  await u.tap(f.syms[0].x, f.syms[0].y); await u.tap(lamp.x, lamp.y);
  const h = (await u.saved()).folios[0];
  assert.equal(h.wires.length, g.wires.length + 1);
  assert.deepEqual(h.wires.at(-1).pts.at(-1), { x: lamp.x, y: lamp.y });
  await u.shot('13-fils');
  await page.tap('.hint .strong');
});

await scenario(u, 'déplacer, pivoter, supprimer, annuler et rétablir', async () => {
  const f = (await u.saved()).folios[0], lamp = f.syms.at(-1);
  await u.drag(lamp.x, lamp.y + 30, lamp.x + 80, lamp.y + 70);
  let g = (await u.saved()).folios[0];
  const l2 = g.syms.find((s) => s.id === lamp.id);
  assert.deepEqual([l2.x, l2.y], [lamp.x + 80, lamp.y + 40]);
  assert.ok(g.wires.some((w) => w.pts.at(-1).x === l2.x && w.pts.at(-1).y === l2.y), 'le fil suit le symbole');
  await page.tap('[data-testid=rotate]');
  g = (await u.saved()).folios[0];
  assert.equal(g.syms.at(-1).rot, 90);
  await u.shot('14-pivot');
  await page.tap('[data-testid=undo]');
  assert.equal((await u.saved()).folios[0].syms.at(-1).rot, 0);
  await u.tap(l2.x, l2.y + 30);
  await page.tap('[data-testid=delete]');
  assert.equal((await u.saved()).folios[0].syms.length, f.syms.length - 1);
  await page.tap('.toast button');
  assert.equal((await u.saved()).folios[0].syms.length, f.syms.length);
  await page.tap('[data-testid=redo]');
  assert.equal((await u.saved()).folios[0].syms.length, f.syms.length - 1);
  await page.tap('[data-testid=undo]');
});

await scenario(u, 'zoomer à deux doigts et déplacer la vue', async () => {
  const z = async () => parseInt(await page.textContent('.zoom output'), 10), a = await z(), before = JSON.stringify((await u.saved()).folios);
  const c = await page.locator('.canvas').boundingBox();
  await u.pinch(c.x + c.width / 2, c.y + c.height / 2, 60, 150);
  assert.ok((await z()) > a * 1.8, `zoom ${a} vers ${await z()}`);
  const p0 = await u.at(0, 0);
  await u.swipe({ x: c.x + 60, y: c.y + 120 }, { x: c.x + 160, y: c.y + 180 });
  const p1 = await u.at(0, 0);
  assert.ok(Math.abs(p1.x - p0.x - 100) < 8 && Math.abs(p1.y - p0.y - 60) < 8, 'la vue suit le doigt');
  await page.tap('[aria-label="Voir tout le folio"]');
  assert.equal(JSON.stringify((await u.saved()).folios), before, 'le schéma est intact');
});

await scenario(u, 'sélection multiple par appui long puis duplication', async () => {
  const f = (await u.saved()).folios[0];
  await page.tap('[data-tool=select]');
  await u.hold(f.syms[0].x, f.syms[0].y + 30);
  await u.tap(f.syms[1].x, f.syms[1].y + 30);
  assert.equal(await page.textContent('.selbar .count'), '2 sélectionnés');
  await page.tap('.selbar [title=Dupliquer]');
  const g = (await u.saved()).folios[0];
  assert.equal(g.syms.length, f.syms.length + 2);
  assert.equal(new Set(g.syms.map((s) => s.tag)).size, g.syms.length, 'repères uniques');
  await page.tap('[data-testid=undo]');
});

await scenario(u, 'créer un symbole personnalisé et le poser', async () => {
  await page.tap('[data-panel=mine]');
  await page.tap('[data-testid=new-symbol]');
  await page.waitForSelector('.creator');
  const c = await page.locator('[data-testid=creator-canvas]').boundingBox(), k = Math.min(c.width, c.height) / 320;
  const q = (x, y) => ({ x: c.x + c.width / 2 + x * k, y: c.y + c.height / 2 + y * k });
  const tapAt = (x, y) => { const p = q(x, y); return page.touchscreen.tap(p.x, p.y); };
  await page.tap('[data-ctool=rect]'); await u.swipe(q(-30, -20), q(30, 20));
  await page.tap('[data-ctool=line]'); await u.swipe(q(0, -60), q(0, -20)); await u.swipe(q(0, 20), q(0, 60));
  await page.tap('[data-ctool=arc]'); await u.swipe(q(-15, 0), q(15, 0));
  await page.tap('[data-ctool=circle]'); await u.swipe(q(0, 0), q(10, 0));
  await page.tap('[data-ctool=text]'); await tapAt(20, 10);
  await page.fill('#t-s', 'VX'); await page.press('#t-s', 'Enter');
  await page.tap('[data-ctool=term]'); await tapAt(0, -60); await tapAt(0, 60);
  await page.tap('[data-testid=save-symbol]');
  assert.match(await page.textContent('.err'), /nom/);
  await page.fill('#c-name', 'Vérin spécial'); await page.fill('#c-prefix', 'YV'); await page.selectOption('#c-kind', 'load');
  await u.shot('15-createur');
  await page.tap('[data-testid=save-symbol]');
  await page.waitForSelector('.creator', { state: 'detached' });
  const n = (await u.saved()).folios[0].syms.length;
  await page.tap('.panel .tile');
  const p = await u.saved(), s = p.folios[0].syms.at(-1), d = p.custom[s.def];
  assert.equal(p.folios[0].syms.length, n + 1);
  assert.equal(s.tag, 'YV1');
  assert.equal(d.shapes.length, 8);
  assert.deepEqual(d.terms.map((t) => [t.x, t.y, t.dir]), [[0, 0, 'N'], [0, 120, 'S']]);
  await u.shot('16-symbole-perso');
});

await scenario(u, 'retrouver le projet après rechargement', async () => {
  const a = await u.saved();
  await page.reload();
  await page.waitForSelector('.editor');
  const b = await u.saved();
  assert.deepEqual(b.folios, a.folios);
  await page.tap('.home-b');
  await page.waitForSelector('.card[data-project]');
  await u.shot('17-accueil');
});

await u.ctx.close();
}

async function dossier() {
const u = await open(), { page } = u;
await scenario(u, 'simuler un démarrage direct au doigt', async () => {
  await page.tap('[data-template=direct]');
  await page.waitForSelector('.editor');
  const f = (await u.saved()).folios[1], tag = (t, d) => f.syms.find((s) => s.tag === t && (!d || s.def === d));
  await page.tap('[data-testid=sim]');
  await page.waitForTimeout(150);
  const act = async () => (await page.$$eval('.act', (e) => e.map((x) => x.textContent))).sort();
  assert.deepEqual(await act(), []);
  const s2 = tag('S2'), s1 = tag('S1'), au = tag('S0'), f1 = tag('F1', 'f-th-nc');
  await u.press(s2.x, s2.y + 30); await u.release();
  assert.deepEqual(await act(), ['H1', 'KM1', 'M1'], 'automaintien');
  await u.shot('18-simulation');
  await page.tap('.tabs button:first-child'); await page.waitForTimeout(150);
  await u.shot('19-puissance');
  await page.tap('.tabs button:nth-child(2)'); await page.waitForTimeout(100);
  await u.press(s1.x, s1.y + 30); await u.release();
  assert.deepEqual(await act(), []);
  await u.press(s2.x, s2.y + 30); await u.release();
  await u.tap(au.x, au.y + 30); await page.waitForTimeout(120);
  assert.deepEqual(await act(), [], "l'arrêt d'urgence coupe et reste enfoncé");
  await u.press(s2.x, s2.y + 30); assert.deepEqual(await act(), []); await u.release();
  await u.tap(au.x, au.y + 30); await u.press(s2.x, s2.y + 30); await u.release();
  assert.deepEqual(await act(), ['H1', 'KM1', 'M1']);
  await u.tap(f1.x, f1.y + 30); await page.waitForTimeout(120);
  assert.deepEqual(await act(), ['H2'], 'défaut thermique signalé');
  await page.tap('[data-testid=sim]');
});

await scenario(u, 'gérer les folios, la nomenclature et la vérification', async () => {
  await page.tap('.tabs .add');
  assert.equal((await u.saved()).folios.length, 3);
  await page.tap('[data-panel=folios]');
  await u.shot('20-folios');
  await page.tap('.folios li:nth-child(3) [aria-label=Supprimer]');
  assert.equal((await u.saved()).folios.length, 2);
  await page.tap('[data-panel=bom]');
  assert.ok((await page.$$('.bom li')).length > 6);
  await u.shot('21-materiel');
  await page.tap('.bom li:nth-child(2) button');
  await page.waitForTimeout(60);
  await page.tap('[data-testid=check]');
  await page.waitForSelector('.ok-box');
  await page.tap('.modal [aria-label=Fermer]');
  await page.tap('[data-panel=project]');
  await page.fill('#m-client', 'Client exemple'); await page.press('#m-client', 'Enter');
  assert.equal((await u.saved()).meta.client, 'Client exemple');
  await u.shot('22-projet');
});

await scenario(u, 'exporter en PDF, PNG, SVG, CSV et fichier projet', async () => {
  await page.tap('[data-testid=export]');
  await u.shot('23-export');
  const files = {};
  for (const [id, head, min] of [['pdf', '%PDF', 20000], ['png', '\x89PNG', 60000], ['svg', '<?xml', 60000], ['csv', '\ufeffRep', 200], ['json', '{', 2000]]) {
    const [d] = await Promise.all([page.waitForEvent('download'), page.tap(`[data-export=${id}]`)]);
    const path = await d.path(), buf = readFileSync(path);
    files[id] = path;
    assert.ok(statSync(path).size > min, `${id} : ${statSync(path).size} octets`);
    if (id !== 'csv') assert.ok(buf.toString('latin1').startsWith(head), id);
    if (shots) await d.saveAs(`${shots}/export.${id}`);
    await page.waitForTimeout(100);
  }
  await page.tap('.modal [aria-label=Fermer]');
  const p = await u.saved();
  await page.tap('.home-b'); await page.waitForSelector('.home');
  await page.setInputFiles('#import', { name: 'a.json', mimeType: 'application/json', buffer: readFileSync(files.json) });
  await page.waitForSelector('.editor');
  await page.waitForTimeout(150);
  const q = await u.saved();
  assert.notEqual(q.id, p.id);
  assert.deepEqual(q.folios, p.folios);
  await page.tap('.home-b'); await page.waitForSelector('.home');
  await page.setInputFiles('#import', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from('{"v":2}') });
  await page.waitForSelector('.toast');
  assert.match(await page.textContent('.toast'), /n'est pas un projet/);
});

await scenario(u, 'renommer, dupliquer et supprimer un projet', async () => {
  const n = await page.locator('.card[data-project]').count();
  const first = page.locator('.card[data-project]').first();
  await first.locator('.ico').tap(); await first.getByText('Renommer').tap();
  await first.locator('input').fill('Armoire 12'); await first.locator('.mini').tap();
  await page.waitForSelector('text=Armoire 12');
  await first.locator('.ico').tap(); await first.getByText('Dupliquer').tap();
  await page.waitForSelector('text=Armoire 12 (copie)');
  const copy = page.locator('.card[data-project]', { hasText: 'Armoire 12 (copie)' });
  await copy.locator('.ico').tap(); await copy.getByText('Supprimer').tap(); await copy.locator('.mini.danger').tap();
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.card[data-project]').count(), n);
});

await u.ctx.close();
}

async function renvois() {
const u = await open(), { page } = u;

await scenario(u, 'renvoi de folio : créer l’arrivée, passer de l’un à l’autre, simuler', async () => {
  await page.tap('[data-testid=new-project]');
  await page.waitForSelector('.editor');
  await u.add('pot-24', 'alim'); await u.add('sa-2', 'cmd'); await u.add('rv-out', 'alim');
  assert.equal((await u.saved()).folios[0].wires.length, 2, 'le renvoi se raccorde sous la sélection');
  await page.tap('[data-testid=jump]');
  await u.shot('70-renvoi');
  await page.tap('[data-testid=jump-new]');
  await page.waitForFunction(() => document.querySelector('.selbar [data-testid=jump] b')?.textContent.startsWith('1-'));
  let p = await u.saved();
  const [out, back] = [p.folios[0].syms[2], p.folios[1].syms[0]];
  assert.deepEqual([out.def, back.def, out.tag, back.tag], ['rv-out', 'rv-in', 'RF1', 'RF1']);
  // La suite du circuit se raccorde comme d'habitude.
  await u.add('h-lamp', 'sig'); await u.add('pot-0', 'alim');
  assert.equal((await u.saved()).folios[1].wires.length, 1);
  await page.tap('[data-testid=rotate]'); await page.tap('[data-testid=rotate]');
  p = await u.saved();
  const lamp = p.folios[1].syms[1], zero = p.folios[1].syms[2];
  await page.tap('[data-tool=select]');
  await u.drag(zero.x, zero.y + 4, lamp.x, lamp.y + 100);
  await u.shot('71-arrivee');
  // D'un bout à l'autre, d'un seul toucher.
  await u.tap(back.x, back.y + 12);
  await page.tap('[data-testid=jump]');
  await page.waitForFunction(() => document.querySelector('.selbar [data-testid=jump] b')?.textContent.startsWith('2-'));
  assert.match(await page.textContent('.canvas svg'), /RF1.*2-/);
  // Le panneau Folios les liste.
  await page.tap('[data-panel=folios]');
  assert.deepEqual(await page.locator('.jumps .chip').allTextContents().then((l) => l.map((x) => x.split(' ')[0])), ['Départ', 'Arrivée']);
  await page.locator('.jumps .chip').last().scrollIntoViewIfNeeded();
  await u.shot('72-folios');
});

await scenario(u, 'le PDF conduit d’un renvoi à l’autre', async () => {
  await page.tap('[data-testid=export]');
  const [d] = await Promise.all([page.waitForEvent('download'), page.tap('[data-export=pdf]')]);
  const pdf = readFileSync(await d.path()).toString('latin1');
  assert.equal(pdf.match(/\/Subtype \/Link/g)?.length, 2);
  await page.tap('.modal [aria-label=Fermer]');
});
await u.ctx.close();
}

async function ensembles() {
const u = await open(), { page } = u;
const act = async () => (await page.$$eval('.act', (e) => e.map((x) => x.textContent))).sort();
const poser = async (cat, id) => { await u.add(`blk:${id}`, cat); return page.textContent('.toast span'); };
const vide = async () => { const r = await page.locator('.canvas').boundingBox(); await page.touchscreen.tap(r.x + r.width - 16, r.y + r.height / 2); };

await scenario(u, 'poser un ensemble : sa commande reprend ses repères et le départ démarre', async () => {
  await page.tap('[data-testid=new-project]'); await page.waitForSelector('.editor');
  await page.tap('[data-cat=ens]'); await u.shot('50-ensembles'); await page.tap('.p-head [aria-label=Retour]');
  assert.match(await poser('ens', 'p-reverse'), /Blocs commande/);
  await u.shot('51-puissance');
  assert.match(await poser('bcmd', 'c-reverse'), /folio 2.*reliée à Q1, KM1, KM2\..*24 V~/);
  await u.shot('52-commande');
  const p = await u.saved(), [a, f] = p.folios;
  assert.equal(p.folios.length, 2);
  assert.deepEqual([...new Set(a.syms.map((s) => s.tag).filter((t) => /^(Q|KM|M)\d/.test(t)))].sort(), ['KM1', 'KM2', 'M1', 'Q1']);
  assert.ok(a.syms.some((s) => s.def.startsWith('km-vm')), 'verrouillage mécanique dessiné');
  await page.tap('[data-testid=check]'); await page.waitForSelector('.ok-box'); await page.tap('.modal [aria-label=Fermer]');
  const bp = (t) => f.syms.find((s) => s.tag === t && s.def.startsWith('bp-')), push = async (t) => { const s = bp(t); await u.press(s.x, s.y + 30); await u.release(); };
  await page.tap('[data-testid=sim]'); await page.waitForTimeout(150);
  await push('S2'); assert.deepEqual(await act(), ['H1', 'KM1', 'M1'], 'marche avant');
  await push('S3'); assert.deepEqual(await act(), ['H1', 'KM1', 'M1'], 'verrouillage électrique');
  await push('S1'); assert.deepEqual(await act(), []);
  await push('S3'); assert.deepEqual(await act(), ['H2', 'KM2', 'M1'], 'marche arrière');
  await page.tap('.tabs button:first-child'); await page.waitForTimeout(150);
  await u.shot('53-sens-2');
  await page.tap('[data-testid=sim]'); await page.tap('.home-b'); await page.waitForSelector('.home');
});

await scenario(u, 'glisser un ensemble, puis le déplacer et le dupliquer d’un bloc', async () => {
  await page.tap('[data-testid=new-project]'); await page.waitForSelector('.editor');
  await page.tap('[data-cat=ens]');
  const t = await page.locator('[data-sym="blk:p-star"]').boundingBox(), c = await u.at(560, 420);
  await u.swipe({ x: t.x + t.width / 2, y: t.y + 80 }, c, 14);
  const f = (await u.saved()).folios[0], km = f.syms.find((s) => s.tag === 'KM2');
  assert.equal(f.title, 'Puissance étoile-triangle');
  await vide(); assert.equal(await page.locator('.selbar').count(), 0);
  await u.tap(km.x + 40, km.y + 30);
  assert.equal(await page.textContent('[data-testid=rename] b'), 'KM2');
  await page.tap('[data-testid=whole]');
  assert.equal(await page.textContent('.selbar .count'), 'Étoile-triangle');
  await u.shot('54-bloc');
  await u.drag(km.x + 40, km.y + 30, km.x + 100, km.y + 30);
  const g = (await u.saved()).folios[0];
  assert.deepEqual(g.syms.map((s) => [s.x, s.y]), f.syms.map((s) => [s.x + 60, s.y]), 'tout le bloc suit');
  assert.deepEqual(g.wires.map((w) => w.pts), f.wires.map((w) => w.pts.map((q) => ({ x: q.x + 60, y: q.y }))), 'fils compris');
  await page.tap('.selbar [title=Dupliquer]');
  const h = (await u.saved()).folios, tags = (n) => [...new Set(h[n].syms.map((s) => s.tag).filter((x) => /^(Q|KM|M)\d/.test(x)))].sort();
  assert.deepEqual(h.map((x) => x.title), ['Puissance étoile-triangle', 'Puissance étoile-triangle']);
  assert.deepEqual([tags(0), tags(1)], [['KM1', 'KM2', 'KM3', 'M1', 'Q1'], ['KM4', 'KM5', 'KM6', 'M2', 'Q2']]);
  await page.tap('.toast button');
  assert.equal((await u.saved()).folios.length, 1);
});

await scenario(u, 'étoile-triangle : passage en triangle après 5 s', async () => {
  assert.match(await poser('bcmd', 'c-star'), /reliée à Q1, KM1, KM2, KM3\./);
  const p = await u.saved(), f = p.folios[1], s2 = f.syms.find((s) => s.tag === 'S2');
  await page.tap('[data-testid=sim]'); await page.waitForTimeout(150);
  await u.press(s2.x, s2.y + 30); await u.release();
  assert.deepEqual(await act(), ['H1', 'KM1', 'KM2', 'KT1', 'M1'], 'étoile');
  await page.waitForFunction(() => [...document.querySelectorAll('.act')].some((x) => x.textContent === 'KM3'), null, { timeout: 7000 });
  assert.deepEqual(await act(), ['H1', 'KM1', 'KM3', 'KT1', 'M1'], 'triangle');
  await page.tap('.tabs button:first-child'); await page.waitForTimeout(150);
  await u.shot('55-triangle');
  assert.match(await page.textContent('.canvas svg'), /Sens 1.*triangle/);
  await page.tap('[data-testid=sim]'); await page.tap('.home-b'); await page.waitForSelector('.home');
});

await scenario(u, 'retrouver un ensemble par la recherche', async () => {
  await page.tap('[data-testid=new-project]'); await page.waitForSelector('.editor');
  for (const [q, ids] of [['étoile/triangle', ['p-star', 'c-star']], ['etoile triangle', ['p-star', 'c-star']], ['2 sens de marche', ['p-reverse', 'c-reverse']], ['variateur', ['p-drive', 'c-drive']], ['démarreur progressif', ['p-soft', 'c-soft']]]) {
    await page.fill('#sym-search', q);
    const got = await page.$$eval('[data-sym^="blk:"]', (e) => e.map((x) => x.dataset.sym.slice(4)));
    assert.deepEqual(ids.filter((i) => !got.includes(i)), [], q);
  }
  await u.shot('56-recherche');
  for (const [q, id] of [['magnéthothermique', 'q-gv'], ['magnéto-thermique', 'q-gv'], ['verrouillage méca', 'km-vm']]) {
    await page.fill('#sym-search', q);
    assert.ok(await page.$(`[data-sym="${id}"]`), q);
  }
  await page.fill('#sym-search', '');
});

await scenario(u, 'chercher un symbole avec ses propres mots', async () => {
  const found = async (q) => { await page.fill('#sym-search', q); return page.$$eval('.tiles [data-sym]', (e) => e.map((x) => x.dataset.sym)); };
  for (const [q, id] of [['capteurs inductifs', 'b-ind-no'], ['capteur de distance', 'sn-tof'], ['bouton 3 positions', 'sa-3'], ['pont en H', 'el-l298'], ['distributeur 5/2 à levier', 'pn-52-lev'], ['ILS', 'b-mag-no']]) assert.equal((await found(q))[0], id, q);
  // Deux symboles de même nom se distinguent par leur catégorie.
  await found('va et vient');
  assert.deepEqual(await page.$$eval('.tiles [data-sym] small', (e) => e.map((x) => x.textContent)), ['Tertiaire', 'Implantation']);
  await u.shot('57-homonymes');
  assert.deepEqual(await found('zzz'), []);
  assert.match(await page.textContent('.empty'), /Aucun symbole pour « zzz »/);
  await page.tap('[aria-label=Effacer]');
  assert.ok(await page.$('[data-cat=electro]'), 'retour aux catégories');
});

await scenario(u, 'l’aide affiche la version installée', async () => {
  await page.tap('[aria-label=Aide]');
  assert.equal(await page.textContent('[data-testid=version]'), `Schémélec, version ${JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version}`);
  await page.locator('[data-testid=version]').scrollIntoViewIfNeeded(); await u.shot('58-version');
  await page.keyboard.press('Escape');
});

await scenario(u, 'le verrouillage mécanique se loge entre deux contacteurs', async () => {
  await u.add('km-3p', 'pre');
  const a = (await u.saved()).folios[0].syms[0];
  await page.tap('.selbar [title=Dupliquer]');
  const s = (await u.saved()).folios[0].syms;
  assert.deepEqual(s.map((x) => x.tag), ['KM1', 'KM2']);
  const [l, r] = [...s].sort((x, y) => x.x - y.x);
  assert.equal(l.y, r.y, 'copie alignée'); assert.ok(a.id);
  await u.add('km-vm');
  const v = (await u.saved()).folios[0].syms.at(-1);
  assert.deepEqual([v.def.split('@')[0], v.x, v.y], ['km-vm', l.x + 80, l.y]);
  await u.shot('57-verrouillage');
  await page.tap('[data-testid=undo]');
  assert.equal((await u.saved()).folios[0].syms.length, 2);
});

await u.ctx.close();
}

/** L'application Android vue du web : la passerelle est imitée ici, la vraie est essayée par e2e/android.mjs. */
async function android() {
const u = await open(undefined, {}, () => {
  const files = {}, log = [];
  let n = 0;
  window.essai = { files, log };
  window.SchemelecAndroid = {
    veil: (on) => { window.essai.veil = on; },
    begin: (name) => { const id = `f${++n}`; files[id] = { name, data: '' }; return id; },
    append: (id, b64) => { files[id].data += atob(b64); return true; },
    run: (id, action, type, format) => {
      log.push([files[id].name, action, type, format]);
      const answer = action === 'open' ? { id, ok: false, error: 'Aucune application' } : { id, ok: true, name: files[id].name, ...(action === 'save' ? { place: 'Téléchargements' } : {}) };
      setTimeout(() => dispatchEvent(new CustomEvent('schemelec-fichier', { detail: answer })), 20);
    },
  };
}), { page } = u;
const retour = () => page.evaluate(() => !dispatchEvent(new CustomEvent('schemelec-retour', { cancelable: true })));

await scenario(u, 'Android : exporter, ouvrir, partager et imprimer', async () => {
  await page.tap('[data-template=direct]'); await page.waitForSelector('.editor');
  await page.tap('[data-testid=export]');
  await page.tap('[data-export=pdf]');
  await page.waitForSelector('.toast');
  assert.match(await page.textContent('.toast span'), /^demarrage-direct-moteur\.pdf enregistré dans Téléchargements$/);
  await u.shot('60-android-export');
  assert.equal(await page.evaluate(() => window.essai.veil), true, 'barres système assombries avec le reste');
  await page.tap('.toast button:has-text("Partager")');
  await page.tap('.toast button:has-text("Ouvrir")');
  await page.waitForSelector('.toast:has-text("Aucune application")');
  await page.tap('[data-export=print]');
  await page.waitForFunction(() => window.essai.log.length === 4);
  await page.tap('[data-export=json]');
  await page.waitForSelector('.toast:has-text("schemelec.json")');
  assert.equal(await page.locator('.toast button').count(), 1, 'un fichier projet se partage, il ne s’ouvre pas ailleurs');
  const { log, files } = await page.evaluate(() => ({ log: window.essai.log, files: Object.values(window.essai.files).map((f) => [f.name, f.data.slice(0, 5), f.data.length]) }));
  assert.deepEqual(log.map((l) => l.slice(1).join(' ')), ['save application/pdf A4', 'share application/pdf A4', 'open application/pdf A4', 'print application/pdf A4', 'save application/json A4']);
  assert.ok(files[0][1] === '%PDF-' && files[0][2] > 20000, files[0].join(' '));
  assert.equal(JSON.parse(await page.evaluate(() => new TextDecoder().decode(Uint8Array.from(window.essai.files.f3.data, (c) => c.charCodeAt(0))))).name, 'Démarrage direct moteur');
});

await scenario(u, 'Android : la touche Retour ferme ce qui est ouvert, puis revient à l’accueil', async () => {
  assert.equal(await retour(), true); assert.equal(await page.locator('.modal').count(), 0, 'fenêtre fermée');
  assert.equal(await page.evaluate(() => window.essai.veil), false);
  await page.tap('[data-testid=sim]'); await retour(); await page.waitForSelector('[data-testid=sim]:has-text("Simuler")');
  await page.tap('[data-tool=wire]'); await retour(); assert.equal(await page.getAttribute('[data-tool=select]', 'aria-pressed'), 'true');
  const f = (await u.saved()).folios[1], s = f.syms.find((x) => x.tag === 'S2');
  await u.tap(s.x, s.y + 30); await page.waitForSelector('.selbar');
  await page.tap('[data-testid=props]'); await retour(); assert.equal(await page.locator('.inspector').count(), 0);
  await retour(); assert.equal(await page.locator('.selbar').count(), 0, 'sélection levée');
  await page.tap('[data-panel=mine]'); await page.tap('[data-testid=new-symbol]');
  await retour(); assert.ok(await page.$('.creator'), 'un symbole en cours ne se perd pas sur un seul Retour');
  await retour(); assert.equal(await page.locator('.creator').count(), 0);
  await retour(); assert.ok(await page.$('.editor')); assert.match(await page.textContent('.toast'), /accueil/);
  await retour(); await page.waitForSelector('.home');
  await page.locator('.card[data-project] .ico').first().tap(); await page.waitForSelector('.menu');
  assert.equal(await retour(), true); assert.equal(await page.locator('.menu').count(), 0);
  assert.equal(await retour(), false, 'plus rien à fermer : la tablette reprend la main');
});

await scenario(u, 'Android : après un plantage, l’accueil s’ouvre au lieu du dernier projet', async () => {
  await page.tap('.card[data-project] .pic'); await page.waitForSelector('.editor'); await u.saved();
  await page.reload(); await page.waitForSelector('.editor');
  await page.evaluate(() => { location.hash = 'accueil'; }); await page.reload();
  await page.waitForSelector('.card[data-project]'); assert.equal(await page.locator('.editor').count(), 0);
});
await u.ctx.close();
}

async function fluides() {
const u = await open(), { page } = u;
const folio = async (i = 0) => (await u.saved()).folios[i];
/** Glisse un symbole cherché par son nom jusqu'à un point du folio. */
const glisser = async (id, mot, x, y) => {
  if (!(await page.$('#sym-search'))) await page.tap('[data-panel=symbols]');
  await page.fill('#sym-search', mot);
  const t = page.locator(`[data-sym="${id}"]`).first(); await t.scrollIntoViewIfNeeded();
  const b = await t.boundingBox(), to = await u.at(x, y);
  await u.swipe({ x: b.x + b.width / 2, y: b.y + 30 }, { x: to.x, y: to.y + 56 }, 14);
  await page.fill('#sym-search', '');
};
/** Longueur dessinée du vérin, en unités du folio : elle grandit quand la tige sort. */
const tige = (tag) => page.evaluate((tag) => { const r = document.querySelector(`.canvas [data-tag="${tag}"] > g`).getBoundingClientRect(); return Math.round(r.width / document.querySelector('.canvas svg > g').transform.baseVal[0].matrix.a); }, tag);
/** Attend que la tige atteigne la longueur voulue. */
const course = async (tag, ok, quoi) => { for (let i = 0; i < 60; i++) { if (ok(await tige(tag))) return; await page.waitForTimeout(100); } assert.fail(`${quoi} : ${await tige(tag)}`); };
const conduite = async (a, b, couleur = 'bleu') => { if (!(await page.$('.wirec'))) await page.tap('[data-panel=wires]'); await page.tap(`.wirec[data-color=${couleur}]`); await u.drag(a[0], a[1], b[0], b[1]); await page.tap('.hint .strong'); };

await scenario(u, 'pneumatique : une source, un distributeur et un vérin, actionnés au doigt', async () => {
  await page.tap('[data-testid=new-project]'); await page.waitForSelector('.editor');
  await glisser('pn-52-ev', 'électrodistributeur 5/2 monostable', 500, 440);
  // Enchaînée sous le distributeur, la source va à l'orifice 1, pas au premier venu.
  await u.add('pn-src', 'fluid');
  await glisser('fl-cyl2', 'vérin double effet', 560, 200);
  let f = await folio();
  const [v, s, a] = f.syms;
  assert.deepEqual([v.tag, s.tag, a.tag, v.params.marks], ['V1', 'AIR', 'A1', ['YV1']]);
  assert.deepEqual(f.wires.map((w) => [w.pts[0], w.pts.at(-1)]), [[{ x: v.x + 20, y: v.y + 80 }, { x: s.x, y: s.y }]]);
  await conduite([v.x, v.y], [a.x, a.y + 60]); await conduite([v.x + 40, v.y], [a.x + 80, a.y + 60]);
  f = await folio();
  assert.deepEqual(f.wires.map((w) => !!w.dash), [false, false, false]);
  await u.shot('60-pneumatique');
  await page.tap('[data-testid=sim]'); await page.waitForTimeout(300);
  assert.match(await page.textContent('.simbar'), /distributeur ou une source/);
  const court = await tige('A1');
  await u.tap(v.x, v.y + 40); await course('A1', (l) => l > court + 30, 'la tige sort'); await u.shot('61-pneumatique-sorti');
  await u.tap(v.x, v.y + 40); await course('A1', (l) => l === court, 'la tige rentre');
  await page.tap('[data-testid=sim]');
});

await scenario(u, 'une bobine et son distributeur portent le même repère, même renommés', async () => {
  await page.tap('.tabs .add');
  await u.add('y-dist', 'fluid');
  assert.match(await page.textContent('.toast'), /YV1 : relié à V1, au folio 1/);
  const y = (await folio(1)).syms[0];
  await page.tap('[data-tool=select]'); await u.tap(y.x + 20, y.y + 30); await u.tap(y.x + 20, y.y + 30);
  await page.waitForSelector('.rename'); await page.fill('#rn-tag', 'YV12'); await page.tap('[data-testid=rename-ok]');
  assert.match(await page.textContent('.toast'), /YV12 : renommé aussi sur V1/);
  assert.deepEqual((await folio()).syms[0].params.marks, ['YV12']);
  // Et dans l'autre sens, depuis la fiche du distributeur.
  await page.locator('.tabs [role=tab]').first().tap(); await page.waitForTimeout(80);
  const v = (await folio()).syms[0];
  await u.tap(v.x, v.y + 40); await u.tap(v.x, v.y + 40); await page.waitForSelector('.rename');
  assert.equal(await page.inputValue('#rn-m0'), 'YV12');
  await page.fill('#rn-m0', '1Y1'); await u.shot('62-reperes'); await page.tap('[data-testid=rename-ok]');
  assert.equal((await folio(1)).syms[0].tag, '1Y1');
  // Commandé par sa bobine, le distributeur ne s'actionne plus au doigt.
  const sur = await page.evaluate(() => document.querySelectorAll('.canvas .usable').length); assert.equal(sur, 0);
  await page.tap('[data-testid=sim]'); await page.waitForTimeout(200);
  const avant = await tige('A1'); await u.tap(v.x, v.y + 40); await page.waitForTimeout(500);
  assert.equal(await tige('A1'), avant); await page.tap('[data-testid=sim]');
});

await scenario(u, 'conduite de pilotage en trait interrompu, diamètre et réglage de pression', async () => {
  await page.tap('.tabs .add'); await page.tap('[aria-label="Voir tout le folio"]');
  await glisser('pn-52-2p', 'bistable piloté', 640, 300); await glisser('pn-32-bp', 'à poussoir', 360, 480);
  const [v, b] = (await folio(2)).syms;
  await conduite([b.x, b.y], [v.x - 110, v.y + 50], 'noir');
  let w = (await folio(2)).wires[0];
  assert.deepEqual([w.dash, w.pts.at(-1)], [true, { x: v.x - 110, y: v.y + 50 }]);
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.canvas path[stroke-dasharray]')].some((p) => p.getAttribute('fill') === 'none')), true);
  const m = w.pts.length > 2 ? { x: (w.pts[1].x + w.pts[2].x) / 2, y: (w.pts[1].y + w.pts[2].y) / 2 } : w.pts[0];
  await page.tap('[data-tool=select]'); await u.tap(m.x, m.y);
  await page.tap('[data-testid=dash]'); assert.equal((await folio(2)).wires[0].dash, undefined);
  await page.tap('[data-testid=dash]'); assert.equal((await folio(2)).wires[0].dash, true);
  await page.tap('[data-testid=props]');
  assert.equal(await page.textContent('.inspector h2'), 'Conduite');
  await page.locator('.inspector .seg button', { hasText: /^8$/ }).tap(); await u.shot('63-conduite');
  w = (await folio(2)).wires[0]; assert.deepEqual([w.section, w.num], ['Ø 8 mm', undefined]);
  await page.tap('.inspector [aria-label=Fermer]');
  await glisser('pn-reg', 'régulateur de pression', 700, 560);
  const r = (await folio(2)).syms.at(-1);
  await u.tap(r.x + 40, r.y); await u.tap(r.x + 40, r.y); await page.waitForSelector('.rename');
  assert.equal(await page.getAttribute('#rn-value', 'placeholder'), 'Ex. 4 bar');
  await page.fill('#rn-value', '5,5 bar'); await page.tap('[data-testid=rename-ok]');
  const n = (await folio(2)).syms.at(-1); assert.deepEqual([n.params.bar, n.value], [5.5, undefined]);
  assert.ok((await page.$$eval('.canvas text', (t) => t.map((x) => x.textContent))).includes('5,5 bar'));
});

await scenario(u, 'vérin, distributeur et source s’enchaînent en trois touchers', async () => {
  await page.tap('.tabs .add');
  await u.add('fl-cyl2s', 'fluid'); await u.add('pn-52-ev'); await u.add('pn-src');
  const f = await folio(3), [a, v, s] = f.syms;
  assert.deepEqual(f.wires.map((w) => [w.pts[0], w.pts.at(-1)]), [
    [{ x: a.x, y: a.y + 60 }, { x: v.x, y: v.y }], [{ x: a.x + 80, y: a.y + 60 }, { x: v.x + 40, y: v.y }], [{ x: v.x + 20, y: v.y + 80 }, { x: s.x, y: s.y }],
  ]);
  await u.shot('65-enchaine');
});

await scenario(u, 'le modèle hydraulique vit avec sa commande électrique', async () => {
  await page.tap('.home-b'); await page.waitForSelector('.home');
  await page.tap('[data-template=hydraulic]'); await page.waitForSelector('.editor');
  const f = await folio(), un = (tag, def) => f.syms.find((s) => s.tag === tag && (!def || s.def === def)), s2 = un('S2'), s3 = un('S3');
  await page.tap('[data-testid=sim]'); await page.waitForTimeout(200);
  const court = await tige('A1');
  await u.tap(s3.x, s3.y + 30); await page.waitForTimeout(700);
  assert.equal(await tige('A1'), court, 'pas de mouvement sans pompe');
  await u.tap(s2.x, s2.y + 30); await course('A1', (l) => l > court + 30, 'la tige sort');
  const actifs = await page.$$eval('.simbar .act', (e) => e.map((x) => x.textContent));
  for (const t of ['KM1', 'M1', 'P1', 'YV1']) assert.ok(actifs.includes(t), `${t} en service : ${actifs}`);
  assert.equal(await page.locator('.simbar .warn').count(), 0); await u.shot('64-hydraulique');
  await page.tap('[data-testid=sim]');
});
await u.ctx.close();
}

async function programme() {
const u = await open(), { page } = u;
const partie = async (i = 0, k = 0) => (await u.saved()).progs[k].parts[i];
/** Ladder écrit en court : « I0.0 / Q0.0 » pour un contact fermé, « [a | b] » pour des branches. */
const court = (n) => (n.k === 'it' ? `${{ no: '', nc: '/', out: '(', set: 'S(', ton: 'TON ' }[n.op] ?? `${n.op} `}${n.v ?? '?'}${n.a ? ` ${n.a}` : ''}${/out|set/.test(n.op) ? ')' : ''}` : n.k === 'ser' ? n.n.map(court).join(' ') : `[${n.n.map(court).join(' | ')}]`);
const reseau = async (i = 0) => court((await partie()).rungs[i].net);
const item = (op, i = 0) => page.locator(`[data-item][data-op=${op}]`).nth(i);
const pose = async (op, v) => { await page.tap(`[data-insert=${op}]`); if (v) await page.tap(`[data-var="${v}"]`); };
/** Appuie au doigt sur un élément de l'écran, le temps de `fn`. */
const appui = async (sel, fn) => { const r = await sel.boundingBox(), c = await u.ctx.newCDPSession(page); await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x + r.width / 2, y: r.y + r.height / 2 }] }); await page.waitForTimeout(200); await fn?.(); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(200); };

await scenario(u, 'Ladder : un départ avec auto-maintien, écrit au doigt', async () => {
  await page.tap('[data-testid=new-project]'); await page.waitForSelector('.editor');
  await page.tap('[data-panel=prog]'); await page.tap('.panel [data-sym="s7-1214-dcr"]');
  await page.tap('[data-new=lad]'); await page.waitForSelector('[data-testid=prog]');
  await pose('no', 'I0.0'); await pose('out', 'Q0.0');
  assert.equal(await reseau(), 'I0.0 (Q0.0)');
  await item('no').tap(); await page.tap('[data-testid=branch]'); await pose('no', 'Q0.0');
  assert.equal(await reseau(), '[I0.0 | Q0.0] (Q0.0)');
  await item('no').tap(); await item('out').tap(); await page.tap('[data-spot=before]'); await pose('nc', 'I0.1');
  assert.equal(await reseau(), '[I0.0 | Q0.0] /I0.1 (Q0.0)');
  // Le contact à ouverture devient un contact à fermeture, puis change de place.
  await page.tap('.tune .seg button:has-text("NO")'); await page.tap('[aria-label="Déplacer à gauche"]');
  assert.equal(await reseau(), 'I0.1 [I0.0 | Q0.0] (Q0.0)');
  await page.tap('[data-testid=add-rung]'); await pose('ton'); await page.tap('[data-dur="5000"]'); await pose('set'); await page.tap('[data-testid=new-mem]');
  assert.equal(await reseau(1), 'TON T1 5s S(M10.0)');
  await u.shot('70-ladder');
  await page.tap('[data-testid=undo]'); await page.tap('[data-testid=undo]'); await page.tap('[data-testid=undo]'); await page.tap('[data-testid=redo]');
  assert.equal(await reseau(1), 'TON T1 5s');
  await page.tap('[data-testid=rung-menu-2]'); await page.tap('.menu-p .danger');
  assert.equal((await partie()).rungs.length, 1);
});

await scenario(u, 'un programme montre ses défauts et y conduit', async () => {
  await pose('ctu');
  await page.tap('.prog-s', { position: { x: 5, y: 5 } });
  await page.waitForSelector('.tune .issues .error');
  await page.tap('.tune .issues .error'); await page.waitForSelector('[data-slot=a]');
  await page.tap('[data-testid=prog-delete]'); await page.waitForSelector('.tune .ok-line, .tune .issues');
  assert.equal(await page.locator('.tune .issues .error').count(), 0);
  // Sans schéma autour de lui, l'automate tourne et ses entrées se règlent au doigt.
  await page.tap('[data-testid=sim]'); await page.waitForTimeout(200);
  const fermes = () => page.locator('.rungs rect[fill="#00a05a"]').count(), repos = await fermes();
  await appui(item('no', 1), async () => assert.ok((await fermes()) > repos, 'le contact se ferme'));
  await page.tap('[data-testid=sim]');
});

await scenario(u, 'GRAFCET : étapes, action, réceptivité, choix et renvoi au doigt', async () => {
  await page.tap('[data-panel=prog]'); await page.tap('[data-new=sfc]'); await page.waitForSelector('[data-hit][data-kind=step]');
  const g = async () => { const f = (s) => s.map((n) => (n.k === 'step' ? `${n.init ? '((' : '('}${n.n}${n.acts.map((a) => ` ${a.k} ${a.v ?? '?'}`).join('')})` : n.k === 'tr' ? `-${n.c}-` : n.k === 'go' ? `>${n.to}` : `${n.k === 'or' ? 'OU' : 'ET'}[${n.b.map(f).join(' | ')}]`)).join(' '); return f((await partie(1)).seq); };
  const debut = await g();
  assert.match(debut, /^\(\(0\)/);
  await page.locator('[data-kind=step][data-n="0"]').tap(); await page.tap('[data-tool-sfc=step]');
  const apres = await g();
  assert.notEqual(apres, debut);
  // La réceptivité se compose avec les touches : I0.0 et non I0.1.
  await page.locator('[data-kind=tr]').first().tap(); await page.tap('.tune [data-var="I0.0"]'); await page.tap('[data-key="."]'); await page.tap('[data-key="/"]'); await page.tap('.tune [data-var="I0.1"]');
  await page.tap('.tune [aria-label=Fermer]');
  assert.match(await g(), /-I0\.0 \. \/I0\.1-/);
  await page.locator('[data-kind=step]').nth(1).tap(); await page.tap('[data-tool-sfc=act]'); await page.tap('.tune [data-var="Q0.1"]');
  assert.match(await g(), /on Q0\.1/);
  await page.locator('[data-kind=tr]').first().tap(); await page.tap('[data-tool-sfc=or]');
  assert.match(await g(), /OU\[/);
  await u.shot('71-grafcet');
  await page.tap('.prog-s', { position: { x: 5, y: 5 } });
});

await scenario(u, 'la table des variables nomme les entrées et les mémoires', async () => {
  await page.tap('[data-testid=vars]');
  await page.fill('[data-var-row="I0.0"] input >> nth=0', 'Marche'); await page.press('[data-var-row="I0.0"] input >> nth=0', 'Enter');
  await page.fill('[data-var-row="I0.0"] input >> nth=1', 'Bouton vert'); await page.press('[data-var-row="I0.0"] input >> nth=1', 'Enter');
  assert.deepEqual((await u.saved()).progs[0].vars['I0.0'], { n: 'Marche', c: 'Bouton vert' });
  await u.shot('72-variables');
  await page.tap('[data-testid=vars]');
  assert.ok((await page.textContent('.rungs, .prog .sfc')).includes('Marche'));
});

await scenario(u, 'simulation : le schéma et le Ladder se répondent, côte à côte', async () => {
  await page.tap('.home-b'); await page.waitForSelector('.home'); await page.tap('[data-template=s7-ladder]'); await page.waitForSelector('.editor');
  await page.tap('[data-tab]'); await page.tap('[data-testid=split]'); await page.tap('[data-testid=sim]'); await page.waitForTimeout(300);
  const en = async () => (await page.$$eval('.act', (e) => e.map((x) => x.textContent))).sort().join();
  assert.equal(await en(), '');
  await appui(item('no'), async () => assert.equal(await en(), 'H1,KM1,M1'));
  assert.equal(await en(), 'H1,KM1,M1', 'auto-maintien');
  await u.shot('73-simulation');
  // Le bouton d'arrêt du schéma, contact NF, arrête le convoyeur.
  const f = (await u.saved()).folios[1], s1 = f.syms.find((s) => s.tag === 'S1');
  await u.press(s1.x, s1.y + 30); assert.equal(await en(), ''); await u.release();
  assert.equal(await en(), '');
  await page.tap('[data-testid=sim]');
});

await scenario(u, 'le programme s’exporte pour TIA Portal, sauf s’il contient des erreurs', async () => {
  const lire = async (id) => { const [d] = await Promise.all([page.waitForEvent('download'), page.tap(`[data-export=${id}]`)]); return [d.suggestedFilename(), readFileSync(await d.path(), 'utf8')]; };
  await page.tap('[data-testid=prog-export]'); await page.waitForSelector('[data-export=scl]');
  await u.shot('75-export');
  const [f1, scl] = await lire('scl'), [f2, xml] = await lire('var');
  assert.deepEqual([f1, f2], ['convoyeur-s7-1200-a1.scl', 'convoyeur-s7-1200-a1-variables.xml']);
  assert.match(scl, /^\ufeff.*[\s\S]*FUNCTION_BLOCK "Programme_A1"[\s\S]*END_ORGANIZATION_BLOCK/); assert.match(xml, /addr='%Q0\.0'>KM1</);
  await page.tap('.modal [aria-label=Fermer]');
  // Un compteur sans valeur : l'export mène au défaut.
  await page.tap('[data-testid=add-rung]'); await page.tap('[data-insert=ctu]');
  await page.tap('[data-testid=prog-export]'); await page.waitForSelector('[data-export=scl].bad');
  assert.equal(await page.locator('[data-export=var]').count(), 0);
  await page.tap('[data-export=scl]'); await page.waitForSelector('.selbar');
  assert.match(await page.textContent('.selbar'), /C2/);
  await page.tap('[data-testid=undo]'); await page.tap('[data-testid=undo]');
});

await scenario(u, 'simulation : un cycle GRAFCET complet avec les vérins', async () => {
  await page.tap('.home-b'); await page.waitForSelector('.home'); await page.tap('[data-template=s7-grafcet]'); await page.waitForSelector('.editor');
  await page.tap('[data-tab]'); await page.tap('[data-testid=sim]'); await page.waitForTimeout(300);
  const active = () => page.$$eval('.sfc [data-on]', (e) => e.map((x) => x.querySelector('text').textContent).join());
  assert.equal(await active(), '0');
  await appui(page.locator('[data-kind=tr]').first());
  const vu = new Set();
  for (let i = 0; i < 200 && !(vu.has('5') && (await active()) === '0'); i++) { vu.add(await active()); await page.waitForTimeout(60); if (i === 12) await u.shot('74-grafcet-sim'); }
  assert.deepEqual([...vu].filter((x) => x !== '0').sort(), ['1', '2', '3', '4', '5']);
  await page.tap('[data-testid=sim]');
});
await u.ctx.close();
}

/** Croquis Arduino : éditeur, moniteur série, écrans et clavier des modules. */
async function arduino() {
const u = await open(), { page } = u;
const texte = () => page.inputValue('[data-testid=code]'), garde = async () => (await u.saved()).progs[0].parts[0];
/** L'enregistrement suit la frappe avec un léger retard : on relit jusqu'à ce qu'il convienne. */
const bientot = async (lire, motif) => { let t = await lire(); for (let i = 0; i < 40 && !motif.test(t); i++) { await page.waitForTimeout(100); t = await lire(); } assert.match(t, motif); };
/** Place le curseur juste après un texte. */
const apres = (s) => page.evaluate((q) => { const t = document.querySelector('[data-testid=code]'), i = t.value.indexOf(q) + q.length; t.focus(); t.setSelectionRange(i, i); }, s);
const nouveau = async (carte, genre) => { await page.tap('[data-testid=new-project]'); await page.waitForSelector('.editor'); await page.tap('[data-panel=prog]'); await page.tap(`.panel [data-sym="${carte}"]`); await page.tap(`[data-new=${genre}]`); };
const accueil = async () => { await page.tap('.home-b'); await page.waitForSelector('.home'); };
const menu = async (id) => { await page.tap('.prog [aria-label="Autres actions"]'); await page.tap(`[data-testid=${id}]`); };

await scenario(u, 'un croquis écrit au doigt : retraits, mots proposés, touches de signes, erreur à sa ligne', async () => {
  await nouveau('mcu-uno', 'code'); await page.waitForSelector('[data-testid=code]');
  assert.match(await texte(), /const int led = 13;/, 'sans rien de raccordé, la LED de la carte clignote');
  await page.tap('[data-testid=code]'); await page.keyboard.press('Control+a'); await page.keyboard.type('void setup() {');
  await page.keyboard.press('Enter'); await page.keyboard.type('pinM'); await page.tap('[data-word=pinMode]'); await page.keyboard.type('4, '); await page.tap('[data-word=OUTPUT]');
  assert.equal(await texte(), 'void setup() {\n  pinMode(4, OUTPUT);\n}');
  await page.keyboard.press('Control+End'); await page.keyboard.press('Enter'); await page.keyboard.type('void loop() {'); await page.keyboard.press('Enter');
  for (const k of ['{', '}', ';']) await page.tap(`[data-key="${k}"]`);
  await page.tap('[data-move="-10"]'); await page.tap('[data-move="-10"]'); await page.keyboard.type('a');
  assert.match(await texte(), /void loop\(\) \{\n {2}\{a\};\n\}$/);
  await page.locator('[data-testid=code-msg]', { hasText: 'Ligne 5 :' }).waitFor(); assert.equal(await page.locator('[data-mark="5"]').count(), 1);
  await u.shot('80-croquis-erreur');
  await page.tap('[data-line="2"]'); await page.waitForSelector('[data-testid=code-msg]', { state: 'detached' });
  await bientot(async () => (await garde()).text, /\n {2}\/\/ \{a\};\n\}$/);
  // Le clavier s'ouvre et réduit la page : la ligne du curseur reste visible.
  const visible = () => page.evaluate(() => { const t = document.querySelector('[data-testid=code]'), c = getComputedStyle(t), b = t.closest('.prog-s').getBoundingClientRect(), y = t.getBoundingClientRect().y + parseFloat(c.paddingTop) + t.value.slice(0, t.selectionEnd).split('\n').length * parseFloat(c.lineHeight); return y > b.top && y <= b.bottom; });
  await page.setViewportSize({ width: 1180, height: 300 }); await page.waitForTimeout(200); assert.ok(await visible(), 'ligne cachée par le clavier'); await page.setViewportSize({ width: 1180, height: 820 });
  await page.tap('[aria-label="Annuler"]'); assert.match(await texte(), /const int led = 13;/, 'une frappe continue s’annule d’un coup');
  await page.tap('[aria-label="Rétablir"]'); assert.match(await texte(), /\/\/ \{a\};/);
});

await scenario(u, 'le clavier de la tablette compose ses mots : un mot choisi ou une touche du bas ne les répète pas', async () => {
  const c = await u.ctx.newCDPSession(page), compose = async (w) => { for (let i = 1; i <= w.length; i++) { await c.send('Input.imeSetComposition', { text: w.slice(0, i), selectionStart: i, selectionEnd: i }); await page.waitForTimeout(15); } }, ecrit = (text) => c.send('Input.insertText', { text });
  await page.tap('[data-testid=code]'); await page.keyboard.press('Control+a'); await page.keyboard.type('void loop() {'); await page.keyboard.press('Enter');
  await compose('digitalW'); await page.tap('[data-word=digitalWrite]'); await compose('13'); await ecrit('13'); await ecrit(', '); await page.tap('[data-word=LOW]');
  await page.keyboard.press('Enter'); await compose('delay'); await page.keyboard.press('Enter');
  await compose('if'); await ecrit('if'); await ecrit(' ('); await compose('a'); await page.tap('[data-key=")"]'); await page.tap('[data-key="{"]'); await page.keyboard.press('Enter');
  await ecrit('“'); await compose('Été'); await ecrit('Été'); await ecrit('”');
  assert.equal(await texte(), 'void loop() {\n  digitalWrite(13, LOW);\n  delay\n  if (a){\n    "Été"\n  }\n}');
});

await scenario(u, 'insérer un morceau de code, ouvrir un fichier .ino et l’exporter', async () => {
  await apres('void loop() {'); await page.tap('[data-testid=code-insert]'); await page.fill('.vlist input', 'servo'); await u.shot('81-inserer'); await page.tap('[data-recipe=servo]');
  assert.match(await texte(), /#include <Servo\.h>[^]*servo\.attach\(/); assert.match(await page.textContent('.toast'), /ajouté au croquis/);
  await page.tap('.toast button'); assert.doesNotMatch(await texte(), /Servo/);
  await page.setInputFiles('#sketch', { name: 'essai.ino', mimeType: 'text/plain', buffer: Buffer.from('\ufeffvoid setup() {\r\n\tSerial.begin(9600);\r\n}\r\nvoid loop() {}\r\n') });
  await page.waitForFunction(() => document.querySelector('[data-testid=code]').value.includes('Serial'));
  const t = 'void setup() {\n  Serial.begin(9600);\n}\nvoid loop() {}\n';
  assert.equal(await texte(), t); assert.equal((await garde()).text, t);
  await page.tap('.prog button:has-text("Exporter")');
  const [d] = await Promise.all([page.waitForEvent('download'), page.tap('[data-export=ino]')]);
  assert.match(d.suggestedFilename(), /\.ino$/); assert.equal(readFileSync(await d.path(), 'utf8'), t);
  await page.tap('.modal [aria-label=Fermer]'); await accueil();
});

await scenario(u, 'un programme Ladder de carte devient du code Arduino', async () => {
  await nouveau('mcu-nano', 'lad'); await page.waitForSelector('[data-testid=prog]');
  for (const [op, v] of [['no', 'D2'], ['out', 'D13']]) { await page.tap(`[data-insert=${op}]`); await page.tap(`[data-var="${v}"]`); }
  await menu('to-code'); await page.waitForSelector('[data-testid=code]');
  assert.match(await texte(), /void loop\(\)[^]*digitalWrite\(/); assert.equal((await garde()).k, 'code');
  await page.tap('.toast button'); await page.waitForSelector('.rungs'); assert.equal((await garde()).k, 'lad');
  await accueil();
});

await scenario(u, 'digicode simulé : touches du clavier, écran LCD, moniteur série, variables', async () => {
  await page.setInputFiles('#import', { name: 'digicode.json', mimeType: 'application/json', buffer: readFileSync(new URL('./digicode.json', import.meta.url)) }); await page.waitForSelector('.editor');
  const f = (await u.saved()).folios[0], pave = f.syms.find((s) => s.tag === 'S1'), ecran = page.locator('[data-screen=P1]');
  await page.tap('[data-testid=sim]'); await ecran.waitFor(); await page.waitForTimeout(1500);
  // Les conseils du croquis se lisent, puis se referment.
  assert.match(await page.textContent('.simbar'), /A1, ligne \d+ : La broche 12/); await page.tap('[aria-label="Masquer ce message"]'); assert.equal(await page.locator('.simbar .warn').count(), 0);
  const vide = await ecran.innerHTML();
  await u.tap(pave.x + 60, pave.y + 60); await page.waitForSelector('[data-testid=pad]'); await u.shot('82-clavier');
  for (const k of ['1', '2', '5', '#']) { const r = await page.locator('[data-testid=pad] .row button', { hasText: new RegExp(`^${k}$`) }).boundingBox(), c = await u.ctx.newCDPSession(page); await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x + r.width / 2, y: r.y + r.height / 2 }] }); await page.waitForTimeout(140); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(140); }
  assert.notEqual(await ecran.innerHTML(), vide, 'le code s’affiche sur le LCD'); await u.shot('83-lcd');
  await page.locator('.tabs [role=tab]', { hasText: 'Croquis' }).tap(); await page.waitForSelector('[data-testid=serial]');
  const lignes = async () => (await page.textContent('[data-testid=serial]')).trim().split(/\r?\n/);
  assert.deepEqual(await lignes(), ['1', '12', '125', '125#']);
  await page.fill('[data-testid=serial-in]', 'été'); await page.tap('[data-testid=serial-send]'); await page.waitForFunction(() => document.querySelector('[data-testid=serial]').textContent.includes('Nouveau code : été'));
  assert.equal(await page.inputValue('[data-testid=serial-in]'), ''); await u.shot('84-moniteur');
  await page.tap('[data-mon=vars]'); assert.match(await page.textContent('.mon'), /code\s*"été"/);
  assert.match(await page.textContent('.mon-n'), /Ligne \d+ : La broche 12/);
  await page.tap('[data-testid=code-restart]'); await page.tap('[data-mon=usb]'); await page.waitForTimeout(300); assert.equal((await page.textContent('[data-testid=serial]')).trim(), '', 'relancé, le croquis repart de zéro');
  // Debout et côte à côte : chacun sa moitié, même avec un long croquis.
  await page.setViewportSize({ width: 820, height: 1180 }); await page.tap('[data-testid=split]'); await page.waitForTimeout(200); await u.shot('85-moitie');
  const [haut, bas] = await page.evaluate(() => ['.stage .half', '.stage .prog'].map((q) => document.querySelector(q).getBoundingClientRect().height));
  assert.ok(haut > 400 && bas > 400 && haut + bas < 1100, `${haut} et ${bas}`); assert.ok((await page.locator('[data-testid=serial-in]').boundingBox()).y < 1100);
  await page.tap('[data-testid=sim]'); await page.waitForSelector('[data-testid=code]'); await accueil();
});
await u.ctx.close();
}

async function securite() {
const u = await open(), { page } = u;
const actifs = async () => (await page.$$eval('.act', (e) => e.map((x) => x.textContent))).sort().join();
await scenario(u, 'sécurité machine : réarmement, faisceau coupé, arrêt d’urgence', async () => {
  await page.tap('[data-template=safety]'); await page.waitForSelector('.editor');
  await page.tap('[data-testid=sim]'); await page.waitForTimeout(150);
  const folio = async (n) => { await page.locator('.tabs [role=tab]').nth(n - 1).tap(); await page.waitForTimeout(150); };
  const lire = () => page.$$eval('.canvas svg text', (e) => e.map((x) => x.textContent).filter((t) => /^(Sorties|Voies|À réarmer|Faisceau)/.test(t)).join());
  assert.equal(await lire(), 'À réarmer');
  await u.tap(620, 530);
  assert.equal(await lire(), 'Sorties fermées');
  await folio(3);
  assert.equal(await actifs(), 'B1,KS1,KS2');
  await u.tap(580, 580);
  assert.equal(await actifs(), 'B1,H1,KM1,KM2,KS1,KS2,M1');
  await u.shot('50-securite');
  // Le doigt sur l'émetteur ou le récepteur coupe le faisceau ; le moteur ne repart qu'après réarmement.
  await u.tap(520, 190);
  assert.equal(await actifs(), 'B1,KS1,KS2');
  assert.equal(await lire(), 'Faisceau coupé,Voies ouvertes');
  await u.tap(300, 190);
  assert.equal(await lire(), 'Faisceau libre,À réarmer');
  await u.tap(580, 580);
  assert.ok((await actifs()).includes('M1'));
  await folio(2);
  await u.tap(530, 200);
  assert.ok(!(await actifs()).includes('M1'));
  await page.tap('[data-testid=sim]'); await page.tap('.home-b'); await page.waitForSelector('.home');
});
await scenario(u, 'émetteur et récepteur vont par paire, le module règle son départ', async () => {
  await page.tap('[data-testid=new-project]'); await page.waitForSelector('.editor');
  await u.add('bi-e', 'secu'); await u.add('bi-r'); await u.add('xusl-r'); await u.add('xps-uaf');
  assert.deepEqual((await u.saved()).folios[0].syms.map((s) => s.tag), ['B1', 'B1', 'B2', 'KS1']);
  await page.tap('[data-testid=props]');
  assert.match(await page.textContent('.inspector .notes'), /OSSD1 sur S12/);
  await page.locator('.inspector [role=radio]', { hasText: 'Au relâchement' }).tap();
  assert.equal((await u.saved()).folios[0].syms.at(-1).params.edge, true);
  await page.tap('[data-testid=check]'); await page.waitForSelector('.modal');
  assert.match(await page.textContent('.modal'), /B2 : le récepteur est dessiné sans son émetteur/);
  await page.tap('.modal [aria-label=Fermer]');
  await page.tap('.home-b'); await page.waitForSelector('.home');
});
await scenario(u, 'barrière et Preventa en un bloc, avec le départ à deux contacteurs', async () => {
  await page.tap('[data-testid=new-project]'); await page.waitForSelector('.editor');
  await u.add('blk:p-safe', 'ens'); await u.add('blk:c-light', 'bcmd');
  const { folios } = await u.saved(), tags = folios.flatMap((f) => f.syms).map((s) => s.tag);
  assert.equal(folios.length, 1);
  assert.equal(tags.filter((t) => t === 'KM1').length, 3);
  assert.ok(tags.includes('KS1') && !tags.includes('24V~'));
  await page.tap('[data-testid=check]'); await page.waitForSelector('.ok-box'); await page.tap('.modal [aria-label=Fermer]');
  await u.shot('51-bloc-barriere');
});
await u.ctx.close();
}

async function modeles() {
const u = await open(), { page } = u;
await scenario(u, 'tous les modèles s’ouvrent, se vérifient et se simulent', async () => {
  for (const id of ['direct', 'reverse', 'star', 's7-ladder', 's7-grafcet', 'safety', 'plc', 'pneumatic', 'hydraulic', 'arduino', 'lights', 'esp32', 'twoway', 'building']) {
    await page.tap(`[data-template=${id}]`); await page.waitForSelector('.editor');
    await page.tap('[data-testid=check]'); await page.waitForSelector('.ok-box'); await page.tap('.modal [aria-label=Fermer]');
    await u.shot(`30-${id}`);
    await page.tap('[data-testid=sim]'); await page.waitForTimeout(200);
    assert.equal(await page.locator('.simbar .short').count(), 0, `${id} : court-circuit`);
    await u.shot(`31-${id}-sim`);
    await page.tap('.home-b'); await page.waitForSelector('.home');
  }
});

await scenario(u, 'utilisable hors connexion après la première visite', async () => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(async () => (await caches.keys()).length > 0);
  await page.waitForTimeout(300);
  await u.ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector('.home');
  await page.tap('[data-template=twoway]'); await page.waitForSelector('.editor');
  await page.tap('[data-testid=export]');
  const [d] = await Promise.all([page.waitForEvent('download'), page.tap('[data-export=pdf]')]);
  assert.ok(statSync(await d.path()).size > 10000);
  await u.ctx.setOffline(false);
});
await u.ctx.close();
}

async function affichage([name, viewport, extra]) {
  const v = await open(viewport, extra);
  await scenario(v, `affichage ${name}`, async () => {
    const id = name.replace(/ /g, '-');
    await v.shot(`40-${id}-accueil`);
    await v.page.tap('[data-template=direct]'); await v.page.waitForSelector('.editor');
    await v.shot(`41-${id}-editeur`);
    const wide = await v.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `débordement horizontal de ${wide} px`);
    const small = await v.page.$$eval('.top button, .rail button, .tools button, .zoom button', (e) => e.filter((x) => x.offsetParent && (x.getBoundingClientRect().height < 40 || x.getBoundingClientRect().right > innerWidth + 1 && !x.closest('.rail'))).map((x) => x.outerHTML.slice(0, 90)));
    assert.deepEqual(small, []);
    for (const c of ['ens', 'bcmd', 'electro', 'fluid']) {
      await v.page.tap(`[data-cat=${c}]`); await v.shot(`41-${id}-${c}`);
      const cut = await v.page.$eval('.p-body', (e) => e.scrollWidth - e.clientWidth);
      assert.ok(cut <= 0, `bibliothèque ${c} trop large de ${cut} px`);
      await v.page.tap('.p-head [aria-label=Retour]');
    }
    if (viewport.width < 600) await v.page.tap('.p-head [aria-label="Fermer le panneau"]');
    const f = (await v.saved()).folios[1], s = f.syms.find((x) => x.tag === 'KM1' && x.def === 'km-coil');
    await v.tap(s.x, s.y + 30);
    await v.shot(`42-${id}-selection`);
    const bar = await v.page.locator('.selbar').boundingBox();
    assert.ok(bar.x >= 0 && bar.x + bar.width <= viewport.width, 'barre contextuelle visible');
    await v.page.tap('[data-testid=props]'); await v.shot(`43-${id}-proprietes`);
    const under = await v.page.$$eval('.selbar button, .tools button', (e) => e.filter((x) => { const r = x.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return getComputedStyle(x).visibility !== 'hidden' && !x.contains(t); }).map((x) => x.title || x.getAttribute('aria-label')));
    assert.deepEqual(under, [], 'boutons cachés sous le volet des propriétés');
    await v.page.tap('.inspector [aria-label=Fermer]');
    await v.page.tap('[data-panel=mine]'); await v.page.tap('[data-testid=new-symbol]'); await v.shot(`44-${id}-createur`);
  });
  await scenario(v, `fenêtres : tout le contenu est à portée de doigt (${name})`, async () => {
    const { page } = v;
    await page.reload(); await page.waitForSelector('.editor');
    const p = await v.saved(), alone = (_, i) => ({ id: `s${i}`, def: 'bp-no', x: 100 + (i % 10) * 100, y: 120 + Math.floor(i / 10) * 140, rot: 0, tag: `S${i + 1}` });
    await page.tap('.home-b'); await page.waitForSelector('.home');
    // Quarante poussoirs isolés : de quoi remplir la liste des remarques.
    await page.setInputFiles('#import', { name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...p, folios: [{ ...p.folios[0], wires: [], texts: [], syms: Array.from({ length: 40 }, alone) }] })) });
    await page.waitForSelector('.editor');
    for (const size of [viewport, { width: viewport.height, height: viewport.width }]) {
      await page.setViewportSize(size); await page.waitForTimeout(200);
      for (const [open, end] of [['[data-testid=check]', '.issues > :last-child'], ['[data-testid=export]', '.exports > :last-child'], ['[aria-label=Aide]', '[data-testid=version]']]) {
        if (!(await page.isVisible(open))) continue; // pas d'aide sur un téléphone
        await page.tap(open);
        const r = await page.locator('.modal').boundingBox(), what = `${open} en ${size.width} x ${size.height}`;
        assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= size.width && r.y + r.height <= size.height, `fenêtre hors de l'écran : ${what}, ${JSON.stringify(r)}`);
        const seen = () => page.$eval(end, (e) => { const b = e.getBoundingClientRect(), t = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return !!t && e.contains(t); });
        for (let i = 0; i < 40 && !(await seen()); i++) await v.swipe({ x: r.x + r.width / 2, y: r.y + r.height - 30 }, { x: r.x + r.width / 2, y: r.y + 70 }, 4);
        assert.ok(await seen(), `fin de la fenêtre hors d'atteinte : ${what}, ${await page.evaluate((end) => JSON.stringify({ fin: document.querySelector(end)?.getBoundingClientRect(), dessus: ((e) => { const b = e?.getBoundingClientRect(), t = b && document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return t && `${t.tagName}.${t.className}`; })(document.querySelector(end)), defile: [...document.querySelectorAll('.modal, .modal *')].filter((q) => q.scrollHeight > q.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(q).overflowY)).map((q) => [q.className, q.scrollTop, q.scrollHeight, q.clientHeight]) }), end)}`);
        if (open.includes('check')) assert.ok((await page.locator('.issues li').count()) >= 40);
        await page.tap('.modal [aria-label=Fermer]');
      }
    }
    await page.setViewportSize(viewport);
    await page.tap('.home-b'); await page.waitForSelector('.home'); await page.tap('.card[data-project] >> nth=1'); await page.waitForSelector('.editor');
  });
  if (viewport.width >= 600) await scenario(v, `tourner la tablette (${name})`, async () => {
    const { page } = v, size = { width: viewport.height, height: viewport.width };
    /** Débord du folio hors de la zone de dessin, en pixels. */
    const hors = () => page.evaluate(() => { const c = document.querySelector('.canvas').getBoundingClientRect(), f = document.querySelector('.canvas svg > g > rect').getBoundingClientRect(); return Math.round(Math.max(0, c.left - f.left, f.right - c.right, c.top - f.top, f.bottom - c.bottom)); });
    const turn = async (s) => { await page.setViewportSize(s); await page.waitForTimeout(200); };
    await page.reload(); await page.waitForSelector('.editor');
    assert.equal(await hors(), 0, 'folio entier au départ');
    await turn(size); await v.shot(`45-${name.replace(/ /g, '-')}-tourne`);
    assert.equal(await hors(), 0, 'folio entier une fois tournée');
    await turn(viewport); assert.equal(await hors(), 0, 'folio entier au retour');
    // Une vue choisie garde son échelle et son centre.
    const c = await page.locator('.canvas').boundingBox(), vue = () => page.evaluate(() => { const r = document.querySelector('.canvas').getBoundingClientRect(), m = document.querySelector('.canvas svg > g').transform.baseVal[0].matrix; return [m.a.toFixed(3), Math.round((r.width / 2 - m.e) / m.a), Math.round((r.height / 2 - m.f) / m.d)]; });
    await v.pinch(c.x + c.width / 2, c.y + c.height / 2, 60, 150);
    const avant = await vue(); await turn(size); assert.deepEqual(await vue(), avant);
    await turn(viewport); assert.deepEqual(await vue(), avant);
  });
  await v.ctx.close();
}

async function tuiles() {
  const v = await open();
  await scenario(v, 'le texte d’une catégorie ne touche pas son dessin', async () => {
    const { page } = v;
    await page.tap('[data-testid=new-project]'); await page.waitForSelector('[data-cat]');
    for (const width of [1366, 1280, 1180, 1100, 1024, 960, 900, 820, 600, 400]) {
      await page.setViewportSize({ width, height: 1100 }); await page.waitForTimeout(120);
      if (!(await page.$('[data-cat]'))) await page.tap('[data-panel=symbols]');
      const hit = await page.$$eval('[data-cat]', (tiles) => tiles.filter((x) => {
        const pic = [...x.querySelectorAll('svg path, svg circle, svg rect, svg text')].map((q) => q.getBoundingClientRect()).filter((r) => r.width + r.height > 0);
        return [...x.querySelectorAll('b, small')].some((t) => { const g = document.createRange(); g.selectNodeContents(t); return [...g.getClientRects()].some((r) => pic.some((q) => q.left < r.right - 1 && q.right > r.left + 1 && q.top < r.bottom - 3 && q.bottom > r.top + 3)); });
      }).map((x) => x.textContent));
      assert.deepEqual(hit, [], `en ${width} px de large`);
    }
  });
  await v.ctx.close();
}

/** Vue 3D et plans cotés. Les machines d'essai dessinent la 3D sans carte graphique : la première image se fait attendre. */
async function implantation() {
const u = await open({ width: 1280, height: 800 }), { page } = u;
const relief = (v = u) => v.page.waitForSelector('[data-testid=plan-3d][data-ready="1"]', { timeout: 40000 });
/** Nombre de teintes de l'image : une vue vide n'en compte que quelques-unes. */
const teintes = async (sel) => page.evaluate(async (b64) => {
  const i = new Image(); i.src = `data:image/png;base64,${b64}`; await i.decode();
  const c = document.createElement('canvas'); c.width = 160; c.height = 100; const g = c.getContext('2d'); g.drawImage(i, 0, 0, 160, 100);
  const d = g.getImageData(0, 0, 160, 100).data, s = new Set(); for (let k = 0; k < d.length; k += 4) s.add(`${d[k] >> 4},${d[k + 1] >> 4},${d[k + 2] >> 4}`);
  return s.size;
}, (await page.locator(sel).screenshot()).toString('base64'));
const vue = async () => (await page.locator('[data-testid=plan-3d]').screenshot()).toString('base64');
const prendre = async (id) => { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.tap(`[data-export=${id}]`)]); if (shots) await d.saveAs(`${shots}/plan-${d.suggestedFilename()}`); return { name: d.suggestedFilename(), data: readFileSync(await d.path()) }; };
const pages = (b) => (b.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length, images = (b) => (b.toString('latin1').match(/\/Subtype \/Image/g) ?? []).length;

await scenario(u, 'vue 3D : tourner, ouvrir un coffret, retrouver un appareil sur le schéma', async () => {
  await page.tap('[data-template=direct]'); await page.waitForSelector('.editor');
  await page.tap('[data-panel=plan]'); await relief();
  assert.deepEqual(await page.$$eval('.places [data-at]', (e) => e.map((x) => x.dataset.at)), ['', '+AR1', '~']);
  assert.ok(await teintes('[data-testid=plan-3d]') > 15, 'la vue est dessinée');
  await u.shot('80-vue-3d');
  const r = await page.locator('[data-testid=plan-3d]').boundingBox(), avant = await vue(), my = r.y + r.height / 2;
  await u.swipe({ x: r.x + 300, y: my }, { x: r.x + 460, y: my + 20 }); await page.waitForTimeout(400);
  assert.notEqual(await vue(), avant, 'un doigt fait tourner la vue');
  await page.tap('[data-at="+AR1"]'); await page.waitForTimeout(700);
  assert.match(await page.textContent('[data-testid=plan-sheet]'), /NSYCRN54250/);
  const ouverte = await vue(); await page.tap('[data-show=open]'); await page.waitForTimeout(700);
  assert.notEqual(await vue(), ouverte, 'la porte se ferme');
  await page.tap('[data-show=open]');
  await page.tap('[data-fold=items]'); await page.tap('[data-device=KM1]'); await page.waitForTimeout(700);
  assert.match(await page.textContent('[data-testid=plan-sheet]'), /LC1D09B7/);
  await u.shot('81-appareil-3d');
  await page.tap('[data-testid=plan-sheet-of]'); await page.waitForSelector('.selbar');
  assert.equal(await page.isVisible('[data-testid=plan]'), false);
  assert.ok((await page.$$eval('.tabs [aria-selected=true]', (e) => e.map((x) => x.textContent))).join().includes('Puissance'), 'le contacteur se montre par ses pôles');
  await page.tap('[data-testid=props]'); await page.locator('[data-testid=see-3d]').tap(); await relief();
  assert.match(await page.textContent('[data-testid=plan-sheet] h2'), /^KM1$/);
});

await scenario(u, 'plan coté : façade, choix au toucher, taille imposée', async () => {
  await page.tap('[role=radio]:has-text("Plan coté")'); await page.waitForSelector('[data-testid=plan-2d]');
  const toucher = async (sel) => { const b = await page.locator(sel).first().boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(80); };
  const q1 = await page.$$eval('[data-testid=plan-2d] [data-item]', (e) => e.map((x) => x.dataset.item)); assert.ok(q1.length > 8);
  await page.tap('[data-testid=plan-unpick]'); await page.tap('[data-show=door]');
  const texte = () => page.textContent('[data-testid=plan-2d]'); assert.match(await texte(), /Arrêt/); assert.match(await texte(), /241/);
  await u.shot('82-facade');
  await toucher('[data-item="S0"]'); assert.match(await page.textContent('[data-testid=plan-sheet]'), /XB4BS8442/);
  await page.tap('[data-testid=plan-unpick]'); await page.tap('[data-show=dims]'); assert.doesNotMatch(await texte(), /241/); await page.tap('[data-show=dims]'); await page.tap('[data-show=inside]');
  const tailles = await page.$$eval('[data-testid=plan-size] option', (e) => e.map((x) => x.value)); assert.ok(tailles.length > 3);
  await page.selectOption('[data-testid=plan-size]', tailles[tailles.length - 1]);
  assert.deepEqual((await u.saved()).plan.size, { '+AR1': tailles[tailles.length - 1] });
  await page.selectOption('[data-testid=plan-size]', ''); assert.deepEqual((await u.saved()).plan?.size ?? {}, {});
  await page.tap('[data-testid=plan-close]');
});

await scenario(u, 'normes : les fils mal colorés se corrigent d’un geste et s’annulent', async () => {
  const p = await u.saved(), couleurs = (q) => q.folios.flatMap((f) => f.wires.map((w) => w.color)).join();
  await page.tap('.home-b'); await page.waitForSelector('.home');
  await page.setInputFiles('#import', { name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...p, folios: p.folios.map((f) => ({ ...f, wires: f.wires.map((w) => ({ ...w, color: w.color === 'vertjaune' ? 'noir' : 'bleu' })) })) })) });
  await page.waitForSelector('.editor'); const faux = couleurs(await u.saved());
  await page.tap('[data-panel=plan]'); await page.waitForSelector('[data-testid=plan]'); await page.tap('[data-testid=plan-check]');
  assert.match(await page.textContent('[data-testid=plan-sheet]'), /pas en vert\/jaune/);
  await page.locator('[data-testid=plan-colors]').tap(); await page.waitForSelector('[data-testid=plan-colors]', { state: 'detached' });
  const juste = couleurs(await u.saved()).split(','); assert.equal(juste.filter((c) => c === 'vertjaune').length, 1); assert.deepEqual([...new Set(juste)].sort(), ['bleu', 'noir', 'rouge', 'vertjaune']); await page.tap('.toast button'); await page.waitForTimeout(150); assert.equal(couleurs(await u.saved()), faux);
  await page.tap('[data-testid=plan-close]');
});

await scenario(u, 'boîte à boutons déportée : un cadre sur le folio, un boîtier et son câble dans la vue', async () => {
  await page.tap('.home-b'); await page.waitForSelector('.home'); await page.tap('[data-template=direct]'); await page.waitForSelector('.editor');
  await page.tap('.tabs button:nth-child(2)');
  const f = (await u.saved()).folios[1], bp = f.syms.filter((s) => /^S[012]$/.test(s.tag)), x = Math.min(...bp.map((s) => s.x)), y = Math.min(...bp.map((s) => s.y)), y2 = Math.max(...bp.map((s) => s.y));
  await page.tap('[data-panel=text]'); await page.tap('[data-box=boutons]'); await u.drag(x - 60, y - 16, x + 30, y2 + 76);
  const r = (await u.saved()).folios[1].frames.find((q) => q.box === 'boutons'); assert.ok(r, 'boîtier créé'); assert.match(r.label, /^\+BB1/);
  await u.shot('83-cadre'); await page.tap('[data-testid=box-3d]'); await page.waitForSelector('[data-testid=plan]');
  assert.equal(await page.getAttribute('[data-at="+BB1"]', 'aria-pressed'), 'true');
  await page.tap('[data-fold=items]'); assert.deepEqual(await page.$$eval('[data-device]', (e) => e.map((q) => q.dataset.device)), ['S0', 'S1', 'S2']);
  await page.tap('[data-fold=cables]'); assert.match(await page.textContent('[data-cable]'), /\+AR1 vers \+BB1/);
  // La boîte se montre fermée, boutons devant ; un fil choisi dans une fiche ouvre le couvercle, et lui seul.
  await relief(); const ouvert = () => page.getAttribute('[data-show=open]', 'aria-pressed'); await page.waitForTimeout(500); await u.shot('84-boite');
  assert.match(await page.textContent('[data-show=open]'), /Couvercle/); assert.equal(await ouvert(), 'false');
  await page.tap('[data-device=S1]'); assert.equal(await ouvert(), 'false'); const avant = await vue(); await page.locator('[data-wire]').first().tap(); await page.waitForTimeout(700);
  assert.equal(await ouvert(), 'true'); assert.notEqual(await vue(), avant, 'le couvercle s’ouvre'); await u.shot('85-boite-ouverte');
  await page.tap('[data-show=open]'); assert.equal(await ouvert(), 'false');
  await page.tap('[data-at=""]'); assert.match(await page.textContent('[data-show=open]'), /Portes/); assert.equal(await ouvert(), 'true');
});

await scenario(u, 'exporter : dossier avec ou sans implantation, plans, vue, listes', async () => {
  await page.tap('[data-testid=plan-export]'); await u.shot('85-exports');
  assert.match(await page.textContent('.modal h3'), /Implantation/, 'rubrique de la vue affichée en premier');
  const plans = await prendre('plans'); assert.ok(plans.data.toString('latin1').startsWith('%PDF')); assert.match(plans.name, /-implantation\.pdf$/); const n = pages(plans.data); assert.ok(n >= 7, `${n} pages`); assert.ok(images(plans.data) >= 4, 'images 3D');
  const all = await prendre('pdf'); assert.equal(pages(all.data), n + 2);
  await page.locator('.exports + .switch').tap(); assert.equal((await u.saved()).plan.pdf, false); const seul = await prendre('pdf'); assert.equal(pages(seul.data), 2); await page.locator('.exports + .switch').tap(); assert.equal((await u.saved()).plan?.pdf, undefined);
  const png = await prendre('vue'); assert.ok(png.data.toString('latin1').startsWith('\x89PNG')); assert.ok(png.data.length > 30000);
  const svg = await prendre('cote'); assert.match(svg.data.toString(), /^<\?xml/); assert.match(svg.data.toString().slice(0, 4000), /width="[\d.]+mm"/);
  for (const [id, head] of [['fils', 'Coffret;Fil;Couleur'], ['cables', 'Câble;De;Vers'], ['bornes', 'Coffret;Borne;Fil']]) { const c = (await prendre(id)).data.toString(); assert.ok(c.startsWith(`\ufeff${head}`), id); assert.ok(c.trim().split('\r\n').length > 2, id); }
  await page.tap('.modal [aria-label=Fermer]');
});
await u.ctx.close();

// Tablette sans WebGL 2 : le plan coté remplace la 3D, à l'écran comme dans le dossier.
const v = await open(undefined, {}, () => { const own = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : own.call(this, t, ...a); }; });
await scenario(v, 'sans 3D : le plan coté prend la place', async () => {
  const q = v.page; await q.tap('[data-template=hydraulic]'); await q.waitForSelector('.editor');
  await q.tap('[data-panel=plan]'); await q.waitForSelector('[data-testid=plan-2d]'); assert.equal(await q.isVisible('[data-testid=plan-3d]'), false);
  await q.tap('[role=radio]:has-text("3D")'); assert.match(await q.textContent('.toast'), /3D n’est pas disponible/); assert.equal(await q.isVisible('[data-testid=plan-2d]'), true);
  await v.shot('86-sans-3d'); await q.tap('[data-testid=plan-export]');
  const [d] = await Promise.all([q.waitForEvent('download', { timeout: 60000 }), q.tap('[data-export=plans]')]), b = readFileSync(await d.path()); assert.ok(pages(b) >= 5); assert.equal(images(b), 0);
});
await v.ctx.close();
}

const ecrans = [['portrait', { width: 820, height: 1180 }, {}], ['paysage sombre', { width: 1180, height: 820 }, { colorScheme: 'dark' }], ['telephone', { width: 400, height: 800 }, {}]];
const groupes = { edition, dossier, renvois, ensembles, fluides, programme, arduino, securite, android, modeles, implantation, ecrans: () => Promise.all([tuiles(), ...ecrans.map(affichage)]) };
const choix = process.env.ONLY?.split(',') ?? Object.keys(groupes);
await Promise.all(choix.map((g) => groupes[g]()));

await browser.close();
if (server) await new Promise((r) => server.httpServer.close(r));
console.log(failed ? `\n${failed} parcours en échec` : '\nTous les parcours passent');
process.exit(failed ? 1 : 0);
