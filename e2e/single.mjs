/**
 * Version mono-fichier, dans un cadre isolé avec une politique de sécurité stricte
 * et une base simulée, comme dans un artefact claude.ai.
 *   npm run build:single && node e2e/single.mjs
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const mock = `<script>{
  const docs = window.__docs = new Map(JSON.parse(parent.__docs || '[]')), files = window.__files = [];
  const save = () => { parent.__docs = JSON.stringify([...docs]); };
  const ns = {
    db: { collection: (p) => ({ get: async () => ({ metadata: { fromCache: false }, docs: [...docs].filter(([k]) => k.startsWith(p + '/')).map(([k, v]) => ({ id: k.slice(p.length + 1), data: () => v })) }) }), doc: (p) => ({ set: async (v) => { docs.set(p, JSON.parse(JSON.stringify(v))); save(); } }) },
    user: { id: async () => 'moi' },
    // claude.ai refuse les extensions qu'il ne connaît pas.
    downloads: { save: async (o) => { if (window.__refus) throw { code: window.__refus }; if (!/\\.(gif|png|jpe?g|webp|mp4|webm|mov|txt|json|md|docx|pptx|epub|csv|ttf|html|svg|pdf|xlsx|zip)$/.test(o.filename)) throw { code: 'rejected_extension' }; files.push({ name: o.filename, size: o.data.size, head: await o.data.slice(0, 5).text(), all: /zip$/.test(o.filename) ? await o.data.text() : '' }); } },
  };
  window.claude = { use: async (n) => ns[n] ?? null };
}</script>`;
const csp = "default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; connect-src 'self'";
const html = readFileSync('dist-single/index.html', 'utf8').replace('<head>', `<head>${mock}`);
const server = createServer((q, r) => {
  if (q.url === '/app') r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': csp }).end(html);
  else r.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><style>body{margin:0}iframe{border:0;width:100vw;height:100vh;display:block}</style><iframe sandbox="allow-scripts allow-same-origin allow-forms" src="/app"></iframe>');
}).listen(0);
const url = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch(), problems = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, locale: 'fr-FR' }), page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.location().url)) problems.push(m.text()); });
  await page.goto(url);
  const app = page.frameLocator('iframe'), frame = () => page.frames()[1];
  await app.locator('[data-template=direct]').tap();
  await app.locator('.canvas').waitFor();
  await page.waitForTimeout(700);
  if (shots) await page.screenshot({ path: `${shots}/single.png` });
  for (const f of ['pdf', 'png', 'svg', 'csv', 'json']) {
    if (!(await app.locator(`[data-export=${f}]`).count())) await app.getByRole('button', { name: 'Exporter' }).tap();
    await app.locator(`[data-export=${f}]`).tap();
    await frame().waitForFunction((n) => window.__files.some((x) => x.name.endsWith(n)), f);
    await page.waitForTimeout(300);
  }
  // Les programmes partent dans une archive ; un refus est expliqué.
  for (const [id, wanted] of [['arduino', { ino: ['arduino-uno-et-relais-a1.zip', 'arduino-uno-et-relais-a1/arduino-uno-et-relais-a1.ino', 'void loop()'] }], ['s7-ladder', { scl: ['convoyeur-s7-1200-a1.zip', 'convoyeur-s7-1200-a1.scl', 'END_ORGANIZATION_BLOCK'], var: ['convoyeur-s7-1200-a1-variables.zip', 'convoyeur-s7-1200-a1-variables.xml', '%Q0.0'] }]]) {
    if (await app.locator('.modal').count()) await app.locator('.modal [aria-label=Fermer]').tap();
    await app.locator('.home-b').tap(); await app.locator(`[data-template=${id}]`).tap(); await app.getByRole('button', { name: 'Exporter' }).tap();
    for (const [f, [name, inside, word]] of Object.entries(wanted)) {
      await app.locator(`[data-export=${f}]`).tap();
      await frame().waitForFunction((n) => window.__files.some((x) => x.name === n), name);
      const z = (await frame().evaluate(() => window.__files)).at(-1);
      assert.ok(z.head.startsWith('PK') && z.all.includes(inside) && z.all.includes(word), name);
      await app.locator('.toast', { hasText: `l’archive ${name}` }).waitFor();
    }
  }
  // La vue 3D se dessine dans le cadre isolé, et ses images passent dans le PDF.
  await app.locator('.modal [aria-label=Fermer]').tap(); await app.locator('.home-b').tap(); await app.locator('[data-template=hydraulic]').tap(); await app.locator('[data-panel=plan]').tap();
  await app.locator('[data-testid=plan-3d][data-ready="1"]').waitFor({ timeout: 30000 }); if (shots) await page.screenshot({ path: `${shots}/single-3d.png` });
  await app.locator('[data-testid=plan-export]').tap(); await app.locator('[data-export=plans]').tap();
  await frame().waitForFunction(() => window.__files.some((x) => x.name.endsWith('-implantation.pdf')), undefined, { timeout: 40000 });
  assert.ok((await frame().evaluate(() => window.__files)).at(-1).size > 100000, 'plans d’implantation avec leurs images');
  // Un croquis se compile et tourne dans le cadre isolé.
  await app.locator('.modal [aria-label=Fermer]').tap(); await app.locator('.home-b').tap(); await app.locator('[data-template=lights]').tap(); await app.locator('[data-testid=sim]').tap();
  await app.locator('.tabs [role=tab]', { hasText: 'A1 Code' }).tap(); await app.locator('[data-testid=serial]', { hasText: 'Phase' }).waitFor({ timeout: 12000 });
  if (shots) await page.screenshot({ path: `${shots}/single-croquis.png` });
  await app.locator('[data-testid=sim]').tap(); await app.getByRole('button', { name: 'Exporter' }).last().tap();
  await frame().evaluate(() => { window.__refus = 'host_unavailable'; });
  await app.locator('[data-export=ino]').tap(); await app.locator('.toast', { hasText: 'dans un navigateur' }).waitFor();
  const files = await frame().evaluate(() => window.__files);
  assert.equal(files.length, 9);
  assert.ok(files.every((f) => f.size > 100), JSON.stringify(files));
  assert.equal(files[0].head, '%PDF-');
  // Nouvel appareil : base locale vide, copie en ligne conservée.
  await page.waitForFunction(() => window.__docs);
  const docs = await page.evaluate(() => window.__docs), other = await (await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true })).newPage();
  await other.addInitScript((d) => { window.__docs = d; }, docs);
  await other.goto(url);
  await other.frameLocator('iframe').locator('[data-project]').first().waitFor();
  assert.deepEqual(problems, []);
  console.log('✓ version mono-fichier :', files.map((f) => `${f.name} ${Math.round(f.size / 1024)} Ko`).join(', '));
} catch (e) { console.log('✗ version mono-fichier', e.message.slice(0, 900), problems.slice(0, 5)); process.exitCode = 1; } finally { await browser.close(); server.close(); }
