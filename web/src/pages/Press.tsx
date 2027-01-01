import { useState } from 'react';
import { formatDate, rpc, useAction, useLoad } from '../lib/data';
import { istToday } from '../lib/kpis';
import { Field, Notice, PageHeader, Status, ViewSwitch } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones } from '../components/Skeleton';
import { Drawer } from '../components/Drawer';
import { DriveLink } from '../components/DriveLink';
import { NEWS_SEARCHES } from '../lib/outreach';
import '../styles/outreach.css';

/**
 * Press releases and the media coverage log (migration 9200, docs/departments/partner-register.md):
 * PR drafts -> Content Writing edits and fact-checks -> the Council approves -> PR distributes ->
 * coverage is logged and shared with Social Media. Social Media sees the coverage log only.
 */
type Release = {
  releaseId: string; title: string; summary: string; draftLink: string; partnerId: string | null; partnerName: string | null;
  status: 'draft' | 'editing' | 'approval' | 'approved' | 'distributed' | 'withdrawn';
  authorId: string; authorName: string; editorName: string | null; editedAt: string | null; approverName: string | null;
  decidedAt: string | null; lastNote: string | null; lastNoteBy: string | null; distributedOn: string | null;
  distributedNote: string | null; updatedAt: string; canSteer: boolean; canEdit: boolean; canDecide: boolean;
};
type Coverage = {
  coverageId: string; outlet: string; publishedOn: string; link: string; tone: 'positive' | 'neutral' | 'negative';
  releaseId: string | null; releaseTitle: string | null; partnerName: string | null; note: string | null; loggedByName: string;
  canRemove: boolean;
};
type Board = { canWrite: boolean; canEdit: boolean; canApprove: boolean; releases: Release[]; coverage: Coverage[] };
type View = 'releases' | 'coverage';
type Sheet = { kind: 'write'; release: Release | null } | { kind: 'note'; release: Release; step: 'edit' | 'decide' | 'withdraw' }
  | { kind: 'distribute'; release: Release } | { kind: 'coverage' } | null;

const STEPS: { key: Release['status']; label: string }[] = [
  { key: 'draft', label: 'Draft' }, { key: 'editing', label: 'Content Writing' }, { key: 'approval', label: 'Council' },
  { key: 'approved', label: 'Approved' }, { key: 'distributed', label: 'Distributed' }
];
const STATUS_WORD: Record<Release['status'], string> = {
  draft: 'draft', editing: 'in_review', approval: 'pending_approval', approved: 'approved', distributed: 'dispatched', withdrawn: 'withdrawn'
};
const TONES: Record<Coverage['tone'], string> = { positive: 'Positive', neutral: 'Neutral', negative: 'Negative' };

export function PressPage() {
  const board = useLoad(() => rpc<Board>('press_board'), []);
  const action = useAction(async () => { await board.reload(); });
  const [sheet, setSheet] = useState<Sheet>(null);
  const data = board.data;
  const releases = data?.releases ?? [];
  const coverage = data?.coverage ?? [];
  const readsReleases = Boolean(data && (data.canWrite || data.canEdit || data.canApprove || releases.length > 0));
  const [picked, setPicked] = useState<View | null>(null);
  const view: View = picked ?? (readsReleases ? 'releases' : 'coverage');
  const live = releases.filter((r) => r.status !== 'withdrawn' && r.status !== 'distributed');
  const month = istToday().slice(0, 7);
  const close = () => setSheet(null);

  return (
    <div className="page page-wide box press">
      <PageHeader title="Press"
        action={data?.canWrite ? (
          <button type="button" className="btn btn-primary" onClick={() => setSheet(view === 'coverage' ? { kind: 'coverage' } : { kind: 'write', release: null })}>
            {view === 'coverage' ? 'Log coverage' : 'Write a release'}
          </button>) : undefined}
        lead="Every release goes from PR to Content Writing for editing and fact-checking, then to the Council for approval, before it goes out. Coverage is logged here and shared with Social Media." />
      {!sheet && <Notice notice={action.notice} />}

      {board.error && !data ? <ErrorState message={board.error} onRetry={() => void board.reload()} />
        : !data ? <PageBones label="Loading press releases" />
        : (
          <>
            <section className="stats" aria-label="Summary">
              {readsReleases && <>
                <Stat label="With Content Writing" n={releases.filter((r) => r.status === 'editing').length} hint="Being edited and fact-checked" />
                <Stat label="Waiting for the Council" n={releases.filter((r) => r.status === 'approval').length} hint="Edited, not yet approved" />
                <Stat label="Approved, not out yet" n={releases.filter((r) => r.status === 'approved').length} hint="Ready to distribute" />
              </>}
              <Stat label="Coverage this month" n={coverage.filter((c) => c.publishedOn.startsWith(month)).length} hint="Pieces logged" />
            </section>
            {readsReleases && (
              <ViewSwitch label="Show" value={view} onChange={setPicked} options={[
                { value: 'releases', label: `Releases${live.length ? ` (${live.length})` : ''}` },
                { value: 'coverage', label: 'Coverage log' }]} />
            )}

            {view === 'releases' && (releases.length === 0
              ? <EmptyState title="No press releases yet">{data.canWrite ? 'Write the first one with the button above.' : 'Releases show here once PR writes one.'}</EmptyState>
              : <div className="press-list">{releases.map((r) => <ReleaseCard key={r.releaseId} r={r} action={action} setSheet={setSheet} />)}</div>)}

            {view === 'coverage' && data.canWrite && (
              <p className="news-look">Look for new stories about us: {NEWS_SEARCHES.map((n, i) => <span key={n.url}>{i > 0 && ', '}<a href={n.url} target="_blank" rel="noopener noreferrer">{n.label}</a></span>)}. Log what you find.</p>
            )}
            {view === 'coverage' && (coverage.length === 0
              ? <EmptyState title="No coverage logged yet">{data.canWrite ? 'Log a story, a mention or an interview with the button above.' : 'Stories about Project Kitab show here once PR logs them.'}</EmptyState>
              : <ul className="coverage-list" aria-label="Coverage log">{coverage.map((c) => <CoverageRow key={c.coverageId} c={c} action={action} />)}</ul>)}
          </>
        )}

      {sheet && (
        <Drawer label={sheet.kind === 'write' ? (sheet.release ? 'Change the draft' : 'Write a release') : sheet.kind === 'coverage' ? 'Log coverage'
          : sheet.kind === 'distribute' ? 'Mark distributed' : sheet.step === 'withdraw' ? 'Withdraw the release' : 'Send it back'} onClose={close}>
          <button type="button" className="btn btn-secondary drawer-close" onClick={close}>Close<span className="visually-hidden"> the form</span></button>
          <Notice notice={action.notice} />
          {sheet.kind === 'write' && <WriteForm release={sheet.release} action={action} onDone={close} />}
          {sheet.kind === 'note' && <NoteForm release={sheet.release} step={sheet.step} action={action} onDone={close} />}
          {sheet.kind === 'distribute' && <DistributeForm release={sheet.release} action={action} onDone={close} />}
          {sheet.kind === 'coverage' && <CoverageForm releases={releases.filter((r) => r.status === 'distributed')} action={action} onDone={close} />}
        </Drawer>
      )}
    </div>
  );
}

function Stat({ label, n, hint }: { label: string; n: number; hint: string }) {
  return <div className="stat"><span className="stat-label">{label}</span><span className="stat-n">{n}</span><span className="stat-hint">{hint}</span></div>;
}

function StageTrack({ status }: { status: Release['status'] }) {
  const at = STEPS.findIndex((s) => s.key === status);
  return (
    <ol className="press-track" aria-label="Stage">
      {STEPS.map((s, i) => (
        <li key={s.key} className={status === 'withdrawn' ? '' : i < at ? 'is-done' : i === at ? 'is-now' : ''}
          aria-current={i === at ? 'step' : undefined}>{s.label}</li>
      ))}
    </ol>
  );
}

function ReleaseCard({ r, action, setSheet }: { r: Release; action: ReturnType<typeof useAction>; setSheet: (s: Sheet) => void }) {
  const run = (fn: () => Promise<unknown>, ok: string) => void action.run(fn, ok);
  return (
    <article className="card press-card" aria-label={r.title}>
      <div className="card-header">
        <h2>{r.title}</h2>
        <Status value={STATUS_WORD[r.status]} />
      </div>
      <StageTrack status={r.status} />
      <p>{r.summary}</p>
      <p className="subtle">
        By {r.authorName}{r.partnerName ? ` · about ${r.partnerName}` : ''}
        {r.editorName && r.status !== 'draft' ? ` · edited by ${r.editorName}` : ''}
        {r.approverName && (r.status === 'approved' || r.status === 'distributed') ? ` · approved by ${r.approverName}` : ''}
        {r.distributedOn ? ` · out on ${formatDate(r.distributedOn)}` : ''}
      </p>
      <p><DriveLink url={r.draftLink} label="Open the draft" /></p>
      {r.lastNote && r.status !== 'distributed' && <p className="press-note"><strong>{r.lastNoteBy ?? 'Note'}:</strong> {r.lastNote}</p>}
      <div className="press-actions">
        {r.canSteer && r.status === 'draft' && <>
          <button type="button" className="btn btn-primary" disabled={action.busy}
            onClick={() => run(() => rpc('send_press_release_for_editing', { p_release_id: r.releaseId }), 'Sent to Content Writing.')}>Send for editing</button>
          <button type="button" className="btn btn-secondary" onClick={() => setSheet({ kind: 'write', release: r })}>Change the draft</button>
        </>}
        {r.canEdit && <>
          <button type="button" className="btn btn-primary" disabled={action.busy}
            onClick={() => run(() => rpc('edit_press_release', { p_release_id: r.releaseId, p_pass: true }), 'Passed to the Council.')}>Pass to the Council</button>
          <button type="button" className="btn btn-secondary" onClick={() => setSheet({ kind: 'note', release: r, step: 'edit' })}>Send back to PR</button>
        </>}
        {r.canDecide && <>
          <button type="button" className="btn btn-primary" disabled={action.busy}
            onClick={() => run(() => rpc('decide_press_release', { p_release_id: r.releaseId, p_approve: true }), 'Approved.')}>Approve</button>
          <button type="button" className="btn btn-secondary" onClick={() => setSheet({ kind: 'note', release: r, step: 'decide' })}>Send back</button>
        </>}
        {r.canSteer && r.status === 'approved' &&
          <button type="button" className="btn btn-primary" onClick={() => setSheet({ kind: 'distribute', release: r })}>Mark distributed</button>}
        {r.canSteer && ['draft', 'editing', 'approval', 'approved'].includes(r.status) &&
          <button type="button" className="btn btn-text" onClick={() => setSheet({ kind: 'note', release: r, step: 'withdraw' })}>Withdraw</button>}
      </div>
    </article>
  );
}

function WriteForm({ release, action, onDone }: { release: Release | null; action: ReturnType<typeof useAction>; onDone: () => void }) {
  const [title, setTitle] = useState(release?.title ?? '');
  const [summary, setSummary] = useState(release?.summary ?? '');
  const [link, setLink] = useState(release?.draftLink ?? '');
  const [partner, setPartner] = useState(release?.partnerId ?? '');
  const partners = useLoad(() => rpc<{ partner_id: string; name: string; closed: boolean }[]>('partner_board').catch(() => []), []);
  return (
    <form className="form" onSubmit={(e) => {
      e.preventDefault();
      void action.run(() => rpc('save_press_release', { p_release_id: release?.releaseId ?? null, p_title: title, p_summary: summary,
        p_draft_link: link, p_partner_id: partner || null }), release ? 'Draft saved.' : 'Draft added. Send it for editing when it is ready.').then((ok) => { if (ok) onDone(); });
    }}>
      <Field label="Headline"><input type="text" value={title} onChange={(e) => setTitle(e.target.value)} minLength={4} maxLength={160} required /></Field>
      <Field label="What it announces" hint="Two or three sentences for the editors and the Council.">
        <textarea value={summary} onChange={(e) => setSummary(e.target.value)} minLength={10} maxLength={600} rows={4} required />
      </Field>
      <Field label="Link to the draft" hint="A Google Doc in the shared drive that Content Writing can edit.">
        <input type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/…" required />
      </Field>
      <Field label="Partner it is about (optional)">
        <select value={partner} onChange={(e) => setPartner(e.target.value)}>
          <option value="">None</option>
          {(partners.data ?? []).filter((p) => !p.closed).map((p) => <option key={p.partner_id} value={p.partner_id}>{p.name}</option>)}
        </select>
      </Field>
      <button type="submit" className="btn btn-primary" disabled={action.busy}>{release ? 'Save the draft' : 'Add the draft'}</button>
    </form>
  );
}

function NoteForm({ release, step, action, onDone }: { release: Release; step: 'edit' | 'decide' | 'withdraw'; action: ReturnType<typeof useAction>; onDone: () => void }) {
  const [note, setNote] = useState('');
  const call = step === 'edit' ? () => rpc('edit_press_release', { p_release_id: release.releaseId, p_pass: false, p_note: note })
    : step === 'decide' ? () => rpc('decide_press_release', { p_release_id: release.releaseId, p_approve: false, p_note: note })
    : () => rpc('withdraw_press_release', { p_release_id: release.releaseId, p_note: note });
  return (
    <form className="form" onSubmit={(e) => {
      e.preventDefault();
      void action.run(call, step === 'withdraw' ? 'Withdrawn.' : 'Sent back to PR with your note.').then((ok) => { if (ok) onDone(); });
    }}>
      <p><strong>{release.title}</strong></p>
      <Field label={step === 'withdraw' ? 'Why it is withdrawn' : 'What needs to change'}>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} minLength={4} maxLength={500} rows={3} required />
      </Field>
      <button type="submit" className="btn btn-primary" disabled={action.busy}>{step === 'withdraw' ? 'Withdraw it' : 'Send it back'}</button>
    </form>
  );
}

function DistributeForm({ release, action, onDone }: { release: Release; action: ReturnType<typeof useAction>; onDone: () => void }) {
  const [on, setOn] = useState(istToday());
  const [note, setNote] = useState('');
  return (
    <form className="form" onSubmit={(e) => {
      e.preventDefault();
      void action.run(() => rpc('distribute_press_release', { p_release_id: release.releaseId, p_on: on, p_note: note || null }),
        'Marked distributed. Social Media has been told.').then((ok) => { if (ok) onDone(); });
    }}>
      <p><strong>{release.title}</strong></p>
      <Field label="Sent out on"><input type="date" value={on} max={istToday()} onChange={(e) => setOn(e.target.value)} required /></Field>
      <Field label="Where it went (optional)"><input type="text" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Outlets and lists it went to" /></Field>
      <button type="submit" className="btn btn-primary" disabled={action.busy}>Mark distributed</button>
    </form>
  );
}

function CoverageForm({ releases, action, onDone }: { releases: Release[]; action: ReturnType<typeof useAction>; onDone: () => void }) {
  const [outlet, setOutlet] = useState('');
  const [on, setOn] = useState(istToday());
  const [link, setLink] = useState('');
  const [tone, setTone] = useState<Coverage['tone']>('positive');
  const [release, setRelease] = useState('');
  const [note, setNote] = useState('');
  return (
    <form className="form" onSubmit={(e) => {
      e.preventDefault();
      void action.run(() => rpc('log_media_coverage', { p_outlet: outlet, p_published_on: on, p_link: link, p_tone: tone,
        p_release_id: release || null, p_partner_id: null, p_note: note || null }), 'Coverage logged. Social Media has been told.').then((ok) => { if (ok) onDone(); });
    }}>
      <Field label="Outlet"><input type="text" value={outlet} onChange={(e) => setOutlet(e.target.value)} minLength={2} maxLength={120} required placeholder="Newspaper, channel or site" /></Field>
      <Field label="Published on"><input type="date" value={on} max={istToday()} onChange={(e) => setOn(e.target.value)} required /></Field>
      <Field label="Link"><input type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" required /></Field>
      <fieldset className="field">
        <legend className="field-label">Tone</legend>
        <div className="press-tones">
          {(Object.keys(TONES) as Coverage['tone'][]).map((t) => (
            <label key={t} className="check"><input type="radio" name="tone" value={t} checked={tone === t} onChange={() => setTone(t)} /> {TONES[t]}</label>
          ))}
        </div>
      </fieldset>
      {releases.length > 0 && (
        <Field label="From a release (optional)">
          <select value={release} onChange={(e) => setRelease(e.target.value)}>
            <option value="">Not from a release</option>
            {releases.map((r) => <option key={r.releaseId} value={r.releaseId}>{r.title}</option>)}
          </select>
        </Field>
      )}
      <Field label="Note (optional)"><input type="text" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></Field>
      <button type="submit" className="btn btn-primary" disabled={action.busy}>Log it</button>
    </form>
  );
}

function CoverageRow({ c, action }: { c: Coverage; action: ReturnType<typeof useAction> }) {
  return (
    <li className="coverage-row">
      <span className={`status-pill${c.tone === 'positive' ? ' tone-good' : c.tone === 'negative' ? ' tone-bad' : ''}`}>{TONES[c.tone]}</span>
      <div className="coverage-main">
        <a href={c.link} target="_blank" rel="noopener noreferrer"><strong>{c.outlet}</strong></a>
        <span className="subtle">
          {formatDate(c.publishedOn)}{c.releaseTitle ? ` · from "${c.releaseTitle}"` : ''}{c.partnerName ? ` · ${c.partnerName}` : ''} · logged by {c.loggedByName}
        </span>
        {c.note && <span>{c.note}</span>}
      </div>
      {c.canRemove && (
        <button type="button" className="btn btn-text" disabled={action.busy}
          onClick={() => void action.run(() => rpc('remove_media_coverage', { p_coverage_id: c.coverageId }), 'Removed from the log.')}>
          Remove<span className="visually-hidden"> {c.outlet}</span>
        </button>
      )}
    </li>
  );
}
