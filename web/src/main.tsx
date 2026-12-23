/* One site, two addresses. volunteer.projectkitab.org opens the on-field volunteer app; every other
   address opens the member portal. Each side has its own code and styles, so neither downloads the
   other. address-boot.js has already started fetching the right files. */
import { reloadOnceForNewVersion } from './lib/chunkReload';

const side = location.hostname.startsWith('volunteer.') ? import('./volunteer/volunteerMain') : import('./portalMain');
side.catch((error: unknown) => {
  if (reloadOnceForNewVersion(error)) return;
  const line = document.querySelector('.boot p');
  if (line) line.textContent = 'This page could not open. Check your connection, then reload it.';
  console.error(error);
});
