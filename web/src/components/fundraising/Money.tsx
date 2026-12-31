import { useEffect, useState } from 'react';
import { formatDate, rpc, useAction, useLoad } from '../../lib/data';
import { istToday } from '../../lib/kpis';
import { supabase } from '../../lib/supabase';
import { Field, Reveal, Status } from '../Ui';
import { ErrorState } from '../States';
import { SkeletonList } from '../Skeleton';

/**
 * Money, in rehearsal (docs/departments/fundraising.md, release 3). Nothing here is real money: only practice
 * donors, bank references starting 0000 and made-up payment details are accepted. Two people for every gift,
 * and a finance officer enters an authenticator code before confirming or loading anything.
 */

const PURPOSES: Record<string, string> = { general: 'Where it is needed', books: 'Books', library: 'Library corners', events: 'Events' };
const METHODS: Record<string, string> = { bank: 'Bank or UPI', cash: 'Cash', cheque: 'Cheque' };

export type MoneyGift = {
  gift_id: string; donor_id: string; donor: string; amount: string | null; received_on: string; method: string; purpose: string; status: string;
  reason: string | null; recorded_by: string | null; decided_by: string | null; can_confirm: boolean;
  receipt: { number: string; wording: string; cancelled: boolean } | null;
};
type Pledge = { pledge_id: string; donor_id: string; donor: string; amount: string; purpose: string; created_at: string };
type Entry = { entry_id: string; happened_on: string; amount: string; reference: string; note: string | null; status: string; suggested: string | null };
type Detail = { detail_id: string; upi_id: string; payee_name: string; account_number: string; ifsc: string; status: string; proposed_by: string | null; decided_by: string | null; can_decide: boolean };
type Named = { member_id: string; name: string };
export type Board = {
  me: { officer: boolean; hasCode: boolean; canRecord: boolean; canName: boolean; canPropose: boolean; canApprove: boolean; amounts: 'exact' | 'own' | 'band' | 'totals' };
  totals: { confirmed: number; waiting: number; unmatched: number };
  gifts: MoneyGift[]; pledges: Pledge[]; entries: Entry[]; details: Detail[]; officers: Named[]; candidates: Named[];
};
type Action = ReturnType<typeof useAction>;
type DonorName = { donor_id: string; name: string };

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN')}`;
export const toPaise = (v: string) => Math.round(Number(v.replace(/[₹,\s]/g, '')) * 100);
const options = (o: Record<string, string>) => Object.entries(o).map(([k, l]) => <option key={k} value={k}>{l}</option>);

export const useMoney = () => useLoad(() => rpc<Board>('money_board'), [], { cacheKey: false });

/** Rows of a bank statement: date, amount, reference, note. The file never leaves this device. */
function readStatement(text: string) {
  const rows: { happened_on: string; amount_paise: number; reference: string; note: string }[] = [];
  const bad: number[] = [];
  text.split(/\r?\n/).forEach((line, n) => {
    if (!line.trim()) return;
    const cells = (line.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? []).map((c) => c.replace(/,$/, '').trim().replace(/^"|"$/g, '').replace(/""/g, '"'));
    const [date = '', amount = '', reference = '', note = ''] = cells;
    const m = date.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    const on = m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : date;
    const paise = toPaise(amount);
    if (/^\d{4}-\d{2}-\d{2}$/.test(on) && paise > 0 && reference) rows.push({ happened_on: on, amount_paise: paise, reference, note });
    else if (n > 0) bad.push(n + 1); // the first line may be a header
  });
  return { rows, bad };
}

export function Money({ board, donors, action, onDonor }: { board: ReturnType<typeof useMoney>; donors: DonorName[]; action: Action; onDonor: (id: string) => void }) {
  if (board.error && !board.data) return <ErrorState message={board.error} onRetry={() => void board.reload()} />;
  if (!board.data) return <SkeletonList label="Loading money" />;
  const b = board.data;
  const locked = b.me.officer && !b.me.hasCode;
  return (
    <div className="stack fundraising-money">
      <p className="notice"><strong>Rehearsal only. No real money.</strong> Use practice donors, bank references starting with 0000, and made-up payment details.</p>
      <section className="stats" aria-label="Money summary">
        <div className="stat"><span className="stat-label">Confirmed</span><span className="stat-n">{rupees(b.totals.confirmed)}</span><span className="stat-hint">Practice contributions</span></div>
        <div className="stat"><span className="stat-label">Waiting</span><span className="stat-n">{b.totals.waiting}</span><span className="stat-hint">For a second person</span></div>
        <div className="stat"><span className="stat-label">Unmatched</span><span className="stat-n">{b.totals.unmatched}</span><span className="stat-hint">Bank lines</span></div>
      </section>
      {locked && <CodeGate onDone={() => void board.reload()} />}
      {b.me.officer && !locked && <Statement b={b} donors={donors} action={action} />}
      {b.me.amounts !== 'totals' && (
        <section className="stack" aria-labelledby="money-gifts">
          <h2 id="money-gifts">Contributions</h2>
          {b.gifts.length === 0 ? <p className="muted">No contributions yet.</p>
            : <ul className="fundraising-enquiries">{b.gifts.map((g) => <GiftCard key={g.gift_id} g={g} b={b} action={action} onDonor={onDonor} />)}</ul>}
        </section>
      )}
      {b.pledges.length > 0 && (
        <section className="stack" aria-labelledby="money-pledges">
          <h2 id="money-pledges">Pledges waiting for money</h2>
          <ul className="launch-list">{b.pledges.map((p) => (
            <li key={p.pledge_id}><span>{p.donor} · {p.amount} <span className="subtle">· {PURPOSES[p.purpose]} · {p.pledge_id}</span></span>
              {b.me.canRecord && !locked && <button type="button" className="btn btn-text" disabled={action.busy} onClick={() => void action.run(() => rpc('drop_pledge', { p_pledge_id: p.pledge_id }), 'Pledge dropped.')}>Drop<span className="visually-hidden"> the pledge from {p.donor}</span></button>}</li>
          ))}</ul>
        </section>
      )}
      {(b.me.canPropose || b.me.canApprove) && <PaymentDetails b={b} action={action} locked={locked} />}
      <Officers b={b} action={action} />
    </div>
  );
}

function CodeGate({ onDone }: { onDone: () => void }) {
  const [factor, setFactor] = useState<{ id: string; qr?: string; secret?: string } | null>(null);
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setProblem('');
    const list = await supabase.auth.mfa.listFactors();
    if (list.error) { setProblem(list.error.message); return; }
    const ready = list.data.totp[0];
    if (ready) { setFactor({ id: ready.id }); return; }
    // A half-finished set-up blocks a new one.
    await Promise.all(list.data.all.filter((f) => f.status !== 'verified').map((f) => supabase.auth.mfa.unenroll({ factorId: f.id })));
    const made = await supabase.auth.mfa.enroll({ factorType: 'totp' });
    if (made.error) { setProblem(made.error.message); return; }
    setFactor({ id: made.data.id, qr: made.data.totp.qr_code, secret: made.data.totp.secret });
  };
  useEffect(() => { void start(); }, []);
  return (
    <form className="card form" aria-labelledby="code-title" onSubmit={async (e) => {
      e.preventDefault();
      if (!factor) return;
      setBusy(true); setProblem('');
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() });
      setBusy(false);
      if (error) setProblem('That code was not accepted. Wait for the next one and try again.'); else onDone();
    }}>
      <h2 id="code-title">Enter your authenticator code</h2>
      <p className="muted">Money actions need a second check, so an unlocked phone isn’t enough.</p>
      {factor?.qr && (
        <>
          <p>First time: open an authenticator app such as Google Authenticator, choose to add an account, and scan this.</p>
          <img className="fundraising-qr" src={factor.qr} alt="QR code for your authenticator app" />
          <p className="subtle">Can’t scan it? Type this key into the app: <code>{factor.secret}</code></p>
        </>
      )}
      <Field label="Six-digit code"><input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="\s*\d{6}\s*" value={code} onChange={(e) => setCode(e.target.value)} required /></Field>
      {problem && <p className="notice is-error" role="alert">{problem}</p>}
      <div className="actions"><button type="submit" className="btn btn-primary" disabled={busy || !factor}>Unlock</button>
        {!factor && <button type="button" className="btn btn-text" onClick={() => void start()}>Try again</button>}</div>
    </form>
  );
}

function Statement({ b, donors, action }: { b: Board; donors: DonorName[]; action: Action }) {
  const [text, setText] = useState('');
  const [result, setResult] = useState('');
  const read = readStatement(text);
  return (
    <section className="stack" aria-labelledby="money-bank">
      <h2 id="money-bank">Bank statement</h2>
      <Reveal label="Load statement lines">
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          if (await action.run(async () => {
            const r = await rpc<{ added: number; alreadyThere: number }>('load_bank_entries', { p_rows: read.rows });
            setResult(`${r.added} new, ${r.alreadyThere} already there.`);
          }, 'Statement read.')) setText('');
        }}>
          <Field label="Choose the statement file (CSV)" hint="Columns: date, amount, bank reference, note. The file stays on your device.">
            <input type="file" accept=".csv,text/csv" onChange={(e) => { void e.target.files?.[0]?.text().then(setText); }} />
          </Field>
          <Field label="Or paste the lines"><textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="2027-01-05,500,0000ABCD1234,PLG-XXXXXXXX" /></Field>
          {text && <p className="subtle">{read.rows.length} lines ready{read.bad.length ? `. Could not read line ${read.bad.slice(0, 5).join(', ')}` : ''}.</p>}
          <div className="actions"><button type="submit" className="btn btn-secondary" disabled={action.busy || read.rows.length === 0}>Load {read.rows.length || ''} lines</button></div>
        </form>
      </Reveal>
      {result && <p className="muted">{result}</p>}
      {b.entries.length === 0 ? <p className="muted">No unmatched lines.</p>
        : <ul className="fundraising-enquiries">{b.entries.map((e) => <EntryCard key={e.entry_id} e={e} b={b} donors={donors} action={action} />)}</ul>}
    </section>
  );
}

function EntryCard({ e, b, donors, action }: { e: Entry; b: Board; donors: DonorName[]; action: Action }) {
  const pledge = b.pledges.find((p) => p.pledge_id === e.suggested);
  const [donor, setDonor] = useState(pledge?.donor_id ?? '');
  const [purpose, setPurpose] = useState(pledge?.purpose ?? 'general');
  const hold = (held: boolean) => void action.run(() => rpc('hold_bank_entry', { p_entry_id: e.entry_id, p_held: held }), held ? 'Held for review.' : 'Released.');
  return (
    <li className="card stack">
      <div className="fundraising-head"><h3>{e.amount}</h3><span className="badge-soft">{e.status === 'held' ? 'Held for review' : 'Not matched'}</span></div>
      <p className="subtle">{formatDate(e.happened_on)} · {e.reference}{e.note ? ` · ${e.note}` : ''}</p>
      {e.status === 'held' ? <div className="actions"><button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => hold(false)}>Release</button></div> : (
        <form className="form" onSubmit={(ev) => {
          ev.preventDefault();
          void action.run(() => rpc('match_bank_entry', { p_entry_id: e.entry_id, p_donor_id: donor, p_purpose: purpose,
            p_pledge_id: pledge && pledge.donor_id === donor ? pledge.pledge_id : null }), 'Matched. A second officer confirms it.');
        }}>
          {pledge && <p className="muted">Looks like the pledge from {pledge.donor} ({pledge.pledge_id}).</p>}
          <div className="form-row">
            <Field label="From"><select value={donor} onChange={(ev) => setDonor(ev.target.value)} required><option value="">Choose a donor</option>
              {donors.map((d) => <option key={d.donor_id} value={d.donor_id}>{d.name}</option>)}</select></Field>
            <Field label="For"><select value={purpose} onChange={(ev) => setPurpose(ev.target.value)}>{options(PURPOSES)}</select></Field>
          </div>
          <div className="actions"><button type="submit" className="btn btn-primary" disabled={action.busy || !donor}>Match to this donor</button>
            <button type="button" className="btn btn-text" disabled={action.busy} onClick={() => hold(true)}>Hold for review</button></div>
        </form>
      )}
    </li>
  );
}

export function GiftCard({ g, b, action, onDonor }: { g: MoneyGift; b: Board; action: Action; onDonor?: (id: string) => void }) {
  const [reason, setReason] = useState('');
  const act = b.me.officer && b.me.hasCode;
  return (
    <li className="card stack">
      <div className="fundraising-head"><h3>{g.amount ? `${g.amount} · ` : ''}{g.donor}</h3><Status value={g.status === 'waiting' ? 'pending' : g.status === 'confirmed' ? 'approved' : g.status} /></div>
      <p className="subtle">{g.gift_id} · {formatDate(g.received_on)} · {METHODS[g.method]} · {PURPOSES[g.purpose]}{g.recorded_by ? ` · recorded by ${g.recorded_by}` : ''}{g.decided_by ? ` · decided by ${g.decided_by}` : ''}</p>
      {g.reason && <p><strong>Reason:</strong> {g.reason}</p>}
      {g.receipt && (
        <Reveal label={`Receipt ${g.receipt.number}${g.receipt.cancelled ? ' (cancelled)' : ''}`}>
          <pre className="fundraising-receipt">{g.receipt.cancelled ? 'CANCELLED\n' : ''}{g.receipt.wording}</pre>
        </Reveal>
      )}
      {onDonor && <div className="actions">
        {act && g.can_confirm && <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => void action.run(() => rpc('confirm_gift', { p_gift_id: g.gift_id }), 'Confirmed. The receipt is ready.')}>Confirm the money arrived</button>}
        <button type="button" className="btn btn-text" onClick={() => onDonor(g.donor_id)} disabled={g.donor === 'Private donor'}>Open the donor</button>
      </div>}
      {act && onDonor && g.status === 'waiting' && !g.can_confirm && <p className="muted">You recorded this, so another officer confirms it.</p>}
      {act && onDonor && (g.status === 'waiting' || g.status === 'confirmed') && (
        <Reveal label={g.status === 'waiting' ? 'Reject this contribution' : 'Reverse this contribution'}>
          <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc(g.status === 'waiting' ? 'reject_gift' : 'reverse_gift', { p_gift_id: g.gift_id, p_reason: reason }), g.status === 'waiting' ? 'Rejected.' : 'Reversed. The Council is told.'); }}>
            <Field label="Why"><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={10} maxLength={500} required /></Field>
            <div className="actions"><button type="submit" className="btn btn-danger" disabled={action.busy}>{g.status === 'waiting' ? 'Reject' : 'Reverse'}</button></div>
          </form>
        </Reveal>
      )}
    </li>
  );
}

/** The money part of a donor's record: their pledges and gifts, and writing new ones down. */
export function DonorMoney({ donorId, canPledge, board, action }: { donorId: string; canPledge: boolean; board: ReturnType<typeof useMoney>; action: Action }) {
  const [f, setF] = useState({ amount: '', purpose: 'general', method: 'pledge', on: istToday() });
  const b = board.data;
  if (!b || b.me.amounts === 'totals') return null;
  const gifts = b.gifts.filter((g) => g.donor_id === donorId);
  const pledges = b.pledges.filter((p) => p.donor_id === donorId);
  const record = b.me.canRecord && (!b.me.officer || b.me.hasCode);
  return (
    <section className="partner-section" aria-label="Contributions">
      <h3>Contributions<span className="subtle"> · rehearsal</span></h3>
      {pledges.map((p) => <p key={p.pledge_id} className="subtle">Pledged {p.amount} for {PURPOSES[p.purpose].toLowerCase()} · {p.pledge_id}</p>)}
      {gifts.length === 0 ? <p className="muted">No contributions recorded.</p> : <ul className="fundraising-enquiries">{gifts.map((g) => <GiftCard key={g.gift_id} g={g} b={b} action={action} />)}</ul>}
      {(canPledge || record) && (
        <Reveal label="Write down a pledge or a contribution">
          <form className="form" onSubmit={async (e) => {
            e.preventDefault();
            const base = { p_donor_id: donorId, p_amount_paise: toPaise(f.amount), p_purpose: f.purpose };
            if (await action.run(() => f.method === 'pledge' ? rpc('record_pledge', base) : rpc('record_gift', { ...base, p_method: f.method, p_received_on: f.on }),
              f.method === 'pledge' ? 'Pledge saved.' : 'Saved. A second officer confirms it.')) setF({ ...f, amount: '' });
          }}>
            <div className="form-row">
              <Field label="Amount in rupees"><input type="number" min="1" step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required /></Field>
              <Field label="What"><select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
                <option value="pledge">They promised it</option>{record && <><option value="cash">Cash received</option><option value="cheque">Cheque cleared</option></>}</select></Field>
            </div>
            <div className="form-row">
              <Field label="For"><select value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })}>{options(PURPOSES)}</select></Field>
              {f.method !== 'pledge' && <Field label="Received on"><input type="date" value={f.on} max={istToday()} onChange={(e) => setF({ ...f, on: e.target.value })} required /></Field>}
            </div>
            <div className="actions"><button type="submit" className="btn btn-secondary" disabled={action.busy}>Save</button></div>
          </form>
        </Reveal>
      )}
    </section>
  );
}

function PaymentDetails({ b, action, locked }: { b: Board; action: Action; locked: boolean }) {
  const blank = { upi: '', name: '', account: '', ifsc: '' };
  const [f, setF] = useState(blank);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const live = b.details.filter((d) => d.status === 'approved' || d.status === 'proposed');
  return (
    <section className="stack" aria-labelledby="money-details">
      <h2 id="money-details">Where donations go</h2>
      <p className="muted">One person proposes, a different Council member or Managing Trustee approves.</p>
      {live.length === 0 && <p className="muted">Nothing approved yet.</p>}
      <ul className="fundraising-enquiries">{live.map((d) => (
        <li key={d.detail_id} className="card stack">
          <div className="fundraising-head"><h3>{d.payee_name}</h3><Status value={d.status === 'proposed' ? 'pending' : 'approved'} /></div>
          <p className="subtle">UPI {d.upi_id} · account {d.account_number} · {d.ifsc} · proposed by {d.proposed_by ?? 'a former member'}{d.decided_by ? `, approved by ${d.decided_by}` : ''}</p>
          {d.can_decide && <div className="actions">
            <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => void action.run(() => rpc('decide_payment_details', { p_detail_id: d.detail_id, p_approve: true }), 'Approved.')}>Approve</button>
            <button type="button" className="btn btn-danger" disabled={action.busy} onClick={() => void action.run(() => rpc('decide_payment_details', { p_detail_id: d.detail_id, p_approve: false }), 'Rejected.')}>Reject</button></div>}
        </li>
      ))}</ul>
      {b.me.canPropose && !locked && !live.some((d) => d.status === 'proposed') && (
        <Reveal label="Propose new details">
          <form className="form" onSubmit={async (e) => {
            e.preventDefault();
            if (await action.run(() => rpc('propose_payment_details', { p_upi_id: f.upi, p_payee_name: f.name, p_account_number: f.account, p_ifsc: f.ifsc }), 'Proposed. The Council is told.')) setF(blank);
          }}>
            <div className="form-row">
              <Field label="Name the payer will see"><input type="text" value={f.name} onChange={set('name')} minLength={2} maxLength={100} required /></Field>
              <Field label="UPI ID" hint="Practice: end with @example"><input type="text" value={f.upi} onChange={set('upi')} required autoComplete="off" /></Field>
            </div>
            <div className="form-row">
              <Field label="Account number" hint="Practice: start with 0000"><input type="text" inputMode="numeric" value={f.account} onChange={set('account')} required autoComplete="off" /></Field>
              <Field label="IFSC"><input type="text" value={f.ifsc} onChange={set('ifsc')} required autoComplete="off" /></Field>
            </div>
            <div className="actions"><button type="submit" className="btn btn-secondary" disabled={action.busy}>Propose</button></div>
          </form>
        </Reveal>
      )}
    </section>
  );
}

function Officers({ b, action }: { b: Board; action: Action }) {
  const [who, setWho] = useState('');
  const set = (member: string, on: boolean) => void action.run(() => rpc('set_finance_officer', { p_member_id: member, p_on: on }), on ? 'Named as finance officer.' : 'Removed.');
  return (
    <section className="stack" aria-labelledby="money-officers">
      <h2 id="money-officers">Finance officers</h2>
      {b.officers.length < 2 && <p className="muted">At least two are needed: one records a contribution, the other confirms it.</p>}
      <ul className="launch-list">{b.officers.map((o) => (
        <li key={o.member_id}><span>{o.name}</span>
          {b.me.canName && <button type="button" className="btn btn-text" disabled={action.busy} onClick={() => set(o.member_id, false)}>Remove<span className="visually-hidden"> {o.name}</span></button>}</li>
      ))}</ul>
      {b.me.canName && b.candidates.length > 0 && (
        <form className="card form" onSubmit={(e) => { e.preventDefault(); set(who, true); setWho(''); }}>
          <Field label="Name a finance officer"><select value={who} onChange={(e) => setWho(e.target.value)}><option value="">Choose a person</option>
            {b.candidates.map((m) => <option key={m.member_id} value={m.member_id}>{m.name}</option>)}</select></Field>
          <div className="actions"><button type="submit" className="btn btn-secondary" disabled={action.busy || !who}>Name them</button></div>
        </form>
      )}
    </section>
  );
}

