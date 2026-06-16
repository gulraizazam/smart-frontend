import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the Doctor Ratings list filter wiring: patient / doctor / date are sent
 * under the legacy KTDatatable `query.search` shape with `filter: 'filter'`
 * (which applies present fields and clears the rest). Absent filters are omitted.
 *
 * Also pins the create/update request bodies: crm3 sends the rating only — the
 * comment field was removed (it went unused across every recorded feedback).
 */

const { postMock, putMock } = vi.hoisted(() => ({
  postMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  putMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
}));

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, api: { ...actual.api, post: postMock, put: putMock } };
});

import { useFeedbacksDatatable, useStoreFeedback, useUpdateFeedback } from './feedbacks-api';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => {
  postMock.mockReset();
  putMock.mockReset();
});

describe('useFeedbacksDatatable', () => {
  it('sends active patient/doctor/date filters under query.search', async () => {
    postMock.mockResolvedValue({ data: [], meta: { total: 0 } });

    renderHook(
      () =>
        useFeedbacksDatatable({
          page: 1,
          perpage: 25,
          patientId: 7,
          doctorId: 3,
          locationId: 5,
          createdAt: '2026-05-01 - 2026-06-01',
        }),
      { wrapper },
    );

    await waitFor(() => expect(postMock).toHaveBeenCalled());
    expect(postMock).toHaveBeenCalledWith(
      '/api/feedbacks/datatable',
      {
        pagination: { page: 1, perpage: 25 },
        query: {
          search: {
            filter: 'filter',
            patient_id: 7,
            doctor_id: 3,
            location_id: 5,
            created_at: '2026-05-01 - 2026-06-01',
          },
        },
      },
      { raw: true },
    );
  });

  it('omits filters that are not set', async () => {
    postMock.mockResolvedValue({ data: [], meta: { total: 0 } });

    renderHook(() => useFeedbacksDatatable({ page: 1, perpage: 25 }), { wrapper });

    await waitFor(() => expect(postMock).toHaveBeenCalled());
    expect(postMock).toHaveBeenCalledWith(
      '/api/feedbacks/datatable',
      { pagination: { page: 1, perpage: 25 }, query: { search: { filter: 'filter' } } },
      { raw: true },
    );
  });
});

describe('useStoreFeedback', () => {
  it('POSTs the treatment + rating only (no comment)', async () => {
    postMock.mockResolvedValue({});

    const { result } = renderHook(() => useStoreFeedback(), { wrapper });
    result.current.mutate({ treatment: 555, rating: 8 });

    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith('/api/feedbacks', { treatment: 555, rating: 8 }),
    );
  });
});

describe('useUpdateFeedback', () => {
  it('PUTs the rating only (no comment)', async () => {
    putMock.mockResolvedValue({});

    const { result } = renderHook(() => useUpdateFeedback(), { wrapper });
    result.current.mutate({ id: 42, rating: 9 });

    await waitFor(() => expect(putMock).toHaveBeenCalledWith('/api/feedbacks/42', { rating: 9 }));
  });
});
