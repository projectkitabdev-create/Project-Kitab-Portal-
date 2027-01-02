import { useState } from 'react';
import { rpc, useLoad, type useAction } from '../lib/data';
import { VOLUNTEER_URL } from '../lib/volunteer';

/** Tracked links (migration 20270208000100): daily totals of visits and sign-ups for each link, never who. */
type GoesTo = 'volunteer' | 'apply';
type Link = { code: string; postId: string | null; title: string; platform: string | null; goesTo: GoesTo; visits: number; signups: number };
type Links = { open: Record<GoesTo, boolean>; links: Link[] };
type Action = ReturnType<typeof useAction>;

const LEADS: Record<GoesTo, string> = { volunteer: 'Volunteer sign-up', apply: 'Joining a team' };
const MAKE: Record<GoesTo, string> = { volunteer: 'Link to volunteer sign-up', apply: 'Link to joining a team' };
const CLOSED: Record<GoesTo, string> = {
  volunteer: 'Volunteer sign-up is not open yet, so visitors see “Coming soon”. Visits still count.',
  apply: 'No application round is open, so visitors are told to look again later. Visits still count.'
};
const urlOf = (l: Link) => (l.goesTo === 'volunteer' ? `${VOLUNTEER_URL}/p/${l.code}` : `https://portal.projectkitab.org/apply?from=${l.code}`);
const count = (n: number, one: string) => `${n.toLocaleString('en-IN')} ${one}${n === 1 ? '' : 's'}`;
const load = async (days: number): Promise<Links> => {
  const r = await rpc<Links>('content_links', { p_days: days });
  return { open: r?.open ?? { volunteer: true, apply: true }, links: Array.isArray(r?.links) ? r.links : [] };
};

function Row({ l, name }: { l: Link; name: string }) {
  const [said, setSaid] = useState('');
  const copy = async () => {
    try { await navigator.clipboard.writeText(urlOf(l)); setSaid('Link copied.'); } catch { setSaid('Copying is blocked in this browser. Select the link instead.'); }
  };
  return (
    <li>
      <strong>{name}</strong>
      <span>{count(l.signups, l.goesTo === 'apply' ? 'application' : 'sign-up')} from {count(l.visits, 'visit')}</span>
      <span className="muted">{urlOf(l)}</span>
      <span className="link-copy">
        <button type="button" className="btn btn-text" onClick={() => void copy()}>Copy<span className="visually-hidden"> the link for {name}</span></button>
        <span className="field-hint" role="status">{said}</span>
      </span>
    </li>
  );
}

function Shut({ open, links }: { open: Links['open']; links: Link[] }) {
  return <>{(Object.keys(CLOSED) as GoesTo[]).filter((g) => !open[g] && links.some((l) => l.goesTo === g)).map((g) => <p key={g} className="muted">{CLOSED[g]}</p>)}</>;
}

/** On one post: make its links, copy them, and see what they brought. */
export function PostLinks({ postId, platform, edit, action }: { postId: string; platform: string; edit: boolean; action: Action }) {
  const data = useLoad(() => load(366), [postId]);
  if (!data.data) return <p className="muted" role={data.error ? 'alert' : 'status'}>{data.error ?? 'Loading the links…'}</p>;
  const mine = data.data.links.filter((l) => l.postId === postId);
  const left = (['volunteer', 'apply'] as GoesTo[]).filter((g) => !mine.some((l) => l.goesTo === g));
  const make = (g: GoesTo) => action.run(async () => { await rpc('make_content_link', { p_post_id: postId, p_goes_to: g }); await data.reload(); }, 'Link made. Copy it into the post.');
  return (
    <>
      <p className="muted">{mine.length ? 'Counts everyone who opens it, and everyone who then signs up on the same device within 30 days.' : edit ? 'Make a link for this post to see how many people it brings.' : 'This post has no link.'}</p>
      {mine.length > 0 && <ul className="post-sends" aria-label="Links">{mine.map((l) => <Row key={l.code} l={l} name={LEADS[l.goesTo]} />)}</ul>}
      <Shut open={data.data.open} links={mine} />
      {platform === 'instagram' && (edit || mine.length > 0) && <p className="muted">Nobody can tap a link in an Instagram caption. Put it on a story’s link sticker.</p>}
      {edit && left.length > 0 && <div className="actions">{left.map((g) => <button key={g} type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => void make(g)}>{MAKE[g]}</button>)}</div>}
    </>
  );
}

/** On Social insights: every link, most sign-ups first. */
export function LinkResults({ days }: { days: number }) {
  const data = useLoad(() => load(days), [days]);
  const links = data.data?.links ?? [];
  const used = links.filter((l) => l.visits > 0 || l.signups > 0 || !l.postId);
  const quiet = links.length - used.length;
  return (
    <section className="card insights-account" aria-label="What brings volunteers">
      <h2>What brings volunteers</h2>
      {!data.data ? <p className="muted" role={data.error ? 'alert' : 'status'}>{data.error ?? 'Loading the links…'}</p> : (
        <>
          <p className="muted">Visits and sign-ups from links, in this period. Make a post’s link on the content calendar. Put the profile links in each account’s bio or website field.</p>
          <ul className="post-sends" aria-label="Links">{used.map((l) => <Row key={l.code} l={l} name={l.postId ? `${l.title}${l.goesTo === 'apply' ? ', joining a team' : ''}` : l.title} />)}</ul>
          {quiet > 0 && <p className="muted">{quiet === 1 ? '1 more post link has' : `${quiet} more post links have`} no visits in this period.</p>}
          <Shut open={data.data.open} links={links} />
        </>
      )}
    </section>
  );
}
