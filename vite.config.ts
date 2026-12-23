import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** Service worker : met toute l'application en cache pour l'usage hors connexion. */
const offline = (): Plugin => ({
  name: 'offline',
  apply: 'build',
  generateBundle(_o, bundle) {
    const files = ['./', './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png', './apple-touch-icon.png', ...Object.keys(bundle).filter((f) => f !== 'index.html' && !f.endsWith('.woff')).map((f) => `./${f}`)];
    const v = createHash('sha256').update(Object.values(bundle).map((b) => ('code' in b ? b.code : b.source.toString())).join('')).digest('hex').slice(0, 12);
    this.emitFile({
      type: 'asset', fileName: 'sw.js',
      source: `const C='schemelec-${v}',F=${JSON.stringify(files)};
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('schemelec-')&&x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET'||new URL(r.url).origin!==location.origin)return;
if(r.mode==='navigate'){e.respondWith(fetch(r).catch(()=>caches.match('./',{ignoreSearch:true,ignoreVary:true})));return}
e.respondWith(caches.match(r,{ignoreVary:true}).then(h=>h||fetch(r)))});
`,
    });
  },
});

/** L'artefact mono-fichier n'a ni manifeste ni icônes à côté de lui. */
const strip = (): Plugin => ({ name: 'strip', enforce: 'pre', transformIndexHtml: { order: 'pre', handler: (h) => h.replace(/<link rel="(icon|apple-touch-icon|manifest)"[^>]*>\n?/g, '') } });

/** Certains hébergeurs refusent le caractère U+FFFD, que des dépendances contiennent dans leurs chaînes. */
const escaped = (): Plugin => ({
  name: 'escaped', enforce: 'post',
  generateBundle: { order: 'post', handler(_o, bundle) { for (const b of Object.values(bundle)) if (b.type === 'asset' && b.fileName.endsWith('.html')) b.source = b.source.toString().replaceAll('\uFFFD', '\\uFFFD'); } },
});

// Modules facultatifs de jsPDF (rendu HTML), inutiles ici : le PDF est produit depuis du SVG.
const unused = Object.fromEntries(['html2canvas', 'dompurify', 'canvg'].map((m) => [m, fileURLToPath(new URL('./src/export/empty.ts', import.meta.url))]));

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig(({ mode }) => ({
  base: './',
  define: { __VERSION__: JSON.stringify(version) },
  resolve: { alias: unused },
  plugins: mode === 'single' ? [react(), strip(), viteSingleFile(), escaped()] : [react(), offline()],
  publicDir: mode === 'single' ? false : 'public',
  // Vue web d'une tablette Android 12 jamais mise à jour, et iPad resté sous iPadOS 15.
  build: { target: ['chrome91', 'safari15'], outDir: mode === 'single' ? 'dist-single' : 'dist', chunkSizeWarningLimit: 1500 },
  // Des programmes au hasard par centaines : cinq secondes ne suffisent pas toujours sur une machine chargée.
  test: { testTimeout: 40000 },
}));
