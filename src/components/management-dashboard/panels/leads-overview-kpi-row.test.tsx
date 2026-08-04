import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { FilterContext, type FilterContextValue } from '@/lib/management-dashboard/filter-context';

/**
 * The KPI row is the top of the Marketing → Leads dashboard.
 * These specs pin two contracts a regression would silently break:
 *
 *   1. The panel fires exactly ONE mdApi.leadsOverview() call for the
 *      current filter window — no per-tile roundtrip fan-out.
 *   2. The five tile labels (Total / Converted / Conversion / Junk /
 *      Revenue) are all present + fed by the returned payload. If any
 *      tile disappears, the dashboard has silently lost a KPI.
 */

const { leadsOverviewMock } = vi.hoisted(() => ({
  leadsOverviewMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock('@/lib/management-dashboard/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/management-dashboard/api')>(
    '@/lib/management-dashboard/api',
  );
  return {
    ...actual,
    mdApi: { ...actual.mdApi, leadsOverview: leadsOverviewMock },
  };
});

// The panel gates on `dashboard.marketing.leads_overview.view`. Grant it
// in the test so the panel renders instead of returning null.
vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({
    has: () => true,
    hasAny: () => true,
    list: ['dashboard.marketing.leads_overview.view'],
    isSuperAdmin: true,
  }),
}));

import { LeadsOverviewKpiRow } from './leads-overview-kpi-row';

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const filter: FilterContextValue = {
    state: { from: '2026-03-01', to: '2026-03-31', branches: [] },
    committed: { from: '2026-03-01', to: '2026-03-31', branches: [] },
    setDateRange: vi.fn(),
    setBranches: vi.fn(),
  };
  return (
    <QueryClientProvider client={qc}>
      <FilterContext.Provider value={filter}>{children}</FilterContext.Provider>
    </QueryClientProvider>
  );
}

describe('LeadsOverviewKpiRow', () => {
  it('fires exactly one leadsOverview() call for the current filter window', async () => {
    leadsOverviewMock.mockResolvedValueOnce({
      total: 42, converted: 10, converted_pct: 23.8, junk: 5, junk_pct: 11.9, revenue: 123456,
    });

    render(wrap(<LeadsOverviewKpiRow />));

    await waitFor(() => {
      expect(leadsOverviewMock).toHaveBeenCalledTimes(1);
    });
    expect(leadsOverviewMock).toHaveBeenCalledWith({
      from: '2026-03-01', to: '2026-03-31', branches: [],
    });
  });

  it('renders all five KPI labels with data from the API payload', async () => {
    leadsOverviewMock.mockResolvedValueOnce({
      total: 42, converted: 10, converted_pct: 23.8, junk: 5, junk_pct: 11.9, revenue: 123456,
    });

    render(wrap(<LeadsOverviewKpiRow />));

    // Wait for the API resolution + re-render.
    await waitFor(() => {
      expect(screen.getByText('42')).toBeInTheDocument();
    });

    expect(screen.getByText('Total leads')).toBeInTheDocument();
    expect(screen.getByText('Converted')).toBeInTheDocument();
    expect(screen.getByText('Conversion rate')).toBeInTheDocument();
    expect(screen.getByText('Junk')).toBeInTheDocument();
    expect(screen.getByText('Revenue attributed')).toBeInTheDocument();

    // Total = 42, Converted = 10, Junk = 5.
    expect(screen.getByText('10')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
  });
});
