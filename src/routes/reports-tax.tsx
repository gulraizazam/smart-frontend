import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Filter,
  Receipt,
  Sigma,
  X,
} from 'lucide-react';
import { ApiError, downloadBlob } from '@/lib/api';
import { fetchGeneralSalesFilters, type GeneralSalesFilters } from '@/lib/reports/general-sales-api';
import {
  buildLegacyDateRange,
  calculateTaxAmounts,
  toBody,
  type TaxCalculationParams,
  type TaxCalculationResult,
} from '@/lib/reports/tax-api';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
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

const PERMISSION_GATE = 'operations_reports_operations_tax_calculation_report';

// Defaults mirror the legacy Blade form so an operator who is used to the
// old report sees identical seed values.
const DEFAULTS = {
  bankTaxable: 30,
  cashPercent: 5,
  consultationAmount: 1500 as const,
  taxPercent: 13,
  maxInvoicesPerDay: 2,
};

function defaultDateRange(): { from: string; to: string } {
  const to = new Date();
  to.setDate(1);
  to.setMonth(to.getMonth());
  to.setDate(0); // last day of previous month
  const from = new Date(to);
  from.setDate(1); // first day of that month
  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  };
}

export default function TaxCalculationReportPage() {
  const { has } = usePermissions();
  const canView = has(PERMISSION_GATE);

  const initial = useMemo(defaultDateRange, []);
  const [dateFrom, setDateFrom] = useState(initial.from);
  const [dateTo, setDateTo] = useState(initial.to);
  const [centreIds, setCentreIds] = useState<number[]>([]);
  const [bankTaxable, setBankTaxable] = useState(DEFAULTS.bankTaxable);
  const [cashPercent, setCashPercent] = useState(DEFAULTS.cashPercent);
  const [consultationAmount, setConsultationAmount] = useState<1500 | 2000>(DEFAULTS.consultationAmount);
  const [taxPercent, setTaxPercent] = useState(DEFAULTS.taxPercent);
  const [maxInvoicesPerDay, setMaxInvoicesPerDay] = useState(DEFAULTS.maxInvoicesPerDay);

  const filters = useQuery({
    queryKey: ['reports', 'general-sales', 'filters'] as const,
    queryFn: ({ signal }) => fetchGeneralSalesFilters(signal),
    enabled: canView,
  });

  const params: TaxCalculationParams = useMemo(
    () => ({
      date_range: buildLegacyDateRange(dateFrom, dateTo),
      location_ids: centreIds,
      bank_taxable: bankTaxable,
      cash_percent: cashPercent,
      consultation_amount: consultationAmount,
      tax_percent: taxPercent,
      max_invoices_per_day: maxInvoicesPerDay,
    }),
    [dateFrom, dateTo, centreIds, bankTaxable, cashPercent, consultationAmount, taxPercent, maxInvoicesPerDay],
  );

  const calc = useMutation({
    mutationFn: () => calculateTaxAmounts(params),
    onError: (err) => toast.error((err as ApiError).message || 'Could not calculate amounts'),
  });

  // Reset previous results whenever inputs change so the operator never sees
  // stale numbers next to fresh filter values.
  useEffect(() => {
    calc.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateFrom, dateTo, centreIds, bankTaxable, cashPercent, consultationAmount, taxPercent, maxInvoicesPerDay]);

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Tax Calculation Report</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view this report.</p>
        </Card>
      </div>
    );
  }

  const canSubmit =
    centreIds.length > 0 &&
    !!dateFrom &&
    !!dateTo &&
    Number.isFinite(bankTaxable) &&
    Number.isFinite(cashPercent) &&
    Number.isFinite(taxPercent) &&
    maxInvoicesPerDay >= 1 &&
    maxInvoicesPerDay <= 10;

  const downloadExcel = () => {
    if (!canSubmit) return;
    downloadBlob('POST', '/admin/invoices/export-exempt', toBody(params)).catch((e) =>
      toast.error((e as ApiError).message || 'Could not export Excel'),
    );
  };

  const downloadZip = () => {
    if (!canSubmit) return;
    downloadBlob('POST', '/admin/invoices/download-invoices-zip', toBody(params)).catch((e) =>
      toast.error((e as ApiError).message || 'Could not generate invoice ZIP'),
    );
  };

  const resetFilters = () => {
    const def = defaultDateRange();
    setDateFrom(def.from);
    setDateTo(def.to);
    setCentreIds([]);
    setBankTaxable(DEFAULTS.bankTaxable);
    setCashPercent(DEFAULTS.cashPercent);
    setConsultationAmount(DEFAULTS.consultationAmount);
    setTaxPercent(DEFAULTS.taxPercent);
    setMaxInvoicesPerDay(DEFAULTS.maxInvoicesPerDay);
  };

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Tax Calculation Report</h1>
        <p className="text-[12.5px] text-fg-subtle">
          Project exempt vs taxable invoice splits across the selected centres and date range.
        </p>
      </div>

      {/* Filters */}
      <Card className="px-4 py-3">
        <div className="flex flex-wrap items-end gap-2">
          <CentresPill
            options={filters.data?.locations ?? []}
            value={centreIds}
            onChange={setCentreIds}
            loading={filters.isLoading}
          />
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
                presets={['thismonth', 'lastmonth', 'last7days', 'last30days']}
                onChange={(from, to) => {
                  setDateFrom(from);
                  setDateTo(to);
                }}
              />
            }
          />
          <NumberField
            label="Bank tax %"
            value={bankTaxable}
            onChange={setBankTaxable}
            min={0}
            max={100}
            step={1}
            width="w-20"
          />
          <NumberField
            label="Cash %"
            value={cashPercent}
            onChange={setCashPercent}
            min={0}
            max={100}
            step={1}
            width="w-20"
          />
          <SelectField
            label="Consultation"
            value={String(consultationAmount)}
            onChange={(v) => setConsultationAmount(Number(v) as 1500 | 2000)}
            options={[
              { value: '1500', label: '1500' },
              { value: '2000', label: '2000-3000' },
            ]}
          />
          <NumberField
            label="Tax %"
            value={taxPercent}
            onChange={setTaxPercent}
            min={0}
            max={100}
            step={1}
            width="w-20"
          />
          <NumberField
            label="Max/day"
            value={maxInvoicesPerDay}
            onChange={setMaxInvoicesPerDay}
            min={1}
            max={10}
            step={1}
            width="w-16"
          />
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg"
          >
            <X className="size-3.5" /> Reset
          </button>
          <div className="ml-auto flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!canSubmit || !calc.data}
              onClick={downloadExcel}
              title={calc.data ? 'Download Excel summary + invoices' : 'Run calculation first'}
            >
              <FileSpreadsheet className="size-3.5" /> Excel
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!canSubmit || !calc.data}
              onClick={downloadZip}
              title={calc.data ? 'Download all invoices as ZIP of PDFs' : 'Run calculation first'}
            >
              <Download className="size-3.5" /> Invoice ZIP
            </Button>
            <Button
              size="sm"
              onClick={() => calc.mutate()}
              disabled={!canSubmit || calc.isPending || filters.isLoading}
            >
              {calc.isPending && <Spinner />} Calculate
            </Button>
          </div>
        </div>
        {centreIds.length === 0 && (
          <p className="mt-2 text-[11.5px] text-fg-subtle">
            Pick at least one centre to enable calculation.
          </p>
        )}
      </Card>

      {filters.error && (
        <ErrorBox>Couldn't load centre list: {(filters.error as Error).message}</ErrorBox>
      )}

      {/* Result */}
      <ResultPanel result={calc.data} isPending={calc.isPending} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Result panel — orchestrates all sub-cards from the calculation response.
// ---------------------------------------------------------------------------

function ResultPanel({
  result,
  isPending,
}: {
  result: TaxCalculationResult | undefined;
  isPending: boolean;
}) {
  if (!result && isPending) {
    return (
      <Card className="space-y-3 px-4 py-6">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-32 w-full" />
      </Card>
    );
  }
  if (!result) {
    return (
      <Card className="px-4 py-12 text-center text-[13px] text-fg-muted">
        Pick centres and a date range, then click <span className="font-medium text-fg">Calculate</span> to project the split.
      </Card>
    );
  }
  return (
    <div className="space-y-3">
      <SummaryHero result={result} />
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <PaymentTotalsCard totals={result.totals} />
        <PoolCard pool={result.pool} feasibility={result.feasibility} />
      </div>
      <CapacityCard capacity={result.capacity} parameters={result.parameters} />
      <PatientDistributionTable distribution={result.patient_distribution} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hero — headline numbers from the final summary, plus achievability badge.
// ---------------------------------------------------------------------------

function SummaryHero({ result }: { result: TaxCalculationResult }) {
  const { summary, feasibility, parameters, pool } = result;
  return (
    <div className="overflow-hidden rounded-xl bg-gradient-to-br from-brand-blue via-accent-cyan/80 to-accent-cyan p-1 shadow-sm">
      <div className="rounded-[10px] bg-gradient-to-br from-brand-blue to-accent-cyan px-6 py-5 text-white">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wide text-white/80">
              {parameters.date_from} → {parameters.date_to}
            </div>
            <h2 className="mt-0.5 text-[18px] font-semibold">Calculation summary</h2>
          </div>
          <FeasibilityBadge feasibility={feasibility} />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <HeroTile label="Total patients" value={summary.total_patients.toLocaleString()} />
          <HeroTile label="Total pool" value={formatCurrency(pool.total)} />
          <HeroTile
            label="Exempt invoiced"
            value={formatCurrency(summary.total_exempt_invoiced)}
            sub={`${summary.total_exempt_invoices.toLocaleString()} invoices · ${summary.exempt_percent}%`}
          />
          <HeroTile
            label="Taxable invoiced"
            value={formatCurrency(summary.total_taxable_invoiced)}
            sub={`${summary.total_taxable_invoices.toLocaleString()} invoices · ${summary.taxable_percent}%`}
          />
        </div>
        {!summary.verification.match && (
          <div className="mt-3 flex items-center gap-2 rounded-md bg-accent-amber/20 px-3 py-2 text-[12px] ring-1 ring-inset ring-accent-amber/40">
            <AlertTriangle className="size-3.5" />
            Verification mismatch — pool {formatCurrency(summary.verification.pool_total)} vs sum {formatCurrency(summary.verification.sum)}.
          </div>
        )}
      </div>
    </div>
  );
}

function HeroTile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg bg-white/10 px-4 py-3 ring-1 ring-inset ring-white/10">
      <div className="text-[11px] font-medium uppercase tracking-wide text-white/80">{label}</div>
      <div className="mt-1 text-[20px] font-bold tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-white/75">{sub}</div>}
    </div>
  );
}

function FeasibilityBadge({ feasibility }: { feasibility: TaxCalculationResult['feasibility'] }) {
  if (feasibility.is_achievable) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11.5px] font-semibold ring-1 ring-inset ring-white/20">
        <CheckCircle2 className="size-3.5" />
        Target achievable · max {feasibility.max_possible_percent}%
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-danger/30 px-3 py-1 text-[11.5px] font-semibold ring-1 ring-inset ring-danger/50">
      <AlertTriangle className="size-3.5" />
      Short by {formatCurrency(feasibility.shortfall)} · max {feasibility.max_possible_percent}%
    </span>
  );
}

// ---------------------------------------------------------------------------
// Payment totals — Bank / Card / Cash with refunds and grand total.
// ---------------------------------------------------------------------------

function PaymentTotalsCard({ totals }: { totals: TaxCalculationResult['totals'] }) {
  return (
    <Card className="overflow-hidden">
      <header className="flex items-center gap-2 border-b border-hairline px-4 py-3">
        <Receipt className="size-4 text-accent-cyan" />
        <h3 className="text-[14px] font-semibold text-fg">Payment totals</h3>
      </header>
      <dl className="divide-y divide-hairline">
        <PaymentRow label="Bank" amount={totals.bank.total} count={totals.bank.count} />
        <PaymentRow label="Card" amount={totals.card.total} count={totals.card.count} />
        <PaymentRow
          label={`Cash (${totals.cash.percent_used}% used)`}
          amount={totals.cash.total}
          count={totals.cash.count}
          sub={`${formatCurrency(totals.cash.amount_used)} included in pool`}
        />
        <PaymentRow
          label="Refunds"
          amount={-totals.refunds.total}
          count={totals.refunds.count}
          tone="negative"
          sub={`Bank ${formatCurrency(totals.refunds.bank)} · Card ${formatCurrency(totals.refunds.card)} · Cash ${formatCurrency(totals.refunds.cash)}`}
        />
        <PaymentRow label="Grand total" amount={totals.grand_total} bold />
      </dl>
    </Card>
  );
}

function PaymentRow({
  label,
  amount,
  count,
  sub,
  bold,
  tone,
}: {
  label: string;
  amount: number;
  count?: number;
  sub?: string;
  bold?: boolean;
  tone?: 'negative';
}) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-start gap-3 px-4 py-2.5">
      <div>
        <div className={cn('text-[13px]', bold ? 'font-semibold text-fg' : 'text-fg')}>{label}</div>
        {sub && <div className="mt-0.5 text-[11px] text-fg-subtle">{sub}</div>}
      </div>
      <div className="text-end">
        <div
          className={cn(
            'text-[13px] tabular-nums',
            tone === 'negative' ? 'text-danger' : bold ? 'font-semibold text-fg' : 'text-fg-muted',
          )}
        >
          {formatCurrency(amount)}
        </div>
        {count !== undefined && (
          <div className="mt-0.5 text-[11px] text-fg-subtle tabular-nums">
            {count.toLocaleString()} txns
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pool calculation + feasibility detail.
// ---------------------------------------------------------------------------

function PoolCard({
  pool,
  feasibility,
}: {
  pool: TaxCalculationResult['pool'];
  feasibility: TaxCalculationResult['feasibility'];
}) {
  return (
    <Card className="overflow-hidden">
      <header className="flex items-center gap-2 border-b border-hairline px-4 py-3">
        <Sigma className="size-4 text-accent-cyan" />
        <h3 className="text-[14px] font-semibold text-fg">Pool & targets</h3>
      </header>
      <dl className="divide-y divide-hairline">
        <KvRow label="Pool total" value={formatCurrency(pool.total)} bold />
        <KvRow
          label={`Target exempt (${pool.exempt_percent}%)`}
          value={formatCurrency(pool.target_exempt)}
        />
        <KvRow
          label={`Target taxable (${pool.taxable_percent}%)`}
          value={formatCurrency(pool.target_taxable)}
        />
        <KvRow
          label="Exempt range"
          value={`${formatCurrency(pool.target_range.min)} – ${formatCurrency(pool.target_range.max)}`}
          sub={`${pool.target_range.min_percent}% – ${pool.target_range.max_percent}%`}
        />
        <KvRow
          label="Max possible exempt"
          value={formatCurrency(feasibility.max_possible_exempt)}
          sub={`${feasibility.max_possible_percent}% of pool`}
        />
        <KvRow
          label="Actual taxable invoiced"
          value={formatCurrency(pool.actual_taxable_invoiced)}
        />
      </dl>
    </Card>
  );
}

function KvRow({
  label,
  value,
  sub,
  bold,
}: {
  label: string;
  value: string;
  sub?: string;
  bold?: boolean;
}) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-start gap-3 px-4 py-2.5">
      <div>
        <div className={cn('text-[13px]', bold ? 'font-semibold text-fg' : 'text-fg')}>{label}</div>
        {sub && <div className="mt-0.5 text-[11px] text-fg-subtle">{sub}</div>}
      </div>
      <div className={cn('text-end text-[13px] tabular-nums', bold ? 'font-semibold text-fg' : 'text-fg-muted')}>
        {value}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Capacity card — working days + per-patient caps.
// ---------------------------------------------------------------------------

function CapacityCard({
  capacity,
  parameters,
}: {
  capacity: TaxCalculationResult['capacity'];
  parameters: TaxCalculationResult['parameters'];
}) {
  return (
    <Card className="px-4 py-3">
      <h3 className="text-[12.5px] font-semibold uppercase tracking-wide text-fg-subtle">
        Capacity
      </h3>
      <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <CapacityCell label="Working days" value={capacity.working_days.toString()} />
        <CapacityCell
          label="Invoice days/patient"
          value={capacity.invoice_days_per_patient.toString()}
        />
        <CapacityCell
          label="Max invoices/patient"
          value={capacity.max_invoices_per_patient.toLocaleString()}
        />
        <CapacityCell
          label="Max exempt/patient"
          value={formatCurrency(capacity.max_exempt_per_patient)}
        />
        <CapacityCell label="Bank taxable %" value={`${parameters.bank_taxable_percent}%`} />
        <CapacityCell label="Cash %" value={`${parameters.cash_percent}%`} />
        <CapacityCell
          label="Consultation amount"
          value={formatCurrency(parameters.consultation_amount)}
        />
        <CapacityCell label="Tax %" value={`${parameters.tax_percent}%`} />
      </div>
    </Card>
  );
}

function CapacityCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-surface/50 px-3 py-2 ring-1 ring-inset ring-hairline">
      <div className="text-[10.5px] font-medium uppercase tracking-wide text-fg-subtle">
        {label}
      </div>
      <div className="mt-0.5 text-[13px] font-semibold tabular-nums text-fg">{value}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Patient distribution — sortable-ish table with category badges.
// ---------------------------------------------------------------------------

function PatientDistributionTable({
  distribution,
}: {
  distribution: TaxCalculationResult['patient_distribution'];
}) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim();
    if (!q) return distribution;
    return distribution.filter((p) => String(p.patient_id).includes(q));
  }, [distribution, search]);

  const totals = useMemo(() => {
    let pool = 0;
    let exempt = 0;
    let taxable = 0;
    for (const p of filtered) {
      pool += p.pool_share;
      exempt += p.exempt_amount;
      taxable += p.taxable_amount;
    }
    return { pool, exempt, taxable };
  }, [filtered]);

  return (
    <Card className="overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-4 py-3">
        <h3 className="text-[14px] font-semibold text-fg">
          Patient distribution
          <span className="ml-2 text-[11.5px] font-normal text-fg-subtle">
            {distribution.length} {distribution.length === 1 ? 'patient' : 'patients'}
          </span>
        </h3>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter by patient ID…"
          className="h-8 w-56 rounded-md bg-elevated px-2 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
        />
      </header>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[14%] pl-4">Patient</TableHead>
            <TableHead className="w-[14%]">Category</TableHead>
            <TableHead className="w-[18%] text-end">Pool share</TableHead>
            <TableHead className="w-[12%] text-end">Exempt %</TableHead>
            <TableHead className="w-[20%] text-end">Exempt amount</TableHead>
            <TableHead className="w-[22%] pr-4 text-end">Taxable amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filtered.length === 0 && (
            <TableRow>
              <TableCell colSpan={6} className="py-12 text-center text-[13px] text-fg-muted">
                {search
                  ? `No patients match "${search}".`
                  : 'No patient distribution to show — try widening the date range or selecting different centres.'}
              </TableCell>
            </TableRow>
          )}
          {filtered.map((p) => (
            <TableRow key={p.patient_id}>
              <TableCell className="py-2 pl-4 text-[12.5px] font-medium text-fg">
                C-{p.patient_id}
              </TableCell>
              <TableCell>
                <CategoryBadge category={p.category} />
              </TableCell>
              <TableCell className="text-end text-[12.5px] tabular-nums text-fg">
                {formatCurrency(p.pool_share)}
              </TableCell>
              <TableCell className="text-end text-[12.5px] tabular-nums text-fg-muted">
                {p.exempt_percent}%
              </TableCell>
              <TableCell className="text-end text-[12.5px] tabular-nums text-fg-muted">
                {formatCurrency(p.exempt_amount)}
              </TableCell>
              <TableCell className="pr-4 text-end text-[12.5px] tabular-nums text-fg-muted">
                {formatCurrency(p.taxable_amount)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
        {filtered.length > 0 && (
          <tfoot>
            <TableRow className="border-t border-hairline bg-surface/30">
              <TableCell colSpan={2} className="py-2 pl-4 text-[12px] font-semibold uppercase tracking-wide text-fg-subtle">
                Totals
              </TableCell>
              <TableCell className="text-end text-[12.5px] font-semibold tabular-nums text-fg">
                {formatCurrency(totals.pool)}
              </TableCell>
              <TableCell />
              <TableCell className="text-end text-[12.5px] font-semibold tabular-nums text-fg">
                {formatCurrency(totals.exempt)}
              </TableCell>
              <TableCell className="pr-4 text-end text-[12.5px] font-semibold tabular-nums text-fg">
                {formatCurrency(totals.taxable)}
              </TableCell>
            </TableRow>
          </tfoot>
        )}
      </Table>
    </Card>
  );
}

function CategoryBadge({ category }: { category: 'capped' | 'medium' | 'small' }) {
  const tone =
    category === 'capped'
      ? 'bg-danger/10 text-danger ring-danger/20'
      : category === 'medium'
        ? 'bg-accent-amber/10 text-accent-amber ring-accent-amber/20'
        : 'bg-accent-cyan/10 text-accent-cyan ring-accent-cyan/20';
  return (
    <Badge
      variant="neutral"
      className={cn('text-[10.5px] font-medium uppercase tracking-wide ring-1 ring-inset', tone)}
    >
      {category}
    </Badge>
  );
}

// ---------------------------------------------------------------------------
// Filter primitives — local because the parameter style (small numeric
// inputs and a selector) is unique to this report.
// ---------------------------------------------------------------------------

function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  width,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step: number;
  width: string;
}) {
  return (
    <label className="inline-flex h-8 items-center gap-1 rounded-lg bg-elevated px-2 text-[12.5px] text-fg-muted shadow-xs ring-1 ring-inset ring-hairline">
      <span className="text-[11px] font-medium text-fg-subtle">{label}</span>
      <input
        type="number"
        value={Number.isFinite(value) ? value : ''}
        onChange={(e) => {
          const next = Number(e.target.value);
          onChange(Number.isFinite(next) ? next : 0);
        }}
        min={min}
        max={max}
        step={step}
        className={cn(
          'bg-transparent text-end text-fg focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:m-0 [&::-webkit-outer-spin-button]:m-0',
          width,
        )}
      />
    </label>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="inline-flex h-8 items-center gap-1 rounded-lg bg-elevated px-2 text-[12.5px] text-fg-muted shadow-xs ring-1 ring-inset ring-hairline">
      <span className="text-[11px] font-medium text-fg-subtle">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="bg-transparent pr-1 text-fg focus:outline-none"
      >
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
  options: GeneralSalesFilters['locations'];
  value: number[];
  onChange: (next: number[]) => void;
  loading: boolean;
}) {
  const [open, setOpen] = useState(false);
  const triggerLabel =
    value.length === 0
      ? 'Pick centres…'
      : value.length === 1
        ? options.find((o) => o.id === value[0])?.name ?? '1 centre'
        : `${value.length} centres`;
  const toggle = (id: number) => {
    if (value.includes(id)) onChange(value.filter((v) => v !== id));
    else onChange([...value, id]);
  };
  const allIds = options.map((o) => o.id);
  const allSelected = value.length > 0 && value.length === allIds.length;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={loading}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] shadow-xs ring-1 ring-inset transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
            value.length > 0
              ? 'bg-accent-cyan/10 ring-accent-cyan/30 text-fg'
              : 'bg-elevated ring-hairline text-fg-muted hover:text-fg',
            'disabled:opacity-50',
          )}
        >
          <Filter className="size-3.5" />
          <span className="text-[11px] font-medium text-fg-subtle">Centres</span>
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
            onClick={() => onChange(allSelected ? [] : allIds)}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-[12.5px] hover:bg-surface"
          >
            <input type="checkbox" readOnly checked={allSelected} className="size-3.5" />
            <span className={cn(allSelected && 'font-medium text-accent-cyan')}>
              {allSelected ? 'Clear all' : 'Select all'}
            </span>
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
