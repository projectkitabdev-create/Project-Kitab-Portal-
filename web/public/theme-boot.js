/* Runs before the first paint (CSP forbids inline scripts, so it is a file).
   1. Theme: dark unless this device chose light or "match my device" (same rules as lib/theme.ts).
   2. Platform: iPhone/iPad or Android, so phone navigation can take that platform's look.
   3. Recovery from a bad cached page file (below). */
(function () {
  var root = document.documentElement;
  var light = false;
  try { var c = localStorage.getItem('pk-theme-choice'); light = c === 'light' || (c === 'system' && matchMedia('(prefers-color-scheme: light)').matches); } catch (e) { /* storage blocked: dark */ }
  root.setAttribute('data-theme', light ? 'light' : 'dark');
  var ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) root.setAttribute('data-platform', 'ios');
  else if (/Android/.test(ua)) root.setAttribute('data-platform', 'android');
})();

/* 3. A start that failed because this browser holds a bad copy of a page file. Right after a
      deploy, the edge can briefly answer a new /assets file with index.html; /assets files are
      cached for a year, so that copy would stick and the portal would never open. When the
      page's code fails to load, fetch each of its files again past the cache (which replaces
      the stored copy), then reload once. lib/chunkReload.ts does the same for later pages. */
(function () {
  var KEY = 'pk-boot-repair-at';
  window.addEventListener('error', function (e) {
    var t = e.target;
    if (!t || t.tagName !== 'SCRIPT' || t.type !== 'module' || navigator.onLine === false) return;
    try {
      if (Date.now() - Number(sessionStorage.getItem(KEY) || 0) < 60000) return;
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch (err) { return; }
    var urls = [t.src];
    var links = document.querySelectorAll('link[rel="modulepreload"], link[rel="stylesheet"]');
    for (var i = 0; i < links.length; i++) if (links[i].href.indexOf('/assets/') >= 0) urls.push(links[i].href);
    Promise.all(urls.map(function (u) { return fetch(u, { cache: 'reload' }).catch(function () {}); }))
      .then(function () { location.reload(); });
  }, true);
})();
