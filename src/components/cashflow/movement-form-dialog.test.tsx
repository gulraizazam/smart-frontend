import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * Pins the conditional-field matrix on MovementFormDialog. The unified
 * Movements form must show the right fields for each (source, dest)
 * combination — otherwise users get a 422 from the backend or, worse,
 * mis-routed payloads that mutate the wrong table.
 *
 * Matrix:
 *   pool→pool:   date + method + attachment_url (all required)
 *   pool→staff:  description only
 *   staff→pool:  description only
 *   staff→staff: locked with "coming soon" notice; submit button disabled
 */

const {
  fetchMovementsFormDataMock,
  createMovementMock,
} = vi.hoisted(() => ({
  fetchMovementsFormDataMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  createMovementMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(() => Promise.resolve({})),
}));

vi.mock('@/lib/cashflow-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/cashflow-api')>(
    '@/lib/cashflow-api',
  );
  return {
    ...actual,
    fetchMovementsFormData: fetchMovementsFormDataMock,
    createMovement: createMovementMock,
  };
});

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { MovementFormDialog } from './movement-form-dialog';

const FORM_DATA = {
  pools: [
    { id: 1, name: 'HQ Cash', type: 'head_office_cash' as const, location_id: null },
    { id: 2, name: 'Branch Cash', type: 'branch_cash' as const, location_id: 5 },
  ],
  eligible_staff: [
    { id: 19, name: 'Asma' },
    { id: 23, name: 'Hassan' },
  ],
};

function wrap(children: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => {
  fetchMovementsFormDataMock.mockReset();
  createMovementMock.mockReset();
  createMovementMock.mockImplementation(() => Promise.resolve({}));
});

async function openDialogAndWait(): Promise<void> {
  fetchMovementsFormDataMock.mockResolvedValue(FORM_DATA);
  render(wrap(<MovementFormDialog open onOpenChange={() => {}} />));
  // Wait for the form-data query to resolve — the body swaps from <Skeleton>
  // to the real form, at which point the source/dest labels appear.
  await screen.findByText(/From \(source\)/i);
}

/**
 * The Cash Movements dialog uses our custom <Select> shell, which puts the
 * real native <select> behind `aria-hidden` (the visible UI is a button +
 * popover). The `<label for="…">` on FormField points at the React
 * <Controller> wrapper, not the inner native select, so RTL's
 * getByLabelText can't reach it. We resolve selects by their position in
 * DOM order — Source is always the first <select> in the form, Dest the
 * second, Method the third (when the pool→pool combo activates it).
 *
 * Inputs (Date / Amount / Notes / Attachment URL) DO get the id, so
 * walking the `<label for>` link works for them.
 */
function inputByLabelText(labelText: RegExp): HTMLInputElement {
  const label = screen.getByText(labelText).closest('label');
  if (!label) throw new Error(`No <label> found for "${labelText}"`);
  const forId = label.getAttribute('for');
  if (!forId) throw new Error(`<label> has no for attribute for "${labelText}"`);
  const el = document.getElementById(forId);
  if (!(el instanceof HTMLInputElement)) {
    throw new Error(`Element with id "${forId}" is not an <input> (got ${el?.tagName ?? 'null'})`);
  }
  return el;
}

function allSelects(): HTMLSelectElement[] {
  return Array.from(document.querySelectorAll<HTMLSelectElement>('select'));
}

async function selectWallets(user: ReturnType<typeof userEvent.setup>, sourceVal: string, destVal: string): Promise<void> {
  const [sourceSelect, destSelect] = allSelects();
  await user.selectOptions(sourceSelect, sourceVal);
  await user.selectOptions(destSelect, destVal);
}

async function selectMethod(user: ReturnType<typeof userEvent.setup>, methodVal: string): Promise<void> {
  // Source (0), Dest (1), Method (2) — Method only renders for pool→pool.
  const selects = allSelects();
  const method = selects[2];
  if (!method) throw new Error('Method select not in DOM — combo not pool→pool?');
  await user.selectOptions(method, methodVal);
}

describe('MovementFormDialog — conditional field matrix', () => {
  it('pool → pool shows date, method, attachment (required) + amount + notes', async () => {
    const user = userEvent.setup();
    await openDialogAndWait();
    await selectWallets(user, 'pool:1', 'pool:2');

    expect(screen.getByText(/^Date/)).toBeInTheDocument();
    expect(screen.getByText(/^Method/)).toBeInTheDocument();
    expect(screen.getByText(/^Attachment URL/)).toBeInTheDocument();
    expect(screen.getByText(/^Reference no/)).toBeInTheDocument();
    expect(screen.getByText(/^Amount/)).toBeInTheDocument();
    expect(screen.getByText(/^Notes/)).toBeInTheDocument();
  });

  it('pool → staff hides date/method/attachment and shows the today-only notice', async () => {
    const user = userEvent.setup();
    await openDialogAndWait();
    await selectWallets(user, 'pool:1', 'staff:19');

    expect(screen.queryByText(/^Date/)).toBeNull();
    expect(screen.queryByText(/^Method/)).toBeNull();
    expect(screen.queryByText(/^Attachment URL/)).toBeNull();
    expect(screen.queryByText(/^Reference no/)).toBeNull();
    expect(screen.getByText(/^Amount/)).toBeInTheDocument();
    expect(screen.getByText(/Today only\./i)).toBeInTheDocument();
    expect(screen.getByText(/cumulative advance threshold/i)).toBeInTheDocument();
  });

  it('staff → pool shows the outstanding-cap notice instead of the threshold note', async () => {
    const user = userEvent.setup();
    await openDialogAndWait();
    await selectWallets(user, 'staff:19', 'pool:1');

    expect(screen.queryByText(/^Date/)).toBeNull();
    expect(screen.queryByText(/^Method/)).toBeNull();
    expect(screen.getByText(/^Amount/)).toBeInTheDocument();
    expect(screen.getByText(/Capped at the staff member's outstanding balance\./i)).toBeInTheDocument();
  });

  it('staff → staff enables the form and ships a staff_transfer payload on submit', async () => {
    const user = userEvent.setup();
    await openDialogAndWait();
    await selectWallets(user, 'staff:19', 'staff:23');

    // Hero copy now explains the peer-handover semantics.
    expect(screen.getByText(/Peer handover between two staff members/i)).toBeInTheDocument();
    // Submit is enabled (Phase B).
    const submit = screen.getByRole('button', { name: /Submit movement/i });
    expect(submit).not.toBeDisabled();

    await user.clear(inputByLabelText(/^Amount/));
    await user.type(inputByLabelText(/^Amount/), '300');
    await user.click(submit);

    await waitFor(() => {
      expect(createMovementMock).toHaveBeenCalledTimes(1);
    });
    const payload = createMovementMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload).toMatchObject({
      source_type: 'staff',
      source_id: 19,
      dest_type: 'staff',
      dest_id: 23,
      amount: 300,
    });
    // No transfer/pool-only fields for a peer handover.
    expect(payload.transfer_date).toBeUndefined();
    expect(payload.method).toBeUndefined();
    expect(payload.attachment_url).toBeUndefined();
  });

  it('submitting a valid pool→staff payload calls createMovement with the right shape', async () => {
    const user = userEvent.setup();
    await openDialogAndWait();
    await selectWallets(user, 'pool:1', 'staff:19');

    const amount = inputByLabelText(/^Amount/);
    await user.clear(amount);
    await user.type(amount, '750');
    await user.type(inputByLabelText(/^Notes/), 'Travel advance');

    await user.click(screen.getByRole('button', { name: /Submit movement/i }));

    await waitFor(() => {
      expect(createMovementMock).toHaveBeenCalledTimes(1);
    });
    const payload = createMovementMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload).toMatchObject({
      source_type: 'pool',
      source_id: 1,
      dest_type: 'staff',
      dest_id: 19,
      amount: 750,
      description: 'Travel advance',
    });
    // Transfer-only fields must NOT ship for staff legs.
    expect(payload.method).toBeUndefined();
    expect(payload.attachment_url).toBeUndefined();
    expect(payload.transfer_date).toBeUndefined();
  });

  it('submitting a pool→pool ships date + method + attachment in the payload', async () => {
    const user = userEvent.setup();
    await openDialogAndWait();
    await selectWallets(user, 'pool:1', 'pool:2');

    const amount = inputByLabelText(/^Amount/);
    await user.clear(amount);
    await user.type(amount, '5000');
    await user.type(inputByLabelText(/^Date/), '2026-05-13');
    await selectMethod(user, 'physical_cash');
    await user.type(inputByLabelText(/^Attachment URL/), 'https://drive.google.com/file/d/abc/view');

    await user.click(screen.getByRole('button', { name: /Submit movement/i }));

    await waitFor(() => {
      expect(createMovementMock).toHaveBeenCalledTimes(1);
    });
    const payload = createMovementMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload).toMatchObject({
      source_type: 'pool',
      source_id: 1,
      dest_type: 'pool',
      dest_id: 2,
      amount: 5000,
      transfer_date: '2026-05-13',
      method: 'physical_cash',
      attachment_url: 'https://drive.google.com/file/d/abc/view',
    });
  });
});
