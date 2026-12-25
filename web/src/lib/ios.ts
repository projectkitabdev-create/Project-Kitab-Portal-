/** iPhone gets its own page layouts. theme-boot.js sets data-platform before the first paint. */
export const isIosPhone = () => document.documentElement.dataset.platform === 'ios' && window.matchMedia('(max-width: 699.98px)').matches;
