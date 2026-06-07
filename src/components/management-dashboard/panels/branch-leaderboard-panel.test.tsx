import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { FilterContext, type FilterContextValue } from '@/lib/management-dashboard/filter-context';

/**
 * SalesByCentreSection auto-swaps by scope (the shared single-branch idiom):
 *   - multi-branch / none  → "Sales by Centre" ranked branch table
 *   - exactly one branch   → "Sales by Practitioner" doctor breakdown,
 *                            fed by the SAME branchDoctorBreakdown data the
 *                            per-row hover popup uses.
 * These pin that swap so reverting it goes red.
 */

const { branchesMock, breakdownMock } = vi.hoisted(() => ({
  branchesMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  breakdownMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock('@/lib/management-dashboard/api', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/management-dashboard/api')>(
      '@/lib/management-dashboard/api',
    );
  return {
    ...actual,
    mdApi: { ...actual.mdApi, branches: branchesMock, branchDoctorBreakdown: breakdownMock },
  };
});

import { SalesByCentreSection } from './branch-leaderboard-panel';

function filterValue(branches: number[]): FilterContextValue {
  const range = { from: '2026-06-01', to: '2026-06-30' };
  return {
    state: { ...range, branches },
    committed: { ...range, branches },
    setDateRange: vi.fn(),
    setBranches: vi.fn(),
  };
}

function wrap(children: ReactNode, branches: number[]) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <QueryClientProvider client={qc}>
      <FilterContext.Provider value={filterValue(branches)}>{children}</FilterContext.Provider>
    </QueryClientProvider>
  );
}

const BRANCH_ROWS = {
  rows: [
    { branch_id: 1, branch_name: 'Karachi', net_revenue: 900_000, conversion_rate: 33.5, avg_value: 34_400 },
    { branch_id: 2, branch_name: 'Lahore', net_revenue: 780_000, conversion_rate: 44.1, avg_value: 22_700 },
  ],
};

const DOCTOR_ROWS = {
  branch_id: 7,
  branch_name: 'Bahadurabad Karachi',
  rows: [
    {
      doctor_id: 11, doctor_name: 'Dr Zoobia', appts_total: 30, appts_arrived: 29, appts_converted: 14,
      conversion_rate: 48, total_sales: 447_800, conversion_sales: 433_600, avg_value: 31_000,
    },
    {
      doctor_id: 12, doctor_name: 'Dn Hina Maqbool', appts_total: 12, appts_arrived: 11, appts_converted: 3,
      conversion_rate: 27, total_sales: 210_600, conversion_sales: 177_100, avg_value: 16_100,
    },
  ],
  totals: {
    appts_total: 42, appts_arrived: 40, appts_converted: 17,
    conversion_rate: 42, total_sales: 658_400, conversion_sales: 610_700, avg_value: 24_000,
  },
};

afterEach(() => {
  branchesMock.mockReset();
  breakdownMock.mockReset();
});

describe('SalesByCentreSection scope swap', () => {
  it('multi-branch scope renders the Sales by Centre branch table', async () => {
    branchesMock.mockResolvedValue(BRANCH_ROWS);

    render(wrap(<SalesByCentreSection />, []));

    expect(await screen.findByText('Sales by Centre')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Karachi')).toBeInTheDocument());
    expect(branchesMock).toHaveBeenCalled();
    // The per-branch query owns the view; the doctor breakdown stays idle.
    expect(breakdownMock).not.toHaveBeenCalled();
  });

  it('single-branch scope renders Sales by Practitioner from the doctor breakdown', async () => {
    breakdownMock.mockResolvedValue(DOCTOR_ROWS);

    render(wrap(<SalesByCentreSection />, [7]));

    expect(await screen.findByText('Sales by Practitioner')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Dr Zoobia')).toBeInTheDocument());
    // Scoped to the single branch via the existing breakdown endpoint.
    expect(breakdownMock).toHaveBeenCalledWith(
      expect.objectContaining({ branches: [7] }),
      7,
    );
    expect(branchesMock).not.toHaveBeenCalled();
  });
});
