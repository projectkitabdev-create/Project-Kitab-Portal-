import { useState, type ReactNode } from 'react';

/* The stops of the first-sign-in intro and their practice screens. Each practice screen is a
   small, real-looking piece of the portal with one thing to do; doing it calls done(), which
   unlocks Next. Nothing here reads or changes real data: the people in it are samples. */

export type Who = { first: string; name: string; initials: string; role: string; department: string };
export type Stop = {
  id: string; kicker: string; title: string; body: string;
  /** What to do on the practice screen. Stops without one (welcome, finish) are open at once. */
  task?: string;
  Practice?: (p: { who: Who; done: () => void }) => ReactNode;
  last?: boolean;
};

const Bar = ({ where }: { where: string }) => (
  <div className="pi-mock-bar"><span className="pi-wm" role="img" aria-label="Project Kitab" /><span className="pi-where">{where}</span></div>
);
const Mock = ({ where, children }: { where: string; children: ReactNode }) => (
  <div className="pi-mock"><Bar where={where} /><div className="pi-mock-body">{children}</div></div>
);

function HomePractice({ who, done }: { who: Who; done: () => void }) {
  const [started, setStarted] = useState(false);
  return (
    <Mock where="Today · practice">
      <p className="pi-h">Good morning, {who.first}</p>
      <p className="pi-sub">You have 1 overdue task.</p>
      <div className="pi-row is-late">
        <span className="pi-slip"><b>28</b><small>Nov</small></span>
        <span className="pi-text"><strong>Proofread the volunteer handbook</strong>
          <span className="pi-meta"><span className="pi-ref">TSK-0143</span><span>{who.department}</span></span></span>
        {started ? <span className="pi-chip pi-chip-doing">In progress</span>
          : <button type="button" className="pi-mbtn is-gold is-target" onClick={() => { setStarted(true); done(); }}>Continue</button>}
      </div>
      <div className="pi-row">
        <span className="pi-slip"><b>15</b><small>Dec</small></span>
        <span className="pi-text"><strong>Draft the December newsletter</strong>
          <span className="pi-meta"><span className="pi-ref">TSK-0140</span><span className="pi-chip pi-chip-review">With reviewer</span></span></span>
      </div>
    </Mock>
  );
}

function WorkPractice({ who, done }: { who: Who; done: () => void }) {
  const [sent, setSent] = useState(false);
  return (
    <Mock where="My work · practice">
      <p className="pi-sub"><span className="pi-ref">TSK-0143</span> · {who.department}</p>
      <p className="pi-h">Proofread the volunteer handbook</p>
      <div className="pi-row"><span className="pi-text"><strong>Status</strong><span className="pi-meta">Reviewer: Sample Director</span></span>
        {sent ? <span className="pi-chip pi-chip-review">With reviewer</span> : <span className="pi-chip pi-chip-doing">In progress</span>}</div>
      <div className="pi-row"><span className="pi-text"><strong>Link to your work</strong><span className="pi-meta">docs.example.org/handbook-v3</span></span></div>
      {sent ? <p className="pi-done">Sent. Sample Director has been told.</p>
        : <div><button type="button" className="pi-mbtn is-gold is-target" onClick={() => { setSent(true); done(); }}>Send for review</button></div>}
    </Mock>
  );
}

function InboxPractice({ done }: { who: Who; done: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Mock where={open ? 'Inbox' : 'Inbox · 1 unread'}>
      <button type="button" className={`pi-msg${open ? '' : ' is-unread'}`} onClick={() => { if (!open) { setOpen(true); done(); } }}>
        <strong>Changes requested on TSK-0140</strong><span className="pi-sub">Sample Director · 10 min ago</span>
        {open && <p>"Please add the event dates before it goes out." Open the task to make the change.</p>}
      </button>
      <div className="pi-msg"><strong>Welcome to Project Kitab</strong><span className="pi-sub">Human Resources · yesterday</span></div>
    </Mock>
  );
}

const PEOPLE: [string, string, number][] = [['SW', 'Sample Writer', 2], ['SV', 'Sample Volunteer', 0], ['SE', 'Sample Editor', 4]];
function TeamPractice({ who, done }: { who: Who; done: () => void }) {
  const [picked, setPicked] = useState('');
  return (
    <Mock where={`Department · ${who.department}`}>
      <p className="pi-h">Monsoon reading list</p>
      <p className="pi-sub">New task · due 12 Dec · reviewer: you</p>
      <div className="pi-people" role="group" aria-label="Assign to">
        {PEOPLE.map(([av, name]) => (
          <button key={name} type="button" className="pi-person" aria-pressed={picked === name} onClick={() => { setPicked(name); done(); }}>
            <span className="pi-av" aria-hidden="true">{av}</span>{name}
          </button>
        ))}
      </div>
      <p className="pi-sub">{PEOPLE.map(([, n, k]) => `${n} has ${k === 0 ? 'no' : k} open ${k === 1 ? 'task' : 'tasks'}`).join(' · ')}</p>
      {picked && <p className="pi-done">Assigned to {picked}. They will see it on their Today page.</p>}
    </Mock>
  );
}

function DashboardPractice({ who, done }: { who: Who; done: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Mock where="Dashboard · practice">
      <div className="pi-tiles">
        <div className="pi-tile"><b>42</b><span>active members</span></div>
        <button type="button" className={`pi-tile is-alert${open ? '' : ' pi-mbtn is-target'}`} onClick={() => { setOpen(true); done(); }}>
          <b>3</b><span>overdue tasks</span></button>
        <div className="pi-tile"><b>118</b><span>hours this month</span></div>
      </div>
      {open && (
        <div className="pi-row"><span className="pi-text"><strong>{who.department}</strong>
          <span className="pi-meta"><span>2 overdue</span><span>1 waiting for review</span><span>1 away today</span></span></span></div>
      )}
    </Mock>
  );
}

function RequestsPractice({ who, done }: { who: Who; done: () => void }) {
  const [accepted, setAccepted] = useState(false);
  return (
    <Mock where="Requests · for your department">
      <div className="pi-row"><span className="pi-text"><strong>Copy for the book drive poster</strong>
        <span className="pi-meta"><span className="pi-ref">REQ-0031</span><span>From PR and Outreach</span><span>needed by 9 Dec</span></span></span></div>
      {accepted ? <p className="pi-done">Accepted for {who.department}. It is now TSK-0151, due 9 Dec.</p> : (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="pi-mbtn is-gold is-target" onClick={() => { setAccepted(true); done(); }}>Accept</button>
          <button type="button" className="pi-mbtn">Return with a reason</button>
        </div>
      )}
    </Mock>
  );
}

const FIND = [['TSK-0140', 'Draft the December newsletter', 'Task'], ['TSK-0143', 'Proofread the volunteer handbook', 'Task'],
  ['REQ-0031', 'Copy for the book drive poster', 'Request'], ['DRV-0012', 'Reading circle at the library', 'Drive']] as const;
function FindPractice({ done }: { who: Who; done: () => void }) {
  const [q, setQ] = useState('');
  const [opened, setOpened] = useState(false);
  const v = q.trim().toLowerCase();
  return (
    <Mock where="Find">
      <label className="pi-find">
        <span className="pi-vh">Find a page or record</span>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        <input type="text" autoComplete="off" placeholder="Find…" value={q} onChange={(e) => setQ(e.target.value)} />
        <kbd>Ctrl K</kbd>
      </label>
      {opened ? <p className="pi-done">Opened TSK-0140 · Draft the December newsletter.</p> : (
        <div className="pi-results">
          {FIND.filter(([r, t]) => !v || `${r} ${t}`.toLowerCase().includes(v)).map(([r, t, k]) => (
            <button key={r} type="button" className="pi-result" onClick={() => { if (r === 'TSK-0140') { setOpened(true); done(); } }}>
              <span className="pi-ref">{r}</span><span>{t}</span><small>{k}</small>
            </button>
          ))}
        </div>
      )}
    </Mock>
  );
}

function RecordsPractice({ who, done }: { who: Who; done: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Mock where="Records">
      <div className="pi-row"><span className="pi-text"><strong>Draft the December newsletter</strong>
        <span className="pi-meta"><button type="button" className="pi-refbtn" onClick={() => { setOpen(true); done(); }}>TSK-0140</button>
          <span className="pi-chip pi-chip-review">Changes requested</span></span></span></div>
      {open && (
        <ol className="pi-history">
          <li><b>Changes requested</b> by Sample Director · today<br />"Please add the event dates."</li>
          <li><b>Sent for review</b> by Sample Writer · 2 Dec</li>
          <li><b>Assigned</b> to Sample Writer by {who.name} · 28 Nov</li>
        </ol>
      )}
    </Mock>
  );
}

function CardPractice({ who, done }: { who: Who; done: () => void }) {
  const [flipped, setFlipped] = useState(false);
  return (
    <button type="button" className={`pi-card${flipped ? ' is-flipped' : ''}`} aria-label="Turn your member card over" aria-pressed={flipped}
      onClick={() => { setFlipped(!flipped); done(); }}>
      <span className="pi-card-in">
        <span className="pi-face pi-front">
          <span className="pi-card-sky"><span className="pi-card-rays" /><span className="pi-card-photo">{who.initials}</span></span>
          <span className="pi-card-paper"><span className="pi-card-name">{who.name}</span><span className="pi-card-role">{who.role}</span>
            <span className="pi-card-tag">har haath mein kitab</span></span>
        </span>
        <span className="pi-face pi-back"><span className="pi-qr" /><b>Scan to verify</b><span>Shows a coordinator this membership is current</span></span>
      </span>
    </button>
  );
}

/** The stops this member sees, in order. Which ones depends on what they can do in the portal. */
export function stopsFor(who: Who, can: { work: boolean; team: boolean; dashboard: boolean; requests: boolean; records: boolean }): Stop[] {
  const all: (Stop | false)[] = [
    { id: 'welcome', kicker: 'Welcome', title: `${who.first}, step through.`,
      body: 'This is your way into Project Kitab\'s portal. It takes about five minutes and you only do it once. Every stop shows you one part, and you try it yourself on a practice screen: nothing you press here changes real work.' },
    { id: 'home', kicker: 'Today', title: 'Your day starts here.',
      body: 'Today lists everything assigned to you, by date: what is overdue, what is due in the next two weeks, and what comes later. One button on each row does the next thing.',
      task: 'Press Continue on the overdue task.', Practice: HomePractice },
    can.work && { id: 'my_work', kicker: 'My work', title: 'Finish it, then send it for review.',
      body: 'Every task moves through the same steps: To do, In progress, With reviewer, Approved. When you send work for review, your reviewer is told straight away.',
      task: 'Send the handbook for review.', Practice: WorkPractice },
    { id: 'inbox', kicker: 'Inbox', title: 'Nothing gets lost.',
      body: 'Approvals, change requests, new assignments and notes from the Council arrive here. The bell in the top bar shows how many are unread.',
      task: 'Open the unread message.', Practice: InboxPractice },
    can.team && { id: 'team', kicker: 'Your department', title: 'Give work to your team.',
      body: `As ${/^[AEIOU]/.test(who.role) ? 'an' : 'a'} ${who.role}, you assign your department's work, pick a reviewer and see who is carrying how much.`,
      task: 'Assign the reading list to someone.', Practice: TeamPractice },
    can.dashboard && { id: 'dashboard', kicker: 'Dashboard', title: 'The whole organisation at a glance.',
      body: 'Dashboard shows every department in numbers: people, open and overdue work, volunteering hours, drives, requests and campaigns. It names nobody; open a department\'s own pages to follow up.',
      task: 'Press the overdue number to see where it is.', Practice: DashboardPractice },
    can.requests && { id: 'requests', kicker: 'Requests', title: 'Departments ask each other.',
      body: 'When PR and Outreach needs copy, or Graphic Design needs volunteers, the request comes to your department. It is accepted, given a date, and becomes a task.',
      task: 'Accept the request from PR and Outreach.', Practice: RequestsPractice },
    { id: 'find', kicker: 'Find anything', title: 'Every record has a name you can find.',
      body: 'Tasks, requests, drives and people all have a reference like TSK-0140. Type part of a title or the reference into Find (Ctrl K on a laptop) and go straight there.',
      task: 'Type "news" and open the newsletter.', Practice: FindPractice },
    can.records && { id: 'records', kicker: 'History', title: 'Everything is on the record.',
      body: 'Project Kitab is becoming a registered organisation, so every change is kept: who did it, when and why. Press any reference to see its history.',
      task: 'Press TSK-0140 to see what happened to it.', Practice: RecordsPractice },
    { id: 'card', kicker: 'Your member card', title: 'This is you.',
      body: 'Your card lives on My profile. The code on the back lets a coordinator check your membership is current. You can add a photo and share the front to a story.',
      task: 'Turn your card over.', Practice: CardPractice },
    { id: 'finish', kicker: 'You are in', title: `Welcome to Project Kitab, ${who.first}.`,
      body: 'That is the portal. Getting started, in the menu under your name, has the same tour as a list whenever you want it.', last: true }
  ];
  return all.filter((s): s is Stop => Boolean(s));
}
