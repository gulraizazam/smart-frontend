import { ExternalLink, FileText, Image as ImageIcon, Pencil } from 'lucide-react';
import {
  type ExpenseAttachment,
  type ExpenseListItem,
  getExpenseAttachmentSignedUrl,
} from '@/lib/cashflow-api';
import { formatCurrency, formatTableDate } from '@/lib/format';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogSheet, DialogTitle } from '@/components/ui/dialog';

interface Props {
  open: boolean;
  onClose: () => void;
  expense: ExpenseListItem;
  /** Optional: when provided, the legacy `attachment_url` link routes
   *  through the parent's preview dialog instead of opening a raw new
   *  tab. */
  onPreviewAttachment?: (url: string) => void;
  /** Optional: when provided, clicking an uploaded attachment opens
   *  the parent's gallery dialog (with the clicked file focused)
   *  instead of opening the signed URL in a new tab. */
  onPreviewAttachments?: (attachments: ExpenseAttachment[], initialIndex?: number) => void;
  /** Optional: when provided, the dialog renders a primary "Edit" button in
   *  the footer that closes the view dialog and opens the edit flow.
   *  Caller is responsible for permission-gating — omit the prop entirely
   *  to hide the button for users without `cashflow_expense_edit`, or for
   *  rows that aren't editable (voided). */
  onRequestEdit?: () => void;
  /** Optional: when provided, IDs called out in the Reused-receipt flag
   *  reason render as clickable links. Clicking fetches that payment
   *  (parent owns the fetch + state swap) so the user can investigate
   *  the conflict without leaving the drawer. */
  onOpenExpense?: (id: number) => void;
}

/**
 * Read-only viewer for a single payment. Surfaces every field on the
 * row — header, money flow, audit trail (created / verified / edited /
 * voided), receipts, and any reason blocks.
 *
 * Mutation affordance: an optional "Edit" footer button can be wired
 * by the parent. Permission gating happens at the parent (the prop
 * is simply absent for users who can't edit), keeping this component
 * presentation-only.
 */
export function ExpenseViewDialog({
  open,
  onClose,
  expense,
  onPreviewAttachment,
  onPreviewAttachments,
  onRequestEdit,
  onOpenExpense,
}: Props) {
  const voided = !!expense.voided_at;
  const flagged = !!expense.is_flagged && !voided;
  const edited = !!expense.edit_reason;
  // Reason strings can carry inline navigation hints like
  // "Reused receipt (matches #234, #567, +2 more)". Split each reason
  // into the badge label and the list of matching expense IDs so the
  // badge stays clean and the IDs become clickable below.
  const reasonRows = flagged
    ? parseFlagReasons(expense.flag_reason).map((reason) => ({
        label: stripMatchSuffix(reason),
        matches: extractMatchingIds(reason),
      }))
    : [];
  const matchingIds = Array.from(
    new Set(reasonRows.flatMap((r) => r.matches)),
  ).filter((id) => id !== expense.id);
  const pool = expense.paidFromPool ?? expense.paid_from_pool;
  const paymentMethod = expense.paymentMethod ?? expense.payment_method;
  const created = formatTableDate(expense.created_at);
  const voidedAt = expense.voided_at ? formatTableDate(expense.voided_at) : null;
  const lastEdit = expense.lastEditLog ?? expense.last_edit_log;
  const lastEditAt = lastEdit?.created_at ? formatTableDate(lastEdit.created_at) : null;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      {/* This is a READ-ONLY details panel — outside-click and Escape
          must dismiss it (standard side-drawer UX). The project-wide
          Dialog default blocks outside-click to protect form dialogs
          from accidental data-loss; we override those handlers here
          to opt back into the default Radix close behaviour. */}
      <DialogSheet
        aria-describedby={undefined}
        className="max-w-md p-0"
        onPointerDownOutside={() => undefined}
        onInteractOutside={() => undefined}
      >
        {/* Radix requires a DialogTitle inside any DialogContent for
            screen-reader users. The visible h2 in the header just below
            is plain text; this sr-only DialogTitle satisfies the a11y
            contract without doubling up the visible header. Mirrors
            the Lead drawer pattern in src/routes/leads.tsx. */}
        <DialogTitle className="sr-only">Payment details</DialogTitle>

        {/* Header — kicker + ID, title (amount), then meta row.
            Matches the leads-drawer header proportions / spacing so the
            two screens read as the same family. */}
        <div className="border-b border-hairline px-6 py-4">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-accent-cyan-hover">
              Payment
            </span>
            {expense.id != null && (
              <>
                <span aria-hidden className="text-fg-subtle">·</span>
                <span className="select-all font-mono text-[11px] text-fg-subtle">
                  #{expense.id}
                </span>
              </>
            )}
          </div>
          <h2 className="mt-1 truncate text-lg font-semibold tracking-tight">
            {formatCurrency(Number(expense.amount))}
          </h2>
          {/* Description wraps in full — descriptions like "Paid to
              NATIONAL STATIONERY MART against Procurement of …" lose
              meaning when truncated, and the body block below would
              duplicate the content. Show it once, in full, here. */}
          <div className="mt-1 text-[12.5px] text-fg-muted whitespace-pre-wrap break-words">
            {expense.description}
          </div>
          {(voided || flagged || edited || expense.status === 'pending' || expense.status === 'rejected') && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {voided ? (
                <Badge variant="neutral" dot>Voided</Badge>
              ) : (
                <StatusBadge status={expense.status} />
              )}
              {/* Flag reasons get their own chip each so the admin sees
                  *what* the row was flagged for at a glance, not just
                  "Flagged". Backend keeps reasons short ("No invoice",
                  "Above threshold", etc.) and joins them with `;`. The
                  "(matches #N, #M)" suffix on Reused-receipt is stripped
                  here so the badge stays compact — the IDs surface as
                  clickable chips on the row below. */}
              {flagged && reasonRows.map((row, i) => (
                <Badge key={`${row.label}-${i}`} variant="warning" dot>{row.label}</Badge>
              ))}
              {edited && !voided && <Badge variant="neutral">Edited</Badge>}
            </div>
          )}
          {/* Click-through chips for the matching payment(s) of a
              Reused-receipt flag. Rendered only when the parent wired
              `onOpenExpense` and the backend actually surfaced IDs in
              the reason — keeps the line invisible for non-Reused-
              receipt flags. */}
          {flagged && onOpenExpense && matchingIds.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-fg-subtle">
              <span>Conflicts with:</span>
              {matchingIds.map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onOpenExpense(id)}
                  className="inline-flex cursor-pointer items-center rounded-full bg-warning-soft/60 px-2 py-0.5 font-mono text-[11px] font-medium text-warning ring-1 ring-inset ring-warning/30 transition-colors hover:bg-warning-soft hover:ring-warning/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-warning"
                >
                  #{id}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Single-column field list — the drawer is narrow by design. */}
          <dl className="grid grid-cols-1 gap-y-2">
            <Field label="Payment date" value={formatTableDate(expense.expense_date).date} />
            <Field label="Category" value={expense.category?.name ?? '—'} />
            <Field label="Payment method" value={paymentMethod?.name ?? '—'} />
            <Field
              label="Paid from"
              value={pool?.name ?? (expense.staff?.name ? `Staff: ${expense.staff.name}` : '—')}
            />
            <Field
              label="Paid for"
              value={
                expense.is_for_general
                  ? 'General / Company-wide'
                  : (expense.forBranch?.name ?? expense.for_branch?.name ?? '—')
              }
            />
            <Field label="Vendor" value={expense.vendor?.name ?? '—'} />
            <Field label="Reference no." value={expense.reference_no || '—'} />
            <Field
              label="Created"
              value={
                expense.creator?.name
                  ? `${expense.creator.name} · ${created.date}${created.time ? ` · ${created.time}` : ''}`
                  : `${created.date}${created.time ? ` · ${created.time}` : ''}`
              }
            />
            {lastEditAt && (
              <Field
                label="Last edited"
                value={
                  lastEdit?.user?.name
                    ? `${lastEdit.user.name} · ${lastEditAt.date}${lastEditAt.time ? ` · ${lastEditAt.time}` : ''}`
                    : `${lastEditAt.date}${lastEditAt.time ? ` · ${lastEditAt.time}` : ''}`
                }
              />
            )}
            {voidedAt && (
              <Field
                label="Voided"
                value={`${voidedAt.date}${voidedAt.time ? ` · ${voidedAt.time}` : ''}`}
              />
            )}
            {expense.verifier?.name && (
              <Field label="Verified by" value={expense.verifier.name} />
            )}
          </dl>

          {/* Description lives in the header now — only render Notes
              and Attachments here. */}
          <div className="space-y-3">
            {expense.notes && <LongField label="Notes" value={expense.notes} />}

            <AttachmentsBlock
              attachments={expense.attachments ?? []}
              legacyUrl={expense.attachment_url}
              onPreviewLegacy={onPreviewAttachment}
              onPreviewUploads={onPreviewAttachments}
            />
          </div>

          {/* Conditional reasons (flag reasons live in the header chips,
              so they're excluded from this gate too). */}
          {(expense.rejection_reason || expense.void_reason || expense.edit_reason) && (
            <div className="space-y-3">
              {expense.status === 'rejected' && expense.rejection_reason && (
                <ReasonBlock tone="danger" label="Rejection reason" value={expense.rejection_reason} />
              )}
              {voided && expense.void_reason && (
                <ReasonBlock tone="neutral" label="Void reason" value={expense.void_reason} />
              )}
              {/* Flag reasons are surfaced as individual badges in the
                  header above — no need to repeat them as a reason block
                  down here. */}
              {edited && expense.edit_reason && (
                <ReasonBlock tone="neutral" label="Last edit reason" value={expense.edit_reason} />
              )}
            </div>
          )}
        </div>

        {/* Footer — plain flex bar, mirrors the leads-drawer footer
            (`flex items-center justify-between gap-2 border-t …`). The
            Edit button is permission-gated upstream — the parent simply
            omits `onRequestEdit` when the user can't edit. */}
        {onRequestEdit && (
          <div className="flex items-center justify-end gap-2 border-t border-hairline px-6 py-3">
            <Button variant="secondary" size="sm" onClick={onClose}>Close</Button>
            <Button size="sm" onClick={onRequestEdit}>
              <Pencil className="size-3.5" /> Edit payment
            </Button>
          </div>
        )}
      </DialogSheet>
    </Dialog>
  );
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-fg-subtle">{label}</dt>
      <dd className={`mt-0.5 text-[13px] text-fg ${mono ? 'tabular-nums font-medium' : ''}`}>{value}</dd>
    </div>
  );
}

function LongField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-fg-subtle">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-wrap text-[13px] text-fg">{value}</dd>
    </div>
  );
}

function ReasonBlock({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: 'danger' | 'warning' | 'neutral';
}) {
  const cls =
    tone === 'danger'
      ? 'border-danger/20 bg-danger-soft/40 text-danger'
      : tone === 'warning'
        ? 'border-warning/20 bg-warning-soft/40 text-warning'
        : 'border-hairline bg-surface/40 text-fg-muted';
  return (
    <div className={`rounded-lg border px-3 py-2 ${cls}`}>
      <div className="text-[11px] font-medium uppercase tracking-wide opacity-80">{label}</div>
      <div className="mt-0.5 whitespace-pre-wrap text-[12.5px] text-fg">{value}</div>
    </div>
  );
}

/**
 * Renders uploaded attachments (R2-backed) first, then the legacy
 * Google-Drive URL as a fallback line if present. Empty render when
 * the expense has neither.
 */
function AttachmentsBlock({
  attachments,
  legacyUrl,
  onPreviewLegacy,
  onPreviewUploads,
}: {
  attachments: ExpenseAttachment[];
  legacyUrl: string | null;
  onPreviewLegacy?: (url: string) => void;
  /** When wired by the parent, clicking an uploaded attachment opens
   *  the gallery dialog (with the clicked file focused) instead of
   *  opening the signed URL in a new tab. Same UX as the row's
   *  paperclip click — one preview entry point across the page. */
  onPreviewUploads?: (attachments: ExpenseAttachment[], initialIndex?: number) => void;
}) {
  if (attachments.length === 0 && !legacyUrl) return null;

  // Fallback path used only when the parent didn't wire the gallery
  // callback (older callers / unit tests). Opens the signed URL in a
  // new tab so the file is still accessible.
  const openSignedInTab = async (id: number) => {
    try {
      const { url } = await getExpenseAttachmentSignedUrl(id);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not load attachment.';
      toast.error(msg);
    }
  };

  return (
    <div>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-fg-subtle">
        Attachments
      </dt>
      {attachments.length > 0 && (
        <ul className="mt-1 space-y-1">
          {attachments.map((a, i) => (
            <li
              key={a.id}
              className="flex items-center gap-2 rounded-md bg-elevated px-2.5 py-1.5 text-[12.5px] ring-1 ring-inset ring-hairline"
            >
              {a.mime_type.startsWith('image/') ? (
                <ImageIcon className="size-4 shrink-0 text-accent-cyan" aria-hidden />
              ) : (
                <FileText className="size-4 shrink-0 text-accent-cyan" aria-hidden />
              )}
              <button
                type="button"
                onClick={() => {
                  if (onPreviewUploads) {
                    onPreviewUploads(attachments, i);
                  } else {
                    openSignedInTab(a.id);
                  }
                }}
                className="min-w-0 flex-1 truncate text-left font-medium text-fg hover:underline"
                title={a.file_name}
              >
                {a.file_name}
              </button>
              <span className="shrink-0 text-[11px] text-fg-subtle tabular-nums">
                {formatBytes(a.file_size)}
              </span>
              {/* External-link icon is the explicit "open in a new
                  browser tab" affordance — useful when the user wants
                  to save / print / send the raw file rather than
                  preview it inline. Filename click still opens the
                  in-app gallery (above). */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openSignedInTab(a.id);
                }}
                aria-label={`Open ${a.file_name} in a new tab`}
                title="Open in new tab"
                className="inline-flex size-5 shrink-0 items-center justify-center rounded text-fg-subtle transition-colors hover:bg-surface hover:text-accent-cyan focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
              >
                <ExternalLink className="size-3" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {legacyUrl && (
        <div className="mt-1 text-[12.5px]">
          {onPreviewLegacy ? (
            <button
              type="button"
              onClick={() => onPreviewLegacy(legacyUrl)}
              className="inline-flex items-center gap-1 text-accent-cyan hover:underline"
            >
              <span aria-hidden>🔗</span> Legacy receipt link
              <ExternalLink className="size-3" />
            </button>
          ) : (
            <a
              href={legacyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-accent-cyan hover:underline"
            >
              <span aria-hidden>🔗</span> Legacy receipt link
              <ExternalLink className="size-3" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Split the backend's `;`-separated `flag_reason` string into individual
 * reason strings. Empty / null → empty array. Trims and drops blanks.
 */
function parseFlagReasons(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw.split(';').map((s) => s.trim()).filter((s) => s.length > 0);
}

/**
 * Drop the `(matches #234, #567, +N more)` suffix that the backend appends
 * to the Reused-receipt reason. The badge keeps the short label;
 * `extractMatchingIds()` surfaces the IDs as clickable chips below.
 */
function stripMatchSuffix(reason: string): string {
  return reason.replace(/\s*\(matches[^)]*\)\s*$/i, '').trim();
}

/**
 * Pull any `#234` references out of a flag reason. Numeric IDs only —
 * the "+N more" suffix is ignored since it isn't actionable from the
 * drawer (caller saw all the recordable IDs already; the rest live
 * server-side and would require an extra fetch to list).
 */
function extractMatchingIds(reason: string): number[] {
  const ids: number[] = [];
  const re = /#(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(reason)) !== null) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n > 0) ids.push(n);
  }
  return ids;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function StatusBadge({ status }: { status: ExpenseListItem['status'] }) {
  // Approved is the silent default.
  // Rejected = admin sent the row back to the creator for fixes
  //   (pool refunded, not counted on the books).
  // Pending = accountant submitted the fix; awaiting admin re-approval
  //   (pool still refunded — re-debits when admin clicks Approve).
  switch (status) {
    case 'rejected':
      return <Badge variant="danger" dot>Rejected</Badge>;
    case 'pending':
      return <Badge variant="warning" dot>Pending re-approval</Badge>;
    case 'approved':
    default:
      return null;
  }
}
