import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/** Preloads the body font (Atkinson, Latin) only: titles can arrive a moment later. */
function preloadBodyFont(): Plugin {
  return {
    name: 'pk-preload-body-font',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const file = Object.keys(ctx.bundle ?? {}).find((f) => /atkinson-hyperlegible-next-latin-wght-normal-[\w-]+\.woff2$/.test(f));
        return file ? [{ tag: 'link', injectTo: 'head', attrs: { rel: 'preload', href: `/${file}`, as: 'font', type: 'font/woff2', crossorigin: '' } }] : [];
      }
    }
  };
}

/** Preloads the display face's latin file only (about 40 KB), so big titles paint in Bricolage
    without waiting for the CSS; its other subsets stay on demand. Build only: the dev server
    has no hashed file names. */
function preloadDisplayFont(): Plugin {
  return {
    name: 'kitab-preload-display-font',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const file = Object.keys(ctx.bundle ?? {}).find((f) => /bricolage-grotesque-latin-wght-normal-[^/]*\.woff2$/.test(f));
        if (!file) return [];
        return [{ tag: 'link', attrs: { rel: 'preload', href: `/${file}`, as: 'font', type: 'font/woff2', crossorigin: '' }, injectTo: 'head' }];
      }
    }
  };
}


/** A phone turned on its side is wider than 700px, so every phone rule switched off and the laptop
    rail squeezed into a 390px-tall screen. The stylesheets keep one switch, (max-width: 699.98px)
    for phones and (min-width: 700px) for laptops. This step adds "or a touch screen under 500px
    tall" to each phone rule, and "but not one of those" to each laptop rule, so landscape phones
    keep the phone layout. iPads and laptops are taller than 500px and are unchanged. */
const PHONE = '(max-width: 699.98px)';
const WIDE = '(min-width: 700px)';
const SIDEWAYS = '(max-height: 500px) and (pointer: coarse)';
function landscapePhoneQuery(params: string): string {
  return params.split(',').flatMap((raw) => {
    const q = raw.trim();
    if (q.includes(PHONE)) return [q, q.replace(PHONE, SIDEWAYS)];
    if (q.includes(WIDE)) return [q.replace(WIDE, WIDE + ' and (min-height: 500.02px)'), q.replace(WIDE, WIDE + ' and (pointer: fine)')];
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
    preloadBodyFont(),
    preloadDisplayFont(),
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
        orientation: 'portrait',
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
          'brand/volunteer-*'],  // only the volunteer address uses these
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
