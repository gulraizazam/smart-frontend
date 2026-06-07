import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, History, Loader2, Pencil, Plus, Ticket, Trash2 } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { formatCurrency } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DateTimeCell } from '@/components/ui/date-time-cell';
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
import { api } from '@/lib/api';
import { usePermissions } from '@/lib/permissions';
import {
  useDeleteUserVoucher,
  type UserVoucherDatatableResponse,
  type UserVoucherRow,
} from '@/lib/user-vouchers-api';
import { AssignVoucherDialog } from './patient-action-dialogs';
import { PatientVoucherHistoryDialog } from './patient-voucher-history-dialog';
import { UserVoucherEditDialog } from '@/components/vouchers/user-voucher-edit-dialog';

/**
 * Patient-scoped vouchers tab.
 *
 * Backed by `POST /api/patients/{id}/vouchers-datatable`. Each row gets
 * History (always), Edit (if `can_edit`), Delete (if `can_delete`) — both
 * server-gated when the voucher is already applied to a package.
 */

interface Props {
  patientId: number | string;
  canAssign?: boolean;
}

const PAGE_SIZE = 25;

export function PatientVouchersTable({ patientId, canAssign = true }: Props) {
  const { has } = usePermissions();
  // Per-row history dialog is gated on the patient-module perm; the table
  // itself is already gated on patients.vouchers.view at the tab level.
  const canViewHistory = has('patients.vouchers.view_history');
  const [page, setPage] = useState(1);
  const [assignOpen, setAssignOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserVoucherRow | null>(null);
  const [historyFor, setHistoryFor] = useState<{
    userVoucherId: number;
    label: string;
  } | null>(null);

  const data = useQuery({
    queryKey: ['patients', 'vouchers', patientId, page, PAGE_SIZE],
    placeholderData: keepPreviousData,
    queryFn: () =>
      api.post<UserVoucherDatatableResponse>(
        `/api/patients/${patientId}/vouchers-datatable`,
        { pagination: { page, perpage: PAGE_SIZE } },
        { raw: true },
      ),
  });

  const deleteMut = useDeleteUserVoucher();

  const rows = data.data?.data ?? [];
  const total = data.data?.meta?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const perms = data.data?.permissions ?? {};

  const onConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMut.mutateAsync(deleteTarget.id);
      toast.success('Voucher deleted.');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-13 text-fg-muted">
          <Ticket className="size-4 text-fg-subtle" />
          <span>Vouchers issued to this patient.</span>
        </div>
        {canAssign && perms.create !== false && (
          <Button size="sm" onClick={() => setAssignOpen(true)}>
            <Plus className="size-3.5" /> Assign voucher
          </Button>
        )}
      </div>

      {data.isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-hairline px-4 py-10 text-center text-12p5 text-fg-muted">
          No vouchers issued to this patient yet.
        </div>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow className="border-b border-hairline">
                <TableHead className="pl-3">Voucher type</TableHead>
                <TableHead className="w-[140px] text-end">Total</TableHead>
                <TableHead className="hidden w-[140px] md:table-cell text-end">Consumed</TableHead>
                <TableHead className="w-[140px] text-end">Balance</TableHead>
                <TableHead className="hidden w-[180px] lg:table-cell">Issued</TableHead>
                <TableHead className="w-[170px] pr-3 text-end" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const total = toNumber(row.total_amount) ?? 0;
                const balance = toNumber(row.amount) ?? 0;
                const consumed = Math.max(0, total - balance);
                return (
                  <TableRow key={row.id}>
                    <TableCell className="py-2.5 pl-3 text-13 text-fg">
                      <span className="line-clamp-2">{row.voucher_type || '—'}</span>
                    </TableCell>
                    <TableCell className="py-2.5 text-end text-12p5 nums-tabular text-fg">
                      {formatCurrency(total)}
                    </TableCell>
                    <TableCell className="hidden py-2.5 text-end text-12p5 nums-tabular md:table-cell">
                      {consumed > 0 ? (
                        <span className="text-fg-muted">{formatCurrency(consumed)}</span>
                      ) : (
                        <span className="text-fg-subtle">—</span>
                      )}
                    </TableCell>
                    <TableCell className="py-2.5 text-end text-12p5 nums-tabular">
                      {consumed === 0 ? (
                        <Badge variant="success" dot>{formatCurrency(balance)}</Badge>
                      ) : balance <= 0 ? (
                        <Badge variant="neutral">Used up</Badge>
                      ) : (
                        <span className="font-medium text-fg">{formatCurrency(balance)}</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden py-2.5 text-12p5 text-fg-muted lg:table-cell">
                      <DateTimeCell value={row.created_at} dateOnly />
                    </TableCell>
                    <TableCell className="py-2.5 pr-3 text-end">
                      <div className="inline-flex items-center gap-1">
                        {canViewHistory && (
                          <RowIconAction
                            icon={History}
                            label="View history"
                            onClick={() =>
                              setHistoryFor({
                                userVoucherId: row.id,
                                label: row.voucher_type || `#${row.id}`,
                              })
                            }
                          />
                        )}
                        {row.can_edit && perms.edit !== false && (
                          <RowIconAction
                            icon={Pencil}
                            label="Edit amount"
                            onClick={() => setEditId(row.id)}
                          />
                        )}
                        {row.can_delete && perms.delete !== false && (
                          <RowIconAction
                            icon={Trash2}
                            label="Delete"
                            destructive
                            onClick={() => setDeleteTarget(row)}
                          />
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>

          {totalPages > 1 && (
            <div className="flex items-center justify-between gap-3 px-1">
              <div className="text-12 text-fg-muted nums-tabular">
                {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of {total.toLocaleString()}
              </div>
              <div className="flex items-center gap-1">
                <Button variant="secondary" size="sm" disabled={page <= 1 || data.isFetching} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  <ChevronLeft className="size-3.5" /> Prev
                </Button>
                <div className="px-2 text-12 text-fg-muted">
                  Page <span className="font-medium text-fg">{page}</span> of {totalPages}
                </div>
                <Button variant="secondary" size="sm" disabled={page >= totalPages || data.isFetching} onClick={() => setPage((p) => p + 1)}>
                  Next <ChevronRight className="size-3.5" />
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      <AssignVoucherDialog patientId={patientId} open={assignOpen} onOpenChange={setAssignOpen} />
      <UserVoucherEditDialog
        userVoucherId={editId}
        open={editId != null}
        onOpenChange={(o) => !o && setEditId(null)}
      />
      <PatientVoucherHistoryDialog
        patientId={patientId}
        userVoucherId={historyFor?.userVoucherId ?? null}
        title={historyFor?.label}
        onClose={() => setHistoryFor(null)}
      />

      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && !deleteMut.isPending && setDeleteTarget(null)}>
        <DialogContent className="max-w-sm p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete voucher?"
            description={
              deleteTarget
                ? `“${deleteTarget.voucher_type}” will be removed. Blocked if already applied to any package.`
                : 'Confirm to delete.'
            }
          />
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)} disabled={deleteMut.isPending}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={onConfirmDelete} disabled={deleteMut.isPending}>
              {deleteMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function toNumber(v: unknown): number | null {
  if (v == null) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function RowIconAction({
  icon: Icon,
  label,
  onClick,
  destructive,
}: {
  icon: typeof Pencil;
  label: string;
  onClick: () => void;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        'inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors',
        'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
        destructive ? 'hover:text-danger' : 'hover:text-fg',
      )}
    >
      <Icon className="size-3.5" />
    </button>
  );
}
