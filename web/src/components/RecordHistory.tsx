import { useState } from 'react';
import { Link } from 'react-router-dom';
import { rpc, useLoad } from '../lib/data';
import { formatDateTime } from '../lib/labels';
import { eventWords, KIND_LABEL, KIND_PLURAL, recordHome, type History } from '../lib/records';
import { Status } from './Ui';
import { Drawer } from './Drawer';

const useHistory = (recordRef: string) => useLoad(() => rpc<History>('record_history', { p_ref: recordRef }), [recordRef]);

/**
 * One item's history, newest first, read from the audit tables by api.record_history.
 * It cannot be edited: every line was written by the action it describes.
 */
function Timeline({ history, error, loading }: { history: History | null; error: string; loading: boolean }) {
  return (
    <section className="history" aria-labelledby="history-title">
      <h2 className="history-title" id="history-title">History</h2>
      {error ? <p className="notice notice-error">{error}</p>
        : loading && !history ? <p className="muted">Loading the history…</p>
        : history && history.events.length === 0 ? <p className="muted">Nothing has been recorded for this item yet.</p>
        : history && (
          <ol className="timeline">
            {history.events.map((e, i) => (
              <li key={`${e.at}-${i}`} className="timeline-item">
                <p className="timeline-line"><strong>{eventWords(e)}</strong>{e.actor && <> by {e.actor}</>}</p>
                <time className="timeline-at" dateTime={e.at}>{formatDateTime(e.at)}</time>
                {e.note && <p className="timeline-note">{e.note}</p>}
              </li>
            ))}
          </ol>
        )}
    </section>
  );
}

/** The history block inside an item's own screen (the task drawer, for example). */
export function RecordHistory({ recordRef }: { recordRef: string }) {
  const { data, error, loading } = useHistory(recordRef);
  return <Timeline history={data} error={error} loading={loading} />;
}

/** A record opened from Records or from search: its reference, title, status and history. */
export function RecordSheet({ recordRef, onClose }: { recordRef: string; onClose: () => void }) {
  const { data, error, loading } = useHistory(recordRef);
  return (
    <article className="record-sheet">
      <button type="button" className="btn btn-secondary drawer-close" onClick={onClose}>Close<span className="visually-hidden"> the record</span></button>
      <header className="record-head">
        <p className="record-ref"><span className="ref">{data?.ref ?? recordRef}</span>{data && <span>{KIND_LABEL[data.kind]}</span>}</p>
        <h1>{data?.title ?? recordRef}</h1>
        {data && (
          <p className="record-meta">
            <Status value={data.status} />
            <Link className="btn btn-secondary btn-sm" to={recordHome(data.kind, data.id, data.mine)} onClick={onClose}>
              Open in {data.kind !== 'task' ? KIND_PLURAL[data.kind] : data.mine ? 'My work' : 'the board'}
            </Link>
          </p>
        )}
      </header>
      <Timeline history={data} error={error} loading={loading} />
    </article>
  );
}

/** A record's reference (TSK-0142, REQ-0031…) as a button that opens its full history. */
export function RefButton({ value, onOpen }: { value: string; onOpen: (ref: string) => void }) {
  return (
    <button type="button" className="ref-button" onClick={() => onOpen(value)}>
      <span className="ref">{value}</span><span className="visually-hidden">: open the history</span>
    </button>
  );
}

/** One history drawer per page: open(ref) shows that record; put drawer at the end of the page. */
export function useRecordDrawer() {
  const [ref, setRef] = useState<string | null>(null);
  const close = () => setRef(null);
  const drawer = ref
    ? <Drawer beside label={`Record ${ref}`} onClose={close}><RecordSheet recordRef={ref} onClose={close} /></Drawer>
    : null;
  return { open: setRef, drawer };
}
