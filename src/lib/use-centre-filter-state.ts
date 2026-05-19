import { useCallback, useEffect, useState } from 'react';
import { useAssignedCentres } from '@/lib/use-assigned-centres';

/**
 * Centre-filter state for any screen with a centre/location selector.
 *
 * When the user is bound to exactly one centre (see `useAssignedCentres`)
 * the choice is made for them CRM-wide:
 *   - value is pinned to `[singleCentreId]` (so the screen's load and every
 *     dependent dropdown — doctors, services — scope to it),
 *   - `setCentreIds` is locked: any attempt to change/clear it (e.g. a
 *     "Reset filters" button passing `[]`) snaps back to the single centre,
 *   - `centresLocked` is true so the shared <CentresPill> renders disabled.
 *
 * The lock is applied via an effect, NOT just lazy initial state: in cookie
 * mode the SPA boots from the cached user (which may predate the
 * `assigned_centre_ids` payload) and only learns the single centre after the
 * async `/api/user` refresh. A once-only `useState` initializer captured the
 * pre-refresh value and never re-locked — so the picker stayed unlocked. The
 * effect reconciles whenever the single centre becomes known (or changes).
 *
 * Otherwise it behaves like a plain `useState<number[]>([])`.
 */
export function useCentreFilterState(): {
  centreIds: number[];
  setCentreIds: (next: number[]) => void;
  centresLocked: boolean;
  singleCentreId: number | null;
} {
  const { isSingleCentre, singleCentreId } = useAssignedCentres();

  const [centreIds, setRaw] = useState<number[]>(() =>
    isSingleCentre && singleCentreId != null ? [singleCentreId] : [],
  );

  // Reconcile once the single centre is known (handles the async cached→
  // /api/user boot in cookie mode) and re-pin if anything diverges.
  useEffect(() => {
    if (!isSingleCentre || singleCentreId == null) return;
    if (centreIds.length === 1 && centreIds[0] === singleCentreId) return;
    setRaw([singleCentreId]);
  }, [isSingleCentre, singleCentreId, centreIds]);

  const setCentreIds = useCallback(
    (next: number[]) => {
      if (isSingleCentre && singleCentreId != null) {
        // Locked — ignore the requested value, stay pinned to the one centre.
        setRaw([singleCentreId]);
        return;
      }
      setRaw(next);
    },
    [isSingleCentre, singleCentreId],
  );

  return {
    centreIds,
    setCentreIds,
    centresLocked: isSingleCentre,
    singleCentreId,
  };
}
