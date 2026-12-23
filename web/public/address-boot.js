/* One site, two addresses (src/main.tsx). Runs at the top of <body>, when the head's links exist and
   before the page finishes loading. It starts fetching the files this address needs (vite.config.ts
   lists them on this script's tag), and makes volunteer.projectkitab.org its own app: own icon, own
   name, and light or dark as the phone is set. */
(function () {
  var mine = location.hostname.indexOf('volunteer.') === 0;
  var tag = document.currentScript;
  var files = ((tag && tag.getAttribute(mine ? 'data-volunteer' : 'data-portal')) || '').split(' ');
  for (var i = 0; i < files.length; i++) {
    if (!files[i]) continue;
    var l = document.createElement('link');
    if (/\.css$/.test(files[i])) l.rel = 'stylesheet';
    else if (/\.woff2$/.test(files[i])) { l.rel = 'preload'; l.as = 'font'; l.type = 'font/woff2'; l.crossOrigin = ''; }
    else { l.rel = 'modulepreload'; l.crossOrigin = ''; }
    l.href = files[i];
    document.head.appendChild(l);
  }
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
