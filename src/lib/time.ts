/**
 * Time utilities — keep callers honest about the "HH:MM" 24-hour
 * shape browser `<input type="time">` produces.
 */

/**
 * Snap an "HH:MM" time string to the nearest `intervalMinutes` slot.
 * Used by the schedule / reschedule dialogs so a typed-in 12:32
 * silently lands on 12:30 (the closer of 12:30 / 12:45) instead of
 * triggering the browser's "two nearest valid values" validation
 * popup.
 *
 * - Round to nearest (.5 rounds up — 12:37 → 12:45, 12:38 → 12:45,
 *   12:32 → 12:30).
 * - If rounding pushes minutes past 60, roll the hour over.
 * - If the hour rolls past 23, clamp to 23:45 — the schedule grid
 *   doesn't expose 24:00.
 * - Returns the input unchanged if it isn't a valid HH:MM shape, so
 *   callers can pass through their value verbatim on parse failure.
 */
export function snapToInterval(value: string, intervalMinutes: number): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return value;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || h > 23 || min > 59) return value;

  const total = h * 60 + min;
  let snapped = Math.round(total / intervalMinutes) * intervalMinutes;
  if (snapped > 23 * 60 + (60 - intervalMinutes)) {
    snapped = 23 * 60 + (60 - intervalMinutes);
  }
  const sh = Math.floor(snapped / 60);
  const sm = snapped % 60;
  return `${String(sh).padStart(2, '0')}:${String(sm).padStart(2, '0')}`;
}
