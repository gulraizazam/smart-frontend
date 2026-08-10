import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { periodLabel } from '@/lib/management-dashboard/format';
import { MdPanel } from '../shared/panel';
import { SalesByCentreSection } from './branch-leaderboard-panel';

/**
 * Centre-wise Sales — thin MdPanel wrapper around SalesByCentreSection
 * with `lockedMetric` set to `net_revenue`, so the section renders as a
 * ranked branch list by revenue only (no pill toggle).
 *
 * A companion CentreWiseConversionPanel briefly lived here (2026-08-10)
 * but was replaced by DoctorConversionByCentrePanel at the bottom of the
 * Overview tab — a per-doctor bar chart with its own centre picker. If
 * you need a per-branch conversion list back, re-add a second wrapper
 * with `lockedMetric="conversion_rate"`.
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
