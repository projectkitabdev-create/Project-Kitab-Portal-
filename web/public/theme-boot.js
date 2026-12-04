/* Runs before the first paint (CSP forbids inline scripts, so it is a file).
   1. Theme: the member's saved choice ('light' or 'dark'), or by default the time of day in India:
      light from 06:00 to 18:30, dark otherwise. lib/theme.ts keeps it current afterwards.
   2. Platform: iPhone/iPad or Android, so phone navigation can take that platform's look. */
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
