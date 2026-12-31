import { useState, type FormEvent } from 'react';
import { rpc, useLoad } from '../lib/data';
import { messageFor } from '../lib/errors';
import { formatDateTime } from '../lib/labels';
import { driveLinks, useImageUrl, type DriveLink } from '../lib/messageFiles';
import { Drawer } from './Drawer';
import { NavIcon } from './NavIcon';
import { ErrorState } from './States';
import { SkeletonList } from './Skeleton';

/** Pieces of a message added by Messaging phases 3 to 5 (migrations 8600 to 8640). */

export type MessagePicture = { path: string; width: number; height: number };

export function Picture({ image, label }: { image: MessagePicture; label: string }) {
  const url = useImageUrl(image.path);
  const style = { aspectRatio: `${image.width} / ${image.height}`, width: Math.min(image.width, 320) };
  return url
    ? <a className="msg-picture" href={url} target="_blank" rel="noreferrer" style={style}><img src={url} alt={label} loading="lazy" /></a>
    : <span className="msg-picture is-loading" style={style} role="img" aria-label="Loading picture" />;
}

/** A Drive or Docs link as a card; Google's viewer loads only when asked, under the reader's own Google sign-in. */
function DriveCard({ link }: { link: DriveLink }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="msg-drive">
      <div className="msg-drive-head">
        <NavIcon name="records" />
        <span>{link.label}</span>
        <button type="button" className="btn btn-text" aria-expanded={shown} onClick={() => setShown(!shown)}>{shown ? 'Hide preview' : 'Show preview'}</button>
        <a href={link.url} target="_blank" rel="noreferrer">Open</a>
      </div>
      {shown && (
        <>
          <iframe src={link.embed} title={`${link.label} preview`} loading="lazy" referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" />
          <p className="msg-hint">Blank or asking you to sign in? Open it: the file may not be shared with you.</p>
        </>
      )}
    </div>
  );
}

export function DrivePreviews({ text }: { text: string }) {
  return <>{driveLinks(text).map((l, i) => <DriveCard key={`${l.url}-${i}`} link={l} />)}</>;
}

type Receipts = { total: number; read: number; people: { memberId: string; name: string; readAt: string | null }[] };

/** For the sender: who has tapped "Got it". */
export function ReadList({ messageId, title, onClose }: { messageId: string; title: string; onClose: () => void }) {
  const list = useLoad(() => rpc<Receipts>('announcement_receipts', { p_message: messageId }), [messageId], { cacheKey: false });
  const d = list.data;
  const group = (read: boolean) => d?.people.filter((p) => (p.readAt !== null) === read) ?? [];
  return (
    <Drawer label={`Who has read ${title}`} onClose={onClose}>
      <div className="msg-details">
        <div className="msg-details-head"><h2>Read by</h2><button type="button" className="btn btn-text" onClick={onClose}>Done</button></div>
        {list.error && !d ? <ErrorState message={list.error} onRetry={() => void list.reload()} />
          : !d ? <SkeletonList label="Loading the read list" />
          : (
            <>
              <p className="msg-why">{d.read} of {d.total} have tapped “Got it”.</p>
              <h3>Not yet <span>{group(false).length}</span></h3>
              <ul className="msg-readers">{group(false).map((p) => <li key={p.memberId}><b>{p.name}</b></li>)}</ul>
              <h3>Got it <span>{group(true).length}</span></h3>
              <ul className="msg-readers">{group(true).map((p) => <li key={p.memberId}><b>{p.name}</b><span>{formatDateTime(p.readAt!)}</span></li>)}</ul>
            </>
          )}
      </div>
    </Drawer>
  );
}

export function AnnounceForm({ channelId, label, onClose, onPosted }: { channelId: string; label: string; onClose: () => void; onPosted: () => void }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const post = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try {
      await rpc('post_announcement', { p_channel: channelId, p_title: title.trim(), p_body: body.trim() });
      onPosted(); onClose();
    } catch (err) { setError(messageFor(err)); setBusy(false); }
  };
  return (
    <Drawer label="New announcement" onClose={onClose}>
      <form className="msg-details msg-form" onSubmit={post}>
        <div className="msg-details-head"><h2>New announcement</h2><button type="button" className="btn btn-text" onClick={onClose}>Cancel</button></div>
        <p className="msg-why">Goes to everyone in {label}, to their Inbox and devices. They are asked to tap “Got it”, and you can see who has.</p>
        {error && <p className="msg-error" role="alert">{error}</p>}
        <label className="field"><span className="field-label">Title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required /></label>
        <label className="field"><span className="field-label">Message</span>
          <textarea rows={6} value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} required /></label>
        <button type="submit" className="btn btn-primary" disabled={busy || title.trim().length < 3 || !body.trim()}>Post announcement</button>
      </form>
    </Drawer>
  );
}

/** "Flag to a manager" (migration 9400): for members who cannot hide. The moderators see who flagged. */
export function FlagForm({ messageId, author, onClose, onFlagged, isPrivate = false }: { messageId: string; author: string; isPrivate?: boolean; onClose: () => void; onFlagged: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const flag = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try {
      await rpc('flag_message', { p_message: messageId, p_reason: reason.trim() });
      onFlagged(); onClose();
    } catch (err) { setError(messageFor(err)); setBusy(false); }
  };
  return (
    <Drawer label={`Flag ${author}'s message`} onClose={onClose}>
      <form className="msg-details msg-form" onSubmit={flag}>
        <div className="msg-details-head"><h2>{isPrivate ? 'Report to HR' : 'Flag to a manager'}</h2><button type="button" className="btn btn-text" onClick={onClose}>Cancel</button></div>
        <p className="msg-why">{isPrivate ? 'HR gets this one message, your name and your reason, not the rest of the chat. Nobody in the chat is told.'
          : 'The message goes to this conversation’s managers and HR, with your name and reason. Nobody else in the conversation is told.'}</p>
        {error && <p className="msg-error" role="alert">{error}</p>}
        <label className="field"><span className="field-label">What is wrong with it?</span>
          <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} required /></label>
        <button type="submit" className="btn btn-primary" disabled={busy || reason.trim().length < 5}>{isPrivate ? 'Send to HR' : 'Send to a manager'}</button>
      </form>
    </Drawer>
  );
}

export function HideForm({ messageId, author, onClose, onHidden }: { messageId: string; author: string; onClose: () => void; onHidden: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hide = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try {
      await rpc('hide_message', { p_message: messageId, p_reason: reason.trim() });
      onHidden(); onClose();
    } catch (err) { setError(messageFor(err)); setBusy(false); }
  };
  return (
    <Drawer label={`Hide ${author}'s message`} onClose={onClose}>
      <form className="msg-details msg-form" onSubmit={hide}>
        <div className="msg-details-head"><h2>Hide this message</h2><button type="button" className="btn btn-text" onClick={onClose}>Cancel</button></div>
        <p className="msg-why">Members will see that it was hidden. Moderators and HR can still read it and your reason. It cannot be unhidden.</p>
        {error && <p className="msg-error" role="alert">{error}</p>}
        <label className="field"><span className="field-label">Reason</span>
          <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} required /></label>
        <button type="submit" className="btn btn-primary" disabled={busy || reason.trim().length < 5}>Hide message</button>
      </form>
    </Drawer>
  );
}
