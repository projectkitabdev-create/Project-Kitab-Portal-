// Cloudflare deployment settings for the cf CLI (`npm run deploy` → `cf deploy web/dist`).
// The site is an assets-only Worker (Workers Static Assets, free plan): no server code.
// A plain object is used instead of `defineConfig` from "cf/config" so the project does not
// need the cf package installed locally; the shape is the same.
export default {
  worker: {
    name: 'kitab-portal',
    compatibilityDate: '2026-11-27',
    assets: {
      // React Router handles /inbox, /council, … in the browser: serve index.html for unknown paths.
      notFoundHandling: 'single-page-application'
    }
  }
};
