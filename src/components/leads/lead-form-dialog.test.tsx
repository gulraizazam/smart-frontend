import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the lead-create centre scoping: the frontend trusts the backend's
 * `/api/appointments/load-locations` response, which is already scoped by
 * `ACL::getUserCentres()` on the server. Every centre returned by the API
 * must appear as a pickable option — no client-side re-filter against the
 * cached `assigned_centre_ids`, because that cache goes stale (see the demo
 * superadmin case where every centre got dropped from an ACL-clean response).
 */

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

// City 7 has two centres — both must appear because the server already
// scoped them to the current user's ACL.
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
  it('renders every centre the backend returned (no client-side re-filter)', async () => {
    await renderFormAndPickCity();

    await waitFor(() => expect(centreOptionLabels()).toContain('Allowed Centre'));
    expect(centreOptionLabels()).toContain('Other Centre');
  });

  // Regression: the demo superadmin's /api/user payload carried an
  // assigned_centre_ids that didn't intersect the ACL-scoped location list.
  // The old client-side filter emptied the dropdown even though the server
  // had returned the correct centres. Simulate that by returning a centre
  // whose id wouldn't match any cached assignment — it must still appear.
  it('does not drop centres when a stale cached assignment would exclude them', async () => {
    apiPostMock.mockImplementation((url: string) => {
      if (url === '/api/appointments/load-locations') {
        return Promise.resolve({ dropdown: { '1': 'Smart Aesthetics islampura lahore' } });
      }
      return Promise.reject(new Error(`Unexpected api.post: ${url}`));
    });

    await renderFormAndPickCity();

    await waitFor(() =>
      expect(centreOptionLabels()).toContain('Smart Aesthetics islampura lahore'),
    );
  });
});
