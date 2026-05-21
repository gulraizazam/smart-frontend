import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, History, Pencil, RotateCcw } from 'lucide-react';
import { RowIconAction } from '@/components/ui/row-icon-action';
import { ApiError } from '@/lib/api';
import { usePermissions } from '@/lib/permissions';
import {
  usePatientLedger,
  usePatientRefundsDatatable,
  type PatientRefundRow,
} from '@/lib/refunds-api';
import { Card } from '@/components/ui/card';
import { ErrorBox } from '@/components/ui/error-box';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { TableSkeleton } from '@/components/ui/table-skeleton';
import { DataTablePagination } from '@/components/ui/data-table-pagination';
import { RefundEditDialog } from '@/components/refunds/refund-edit-dialog';
import { RefundHistoryDialog } from '@/components/refunds/refund-history-dialog';

export default function PatientRefundsPage() {
  const params = useParams();
  const patientId = Number(params.id);
  const { has } = usePermissions();
  // Patient-card scope keeps `patients_refund_manage` (Patients audit
  // owns that token). For the global module fallback, use the new
  // dotted catalog.
  const canManage = has('patients_refund_manage') || has('refunds.list.view');

  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [editPackageId, setEditPackageId] = useState<number | null>(null);
  const [historyPackageId, setHistoryPackageId] = useState<number | null>(null);

  const dt = usePatientRefundsDatatable(patientId, page, perPage);
  const ledger = usePatientLedger(patientId);

  const rows = dt.data?.data ?? [];
  const meta = dt.data?.meta;
  const totalPages = meta && meta.perpage > 0 ? Math.max(1, Math.ceil(meta.total / meta.perpage)) : 1;

  const patient = ledger.data?.data?.patient;
  const advances = ledger.data?.data?.advances ?? [];

  const ledgerSummary = useMemo(() => {
    let cashIn = 0;
    let cashOut = 0;
    let refunded = 0;
    for (const a of advances) {
      const amt = Number(a.cash_amount) || 0;
      if (a.cash_flow === 'in') cashIn += amt;
      else cashOut += amt;
      if (String(a.is_refund) === '1') refunded += amt;
    }
    return { cashIn, cashOut, refunded };
  }, [advances]);

  if (!canManage) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Patient Refunds</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view patient refunds.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            to="/refunds"
            className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12.5px] text-fg-muted hover:bg-surface hover:text-fg"
          >
            <ArrowLeft className="size-3.5" /> Refunds
          </Link>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              {patient?.name ?? `Patient #${patientId}`}
            </h1>
            <p className="text-[12.5px] text-fg-subtle">
              Refunded plans and ledger of advances for this patient.
            </p>
          </div>
        </div>
        {patient && (
          <Link
            to={`/patients/${patientId}`}
            className="inline-flex h-8 items-center rounded-md bg-elevated px-3 text-[12.5px] text-fg-muted shadow-xs ring-1 ring-inset ring-hairline hover:text-fg"
          >
            Patient profile
          </Link>
        )}
      </div>

      {dt.error && <ErrorBox>{(dt.error as ApiError).message || 'Failed to load patient refunds.'}</ErrorBox>}

      {/* Refunded plans datatable */}
      <Card className="overflow-hidden">
        <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
            <RotateCcw className="size-4 text-accent-cyan" /> Refunded plans
            {meta && (
              <span className="text-[11.5px] font-normal text-fg-subtle">
                {meta.total.toLocaleString()} total
              </span>
            )}
          </h2>
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[8%] pl-4">Plan #</TableHead>
              <TableHead className="w-[18%]">Centre</TableHead>
              <TableHead className="w-[12%] text-end">Plan total</TableHead>
              <TableHead className="w-[12%] text-end">Cash in</TableHead>
              <TableHead className="w-[12%] text-end">Cash out</TableHead>
              <TableHead className="w-[12%] text-end">Refunded</TableHead>
              <TableHead className="w-[8%]">Settled</TableHead>
              <TableHead className="w-[10%]">Last refund</TableHead>
              <TableHead className="w-[8%] pr-4 text-end">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {dt.isPending && rows.length === 0 && <TableSkeleton columns={9} rows={4} />}
            {!dt.isPending && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={9} className="py-12 text-center text-[13px] text-fg-muted">
                  No refunded plans for this patient yet.
                </TableCell>
              </TableRow>
            )}
            {rows.map((r) => (
              <PlanRow
                key={r.plan_id}
                row={r}
                onEdit={() => setEditPackageId(r.plan_id)}
                onHistory={() => setHistoryPackageId(r.plan_id)}
              />
            ))}
          </TableBody>
        </Table>
        {meta && (
          <DataTablePagination
            page={page}
            perPage={perPage}
            total={meta.total}
            totalPages={totalPages}
            isFetching={dt.isFetching}
            onPageChange={setPage}
            onPerPageChange={(n) => {
              setPerPage(n);
              setPage(1);
            }}
          />
        )}
      </Card>

      {/* Ledger of advances */}
      <Card className="overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-4 py-3">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
            Ledger
            {ledger.data?.data && (
              <span className="text-[11.5px] font-normal text-fg-subtle">
                {advances.length} entries
              </span>
            )}
          </h2>
          <div className="flex items-center gap-3 text-[12px] tabular-nums">
            <span className="text-fg-muted">
              In: <span className="font-semibold text-fg">{ledgerSummary.cashIn.toLocaleString()}</span>
            </span>
            <span className="text-fg-muted">
              Out: <span className="font-semibold text-fg">{ledgerSummary.cashOut.toLocaleString()}</span>
            </span>
            <span className="text-fg-muted">
              Refunded: <span className="font-semibold text-success">{ledgerSummary.refunded.toLocaleString()}</span>
            </span>
          </div>
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[8%] pl-4">#</TableHead>
              <TableHead className="w-[10%]">Plan</TableHead>
              <TableHead className="w-[10%]">Flow</TableHead>
              <TableHead className="w-[12%] text-end">Amount</TableHead>
              <TableHead className="w-[20%]">Note</TableHead>
              <TableHead className="w-[10%]">Refund</TableHead>
              <TableHead className="w-[10%]">Settled</TableHead>
              <TableHead className="w-[20%] pr-4">Created</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ledger.isPending && advances.length === 0 && <TableSkeleton columns={8} rows={4} />}
            {!ledger.isPending && advances.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="py-12 text-center text-[13px] text-fg-muted">
                  No ledger entries.
                </TableCell>
              </TableRow>
            )}
            {advances.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="py-2 pl-4 text-[12px] tabular-nums text-fg-subtle">{a.id}</TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">
                  {a.package_id ? `#${a.package_id}` : '—'}
                </TableCell>
                <TableCell className="text-[12.5px]">
                  <span
                    className={
                      a.cash_flow === 'in'
                        ? 'rounded bg-success/10 px-1.5 py-0.5 text-[11px] font-medium text-success'
                        : 'rounded bg-danger/10 px-1.5 py-0.5 text-[11px] font-medium text-danger'
                    }
                  >
                    {a.cash_flow.toUpperCase()}
                  </span>
                </TableCell>
                <TableCell className="text-end text-[12.5px] tabular-nums text-fg">
                  {Number(a.cash_amount).toLocaleString()}
                </TableCell>
                <TableCell className="text-[12px] text-fg-muted">
                  <span className="line-clamp-2">{a.refund_note ?? '—'}</span>
                </TableCell>
                <TableCell className="text-[11.5px] text-fg-muted">
                  {String(a.is_refund) === '1' ? 'Yes' : '—'}
                </TableCell>
                <TableCell className="text-[11.5px] text-fg-muted">
                  {String(a.is_setteled) === '1' ? 'Yes' : '—'}
                </TableCell>
                <TableCell className="pr-4 text-[11.5px] tabular-nums text-fg-muted">
                  {a.created_at?.slice(0, 16).replace('T', ' ') ?? '—'}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <RefundEditDialog
        packageId={editPackageId}
        open={editPackageId !== null}
        onOpenChange={(o) => !o && setEditPackageId(null)}
      />

      <RefundHistoryDialog
        packageId={historyPackageId}
        open={historyPackageId !== null}
        onOpenChange={(o) => !o && setHistoryPackageId(null)}
      />
    </div>
  );
}

function PlanRow({
  row,
  onEdit,
  onHistory,
}: {
  row: PatientRefundRow;
  onEdit: () => void;
  onHistory: () => void;
}) {
  return (
    <TableRow>
      <TableCell className="py-2.5 pl-4 text-[12.5px] tabular-nums text-fg-muted">
        #{row.plan_id}
      </TableCell>
      <TableCell className="text-[12.5px] text-fg-muted">{row.location}</TableCell>
      <TableCell className="text-end text-[12.5px] tabular-nums text-fg-muted">{row.total}</TableCell>
      <TableCell className="text-end text-[12.5px] tabular-nums text-fg-muted">{row.cash_in}</TableCell>
      <TableCell className="text-end text-[12.5px] tabular-nums text-fg-muted">{row.cash_out}</TableCell>
      <TableCell className="text-end text-[13px] font-semibold tabular-nums text-success">
        {row.refunded_amount}
      </TableCell>
      <TableCell className="text-[12px] text-fg-muted">{row.case_setteled}</TableCell>
      <TableCell className="text-[12px] tabular-nums text-fg-muted">{row.created_at}</TableCell>
      <TableCell className="pr-4 text-end">
        <div className="inline-flex items-center gap-0.5">
          <RowIconAction icon={Pencil} label="Edit latest refund" onClick={onEdit} />
          <RowIconAction icon={History} label="View history" onClick={onHistory} />
        </div>
      </TableCell>
    </TableRow>
  );
}
