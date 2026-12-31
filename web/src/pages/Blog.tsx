import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { formatDate, rpc, useAction, useLoad } from '../lib/data';
import { messageFor } from '../lib/errors';
import { isNetworkFailure } from '../lib/offline';
import {
  WEBSITE_HAS_BLOG, fromIst, isLink, isSlug, istInput, missing, photoUrl, sendBlog, slugFrom, toSave, uploadPhoto, when, wordsIn,
  type Blog, type BlogContent, type BlogDesk, type BlogRow, type NameShown
} from '../lib/blog';
import { Field, Notice, PageHeader, ViewSwitch } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones, SkeletonList } from '../components/Skeleton';
import { Drawer } from '../components/Drawer';
import { BlogRead, useBlogPhotos } from '../components/BlogRead';
import { BlogText } from '../components/BlogText';
import '../styles/blog.css';

/**
 * Website blogs (docs/departments/website-blog.md): Content Writing members write, a Content Writing
 * head publishes. Social Media sees what is coming and what is out; the board reads everything.
 */
const LATER = WEBSITE_HAS_BLOG ? '' : ' It will show on the website once the new site opens.';

export function BlogPage() {
  const [params, setParams] = useSearchParams();
  const open = params.get('blog');
  const go = useCallback((id: string | null) => setParams(id ? { blog: id } : {}), [setParams]);
  return open ? <OneBlog key={open} id={open} onBack={() => go(null)} /> : <BlogList onOpen={go} />;
}

/* ============================================================ the list ==== */
const pill = (b: Pick<BlogRow, 'stage' | 'sentBack' | 'corrected' | 'publishAt'>): [string, string] =>
  b.stage === 'review' ? ['st-review', b.corrected ? 'Correction in review' : 'In review']
    : b.stage === 'scheduled' ? ['st-doing', `Out on ${when(b.publishAt!)}`]
    : b.stage === 'published' ? ['st-done', 'Published']
    : b.stage === 'taken_down' ? ['st-late', 'Taken down']
    : b.sentBack ? ['st-changes', 'Sent back'] : ['st-todo', b.corrected ? 'Being corrected' : 'Draft'];

function BlogList({ onOpen }: { onOpen: (id: string) => void }) {
  const desk = useLoad(() => rpc<BlogDesk>('blog_desk'), []);
  const action = useAction();
  const [starting, setStarting] = useState(false);
  const [title, setTitle] = useState('');
  const d = desk.data;
  useBlogPhotos((d?.blogs ?? []).map((b) => b.cover));
  const start = () => {
    let id = '';
    void action.run(async () => { id = (await rpc<{ blogId: string }>('blog_start', { p_title: title })).blogId; }, 'Draft started.').then((ok) => { if (ok) onOpen(id); });
  };
  const decide = d?.blogs.filter((b) => b.canDecide) ?? [];
  const work = d?.blogs.filter((b) => !b.canDecide && ['draft', 'review', 'scheduled'].includes(b.stage)) ?? [];
  const out = d?.blogs.filter((b) => b.stage === 'published').sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '')) ?? [];
  const down = d?.blogs.filter((b) => b.stage === 'taken_down') ?? [];
  const group = (name: string, rows: BlogRow[]) => rows.length > 0 && (
    <section aria-label={name} className="blog-group"><h2>{name}</h2><ul className="blog-list">{rows.map((b) => <Row key={b.blogId} b={b} onOpen={onOpen} />)}</ul></section>
  );
  return (
    <div className="page page-wide box blog">
      <PageHeader title="Blog" lead="Content Writing members write, and a head publishes."
        action={d?.canWrite && !starting ? <button type="button" className="btn btn-primary" onClick={() => setStarting(true)}>Write a blog</button> : undefined} />
      {!WEBSITE_HAS_BLOG && <p className="blog-note">The new website isn’t open yet. Published blogs wait here and will show on it when it opens.</p>}
      <Notice notice={action.notice} />
      {starting && (
        <form className="card blog-start" onSubmit={(e) => { e.preventDefault(); start(); }}>
          <Field label="What is it called?" hint="You can change the title later."><input type="text" value={title} onChange={(e) => setTitle(e.target.value)} minLength={4} maxLength={120} required autoFocus /></Field>
          <div className="actions"><button type="submit" className="btn btn-primary" disabled={action.busy}>Start writing</button><button type="button" className="btn btn-secondary" onClick={() => setStarting(false)}>Cancel</button></div>
        </form>
      )}
      {desk.error && !d ? <ErrorState message={desk.error} onRetry={() => void desk.reload()} />
        : !d ? <PageBones label="Loading blogs" />
        : d.blogs.length === 0 ? <EmptyState title="No blogs yet">{d.canWrite ? 'Start the first one with the button above.' : 'Blogs show here once they are scheduled or published.'}</EmptyState>
        : <>{group('Waiting for you', decide)}{group('Being worked on', work)}{group('Published', out)}{group('Taken down', down)}</>}
    </div>
  );
}

function Row({ b, onOpen }: { b: BlogRow; onOpen: (id: string) => void }) {
  const [tone, word] = pill(b);
  const src = photoUrl(b.cover);
  return (
    <li>
      <button type="button" className="blog-row" onClick={() => onOpen(b.blogId)}>
        <span className="blog-thumb" aria-hidden="true">{src && <img src={src} alt="" />}</span>
        <span className="blog-row-main">
          <strong>{b.title}</strong>
          <span className="subtle">{b.mine ? 'By you' : `By ${b.writer}`}, {b.words} {b.words === 1 ? 'word' : 'words'}, {b.stage === 'published' && b.publishedAt ? `published ${formatDate(b.publishedAt)}` : `changed ${formatDate(b.updatedAt)}`}</span>
        </span>
        <span className={`status-pill ${tone}`}>{word}</span>
      </button>
    </li>
  );
}

/* ============================================================ one blog ==== */
type Sheet = 'send' | 'publish' | 'back' | 'down' | 'drop' | null;
const SHEET: Record<Exclude<Sheet, null>, string> = { send: 'Send for review', publish: 'Publish the blog', back: 'Send it back', down: 'Take it down', drop: 'Drop it' };
const EVENTS: Record<string, string> = {
  started: 'Started', sent: 'Sent for review', taken_back: 'Taken back', sent_back: 'Sent back', scheduled: 'Scheduled', unscheduled: 'Taken off the schedule',
  published: 'Published', correcting: 'Opened for a correction', taken_down: 'Taken down', dropped: 'Dropped', changes_dropped: 'Changes dropped'
};
const contentOf = (b: Blog): BlogContent => ({ title: b.title, summary: b.summary, slug: b.slug, body: b.body, coverPath: b.coverPath, coverAlt: b.coverAlt,
  showsPeople: b.showsPeople, sources: b.sources, ownExperience: b.ownExperience, showSources: b.showSources });

function OneBlog({ id, onBack }: { id: string; onBack: () => void }) {
  // Never kept on the device: a draft may be unpublished for good reason.
  const load = useLoad(() => rpc<Blog>('blog_open', { p_blog_id: id }), [id], { cacheKey: false });
  const b = load.data;
  if (load.error && !b) return <div className="page page-wide box blog"><BackLink onBack={onBack} /><ErrorState message={load.error} onRetry={() => void load.reload()} /></div>;
  if (!b) return <div className="page page-wide box blog"><BackLink onBack={onBack} /><SkeletonList label="Loading the blog" /></div>;
  // A fresh copy from the server starts the desk again, so the editor never holds an old one.
  return <Desk key={`${b.stage}-${b.rev}-${b.updatedAt}`} b={b} reload={load.reload} onBack={onBack} />;
}

const BackLink = ({ onBack }: { onBack: () => void }) => <button type="button" className="btn btn-text blog-back" onClick={onBack}>All blogs</button>;

type Saving = 'saved' | 'waiting' | 'saving' | 'offline' | 'stopped';

/** Saves a moment after typing stops, one save at a time, always the newest copy. */
function useAutosave(b: Blog) {
  const [c, setC] = useState<BlogContent>(() => contentOf(b));
  const [state, setState] = useState<Saving>('saved');
  const [problem, setProblem] = useState('');
  const now = useRef({ c, rev: b.rev, dirty: false, stopped: false, timer: 0, running: null as Promise<boolean> | null });
  const push = useCallback((): Promise<boolean> => {
    const s = now.current;
    window.clearTimeout(s.timer);
    if (s.running) return s.running.then(() => push());
    if (!s.dirty || s.stopped) return Promise.resolve(!s.dirty);
    s.dirty = false;
    setState('saving');
    s.running = rpc<{ rev: number }>('blog_save', { p_blog_id: b.blogId, p_rev: s.rev, p_content: toSave(s.c) }).then((r) => {
      s.rev = r.rev; setProblem('');
      setState(s.dirty ? 'waiting' : 'saved');
      return true;
    }, (e: unknown) => {
      s.dirty = true;
      if (isNetworkFailure(e)) { setState('offline'); s.timer = window.setTimeout(() => void push(), 8000); }
      else {
        // Somebody else changed it: saving over them must not happen, so it stops until it is loaded again.
        if (e instanceof Error && /BLOG_(CHANGED_ELSEWHERE|NOT_OPEN|NOT_FOUND)/.test(e.message)) s.stopped = true;
        setState('stopped'); setProblem(messageFor(e, 'That could not be saved.'));
      }
      return false;
    }).finally(() => { s.running = null; });
    return s.running;
  }, [b.blogId]);
  const change = useCallback((part: Partial<BlogContent>) => {
    const s = now.current;
    s.c = { ...s.c, ...part }; s.dirty = true;
    setC(s.c);
    if (s.stopped) return;
    setState('waiting');
    window.clearTimeout(s.timer);
    s.timer = window.setTimeout(() => void push(), 1500);
  }, [push]);
  useEffect(() => {
    const s = now.current;
    const hold = (e: BeforeUnloadEvent) => { if (s.dirty || s.running) { void push(); e.preventDefault(); } };
    const hide = () => { if (document.visibilityState === 'hidden') void push(); };
    window.addEventListener('beforeunload', hold);
    document.addEventListener('visibilitychange', hide);
    return () => { window.removeEventListener('beforeunload', hold); document.removeEventListener('visibilitychange', hide); void push(); window.clearTimeout(s.timer); };
  }, [push]);
  return { c, change, state, problem, push, rev: () => now.current.rev };
}

const SAVE_WORDS: Record<Saving, string> = { saved: 'Saved', waiting: 'Saving soon', saving: 'Saving', offline: 'No connection. It will save when you are back.', stopped: 'Not saved' };

function Desk({ b, reload, onBack }: { b: Blog; reload: () => Promise<void>; onBack: () => void }) {
  const save = useAutosave(b);
  const action = useAction(reload);
  const [view, setView] = useState<'write' | 'preview'>(b.stage === 'draft' && b.canEdit ? 'write' : 'preview');
  const [sheet, setSheet] = useState<Sheet>(null);
  const [tone, word] = pill({ stage: b.stage, sentBack: b.stage === 'draft' && Boolean(b.lastNote) && !b.publishedAt, corrected: Boolean(b.publishedAt), publishAt: b.publishAt });
  /** Finishes saving first, so what is sent or published is what is on the screen. */
  const act = (fn: () => Promise<unknown>, ok: string) => action.run(async () => { if (!(await save.push())) throw new Error('BLOG_SAVE_FIRST'); await fn(); }, ok);
  const close = () => setSheet(null);
  const editing = b.canEdit && view === 'write';
  return (
    <div className="page page-wide box blog">
      <BackLink onBack={() => { void save.push().then(onBack); }} />
      <header className="blog-head">
        <h1>{save.c.title || 'No title yet'}</h1>
        <p className="blog-state"><span className={`status-pill ${tone}`}>{word}</span>
          <span className="subtle">{b.mine ? 'By you' : `By ${b.writer}`}, {wordsIn(save.c.body)} words</span>
          {b.canEdit && <span className={`subtle blog-saved is-${save.state}`} role="status">{SAVE_WORDS[save.state]}</span>}</p>
      </header>
      {save.problem && <div className="notice notice-error blog-problem"><p>{save.problem}</p><button type="button" className="btn btn-secondary" onClick={() => void reload()}>Load the latest copy</button></div>}
      {!sheet && <Notice notice={action.notice} />}
      {b.lastNote && b.stage !== 'published' && <p className="blog-note"><strong>{b.lastNoteBy ?? 'Note'}:</strong> {b.lastNote}</p>}
      {b.live && b.stage !== 'published' && <p className="blog-note">The published version stays as it is until this one is published.</p>}

      <div className="blog-bar">
        {b.canEdit && <ViewSwitch label="Show" value={view} onChange={(v) => { void save.push(); setView(v); }} options={[{ value: 'write', label: b.stage === 'review' ? 'Make changes' : 'Write' }, { value: 'preview', label: 'Preview' }]} />}
        <div className="actions">
          {b.canSend && <button type="button" className="btn btn-primary" onClick={() => setSheet('send')}>Send for review</button>}
          {b.canPublish && <button type="button" className="btn btn-primary" onClick={() => setSheet('publish')}>{b.stage === 'scheduled' ? 'Change the time' : 'Publish'}</button>}
          {b.canPublish && <button type="button" className="btn btn-secondary" onClick={() => setSheet('back')}>Send back</button>}
          {b.canTakeBack && <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => void act(() => rpc('blog_take_back', { p_blog_id: b.blogId }), b.stage === 'scheduled' ? 'Off the schedule and back in review.' : 'Back to a draft.')}>{b.stage === 'scheduled' ? 'Take off the schedule' : 'Take it back'}</button>}
          {b.canCorrect && <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => void act(() => rpc('blog_correct', { p_blog_id: b.blogId }), b.stage === 'taken_down' ? 'Open for changes.' : 'Open for a correction.')}>{b.stage === 'taken_down' ? 'Work on it again' : 'Correct it'}</button>}
          {b.canTakeDown && <button type="button" className="btn btn-text" onClick={() => setSheet('down')}>Take it down</button>}
          {b.canDrop && <button type="button" className="btn btn-text" onClick={() => setSheet('drop')}>{b.publishedAt ? 'Drop these changes' : 'Drop this draft'}</button>}
        </div>
      </div>
      {b.stage === 'review' && b.mine && !b.canPublish && <p className="subtle">It is with the Content Writing heads. You will hear in your Inbox.</p>}

      {editing ? <Write b={b} c={save.c} change={save.change} />
        : <section aria-label="Preview">
          <p className="field-hint">This is how it reads. The exact design comes with the new website.</p>
          <BlogRead c={save.c} by={b.byline} date={formatDate(b.publishedAt ?? b.publishAt ?? new Date().toISOString())} />
        </section>}
      {b.mine && b.stage !== 'taken_down' && <NameChoice b={b} busy={action.busy} act={act} />}
      {b.consentAt && <p className="subtle">People in the photos: agreement confirmed by {b.consentBy}, {formatDate(b.consentAt)}.{b.consentNote ? ` Kept in: ${b.consentNote}` : ''}</p>}
      {b.history.length > 0 && (
        <details className="blog-history"><summary>History</summary>
          <ul>{b.history.map((h, i) => <li key={i}><strong>{EVENTS[h.event] ?? h.event}</strong> <span className="subtle">{h.by ? `by ${h.by}, ` : ''}{when(h.at)}</span>{h.note && <span>{h.note}</span>}</li>)}</ul>
        </details>
      )}

      {sheet && (
        <Drawer label={SHEET[sheet]} onClose={close}>
          <button type="button" className="btn btn-secondary drawer-close" onClick={close}>Close<span className="visually-hidden"> the form</span></button>
          <h2>{SHEET[sheet]}</h2>
          <Notice notice={action.notice} />
          {sheet === 'send' && <SendForm b={b} c={save.c} busy={action.busy} onSend={(wrote, agreed) => void act(() => sendBlog(b.blogId, save.rev(), wrote, agreed), 'Sent for review.').then((ok) => { if (ok) close(); })} />}
          {sheet === 'publish' && <PublishForm b={b} c={save.c} busy={action.busy} onPublish={(at, agreed, note) => void act(() => rpc('blog_publish', { p_blog_id: b.blogId, p_rev: save.rev(), p_at: at, p_people_agreed: agreed, p_consent_note: note || null }),
            at ? `Scheduled for ${when(at)}.` : `Published.${LATER}`).then((ok) => { if (ok) close(); })} />}
          {(sheet === 'back' || sheet === 'down') && <NoteForm kind={sheet} busy={action.busy} onSend={(note) => void act(() => (sheet === 'back' ? rpc('blog_send_back', { p_blog_id: b.blogId, p_note: note }) : rpc('blog_take_down', { p_blog_id: b.blogId, p_reason: note })),
            sheet === 'back' ? 'Sent back to the writer.' : 'Taken down.').then((ok) => { if (ok) close(); })} />}
          {sheet === 'drop' && <>
            <p>{b.publishedAt ? 'Your changes go. The last published version stays.' : 'The draft leaves everyone’s list. Nobody can open it again from here.'}</p>
            <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => void (b.publishedAt ? act(() => rpc('blog_drop', { p_blog_id: b.blogId }), 'Changes dropped.').then((ok) => { if (ok) close(); })
              : action.run(async () => { await save.push(); await rpc('blog_drop', { p_blog_id: b.blogId }); onBack(); }, 'Draft dropped.'))}>Yes, drop it</button>
          </>}
        </Drawer>
      )}
    </div>
  );
}

const NAMES: { value: NameShown; label: string }[] = [{ value: 'none', label: 'Project Kitab' }, { value: 'first', label: 'My first name' }, { value: 'full', label: 'My full name' }];
function NameChoice({ b, busy, act }: { b: Blog; busy: boolean; act: (fn: () => Promise<unknown>, ok: string) => Promise<boolean> }) {
  const [shown, setShown] = useState(b.nameShown);
  return (
    <fieldset className="blog-name"><legend className="field-label">Name on the website</legend>
      <div className="blog-choices">{NAMES.map((n) => <label key={n.value} className="check"><input type="radio" name="name-shown" checked={shown === n.value} disabled={busy}
        onChange={() => { const was = shown; setShown(n.value); void act(() => rpc('blog_set_name', { p_blog_id: b.blogId, p_shown: n.value }), 'Name saved.').then((ok) => { if (!ok) setShown(was); }); }} /> {n.label}</label>)}</div>
      {b.live && <span className="field-hint">A change shows on the website straight away.</span>}
    </fieldset>
  );
}

/* ---- writing ---- */
const PEOPLE: { value: NonNullable<BlogContent['showsPeople']>; label: string }[] = [{ value: 'none', label: 'Nobody' }, { value: 'adults', label: 'Adults only' }, { value: 'children', label: 'Children' }];

function Write({ b, c, change }: { b: Blog; c: BlogContent; change: (p: Partial<BlogContent>) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [cover, setCover] = useState({ busy: false, say: '' });
  // The address follows the title until somebody writes their own.
  const [ownSlug, setOwnSlug] = useState(c.slug !== '' && c.slug !== slugFrom(c.title));
  const [sources, setSources] = useState(c.sources.length ? c.sources : [{ url: '', title: '' }]);
  useBlogPhotos([c.coverPath]);
  useEffect(() => { if (!b.slugFixed && !ownSlug && c.slug !== slugFrom(c.title)) change({ slug: slugFrom(c.title) }); }, [b.slugFixed, ownSlug, c.slug, c.title, change]);
  const src = photoUrl(c.coverPath);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setCover({ busy: true, say: '' });
    try { change({ coverPath: await uploadPhoto(b.blogId, f), coverAlt: '' }); setCover({ busy: false, say: 'Cover photo added. Describe it below.' }); }
    catch (e) { setCover({ busy: false, say: messageFor(e, 'The photo couldn’t be added.') }); }
  };
  const setSource = (i: number, part: Partial<{ url: string; title: string }>) => { const next = sources.map((s, j) => (j === i ? { ...s, ...part } : s)); setSources(next); change({ sources: next }); };
  return (
    <div className="blog-write">
      <Field label="Title"><input type="text" value={c.title} maxLength={120} onChange={(e) => change({ title: e.target.value })} /></Field>
      <Field label="Summary" hint={`Shown in the blog list, on Google and in WhatsApp previews. ${200 - c.summary.length} characters left.`}><textarea value={c.summary} maxLength={200} rows={2} onChange={(e) => change({ summary: e.target.value })} /></Field>

      <div className="blog-cover-field">
        <span className="field-label">Cover photo</span>
        {src && <img src={src} alt="" />}
        <div className="actions">
          <button type="button" className="btn btn-secondary" disabled={cover.busy} onClick={() => file.current?.click()}>{cover.busy ? 'Adding the photo' : c.coverPath ? 'Change the cover' : 'Add a cover photo'}</button>
          <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label="Cover photo" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void pick(f); }} />
        </div>
        <p className="blog-say" role="status">{cover.say}</p>
        {c.coverPath && <Field label="Describe the cover photo"><input type="text" value={c.coverAlt} maxLength={300} onChange={(e) => change({ coverAlt: e.target.value })} placeholder="What it shows, for people who can’t see it" /></Field>}
      </div>

      <BlogText blogId={b.blogId} start={c.body} onChange={(body) => change({ body })} />

      <fieldset><legend className="field-label">Who do the photos show?</legend>
        <div className="blog-choices">{PEOPLE.map((p) => <label key={p.value} className="check"><input type="radio" name="shows-people" checked={c.showsPeople === p.value} onChange={() => change({ showsPeople: p.value })} /> {p.label}</label>)}</div>
        {c.showsPeople === 'children' && <span className="field-hint">A head has to confirm the parents’ or guardians’ permission before it is published. Never give a child’s full name, school or exact location.</span>}
      </fieldset>

      <fieldset className="blog-sources"><legend className="field-label">Sources</legend>
        {sources.map((s, i) => (
          <div className="blog-source" key={i}>
            <Field label={`Link ${i + 1}`} hint={s.url && !isLink(s.url) ? 'Not saved yet: it needs a full web address that starts with https://.' : undefined}><input type="url" inputMode="url" value={s.url} maxLength={500} placeholder="https://" onChange={(e) => setSource(i, { url: e.target.value })} /></Field>
            <Field label="What it is"><input type="text" value={s.title} maxLength={160} onChange={(e) => setSource(i, { title: e.target.value })} /></Field>
          </div>))}
        {sources.length < 20 && <button type="button" className="btn btn-text" onClick={() => setSources([...sources, { url: '', title: '' }])}>Add another source</button>}
        <label className="check"><input type="checkbox" checked={c.ownExperience} onChange={(e) => change({ ownExperience: e.target.checked })} /> This is from my own experience</label>
        <label className="check"><input type="checkbox" checked={c.showSources} onChange={(e) => change({ showSources: e.target.checked })} /> Show the sources on the website</label>
      </fieldset>

      {b.slugFixed ? <p className="subtle">Web address: /blog/{b.slug}. It stays the same, so shared links keep working.</p>
        : <Field label="Web address" hint={c.slug && !isSlug(c.slug) ? 'Use 3 to 80 small letters, numbers and dashes.' : `The page will be at /blog/${c.slug || '…'}. It is fixed once published.`}>
          <input type="text" value={c.slug} maxLength={80} autoCapitalize="none" spellCheck={false} onChange={(e) => { setOwnSlug(e.target.value !== ''); change({ slug: e.target.value.toLowerCase().replace(/[\s_]+/g, '-') }); }} /></Field>}
    </div>
  );
}

/* ---- the forms ---- */
function SendForm({ b, c, busy, onSend }: { b: Blog; c: BlogContent; busy: boolean; onSend: (wrote: boolean, agreed: boolean) => void }) {
  const [wrote, setWrote] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const left = missing(c);
  if (left.length) return <><p>Before it can go, it still needs:</p><ul className="blog-left">{left.map((l) => <li key={l}>{l}</li>)}</ul></>;
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); onSend(wrote, agreed); }}>
      <p>A Content Writing head reads it, then publishes it or sends it back with a note.</p>
      <label className="check"><input type="checkbox" checked={wrote} onChange={(e) => setWrote(e.target.checked)} required /> {b.mine ? 'I wrote this myself.' : 'The writer wrote this themselves.'} AI helped with an outline at most.</label>
      {c.showsPeople === 'adults' && !b.consentAt && <label className="check"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} required /> The people in the photos agreed to be on the website.</label>}
      <button type="submit" className="btn btn-primary" disabled={busy}>Send for review</button>
    </form>
  );
}

function PublishForm({ b, c, busy, onPublish }: { b: Blog; c: BlogContent; busy: boolean; onPublish: (at: string | null, agreed: boolean, note: string) => void }) {
  const [later, setLater] = useState(b.stage === 'scheduled');
  const [at, setAt] = useState(() => (b.publishAt ? istInput(new Date(b.publishAt)) : `${istInput(new Date(Date.now() + 86_400_000)).slice(0, 10)}T10:00`));
  const [agreed, setAgreed] = useState(false);
  const [note, setNote] = useState(b.consentNote ?? '');
  const children = c.showsPeople === 'children';
  const left = missing(c);
  if (left.length) return <><p>Before it can be published, it still needs:</p><ul className="blog-left">{left.map((l) => <li key={l}>{l}</li>)}</ul></>;
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); onPublish(later ? fromIst(at) : null, agreed, note); }}>
      <fieldset><legend className="field-label">When</legend>
        <div className="blog-choices">
          <label className="check"><input type="radio" name="when" checked={!later} onChange={() => setLater(false)} /> Now</label>
          <label className="check"><input type="radio" name="when" checked={later} onChange={() => setLater(true)} /> At a set time</label>
        </div>
      </fieldset>
      {later && <Field label="Date and time" hint="India time. It goes out within 5 minutes of this."><input type="datetime-local" value={at} min={istInput(new Date())} onChange={(e) => setAt(e.target.value)} required /></Field>}
      {children && <>
        <label className="check"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} required /> A parent or guardian gave permission for every child in the photos, and the blog gives no child’s full name, school or exact location.</label>
        <Field label="Where the permission is kept"><input type="text" value={note} onChange={(e) => setNote(e.target.value)} minLength={4} maxLength={300} required placeholder="For example, the folder in the shared drive" /></Field>
      </>}
      {c.showsPeople === 'adults' && !b.consentAt && <label className="check"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} required /> The people in the photos agreed to be on the website.</label>}
      <button type="submit" className="btn btn-primary" disabled={busy}>{later ? 'Schedule it' : 'Publish now'}</button>
    </form>
  );
}

function NoteForm({ kind, busy, onSend }: { kind: 'back' | 'down'; busy: boolean; onSend: (note: string) => void }) {
  const [note, setNote] = useState('');
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); onSend(note); }}>
      {kind === 'down' && <p>It leaves the website within about 5 minutes. Google can take longer to forget it.</p>}
      <Field label={kind === 'back' ? 'What needs to change?' : 'Why?'} hint="The writer sees this."><textarea value={note} onChange={(e) => setNote(e.target.value)} minLength={4} maxLength={500} rows={4} required autoFocus /></Field>
      <button type="submit" className="btn btn-primary" disabled={busy}>{kind === 'back' ? 'Send it back' : 'Take it down'}</button>
    </form>
  );
}
