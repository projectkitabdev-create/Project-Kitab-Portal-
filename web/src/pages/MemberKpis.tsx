import { useState } from 'react';
import { rpc, useAction, useLoad } from '../lib/data';
import { istToday, kpiMonths, monthName } from '../lib/kpis';
import { Field, Notice, PageHeader, ViewSwitch } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones } from '../components/Skeleton';
import { Drawer } from '../components/Drawer';

/**
 * KPIs for ordinary members (docs/departments/monthly-reports.md, signed off 16 Dec 2026).
 * A member sees their own set; their department head sets and marks it; the department's
 * director and HR read it; HR keeps each department's templates; the Executive Council and the
 * Managing Trustee see department totals only. The server cuts the board to what the caller may see.
 */

type Kind = 'checked' | 'counted';
type Template = { templateId: string; title: string; target: string; kind: Kind; metricCode: string | null; comparator: string | null; threshold: number | null };
type Item = Template & { itemId: string; note: string | null; mark: 'met' | 'missed' | null; markedAt: string | null; value: number | null; departmentId?: string };
type Member = { memberId: string; name: string; items: Item[] };
type Dept = { departmentId: string; name: string; canSet: boolean; templates: Template[]; members: Member[] };
type Total = { departmentId: string; name: string; members: number; met: number; missed: number; unmarked: number };
type Board = {
  period: string; eligible: boolean; canTemplates: boolean; markOpens: string;
  mine: Item[]; departments: Dept[]; totals: Total[] | null;
};
type View = 'mine' | 'team' | 'totals' | 'templates';

/** Same list as app.member_kpi_metric_codes(). */
const METRICS: Record<string, string> = {
  tasks_finished: 'Tasks finished',
  tasks_on_time: 'Tasks finished on time',
  tasks_overdue: 'Tasks overdue',
  hours_approved: 'Volunteering hours approved',
  drives_attended: 'Drives attended',
  onboarding_steps: 'Onboarding steps done'
};

function goalText(t: Pick<Template, 'kind' | 'metricCode' | 'comparator' | 'threshold'>): string {
  if (t.kind === 'checked' || !t.metricCode) return 'Done or not done';
  return `${METRICS[t.metricCode] ?? t.metricCode} ${t.comparator === '<=' ? 'at most' : 'at least'} ${t.threshold}`;
}

export function MemberKpisPage() {
  const months = kpiMonths();
  const [period, setPeriod] = useState(months.cur);
  const board = useLoad(() => rpc<Board>('member_kpi_board', { p_period: period }), [period]);
  const action = useAction(async () => { await board.reload(); });
  const b = board.data;
  const views: { value: View; label: string }[] = b ? [
    ...(b.eligible ? [{ value: 'mine' as View, label: 'My KPIs' }] : []),
    ...(b.departments.length > 0 ? [{ value: 'team' as View, label: 'Members' }] : []),
    ...(b.totals ? [{ value: 'totals' as View, label: 'Department totals' }] : []),
    ...(b.canTemplates ? [{ value: 'templates' as View, label: 'Templates' }] : [])
  ] : [];
  const [picked, setPicked] = useState<View | null>(null);
  const view: View | undefined = views.find((v) => v.value === picked)?.value ?? views[0]?.value;
  const markOpen = b ? istToday() >= b.markOpens : false;

  return (
    <div className="page page-wide reports member-kpis">
      <PageHeader title="KPIs"
        lead="Three to five goals a month, set by your department head and marked at month end. Nobody else sees yours, and nothing is ranked." />

      <div className="reports-bar">
        <ViewSwitch label="Month" value={period} onChange={setPeriod} options={[
          { value: months.prev, label: monthName(months.prev) }, { value: months.cur, label: monthName(months.cur) },
          { value: months.next, label: monthName(months.next) }]} />
        {views.length > 1 && view && <ViewSwitch label="Section" value={view} onChange={setPicked} options={views} />}
      </div>
      <Notice notice={action.notice} />

      {board.error && !b ? <ErrorState message={board.error} onRetry={() => void board.reload()} />
        : !b ? <PageBones label="Loading KPIs" />
        : !view ? <EmptyState title="No KPIs here">KPIs are for ordinary members, their department heads and HR.</EmptyState>
        : view === 'mine' ? <Mine items={b.mine} period={period} action={action} />
        : view === 'team' ? b.departments.map((d) => (
            <TeamSection key={d.departmentId} dept={d} period={period} months={months} markOpen={markOpen} markOpens={b.markOpens} action={action} />))
        : view === 'totals' ? <Totals totals={b.totals ?? []} period={period} />
        : <Templates depts={b.departments} action={action} />}
    </div>
  );
}

function Mine({ items, period, action }: { items: Item[]; period: string; action: ReturnType<typeof useAction> }) {
  if (items.length === 0) {
    return <EmptyState title={`No KPIs for ${monthName(period)}`}>Your department head sets three to five KPIs for the month. They show here, with your numbers filled in.</EmptyState>;
  }
  return (
    <>
      <Summary items={items} label={`Your KPIs for ${monthName(period)}`} />
      <section className="kpi-grid" aria-label={`Your KPIs for ${monthName(period)}`}>
        {items.map((i) => <Tile key={i.itemId} item={i}>{!i.mark && <NoteForm item={i} action={action} />}</Tile>)}
      </section>
    </>
  );
}

function Summary({ items, label }: { items: Item[]; label: string }) {
  const met = items.filter((i) => i.mark === 'met').length, missed = items.filter((i) => i.mark === 'missed').length, open = items.length - met - missed;
  const a = (met / items.length) * 360, b = a + (missed / items.length) * 360;
  return (
    <section className="lid lid--navy kpi-summary" aria-label={`${label}: ${met} met, ${missed} missed, ${open} not marked yet`}>
      <div className="ring ring--kpi" style={{ '--a': `${a}deg`, '--b': `${b}deg` } as React.CSSProperties} aria-hidden="true">
        <div><b>{met}/{items.length}</b><small>met</small></div>
      </div>
      <p className="ring-key"><span className="k-ok">{met} met</span><span className="k-late">{missed} missed</span><span className="k-open">{open} to mark at month end</span></p>
    </section>
  );
}

function Tile({ item: i, children }: { item: Item; children?: React.ReactNode }) {
  const value = i.kind === 'counted' ? String(i.value ?? 0) : null;
  const good = i.kind === 'counted' && i.value != null && i.threshold != null
    ? (i.comparator === '<=' ? i.value <= i.threshold : i.value >= i.threshold) : null;
  return (
    <article className={`kpi-tile${i.mark ? ` is-${i.mark}` : ''}`}>
      <div className="kpi-head">
        <span className="kpi-kind">{i.kind === 'counted' ? 'Counted' : 'Done or not'}</span>
        {i.mark && <span className={`status-pill ${i.mark === 'met' ? 'tone-good' : 'tone-bad'}`}>{i.mark === 'met' ? 'Met' : 'Missed'}</span>}
      </div>
      <h3>{i.title}</h3>
      <p className="muted">{i.target}</p>
      {value != null && (
        <p className="kpi-value"><span className="kpi-n">{value}</span><span className="subtle">{goalText(i)}</span></p>
      )}
      {value != null && i.threshold != null && i.comparator === '>=' && (
        <span className={`goal-meter${good ? ' is-good' : ' is-short'}`} aria-hidden="true">
          <i style={{ transform: `scaleX(${Math.min(1, (i.value ?? 0) / Math.max(i.threshold * 1.25, i.value ?? 0, 1))})` }} />
          <b style={{ left: `${(i.threshold / Math.max(i.threshold * 1.25, i.value ?? 0, 1)) * 100}%` }} />
        </span>
      )}
      {i.note && <p className="kpi-note">“{i.note}”</p>}
      {children}
    </article>
  );
}

function NoteForm({ item, action }: { item: Item; action: ReturnType<typeof useAction> }) {
  const [note, setNote] = useState(item.note ?? '');
  return (
    <form className="form kpi-form" onSubmit={(e) => {
      e.preventDefault();
      void action.run(() => rpc('note_member_kpi', { p_item_id: item.itemId, p_note: note.trim() || null }), 'Saved.');
    }}>
      <Field label="One line for your head (optional)">
        <input type="text" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <button type="submit" className="btn btn-secondary" disabled={action.busy}>Save</button>
    </form>
  );
}

function TeamSection({ dept, period, months, markOpen, markOpens, action }: {
  dept: Dept; period: string; months: { prev: string; cur: string; next: string }; markOpen: boolean; markOpens: string;
  action: ReturnType<typeof useAction>;
}) {
  const [setting, setSetting] = useState<Member | null>(null);
  const canChange = dept.canSet && (period === months.cur || period === months.next);
  return (
    <section className="card" aria-label={dept.name}>
      <div className="card-header"><h2>{dept.name}</h2><span className="subtle">{dept.members.length} members</span></div>
      {dept.members.length === 0 ? <p className="subtle">No ordinary members in this department yet.</p>
        : dept.members.map((m) => {
            const marked = m.items.some((i) => i.mark);
            return (
              <div key={m.memberId} className="mkpi-member">
                <div className="mkpi-member-head">
                  <h3>{m.name}</h3>
                  {canChange && !marked && dept.templates.length >= 3 && (
                    <button type="button" className="btn btn-secondary" onClick={() => setSetting(m)}>{m.items.length ? 'Change KPIs' : 'Set KPIs'}</button>
                  )}
                </div>
                {m.items.length === 0 ? <p className="subtle">No KPIs for {monthName(period)}.</p> : (
                  <div className="kpi-grid">
                    {m.items.map((i) => (
                      <Tile key={i.itemId} item={i}>
                        {dept.canSet && (markOpen
                          ? <div className="mkpi-mark" role="group" aria-label={`Mark ${i.title}`}>
                              <button type="button" className="btn btn-secondary" aria-pressed={i.mark === 'met'} disabled={action.busy}
                                onClick={() => void action.run(() => rpc('mark_member_kpi', { p_item_id: i.itemId, p_mark: i.mark === 'met' ? null : 'met' }), 'Marked.')}>Met</button>
                              <button type="button" className="btn btn-secondary" aria-pressed={i.mark === 'missed'} disabled={action.busy}
                                onClick={() => void action.run(() => rpc('mark_member_kpi', { p_item_id: i.itemId, p_mark: i.mark === 'missed' ? null : 'missed' }), 'Marked.')}>Missed</button>
                            </div>
                          : <p className="subtle">Marking opens {new Date(`${markOpens}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })}.</p>)}
                      </Tile>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
      {dept.canSet && dept.templates.length < 3 && (
        <p className="subtle">HR keeps this department's KPI templates. Ask HR to add at least three before you set KPIs.</p>
      )}
      {setting && (
        <Drawer label={`KPIs for ${setting.name}`} onClose={() => setSetting(null)}>
          <SetForm member={setting} dept={dept} period={period} action={action} onDone={() => setSetting(null)} />
        </Drawer>
      )}
    </section>
  );
}

function SetForm({ member, dept, period, action, onDone }: {
  member: Member; dept: Dept; period: string; action: ReturnType<typeof useAction>; onDone: () => void;
}) {
  const [chosen, setChosen] = useState<string[]>(member.items.map((i) => i.templateId));
  const ok = chosen.length >= 3 && chosen.length <= 5;
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault();
      if (await action.run(() => rpc('set_member_kpis', { p_member_id: member.memberId, p_department_id: dept.departmentId, p_period: period, p_template_ids: chosen }),
        `KPIs set for ${monthName(period)}.`)) onDone();
    }}>
      <h2>KPIs for {member.name}</h2>
      <p className="subtle">{monthName(period)}. Pick three to five. {member.name} is told once they are set.</p>
      <fieldset className="mkpi-pick">
        <legend className="visually-hidden">KPIs</legend>
        {dept.templates.map((t) => (
          <label key={t.templateId} className="check-row">
            <input type="checkbox" checked={chosen.includes(t.templateId)} disabled={!chosen.includes(t.templateId) && chosen.length >= 5}
              onChange={(e) => setChosen(e.target.checked ? [...chosen, t.templateId] : chosen.filter((x) => x !== t.templateId))} />
            <span><strong>{t.title}</strong><br /><span className="subtle">{t.target} · {goalText(t)}</span></span>
          </label>
        ))}
      </fieldset>
      <p className="subtle" aria-live="polite">{chosen.length} chosen</p>
      <button type="submit" className="btn btn-primary" disabled={!ok || action.busy}>Save KPIs</button>
    </form>
  );
}

function Totals({ totals, period }: { totals: Total[]; period: string }) {
  if (totals.length === 0) return <EmptyState title={`No member KPIs for ${monthName(period)}`}>Totals show once department heads set their members' KPIs.</EmptyState>;
  return (
    <section className="card" aria-label={`Department totals for ${monthName(period)}`}>
      <p className="subtle">Totals only. Named members' KPIs stay with them, their head, their director and HR.</p>
      <div className="table-wrap">
        <table className="data-table">
          <thead><tr><th scope="col">Department</th><th scope="col">Members</th><th scope="col">Met</th><th scope="col">Missed</th><th scope="col">Not marked</th></tr></thead>
          <tbody>{totals.map((t) => (
            <tr key={t.departmentId}><th scope="row">{t.name}</th><td>{t.members}</td><td>{t.met}</td><td>{t.missed}</td><td>{t.unmarked}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}

function Templates({ depts, action }: { depts: Dept[]; action: ReturnType<typeof useAction> }) {
  // HR's board lists every active department with its templates.
  const [dept, setDept] = useState(depts[0]?.departmentId ?? '');
  const templates = depts.find((d) => d.departmentId === dept)?.templates ?? [];
  return (
    <section className="card" aria-label="Member KPI templates">
      <div className="card-header"><h2>Templates</h2><span className="subtle">Department heads pick three to five of these for each member.</span></div>
      <Field label="Department">
        <select value={dept} onChange={(e) => setDept(e.target.value)}>
          {depts.map((d) => <option key={d.departmentId} value={d.departmentId}>{d.name}</option>)}
        </select>
      </Field>
      {templates.length === 0 ? <p className="subtle">No templates for this department yet.</p> : (
        <ul className="mkpi-templates">
          {templates.map((t) => (
            <li key={t.templateId}>
              <div><strong>{t.title}</strong><br /><span className="subtle">{t.target} · {goalText(t)}</span></div>
              <button type="button" className="btn btn-secondary" disabled={action.busy}
                onClick={() => void action.run(() => rpc('retire_member_kpi_template', { p_template_id: t.templateId }), 'Template retired.')}>Retire</button>
            </li>
          ))}
        </ul>
      )}
      {dept && <AddTemplate key={dept} dept={dept} action={action} />}
    </section>
  );
}

function AddTemplate({ dept, action }: { dept: string; action: ReturnType<typeof useAction> }) {
  const [title, setTitle] = useState('');
  const [target, setTarget] = useState('');
  const [kind, setKind] = useState<Kind>('checked');
  const [metric, setMetric] = useState('tasks_finished');
  const [comparator, setComparator] = useState('>=');
  const [threshold, setThreshold] = useState('1');
  return (
    <form className="form mkpi-add" onSubmit={async (e) => {
      e.preventDefault();
      const counted = kind === 'counted';
      if (await action.run(() => rpc('save_member_kpi_template', {
        p_template_id: null, p_department_id: dept, p_title: title, p_target: target, p_kind: kind,
        p_metric_code: counted ? metric : null, p_comparator: counted ? comparator : null, p_threshold: counted ? Number(threshold) : null
      }), 'Template added.')) { setTitle(''); setTarget(''); }
    }}>
      <h3>Add a template</h3>
      <Field label="Title"><input type="text" value={title} minLength={4} maxLength={160} required onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label="Target, in a sentence"><input type="text" value={target} minLength={4} maxLength={300} required onChange={(e) => setTarget(e.target.value)} /></Field>
      <Field label="Kind">
        <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          <option value="checked">Done or not done</option>
          <option value="counted">A number the portal counts</option>
        </select>
      </Field>
      {kind === 'counted' && (
        <div className="mkpi-shape">
          <Field label="Number">
            <select value={metric} onChange={(e) => setMetric(e.target.value)}>
              {Object.entries(METRICS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Goal">
            <select value={comparator} onChange={(e) => setComparator(e.target.value)}>
              <option value=">=">At least</option><option value="<=">At most</option>
            </select>
          </Field>
          <Field label="Value"><input type="number" min={0} step="any" value={threshold} required onChange={(e) => setThreshold(e.target.value)} /></Field>
        </div>
      )}
      <button type="submit" className="btn btn-primary" disabled={action.busy}>Add template</button>
    </form>
  );
}
