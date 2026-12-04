import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLoad } from '../lib/data';
import { photoUrl, verifyMember } from '../lib/card';
import { TIER_LABELS } from '../lib/labels';
import { departmentName, useDepartments } from '../lib/useDepartments';
import '../styles/member-card.css';

/**
 * Opened by scanning the code on the back of a member card. Shows whether that membership is
 * current, only to someone who can already see the member (api.verify_member decides).
 */
export function VerifyPage() {
  const { memberId = '' } = useParams();
  const { byId } = useDepartments();
  const { data, error, loading } = useLoad(() => verifyMember(memberId), [memberId]);
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void photoUrl(data?.photoPath ?? null).then((u) => { if (live) setPhoto(u); });
    return () => { live = false; };
  }, [data?.photoPath]);

  const since = data?.memberSince
    ? new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(data.memberSince)) : '—';

  return (
    <div className="page">
      <header className="page-header">
        <h1>Check a member card</h1>
        <p className="page-context">Verification</p>
      </header>
      <section className="card" aria-live="polite">
        {loading && !data ? <p className="muted">Checking…</p>
          : error ? (<><p className="notice notice-error">{error}</p><Link className="btn btn-secondary" to="/">Go to Home</Link></>)
          : data && (
            <div className="verify">
              {photo && <img className="verify-photo" src={photo} alt={`Photo of ${data.displayName}`} />}
              <div>
                <p className={data.current ? 'verify-state is-current' : 'verify-state'}>
                  {data.current ? 'Membership current' : 'Membership not current'}
                </p>
                <h2>{data.displayName}</h2>
                <dl className="facts">
                  <dt>Member ID</dt><dd>{data.memberId}</dd>
                  <dt>Membership</dt>
                  <dd>{data.memberType === 'appointed_role' ? 'Appointed role' : ['Regular member', data.tier ? TIER_LABELS[data.tier] ?? data.tier : null].filter(Boolean).join(' · ')}</dd>
                  <dt>Departments</dt><dd>{data.departments.length ? data.departments.map((d) => departmentName(byId, d)).join(', ') : 'None'}</dd>
                  <dt>Joined</dt><dd>{since}</dd>
                </dl>
              </div>
            </div>
          )}
      </section>
    </div>
  );
}
