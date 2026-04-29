import { useManagementFilters } from '@/lib/management-dashboard/filter-context';

/**
 * Derives the "single-branch scope" mode used across panels that auto-swap
 * between branch-level and per-doctor breakdowns:
 *
 *   - Multi-branch (or none selected) → `singleBranchId === null`,
 *     `isBranchScope === true`. Panel renders branch rows.
 *   - Exactly one branch selected → `singleBranchId === <id>`,
 *     `isBranchScope === false`. Panel renders doctor rows for that branch.
 *
 * Returns the live filter values too, so callers don't need a separate
 * `useManagementFilters()` call. Replaces the `state.branches.length === 1
 * ? state.branches[0] : null` boilerplate that was repeated in 6+ panels.
 */
export function useSingleBranchScope() {
  const filters = useManagementFilters();
  const { state, committed } = filters;
  const singleBranchId = state.branches.length === 1 ? state.branches[0] : null;
  return {
    state,
    committed,
    singleBranchId,
    /** True when no single branch is pinned — render branch-level data. */
    isBranchScope: singleBranchId === null,
  };
}
