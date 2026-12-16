import { useEffect } from 'react';

/**
 * Keeps a full-screen phone panel (an open chat or thread) on the part of the screen the person can
 * actually see. iPhone Safari does not resize the page when the keyboard opens: it covers the
 * bottom of the page and slides the view up, so a panel pinned with `inset: 0` slid with it and the
 * chat list behind showed through above the keyboard. While `active`, this writes the visible
 * area's height and offset to --vv-h and --vv-top on <html>, marks <html data-keyboard> while the
 * keyboard is up, and stops the page behind from scrolling. CSS places the panel with those values.
 */
export function useVisibleViewport(active: boolean): void {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!active || !vv) return;
    const root = document.documentElement;
    let frame = 0;
    const apply = () => {
      frame = 0;
      root.style.setProperty('--vv-h', `${Math.round(vv.height)}px`);
      root.style.setProperty('--vv-top', `${Math.round(vv.offsetTop)}px`);
      // A keyboard takes well over 120px; a collapsing URL bar takes less.
      if (window.innerHeight - vv.height > 120) root.setAttribute('data-keyboard', '');
      else root.removeAttribute('data-keyboard');
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(apply); };
    apply();
    root.classList.add('vv-lock');
    vv.addEventListener('resize', schedule);
    vv.addEventListener('scroll', schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      vv.removeEventListener('resize', schedule);
      vv.removeEventListener('scroll', schedule);
      root.classList.remove('vv-lock');
      root.removeAttribute('data-keyboard');
      root.style.removeProperty('--vv-h');
      root.style.removeProperty('--vv-top');
    };
  }, [active]);
}
