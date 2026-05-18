import { formatTableDate } from '@/lib/format';

/**
 * THE standard date cell for every data table. One look everywhere:
 * compact "Apr 5, 26" via the single `formatTableDate` (one parsing +
 * timezone policy for the whole app — don't hand-roll date formatting
 * in a table again).
 *
 *   - default      → stacked: date on top, muted time below
 *   - `inline`     → single line "date · time"
 *   - `dateOnly`   → just the date, no time (use for pure date columns
 *                    like a movement/expense date where there is no
 *                    meaningful time component)
 *
 * Accepts ISO, "2026-04-06 18:26:23", "Apr 30, 2026 at 10:00 PM",
 * "April 5,2026 06:36 PM", and bare "2026-05-13" — all normalised by
 * `formatTableDate`. Null/garbage renders an em dash, never throws.
 */
export function DateTimeCell({
  value,
  inline = false,
  dateOnly = false,
}: {
  value: string | null | undefined;
  inline?: boolean;
  dateOnly?: boolean;
}) {
  const { date, time } = formatTableDate(value);

  if (date === '—') {
    return <span className="text-[11.5px] text-fg-subtle/60">—</span>;
  }

  const showTime = !dateOnly && !!time;

  if (inline || !showTime) {
    return (
      <span className="whitespace-nowrap text-[11.5px] tabular-nums">
        {date}
        {showTime && (
          <>
            {' '}
            <span className="text-fg-subtle/60">·</span>{' '}
            <span className="text-[10.5px]">{time}</span>
          </>
        )}
      </span>
    );
  }

  return (
    <div className="text-[11.5px] tabular-nums">
      <div>{date}</div>
      <div className="text-[10.5px]">{time}</div>
    </div>
  );
}
