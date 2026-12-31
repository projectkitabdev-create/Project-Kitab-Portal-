import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { rows, rpc, useAction, useLoad } from '../lib/data';
import { DriveLink } from './DriveLink';
import { LibraryFields, libraryArgs, useLibraryDetails } from './LibraryFields';
import { Notice } from './Ui';
import { ErrorState } from './States';
import { SkeletonList } from './Skeleton';

type Sent = { note: string | null; evidence_url: string | null };

/** What was handed in for an approved task, kept readable after sign-off. */
export function ApprovedWork({ assignmentId, title, shared, canShare, onChange }: {
  assignmentId: string; title: string; shared: boolean; canShare: boolean; onChange: () => void;
}) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="btn btn-text" onClick={() => setOpen(true)}>View work<span className="visually-hidden">: {title}</span></button>;
  return <Opened assignmentId={assignmentId} shared={shared} canShare={canShare} onChange={onChange} close={() => setOpen(false)} />;
}

function Opened({ assignmentId, shared, canShare, onChange, close }: {
  assignmentId: string; shared: boolean; canShare: boolean; onChange: () => void; close: () => void;
}) {
  const sent = useLoad(() => rows<Sent>(supabase.from('work_submissions').select('note, evidence_url')
    .eq('assignment_id', assignmentId).eq('review_status', 'approved').order('revision_number', { ascending: false }).limit(1)), [assignmentId]);
  const action = useAction(onChange);
  const [details, setDetails] = useLibraryDetails();
  const s = sent.data?.[0];
  return (
    <div className="form">
      {sent.error && !sent.data ? <ErrorState message={sent.error} onRetry={() => void sent.reload()} />
        : !sent.data ? <SkeletonList label="Loading the work" /> : (
          <>
            {s?.note && <p>{s.note}</p>}
            {s?.evidence_url ? <p><DriveLink url={s.evidence_url} label="Submitted file" /></p> : <p className="muted">No file was attached.</p>}
          </>
        )}
      <Notice notice={action.notice} />
      {canShare && (shared ? (
        <button type="button" className="btn btn-secondary" disabled={action.busy}
          onClick={() => void action.run(() => rpc('remove_from_library', { p_assignment_id: assignmentId }), 'Removed from the Work library.')}>
          Remove from the library
        </button>
      ) : (
        <>
          <LibraryFields value={details} onChange={setDetails} />
          <button type="button" className="btn btn-secondary" disabled={action.busy}
            onClick={() => void action.run(() => rpc('add_to_library', libraryArgs(assignmentId, details)), 'Added to the Work library.')}>
            Add to the library
          </button>
        </>
      ))}
      <button type="button" className="btn btn-text" onClick={close}>Close</button>
    </div>
  );
}
