import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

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

export default defineConfig({
  plugins: [react(), preloadDisplayFont()],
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
  server: { port: 5173, strictPort: true }
});
