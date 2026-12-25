/**
 * Essai de l'application Android sur un émulateur ou une tablette branchée, avec de vrais appuis envoyés par adb.
 *   node e2e/android.mjs <dossier des APK>      (SHOTS=dossier des captures, « captures » par défaut)
 * Le dossier contient l'APK d'essai (*-essai.apk, inspectable) et l'APK à distribuer.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PKG = 'io.github.harizon4beta.schemelec', PORT = 9333, HOME = 'https://appassets.androidplatform.net/';
const dir = process.argv[2] ?? 'apk', shots = process.env.SHOTS ?? 'captures';
const apks = readdirSync(dir).filter((f) => f.endsWith('.apk')).map((f) => join(dir, f));
const trial = apks.find((f) => /-essai\.apk$/.test(f)), final = apks.find((f) => f !== trial);
mkdirSync(shots, { recursive: true });

const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 2 ** 28 });
const sh = (cmd) => adb('shell', cmd).trim();
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const until = async (fn, what, ms = 20000) => {
  let last;
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) { try { const v = await fn(); if (v) return v; last = undefined; } catch (e) { last = e; } }
  throw new Error(`${what} : rien après ${ms / 1000} s${last ? ` (${last.message})` : ''}`);
};
const shot = async (n) => { await sleep(500); writeFileSync(join(shots, `${n}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 2 ** 28 })); };
const key = async (k) => { sh(`input keyevent ${k}`); await sleep(500); };
/** Écran affiché au premier plan, par exemple « com.android.printspooler/.ui.PrintActivity ». */
const front = () => /ResumedActivity[^\n]*? ([\w.]+\/[\w.$]+)/.exec(sh('dumpsys activity activities'))?.[1] ?? '';

/** L'application est revenue devant, et sa fenêtre reçoit de nouveau les appuis : pendant l'animation, ils se perdraient. */
const back = async () => {
  await until(() => front().startsWith(PKG) && new RegExp(`mCurrentFocus=.*${PKG}`).test(sh('dumpsys window | grep mCurrentFocus || true')), 'retour dans l’application');
  await sleep(1000);
};

/** Éléments visibles à l'écran, toutes applications confondues. */
function screen() {
  sh('uiautomator dump /sdcard/ui.xml >/dev/null 2>&1');
  return [...sh('cat /sdcard/ui.xml').matchAll(/<node ([^>]*)>/g)].map(([, a]) => {
    const g = (k) => new RegExp(`${k}="([^"]*)"`).exec(a)?.[1] ?? '', b = g('bounds').match(/\d+/g).map(Number);
    return { text: g('text'), id: g('resource-id'), cls: g('class'), desc: g('content-desc'), x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, b };
  });
}
const see = (re, what = String(re)) => until(() => screen().find((n) => re.test(n.text) || re.test(n.desc) || re.test(n.id)), what);
const press = async (n) => { sh(`input tap ${Math.round(n.x)} ${Math.round(n.y)}`); await sleep(500); };

/* ── La page, vue par les outils de développement de l'APK d'essai ── */
const errors = [];
let cdp, view;
async function attach() {
  const pid = (await until(() => sh(`pidof ${PKG} || true`), 'démarrage')).split(' ')[0];
  adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
  // Après un plantage, la page morte figure encore un moment dans la liste : elle se ferme ou ne répond pas, on recommence.
  cdp = await until(async () => {
    const page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page' && t.url.startsWith(HOME));
    return page && open(page.webSocketDebuggerUrl);
  }, 'page');
}
async function open(url) {
  const ws = new WebSocket(url), wait = new Map();
  await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = () => ko(new Error('outils de développement')); });
  let n = 0;
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) { wait.get(d.id)(d); wait.delete(d.id); }
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map((a) => a.value ?? a.description).join(' '));
  };
  // Une page qui disparaît doit faire échouer l'essai en cours, pas le laisser sans réponse.
  ws.onclose = () => { wait.forEach((done) => done({ error: { message: 'la page s’est fermée' } })); wait.clear(); };
  const send = (method, params = {}) => new Promise((ok, ko) => {
    if (ws.readyState !== WebSocket.OPEN) { ko(new Error(`${method} : la page est fermée`)); return; }
    const id = ++n; wait.set(id, (d) => (d.error ? ko(new Error(`${method} : ${d.error.message}`)) : ok(d.result))); ws.send(JSON.stringify({ id, method, params }));
  });
  let late;
  try { await Promise.race([send('Runtime.enable'), new Promise((_, ko) => { late = setTimeout(() => ko(new Error('la page ne répond pas')), 5000); })]); }
  catch (e) { ws.close(); throw e; }
  finally { clearTimeout(late); }
  return { send, close: () => ws.close() };
}
const js = async (fn, ...args) => {
  const r = await cdp.send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
/** Part du temps où le processeur de la tablette se repose, sur deux secondes. */
const calm = async () => {
  const read = () => sh('head -n 1 /proc/stat').split(/\s+/).slice(1, 9).map(Number), a = read();
  await sleep(2000);
  const d = read().map((v, i) => v - a[i]);
  return (d[3] + d[4]) / d.reduce((s, v) => s + v, 0);
};
const repos = async (ms) => {
  const t0 = Date.now(), etat = await until(async () => (await calm()) > 0.6, 'repos', ms).then(() => 'au repos', () => 'toujours occupée');
  return `${etat} après ${((Date.now() - t0) / 1000).toFixed(0)} s`;
};
/**
 * Démarrage à froid. Un émulateur n'a pas de carte graphique : il lui faut 3 à 7 s pour dessiner la première image, pendant
 * lesquelles l'application attend son pilote. Un doigt posé à ce moment suffit pour qu'Android la déclare bloquée.
 */
const start = async () => { sh(`am start -W -n ${PKG}/.MainActivity`); await attach(); console.log(`   application ouverte, tablette ${await repos(30000)}`); };
/** Place de la page à l'écran : sous la barre d'état, elle change avec l'orientation. */
const measure = async () => { const w = await until(() => screen().find((n) => n.cls === 'android.webkit.WebView'), 'vue web'); view = { x: w.b[0], y: w.b[1], b: w.b, k: await js(() => devicePixelRatio) }; };
const px = (p) => [Math.round(view.x + p.x * view.k), Math.round(view.y + p.y * view.k)].join(' ');
const box = (sel, has) => js((s, t) => {
  const e = [...document.querySelectorAll(s)].find((x) => !t || x.textContent.includes(t));
  if (!e) return null;
  e.scrollIntoView({ block: 'nearest' });
  const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, h = document.elementFromPoint(x, y);
  return r.width ? { x, y, w: r.width, h: r.height, seen: !!h && (e.contains(h) || h.contains(e)) } : null;
}, sel, has);
/** Attend qu'un élément soit immobile et que rien ne le recouvre : un doigt ne vise pas un bouton qui glisse encore. */
const find = (sel, has) => until(async () => {
  const a = await box(sel, has);
  if (!a?.seen) return null;
  await sleep(80);
  const b = await box(sel, has);
  return b?.seen && a.x === b.x && a.y === b.y ? b : null;
}, has ? `${sel} « ${has} »` : sel);
const tap = async (sel, has) => { sh(`input tap ${px(await find(sel, has))}`); await sleep(350); };
const text = (sel) => js((s) => document.querySelector(s)?.textContent ?? '', sel);
const folio = (x, y) => js((x, y) => {
  const c = document.querySelector('.canvas'), r = c.getBoundingClientRect(), m = c.querySelector('svg > g').transform.baseVal[0].matrix;
  return { x: r.left + m.e + x * m.a, y: r.top + m.f + y * m.d };
}, x, y);
const hold = async (x, y, ms) => { const p = px(await folio(x, y)); sh(`input swipe ${p} ${p} ${ms}`); await sleep(300); };
/** Glisser comme un doigt : quelques étapes, puis un arrêt avant de lâcher. */
const drag = async (a, b) => {
  const at = (t) => px({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  sh([`DOWN ${at(0)}`, ...[0.1, 0.3, 0.6, 0.85, 1].map((t) => `MOVE ${at(t)}`), `UP ${at(1)}`].map((e) => `input motionevent ${e}`).join('; '));
  await sleep(500);
};
const saved = async () => {
  await until(() => js(() => !!document.querySelector('.saved.ok')), 'enregistrement');
  return js(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('schemelec'); q.onsuccess = () => r(q.result); });
    const get = (s, k) => new Promise((r) => { const q = db.transaction(s).objectStore(s).get(k); q.onsuccess = () => r(q.result); });
    const p = await get('projects', await get('kv', 'last'));
    db.close();
    return p;
  });
};
const active = () => js(() => [...document.querySelectorAll('.act')].map((x) => x.textContent).sort());
const pose = async (cat, id) => {
  const back = '.p-head [aria-label=Retour]';
  if (await box(back)) await tap(back);
  await tap(`[data-cat=${cat}]`);
  // Une tablette surchargée prend parfois un appui bref pour un appui long : on touche de nouveau, en le disant.
  if (!await until(() => box(back), cat, 4000).catch(() => null)) { console.log(`   second appui sur la catégorie ${cat}`); await tap(`[data-cat=${cat}]`); }
  await tap(`[data-sym="${id}"]`);
  return text('.toast span');
};
/** Ce que faisait l'application lors du dernier blocage signalé par Android : les appels en cours de son fil d'interface. */
const pile = () => (/"main" prio[^]*?(?=\n\s*\n|$)/.exec(sh(`dumpsys activity lastanr-traces 2>/dev/null || true`))?.[0] ?? '').split('\n').filter((l) => /^\s+(native:|at )/.test(l)).slice(0, 24).join('\n') || 'aucun';

let failed = 0;
async function scenario(name, fn) {
  const n = errors.length, t = Date.now();
  try {
    await fn();
    if (errors.length > n) throw new Error(errors.slice(n).join('\n'));
    console.log(`✓ ${name} (${((Date.now() - t) / 1000).toFixed(0)} s)`);
  } catch (e) {
    failed++;
    console.log(`✗ ${name}\n   ${e.stack}`);
    // De quoi comprendre sans les captures : écran, page, et ce que la tablette dit de l'application.
    const tell = async (what, f) => { try { console.log(`   ${what} : ${await f()}`); } catch (x) { console.log(`   ${what} : ${x.message}`); } };
    await tell('au premier plan', () => front());
    await tell('fenêtre', () => text('.modal h2')); await tell('message', () => text('.toast'));
    await tell('page', () => js(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 500)));
    await tell('journal', () => sh(`logcat -d -t 4000 | grep -iE '${PKG}|lowmemorykiller|render process|sandboxed_process' | grep -vE 'InputDispatcher|WindowManager: Relayout' | tail -n 25 || true`));
    await tell('images lentes', () => sh(`logcat -d --pid=$(pidof -s ${PKG}) | grep -oE 'Davey! duration=[0-9]+ms|Skipped [0-9]+ frames' | tail -n 8 | tr '\\n' ' ' || true`));
    await tell('blocage', () => pile());
    await shot(`echec-${name.slice(0, 24).normalize('NFD').replace(/[^a-z0-9]+/gi, '-')}`).catch(() => undefined);
  }
}

/* ── Tablette à jour ── */
async function complet() {
  await scenario('démarrer, plein écran sous la barre d’état', async () => {
    await start(); await until(() => box('.home'), 'accueil'); await measure();
    const [w, h] = /(\d+)x(\d+)/.exec(sh('wm size')).slice(1).map(Number).sort((a, b) => b - a);
    assert.ok(view.b[1] > 0, 'la barre d’état ne recouvre pas l’application');
    assert.ok(view.b[2] - view.b[0] >= w - 2 && view.b[3] <= h, `vue ${view.b} sur ${w} x ${h}`);
    assert.equal(await js(() => location.origin), HOME.slice(0, -1));
    assert.equal(await js(() => isSecureContext), true);
    console.log(`   stockage : ${JSON.stringify(await js(async () => ({ durable: await navigator.storage.persist(), ...await navigator.storage.estimate() })))}`);
    await shot('01-accueil');
  });
  await scenario('poser un ensemble et sa commande', async () => {
    await tap('[data-testid=new-project]'); await find('.editor');
    assert.match(await pose('ens', 'blk:p-star'), /Blocs commande/);
    await shot('02-ensemble');
    assert.match(await pose('bcmd', 'blk:c-star'), /reliée à Q1, KM1, KM2, KM3/);
    const p = await saved();
    assert.equal(p.folios.length, 2);
    await shot('03-commande');
  });
  await scenario('simuler l’étoile-triangle au doigt', async () => {
    const s2 = (await saved()).folios[1].syms.find((s) => s.tag === 'S2');
    await tap('[data-testid=sim]'); await sleep(400);
    await hold(s2.x, s2.y + 30, 250);
    assert.deepEqual(await active(), ['H1', 'KM1', 'KM2', 'KT1', 'M1'], 'étoile');
    await until(async () => (await active()).includes('KM3'), 'triangle', 9000);
    await shot('04-simulation');
    await key(4); // Retour arrête la simulation
    assert.match(await text('[data-testid=sim]'), /Simuler/);
  });
  await scenario('glisser un symbole, le renommer au clavier, sélection par appui long', async () => {
    await tap('.tabs .add'); await pose('cmd', 'bp-no');
    const n = (await saved()).folios[2].syms.length, from = await find('[data-sym="bp-nc"]'), to = await folio(800, 500);
    await drag(from, { x: to.x, y: to.y + 56 });
    let f = (await saved()).folios[2];
    assert.equal(f.syms.length, n + 1, 'symbole déposé');
    const s = f.syms.at(-1);
    assert.ok(Math.abs(s.x - 800) < 40 && Math.abs(s.y + 30 - 500) < 60, `posé en ${s.x},${s.y}`);
    await tap('[data-testid=rename]'); await find('.rename');
    await tap('#rn-label'); await sleep(1200);
    const gap = await js(() => innerHeight - document.querySelector('#rn-label').getBoundingClientRect().bottom);
    assert.ok(gap > 0, `champ caché par le clavier de ${-gap} px`);
    await shot('05-clavier');
    sh('input text Convoyeur'); await sleep(300); await key(66); await sleep(600);
    f = (await saved()).folios[2];
    assert.equal(f.syms.at(-1).label, 'Convoyeur');
    await measure();
    await js(() => { dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); }); await sleep(200);
    await hold(f.syms[0].x, f.syms[0].y + 30, 900);
    const b = px(await folio(s.x, s.y + 30)); sh(`input tap ${b}`); await sleep(300);
    assert.equal(await text('.selbar .count'), '2 sélectionnés');
    await key(4);
  });
  await scenario('enregistrer les exports dans Téléchargements', async () => {
    await tap('[data-testid=export]');
    for (const [id, head, min] of [['pdf', '%PDF', 20000], ['png', '\x89PNG', 40000], ['svg', '<?xml', 20000], ['csv', '\xef\xbb\xbfRep', 150], ['json', '{', 2000]]) {
      await tap(`[data-export=${id}]`);
      const msg = await until(async () => { const t = await text('.toast span'); return t.includes(`.${id}`) && t; }, `export ${id}`);
      assert.match(msg, /enregistré dans Téléchargements$/);
      const name = msg.replace(/ enregistré.*/, ''), local = join(shots, `export.${id}`);
      adb('pull', `/sdcard/Download/${name}`, local);
      const b = readFileSync(local);
      assert.ok(b.length > min && b.toString('latin1').startsWith(head), `${name} : ${b.length} octets, « ${b.toString('latin1').slice(0, 8)} »`);
    }
    await shot('06-exports');
  });
  await scenario('ouvrir, partager, imprimer', async () => {
    // Le message d'un export remplace celui du précédent : attendre le bon avant de toucher ses boutons.
    const done = (ext) => until(async () => (await text('.toast span')).includes(`.${ext} `), `export ${ext}`);
    await tap('[data-export=png]'); await done('png'); await tap('.toast button', 'Ouvrir');
    await until(() => !front().startsWith(PKG), 'image ouverte par une autre application'); await sleep(2500); await shot('07-ouvrir');
    sh(`am start -W -n ${PKG}/.MainActivity`); await back();
    await tap('[data-export=json]'); await done('json'); await tap('.toast button', 'Partager');
    await until(() => /chooser|resolver/i.test(front()), 'feuille de partage'); await sleep(2500); await shot('08-partager');
    await key(4); await back();
    await tap('[data-export=print]');
    await until(() => front().includes('printspooler'), 'fenêtre d’impression'); await sleep(4000); await shot('09-imprimer');
    await key(4); await back();
    assert.ok(await box('.modal'), 'la fenêtre d’export est restée ouverte');
  });
  await scenario('implantation : vue 3D au doigt, plan coté, plans en PDF', async () => {
    await key(4); await tap('[data-panel=plan]');
    // Un émulateur dessine la 3D sans carte graphique ; une tablette sans WebGL 2 montre le plan coté.
    const vue = await until(() => js(() => (document.querySelector('[data-testid=plan-3d][data-ready="1"]') ? '3D' : document.querySelector('[data-testid=plan-2d]') ? 'plan coté' : '')), 'implantation', 60000);
    console.log(`   vue ${vue}, ${await js(() => { const g = document.createElement('canvas').getContext('webgl2'), x = g?.getExtension('WEBGL_debug_renderer_info'); return g ? g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER) : 'sans WebGL 2'; })}`);
    await sleep(1500); await shot('16-implantation');
    if (vue === '3D') { const r = await js(() => { const b = document.querySelector('[data-testid=plan-3d]').getBoundingClientRect(); return { x: b.x + b.width * 0.35, y: b.y + b.height * 0.5 }; }); await drag(r, { x: r.x + 160, y: r.y + 20 }); await sleep(1500); await shot('17-tourner'); }
    await tap('[data-at="+AR1"]'); await until(async () => /Coffret principal/.test(await text('[data-testid=plan-sheet] h2')), 'fiche du coffret'); await sleep(1500); await shot('18-coffret');
    await tap('[role=radio]', 'Plan coté'); await until(() => box('[data-testid=plan-2d] [data-item]'), 'plan coté'); await shot('19-plan-cote');
    await tap('[data-testid=plan-export]'); await tap('[data-export=plans]');
    const msg = await until(async () => { const t = await text('.toast span'); return t.includes('-implantation.pdf') && t; }, 'plans d’implantation', 60000), local = join(shots, 'implantation.pdf');
    adb('pull', `/sdcard/Download/${msg.replace(/ enregistré.*/, '')}`, local); const b = readFileSync(local).toString('latin1'), n = (b.match(/\/Type \/Page\b/g) ?? []).length, i = (b.match(/\/Subtype \/Image/g) ?? []).length;
    console.log(`   ${n} pages, ${i} images 3D, ${Math.round(b.length / 1024)} Ko`); assert.ok(b.startsWith('%PDF') && n >= 4, `${n} pages`); if (vue === '3D') assert.ok(i >= 2, `${i} images`);
    await key(4); await key(4); await until(() => box('.canvas'), 'retour au schéma'); await tap('[data-testid=export]');
  });
  await scenario('touche Retour : fermer, revenir à l’accueil, rendre la main', async () => {
    await key(4); assert.equal(await box('.modal'), null);
    await key(4); assert.match(await text('.toast'), /accueil/);
    await key(4); await until(() => box('.home'), 'accueil');
    await key(4); await until(() => !front().startsWith(PKG), 'écran d’accueil de la tablette');
    sh(`am start -W -n ${PKG}/.MainActivity`); await until(() => front().startsWith(PKG), 'reprise');
    assert.ok(await box('.home'), 'même page au retour');
  });
  await scenario('rouvrir un fichier projet avec le sélecteur Android', async () => {
    const n = await js(() => document.querySelectorAll('.card[data-project]').length);
    await tap('.brand .ghost');
    await until(() => /documentsui/.test(front()), 'sélecteur de fichiers'); await sleep(1500);
    const file = /schemelec\.json/;
    if (!screen().some((x) => file.test(x.text))) {
      await press(await see(/Show roots|Afficher les racines|Open navigation drawer/i, 'menu du sélecteur'));
      await press(await see(/^(Downloads|Téléchargements)$/, 'dossier Téléchargements'));
    }
    await shot('10-selecteur');
    await press(await see(file, 'fichier projet'));
    await until(() => box('.editor'), 'projet rouvert');
    assert.equal((await saved()).folios.length, 3);
    await key(4); await key(4); await until(() => box('.home'), 'accueil');
    assert.equal(await js(() => document.querySelectorAll('.card[data-project]').length), n + 1);
  });
  await scenario('tourner la tablette et passer en thème sombre sans rien perdre', async () => {
    await tap('.card[data-project] .pic'); await find('.editor');
    await js(() => { window.temoin = 1; });
    sh('settings put system accelerometer_rotation 0'); const r = +sh('settings get system user_rotation') || 0;
    sh(`settings put system user_rotation ${(r + 1) % 4}`); await sleep(2500);
    assert.ok(await js(() => innerHeight > innerWidth), 'portrait'); await measure(); await shot('11-portrait');
    assert.ok(await js(() => { const c = document.querySelector('.canvas').getBoundingClientRect(), f = document.querySelector('.canvas svg > g > rect').getBoundingClientRect(); return f.left >= c.left && f.right <= c.right && f.bottom <= c.bottom; }), 'folio entier une fois tournée');
    sh(`settings put system user_rotation ${r}`); await sleep(2500);
    assert.ok(await js(() => innerWidth > innerHeight), 'paysage'); await measure();
    sh('cmd uimode night yes'); await sleep(1500);
    assert.equal(await js(() => getComputedStyle(document.documentElement).colorScheme), 'dark'); await shot('12-sombre');
    sh('cmd uimode night no'); await sleep(1500);
    assert.equal(await js(() => getComputedStyle(document.documentElement).colorScheme), 'light');
    assert.equal(await js(() => window.temoin), 1, 'la page n’a pas été rechargée');
  });
  await scenario('retrouver le projet après un arrêt brutal', async () => {
    const a = await saved();
    cdp.close(); sh(`am force-stop ${PKG}`); await sleep(800);
    await start(); await until(() => box('.editor'), 'dernier projet rouvert');
    assert.deepEqual((await saved()).folios, a.folios);
  });
  /** Enregistre un fichier du programme et le relit dans Téléchargements. */
  const fichier = async (id, ext) => {
    await tap(`[data-export=${id}]`);
    const msg = await until(async () => { const t = await text('.toast span'); return t.includes(`.${ext} `) && t; }, `export ${ext}`);
    assert.match(msg, new RegExp(`\\.${ext} enregistré dans Téléchargements$`));
    adb('pull', `/sdcard/Download/${msg.replace(/ enregistré.*/, '')}`, join(shots, `programme.${ext}`));
    return readFileSync(join(shots, `programme.${ext}`), 'utf8');
  };
  await scenario('écrire un croquis Arduino au clavier de la tablette, le simuler, l’exporter', async () => {
    await tap('.home-b'); await tap('[data-testid=new-project]');
    await tap('[data-panel=prog]'); await tap('.panel [data-sym="mcu-uno"]'); await tap('[data-new=code]'); await find('[data-testid=code]'); await sleep(500);
    const code = () => js(() => document.querySelector('[data-testid=code]').value);
    // Le doigt se pose au bout de « void loop() { » : le clavier s'ouvre, et la ligne reste visible.
    const fin = await js(() => {
      const t = document.querySelector('[data-testid=code]'), r = t.getBoundingClientRect(), c = getComputedStyle(t), l = t.value.split('\n'), n = l.findIndex((x) => x.startsWith('void loop()'));
      return { x: r.x + parseFloat(c.paddingLeft) + (l[n].length + 3) * parseFloat(c.fontSize) * 0.6, y: r.y + parseFloat(c.paddingTop) + (n + 0.5) * parseFloat(c.lineHeight) };
    });
    const libre = await js(() => innerHeight);
    sh(`input tap ${px(fin)}`); await sleep(1500); await key(66);
    sh("input text 'Serial.printl'"); await tap('[data-word=println]'); sh("input text 'millis()'"); await tap('[data-move="10"]'); await tap('[data-move="10"]'); await key(66);
    // Un clavier qui compose ses mots, comme Gboard : le mot choisi remplace celui qu'il est en train d'écrire. Une vue web de 2021 ne sait pas l'imiter.
    try { for (const w of ['d', 'de', 'del']) await cdp.send('Input.imeSetComposition', { text: w, selectionStart: w.length, selectionEnd: w.length }); }
    catch (e) { if (!/wasn't found/.test(e.message)) throw e; sh('input text del'); console.log('   frappe ordinaire : cette vue web ne simule pas la composition'); }
    await tap('[data-word=delay]'); sh('input text 500'); await sleep(400);
    assert.match(await code(), /\nvoid loop\(\) \{\n {2}Serial\.println\(millis\(\)\);\n {2}delay\(500\);\n {2}digitalWrite\(/);
    const vu = await js(() => { const t = document.querySelector('[data-testid=code]'), b = t.closest('.prog-s').getBoundingClientRect(), n = t.value.slice(0, t.selectionEnd).split('\n').length, y = t.getBoundingClientRect().y + parseFloat(getComputedStyle(t).paddingTop) + n * parseFloat(getComputedStyle(t).lineHeight); return { y, haut: b.top, bas: b.bottom, h: innerHeight }; });
    console.log(`   clavier : ${libre - vu.h} px sur ${libre} ; ligne tapée à ${Math.round(vu.y)}, entre ${Math.round(vu.haut)} et ${Math.round(vu.bas)}`);
    assert.ok(vu.y > vu.haut && vu.y <= vu.bas, 'la ligne tapée est cachée');
    await shot('13-croquis');
    if (vu.h < libre) await key(4); // Retour range d'abord le clavier
    assert.ok(await box('[data-testid=code]'), 'le croquis reste affiché');
    await tap('[data-testid=sim]');
    const t0 = Date.now(), dit = async () => (await text('[data-testid=serial]')).match(/\d+/g)?.map(Number) ?? [];
    const l = await until(async () => { const n = await dit(); return n.length >= 6 && n; }, 'moniteur série', 30000);
    console.log(`   moniteur : ${l.join(', ')} après ${Date.now() - t0} ms`);
    assert.ok(l.slice(1).every((v, i) => v - l[i] >= 500 && v - l[i] < 510), 'une ligne toutes les 0,5 s de la carte');
    await shot('14-moniteur');
    await key(4); // Retour arrête la simulation
    await tap('[data-testid=prog-export]');
    assert.equal(await fichier('ino', 'ino'), await code());
    await key(4);
  });
  await scenario('automate S7-1200 : le Ladder commande le schéma, et s’exporte pour TIA Portal', async () => {
    await tap('.home-b'); await tap('[data-template=s7-ladder]'); await find('.canvas');
    const f = (await saved()).folios[1], s = (t) => f.syms.find((x) => x.tag === t);
    await tap('[data-testid=sim]'); await sleep(400);
    await hold(s('S2').x, s('S2').y + 30, 400); assert.deepEqual(await active(), ['H1', 'KM1', 'M1'], 'marche');
    await tap('[data-tab]'); await find('.rungs'); await shot('15-ladder');
    await tap('.tabs [role=tab]', 'Automate'); await find('.canvas');
    await hold(s('S1').x, s('S1').y + 30, 400); assert.deepEqual(await active(), [], 'arrêt');
    await key(4);
    await tap('[data-testid=export]');
    assert.match(await fichier('scl', 'scl'), /FUNCTION_BLOCK "Programme_A1"[^]*END_ORGANIZATION_BLOCK/); assert.match(await fichier('var', 'xml'), /addr='%Q0\.0'>KM1</);
    await key(4);
  });
}

/* ── Tablette ancienne : message clair, et enregistrement par le sélecteur d'Android 9 et moins ── */
async function ancien() {
  await scenario('demander la mise à jour de la vue web', async () => {
    sh(`am start -W -n ${PKG}/.MainActivity`);
    await see(/Composant Android à mettre à jour/); await shot('20-mise-a-jour');
    await press(await see(/^essayer quand même$/i)); await attach(); await sleep(500);
    // La vieille vue web bute sur la syntaxe : c'est bien pour cela que le message existe.
    assert.ok(errors.length && errors.splice(0).every((e) => /SyntaxError/.test(e)), 'cette vue web sait lire l’application : prendre une version d’Android plus ancienne pour cet essai');
  });
  await scenario('enregistrer et partager sous Android 9', async () => {
    await js(() => {
      window.reponses = [];
      addEventListener('schemelec-fichier', (e) => window.reponses.push(e.detail));
      window.num = window.SchemelecAndroid.begin('essai.csv');
      window.SchemelecAndroid.append(window.num, btoa('un;deux')); window.SchemelecAndroid.append(window.num, btoa(';trois'));
      window.SchemelecAndroid.run(window.num, 'save', 'text/csv', 'A4');
    });
    await until(() => /documentsui/.test(front()), 'choix de l’emplacement'); await sleep(1500); await shot('21-emplacement');
    await press(await see(/^(save|enregistrer)$/i, 'bouton Enregistrer'));
    const r = await until(() => js(() => window.reponses[0]), 'réponse');
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(sh('cat /sdcard/Download/essai.csv'), 'un;deux;trois');
    await js(() => { window.SchemelecAndroid.run(window.num, 'share', 'text/csv', 'A4'); });
    await until(() => /chooser|resolver/i.test(front()), 'feuille de partage'); await shot('22-partager'); await key(4);
  });
}

/* ── Déroulement ── */
const api = +sh('getprop ro.build.version.sdk'), moderne = api >= 31;
console.log(`Android ${sh('getprop ro.build.version.release')} (API ${api}), ${sh('wm size')}, ${sh('wm density')}`);
sh('input keyevent 82'); sh('logcat -c');
adb('install', '-r', trial);
// Une tablette qui vient de démarrer travaille encore : attendre qu'elle se repose, deux minutes au plus.
console.log(`Tablette ${await repos(120000)}`);
console.log(`Vue web : ${sh('for p in com.google.android.webview com.android.webview com.android.chrome; do dumpsys package $p | grep -m1 versionName; done; true').replace(/\s+/g, ' ')}`);
assert.ok(!/android\.permission\.INTERNET/.test(sh(`dumpsys package ${PKG}`)), 'aucun accès au réseau');
await (moderne ? complet() : ancien());
await scenario('aucun plantage dans le journal de la tablette', async () => {
  const log = sh('logcat -d'); writeFileSync(join(shots, 'journal.txt'), log);
  const bad = log.split('\n').filter((l) => /ANR in|Process:|Fatal signal/.test(l) && l.includes(PKG.split('.').pop()));
  assert.deepEqual(bad, []);
});
if (moderne) await scenario('plantage de l’affichage : l’accueil s’ouvre, projets intacts', async () => {
  const pid = sh(`pidof ${PKG}`);
  assert.ok(await box('.editor'), 'un projet est ouvert');
  const n = await js(async () => { const db = await new Promise((r) => { const q = indexedDB.open('schemelec'); q.onsuccess = () => r(q.result); }), k = await new Promise((r) => { const q = db.transaction('projects').objectStore('projects').count(); q.onsuccess = () => r(q.result); }); db.close(); return k; });
  cdp.send('Page.crash').catch(() => undefined); await sleep(2500); cdp.close();
  await attach(); await until(() => box('.home'), 'accueil');
  assert.equal(sh(`pidof ${PKG}`), pid, 'l’application a survécu');
  assert.equal(await js(() => document.querySelectorAll('.card[data-project]').length), n);
});
if (final) await scenario('l’APK à distribuer s’installe et s’ouvre', async () => {
  cdp?.close(); adb('uninstall', PKG); sh('logcat -c');
  adb('install', final); sh(`am start -W -n ${PKG}/.MainActivity`);
  if (moderne) await see(/Nouveau schéma/); else await see(/Composant Android à mettre à jour/);
  await shot('30-apk-final');
  assert.ok(!/DEBUGGABLE/.test(sh(`dumpsys package ${PKG} | grep -i flags || true`)), 'non inspectable');
  // La fiche de l'application montre l'icône et le nom tels que la tablette les affiche.
  sh(`am start -W -a android.settings.APPLICATION_DETAILS_SETTINGS -d package:${PKG}`); await see(/^Schémélec$/, 'fiche de l’application'); await shot('31-fiche');
});
console.log(failed ? `\n${failed} essai${failed > 1 ? 's' : ''} en échec` : '\nTous les essais passent');
process.exit(failed ? 1 : 0);
