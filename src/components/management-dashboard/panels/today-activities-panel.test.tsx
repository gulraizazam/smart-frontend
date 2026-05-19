import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';
import { ManagementFiltersProvider } from '@/lib/management-dashboard/filter-context';

/**
 * Regression: the panel used to substitute 15 hardcoded DEV_STUBS rows
 * whenever the live feed was empty and `import.meta.env.DEV` was true —
 * so an FDM user with zero activity today saw fake "received payment …"
 * rows. The real ActivityPulseMetric feed is wired; the panel must now
 * reflect reality (empty → "No activity yet today", never stub data).
 */

const { todayActivitiesMock } = vi.hoisted(() => ({
  todayActivitiesMock: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock('@/lib/management-dashboard/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/management-dashboard/api')>(
    '@/lib/management-dashboard/api',
  );
  return { ...actual, mdApi: { ...actual.mdApi, todayActivities: todayActivitiesMock } };
});

import { TodayActivitiesPanel } from './today-activities-panel';

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        <ManagementFiltersProvider>{children}</ManagementFiltersProvider>
      </QueryClientProvider>
    </MemoryRouter>
  );
}

afterEach(() => {
  todayActivitiesMock.mockReset();
});

describe('TodayActivitiesPanel', () => {
  it('shows the empty state (no fake stubs) when there is no activity today', async () => {
    todayActivitiesMock.mockResolvedValue({
      rows: [],
      has_more: false,
      next_cursor: null,
    });

    render(wrap(<TodayActivitiesPanel />));

    expect(await screen.findByText(/No activity yet today/i)).toBeInTheDocument();
    // The old DEV_STUBS copy must never appear.
    expect(screen.queryByText(/received payment/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Aamir K\./i)).not.toBeInTheDocument();
  });

  it('renders real activity rows when the feed returns them', async () => {
    todayActivitiesMock.mockResolvedValue({
      rows: [
        {
          id: 1,
          activity_type: 'payment_received',
          severity: 'positive',
          description_html: '<span>Real FDM payment recorded</span>',
          amount: 1000,
          time: 'Today 9:00 AM',
          time_for_humans: '5m ago',
        },
      ],
      has_more: false,
      next_cursor: null,
    });

    render(wrap(<TodayActivitiesPanel />));

    await waitFor(() =>
      expect(screen.getByText(/Real FDM payment recorded/i)).toBeInTheDocument(),
    );
    expect(screen.queryByText(/No activity yet today/i)).not.toBeInTheDocument();
  });
});
