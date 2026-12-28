import { useState } from 'react';
import { rpc, useLoad } from '../lib/data';
import { useProfile } from '../lib/session';
import { messageFor } from '../lib/errors';
import { formatDateTime } from '../lib/labels';
import { downloadChatLog, type ExportResult } from '../lib/chatLog';
import { removeImages } from '../lib/messageFiles';

/** Administration: how full the free 1 GB is, and HR's yearly chat log (migrations 8630 and 8640). */
type Usage = { limitBytes: number; buckets: { bucket: string; files: number; bytes: number }[] };
type Retention = { oldestAt: string | null; due: number; total: number; pendingFiles: string[]; lastPurge: { at: string; count: number; by: string } | null };

const NAMES: Record<string, string> = { 'message-files': 'Pictures in Messages', 'member-photos': 'Member photos', 'drive-covers': 'Drive photos', 'blog-photos': 'Blog photos' };
const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

export function MessageRecords() {
  const hr = useProfile().roles.some((r) => r.roleCode === 'hr_admin');
  return (
    <>
      <StorageMeter />
      {hr && <YearlyLog />}
    </>
  );
}

function StorageMeter() {
  const { data, error } = useLoad(() => rpc<Usage>('storage_usage'), [], { cacheKey: false });
  const used = data?.buckets?.reduce((n, b) => n + b.bytes, 0) ?? 0;
  return (
    <section className="card" aria-labelledby="storage-heading">
      <h2 id="storage-heading">Storage</h2>
      {error && <p className="notice notice-error">{error}</p>}
      {data?.buckets && (
        <>
          <p><strong>{size(used)}</strong> of {(data.limitBytes / 1024 ** 3).toFixed(0)} GB used</p>
          <meter className="storage-meter" min={0} max={data.limitBytes} high={data.limitBytes * 0.8} value={used}
            aria-label="Storage used">{Math.round((used / data.limitBytes) * 100)}%</meter>
          <ul className="plain-list">
            {data.buckets.map((b) => <li key={b.bucket}>{NAMES[b.bucket] ?? b.bucket}: {size(b.bytes)} in {b.files} {b.files === 1 ? 'file' : 'files'}</li>)}
          </ul>
        </>
      )}
      <p className="muted">The free plan holds 1 GB. Documents stay in Google Drive and use none of it.</p>
    </section>
  );
}

function YearlyLog() {
  const status = useLoad(() => rpc<Retention>('retention_status'), [], { cacheKey: false });
  const [made, setMade] = useState<ExportResult | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const d = status.data;

  // Pictures of deleted messages: remove the files, then let the database forget them.
  const removeFiles = async (paths: string[]) => {
    if (paths.length === 0) return 0;
    await removeImages(paths);
    return (await rpc<{ left: number }>('purge_files_done')).left;
  };
  const download = async () => {
    setBusy(true); setError(null); setDone(null); setMade(null); setSaved(false); setWord('');
    try { setMade(await downloadChatLog((n, total) => setProgress(`${n} of ${total} messages`))); }
    catch (e) { setError(messageFor(e, 'The chat log could not be made. Try again.')); }
    setProgress(null); setBusy(false);
  };
  const purge = async () => {
    if (!made) return;
    setBusy(true); setError(null);
    try {
      const r = await rpc<{ deleted: number; emptied: number; files: string[] }>('purge_old_messages', { p_export: made.exportId, p_confirm: word.trim() });
      const left = await removeFiles(r.files);
      setDone(`${r.deleted + r.emptied} messages over a year old were deleted.${left > 0 ? ` ${left} picture files are still to be removed.` : ''}`);
      setMade(null);
      await status.reload();
    } catch (e) { setError(messageFor(e)); }
    setBusy(false);
  };

  return (
    <section className="card" aria-labelledby="chatlog-heading">
      <h2 id="chatlog-heading">Yearly chat log</h2>
      <p className="muted">Messages are kept for one year. Download the full log, keep the file safe, then delete what is over a year old. The audit trail is kept.</p>
      {(error || status.error) && <p className="notice notice-error" role="alert">{error ?? status.error}</p>}
      {done && <p className="notice notice-ok" role="status">{done}</p>}
      {d && d.total !== undefined && (
        <>
          <p>{d.due > 0 ? <strong>{d.due} {d.due === 1 ? 'message is' : 'messages are'} over a year old.</strong> : 'Nothing is over a year old.'}
            {d.oldestAt && <> Oldest: {formatDateTime(d.oldestAt)}.</>}</p>
          {d.lastPurge && <p className="muted">Last deletion: {formatDateTime(d.lastPurge.at)} by {d.lastPurge.by} ({d.lastPurge.count} messages).</p>}
          {d.pendingFiles.length > 0 && (
            <p>{d.pendingFiles.length} picture files still to be removed.{' '}
              <button type="button" className="btn btn-secondary" disabled={busy}
                onClick={() => { setBusy(true); void removeFiles(d.pendingFiles).then(() => status.reload()).catch((e) => setError(messageFor(e))).finally(() => setBusy(false)); }}>
                Remove them
              </button></p>
          )}
        </>
      )}
      <div className="actions">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void download()}>
          {progress ? `Making the file: ${progress}` : 'Download the full chat log'}
        </button>
      </div>
      {made && (
        <div className="msg-purge">
          <p role="status">Downloaded {made.messages} messages.{made.missingImages > 0 && ` ${made.missingImages} pictures could not be read.`} Open the file and check it before going on.</p>
          {d && d.due > 0 && (
            <>
              <label className="check"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I have opened the file and saved it somewhere safe.</label>
              <label className="field"><span className="field-label">Type DELETE to delete messages over a year old. This cannot be undone.</span>
                <input value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" /></label>
              <button type="button" className="btn btn-primary" disabled={busy || !saved || word.trim() !== 'DELETE'} onClick={() => void purge()}>
                Delete old messages
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
