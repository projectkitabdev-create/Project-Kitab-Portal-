/* One site, two addresses (src/main.tsx). Runs at the top of <body>, when the head's links exist and
   before the page finishes loading. It starts fetching the files this address needs (vite.config.ts
   lists them on this script's tag), and makes volunteer.projectkitab.org its own app: own icon, own
   name, and light or dark as the phone is set. */
(function () {
  var mine = location.hostname.indexOf('volunteer.') === 0;
  var tag = document.currentScript;
  // The donation page loads its own small files, and never the portal's styles.
  var give = location.hostname.indexOf('give.') === 0 || location.pathname === '/give-preview';
  var files = give ? [] : ((tag && tag.getAttribute(mine ? 'data-volunteer' : 'data-portal')) || '').split(' ');

  /* For a few seconds after a deploy, the server can answer a new file with index.html, and the
     browser would keep that answer for a year. This fetches every file the page uses again, past
     both caches, and waits until each one is right (at most about 20 seconds). Resolves to whether
     they all are. src/lib/chunkReload.ts calls it before its one reload. */
  window.pkFreshFiles = function (more) {
    var want = files.concat(more || []);
    var main = document.querySelector('script[type="module"][src]');
    if (main) want.push(main.src);
    performance.getEntriesByType('resource').forEach(function (e) { want.push(e.name); });
    var urls = {};
    want.forEach(function (f) {
      if (!f) return;
      var u = new URL(f, location.href);
      if (u.origin === location.origin && u.pathname.indexOf('/assets/') === 0) urls[u.origin + u.pathname] = true;
    });
    var isPage = function (r) { return (r.headers.get('content-type') || '').indexOf('text/html') !== -1; };
    var forget = function (u) {
      if (!window.caches) return Promise.resolve();
      return caches.keys().then(function (keys) {
        return Promise.all(keys.map(function (k) {
          return caches.open(k).then(function (c) {
            return c.match(u, { ignoreSearch: true }).then(function (r) { return r && isPage(r) ? c.delete(u, { ignoreSearch: true }) : false; });
          });
        }));
      }).catch(function () { /* storage blocked */ });
    };
    var get = function (u, tries) {
      return forget(u).then(function () { return fetch(u, { cache: 'reload' }); }).then(function (r) { return r.ok && !isPage(r); }, function () { return false; })
        .then(function (good) {
          if (good || tries <= 0) return good;
          return new Promise(function (go) { setTimeout(go, 2000); }).then(function () { return get(u, tries - 1); });
        });
    };
    return Promise.all(Object.keys(urls).map(function (u) { return get(u, 10); })).then(function (all) { return all.every(Boolean); });
  };
  // The first script itself can be the file that failed, and then nothing else runs to repair it.
  window.addEventListener('error', function (e) {
    var t = e.target;
    if (!t || t.tagName !== 'SCRIPT' || t.type !== 'module' || navigator.onLine === false) return;
    var last = 0;
    try { last = Number(sessionStorage.getItem('pk-chunk-reload-at') || 0); } catch (x) { return; }
    if (Date.now() - last < 60000) return;
    try { sessionStorage.setItem('pk-chunk-reload-at', String(Date.now())); } catch (x) { return; }
    window.pkFreshFiles().then(function () { location.reload(); });
  }, true);

  for (var i = 0; i < files.length; i++) {
    if (!files[i]) continue;
    var l = document.createElement('link');
    if (/\.css$/.test(files[i])) l.rel = 'stylesheet';
    else if (/\.woff2$/.test(files[i])) { l.rel = 'preload'; l.as = 'font'; l.type = 'font/woff2'; l.crossOrigin = ''; }
    else { l.rel = 'modulepreload'; l.crossOrigin = ''; }
    l.href = files[i];
    document.head.appendChild(l);
  }
  if (give) { document.documentElement.setAttribute('data-side', 'give'); document.title = 'Contribute to Project Kitab'; }
  if (!mine) return;
  var set = function (q, attr, value) { var e = document.querySelector(q); if (e) e.setAttribute(attr, value); };
  set('link[rel="manifest"]', 'href', '/volunteer.webmanifest');
  set('link[rel="apple-touch-icon"]', 'href', '/brand/volunteer-touch-icon.png');
  set('meta[name="color-scheme"]', 'content', 'light dark');
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.setAttribute('data-side', 'volunteer');
  document.title = 'Project Kitab Volunteers';
  var dark = window.matchMedia('(prefers-color-scheme: dark)');
  var tint = function () { set('meta[name="theme-color"]', 'content', dark.matches ? '#07161f' : '#dcedf2'); };
  tint();
  if (dark.addEventListener) dark.addEventListener('change', tint);
  document.addEventListener('DOMContentLoaded', function () {
    var p = document.querySelector('.boot p');
    if (p) p.textContent = 'Opening your page…';
  });
})();
