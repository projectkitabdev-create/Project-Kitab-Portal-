import { Link } from 'react-router-dom';
import { useProfile } from '../lib/session';
import { inGroup, type RoleGroup } from '../lib/access';
import { useNavItems } from '../components/AppShell';
import type { ReactNode } from 'react';
import { PageHeader } from '../components/Ui';

type Step = { to: string; title: string; what: string; practice?: string };
/** roles: who the section is for (any of them); none means everyone. */
/* A section shows to members in one of its groups (role groups, migration 4100) or holding one of its roles
   (single offices that are not a group). With neither, it shows to everyone. */
type Section = { id: string; title: string; lead: string; groups?: RoleGroup[]; roles?: string[]; steps: Step[] };

/**
 * Getting started: a short tour of the portal, built from the pages this person can actually open,
 * so a member, a department head, HR, Integrated Operations and the board each see their own.
 */
const SECTIONS: Section[] = [
  { id: 'everyone', title: 'Everyone', lead: 'What every member uses each week.', steps: [
    { to: '/inbox', title: 'Inbox', what: 'Everything addressed to you: new tasks, replies, approvals. Open each one from here.' },
    { to: '/work', title: 'My work', what: 'Your tasks. Move them through their stages, then send them for review.' },
    { to: '/requests', title: 'Requests', what: 'Ask another department for copy, design, volunteers or an introduction, instead of a private message.',
      practice: 'Accept the “copy for a recruitment carousel” request and name yourself the owner.' },
    { to: '/drives', title: 'Drives', what: 'Say you’re going, confirm two days before, and see your hours after.',
      practice: 'Say you’re going to the practice reading circle, then pull out.' }
  ] },
  { id: 'heads', title: 'Department heads', lead: 'Running your department.', groups: ['department_head'], steps: [
    { to: '/workspace', title: 'Workspace', what: 'Your department’s board: who is doing what, at which stage, and what is waiting for you.' },
    { to: '/workspace', title: 'Review and Team', what: 'On your Board: review submissions, cancel tasks, and see who needs a follow-up.',
      practice: 'Review the practice blog post: approve it, or ask for changes with a note.' },
    { to: '/issues', title: 'Issues', what: 'Answer within 24 hours and settle within 48, or send it up the ladder with a recommendation.',
      practice: 'Answer “two volunteers edited the same draft”, then try escalating it.' },
    { to: '/workflows', title: 'Workflows', what: 'Design the stages your department’s tasks go through. HR and Integrated Operations approve it first.',
      practice: 'Design a small workflow for a practice department and send it for approval.' }
  ] },
  { id: 'hr-io', title: 'Human Resources and Integrated Operations', lead: 'Approvals and the middle of the ladder.', roles: ['hr_admin', 'integrated_operations', 'integrated_operations_director'], steps: [
    { to: '/workflows', title: 'Workflow approvals', what: 'Both of you approve every new workflow; HR notes which policy it updated. Either can send it back.',
      practice: 'Approve or send back “Practice: newsletter issue”.' },
    { to: '/issues', title: 'Issues at the IO step', what: 'Issues a department couldn’t settle come to Integrated Operations next.',
      practice: 'Pick up “print shop missed the poster date”.' },
    { to: '/members', title: 'Members', what: 'Invite people, review onboarding and change departments.' },
    { to: '/dashboard', title: 'Dashboard', what: 'Delivery across the organisation today, and who needs a follow-up.' }
  ] },
  { id: 'board', title: 'Executive Council and Managing Trustees', lead: 'Decisions that come to the board.', groups: ['board'], steps: [
    { to: '/issues', title: 'Board issues', what: 'Tag each escalation as allowed or unauthorised, then settle it. The Friday digest sums up the week.',
      practice: 'Tag “a sponsor offered to pay for banners”, then settle it with an outcome.' },
    { to: '/council', title: 'Council', what: 'Appointments, votes, policy and decisions, with every approval on record.' }
  ] }
];

/** Short walkthrough clips (captions only, made-up data). Each shows to the people it is for, like the sections below. */
type Clip = { n: number; title: string; what: string; secs: number; groups?: RoleGroup[]; roles?: string[] };
const CLIPS: Clip[] = [
  { n: 1, title: 'Everyone', what: 'Home, the left rail, your work, messages and inbox.', secs: 30 },
  { n: 2, title: 'Volunteers and tiers', what: 'Induction, your card, hours, drives, leave and complaints.', secs: 39 },
  { n: 7, title: 'Messages', what: 'Polls, events, Meet links, mentions and channel rules.', secs: 31 },
  { n: 3, title: 'Managers and directors', what: 'Assign and review work, requests, reports and drives.', secs: 33, groups: ['department_head'] },
  { n: 4, title: 'HR', what: 'Members, inductions, conduct, leave and interns.', secs: 29, roles: ['hr_admin', 'department_hr'] },
  { n: 5, title: 'Operations and Campaigns', what: 'Issues, campaigns and partners.', secs: 24, roles: ['integrated_operations', 'integrated_operations_director', 'campaigns_leadership'] },
  { n: 6, title: 'Council and Managing Trustee', what: 'Votes, administration, dashboard and records.', secs: 26, groups: ['board'] }
];

/** The Manual's Overview tab (it was the Getting started page until 12 Dec 2026). */
export function GuidePage({ tabs }: { tabs?: ReactNode }) {
  const profile = useProfile();
  const visible = new Set(useNavItems().filter((n) => n.show).map((n) => n.to));
  const practice = profile.departments.some((d) => d.startsWith('practice_'));
  const mine = new Set(profile.roles.map((r) => r.roleCode));
  const sections = SECTIONS.filter((s) => (!s.roles && !s.groups) || s.roles?.some((r) => mine.has(r)) || s.groups?.some((g) => inGroup(profile, g))).map((s) => ({ ...s, steps: s.steps.filter((x) => visible.has(x.to)) })).filter((s) => s.steps.length > 0);

  const clips = CLIPS.filter((c) => (!c.roles && !c.groups) || c.roles?.some((r) => mine.has(r)) || c.groups?.some((g) => inGroup(profile, g)));

  return (
    <div className="page box">
      <PageHeader eyebrow="Help" title="Portal manual"
        lead="A short tour of the pages you can use. Each part opens the real page." />
      {tabs}
      {practice && (
        <section className="card guide-practice" aria-labelledby="practice-heading">
          <h2 id="practice-heading">Try it in the practice area</h2>
          <p>Two pretend departments, <strong>Practice: Writing desk</strong> and <strong>Practice: Design desk</strong>, are yours to try things in. You manage both.
            Their tasks, requests, issues and drive are made up, and the people in them are not real. Everything there is removed after the trial.</p>
          <p className="muted">Work in your own department stays real, so practise only on items that start with “Practice”.</p>
        </section>
      )}
      <section className="guide-videos" aria-labelledby="guide-watch">
        <h2 id="guide-watch">Watch: short walkthroughs</h2>
        <p className="muted">Under a minute each, with captions. Pick the one for your role.</p>
        <ul className="guide-clips">
          {clips.map((c) => (
            <li key={c.n} className="card">
              <video controls preload="none" playsInline poster={`/guides/part-${c.n}.jpg`} src={`/guides/part-${c.n}.mp4`}
                aria-label={`Walkthrough: ${c.title}`} />
              <h3>{c.title} <span className="muted">· {c.secs} s</span></h3>
              <p className="muted">{c.what}</p>
            </li>
          ))}
        </ul>
      </section>
      <p className="muted">Need the steps for a task? The <Link to="/manual?view=manual">Manual tab</Link> covers each one: who can do it, how, the rules, and who is told next.</p>
      {sections.map((s) => (
        <section key={s.id} aria-labelledby={`guide-${s.id}`}>
          <h2 id={`guide-${s.id}`}>{s.title}</h2>
          <p className="muted">{s.lead}</p>
          <ol className="guide-steps">
            {s.steps.map((x) => (
              <li key={x.to + x.title}>
                <Link to={x.to} className="guide-step press">
                  <span className="guide-step-title">{x.title}</span>
                  <span>{x.what}</span>
                  {practice && x.practice && <span className="guide-try"><strong>Try:</strong> {x.practice}</span>}
                </Link>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
