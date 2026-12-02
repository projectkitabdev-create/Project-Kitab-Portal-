// Cloudflare settings for the design prototype (separate from the portal).
// Deploy from this folder: `cf deploy public`. Assets-only Worker, free plan, no server code.
export default {
  worker: {
    name: 'kitab-prototype',
    compatibilityDate: '2026-11-27'
  }
};
