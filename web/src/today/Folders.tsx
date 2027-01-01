import { useState, type CSSProperties, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { rows, rpc, useAction, useLoad } from '../lib/data';
import { departmentName } from '../lib/useDepartments';
import { departmentColour } from '../lib/departmentColours';
import { Drawer } from '../components/Drawer';
import { Field, Notice } from '../components/Ui';
import type { Who } from './who';

type Folder = { department_id: string; position: number; title: string; link: string };
/** Shown until the department has four of its own. */
const USUAL = [{ title: 'Work library', note: 'Signed-off work to reuse', to: '/library' }, { title: 'Handbook shelf', note: 'What everyone should read', to: '/handbook' },
  { title: 'Meetings', note: 'Agendas and minutes', to: '/meetings' }, { title: 'Manual', note: 'How to do each task', to: '/manual' }];
/** Same people as app.keeps_department_folders(). */
const keeps = (w: Who) => !!w.dept && (w.leads.includes(w.dept) || ['hr', 'io', 'io_director', 'campaigns', 'council', 'trustee'].includes(w.level));

/** The department's Google Drive folders (up to four, chosen by its head), then the portal's own shelves. */
export function Folders({ w }: { w: Who }) {
  const { data, reload } = useLoad(() => (w.dept ? rows<Folder>(supabase.from('department_folders').select('department_id, position, title, link').eq('department_id', w.dept).order('position')) : Promise.resolve([])), [w.dept]);
  const [editing, setEditing] = useState(false);
  const mine = (data ?? []).filter((f) => f.department_id === w.dept).slice(0, 4);
  const fill = USUAL.filter((u) => w.pages.has(u.to)).slice(0, 4 - mine.length);
  return (
    <section className="td-folders" aria-labelledby="td-folders" style={{ '--c': w.dept ? departmentColour(w.byId, w.dept) : 'var(--teal)' } as CSSProperties}>
      <div className="td-head"><h2 id="td-folders">Your folders</h2>
        {keeps(w) && <button type="button" className="btn btn-text btn-sm" onClick={() => setEditing(true)}>Change folders</button>}</div>
      <ul>
        {mine.map((f) => <li key={f.position}><a href={f.link} target="_blank" rel="noopener noreferrer"><b>{f.title}</b><small>In Google Drive<span className="visually-hidden"> (opens in a new tab)</span></small></a></li>)}
        {fill.map((f) => <li key={f.to}><Link to={f.to}><b>{f.title}</b><small>{f.note}</small></Link></li>)}
      </ul>
      {editing && <Edit w={w} now={mine} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void reload(); }} />}
    </section>
  );
}

function Edit({ w, now, onClose, onSaved }: { w: Who; now: Folder[]; onClose: () => void; onSaved: () => void }) {
  const action = useAction();
  const [list, setList] = useState(() => Array.from({ length: 4 }, (_, i) => ({ title: now[i]?.title ?? '', link: now[i]?.link ?? '' })));
  const set = (i: number, part: Partial<{ title: string; link: string }>) => setList((l) => l.map((x, n) => (n === i ? { ...x, ...part } : x)));
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const folders = list.map((f) => ({ title: f.title.trim(), link: f.link.trim() })).filter((f) => f.title || f.link);
    if (await action.run(() => rpc('save_department_folders', { p_department_id: w.dept, p_folders: folders }), 'Folders saved.')) onSaved();
  };
  const heading = `Folders for ${departmentName(w.byId, w.dept)}`;
  return (
    <Drawer label={heading} onClose={onClose}>
      <form className="form" onSubmit={(e) => void save(e)}>
        <div className="td-head"><h2>{heading}</h2><button type="button" className="btn btn-secondary drawer-close" onClick={onClose}>Close</button></div>
        <p className="field-hint">Everyone in the department sees these on Today. In Google Drive, share each folder with them too. Leave a pair empty to remove it.</p>
        {list.map((f, i) => (
          <fieldset key={i} className="td-pair"><legend>Folder {i + 1}</legend>
            <Field label="Name"><input type="text" minLength={2} maxLength={40} required={!!f.link} value={f.title} onChange={(e) => set(i, { title: e.target.value })} /></Field>
            <Field label="Google Drive link"><input type="url" maxLength={500} required={!!f.title} pattern="https://(drive|docs)\.google\.com/.*" title="A link that starts with https://drive.google.com or https://docs.google.com" value={f.link} onChange={(e) => set(i, { link: e.target.value })} /></Field>
          </fieldset>
        ))}
        <Notice notice={action.notice} />
        <button type="submit" className="btn btn-primary" disabled={action.busy}>Save folders</button>
      </form>
    </Drawer>
  );
}
