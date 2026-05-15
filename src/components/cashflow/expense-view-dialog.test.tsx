import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ExpenseListItem } from '@/lib/cashflow-api';

// The external-link button on each attachment row fetches a signed
// URL and opens it in a new tab. Stub the API + window.open so the
// click is observable without real HTTP / a new browser tab.
vi.mock('@/lib/cashflow-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/cashflow-api')>('@/lib/cashflow-api');
  return {
    ...actual,
    getExpenseAttachmentSignedUrl: vi.fn(async (id: number) => ({
      url: `https://signed.example/${id}?token=abc`,
      expires_at: '2026-05-14T12:00:00Z',
    })),
  };
});

import { ExpenseViewDialog } from './expense-view-dialog';

/**
 * Pins the read-only view dialog: core fields render, attachment link
 * appears when present, and the conditional reason blocks (rejection /
 * void / flag / edit) only show under the right status combinations.
 */

function makeExpense(over: Partial<ExpenseListItem> = {}): ExpenseListItem {
  return {
    id: 1,
    account_id: 1,
    expense_date: '2026-05-10',
    amount: 1500,
    category_id: 1,
    paid_from_pool_id: 1,
    for_branch_id: 1,
    is_for_general: false,
    payment_method_id: 1,
    vendor_id: null,
    staff_id: null,
    description: 'Office supplies',
    reference_no: 'REF-1',
    attachment_url: 'https://drive.google.com/file/d/abc/view',
    notes: null,
    status: 'pending',
    is_flagged: false,
    flag_reason: null,
    rejection_reason: null,
    edit_reason: null,
    void_reason: null,
    voided_at: null,
    created_at: '2026-05-10T10:00:00Z',
    category: { id: 1, name: 'Supplies' },
    paid_from_pool: { id: 1, name: 'HQ Cash' },
    for_branch: { id: 1, name: 'Main' },
    payment_method: { id: 1, name: 'Cash' },
    vendor: null,
    staff: null,
    creator: { id: 1, name: 'Shahid' },
    verifier: null,
    ...over,
  };
}

describe('ExpenseViewDialog', () => {
  it('renders core fields for a pending expense', () => {
    render(
      <ExpenseViewDialog open onClose={() => {}} expense={makeExpense()} />,
    );

    // "Date" label was renamed to "Payment date" 2026-05-13; the value
    // renders via formatTableDate so the cell wraps cleanly in narrow
    // table columns ("May 10, 26" not "2026-05-10").
    expect(screen.getByText('Payment date')).toBeInTheDocument();
    expect(screen.getByText('May 10, 26')).toBeInTheDocument();
    expect(screen.getByText('Supplies')).toBeInTheDocument();
    expect(screen.getByText('Cash')).toBeInTheDocument();
    expect(screen.getByText('HQ Cash')).toBeInTheDocument();
    // Status chip — Pending is now "Pending re-approval" (the
    // accountant-fixed-after-reject state) after the reject/approve
    // cycle was reinstated 2026-05-14. The "(legacy)" suffix was
    // dropped along with it.
    expect(screen.getByText(/Pending re-approval/i)).toBeInTheDocument();
  });

  it('renders the legacy receipt link when attachment_url is set', () => {
    // Post-2026-05-13 the link is rebadged as "Legacy receipt link" to
    // signal the URL field is being phased out in favour of uploads.
    render(
      <ExpenseViewDialog
        open
        onClose={() => {}}
        expense={makeExpense({ attachment_url: 'https://drive.google.com/file/d/xyz/view' })}
      />,
    );

    const link = screen.getByRole('link', { name: /Legacy receipt link/i });
    expect(link).toHaveAttribute('href', 'https://drive.google.com/file/d/xyz/view');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('omits the attachments block when both attachment_url and attachments list are empty', () => {
    render(
      <ExpenseViewDialog
        open
        onClose={() => {}}
        expense={makeExpense({ attachment_url: null, attachments: [] })}
      />,
    );

    expect(screen.queryByRole('link', { name: /Legacy receipt link/i })).toBeNull();
    // Section header only renders when at least one of the two is present.
    expect(screen.queryByText('Attachments')).toBeNull();
  });

  it('shows the rejection-reason block only when status === "rejected"', () => {
    const { rerender } = render(
      <ExpenseViewDialog
        open
        onClose={() => {}}
        expense={makeExpense({ status: 'pending', rejection_reason: 'not allowed' })}
      />,
    );
    expect(screen.queryByText(/Rejection reason/i)).toBeNull();

    rerender(
      <ExpenseViewDialog
        open
        onClose={() => {}}
        expense={makeExpense({ status: 'rejected', rejection_reason: 'not allowed' })}
      />,
    );
    expect(screen.getByText(/Rejection reason/i)).toBeInTheDocument();
    expect(screen.getByText('not allowed')).toBeInTheDocument();
  });

  it('shows the void-reason block only when the expense is voided', () => {
    const { rerender } = render(
      <ExpenseViewDialog
        open
        onClose={() => {}}
        expense={makeExpense({ voided_at: null, void_reason: 'oops' })}
      />,
    );
    expect(screen.queryByText(/Void reason/i)).toBeNull();

    rerender(
      <ExpenseViewDialog
        open
        onClose={() => {}}
        expense={makeExpense({
          voided_at: '2026-05-11T10:00:00Z',
          void_reason: 'oops',
        })}
      />,
    );
    expect(screen.getByText(/Void reason/i)).toBeInTheDocument();
    expect(screen.getByText('oops')).toBeInTheDocument();
    // "Voided" now appears in two places: the status badge AND the
    // "Voided <date>" audit field added 2026-05-13. Assert at least one.
    expect(screen.getAllByText('Voided').length).toBeGreaterThan(0);
    expect(screen.queryByText('Pending')).toBeNull();
  });

  it('shows flag reasons as header badges only when is_flagged AND not voided', () => {
    // Post-2026-05-13: flag reasons render as individual warning badges
    // in the drawer header — the body's "Flag reason" block was dropped
    // since the badges already carry the information.
    const { rerender } = render(
      <ExpenseViewDialog
        open
        onClose={() => {}}
        expense={makeExpense({ is_flagged: true, flag_reason: 'check vendor; Above threshold' })}
      />,
    );
    expect(screen.getByText('check vendor')).toBeInTheDocument();
    expect(screen.getByText('Above threshold')).toBeInTheDocument();

    // Voided overrides flag — neither badge appears.
    rerender(
      <ExpenseViewDialog
        open
        onClose={() => {}}
        expense={makeExpense({
          is_flagged: true,
          flag_reason: 'check vendor; Above threshold',
          voided_at: '2026-05-11T10:00:00Z',
          void_reason: 'cancelled',
        })}
      />,
    );
    expect(screen.queryByText('check vendor')).toBeNull();
    expect(screen.queryByText('Above threshold')).toBeNull();
  });

  it('renders Reused-receipt with a clean badge + clickable conflict chips', async () => {
    // Backend appends `(matches #N, #M, +N more)` to the Reused-receipt
    // reason so investigators can jump straight to the conflicting
    // payment. The drawer strips that suffix from the badge label and
    // surfaces each ID as a clickable button below the badge row.
    const onOpenExpense = vi.fn();
    render(
      <ExpenseViewDialog
        open
        onClose={() => {}}
        expense={makeExpense({
          is_flagged: true,
          flag_reason: 'Reused receipt (matches #234, #567, +1 more)',
        })}
        onOpenExpense={onOpenExpense}
      />,
    );

    // Badge label is the clean reason, not the raw string with the
    // parenthetical.
    expect(screen.getByText('Reused receipt')).toBeInTheDocument();
    expect(screen.queryByText(/matches #234/)).toBeNull();

    // Conflict line renders both IDs as buttons (the "+1 more" text is
    // ignored — it doesn't carry an actionable id).
    const btn234 = screen.getByRole('button', { name: '#234' });
    const btn567 = screen.getByRole('button', { name: '#567' });
    expect(btn234).toBeInTheDocument();
    expect(btn567).toBeInTheDocument();

    await userEvent.click(btn234);
    expect(onOpenExpense).toHaveBeenCalledWith(234);
  });

  it('omits the conflict chip row when onOpenExpense is not wired', () => {
    // The parent route owns the fetch + state swap; when callers don't
    // provide the callback (any non-list context), the chips disappear
    // so the user isn't offered a no-op affordance.
    render(
      <ExpenseViewDialog
        open
        onClose={() => {}}
        expense={makeExpense({
          is_flagged: true,
          flag_reason: 'Reused receipt (matches #234)',
        })}
      />,
    );

    expect(screen.getByText('Reused receipt')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '#234' })).toBeNull();
    expect(screen.queryByText(/Conflicts with/)).toBeNull();
  });

  it('renders the "Paid for" branch attribution (restored 2026-05-13)', () => {
    // Branch attribution is shown again — production rows carry
    // `for_branch_id` / `is_for_general` and the view dialog surfaces
    // both branch-specific and General/Company-wide states.
    const { rerender } = render(
      <ExpenseViewDialog
        open
        onClose={() => {}}
        expense={makeExpense({ is_for_general: false, for_branch: { id: 1, name: 'Main' } })}
      />,
    );
    expect(screen.getByText('Paid for')).toBeInTheDocument();
    expect(screen.getByText('Main')).toBeInTheDocument();

    rerender(
      <ExpenseViewDialog
        open
        onClose={() => {}}
        expense={makeExpense({ is_for_general: true, for_branch: null })}
      />,
    );
    expect(screen.getByText('Paid for')).toBeInTheDocument();
    expect(screen.getByText('General / Company-wide')).toBeInTheDocument();
  });

  it('routes uploaded-attachment clicks through onPreviewAttachments with the clicked index', async () => {
    // 2026-05-14: clicking an uploaded attachment in the body now
    // opens the gallery dialog (parent-owned) instead of popping the
    // signed URL in a new tab. Unifies the preview flow with the
    // row-level paperclip click.
    const onPreviewAttachments = vi.fn();
    const attachments = [
      { id: 91, expense_id: 1, file_name: 'a.jpg', file_size: 100, mime_type: 'image/jpeg', sha256: 'a'.repeat(64) },
      { id: 92, expense_id: 1, file_name: 'b.pdf', file_size: 200, mime_type: 'application/pdf', sha256: 'b'.repeat(64) },
    ];

    render(
      <ExpenseViewDialog
        open
        onClose={() => {}}
        expense={makeExpense({ attachments })}
        onPreviewAttachments={onPreviewAttachments}
      />,
    );

    // Click the second attachment row — gallery should open at index 1.
    await userEvent.click(screen.getByRole('button', { name: 'b.pdf' }));
    expect(onPreviewAttachments).toHaveBeenCalledWith(attachments, 1);
  });

  it('opens the attachment in a new browser tab via the external-link icon', async () => {
    // 2026-05-14: the external-link icon next to the file size was
    // dead decoration until now. It's now an explicit "open in new
    // tab" action — for users who want to save / print / send the
    // raw file instead of previewing inline. The filename click
    // still routes to the gallery, so the two affordances stay
    // distinct.
    const onPreviewAttachments = vi.fn();
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    const attachments = [
      { id: 7, expense_id: 1, file_name: 'invoice.pdf', file_size: 100, mime_type: 'application/pdf', sha256: 'a'.repeat(64) },
    ];

    render(
      <ExpenseViewDialog
        open
        onClose={() => {}}
        expense={makeExpense({ attachments })}
        onPreviewAttachments={onPreviewAttachments}
      />,
    );

    await userEvent.click(
      screen.getByRole('button', { name: /Open invoice\.pdf in a new tab/i }),
    );

    // External-link click hits window.open, NOT the gallery callback.
    await vi.waitFor(() => {
      expect(openSpy).toHaveBeenCalledWith(
        'https://signed.example/7?token=abc',
        '_blank',
        'noopener,noreferrer',
      );
    });
    expect(onPreviewAttachments).not.toHaveBeenCalled();

    openSpy.mockRestore();
  });
});
