import { useEffect, useRef, useState } from 'react';
import { rpc, type useAction } from '../lib/data';
import { messageFor } from '../lib/errors';
import { TIER_LABELS, tierLabel } from '../lib/labels';
import type { Department } from '../lib/useDepartments';
import { DataTable, Field } from '../components/Ui';
import { DeptPicker, MAX_DEPTS } from '../components/DeptPicker';

/** The server takes at most this many rows in one go (migration 6400); it is also the daily invitation limit. */
export const BULK_MAX = 40;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Known = { email: string; status: string }[];
type Row = { line: number; name: string; email: string; tier: string; depts: string[]; problem: string };
type Result = { row: number; status: 'invited' | 'reissued' | 'skipped'; code?: string };

/** Splits one CSV or pasted line into cells: commas or tabs, with "quoted, cells" kept whole. */
export function splitLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',' || ch === '\t') { cells.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function readTier(text: string, fallback: string): string {
  const t = text.trim().toLowerCase();
  if (!t) return fallback;
  const n = t.match(/^(?:tier[\s_]*)?([123])\b/);
  return n ? `tier_${n[1]}` : `?${text.trim()}`;
}

/**
 * Turns pasted text into checked rows: name, email, then optional tier and departments
 * (department names or ids, separated by ";"; the first is the primary one). Blank cells take
 * the defaults chosen above the box. A header line naming an "email" column is skipped.
 */
export function parseRows(text: string, opts: { tier: string; depts: string[]; activeDepts: Department[]; known: Known; myEmail: string }): Row[] {
  const byName = new Map<string, string>();
  for (const d of opts.activeDepts) { byName.set(d.name.toLowerCase(), d.department_id); byName.set(d.department_id.toLowerCase(), d.department_id); }
  const seen = new Set<string>();
  const out: Row[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim()) return;
    const [name = '', emailRaw = '', tierRaw = '', deptRaw = ''] = splitLine(raw);
    if (out.length === 0 && /^e-?mail/i.test(emailRaw) && !emailRaw.includes('@')) return;
    const email = emailRaw.toLowerCase();
    const tier = readTier(tierRaw, opts.tier);
    const names = deptRaw.split(';').map((x) => x.trim()).filter(Boolean);
    const ids = names.map((x) => byName.get(x.toLowerCase()) ?? '');
    const depts = names.length ? [...new Set(ids)] : opts.depts;
    const known = opts.known.find((k) => k.email === email);
    let problem = '';
    if (name.length < 2 || name.length > 100) problem = 'Add a full name (2 to 100 characters).';
    else if (!EMAIL.test(email) || email.length > 180) problem = 'This isn’t a full email address.';
    else if (email === opts.myEmail.toLowerCase()) problem = 'That’s your own email address.';
    else if (seen.has(email)) problem = 'Already listed above.';
    else if (known?.status === 'invited') problem = 'Already has an open invitation.';
    else if (known && known.status !== 'inactive') problem = 'Already a member.';
    else if (tier.startsWith('?')) problem = `“${tier.slice(1)}” isn’t a tier. Use 1, 2 or 3.`;
    else if (ids.includes('')) problem = `No active department called “${names[ids.indexOf('')]}”.`;
    else if (depts.length === 0) problem = 'Choose a department above or name one on the line.';
    else if (depts.length > MAX_DEPTS) problem = `At most ${MAX_DEPTS} departments.`;
    if (EMAIL.test(email)) seen.add(email);
    out.push({ line: i + 1, name, email, tier, depts, problem });
  });
  return out;
}

/**
 * Bulk invite (docs/departments/human-resources.md): paste or upload a list, check it here,
 * then send every good row in one call. Each row is invited exactly as "Invite a member"
 * would, and comes back invited, sent again or skipped with its reason.
 */
export function BulkInvite({ activeDepts, known, myEmail, action }: {
  activeDepts: Department[]; known: Known; myEmail: string; action: ReturnType<typeof useAction>;
}) {
  const [text, setText] = useState('');
  const [tier, setTier] = useState('tier_1');
  const [depts, setDepts] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [sent, setSent] = useState<{ rows: Row[]; results: Result[]; summary: string } | null>(null);
  const summaryRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (sent) summaryRef.current?.focus(); }, [sent]);
  const deptName = (id: string) => activeDepts.find((d) => d.department_id === id)?.name ?? id;
  const rows = parseRows(text, { tier, depts, activeDepts, known, myEmail });
  const ready = rows.filter((r) => !r.problem);
  const tooMany = ready.length > BULK_MAX;

  async function readFile(file: File | undefined) {
    if (file) setText(await file.text());
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    let results: Result[] = [];
    let summary = '';
    const ok = await action.run(async () => {
      const r = await rpc<{ invited: number; reissued: number; skipped: number; results: Result[] }>('admin_bulk_create_invitations', {
        p_rows: ready.map((x) => ({ name: x.name, email: x.email, tier: x.tier, departmentIds: x.depts, primaryDepartmentId: x.depts[0] })),
        p_reason: reason
      });
      results = r.results;
      summary = `${r.invited + r.reissued} invited${r.reissued ? ` (${r.reissued} sent again)` : ''}${r.skipped ? `, ${r.skipped} skipped` : ''}. They can now sign in with those Google accounts.`;
    }, 'Invitations sent.');
    if (ok) setSent({ rows: ready, results, summary });
  }

  if (sent) {
    return (
      <>
        <h2>Invite several members</h2>
        <p ref={summaryRef} tabIndex={-1}>{sent.summary}</p>
        <DataTable caption="Bulk invite results" headers={['Name', 'Email', 'Result']} empty="Nothing was sent."
          rows={sent.rows.map((r, i) => {
            const res = sent.results.find((x) => x.row === i + 1);
            return [r.name, r.email, res?.status === 'invited' ? 'Invited' : res?.status === 'reissued' ? 'Invitation sent again'
              : `Skipped: ${messageFor(res?.code ?? 'UNKNOWN_ERROR')}`];
          })} />
        <button type="button" className="btn btn-secondary" onClick={() => { setSent(null); setText(''); }}>Invite more</button>
      </>
    );
  }

  return (
    <>
      <h2>Invite several members</h2>
      {activeDepts.length === 0 ? <p className="muted">Create a department first.</p> : (
        <form className="form" onSubmit={(e) => void submit(e)}>
          <p className="muted">One person per line: <strong>name, Google email</strong>, then optionally a tier (1, 2 or 3) and
            departments separated by “;” (the first is their primary one). Blank cells use the choices below. Up to {BULK_MAX} people a day.</p>
          <Field label="People" hint="Paste from a spreadsheet, or choose a CSV file with the same columns.">
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} spellCheck={false}
              placeholder={'Asha Example, asha@example.org\nRavi Example, ravi@example.org, 2, Content Writing'} />
          </Field>
          <Field label="Or choose a CSV file">
            <input type="file" accept=".csv,text/csv,text/plain" onChange={(e) => void readFile(e.target.files?.[0])} />
          </Field>
          <Field label="Tier for lines without one">
            <select value={tier} onChange={(e) => setTier(e.target.value)}>{Object.keys(TIER_LABELS).map((t) => <option key={t} value={t}>{TIER_LABELS[t]}</option>)}</select>
          </Field>
          <DeptPicker activeDepts={activeDepts} value={depts} onChange={setDepts} />
          {rows.length > 0 && (
            <>
              <p role="status">{ready.length} ready{rows.length > ready.length ? `, ${rows.length - ready.length} to fix (they won’t be sent)` : ''}.
                {tooMany ? ` That’s more than ${BULK_MAX}; split the list and send the rest tomorrow.` : ''}</p>
              <DataTable caption="People to invite" headers={['Line', 'Name', 'Email', 'Tier', 'Departments', 'Check']} empty=""
                rows={rows.map((r) => [r.line, r.name, r.email, r.tier.startsWith('?') ? r.tier.slice(1) : tierLabel(r.tier),
                  r.depts.map(deptName).join(', '), r.problem ? <span className="bulk-problem">{r.problem}</span> : 'Ready'])} />
            </>
          )}
          <Field label="Reason" hint="10+ characters, the same for everyone in this list. Recorded in the audit trail.">
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} minLength={10} maxLength={1000} required />
          </Field>
          <button type="submit" className="btn btn-primary" disabled={action.busy || ready.length === 0 || tooMany}>
            {ready.length === 1 ? 'Invite 1 person' : `Invite ${ready.length} people`}
          </button>
        </form>
      )}
    </>
  );
}
