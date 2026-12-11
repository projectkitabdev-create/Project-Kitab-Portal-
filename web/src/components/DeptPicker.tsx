import type { Department } from '../lib/useDepartments';

/** A member belongs to between 1 and 10 departments (the database checks the same limit). */
export const MAX_DEPTS = 10;

export function DeptPicker({ activeDepts, value, onChange, legend = 'Departments', hint }: {
  activeDepts: Department[]; value: string[]; onChange: (v: string[]) => void; legend?: string; hint?: string;
}) {
  const full = value.length >= MAX_DEPTS;
  return (
    <fieldset className="checkbox-group">
      <legend className="field-label">{legend}</legend>
      <p className="muted field-hint">
        {full ? `That’s the most a member can belong to (${MAX_DEPTS}). Untick one to choose another.`
          : hint ?? `Up to ${MAX_DEPTS}. Organisation roles, such as the Trustee, already reach every department.`}
      </p>
      {activeDepts.map((d) => (
        <label key={d.department_id} className="check-row">
          <input type="checkbox" checked={value.includes(d.department_id)}
            disabled={full && !value.includes(d.department_id)}
            onChange={(e) => onChange(e.target.checked ? [...value, d.department_id] : value.filter((x) => x !== d.department_id))} />
          <span>{d.name}</span>
        </label>
      ))}
    </fieldset>
  );
}
