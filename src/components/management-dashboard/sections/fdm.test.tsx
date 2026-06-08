import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';
import { FilterContext, type FilterContextValue } from '@/lib/management-dashboard/filter-context';

/**
 * Pins the FDM section's top-block redesign (Task 1):
 *   - Today's Activities is rendered on the FDM tab.
 *   - Stats sits at the top, rendered the Overview way (no range picker;
 *     breakdown left at its scope-aware default) — i.e. no per-panel props.
 *   - FDM Cash is pushed BELOW the top block, not in row 1.
 * Goes red if the top block is reverted to the old Stats|Cash row.
 *
 * Panels are stubbed so this asserts composition/order, not panel internals,
 * and Gated is stubbed to render children (permission gating is covered by
 * permissions.test.ts + the backend seeder test).
 */

vi.mock('../shared/gated', () => ({
  Gated: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('../shared/reserved-slot', () => ({ ReservedSlot: () => <div data-testid="reserved" /> }));

vi.mock('../panels/stats-panel', () => ({
  StatsPanel: (props: Record<string, unknown>) => (
    <div data-testid="stats">{JSON.stringify(props ?? {})}</div>
  ),
}));
vi.mock('../panels/today-activities-panel', () => ({
  TodayActivitiesPanel: () => <div data-testid="today-activities" />,
}));
vi.mock('../panels/fdm-cash-panel', () => ({ FdmCashPanel: () => <div data-testid="fdm-cash" /> }));
vi.mock('../panels/fdm-today-status-board-panel', () => ({
  FdmTodayStatusBoardPanel: () => <div data-testid="status-board" />,
}));
vi.mock('../panels/fdm-no-show-trend-panel', () => ({ FdmNoShowTrendPanel: () => <div /> }));
vi.mock('../panels/fdm-target-pacing-panel', () => ({ FdmTargetPacingPanel: () => <div /> }));
vi.mock('../panels/arrival-rate-panel', () => ({ ArrivalRatePanel: () => <div /> }));
vi.mock('../panels/gender-revenue-panel', () => ({ GenderRevenuePanel: () => <div /> }));
vi.mock('../panels/sales-momentum-panel', () => ({ SalesMomentumPanel: () => <div /> }));
vi.mock('../panels/avg-values-panel', () => ({ AvgValuesPanel: () => <div /> }));
vi.mock('../panels/new-returning-panel', () => ({ NewReturningPanel: () => <div data-testid="new-returning" /> }));
vi.mock('../panels/at-risk-overview-panel', () => ({ AtRiskOverviewPanel: () => <div /> }));
vi.mock('../panels/client-retention-rate-panel', () => ({
  ClientRetentionRatePanel: () => <div data-testid="client-retention" />,
}));
vi.mock('../panels/branch-feedback-panel', () => ({
  BranchFeedbackPanel: () => <div data-testid="branch-feedback" />,
}));
vi.mock('../panels/utilization-panel', () => ({ UtilizationPanel: () => <div data-testid="utilization" /> }));
vi.mock('../panels/utilization-heatmap-panel', () => ({ UtilizationHeatmapPanel: () => <div data-testid="utilization-heatmap" /> }));
vi.mock('../panels/retention-cohorts-panel', () => ({ RetentionCohortsPanel: () => <div data-testid="retention-cohorts" /> }));

import { FdmSection } from './fdm';

function wrap(children: ReactNode) {
  const value: FilterContextValue = {
    state: { from: '2026-06-01', to: '2026-06-30', branches: [7] },
    committed: { from: '2026-06-01', to: '2026-06-30', branches: [7] },
    setDateRange: vi.fn(),
    setBranches: vi.fn(),
  };
  return (
    <MemoryRouter initialEntries={['/dashboard?section=fdm&from=2026-06-01&to=2026-06-30']}>
      <FilterContext.Provider value={value}>{children}</FilterContext.Provider>
    </MemoryRouter>
  );
}

describe('FdmSection top block', () => {
  it("renders Today's Activities and pushes FDM Cash below the Stats top block", () => {
    render(wrap(<FdmSection branches={[{ id: 7, name: 'Bahadurabad' }]} selectedBranchId={7} />));

    const stats = screen.getByTestId('stats');
    const activities = screen.getByTestId('today-activities');
    const cash = screen.getByTestId('fdm-cash');

    expect(stats).toBeInTheDocument();
    expect(activities).toBeInTheDocument();

    // Stats rendered the Overview way: no range picker, breakdown at default.
    expect(stats.textContent).not.toContain('showRangePicker');
    expect(stats.textContent).not.toContain('showSalesBreakdown');

    // Cash is pushed down — it follows the top block in document order.
    expect(activities.compareDocumentPosition(cash) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(stats.compareDocumentPosition(cash) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('pairs Client Retention with Branch Feedback in one row, with FDM Cash below', () => {
    render(wrap(<FdmSection branches={[{ id: 7, name: 'Bahadurabad' }]} selectedBranchId={7} />));

    const retention = screen.getByTestId('client-retention');
    const feedback = screen.getByTestId('branch-feedback');
    const cash = screen.getByTestId('fdm-cash');

    // Side by side = same grid row (Gated renders as a fragment, so both
    // panels are direct children of the same row container).
    expect(retention.parentElement).toBe(feedback.parentElement);

    // Cash sits below the retention/feedback row.
    expect(feedback.compareDocumentPosition(cash) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('does NOT render the panels removed from the FDM tab', () => {
    // Resource Utilization, New-vs-Returning, Retention Cohorts and the
    // Capacity Heatmap were removed from FDM (they stay on Overview). Pins
    // the removal — re-adding any of them to fdm.tsx fails this.
    render(wrap(<FdmSection branches={[{ id: 7, name: 'Bahadurabad' }]} selectedBranchId={7} />));
    expect(screen.queryByTestId('utilization')).toBeNull();
    expect(screen.queryByTestId('new-returning')).toBeNull();
    expect(screen.queryByTestId('retention-cohorts')).toBeNull();
    expect(screen.queryByTestId('utilization-heatmap')).toBeNull();
  });
});
