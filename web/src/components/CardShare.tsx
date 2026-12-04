import { useEffect, useRef, useState } from 'react';
import { renderStoryImage, type StoryCard } from '../lib/storyImage';

const FILE_NAME = 'project-kitab-member-card.png';

/**
 * Share the card's front as a story image. On a phone, Share opens the phone's own share sheet,
 * where the member picks Instagram and then Story. Where a browser cannot share files, the member
 * saves the image and adds it to their story from the gallery.
 *
 * The image is made as soon as the dialog opens (and again when the photo choice changes), so the
 * Share tap hands over a ready file: browsers only allow sharing straight from a tap.
 */
export function CardShare({ card, photoShared }: { card: StoryCard; photoShared: boolean }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [withPhoto, setWithPhoto] = useState(photoShared);
  const [made, setMade] = useState<{ file: File; url: string; key: string } | null>(null);
  const [status, setStatus] = useState('');
  const hasPhoto = Boolean(card.photoUrl);
  const key = JSON.stringify([card, withPhoto && hasPhoto]);
  // Only the image made for what is on screen now, so a revoked one never shows.
  const image = open && made?.key === key ? made : null;

  useEffect(() => { setWithPhoto(photoShared); }, [photoShared]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    let url = '';
    renderStoryImage(card, withPhoto && hasPhoto).then((blob) => {
      if (!live) return;
      url = URL.createObjectURL(blob);
      setMade({ file: new File([blob], FILE_NAME, { type: 'image/png' }), url, key });
    }).catch(() => { if (live) setStatus('The image could not be made. Please try again.'); });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, key]);

  const canShareFile = Boolean(image && typeof navigator.canShare === 'function' && navigator.canShare({ files: [image.file] }));

  function show() {
    setStatus('');
    setOpen(true);
    dialogRef.current?.showModal();
  }
  function hide() {
    dialogRef.current?.close();
    setOpen(false);
    openerRef.current?.focus({ preventScroll: true });
  }
  async function share() {
    if (!image) return;
    try {
      await navigator.share({ files: [image.file], title: 'My Project Kitab member card' });
      setStatus('Shared.');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setStatus('Sharing did not work here. Save the image instead, then add it to your story.');
    }
  }

  return (
    <>
      <button ref={openerRef} type="button" className="btn btn-secondary share-open" onClick={show}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 15V4m0 0L8 8m4-4l4 4M6 12v6a2 2 0 002 2h8a2 2 0 002-2v-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        Share to a story
      </button>
      <dialog ref={dialogRef} className="share-dialog" aria-labelledby="share-title"
        onCancel={(e) => { e.preventDefault(); hide(); }}
        onClick={(e) => { if (e.target === e.currentTarget) hide(); }}>
        <div className="share-body">
          <h2 id="share-title" className="share-title">Share your card</h2>
          <p className="muted share-lead">A full-screen image of the front of your card. It never shows your member ID or the verification code.</p>
          <div className="share-preview" aria-busy={!image}>
            {image ? <img src={image.url} alt={`Story image: ${card.name}'s Project Kitab member card`} /> : <span className="muted">Making the image…</span>}
          </div>
          {hasPhoto && (
            <label className="share-photo">
              <input type="checkbox" checked={withPhoto} onChange={(e) => setWithPhoto(e.target.checked)} />
              <span>Include my photo{!photoShared && <small>Your photo is set to "only me". It is left out unless you tick this.</small>}</span>
            </label>
          )}
          {canShareFile && <p className="muted share-hint">Choose Instagram, then Story.</p>}
          <div className="share-actions">
            {canShareFile && <button type="button" className="btn btn-primary" disabled={!image} onClick={share}>Share</button>}
            {image
              ? <a className={`btn ${canShareFile ? 'btn-secondary' : 'btn-primary'}`} href={image.url} download={FILE_NAME} onClick={() => setStatus('Saved. Add it to your story from your photos.')}>Save image</a>
              : <button type="button" className="btn btn-secondary" disabled>Save image</button>}
            <button type="button" className="btn btn-text" onClick={hide}>Close</button>
          </div>
          <p className="share-status" role="status">{status}</p>
        </div>
      </dialog>
    </>
  );
}
