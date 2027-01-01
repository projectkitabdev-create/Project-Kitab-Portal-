import { useEffect, useMemo, useState } from 'react';
import { isVideo, usePictureUrl } from '../lib/postMedia';
import { feedShape, foldCaption, GRID, postNotes, splitTags, type Network, type Shape } from '../lib/postPreview';

/**
 * A planned post as people will see it, for whoever writes it and whoever approves it
 * (docs/departments/social-media-marketing.md, "Post preview"). It only shows; nothing is saved or sent.
 */
type Media = { path: string; alt: string; coverMs?: number | null };
const NAMES: Record<Network, string> = { instagram: 'Instagram', linkedin: 'LinkedIn' };

function Shot({ m, onShape }: { m: Media; onShape?: (ratio: number) => void }) {
  const url = usePictureUrl(m.path);
  const [broken, setBroken] = useState(false);
  if (broken) return <span className="peek-none">This device cannot show it</span>;
  if (!url) return <span className="peek-none" aria-hidden="true" />;
  return isVideo(m.path)
    ? <video src={`${url}#t=${(m.coverMs ?? 0) / 1000 || 0.1}`} muted playsInline preload="metadata" aria-label={m.alt || 'The video'} onError={() => setBroken(true)}
        onLoadedMetadata={(e) => { const v = e.currentTarget; if (v.videoHeight) onShape?.(v.videoWidth / v.videoHeight); }} />
    : <img src={url} alt={m.alt || 'A picture in the post'} onError={() => setBroken(true)}
        onLoad={(e) => { const i = e.currentTarget; if (i.naturalHeight) onShape?.(i.naturalWidth / i.naturalHeight); }} />;
}

/** The caption with its hashtags and @ tags coloured, cut where the network cuts it. */
function Caption({ text, network, name }: { text: string; network: Network; name?: string }) {
  const [all, setAll] = useState(false);
  const cut = foldCaption(text, network);
  const shown = all || cut === null ? text.trim() : cut;
  if (!shown) return <p className="peek-caption is-empty">No caption yet</p>;
  return (
    <p className="peek-caption">
      {name && <strong>{name} </strong>}
      {splitTags(shown).map((part, i) => (part.tag ? <span key={i} className="peek-tag">{part.text}</span> : part.text))}
      {cut !== null && <>{all ? ' ' : '… '}<button type="button" onClick={() => setAll(!all)}>{all ? 'less' : 'more'}</button></>}
    </p>
  );
}

export function PostPreview({ caption, media, accounts }: { caption: string; media: Media[]; accounts: { service: string; name: string }[] }) {
  const known = accounts.filter((a): a is { service: Network; name: string } => a.service in NAMES);
  const networks = (['instagram', 'linkedin'] as Network[]).filter((n) => !known.length || known.some((a) => a.service === n));
  const [picked, setPicked] = useState<Network>(networks[0]);
  const network = networks.includes(picked) ? picked : networks[0];
  const [at, setAt] = useState(0);
  const [ratios, setRatios] = useState<Record<string, number>>({});
  const slide = Math.min(at, Math.max(0, media.length - 1));
  useEffect(() => { if (at !== slide) setAt(slide); }, [at, slide]);
  const shapes = useMemo<Shape[]>(() => media.map((m) => ({ kind: isVideo(m.path) ? 'video' : 'picture', ratio: ratios[m.path] ?? null })), [media, ratios]);
  const measure = (path: string) => (ratio: number) => setRatios((now) => (now[path] === ratio ? now : { ...now, [path]: ratio }));
  const notes = postNotes(network, caption, shapes);
  const reel = shapes[0]?.kind === 'video';
  const name = known.find((a) => a.service === network)?.name ?? 'Project Kitab';

  return (
    <div className="peek" role="group" aria-label="Post preview">
      {networks.length > 1 && (
        <div className="peek-tabs">
          {networks.map((n) => <button key={n} type="button" aria-pressed={n === network} onClick={() => setPicked(n)}>{NAMES[n]}</button>)}
        </div>
      )}
      <div className="peek-views">
        <figure>
          <figcaption>{network === 'instagram' ? (reel ? 'As a Reel' : 'In the feed') : 'In the feed on a phone'}</figcaption>
          <div className={`peek-card is-${network}`}>
            <p className="peek-who"><span aria-hidden="true">{Array.from(name)[0]}</span><strong>{name}</strong></p>
            {network === 'linkedin' && <Caption key={`l${caption}`} text={caption} network="linkedin" />}
            {/* Every slide stays in the page, so each one's shape is known before it is turned to. */}
            {media.length > 0 && network === 'instagram' && (
              <div className={`peek-slides${reel ? ' is-reel' : ''}`} style={{ aspectRatio: reel ? 9 / 16 : feedShape(shapes) }}>
                {media.map((m, i) => <div key={m.path} hidden={i !== slide}><Shot m={m} onShape={measure(m.path)} /></div>)}
                {media.length > 1 && <span className="peek-count">{slide + 1}/{media.length}</span>}
              </div>
            )}
            {media.length > 0 && network === 'linkedin' && (
              <div className={`peek-wall is-${Math.min(media.length, 4)}`}>
                {media.slice(0, 4).map((m, i) => (
                  <div key={m.path}><Shot m={m} onShape={measure(m.path)} />{i === 3 && media.length > 4 && <span className="peek-more">+{media.length - 4}</span>}</div>
                ))}
              </div>
            )}
            {network === 'instagram' && <Caption key={`i${caption}`} text={caption} network="instagram" name={name} />}
          </div>
          {network === 'instagram' && media.length > 1 && (
            <div className="peek-turn">
              <button type="button" className="btn btn-secondary" disabled={slide === 0} onClick={() => setAt(slide - 1)}>Previous picture</button>
              <button type="button" className="btn btn-secondary" disabled={slide === media.length - 1} onClick={() => setAt(slide + 1)}>Next picture</button>
            </div>
          )}
        </figure>
        {network === 'instagram' && media.length > 0 && (
          <figure className="peek-profile">
            <figcaption>On the profile</figcaption>
            <div className="peek-grid" aria-label="The profile grid, which crops to 3:4">
              <span style={{ aspectRatio: GRID }}><Shot m={media[0]} /></span>
              {[1, 2, 3, 4, 5].map((i) => <span key={i} style={{ aspectRatio: GRID }} />)}
            </div>
            <p className="field-hint">The profile shows only the middle. Keep words and faces away from the edges.</p>
          </figure>
        )}
      </div>
      {notes.length > 0 && (
        <ul className="peek-notes" aria-label="Before it goes out">
          {notes.map((n) => <li key={n.text} className={n.stop ? 'is-stop' : undefined}>{n.stop && <strong>Fix this: </strong>}{n.text}</li>)}
        </ul>
      )}
      <p className="field-hint">A close guess. {network === 'instagram' ? 'Instagram' : 'LinkedIn'} can change where it cuts text{network === 'linkedin' && media.length > 1 ? ' and how it arranges pictures' : ''}.</p>
    </div>
  );
}
