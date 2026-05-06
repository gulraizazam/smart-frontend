import { useMemo } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CalendarClock, Package, Search, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import { ApiError } from '@/lib/api';
import {
  buildDateRange,
  fetchDoctorUpsellingDetail,
} from '@/lib/reports/upselling-api';
import { formatCurrency } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { Card } from '@/components/ui/card';
import { ErrorBox } from '@/components/ui/error-box';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

function defaultDateRange(): { from: string; to: string } {
  const to = new Date();
  to.setDate(to.getDate() - 1);
  const from = new Date(to);
  from.setDate(from.getDate() - 30);
  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  };
}

export default function DoctorUpsellingDetailPage() {
  const { has } = usePermissions();
  const canView = has('upselling_report');

  const params = useParams();
  const [searchParams] = useSearchParams();
  const doctorId = Number(params.doctorId ?? 0);

  const initial = useMemo(defaultDateRange, []);
  const dateFrom = searchParams.get('from') || initial.from;
  const dateTo = searchParams.get('to') || initial.to;
  const centresParam = searchParams.get('centres') || '';
  const centreIds = useMemo(
    () =>
      centresParam
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n > 0),
    [centresParam],
  );

  const [search, setSearch] = useState('');

  const detail = useQuery({
    queryKey: [
      'reports',
      'upselling',
      'doctor-detail',
      doctorId,
      centreIds,
      dateFrom,
      dateTo,
    ] as const,
    queryFn: ({ signal }) =>
      fetchDoctorUpsellingDetail(
        doctorId,
        {
          location_id: centreIds,
          date_range: buildDateRange(dateFrom, dateTo),
        },
        signal,
      ),
    enabled: canView && doctorId > 0,
  });

  const rows = detail.data?.rows ?? [];
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.service_name.toLowerCase().includes(q) ||
        r.patient_name.toLowerCase().includes(q),
    );
  }, [rows, search]);

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Doctor Upselling Detail</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view this report.</p>
        </Card>
      </div>
    );
  }

  const backHref = `/reports/upselling${centresParam || searchParams.get('from') ? `?${searchParams.toString()}` : ''}`;

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <Link
          to={backHref}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-elevated px-2.5 text-[12.5px] font-medium text-fg-muted shadow-xs ring-1 ring-inset ring-hairline transition-colors hover:text-fg"
        >
          <ArrowLeft className="size-3.5" /> Back
        </Link>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {detail.data?.doctor_name || 'Doctor Upselling Detail'}
          </h1>
          <p className="text-[12.5px] text-fg-subtle">
            Upsells closed by this doctor between{' '}
            <span className="text-fg">{dateFrom}</span> and{' '}
            <span className="text-fg">{dateTo}</span>
            {centreIds.length > 0 && (
              <>
                {' '}across{' '}
                <span className="text-fg">{centreIds.length}</span> centre
                {centreIds.length === 1 ? '' : 's'}
              </>
            )}
            .
          </p>
        </div>
      </div>

      {detail.error && (
        <ErrorBox>
          Couldn't load detail: {(detail.error as ApiError).message || 'Unknown error'}
        </ErrorBox>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KpiTile
          tone="info"
          icon={Package}
          label="Unique upsellings"
          value={
            detail.isLoading
              ? '—'
              : (detail.data?.unique_upsellings ?? 0).toLocaleString()
          }
        />
        <KpiTile
          tone="success"
          icon={TrendingUp}
          label="Total amount"
          value={detail.isLoading ? '—' : formatCurrency(detail.data?.total_amount ?? 0)}
        />
        <KpiTile
          tone="warning"
          icon={CalendarClock}
          label="Line items"
          value={detail.isLoading ? '—' : rows.length.toLocaleString()}
        />
      </div>

      <Card className="overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
            <Package className="size-4 text-accent-cyan" /> Upselling ledger
            <span className="text-[11.5px] font-normal text-fg-subtle">
              {filteredRows.length} of {rows.length} {rows.length === 1 ? 'row' : 'rows'}
            </span>
          </h2>
          <label className="inline-flex items-center gap-1.5 text-[12px] text-fg-muted">
            <Search className="size-3.5 text-fg-subtle" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search service / patient…"
              className="h-8 w-64 rounded-md bg-elevated px-2 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
          </label>
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[8%] pl-4">#</TableHead>
              <TableHead className="w-[24%]">Patient</TableHead>
              <TableHead className="w-[28%]">Service</TableHead>
              <TableHead className="w-[16%]">Scheduled</TableHead>
              <TableHead className="w-[14%]">Sold at</TableHead>
              <TableHead className="w-[10%] pr-4 text-end">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {detail.isLoading && (
              <>
                {Array.from({ length: 8 }).map((_, i) => (
                  <TableRow key={`sk-${i}`}>
                    {Array.from({ length: 6 }).map((__, j) => (
                      <TableCell key={j} className="py-2.5">
                        <Skeleton className="h-4 w-24" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </>
            )}
            {!detail.isLoading && filteredRows.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="py-12 text-center text-[13px] text-fg-muted">
                  {search
                    ? `No rows match "${search}".`
                    : 'No upsells recorded for this doctor in the selected window.'}
                </TableCell>
              </TableRow>
            )}
            {filteredRows.map((r, i) => (
              <TableRow key={`${r.package_id}-${r.service_id}-${i}`}>
                <TableCell className="py-2 pl-4 text-[12px] tabular-nums text-fg-subtle">
                  {i + 1}
                </TableCell>
                <TableCell className="text-[13px] font-medium text-fg">
                  {r.patient_name || '—'}
                  {r.patient_id !== null && (
                    <span className="ml-1 text-[11px] text-fg-subtle">#{r.patient_id}</span>
                  )}
                </TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">
                  {r.service_name || '—'}
                </TableCell>
                <TableCell className="text-[12.5px] text-fg-muted nums-tabular">
                  {r.scheduled_date ? r.scheduled_date.slice(0, 10) : '—'}
                </TableCell>
                <TableCell className="text-[12.5px] text-fg-muted nums-tabular">
                  {r.sold_at ? r.sold_at.slice(0, 10) : '—'}
                </TableCell>
                <TableCell className="pr-4 text-end text-[13px] font-semibold tabular-nums text-fg">
                  {formatCurrency(r.amount)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

function KpiTile({
  tone,
  icon: Icon,
  label,
  value,
}: {
  tone: 'info' | 'success' | 'warning' | 'danger';
  icon: typeof Package;
  label: string;
  value: string;
}) {
  const accent =
    tone === 'success'
      ? 'border-l-success'
      : tone === 'warning'
        ? 'border-l-accent-amber'
        : tone === 'danger'
          ? 'border-l-danger'
          : 'border-l-accent-cyan';
  return (
    <Card className={`border-l-4 px-3 py-2.5 ${accent}`}>
      <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
        <Icon className="size-3.5" /> {label}
      </div>
      <div className="mt-0.5 text-[18px] font-semibold tabular-nums text-fg">{value}</div>
    </Card>
  );
}
