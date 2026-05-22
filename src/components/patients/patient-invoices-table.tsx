import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Ban,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  Loader2,
} from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatCurrency, formatTableDate } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useGetDataTable } from '@/lib/use-get-data-table';
import { InvoiceDetailDialog } from '@/components/invoices/invoice-detail-dialog';
import type { Invoice } from '@/components/invoices/types';

/**
 * Patient-scoped invoices tab. Mirrors the global Invoices listing format
 * (`src/routes/invoices.tsx`) — same row layout, status badges, currency
 * formatting, Display + Cancel row actions, and detail dialog — but
 * filters by `patient_id`, drops the patient column (already implied by
 * context), and skips the centre / patient / invoice-status filter pills
 * since they're either fixed or rare in this scope.
 */

interface Props {
  patientId: number;
}

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export function PatientInvoicesTable({ patientId }: Props) {
  const { has } = usePermissions();
  const canCancel = has('invoices.cancel');
  // SMS resend uses the SMS-log perm — operators who can read the log
  // can also re-send a previously-logged SMS.
  const canResendSms = has('invoices.sms_log.view');

  const [detailId, setDetailId] = useState<number | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Invoice | null>(null);

  const dt = useGetDataTable<Invoice>({
    feature: 'invoices',
    endpoint: '/api/invoices',
    params: { patient_id: String(patientId) },
    filterDeps: [patientId],
  });

  const rows = dt.rows;
  const total = dt.total;
  const totalPages = dt.totalPages;
  const { page, perPage, setPage, setPerPage } = dt;

  return (
    <Card className="overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[14%] pl-4">Invoice</TableHead>
            <TableHead className="w-[20%]">Date</TableHead>
            <TableHead className="w-[22%]">Centre</TableHead>
            <TableHead className="w-[14%]">Type</TableHead>
            <TableHead className="w-[12%]">Status</TableHead>
            <TableHead className="w-[10%] text-end">Total</TableHead>
            <TableHead className="w-[8%] pr-3 text-end">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {dt.isLoading &&
            Array.from({ length: 5 }).map((_, i) => (
              <TableRow key={`sk-${i}`}>
                <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-20" /></TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-4 w-28" /></TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-4 w-32" /></TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-4 w-20" /></TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                <TableCell className="py-2.5 text-end"><Skeleton className="ml-auto h-4 w-16" /></TableCell>
                <TableCell className="py-2.5 pr-3 text-end"><Skeleton className="ml-auto h-4 w-14" /></TableCell>
              </TableRow>
            ))}
          {!dt.isLoading &&
            rows.map((inv) => (
              <InvoiceRow
                key={inv.id}
                inv={inv}
                canCancel={canCancel}
                onOpen={() => setDetailId(inv.id)}
                onCancel={() => setCancelTarget(inv)}
              />
            ))}
        </TableBody>
      </Table>

      {!dt.isLoading && rows.length === 0 && (
        <div className="flex flex-col items-center justify-center py-12 text-center">
          <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
            <FileText className="size-5" />
          </div>
          <h3 className="mt-3 text-[14px] font-medium text-fg">No invoices yet</h3>
          <p className="mt-1 text-[12.5px] text-fg-muted">
            Invoices for this patient will show up here.
          </p>
        </div>
      )}

      {dt.query.error && (
        <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
          Couldn't load invoices: {(dt.query.error as Error).message}
        </div>
      )}

      {total > 0 && (
        <div className="flex flex-col items-center justify-between gap-3 border-t border-hairline px-4 py-3 sm:flex-row">
          <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
            <span>Rows per page</span>
            <select
              value={perPage}
              onChange={(e) => {
                setPerPage(Number(e.target.value));
                setPage(1);
              }}
              className="h-8 rounded-md bg-elevated px-2 text-[12.5px] ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            >
              {PAGE_SIZE_OPTIONS.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
            <span className="ml-2">
              {(page - 1) * perPage + 1}–{Math.min(page * perPage, total)} of {total.toLocaleString()}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <Button variant="secondary" size="sm" disabled={page <= 1 || dt.isFetching} onClick={() => setPage(page - 1)}>
              <ChevronLeft className="size-3.5" /> Prev
            </Button>
            <div className="px-2 text-[12.5px] text-fg-muted">
              Page <span className="font-medium text-fg">{page}</span> of {totalPages}
            </div>
            <Button variant="secondary" size="sm" disabled={page >= totalPages || dt.isFetching} onClick={() => setPage(page + 1)}>
              Next <ChevronRight className="size-3.5" />
            </Button>
          </div>
        </div>
      )}

      <InvoiceDetailDialog
        invoiceId={detailId}
        open={detailId !== null}
        onOpenChange={(o) => {
          if (!o) setDetailId(null);
        }}
        canCancel={canCancel}
        canResendSms={canResendSms}
      />

      <CancelInvoiceDialog
        invoice={cancelTarget}
        onClose={() => setCancelTarget(null)}
      />
    </Card>
  );
}

function InvoiceRow({
  inv,
  canCancel,
  onOpen,
  onCancel,
}: {
  inv: Invoice;
  canCancel: boolean;
  onOpen: () => void;
  onCancel: () => void;
}) {
  const stamp = formatTableDate(inv.created_at ?? null);
  const isCancelled = inv.invoice_status_slug === 'cancelled';
  return (
    <TableRow
      className="group cursor-pointer transition-colors hover:bg-surface/40"
      onClick={onOpen}
    >
      <TableCell className="py-2.5 pl-4">
        <div className="flex items-center gap-2">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-cyan/10 text-accent-cyan">
            <FileText className="size-3.5" />
          </div>
          <span className="text-[13px] font-medium text-fg nums-tabular">
            #{inv.invoice_number}
          </span>
        </div>
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted nums-tabular">
        <div>{stamp.date}</div>
        <div className="text-[11px] text-fg-subtle">{stamp.time}</div>
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
        {inv.location_name ?? '—'}
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
        {inv.appointment_type_label ?? '—'}
      </TableCell>
      <TableCell className="py-2.5">
        <InvoiceStatusBadge
          slug={inv.invoice_status_slug ?? null}
          name={inv.invoice_status_name ?? null}
        />
      </TableCell>
      <TableCell className="py-2.5 text-end text-[13px] font-medium text-fg nums-tabular">
        {formatCurrency(inv.total_price)}
      </TableCell>
      <TableCell className="py-2.5 pr-3 text-end">
        <div className="inline-flex items-center gap-0.5">
          <RowIconAction
            icon={Eye}
            label="Display"
            onClick={(e) => {
              e.stopPropagation();
              onOpen();
            }}
          />
          {canCancel && !isCancelled && (
            <RowIconAction
              icon={Ban}
              label="Cancel invoice"
              destructive
              onClick={(e) => {
                e.stopPropagation();
                onCancel();
              }}
            />
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}

function RowIconAction({
  icon: Icon,
  label,
  onClick,
  destructive,
}: {
  icon: typeof Eye;
  label: string;
  onClick: (e: React.MouseEvent) => void;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        'inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-fg-subtle transition-colors',
        'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
        destructive ? 'hover:text-danger' : 'hover:text-fg',
      )}
    >
      <Icon className="size-3.5" />
    </button>
  );
}

function InvoiceStatusBadge({ slug, name }: { slug: string | null; name: string | null }) {
  if (!name) return null;
  const tone: 'success' | 'warning' | 'danger' | 'neutral' | 'brand' =
    slug === 'paid'
      ? 'success'
      : slug === 'cancelled'
        ? 'danger'
        : slug === 'pending'
          ? 'warning'
          : 'brand';
  return (
    <Badge variant={tone} dot>
      {name}
    </Badge>
  );
}

/**
 * Standalone cancel-confirm modal — same shape the global invoices page
 * uses. Kept inline so this component stays self-contained.
 */
function CancelInvoiceDialog({
  invoice,
  onClose,
}: {
  invoice: Invoice | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const cancelMut = useMutation({
    mutationFn: (id: number) => api.post<unknown>(`/api/invoices/${id}/cancel`),
    onSuccess: () => {
      toast.success('Invoice cancelled.');
      qc.invalidateQueries({ queryKey: ['invoices'] });
      onClose();
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not cancel invoice'),
  });

  const open = invoice !== null;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !cancelMut.isPending && onClose()}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={AlertTriangle}
          title="Cancel invoice?"
          description="This marks the invoice as cancelled. The action is logged and typically irreversible."
          tone="danger"
        />
        {invoice && (
          <div className="px-5 py-4">
            <p className="text-[13px] text-fg-muted">
              Invoice{' '}
              <span className="font-medium text-fg">#{invoice.invoice_number}</span>
              {' will be cancelled.'}
            </p>
          </div>
        )}
        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={onClose}
            disabled={cancelMut.isPending}
          >
            Keep
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={() => invoice && cancelMut.mutate(invoice.id)}
            disabled={cancelMut.isPending}
          >
            {cancelMut.isPending && <Loader2 className="size-4 animate-spin" />}
            Cancel invoice
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
