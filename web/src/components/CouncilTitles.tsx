import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { rows, rpc, useAction, useLoad } from '../lib/data';
import { loadTitles } from '../lib/titles';
import { DataTable, Field, Notice, Reveal } from './Ui';

type Action = ReturnType<typeof useAction>;

/**
 * Council titles (migration 6700): Chief Executive Officer, Strategy Director, General Secretary and
 * any the Council adds. A title is a name only and changes nothing anyone can do. Any Executive
 * Council member creates titles and gives or takes them, with a reason; only Executive Council
 * members can hold one, one person per title.
 */
export function CouncilTitles({ canManage, me, nameOf }: {
  canManage: boolean; me: string; nameOf: (id: string | null) => string;
}) {
  const { data, reload } = useLoad(async () => {
    const [t, council] = await Promise.all([
      loadTitles(),
      rows<{ member_id: string }>(supabase.from('role_assignments').select('member_id').eq('role_code', 'executive_council').is('revoked_at', null))
    ]);
    return { ...t, council: Array.isArray(council) ? [...new Set(council.map((c) => c.member_id))] : [] };
  }, []);
  const local = useAction(reload);
  const run = local.run;
  if (!data) return null;
  const active = data.titles.filter((t) => t.status === 'active');
  const holderOf = (code: string) => data.holders.find((h) => h.title_code === code)?.member_id ?? null;
  return (
    <section className="card" aria-labelledby="titles-heading">
      <h2 id="titles-heading">Council titles</h2>
      <p className="subtle">Titles are names only. They show on the holder’s profile, card and the Members list, and add no powers. One person holds each title; only Executive Council members can hold one, except CEO &amp; Managing Trustee.</p>
      <Notice notice={local.notice} />
      <DataTable caption="Council titles" headers={['Title', 'Held by']} empty="No titles yet."
        rows={active.map((t) => [t.name, holderOf(t.title_code) ? nameOf(holderOf(t.title_code)) : <span className="muted">No one</span>])} />
      {canManage && <ManageTitle titles={active} holderOf={holderOf} council={data.council.filter((id) => id !== me)} nameOf={nameOf} run={run} busy={local.busy} />}
      {canManage && <Reveal label="Add a title"><CreateTitle run={run} busy={local.busy} /></Reveal>}
    </section>
  );
}

function ManageTitle({ titles, holderOf, council, nameOf, run, busy }: {
  titles: { title_code: string; name: string }[]; holderOf: (code: string) => string | null; council: string[];
  nameOf: (id: string | null) => string; run: Action['run']; busy: boolean;
}) {
  const [code, setCode] = useState('');
  const [who, setWho] = useState('');
  const [reason, setReason] = useState('');
  const title = titles.find((t) => t.title_code === code);
  const holder = code ? holderOf(code) : null;
  const done = () => { setWho(''); setReason(''); };
  async function give(e: React.FormEvent) {
    e.preventDefault();
    if (await run(() => rpc('council_assign_title', { p_title_code: code, p_member_id: who, p_reason: reason }), `${nameOf(who)} is now ${title?.name}.`)) done();
  }
  async function remove() {
    if (await run(() => rpc('council_remove_title', { p_title_code: code, p_reason: reason }), `${title?.name} is now held by no one.`)) done();
  }
  async function retire() {
    if (await run(() => rpc('council_retire_title', { p_title_code: code, p_reason: reason }), `${title?.name} was retired.`)) { done(); setCode(''); }
  }
  return (
    <form className="form" onSubmit={(e) => void give(e)}>
      <h3>Give or take a title</h3>
      <Field label="Title">
        <select value={code} onChange={(e) => setCode(e.target.value)} required>
          <option value="">Choose a title</option>
          {titles.map((t) => <option key={t.title_code} value={t.title_code}>{t.name}</option>)}
        </select>
      </Field>
      {code && (
        <>
          <Field label="Give it to" hint={holder ? `${nameOf(holder)} holds it now and will stop holding it. You cannot give a title to yourself.` : 'You cannot give a title to yourself.'}>
            <select value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">Choose a Council member</option>
              {council.filter((id) => id !== holder).map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}
            </select>
          </Field>
          <Field label="Reason" hint="10+ characters. Recorded in the audit trail.">
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} minLength={10} maxLength={1000} required />
          </Field>
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={busy || !who}>Give title</button>
            {holder && <button type="button" className="btn btn-secondary" disabled={busy || reason.trim().length < 10} onClick={() => void remove()}>Take title away</button>}
            <button type="button" className="btn btn-secondary" disabled={busy || reason.trim().length < 10} onClick={() => void retire()}>Retire title</button>
          </div>
        </>
      )}
    </form>
  );
}

function CreateTitle({ run, busy }: { run: Action['run']; busy: boolean }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [reason, setReason] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (await run(() => rpc('council_create_title', { p_name: name, p_description: description, p_reason: reason }), `${name.trim()} added.`)) {
      setName(''); setDescription(''); setReason('');
    }
  }
  return (
    <form className="form" onSubmit={(e) => void submit(e)}>
      <h3>Add a title</h3>
      <Field label="Title name" hint="2 to 60 characters, for example Treasurer.">
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={60} required />
      </Field>
      <Field label="What it means (optional)">
        <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} />
      </Field>
      <Field label="Reason" hint="10+ characters. Recorded in the audit trail.">
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} minLength={10} maxLength={1000} required />
      </Field>
      <button type="submit" className="btn btn-primary" disabled={busy}>Add title</button>
    </form>
  );
}
