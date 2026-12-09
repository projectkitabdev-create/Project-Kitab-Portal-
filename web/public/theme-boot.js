/* Runs before the first paint (CSP forbids inline scripts, so it is a file).
   1. Theme: the member's saved choice ('light' or 'dark'), or by default the time of day in India:
      light from 06:00 to 18:30, dark otherwise. lib/theme.ts keeps it current afterwards.
   2. Platform: iPhone/iPad or Android, so phone navigation can take that platform's look.
   3. Recovery from a bad cached page file (below). */
(function () {
  var root = document.documentElement;
  try {
    var saved = localStorage.getItem('pk-theme');
    var theme = saved === 'light' || saved === 'dark' ? saved : null;
    if (!theme) {
      var parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date());
      var get = function (t) { for (var i = 0; i < parts.length; i++) if (parts[i].type === t) return Number(parts[i].value); return 0; };
      var h = get('hour') + get('minute') / 60;
      theme = h >= 6 && h < 18.5 ? 'light' : 'dark';
    }
    root.setAttribute('data-theme', theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f3f6f8' : '#071721');
  } catch (e) { /* storage blocked: the stylesheet's dark default stays */ }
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
