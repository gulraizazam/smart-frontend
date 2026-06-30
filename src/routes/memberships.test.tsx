import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { MembershipDatatableQuery } from '@/lib/memberships-api';

/**
 * Pins the new "Consumption history" row action on the Memberships list: it
 * shows for an assigned card only when the user holds `memberships.detail.view`
 * (the same gate the backend endpoint enforces), and is hidden otherwise.
 */

const { mockHas, rowState, lastQuery, lastSoldByLocation } = vi.hoisted(() => ({
  mockHas: vi.fn<(g: string) => boolean>(),
  rowState: { isReferral: false },
  lastQuery: { value: null as unknown },
  lastSoldByLocation: { value: undefined as number | null | undefined },
}));

vi.mock('@/lib/permissions', () => ({
  usePermissions: () => ({ has: mockHas, hasAny: () => false, list: [], isSuperAdmin: false }),
}));

const membershipRow = {
  id: 1,
  code: 'GOLD-001',
  active: true,
  start_date: '2026-01-01',
  end_date: '2026-12-31',
  membership_type_id: 'Gold Membership',
  membership_type_id_raw: 5,
  is_student_membership: false,
  patient: 'Jane Doe',
  patient_id: 99,
  patient_phone: '+923001234567',
  is_referral: false,
  assigned_at: '2026-01-01',
  created_at: '2026-01-01',
};

vi.mock('@/lib/memberships-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/memberships-api')>('@/lib/memberships-api');
  return {
    ...actual,
    useMembershipsDatatable: (q: MembershipDatatableQuery) => {
      lastQuery.value = q;
      return {
        data: {
          data: [{ ...membershipRow, is_referral: rowState.isReferral }],
          meta: { total: 1, page: 1 },
          permissions: {},
          filter_values: {
            membershipType: {},
            locations: { '3': 'Lahore Clinic' },
          },
        },
        isLoading: false,
        isFetching: false,
      };
    },
    // Sold-by options come from this endpoint, re-fetched per location.
    useSoldByUsers: (locationId?: number | null) => {
      lastSoldByLocation.value = locationId;
      return { data: { users: { '7': 'Dr. Smith' } }, isLoading: false };
    },
  };
});

// Child dialogs fetch their own data on open — stub them to keep this a unit test.
vi.mock('@/components/memberships/membership-form-dialog', () => ({ MembershipFormDialog: () => null }));
vi.mock('@/components/memberships/membership-bulk-codes-dialog', () => ({ MembershipBulkCodesDialog: () => null }));
vi.mock('@/components/memberships/membership-consumption-dialog', () => ({ MembershipConsumptionDialog: () => null }));

import MembershipsPage from './memberships';

function renderPage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <MembershipsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function grant(...gates: string[]) {
  const set = new Set(gates);
  mockHas.mockImplementation((g: string) => set.has(g));
}

afterEach(() => {
  mockHas.mockReset();
  rowState.isReferral = false;
  lastQuery.value = null;
  lastSoldByLocation.value = undefined;
});

describe('MembershipsPage — consumption action gating', () => {
  it('shows the Consumption history action for an assigned card with memberships.detail.view', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    grant('memberships.list.view', 'memberships.detail.view');
    renderPage();
    expect(screen.getAllByText('GOLD-001').length).toBeGreaterThan(0);
    // Row actions live in a kebab menu — open it to reveal the gated action.
    await user.click(screen.getByRole('button', { name: 'Actions for GOLD-001' }));
    expect(await screen.findByRole('menuitem', { name: 'Consumption history' })).toBeInTheDocument();
  });

  it('hides the Consumption history action without memberships.detail.view', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    grant('memberships.list.view'); // view list, but not detail
    renderPage();
    expect(screen.getAllByText('GOLD-001').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Actions for GOLD-001' }));
    expect(screen.queryByRole('menuitem', { name: 'Consumption history' })).toBeNull();
  });

  it('shows the patient name with a copyable C-id and phone alongside it', () => {
    grant('memberships.list.view');
    renderPage();
    expect(screen.getByText('Jane Doe')).toBeInTheDocument();
    // C-id is rendered as a click-to-copy button.
    expect(screen.getByRole('button', { name: /Copy patient id C-99/ })).toBeInTheDocument();
    // Phone shows next to it, also click-to-copy.
    expect(screen.getByRole('button', { name: /Copy phone number/ })).toBeInTheDocument();
    expect(screen.getAllByText('+923001234567').length).toBeGreaterThan(0);
  });

  it('shows a Ref badge for referral patients', () => {
    rowState.isReferral = true;
    grant('memberships.list.view');
    renderPage();
    expect(screen.getByText('Ref')).toBeInTheDocument();
  });

  it('does not show a Ref badge for a non-referral patient', () => {
    grant('memberships.list.view');
    renderPage();
    expect(screen.queryByText('Ref')).toBeNull();
  });
});

/** Reveal a secondary filter via the "+ Add filter" dropdown. */
async function addFilter(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(screen.getByRole('button', { name: /Add filter/ }));
  await user.click(await screen.findByRole('menuitem', { name: label }));
}

/**
 * Filter shelf layout: only Search + the two primary pills (Status, Type)
 * show by default; Assignment, Location, Sold by, Assigned at live behind
 * "+ Add filter" and are removable from their own pill.
 */
describe('MembershipsPage — add-filter shelf', () => {
  it('shows only Status and Type pills by default, the rest behind "+ Add filter"', () => {
    grant('memberships.list.view');
    renderPage();
    expect(screen.getByRole('button', { name: /^Status$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Type$/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Assignment$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Location$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Sold by$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Assigned at$/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Add filter/ })).toBeInTheDocument();
  });

  it('reveals a secondary filter when picked from the dropdown', async () => {
    const user = userEvent.setup();
    grant('memberships.list.view');
    renderPage();

    await addFilter(user, 'Location');
    expect(screen.getByRole('button', { name: /^Location$/ })).toBeInTheDocument();
  });

  it('removes a revealed-but-empty secondary filter from the shelf', async () => {
    const user = userEvent.setup();
    grant('memberships.list.view');
    renderPage();

    await addFilter(user, 'Location');
    await user.click(screen.getByRole('button', { name: 'Remove Location filter' }));
    expect(screen.queryByRole('button', { name: /^Location$/ })).toBeNull();
  });
});

/**
 * Location + Sold-by (doctor) filters. The backend already resolves
 * `location_id` (via the patient's appointments) and `sold_by` (via
 * package_services.sold_by) — the list just needs to surface the two
 * dropdowns and pass the selected ids into the datatable query.
 */
describe('MembershipsPage — location + sold-by filters', () => {
  it('passes the chosen location into the datatable query as location_id', async () => {
    const user = userEvent.setup();
    grant('memberships.list.view');
    renderPage();

    await addFilter(user, 'Location');
    await user.click(screen.getByRole('button', { name: /^Location$/ }));
    await user.click(screen.getByRole('option', { name: 'Lahore Clinic' }));

    expect((lastQuery.value as MembershipDatatableQuery).location_id).toBe(3);
  });

  it('passes the chosen doctor into the datatable query as sold_by', async () => {
    const user = userEvent.setup();
    grant('memberships.list.view');
    renderPage();

    await addFilter(user, 'Sold by');
    await user.click(screen.getByRole('button', { name: /^Sold by$/ }));
    await user.click(screen.getByRole('option', { name: 'Dr. Smith' }));

    expect((lastQuery.value as MembershipDatatableQuery).sold_by).toBe(7);
  });

  it('fetches sold-by users for the chosen location (doctors + FDM of that centre)', async () => {
    const user = userEvent.setup();
    grant('memberships.list.view');
    renderPage();

    // No location yet → the sold-by list is fetched unscoped.
    expect(lastSoldByLocation.value).toBeNull();

    await addFilter(user, 'Location');
    await user.click(screen.getByRole('button', { name: /^Location$/ }));
    await user.click(screen.getByRole('option', { name: 'Lahore Clinic' }));

    // Selecting a location re-fetches the sold-by list scoped to that centre.
    expect(lastSoldByLocation.value).toBe(3);
  });

  it('clears a chosen doctor when the location changes', async () => {
    const user = userEvent.setup();
    grant('memberships.list.view');
    renderPage();

    await addFilter(user, 'Sold by');
    await user.click(screen.getByRole('button', { name: /^Sold by$/ }));
    await user.click(screen.getByRole('option', { name: 'Dr. Smith' }));
    expect((lastQuery.value as MembershipDatatableQuery).sold_by).toBe(7);

    await addFilter(user, 'Location');
    await user.click(screen.getByRole('button', { name: /^Location$/ }));
    await user.click(screen.getByRole('option', { name: 'Lahore Clinic' }));

    expect((lastQuery.value as MembershipDatatableQuery).sold_by).toBeUndefined();
  });
});

/**
 * "Assigned at" date-range filter. The backend datatable already parses an
 * `assigned_at` "<from> - <to>" string (strtotime, so ISO works); the list
 * just needs to surface the shared DateRangePicker and forward the picked
 * range. Days are chosen inside the current month so the calendar view
 * (which anchors to today) doesn't shift between the two clicks.
 */
describe('MembershipsPage — assigned-at date range filter', () => {
  // Current month prefix "YYYY-MM" — the picker opens on today's month, so
  // any day 1–28 of it is on screen and clickable by its ISO aria-label.
  const ym = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  })();

  it('forwards a completed range into the query as the "<from> - <to>" assigned_at string', async () => {
    const user = userEvent.setup();
    grant('memberships.list.view');
    renderPage();

    await addFilter(user, 'Assigned at');
    await user.click(screen.getByRole('button', { name: /^Assigned at$/ }));
    await user.click(screen.getByRole('button', { name: `${ym}-10` }));
    await user.click(screen.getByRole('button', { name: `${ym}-20` }));

    expect((lastQuery.value as MembershipDatatableQuery).assigned_at).toBe(`${ym}-10 - ${ym}-20`);
  });

  it('does not send assigned_at until both ends of the range are picked', async () => {
    const user = userEvent.setup();
    grant('memberships.list.view');
    renderPage();

    await addFilter(user, 'Assigned at');
    await user.click(screen.getByRole('button', { name: /^Assigned at$/ }));
    await user.click(screen.getByRole('button', { name: `${ym}-15` })); // start only

    expect((lastQuery.value as MembershipDatatableQuery).assigned_at).toBeUndefined();
  });
});
