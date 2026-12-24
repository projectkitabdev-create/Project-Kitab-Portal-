import { useEffect, useRef, useState } from 'react';
import { rpc } from '../lib/data';
import { messageFor } from '../lib/errors';
import { useSession } from '../lib/session';
import { PORTAL_URL } from '../lib/volunteer';
import { Art, type Os } from './art';
import { useTeal } from './ComingSoon';
import { wantDrive } from './driveLink';
import { Ticket } from './soonTicket';
import './soon.css';
import './drive.css';

/* What someone sees when they open a shared drive link (docs/VOLUNTEER-PORTAL.md, step 5): the date,
   the area and the places left. The server sends nothing else (api.drive_preview). */

type Preview = { state: 'gone' } | {
  state: 'open' | 'over' | 'cancelled'; kind: 'drive' | 'event'; area: string; on: string; placesLeft: number | null; signupOpen: boolean;
};

const day = (on: string, o: Intl.DateTimeFormatOptions) => new Date(`${on}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o });

/** The same paper ticket as Coming Soon, printed for one drive. */
function DriveTicket({ os, art, title, text, stub, foot, children }: { os: Os; art: string; title: string; text: string; stub: React.ReactNode; foot: string; children?: React.ReactNode }) {
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => { const t = new Ticket(page.current!); return () => t.destroy(); }, []);
  return (
    <div ref={page} className={`soon drivelink ${os}`}><div className="soon-in">
      <header><img src="/brand/wordmark.png" alt="Project Kitab" width={157} height={44} /></header>
      <main>
        <div className="soon-print"><div className="soon-slot" /><div className="soon-feed"><div className="soon-out"><div className="soon-obj"><div className="soon-tk">
          <div className="soon-main"><i className="soon-shade" /><div className="soon-face">
            <div className="soon-pic" dangerouslySetInnerHTML={{ __html: art }} />
            <div className="soon-txt"><h1>{title}</h1><p>{text}</p></div>
            <i className="soon-grain" /><i className="soon-light" />
          </div></div>
          <div className="soon-stub"><i className="soon-shade" /><div className="soon-face">{stub}<p>{foot}</p><i className="soon-grain" /><i className="soon-light" /></div></div>
        </div></div></div></div></div>
        <div className="dl-do">{children}</div>
      </main>
      <div className="soon-bits" aria-hidden="true" />
    </div></div>
  );
}

export function DrivePage({ os, id }: { os: Os; id: string }) {
  const { state, signIn } = useSession();
  const [drive, setDrive] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useTeal();
  const load = () => { setError(''); rpc<Preview>('drive_preview', { p_drive_id: id }).then(setDrive, (e) => setError(messageFor(e, 'This drive could not load.'))); };
  useEffect(load, [id]);
  useEffect(() => { document.title = 'Join a Project Kitab drive'; }, []);
  // Back from Google's page with the Back button: the button works again.
  useEffect(() => { const back = () => setBusy(false); addEventListener('pageshow', back); return () => removeEventListener('pageshow', back); }, []);

  if (!drive) return (
    <div className={`soon drivelink ${os}`}><div className="dl-wait">
      {error ? <><h1>This page could not open</h1><p role="alert">{error}</p><button type="button" className="dl-go" onClick={load}>Try again</button></> : <p role="status">Opening the drive</p>}
    </div></div>
  );

  const email = state.status === 'not-member' ? state.email : undefined;
  const notice = state.status === 'signed-out' ? state.notice : undefined;
  const enter = () => { wantDrive(id); setBusy(true); void signIn(!!email); };
  const google = (label: string, plain = false) => <button type="button" className={plain ? 'dl-more' : 'dl-go'} disabled={busy || state.status === 'loading'} onClick={enter}>{label}</button>;

  if (drive.state === 'gone') return (
    <DriveTicket key="gone" os={os} art={Art.books()} title="This link doesn’t open a drive" text="The drive may be for members only now, or part of the link may be missing. Ask whoever sent it to you." stub={<b>No drive</b>} foot="Other drives may be open to you.">
      <a className="dl-go" href="/">Go to the volunteer page</a>
    </DriveTicket>
  );

  const { on, area, placesLeft: left } = drive;
  const what = drive.kind === 'event' ? 'Event' : 'Reading drive';
  const off = drive.state !== 'open';
  const places = off ? '' : left === null ? 'Places open' : left === 0 ? 'Full. You can join the waitlist.' : `${left} ${left === 1 ? 'place' : 'places'} left`;
  const text = drive.state === 'over' ? 'This one is over. There are more drives to join.'
    : drive.state === 'cancelled' ? 'This one was cancelled. There are more drives to join.'
      : `${drive.kind === 'event' ? 'Spend a few hours helping Project Kitab.' : 'Spend a few hours reading with children.'} Volunteers see the time when they sign in, and the address once they have a place.`;

  return (
    <DriveTicket key="drive" os={os} art={drive.kind === 'event' ? Art.books() : Art.reading()} title={`${what} in ${area}`} text={text}
      stub={<div className="dl-date"><span>{day(on, { weekday: 'long' })}</span><b>{day(on, { day: 'numeric', month: 'short' })}</b></div>}
      foot={drive.state === 'over' ? 'Over' : drive.state === 'cancelled' ? 'Cancelled' : places}>
      {state.status === 'ready' ? <><a className="dl-go" href={`${PORTAL_URL}/drives?drive=${id}`}>Open it in the member portal</a><p>You’re a member, so you join drives there.</p></>
        : email && !drive.signupOpen ? <><p role="status">You’re signed in as {email}, which isn’t a volunteer account. Sign-up opens soon.</p>{google('Use another account')}</>
          : off ? <a className="dl-go" href="/">See the volunteer page</a>
            : drive.signupOpen ? <>{google('Join with Google')}<p>New here? Sign up first, then our team approves you.</p></>
              : <><p>Volunteer sign-up opens soon.</p><a className="dl-go" href="/">See how volunteering works</a>{google('I already have an account', true)}</>}
      {notice && <p role="alert">{notice}</p>}
    </DriveTicket>
  );
}
