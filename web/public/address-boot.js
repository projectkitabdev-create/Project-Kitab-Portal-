/* volunteer.projectkitab.org is the same site as the member portal, but installs as its own app
   with its own icon and name. Runs at the top of <body>, when the head's links exist and before
   the page finishes loading, which is early enough for "Add to Home Screen". */
(function () {
  if (location.hostname.indexOf('volunteer.') !== 0) return;
  var set = function (rel, href) { var l = document.querySelector('link[rel="' + rel + '"]'); if (l) l.setAttribute('href', href); };
  set('manifest', '/volunteer.webmanifest');
  set('apple-touch-icon', '/brand/volunteer-touch-icon.png');
})();
