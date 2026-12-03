import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
/* The organisation's own type voice, as on its posts: narrow didone headlines, typewriter
   legends, a gold italic word, and the handwritten tagline. */
import '@fontsource/oranienbaum/400.css';
import '@fontsource/courier-prime/400.css';
import '@fontsource/courier-prime/700.css';
import '@fontsource/playfair-display/500-italic.css';
import '@fontsource/homemade-apple/400.css';
import '@fontsource-variable/atkinson-hyperlegible-next/index.css';
import { App } from './App';
import { installMotion } from './lib/motion';
import './styles/tokens.css';
import './styles/app.css';

installMotion();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
