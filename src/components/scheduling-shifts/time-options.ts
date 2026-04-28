/**
 * Time helpers shared across the scheduling-shifts module.
 *
 * The legacy schedule UI lives in 30-minute increments; we keep that
 * granularity so that time selects feel familiar and so that operators can
 * still represent every existing rota row exactly.
 */

/** All `HH:mm` slots in the day, every 30 minutes from 00:00 to 23:30. */
export const TIME_OPTIONS_24H: string[] = (() => {
  const out: string[] = [];
  for (let h = 0; h < 24; h++) {
    out.push(`${h.toString().padStart(2, '0')}:00`);
    out.push(`${h.toString().padStart(2, '0')}:30`);
  }
  return out;
})();

/** Map a `HH:mm[:ss]` string to minutes since midnight; 24:00 → 1440. */
export function timeToMinutes(time: string): number {
  if (!time) return 0;
  const [h, m] = time.split(':').map((v) => parseInt(v, 10));
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

/** Convert `HH:mm` (or `HH:mm:ss`) to `h:mma` lowercase (`13:30` → `1:30pm`). */
export function to12h(value: string | null | undefined): string {
  if (!value) return '';
  const [hRaw, mRaw] = value.split(':');
  const h = parseInt(hRaw, 10);
  const m = parseInt(mRaw, 10);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return '';
  const period = h < 12 ? 'am' : 'pm';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m.toString().padStart(2, '0')}${period}`;
}

/** Coerce any input (`13:30`, `13:30:00`, `1:30pm`, `1:30 PM`) → `HH:mm`. */
export function to24h(value: string | null | undefined): string {
  if (!value) return '';
  const trimmed = value.trim().toLowerCase();
  // Already 24h `HH:mm` (with optional :ss)
  const m24 = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(trimmed);
  if (m24) {
    const h = parseInt(m24[1], 10);
    const m = parseInt(m24[2], 10);
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
  }
  const m12 = /^(\d{1,2}):(\d{2})\s*(am|pm)$/.exec(trimmed);
  if (m12) {
    let h = parseInt(m12[1], 10);
    const m = parseInt(m12[2], 10);
    const period = m12[3];
    if (period === 'pm' && h < 12) h += 12;
    if (period === 'am' && h === 12) h = 0;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
  }
  return '';
}

/** Strip a trailing `:ss` segment so a `HH:mm:ss` value matches `HH:mm` time inputs. */
export function trimSeconds(value: string | null | undefined): string {
  if (!value) return '';
  const [h, m] = value.split(':');
  if (h == null || m == null) return value;
  return `${h}:${m}`;
}

/** Compute total minutes covered by an array of `{start_time, end_time}` shifts. */
export function totalMinutes(shifts: Array<{ start_time: string; end_time: string }>): number {
  let acc = 0;
  for (const s of shifts) {
    const start = timeToMinutes(s.start_time);
    let end = timeToMinutes(s.end_time);
    if (end === 0 && start > 0) end = 1440; // midnight = end of day
    if (end > start) acc += end - start;
  }
  return acc;
}

/** Format a minutes count as `9h 30m` (or `9h` when there's no remainder). */
export function minutesToHours(minutes: number): string {
  if (minutes <= 0) return '0h';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/** Returns `true` when shifts overlap or contain inverted ranges. */
export function findShiftOverlapError(
  shifts: Array<{ start_time: string; end_time: string }>,
): string | null {
  if (shifts.length < 2) {
    if (shifts.length === 1) {
      const s = shifts[0];
      const start = timeToMinutes(s.start_time);
      let end = timeToMinutes(s.end_time);
      if (end === 0 && start > 0) end = 1440;
      if (start >= end) return 'Start time must be before end time.';
    }
    return null;
  }
  const ranges = shifts.map((s, i) => {
    const start = timeToMinutes(s.start_time);
    let end = timeToMinutes(s.end_time);
    if (end === 0 && start > 0) end = 1440;
    return { start, end, index: i + 1 };
  });
  for (const r of ranges) {
    if (r.start >= r.end) return `Shift ${r.index}: start time must be before end time.`;
  }
  ranges.sort((a, b) => a.start - b.start);
  for (let i = 0; i < ranges.length - 1; i++) {
    if (ranges[i].end > ranges[i + 1].start) {
      return `Shift ${ranges[i].index} overlaps with shift ${ranges[i + 1].index}.`;
    }
  }
  return null;
}
