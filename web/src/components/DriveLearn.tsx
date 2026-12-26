import { useState } from 'react';
import { rpc, useAction, useLoad } from '../lib/data';
import { ageWords, type LearnItem, type LearnLibrary, type LearnVersion } from '../lib/learn';
import { Field, Notice } from './Ui';
import { LearnRead } from './LearnRead';

type State = {
  canChoose: boolean; module: LearnVersion | null; choices: { itemId: string; title: string; topic: string; ageGroup: string | null }[];
  /** Null for people who run drives but may not see who has read it. */
  readers: { name: string; read: boolean }[] | null;
};

/** On the drive desk: which module this drive is taught from, and who has read it. */
export function DriveModuleStep({ driveId }: { driveId: string }) {
  const load = useLoad(() => rpc<State>('drive_learn', { p_drive_id: driveId }), [driveId], { cacheKey: false });
  const action = useAction(() => load.reload());
  const [pick, setPick] = useState('');
  const d = load.data;
  if (!d) return load.error ? <p className="muted">{load.error}</p> : null;
  const set = (id: string | null, done: string) => void action.run(() => rpc('set_drive_module', { p_drive_id: driveId, p_item_id: id }), done).then((ok) => { if (ok) setPick(''); });
  const read = d.readers?.filter((r) => r.read).length ?? 0;
  if (!d.module && !d.canChoose) return <p className="muted">No teaching module was chosen for this drive.</p>;
  return (
    <div className="drive-module">
      <Notice notice={action.notice} />
      {d.module && <>
        <details className="drive-brief-card"><summary>Teaching module: {d.module.title}</summary><LearnRead v={d.module} /></details>
        {d.readers && (d.readers.length === 0 ? <p className="muted">Nobody has a place yet.</p>
          : <details className="drive-brief-card"><summary>{read} of {d.readers.length} {d.readers.length === 1 ? 'person has' : 'people have'} read it</summary>
            <ul className="learn-readers">{d.readers.map((r, i) => <li key={i}>{r.name}<span className="subtle">{r.read ? 'Read' : 'Not yet'}</span></li>)}</ul></details>)}
      </>}
      {d.canChoose && (d.choices.length === 0 ? !d.module && <p className="field-hint">No teaching modules are approved yet. Curriculum Development adds them under Learn on the Volunteers page.</p> : (
        <form className="form" onSubmit={(e) => { e.preventDefault(); set(pick, 'Module set. Everyone with a place has been told.'); }}>
          <Field label={d.module ? 'Change the module' : 'Teaching module'} hint="Volunteers see it on their ticket and are reminded the evening before.">
            <select value={pick} onChange={(e) => setPick(e.target.value)} required>
              <option value="">Choose a module</option>
              {d.choices.map((c) => <option key={c.itemId} value={c.itemId} disabled={c.itemId === d.module?.itemId}>{c.topic}: {c.title} ({ageWords(c.ageGroup)})</option>)}
            </select>
          </Field>
          <div className="actions">
            <button type="submit" className="btn btn-secondary" disabled={action.busy || !pick}>Use this module</button>
            {d.module && <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => set(null, 'Module taken off this drive.')}>Take it off</button>}
          </div>
        </form>
      ))}
    </div>
  );
}

/** On a member's own drive card: the module, and "I've read it". */
export function DriveModuleCard({ versionId }: { versionId: string }) {
  const [open, setOpen] = useState(false);
  const load = useLoad<LearnItem | null>(async () => (open ? (await rpc<LearnLibrary>('learn')).items.find((i) => i.versionId === versionId) ?? null : null), [versionId, open]);
  const action = useAction(() => load.reload());
  const v = load.data;
  return (
    <details className="drive-brief-card" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Your teaching module</summary>
      {v ? <>
        <p><strong>{v.title}</strong></p>
        <LearnRead v={v} />
        <Notice notice={action.notice} />
        {v.read ? <p className="drive-ok">You’ve read it.</p>
          : <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => void action.run(() => rpc('learn_read', { p_version_id: v.versionId }), 'Thank you. The drive lead can see you’ve read it.')}>I’ve read it</button>}
      </> : open && <p className="muted">{load.error || (load.loading ? 'Loading' : 'This module can’t be shown now.')}</p>}
    </details>
  );
}
