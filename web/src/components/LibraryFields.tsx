import { useState } from 'react';
import { Field } from './Ui';

export const KINDS: Record<string, string> = { lesson_plan: 'Lesson plan', volunteer_guide: 'Volunteer guide', article: 'Article', design: 'Design', other: 'Other' };
export const AGES: Record<string, string> = { '5-7': '5–7 years', '8-10': '8–10 years', '11-14': '11–14 years' };
export type LibraryDetails = { kind: string; age: string; tags: string };

export const libraryArgs = (assignmentId: string, v: LibraryDetails) => ({
  p_assignment_id: assignmentId, p_kind: v.kind, p_age_group: v.age,
  p_tags: v.tags.split(',').map((t) => t.trim()).filter(Boolean)
});

export function useLibraryDetails(start: LibraryDetails = { kind: 'other', age: '', tags: '' }) {
  return useState(start);
}

/** What the reviewer says about a piece of work when sharing it with every member. */
export function LibraryFields({ value, onChange }: { value: LibraryDetails; onChange: (v: LibraryDetails) => void }) {
  return (
    <>
      <Field label="Kind of work">
        <select value={value.kind} onChange={(e) => onChange({ ...value, kind: e.target.value })}>
          {Object.entries(KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </Field>
      <Field label="Age group">
        <select value={value.age} onChange={(e) => onChange({ ...value, age: e.target.value })}>
          <option value="">Not for one age group</option>
          {Object.entries(AGES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </Field>
      <Field label="Tags" hint="Up to 8, separated by commas.">
        <input type="text" value={value.tags} onChange={(e) => onChange({ ...value, tags: e.target.value })} maxLength={260} />
      </Field>
    </>
  );
}
