import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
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
