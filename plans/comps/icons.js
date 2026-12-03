// Line icons for the comps (same drawings as web/src/components/NavIcon.tsx).
// Usage: <svg class="ico"><use href="#i-home"/></svg>
(function () {
  const P = {
    home: 'M3 11l9-7 9 7v9h-6v-6H9v6H3z',
    inbox: 'M3 13l3-8h12l3 8v6H3z M3 13h5l1 3h6l1-3h5',
    work: 'M4 8h16v11H4z M9 8V5h6v3 M4 13h16',
    focus: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16z M12 8v4l3 2',
    board: 'M4 5h4v14H4z M10 5h4v10h-4z M16 5h4v7h-4z',
    requests: 'M4 8h14 M15 5l3 3-3 3 M20 16H6 M9 13l-3 3 3 3',
    drives: 'M4 6h16v14H4z M4 10h16 M8 3v5 M16 3v5',
    heart: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z',
    award: 'M12 3a6 6 0 1 0 0 12a6 6 0 1 0 0-12z M8.5 13.5L7 21l5-3 5 3-1.5-7.5',
    profile: 'M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8z M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6',
    records: 'M5 4h14v16H5z M9 8h6 M9 12h6 M9 16h4',
    campaigns: 'M4 10v4h3l8 4V6l-8 4z M18 9a4 4 0 0 1 0 6',
    issues: 'M12 3l9 16H3z M12 9v5 M12 16.5v.5',
    council: 'M3 9l9-5 9 5 M5 9v9 M10 9v9 M14 9v9 M19 9v9 M3 20h18',
    people: 'M9 5a3 3 0 1 0 0 6a3 3 0 1 0 0-6z M3 19c.8-3 3.2-5 6-5s5.2 2 6 5 M16 7a2.5 2.5 0 1 1 0 5 M17 14c2 .4 3.4 2 4 4.5',
    search: 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14z M16 16l4 4',
    bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4z M10 20h4',
    plus: 'M12 5v14 M5 12h14',
    filter: 'M4 6h16 M7 12h10 M10 18h4',
    more: 'M5 12h.01 M12 12h.01 M19 12h.01',
    check: 'M5 12l5 5 9-10',
    arrow: 'M5 12h13 M13 6l6 6-6 6',
    menu: 'M4 7h16 M4 12h16 M4 17h16',
    clock: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16z M12 8v4l3 2',
    star: 'M12 4l2.5 5 5.5.8-4 3.9.9 5.5L12 16.6 7.1 19.2l.9-5.5-4-3.9 5.5-.8z'
  };
  let s = '<svg xmlns="http://www.w3.org/2000/svg" style="display:none">';
  for (const k in P) s += '<symbol id="i-' + k + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + P[k] + '"/></symbol>';
  document.body.insertAdjacentHTML('afterbegin', s + '</svg>');
})();
