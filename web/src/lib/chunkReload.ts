/* After a deploy, a tab opened earlier may ask for a page file that no longer exists. One
   automatic reload fetches the new version. A second failure within a minute is shown to the
   member instead, so a real fault never turns into a reload loop. */

const KEY = 'pk-chunk-reload-at';   // public/address-boot.js uses the same key

declare global { interface Window { pkFreshFiles?: (more?: string[]) => Promise<boolean> } }

/** True for "this page's code file could not be fetched" errors from any browser. */
export function isChunkLoadError(error: unknown): boolean {
  const msg = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported|ChunkLoadError|Unable to preload CSS/i.test(msg);
}

/**
 * Reloads once, unless that already happened in the last minute. Returns whether it reloads.
 * Every file the page uses is fetched again past the caches first (pkFreshFiles in
 * public/address-boot.js): right after a deploy the edge can briefly answer one with index.html,
 * /assets files are cached for a year, and the error names only the file at the top.
 */
export function reloadOnceForNewVersion(error?: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  let last = 0;
  try { last = Number(sessionStorage.getItem(KEY) ?? 0); } catch { /* private mode */ }
  if (Date.now() - last < 60_000) return false;
  try { sessionStorage.setItem(KEY, String(Date.now())); } catch { return false; }
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const urls = [...new Set(msg.match(/https?:\/\/[^\s'"]+\/assets\/[^\s'"]+/g) ?? [])];
  const fresh = window.pkFreshFiles?.(urls) ?? Promise.all(urls.map((u) => fetch(u, { cache: 'reload' }).catch(() => undefined)));
  void fresh.catch(() => undefined).then(() => window.location.reload());
  return true;
}

/** Vite reports a failed preload of a page's files; handle it the same way. */
export function installChunkReload(): void {
  window.addEventListener('vite:preloadError', (event) => {
    if (reloadOnceForNewVersion((event as Event & { payload?: unknown }).payload)) event.preventDefault();
  });
}
