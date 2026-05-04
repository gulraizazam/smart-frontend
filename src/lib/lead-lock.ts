/**
 * Pure derivation of the lead-detail status-dropdown lock state.
 *
 * Lifted out of `routes/leads.tsx` so the (small but business-critical)
 * lock policy can be unit-tested without rendering the whole route. The
 * call site in leads.tsx imports this helper and threads its output
 * into the rendered locked badge / dropdown swap.
 *
 * Contract:
 *   - Pass the flag fields from the lead's *current* lead_status row
 *     (looked up in the `/api/leads/lead_statuses` payload). The
 *     statuses payload uses MySQL TINYINT booleans serialised as
 *     `0|1`; either truthy form is accepted here.
 *   - System-managed flags are checked in priority order
 *     `is_converted > is_arrived > is_booked` so a lead that's
 *     simultaneously flagged as Converted + Arrived (race-state during
 *     cascade) reads as Converted (the most specific reason).
 *   - Unflagged statuses return `{ locked: false, reason: null }` and
 *     the caller renders the editable dropdown.
 *
 * The reason strings live here too — keeping them next to the
 * derivation makes the test assertions self-documenting and keeps the
 * route file focused on rendering. If a stage is renamed, this is the
 * one file that changes.
 */
export type LeadStatusFlags = {
  is_booked?: boolean | number | string;
  is_arrived?: boolean | number | string;
  is_converted?: boolean | number | string;
};

export type LeadLockState = {
  locked: boolean;
  reason: string | null;
};

const REASONS = {
  converted:
    'Locked — this lead has been converted to a patient. Status updates only via the conversion flow.',
  arrived:
    'Locked — patient has arrived. Status updates when the appointment is invoiced or no-showed.',
  booked:
    'Locked — appointment is booked. Cancel the appointment to change the status here.',
} as const;

const flagOn = (v: unknown): boolean => v === true || v === 1 || v === '1';

export function deriveLeadLockState(
  flags: LeadStatusFlags | null | undefined,
): LeadLockState {
  if (!flags) return { locked: false, reason: null };

  if (flagOn(flags.is_converted)) {
    return { locked: true, reason: REASONS.converted };
  }
  if (flagOn(flags.is_arrived)) {
    return { locked: true, reason: REASONS.arrived };
  }
  if (flagOn(flags.is_booked)) {
    return { locked: true, reason: REASONS.booked };
  }
  return { locked: false, reason: null };
}
