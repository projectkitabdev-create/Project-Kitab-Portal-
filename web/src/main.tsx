/* One site, three addresses. volunteer.projectkitab.org opens the on-field volunteer app,
   give.projectkitab.org the public donation page (and /give-preview previews it); every other
   address opens the member portal. Each side has its own code and styles, so neither downloads the
   other. address-boot.js has already started fetching the right files. */
import { reloadOnceForNewVersion } from './lib/chunkReload';

const side = location.hostname.startsWith('volunteer.') ? import('./volunteer/volunteerMain')
  : location.hostname.startsWith('give.') || location.pathname === '/give-preview' ? import('./give/giveMain') : import('./portalMain');
side.catch((error: unknown) => {
  if (reloadOnceForNewVersion(error)) return;
  const line = document.querySelector('.boot p');
  if (line) line.textContent = 'This page could not open. Check your connection, then reload it.';
  console.error(error);
});
