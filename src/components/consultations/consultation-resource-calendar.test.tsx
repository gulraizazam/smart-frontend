import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { ConsultationResourceCalendar } from './consultation-resource-calendar';

// Two centres → multi-location user, so the "Pick a location" empty
// state is reachable and the location <select> renders. No doctors, so
// the grid short-circuits to a light empty state (keeps the test fast
// and free of schedule fetches).
vi.mock('@/lib/lookups', () => ({
  useLocations: () => ({
    data: [
      { id: 1, name: 'Centre One' },
      { id: 2, name: 'Centre Two' },
    ],
    isLoading: false,
  }),
  useDoctors: () => ({ data: [], isLoading: false }),
}));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));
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
