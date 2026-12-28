/* Filled in by build.mjs: where each file ended up, what is in the private folder, and the settings for this build. */
import data from 'built:assets';
export const { PHOTOS, FILES, PEOPLE, SITE } = data;
export const img = (name, alt) => { const p = PHOTOS[name]; if (!p) throw Error('No picture called ' + name); return `<img src="${p.src}" width="${p.w}" height="${p.h}" alt="${String(alt ?? '').replace(/&(?!#?\w+;)/g, '&amp;').replace(/"/g, '&quot;')}" loading="lazy">`; };
