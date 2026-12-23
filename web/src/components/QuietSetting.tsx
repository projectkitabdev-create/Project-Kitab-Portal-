import { useState } from 'react';
import { rpc, useAction, useLoad } from '../lib/data';
import { Field, Notice } from './Ui';

/* Which phone alerts to skip. The Inbox always keeps every update. */
const KINDS: [string, string][] = [
  ['work', 'Tasks'], ['drives', 'Drives and events'], ['messages', 'Messages'], ['meetings', 'Meetings'], ['campaigns', 'Campaigns'], ['places', 'Places']
];
type Prefs = { muted: string[]; from: string | null; to: string | null };

export function QuietSetting() {
  const saved = useLoad(() => rpc<Prefs>('my_alert_prefs'), [], { cacheKey: false });
  if (!saved.data || !Array.isArray(saved.data.muted)) return null;
  return <QuietForm start={saved.data} />;
}

function QuietForm({ start }: { start: Prefs }) {
  const [muted, setMuted] = useState(start.muted);
  const [from, setFrom] = useState(start.from?.slice(0, 5) ?? '');
  const [to, setTo] = useState(start.to?.slice(0, 5) ?? '');
  const action = useAction();
  return (
    <form className="form" aria-label="Phone alert choices" onSubmit={(e) => {
      e.preventDefault();
      void action.run(() => rpc('set_my_alert_prefs', { p_muted: muted, p_from: from || null, p_to: to || null }), 'Saved.');
    }}>
      <Notice notice={action.notice} />
      <fieldset className="checkbox-group">
        <legend className="field-label">Send phone alerts for</legend>
        {KINDS.map(([v, l]) => (
          <label key={v} className="check-row">
            <input type="checkbox" checked={!muted.includes(v)} onChange={() => setMuted(muted.includes(v) ? muted.filter((x) => x !== v) : [...muted, v])} />
            <span>{l}</span>
          </label>
        ))}
      </fieldset>
      <div className="form-row">
        <Field label="Quiet from"><input type="time" value={from} onChange={(e) => setFrom(e.target.value)} required={!!to} /></Field>
        <Field label="Quiet until"><input type="time" value={to} onChange={(e) => setTo(e.target.value)} required={!!from} /></Field>
      </div>
      <p className="subtle">India time. Urgent alerts still arrive. Your Inbox keeps everything.</p>
      <button type="submit" className="btn btn-secondary" disabled={action.busy}>Save alert choices</button>
    </form>
  );
}
