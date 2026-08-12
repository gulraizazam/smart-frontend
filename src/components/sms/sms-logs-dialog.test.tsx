import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { SmsLogsDialog } from './sms-logs-dialog';

/**
 * Pins the SMS history table: it must read the server's `{ SMSLogs: [...] }`
 * shape (the bug that showed "No SMS activity yet"), render the crm2 columns
 * with mapped labels (Sent = Yes, Type = 1st SMS), and expand the truncated
 * message body on click.
 */

const LONG_BODY =
  'Dear Rizwan, your appointment at the clinic with Dr Hira Nazir is confirmed.\n\nDate: Saturday, May 30, 2026\nTime: 05:00 PM';

const apiGet = vi.fn();
vi.mock('@/lib/api', () => ({
  api: { get: (...args: unknown[]) => apiGet(...args) },
}));

function withQueryClient(children: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe('SmsLogsDialog', () => {
  it('renders rows from the SMSLogs envelope with mapped labels and expands on click', async () => {
    apiGet.mockResolvedValueOnce({
      SMSLogs: [
        {
          id: 1,
          to: '+923004911075',
          text: LONG_BODY,
          status: 1,
          log_type: 'sms',
          is_refund: null,
          created_at: '2026-05-30 11:58:00',
        },
      ],
      sms_statuses: { 1: 'Sent' },
    });

    render(
      withQueryClient(
        <SmsLogsDialog id={42} scope="consultations" subject="consultation" onOpenChange={() => {}} />,
      ),
    );

    // Phone + mapped Sent/Type columns appear (proves the SMSLogs shape is read).
    expect(await screen.findByText('+923004911075')).toBeInTheDocument();
    expect(screen.getByText('Yes')).toBeInTheDocument();
    expect(screen.getByText('1st SMS')).toBeInTheDocument();
    expect(screen.queryByText('No SMS activity yet.')).toBeNull();

    // Collapsed: single-line preview (no embedded newline rendered yet).
    const toggle = screen.getByRole('button', { name: /Dear Rizwan/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(toggle);

    await waitFor(() => expect(toggle).toHaveAttribute('aria-expanded', 'true'));
    // Expanded: full body present, including the date line from the message.
    expect(screen.getByRole('button', { name: /Time: 05:00 PM/ })).toBeInTheDocument();
  });

  it('shows the empty state when there are no logs', async () => {
    apiGet.mockResolvedValueOnce({ SMSLogs: [], sms_statuses: {} });

    render(
      withQueryClient(
        <SmsLogsDialog id={7} scope="treatments" subject="treatment" onOpenChange={() => {}} />,
      ),
    );

    expect(await screen.findByText('No SMS activity yet.')).toBeInTheDocument();
  });
});
