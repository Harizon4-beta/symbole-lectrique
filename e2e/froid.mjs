/**
 * Mesure provisoire : ce qui retient l'application juste après un démarrage à froid.
 *   node e2e/froid.mjs <dossier des APK>      (N démarrages, CHARGE programmes gourmands sur la machine, ECRAN=1280x900/160)
 */
import { execFile, spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const PKG = 'io.github.harizon4beta.schemelec', PORT = 9333, HOME = process.env.ADRESSE ?? 'https://appassets.androidplatform.net/';
const CHARGE = +(process.env.CHARGE || 0), ECRAN = process.env.ECRAN || '', N = +(process.env.N || 12);
const trial = join(process.argv[2], readdirSync(process.argv[2]).find((f) => /-essai\.apk$/.test(f)));
// Toutes les commandes laissent la main : sinon les temps de réponse mesurés seraient ceux de ce programme.
const run = promisify(execFile), adb = async (...a) => (await run('adb', a, { encoding: 'utf8', maxBuffer: 2 ** 28 })).stdout, sh = async (c) => (await adb('shell', c)).trim();
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const until = async (fn, what, ms = 20000) => {
  let last;
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { try { const v = await fn(); if (v) return v; last = undefined; } catch (e) { last = e; } }
  throw new Error(`${what} : rien après ${ms / 1000} s${last ? ` (${last.message})` : ''}`);
};
async function open(url) {
  const ws = new WebSocket(url), wait = new Map(); let n = 0;
  await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = () => ko(new Error('outils de développement')); });
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { wait.get(d.id)?.(d); wait.delete(d.id); } };
  ws.onclose = () => { wait.forEach((done) => done({ error: { message: 'fermée' } })); wait.clear(); };
  return {
    send: (method, params = {}) => new Promise((ok, ko) => { if (ws.readyState !== WebSocket.OPEN) { ko(new Error('fermée')); return; } const id = ++n; wait.set(id, (d) => (d.error ? ko(new Error(d.error.message)) : ok(d.result))); ws.send(JSON.stringify({ id, method, params })); }),
    close: () => ws.close(),
  };
}
let page, socle, view, pid;
const js = async (fn, ...a) => { const r = await page.send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(a)})`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
const has = (s) => js((s) => !!document.querySelector(s), s), click = (s) => js((s) => { document.querySelector(s).click(); return true; }, s);
async function start() {
  const w = await sh(`am start -W -n ${PKG}/.MainActivity`);
  pid = (await until(() => sh(`pidof ${PKG} || true`), 'processus')).split(' ')[0];
  await adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
  const get = async (p) => (await fetch(`http://127.0.0.1:${PORT}/json${p}`)).json();
  page = await until(async () => { const t = (await get('')).find((x) => x.type === 'page' && x.url.startsWith(HOME)); return t && open(t.webSocketDebuggerUrl); }, 'page');
  socle = await get('/version').then((v) => open(v.webSocketDebuggerUrl)).catch((e) => { console.log(`   socle : ${e.message}`); return null; });
  return +(/TotalTime: (\d+)/.exec(w)?.[1] ?? -1);
}
const stop = async () => { page?.close(); socle?.close(); await sh(`am force-stop ${PKG}`); await sleep(1000); };

/** Pile d'appels des fils qui nous intéressent, prise pendant que l'application ne répond pas. */
const pick = (dump, ids, lines) => dump.split(/\n\s*\n|\n(?=")/).filter((b) => ids.some((t) => new RegExp(`sysTid=${t}\\b`).test(b))).map((b) => b.split('\n').filter((l) => /^\s*("|#|native:|at |- )/.test(l)).slice(0, lines).map((l) => `      ${l.trim().replace(/pc [0-9a-f]+ +/, '').slice(0, 190)}`).join('\n')).join('\n');
/** La plus longue image, étape par étape. */
function images(log) {
  const steps = ['HandleInputStart', 'AnimationStart', 'PerformTraversalsStart', 'DrawStart', 'SyncQueued', 'SyncStart', 'IssueDrawCommandsStart', 'SwapBuffers', 'FrameCompleted'];
  const all = [...log.matchAll(/Davey! duration=(\d+)ms;([^\n]*)/g)].map(([, ms, r]) => {
    const v = steps.map((s) => +(new RegExp(`[ ,]${s}=(\\d+)`).exec(r)?.[1] ?? 0)), d = steps.slice(1).map((s, i) => [steps[i], Math.round((v[i + 1] - v[i]) / 1e6)]).sort((a, b) => b[1] - a[1])[0];
    return `${ms} ms (${d[0]} ${d[1]})`;
  });
  return `${all.join(', ') || 'aucune'}${(log.match(/Skipped \d+ frames/g) ?? []).map((s) => ` ; ${s}`).join('')}`;
}
let anr = 0;
async function froid(i, quoi) {
  await stop();
  const t0 = Date.now(), ouvert = await start(), relie = Date.now() - t0;
  const lent = { interface: 0, page: 0 }, since = {}; let fini = false, pile = '';
  const ping = async (k, c, m, p) => { while (!fini && c) { since[k] = Date.now(); await c.send(m, p).catch(() => undefined); lent[k] = Math.max(lent[k], Date.now() - since[k]); since[k] = 0; await sleep(25); } };
  const task = `/proc/${pid}/task`, names = (await sh(`for t in ${task}/*; do read -r c < $t/comm && echo "\${t##*/} $c"; done 2>/dev/null; true`)).split('\n').map((l) => [l.slice(0, l.indexOf(' ')), l.slice(l.indexOf(' ') + 1)]);
  const ids = [['interface', pid], ...names.filter(([, n]) => /^(RenderThread|Chrome_InProcGp|VizCompositorTh)/.test(n)).map(([t, n]) => [n, t])];
  const pings = [ping('interface', socle, 'Browser.getVersion'), ping('page', page, 'Runtime.evaluate', { expression: '0' })];
  const noyau = sh(`i=0; while [ $i -lt 130 ]; do i=$((i+1)); for t in ${ids.map((x) => x[1]).join(' ')}; do s=; read -r s < ${task}/$t/stack; echo "$t $s"; done; sleep 0.04; done 2>/dev/null; true`).catch(() => '');
  const guet = (async () => { while (!fini && !pile) { if (since.interface && Date.now() - since.interface > 1500) pile = `à ${Date.now() - t0} ms\n${pick(await sh(`debuggerd -b ${pid} 2>&1 || true`), ids.map((x) => x[1]), 14)}`; await sleep(50); } })();
  let doigt = '';
  if (quoi === 'projet') {
    await until(() => has('.editor'), 'éditeur'); const vu = Date.now() - t0, t1 = Date.now();
    await sh(`input tap ${view.home}`);
    doigt = `projet affiché ${vu}, « Accueil » touché → ${await until(() => has('.home'), 'accueil', 12000).then(() => `${Date.now() - t1} ms`, () => 'APPUI PERDU')}`;
  } else { await until(() => has('.home'), 'accueil'); doigt = `accueil affiché ${Date.now() - t0}`; }
  const vus = await noyau; fini = true; await Promise.all([...pings, guet]);
  const cpu = (await sh(`cat ${task}/*/stat 2>/dev/null; true`)).split('\n').filter((l) => l.includes(')')).map((l) => { const b = l.lastIndexOf(')'), f = l.slice(b + 2).split(' '); return { n: l.slice(l.indexOf('(') + 1, b), u: +f[11] * 10, k: +f[12] * 10 }; }).sort((a, b) => b.u + b.k - a.u - a.k);
  const sum = (k) => cpu.reduce((s, x) => s + x[k], 0);
  console.log(`${i}. ouvert ${ouvert}, relié ${relie}, ${doigt} ; plus longs silences : interface ${lent.interface}, page ${lent.page}`);
  console.log(`   processeur, programme/système : ${sum('u')}/${sum('k')} ms, dont ${cpu.slice(0, 5).map((x) => `${x.n} ${x.u}/${x.k}`).join(', ')}`);
  const top = (t) => { const c = {}; for (const l of vus.split('\n')) if (l.startsWith(`${t} `)) { const f = /\]\s*([\w.]+)/.exec(l)?.[1] ?? 'en marche'; c[f] = (c[f] ?? 0) + 1; } const s = Object.values(c).reduce((a, b) => a + b, 0) || 1; return Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([f, k]) => `${f} ${Math.round(k / s * 100)} %`).join(', '); };
  console.log(`   dans le système : ${ids.map(([n, t]) => `${n} [${top(t)}]`).join(' ')}`);
  console.log(`   images lentes : ${images(await sh(`logcat -d --pid=${pid} | grep -E 'Davey|Skipped' || true`))}`);
  if (pile) console.log(`   pile pendant le silence, ${pile}`);
  const n = +(await sh(`logcat -d | grep -c 'ANR in ${PKG}' || true`));
  if (n > anr) { anr = n; console.log(`   *** BLOCAGE DE 5 S (ANR) ***\n${pick(await sh('dumpsys activity lastanr-traces 2>/dev/null || true'), ids.map((x) => x[1]), 40)}`); }
  if (quoi === 'projet') { await click('.card[data-project] .pic'); await until(() => has('.editor .saved.ok'), 'projet rouvert'); await sleep(1500); }
  return { ouvert, interface: lent.interface, page: lent.page };
}

console.log(`Android ${await sh('getprop ro.build.version.release')}, ${CHARGE} programmes gourmands, écran ${ECRAN || 'd’origine'}`);
await adb('root').catch((e) => console.log(e.message)); await adb('wait-for-device'); await sleep(2000);
if (ECRAN) { const [s, d] = ECRAN.split('/'); await sh(`wm size ${s}; wm density ${d}`); await sleep(3000); }
await adb('install', '-r', trial);
const repos = async () => { const read = async () => (await sh('head -n 1 /proc/stat')).split(/\s+/).slice(1, 9).map(Number), a = await read(); await sleep(2000); const d = (await read()).map((v, i) => v - a[i]); return (d[3] + d[4]) / d.reduce((s, v) => s + v, 0) > 0.6; };
{ const t = Date.now(); console.log(`Tablette ${await until(repos, 'repos', 120000).then(() => 'au repos', () => 'toujours occupée')} après ${Math.round((Date.now() - t) / 1000)} s`); }
await start(); await until(() => has('.home'), 'accueil'); await click('[data-template=star]'); await until(() => has('.editor .saved.ok'), 'projet'); await sleep(2000);
{
  await sh('uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; true');
  const b = /class="android\.webkit\.WebView"[^>]*bounds="\[(\d+),(\d+)\]/.exec(await sh('cat /sdcard/ui.xml')), k = await js(() => devicePixelRatio), p = await js(() => { const r = document.querySelector('.home-b').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  view = { home: `${Math.round(+b[1] + p.x * k)} ${Math.round(+b[2] + p.y * k)}` }; console.log(`« Accueil » en ${view.home}, ${await js(() => `${innerWidth} × ${innerHeight}`)}, échelle ${k}`);
}
const lourds = Array.from({ length: CHARGE }, () => spawn(process.execPath, ['-e', 'for(;;){}'], { stdio: 'ignore' })), tout = [];
try {
  for (let i = 1; i <= N; i++) tout.push(await froid(i, 'projet').catch(async (e) => { console.log(`${i}. ${e.message}`); await start().catch(() => undefined); if (await has('.home').catch(() => false)) { await click('.card[data-project] .pic').catch(() => undefined); await sleep(3000); } return null; }));
  await click('.home-b').catch(() => undefined); await sleep(1500);
  for (let i = 1; i <= Math.ceil(N / 3); i++) await froid(`accueil ${i}`, 'accueil').catch((e) => console.log(`accueil ${i}. ${e.message}`));
} finally { lourds.forEach((x) => x.kill('SIGKILL')); }
const col = (k) => { const v = tout.filter(Boolean).map((x) => x[k]).sort((a, b) => a - b); return `${k} : médiane ${v[v.length >> 1]}, maximum ${v[v.length - 1]}`; };
console.log(`\nBilan sur ${tout.filter(Boolean).length} démarrages : ${['ouvert', 'interface', 'page'].map(col).join(' ; ')} ; blocages de 5 s : ${anr}`);
process.exit(0);
