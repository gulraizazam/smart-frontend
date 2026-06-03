import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Regression test for the branch → doctor retention hover card.
 *
 * The bug: the card was rendered as an absolutely-positioned child of the
 * branch row, which lives inside the panel's `overflow-y-auto` scroll box.
 * For branches low in the list the card opened downward and was clipped by
 * the box's bottom edge, hiding the doctors that didn't fit — operators saw
 * only the top 1-2 doctors and assumed the data was wrong (it wasn't; the
 * API returned every doctor). Real example: CUTERA DHA Karachi returned 4
 * doctors but only 2 were visible.
 *
 * The fix portals the card to document.body so it escapes the scroll box.
 * This test pins both halves: (1) every doctor the API returns is rendered,
 * and (2) the card is NOT a descendant of the clipping scroll container.
 */

vi.mock('@/lib/management-dashboard/api', () => ({
  mdApi: {
    branchDoctorRetention: vi.fn(),
  },
}));

import { mdApi } from '@/lib/management-dashboard/api';
import { RetentionList } from './client-retention-rate-panel';
import type {
  BranchDoctorRetentionResponse,
  NewReturningRow,
} from '@/lib/management-dashboard/types';

const branchRow: NewReturningRow = {
  branch_id: 2,
  branch_name: 'CUTERA DHA Karachi',
  new_patients: 0,
  returning_patients: 0,
  new_pct: 0,
  returning_pct: 0,
  new_revenue: 0,
  new_revenue_pct: 0,
  retention_rate: 36.6,
  retained_from_prior: 0,
  prior_active: 0,
  follow_up_rate: 36.6,
  follow_up_returned: 105,
  follow_up_treated: 287,
  health: 'red',
};

// Order mirrors what the API returns for DHA Karachi: the two low-volume,
// high-rate doctors first, then the two high-volume doctors that used to be
// clipped off the bottom of the card.
const response: BranchDoctorRetentionResponse = {
  branch_id: 2,
  branch_name: 'CUTERA DHA Karachi',
  rows: [
    { doctor_id: 1, doctor_name: 'Dn. Mahnoor Farooqui', cohort_count: 30, returned_count: 18, retention_rate: 60, same_doctor_returned_count: 9, same_doctor_retention_rate: 30 },
    { doctor_id: 2, doctor_name: 'Muhammad Arshad', cohort_count: 26, returned_count: 13, retention_rate: 50, same_doctor_returned_count: 13, same_doctor_retention_rate: 50 },
    { doctor_id: 3, doctor_name: 'Dr Namarta Devi', cohort_count: 76, returned_count: 26, retention_rate: 34.2, same_doctor_returned_count: 23, same_doctor_retention_rate: 30.3 },
    { doctor_id: 4, doctor_name: 'Dr Lubna Rehman', cohort_count: 122, returned_count: 41, retention_rate: 33.6, same_doctor_returned_count: 37, same_doctor_retention_rate: 30.3 },
  ],
  totals: { cohort_count: 287, returned_count: 105, retention_rate: 36.6 },
};

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('RetentionList doctor hover card', () => {
  it('renders every doctor the API returns, including the ones that used to be clipped', async () => {
    vi.mocked(mdApi.branchDoctorRetention).mockResolvedValue(response);

    render(
      // Mimic the panel's fixed-height scroll box that previously clipped
      // the card.
      <div data-testid="scrollbox" className="max-h-[120px] overflow-y-auto">
        <RetentionList rows={[branchRow]} />
      </div>,
      { wrapper },
    );

    await userEvent.hover(screen.getByText('CUTERA DHA Karachi'));

    // All four doctors must be present — not just the top two.
    expect(await screen.findByText('Dn. Mahnoor Farooqui')).toBeInTheDocument();
    expect(screen.getByText('Muhammad Arshad')).toBeInTheDocument();
    expect(screen.getByText('Dr Namarta Devi')).toBeInTheDocument();
    expect(screen.getByText('Dr Lubna Rehman')).toBeInTheDocument();
  });

  it('portals the card outside the clipping scroll container', async () => {
    vi.mocked(mdApi.branchDoctorRetention).mockResolvedValue(response);

    render(
      <div data-testid="scrollbox" className="max-h-[120px] overflow-y-auto">
        <RetentionList rows={[branchRow]} />
      </div>,
      { wrapper },
    );

    await userEvent.hover(screen.getByText('CUTERA DHA Karachi'));

    const tooltip = await screen.findByRole('tooltip');
    const scrollbox = screen.getByTestId('scrollbox');

    // The card must live in a portal (document.body), not inside the
    // overflow-y-auto box that would clip it.
    expect(scrollbox.contains(tooltip)).toBe(false);
    expect(document.body.contains(tooltip)).toBe(true);
  });

  it('hides the card on mouse leave', async () => {
    vi.mocked(mdApi.branchDoctorRetention).mockResolvedValue(response);

    render(
      <div data-testid="scrollbox" className="max-h-[120px] overflow-y-auto">
        <RetentionList rows={[branchRow]} />
      </div>,
      { wrapper },
    );

    const row = screen.getByText('CUTERA DHA Karachi');
    await userEvent.hover(row);
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();

    await userEvent.unhover(row);
    await waitFor(() =>
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument(),
    );
  });
});
