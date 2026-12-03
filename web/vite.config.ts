import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Fonts are never inlined as data: URLs: the site's CSP (default-src 'self') blocks those.
  build: { outDir: 'dist', sourcemap: false, assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined) },
  server: { port: 5173, strictPort: true }
});
