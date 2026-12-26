import { useMediaQuery } from './useMediaQuery';

/* The device sizes keep a phone on its side out: it is wide enough, but under 500px tall. The window's
   own height would not do, because the on-screen keyboard shrinks it on Android. */
const NOT_A_PHONE = '(min-device-width: 500.02px) and (min-device-height: 500.02px)';

/** True on a laptop, or a tablet on its side: wide enough for a record beside its list. */
export const useWide = () => useMediaQuery('(min-width: 1100px)');

/** True once a page has room for two panes: an open folding phone, a tablet, a laptop. */
export const useTwoPanes = () => useMediaQuery(`(min-width: 820px) and ${NOT_A_PHONE}`);
