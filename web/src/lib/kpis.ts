/* Feature F (migration 4300): monthly KPIs and reports. Plain names for the numbers the
   portal fills in, and the month arithmetic the page needs, in India time like the server. */

export type KpiKind = 'counted' | 'checked' | 'tracked';

type Unit = 'count' | 'pct' | 'hours';
export const METRICS: Record<string, { label: string; unit: Unit }> = {
  tasks_assigned: { label: 'Tasks assigned', unit: 'count' },
  tasks_approved: { label: 'Tasks finished', unit: 'count' },
  tasks_overdue: { label: 'Tasks overdue', unit: 'count' },
  tasks_with_deadline_pct: { label: 'Tasks with a deadline', unit: 'pct' },
  reviews_48h_pct: { label: 'Submissions reviewed within 48 h', unit: 'pct' },
  hours_approved: { label: 'Volunteering hours approved', unit: 'hours' },
  hours_reviewed_on_time_pct: { label: 'Hours reviewed on time', unit: 'pct' },
  issues_raised: { label: 'Issues raised', unit: 'count' },
  issues_first_response_24h_pct: { label: 'Issues answered within 24 h', unit: 'pct' },
  issues_settled_48h_pct: { label: 'Issues settled within 48 h', unit: 'pct' },
  unauthorised_escalations: { label: 'Unauthorised escalations', unit: 'count' },
  issues_open: { label: 'Issues still open', unit: 'count' },
  requests_answered_1wd_pct: { label: 'Requests answered within 1 working day', unit: 'pct' },
  drives_held: { label: 'Drives held', unit: 'count' },
  members_active: { label: 'Active members', unit: 'count' },
  joiners: { label: 'Joiners', unit: 'count' },
  partner_contacts_same_day_pct: { label: 'Partner contacts logged the same day', unit: 'pct' },
  partners_checked_in_pct: { label: 'Active partners checked in this month', unit: 'pct' },
  partners_new: { label: 'New partners', unit: 'count' },
  partners_active: { label: 'Active partners', unit: 'count' },
  cities_gate_a_30d_pct: { label: 'Cities that reached Gate A within 30 days of Scout', unit: 'pct' },
  cities_running_3m_pct: { label: 'Launched cities still running at 3 months', unit: 'pct' },
  cities_in_pipeline: { label: 'Cities being opened', unit: 'count' },
  city_volunteers_avg: { label: 'Volunteers per running city', unit: 'count' }
};

export const KIND_LABELS: Record<KpiKind, string> = {
  counted: 'Counted by the portal',
  checked: 'Done or not done',
  tracked: 'Tracked, not scored'
};

export function metricLabel(code: string | null | undefined): string {
  return (code && METRICS[code]?.label) || 'Number';
}

export function formatMetric(code: string | null | undefined, value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '–';
  const n = Number(value);
  const unit = code ? METRICS[code]?.unit : 'count';
  const text = Number.isInteger(n) ? String(n) : n.toFixed(1);
  return unit === 'pct' ? `${text}%` : unit === 'hours' ? `${text} h` : text;
}

/** "≥ 90%" for a counted KPI's target. */
export function thresholdText(code: string | null, comparator: string | null, threshold: number | string | null): string {
  if (!comparator || threshold === null) return '';
  return `${comparator === '>=' ? '≥' : '≤'} ${formatMetric(code, threshold)}`;
}

/** Today's date in India as YYYY-MM-DD. */
export function istToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function shiftMonth(period: string, by: number): string {
  const [y, m] = period.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 10);
}

/** Last month, this month and next month, as first-of-month dates. */
export function kpiMonths(): { prev: string; cur: string; next: string } {
  const cur = `${istToday().slice(0, 7)}-01`;
  return { prev: shiftMonth(cur, -1), cur, next: shiftMonth(cur, 1) };
}

export function nextMonth(period: string): string {
  return shiftMonth(period, 1);
}

export function monthName(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** The given day of the month, moved to Monday off a weekend (decision 5). Same as app.kpi_deadline. */
export function deadline(period: string, day: number): string {
  const [y, m] = period.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1, day));
  const dow = d.getUTCDay();
  if (dow === 6) d.setUTCDate(d.getUTCDate() + 2);
  if (dow === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** After the 5th a set takes no new, removed or reworded KPIs. Same as app.kpi_set_locked. */
export function setLocked(period: string): boolean {
  return istToday() > deadline(period, 5);
}

/** The month-end review opens in the last week of the month. Same as app.kpi_review_open. */
export function reviewOpen(period: string): boolean {
  const end = new Date(`${nextMonth(period)}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() - 7);
  return istToday() >= end.toISOString().slice(0, 10);
}

/** December 2026 runs as a trial that counts for nothing; January 2027 is the first scored month (decision 6). */
export function isTrial(period: string): boolean {
  return period < '2027-01-01';
}
