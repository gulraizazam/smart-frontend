import type { ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PatientAppointmentsTable } from './patient-appointments-table';

// Keep ApiError real (the component does `err instanceof ApiError`);
// stub only the network surface.
const postMock = vi.fn();
vi.mock('@/lib/api', async (importActual) => {
  const actual = await importActual<typeof import('@/lib/api')>();
  return { ...actual, api: { ...actual.api, post: (...a: unknown[]) => postMock(...a) } };
});

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => {
  postMock.mockReset();
});

describe('PatientAppointmentsTable', () => {
  // Regression: a failed datatable fetch used to fall through to the
  // "No treatments recorded" empty state, so a broken load looked
  // identical to a patient with genuinely no treatments — "treatments
  // aren't loading" with zero signal and no retry.
  it('shows an explicit error + retry when the fetch fails (not the empty hint)', async () => {
    const { ApiError } = await import('@/lib/api');
    // 4xx keeps its message; 5xx is redacted by ApiError to a safe
    // generic string. Use a 503 to assert the redacted copy reaches UI.
    postMock.mockRejectedValue(new ApiError('boom', 503, []));

    render(
      wrap(
        <PatientAppointmentsTable
          patientId={48}
          endpoint="treatments-datatable"
          emptyHint="No treatments recorded for this patient."
        />,
      ),
    );

    await waitFor(() =>
      expect(screen.getByText(/Couldn’t load this list\./i)).toBeInTheDocument(),
    );
    expect(
      screen.getByText(/Something went wrong on our end\. Please try again\./i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument();
    // The misleading empty hint must NOT appear on failure.
    expect(
      screen.queryByText('No treatments recorded for this patient.'),
    ).not.toBeInTheDocument();
  });

  it('shows the empty hint only on a genuine zero-row success', async () => {
    postMock.mockResolvedValue({
      data: [],
      meta: { page: 1, pages: 1, perpage: 25, total: 0 },
    });

    render(
      wrap(
        <PatientAppointmentsTable
          patientId={48}
          endpoint="treatments-datatable"
          emptyHint="No treatments recorded for this patient."
        />,
      ),
    );

    await waitFor(() =>
      expect(
        screen.getByText('No treatments recorded for this patient.'),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText(/Couldn’t load this list\./i)).not.toBeInTheDocument();
  });

  it('renders rows on a successful load', async () => {
    postMock.mockResolvedValue({
      data: [
        {
          id: 365079,
          scheduled_date: 'Sat Jan, 10 2026 12:00 AM',
          service_id: 'Scalp PRGF+',
          doctor_id: 'Dr Zahra Shehzad',
          location_id: 'CUTERA DHA Lahore',
          appointment_status_id: 'Arrived',
          invoice_id: 0,
        },
      ],
      meta: { page: 1, pages: 1, perpage: 25, total: 1 },
    });

    render(
      wrap(
        <PatientAppointmentsTable
          patientId={48}
          endpoint="treatments-datatable"
        />,
      ),
    );

    await waitFor(() =>
      expect(screen.getByText('Scalp PRGF+')).toBeInTheDocument(),
    );
    expect(screen.getByText('Dr Zahra Shehzad')).toBeInTheDocument();
  });
});
