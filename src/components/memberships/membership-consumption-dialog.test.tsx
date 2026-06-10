import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { MembershipConsumptionDialog } from './membership-consumption-dialog';

/**
 * Pins the membership consumption dialog: it reads the consumption payload and
 * lists each discounted service with a consumed/not-consumed badge + the
 * benefit, plus the totals summary; and shows an empty state when nothing was
 * applied. The api is mocked so this stays a unit test.
 */

const apiGet = vi.fn();
vi.mock('@/lib/api', () => ({
  api: { get: (...args: unknown[]) => apiGet(...args) },
}));

function withQueryClient(children: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe('MembershipConsumptionDialog', () => {
  beforeEach(() => {
    apiGet.mockReset();
  });

  it('lists discounted services with totals and consumed status', async () => {
    apiGet.mockResolvedValueOnce({
      membership_code: 'GOLD-001',
      membership_type: 'Gold Membership',
      patient_name: 'Jane Doe',
      total_services: 2,
      total_discount_saved: 2598.25,
      services: [
        {
          // Percentage discount: raw value is the PERCENT (35); the money saved
          // is 2,098.25 — the row must show the money, not "Rs 35".
          service_name: 'Laser Facial',
          service_price: 5995,
          discount_amount: 35,
          discount_saved: 2098.25,
          discount_type: 'Percentage',
          net_amount: 3896.75,
          plan_id: 42,
          plan_date: 'Jun 09, 2026',
          is_consumed: true,
          consumed_at: '09/06/26',
        },
        {
          service_name: 'Hydrafacial',
          service_price: 2000,
          discount_amount: 500,
          discount_saved: 500,
          discount_type: 'Fixed',
          net_amount: 1500,
          plan_id: 43,
          plan_date: 'Jun 10, 2026',
          is_consumed: false,
          consumed_at: null,
        },
      ],
    });

    render(
      withQueryClient(
        <MembershipConsumptionDialog membershipId={7} onClose={() => {}} />,
      ),
    );

    expect(await screen.findByText('Laser Facial')).toBeInTheDocument();
    expect(screen.getByText('Hydrafacial')).toBeInTheDocument();
    expect(screen.getByText('Consumed')).toBeInTheDocument();
    expect(screen.getByText('Not consumed')).toBeInTheDocument();
    // The row shows the MONEY saved (2,098.25), not the raw percent (35).
    expect(screen.getAllByText(/2,098/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Rs\s*35\b/)).toBeNull();
    // Header reflects the loaded code/type.
    expect(screen.getByText(/Benefits used on GOLD-001/)).toBeInTheDocument();
    expect(screen.queryByText(/No membership discount/)).toBeNull();
  });

  it('shows the empty state when nothing has been applied', async () => {
    apiGet.mockResolvedValueOnce({
      membership_code: 'GOLD-002',
      membership_type: 'Gold Membership',
      patient_name: 'John Roe',
      total_services: 0,
      total_discount_saved: 0,
      services: [],
    });

    render(
      withQueryClient(
        <MembershipConsumptionDialog membershipId={8} onClose={() => {}} />,
      ),
    );

    expect(
      await screen.findByText(/No membership discount has been applied/),
    ).toBeInTheDocument();
  });
});
