import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
/* Two voices: Atkinson Hyperlegible Next for text, Newsreader for titles and figures.
   Newsreader is three static weights (about 24 KB each) instead of the 132 KB variable font;
   a browser fetches only the weights a page shows. The body font is preloaded
   (vite.config.ts). Homemade Apple, the handwritten tagline face, loads only with the member
   card (styles/member-card.css); elsewhere the tagline uses the system's script face. */
import '@fontsource-variable/atkinson-hyperlegible-next/index.css';
import '@fontsource/newsreader/400.css';
import '@fontsource/newsreader/500.css';
import '@fontsource/newsreader/600.css';
import { App } from './App';
import { installMotion } from './lib/motion';
import { installTheme } from './lib/theme';
import { installChunkReload } from './lib/chunkReload';
import { installServiceWorker } from './lib/pwa';
import './styles/tokens.css';
import './styles/app.css';
import './styles/platform.css';
import './styles/phone-ready.css';

installTheme();
installMotion();
installChunkReload();
installServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
