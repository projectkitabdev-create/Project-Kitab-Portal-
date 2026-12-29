/* Builds the website into dist/. No framework: the templates in src/ are plain functions that return HTML.
     node build.mjs             works anywhere; missing photographs become plain placeholders
     node build.mjs --release   for the real site: stops if a photograph, a name or the database address is missing
     node build.mjs --private   with --release, a test copy that opens only from the link printed at the end
     node build.mjs --live      with --release, also lets search engines in. Only for the launch itself. */
import fs from 'node:fs'; import path from 'node:path'; import { createHash, randomBytes } from 'node:crypto'; import { pathToFileURL, fileURLToPath } from 'node:url';
import esbuild from 'esbuild'; import sharp from 'sharp';
const ROOT = path.dirname(fileURLToPath(import.meta.url)), at = (...p) => path.join(ROOT, ...p), DIST = at('dist'), OUT = at('dist/assets'), TMP = at('.build');
const RELEASE = process.argv.includes('--release'), LIVE = process.argv.includes('--live'), PRIVATE = process.argv.includes('--private'), lacks = [];
/* ---- settings: the database's address and its public key, the same two the portal uses ---- */
const env = { ...process.env }; for (const f of [at('.env.production.local'), at('../web/.env.production.local')]) if (fs.existsSync(f)) for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*(VITE_SUPABASE_(?:URL|ANON_KEY))\s*=\s*"?([^"\s]+)"?/); if (m) env[m[1]] ??= m[2]; }
const db = (env.VITE_SUPABASE_URL || '').replace(/\/$/, ''), key = env.VITE_SUPABASE_ANON_KEY || ''; if (!db || !key) lacks.push('VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY');
// The key must be the public one: a secret key here would open the whole database.
if (/^sb_secret_/.test(key) || (key.split('.').length === 3 && JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role !== 'anon')) throw Error('VITE_SUPABASE_ANON_KEY is not the public key. Stopping.');
if (LIVE && !RELEASE) throw Error('--live needs --release.');
if (LIVE && PRIVATE) throw Error('Choose --live or --private, not both.');
// The link's key is made once and kept in the private folder, so the link stays the same between test copies.
const KEYFILE = at('private/test-key.txt'); let testKey = ''; if (PRIVATE) { if (!fs.existsSync(KEYFILE)) { fs.mkdirSync(at('private'), { recursive: true }); fs.writeFileSync(KEYFILE, randomBytes(18).toString('base64url')); } testKey = fs.readFileSync(KEYFILE, 'utf8').trim(); }
for (const f of [...fs.readFileSync(at('photos.txt'), 'utf8').split(/\s+/).filter(Boolean).map(n => `private/photos/${n}.webp`), 'private/people.json']) if (!fs.existsSync(at(f))) lacks.push(f);
if (RELEASE && lacks.length) { console.error('Not building a release. Missing:\n  ' + lacks.join('\n  ')); process.exit(1); }
// Everything that can stop a build is checked above, before the last one is cleared away.
for (const d of [DIST, TMP]) fs.rmSync(d, { recursive: true, force: true }); for (const d of [OUT, TMP]) fs.mkdirSync(d, { recursive: true });

const put = (name, data) => { const e = path.extname(name), f = `${path.basename(name, e)}-${createHash('sha256').update(data).digest('hex').slice(0, 10)}${e}`; fs.writeFileSync(path.join(OUT, f), data); return '/assets/' + f; };
/* Width and height from the file itself, so pages hold a picture's place before it loads. */
const size = b => { const k = b.toString('latin1', 12, 16); if (k === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]; if (k === 'VP8L') { const v = b.readUInt32LE(21); return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1]; } return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]; };

/* ---- files ---- */
const art = {}; for (const d of ['art', 'fonts']) for (const f of fs.readdirSync(at(d))) art[f] = put(f, fs.readFileSync(at(d, f)));
/* The cloth is grey thread. Kept as shadow over nothing, it darkens whatever colour lies under it just as multiplying would,
   but as a plain picture: asking the browser to multiply is slow to paint on iPhones. */
{ const { data, info } = await sharp(at('art/cloth.webp')).resize(192).greyscale().raw().toBuffer({ resolveWithObject: true }), px = Buffer.alloc(info.width * info.height * 4); for (let i = 0; i < info.width * info.height; i++) px[i * 4 + 3] = 255 - data[i * info.channels]; art['cloth.webp'] = put('cloth.webp', await sharp(px, { raw: { width: info.width, height: info.height, channels: 4 } }).webp({ lossless: true, effort: 6 }).toBuffer()); }
const named = [...new Set([...['pages.js', 'blog.js', 'team.js'].map(f => fs.readFileSync(at('src', f), 'utf8')).join('\n').matchAll(/'([a-z][a-z0-9]+)'/g)].map(m => m[1]))], listed = fs.readFileSync(at('photos.txt'), 'utf8').split(/\s+/).filter(Boolean);
const WIDTHS = [400, 800, 1200], blank = put('placeholder.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800"><path fill="#8fb4bd" d="M0 0h1200v800H0z"/></svg>'), PHOTOS = {};
for (const n of listed) { const f = at('private/photos', n + '.webp'); if (fs.existsSync(f)) { const b = fs.readFileSync(f), [w, h] = size(b); PHOTOS[n] = { src: put(n + '.webp', b), w, h, set: [] }; for (const k of n.startsWith('still-') ? [] : WIDTHS) if (w > k * 1.15) PHOTOS[n].set.push([k, put(`${n}-${k}.webp`, await sharp(b).resize(k).webp({ quality: 78, effort: 5 }).toBuffer())]); } else { PHOTOS[n] = { src: blank, w: 1200, h: 800, set: [] }; } }
for (const n of listed) if (!named.includes(n) && n !== 'still-room') console.log('Not used on any page:', n);
art['still-room.webp'] = PHOTOS['still-room'].src;
let PEOPLE = { stage: 'Names to be added.', guests: 'Names to be added.' }; if (fs.existsSync(at('private/people.json'))) PEOPLE = JSON.parse(fs.readFileSync(at('private/people.json'), 'utf8'));

/* ---- styles and the page script ---- */
const css = fs.readFileSync(at('src/site.css'), 'utf8').replace(/url\(\/([\w.-]+)\)/g, (m, f) => { if (!art[f]) throw Error('Styles ask for ' + f); return `url(${art[f]})`; });
const FILES = { css: put('site.css', (await esbuild.transform(css, { loader: 'css', minify: true })).code), favicon: art['favicon.png'], archivo: art['archivo.woff2'], share: art['still-hero.webp'] };
/* The outline of India as rows of [from, to], so the browser needs neither the drawing nor time to read it. */
const { INDIA } = await import(pathToFileURL(at('src/india.js'))), LAND = INDIA.split('Z').filter(Boolean).map(r => r.slice(1).split('L').map(p => p.split(' ').map(Number)));
const ROWS = Array.from({ length: Math.ceil(Math.max(...LAND.flat().map(p => p[1]))) }, (_, y) => LAND.flatMap(r => r.flatMap(([x0, y0], i) => { const [x1, y1] = r[(i + 1) % r.length], q = y + .5; return y0 > q !== y1 > q ? [x0 + (q - y0) / (y1 - y0) * (x1 - x0)] : []; })).sort((a, b) => a - b).map(x => +x.toFixed(1)));
const india = { name: 'india', setup(b) { b.onResolve({ filter: /^built:india$/ }, () => ({ path: 'india', namespace: 'india' })); b.onLoad({ filter: /.*/, namespace: 'india' }, () => ({ contents: JSON.stringify(ROWS), loader: 'json' })); } };
const shaper = await esbuild.build({ entryPoints: [at('src/shaper.js')], bundle: true, format: 'iife', minify: true, target: 'es2020', plugins: [india], write: false, absWorkingDir: ROOT }), SHAPER = put('shaper.js', Buffer.from(shaper.outputFiles[0].contents));
const js = await esbuild.build({ plugins: [india], define: { SHAPER: JSON.stringify(SHAPER), QUIET: JSON.stringify(art['quiet.wav']), METER: String(PRIVATE) }, entryPoints: [at('src/client.js')], bundle: true, splitting: true, format: 'esm', minify: true, target: 'es2022', outdir: OUT, entryNames: 'site-[hash]', chunkNames: '[name]-[hash]', metafile: true, legalComments: 'none', banner: { js: '/* The 3D uses three.js (MIT licence, threejs.org). */' }, absWorkingDir: ROOT });
FILES.js = '/assets/' + path.basename(Object.entries(js.metafile.outputs).find(([, o]) => o.entryPoint?.endsWith('client.js'))[0]);
// The page starts as its still version. This lets the 3D in, unless the visitor is saving data, on a very slow line or a
// very small device, or the 3D was too much for this device within the last week (client.js, giveUp).
const BOOT = "(function(d,n){var c=n.connection||{},t=0;try{t=+localStorage.getItem('pk-still')||0}catch(e){}if(!(c.saveData||/2g/.test(c.effectiveType)||n.deviceMemory<=1||Date.now()-t<6048e5))d.classList.remove('flat')})(document.documentElement,navigator)";
const SITE = { origin: 'https://projectkitab.org', live: LIVE, gate: testKey && createHash('sha256').update(testKey).digest('hex'), db, key, boot: BOOT, bootHash: 'sha256-' + createHash('sha256').update(BOOT).digest('base64') };

/* ---- the server part, and every page that never changes ---- */
const built = { name: 'built', setup(b) { b.onResolve({ filter: /^built:assets$/ }, () => ({ path: 'assets', namespace: 'built' })); b.onLoad({ filter: /.*/, namespace: 'built' }, () => ({ contents: JSON.stringify({ PHOTOS, FILES, PEOPLE, SITE }), loader: 'json' })); } };
const opt = { bundle: true, format: 'esm', target: 'es2022', plugins: [built], absWorkingDir: ROOT };
await esbuild.build({ ...opt, entryPoints: [at('src/worker.js')], outfile: at('dist/_worker.js'), minify: true });
await esbuild.build({ ...opt, stdin: { contents: "export { PAGES } from './src/pages.js'; export { BLOGS } from './src/blog.js'; export { shell, missing } from './src/shell.js'; export { HEADERS } from './src/worker.js';", resolveDir: ROOT }, outfile: path.join(TMP, 'render.mjs') });
const { PAGES, BLOGS, shell, missing, HEADERS } = await import(pathToFileURL(path.join(TMP, 'render.mjs')));
const save = (p, html) => { const f = at('dist', p === '/' ? 'index.html' : p.slice(1) + '.html'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, html); };
for (const [p, page] of Object.entries(PAGES)) { const b = BLOGS.find(b => '/blog/' + b.address === p); save(p, shell({ ...page, about: page.about || b?.summary, article: b, cover: b && PHOTOS[b.cover].src }, page.html(), p)); }
save('/404', missing());
const { 'content-type': _, ...always } = HEADERS;
fs.writeFileSync(at('dist/_headers'), `/*\n${Object.entries(always).map(([k, v]) => `  ${k}: ${v}`).join('\n')}\n\n# Names under /assets change whenever the file does.\n/assets/*\n  cache-control: public, max-age=31536000, immutable\n`);
// Addresses from the first site, so old links and search results still land somewhere.
fs.writeFileSync(at('dist/_redirects'), ['/what-we-do /who-we-are', '/initiatives /#initiatives', '/initiatives/kitab-cup-season-1 /initiatives/kitab-cup', '/initiatives/kitab-cup-season-2 /initiatives/kitab-cup'].map(l => l + ' 301').join('\n') + '\n');
fs.writeFileSync(at('dist/_routes.json'), JSON.stringify({ version: 1, include: PRIVATE ? ['/*'] : ['/blog', '/blog/*', '/team', '/team/*', '/sitemap.xml'], exclude: PRIVATE ? [] : BLOGS.map(b => '/blog/' + b.address) }, null, 2));
fs.writeFileSync(at('dist/robots.txt'), LIVE ? `User-agent: *\nAllow: /\nSitemap: ${SITE.origin}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n');
fs.rmSync(TMP, { recursive: true, force: true });
const kb = f => Math.round(fs.statSync(at('dist', f)).size / 1024) + ' KB'; console.log(`Built ${Object.keys(PAGES).length} pages. Homepage ${kb('index.html')}, styles ${kb(FILES.css)}, page script ${kb(FILES.js)}, server ${kb('_worker.js')}.${LIVE ? ' Open to search engines.' : ' Hidden from search engines.'}`);
if (lacks.length) console.log(`Not a release: ${lacks.length} private files or settings missing, so placeholders are used.`);
if (PRIVATE) console.log('Private test copy: add ?key= and the text in private/test-key.txt to its address.');
