import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { FilterContext, type FilterContextValue } from '@/lib/management-dashboard/filter-context';

/**
 * The FDM Stats panel owns a date-range dropdown (default Today). These
 * pin that (1) the first query runs against today's date — not the
 * page-level filter window — and (2) changing the preset refetches with
 * the matching from/to range while keeping the shared branch scope.
 */

const { overviewMock } = vi.hoisted(() => ({
  overviewMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock('@/lib/management-dashboard/api', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/management-dashboard/api')>(
      '@/lib/management-dashboard/api',
    );
  return { ...actual, mdApi: { ...actual.mdApi, overview: overviewMock } };
});

import { StatsPanel } from './stats-panel';

function todayIso(): string {
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  const y = t.getFullYear();
  const m = String(t.getMonth() + 1).padStart(2, '0');
  const d = String(t.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Page-level filter deliberately set to a wide window so the test proves
// the panel ignores it and scopes to Today when the picker is on.
const GLOBAL_FROM = '2026-06-01';
const GLOBAL_TO = '2026-06-30';

function filterValue(): FilterContextValue {
  return {
    state: { from: GLOBAL_FROM, to: GLOBAL_TO, branches: [7] },
    committed: { from: GLOBAL_FROM, to: GLOBAL_TO, branches: [7] },
    setDateRange: vi.fn(),
    setBranches: vi.fn(),
  };
}

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <QueryClientProvider client={qc}>
      <FilterContext.Provider value={filterValue()}>{children}</FilterContext.Provider>
    </QueryClientProvider>
  );
}

afterEach(() => {
  overviewMock.mockReset();
});

describe('StatsPanel range picker', () => {
  it('defaults to Today and queries today — not the page-level window', async () => {
    overviewMock.mockResolvedValue({ stats: { sales: 0, revenue: 0 } });

    render(wrap(<StatsPanel showSalesByCentre={false} showRangePicker />));

    await waitFor(() => expect(overviewMock).toHaveBeenCalled());
    const t = todayIso();
    expect(overviewMock).toHaveBeenCalledWith(
      expect.objectContaining({ from: t, to: t, branches: [7] }),
    );
    // Dropdown defaults to the "today" preset.
    expect(screen.getByLabelText(/date range/i)).toHaveValue('today');
  });

  it('refetches with the matching range when the preset changes', async () => {
    overviewMock.mockResolvedValue({ stats: { sales: 0, revenue: 0 } });

    render(wrap(<StatsPanel showSalesByCentre={false} showRangePicker />));
    await waitFor(() => expect(overviewMock).toHaveBeenCalled());

    await userEvent.selectOptions(screen.getByLabelText(/date range/i), 'thismonth');

    await waitFor(() => {
      const monthStart = todayIso().slice(0, 8) + '01';
      expect(overviewMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ from: monthStart, to: todayIso(), branches: [7] }),
      );
    });
  });

  it('follows the page-level filter when the picker is off', async () => {
    overviewMock.mockResolvedValue({ stats: { sales: 0, revenue: 0 } });

    render(wrap(<StatsPanel showSalesByCentre={false} />));

    await waitFor(() => expect(overviewMock).toHaveBeenCalled());
    expect(overviewMock).toHaveBeenCalledWith(
      expect.objectContaining({ from: GLOBAL_FROM, to: GLOBAL_TO, branches: [7] }),
    );
  });
});
