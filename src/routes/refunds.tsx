import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { CalendarDays, History, MapPin, Pencil, Plus, RotateCcw, Search, X } from 'lucide-react';
import { RowIconAction } from '@/components/ui/row-icon-action';
import { ApiError } from '@/lib/api';
import { initials } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import {
  normaliseLocations,
  useGlobalRefundsDatatable,
  type GlobalRefundRow,
  type GlobalRefundsQuery,
} from '@/lib/refunds-api';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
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
import { Skeleton } from '@/components/ui/skeleton';
import { DataTablePagination } from '@/components/ui/data-table-pagination';
import { FilterPill } from '@/components/filters/filter-pill';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import { RefundCreateDialog } from '@/components/refunds/refund-create-dialog';
import { RefundEditDialog } from '@/components/refunds/refund-edit-dialog';
import { RefundHistoryDialog } from '@/components/refunds/refund-history-dialog';

export default function RefundsPage() {
  const { has } = usePermissions();
  // Page-entry gate uses the new dotted catalog; the API enforces
  // the same gate server-side and turns a missing perm into a 403.
  const canManage = has('refunds.list.view');
  const canCreate = has('refunds.create');

  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [packageIdSearch, setPackageIdSearch] = useState('');
  const [locationId, setLocationId] = useState<number | undefined>(undefined);
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  const [editPackageId, setEditPackageId] = useState<number | null>(null);
  const [historyPackageId, setHistoryPackageId] = useState<number | null>(null);
  const [addRefundOpen, setAddRefundOpen] = useState(false);

  const query: GlobalRefundsQuery = useMemo(
    () => ({
      page,
      perpage: perPage,
      package_id: packageIdSearch ? Number(packageIdSearch) : undefined,
      location_id: locationId,
      created_from: createdFrom || undefined,
      created_to: createdTo || undefined,
    }),
    [page, perPage, packageIdSearch, locationId, createdFrom, createdTo],
  );

  const dt = useGlobalRefundsDatatable(query);
  const rows = dt.data?.data ?? [];
  const meta = dt.data?.meta;
  const permissions = dt.data?.permissions;
  const filterValues = dt.data?.filter_values;
  const locations = useMemo(() => normaliseLocations(filterValues?.locations), [filterValues?.locations]);

  const totalPages = meta && meta.perpage > 0 ? Math.max(1, Math.ceil(meta.total / meta.perpage)) : 1;

  const hasFilters =
    packageIdSearch !== '' || locationId !== undefined || createdFrom !== '' || createdTo !== '';

  const clearFilters = () => {
    setPackageIdSearch('');
    setLocationId(undefined);
    setCreatedFrom('');
    setCreatedTo('');
    setPage(1);
  };

  if (!canManage) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Refunds</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view refunds.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Refunds</h1>
          <p className="text-[12.5px] text-fg-subtle">
            Plans with one or more refund records. Filter by plan, centre, or refund date.
          </p>
        </div>
        {canCreate && (
          <Button size="sm" onClick={() => setAddRefundOpen(true)}>
            <Plus className="size-3.5" /> Add Refund
          </Button>
        )}
      </div>

      <Card className="px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <label className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-elevated px-2 text-[12.5px] text-fg-muted shadow-xs ring-1 ring-inset ring-hairline">
            <Search className="size-3.5 text-fg-subtle" />
            <span className="text-[11px] font-medium text-fg-subtle">Plan #</span>
            <input
              type="text"
              inputMode="numeric"
              value={packageIdSearch}
              onChange={(e) => {
                setPackageIdSearch(e.target.value.replace(/[^\d]/g, ''));
                setPage(1);
              }}
              placeholder="e.g. 12345"
              className="w-24 bg-transparent text-fg focus:outline-none"
            />
          </label>

          <FilterPill
            icon={MapPin}
            label="Centre"
            value={
              locationId
                ? locations.find((l) => l.id === locationId)?.name ?? `#${locationId}`
                : 'All centres'
            }
            onClear={() => {
              setLocationId(undefined);
              setPage(1);
            }}
            popoverWidth="w-[260px]"
            popover={
              <div className="max-h-[300px] overflow-y-auto py-1">
                <button
                  type="button"
                  onClick={() => {
                    setLocationId(undefined);
                    setPage(1);
                  }}
                  className="flex w-full items-center px-3 py-1.5 text-[12.5px] hover:bg-surface"
                >
                  All centres
                </button>
                {locations.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => {
                      setLocationId(l.id);
                      setPage(1);
                    }}
                    className="flex w-full items-center px-3 py-1.5 text-[12.5px] text-fg hover:bg-surface"
                  >
                    {l.name}
                  </button>
                ))}
                {locations.length === 0 && (
                  <p className="px-3 py-3 text-center text-[12px] text-fg-subtle">No centres available.</p>
                )}
              </div>
            }
          />

          <FilterPill
            icon={CalendarDays}
            label="Refund date"
            value={createdFrom && createdTo ? formatDateRangeLabel(createdFrom, createdTo) : 'Any time'}
            onClear={() => {
              setCreatedFrom('');
              setCreatedTo('');
              setPage(1);
            }}
            popoverWidth="w-[300px]"
            popover={
              <DateRangePicker
                from={createdFrom}
                to={createdTo}
                presets={['last7days', 'thisweek', 'thismonth', 'lastmonth', 'last30days']}
                onChange={(from, to) => {
                  setCreatedFrom(from);
                  setCreatedTo(to);
                  setPage(1);
                }}
              />
            }
          />

          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg"
            >
              <X className="size-3.5" /> Reset
            </button>
          )}
        </div>
      </Card>

      {dt.error && <ErrorBox>{(dt.error as ApiError).message || 'Failed to load refunds.'}</ErrorBox>}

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
              <TableHead className="pl-4">Patient</TableHead>
              <TableHead className="w-[8%]">Plan #</TableHead>
              <TableHead className="w-[14%]">Centre</TableHead>
              <TableHead className="w-[10%] text-end">Plan total</TableHead>
              <TableHead className="w-[10%] text-end">Cash in</TableHead>
              <TableHead className="w-[10%] text-end">Refunded</TableHead>
              <TableHead className="w-[8%]">Settled</TableHead>
              <TableHead className="w-[14%]">Last refund</TableHead>
              <TableHead className="w-[8%] pr-4 text-end">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {dt.isPending && rows.length === 0 &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4">
                    <div className="flex items-center gap-3">
                      <Skeleton className="size-8 rounded-full" />
                      <Skeleton className="h-4 w-32" />
                    </div>
                  </TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-16" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="py-2.5 text-end"><Skeleton className="ml-auto h-4 w-16" /></TableCell>
                  <TableCell className="py-2.5 text-end"><Skeleton className="ml-auto h-4 w-16" /></TableCell>
                  <TableCell className="py-2.5 text-end"><Skeleton className="ml-auto h-4 w-16" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-12" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-32" /></TableCell>
                  <TableCell className="py-2.5 pr-4"><Skeleton className="ml-auto h-4 w-14" /></TableCell>
                </TableRow>
              ))}
            {!dt.isPending && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={9} className="py-12 text-center text-[13px] text-fg-muted">
                  No refunds found for these filters.
                </TableCell>
              </TableRow>
            )}
            {rows.map((r) => (
              <Row
                key={r.package_id}
                row={r}
                canEdit={(permissions?.edit ?? canCreate) === true}
                onEdit={() => setEditPackageId(r.package_id)}
                onHistory={() => setHistoryPackageId(r.package_id)}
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

      {/* Standalone "Add Refund" dialog — patient + plan picker first. */}
      <RefundCreateDialog
        packageId={null}
        open={addRefundOpen}
        onOpenChange={setAddRefundOpen}
      />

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

function Row({
  row,
  canEdit,
  onEdit,
  onHistory,
}: {
  row: GlobalRefundRow;
  canEdit: boolean;
  onEdit: () => void;
  onHistory: () => void;
}) {
  // patient_id is wrapped by `patientSearchStringAdd()` on the server which
  // adds a hash-of-id prefix for the search index; for linking we need the
  // numeric id. Pull the trailing digits out — falls through to '#' if the
  // shape changes.
  const numericPatientId = useMemo(() => {
    const m = String(row.patient_id ?? '').match(/(\d+)$/);
    return m ? Number(m[1]) : null;
  }, [row.patient_id]);

  return (
    <TableRow className="transition-colors hover:bg-surface/40">
      <TableCell className="py-2.5 pl-4">
        <div className="flex items-center gap-3">
          <Avatar className="size-8 shrink-0">
            <AvatarFallback>{initials(row.name ?? '')}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            {numericPatientId ? (
              <Link
                to={`/patients/${numericPatientId}`}
                className="block truncate text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan-hover hover:underline"
              >
                {row.name}
              </Link>
            ) : (
              <div className="truncate text-[13px] font-medium text-fg">{row.name}</div>
            )}
            {row.phone && row.phone !== '-' && (
              <div className="mt-0.5 truncate text-[11.5px] text-fg-subtle nums-tabular">
                {row.phone}
              </div>
            )}
          </div>
        </div>
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] tabular-nums text-fg-muted">
        #{row.package_id}
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted">{row.location_id}</TableCell>
      <TableCell className="py-2.5 text-end text-[12.5px] tabular-nums text-fg-muted">{row.total}</TableCell>
      <TableCell className="py-2.5 text-end text-[12.5px] tabular-nums text-fg-muted">{row.cash_receive}</TableCell>
      <TableCell className="py-2.5 text-end text-[13px] font-semibold tabular-nums text-success">
        {row.refunded.toLocaleString()}
      </TableCell>
      <TableCell className="py-2.5 text-[12px] text-fg-muted">{row.case_setteled}</TableCell>
      <TableCell className="py-2.5 text-[12px] tabular-nums text-fg-muted">{row.created_at}</TableCell>
      <TableCell className="py-2.5 pr-4 text-end">
        <div className="inline-flex items-center gap-0.5">
          {canEdit && <RowIconAction icon={Pencil} label="Edit latest refund" onClick={onEdit} />}
          <RowIconAction icon={History} label="View history" onClick={onHistory} />
        </div>
      </TableCell>
    </TableRow>
  );
}
