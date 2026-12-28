import { useEffect, useRef, useState } from 'react';
import { messageFor } from '../lib/errors';
import { figureHtml, isLink, loadPhotos, photoUrl, photosIn, readBlocks, readPasted, toHtml, uploadPhoto, type Block } from '../lib/blog';

const MAX_PHOTOS = 6;
const TOOLS: { label: string; show: string; run: string; value?: string; on: string }[] = [
  { label: 'Heading', show: 'Heading', run: 'formatBlock', value: 'h2', on: 'h2' },
  { label: 'Small heading', show: 'Small heading', run: 'formatBlock', value: 'h3', on: 'h3' },
  { label: 'Bold', show: 'B', run: 'bold', on: 'b,strong' },
  { label: 'Italic', show: 'I', run: 'italic', on: 'i,em' },
  { label: 'Bullets', show: 'Bullets', run: 'insertUnorderedList', on: 'ul' },
  { label: 'Numbers', show: 'Numbers', run: 'insertOrderedList', on: 'ol' },
  { label: 'Quote', show: 'Quote', run: 'formatBlock', value: 'blockquote', on: 'blockquote' }
];

/** The writing area. The browser edits the text; every change is read back into plain blocks, so
    whatever is typed or pasted, only headings, lists, quotes, links and photos survive. */
export function BlogText({ blogId, start, onChange }: { blogId: string; start: Block[]; onChange: (body: Block[]) => void }) {
  const area = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const alts = useRef(new Map(photosIn(start).map((p) => [p.path, p.alt])));
  const place = useRef<Range | null>(null);
  const [html] = useState(() => toHtml(start));
  const [photos, setPhotos] = useState(() => photosIn(start));
  const [on, setOn] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const [say, setSay] = useState('');
  const [working, setWorking] = useState(false);
  const altOf = (path: string) => alts.current.get(path) ?? null;

  const changed = () => {
    if (!area.current) return;
    const { body } = readBlocks(area.current, altOf);
    setPhotos(photosIn(body));
    onChange(body);
  };

  useEffect(() => {
    document.execCommand('defaultParagraphSeparator', false, 'p');
    const show = () => area.current?.querySelectorAll<HTMLElement>('figure[data-path]').forEach((f) => {
      const src = photoUrl(f.dataset.path);
      const img = f.querySelector('img');
      if (src && img && !img.src) img.src = src;
    });
    void loadPhotos(photosIn(start).map((p) => p.path)).then(show, () => undefined);
    // Which tools apply where the cursor is, and where to come back to.
    const moved = () => {
      const sel = document.getSelection();
      if (!sel?.rangeCount || !area.current?.contains(sel.anchorNode)) return;
      place.current = sel.getRangeAt(0).cloneRange();
      const at = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode?.parentElement;
      setOn(TOOLS.filter((t) => { const hit = at?.closest(t.on); return hit && area.current?.contains(hit); }).map((t) => t.label).join('|'));
    };
    document.addEventListener('selectionchange', moved);
    return () => document.removeEventListener('selectionchange', moved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Puts the cursor back where it was in the text, or at the end. */
  const back = () => {
    const el = area.current;
    if (!el) return;
    el.focus();
    const range = place.current ?? document.createRange();
    if (!place.current) { range.selectNodeContents(el); range.collapse(false); }
    const sel = document.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  };
  const run = (t: (typeof TOOLS)[number]) => {
    back();
    const isOn = on.split('|').includes(t.label);
    document.execCommand(t.run, false, t.run === 'formatBlock' ? (isOn ? 'p' : t.value) : undefined);
    changed();
  };
  const addLink = () => {
    const url = (link ?? '').trim();
    if (!isLink(url)) { setSay('Use a full web address that starts with https://.'); return; }
    back();
    if (document.getSelection()?.isCollapsed) document.execCommand('insertHTML', false, toHtml([{ t: 'p', c: [{ x: url, a: url }] }]).replace(/^<p>|<\/p>$/g, ''));
    else document.execCommand('createLink', false, url);
    setLink(null); setSay('');
    changed();
  };
  const addPhoto = async (f: File | undefined) => {
    if (!f) return;
    setWorking(true); setSay('');
    try {
      const path = await uploadPhoto(blogId, f);
      alts.current.set(path, '');
      back();
      document.execCommand('insertHTML', false, `${figureHtml(path, photoUrl(path))}<p><br></p>`);
      changed();
      setSay('Photo added. Describe it below the text.');
    } catch (e) { setSay(messageFor(e, 'The photo couldn’t be added.')); } finally { setWorking(false); }
  };
  const describe = (path: string, alt: string) => { alts.current.set(path, alt); changed(); };
  const removePhoto = (path: string) => { area.current?.querySelectorAll<HTMLElement>('figure[data-path]').forEach((f) => { if (f.dataset.path === path) f.remove(); }); changed(); };

  return (
    <div className="blog-text">
      <span className="field-label" id="blog-text-label">The blog</span>
      <span className="field-hint" id="blog-text-hint">You can paste from Google Docs. Headings, lists and links come along; add photos with the Photo button.</span>
      <div className="blog-tools" role="toolbar" aria-label="Text tools">
        {TOOLS.map((t) => <button key={t.label} type="button" className={`chip blog-tool-${t.run}`} aria-label={t.label} aria-pressed={on.split('|').includes(t.label)}
          onMouseDown={(e) => e.preventDefault()} onClick={() => run(t)}>{t.show}</button>)}
        <button type="button" className="chip" aria-expanded={link !== null} onMouseDown={(e) => e.preventDefault()} onClick={() => { setLink(link === null ? 'https://' : null); setSay(''); }}>Link</button>
        <button type="button" className="chip" disabled={working || photos.length >= MAX_PHOTOS} onClick={() => file.current?.click()}>{working ? 'Adding the photo' : 'Photo'}</button>
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label="Photo for the text" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void addPhoto(f); }} />
      </div>
      {link !== null && (
        <div className="blog-link">
          <label className="field"><span className="field-label">Web address</span>
            <input type="url" inputMode="url" value={link} autoFocus onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } if (e.key === 'Escape') { e.stopPropagation(); setLink(null); } }} /></label>
          <button type="button" className="btn btn-secondary" onClick={addLink}>Add the link</button>
          <button type="button" className="btn btn-text" onClick={() => setLink(null)}>Cancel</button>
        </div>
      )}
      <p className="blog-say" role="status">{say}</p>
      <div ref={area} className="blog-paper blog-area" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-labelledby="blog-text-label" aria-describedby="blog-text-hint" spellCheck lang="en-IN"
        dangerouslySetInnerHTML={{ __html: html }} onInput={changed}
        onKeyDown={(e) => {
          // A quote is one line: Enter goes on with an ordinary paragraph.
          const at = document.getSelection()?.anchorNode;
          const quote = (at instanceof Element ? at : at?.parentElement)?.closest('blockquote');
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || !quote) return;
          e.preventDefault();
          document.execCommand('insertParagraph');
          document.execCommand('formatBlock', false, 'p');
          changed();
        }}
        onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files[0] && photos.length < MAX_PHOTOS) void addPhoto(e.dataTransfer.files[0]); }}
        onPaste={(e) => {
          e.preventDefault();
          const got = readPasted(e.clipboardData, altOf);
          if (got.html) document.execCommand('insertHTML', false, got.html);
          if (got.skipped) setSay('Photos don’t come along when you paste. Add them with the Photo button.');
          changed();
        }} />
      {photos.length > 0 && (
        <ul className="blog-photos" aria-label="Photos in the text">{photos.map((p, i) => (
          <li key={p.path}>
            {photoUrl(p.path) && <img src={photoUrl(p.path)!} alt="" />}
            <label className="field"><span className="field-label">Describe photo {i + 1}</span>
              <input type="text" value={p.alt} maxLength={300} onChange={(e) => describe(p.path, e.target.value)} placeholder="What it shows, for people who can’t see it" /></label>
            <button type="button" className="btn btn-text" onClick={() => removePhoto(p.path)}>Remove<span className="visually-hidden"> photo {i + 1}</span></button>
          </li>))}
        </ul>
      )}
    </div>
  );
}
