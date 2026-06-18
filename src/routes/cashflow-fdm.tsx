import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ListPageHeader } from '@/components/ui/list-page-header';
import { FdmCashPanel } from '@/components/management-dashboard/panels/fdm-cash-panel';
import { FdmBranchPicker } from '@/components/management-dashboard/sections/fdm-branch-picker';
import { fetchFdmBranches } from '@/lib/cashflow-api';

/**
 * Standalone FDM (branch-cash) view — the SPA twin of the legacy Blade
 * `/admin/cashflow/fdm` page. Reuses the read-only `FdmCashPanel` the FDM
 * dashboard renders.
 *
 * The page owns a branch picker and ALWAYS scopes the panel to a single
 * branch: it defaults to the FDM's first assigned branch and never passes the
 * no-branch value, which the server expands to "all the user's branches
 * combined". So a single-branch FDM is simply locked to their centre, and a
 * multi-branch FDM switches one centre at a time via the picker — front-desk
 * cash is per-branch, never a cross-branch lump. (Without the picker this page
 * showed every branch's cash merged for multi-branch FDMs.)
 *
 * Reached from Cash Flow → "Front Desk Cash", gated on `cashflow.fdm.view`.
 * The branch list comes from the dashboard's own endpoint (see
 * `fetchFdmBranches`), so it doesn't depend on the cash permission.
 */
export default function CashFlowFdmPage() {
  const branchesQ = useQuery({
    queryKey: ['cashflow', 'fdm-branches'],
    queryFn: ({ signal }) => fetchFdmBranches(signal),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const branches = branchesQ.data ?? [];
  const [selectedBranchId, setSelectedBranchId] = useState<number | null>(null);
  // Derive the effective branch synchronously (no useEffect gap) so the picker
  // and the panel agree on the first render after the list resolves. Default
  // to the first assigned branch so the panel is always single-branch scoped.
  const effectiveBranchId = selectedBranchId ?? branches[0]?.id ?? null;

  return (
    <div className="mx-auto max-w-[1100px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Front Desk Cash"
        actions={
          <FdmBranchPicker
            branches={branches}
            selectedBranchId={effectiveBranchId}
            onChange={setSelectedBranchId}
            loading={branchesQ.isLoading}
          />
        }
      />
      {effectiveBranchId == null ? (
        <div className="rounded-xl border border-hairline bg-surface px-6 py-8 text-center text-13 text-fg-subtle">
          {branchesQ.isLoading
            ? 'Loading your branches…'
            : 'No branches assigned. Ask an administrator to attach you to one.'}
        </div>
      ) : (
        <FdmCashPanel branchId={effectiveBranchId} />
      )}
    </div>
  );
}
