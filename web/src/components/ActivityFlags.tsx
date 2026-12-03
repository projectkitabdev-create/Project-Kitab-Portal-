import { useState } from 'react';
import { rpc, formatDate, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { DataTable, Field, Notice } from './Ui';
import { ErrorState, SkeletonList } from './States';

type Flag = {
  member_id: string; display_name: string; primary_department_id: string | null; member_type: string;
  last_activity_at: string | null; inactive: boolean; inactive_since: string | null; check_in_due: string | null;
  no_shows: number; on_no_show_list: boolean; suggested_for_list: boolean; listed_at: string | null; list_reason: string | null; can_change_list: boolean;
};
type Change = { flag: Flag; mode: 'add' | 'remove' };

/**
 * The two separate follow-up flags. Inactive: 6+ weeks with no recorded activity, for volunteers
 * and appointed leaders alike (owner decision, 2026-12-03); HR checks in within 2 weeks.
 * No-show list: manual (2026-12-03). 3+ drive no-shows only suggests someone. The Executive Council
 * (anyone), Integrated Operations and Campaigns Leadership (anyone but IO, Campaigns and Council
 * members) and department heads (their own department) add or remove them, always with a reason;
 * the server says per row whether this viewer may. The person is told when they are added.
 * Neither changes anyone's status. Pass a department to show only that department.
 */
export function ActivityFlags({ department }: { department?: string }) {
  const { byId } = useDepartments();
  const { data, error, loading, reload } = useLoad(
    () => rpc<Flag[]>('member_activity_flags', department ? { p_department_id: department } : {}), [department]);
  const action = useAction(reload);
  const [change, setChange] = useState<Change | null>(null);
  const [reason, setReason] = useState('');
  const today = Date.now();
  const suffix = department ? `-${department}` : '';

  if (error && !data) return <ErrorState message={error} onRetry={() => void reload()} />;
  if (loading && !data) return <SkeletonList count={2} label="Loading activity flags" />;
  const flags = data ?? [];
  const inactive = flags.filter((f) => f.inactive);
  const listed = flags.filter((f) => f.on_no_show_list).sort((a, b) => b.no_shows - a.no_shows);
  const suggested = flags.filter((f) => f.suggested_for_list).sort((a, b) => b.no_shows - a.no_shows);
  const dept = (f: Flag) => (department ? [] : [f.primary_department_id ? departmentName(byId, f.primary_department_id) : '—']);
  const deptHeader = department ? [] : ['Department'];
  const open = (flag: Flag, mode: Change['mode']) => { setChange({ flag, mode }); setReason(''); };
  const changeButton = (f: Flag, mode: Change['mode']) => (!f.can_change_list ? '' :
    <button type="button" className="btn btn-secondary" onClick={() => open(f, mode)}
      aria-label={`${mode === 'add' ? 'Add to the no-show list' : 'Take off the no-show list'}: ${f.display_name}`}>
      {mode === 'add' ? 'Add to list' : 'Take off'}
    </button>
  );

  async function submit() {
    if (!change) return;
    const { flag, mode } = change;
    const ok = await action.run(
      () => rpc(mode === 'add' ? 'add_to_no_show_list' : 'remove_from_no_show_list', { p_member_id: flag.member_id, p_reason: reason }),
      mode === 'add' ? `${flag.display_name} is on the no-show list.` : `${flag.display_name} is off the no-show list.`);
    if (ok) setChange(null);
  }

  return (
    <section className="card activity-flags" aria-labelledby={`flags-heading${suffix}`}>
      <h2 id={`flags-heading${suffix}`}>People to follow up</h2>
      <p className="muted">Two separate lists. Neither changes anyone’s membership; they say who needs a conversation.</p>

      <h3>Inactive for 6 weeks or more ({inactive.length})</h3>
      <p className="muted">No drive, hours, work or onboarding step recorded for 6 weeks, volunteers and leaders alike. HR checks in within 2 weeks of the flag.</p>
      <DataTable caption="Inactive members" empty="Nobody has been inactive for 6 weeks."
        headers={['Name', ...deptHeader, 'Role', 'Last activity', 'Check-in due']}
        rows={inactive.map((f) => [f.display_name, ...dept(f), f.member_type === 'regular_member' ? 'Volunteer' : 'Leader',
          formatDate(f.last_activity_at),
          <span className={f.check_in_due && new Date(f.check_in_due).getTime() < today ? 'flag-overdue' : undefined}>
            {formatDate(f.check_in_due)}{f.check_in_due && new Date(f.check_in_due).getTime() < today ? ' (overdue)' : ''}
          </span>])} />

      <h3>No-show list ({listed.length})</h3>
      <p className="muted">Added by hand, with a reason. The person is told, and drive POCs see the listing on their register.</p>
      <DataTable caption="No-show list" empty="Nobody is on the no-show list."
        headers={['Name', ...deptHeader, 'No-shows', 'Listed', 'Reason', '']}
        rows={listed.map((f) => [f.display_name, ...dept(f), f.no_shows, formatDate(f.listed_at), f.list_reason ?? '—', changeButton(f, 'remove')])} />

      {suggested.length > 0 && <>
        <h3>Suggested for the no-show list ({suggested.length})</h3>
        <p className="muted">Said they were going to 3 or more drives and didn’t arrive. Talk to them first; add them only if it should follow them.</p>
        <DataTable caption="Suggested for the no-show list" empty="Nobody is suggested."
          headers={['Name', ...deptHeader, 'No-shows', 'Last activity', '']}
          rows={suggested.map((f) => [f.display_name, ...dept(f), f.no_shows, formatDate(f.last_activity_at), changeButton(f, 'add')])} />
      </>}

      {change && (
        <form className="form flag-change" aria-labelledby={`flag-change${suffix}`}
          onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <h3 id={`flag-change${suffix}`}>
            {change.mode === 'add' ? `Add ${change.flag.display_name} to the no-show list` : `Take ${change.flag.display_name} off the no-show list`}
          </h3>
          <p className="muted">The reason is kept with the listing and in the audit log. {change.mode === 'add' ? `${change.flag.display_name} gets a notification with this reason.` : ''}</p>
          <Field label="Reason (10+ characters)">
            <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={10} maxLength={500} required autoFocus />
          </Field>
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={action.busy}>{change.mode === 'add' ? 'Add to list' : 'Take off list'}</button>
            <button type="button" className="btn btn-text" onClick={() => setChange(null)}>Cancel</button>
          </div>
        </form>
      )}
      <Notice notice={action.notice} />
    </section>
  );
}
