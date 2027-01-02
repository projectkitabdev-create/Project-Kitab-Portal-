/* Builds the artist demo into ./dist: node build.mjs. It is the real volunteer app from web/src with a pretend server.
   Classic scripts, relative paths and fonts inside the stylesheet, so it also runs in a sandboxed frame. */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, '../../../web');
const need = createRequire(path.join(web, 'package.json'));
const from = (name) => import(pathToFileURL(need.resolve(name)).href);
const { build } = await from('vite');
const react = (await from('@vitejs/plugin-react')).default;
const swap = { 'volunteer/server': 'server.ts', 'lib/data': 'server.ts', 'lib/supabase': 'stubs.ts', 'lib/session': 'stubs.ts', 'lib/push': 'stubs.ts' };
const dist = path.join(here, 'dist');
await build({
  configFile: false, root: here, publicDir: false, logLevel: 'warn',
  plugins: [{
    name: 'demo', enforce: 'pre',
    resolveId(id, by) {
      if (!by || !id.startsWith('.')) return;
      const at = path.resolve(path.dirname(by), id).replaceAll('\\', '/');
      for (const [end, file] of Object.entries(swap)) if (at.endsWith(`web/src/${end}`)) return path.join(here, file).replaceAll('\\', '/');   // the same id as phone.tsx's own import, or there would be two servers
    },
    transform(code, id) { if (/web[\\/]src[\\/]volunteer/.test(id) && /\/(kipo|brand)\//.test(code)) return code.replace(/([`"])\/(kipo|brand)\//g, '$1$2/'); }
  }, react()],
  resolve: { alias: Object.fromEntries(['react', 'react-dom'].map((n) => [n, path.join(web, 'node_modules', n)])) },
  define: { 'import.meta.env.VITE_SUPABASE_URL': '""', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '""' },
  build: { outDir: dist, emptyOutDir: true, assetsInlineLimit: 1e6, cssCodeSplit: false, target: 'es2022', cssTarget: ['chrome130', 'safari18'],
    rollupOptions: { input: path.join(here, 'phone.tsx'), output: { format: 'iife', entryFileNames: 'phone.js', assetFileNames: 'phone[extname]' } } }
});
fs.copyFileSync(path.join(here, 'index.html'), path.join(dist, 'index.html'));
const frame = (os) => `<!DOCTYPE html><html lang="en-IN" data-os="${os}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Volunteer app, ${os === 'ios' ? 'iPhone' : 'Android'} look</title><link rel="stylesheet" href="phone.css"><style>
html,body,.app{overflow:clip}
.framed .app{--st:54px!important}.framed .android{--st:38px!important}.framed .soon header{padding-top:66px}
[data-theme=light] .vol-host{color-scheme:light}[data-theme=dark] .vol-host{color-scheme:dark}[data-theme=light],[data-theme=light] body{color-scheme:light}[data-theme=dark],[data-theme=dark] body{color-scheme:dark}</style></head><body><div id="root"></div><script src="phone.js"></script></body></html>`;
for (const os of ['ios', 'android']) fs.writeFileSync(path.join(dist, `${os}.html`), frame(os));
fs.cpSync(path.join(web, 'public/kipo'), path.join(dist, 'kipo'), { recursive: true });
fs.mkdirSync(path.join(dist, 'brand'), { recursive: true });
fs.copyFileSync(path.join(web, 'public/brand/wordmark.png'), path.join(dist, 'brand/wordmark.png'));

// For the public copy on Cloudflare Pages (project kitab-volunteer-demo): kept out of search engines, and unable to contact anything else.
fs.rmSync(path.join(dist, 'assets'), { recursive: true, force: true });
fs.writeFileSync(path.join(dist, '_headers'), `/*
  X-Robots-Tag: noindex, nofollow
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: SAMEORIGIN
  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src data:; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'
`);

/* The same demo as one file, ./single/index.html, to send to someone: it opens from disk with no internet. */
const read = (f) => fs.readFileSync(path.join(dist, f), 'utf8');
const data = (f, type) => `data:${type};base64,${fs.readFileSync(path.join(dist, f), 'base64')}`;
const pictures = {};
for (const f of fs.readdirSync(path.join(dist, 'kipo'), { recursive: true })) if (f.endsWith('.webp')) { const name = `kipo/${f.replaceAll('\\', '/')}`; pictures[name] = data(name, 'image/webp'); }
// Kipo is most of the weight: saved again at a slightly lower quality, so the file stays under 10 MB.
const { chromium } = need('playwright');
const browser = await chromium.launch();
await Promise.all(Object.keys(pictures).filter((n) => !n.includes('still-')).map(async (n) => {
  const tab = await browser.newPage();
  const small = await tab.evaluate(async (u) => {
    const i = new Image(); i.src = u; await i.decode();
    const c = Object.assign(document.createElement('canvas'), { width: i.width, height: i.height });
    c.getContext('2d').drawImage(i, 0, 0);
    return c.toDataURL('image/webp', 0.7);
  }, pictures[n]);
  if (small.length < pictures[n].length) pictures[n] = small;
  await tab.close();
}));
await browser.close();
const code = read('phone.js').replaceAll('brand/wordmark.png', data('brand/wordmark.png', 'image/png')).replaceAll('</script', '<\\/script').replaceAll('<!--', '<\\!--');
// Kipo's pictures are asked for by name; each frame looks them up in the page around it.
const lookup = `{const d=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');Object.defineProperty(HTMLImageElement.prototype,'src',{...d,set(v){d.set.call(this,parent.PICTURES[v]||v)}})}`;
const whole = (os) => frame(os).replace('<link rel="stylesheet" href="phone.css">', () => `<style>${read('phone.css')}</style>`)
  .replace('<script src="phone.js"></script>', () => `<script>${lookup}</script><script>${code}</script>`);
const json = (v) => JSON.stringify(v).replaceAll('<', '\\u003c');
const one = read('index.html').replace(' src="ios.html"', '').replace(' src="android.html"', '')
  .replace('<script>', () => `<script>window.PICTURES=${json(pictures)};{const P=${json(whole('ios'))};document.querySelector('#ios iframe').srcdoc=P;document.querySelector('#android iframe').srcdoc=P.replace('data-os="ios"','data-os="android"').replace('iPhone look','Android look')}</script>\n<script>`);
fs.mkdirSync(path.join(here, 'single'), { recursive: true });
fs.writeFileSync(path.join(here, 'single/index.html'), one);
