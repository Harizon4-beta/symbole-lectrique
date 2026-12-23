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
    downloads: { save: async (o) => { files.push({ name: o.filename, size: o.data.size, head: await o.data.slice(0, 5).text() }); } },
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
  const files = await frame().evaluate(() => window.__files);
  assert.equal(files.length, 5);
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
