import { useState, type ReactNode } from 'react';
import { formatDate, rpc, useAction, useLoad } from '../lib/data';
import { istToday } from '../lib/kpis';
import { useProfile } from '../lib/session';
import { useCanSeePartners } from '../lib/access';
import { Field, Notice, PageHeader, PageTabs, Reveal, Status, useTab } from '../components/Ui';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';
import { Drawer } from '../components/Drawer';
import { DonorMoney, Money, useMoney } from '../components/fundraising/Money';
import { PublicPage } from '../components/fundraising/PublicPage';

/**
 * Fundraising (docs/departments/fundraising.md, releases 1 and 2): donors, their timeline, follow-ups and
 * enquiries. The server decides who sees what. Contact details stay hidden until someone opens them,
 * and each opening is logged. Nothing on this page is kept on the device for offline use.
 */

const KINDS: Record<string, string> = { person: 'Person', household: 'Household', organisation: 'Organisation' };
const SOURCES: Record<string, string> = {
  event: 'An event', referral: 'Someone introduced them', website: 'The website', social: 'Social media', partner: 'A partner',
  approached: 'We approached them', enquiry: 'They asked us', other: 'Other'
};
const CONTACTS: Record<string, string> = {
  call: 'Call', meeting: 'Meeting', email: 'Email', message: 'Message', visit: 'Visit', event: 'Event', thank_you: 'Thank-you', note: 'Note'
};
const TOPICS: Record<string, string> = {
  question: 'A question', company: 'Company support', books: 'Donating books', receipt: 'A receipt', details: 'Their own details', other: 'Something else'
};
const HOW: Record<string, string> = { in_person: 'in person', phone: 'by phone', email: 'by email', message: 'by message', form: 'on a form' };
const EVENTS: Record<string, string> = {
  added: 'Added', edited: 'Details changed', contact_saved: 'Contact details changed', handover: 'Handed over', merged: 'Merged with', unmerged: 'Separated from', erased: 'Removed'
};

type Me = { level: 'lead' | 'desk' | 'team' | null; canAdd: boolean; manages: string[]; live: boolean };
type Row = {
  donor_id: string; name: string; kind: string; city: string | null; source: string | null; name_private: boolean; can_open: boolean;
  owner_member_id: string | null; owner_name: string | null; is_mine: boolean; next_step: string | null; next_step_due: string | null;
  overdue: boolean; last_contact_on: string | null;
};
type Donor = Omit<Row, 'can_open' | 'is_mine' | 'overdue'> & {
  source: string; partner_id: string | null; partner_name: string | null; can_edit: boolean; can_reveal: boolean; can_lead: boolean;
};
type Detail = {
  donor: Donor; has: { email: boolean; phone: boolean; address: boolean };
  updates: { agreed: boolean; how: string; at: string } | null;
  merged: { donor_id: string; name: string }[];
  interactions: { interaction_id: string; kind: string; happened_on: string; summary: string; by: string | null }[];
  enquiries: { enquiry_id: string; topic: string; message: string; status: string; outcome: string | null; created_at: string }[];
  events: { kind: string; note: string | null; by: string | null; at: string }[];
  opened: { by: string | null; at: string }[] | null;
};
type ContactDetails = { email: string | null; phone: string | null; address?: string | null };
type Enquiry = {
  enquiry_id: string; topic: string; name: string; message: string; has_email: boolean; has_phone: boolean; owner_member_id: string | null;
  owner_name: string | null; is_mine: boolean; can_reveal: boolean; due_on: string; overdue: boolean; status: string; outcome: string | null;
  donor_id: string | null; created_at: string;
};
type Person = { member_id: string; display_name: string; reason: string; department_id: string | null; added_by: string | null; can_remove: boolean };
type Named = { member_id: string; display_name: string };
type Action = ReturnType<typeof useAction>;
/** What the drawer shows. An enquiry can start a new donor. */
type Open = { kind: 'donor'; id: string } | { kind: 'add'; from?: Enquiry } | { kind: 'enquiry' };

const FRESH = { cacheKey: false } as const;
const options = (o: Record<string, string>) => Object.entries(o).map(([k, l]) => <option key={k} value={k}>{l}</option>);

export function FundraisingPage() {
  const me = useLoad(() => rpc<Me>('fundraising_me'), [], FRESH);
  if (me.error && !me.data) return <div className="page page-wide box"><ErrorState message={me.error} onRetry={() => void me.reload()} /></div>;
  if (!me.data) return <div className="page page-wide box"><SkeletonList label="Loading Fundraising" /></div>;
  if (!me.data.level) return <div className="page page-wide box"><EmptyState title="Fundraising is not open to you">Ask the head of PR and Outreach or Fundraising to add you.</EmptyState></div>;
  return <Desk me={me.data} />;
}

function Desk({ me }: { me: Me }) {
  const [open, setOpen] = useState<Open | null>(null);
  const donors = useLoad(() => rpc<Row[]>('donor_board'), [], FRESH);
  const enquiries = useLoad(() => rpc<Enquiry[]>('donor_enquiry_board'), [], FRESH);
  const money = useMoney();
  const action = useAction(async () => { await Promise.all([donors.reload(), enquiries.reload(), money.reload()]); });
  const list = donors.data ?? [];
  const waiting = (enquiries.data ?? []).filter((e) => e.status === 'open');
  const tabs = [
    { value: 'today', label: 'Today' }, { value: 'donors', label: `Donors (${list.length})` },
    { value: 'enquiries', label: `Enquiries${waiting.length ? ` (${waiting.length})` : ''}` }, { value: 'money', label: 'Money' }, { value: 'page', label: 'Public page' }, { value: 'people', label: 'Who has access' }
  ];
  const tab = useTab(tabs);
  const error = donors.error || enquiries.error;
  const show = (id: string) => setOpen({ kind: 'donor', id });
  const close = () => setOpen(null);
  const label = open?.kind === 'donor' ? 'Donor' : open?.kind === 'add' ? 'Add a donor' : 'Write down an enquiry';

  return (
    <div className="page page-wide box partners fundraising">
      <PageHeader eyebrow="Donors and follow-ups" title="Fundraising"
        lead="Everyone who gives or might give, who looks after them, and what happens next."
        action={me.canAdd ? <button type="button" className="btn btn-primary" onClick={() => setOpen({ kind: 'add' })}>Add a donor</button> : undefined} />
      {!me.live && (
        <p className="notice fundraising-practice"><strong>Practice only.</strong> Use made-up people for now. Emails must end in example.org, and phone numbers must start with 00000.
          Everything here is deleted before real donors are added.</p>
      )}
      {!open && <Notice notice={action.notice} />}
      {open && (
        <Drawer beside={open.kind === 'donor'} key={open.kind === 'donor' ? open.id : open.kind} label={label} onClose={close}>
          <button type="button" className="btn btn-secondary drawer-close" onClick={close}>Close<span className="visually-hidden"> {label.toLowerCase()}</span></button>
          {open.kind !== 'donor' && <Notice notice={action.notice} />}
          {open.kind === 'add' && <AddDonor me={me} from={open.from} action={action} onDone={show} />}
          {open.kind === 'enquiry' && <AddEnquiry action={action} onDone={close} />}
          {open.kind === 'donor' && <Record id={open.id} rows={list} money={money} onChanged={() => { void donors.reload(); void enquiries.reload(); void money.reload(); }} onGone={close} />}
        </Drawer>
      )}
      <PageTabs tabs={tabs} />
      {error && !(donors.data && enquiries.data) ? <ErrorState message={error} onRetry={() => { void donors.reload(); void enquiries.reload(); }} />
        : !donors.data || !enquiries.data ? <SkeletonList label="Loading donors" />
        : tab === 'money' ? <Money board={money} donors={list.filter((d) => d.can_open)} action={action} onDonor={show} />
        : tab === 'page' ? <PublicPage action={action} />
        : tab === 'people' ? <People me={me} />
        : tab === 'enquiries' ? <Enquiries me={me} list={enquiries.data} action={action} onAdd={() => setOpen({ kind: 'enquiry' })} onDonor={show} onMakeDonor={(from) => setOpen({ kind: 'add', from })} />
        : tab === 'donors' ? <Donors me={me} list={list} action={action} onOpen={show} />
        : <Today me={me} list={list} waiting={waiting} action={action} onOpen={show} />}
    </div>
  );
}

function Stat({ label, n, hint, alert }: { label: string; n: number; hint: string; alert?: boolean }) {
  return (
    <div className={`stat${alert && n > 0 ? ' is-alert' : ''}`}>
      <span className="stat-label">{label}</span><span className="stat-n">{n}</span><span className="stat-hint">{hint}</span>
    </div>
  );
}

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return <section className="partner-section" aria-label={title}><h3>{title}{count !== undefined && <span className="subtle"> · {count}</span>}</h3>{children}</section>;
}

function Samples({ me, action }: { me: Me; action: Action }) {
  if (me.live || me.level !== 'lead') return null;
  return <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => void action.run(() => rpc('load_sample_donors'), 'Sample donors added.')}>Add sample donors</button>;
}

function Today({ me, list, waiting, action, onOpen }: { me: Me; list: Row[]; waiting: Enquiry[]; action: Action; onOpen: (id: string) => void }) {
  const [everyone, setEveryone] = useState(!me.canAdd || me.level === 'lead');
  const today = istToday();
  const week = new Date(Date.parse(today) + 7 * 86_400_000).toISOString().slice(0, 10);
  const due = list.filter((d) => d.next_step_due && d.next_step_due <= week && (everyone || d.is_mine)).sort((a, b) => a.next_step_due!.localeCompare(b.next_step_due!));
  const lost = list.filter((d) => !d.owner_member_id);
  if (list.length === 0 && waiting.length === 0) {
    return <EmptyState title="No donors yet" action={<Samples me={me} action={action} />}>{me.canAdd ? 'Add the first donor with the button above.' : 'Donors show here once someone adds them.'}</EmptyState>;
  }
  return (
    <>
      <section className="stats" aria-label="Summary">
        <Stat label="Follow-ups overdue" n={list.filter((d) => d.overdue).length} hint="Past their date" alert />
        <Stat label="Enquiries waiting" n={waiting.length} hint={`${waiting.filter((e) => e.overdue).length} past two working days`} alert={waiting.some((e) => e.overdue)} />
        <Stat label="No one looks after" n={lost.length} hint="Donors without an owner" alert />
        <Stat label="Donors" n={list.length} hint="People, households, organisations" />
      </section>
      <section aria-labelledby="fr-due" className="stack">
        <div className="fundraising-head"><h2 id="fr-due">Follow-ups this week</h2>
          {me.canAdd && <button type="button" className="btn btn-text" aria-pressed={everyone} onClick={() => setEveryone(!everyone)}>{everyone ? 'Show only mine' : 'Show everyone’s'}</button>}</div>
        {due.length === 0 ? <p className="muted">Nothing is due in the next seven days.</p>
          : <ul className="partner-list">{due.map((d) => <DonorRow key={d.donor_id} d={d} onOpen={onOpen} />)}</ul>}
      </section>
      {lost.length > 0 && (
        <section aria-labelledby="fr-lost" className="stack"><h2 id="fr-lost">Needs someone to look after them</h2>
          <ul className="partner-list">{lost.map((d) => <DonorRow key={d.donor_id} d={d} onOpen={onOpen} />)}</ul></section>
      )}
    </>
  );
}

function Donors({ me, list, action, onOpen }: { me: Me; list: Row[]; action: Action; onOpen: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [mine, setMine] = useState(false);
  const find = q.trim().toLowerCase();
  const shown = list.filter((d) => (!kind || d.kind === kind) && (!mine || d.is_mine) && (!find || `${d.name} ${d.city ?? ''} ${d.owner_name ?? ''}`.toLowerCase().includes(find)));
  if (list.length === 0) return <EmptyState title="No donors yet" action={<Samples me={me} action={action} />}>{me.canAdd ? 'Add the first donor with the button above.' : 'Donors show here once someone adds them.'}</EmptyState>;
  return (
    <>
      <div className="fundraising-filters">
        <Field label="Find"><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, city or who looks after them" /></Field>
        <Field label="Kind"><select value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All</option>{options(KINDS)}</select></Field>
        {me.canAdd && <label className="check"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Only mine</label>}
      </div>
      {shown.length === 0 ? <p className="muted">No donor matches that.</p>
        : <ul className="partner-list">{shown.map((d) => <DonorRow key={d.donor_id} d={d} onOpen={onOpen} />)}</ul>}
    </>
  );
}

function DonorRow({ d, onOpen }: { d: Row; onOpen: (id: string) => void }) {
  const inner = (
    <>
      <span className="partner-name">{d.name}</span>
      <span className="subtle">{[KINDS[d.kind], d.city, d.last_contact_on ? `last contact ${formatDate(d.last_contact_on)}` : d.can_open ? 'no contact logged' : null].filter(Boolean).join(' · ')}</span>
      <span className="partner-owner">{d.owner_name ? `Looked after by ${d.owner_name}${d.is_mine ? ' (you)' : ''}` : 'No one looks after them yet'}</span>
      {d.next_step && <span className="partner-next">{d.next_step} · {d.overdue ? <strong>overdue since {formatDate(d.next_step_due)}</strong> : `by ${formatDate(d.next_step_due)}`}</span>}
      {d.name_private && d.can_open && <span className="partner-flags"><span className="badge-soft">Name kept private</span></span>}
    </>
  );
  return <li>{d.can_open
    ? <button type="button" className={`partner-row${d.overdue ? ' is-due' : ''}`} onClick={() => onOpen(d.donor_id)}>{inner}</button>
    : <div className="partner-row is-closed">{inner}</div>}</li>;
}

function OwnerSelect({ value, onChange, first, skip }: { value: string; onChange: (v: string) => void; first: string; skip?: string | null }) {
  const owners = useLoad(() => rpc<Named[]>('donor_owners'), [], FRESH);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{first}</option>
      {(owners.data ?? []).filter((o) => o.member_id !== skip).map((o) => <option key={o.member_id} value={o.member_id}>{o.display_name}</option>)}
    </select>
  );
}

type Duplicate = { donor_id: string; name: string; city: string | null; owner_name: string | null; matched: string };

function AddDonor({ me, from, action, onDone }: { me: Me; from?: Enquiry; action: Action; onDone: (id: string) => void }) {
  const mine = useProfile().member.memberId;
  const [f, setF] = useState({ name: from?.name ?? '', kind: from?.topic === 'company' ? 'organisation' : 'person', city: '', source: from ? 'enquiry' : 'event', email: '', phone: '', address: '', owner: '' });
  const [hidden, setHidden] = useState(false);
  const [sure, setSure] = useState(false);
  const [found, setFound] = useState<Duplicate[]>([]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setF({ ...f, [k]: e.target.value }); setSure(false); };
  const check = () => {
    if (f.name.trim().length < 3 && !f.email && !f.phone) return;
    rpc<Duplicate[]>('donor_duplicates', { p_name: f.name, p_email: f.email || null, p_phone: f.phone || null }).then(setFound).catch(() => setFound([]));
  };
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault();
      let id = '';
      const ok = await action.run(async () => {
        const r = await rpc<{ donorId: string }>('add_donor', {
          p_name: f.name, p_kind: f.kind, p_city: f.city || null, p_source: f.source, p_email: f.email || null, p_phone: f.phone || null, p_address: f.address || null,
          p_name_private: hidden, p_owner_member_id: f.owner || null, p_confirm_new: sure, p_enquiry_id: from?.enquiry_id ?? null
        });
        id = r.donorId;
      }, 'Donor added.');
      if (ok) onDone(id); else check();
    }}>
      <h2>Add a donor</h2>
      {from && <p className="muted">From the enquiry “{from.message.slice(0, 90)}{from.message.length > 90 ? '…' : ''}”. Open its contact details first and copy them here.</p>}
      <div className="form-row">
        <Field label="Name"><input type="text" value={f.name} onChange={set('name')} onBlur={check} minLength={2} maxLength={160} required autoComplete="off" /></Field>
        <Field label="Kind"><select value={f.kind} onChange={set('kind')}>{options(KINDS)}</select></Field>
      </div>
      <div className="form-row">
        <Field label="Email"><input type="email" value={f.email} onChange={set('email')} onBlur={check} maxLength={200} autoComplete="off" /></Field>
        <Field label="Phone"><input type="tel" value={f.phone} onChange={set('phone')} onBlur={check} maxLength={20} autoComplete="off" /></Field>
      </div>
      {found.length > 0 && (
        <div className="dupe-check" role="region" aria-label="Possible duplicates">
          <p><strong>This may be someone we already have:</strong></p>
          <ul>{found.map((d) => <li key={d.donor_id}>{d.name}{d.city ? `, ${d.city}` : ''} · same or similar {d.matched.replace('similar ', '')} · {d.owner_name ? `looked after by ${d.owner_name}` : 'no one looks after them'}</li>)}</ul>
          <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> This is a different donor</label>
        </div>
      )}
      <div className="form-row">
        <Field label="City"><input type="text" value={f.city} onChange={set('city')} maxLength={80} /></Field>
        <Field label="How we met"><select value={f.source} onChange={set('source')}>{options(SOURCES)}</select></Field>
      </div>
      <Field label="Address" hint="Only if they gave it for a reason, such as a receipt."><input type="text" value={f.address} onChange={set('address')} maxLength={300} autoComplete="off" /></Field>
      {me.level === 'lead' && <Field label="Who looks after them"><OwnerSelect value={f.owner} onChange={(owner) => setF({ ...f, owner })} first="Me" skip={mine} /></Field>}
      <label className="check"><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} /> Keep their name private: only you and the leads see it</label>
      <p className="subtle">Never write down card numbers, bank details, Aadhaar or PAN.</p>
      <button type="submit" className="btn btn-primary" disabled={action.busy || (found.length > 0 && !sure)}>Add donor</button>
    </form>
  );
}

function Record({ id, rows, money, onChanged, onGone }: { id: string; rows: Row[]; money: ReturnType<typeof useMoney>; onChanged: () => void; onGone: () => void }) {
  const detail = useLoad(() => rpc<Detail>('donor_detail', { p_donor_id: id }), [id], FRESH);
  const action = useAction(async () => { await detail.reload(); onChanged(); });
  if (detail.error && !detail.data) return <ErrorState message={detail.error} onRetry={() => void detail.reload()} />;
  if (!detail.data) return <SkeletonList label="Loading the donor" />;
  const { donor: d, ...x } = detail.data;
  // One timeline, as in Bloomerang: contacts, enquiries and changes together, newest first.
  const timeline = [
    ...x.interactions.map((i) => ({ at: i.happened_on, what: CONTACTS[i.kind], by: i.by, text: i.summary, quiet: false })),
    ...x.enquiries.map((e) => ({ at: e.created_at, what: `Enquiry: ${TOPICS[e.topic]}`, by: null, text: e.outcome ? `${e.message} Outcome: ${e.outcome}` : e.message, quiet: false })),
    ...x.events.map((e) => ({ at: e.at, what: EVENTS[e.kind], by: e.by, text: e.note, quiet: true }))
  ].sort((a, b) => b.at.slice(0, 10).localeCompare(a.at.slice(0, 10)) || Number(a.quiet) - Number(b.quiet));
  return (
    <article className="partner-record" aria-labelledby="donor-title">
      <header className="partner-head">
        <h2 id="donor-title">{d.name}</h2>
        <p className="subtle">{[KINDS[d.kind], d.city, `met through: ${SOURCES[d.source].toLowerCase()}`, d.partner_name ? `partner: ${d.partner_name}` : null].filter(Boolean).join(' · ')}</p>
        <p className="subtle">{d.owner_name ? `Looked after by ${d.owner_name}` : 'No one looks after them yet'}{d.name_private ? ' · name kept private' : ''}</p>
        {d.next_step && <p><strong>Next step:</strong> {d.next_step}, by {formatDate(d.next_step_due)}</p>}
        {d.next_step && d.can_edit && <div className="actions"><button type="button" className="btn btn-secondary" disabled={action.busy}
          onClick={() => void action.run(() => rpc('set_donor_next_step', { p_donor_id: id, p_next_step: null, p_due: null }), 'Next step done.')}>Mark it done</button></div>}
      </header>
      <Notice notice={action.notice} />
      <Contact d={d} has={x.has} action={action} />
      <LogContact d={d} action={action} />
      <DonorMoney donorId={id} canPledge={d.can_edit} board={money} action={action} />
      <Section title="Timeline" count={timeline.length}>
        <ul className="partner-log">{timeline.map((t, n) => (
          <li key={n} className={t.quiet ? 'is-quiet' : undefined}><span className="subtle">{formatDate(t.at)} · {t.what}{t.by ? ` · ${t.by}` : ''}</span>{t.text && <span>{t.text}</span>}</li>
        ))}</ul>
      </Section>
      <Section title="Updates from us">
        <p>{x.updates ? `${x.updates.agreed ? 'They said yes' : 'They said no'} ${HOW[x.updates.how]}, ${formatDate(x.updates.at)}.` : 'Not asked yet. Send no updates until they say yes.'}</p>
        {d.can_edit && <Reveal label="Record their answer"><Updates id={id} action={action} /></Reveal>}
      </Section>
      {d.can_edit && <Reveal label="Edit the record"><EditDonor d={d} action={action} /></Reveal>}
      {d.can_edit && <Reveal label={d.owner_member_id ? 'Hand over to someone else' : 'Choose who looks after them'}><HandOver d={d} action={action} /></Reveal>}
      {d.can_lead && <Lead d={d} merged={x.merged} opened={x.opened ?? []} rows={rows} action={action} onGone={() => { onChanged(); onGone(); }} />}
    </article>
  );
}

function Lines({ c }: { c: ContactDetails }) {
  if (!c.email && !c.phone && !c.address) return <p className="muted">Nothing saved.</p>;
  return (
    <dl className="partner-facts">
      {c.phone && <><dt>Phone</dt><dd><a href={`tel:${c.phone.replace(/[^+0-9]/g, '')}`}>{c.phone}</a></dd></>}
      {c.email && <><dt>Email</dt><dd><a href={`mailto:${c.email}`}>{c.email}</a></dd></>}
      {c.address && <><dt>Address</dt><dd>{c.address}</dd></>}
    </dl>
  );
}

function Contact({ d, has, action }: { d: Donor; has: Detail['has']; action: Action }) {
  const [c, setC] = useState<(ContactDetails & { others: (ContactDetails & { name: string })[] }) | null>(null);
  const [form, setForm] = useState<{ email: string; phone: string; address: string } | null>(null);
  const some = [has.phone && 'phone', has.email && 'email', has.address && 'address'].filter(Boolean).join(', ');
  const load = async () => { setC(await rpc('donor_contact', { p_donor_id: d.donor_id })); };
  return (
    <Section title="Contact details">
      {!c && <p className="muted">{some ? `Saved: ${some}.` : 'Nothing saved yet.'}{!d.can_reveal && some ? ' Only the person who looks after them and the leads can open these.' : ''}</p>}
      {!c && d.can_reveal && (some || d.can_edit) && (
        <div className="actions"><button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => void action.run(load, 'Contact details opened.')}>{some ? 'Show contact details' : 'Add contact details'}</button>
          {some && <span className="subtle">We keep a record of who opens them.</span>}</div>
      )}
      {c && !form && (
        <>
          <Lines c={c} />
          {c.others.map((o) => <div key={o.name}><p className="subtle">From the merged record {o.name}</p><Lines c={o} /></div>)}
          <div className="actions">
            {d.can_edit && <button type="button" className="btn btn-secondary" onClick={() => setForm({ email: c.email ?? '', phone: c.phone ?? '', address: c.address ?? '' })}>Change them</button>}
            <button type="button" className="btn btn-text" onClick={() => setC(null)}>Hide</button>
          </div>
        </>
      )}
      {c && form && (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          const next = { email: form.email || null, phone: form.phone || null, address: form.address || null };
          if (await action.run(() => rpc('save_donor_contact', { p_donor_id: d.donor_id, p_email: next.email, p_phone: next.phone, p_address: next.address }), 'Contact details saved.')) { setC({ ...c, ...next }); setForm(null); }
        }}>
          <div className="form-row">
            <Field label="Phone"><input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} maxLength={20} autoComplete="off" /></Field>
            <Field label="Email"><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} maxLength={200} autoComplete="off" /></Field>
          </div>
          <Field label="Address"><input type="text" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} maxLength={300} autoComplete="off" /></Field>
          <div className="actions"><button type="submit" className="btn btn-secondary" disabled={action.busy}>Save contact details</button><button type="button" className="btn btn-text" onClick={() => setForm(null)}>Cancel</button></div>
        </form>
      )}
    </Section>
  );
}

function LogContact({ d, action }: { d: Donor; action: Action }) {
  const blank = { kind: 'call', on: istToday(), summary: '', step: '', due: '' };
  const [f, setF] = useState(blank);
  return (
    <Section title="Log a contact">
      <form className="form" onSubmit={async (e) => {
        e.preventDefault();
        if (await action.run(() => rpc('log_donor_interaction', { p_donor_id: d.donor_id, p_kind: f.kind, p_happened_on: f.on, p_summary: f.summary,
          p_next_step: f.step || null, p_next_step_due: f.step ? f.due || null : null }), 'Logged.')) setF(blank);
      }}>
        <div className="form-row">
          <Field label="What"><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{options(CONTACTS)}</select></Field>
          <Field label="When"><input type="date" value={f.on} max={istToday()} onChange={(e) => setF({ ...f, on: e.target.value })} required /></Field>
        </div>
        <Field label="What happened, in one line"><input type="text" value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} minLength={4} maxLength={500} required /></Field>
        {d.can_edit && (
          <div className="form-row">
            <Field label="Next step"><input type="text" value={f.step} onChange={(e) => setF({ ...f, step: e.target.value })} minLength={4} maxLength={200} /></Field>
            <Field label="Next step by"><input type="date" value={f.due} min={istToday()} onChange={(e) => setF({ ...f, due: e.target.value })} required={!!f.step} /></Field>
          </div>
        )}
        <div className="actions"><button type="submit" className="btn btn-primary" disabled={action.busy}>Log it</button></div>
      </form>
    </Section>
  );
}

function Updates({ id, action }: { id: string; action: Action }) {
  const [how, setHow] = useState('in_person');
  const save = (agreed: boolean) => void action.run(() => rpc('set_donor_updates', { p_donor_id: id, p_agreed: agreed, p_how: how }), 'Answer saved.');
  return (
    <div className="form">
      <Field label="How they told us"><select value={how} onChange={(e) => setHow(e.target.value)}>{Object.entries(HOW).map(([k, l]) => <option key={k} value={k}>{l[0].toUpperCase() + l.slice(1)}</option>)}</select></Field>
      <div className="actions"><button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => save(true)}>They said yes</button>
        <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => save(false)}>They said no</button></div>
    </div>
  );
}

function EditDonor({ d, action }: { d: Donor; action: Action }) {
  const [f, setF] = useState({ name: d.name, kind: d.kind, city: d.city ?? '', source: d.source, partner: d.partner_id ?? '' });
  const [hidden, setHidden] = useState(d.name_private);
  const register = useCanSeePartners();
  const partners = useLoad(() => (register ? rpc<{ partner_id: string; name: string; closed: boolean }[]>('partner_board') : Promise.resolve([])), [register], FRESH);
  return (
    <form className="form" onSubmit={(e) => {
      e.preventDefault();
      void action.run(() => rpc('update_donor', { p_donor_id: d.donor_id, p_name: f.name, p_kind: f.kind, p_city: f.city || null, p_source: f.source, p_name_private: hidden,
        p_partner_id: f.kind === 'organisation' ? f.partner || null : null }), 'Record saved.');
    }}>
      <div className="form-row">
        <Field label="Name"><input type="text" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} minLength={2} maxLength={160} required /></Field>
        <Field label="Kind"><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{options(KINDS)}</select></Field>
      </div>
      <div className="form-row">
        <Field label="City"><input type="text" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} maxLength={80} /></Field>
        <Field label="How we met"><select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>{options(SOURCES)}</select></Field>
      </div>
      {f.kind === 'organisation' && (register || d.partner_id) && (
        <Field label="Same organisation in Partners" hint="People who use Partners don’t see that it is a donor.">
          <select value={f.partner} onChange={(e) => setF({ ...f, partner: e.target.value })}>
            <option value="">Not linked</option>
            {d.partner_id && !(partners.data ?? []).some((p) => p.partner_id === d.partner_id && !p.closed) && <option value={d.partner_id}>{d.partner_name}</option>}
            {(partners.data ?? []).filter((p) => !p.closed).map((p) => <option key={p.partner_id} value={p.partner_id}>{p.name}</option>)}
          </select>
        </Field>
      )}
      <label className="check"><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} /> Keep their name private</label>
      <div className="actions"><button type="submit" className="btn btn-secondary" disabled={action.busy}>Save the record</button></div>
    </form>
  );
}

function HandOver({ d, action }: { d: Donor; action: Action }) {
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('hand_over_donor', { p_donor_id: d.donor_id, p_new_owner_member_id: to, p_note: note }), 'Handed over.'); }}>
      <Field label="Who looks after them next"><OwnerSelect value={to} onChange={setTo} first="Choose a person" skip={d.owner_member_id} /></Field>
      <Field label="A note for them"><input type="text" value={note} onChange={(e) => setNote(e.target.value)} minLength={4} maxLength={300} required /></Field>
      <div className="actions"><button type="submit" className="btn btn-secondary" disabled={action.busy || !to}>Hand over</button></div>
    </form>
  );
}

function Lead({ d, merged, opened, rows, action, onGone }: { d: Donor; merged: Detail['merged']; opened: { by: string | null; at: string }[]; rows: Row[]; action: Action; onGone: () => void }) {
  const [other, setOther] = useState('');
  const [typed, setTyped] = useState('');
  return (
    <>
      <Section title="Who opened the contact details" count={opened.length}>
        {opened.length === 0 ? <p className="muted">Nobody yet.</p>
          : <ul className="partner-log">{opened.map((o, n) => <li key={n}><span>{o.by ?? 'A former member'}</span><span className="subtle">{formatDate(o.at)}</span></li>)}</ul>}
      </Section>
      {merged.length > 0 && (
        <Section title="Merged records" count={merged.length}>
          <ul className="launch-list">{merged.map((m) => <li key={m.donor_id}><span>{m.name}</span>
            <button type="button" className="btn btn-text" disabled={action.busy} onClick={() => void action.run(() => rpc('unmerge_donor', { p_donor_id: m.donor_id }), 'Separated.')}>Separate<span className="visually-hidden"> {m.name}</span></button></li>)}</ul>
        </Section>
      )}
      <Reveal label="Merge a duplicate into this record">
        <form className="form" onSubmit={async (e) => { e.preventDefault(); if (await action.run(() => rpc('merge_donors', { p_keep_id: d.donor_id, p_merge_id: other }), 'Merged.')) setOther(''); }}>
          <p className="muted">Both histories are kept, and you can separate them again.</p>
          <Field label="The duplicate"><select value={other} onChange={(e) => setOther(e.target.value)}><option value="">Choose a donor</option>
            {rows.filter((r) => r.donor_id !== d.donor_id).map((r) => <option key={r.donor_id} value={r.donor_id}>{r.name}{r.city ? `, ${r.city}` : ''}</option>)}</select></Field>
          <div className="actions"><button type="submit" className="btn btn-secondary" disabled={action.busy || !other}>Merge</button></div>
        </form>
      </Reveal>
      <Reveal label="Remove this donor for good">
        <form className="form" onSubmit={async (e) => { e.preventDefault(); if (await action.run(() => rpc('erase_donor', { p_donor_id: d.donor_id, p_confirm_name: typed }), 'Donor removed.')) onGone(); }}>
          <p>Use this when a donor asks to be removed. It deletes their name, contact details, notes and enquiries{merged.length ? ', and every record merged into this one' : ''}. <strong>It cannot be undone.</strong></p>
          <Field label="Type their name to confirm"><input type="text" value={typed} onChange={(e) => setTyped(e.target.value)} required autoComplete="off" /></Field>
          <div className="actions"><button type="submit" className="btn btn-danger" disabled={action.busy || !typed.trim()}>Remove for good</button></div>
        </form>
      </Reveal>
    </>
  );
}

function Enquiries({ me, list, action, onAdd, onDonor, onMakeDonor }: {
  me: Me; list: Enquiry[]; action: Action; onAdd: () => void; onDonor: (id: string) => void; onMakeDonor: (e: Enquiry) => void;
}) {
  const open = list.filter((e) => e.status === 'open');
  const done = list.filter((e) => e.status !== 'open');
  const [all, setAll] = useState(false);
  return (
    <>
      <div className="fundraising-head"><p className="muted">Reply within two working days.</p><button type="button" className="btn btn-secondary" onClick={onAdd}>Write down an enquiry</button></div>
      {open.length === 0 && <EmptyState title="No enquiries waiting">Questions from donors show here until someone answers them.</EmptyState>}
      <ul className="fundraising-enquiries">{open.map((e) => <EnquiryCard key={e.enquiry_id} e={e} me={me} action={action} onDonor={onDonor} onMakeDonor={onMakeDonor} />)}</ul>
      {done.length > 0 && <button type="button" className="btn btn-text" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Hide' : 'Show'} the {done.length} already answered</button>}
      {all && <ul className="fundraising-enquiries">{done.map((e) => <EnquiryCard key={e.enquiry_id} e={e} me={me} action={action} onDonor={onDonor} onMakeDonor={onMakeDonor} />)}</ul>}
    </>
  );
}

function EnquiryCard({ e, me, action, onDonor, onMakeDonor }: { e: Enquiry; me: Me; action: Action; onDonor: (id: string) => void; onMakeDonor: (e: Enquiry) => void }) {
  const my = useProfile().member.memberId;
  const [contact, setContact] = useState<ContactDetails | null>(null);
  const [outcome, setOutcome] = useState('');
  const [to, setTo] = useState('');
  const open = e.status === 'open';
  const settle = (status: string) => void action.run(() => rpc('settle_donor_enquiry', { p_enquiry_id: e.enquiry_id, p_status: status, p_outcome: outcome }), status === 'answered' ? 'Marked as answered.' : 'Closed.');
  const assign = (who: string) => void action.run(() => rpc('assign_donor_enquiry', { p_enquiry_id: e.enquiry_id, p_owner_member_id: who }), who === my ? 'It’s yours.' : 'Given to them.');
  return (
    <li className="card stack">
      <div className="fundraising-head"><h2>{e.name}</h2><Status value={e.status} /></div>
      <p className="subtle">{TOPICS[e.topic]} · {formatDate(e.created_at)} · {e.owner_name ? `with ${e.owner_name}` : 'nobody has it yet'}{open && <> · {e.overdue ? <strong className="fundraising-late">reply was due {formatDate(e.due_on)}</strong> : `reply by ${formatDate(e.due_on)}`}</>}</p>
      <p className="fundraising-message">{e.message}</p>
      {e.outcome && <p><strong>Outcome:</strong> {e.outcome}</p>}
      {contact && <Lines c={contact} />}
      <div className="actions">
        {!contact && e.can_reveal && (e.has_email || e.has_phone) && <button type="button" className="btn btn-secondary" disabled={action.busy}
          onClick={() => void action.run(async () => { setContact(await rpc<ContactDetails>('donor_enquiry_contact', { p_enquiry_id: e.enquiry_id })); }, 'Contact details opened.')}>Show contact details</button>}
        {open && me.canAdd && !e.owner_member_id && <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => assign(my)}>I’ll answer this</button>}
        {e.donor_id ? <button type="button" className="btn btn-text" onClick={() => onDonor(e.donor_id!)}>Open the donor</button>
          : me.canAdd && e.is_mine && <button type="button" className="btn btn-text" onClick={() => onMakeDonor(e)}>Add as a donor</button>}
      </div>
      {open && me.level === 'lead' && (
        <Reveal label="Give it to someone"><div className="form"><Field label="Who answers"><OwnerSelect value={to} onChange={setTo} first="Choose a person" skip={e.owner_member_id} /></Field>
          <div className="actions"><button type="button" className="btn btn-secondary" disabled={action.busy || !to} onClick={() => assign(to)}>Give it to them</button></div></div></Reveal>
      )}
      {open && (e.is_mine || me.level === 'lead') && (
        <Reveal label="Finish this enquiry">
          <form className="form" onSubmit={(ev) => { ev.preventDefault(); settle('answered'); }}>
            <Field label="How it ended"><input type="text" value={outcome} onChange={(ev) => setOutcome(ev.target.value)} minLength={4} maxLength={500} required /></Field>
            <div className="actions"><button type="submit" className="btn btn-primary" disabled={action.busy}>We answered</button>
              <button type="button" className="btn btn-text" disabled={action.busy || outcome.trim().length < 4} onClick={() => settle('closed')}>Close without an answer</button></div>
          </form>
        </Reveal>
      )}
    </li>
  );
}

function AddEnquiry({ action, onDone }: { action: Action; onDone: () => void }) {
  const [f, setF] = useState({ topic: 'question', name: '', message: '', email: '', phone: '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault();
      if (await action.run(() => rpc('add_donor_enquiry', { p_topic: f.topic, p_name: f.name, p_message: f.message, p_email: f.email || null, p_phone: f.phone || null }), 'Enquiry saved.')) onDone();
    }}>
      <h2>Write down an enquiry</h2>
      <p className="muted">For someone who called, wrote or asked in person.</p>
      <div className="form-row">
        <Field label="Their name"><input type="text" value={f.name} onChange={set('name')} minLength={2} maxLength={160} required autoComplete="off" /></Field>
        <Field label="About"><select value={f.topic} onChange={set('topic')}>{options(TOPICS)}</select></Field>
      </div>
      <Field label="What they asked"><textarea value={f.message} onChange={set('message')} rows={3} minLength={4} maxLength={2000} required /></Field>
      <div className="form-row">
        <Field label="Email"><input type="email" value={f.email} onChange={set('email')} maxLength={200} required={!f.phone} autoComplete="off" /></Field>
        <Field label="Phone"><input type="tel" value={f.phone} onChange={set('phone')} maxLength={20} required={!f.email} autoComplete="off" /></Field>
      </div>
      <button type="submit" className="btn btn-primary" disabled={action.busy}>Save enquiry</button>
    </form>
  );
}

const REASONS: Record<string, string> = {
  lead: 'Leads: sees everything, merges and removes donors', desk: 'Sees donors and logs contact', team: 'Looks after donors (head of PR and Outreach)',
  named: 'Added by name: looks after donors', left_department: 'No access: left the department'
};
const TEAMS: Record<string, string> = { fundraising: 'Fundraising', pr_outreach: 'PR and Outreach' };

function People({ me }: { me: Me }) {
  const people = useLoad(() => rpc<Person[]>('fundraising_people'), [], FRESH);
  const action = useAction(async () => { await people.reload(); });
  if (people.error && !people.data) return <ErrorState message={people.error} onRetry={() => void people.reload()} />;
  if (!people.data) return <SkeletonList label="Loading people" />;
  return (
    <div className="stack">
      <p className="muted">Leaders have access because of their role. Everyone else is added by name, and loses access when they leave the department.</p>
      <Notice notice={action.notice} />
      {Object.keys(REASONS).map((r) => {
        const list = people.data!.filter((p) => p.reason === r);
        return list.length === 0 ? null : (
          <section key={r} className="stack" aria-label={REASONS[r]}>
            <h2 className="fundraising-reason">{REASONS[r]}</h2>
            <ul className="launch-list">{list.map((p) => (
              <li key={p.member_id + (p.department_id ?? '')}><span>{p.display_name}{p.department_id && <span className="subtle"> · {TEAMS[p.department_id]}{p.added_by ? `, added by ${p.added_by}` : ''}</span>}</span>
                {p.can_remove && <button type="button" className="btn btn-text" disabled={action.busy}
                  onClick={() => void action.run(() => rpc('remove_fundraising_person', { p_member_id: p.member_id, p_department: p.department_id }), 'Access removed.')}>Remove<span className="visually-hidden"> {p.display_name}</span></button>}</li>
            ))}</ul>
          </section>
        );
      })}
      {me.manages.map((d) => <AddPerson key={d + people.data!.length} department={d} action={action} />)}
    </div>
  );
}

function AddPerson({ department, action }: { department: string; action: Action }) {
  const list = useLoad(() => rpc<Named[]>('fundraising_candidates', { p_department: department }), [department], FRESH);
  const [who, setWho] = useState('');
  if (!list.data?.length) return null;
  return (
    <form className="card form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('add_fundraising_person', { p_member_id: who, p_department: department }), 'Access given.'); }}>
      <Field label={`Add someone from ${TEAMS[department]}`}><select value={who} onChange={(e) => setWho(e.target.value)}><option value="">Choose a person</option>
        {list.data.map((m) => <option key={m.member_id} value={m.member_id}>{m.display_name}</option>)}</select></Field>
      <div className="actions"><button type="submit" className="btn btn-secondary" disabled={action.busy || !who}>Give access<span className="visually-hidden"> in {TEAMS[department]}</span></button></div>
    </form>
  );
}
