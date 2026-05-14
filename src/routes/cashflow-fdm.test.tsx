import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router';
import type { ReactNode } from 'react';
import { sundayOf, todayISO } from '@/lib/dates';

/**
 * Pins the FDM page wiring shipped in Plan C:
 *   - Date-range picker defaults to Sunday → today.
 *   - Period-lock banner renders ONLY when an active lock overlaps the range
 *     (and disappears once the user scrolls into an unlocked range).
 *   - Per-row drill-down links resolve to the right URLs.
 *   - Opening-balance breakdown toggle reveals the 9-component dl when the
 *     backend ships `opening_balance_breakdown`, stays hidden otherwise.
 *
 * Backend logic (period-lock overlap, date validation, breakdown emission)
 * is covered separately; this test owns the SPA contract.
 */

const {
  fetchFdmBranchesMock,
  fetchFdmCashDataMock,
  fetchPeriodLocksMock,
  permissionsHasMock,
} = vi.hoisted(() => ({
  fetchFdmBranchesMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchFdmCashDataMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  fetchPeriodLocksMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  permissionsHasMock: vi.fn<(slug: string) => boolean>(() => true),
}));

vi.mock('@/lib/cashflow-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/cashflow-api')>(
    '@/lib/cashflow-api',
  );
  return {
    ...actual,
    fetchFdmBranches: fetchFdmBranchesMock,
    fetchFdmCashData: fetchFdmCashDataMock,
    fetchPeriodLocks: fetchPeriodLocksMock,
  };
});

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({
    has: (slug: string) => permissionsHasMock(slug),
    hasAny: () => true,
    list: ['cashflow_fdm_view'],
  }),
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import CashFlowFdmPage from './cashflow-fdm';

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <BrowserRouter>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </BrowserRouter>
  );
}

const BASE_DATA = {
  branch_name: 'Main',
  pool_balance: 50000,
  opening_balance: 48000,
  opening_balance_breakdown: null,
  week_start: '2026-05-10',
  records_period_start: '2026-05-07',
  records_period_end: '2026-05-13',
  services_cash_inflows: 12000,
  services_cash_inflows_count: 3,
  inventory_cash_inflows: 4000,
  inventory_cash_inflows_count: 2,
  week_expenses_total: 8000,
  week_expenses_count: 5,
  week_transfers_total: 2000,
  week_transfers_count: 1,
  week_advances_total: 1000,
  week_advances_count: 1,
  transfers: [],
  expenses: [],
  staff_advances: [],
};

afterEach(() => {
  fetchFdmBranchesMock.mockReset();
  fetchFdmCashDataMock.mockReset();
  fetchPeriodLocksMock.mockReset();
  permissionsHasMock.mockReset();
  permissionsHasMock.mockImplementation(() => true);
});

// Compute the expected initial picker values from the real current date
// rather than freezing time — fake timers stall RTL's async `findBy*` waits.
// We trust `sundayOf` + `todayISO` (covered by `dates.test.ts`).
const EXPECTED_FROM = sundayOf(new Date());
const EXPECTED_TO = todayISO();
// Pick a month/year that's guaranteed to overlap the default range. The
// default range starts at Sunday-of-this-week, so today's month is always
// inside it.
const NOW = new Date();
const CURRENT_MONTH = NOW.getMonth() + 1;
const CURRENT_YEAR = NOW.getFullYear();
const CURRENT_MONTH_NAME = NOW.toLocaleString('en-US', { month: 'long' });

describe('FDM page — date range defaults', () => {
  it('initialises the from/to inputs to Sunday → today of the current week', async () => {
    fetchFdmBranchesMock.mockResolvedValue([{ id: 1, name: 'Main' }]);
    fetchFdmCashDataMock.mockResolvedValue(BASE_DATA);
    fetchPeriodLocksMock.mockResolvedValue([]);

    render(wrap(<CashFlowFdmPage />));

    await screen.findByText('FDM Cash View');
    const dateInputs = document.querySelectorAll<HTMLInputElement>('input[type="date"]');
    expect(dateInputs).toHaveLength(2);
    // Default range = Sunday-of-this-week → today.
    expect(dateInputs[0].value).toBe(EXPECTED_FROM);
    expect(dateInputs[1].value).toBe(EXPECTED_TO);
  });

  it('passes the chosen date range to the FDM data fetcher on change', async () => {
    fetchFdmBranchesMock.mockResolvedValue([]);
    fetchFdmCashDataMock.mockResolvedValue(BASE_DATA);
    fetchPeriodLocksMock.mockResolvedValue([]);

    render(wrap(<CashFlowFdmPage />));
    await screen.findByText('FDM Cash View');

    const dateInputs = document.querySelectorAll<HTMLInputElement>('input[type="date"]');
    // Pick a date that's safely inside the allowed window (a few days back).
    const newFrom = new Date(NOW);
    newFrom.setDate(newFrom.getDate() - 3);
    const newFromIso = newFrom.toISOString().slice(0, 10);

    // `user.type` doesn't reliably commit a date-input until blur in JSDOM;
    // fire the change event directly so the value is set atomically.
    fireEvent.change(dateInputs[0], { target: { value: newFromIso } });

    await new Promise((r) => setTimeout(r, 0));
    const lastCall = fetchFdmCashDataMock.mock.calls.at(-1);
    expect(lastCall?.[1]).toBe(newFromIso);
  });
});

describe('FDM page — period-lock banner', () => {
  it('renders the lock banner when an active lock overlaps the displayed range', async () => {
    fetchFdmBranchesMock.mockResolvedValue([]);
    fetchFdmCashDataMock.mockResolvedValue(BASE_DATA);
    // A lock on the current month always overlaps the Sunday → today range.
    fetchPeriodLocksMock.mockResolvedValue([
      {
        id: 1,
        account_id: 1,
        month: CURRENT_MONTH,
        year: CURRENT_YEAR,
        locked_by: 1,
        unlocked_by: null,
        unlocked_at: null,
        unlock_reason: null,
        balance_snapshot: null,
        created_at: `${CURRENT_YEAR}-01-01T00:00:00Z`,
        updated_at: `${CURRENT_YEAR}-01-01T00:00:00Z`,
      },
    ]);

    render(wrap(<CashFlowFdmPage />));
    expect(await screen.findByText(/Period locked/)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`${CURRENT_MONTH_NAME} ${CURRENT_YEAR}`)))
      .toBeInTheDocument();
  });

  it('does NOT render the banner when locks are present but none overlap the range', async () => {
    fetchFdmBranchesMock.mockResolvedValue([]);
    fetchFdmCashDataMock.mockResolvedValue(BASE_DATA);
    // Lock on Jan 2020 — well before any current range.
    fetchPeriodLocksMock.mockResolvedValue([
      {
        id: 1,
        account_id: 1,
        month: 1,
        year: 2020,
        locked_by: 1,
        unlocked_by: null,
        unlocked_at: null,
        unlock_reason: null,
        balance_snapshot: null,
        created_at: '2020-01-01T00:00:00Z',
        updated_at: '2020-01-01T00:00:00Z',
      },
    ]);

    render(wrap(<CashFlowFdmPage />));
    await screen.findByText('FDM Cash View');
    expect(screen.queryByText(/Period locked/)).toBeNull();
  });

  it('ignores locks that have been unlocked', async () => {
    fetchFdmBranchesMock.mockResolvedValue([]);
    fetchFdmCashDataMock.mockResolvedValue(BASE_DATA);
    fetchPeriodLocksMock.mockResolvedValue([
      {
        id: 1,
        account_id: 1,
        month: CURRENT_MONTH,
        year: CURRENT_YEAR,
        locked_by: 1,
        unlocked_by: 2,
        unlocked_at: `${CURRENT_YEAR}-01-15T00:00:00Z`,
        unlock_reason: 'reopened for amendment',
        balance_snapshot: null,
        created_at: `${CURRENT_YEAR}-01-01T00:00:00Z`,
        updated_at: `${CURRENT_YEAR}-01-15T00:00:00Z`,
      },
    ]);

    render(wrap(<CashFlowFdmPage />));
    await screen.findByText('FDM Cash View');
    expect(screen.queryByText(/Period locked/)).toBeNull();
  });
});

describe('FDM page — drill-down links', () => {
  it('renders expense / transfer / staff drill-down links with the right URLs', async () => {
    fetchFdmBranchesMock.mockResolvedValue([]);
    fetchPeriodLocksMock.mockResolvedValue([]);
    fetchFdmCashDataMock.mockResolvedValue({
      ...BASE_DATA,
      expenses: [
        {
          id: 42,
          date: '2026-05-12',
          description: 'Office supplies',
          category: 'Supplies',
          pool: 'HQ Cash',
          amount: 1500,
          status: 'approved',
        },
      ],
      transfers: [
        {
          id: 88,
          date: '2026-05-11',
          direction: 'out',
          from_pool: 'HQ Cash',
          to_pool: 'Branch Cash',
          amount: 2000,
          method: 'physical_cash',
          created_by: 'Shahid',
        },
      ],
      staff_advances: [
        {
          id: 7,
          user_id: 19,
          date: '2026-05-11',
          amount: 1000,
          staff_name: 'Asma',
          pool: 'HQ Cash',
          description: null,
        },
      ],
    });

    render(wrap(<CashFlowFdmPage />));

    const expenseRow = (await screen.findByText('Office supplies')).closest('tr')!;
    expect(within(expenseRow).getByRole('link', { name: /View payment on Expenses page/i }))
      .toHaveAttribute('href', '/cashflow/expenses?focus=42');

    // FDM drill-downs now point at the unified Cash Movements page. The
    // transfer link uses the row-focus token (`focus=transfer:<id>`); the
    // staff link uses the wallet-pre-select token (`wallet=staff:<id>`).
    const transferRow = (await screen.findByText('Shahid')).closest('tr')!;
    expect(within(transferRow).getByRole('link', { name: /View transfer on Transfers page/i }))
      .toHaveAttribute('href', '/cashflow/movements?focus=transfer:88');

    const staffRow = (await screen.findByText('Asma')).closest('tr')!;
    expect(within(staffRow).getByRole('link', { name: /View on Staff Advances page/i }))
      .toHaveAttribute('href', '/cashflow/movements?wallet=staff:19');
  });
});

describe('FDM page — opening-balance breakdown toggle', () => {
  it('renders the toggle when backend ships opening_balance_breakdown', async () => {
    fetchFdmBranchesMock.mockResolvedValue([]);
    fetchPeriodLocksMock.mockResolvedValue([]);
    fetchFdmCashDataMock.mockResolvedValue({
      ...BASE_DATA,
      opening_balance_breakdown: {
        static_opening: 40000,
        services_in: 5000,
        services_out: 0,
        inventory_sales: 3000,
        inventory_refunds: 0,
        expenses: 0,
        transfers_out: 0,
        transfers_in: 0,
        staff_advances: 0,
        staff_returns: 0,
        calculated_opening: 48000,
        last_saturday: '2026-05-09 23:59:59',
      },
    });

    const user = userEvent.setup();
    render(wrap(<CashFlowFdmPage />));

    const toggle = await screen.findByRole('button', { name: /Show opening-balance breakdown/i });
    expect(toggle).toBeInTheDocument();

    // Breakdown rows are hidden until the toggle is clicked.
    expect(screen.queryByText(/Calculated opening/i)).toBeNull();

    await user.click(toggle);
    expect(screen.getByText(/Calculated opening/i)).toBeInTheDocument();
    expect(screen.getByText(/Static opening/i)).toBeInTheDocument();
  });

  it('hides the toggle when backend omits the breakdown (first-week-post-go-live)', async () => {
    fetchFdmBranchesMock.mockResolvedValue([]);
    fetchPeriodLocksMock.mockResolvedValue([]);
    fetchFdmCashDataMock.mockResolvedValue({
      ...BASE_DATA,
      opening_balance_breakdown: null,
    });

    render(wrap(<CashFlowFdmPage />));
    await screen.findByText('FDM Cash View');
    expect(screen.queryByRole('button', { name: /opening-balance breakdown/i })).toBeNull();
  });
});
