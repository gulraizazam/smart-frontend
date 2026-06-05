import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the Doctor Ratings list filter wiring: patient / doctor / date are sent
 * under the legacy KTDatatable `query.search` shape with `filter: 'filter'`
 * (which applies present fields and clears the rest). Absent filters are omitted.
 */

const { postMock } = vi.hoisted(() => ({ postMock: vi.fn<(...a: unknown[]) => Promise<unknown>>() }));

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, api: { ...actual.api, post: postMock } };
});

import { useFeedbacksDatatable } from './feedbacks-api';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => postMock.mockReset());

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
