import { useState } from 'react';
import { rpc, useAction, useLoad, formatDate } from '../lib/data';
import { DriveLink } from '../components/DriveLink';
import { AGES, KINDS } from '../components/LibraryFields';
import { Field, Notice, PageHeader } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones } from '../components/Skeleton';
import '../styles/library.css';

type Item = {
  assignmentId: string; ref: string; title: string; description: string; departmentId: string; department: string;
  doneBy: string; signedOffBy: string | null; signedOffAt: string | null; note: string | null; link: string | null;
  kind: string; ageGroup: string; tags: string[]; canEdit: boolean;
};

/** Approved work that reviewers have shared with every member. */
export function LibraryPage() {
  const load = useLoad(() => rpc<Item[]>('work_library'), []);
  const action = useAction(() => load.reload());
  const [query, setQuery] = useState('');
  const [dept, setDept] = useState('');
  const [age, setAge] = useState('');
  const [kind, setKind] = useState('');
  const all = Array.isArray(load.data) ? load.data : [];
  const folders = [...new Map(all.map((i) => [i.departmentId, i.department]))].sort((a, b) => a[1].localeCompare(b[1]));
  const q = query.trim().toLowerCase();
  const shown = all.filter((i) => (!dept || i.departmentId === dept) && (!age || i.ageGroup === age) && (!kind || i.kind === kind)
    && (!q || [i.title, i.description, i.note, i.doneBy, i.ref, ...i.tags].join(' ').toLowerCase().includes(q)));

  return (
    <div className="page box">
      <PageHeader title="Work library" lead="Signed-off work from every department. Search it, open it, use it again." />
      <div className="lib-filters">
        <Field label="Search"><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Title, topic or person" /></Field>
        <Field label="Age group">
          <select value={age} onChange={(e) => setAge(e.target.value)}>
            <option value="">Any age group</option>
            {Object.entries(AGES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </Field>
        <Field label="Kind">
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">Any kind</option>
            {Object.entries(KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </Field>
      </div>
      {folders.length > 0 && (
        <div className="chips" role="group" aria-label="Department folders">
          {folders.map(([id, name]) => (
            <button key={id} type="button" className="chip" aria-pressed={dept === id} onClick={() => setDept(dept === id ? '' : id)}>
              {name} ({all.filter((i) => i.departmentId === id).length})
            </button>
          ))}
        </div>
      )}
      <Notice notice={action.notice} />
      {load.error && !load.data ? <ErrorState message={load.error} onRetry={() => void load.reload()} />
        : !load.data ? <PageBones label="Loading the library" />
        : shown.length === 0 ? (
          <EmptyState title={all.length ? 'Nothing matches' : 'Nothing shared yet'}>
            {all.length ? 'Try fewer filters.' : 'Work appears here once a reviewer adds it.'}
          </EmptyState>
        ) : (
          <>
            <p className="subtle" role="status">{shown.length} {shown.length === 1 ? 'item' : 'items'}</p>
            <ul className="lib-list">
              {shown.map((i) => (
                <li key={i.assignmentId} className="card lib-row">
                  <h2>{i.title}</h2>
                  <p className="subtle">{[i.department, `Done by ${i.doneBy}`, i.signedOffAt && `Signed off ${formatDate(i.signedOffAt)}`].filter(Boolean).join(' · ')}</p>
                  <p className="lib-tags">{[KINDS[i.kind], AGES[i.ageGroup], ...i.tags].filter(Boolean).map((t) => <span key={t}>{t}</span>)}</p>
                  {i.link && <p><DriveLink url={i.link} label="Open the file" /></p>}
                  <details>
                    <summary>Details</summary>
                    <p className="lib-text">{i.description}</p>
                    {i.note && <p className="lib-text">{i.note}</p>}
                    <p className="subtle">{[i.ref, i.signedOffBy && `Signed off by ${i.signedOffBy}`].filter(Boolean).join(' · ')}</p>
                    {i.canEdit && (
                      <button type="button" className="btn btn-text" disabled={action.busy}
                        onClick={() => void action.run(() => rpc('remove_from_library', { p_assignment_id: i.assignmentId }), 'Removed from the Work library.')}>
                        Remove from the library
                      </button>
                    )}
                  </details>
                </li>
              ))}
            </ul>
          </>
        )}
    </div>
  );
}
