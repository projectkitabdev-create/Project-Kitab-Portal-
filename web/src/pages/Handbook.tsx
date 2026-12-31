import { useState, type FormEvent } from 'react';
import { Drawer } from '../components/Drawer';
import { DriveLink } from '../components/DriveLink';
import { Field, Notice, PageHeader } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones } from '../components/Skeleton';
import { formatDate, rpc, useAction, useLoad } from '../lib/data';
import '../styles/handbook.css';

type Doc = {
  documentId: string; title: string; summary: string; link: string; mustRead: boolean; edition: number; editionAt: string;
  retired: boolean; readAt: string | null; readBefore: boolean; readers?: number; activeMembers?: number;
};
type Shelf = { canManage: boolean; documents: Doc[] };

const stateOf = (d: Doc) => (d.readAt ? 'Read' : d.readBefore ? 'New edition, read it again' : d.mustRead ? 'Must read' : 'Not read yet');
/** Heights and covers come from the document itself, so a book looks the same on every visit. */
const seed = (id: string) => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 997, 7);

/** Handbook shelf (spec: docs/HANDBOOK.md): documents as books. A gold ribbon marks the ones you have read. */
export function HandbookPage() {
  const load = useLoad(() => rpc<Shelf>('handbook'), []);
  const action = useAction(() => load.reload());
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Doc | 'new' | null>(null);
  const all = load.data?.documents ?? [];
  const books = all.filter((d) => !d.retired);
  const off = all.filter((d) => d.retired);
  const must = books.filter((d) => d.mustRead);
  const counted = must.length ? must : books;
  const read = counted.filter((d) => d.readAt).length;
  const open = books.find((d) => d.documentId === openId);
  const canManage = !!load.data?.canManage;

  return (
    <div className="page box">
      <PageHeader title="Handbook shelf" lead="How Project Kitab works, in one place. Open a book, read it, and it gets a gold ribbon."
        action={canManage ? <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>Add a document</button> : undefined} />
      <Notice notice={action.notice} />
      {load.error && !load.data ? <ErrorState message={load.error} onRetry={() => void load.reload()} />
        : !load.data ? <PageBones label="Loading the shelf" />
        : !books.length ? (
          <EmptyState title="The shelf is empty">{canManage ? 'Add the first document. Use a Google Drive link.' : 'Documents will appear here once they are added.'}</EmptyState>
        ) : (
          <>
            <div className="hb-progress">
              <p role="status"><strong>{read} of {counted.length}</strong> {must.length ? 'must-read documents read' : 'documents read'}</p>
              <progress max={counted.length} value={read} aria-hidden="true" />
            </div>
            <ul className="hb-shelf">
              {books.map((d) => {
                const n = seed(d.documentId);
                return (
                  <li key={d.documentId}>
                    <button type="button" className={`hb-book${d.readAt ? ' is-read' : d.mustRead || d.readBefore ? ' is-waiting' : ''}`} data-cover={n % 4}
                      style={{ height: 212 + (n % 5) * 9 }} aria-label={`${d.title}. ${stateOf(d)}`} aria-expanded={openId === d.documentId} onClick={() => setOpenId(d.documentId)}>
                      <span className="hb-title" aria-hidden="true">{d.title}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="hb-key subtle"><span className="hb-key-read" aria-hidden="true" /> Read <span className="hb-key-wait" aria-hidden="true" /> Waiting for you</p>
          </>
        )}
      {canManage && off.length > 0 && (
        <details className="hb-off">
          <summary>Off the shelf ({off.length})</summary>
          <ul>
            {off.map((d) => (
              <li key={d.documentId}>
                <span>{d.title}</span>
                <button type="button" className="btn btn-secondary" disabled={action.busy}
                  onClick={() => void action.run(() => rpc('handbook_shelve', { p_document_id: d.documentId, p_on_shelf: true }), 'Back on the shelf.')}>
                  Put back<span className="visually-hidden">: {d.title}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {open && (
        <Drawer key={open.documentId} beside label={open.title} onClose={() => setOpenId(null)}>
          <div className="hb-open">
            <div className="hb-open-head">
              <h2>{open.title}</h2>
              <button type="button" className="btn btn-secondary drawer-close" onClick={() => setOpenId(null)}>Close</button>
            </div>
            <p className="subtle">{[stateOf(open), `Edition ${open.edition}`, formatDate(open.editionAt)].join(' · ')}</p>
            {open.summary && <p className="hb-text">{open.summary}</p>}
            <p><DriveLink url={open.link} label="Open the document" /></p>
            {open.readAt ? <p className="hb-done">You read this on {formatDate(open.readAt)}.</p> : (
              <button type="button" className="btn btn-primary" disabled={action.busy}
                onClick={() => void action.run(() => rpc('handbook_mark_read', { p_document_id: open.documentId, p_edition: open.edition }), 'Read. The ribbon is on.')}>
                I’ve read this
              </button>
            )}
            {canManage && <Keeper doc={open} busy={action.busy} onEdit={() => setEditing(open)}
              onTakeOff={() => void action.run(() => rpc('handbook_shelve', { p_document_id: open.documentId, p_on_shelf: false }), 'Taken off the shelf.')} />}
          </div>
        </Drawer>
      )}
      {editing && <DocForm doc={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); void load.reload(); }} />}
    </div>
  );
}

function Keeper({ doc, busy, onEdit, onTakeOff }: { doc: Doc; busy: boolean; onEdit: () => void; onTakeOff: () => void }) {
  const [show, setShow] = useState(false);
  const unread = useLoad<{ memberId: string; name: string }[]>(async () => (show ? rpc('handbook_unread', { p_document_id: doc.documentId }) : []), [show, doc.documentId, doc.edition, doc.readers]);
  return (
    <section className="hb-keeper" aria-label="Keep this document">
      <p><strong>{doc.readers} of {doc.activeMembers}</strong> members have read this edition.</p>
      <details onToggle={(e) => setShow(e.currentTarget.open)}>
        <summary>Who has not read it</summary>
        {unread.error ? <ErrorState message={unread.error} onRetry={() => void unread.reload()} />
          : show && (unread.loading && !unread.data?.length ? <p className="subtle">Loading names…</p>
          : unread.data?.length ? <ul className="hb-names">{unread.data.map((m) => <li key={m.memberId}>{m.name}</li>)}</ul>
          : <p className="subtle">Everyone has read it.</p>)}
      </details>
      <div className="actions">
        <button type="button" className="btn btn-secondary" onClick={onEdit}>Edit</button>
        <button type="button" className="btn btn-text" disabled={busy} onClick={onTakeOff}>Take off the shelf</button>
      </div>
    </section>
  );
}

function DocForm({ doc, onClose, onSaved }: { doc: Doc | null; onClose: () => void; onSaved: () => void }) {
  const action = useAction();
  const [title, setTitle] = useState(doc?.title ?? '');
  const [summary, setSummary] = useState(doc?.summary ?? '');
  const [link, setLink] = useState(doc?.link ?? '');
  const [mustRead, setMustRead] = useState(doc?.mustRead ?? true);
  const [again, setAgain] = useState(false);
  const heading = doc ? 'Edit the document' : 'Add a document';
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await action.run(() => rpc('handbook_save', {
      p_document_id: doc?.documentId ?? null, p_title: title, p_summary: summary, p_link: link.trim(), p_must_read: mustRead, p_new_edition: again
    }), doc ? 'Document saved.' : 'Added to the shelf.');
    if (ok) onSaved();
  };
  return (
    <Drawer label={heading} onClose={onClose}>
      <form className="hb-open form" onSubmit={(e) => void save(e)}>
        <div className="hb-open-head">
          <h2>{heading}</h2>
          <button type="button" className="btn btn-secondary drawer-close" onClick={onClose}>Close</button>
        </div>
        <Field label="Title" hint="Short enough for a book’s spine: up to 60 characters.">
          <input type="text" required minLength={3} maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="What it covers (optional)">
          <textarea rows={3} maxLength={300} value={summary} onChange={(e) => setSummary(e.target.value)} />
        </Field>
        <Field label="Google Drive link" hint="In Drive, share the file so that every member can view it.">
          <input required type="url" maxLength={500} pattern="https://(drive|docs)\.google\.com/.*" title="A link that starts with https://drive.google.com or https://docs.google.com" value={link} onChange={(e) => setLink(e.target.value)} />
        </Field>
        <label className="check-row"><input type="checkbox" checked={mustRead} onChange={(e) => setMustRead(e.target.checked)} /> Every member must read it</label>
        {doc && <label className="check-row"><input type="checkbox" checked={again} onChange={(e) => setAgain(e.target.checked)} /> New edition: ask everyone to read it again</label>}
        {(mustRead && (!doc || again || !doc.mustRead)) && <p className="field-hint">Members get an Inbox alert when you save.</p>}
        <Notice notice={action.notice} />
        <button type="submit" className="btn btn-primary" disabled={action.busy}>{doc ? 'Save' : 'Add to the shelf'}</button>
      </form>
    </Drawer>
  );
}
