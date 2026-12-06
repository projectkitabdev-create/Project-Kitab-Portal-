/* After a deploy, a tab opened earlier may ask for a page file that no longer exists. One
   automatic reload fetches the new version. A second failure within a minute is shown to the
   member instead, so a real fault never turns into a reload loop. */

const KEY = 'pk-chunk-reload-at';

/** True for "this page's code file could not be fetched" errors from any browser. */
export function isChunkLoadError(error: unknown): boolean {
  const msg = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported|ChunkLoadError|Unable to preload CSS/i.test(msg);
}

/** Reloads once, unless that already happened in the last minute. Returns whether it reloads. */
export function reloadOnceForNewVersion(): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  let last = 0;
  try { last = Number(sessionStorage.getItem(KEY) ?? 0); } catch { /* private mode */ }
  if (Date.now() - last < 60_000) return false;
  try { sessionStorage.setItem(KEY, String(Date.now())); } catch { return false; }
  window.location.reload();
  return true;
}

/** Vite reports a failed preload of a page's files; handle it the same way. */
export function installChunkReload(): void {
  window.addEventListener('vite:preloadError', (event) => {
    if (reloadOnceForNewVersion()) event.preventDefault();
  });
}
