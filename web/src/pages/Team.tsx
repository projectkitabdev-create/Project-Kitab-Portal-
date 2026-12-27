import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { PageHeader, Notice } from '../components/Ui';
import { Drawer } from '../components/Drawer';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';
import { TeamCard, TeamFace, type Person } from '../components/team/TeamCard';
import { reducedMotion } from '../lib/motion';
import { useAction } from '../lib/data';
import {
  addSeat, centreFaces, clearLines, clearTeamPhoto, GROUPS, groupName, loadTeam, monthYear, newIds, removePast, removeSeat, reorderSeats,
  replaceHolder, saveTeamPhoto, setSeatTitle, teamCandidates, useTeam, useTeamPhotos, type Candidate, type Seat, type Team, type TeamGroup
} from '../lib/team';
import '../styles/team.css';

/**
 * Meet the team (spec: docs/departments/meet-the-team.md). Every member sees the team as rows of
 * photo tiles; a tile opens into the person's full card. The Council, the Trustee and HR manage
 * the seats from "Manage the team".
 */
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
const asPerson = (s: Seat): Person => ({
  memberId: s.memberId ?? s.seatId, name: s.name ?? '', title: s.title, photoPath: s.photoPath, ask: s.ask, about: s.about, since: s.since
});

export function TeamPage() {
  const team = useTeam();
  const [error, setError] = useState('');
  const [open, setOpen] = useState<{ seat: Seat; from: HTMLElement } | null>(null);
  const [managing, setManaging] = useState(false);
  const fresh = useMemo(newIds, []);
  useEffect(() => { loadTeam(true).catch(() => setError('The team could not be loaded.')); }, []);
  const canManage = !!team?.canManage;
  useEffect(() => { if (canManage) void centreFaces(); }, [canManage]);
  const photos = useTeamPhotos([...(team?.seats ?? []).map((s) => s.photoPath), ...(team?.past ?? []).map((p) => p.photoPath)]);

  if (!team) {
    return (
      <div className="page tm-page">
        <PageHeader eyebrow="Organisation" title="Meet the team" />
        {error ? <ErrorState message={error} onRetry={() => { setError(''); loadTeam(true).catch(() => setError('The team could not be loaded.')); }} />
          : <SkeletonList label="Loading the team" />}
      </div>
    );
  }
  const people = new Set(team.seats.filter((s) => !s.open).map((s) => s.memberId)).size;
  return (
    <div className="page tm-page">
      <PageHeader eyebrow="Organisation" title="Meet the team"
        lead={people ? `The ${people} ${people === 1 ? 'person' : 'people'} who run Project Kitab. Open anyone to see what to ask them about.` : undefined}
        action={team.canManage ? <button type="button" className="btn btn-primary" onClick={() => setManaging(true)}>Manage the team</button> : undefined} />
      {!team.seats.length ? (
        <EmptyState title="Nobody on the team yet">
          {team.canManage ? 'Add the first seat with “Manage the team”.' : 'The team will appear here once it is set up.'}
        </EmptyState>
      ) : (
        <div className="tm-groups">
          {GROUPS.map((g) => {
            const seats = team.seats.filter((s) => s.group === g.id);
            if (!seats.length) return null;
            return (
              <section key={g.id} className="tm-group" aria-labelledby={`tm-g-${g.id}`}>
                <h2 id={`tm-g-${g.id}`}>{g.name}</h2>
                <p>{g.blurb}</p>
                <ul className="tm-tiles">
                  {seats.map((s) => (
                    <li key={s.seatId}>
                      {s.open ? (
                        <div className="tm-tile is-open">
                          <span className="tm-av tm-av-open" aria-hidden="true" />
                          <span><b>Seat open</b><small>{s.title}</small></span>
                        </div>
                      ) : (
                        <button type="button" className={`tm-tile${fresh.has(s.memberId ?? '') ? ' is-new' : ''}`}
                          onClick={(e) => setOpen({ seat: s, from: e.currentTarget })}>
                          {fresh.has(s.memberId ?? '') && <span className="tm-new">New</span>}
                          <TeamFace person={asPerson(s)} url={s.photoPath ? photos[s.photoPath] : undefined} />
                          <span><b>{s.name}</b><small>{s.title}</small></span>
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {team.past.length > 0 && (
            <section className="tm-group tm-past" aria-labelledby="tm-g-past">
              <h2 id="tm-g-past">Past team</h2>
              <p>People who held a seat before. Thank you.</p>
              <ul className="tm-tiles">
                {team.past.map((p) => (
                  <li key={p.pastId}>
                    <div className="tm-tile is-past">
                      <TeamFace person={p} url={p.photoPath ? photos[p.photoPath] : undefined} />
                      <span><b>{p.name}</b><small>{p.title}</small><small className="tm-k">{monthYear(p.since)} to {monthYear(p.until)}</small></span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
      {open && <Focus seat={open.seat} from={open.from} url={open.seat.photoPath ? photos[open.seat.photoPath] : undefined}
        isNew={fresh.has(open.seat.memberId ?? '')} onClose={() => setOpen(null)} />}
      {managing && <Manage team={team} photos={photos} onClose={() => setManaging(false)} />}
    </div>
  );
}

/** A tile opens into its full card, growing from where the tile sits, and closes back into it. */
function Focus({ seat, from, url, isNew, onClose }: { seat: Seat; from: HTMLElement; url?: string; isNew: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const closing = useRef(false);
  const fromTransform = () => {
    const a = from.getBoundingClientRect(), b = box.current!.getBoundingClientRect();
    return `translate(${a.left + a.width / 2 - (b.left + b.width / 2)}px, ${a.top + a.height / 2 - (b.top + b.height / 2)}px) scale(${a.width / b.width}, ${a.height / b.height})`;
  };
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    d.showModal();
    if (!reducedMotion() && box.current) box.current.animate([{ transform: fromTransform(), opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: EASE });
    return () => { if (d.open) d.close(); if (from.isConnected) from.focus({ preventScroll: true }); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    if (reducedMotion() || !box.current) { onClose(); return; }
    box.current.animate([{ transform: 'none', opacity: 1 }, { transform: fromTransform(), opacity: 0 }], { duration: 240, easing: EASE, fill: 'forwards' }).finished.then(onClose, onClose);
  };
  return (
    <dialog ref={ref} className="tm-focus" aria-labelledby="tm-focus-name"
      onCancel={(e) => { e.preventDefault(); close(); }}
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div ref={box} className="tm-focus-box">
        <TeamCard person={asPerson(seat)} url={url} isNew={isNew} headingId="tm-focus-name" />
        <button type="button" className="tm-close" aria-label="Close" onClick={close}>×</button>
      </div>
    </dialog>
  );
}

/** The manager sheet: add a seat, hand a seat on, edit titles and order, photos, and the Past team. */
function Manage({ team, photos, onClose }: { team: Team; photos: Record<string, string>; onClose: () => void }) {
  const reload = useCallback(async () => { await loadTeam(true); }, []);
  const { busy, notice, run } = useAction(reload);
  const [people, setPeople] = useState<Candidate[]>([]);
  const [announce, setAnnounce] = useState(true);
  const [add, setAdd] = useState<{ group: TeamGroup; title: string; member: string }>({ group: 'leads', title: '', member: '' });
  useEffect(() => { teamCandidates().then(setPeople, () => setPeople([])); }, []);

  const submitAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(() => addSeat(add.group, add.title, add.member, announce), announce ? 'Added. Everyone sees it on their next visit.' : 'Added quietly.')) {
      setAdd((a) => ({ ...a, title: '', member: '' }));
    }
  };
  const move = (g: TeamGroup, seatId: string, by: number) => {
    const ids = team.seats.filter((s) => s.group === g).map((s) => s.seatId);
    const at = ids.indexOf(seatId), to = at + by;
    if (to < 0 || to >= ids.length) return;
    [ids[at], ids[to]] = [ids[to], ids[at]];
    void run(() => reorderSeats(g, ids), 'Order saved.');
  };

  return (
    <Drawer label="Manage the team" onClose={onClose} className="tm-manage">
      <button type="button" className="btn btn-secondary drawer-close" onClick={onClose}>Close<span className="visually-hidden"> the team settings</span></button>
      <h2 className="tm-manage-title">Manage the team</h2>
      <Notice notice={notice} />
      <label className="tm-announce">
        <input type="checkbox" checked={announce} onChange={(e) => setAnnounce(e.target.checked)} />
        Show adds and replacements to everyone on their next visit
      </label>
      <p className="muted">Anyone in a seat with a team photo also appears on the public volunteer page: photo, first name and role. Remove the photo to take them off it.</p>

      <form className="tm-form" onSubmit={submitAdd}>
        <h3>Add a seat</h3>
        <label>Group
          <select value={add.group} onChange={(e) => setAdd({ ...add, group: e.target.value as TeamGroup })}>
            {GROUPS.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </label>
        <label>Role title
          <input value={add.title} maxLength={60} required minLength={2} placeholder="For example, Social Media lead"
            onChange={(e) => setAdd({ ...add, title: e.target.value })} />
        </label>
        <label>Member
          <select value={add.member} required onChange={(e) => setAdd({ ...add, member: e.target.value })}>
            <option value="">Choose a member</option>
            {people.map((p) => <option key={p.memberId} value={p.memberId}>{p.name} · {p.memberId}{p.invited ? ' · not signed in yet' : ''}</option>)}
          </select>
        </label>
        <button type="submit" className="btn btn-primary" disabled={busy}>{announce ? 'Add and announce' : 'Add quietly'}</button>
      </form>

      {GROUPS.map((g) => {
        const seats = team.seats.filter((s) => s.group === g.id);
        if (!seats.length) return null;
        return (
          <section key={g.id} className="tm-manage-group">
            <h3>{g.name}</h3>
            <ul>
              {seats.map((s, k) => (
                <SeatRow key={s.seatId} seat={s} url={s.photoPath ? photos[s.photoPath] : undefined} people={people} busy={busy}
                  first={k === 0} last={k === seats.length - 1} announce={announce} run={run} onMove={(by) => move(g.id, s.seatId, by)} />
              ))}
            </ul>
          </section>
        );
      })}

      {team.past.length > 0 && (
        <section className="tm-manage-group">
          <h3>Past team</h3>
          <ul>
            {team.past.map((p) => (
              <li key={p.pastId} className="tm-manage-row">
                <TeamFace person={p} url={p.photoPath ? photos[p.photoPath] : undefined} size={40} />
                <span className="tm-manage-who"><b>{p.name}</b><small>{p.title}, {groupName(p.group)}</small></span>
                <button type="button" className="btn btn-text" disabled={busy}
                  onClick={() => void run(() => removePast(p.pastId), 'Removed from the Past team.')}>Remove</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Drawer>
  );
}

function SeatRow({ seat, url, people, busy, first, last, announce, run, onMove }: {
  seat: Seat; url?: string; people: Candidate[]; busy: boolean; first: boolean; last: boolean; announce: boolean;
  run: (action: () => Promise<unknown>, success: string) => Promise<boolean>; onMove: (by: number) => void;
}) {
  const [title, setTitle] = useState(seat.title);
  const [next, setNext] = useState('');
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => setTitle(seat.title), [seat.title]);
  const who = seat.open ? 'Seat open' : seat.name ?? '';
  return (
    <li className="tm-manage-row tm-seat">
      <TeamFace person={{ memberId: seat.memberId ?? seat.seatId, name: who }} url={url} size={40} />
      <span className="tm-manage-who"><b>{who}</b><small>{seat.title}</small></span>
      <div className="tm-seat-tools">
        <button type="button" className="icon-button" aria-label={`Move ${seat.title} up`} disabled={busy || first} onClick={() => onMove(-1)}>↑</button>
        <button type="button" className="icon-button" aria-label={`Move ${seat.title} down`} disabled={busy || last} onClick={() => onMove(1)}>↓</button>
      </div>
      <details className="tm-seat-more">
        <summary>Change</summary>
        <form onSubmit={(e) => { e.preventDefault(); void run(() => setSeatTitle(seat.seatId, title), 'Title saved.'); }}>
          <label>Role title<input value={title} maxLength={60} minLength={2} required onChange={(e) => setTitle(e.target.value)} /></label>
          <button type="submit" className="btn btn-secondary" disabled={busy || title === seat.title}>Save title</button>
        </form>
        <form onSubmit={async (e) => {
          e.preventDefault();
          if (await run(() => replaceHolder(seat.seatId, next, announce), announce ? 'Replaced. Everyone sees it on their next visit.' : 'Replaced quietly.')) setNext('');
        }}>
          <label>New holder
            <select value={next} required onChange={(e) => setNext(e.target.value)}>
              <option value="">Choose a member</option>
              {people.filter((p) => p.memberId !== seat.memberId).map((p) => <option key={p.memberId} value={p.memberId}>{p.name} · {p.memberId}{p.invited ? ' · not signed in yet' : ''}</option>)}
            </select>
          </label>
          <button type="submit" className="btn btn-secondary" disabled={busy || !next}>{announce ? 'Replace and announce' : 'Replace quietly'}</button>
        </form>
        {seat.memberId && (
          <div className="tm-seat-actions">
            <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden
              onChange={(e) => {
                const f = e.target.files?.[0]; e.target.value = '';
                if (f && seat.memberId) void run(() => saveTeamPhoto(seat.memberId!, f), 'Photo saved.');
              }} />
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => file.current?.click()}>{seat.photoPath ? 'Change photo' : 'Add photo'}</button>
            {seat.photoPath && <button type="button" className="btn btn-text" disabled={busy}
              onClick={() => void run(() => clearTeamPhoto(seat.memberId!), 'Photo removed.')}>Remove photo</button>}
            {(seat.ask || seat.about) && <button type="button" className="btn btn-text" disabled={busy}
              onClick={() => void run(() => clearLines(seat.memberId!), 'Their two lines are cleared.')}>Clear their lines</button>}
          </div>
        )}
        <button type="button" className="btn btn-danger" disabled={busy}
          onClick={() => { if (window.confirm(`Remove the seat “${seat.title}”? This does not change anyone’s permissions.`)) void run(() => removeSeat(seat.seatId), 'Seat removed.'); }}>
          Remove seat
        </button>
      </details>
    </li>
  );
}
