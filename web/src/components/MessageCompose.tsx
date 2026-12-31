import { useState, type FormEvent } from 'react';
import { rpc, useLoad } from '../lib/data';
import { messageFor } from '../lib/errors';
import { downloadImage, removeImages, uploadImage } from '../lib/messageFiles';
import { useProfile } from '../lib/session';
import { Drawer } from './Drawer';
import { ErrorState } from './States';
import { SkeletonList } from './Skeleton';
import type { MessagePicture } from './MessageExtras';

/** Pieces of the messaging update, phase 1 (migration 20261217000100). */

const RANGES: [string, [number, number][]][] = [
  ['Faces', [[0x1f600, 0x1f64f], [0x1f910, 0x1f92f], [0x1f970, 0x1f97a], [0x1f9d0, 0x1f9d0]]],
  ['Hands and people', [[0x1f440, 0x1f487], [0x1f90c, 0x1f90f], [0x1f918, 0x1f91f], [0x270a, 0x270d]]],
  ['Animals and food', [[0x1f400, 0x1f43f], [0x1f980, 0x1f9ae], [0x1f330, 0x1f37f], [0x1f950, 0x1f96f]]],
  ['Activity and places', [[0x1f380, 0x1f3ff], [0x1f680, 0x1f6a4]]],
  ['Objects', [[0x1f488, 0x1f4ff], [0x1f50a, 0x1f53d]]],
  ['Symbols', [[0x2764, 0x2764], [0x1f493, 0x1f49f], [0x2705, 0x2705], [0x274c, 0x274c], [0x2b50, 0x2b50], [0x1f4af, 0x1f4af]]]
];

let cache: [string, string[]][] | null = null;
function emojiGroups(): [string, string[]][] {
  return (cache ??= RANGES.map(([name, ranges]): [string, string[]] => [name, ranges.flatMap(([a, b]) => {
    const list: string[] = [];
    for (let c = a; c <= b; c++) {
      const s = String.fromCodePoint(c);
      if (/\p{Emoji_Presentation}/u.test(s)) list.push(s);
      else if (c === 0x2764) list.push('❤️');
    }
    return list;
  })]));
}

export function EmojiPicker({ label, onPick, onClose }: { label: string; onPick: (emoji: string) => void; onClose: () => void }) {
  return (
    <Drawer label={label} onClose={onClose}>
      <div className="msg-details">
        <div className="msg-details-head"><h2>{label}</h2><button type="button" className="btn btn-text" onClick={onClose}>Cancel</button></div>
        {emojiGroups().map(([name, list]) => (
          <section key={name}>
            <h3>{name}</h3>
            <div className="msg-emoji-grid">
              {list.map((e) => <button key={e} type="button" onClick={() => { onPick(e); onClose(); }}>{e}</button>)}
            </div>
          </section>
        ))}
      </div>
    </Drawer>
  );
}

type Target = { channelId: string; label: string; canPost: boolean; state: string };

/** Forward a message into a conversation you can post in. A picture is copied first. */
export function ForwardForm({ message, onClose, onSent }: {
  message: { messageId: string; image?: MessagePicture | null; images?: MessagePicture[] }; onClose: () => void; onSent: (label: string) => void;
}) {
  const me = useProfile().member.memberId;
  const list = useLoad(() => rpc<Target[]>('my_channels'), [], { cacheKey: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (to: Target) => {
    if (busy) return;
    setBusy(true); setError(null);
    const paths: string[] = [];
    try {
      for (const image of message.images ?? (message.image ? [message.image] : [])) {
        const blob = await downloadImage(image.path);
        if (!blob) throw new Error('IMAGE_UNREADABLE');
        paths.push(await uploadImage(me, { blob, width: image.width, height: image.height }));
      }
      await rpc('forward_message', { p_message: message.messageId, p_channel: to.channelId, p_paths: paths.length ? paths : null });
      onSent(to.label); onClose();
    } catch (err) {
      await removeImages(paths);
      setError(messageFor(err)); setBusy(false);
    }
  };
  const targets = (list.data ?? []).filter((c) => c.canPost && c.state === 'open');
  return (
    <Drawer label="Forward message" onClose={onClose}>
      <div className="msg-details">
        <div className="msg-details-head"><h2>Forward to</h2><button type="button" className="btn btn-text" onClick={onClose}>Cancel</button></div>
        {error && <p className="msg-error" role="alert">{error}</p>}
        {list.error && !list.data ? <ErrorState message={list.error} onRetry={() => void list.reload()} />
          : !list.data ? <SkeletonList label="Loading conversations" />
          : <ul className="msg-pin-list">{targets.map((c) => <li key={c.channelId}><button type="button" disabled={busy} onClick={() => void send(c)}><b>{c.label}</b></button></li>)}</ul>}
      </div>
    </Drawer>
  );
}

/** Moderators set a conversation's description and icon. */
export function ChannelInfoForm({ channelId, description, icon, onSaved }: {
  channelId: string; description: string; icon: string; onSaved: () => void;
}) {
  const [desc, setDesc] = useState(description);
  const [mark, setMark] = useState(icon);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try { await rpc('set_channel_info', { p_channel: channelId, p_description: desc.trim(), p_icon: mark || null }); onSaved(); }
    catch (err) { setError(messageFor(err)); }
    finally { setBusy(false); }
  };
  return (
    <form className="msg-form" onSubmit={save}>
      {error && <p className="msg-error" role="alert">{error}</p>}
      <label className="field"><span className="field-label">Description</span>
        <textarea rows={2} maxLength={300} value={desc} onChange={(e) => setDesc(e.target.value)} /></label>
      <div className="msg-icon-row">
        <button type="button" className="btn btn-secondary" onClick={() => setPicking(true)}>{mark ? `Icon ${mark}` : 'Choose an icon'}</button>
        {mark && <button type="button" className="btn btn-text" onClick={() => setMark('')}>Remove icon</button>}
      </div>
      <button type="submit" className="btn btn-primary" disabled={busy}>Save</button>
      {picking && <EmojiPicker label="Choose an icon" onPick={setMark} onClose={() => setPicking(false)} />}
    </form>
  );
}
