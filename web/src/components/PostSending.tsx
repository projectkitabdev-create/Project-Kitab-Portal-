import { useEffect, useRef, useState } from 'react';
import { formatDate, rpc, type useAction } from '../lib/data';
import { useProfile } from '../lib/session';
import { isVideo, preparePicture, readVideo, uploadPicture, uploadVideo, usePictureUrl } from '../lib/postMedia';
import { messageFor } from '../lib/errors';
import { PostPreview } from './PostPreview';
import { Field } from './Ui';

/**
 * Sending a post from the portal (docs/departments/social-connectors.md): the caption, pictures, time and
 * accounts of one post, what became of each account, and the board's list of connected accounts.
 */
export type Account = { id: string; name: string; service: string; on: boolean; disconnected: boolean };
export type PostSend = { id: string; accountId: string; name: string; service: string; status: string; dueAt: string | null; url: string | null; problem: string | null };
export type Picture = { path: string; alt: string; kind?: 'picture' | 'video'; coverMs?: number | null };
export type Connection = { askedAt: string | null; checkedAt: string | null; problem: string | null };
type Action = ReturnType<typeof useAction>;
type Sendable = {
  post_id: string; planned_on: string; status: string; caption: string | null; send_time: string | null; shows_people: string; consent_confirmed: boolean;
  sends: PostSend[]; pictures: Picture[];
};

const SERVICES: Record<string, string> = { instagram: 'Instagram', linkedin: 'LinkedIn' };
const LIMITS: Record<string, number> = { instagram: 2200, linkedin: 3000 };
const inIndia = (iso: string) => new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** Still on its way: the portal or Buffer is working on it. */
export const isSending = (s: PostSend) => ['queued', 'handing', 'handed'].includes(s.status);
export const needsLook = (s: PostSend) => s.status === 'failed' || s.status === 'unsure';

function sendWords(s: PostSend): string {
  switch (s.status) {
    case 'chosen': return 'Goes out once the post is approved';
    case 'queued': return s.dueAt ? `Goes out ${inIndia(s.dueAt)}` : 'Waiting for its time';
    case 'handing': return 'Sending now';
    case 'handed': return 'On its way';
    case 'sent': return 'Sent';
    case 'failed': return 'Not sent';
    default: return 'We are not sure it went out';
  }
}

function Thumb({ path, alt }: { path: string; alt: string }) {
  const url = usePictureUrl(path);
  return url ? <img className="post-thumb" src={url} alt={alt || 'New picture'} /> : <span className="post-thumb" aria-hidden="true" />;
}

/** Plays a post's video. Picking a cover is offered while the post is being set up. */
function Video({ path, alt, coverMs, onCover }: { path: string; alt: string; coverMs?: number | null; onCover?: (ms: number) => void }) {
  const url = usePictureUrl(path);
  const video = useRef<HTMLVideoElement>(null);
  const [broken, setBroken] = useState(false);
  const [start] = useState((coverMs ?? 0) / 1000 || 0.1);   // fixed, so choosing a cover does not reload the video
  if (broken) return <p className="muted">This device cannot play the video. It can still be sent.</p>;
  return (
    <div className="post-video">
      {url
        ? <video ref={video} src={`${url}#t=${start}`} controls playsInline preload="metadata" aria-label={alt || 'New video'} onError={() => setBroken(true)} />
        : <span className="post-video-wait" aria-hidden="true" />}
      {onCover && url && (
        <>
          <button type="button" className="btn btn-secondary" onClick={() => { video.current?.pause(); onCover(Math.round((video.current?.currentTime ?? 0) * 1000)); }}>Use this moment as the cover</button>
          <p className="field-hint">{typeof coverMs === 'number' ? `Cover: ${(coverMs / 1000).toFixed(1)} seconds in.` : 'Stop the video where you like. Without a choice, Instagram uses the start.'}</p>
        </>
      )}
    </div>
  );
}

export function SendDetails({ p, accounts, edit, action }: { p: Sendable; accounts: Account[]; edit: boolean; action: Action }) {
  const [open, setOpen] = useState(false);
  const [peek, setPeek] = useState(false);
  if (open && edit) return <SendForm p={p} accounts={accounts} action={action} onDone={() => setOpen(false)} />;
  const nothing = !p.caption && !p.pictures.length && !p.sends.length;
  // Its pictures are deleted from the portal once a post is out, so there is nothing left to preview.
  const canPeek = (!!p.caption || p.pictures.length > 0) && ['planned', 'approved', 'scheduled'].includes(p.status) && !p.sends.some((s) => s.status === 'sent');
  return (
    <>
      {nothing
        ? <p className="muted">{edit ? 'Add the caption, pictures or a video, and accounts, and the portal posts it for you at the time you choose.' : 'Not set to go out from the portal.'}</p>
        : (
          <>
            {p.caption && <p className="post-caption">{p.caption}</p>}
            {p.pictures.length > 0 && <div className="post-thumbs">{p.pictures.map((x) => (isVideo(x.path) ? <Video key={x.path} path={x.path} alt={x.alt} coverMs={x.coverMs} /> : <Thumb key={x.path} path={x.path} alt={x.alt} />))}</div>}
            {p.send_time && p.status === 'planned' && <p className="muted">Planned for {formatDate(p.planned_on)} at {p.send_time}, India time.</p>}
            {p.sends.length > 0 && <ul className="post-sends">{p.sends.map((s) => <SendRow key={s.id} s={s} open={edit || p.status === 'scheduled'} action={action} />)}</ul>}
          </>
        )}
      {(edit || canPeek) && (
        <div className="actions">
          {edit && <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)}>{nothing ? 'Set up the post' : 'Change what goes out'}</button>}
          {canPeek && <button type="button" className="btn btn-secondary" aria-expanded={peek} onClick={() => setPeek(!peek)}>{peek ? 'Hide the preview' : 'Preview the post'}</button>}
        </div>
      )}
      {canPeek && peek && <PostPreview caption={p.caption ?? ''} media={p.pictures} accounts={p.sends} />}
    </>
  );
}

function SendRow({ s, open, action }: { s: PostSend; open: boolean; action: Action }) {
  const [asking, setAsking] = useState(false);
  const retry = (notPosted: boolean) => action.run(() => rpc('retry_content_send', { p_send_id: s.id, p_not_posted: notPosted }), 'It goes out again within a minute.');
  return (
    <li className={needsLook(s) ? 'is-late' : undefined}>
      <span><strong>{s.name}</strong> <span className="muted">{SERVICES[s.service] ?? s.service}</span></span>
      <span>{sendWords(s)}{s.url && <> · <a href={s.url} target="_blank" rel="noreferrer">Open the post</a></>}</span>
      {needsLook(s) && s.problem && <span className="muted">{s.problem}</span>}
      {open && s.status === 'failed' && <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => void retry(false)}>Try again</button>}
      {open && s.status === 'unsure' && (asking
        ? (
          <div className="post-unsure">
            <p>Open {s.name} and look. If the post is there, paste its link under “Next step”. If it is not there, send it again.</p>
            <div className="actions">
              <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => void retry(true)}>It is not there, send again</button>
              <button type="button" className="btn btn-text" onClick={() => setAsking(false)}>Cancel</button>
            </div>
          </div>
        )
        : <button type="button" className="btn btn-secondary" onClick={() => setAsking(true)}>Sort this out</button>)}
    </li>
  );
}

function SendForm({ p, accounts, action, onDone }: { p: Sendable; accounts: Account[]; action: Action; onDone: () => void }) {
  const me = useProfile().member.memberId;
  const usable = accounts.filter((a) => a.on && !a.disconnected);
  const [caption, setCaption] = useState(p.caption ?? '');
  const [time, setTime] = useState(p.send_time ?? '');
  const [chosen, setChosen] = useState<string[]>(() => p.sends.map((s) => s.accountId).filter((id) => usable.some((a) => a.id === id)));
  const [pictures, setPictures] = useState<(Picture & { odd?: boolean })[]>(p.pictures);
  const [uploading, setUploading] = useState(false);
  const [problem, setProblem] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const [share, setShare] = useState<number | null>(null);
  const [peek, setPeek] = useState(false);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const hasVideo = pictures.some((x) => isVideo(x.path));
  const services = usable.filter((a) => chosen.includes(a.id)).map((a) => a.service);
  const limit = Math.min(3000, ...services.map((s) => LIMITS[s] ?? 3000));
  const needsPicture = services.includes('instagram') && pictures.length === 0;
  const newPictures = pictures.some((x) => !p.pictures.some((y) => y.path === x.path));

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true); setProblem('');
    try {
      for (const file of Array.from(files).slice(0, 10 - pictures.length)) {
        const ready = await preparePicture(file);
        const shape = ready.width / ready.height;
        const path = await uploadPicture(me, ready);
        setPictures((now) => [...now, { path, alt: '', odd: shape < 0.8 || shape > 1.91 }]);
      }
    } catch (e) {
      setProblem(messageFor(e));
    } finally {
      setUploading(false);
      if (input.current) input.current.value = '';
    }
  };

  const addVideo = async (file: File | undefined) => {
    if (!file) return;
    setProblem(''); setShare(0);
    const local = URL.createObjectURL(file);
    const stopper = new AbortController();
    stop.current = stopper;
    try {
      const about = await readVideo(local);
      if (stopper.signal.aborted) return;
      if (about && (about.seconds < 3 || about.seconds > 900)) throw new Error('VIDEO_LENGTH_INVALID');
      const path = await uploadVideo(me, file, setShare, stopper.signal);
      setPictures([{ path, alt: '', kind: 'video', coverMs: null, odd: !!about && about.width / about.height > 0.65 }]);
    } catch (e) {
      if (!stopper.signal.aborted) setProblem(messageFor(e));
    } finally {
      URL.revokeObjectURL(local);
      setShare(null);
      if (videoInput.current) videoInput.current.value = '';
    }
  };

  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault();
      const ok = await action.run(() => rpc('save_content_details', {
        p_post_id: p.post_id, p_caption: caption, p_send_time: time || null, p_accounts: chosen, p_pictures: pictures.map(({ path, alt, coverMs }) => (isVideo(path) ? { path, alt, coverMs: coverMs ?? null } : { path, alt }))
      }), 'Saved. It goes out once the post is approved.');
      if (ok) onDone();
    }}>
      <fieldset className="cal-shows">
        <legend>Where it goes</legend>
        {usable.length === 0
          ? <p className="field-hint">No account is connected yet. The board connects them on this page. You can still save the caption, pictures or video.</p>
          : usable.map((a) => (
            <label key={a.id} className="check">
              <input type="checkbox" checked={chosen.includes(a.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, a.id] : chosen.filter((x) => x !== a.id))} />
              {a.name} <span className="muted">{SERVICES[a.service] ?? a.service}</span>
            </label>
          ))}
      </fieldset>
      <Field label="Caption" hint={`${caption.length} of ${limit} characters. Never a child’s name, school or exact location.`}>
        <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={6} maxLength={limit} />
      </Field>
      <Field label="Time" hint={`On ${formatDate(p.planned_on)}, India time.`}>
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} required={chosen.length > 0} />
      </Field>
      <div className="post-pictures">
        {pictures.map((x, i) => (isVideo(x.path) ? (
          <div key={x.path} className="post-reel">
            <Video path={x.path} alt={x.alt} coverMs={x.coverMs} onCover={(coverMs) => setPictures([{ ...x, coverMs }])} />
            <Field label="What the video shows" hint={x.odd ? 'This is not an upright video. Reels look best at 9:16, like a phone held upright.' : 'For the person who approves it.'}>
              <input type="text" value={x.alt} minLength={4} maxLength={400} required onChange={(e) => setPictures([{ ...x, alt: e.target.value }])} />
            </Field>
            <button type="button" className="btn btn-text" onClick={() => setPictures([])}>Remove the video</button>
          </div>
        ) : (
          <div key={x.path} className="post-picture">
            <Thumb path={x.path} alt={x.alt} />
            <div>
              <Field label={`What picture ${i + 1} shows`} hint={x.odd ? 'Instagram may refuse this shape. Use one between 4:5 and 1.91:1.' : 'Read aloud to people who cannot see it.'}>
                <input type="text" value={x.alt} minLength={4} maxLength={400} required
                  onChange={(e) => setPictures(pictures.map((y) => (y.path === x.path ? { ...y, alt: e.target.value } : y)))} />
              </Field>
              <div className="actions">
                {i > 0 && <button type="button" className="btn btn-text" onClick={() => setPictures(pictures.map((y, n) => (n === i - 1 ? x : n === i ? pictures[i - 1] : y)))}>Move earlier<span className="visually-hidden">: picture {i + 1}</span></button>}
                <button type="button" className="btn btn-text" onClick={() => setPictures(pictures.filter((y) => y.path !== x.path))}>Remove<span className="visually-hidden"> picture {i + 1}</span></button>
              </div>
            </div>
          </div>
        )))}
        {!hasVideo && share === null && pictures.length < 10 && (
          <>
            <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple className="visually-hidden" tabIndex={-1} aria-label="Choose pictures"
              onChange={(e) => void add(e.target.files)} />
            <button type="button" className="btn btn-secondary" disabled={uploading} onClick={() => input.current?.click()}>{uploading ? 'Adding…' : 'Add pictures'}</button>
          </>
        )}
        {pictures.length === 0 && share === null && !uploading && (
          <>
            <input ref={videoInput} type="file" accept="video/mp4,video/quicktime" className="visually-hidden" tabIndex={-1} aria-label="Choose a video"
              onChange={(e) => void addVideo(e.target.files?.[0])} />
            <button type="button" className="btn btn-secondary" onClick={() => videoInput.current?.click()}>Add a video (Reel)</button>
            <p className="field-hint">MP4 or MOV, up to 50 MB. It goes out as a Reel on Instagram and a video on LinkedIn.</p>
          </>
        )}
        {share !== null && (
          <div className="post-upload">
            <label>Uploading the video: {Math.round(share * 100)}%<progress max={1} value={share} /></label>
            <button type="button" className="btn btn-text" onClick={() => stop.current?.abort()}>Stop</button>
          </div>
        )}
        {problem && <p className="notice notice-error" role="alert">{problem}</p>}
        {needsPicture && <p className="muted">Instagram needs a picture or a video.</p>}
        {newPictures && p.shows_people !== 'none' && p.consent_confirmed && <p className="muted">New pictures or a new video mean consent must be confirmed again.</p>}
      </div>
      {(caption.trim() !== '' || pictures.length > 0) && (
        <>
          <div className="actions"><button type="button" className="btn btn-secondary" aria-expanded={peek} onClick={() => setPeek(!peek)}>{peek ? 'Hide the preview' : 'Preview the post'}</button></div>
          {peek && <PostPreview caption={caption} media={pictures} accounts={usable.filter((a) => chosen.includes(a.id))} />}
        </>
      )}
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={action.busy || uploading || share !== null || needsPicture}>Save</button>
        <button type="button" className="btn btn-text" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

/** The board's list: read it from Buffer, and switch each account on or off. */
export function ConnectedAccounts({ accounts, connection, action, reload }: { accounts: Account[]; connection: Connection | null; action: Action; reload: () => Promise<unknown> }) {
  const [waiting, setWaiting] = useState(false);
  const check = async () => {
    let asked = false;
    if (!(await action.run(async () => { asked = (await rpc<{ asked: boolean }>('check_social_accounts')).asked; }, 'Asking Buffer for the accounts.')) || !asked) return;
    setWaiting(true);
    for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 2500)); await reload(); }
    setWaiting(false);
  };
  return (
    <div className="partner-record">
      <header className="partner-head">
        <h2>Connected accounts</h2>
        <p className="muted">Accounts are connected in Buffer. Switch one on here and both divisions can post to it. No password is kept in the portal.</p>
      </header>
      {connection?.problem && <p className="notice notice-error" role="alert">{connection.problem}</p>}
      {accounts.length === 0
        ? <p>No accounts yet. Connect them in Buffer, then check here.</p>
        : (
          <ul className="post-sends post-accounts">
            {accounts.map((a) => (
              <li key={a.id}>
                <span><strong>{a.name}</strong> <span className="muted">{SERVICES[a.service] ?? a.service}</span></span>
                <span>{a.disconnected ? 'Disconnected in Buffer. Connect it again there.' : a.on ? 'On' : 'Off'}</span>
                {(a.on || !a.disconnected) && (
                  <button type="button" className="btn btn-secondary" disabled={action.busy}
                    onClick={() => void action.run(() => rpc('switch_social_account', { p_account_id: a.id, p_on: !a.on }), `${a.name} is ${a.on ? 'off' : 'on'}.`)}>
                    Switch {a.on ? 'off' : 'on'}<span className="visually-hidden"> {a.name}</span>
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      <div className="actions">
        <button type="button" className="btn btn-primary" disabled={action.busy || waiting} onClick={() => void check()}>{waiting ? 'Checking…' : 'Check Buffer for accounts'}</button>
      </div>
      {connection?.checkedAt && <p className="subtle">Last checked {inIndia(connection.checkedAt)}.</p>}
    </div>
  );
}
