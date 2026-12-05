import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
/* Atkinson Hyperlegible Next for text, Newsreader for titles and long reading, and Bricolage
   Grotesque as the display face for big titles only (DESIGN.md, Typography). Its latin file is
   preloaded by vite.config.ts; the other subsets load only if a page needs those letters.
   Homemade Apple is kept for the handwritten tagline only. */
import '@fontsource-variable/atkinson-hyperlegible-next/index.css';
import '@fontsource-variable/newsreader/opsz.css';
import '@fontsource-variable/bricolage-grotesque/wght.css';
import '@fontsource/homemade-apple/400.css';
import { App } from './App';
import { installMotion } from './lib/motion';
import { installTheme } from './lib/theme';
import './styles/tokens.css';
import './styles/app.css';
import './styles/platform.css';

installTheme();
installMotion();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
