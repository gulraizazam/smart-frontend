import { useMemo } from 'react';
import { useAuth } from '@/lib/auth';

/**
 * The logged-in user's authoritative, ACL-scoped centre assignment —
 * the single source of truth for "should every centre/location filter
 * auto-select + lock to one branch?".
 *
 * Backed by `user.assigned_centre_ids` (User::toAuthPayload), mirroring
 * the backend ResourceScopeResolver:
 *
 *   null / undefined → company-wide OR legacy cached payload → no lock
 *   [id]             → exactly one centre → `isSingleCentre` true,
 *                       `singleCentreId` set; callers force + disable the picker
 *   [a, b, …]        → a regional subset → no lock (user still chooses)
 *
 * UX rule (CRM-wide): when `isSingleCentre`, the centre is decided for the
 * user — pre-select it, lock the control, and let dependent loads
 * (doctors, services, …) key off it automatically.
 */
export type AssignedCentres = {
  /** Raw payload value: null = company-wide, array = explicit subset. */
  ids: number[] | null;
  /** Set only when the user is bound to exactly one centre. */
  singleCentreId: number | null;
  /** True when the user has exactly one assigned centre. */
  isSingleCentre: boolean;
};

export function useAssignedCentres(): AssignedCentres {
  const { user } = useAuth();

  return useMemo<AssignedCentres>(() => {
    const raw = user?.assigned_centre_ids;
    const ids = Array.isArray(raw) ? raw : raw === null ? null : null;
    const isSingleCentre = Array.isArray(ids) && ids.length === 1;
    return {
      ids,
      singleCentreId: isSingleCentre ? (ids as number[])[0] : null,
      isSingleCentre,
    };
  }, [user?.assigned_centre_ids]);
}
