import { useState } from 'react';
import { createPortal } from 'react-dom';
import { parseGoogleLink } from '../lib/google';
import { Drawer } from './Drawer';
import { ViewSwitch } from './Ui';
import '../styles/google.css';

/**
 * A submitted or attached link (D11(c), migration 8100's notes). A Google Doc, Sheet, Slides deck,
 * Form or Drive file opens inside the portal in Google's own viewer, under the member's own Google
 * login in this browser: no Google sign-in setup in the portal. `canEdit` (the member is the one
 * who works on it) opens Google's editor first; everyone else gets the preview, and Google decides
 * what each person may actually see or change. "Open in Google" is always there, for when the
 * browser blocks Google's sign-in inside the portal (Safari, some privacy settings) or the file
 * is not shared with them. Any other link stays a plain link that opens in a new tab.
 */
export function DriveLink({ url, label, canEdit = false }: { url: string; label?: string; canEdit?: boolean }) {
  const g = parseGoogleLink(url);
  const [open, setOpen] = useState(false);
  if (!g) return <a href={url} target="_blank" rel="noopener noreferrer">{label ?? 'Open the link'}</a>;
  return (
    <span className="drive-link">
      <a href={g.openUrl} target="_blank" rel="noopener noreferrer">{label ?? g.label}</a>
      <button type="button" className="drive-link-view" onClick={() => setOpen(true)}>
        {canEdit && g.editUrl ? 'Edit here' : 'View here'}<span className="visually-hidden">: {label ?? g.label}</span>
      </button>
      {/* In <body>, so the viewer can sit inside a paragraph or a clickable row; clicks inside it stay inside it. */}
      {open && createPortal(
        <div onClick={(e) => e.stopPropagation()}>
          <GoogleViewer url={url} label={label ?? g.label} canEdit={canEdit} onClose={() => setOpen(false)} />
        </div>, document.body)}
    </span>
  );
}

function GoogleViewer({ url, label, canEdit, onClose }: { url: string; label: string; canEdit: boolean; onClose: () => void }) {
  const g = parseGoogleLink(url)!;
  const [mode, setMode] = useState<'edit' | 'preview'>(canEdit && g.editUrl ? 'edit' : 'preview');
  const src = mode === 'edit' && g.editUrl ? g.editUrl : g.previewUrl;
  return (
    <Drawer onClose={onClose} label={label} className="google-drawer">
      <div className="google-viewer">
        <div className="google-viewer-head">
          <h2>{label}</h2>
          <button type="button" className="btn btn-secondary drawer-close" onClick={onClose}>Close<span className="visually-hidden"> the {g.label}</span></button>
        </div>
        <div className="google-viewer-bar">
          {g.editUrl && (
            <ViewSwitch label="Show it as" value={mode} onChange={setMode}
              options={[{ value: 'preview', label: 'Preview' }, { value: 'edit', label: 'Edit' }]} />
          )}
          <a className="btn btn-primary" href={g.openUrl} target="_blank" rel="noopener noreferrer">Open in Google<span className="visually-hidden"> (new tab)</span></a>
        </div>
        <iframe key={src} className="google-frame" src={src} title={`${g.label}: ${label}`}
          allow="clipboard-read; clipboard-write; fullscreen" referrerPolicy="strict-origin-when-cross-origin" />
        <p className="field-hint">
          It opens with the Google account you’re signed in to in this browser. If Google asks you to sign in or to request
          access, or the page stays blank, use Open in Google.
        </p>
      </div>
    </Drawer>
  );
}
