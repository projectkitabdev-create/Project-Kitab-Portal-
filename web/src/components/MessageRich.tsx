import { useEffect, useState, type CSSProperties } from 'react';
import { supabase } from '../lib/supabase';
import { Drawer } from './Drawer';
import { Picture, type MessagePicture } from './MessageExtras';

/** Stickers, several pictures and link previews (migration 20261217000300). */

/** The built-in set: an emoji and a few words on a coloured badge. The database stores the id. */
export const STICKERS: [id: string, emoji: string, words: string, hue: number][] = [
  ['shabash', '👏', 'Shabash!', 40], ['thank-you', '🙏', 'Thank you', 330], ['on-it', '🫡', 'On it', 200], ['done', '✅', 'Done', 140],
  ['great-drive', '🌟', 'Great drive', 45], ['story-time', '📖', 'Story time', 265], ['book-love', '📚', 'Book love', 20], ['well-read', '🤓', 'Well read', 190],
  ['lets-go', '🚀', 'Let’s go', 220], ['count-me-in', '🙋', 'Count me in', 160], ['running-late', '🏃', 'Running late', 10], ['chai-break', '☕', 'Chai break', 30],
  ['need-help', '🆘', 'Need help', 0], ['good-idea', '💡', 'Good idea', 50], ['noted', '📝', 'Noted', 210], ['love-it', '❤️', 'Love it', 345],
  ['congrats', '🎉', 'Congrats', 290], ['happy-birthday', '🎂', 'Happy birthday', 320], ['good-morning', '🌞', 'Good morning', 35], ['good-night', '🌙', 'Good night', 245],
  ['donated', '🎁', 'Donated', 120], ['team-kitab', '🤝', 'Team Kitab', 180], ['take-care', '🫶', 'Take care', 305], ['oops', '🙈', 'Oops', 75]
];

export function Sticker({ id }: { id: string }) {
  const found = STICKERS.find((s) => s[0] === id);
  const [, emoji, words, hue] = found ?? [id, '📌', 'Sticker', 200];
  return (
    <span className="msg-sticker" style={{ '--h': hue } as CSSProperties} role="img" aria-label={`Sticker: ${words}`}>
      <span aria-hidden="true">{emoji}</span><b aria-hidden="true">{words}</b>
    </span>
  );
}

export function StickerPicker({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }) {
  return (
    <Drawer label="Stickers" onClose={onClose}>
      <div className="msg-details">
        <div className="msg-details-head"><h2>Stickers</h2><button type="button" className="btn btn-text" onClick={onClose}>Cancel</button></div>
        <div className="msg-sticker-grid">
          {STICKERS.map(([id]) => <button key={id} type="button" onClick={() => { onClose(); onPick(id); }}><Sticker id={id} /></button>)}
        </div>
      </div>
    </Drawer>
  );
}

export function Pictures({ images, label }: { images: MessagePicture[]; label: string }) {
  if (images.length === 1) return <Picture image={images[0]} label={label} />;
  return (
    <div className="msg-pictures">
      {images.map((image, i) => <Picture key={image.path} image={image} label={`${label}, ${i + 1} of ${images.length}`} />)}
    </div>
  );
}

export type Preview = { url: string; title: string; description: string; hasImage: boolean };

// Thumbnails are read once per message and kept while the page is open (RLS applies).
const thumbs = new Map<string, string>();

export function LinkPreview({ messageId, preview }: { messageId: string; preview: Preview }) {
  const [image, setImage] = useState(() => thumbs.get(messageId) ?? null);
  useEffect(() => {
    if (!preview.hasImage || image) return;
    let live = true;
    void supabase.from('link_previews').select('image').eq('message_id', messageId).then(({ data }) => {
      const found = Array.isArray(data) ? (data[0] as { image?: string } | undefined)?.image : undefined;
      if (!found) return;
      thumbs.set(messageId, found);
      if (live) setImage(found);
    });
    return () => { live = false; };
  }, [messageId, preview.hasImage, image]);
  let host = preview.url;
  try { host = new URL(preview.url).hostname.replace(/^www\./, ''); } catch { /* shown as it is */ }
  return (
    <a className="msg-preview" href={preview.url} target="_blank" rel="noreferrer noopener">
      {image && <img src={image} alt="" />}
      <span>
        <small>{host}</small>
        <b>{preview.title}</b>
        {preview.description && <span>{preview.description}</span>}
      </span>
    </a>
  );
}

/** After sending: asks the server to read the first link. Never holds up or fails the send. */
export function askForPreview(sent: unknown, body: string) {
  const messageId = (sent as { messageId?: string } | null)?.messageId;
  if (messageId && body.includes('https://')) void supabase.functions.invoke('link-preview', { body: { messageId } }).catch(() => undefined);
}
