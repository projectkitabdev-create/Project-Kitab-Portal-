import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useProfile, useSession, type Profile } from '../lib/session';
import { formatDate, humanize, rows, rpc, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { departmentColour } from '../lib/departmentColours';
import { firstName } from '../lib/labels';
import { reducedMotion } from '../lib/motion';
import { Notice, PageHeader, ViewSwitch } from '../components/Ui';
import { ErrorState, SkeletonList } from '../components/States';

export type Template = { template_id: string; scope_type: string; scope_id: string; title: string; description: string; version: number };
type Item = { template_id: string; item_id: string; title: string; description: string; required: boolean; estimated_minutes: number; sort_order: number };
type Run = { status: string; review_status: string; member_completed_at: string | null; review_note: string | null; reopen_reason: string | null };
type Page = { kind: 'cover' } | { kind: 'item'; t: Template; i: Item } | { kind: 'end' };
type View = 'book' | 'list';

const VIEW_KEY = 'pk-onboarding-view';
const HOLD_MS = 700;

/** Same rule as app.member_onboarding_templates: which templates apply to this member. */
export function applies(t: Pick<Template, 'scope_type' | 'scope_id'>, p: Profile): boolean {
  switch (t.scope_type) {
    case 'organisation': return true;
    case 'department': return p.departments.includes(t.scope_id);
    case 'tier': return p.member.memberType === 'regular_member' && p.member.tier === t.scope_id;
    case 'role': return t.scope_id !== 'regular_member' && p.roles.some((r) => r.roleCode === t.scope_id);
    default: return false;
  }
}

const key = (templateId: string, itemId: string) => `${templateId}/${itemId}`;

/**
 * Onboarding as "Your First Chapter": a book with one page per induction step and a Kitab
 * Passport that fills with a stamp for each required step. Stamping is the same server call
 * as ticking a box (api.set_onboarding_item); the last stamp sends the induction to HR.
 * A plain checklist view sits beside it for anyone who prefers a list.
 */
export function OnboardingPage() {
  const profile = useProfile();
  const { can } = useSession();
  const { byId } = useDepartments();
  const me = profile.member.memberId;
  const { data, error, loading, reload } = useLoad(async () => {
    const [templates, items, done, runs] = await Promise.all([
      rows<Template>(supabase.from('onboarding_templates').select('template_id, scope_type, scope_id, title, description, version').eq('status', 'published')),
      rows<Item>(supabase.from('onboarding_template_items').select('template_id, item_id, title, description, required, estimated_minutes, sort_order').order('sort_order')),
      rows<{ template_id: string; item_id: string; completed_at: string | null }>(supabase.from('onboarding_item_completions').select('template_id, item_id, completed_at').eq('member_id', me)),
      rows<Run>(supabase.from('onboarding_runs').select('status, review_status, member_completed_at, review_note, reopen_reason').eq('member_id', me))
    ]);
    return { templates, items, done, run: runs[0] ?? null };
  }, [me]);
  const action = useAction(reload);
  const [view, setView] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'book'));
  // Every tap answers: switch if needed, then bring the chosen view into sight (on a phone the
  // book starts below the fold, so tapping the already-selected "Book" must still do something).
  const chooseView = (v: View) => {
    setView(v); localStorage.setItem(VIEW_KEY, v);
    window.setTimeout(() => document.getElementById('onboarding-view')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }), 0);
  };

  if (error && !data) return <div className="page"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  if (loading && !data) return <div className="page"><SkeletonList label="Loading your induction" /></div>;

  // Organisation chapters first, then department, tier and role chapters.
  const order = ['organisation', 'department', 'tier', 'role'];
  const mine = data!.templates.filter((t) => applies(t, profile))
    .sort((a, b) => order.indexOf(a.scope_type) - order.indexOf(b.scope_type) || a.title.localeCompare(b.title));
  const doneAt = new Map(data!.done.map((d) => [key(d.template_id, d.item_id), d.completed_at]));
  const itemsOf = (t: Template) => data!.items.filter((i) => i.template_id === t.template_id);
  const required = mine.flatMap((t) => itemsOf(t).filter((i) => i.required).map((i) => ({ t, i })));
  const completed = required.filter(({ t, i }) => doneAt.has(key(t.template_id, i.item_id))).length;
  const run = data!.run;
  const locked = run?.review_status === 'approved' || run?.status === 'completed';
  const editable = can('onboarding.complete.self') && !locked;
  const minutesLeft = required.filter(({ t, i }) => !doneAt.has(key(t.template_id, i.item_id))).reduce((sum, { i }) => sum + i.estimated_minutes, 0);
  const reviewText = !run ? 'Not started' : run.review_status === 'approved' ? 'Approved'
    : run.review_status === 'pending_hr_or_department_review' ? 'With HR' : run.reopen_reason ? 'Reopened' : run.review_status === 'changes_requested' ? 'Changes asked' : 'In progress';

  const colourOf = (t: Template) => (t.scope_type === 'department' ? departmentColour(byId, t.scope_id) : null);
  const scopeText = (t: Template) => t.scope_type === 'department' ? `Department · ${departmentName(byId, t.scope_id)}`
    : t.scope_type === 'organisation' ? 'Everyone' : `${humanize(t.scope_type)} · ${humanize(t.scope_id)}`;
  const setItem = (t: Template, i: Item, value: boolean) => action.run(
    () => rpc('set_onboarding_item', { p_template_id: t.template_id, p_item_id: i.item_id, p_completed: value }),
    value ? (completed + 1 === required.length ? 'Last stamp collected. Your induction has gone to HR for review.' : 'Stamped.') : 'Stamp removed.');

  return (
    <div className="page">
      <PageHeader eyebrow="Onboarding" title="Your First Chapter"
        lead="Every member starts here. Read each page and collect a stamp for every required step. When your passport is full, HR reviews your induction." />
      {mine.length > 0 && (
        <ViewSwitch label="How to show your induction" value={view} onChange={chooseView}
          options={[{ value: 'book', label: 'Book' }, { value: 'list', label: 'Checklist' }]} />
      )}
      <Notice notice={action.notice} />
      <div id="onboarding-view" className="onboarding-view">
      {mine.length === 0 ? (
        <UnwrittenBook canPublish={can('hr.members.manage')} />
      ) : view === 'book' ? (
        <Book key="book" name={firstName(profile.member.displayName)} chapters={mine} itemsOf={itemsOf} doneAt={doneAt}
          required={required} completed={completed} run={run} locked={locked} editable={editable} busy={action.busy}
          colourOf={colourOf} scopeText={scopeText} setItem={setItem} />
      ) : (
        <>
          <section className="stats stats-3" aria-label="Your progress">
            <div className="stat">
              <span className="stat-label">Required steps done</span>
              <span className="stat-n">{completed} of {required.length}</span>
              <progress className="progress" max={Math.max(required.length, 1)} value={completed} aria-label="Required steps done" />
            </div>
            <div className="stat">
              <span className="stat-label">Time left</span>
              <span className="stat-n">{minutesLeft ? `${minutesLeft} min` : 'None'}</span>
              <span className="stat-hint">{minutesLeft ? 'Roughly, for the required steps' : 'Every required step is done'}</span>
            </div>
            <div className={`stat${run?.review_status === 'changes_requested' || run?.reopen_reason ? ' is-alert' : ''}`}>
              <span className="stat-label">Review</span>
              <span className="stat-n">{reviewText}</span>
              <span className="stat-hint">{run?.member_completed_at ? `Finished ${formatDate(run.member_completed_at)}` : 'HR reviews once every stamp is in'}</span>
            </div>
          </section>
          {run && (run.reopen_reason || run.review_note) && <section className="card"><RunStatus run={run} /></section>}
          {mine.map((t) => (
            <section key={t.template_id} className="card" aria-labelledby={`tpl-${t.template_id}`}>
              <h2 id={`tpl-${t.template_id}`}>{t.title}</h2>
              <p className="muted">{scopeText(t)} · version {t.version}</p>
              {t.description && <p>{t.description}</p>}
              <ul className="checklist">
                {itemsOf(t).map((i) => (
                  <li key={i.item_id}>
                    <label className="check-row">
                      <input type="checkbox" checked={doneAt.has(key(t.template_id, i.item_id))} disabled={!editable || !i.required || action.busy}
                        onChange={(e) => void setItem(t, i, e.target.checked)} />
                      <span>
                        <strong>{i.title}</strong>
                        <span className="muted"> · about {i.estimated_minutes} min{i.required ? '' : ' · optional'}</span>
                        <br />{i.description}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
      </div>
    </div>
  );
}

/** Shown until HR publishes the first onboarding template: a closed book, not a dead end. */
function UnwrittenBook({ canPublish }: { canPublish: boolean }) {
  return (
    <section className="book book-unwritten" aria-labelledby="book-page-heading">
      <div className="book-spine" aria-hidden="true" />
      <div className="book-page">
        <div className="book-cover">
          <img className="book-emblem" src="/brand/emblem.png" alt="" width="88" height="88" />
          <h2 id="book-page-heading" className="book-title">Your First Chapter is still being written</h2>
          <p className="book-kicker tagline" lang="hi-Latn">har haath mein kitab</p>
          {canPublish ? (
            <>
              <p className="book-lead">No induction pages have been published yet. Publish an onboarding template and every member it applies to gets these pages, one per step.</p>
              <Link className="btn btn-primary" to="/administration">Write the first pages</Link>
              <p className="book-note">Under Administration, open “Publish an onboarding template”.</p>
            </>
          ) : (
            <p className="book-lead">HR hasn’t published the induction pages yet. When they do, your book opens here, one page per step. Check back soon.</p>
          )}
        </div>
      </div>
    </section>
  );
}

function RunStatus({ run }: { run: Run | null }) {
  if (!run) return null;
  return (
    <>
      <p className="muted">Status: {humanize(run.status)} · Review: {humanize(run.review_status)}
        {run.member_completed_at && ` · completed ${formatDate(run.member_completed_at)}`}</p>
      {run.reopen_reason && <p className="quote"><strong>Reopened:</strong> {run.reopen_reason}</p>}
      {run.review_note && <p className="quote"><strong>Reviewer note:</strong> {run.review_note}</p>}
    </>
  );
}

type BookProps = {
  name: string; chapters: Template[]; itemsOf: (t: Template) => Item[]; doneAt: Map<string, string | null>;
  required: { t: Template; i: Item }[]; completed: number; run: Run | null; locked: boolean; editable: boolean; busy: boolean;
  colourOf: (t: Template) => string | null; scopeText: (t: Template) => string;
  setItem: (t: Template, i: Item, value: boolean) => Promise<boolean>;
};

function Book(props: BookProps) {
  const { name, chapters, itemsOf, doneAt, required, completed, run, locked, editable, busy, colourOf, scopeText, setItem } = props;
  const pages: Page[] = [{ kind: 'cover' }, ...chapters.flatMap((t) => itemsOf(t).map((i) => ({ kind: 'item' as const, t, i }))), { kind: 'end' }];
  const indexOf = (t: Template, i: Item) => pages.findIndex((p) => p.kind === 'item' && p.t.template_id === t.template_id && p.i.item_id === i.item_id);
  const isDone = (t: Template, i: Item) => doneAt.has(key(t.template_id, i.item_id));

  // Open where the member left off: the cover if nothing is stamped, the end if everything is.
  const [page, setPage] = useState(() => {
    if (completed === 0) return 0;
    const next = required.find(({ t, i }) => !isDone(t, i));
    return next ? indexOf(next.t, next.i) : pages.length - 1;
  });
  const [dir, setDir] = useState<'fwd' | 'back'>('fwd');
  const [fresh, setFresh] = useState<string | null>(null);
  const current = pages[Math.min(page, pages.length - 1)];

  const go = useCallback((to: number) => {
    const target = Math.max(0, Math.min(pages.length - 1, to));
    setPage((from) => { setDir(target >= from ? 'fwd' : 'back'); return target; });
  }, [pages.length]);

  // Arrow keys turn pages while focus is inside the book (not while typing anywhere).
  const bookRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = bookRef.current; if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); go(page + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(page - 1); }
    };
    el.addEventListener('keydown', onKey); return () => el.removeEventListener('keydown', onKey);
  }, [go, page]);

  // Swipe to turn on touch screens; ignored when the gesture starts on a button.
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.pointerType === 'mouse' || (e.target as Element).closest('button, a')) return;
    swipe.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: ReactPointerEvent) => {
    const s = swipe.current; swipe.current = null; if (!s) return;
    const dx = e.clientX - s.x; const dy = e.clientY - s.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(page + (dx < 0 ? 1 : -1));
  };

  const stamp = async (t: Template, i: Item) => {
    const ok = await setItem(t, i, true);
    if (!ok) return;
    setFresh(key(t.template_id, i.item_id));
    const here = indexOf(t, i);
    window.setTimeout(() => setPage((p) => { if (p !== here) return p; setDir('fwd'); return p + 1; }), reducedMotion() ? 0 : 900);
  };

  const pageColour = current.kind === 'item' ? colourOf(current.t) : null;
  const pageLabel = current.kind === 'cover' ? 'Cover' : current.kind === 'end' ? 'The last page' : current.i.title;

  return (
    <>
      <Passport required={required} isDone={isDone} colourOf={colourOf} completed={completed} run={run}
        onOpen={(t, i) => go(indexOf(t, i))} />

      <section ref={bookRef} className="book" aria-roledescription="book" aria-labelledby="book-page-heading"
        style={pageColour ? ({ '--c': pageColour } as CSSProperties) : undefined} data-dept={pageColour ? '' : undefined}
        onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={() => { swipe.current = null; }}>
        <p className="visually-hidden" aria-live="polite">Page {page + 1} of {pages.length}: {pageLabel}</p>
        <div className="book-spine" aria-hidden="true" />
        <div key={page} className="book-page" data-dir={dir}>
          {current.kind === 'cover' && (
            <div className="book-cover">
              <img className="book-emblem" src="/brand/emblem.png" alt="" width="88" height="88" />
              <h2 id="book-page-heading" className="book-title">{name}’s First Chapter</h2>
              <p className="book-kicker tagline" lang="hi-Latn">har haath mein kitab</p>
              <p className="book-lead">Your induction, one page at a time. {required.length} {required.length === 1 ? 'stamp' : 'stamps'} to collect.</p>
              <h3 className="book-toc-title">Contents</h3>
              <ol className="book-toc">
                {chapters.map((t) => {
                  const first = itemsOf(t)[0];
                  const c = colourOf(t);
                  return (
                    <li key={t.template_id}>
                      <button type="button" className="toc-link" disabled={!first} onClick={() => first && go(indexOf(t, first))}
                        style={c ? ({ '--c': c } as CSSProperties) : undefined}>
                        <span className="toc-dot" aria-hidden="true" />
                        <span><strong>{t.title}</strong><small>{scopeText(t)} · {itemsOf(t).length} {itemsOf(t).length === 1 ? 'page' : 'pages'}</small></span>
                      </button>
                    </li>
                  );
                })}
              </ol>
              <button type="button" className="btn btn-primary" onClick={() => go(1)}>Open the book</button>
            </div>
          )}

          {current.kind === 'item' && (() => {
            const { t, i } = current; const done = isDone(t, i); const k = key(t.template_id, i.item_id);
            return (
              <article className="book-leaf">
                <p className="book-chapter">{t.title} <span>· {scopeText(t)}</span></p>
                <h2 id="book-page-heading" className="book-heading">{i.title}</h2>
                <p className="book-meta">About {i.estimated_minutes} {i.estimated_minutes === 1 ? 'minute' : 'minutes'}{i.required ? '' : ' · optional'}</p>
                {i.description && <p className="book-text">{i.description}</p>}
                <div className="book-seal-area">
                  {!i.required ? (
                    <p className="book-note">Optional reading. No stamp needed.</p>
                  ) : done ? (
                    <div className="stamped">
                      <StampMark fresh={fresh === k} />
                      <div>
                        <p className="stamped-title">Stamped{doneAt.get(k) ? ` on ${formatDate(doneAt.get(k))}` : ''}</p>
                        {editable && <button type="button" className="btn btn-text" disabled={busy} onClick={() => void setItem(t, i, false)}>Remove stamp</button>}
                      </div>
                    </div>
                  ) : editable ? (
                    <Seal disabled={busy} onDone={() => void stamp(t, i)} />
                  ) : (
                    <p className="book-note">{locked ? 'Your induction is approved, so this book is closed.' : 'You can’t stamp steps with your current access.'}</p>
                  )}
                </div>
              </article>
            );
          })()}

          {current.kind === 'end' && (
            <EndPage required={required} isDone={isDone} completed={completed} run={run} onOpen={(t, i) => go(indexOf(t, i))} />
          )}
        </div>

        <nav className="book-nav" aria-label="Turn pages">
          <button type="button" className="btn btn-secondary" disabled={page === 0} onClick={() => go(page - 1)}>
            <span aria-hidden="true">←</span> Back
          </button>
          <span className="book-folio">Page {page + 1} of {pages.length}</span>
          <button type="button" className="btn btn-secondary" disabled={page === pages.length - 1} onClick={() => go(page + 1)}>
            Next <span aria-hidden="true">→</span>
          </button>
        </nav>
      </section>
    </>
  );
}

function Passport({ required, isDone, colourOf, completed, run, onOpen }: {
  required: { t: Template; i: Item }[]; isDone: (t: Template, i: Item) => boolean; colourOf: (t: Template) => string | null;
  completed: number; run: Run | null; onOpen: (t: Template, i: Item) => void;
}) {
  return (
    <section className="card passport" aria-labelledby="passport-heading">
      <div className="passport-head">
        <h2 id="passport-heading">Kitab Passport</h2>
        <p className="passport-count"><strong>{completed}</strong> of {required.length} stamps</p>
      </div>
      <ol className="stamp-slots">
        {required.map(({ t, i }, n) => {
          const done = isDone(t, i); const c = colourOf(t);
          return (
            <li key={key(t.template_id, i.item_id)}>
              <button type="button" className={`stamp-slot${done ? ' is-done' : ''}`} onClick={() => onOpen(t, i)}
                style={c ? ({ '--c': c } as CSSProperties) : undefined}
                aria-label={`${i.title}: ${done ? 'stamped' : 'not stamped yet'}. Go to this page.`} title={i.title}>
                {done ? <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  : <span aria-hidden="true">{n + 1}</span>}
              </button>
            </li>
          );
        })}
      </ol>
      <RunStatus run={run} />
    </section>
  );
}

function EndPage({ required, isDone, completed, run, onOpen }: {
  required: { t: Template; i: Item }[]; isDone: (t: Template, i: Item) => boolean; completed: number; run: Run | null;
  onOpen: (t: Template, i: Item) => void;
}) {
  const missing = required.filter(({ t, i }) => !isDone(t, i));
  const review = run?.review_status;
  let title = `${missing.length} ${missing.length === 1 ? 'stamp' : 'stamps'} to go`;
  let text = 'Finish these pages and your induction goes to HR for review automatically.';
  if (missing.length === 0 && required.length > 0) {
    if (review === 'approved' || run?.status === 'completed') { title = 'Welcome to Project Kitab'; text = 'HR has approved your induction. Your first chapter is complete.'; }
    else if (review === 'changes_requested') { title = 'HR asked for a few changes'; text = 'Read the reviewer’s note on your passport above, then update the steps they mention.'; }
    else { title = 'Chapter one, complete'; text = 'Every stamp is collected. HR is reviewing your induction and you’ll hear back in your Inbox.'; }
  }
  return (
    <div className="book-end">
      <h2 id="book-page-heading" className="book-title">{title}</h2>
      <p className="book-kicker">The last page</p>
      <p className="book-lead">{text}</p>
      {missing.length > 0 && (
        <ul className="end-missing">
          {missing.map(({ t, i }) => (
            <li key={key(t.template_id, i.item_id)}>
              <button type="button" className="btn btn-secondary" onClick={() => onOpen(t, i)}>{i.title}</button>
            </li>
          ))}
        </ul>
      )}
      {completed > 0 && missing.length === 0 && <StampMark fresh={false} big />}
    </div>
  );
}

function StampMark({ fresh, big }: { fresh: boolean; big?: boolean }) {
  return (
    <span className={`stamp-mark${fresh ? ' is-fresh' : ''}${big ? ' is-big' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="44" fill="none" stroke="currentColor" strokeWidth="4" />
        <circle cx="50" cy="50" r="36" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 4" />
        <path d="M32 51l11 11 25-25" fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/**
 * Press and hold to stamp: the ring fills over 0.7 s, letting go early springs it back.
 * Keyboard users press Enter or Space once; with reduced motion a plain click stamps.
 */
function Seal({ disabled, onDone }: { disabled: boolean; onDone: () => void }) {
  const [progress, setProgress] = useState(0);
  const holding = useRef<number | null>(null);
  const frame = useRef(0);
  const doneRef = useRef(false);
  const instant = reducedMotion();

  const stop = useCallback((complete = false) => {
    cancelAnimationFrame(frame.current); holding.current = null;
    if (!complete) setProgress(0);
  }, []);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const finish = () => {
    if (doneRef.current) return;
    doneRef.current = true; stop(true); setProgress(1);
    if (navigator.vibrate) try { navigator.vibrate(18); } catch { /* not supported */ }
    onDone();
    window.setTimeout(() => { doneRef.current = false; setProgress(0); }, 1200);
  };
  const tick = (now: number) => {
    if (holding.current === null) return;
    const p = Math.min(1, (now - holding.current) / HOLD_MS);
    setProgress(p);
    if (p >= 1) finish(); else frame.current = requestAnimationFrame(tick);
  };
  const down = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (disabled || instant || e.button !== 0) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    holding.current = performance.now();
    frame.current = requestAnimationFrame(tick);
  };

  const r = 42; const circ = 2 * Math.PI * r;
  return (
    <div className="seal-wrap">
      <button type="button" className="seal" disabled={disabled}
        onPointerDown={down} onPointerUp={() => holding.current !== null && stop()} onPointerCancel={() => stop()}
        onClick={(e) => { if (e.detail === 0 || instant) finish(); }}
        onContextMenu={(e) => e.preventDefault()}
        aria-describedby="seal-hint">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle className="seal-track" cx="50" cy="50" r={r} />
          <circle className="seal-fill" cx="50" cy="50" r={r} strokeDasharray={circ} strokeDashoffset={circ * (1 - progress)} />
        </svg>
        <span className="seal-label">{progress >= 1 ? 'Stamped' : 'Hold to stamp'}</span>
      </button>
      <p id="seal-hint" className="seal-hint">{instant ? 'Select to stamp this step as done.' : 'Press and hold until the ring closes, or press Enter.'}</p>
    </div>
  );
}
