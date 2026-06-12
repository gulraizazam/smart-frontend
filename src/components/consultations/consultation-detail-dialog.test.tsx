import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';

/**
 * Pins that the consultation detail dialog surfaces the three audit-user
 * names — Created By, Updated By, Rescheduled By — from the
 * GET /api/consultancy/{id} payload. The backend already eager-loads and
 * serialises these relations; this guards the SPA rendering them.
 */

vi.mock('@/lib/consultations-api', () => ({
  consultationsApi: { show: vi.fn() },
}));

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn().mockResolvedValue([]), post: vi.fn() },
  ApiError: class ApiError extends Error {},
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { ConsultationDetailDialog } from './consultation-detail-dialog';
import { consultationsApi } from '@/lib/consultations-api';

const show = consultationsApi.show as ReturnType<typeof vi.fn>;

const CONSULTATION = {
  id: 100,
  name: 'Jane Doe',
  patient_id: 5,
  lead_id: null,
  consultancy_type: 'in_person',
  consultancy_type_label: 'In person',
  scheduled_date: null,
  scheduled_time: null,
  scheduled_at: null,
  arrived_at: null,
  converted_at: null,
  created_at: '2026-01-10 09:00:00',
  updated_at: '2026-01-11 09:00:00',
  patient: { id: 5, name: 'Jane Doe' },
  created_by: { id: 1, name: 'Alice Creator' },
  updated_by: { id: 2, name: 'Bob Editor' },
  rescheduled_by: { id: 3, name: 'Carol Rescheduler' },
};

function wrap(children: ReactNode, qc: QueryClient) {
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('ConsultationDetailDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows created-by, updated-by and rescheduled-by names', async () => {
    show.mockResolvedValue(CONSULTATION);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(wrap(<ConsultationDetailDialog id={100} onOpenChange={() => {}} />, qc));

    expect(await screen.findByText('Alice Creator')).toBeInTheDocument();
    expect(screen.getByText('Bob Editor')).toBeInTheDocument();
    expect(screen.getByText('Carol Rescheduler')).toBeInTheDocument();

    // Labels are present so the values are unambiguous in the grid.
    expect(screen.getByText('Created By')).toBeInTheDocument();
    expect(screen.getByText('Updated By')).toBeInTheDocument();
    expect(screen.getByText('Rescheduled By')).toBeInTheDocument();
  });

  it('falls back to an em-dash when an audit user is missing', async () => {
    show.mockResolvedValue({
      ...CONSULTATION,
      updated_by: null,
      rescheduled_by: null,
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(wrap(<ConsultationDetailDialog id={100} onOpenChange={() => {}} />, qc));

    // Created By still resolves; the two missing ones render as '—'.
    await screen.findByText('Alice Creator');
    await waitFor(() => {
      expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);
    });
  });
});
