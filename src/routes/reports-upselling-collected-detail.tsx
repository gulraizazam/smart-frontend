import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, Circle, Package, Search, Wallet } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { fetchDoctorCollectedLedger } from '@/lib/reports/upselling-api';
import { formatCurrency } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { cn } from '@/lib/cn';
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

function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

export function monthLabel(month: string): string {
  const d = new Date(`${month}-01T00:00:00`);
  if (Number.isNaN(d.getTime())) return month;
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export default function DoctorCollectedDetailPage() {
  const { has } = usePermissions();
  const canView = has('upselling_report');

  const params = useParams();
  const [searchParams] = useSearchParams();
  const doctorId = Number(params.doctorId ?? 0);

  const month = searchParams.get('month') || currentMonth();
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

  const ledger = useQuery({
    queryKey: ['reports', 'upselling', 'collected-ledger', doctorId, centreIds, month] as const,
    queryFn: ({ signal }) =>
      fetchDoctorCollectedLedger(doctorId, { location_id: centreIds, month }, signal),
    enabled: canView && doctorId > 0,
  });

  const rows = ledger.data?.rows ?? [];
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) => r.service_name.toLowerCase().includes(q) || r.patient_name.toLowerCase().includes(q),
    );
  }, [rows, search]);

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Collected Detail</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view this report.</p>
        </Card>
      </div>
    );
  }

  const backHref = `/reports/upselling?${searchParams.toString()}`;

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
            {ledger.data?.doctor_name || 'Collected Detail'}
          </h1>
          <p className="text-[12.5px] text-fg-subtle">
            Cash collected against this doctor's upsells in{' '}
            <span className="text-fg">{monthLabel(month)}</span>
            {centreIds.length > 0 && (
              <>
                {' '}across <span className="text-fg">{centreIds.length}</span> centre
                {centreIds.length === 1 ? '' : 's'}
              </>
            )}
            .
          </p>
        </div>
      </div>

      {ledger.error && (
        <ErrorBox>Couldn't load detail: {(ledger.error as ApiError).message || 'Unknown error'}</ErrorBox>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KpiTile
          tone="success"
          icon={Wallet}
          label="Total collected"
          value={ledger.isLoading ? '—' : formatCurrency(ledger.data?.total_collected ?? 0)}
        />
        <KpiTile
          tone="info"
          icon={Package}
          label="Lines"
          value={ledger.isLoading ? '—' : rows.length.toLocaleString()}
        />
        <KpiTile
          tone="warning"
          icon={CheckCircle2}
          label="Delivered lines"
          value={ledger.isLoading ? '—' : rows.filter((r) => r.is_consumed).length.toLocaleString()}
        />
      </div>

      <Card className="overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
            <Wallet className="size-4 text-success" /> Collected ledger — {monthLabel(month)}
            <span className="text-[11.5px] font-normal text-fg-subtle">
              {filteredRows.length} of {rows.length} {rows.length === 1 ? 'line' : 'lines'}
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
              <TableHead className="w-[6%] pl-4">#</TableHead>
              <TableHead className="w-[22%]">Patient</TableHead>
              <TableHead className="w-[26%]">Service</TableHead>
              <TableHead className="w-[12%]">Sold at</TableHead>
              <TableHead className="w-[12%] text-center">Delivered</TableHead>
              <TableHead className="w-[11%] text-end">Line value</TableHead>
              <TableHead className="w-[11%] pr-4 text-end">Collected</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ledger.isLoading && (
              <>
                {Array.from({ length: 8 }).map((_, i) => (
                  <TableRow key={`sk-${i}`}>
                    {Array.from({ length: 7 }).map((__, j) => (
                      <TableCell key={j} className="py-2.5">
                        <Skeleton className="h-4 w-20" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </>
            )}
            {!ledger.isLoading && filteredRows.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="py-12 text-center text-[13px] text-fg-muted">
                  {search
                    ? `No lines match "${search}".`
                    : `No collections recorded for this doctor in ${monthLabel(month)}.`}
                </TableCell>
              </TableRow>
            )}
            {filteredRows.map((r, i) => (
              <TableRow key={r.line_id}>
                <TableCell className="py-2 pl-4 text-[12px] tabular-nums text-fg-subtle">{i + 1}</TableCell>
                <TableCell className="text-[13px] font-medium text-fg">{r.patient_name || '—'}</TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">{r.service_name || '—'}</TableCell>
                <TableCell className="text-[12.5px] tabular-nums text-fg-muted">
                  {r.sold_at ? r.sold_at.slice(0, 10) : '—'}
                </TableCell>
                <TableCell className="text-center">
                  {r.is_consumed ? (
                    <CheckCircle2 className="mx-auto size-4 text-success" aria-label="delivered" />
                  ) : (
                    <Circle className="mx-auto size-4 text-fg-subtle" aria-label="not delivered" />
                  )}
                </TableCell>
                <TableCell className="text-end text-[12.5px] tabular-nums text-fg-muted">
                  {formatCurrency(r.line_value)}
                </TableCell>
                <TableCell
                  className={cn(
                    'pr-4 text-end text-[13px] font-semibold tabular-nums',
                    r.collected_in_month < 0 ? 'text-warning' : 'text-fg',
                  )}
                >
                  {formatCurrency(r.collected_in_month)}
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
        ? 'border-l-warning'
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
