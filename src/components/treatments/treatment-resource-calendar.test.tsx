import type { ReactNode } from 'react';
import { act, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TreatmentResourceCalendar } from './treatment-resource-calendar';

// Single doctor so an event column renders. The schedule fetch is mocked
// per-test via `apiGet`.
const useDoctorsMock = vi.fn(() => ({ data: [{ id: 7, name: 'Dr. Test' }], isLoading: false }));
vi.mock('@/lib/lookups', () => ({
  useLocations: () => ({
    data: [{ id: 1, name: 'Centre One' }, { id: 2, name: 'Centre Two' }],
    isLoading: false,
  }),
  useDoctors: (...args: unknown[]) => useDoctorsMock(...(args as [])),
}));
const apiGet = vi.fn();
vi.mock('@/lib/api', () => ({ api: { get: (...args: unknown[]) => apiGet(...args), post: vi.fn() } }));
vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

/** Local Y-M-D — the component filters rotas/events on its local `todayYmd()`. */
function localToday(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

describe('TreatmentResourceCalendar — drag-drop reschedule is blocked', () => {
  afterEach(() => apiGet.mockReset());

  it('renders treatment event cards as NOT draggable even when canReschedule is true', async () => {
    const today = localToday();
    apiGet.mockResolvedValue({
      status: 1,
      events: [
        { id: 415528, patient: 'Gulraiz New', start: `${today} 14:00`, end: `${today} 14:30` },
      ],
      rotas: [
        {
          external_id: 7,
          doctor_rotas: [{ date: today, active: 1, start_time: '10:00', end_time: '22:00' }],
        },
      ],
      start_time: '10:00',
      end_time: '22:00',
      closures: [],
      time_offs: [],
      working_days: null,
      working_day_exceptions: [],
    });

    await act(async () => {
      render(
        wrap(
          <TreatmentResourceCalendar
            onOpenEvent={() => {}}
            initialLocationId={1}
            canReschedule
          />,
        ),
      );
    });

    const card = await screen.findByText('Gulraiz New');
    const button = card.closest('button');
    expect(button).not.toBeNull();
    // Treatments disallow drag-drop reschedule (consultations keep it).
    expect((button as HTMLButtonElement).draggable).toBe(false);
  });
});
