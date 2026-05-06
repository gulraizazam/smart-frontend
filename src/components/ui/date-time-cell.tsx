/**
 * Compact date/time cell — renders a stacked two-line cell (date on
 * top, time muted below) by default, or a single-line "date · time"
 * when `inline` is set. Matches the typography of the plans
 * `LastActivityCell` so the Scheduled / Created / Last activity columns
 * across listings read as one family: small date (`text-[11.5px]`),
 * 2-digit year, even smaller muted second line (`text-[10.5px]`).
 *
 * Handles both API formats:
 *   - Pre-formatted "Apr 30, 2026 at 10:00 PM"
 *   - Raw ISO "2026-04-06 18:26:23"
 *
 * Falls back to the literal value if a raw timestamp doesn't parse,
 * so a weird shape never renders as "Invalid Date".
 */
export function DateTimeCell({
  value,
  inline = false,
}: {
  value: string | null | undefined;
  inline?: boolean;
}) {
  if (!value) return <span className="text-[11.5px] text-fg-subtle/60">—</span>;

  // Normalise both formats to a single parseable shape:
  //   - "Apr 30, 2026 at 10:00 PM" → "Apr 30, 2026 10:00 PM" (JS engines parse)
  //   - "2026-04-06 18:26:23"      → "2026-04-06T18:26:23"   (ISO local)
  const candidate = value.includes(' at ')
    ? value.replace(' at ', ' ')
    : value.replace(' ', 'T');
  const parsed = new Date(candidate);
  if (Number.isNaN(parsed.getTime())) {
    return <span className="text-[11.5px] text-fg-muted">{value}</span>;
  }
  const date = parsed.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: '2-digit',
  });
  const time = parsed.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  if (inline) {
    return (
      <span className="whitespace-nowrap text-[11.5px] tabular-nums">
        {date} <span className="text-fg-subtle/60">·</span> <span className="text-[10.5px]">{time}</span>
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
