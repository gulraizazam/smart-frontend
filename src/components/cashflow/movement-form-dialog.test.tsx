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
  uploadStaffMovementAttachmentMock,
  deleteStaffMovementAttachmentMock,
  uploadMovementAttachmentMock,
  deleteMovementAttachmentMock,
} = vi.hoisted(() => ({
  fetchMovementsFormDataMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  createMovementMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(() => Promise.resolve({})),
  uploadStaffMovementAttachmentMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  deleteStaffMovementAttachmentMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(() => Promise.resolve()),
  uploadMovementAttachmentMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  deleteMovementAttachmentMock: vi.fn<(...a: unknown[]) => Promise<unknown>>(() => Promise.resolve()),
}));

vi.mock('@/lib/cashflow-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/cashflow-api')>(
    '@/lib/cashflow-api',
  );
  return {
    ...actual,
    fetchMovementsFormData: fetchMovementsFormDataMock,
    createMovement: createMovementMock,
    uploadStaffMovementAttachment: uploadStaffMovementAttachmentMock,
    deleteStaffMovementAttachment: deleteStaffMovementAttachmentMock,
    uploadMovementAttachment: uploadMovementAttachmentMock,
    deleteMovementAttachment: deleteMovementAttachmentMock,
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
  uploadStaffMovementAttachmentMock.mockReset();
  deleteStaffMovementAttachmentMock.mockReset();
  deleteStaffMovementAttachmentMock.mockImplementation(() => Promise.resolve());
  uploadMovementAttachmentMock.mockReset();
  deleteMovementAttachmentMock.mockReset();
  deleteMovementAttachmentMock.mockImplementation(() => Promise.resolve());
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

describe('MovementFormDialog — conditional field matrix', () => {
  it('pool → pool shows date, optional attachment, amount, notes (method + reference no. removed 2026-05-15)', async () => {
    const user = userEvent.setup();
    await openDialogAndWait();
    await selectWallets(user, 'pool:1', 'pool:2');

    expect(screen.getByText(/^Date/)).toBeInTheDocument();
    // 2026-05-15: Attachment is now a drop-zone (was a URL input).
    expect(screen.getByText(/^Attachments/)).toBeInTheDocument();
    expect(screen.getByText(/Drop files here, or click to browse/i)).toBeInTheDocument();
    expect(screen.getByText(/^Amount/)).toBeInTheDocument();
    expect(screen.getByText(/^Notes/)).toBeInTheDocument();
    // Dropped 2026-05-15 — method was noise, reference_no had 0% usage,
    // and the legacy URL input was replaced by the drop-zone.
    expect(screen.queryByText(/^Method/)).toBeNull();
    expect(screen.queryByText(/^Reference no/)).toBeNull();
    expect(screen.queryByText(/^Attachment URL/)).toBeNull();
  });

  it('pool → staff renders date + attachments (both opened up 2026-05-15) and the threshold rule note', async () => {
    const user = userEvent.setup();
    await openDialogAndWait();
    await selectWallets(user, 'pool:1', 'staff:19');

    expect(screen.getByText(/^Date/)).toBeInTheDocument();
    // Attachments drop-zone now available on every combo (separate
    // backend table for the staff kinds, identical UX).
    expect(screen.getByText(/^Attachments/)).toBeInTheDocument();
    expect(screen.queryByText(/^Method/)).toBeNull();
    expect(screen.queryByText(/^Reference no/)).toBeNull();
    expect(screen.getByText(/^Amount/)).toBeInTheDocument();
    // "Today only" notice was retired; threshold rule still flagged.
    expect(screen.queryByText(/Today only\./i)).toBeNull();
    expect(screen.getByText(/cumulative advance threshold/i)).toBeInTheDocument();
  });

  it('staff → pool renders the date field and the outstanding-cap rule note', async () => {
    const user = userEvent.setup();
    await openDialogAndWait();
    await selectWallets(user, 'staff:19', 'pool:1');

    expect(screen.getByText(/^Date/)).toBeInTheDocument();
    expect(screen.queryByText(/^Method/)).toBeNull();
    expect(screen.getByText(/^Amount/)).toBeInTheDocument();
    expect(screen.getByText(/Capped at the staff member's outstanding balance\./i)).toBeInTheDocument();
  });

  it('staff → staff enables the form and ships a staff_transfer payload with transfer_date on submit', async () => {
    const user = userEvent.setup();
    await openDialogAndWait();
    await selectWallets(user, 'staff:19', 'staff:23');

    // Hero copy explains the peer-handover semantics.
    expect(screen.getByText(/Peer handover between two staff members/i)).toBeInTheDocument();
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
    // Date now ships for every combo — backend routes it to the right
    // per-table column. Defaults to today.
    expect(payload.transfer_date).toBe(new Date().toISOString().slice(0, 10));
    // Pool-only fields stay out of a staff-leg payload.
    expect(payload.method).toBeUndefined();
    expect(payload.attachment_url).toBeUndefined();
  });

  it('submitting a valid pool→staff payload calls createMovement with the right shape (date defaults to today)', async () => {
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
    // Date now ships for staff legs too.
    expect(payload.transfer_date).toBe(new Date().toISOString().slice(0, 10));
    // Other transfer-only fields must NOT ship for staff legs.
    expect(payload.method).toBeUndefined();
    expect(payload.attachment_url).toBeUndefined();
  });

  it('backdating: a pool→staff advance can be submitted with a date 3 days ago', async () => {
    const user = userEvent.setup();
    await openDialogAndWait();
    await selectWallets(user, 'pool:1', 'staff:19');

    const amount = inputByLabelText(/^Amount/);
    await user.clear(amount);
    await user.type(amount, '500');
    const date = inputByLabelText(/^Date/);
    await user.clear(date);
    const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
    await user.type(date, threeDaysAgo);

    await user.click(screen.getByRole('button', { name: /Submit movement/i }));

    await waitFor(() => {
      expect(createMovementMock).toHaveBeenCalledTimes(1);
    });
    expect(createMovementMock.mock.calls[0][0]).toMatchObject({
      source_type: 'pool',
      dest_type: 'staff',
      transfer_date: threeDaysAgo,
    });
  });

  it('submitting a pool→pool ships date in the payload; method / reference_no / legacy attachment_url are not sent', async () => {
    const user = userEvent.setup();
    await openDialogAndWait();
    await selectWallets(user, 'pool:1', 'pool:2');

    const amount = inputByLabelText(/^Amount/);
    await user.clear(amount);
    await user.type(amount, '5000');
    // Date defaults to today; overwrite to assert a specific value.
    const date = inputByLabelText(/^Date/);
    await user.clear(date);
    await user.type(date, '2026-05-13');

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
    });
    // Retired 2026-05-15 — none of these should appear in a new payload.
    expect(payload.method).toBeUndefined();
    expect(payload.reference_no).toBeUndefined();
    expect(payload.attachment_url).toBeUndefined();
    // No drop-zone files uploaded in this test → attachment_ids stays undefined.
    expect(payload.attachment_ids).toBeUndefined();
  });

  it('a pool→pool with no attached files submits successfully (attachments are optional)', async () => {
    const user = userEvent.setup();
    await openDialogAndWait();
    await selectWallets(user, 'pool:1', 'pool:2');

    const amount = inputByLabelText(/^Amount/);
    await user.clear(amount);
    await user.type(amount, '5000');
    // Don't touch Date (already defaulted to today) or Attachments.
    await user.click(screen.getByRole('button', { name: /Submit movement/i }));

    await waitFor(() => {
      expect(createMovementMock).toHaveBeenCalledTimes(1);
    });
    const payload = createMovementMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.attachment_ids).toBeUndefined();
  });

  it('pool→pool date field defaults to today', async () => {
    const user = userEvent.setup();
    await openDialogAndWait();
    await selectWallets(user, 'pool:1', 'pool:2');

    const date = inputByLabelText(/^Date/) as HTMLInputElement;
    // ISO date "YYYY-MM-DD" — should match today's local date.
    const today = new Date().toISOString().slice(0, 10);
    expect(date.value).toBe(today);
  });

  it('pool→staff advance: uploading a file routes to the staff-attachment endpoint and ships its ID', async () => {
    uploadStaffMovementAttachmentMock.mockResolvedValue({
      id: 999,
      movement_kind: null,
      movement_id: null,
      file_name: 'slip.pdf',
      mime_type: 'application/pdf',
      file_size: 1234,
      sha256: 'a'.repeat(64),
      signed_url: 'https://r2.example/slip.pdf',
      signed_url_expires_at: new Date(Date.now() + 600_000).toISOString(),
    });

    const user = userEvent.setup();
    await openDialogAndWait();
    await selectWallets(user, 'pool:1', 'staff:19');

    // Drop a file via the hidden file input (the Attachments drop-zone).
    const fileInput = document.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    expect(fileInput).not.toBeNull();
    const file = new File(['fake-pdf-bytes'], 'slip.pdf', { type: 'application/pdf' });
    await user.upload(fileInput, file);

    // Routed to the staff endpoint, not the cash-transfer one.
    await waitFor(() => {
      expect(uploadStaffMovementAttachmentMock).toHaveBeenCalledTimes(1);
    });
    expect(uploadMovementAttachmentMock).not.toHaveBeenCalled();

    await user.clear(inputByLabelText(/^Amount/));
    await user.type(inputByLabelText(/^Amount/), '500');
    await user.click(screen.getByRole('button', { name: /Submit movement/i }));

    await waitFor(() => {
      expect(createMovementMock).toHaveBeenCalledTimes(1);
    });
    const payload = createMovementMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.attachment_ids).toEqual([999]);
  });

  it('pool→pool transfer: uploading a file routes to the cash-transfer endpoint, not the staff one', async () => {
    uploadMovementAttachmentMock.mockResolvedValue({
      id: 555,
      cash_transfer_id: null,
      file_name: 'slip.pdf',
      mime_type: 'application/pdf',
      file_size: 1234,
      sha256: 'b'.repeat(64),
      signed_url: 'https://r2.example/slip.pdf',
      signed_url_expires_at: new Date(Date.now() + 600_000).toISOString(),
    });

    const user = userEvent.setup();
    await openDialogAndWait();
    await selectWallets(user, 'pool:1', 'pool:2');

    const fileInput = document.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    const file = new File(['fake-pdf-bytes'], 'slip.pdf', { type: 'application/pdf' });
    await user.upload(fileInput, file);

    await waitFor(() => {
      expect(uploadMovementAttachmentMock).toHaveBeenCalledTimes(1);
    });
    expect(uploadStaffMovementAttachmentMock).not.toHaveBeenCalled();
  });
});
