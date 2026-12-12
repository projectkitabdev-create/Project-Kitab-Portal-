import { useState } from 'react';
import { rpc, useAction } from '../lib/data';
import { bannerChanged, useBanner } from '../lib/banner';
import { formatDateTime } from '../lib/labels';
import { Notice } from './Ui';
import { BannerStrip } from './PortalBanner';

const MAX = 200;

/** Members → Portal banner: put up an announcement across every page for 24 hours, or take it down
    (Integrated Operations, department and division directors, the Council; migration 7200). */
export function BannerCard() {
  const { banner, loaded } = useBanner();
  const [text, setText] = useState('');
  const { busy, notice, run } = useAction(() => { bannerChanged(); });
  const body = text.trim();

  const post = async () => {
    if (await run(() => rpc('post_banner', { p_body: body }), 'The banner is up across the portal for 24 hours.')) setText('');
  };

  return (
    <section className="card banner-card" aria-labelledby="banner-heading">
      <h2 id="banner-heading">Portal banner</h2>
      <p className="muted">A short announcement that scrolls across the top of every page, for everyone, for 24 hours. One at a time: a new one replaces the one showing.</p>
      {loaded && banner && (
        <div className="banner-now">
          <p><strong>Showing now</strong> until {formatDateTime(banner.endsAt)}</p>
          <p className="banner-now-text">{banner.body}</p>
          <button type="button" className="btn btn-secondary" disabled={busy}
            onClick={() => void run(() => rpc('take_down_banner'), 'The banner has been taken down.')}>Take it down now</button>
        </div>
      )}
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (body) void post(); }}>
        <label className="field">
          <span className="field-label">{banner ? 'Replace it with' : 'Announcement'}</span>
          <textarea rows={2} maxLength={MAX} value={text} onChange={(e) => setText(e.target.value)}
            placeholder="Book drive this Saturday, 10 am at the community library" aria-describedby="banner-count" />
          <span id="banner-count" className="field-hint">{text.length} of {MAX} characters</span>
        </label>
        {body && <BannerStrip text={body} preview />}
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={busy || !body}>{banner ? 'Replace the banner' : 'Put it up for 24 hours'}</button>
        </div>
      </form>
      <Notice notice={notice} />
    </section>
  );
}
