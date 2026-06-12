import type { ReactNode } from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConsultationResourceCalendar } from './consultation-resource-calendar';

// Two centres → multi-location user, so the "Pick a location" empty
// state is reachable and the location <select> renders. The default
// `useDoctors` returns an empty list so the empty-state tests stay fast
// and don't trigger schedule fetches; the slot-click tests override
// that mock per-test via `mockImplementationOnce`.
const useDoctorsMock = vi.fn(() => ({ data: [] as Array<{ id: number; name: string }>, isLoading: false }));
vi.mock('@/lib/lookups', () => ({
  useLocations: () => ({
    data: [
      { id: 1, name: 'Centre One' },
      { id: 2, name: 'Centre Two' },
    ],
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

describe('ConsultationResourceCalendar — initialLocationId', () => {
  // Feature: the patient card's "New consultation" button opens the
  // calendar already scoped to the patient's last-consultation centre.
  it('seeds the centre from initialLocationId (skips the pick-a-location prompt)', () => {
    render(wrap(<ConsultationResourceCalendar onOpenEvent={() => {}} initialLocationId={2} />));

    expect(
      screen.queryByText('Pick a location to view the calendar'),
    ).not.toBeInTheDocument();
    // Centre is resolved → it falls through to the doctor empty state
    // (proves locationId was seeded, not left undefined).
    expect(
      screen.getByText('No consultant doctors at this location'),
    ).toBeInTheDocument();
  });

  it('without a seed, a multi-centre user still has to pick a location', () => {
    render(wrap(<ConsultationResourceCalendar onOpenEvent={() => {}} />));

    expect(
      screen.getByText('Pick a location to view the calendar'),
    ).toBeInTheDocument();
  });
});

describe('ConsultationResourceCalendar — unauthorized slot click', () => {
  afterEach(() => {
    // Restore the empty-doctors default so other tests don't inherit
    // the override below (`mockImplementation` is sticky across tests).
    useDoctorsMock.mockImplementation(() => ({
      data: [] as Array<{ id: number; name: string }>,
      isLoading: false,
    }));
    apiGet.mockReset();
  });


  // The page previously gated slot clicks by passing `onCreateInSlot`
  // only when the user had `consultations.create`. That made the slot
  // silently disabled — and the moment the user's local perm cache went
  // stale (admin revoked the perm in another tab), the slot stayed
  // *enabled* and the form opened and only 403'd on submit. New
  // contract: the click always fires; the parent toasts when denied.
  it('fires the parent onCreateInSlot even when canCreate is false, so the parent can toast', async () => {
    // `mockImplementation` (not Once) — useDoctors is called on every
    // render and there are several re-renders before the first slot
    // resolves; a Once mock falls back to the default after render #1.
    useDoctorsMock.mockImplementation(() => ({
      data: [{ id: 7, name: 'Dr. Test' }],
      isLoading: false,
    }));
    // Minimal schedule payload: one rota covering the full day so every
    // slot is "available", no events, no closures.
    //
    // Two fragility fixes vs the original test:
    //  1. `mockResolvedValue` (not `...Once`) — the per-doctor schedule query
    //     can be invoked across several of the calendar's re-renders; a
    //     single-use mock falls back to `undefined` on a later call and would
    //     wipe availability.
    //  2. The rota `date` is the LOCAL Y-M-D (matching the component's
    //     `todayYmd()`). The component filters rotas on `r.date === date`
    //     where `date` is local; `new Date().toISOString().slice(0,10)` is UTC
    //     and, in the early-morning local hours (e.g. PKT = UTC+5), resolves to
    //     the PREVIOUS day — dropping the only rota so no slot ever renders.
    const localToday = (() => {
      const d = new Date();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${d.getFullYear()}-${m}-${day}`;
    })();
    apiGet.mockResolvedValue({
      status: 1,
      events: [],
      rotas: [
        {
          external_id: 7,
          doctor_rotas: [
            {
              date: localToday,
              active: 1,
              start_time: '10:00',
              end_time: '22:00',
            },
          ],
        },
      ],
      start_time: '10:00',
      end_time: '22:00',
      closures: [],
      time_offs: [],
      working_days: null,
      working_day_exceptions: [],
    });

    const onCreate = vi.fn();
    await act(async () => {
      render(
        wrap(
          <ConsultationResourceCalendar
            onOpenEvent={() => {}}
            initialLocationId={1}
            onCreateInSlot={onCreate}
            canCreate={false}
          />,
        ),
      );
    });

    // Find the first slot button by its aria-label suffix — when
    // canCreate is false the label is annotated "(no permission)".
    // The calendar window starts at 11 AM, so even though the rota opens at
    // 10:00 the first rendered slot is 11:00 — this pins the window clamp.
    const slot = await screen.findByLabelText(/Create consultation at 11:00 AM \(no permission\)/);
    expect(slot).toBeEnabled();
    // The 10:00 slot is before the window and must not render.
    expect(screen.queryByLabelText(/Create consultation at 10:00 AM/)).toBeNull();
    await userEvent.click(slot);
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ locationId: 1, doctorId: 7, time: '11:00' }),
    );
  });
});
