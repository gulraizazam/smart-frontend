/**
 * Pure derivation of the lead-detail status-dropdown lock state.
 *
 * Lifted out of `routes/leads.tsx` so the (small but business-critical)
 * lock policy can be unit-tested without rendering the whole route. The
 * call site in leads.tsx imports this helper and threads its output
 * into the rendered locked badge.
 *
 * Contract:
 *   - Pass the flag fields from the lead's *current* lead_status row
 *     (looked up in the `/api/leads/lead_statuses` payload). The
 *     statuses payload uses MySQL TINYINT booleans serialised as
 *     `0|1`; either truthy form is accepted here.
 *   - Any of `is_converted`, `is_arrived`, `is_booked` flips lock=true.
 *   - Unflagged statuses return `{ locked: false }` and the caller
 *     renders the editable dropdown.
 *
 * No reason text — the lock icon plus the visible status name
 * (Converted / Arrived / Booked) communicates the reason on its own.
 */
export type LeadStatusFlags = {
  is_booked?: boolean | number | string;
  is_arrived?: boolean | number | string;
  is_converted?: boolean | number | string;
};

export type LeadLockState = {
  locked: boolean;
};

const flagOn = (v: unknown): boolean => v === true || v === 1 || v === '1';

export function deriveLeadLockState(
  flags: LeadStatusFlags | null | undefined,
): LeadLockState {
  if (!flags) return { locked: false };

  const locked =
    flagOn(flags.is_converted) || flagOn(flags.is_arrived) || flagOn(flags.is_booked);

  return { locked };
}

/**
 * List-row variant of the same lock policy.
 *
 * Datatable rows carry only the status *name* (`lead_status_id`), not the
 * boolean flags the detail drawer reads. Resolve the lock by collecting the
 * names of every flagged (booked / arrived / converted) status from the
 * `/api/leads/lead_statuses` payload, then test the row's current status
 * name against that set. Reuses `deriveLeadLockState` so the row action and
 * the detail dropdown lock on exactly the same statuses.
 */
export function lockedStatusNames(
  statuses: ReadonlyArray<LeadStatusFlags & { text?: string | null }> | null | undefined,
): Set<string> {
  const set = new Set<string>();
  for (const s of statuses ?? []) {
    if (s.text && deriveLeadLockState(s).locked) set.add(s.text);
  }
  return set;
}
