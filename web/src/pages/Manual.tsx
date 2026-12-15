import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useProfile, useSession } from '../lib/session';
import { inGroup, useCanSeeCouncil, useManagedDepartments } from '../lib/access';
import { useNavItems } from '../components/AppShell';
import { PageHeader, PageTabs, ViewSwitch, useTab } from '../components/Ui';
import { GuidePage } from './Guide';
import { EmptyState } from '../components/States';
import { AUDIENCE_LABELS, MANUAL, type Audience, type Topic } from '../lib/manual';

/** **Button** in the manual's text becomes bold, so button names stand out. */
export function Marked({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return <>{parts.map((p, i) => (i % 2 === 1 ? <strong key={i}>{p}</strong> : <Fragment key={i}>{p}</Fragment>))}</>;
}

/** Which parts of the manual are this member's: everyone's, plus the roles they hold. */
function useAudiences(): Set<Audience> {
  const profile = useProfile();
  const { can } = useSession();
  const managed = useManagedDepartments();
  const council = useCanSeeCouncil();
  const roles = new Set(profile.roles.map((r) => r.roleCode));
  const mine = new Set<Audience>(['everyone']);
  if (managed.length > 0 || inGroup(profile, 'department_head')) mine.add('head');
  if (roles.has('hr_admin') || roles.has('department_hr') || can('hr.members.manage')) mine.add('hr');
  if (roles.has('integrated_operations') || roles.has('integrated_operations_director')) mine.add('io');
  if (council || inGroup(profile, 'board')) mine.add('board');
  return mine;
}

const plain = (t: string) => t.replace(/\*\*/g, '');
const topicText = (t: Topic) => [t.title, t.what, t.who ?? '', ...(t.steps ?? []), ...(t.rules ?? []), ...(t.next ?? [])].map(plain).join(' ').toLowerCase();

/**
 * The Portal Manual: every task, by role, with the steps, the rules and who is told next.
 * It opens on the member's own roles; "Every role" shows the rest. Print gives a clean copy to share.
 */
export function ManualPage() {
  const tabs = [{ value: 'overview', label: 'Overview' }, { value: 'manual', label: 'Manual' }];
  const switcher = <PageTabs tabs={tabs} />;
  // Getting started became the first tab on 12 Dec 2026 (owner's page merges).
  return useTab(tabs) === 'manual' ? <ManualBody tabs={switcher} /> : <GuidePage tabs={switcher} />;
}

function ManualBody({ tabs }: { tabs: ReactNode }) {
  const mine = useAudiences();
  const visible = new Set(useNavItems().filter((n) => n.show).map((n) => n.to));
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();

  const sections = useMemo(() => MANUAL
    .filter((s) => scope === 'all' || mine.has(s.audience))
    .map((s) => ({ ...s, topics: s.topics.filter((t) => !q || q.split(/\s+/).every((w) => topicText(t).includes(w))) }))
    .filter((s) => s.topics.length > 0), [scope, mine, q]);
  const found = sections.reduce((n, s) => n + s.topics.length, 0);
  const [picked, setPicked] = useState('');
  const keys = sections.flatMap((s) => s.topics.map((t) => `${s.id}-${t.id}`));
  const shown = keys.includes(picked) ? picked : keys[0] ?? '';
  const forYou = [...mine].filter((a) => a !== 'everyone').map((a) => AUDIENCE_LABELS[a]);

  return (
    <div className="page box manual">
      <PageHeader eyebrow="Help" title="Portal manual"
        lead="How to do each task in the portal: who can do it, the steps, the rules, and who is told next."
        action={<button type="button" className="btn btn-secondary" onClick={() => window.print()}>Print</button>} />
      {tabs}

      <div className="manual-controls">
        <label className="field manual-search">
          <span className="field-label">Search the manual</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="For example: leave, briefing, 15 minutes" />
        </label>
        <ViewSwitch label="Show" value={scope} onChange={setScope}
          options={[{ value: 'mine', label: 'For you' }, { value: 'all', label: 'Every role' }]} />
      </div>
      <p className="muted manual-scope" role="status">
        {scope === 'mine'
          ? `For you: every member${forYou.length ? `, plus ${forYou.join(', ')}` : ''}.`
          : 'Every role. You can open only the pages your own roles allow.'}
        {q ? ` ${found === 1 ? '1 task matches' : `${found} tasks match`}.` : ''}
      </p>

      {sections.length === 0 ? (
        <EmptyState title="Nothing matches">Try another word, or switch to <strong>Every role</strong>.</EmptyState>
      ) : (
        <>
          <div className="manual-layout">
          <nav className="manual-toc" aria-label="Contents">
            <h2 className="visually-hidden">Contents</h2>
            <ol>
              {sections.map((s) => (
                <li key={s.id}>
                  <span className="manual-toc-section">{s.title}</span>
                  <ul>{s.topics.map((t) => {
                    const key = `${s.id}-${t.id}`;
                    return (
                      <li key={t.id}>
                        <button type="button" className={`manual-pick${key === shown ? ' is-on' : ''}`} aria-current={key === shown ? 'true' : undefined}
                          onClick={() => setPicked(key)}>
                          <b>{t.title}</b>
                          <small>{t.steps?.length ? `${t.steps.length} ${t.steps.length === 1 ? 'step' : 'steps'}` : 'Rules'}</small>
                        </button>
                      </li>
                    );
                  })}</ul>
                </li>
              ))}
            </ol>
          </nav>
          <div className="manual-stage">
          {sections.map((s) => (
            <section key={s.id} className={`manual-section${s.topics.some((t) => `${s.id}-${t.id}` === shown) ? ' has-shown' : ''}`} aria-labelledby={`manual-${s.id}`}>
              <h2 id={`manual-${s.id}`}>{s.title}</h2>
              <p className="muted">{s.lead}</p>
              {s.topics.map((t) => (
                <article key={t.id} id={`manual-${s.id}-${t.id}`} className={`card manual-topic${`${s.id}-${t.id}` === shown ? ' is-shown' : ''}`} aria-labelledby={`manual-${s.id}-${t.id}-h`}>
                  <h3 id={`manual-${s.id}-${t.id}-h`}>{t.title}</h3>
                  <p><Marked text={t.what} /></p>
                  {t.who && <p><span className="manual-label">Who can do it:</span> <Marked text={t.who} /></p>}
                  {t.steps && t.steps.length > 0 && (
                    <><h4>How</h4><Steps steps={t.steps} searching={Boolean(q)} label={t.title} /></>
                  )}
                  {t.rules && t.rules.length > 0 && (
                    <><h4>{t.steps || t.who ? 'Rules' : 'In short'}</h4><ul className="manual-list">{t.rules.map((x, i) => <li key={i}><Marked text={x} /></li>)}</ul></>
                  )}
                  {t.next && t.next.length > 0 && (
                    <><h4>What happens next</h4><ul className="manual-list">{t.next.map((x, i) => <li key={i}><Marked text={x} /></li>)}</ul></>
                  )}
                  {t.page && visible.has(t.page.to.split('?')[0]) && (
                    <p className="manual-open"><Link className="btn btn-text" to={t.page.to}>Open {t.page.label}</Link></p>
                  )}
                </article>
              ))}
            </section>
          ))}
          </div>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * A topic's steps, played one at a time (Geometry Box D): dots for progress, Back and Next.
 * "Show all steps" lists them; a search or a printout always gets the full list.
 */
function Steps({ steps, searching, label }: { steps: string[]; searching: boolean; label: string }) {
  const [i, setI] = useState(0);
  const [all, setAll] = useState(false);
  const list = <ol className="manual-list">{steps.map((x, n) => <li key={n}><Marked text={x} /></li>)}</ol>;
  if (all || searching || steps.length < 2) return list;
  const last = i === steps.length - 1;
  return (
    <>
      <div className="mplayer" role="group" aria-label={`${label}: steps`}>
        <ol className="mdots" aria-hidden="true">{steps.map((_, n) => <li key={n} className={n < i ? 'is-past' : n === i ? 'is-now' : undefined} />)}</ol>
        <p className="mstep" aria-live="polite">
          <span className="mnum" aria-hidden="true">{i + 1}</span>
          <span><span className="visually-hidden">Step {i + 1} of {steps.length}: </span><Marked text={steps[i]} /></span>
        </p>
        <div className="actions">
          <button type="button" className="btn btn-secondary" disabled={i === 0} onClick={() => setI(i - 1)}>Back</button>
          {last ? <button type="button" className="btn btn-secondary" onClick={() => setI(0)}>Start again</button>
            : <button type="button" className="btn btn-primary" onClick={() => setI(i + 1)}>Next step</button>}
          <button type="button" className="btn btn-text" onClick={() => setAll(true)}>Show all steps</button>
        </div>
      </div>
      <div className="manual-print-only">{list}</div>
    </>
  );
}
