import { supabase } from '../lib/supabase';
import { useProfile, useSession, type Profile } from '../lib/session';
import { formatDate, humanize, rows, rpc, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { Notice, PageHeader } from '../components/Ui';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';

type Template = { template_id: string; scope_type: string; scope_id: string; title: string; description: string; version: number };
type Item = { template_id: string; item_id: string; title: string; description: string; required: boolean; estimated_minutes: number; sort_order: number };
type Run = { status: string; review_status: string; member_completed_at: string | null; review_note: string | null; reopen_reason: string | null };

/** Same rule as app.member_onboarding_templates: which templates apply to this member. */
function applies(t: Template, p: Profile): boolean {
  switch (t.scope_type) {
    case 'organisation': return true;
    case 'department': return p.departments.includes(t.scope_id);
    case 'tier': return p.member.memberType === 'regular_member' && p.member.tier === t.scope_id;
    case 'role': return t.scope_id !== 'regular_member' && p.roles.some((r) => r.roleCode === t.scope_id);
    default: return false;
  }
}

export function OnboardingPage() {
  const profile = useProfile();
  const { can } = useSession();
  const { byId } = useDepartments();
  const me = profile.member.memberId;
  const { data, error, loading, reload } = useLoad(async () => {
    const [templates, items, done, runs] = await Promise.all([
      rows<Template>(supabase.from('onboarding_templates').select('template_id, scope_type, scope_id, title, description, version').eq('status', 'published')),
      rows<Item>(supabase.from('onboarding_template_items').select('template_id, item_id, title, description, required, estimated_minutes, sort_order').order('sort_order')),
      rows<{ template_id: string; item_id: string }>(supabase.from('onboarding_item_completions').select('template_id, item_id').eq('member_id', me)),
      rows<Run>(supabase.from('onboarding_runs').select('status, review_status, member_completed_at, review_note, reopen_reason').eq('member_id', me))
    ]);
    return { templates, items, done, run: runs[0] ?? null };
  }, [me]);
  const action = useAction(reload);

  if (error && !data) return <div className="page"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  if (loading && !data) return <div className="page"><SkeletonList label="Loading your induction" /></div>;

  const mine = data!.templates.filter((t) => applies(t, profile));
  const doneKeys = new Set(data!.done.map((d) => `${d.template_id}/${d.item_id}`));
  const required = data!.items.filter((i) => i.required && mine.some((t) => t.template_id === i.template_id));
  const completed = required.filter((i) => doneKeys.has(`${i.template_id}/${i.item_id}`)).length;
  const run = data!.run;
  const locked = run?.review_status === 'approved' || run?.status === 'completed';
  const editable = can('onboarding.complete.self') && !locked;

  const scopeText = (t: Template) => t.scope_type === 'department' ? `Department · ${departmentName(byId, t.scope_id)}`
    : t.scope_type === 'organisation' ? 'Everyone' : `${humanize(t.scope_type)} · ${humanize(t.scope_id)}`;

  return (
    <div className="page">
      <PageHeader eyebrow="Onboarding" title="Your induction" lead="Work through each step. When every required step is done, HR reviews your induction." />
      <section className="card" aria-labelledby="progress-heading">
        <h2 id="progress-heading">{completed} of {required.length} required steps done</h2>
        <progress className="progress" max={Math.max(required.length, 1)} value={completed} aria-labelledby="progress-heading" />
        {run && (
          <p className="muted">Status: {humanize(run.status)} · Review: {humanize(run.review_status)}
            {run.member_completed_at && ` · completed ${formatDate(run.member_completed_at)}`}</p>
        )}
        {run?.reopen_reason && <p className="quote"><strong>Reopened:</strong> {run.reopen_reason}</p>}
        {run?.review_note && <p className="quote"><strong>Reviewer note:</strong> {run.review_note}</p>}
      </section>
      <Notice notice={action.notice} />
      {mine.length === 0 ? (
        <EmptyState title="No induction steps yet">Induction templates are published by administrators. They will appear here when ready.</EmptyState>
      ) : mine.map((t) => (
        <section key={t.template_id} className="card" aria-labelledby={`tpl-${t.template_id}`}>
          <h2 id={`tpl-${t.template_id}`}>{t.title}</h2>
          <p className="muted">{scopeText(t)} · version {t.version}</p>
          {t.description && <p>{t.description}</p>}
          <ul className="checklist">
            {data!.items.filter((i) => i.template_id === t.template_id).map((i) => {
              const checked = doneKeys.has(`${t.template_id}/${i.item_id}`);
              return (
                <li key={i.item_id}>
                  <label className="check-row">
                    <input type="checkbox" checked={checked} disabled={!editable || !i.required || action.busy}
                      onChange={(e) => void action.run(() => rpc('set_onboarding_item',
                        { p_template_id: t.template_id, p_item_id: i.item_id, p_completed: e.target.checked }),
                        e.target.checked ? 'Step completed.' : 'Step reopened.')} />
                    <span>
                      <strong>{i.title}</strong>
                      <span className="muted"> · about {i.estimated_minutes} min{i.required ? '' : ' · optional'}</span>
                      <br />{i.description}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
