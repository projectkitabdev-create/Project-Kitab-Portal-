import { useState } from 'react';
import { rpc, useAction, useLoad } from '../lib/data';
import { DAYS } from '../lib/places';
import { Field, Notice } from './Ui';

/** What a member can help with and which days suit them; their department's leads can see it. */
export function SkillsCard() {
  const saved = useLoad(() => rpc<{ skills: string; days: string[] }>('my_skills'), [], { cacheKey: false });
  if (!saved.data || !Array.isArray(saved.data.days)) return null;
  return <SkillsForm start={saved.data} />;
}

function SkillsForm({ start }: { start: { skills: string; days: string[] } }) {
  const [skills, setSkills] = useState(start.skills);
  const [days, setDays] = useState(start.days);
  const action = useAction();
  return (
    <section className="card" aria-labelledby="skills-heading">
      <h2 id="skills-heading">Skills and availability</h2>
      <p className="subtle">Your department’s leads see this when they plan drives and tasks.</p>
      <Notice notice={action.notice} />
      <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('set_my_skills', { p_skills: skills, p_days: days }), 'Saved.'); }}>
        <Field label="What you can help with" hint="For example: teaching, design, photography, Hindi.">
          <input type="text" value={skills} maxLength={300} onChange={(e) => setSkills(e.target.value)} />
        </Field>
        <fieldset className="checkbox-group">
          <legend className="field-label">Days that suit you</legend>
          {DAYS.map(([v, l]) => (
            <label key={v} className="check-row">
              <input type="checkbox" checked={days.includes(v)} onChange={() => setDays(days.includes(v) ? days.filter((x) => x !== v) : [...days, v])} />
              <span>{l}</span>
            </label>
          ))}
        </fieldset>
        <button type="submit" className="btn btn-secondary" disabled={action.busy}>Save</button>
      </form>
    </section>
  );
}
