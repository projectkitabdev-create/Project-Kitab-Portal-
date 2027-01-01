import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
/* Atkinson Hyperlegible Next for text, Newsreader for titles and figures, and Bricolage
   Grotesque as the display face for big titles only (DESIGN.md, Typography).
   Newsreader is one static weight, 600 (about 24 KB), instead of the 132 KB variable font;
   its lighter uses moved to Bricolage or 600 in the 12 Dec 2026 page-weight pass.
   a browser fetches only the weights a page shows. The body font and Bricolage latin are
   preloaded (vite.config.ts). Homemade Apple, the handwritten tagline face, loads only with the
   member card (styles/member-card.css); elsewhere the tagline uses the system script face. */
import '@fontsource-variable/atkinson-hyperlegible-next/index.css';
import '@fontsource/newsreader/600.css';
import '@fontsource-variable/bricolage-grotesque/wght.css';
/* Prototype D (owner, 15 Dec 2026): Archivo with its width axis for headings, text and figures,
   Martian Mono for references and dates, Tiro Devanagari for the Hindi tagline. */
import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/martian-mono/index.css';
import '@fontsource/tiro-devanagari-hindi/400.css';
import { App } from './App';
import { installMotion } from './lib/motion';
import { installTheme } from './lib/theme';
import { installChunkReload } from './lib/chunkReload';
import { installServiceWorker } from './lib/pwa';
import './styles/tokens.css';
import './styles/app.css';
import './styles/platform.css';
import { startIosChrome } from './lib/iosChrome';
import './styles/phone-ready.css';
import './styles/geobox-d.css';
import './styles/geobox-d-global.css';
import './styles/geobox-d-pages.css';
import './styles/refine.css';
import './styles/laptop.css';
import './styles/tablet.css';
import './styles/clear.css';
import './styles/post-preview.css';
import './styles/insights.css';
import './styles/light.css';
import './styles/flat.css';
import './styles/align.css';
import './styles/backdrop.css';
import './styles/skeleton.css';
import './styles/glide.css';

installTheme();
installMotion();
installChunkReload();
installServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

startIosChrome();
