import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  Box,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  Plus,
  Search,
  ShoppingBag,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { formatTableDate, initials } from '@/lib/format';
import { FilterPill, ComboPicker, RadioPicker } from '@/components/filters/filter-pill';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import {
  invoicePdfUrl,
  useDeleteOrder,
  useOrdersDatatable,
  type OrderRow,
} from '@/lib/orders-api';
import { OrderCreateDialog } from '@/components/orders/order-create-dialog';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

const STATUS_OPTIONS = [
  { id: 'completed', name: 'Completed' },
  { id: 'pending', name: 'Pending' },
];

/**
 * Orders / Sales — paginated list.
 *
 * First-cut surface: view invoice (HTML or PDF), issue refund, delete.
 * Order create/edit is a substantial multi-line-item form; tracked as a
 * follow-up. The "+ Add order" button is intentionally absent here.
 */
export default function OrdersPage() {
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [centreFilter, setCentreFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [productFilter, setProductFilter] = useState<string>('');
  const [createdFrom, setCreatedFrom] = useState<string>('');
  const [createdTo, setCreatedTo] = useState<string>('');
  const [deleteTarget, setDeleteTarget] = useState<OrderRow | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, centreFilter, statusFilter, productFilter, createdFrom, createdTo, perPage]);

  const createdAtRange = createdFrom || createdTo
    ? `${createdFrom || createdTo} - ${createdTo || createdFrom}`
    : undefined;

  const list = useOrdersDatatable({
    page,
    perpage: perPage,
    phone: debouncedSearch || undefined,
    location_id: centreFilter ? Number(centreFilter) : undefined,
    status: statusFilter || undefined,
    product_id: productFilter ? Number(productFilter) : undefined,
    created_at: createdAtRange,
  });

  const deleteRow = useDeleteOrder();

  const rows = list.data?.data ?? [];
  const total = list.data?.meta?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const perms = list.data?.permissions ?? {};
  const filterValues = list.data?.filter_values ?? {};

  const centreOptions = useMemo(
    () => Object.entries(filterValues.centres ?? {}).map(([id, name]) => ({ id, name: String(name) })),
    [filterValues.centres],
  );

  // `filter_values.products` can come back as either a flat dict
  // ({id: name}) or an array of objects depending on which lookup
  // helper the backend used; normalise both.
  const productOptions = useMemo(() => {
    const raw = filterValues.products ?? {};
    if (Array.isArray(raw)) {
      return raw.map((p) => {
        const obj = p as { id: number | string; name: string };
        return { id: String(obj.id), name: obj.name };
      });
    }
    return Object.entries(raw as Record<string, unknown>).map(([id, name]) => {
      const label = typeof name === 'string' ? name : String((name as { name?: unknown })?.name ?? '');
      return { id, name: label };
    }).filter((o) => o.name);
  }, [filterValues.products]);

  const hasFilters = !!(debouncedSearch || centreFilter || statusFilter || productFilter || createdFrom || createdTo);

  const clearFilters = () => {
    setSearchInput('');
    setCentreFilter('');
    setStatusFilter('');
    setProductFilter('');
    setCreatedFrom('');
    setCreatedTo('');
  };

  const onConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteRow.mutateAsync(deleteTarget.id);
      toast.success('Order removed.');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Orders</h1>
          {total > 0 && (
            <span className="text-[13px] text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> total
            </span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {perms.create !== false && (
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="size-3.5" />
              <span className="hidden xs:inline">New order</span>
              <span className="xs:hidden">New</span>
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <div className="relative min-w-[220px] flex-1 basis-[260px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by patient phone…"
            aria-label="Search orders by patient phone"
            className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
        </div>
        <FilterPill
          icon={ShoppingBag}
          label="Centre"
          value={centreOptions.find((o) => o.id === centreFilter)?.name}
          onClear={() => setCentreFilter('')}
          popover={
            <ComboPicker
              title="Centre"
              options={centreOptions}
              value={centreFilter}
              onChange={setCentreFilter}
            />
          }
        />
        <FilterPill
          icon={Box}
          label="Product"
          value={productOptions.find((o) => o.id === productFilter)?.name}
          onClear={() => setProductFilter('')}
          popover={
            <ComboPicker
              title="Product"
              options={productOptions}
              value={productFilter}
              onChange={setProductFilter}
            />
          }
        />
        <FilterPill
          icon={Tag}
          label="Status"
          value={STATUS_OPTIONS.find((o) => o.id === statusFilter)?.name}
          onClear={() => setStatusFilter('')}
          popover={
            <RadioPicker
              title="Status"
              options={STATUS_OPTIONS}
              value={statusFilter}
              onChange={setStatusFilter}
            />
          }
        />
        <FilterPill
          icon={CalendarPlus}
          label="Date"
          value={formatDateRangeLabel(createdFrom, createdTo)}
          onClear={() => {
            setCreatedFrom('');
            setCreatedTo('');
          }}
          popoverWidth="w-[300px]"
          popover={
            <DateRangePicker
              from={createdFrom}
              to={createdTo}
              presets={['today', 'yesterday', 'last7days', 'thisweek', 'thismonth', 'lastmonth']}
              onChange={(from, to) => {
                setCreatedFrom(from);
                setCreatedTo(to);
              }}
            />
          }
        />
        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          >
            <X className="size-3.5" /> Clear
          </button>
        )}
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="h-10 pl-4 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Order #
              </TableHead>
              <TableHead className="h-10 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Patient
              </TableHead>
              <TableHead className="hidden h-10 w-[160px] md:table-cell text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Centre
              </TableHead>
              <TableHead className="hidden h-10 lg:table-cell text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Products
              </TableHead>
              <TableHead className="h-10 w-[120px] text-end text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Total
              </TableHead>
              <TableHead className="h-10 w-[110px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Status
              </TableHead>
              <TableHead className="hidden h-10 w-[180px] xl:table-cell text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Created
              </TableHead>
              <TableHead className="h-10 w-[170px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading && Array.from({ length: 6 }).map((_, i) => (
              <TableRow key={`sk-${i}`}>
                <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-16" /></TableCell>
                <TableCell className="py-2.5">
                  <div className="flex items-center gap-3">
                    <Skeleton className="size-8 rounded-full" />
                    <Skeleton className="h-4 w-32" />
                  </div>
                </TableCell>
                <TableCell className="hidden py-2.5 md:table-cell"><Skeleton className="h-4 w-32" /></TableCell>
                <TableCell className="hidden py-2.5 lg:table-cell"><Skeleton className="h-4 w-40" /></TableCell>
                <TableCell className="py-2.5 text-end"><Skeleton className="ml-auto h-4 w-20" /></TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                <TableCell className="hidden py-2.5 xl:table-cell"><Skeleton className="h-4 w-32" /></TableCell>
                <TableCell />
              </TableRow>
            ))}
            {!list.isLoading && rows.map((row) => (
              <TableRow key={row.id} className="transition-colors hover:bg-surface/40">
                <TableCell className="py-2.5 pl-4 text-[13px] font-medium text-fg nums-tabular">
                  #{row.id}
                </TableCell>
                <TableCell className="py-2.5">
                  <div className="flex items-center gap-3">
                    <Avatar className="size-8 shrink-0">
                      <AvatarFallback>{initials(row.patient_name ?? '')}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      {row.patient_id ? (
                        <Link
                          to={`/patients/${row.patient_id}`}
                          className="block truncate text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan-hover hover:underline"
                        >
                          {row.patient_name || `#${row.patient_id}`}
                        </Link>
                      ) : (
                        <div className="truncate text-[13px] font-medium text-fg">
                          {row.patient_name || <span className="text-fg-subtle">—</span>}
                        </div>
                      )}
                      {row.patient_phone && (
                        <div className="mt-0.5 truncate text-[11.5px] text-fg-subtle nums-tabular">
                          {row.patient_phone}
                        </div>
                      )}
                    </div>
                  </div>
                </TableCell>
                <TableCell className="hidden py-2.5 text-[12.5px] text-fg-muted md:table-cell">
                  {row.order_have || '—'}
                </TableCell>
                <TableCell className="hidden py-2.5 text-[12.5px] text-fg-muted lg:table-cell">
                  {row.product_names && row.product_names.length > 0 ? (
                    <span className="line-clamp-2" title={row.product_names.join(', ')}>
                      {row.product_names.join(', ')}
                    </span>
                  ) : (
                    '—'
                  )}
                </TableCell>
                <TableCell className="py-2.5 text-end text-[12.5px] nums-tabular text-fg">
                  {row.net_amount ?? row.total_price ?? row.total ?? '—'}
                </TableCell>
                <TableCell className="py-2.5">
                  <StatusPill status={row.status} />
                </TableCell>
                <TableCell className="hidden py-2.5 text-[12.5px] text-fg-muted xl:table-cell whitespace-nowrap">
                  {(() => {
                    const { date, time } = formatTableDate(row.created_at);
                    return (
                      <div className="leading-tight">
                        <div>{date}</div>
                        {time && <div className="text-[11.5px] text-fg-subtle">{time}</div>}
                      </div>
                    );
                  })()}
                </TableCell>
                <TableCell className="py-2.5 pr-3 text-end">
                  <div className="flex items-center justify-end gap-0.5">
                    <RowIconAction
                      icon={Download}
                      label="Download invoice PDF"
                      onClick={() => window.open(invoicePdfUrl(row.id, true), '_blank', 'noopener')}
                    />
                    {perms.delete !== false && (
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
            ))}
            {!list.isLoading && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="py-10 text-center">
                  <div className="mx-auto flex max-w-md flex-col items-center justify-center text-center">
                    <FileText className="size-5 text-fg-subtle" />
                    <div className="mt-2 text-[13px] font-medium text-fg">
                      {hasFilters ? 'No orders match your filters.' : 'No orders yet.'}
                    </div>
                    <div className="mt-1 text-[12px] text-fg-muted">
                      {hasFilters ? 'Try clearing the filters.' : 'New sales will appear here once recorded.'}
                    </div>
                  </div>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-2 text-[12px] text-fg-muted nums-tabular">
            <span>{(page - 1) * perPage + 1}–{Math.min(page * perPage, total)} of {total.toLocaleString()}</span>
            <select
              value={perPage}
              onChange={(e) => setPerPage(Number(e.target.value))}
              className="h-7 rounded-md bg-elevated px-1.5 text-[12px] ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            >
              {PAGE_SIZE_OPTIONS.map((n) => <option key={n} value={n}>{n}/page</option>)}
            </select>
          </div>
          <div className="flex items-center gap-1">
            <Button variant="secondary" size="sm" disabled={page <= 1 || list.isFetching} onClick={() => setPage((p) => Math.max(1, p - 1))}>
              <ChevronLeft className="size-3.5" /> Prev
            </Button>
            <div className="px-2 text-[12px] text-fg-muted">
              Page <span className="font-medium text-fg">{page}</span> of {totalPages}
            </div>
            <Button variant="secondary" size="sm" disabled={page >= totalPages || list.isFetching} onClick={() => setPage((p) => p + 1)}>
              Next <ChevronRight className="size-3.5" />
            </Button>
          </div>
        </div>
      )}

      <OrderCreateDialog open={addOpen} onOpenChange={setAddOpen} />

      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && !deleteRow.isPending && setDeleteTarget(null)}>
        <DialogContent className="max-w-sm p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete order?"
            description={
              deleteTarget
                ? `Order #${deleteTarget.id} will be removed along with its line items. This is irreversible.`
                : 'Confirm to delete.'
            }
          />
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)} disabled={deleteRow.isPending}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={onConfirmDelete} disabled={deleteRow.isPending}>
              {deleteRow.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StatusPill({ status }: { status: OrderRow['status'] }) {
  const label = typeof status === 'string'
    ? status
    : typeof status === 'number'
      ? status === 1 ? 'completed' : 'pending'
      : status === true
        ? 'completed'
        : 'pending';
  const l = label.toLowerCase();
  if (l.includes('complete')) return <Badge variant="success" dot>Completed</Badge>;
  if (l.includes('pending')) return <Badge variant="warning">Pending</Badge>;
  if (l.includes('cancel')) return <Badge variant="danger">Cancelled</Badge>;
  return <Badge variant="neutral">{label}</Badge>;
}

function RowIconAction({
  icon: Icon,
  label,
  onClick,
  destructive,
}: {
  icon: typeof Download;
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
