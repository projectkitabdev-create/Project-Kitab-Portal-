import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { rows, rpc } from '../lib/data';
import { Field, PageHeader } from '../components/Ui';
import '../styles/submissions.css';

type Hit = { key: string; kind: string; label: string; to: string };

/**
 * One box across members, tasks, drives, places and meetings. Each query reads as the signed-in
 * member, so the database returns only what they may already see.
 */
async function find(q: string): Promise<Hit[]> {
  const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
  const soft = <T,>(p: Promise<T[]>) => p.then((r) => (Array.isArray(r) ? r : [])).catch(() => [] as T[]);
  const needle = q.toLowerCase();
  const [members, tasks, drives, places, meetings] = await Promise.all([
    soft(rows<{ member_id: string; display_name: string }>(supabase.from('members').select('member_id, display_name').ilike('display_name', like).limit(8))),
    soft(rows<{ assignment_id: string; title: string }>(supabase.from('work_assignments').select('assignment_id, title').ilike('title', like).limit(8))),
    soft(rows<{ drive_id: string; title: string }>(supabase.from('drives').select('drive_id, title').ilike('title', like).order('starts_at', { ascending: false }).limit(8))),
    soft(rows<{ place_id: string; name: string }>(supabase.from('places').select('place_id, name').ilike('name', like).limit(8))),
    soft(rpc<{ meetings?: { meetingId: string; title: string }[] }>('my_meetings')
      .then((r) => (Array.isArray(r?.meetings) ? r.meetings : []).filter((m) => m.title.toLowerCase().includes(needle)).slice(0, 8)))
  ]);
  return [
    ...members.map((m) => ({ key: m.member_id, kind: 'Member', label: m.display_name, to: `/members?person=${encodeURIComponent(m.member_id)}` })),
    ...tasks.map((t) => ({ key: t.assignment_id, kind: 'Task', label: t.title, to: `/work?task=${encodeURIComponent(t.assignment_id)}` })),
    ...drives.map((d) => ({ key: d.drive_id, kind: 'Drive', label: d.title, to: '/drives' })),
    ...places.map((p) => ({ key: p.place_id, kind: 'Place', label: p.name, to: '/places' })),
    ...meetings.map((m) => ({ key: m.meetingId, kind: 'Meeting', label: m.title, to: '/meetings' }))
  ];
}

export function SearchPage() {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  useEffect(() => {
    const text = q.trim();
    setHits(null);
    if (text.length < 2) return;
    let live = true;
    const timer = setTimeout(() => { void find(text).then((h) => { if (live) setHits(h); }); }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [q]);
  return (
    <div className="page box">
      <PageHeader title="Search" lead="Members, tasks, drives, places and meetings you can see." />
      <Field label="Search for" hint="Two letters or more.">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} autoFocus />
      </Field>
      <p className="subtle" role="status">{hits ? `${hits.length} ${hits.length === 1 ? 'result' : 'results'}` : ''}</p>
      <ul className="sub-list search-list">
        {(hits ?? []).map((h) => (
          <li key={h.kind + h.key} className="card sub-row"><div className="sub-head"><Link to={h.to}>{h.label}</Link><span className="sub-state">{h.kind}</span></div></li>
        ))}
      </ul>
    </div>
  );
}
