/**
 * The portal is dark only (owner, 14 Dec 2026). public/theme-boot.js sets data-theme="dark" before
 * the first paint; this keeps it there and sets the browser's theme colour.
 */
export function installTheme() {
  document.documentElement.dataset.theme = 'dark';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#071721');
}
