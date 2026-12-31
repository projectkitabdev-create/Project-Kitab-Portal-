import { useState, type FormEvent } from 'react';
import { formatDate, rpc, useAction, useLoad } from '../lib/data';
import { Field, Notice, PageHeader } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones } from '../components/Skeleton';

type StageDraft = { label: string; hint: string };
type FieldType = 'text' | 'select' | 'date';
type FieldDraft = { label: string; type: FieldType; required: boolean; hint: string; options: string };
type Side = 'hr' | 'io';
type Proposal = {
  proposal_id: string; department_id: string; departmentName: string; name: string; description: string; submit_note: string;
  stages: { label: string; hint: string }[];
  fields: { name: string; label: string; type: FieldType; required: boolean; hint?: string; options?: string[] }[];
  use_when_approved: boolean; status: 'pending' | 'returned' | 'approved' | 'withdrawn';
  proposerName: string; proposed_at: string; mine: boolean; canEdit: boolean;
  hr_approved_by: string | null; hrApproverName: string | null; hr_approved_at: string | null; hr_note: string | null;
  io_approved_by: string | null; ioApproverName: string | null; io_approved_at: string | null; io_note: string | null;
  return_reason: string | null; returned_by_side: Side | null; template_id: string | null; decided_at: string | null;
  events: { kind: string; at: string; note: string | null; by: string }[];
};
type PageData = { canApproveHr: boolean; canApproveIo: boolean; proposeFor: { id: string; name: string }[]; proposals: Proposal[] };

const SIDE: Record<Side, string> = { hr: 'Human Resources', io: 'Integrated Operations' };
const STATUS: Record<Proposal['status'], string> = { pending: 'Waiting for approval', returned: 'Sent back', approved: 'Approved', withdrawn: 'Withdrawn' };
const EVENT: Record<string, string> = {
  proposed: 'Proposed', hr_approved: 'HR approved', io_approved: 'Integrated Operations approved', returned: 'Sent back',
  revised: 'Edited and sent again', withdrawn: 'Withdrawn', live: 'Added to the catalogue'
};
const TYPE: Record<FieldType, string> = { text: 'Text', select: 'Choice from a list', date: 'Date' };
const MAX = 8;

/**
 * The workflow builder: department heads (and the board) design a workflow; it takes effect only
 * after both Human Resources and Integrated Operations approve it (migration 2600).
 */
export function WorkflowsPage() {
  const { data, error, loading, reload } = useLoad(() => rpc<PageData>('workflow_proposals'), []);
  const action = useAction(reload);
  const [editing, setEditing] = useState<Proposal | 'new' | null>(null);

  if (error && !data) return <div className="page box two-up"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  const all = data?.proposals ?? [];
  const pending = all.filter((p) => p.status === 'pending');
  const returned = all.filter((p) => p.status === 'returned');
  const closed = all.filter((p) => p.status === 'approved' || p.status === 'withdrawn');
  const canPropose = (data?.proposeFor.length ?? 0) > 0;
  const approver = Boolean(data?.canApproveHr || data?.canApproveIo);
  const list = (id: string, title: string, items: Proposal[], empty?: string) => (
    <section aria-labelledby={id}>
      <h2 id={id}>{title} ({items.length})</h2>
      {items.length === 0 ? (empty ? <EmptyState title="Nothing here">{empty}</EmptyState> : null) : (
        <ul className="issue-list">
          {items.map((p) => <li key={p.proposal_id}><ProposalCard p={p} data={data!} action={action} onEdit={() => setEditing(p)} /></li>)}
        </ul>
      )}
    </section>
  );

  return (
    <div className="page box two-up">
      <PageHeader title="Workflow builder"
        lead="Department managers and the roles above them design the stages a department’s tasks go through. A workflow takes effect only after both Human Resources and Integrated Operations approve it, so HR can update its policies first."
        action={data && canPropose && !editing ? <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>Design a workflow</button> : undefined} />
      <Notice notice={action.notice} />
      {data && canPropose && editing && (
        <Builder data={data} proposal={editing === 'new' ? null : editing} action={action} onDone={() => setEditing(null)} />)}
      {data && !canPropose && !approver && all.length === 0 && (
        <EmptyState title="Nothing to see yet">Department managers and directors design workflows here. You’ll see your department’s once it’s approved, on the Workspace page.</EmptyState>
      )}
      {loading && !data ? <PageBones label="Loading workflows" /> : data && (canPropose || approver || all.length > 0) && (
        <>
          {list('wf-pending', 'Waiting for approval', pending, approver ? 'Proposals waiting for HR or Integrated Operations appear here.' : 'Workflows you propose wait here for both approvals.')}
          {returned.length > 0 && list('wf-returned', 'Sent back', returned)}
          {closed.length > 0 && list('wf-closed', 'Approved or withdrawn in the last 90 days', closed)}
        </>
      )}
    </div>
  );
}

function Approval({ side, by, at, note }: { side: Side; by: string | null; at: string | null; note: string | null }) {
  return (
    <li className={by ? 'is-done' : undefined}>
      <strong>{SIDE[side]}:</strong> {by ? `approved by ${by}, ${formatDate(at)}` : 'waiting'}
      {note ? <span className="muted"> · {note}</span> : null}
    </li>
  );
}

function Preview({ stages, fields }: { stages: { label: string; hint?: string }[]; fields: { label: string; type: FieldType; required?: boolean; options?: string[] }[] }) {
  return (
    <div className="wf-preview">
      <ol className="wf-preview-stages" aria-label="Stages">
        {stages.map((s, i) => <li key={i} title={s.hint || undefined}>{s.label || `Stage ${i + 1}`}</li>)}
        <li>With reviewer</li>
        <li>Approved</li>
      </ol>
      {fields.length > 0 && (
        <p className="muted">Each task asks for: {fields.map((f) => `${f.label || 'untitled'}${f.required ? ' (required)' : ''}${f.type === 'select' && f.options?.length ? ` [${f.options.join(', ')}]` : f.type === 'date' ? ' (date)' : ''}`).join('; ')}.</p>
      )}
    </div>
  );
}

type Mode = { kind: 'approve' | 'return'; side: Side } | { kind: 'withdraw' };

function ProposalCard({ p, data, action, onEdit }: { p: Proposal; data: PageData; action: ReturnType<typeof useAction>; onEdit: () => void }) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [text, setText] = useState('');
  const sides: Side[] = (['hr', 'io'] as Side[]).filter((s) => (s === 'hr' ? data.canApproveHr && !p.hr_approved_by : data.canApproveIo && !p.io_approved_by));
  const canDecide = p.status === 'pending' && !p.mine && sides.length > 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!mode) return;
    const id = { p_proposal_id: p.proposal_id };
    const ok = mode.kind === 'approve'
      ? await action.run(() => rpc('approve_workflow', { ...id, p_side: mode.side, p_note: text || null }), `Approved for ${SIDE[mode.side]}.`)
      : mode.kind === 'return'
        ? await action.run(() => rpc('return_workflow', { ...id, p_side: mode.side, p_reason: text }), 'Sent back to the proposer.')
        : await action.run(() => rpc('withdraw_workflow', { ...id, p_reason: text }), 'Proposal withdrawn.');
    if (ok) { setMode(null); setText(''); }
  }

  const form = mode && {
    approve: { label: mode.kind === 'approve' && mode.side === 'hr' ? 'Policy note (optional)' : 'Note (optional)', hint: mode.kind === 'approve' && mode.side === 'hr' ? 'For example, which policy you updated.' : undefined, min: 0, button: 'Approve' },
    return: { label: 'What needs to change (10+ characters)', hint: undefined, min: 10, button: 'Send back' },
    withdraw: { label: 'Why you’re withdrawing it (10+ characters)', hint: undefined, min: 10, button: 'Withdraw' }
  }[mode.kind];

  return (
    <article className={`issue${p.status === 'approved' || p.status === 'withdrawn' ? ' is-settled' : ''}`} aria-labelledby={`wf-${p.proposal_id}`}>
      <div className="issue-head">
        <h3 id={`wf-${p.proposal_id}`}>{p.name}</h3>
        <span className="issue-level">{STATUS[p.status]}</span>
      </div>
      <p className="issue-meta">
        {p.departmentName} · proposed by {p.proposerName}, {formatDate(p.proposed_at)}
        {p.use_when_approved ? ' · becomes the department’s workflow once approved' : ' · added to the catalogue only'}
      </p>
      <p className="issue-details">{p.description}</p>
      <Preview stages={p.stages} fields={p.fields} />
      {p.submit_note && <p className="muted">When submitting: {p.submit_note}</p>}
      {p.status !== 'withdrawn' && (
        <ul className="wf-approvals" aria-label="Approvals">
          <Approval side="hr" by={p.hrApproverName} at={p.hr_approved_at} note={p.hr_note} />
          <Approval side="io" by={p.ioApproverName} at={p.io_approved_at} note={p.io_note} />
        </ul>
      )}
      {p.status === 'returned' && p.return_reason && (
        <p className="issue-outcome"><strong>Sent back by {p.returned_by_side ? SIDE[p.returned_by_side] : 'an approver'}:</strong> {p.return_reason}</p>
      )}
      {p.events.length > 1 && (
        <details className="issue-history">
          <summary>History ({p.events.length})</summary>
          <ol>{p.events.map((e, n) => <li key={n}><span className="issue-when">{formatDate(e.at)}</span> {EVENT[e.kind] ?? e.kind} by {e.by}{e.note ? `: ${e.note}` : ''}</li>)}</ol>
        </details>
      )}

      {!mode && (canDecide || p.canEdit) && (
        <div className="actions">
          {canDecide && sides.map((s) => (
            <button key={s} type="button" className="btn btn-primary" onClick={() => { setMode({ kind: 'approve', side: s }); setText(''); }}>
              Approve{sides.length > 1 ? ` for ${s === 'hr' ? 'HR' : 'IO'}` : ''}
            </button>
          ))}
          {canDecide && <button type="button" className="btn btn-secondary" onClick={() => { setMode({ kind: 'return', side: sides[0] }); setText(''); }}>Send back</button>}
          {p.canEdit && <button type="button" className="btn btn-secondary" onClick={onEdit}>{p.status === 'returned' ? 'Fix and send again' : 'Edit'}</button>}
          {p.canEdit && <button type="button" className="btn btn-text" onClick={() => { setMode({ kind: 'withdraw' }); setText(''); }}>Withdraw</button>}
        </div>
      )}
      {mode && form && (
        <form className="form issue-form" onSubmit={(e) => void submit(e)}>
          <Field label={form.label} hint={form.hint}>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} minLength={form.min} maxLength={500} required={form.min > 0} />
          </Field>
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={action.busy}>{form.button}</button>
            <button type="button" className="btn btn-text" onClick={() => setMode(null)}>Cancel</button>
          </div>
        </form>
      )}
    </article>
  );
}

const blankField = (): FieldDraft => ({ label: '', type: 'text', required: false, hint: '', options: '' });

function Builder({ data, proposal, action, onDone }: { data: PageData; proposal: Proposal | null; action: ReturnType<typeof useAction>; onDone: () => void }) {
  const [dept, setDept] = useState(proposal?.department_id ?? data.proposeFor[0]?.id ?? '');
  const [name, setName] = useState(proposal?.name ?? '');
  const [description, setDescription] = useState(proposal?.description ?? '');
  const [submitNote, setSubmitNote] = useState(proposal?.submit_note ?? '');
  const [stages, setStages] = useState<StageDraft[]>(proposal?.stages.map((s) => ({ label: s.label, hint: s.hint ?? '' })) ?? [{ label: '', hint: '' }, { label: '', hint: '' }]);
  const [fields, setFields] = useState<FieldDraft[]>(proposal?.fields.map((f) => ({ label: f.label, type: f.type, required: f.required, hint: f.hint ?? '', options: (f.options ?? []).join('\n') })) ?? []);
  const [useNow, setUseNow] = useState(proposal?.use_when_approved ?? true);

  const setStage = (i: number, patch: Partial<StageDraft>) => setStages(stages.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const setField = (i: number, patch: Partial<FieldDraft>) => setFields(fields.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const move = (i: number, by: -1 | 1) => {
    const next = [...stages];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setStages(next);
  };
  const optionList = (f: FieldDraft) => f.options.split('\n').map((o) => o.trim()).filter(Boolean);
  const cleanFields = fields.map((f) => ({ label: f.label.trim(), type: f.type, required: f.required, hint: f.hint.trim(), ...(f.type === 'select' ? { options: optionList(f) } : {}) }));
  const cleanStages = stages.map((s) => ({ label: s.label.trim(), hint: s.hint.trim() }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const params = { p_name: name, p_description: description, p_submit_note: submitNote, p_stages: cleanStages, p_fields: cleanFields, p_use_when_approved: useNow };
    const ok = proposal
      ? await action.run(() => rpc('revise_workflow', { p_proposal_id: proposal.proposal_id, ...params }), 'Changes sent. Both approvals are needed again.')
      : await action.run(() => rpc('propose_workflow', { p_department_id: dept, ...params }), 'Workflow sent to HR and Integrated Operations.');
    if (ok) onDone();
  }

  return (
    <section className="card" aria-labelledby="wf-builder">
      <h2 id="wf-builder">{proposal ? `Edit “${proposal.name}”` : 'Design a workflow'}</h2>
      <div className="wf-desk">
      <form className="form" onSubmit={(e) => void submit(e)}>
        <div className="form-row">
          <Field label="Department">
            <select value={dept} onChange={(e) => setDept(e.target.value)} disabled={Boolean(proposal)} required>
              {data.proposeFor.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              {proposal && !data.proposeFor.some((d) => d.id === proposal.department_id) && <option value={proposal.department_id}>{proposal.departmentName}</option>}
            </select>
          </Field>
          <Field label="Name" hint="3 to 60 characters, not already used."><input type="text" value={name} onChange={(e) => setName(e.target.value)} minLength={3} maxLength={60} required /></Field>
        </div>
        <Field label="What it’s for" hint="10+ characters. Members see this when they get a task."><textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} minLength={10} maxLength={500} required /></Field>
        <Field label="Note when submitting (optional)" hint="A rule to remember before sending work for review, such as “Add your sources”."><input type="text" value={submitNote} onChange={(e) => setSubmitNote(e.target.value)} maxLength={300} /></Field>

        <fieldset className="checkbox-group">
          <legend className="field-label">Stages ({stages.length} of {MAX})</legend>
          <p className="muted">The member moves their task through these before sending it for review. Review and approval come after them automatically.</p>
          {stages.map((s, i) => (
            <div key={i} className="step-editor">
              <div className="form-row">
                <Field label={`Stage ${i + 1}`}><input type="text" value={s.label} onChange={(e) => setStage(i, { label: e.target.value })} minLength={2} maxLength={40} required /></Field>
                <Field label="Hint (optional)"><input type="text" value={s.hint} onChange={(e) => setStage(i, { hint: e.target.value })} maxLength={200} /></Field>
              </div>
              <div className="actions">
                {i > 0 && <button type="button" className="btn btn-text" onClick={() => move(i, -1)}>Move up<span className="visually-hidden"> stage {i + 1}</span></button>}
                {i < stages.length - 1 && <button type="button" className="btn btn-text" onClick={() => move(i, 1)}>Move down<span className="visually-hidden"> stage {i + 1}</span></button>}
                {stages.length > 2 && <button type="button" className="btn btn-text" onClick={() => setStages(stages.filter((_, j) => j !== i))}>Remove<span className="visually-hidden"> stage {i + 1}</span></button>}
              </div>
            </div>
          ))}
          {stages.length < MAX && <button type="button" className="btn btn-secondary" onClick={() => setStages([...stages, { label: '', hint: '' }])}>Add a stage</button>}
        </fieldset>

        <fieldset className="checkbox-group">
          <legend className="field-label">Task details ({fields.length} of {MAX})</legend>
          <p className="muted">What the leader fills in when assigning a task, such as a topic, a format or a publish date. Optional.</p>
          {fields.map((f, i) => (
            <div key={i} className="step-editor">
              <div className="form-row">
                <Field label={`Detail ${i + 1}`}><input type="text" value={f.label} onChange={(e) => setField(i, { label: e.target.value })} minLength={2} maxLength={40} required /></Field>
                <Field label="Kind">
                  <select value={f.type} onChange={(e) => setField(i, { type: e.target.value as FieldType })}>
                    {(Object.keys(TYPE) as FieldType[]).map((t) => <option key={t} value={t}>{TYPE[t]}</option>)}
                  </select>
                </Field>
              </div>
              {f.type === 'select' && (
                <Field label="Choices" hint="One per line, 2 to 10.">
                  <textarea value={f.options} onChange={(e) => setField(i, { options: e.target.value })} rows={3} required />
                </Field>
              )}
              <Field label="Hint (optional)"><input type="text" value={f.hint} onChange={(e) => setField(i, { hint: e.target.value })} maxLength={120} /></Field>
              <div className="actions">
                <label className="check-row"><input type="checkbox" checked={f.required} onChange={(e) => setField(i, { required: e.target.checked })} /><span>Required</span></label>
                <button type="button" className="btn btn-text" onClick={() => setFields(fields.filter((_, j) => j !== i))}>Remove<span className="visually-hidden"> detail {i + 1}</span></button>
              </div>
            </div>
          ))}
          {fields.length < MAX && <button type="button" className="btn btn-secondary" onClick={() => setFields([...fields, blankField()])}>Add a detail</button>}
        </fieldset>

        <label className="check-row"><input type="checkbox" checked={useNow} onChange={(e) => setUseNow(e.target.checked)} /><span>Use it for this department’s new tasks once approved</span></label>

        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={action.busy}>{proposal ? 'Send changes for approval' : 'Send for approval'}</button>
          <button type="button" className="btn btn-text" onClick={onDone}>Cancel</button>
        </div>
      </form>
      {/* The workstation: what a task will go through, kept in view while the stages are edited. */}
      <section className="wf-builder-preview" aria-labelledby="wf-preview-heading">
        <h3 id="wf-preview-heading">Preview</h3>
        <Preview stages={cleanStages} fields={cleanFields} />
      </section>
      </div>
    </section>
  );
}
