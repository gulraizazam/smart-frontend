import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { FilterContext, type FilterContextValue } from '@/lib/management-dashboard/filter-context';

/**
 * The At-Risk panel's subtitle must not claim "across all branches" when it
 * is scoped to a single branch (the FDM view) — the count is the branch's,
 * so the wording has to match the scope. Pins both phrasings.
 */

const { overviewMock, byDoctorMock } = vi.hoisted(() => ({
  overviewMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  byDoctorMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock('@/lib/management-dashboard/api', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/management-dashboard/api')>(
      '@/lib/management-dashboard/api',
    );
  return {
    ...actual,
    mdApi: { ...actual.mdApi, atRiskOverview: overviewMock, atRiskByDoctor: byDoctorMock },
  };
});

import { AtRiskOverviewPanel } from './at-risk-overview-panel';

const OVERVIEW = {
  pool_total: 536,
  branches: [
    {
      branch_id: 7,
      branch_name: 'Bahadurabad',
      recoverable_value: 1000,
      prepaid_unused: 400,
      unbilled_commitment: 200,
      abandoned_package_count: 3,
    },
  ],
  top_patients_by_recoverable: [],
  top_patients_by_spend: [],
};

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

afterEach(() => {
  overviewMock.mockReset();
  byDoctorMock.mockReset();
});

describe('AtRiskOverviewPanel subtitle scope', () => {
  it('does NOT say "across all branches" when scoped to a single branch', async () => {
    overviewMock.mockResolvedValue(OVERVIEW);
    byDoctorMock.mockResolvedValue({ rows: [] });

    render(wrap(<AtRiskOverviewPanel />, [7]));

    expect(await screen.findByText(/536/)).toBeInTheDocument();
    expect(screen.queryByText(/across all branches/i)).not.toBeInTheDocument();
    expect(screen.getByText(/at-risk cases/i)).toBeInTheDocument();
    expect(screen.queryByText(/last 6mo/i)).not.toBeInTheDocument();
  });

  it('keeps "across all branches" in multi-branch (account-wide) scope', async () => {
    overviewMock.mockResolvedValue(OVERVIEW);

    render(wrap(<AtRiskOverviewPanel />, []));

    expect(await screen.findByText(/at-risk cases across all branches/i)).toBeInTheDocument();
    expect(screen.queryByText(/last 6mo/i)).not.toBeInTheDocument();
  });
});

describe('AtRiskOverviewPanel money labels', () => {
  it('labels the money strip "Collectable" (owed) — not the misleading "Recoverable"', async () => {
    overviewMock.mockResolvedValue(OVERVIEW);
    byDoctorMock.mockResolvedValue({ rows: [] });

    render(wrap(<AtRiskOverviewPanel />, [7]));

    expect(await screen.findByText('Collectable')).toBeInTheDocument();
    expect(screen.getByText(/prepaid at risk/i)).toBeInTheDocument();
    expect(screen.queryByText('Recoverable')).not.toBeInTheDocument();
  });
});
