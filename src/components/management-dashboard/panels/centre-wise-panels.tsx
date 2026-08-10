import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { periodLabel } from '@/lib/management-dashboard/format';
import { MdPanel } from '../shared/panel';
import { SalesByCentreSection } from './branch-leaderboard-panel';

/**
 * Centre-wise Sales / Centre-wise Conversion — two dashboard panels that
 * both wrap the existing `SalesByCentreSection` with a fixed metric so the
 * dashboard shows both views side by side (previously they were a pill
 * toggle inside the Stats panel; 2026-08-10 broken out per product ask).
 *
 * Each panel provides its own MdPanel title so the section renders header-
 * less (`hideHeader`). React Query dedupes the two `md/branches` calls to
 * one request (same query key inside the section).
 */

export function CentreWiseSalesPanel() {
  const { state } = useManagementFilters();
  return (
    <MdPanel
      title="Centre-wise Sales"
      subtitle={<span className="font-medium">{periodLabel(state.from, state.to)}</span>}
      inlineSubtitle
    >
      <SalesByCentreSection lockedMetric="net_revenue" hideHeader />
    </MdPanel>
  );
}

export function CentreWiseConversionPanel() {
  const { state } = useManagementFilters();
  return (
    <MdPanel
      title="Centre-wise Conversion"
      subtitle={<span className="font-medium">{periodLabel(state.from, state.to)}</span>}
      inlineSubtitle
    >
      <SalesByCentreSection lockedMetric="conversion_rate" hideHeader />
    </MdPanel>
  );
}
