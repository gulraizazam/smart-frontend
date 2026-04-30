import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import {
  Box,
  CalendarDays,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Filter,
  Search,
  Stethoscope,
  Tag,
  X,
} from 'lucide-react';
import { ApiError, downloadBlob } from '@/lib/api';
import {
  type AdditionRequest,
  type AdditionResponse,
  type DoctorSalesRequest,
  type DoctorSalesResponse,
  type InventoryFilters,
  type InventoryReportType,
  type SalesRequest,
  type SalesResponse,
  type StockRequest,
  type StockResponse,
  buildAdditionExportBody,
  buildDateRange,
  buildDoctorSalesExportBody,
  buildSalesExportBody,
  buildStockExportBody,
  fetchAdditionReport,
  fetchDoctorSalesReport,
  fetchDoctorsForCentres,
  fetchInventoryFilters,
  fetchSalesReport,
  fetchStockReport,
  paymentModeLabel,
} from '@/lib/reports/inventory-api';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBox } from '@/components/ui/error-box';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { FilterPill } from '@/components/filters/filter-pill';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';

const REPORT_TABS: Array<{ key: InventoryReportType; label: string }> = [
  { key: 'stock', label: 'Stock' },
  { key: 'sales', label: 'Sales' },
  { key: 'doctor-sales', label: 'Doctor Sales' },
  { key: 'addition', label: 'Stock Addition' },
];

function defaultDateRange(): { from: string; to: string } {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - 30);
  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  };
}

export default function InventoryReportPage() {
  const { has } = usePermissions();
  const canView = has('inventory_report_manage');

  const [reportType, setReportType] = useState<InventoryReportType>('stock');
  const initial = useMemo(defaultDateRange, []);
  const [dateFrom, setDateFrom] = useState(initial.from);
  const [dateTo, setDateTo] = useState(initial.to);
  const [centreIds, setCentreIds] = useState<number[]>([]);
  const [brandId, setBrandId] = useState<string>('');
  const [doctorId, setDoctorId] = useState<string>('');
  const [search, setSearch] = useState('');

  const filters = useQuery({
    queryKey: ['reports', 'inventory', 'filters'] as const,
    queryFn: ({ signal }) => fetchInventoryFilters(signal),
    enabled: canView,
  });

  const doctorsForCentres = useQuery({
    queryKey: ['reports', 'inventory', 'doctors', centreIds] as const,
    queryFn: ({ signal }) => fetchDoctorsForCentres(centreIds, signal),
    enabled: canView && reportType === 'doctor-sales' && centreIds.length > 0,
    placeholderData: keepPreviousData,
  });

  const doctorOptions = useMemo(() => {
    if (centreIds.length > 0) return doctorsForCentres.data ?? [];
    return filters.data?.doctors ?? [];
  }, [centreIds, doctorsForCentres.data, filters.data?.doctors]);

  // Drop the chosen doctor when it falls out of the narrowed list.
  useEffect(() => {
    if (!doctorId) return;
    if (doctorOptions.length === 0 && centreIds.length > 0 && !doctorsForCentres.isLoading) {
      setDoctorId('');
      return;
    }
    const stillPresent = doctorOptions.some((d) => String(d.id) === doctorId);
    if (!stillPresent && doctorOptions.length > 0) setDoctorId('');
  }, [doctorOptions, doctorId, centreIds.length, doctorsForCentres.isLoading]);

  const baseReq = () => ({
    centre_id: centreIds,
    date_range: buildDateRange(dateFrom, dateTo),
  });

  const stockReq = (): StockRequest => ({
    ...baseReq(),
    brand_id: brandId ? Number(brandId) : null,
  });
  const salesReq = (): SalesRequest => ({ ...baseReq() });
  const doctorSalesReq = (): DoctorSalesRequest => ({
    ...baseReq(),
    doctor_id: doctorId ? Number(doctorId) : null,
  });
  const additionReq = (): AdditionRequest => ({
    ...baseReq(),
    brand_id: brandId ? Number(brandId) : null,
  });

  const stockMut = useMutation({
    mutationFn: () => fetchStockReport(stockReq()),
    onError: (e) => toast.error((e as ApiError).message || 'Could not load stock report'),
  });
  const salesMut = useMutation({
    mutationFn: () => fetchSalesReport(salesReq()),
    onError: (e) => toast.error((e as ApiError).message || 'Could not load sales report'),
  });
  const doctorSalesMut = useMutation({
    mutationFn: () => fetchDoctorSalesReport(doctorSalesReq()),
    onError: (e) => toast.error((e as ApiError).message || 'Could not load doctor-sales report'),
  });
  const additionMut = useMutation({
    mutationFn: () => fetchAdditionReport(additionReq()),
    onError: (e) => toast.error((e as ApiError).message || 'Could not load addition report'),
  });

  const activeMut =
    reportType === 'stock'
      ? stockMut
      : reportType === 'sales'
        ? salesMut
        : reportType === 'doctor-sales'
          ? doctorSalesMut
          : additionMut;

  // Auto-load when the report type changes.
  useEffect(() => {
    if (!canView || !dateFrom || !dateTo) return;
    activeMut.mutate();
    setSearch('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportType, canView]);

  const clearFilters = () => {
    const def = defaultDateRange();
    setDateFrom(def.from);
    setDateTo(def.to);
    setCentreIds([]);
    setBrandId('');
    setDoctorId('');
    setSearch('');
  };

  const hasFilters =
    centreIds.length > 0 ||
    brandId !== '' ||
    doctorId !== '' ||
    search.trim() !== '' ||
    dateFrom !== initial.from ||
    dateTo !== initial.to;

  const showBrand = reportType === 'stock' || reportType === 'addition';
  const showDoctor = reportType === 'doctor-sales';

  const exportBody = (format: 'pdf' | 'excel') => {
    if (reportType === 'stock') return buildStockExportBody(stockReq(), format);
    if (reportType === 'sales') return buildSalesExportBody(salesReq(), format);
    if (reportType === 'doctor-sales')
      return buildDoctorSalesExportBody(doctorSalesReq(), format);
    return buildAdditionExportBody(additionReq(), format);
  };

  const exportUrl = `/api/reports/inventory/${reportType}/export`;

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Inventory Report</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view this report.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Inventory Report</h1>
        <p className="text-[12.5px] text-fg-subtle">
          Stock movement, sales, doctor-attributed sales, and stock additions across centres.
        </p>
      </div>

      <Card className="px-2 py-1.5">
        <div className="flex flex-wrap gap-1">
          {REPORT_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setReportType(t.key)}
              className={cn(
                'h-8 rounded-md px-3 text-[12.5px] font-medium transition-colors',
                reportType === t.key
                  ? 'bg-accent-cyan/10 text-accent-cyan ring-1 ring-inset ring-accent-cyan/30'
                  : 'text-fg-muted hover:bg-surface hover:text-fg',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </Card>

      <Card className="px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <CentresPill
            options={filters.data?.locations ?? []}
            value={centreIds}
            onChange={setCentreIds}
            loading={filters.isLoading}
          />
          {showBrand && (
            <FilterSelect
              icon={Tag}
              label="Brand"
              placeholder="All brands"
              value={brandId}
              onChange={setBrandId}
              options={(filters.data?.brands ?? []).map((b) => ({ value: String(b.id), label: b.name }))}
              loading={filters.isLoading}
            />
          )}
          {showDoctor && (
            <FilterSelect
              icon={Stethoscope}
              label="Doctor"
              placeholder={
                centreIds.length > 0 && doctorOptions.length === 0 && !doctorsForCentres.isLoading
                  ? 'No doctors in selected centres'
                  : 'All doctors'
              }
              value={doctorId}
              onChange={setDoctorId}
              options={doctorOptions.map((d) => ({ value: String(d.id), label: d.name }))}
              loading={filters.isLoading || doctorsForCentres.isLoading}
            />
          )}
          <FilterPill
            icon={CalendarDays}
            label="Date range"
            value={formatDateRangeLabel(dateFrom, dateTo)}
            onClear={() => {
              const def = defaultDateRange();
              setDateFrom(def.from);
              setDateTo(def.to);
            }}
            popoverWidth="w-[300px]"
            popover={
              <DateRangePicker
                from={dateFrom}
                to={dateTo}
                presets={['last7days', 'thisweek', 'thismonth', 'lastmonth', 'last30days']}
                onChange={(from, to) => {
                  setDateFrom(from);
                  setDateTo(to);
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
          <div className="ml-auto flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!dateFrom || !dateTo}
              onClick={() =>
                downloadBlob('POST', exportUrl, exportBody('pdf'))
                  .catch((e) => toast.error((e as ApiError).message || 'Could not export PDF'))
              }
            >
              <FileText className="size-3.5" /> PDF
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!dateFrom || !dateTo}
              onClick={() =>
                downloadBlob('POST', exportUrl, exportBody('excel'))
                  .catch((e) => toast.error((e as ApiError).message || 'Could not export Excel'))
              }
            >
              <FileSpreadsheet className="size-3.5" /> Excel
            </Button>
            <Button
              size="sm"
              onClick={() => activeMut.mutate()}
              disabled={activeMut.isPending || filters.isLoading || !dateFrom || !dateTo}
            >
              {activeMut.isPending && <Spinner />} Load report
            </Button>
          </div>
        </div>
      </Card>

      {filters.error && (
        <ErrorBox>Couldn't load filters: {(filters.error as Error).message}</ErrorBox>
      )}

      {reportType === 'stock' && (
        <StockResult data={stockMut.data} isPending={stockMut.isPending} search={search} setSearch={setSearch} />
      )}
      {reportType === 'sales' && (
        <SalesResult data={salesMut.data} isPending={salesMut.isPending} search={search} setSearch={setSearch} />
      )}
      {reportType === 'doctor-sales' && (
        <DoctorSalesResult data={doctorSalesMut.data} isPending={doctorSalesMut.isPending} search={search} setSearch={setSearch} />
      )}
      {reportType === 'addition' && (
        <AdditionResult data={additionMut.data} isPending={additionMut.isPending} search={search} setSearch={setSearch} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Stock Report — opening / additions / sold / remaining per product
// ---------------------------------------------------------------------------

function StockResult({
  data,
  isPending,
  search,
  setSearch,
}: {
  data: StockResponse | undefined;
  isPending: boolean;
  search: string;
  setSearch: (v: string) => void;
}) {
  const rows = data?.rows ?? [];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.product_name.toLowerCase().includes(q));
  }, [rows, search]);

  return (
    <>
      <ResultCard
        title="Stock"
        icon={Box}
        countLabel={`${filtered.length} of ${rows.length} ${rows.length === 1 ? 'product' : 'products'}`}
        search={search}
        setSearch={setSearch}
        searchPlaceholder="Search product…"
      >
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[40%] pl-4">Product</TableHead>
              <TableHead className="w-[12%] text-end">Opening</TableHead>
              <TableHead className="w-[12%] text-end">Addition</TableHead>
              <TableHead className="w-[12%] text-end">Total stock</TableHead>
              <TableHead className="w-[12%] text-end">Sold</TableHead>
              <TableHead className="w-[12%] pr-4 text-end">Remaining</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending && rows.length === 0 && <SkeletonRows columns={6} />}
            {!isPending && filtered.length === 0 && (
              <EmptyRow columns={6} search={search} fallback="No stock movement for these filters." />
            )}
            {filtered.map((r, i) => (
              <TableRow key={`${r.product_name}-${i}`}>
                <TableCell className="py-2.5 pl-4 text-[13px] font-medium text-fg">{r.product_name}</TableCell>
                <TableCell className="text-end text-[12.5px] tabular-nums text-fg-muted">{r.opening_stock}</TableCell>
                <TableCell className="text-end text-[12.5px] tabular-nums text-fg-muted">{r.addition}</TableCell>
                <TableCell className="text-end text-[12.5px] tabular-nums text-fg">{r.total_stock}</TableCell>
                <TableCell className="text-end text-[12.5px] tabular-nums text-fg-muted">{r.sold_stock}</TableCell>
                <TableCell className="pr-4 text-end text-[13px] font-semibold tabular-nums text-fg">
                  {r.remaining_stock}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ResultCard>
    </>
  );
}

// ---------------------------------------------------------------------------
// Sales Report — orders + payment mode totals
// ---------------------------------------------------------------------------

function SalesResult({
  data,
  isPending,
  search,
  setSearch,
}: {
  data: SalesResponse | undefined;
  isPending: boolean;
  search: string;
  setSearch: (v: string) => void;
}) {
  const rows = data?.rows ?? [];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.product_name.toLowerCase().includes(q) ||
        r.purchased_by.toLowerCase().includes(q) ||
        r.location_name.toLowerCase().includes(q) ||
        String(r.order_id).includes(q),
    );
  }, [rows, search]);

  return (
    <>
      <ResultCard
        title="Sales"
        icon={Box}
        countLabel={`${filtered.length} of ${rows.length} ${rows.length === 1 ? 'order' : 'orders'}`}
        search={search}
        setSearch={setSearch}
        searchPlaceholder="Search product / patient / centre…"
      >
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[8%] pl-4">Order #</TableHead>
              <TableHead className="w-[12%]">Date</TableHead>
              <TableHead className="w-[14%]">Centre</TableHead>
              <TableHead className="w-[18%]">Purchased by</TableHead>
              <TableHead className="w-[20%]">Product</TableHead>
              <TableHead className="w-[8%] text-end">Qty</TableHead>
              <TableHead className="w-[10%]">Payment</TableHead>
              <TableHead className="w-[10%] pr-4 text-end">Revenue</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending && rows.length === 0 && <SkeletonRows columns={8} />}
            {!isPending && filtered.length === 0 && (
              <EmptyRow columns={8} search={search} fallback="No orders for these filters." />
            )}
            {filtered.map((r) => (
              <TableRow key={r.order_id}>
                <TableCell className="py-2.5 pl-4 text-[12.5px] tabular-nums text-fg-muted">{r.order_id}</TableCell>
                <TableCell className="text-[12px] tabular-nums text-fg-muted">
                  {r.order_date ? r.order_date.slice(0, 10) : '—'}
                </TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">{r.location_name}</TableCell>
                <TableCell className="text-[13px] font-medium text-fg">{r.purchased_by}</TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">{r.product_name}</TableCell>
                <TableCell className="text-end text-[12.5px] tabular-nums text-fg-muted">{r.quantity}</TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">{paymentModeLabel(r.payment_mode)}</TableCell>
                <TableCell className="pr-4 text-end text-[13px] font-semibold tabular-nums text-fg">
                  {formatCurrency(r.total_revenue)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ResultCard>
    </>
  );
}

// ---------------------------------------------------------------------------
// Doctor Sales Report — sales grouped by doctor
// ---------------------------------------------------------------------------

function DoctorSalesResult({
  data,
  isPending,
  search,
  setSearch,
}: {
  data: DoctorSalesResponse | undefined;
  isPending: boolean;
  search: string;
  setSearch: (v: string) => void;
}) {
  const rows = data?.rows ?? [];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.doctor_name.toLowerCase().includes(q));
  }, [rows, search]);

  return (
    <>
      <ResultCard
        title="Doctor sales"
        icon={Stethoscope}
        countLabel={`${filtered.length} of ${rows.length} ${rows.length === 1 ? 'doctor' : 'doctors'}`}
        search={search}
        setSearch={setSearch}
        searchPlaceholder="Search doctor…"
      >
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[24%] pl-4">Doctor</TableHead>
              <TableHead className="w-[28%]">Product</TableHead>
              <TableHead className="w-[10%] text-end">Qty</TableHead>
              <TableHead className="w-[14%] text-end">Subtotal</TableHead>
              <TableHead className="w-[24%] pr-4">Order dates</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending && rows.length === 0 && <SkeletonRows columns={5} />}
            {!isPending && filtered.length === 0 && (
              <EmptyRow columns={5} search={search} fallback="No doctor sales for these filters." />
            )}
            {filtered.map((doctor) => (
              <DoctorSalesGroup key={doctor.doctor_name} doctor={doctor} />
            ))}
          </TableBody>
        </Table>
      </ResultCard>
    </>
  );
}

function DoctorSalesGroup({ doctor }: { doctor: DoctorSalesResponse['rows'][number] }) {
  const products = doctor.product_sales;
  if (products.length === 0) {
    return (
      <TableRow>
        <TableCell className="pl-4 py-2.5 text-[13px] font-medium text-fg">{doctor.doctor_name}</TableCell>
        <TableCell colSpan={4} className="text-[12.5px] text-fg-muted">No products</TableCell>
      </TableRow>
    );
  }
  return (
    <>
      {products.map((p, i) => (
        <TableRow key={`${doctor.doctor_name}-${i}`}>
          <TableCell className="pl-4 py-2 text-[13px] font-medium text-fg">
            {i === 0 ? doctor.doctor_name : ''}
          </TableCell>
          <TableCell className="text-[12.5px] text-fg-muted">{p.product_name}</TableCell>
          <TableCell className="text-end text-[12.5px] tabular-nums text-fg-muted">{p.total_quantity}</TableCell>
          <TableCell className="text-end text-[12.5px] tabular-nums text-fg">{formatCurrency(p.subtotal)}</TableCell>
          <TableCell className="pr-4 text-[12px] text-fg-subtle">
            {p.order_dates.length > 0 ? p.order_dates.join(', ') : '—'}
          </TableCell>
        </TableRow>
      ))}
      <TableRow className="bg-surface/40">
        <TableCell colSpan={3} className="pl-4 py-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-fg-subtle">
          Subtotal — {doctor.doctor_name}
        </TableCell>
        <TableCell className="text-end text-[13px] font-semibold tabular-nums text-fg">
          {formatCurrency(doctor.grand_total)}
        </TableCell>
        <TableCell className="pr-4" />
      </TableRow>
    </>
  );
}

// ---------------------------------------------------------------------------
// Addition Report — stock-IN events
// ---------------------------------------------------------------------------

function AdditionResult({
  data,
  isPending,
  search,
  setSearch,
}: {
  data: AdditionResponse | undefined;
  isPending: boolean;
  search: string;
  setSearch: (v: string) => void;
}) {
  const rows = data?.rows ?? [];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) => r.product_name.toLowerCase().includes(q) || r.location_name.toLowerCase().includes(q),
    );
  }, [rows, search]);

  return (
    <>
      <ResultCard
        title="Stock additions"
        icon={Box}
        countLabel={`${filtered.length} of ${rows.length} ${rows.length === 1 ? 'event' : 'events'}`}
        search={search}
        setSearch={setSearch}
        searchPlaceholder="Search product / centre…"
      >
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[40%] pl-4">Product</TableHead>
              <TableHead className="w-[30%]">Centre</TableHead>
              <TableHead className="w-[15%] text-end">Qty added</TableHead>
              <TableHead className="w-[15%] pr-4">Date</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending && rows.length === 0 && <SkeletonRows columns={4} />}
            {!isPending && filtered.length === 0 && (
              <EmptyRow columns={4} search={search} fallback="No stock additions for these filters." />
            )}
            {filtered.map((r, i) => (
              <TableRow key={`${r.product_name}-${i}`}>
                <TableCell className="py-2.5 pl-4 text-[13px] font-medium text-fg">{r.product_name}</TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">{r.location_name}</TableCell>
                <TableCell className="text-end text-[13px] font-semibold tabular-nums text-fg">{r.quantity}</TableCell>
                <TableCell className="pr-4 text-[12px] tabular-nums text-fg-muted">
                  {r.created_at ? r.created_at.slice(0, 10) : '—'}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ResultCard>
    </>
  );
}

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------

function ResultCard({
  title,
  icon: Icon,
  countLabel,
  search,
  setSearch,
  searchPlaceholder,
  children,
}: {
  title: string;
  icon: typeof Box;
  countLabel: string;
  search: string;
  setSearch: (v: string) => void;
  searchPlaceholder: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <Icon className="size-4 text-accent-cyan" /> {title}
          <span className="text-[11.5px] font-normal text-fg-subtle">{countLabel}</span>
        </h2>
        <label className="inline-flex items-center gap-1.5 text-[12px] text-fg-muted">
          <Search className="size-3.5 text-fg-subtle" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={searchPlaceholder}
            className="h-8 w-72 rounded-md bg-elevated px-2 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
        </label>
      </header>
      {children}
    </Card>
  );
}

function SkeletonRows({ columns }: { columns: number }) {
  return (
    <>
      {Array.from({ length: 6 }).map((_, i) => (
        <TableRow key={`sk-${i}`}>
          {Array.from({ length: columns }).map((__, j) => (
            <TableCell key={j} className="py-2.5">
              <Skeleton className="h-4 w-24" />
            </TableCell>
          ))}
        </TableRow>
      ))}
    </>
  );
}

function EmptyRow({ columns, search, fallback }: { columns: number; search: string; fallback: string }) {
  return (
    <TableRow>
      <TableCell colSpan={columns} className="py-12 text-center text-[13px] text-fg-muted">
        {search ? `No rows match "${search}".` : fallback}
      </TableCell>
    </TableRow>
  );
}

function FilterSelect({
  icon: Icon,
  label,
  placeholder,
  value,
  onChange,
  options,
  loading,
}: {
  icon?: typeof Stethoscope;
  label: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  loading: boolean;
}) {
  return (
    <label className="inline-flex h-8 items-center gap-1 rounded-lg bg-elevated px-2 text-[12.5px] text-fg-muted shadow-xs ring-1 ring-inset ring-hairline">
      {Icon && <Icon className="size-3.5 text-fg-subtle" />}
      <span className="text-[11px] font-medium text-fg-subtle">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={loading}
        className="bg-transparent pr-1 text-fg focus:outline-none disabled:opacity-50"
      >
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function CentresPill({
  options,
  value,
  onChange,
  loading,
}: {
  options: InventoryFilters['locations'];
  value: number[];
  onChange: (next: number[]) => void;
  loading: boolean;
}) {
  const [open, setOpen] = useState(false);
  const allSelected = value.length === 0;
  const triggerLabel = allSelected
    ? 'All centres'
    : value.length === 1
      ? options.find((o) => o.id === value[0])?.name ?? `${value.length} centre`
      : `${value.length} centres`;
  const toggle = (id: number) => {
    if (value.includes(id)) onChange(value.filter((v) => v !== id));
    else onChange([...value, id]);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={loading}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] shadow-xs ring-1 ring-inset transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
            !allSelected
              ? 'bg-accent-cyan/10 ring-accent-cyan/30 text-fg'
              : 'bg-elevated ring-hairline text-fg-muted hover:text-fg',
            'disabled:opacity-50',
          )}
        >
          <Filter className="size-3.5" />
          <span className="font-medium text-fg-subtle text-[11px]">Centres</span>
          <span className="text-fg">{triggerLabel}</span>
          <ChevronDown className="size-3 text-fg-subtle" />
        </button>
      </PopoverTrigger>
      <PopoverContent inline className="w-[260px] p-0">
        <div className="border-b border-hairline px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
          Centres
        </div>
        <div className="max-h-[280px] overflow-y-auto py-1">
          <button
            type="button"
            onClick={() => onChange([])}
            className={cn(
              'flex w-full items-center gap-2 px-3 py-1.5 text-[12.5px] hover:bg-surface',
              allSelected && 'font-medium text-accent-cyan',
            )}
          >
            <input type="checkbox" readOnly checked={allSelected} className="size-3.5" />
            All centres
          </button>
          {options.map((o) => {
            const checked = value.includes(o.id);
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => toggle(o.id)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-[12.5px] hover:bg-surface"
              >
                <input type="checkbox" readOnly checked={checked} className="size-3.5" />
                <span className="truncate text-fg">{o.name}</span>
              </button>
            );
          })}
          {options.length === 0 && (
            <p className="px-3 py-3 text-center text-[12px] text-fg-subtle">No centres available.</p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
