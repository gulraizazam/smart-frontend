import { ListPageHeader } from '@/components/ui/list-page-header';
import { FdmCashPanel } from '@/components/management-dashboard/panels/fdm-cash-panel';

/**
 * Standalone FDM (branch-cash) view — the SPA twin of the legacy Blade
 * `/admin/cashflow/fdm` page. Reuses the same read-only `FdmCashPanel`
 * the FDM dashboard renders; with no `branchId` it scopes to the signed-in
 * user's assigned branch (the panel surfaces a clear message if none is
 * attached).
 *
 * Reached from the Cash Flow → "Front Desk Cash" sidebar item, gated on
 * `cashflow.fdm.view`. Exists so an FDM — whose only cashflow permission
 * is that view gate — has a Cash Flow menu in the SPA, matching Blade.
 */
export default function CashFlowFdmPage() {
  return (
    <div className="mx-auto max-w-[1100px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader title="Front Desk Cash" />
      <FdmCashPanel />
    </div>
  );
}
