import { defineConfig, type Plugin } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

type Bundle = Record<string, { type: string; isDynamicEntry?: boolean; name?: string; imports?: string[]; viteMetadata?: { importedCss: Set<string>; importedAssets: Set<string> } }>;

/** The files one side of the site needs before it can draw: its chunk, what that imports, and their styles. */
function filesOf(bundle: Bundle, name: string): string[] {
  const start = Object.keys(bundle).find((f) => bundle[f].isDynamicEntry && bundle[f].name === name);
  if (!start) throw new Error(`The build has no ${name} chunk`);
  const js = new Set<string>();
  const css = new Set<string>();
  const walk = (f: string) => {
    if (js.has(f) || !bundle[f]) return;
    js.add(f);
    bundle[f].viteMetadata?.importedCss.forEach((x) => css.add(x));
    bundle[f].imports?.forEach(walk);
  };
  walk(start);
  return [...css, ...js].map((f) => `/${f}`);
}

/** One site, two addresses (src/main.tsx). Lists each side's files on the address-boot script tag, so
    the right ones start loading at once and neither side downloads the other. Members also get the
    body font (Atkinson) and the display face (Bricolage) early, Latin only. Then writes the volunteer
    side's own service worker (scripts/volunteer-sw.js). Build only: the dev server has no file names. */
function twoSides(): Plugin {
  const TAG = '<script src="/address-boot.js"';
  let index = '';
  return {
    name: 'pk-two-sides',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const bundle = ctx.bundle as unknown as Bundle;
        const fonts = Object.keys(bundle).filter((f) => /(atkinson-hyperlegible-next|bricolage-grotesque)-latin-wght-normal-[\w-]+\.woff2$/.test(f)).map((f) => `/${f}`);
        if (!html.includes(TAG)) throw new Error('index.html has no address-boot script');
        index = html.replace(TAG, `${TAG} data-portal="${[...fonts, ...filesOf(bundle, 'portalMain')].join(' ')}" data-volunteer="${filesOf(bundle, 'volunteerMain').join(' ')}"`);
        return index;
      }
    },
    generateBundle(_options, output) {
      const bundle = output as unknown as Bundle;
      // WhatsApp and others read a link's title and picture from the page without running it. Shared
      // drive links (public/_redirects) get this copy of the page, which says what the link is.
      if (!index) throw new Error('index.html was not built before drive.html');
      const card = [['og:type', 'website'], ['og:site_name', 'Project Kitab'], ['og:title', 'You’re invited to a Project Kitab drive'],
        ['og:description', 'See the day, the area and the places left, then join as a volunteer.'],
        ['og:image', 'https://volunteer.projectkitab.org/brand/drive-share.jpg'], ['og:image:width', '1200'], ['og:image:height', '630']];
      this.emitFile({ type: 'asset', fileName: 'drive.html', source: index.replace(/<title>[^<]*<\/title>/, `<title>Join a Project Kitab drive</title>\n    ${card.map(([p, c]) => `<meta property="${p}" content="${c}" />`).join('\n    ')}`) });
      const main = Object.keys(bundle).filter((f) => /assets\/(index|main)-[\w-]+\.js$/.test(f)).map((f) => `/${f}`);
      const fonts = Object.keys(bundle).filter((f) => /assets\/vol-[\w-]+\.woff2$/.test(f)).map((f) => `/${f}`);
      const still = ['/address-boot.js', '/theme-boot.js', '/volunteer.webmanifest', '/brand/favicon.png', '/brand/volunteer-touch-icon.png',
        ...readdirSync('public/kipo').filter((f) => f.startsWith('still-')).map((f) => `/kipo/${f}`)];
      const files = ['/', ...new Set([...main, ...filesOf(bundle, 'volunteerMain'), ...fonts, ...still])];
      const hash = createHash('sha256').update(files.join()).update(readFileSync('index.html', 'utf8'));
      for (const f of still) hash.update(readFileSync(`public${f}`, 'latin1'));
      const source = readFileSync('scripts/volunteer-sw.js', 'utf8').replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(files));
      this.emitFile({ type: 'asset', fileName: 'volunteer-sw.js', source });
    }
  };
}

/** The business card reader's files at fixed addresses (src/lib/outreach.ts), copied from their free packages. */
function cardReader(): Plugin {
  const files: Record<string, string> = {
    'ocr/worker.min.js': 'tesseract.js/dist/worker.min.js',
    'ocr/core.wasm.js': 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
    'ocr/eng.traineddata.gz': '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'
  };
  const read = (f: string) => readFileSync(`node_modules/${files[f]}`);
  return {
    name: 'pk-card-reader',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const f = (req.url ?? '').slice(1);
        if (!files[f]) { next(); return; }
        if (f.endsWith('.js')) res.setHeader('Content-Type', 'text/javascript');
        res.end(read(f));
      });
    },
    generateBundle() { for (const f of Object.keys(files)) this.emitFile({ type: 'asset', fileName: f, source: read(f) }); }
  };
}

/** A phone turned on its side is wider than 700px, so every phone rule switched off and the laptop
    rail squeezed into a 390px-tall screen. The stylesheets keep one switch, (max-width: 699.98px)
    for phones and (min-width: 700px) for laptops. This step adds "or a touch device under 500px
    tall" to each phone rule, and "but not one of those" to each laptop rule, so landscape phones
    keep the phone layout. iPads and laptops are taller than 500px and are unchanged. */
const PHONE = '(max-width: 699.98px)';
const WIDE = '(min-width: 700px)';
const SIDEWAYS = '(max-height: 500px) and (pointer: coarse)';
/* The device itself must be that small. On Android the on-screen keyboard shrinks the window, so a tablet
   or an open folding phone dropped to the phone layout in the middle of typing. An iPhone reports its
   upright size however it is held; Android turns the two around: so either side counts. */
const SMALL = ['(max-device-height: 500px)', '(max-device-width: 500px)'];
function landscapePhoneQuery(params: string): string {
  return params.split(',').flatMap((raw) => {
    const q = raw.trim();
    if (q.includes(PHONE)) return [q, ...SMALL.map((s) => q.replace(PHONE, `${SIDEWAYS} and ${s}`))];
    if (q.includes(WIDE)) return [' and (min-height: 500.02px)', ' and (pointer: fine)', ' and (min-device-height: 500.02px) and (min-device-width: 500.02px)'].map((s) => q.replace(WIDE, WIDE + s));
    if (q === SIDEWAYS) return SMALL.map((s) => `${q} and ${s}`);
    return [q];
  }).join(', ');
}
const landscapePhones = {
  postcssPlugin: 'pk-landscape-phones',
  AtRule: { media(at: { params: string }) { at.params = landscapePhoneQuery(at.params); } }
};

export default defineConfig({
  css: { postcss: { plugins: [landscapePhones] } },
  plugins: [
    react(),
    twoSides(),
    cardReader(),
    // Installable app + offline shell. The service worker precaches the shell, every page's
    // code and the Latin fonts, so the portal opens with no connection; data comes from the
    // offline read cache (src/lib/offline.ts). public/push-sw.js adds push notifications.
    VitePWA({
      registerType: 'prompt',      // src/lib/pwa.ts applies an update at once on a fresh page, else when the tab is hidden
      injectRegister: false,
      manifest: {
        id: '/',
        name: 'Project Kitab Member Portal',
        short_name: 'Kitab Portal',
        description: 'Work, volunteering and updates for Project Kitab members.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',   // folding phones and tablets are used on their side
        background_color: '#071721',
        theme_color: '#071721',
        lang: 'en-IN',
        icons: [
          { src: '/brand/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/brand/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/brand/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      includeAssets: [],
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2}', 'brand/*.png', 'sounds/*.wav'],
        // Other scripts' fonts load only when a page shows such text; cached on first use.
        // The map library is large: only people who open a map download it, then it is kept.
        globIgnores: ['**/*-latin-ext-*.woff2', '**/*-vietnamese-*.woff2', '**/PlaceMap-*', '**/maplibre-gl-worker-*',
          // Finds faces in team photos: only a manager with a new photo downloads it.
          '**/face-api*',
          // Reads business cards: only someone who scans one downloads it.
          'ocr/**', '**/tesseract*',
          // Makes WebP photos in Safari: only someone adding a drive photo downloads it.
          '**/webpWorker-*', '**/webp_enc*',
          // Only the volunteer address uses these; it has its own worker.
          'brand/volunteer-*', 'brand/drive-share.jpg', 'drive.html', '**/volunteerMain-*', '**/vol-*.woff2', 'volunteer-sw.js'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/brand\//, /^\/assets\//, /\/[^/?]+\.[a-z0-9]+$/i],
        cleanupOutdatedCaches: true,
        importScripts: ['/push-sw.js'],
        runtimeCaching: [{
          urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/assets\/(PlaceMap|maplibre-gl-worker)-/.test(url.pathname),
          handler: 'CacheFirst',
          options: { cacheName: 'pk-map', expiration: { maxEntries: 6 } }
        }, {
          urlPattern: ({ url, sameOrigin }) => sameOrigin && /\.woff2$/.test(url.pathname),
          handler: 'CacheFirst',
          options: { cacheName: 'pk-fonts', expiration: { maxEntries: 20 } }
        }]
      }
    })
  ],
  build: {
    outDir: 'dist',
    sourcemap: false,
    // Fonts are never inlined as data: URLs: the site's CSP (default-src 'self') blocks those.
    assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
    rolldownOptions: {
      output: {
        // Libraries change rarely, so they sit in their own files: after a deploy, a returning
        // member's browser re-downloads only the portal's own code, not React or Supabase.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\/](react|react-dom|react-router|scheduler)[\/]/ },
            { name: 'supabase', test: /node_modules[\/](@supabase|iceberg-js|tslib)[\/]/ }
          ]
        }
      }
    }
  },
  worker: { format: 'es' },
  server: { port: 5173, strictPort: true }
});
