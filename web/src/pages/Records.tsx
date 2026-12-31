import { lazy, Suspense, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { formatDate, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { downloadCsv, KIND_LABEL, KIND_PLURAL, loadRecords, toCsv, type RecordKind, type RecordRow } from '../lib/records';
import { PageHeader, Status } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones } from '../components/Skeleton';
import { Drawer } from '../components/Drawer';
import { RecordSheet } from '../components/RecordHistory';
import { useCanSeeAllLeaves, useCanSeeCampaigns } from '../lib/access';
import { useMediaQuery } from '../lib/useMediaQuery';
// Base UI's drawer loads only on phones, the first time Records shows the Filters button.
const FilterSheet = lazy(() => import('../components/FilterSheet').then((m) => ({ default: m.FilterSheet })));

const statusLabel = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/**
 * The audit layer: one list per kind of record, with its reference, status, department and dates.
 * Every read goes through RLS, so a head sees their department and the Council sees everything.
 * Opening a row shows its full history; the list exports to CSV as shown (after filters).
 */
export function RecordsPage() {
  const campaigns = useCanSeeCampaigns();
  const leaves = useCanSeeAllLeaves();
  const kinds: RecordKind[] = ['task', 'request', 'issue', ...(campaigns ? ['campaign' as const] : []), ...(leaves ? ['leave' as const] : [])];
  const [params, setParams] = useSearchParams();
  const kind = (kinds as string[]).includes(params.get('kind') ?? '') ? params.get('kind') as RecordKind : 'task';
  const openRef = params.get('ref');
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');
  // Phones get the filters in a bottom sheet behind one button, so the list starts higher up.
  const phone = useMediaQuery('(max-width: 599.98px)');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const { byId } = useDepartments();
  const { data, error, loading, reload } = useLoad(() => loadRecords(kind), [kind]);

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next);
  };
  const chooseKind = (k: RecordKind) => { setStatus(''); setText(''); setParams(k === 'task' ? {} : { kind: k }); };

  const statuses = useMemo(() => [...new Set((data ?? []).map((r) => r.status))].sort(), [data]);
  const q = text.trim().toLowerCase();
  const shown = (data ?? []).filter((r) => (!status || r.status === status)
    && (!q || r.ref.toLowerCase().includes(q) || r.title.toLowerCase().includes(q) || (r.person ?? '').toLowerCase().includes(q)));
  const dept = (r: RecordRow) => (r.department ? departmentName(byId, r.department) : '');
  const dueLabel = kind === 'request' ? 'Needed by' : kind === 'campaign' ? 'Target' : kind === 'leave' ? 'Until' : 'Due';
  const person = kind === 'task' ? 'Assigned to' : kind === 'leave' ? 'Member' : null;

  const active = (q ? 1 : 0) + (status ? 1 : 0);
  const clearFilters = () => { setText(''); setStatus(''); };
  const fields = (
    <>
      <label className="field">
        <span className="field-label">Find</span>
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Reference, title or person" enterKeyHint="search" autoCapitalize="none" autoCorrect="off" />
      </label>
      <label className="field">
        <span className="field-label">Status</span>
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option>
          {statuses.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
        </select>
      </label>
    </>
  );

  function exportCsv() {
    const headers = ['Reference', 'Title', 'Status', 'Department', ...(person ? [person] : []), 'Opened', ...(kind === 'issue' ? [] : [dueLabel])];
    const body = shown.map((r) => [r.ref, r.title, r.status, dept(r), ...(person ? [r.person] : []), r.opened.slice(0, 10), ...(kind === 'issue' ? [] : [r.due])]);
    downloadCsv(`project-kitab-${KIND_PLURAL[kind].toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(headers, body));
  }

  return (
    <div className="page box">
      <PageHeader title="Records and history"
        lead="Every task, request, issue, campaign and leave you can see, by reference. Open one for its full history, or export the list for an audit." />

      <div className="toolbar">
        <div className="chips" role="group" aria-label="Kind of record">
          {kinds.map((k) => (
            <button key={k} type="button" className="chip" aria-pressed={k === kind} onClick={() => chooseKind(k)}>{KIND_PLURAL[k]}</button>
          ))}
        </div>
        <button type="button" className="btn btn-secondary" disabled={!shown.length} onClick={exportCsv}>
          Export {shown.length} to CSV
        </button>
      </div>

      {phone ? (
        <div className="filters-bar">
          <Suspense fallback={<button type="button" className="btn btn-secondary" disabled>Filters</button>}>
          <FilterSheet open={filtersOpen} onOpenChange={setFiltersOpen} title="Filters"
            trigger={<>Filters{active ? <span className="badge">{active}<span className="visually-hidden"> on</span></span> : null}</>}
            footer={<>
              <button type="button" className="btn btn-text" disabled={!active} onClick={clearFilters}>Clear</button>
            </>}
            doneLabel={`Show ${shown.length} ${shown.length === 1 ? KIND_LABEL[kind].toLowerCase() : KIND_PLURAL[kind].toLowerCase()}`}>
            <div className="sheet-filters">
              <label className="field">
                <span className="field-label">Find</span>
                <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Reference, title or person" enterKeyHint="search" autoCapitalize="none" autoCorrect="off" data-base-ui-swipe-ignore="" />
              </label>
              <div className="field">
                <span className="field-label" id="sheet-status">Status</span>
                {/* Chips never start a drag: a tap on one is a choice, not a swipe. */}
                <div className="chips" role="group" aria-labelledby="sheet-status" data-base-ui-swipe-ignore="">
                  {['', ...statuses].map((s) => (
                    <button key={s || 'any'} type="button" className="chip" aria-pressed={status === s} onClick={() => setStatus(s)}>
                      {s ? statusLabel(s) : 'Any status'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </FilterSheet>
          </Suspense>
          {active ? <button type="button" className="btn btn-text" onClick={clearFilters}>Clear</button> : null}
        </div>
      ) : <div className="filters">{fields}</div>}

      {error && !data ? <ErrorState message={error} onRetry={() => void reload()} />
        : loading && !data ? <PageBones label={`Loading ${KIND_PLURAL[kind].toLowerCase()}`} />
        : !data?.length ? <EmptyState title={`No ${KIND_PLURAL[kind].toLowerCase()} yet`}>When there are {KIND_PLURAL[kind].toLowerCase()} you can see, they are listed here.</EmptyState>
        : (
          <>
            <p className="muted records-count" role="status">{shown.length === data.length ? `${data.length} ${KIND_PLURAL[kind].toLowerCase()}` : `${shown.length} of ${data.length} ${KIND_PLURAL[kind].toLowerCase()}`}</p>
            {shown.length === 0 ? <p className="muted">Nothing matches. Clear the filters to see every {KIND_LABEL[kind].toLowerCase()}.</p> : (
              <div className="table-wrap" role="region" aria-label={KIND_PLURAL[kind]} tabIndex={0}>
                <table className="data-table records-table">
                  <caption className="visually-hidden">{KIND_PLURAL[kind]}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Reference</th><th scope="col">Title</th><th scope="col">Status</th>
                      {kind !== 'campaign' && <th scope="col">Department</th>}
                      {person && <th scope="col">{person}</th>}
                      <th scope="col">Opened</th>
                      {kind !== 'issue' && <th scope="col">{dueLabel}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => (
                      <tr key={r.id}>
                        <td><button type="button" className="ref-button" onClick={() => setParam('ref', r.ref)}>
                          <span className="ref">{r.ref}</span><span className="visually-hidden">: open the history</span>
                        </button></td>
                        <td className="records-title">{r.title}</td>
                        <td><Status value={r.status} /></td>
                        {kind !== 'campaign' && <td>{dept(r)}</td>}
                        {person && <td>{r.person ?? ''}</td>}
                        <td>{formatDate(r.opened)}</td>
                        {kind !== 'issue' && <td>{r.due ? formatDate(r.due) : ''}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

      {openRef && (
        <Drawer beside label={`Record ${openRef}`} onClose={() => setParam('ref', null)}>
          <RecordSheet recordRef={openRef} onClose={() => setParam('ref', null)} />
        </Drawer>
      )}
    </div>
  );
}
