/**
 * Tiny date helpers — kept here so every cashflow form / list / dashboard
 * computes "today" and "the seven-day backdate floor" the same way. Before
 * consolidation each consumer had its own copy of these three lines and any
 * future timezone / format tweak would have needed five edits.
 *
 * All helpers return ISO-8601 `YYYY-MM-DD` strings so they're comparable
 * with simple `<`/`>` and parseable by `<input type="date">`.
 *
 * Caveat: `new Date().toISOString()` is UTC. Users in negative-offset
 * timezones could see "today" shift one day late at midnight local. The
 * legacy code had the same property, so we preserve it for now; a future
 * pass can swap to local-timezone formatting if it ever bites.
 */

/** Returns today's date as `YYYY-MM-DD` (UTC). */
export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Earliest date the cashflow backend will accept for backdated entries.
 * `StoreExpenseRequest` / `StoreTransferRequest` / `StoreStaffAdvanceRequest`
 * all use `after_or_equal:` with this same -7 day offset.
 */
export function minDateISO(): string {
  const d = new Date();
  d.setDate(d.getDate() - 7);
  return d.toISOString().slice(0, 10);
}

/**
 * Sunday of the calendar week containing `d`. Mirrors PHP `Carbon::now()
 * ->startOfWeek(Carbon::SUNDAY)` which is the FDM dashboard's week origin.
 * Uses local-timezone day-of-week to avoid the "Saturday in UTC, Sunday
 * locally" off-by-one some FDM users would otherwise see.
 */
export function sundayOf(d: Date): string {
  const x = new Date(d);
  x.setDate(x.getDate() - x.getDay());
  return x.toISOString().slice(0, 10);
}

/**
 * Does a calendar month (1-12) of a given year overlap an ISO date range?
 * Used by FDM's period-lock banner to decide whether to warn the user that
 * the displayed window touches a locked month.
 *
 * Inclusive on both ends. Picks the last day of the month via the
 * `new Date(year, month, 0)` trick — passing month=N with day=0 returns
 * the last day of month N (since N is 1-indexed and Date wants 0-indexed
 * for months, so `new Date(2026, 1, 0)` = Jan 31 2026).
 */
export function monthOverlapsRange(
  month: number,
  year: number,
  fromIso: string,
  toIso: string,
): boolean {
  const mm = String(month).padStart(2, '0');
  const lastDay = new Date(year, month, 0).getDate();
  const start = `${year}-${mm}-01`;
  const end = `${year}-${mm}-${String(lastDay).padStart(2, '0')}`;
  return !(end < fromIso || start > toIso);
}
