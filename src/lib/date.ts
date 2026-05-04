/**
 * Date utilities — local-tz aware. `toISOString()` would shift the day
 * for users east/west of GMT around midnight, so the helpers below all
 * resolve dates against the user's local clock.
 */

/** Current date as YYYY-MM-DD in the local time zone. */
export function todayISO(): string {
  const d = new Date();
  return toLocalISO(d);
}

/** Format a Date as YYYY-MM-DD in the local time zone. */
export function toLocalISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Parse a YYYY-MM-DD string as a local-tz date at midnight. */
export function parseLocalISO(iso: string): Date {
  return new Date(`${iso}T00:00:00`);
}
