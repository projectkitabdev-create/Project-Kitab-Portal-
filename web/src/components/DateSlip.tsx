/** Prototype D's date slip: the day large and the month small in a well, beside a row. Decorative; the row says the date in words. */
const monthShort = (iso: string) => new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'UTC' }).format(new Date(iso.slice(0, 10) + 'T00:00:00Z'));

export function DateSlip({ date, late }: { date: string | null; late?: boolean }) {
  if (!date) return <span className="wslip is-none" aria-hidden="true"><i>No date</i></span>;
  return (
    <span className={`wslip${late ? ' is-late' : ''}`} aria-hidden="true">
      <b>{Number(date.slice(8, 10))}</b><i>{monthShort(date)}</i>
    </span>
  );
}
