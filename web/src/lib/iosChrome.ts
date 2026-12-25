// iPhone and iPad only: two habits of an Apple app that CSS cannot do. The page's title moves into
// the top bar once its heading has scrolled away, and in the installed app a swipe from the left
// edge goes back (Safari has its own). Styles are in styles/platform.css.

const EDGE = 24; // how close to the left edge a back swipe must start, in px

export function startIosChrome(): void {
  if (document.documentElement.dataset.platform !== 'ios') return;
  titleInBar();
  if (window.matchMedia('(display-mode: standalone)').matches) swipeBack();
}

function titleInBar() {
  let raf = 0;
  const update = () => {
    raf = 0;
    const bar = document.querySelector<HTMLElement>('.topbar');
    if (!bar) return;
    const h1 = document.querySelector<HTMLElement>('#main h1');
    const gone = !!h1 && h1.getClientRects().length > 0 && h1.getBoundingClientRect().bottom < bar.getBoundingClientRect().bottom;
    const title = gone ? (h1.dataset.bar ?? h1.textContent ?? '').trim() : '';
    if ((bar.dataset.title ?? '') === title) return;
    if (title) bar.dataset.title = title; else delete bar.dataset.title;
  };
  const ask = () => { raf ||= requestAnimationFrame(update); };
  window.addEventListener('scroll', ask, { passive: true });
  new MutationObserver(ask).observe(document.body, { childList: true, subtree: true });
}

function swipeBack() {
  let main: HTMLElement | null = null;
  let x0 = 0, y0 = 0, x = 0, last = 0, t = 0, v = 0, dragging = false;
  const settle = (to: number, then?: () => void) => {
    const el = main;
    main = null;
    if (!el) return;
    el.style.transition = 'transform .28s cubic-bezier(.32,.72,0,1)';
    el.style.transform = `translateX(${to}px)`;
    setTimeout(() => { then?.(); el.style.transition = el.style.transform = ''; }, 280);
  };
  document.addEventListener('touchstart', (e) => {
    const p = e.touches[0];
    const el = (e.target as Element).closest<HTMLElement>('#main'); // not inside a drawer or a sheet
    if (e.touches.length !== 1 || !el || p.clientX > EDGE || !(window.history.state?.idx > 0)) return;
    main = el; x0 = p.clientX; y0 = p.clientY; x = 0; last = p.clientX; t = e.timeStamp; v = 0; dragging = false;
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!main) return;
    const p = e.touches[0];
    x = Math.max(0, p.clientX - x0);
    if (!dragging) {
      if (Math.abs(p.clientY - y0) > 10) { main = null; return; } // a scroll, not a swipe
      if (x < 10) return;
      dragging = true;
    }
    e.preventDefault();
    v = (p.clientX - last) / Math.max(1, e.timeStamp - t); last = p.clientX; t = e.timeStamp;
    main.style.transform = `translateX(${x}px)`;
  }, { passive: false });
  const end = () => {
    if (!main) return;
    if (!dragging) { main = null; return; }
    // Go where the flick is heading, not only where the finger stopped.
    if (x + v * 200 > window.innerWidth / 2) settle(window.innerWidth, () => window.history.back());
    else settle(0);
  };
  document.addEventListener('touchend', end);
  document.addEventListener('touchcancel', () => settle(0));
}
