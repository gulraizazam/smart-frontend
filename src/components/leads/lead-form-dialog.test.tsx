import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the lead-create centre scoping. The lead LIST only shows leads whose
 * location_id is in the user's assigned-centre set (backend
 * ResourceScopeResolver / `forBranches`). So the New Lead form's Centre
 * dropdown must offer the SAME set — otherwise a restricted user picks a
 * centre they aren't assigned to, the lead saves ("Lead created."), and then
 * never appears in their (correctly scoped) list. Reproduced against real
 * data: leads created at out-of-scope centres were invisible to their creator.
 *
 *   - restricted user (assigned subset) → only assigned centres are pickable
 *   - company-wide user (assigned ids = null) → every centre is pickable
 */

const assignedCentresMock = vi.fn();
vi.mock('@/lib/use-assigned-centres', () => ({
  useAssignedCentres: () => assignedCentresMock(),
}));

const apiGetMock = vi.fn();
const apiPostMock = vi.fn();
const apiPutMock = vi.fn();
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string, opts?: unknown) => apiGetMock(url, opts),
    post: (url: string, body: unknown) => apiPostMock(url, body),
    put: (url: string, body: unknown) => apiPutMock(url, body),
  },
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { LeadFormDialog } from './lead-form-dialog';

// /api/leads/create envelope.data — one city, one service/source/status so
// the form mounts; centres come from the cascading load-locations call.
const CREATE_FORM = {
  cities: { '7': 'Lahore' },
  Services: { '3': 'Laser' },
  lead_sources: { '2': 'Walk-in' },
  lead_statuses: { '1': 'Open' },
  employees: {},
  gender: { '1': 'Male', '2': 'Female' },
};

const STATUS_FLAGS = [{ value: 1, text: 'Open' }];

// City 7 has two centres: 54 (assigned to the test user) and 99 (not).
const CITY_7_CENTRES = { dropdown: { '54': 'Allowed Centre', '99': 'Other Centre' } };

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  apiGetMock.mockReset();
  apiPostMock.mockReset();
  apiPutMock.mockReset();
  assignedCentresMock.mockReset();

  apiGetMock.mockImplementation((url: string) => {
    if (url === '/api/leads/create') return Promise.resolve(CREATE_FORM);
    if (url === '/api/leads/lead_statuses') return Promise.resolve(STATUS_FLAGS);
    return Promise.reject(new Error(`Unexpected api.get: ${url}`));
  });
  apiPostMock.mockImplementation((url: string) => {
    if (url === '/api/appointments/load-locations') return Promise.resolve(CITY_7_CENTRES);
    return Promise.reject(new Error(`Unexpected api.post: ${url}`));
  });
});

afterEach(() => vi.clearAllMocks());

// The styled <Select> forwards every prop onto a hidden native <select> that
// is the form's source of truth — so we drive the city pick via fireEvent on
// it (RHF reads `e.target.value`) and read the resulting centre <option> set
// off the location_id select. The dialog portals to document.body, so query
// the document rather than the render container.
async function renderFormAndPickCity(): Promise<void> {
  render(wrap(<LeadFormDialog mode="create" open onOpenChange={() => {}} />));

  const citySelect = await waitFor(() => {
    const el = document.querySelector<HTMLSelectElement>('select[name="city_id"]');
    if (!el) throw new Error('city select not mounted yet');
    return el;
  });
  fireEvent.change(citySelect, { target: { value: '7' } });
}

function centreOptionLabels(): string[] {
  const sel = document.querySelector<HTMLSelectElement>('select[name="location_id"]');
  return sel ? Array.from(sel.options).map((o) => o.textContent ?? '') : [];
}

describe('LeadFormDialog — centre scoping', () => {
  it('offers only the user’s assigned centres to a restricted user', async () => {
    assignedCentresMock.mockReturnValue({
      ids: [54],
      singleCentreId: 54,
      isSingleCentre: true,
    });

    await renderFormAndPickCity();

    // Assigned centre is pickable; the out-of-scope one is filtered out.
    await waitFor(() => expect(centreOptionLabels()).toContain('Allowed Centre'));
    expect(centreOptionLabels()).not.toContain('Other Centre');
  });

  it('offers every centre to a company-wide (null) user', async () => {
    assignedCentresMock.mockReturnValue({
      ids: null,
      singleCentreId: null,
      isSingleCentre: false,
    });

    await renderFormAndPickCity();

    await waitFor(() => expect(centreOptionLabels()).toContain('Allowed Centre'));
    expect(centreOptionLabels()).toContain('Other Centre');
  });
});
