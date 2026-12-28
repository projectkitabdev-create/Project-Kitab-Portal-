/* Filled in by build.mjs: where each file ended up, what is in the private folder, and the settings for this build. */
import data from 'built:assets';
export const { PHOTOS, FILES, PEOPLE, SITE } = data;
/* Each photograph comes in a few widths, and the browser takes the smallest that will do. Phones are asked for about two
   dots to the pixel however sharp their screens are: beyond that nobody sees a difference, but memory does. */
const FIT = { full: '(max-width:820px) 66vw, (min-resolution:1.2dppx) 52vw, 70vw', wall: '(max-width:620px) 34vw, (max-width:1080px) 25vw, 17vw', shots: '(max-width:620px) 34vw, (max-width:1080px) 33vw, 25vw' };
export const img = (name, alt, fit = 'full') => { const p = PHOTOS[name]; if (!p) throw Error('No picture called ' + name); const set = [...p.set, [p.w, p.src]];
  return `<img src="${(p.set.at(-1) || [0, p.src])[1]}"${p.set.length ? ` srcset="${set.map(([w, u]) => u + ' ' + w + 'w').join(', ')}" sizes="${FIT[fit]}"` : ''} width="${p.w}" height="${p.h}" alt="${String(alt ?? '').replace(/&(?!#?\w+;)/g, '&amp;').replace(/"/g, '&quot;')}" loading="lazy" decoding="async">`; };
