import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import type { FdmCashData } from '@/lib/cashflow-api';

/**
 * Regression: FdmCashPanel called useMemo *after* an `if (q.isError) return`
 * early-return. An errored query rendered one fewer hook than a loading/
 * success render → React #300 ("Rendered fewer hooks than expected"), which
 * crashed the entire dashboard once FDM users could finally reach the panel.
 *
 * These pin that the panel renders cleanly in BOTH states (the error path is
 * the one that used to throw before the hook was hoisted).
 */

const { fetchFdmCashDataMock } = vi.hoisted(() => ({
  fetchFdmCashDataMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock('@/lib/cashflow-api', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/cashflow-api')>('@/lib/cashflow-api');
  return { ...actual, fetchFdmCashData: fetchFdmCashDataMock };
});

import { FdmCashPanel } from './fdm-cash-panel';

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

const STUB: FdmCashData = {
  branch_name: 'CUTERA Johar Town Lahore',
  pool_balance: 125000,
  opening_balance: 100000,
  week_start: '2026-05-17',
  records_period_start: '2026-05-17',
  records_period_end: '2026-05-23',
  services_cash_inflows: 80000,
  services_cash_inflows_count: 12,
  inventory_cash_inflows: 5000,
  inventory_cash_inflows_count: 2,
  week_expenses_total: 30000,
  week_expenses_count: 4,
  week_transfers_total: 0,
  week_transfers_count: 0,
  week_advances_total: 0,
  week_advances_count: 0,
  transfers: [],
  expenses: [],
  staff_advances: [],
};

afterEach(() => {
  fetchFdmCashDataMock.mockReset();
});

describe('FdmCashPanel', () => {
  it('renders the 403 branch message without a hooks crash when the query errors', async () => {
    fetchFdmCashDataMock.mockRejectedValue(
      new ApiError('No branch assigned.', 403),
    );

    render(wrap(<FdmCashPanel branchId={null} />));

    expect(
      await screen.findByText(/don't have a branch assigned/i),
    ).toBeInTheDocument();
    expect(screen.getByText('(403)')).toBeInTheDocument();
  });

  it('renders the branch subtitle on a successful load', async () => {
    fetchFdmCashDataMock.mockResolvedValue(STUB);

    render(wrap(<FdmCashPanel branchId={7} />));

    await waitFor(() =>
      expect(
        screen.getByText(/CUTERA Johar Town Lahore/i),
      ).toBeInTheDocument(),
    );
  });

  it('renders both compact and full variants of the error state (stable hook order)', async () => {
    fetchFdmCashDataMock.mockRejectedValue(
      new ApiError('No branch assigned.', 403),
    );

    const { unmount } = render(wrap(<FdmCashPanel branchId={null} compact />));
    expect(
      await screen.findByText(/don't have a branch assigned/i),
    ).toBeInTheDocument();
    unmount();

    render(wrap(<FdmCashPanel branchId={null} />));
    expect(
      await screen.findByText(/don't have a branch assigned/i),
    ).toBeInTheDocument();
  });
});
