import { useEffect, useState, type ReactNode } from 'react';
import { loadPhotos, photoUrl, photosIn, type Block, type BlogContent, type Span } from '../lib/blog';

/** Loads links for these photos and draws again when they arrive. */
export function useBlogPhotos(paths: (string | null | undefined)[]): void {
  const [, redraw] = useState(0);
  const key = paths.filter(Boolean).join('|');
  useEffect(() => {
    let live = true;
    loadPhotos(key.split('|')).then((fresh) => { if (live && fresh) redraw((n) => n + 1); }, () => undefined);
    return () => { live = false; };
  }, [key]);
}

const text = (c: Span[]): ReactNode[] => c.map((s, i) => {
  let el: ReactNode = s.x;
  if (s.i) el = <em>{el}</em>;
  if (s.b) el = <strong>{el}</strong>;
  return s.a ? <a key={i} href={s.a} target="_blank" rel="noopener noreferrer">{el}</a> : <span key={i}>{el}</span>;
});

function parts(body: Block[]): ReactNode[] {
  const out: ReactNode[] = [];
  for (let i = 0; i < body.length; i++) {
    const b = body[i];
    if (b.t === 'img') { const src = photoUrl(b.path); out.push(<figure key={i}>{src && <img src={src} alt={b.alt} />}</figure>); continue; }
    if (b.t === 'ul' || b.t === 'ol') {
      const items: ReactNode[] = [];
      const kind = b.t;
      let j = i;
      for (let n = body[j]; n && n.t === kind; n = body[++j]) items.push(<li key={j}>{text(n.c)}</li>);
      out.push(kind === 'ul' ? <ul key={i}>{items}</ul> : <ol key={i}>{items}</ol>);
      i = j - 1;
      continue;
    }
    const c = text(b.c);
    out.push(b.t === 'h' ? <h3 key={i}>{c}</h3> : b.t === 's' ? <h4 key={i}>{c}</h4> : b.t === 'q' ? <blockquote key={i}>{c}</blockquote> : <p key={i}>{c}</p>);
  }
  return out;
}

/** A blog in the website's own type and colours, on a sheet of paper. */
export function BlogRead({ c, by, date }: { c: BlogContent; by: string; date: string }) {
  useBlogPhotos([c.coverPath, ...photosIn(c.body).map((p) => p.path)]);
  const cover = photoUrl(c.coverPath);
  const shown = c.showSources ? c.sources : [];
  return (
    <article className="blog-paper" aria-label={`Preview of ${c.title || 'the blog'}`}>
      <h2 className="blog-title">{c.title || 'No title yet'}</h2>
      {c.summary && <p className="blog-lead">{c.summary}</p>}
      <p className="blog-by">By {by}, {date}</p>
      {cover && <figure className="blog-cover"><img src={cover} alt={c.coverAlt} /></figure>}
      {c.body.length ? parts(c.body) : <p>Nothing written yet.</p>}
      {shown.length > 0 && <section aria-label="Sources"><h4>Sources</h4><ul>{shown.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title || s.url}</a></li>)}</ul></section>}
    </article>
  );
}
