import { useMediaQuery } from './useMediaQuery';

/** iPhone gets its own page layouts, and leaves them while a folding iPhone is open. theme-boot.js sets data-platform before the first paint. */
export function useIosPhone(): boolean {
  const narrow = useMediaQuery('(max-width: 699.98px)');
  return narrow && document.documentElement.dataset.platform === 'ios';
}
