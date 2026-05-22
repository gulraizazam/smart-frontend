import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Ban,
  Building,
  CalendarRange,
  CircleDot,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  Loader2,
  Search,
  Tag,
  User,
  X,
} from 'lucide-react';
import { ComboPicker, FilterPill } from '@/components/filters/filter-pill';
import { ListPageHeader } from '@/components/ui/list-page-header';
import { PresetChip } from '@/components/ui/preset-chip';
import { todayISO, toLocalISO } from '@/lib/date';
import {
  DateRangePicker,
  formatDateRangeLabel,
} from '@/components/filters/date-range-picker';
import { AddFilterMenu } from '@/components/filters/add-filter-menu';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/cn';
import { Link } from 'react-router';
import { formatCurrency, formatPhone, formatTableDate, initials } from '@/lib/format';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { usePermissions } from '@/lib/permissions';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { InvoiceDetailDialog } from '@/components/invoices/invoice-detail-dialog';
import type { Invoice } from '@/components/invoices/types';
import type { CentreDropdownItem } from '@/components/centres/types';
import type { ServiceNode } from '@/components/discounts/service-picker';
import { useGetDataTable } from '@/lib/use-get-data-table';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

/** Walk a hierarchical services tree and emit leaf ids with ancestor-
 *  prefixed names ("Laser › Diode", etc.) for a flat single-column
 *  picker. Matches the shape produced by machine-types page. */
function flattenServiceTree(nodes: ServiceNode[]): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  const walk = (n: ServiceNode, trail: string[]) => {
    const here = [...trail, n.name];
    if (n.children && n.children.length > 0) {
      n.children.forEach((c) => walk(c, here));
    } else {
      out.push({ id: String(n.id), name: here.join(' › ') });
    }
  };
  nodes.forEach((n) => walk(n, []));
  return out;
}

// Mirrors App\Enums\AppointmentType — Consultancy=2, Service=1 per the
// legacy backend. Kept inline since the new API doesn't expose these as
// a dropdown; the legacy constants are authoritative.
const APPOINTMENT_TYPE_OPTIONS = [
  { id: '1', name: 'Service' },
  { id: '2', name: 'Consultancy' },
];

export default function InvoicesPage() {
  const { has } = usePermissions();

  // Page-entry gate uses the new dotted catalog; the API enforces
  // the same gate server-side and turns a missing perm into a 403.
  const canView = has('invoices.list.view');
  const canCancel = has('invoices.cancel');
  // SMS resend uses the SMS-log perm — operators who can read the log
  // can also re-send a previously-logged SMS.
  const canResendSms = has('invoices.sms_log.view');

  const [patient, setPatient] = useState<PatientSelection | null>(null);
  const [locationId, setLocationId] = useState('');
  const [appointmentTypeId, setAppointmentTypeId] = useState('');
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  const [invoiceStatusId, setInvoiceStatusId] = useState('');
  // Quick-filter status slug (e.g. 'cancelled'). Kept separate from the
  // id-based Status pill: slug is the stable cross-tenant key the API
  // resolves server-side, so the preset never depends on harvested ids.
  const [statusSlug, setStatusSlug] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [detailId, setDetailId] = useState<number | null>(null);
  // The row-level Cancel action goes to a standalone confirm dialog —
  // we deliberately don't open the detail dialog so we never stack two
  // modals on top of each other. The detail dialog keeps its own footer
  // Cancel button for the in-dialog flow.
  const [cancelTarget, setCancelTarget] = useState<Invoice | null>(null);

  // Secondary filters — opted in via the "+ Add filter" dropdown and
  // removable from their pill. Primary filters (patient / centre / type
  // / created range) are always visible and don't live here.
  const [revealed, setRevealed] = useState<SecondaryKey[]>([]);
  const revealSecondary = (k: SecondaryKey) =>
    setRevealed((r) => (r.includes(k) ? r : [...r, k]));
  const hideSecondary = (k: SecondaryKey) =>
    setRevealed((r) => r.filter((x) => x !== k));

  // Invoice statuses aren't exposed as a dedicated catalog endpoint on
  // the API — harvest distinct {id,name} pairs from rows the page has
  // already seen so the filter options grow as the user browses. Two-
  // way accumulation: once a status is seen, it stays available even
  // if it falls off the current page.
  const [statusCatalog, setStatusCatalog] = useState<
    { id: string; name: string }[]
  >([]);

  const centres = useQuery({
    queryKey: ['centres', 'dropdown'],
    queryFn: () => api.get<CentreDropdownItem[]>('/api/centres/dropdown'),
    enabled: canView,
  });

  const centreOptions = useMemo(
    () => (centres.data ?? []).map((c) => ({ id: String(c.id), name: c.name })),
    [centres.data],
  );

  const dt = useGetDataTable<Invoice>({
    feature: 'invoices',
    endpoint: '/api/invoices',
    params: {
      patient_id: patient ? String(patient.id) : undefined,
      location_id: locationId || undefined,
      appointment_type_id: appointmentTypeId || undefined,
      invoice_status_id: invoiceStatusId || undefined,
      invoice_status_slug: statusSlug || undefined,
      service_id: serviceId || undefined,
      created_from: createdFrom || undefined,
      created_to: createdTo || undefined,
    },
    filterDeps: [
      patient?.id ?? '',
      locationId,
      appointmentTypeId,
      invoiceStatusId,
      statusSlug,
      serviceId,
      createdFrom,
      createdTo,
    ],
    enabled: canView,
  });
  const { rows, total, totalPages, page, perPage, setPage, setPerPage } = dt;
  const query = dt.query;
  const meta = dt.meta;

  // Service catalog for the filter picker — reuses the legacy
  // /api/locations/create endpoint (the only current source of a
  // hierarchical services tree scoped to the caller's account).
  const servicesCatalog = useQuery({
    queryKey: ['invoices', 'services-catalog'],
    queryFn: () =>
      api.get<{ services: ServiceNode[] }>('/api/locations/create'),
    enabled: canView,
  });

  const serviceOptions = useMemo(
    () => flattenServiceTree(servicesCatalog.data?.services ?? []),
    [servicesCatalog.data?.services],
  );

  // Grow the invoice-status filter options from each page's rows.
  useEffect(() => {
    const items = query.data?.items;
    if (!items?.length) return;
    setStatusCatalog((prev) => {
      const seen = new Map(prev.map((o) => [o.id, o]));
      for (const r of items) {
        if (r.invoice_status_id != null && r.invoice_status_name) {
          const id = String(r.invoice_status_id);
          if (!seen.has(id)) seen.set(id, { id, name: r.invoice_status_name });
        }
      }
      const next = Array.from(seen.values()).sort((a, b) =>
        a.name.localeCompare(b.name),
      );
      return next.length === prev.length ? prev : next;
    });
  }, [query.data?.items]);

  const locationLabel = centreOptions.find((o) => o.id === locationId)?.name;
  const typeLabel = APPOINTMENT_TYPE_OPTIONS.find((o) => o.id === appointmentTypeId)?.name;

  // Quick-filter date scans — derived state over the `created` range so
  // changing the range manually auto-deactivates the chip. Mirrors the
  // pattern on Orders / Treatments / Consultations.
  const today = useMemo(() => todayISO(), []);
  const monthStart = useMemo(() => {
    const d = new Date();
    d.setDate(1);
    return toLocalISO(d);
  }, []);

  const presetToday = createdFrom === today && createdTo === today;
  const presetThisMonth = createdFrom === monthStart && createdTo === today;
  const presetCancelled = statusSlug === 'cancelled';

  const togglePresetToday = () => {
    if (presetToday) {
      setCreatedFrom('');
      setCreatedTo('');
    } else {
      setCreatedFrom(today);
      setCreatedTo(today);
    }
  };
  const togglePresetThisMonth = () => {
    if (presetThisMonth) {
      setCreatedFrom('');
      setCreatedTo('');
    } else {
      setCreatedFrom(monthStart);
      setCreatedTo(today);
    }
  };
  const togglePresetCancelled = () =>
    setStatusSlug((s) => (s === 'cancelled' ? '' : 'cancelled'));

  const hasFilters =
    !!patient ||
    !!locationId ||
    !!appointmentTypeId ||
    !!invoiceStatusId ||
    !!statusSlug ||
    !!serviceId ||
    !!createdFrom ||
    !!createdTo;

  const clearAll = () => {
    setPatient(null);
    setLocationId('');
    setAppointmentTypeId('');
    setInvoiceStatusId('');
    setStatusSlug('');
    setServiceId('');
    setCreatedFrom('');
    setCreatedTo('');
    setRevealed([]);
  };

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Invoices</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view invoices.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader title="Invoices" total={total} />

      <div className="flex flex-wrap items-center gap-1.5">
        <PatientSearch
          value={patient}
          onChange={(p) => setPatient(p)}
        />
        <FilterPill
          icon={Building}
          label="Centre"
          value={locationLabel}
          onClear={() => setLocationId('')}
          popover={
            <ComboPicker
              title="Centre"
              options={centreOptions}
              value={locationId}
              onChange={(v) => setLocationId(v)}
            />
          }
        />
        <FilterPill
          icon={Tag}
          label="Type"
          value={typeLabel}
          onClear={() => setAppointmentTypeId('')}
          popover={
            <ComboPicker
              title="Appointment type"
              options={APPOINTMENT_TYPE_OPTIONS}
              value={appointmentTypeId}
              onChange={(v) => setAppointmentTypeId(v)}
            />
          }
        />
        <FilterPill
          icon={CalendarRange}
          label="Created"
          value={formatDateRangeLabel(createdFrom, createdTo)}
          onClear={() => {
            setCreatedFrom('');
            setCreatedTo('');
          }}
          popoverWidth="w-[280px]"
          popover={
            <DateRangePicker
              from={createdFrom}
              to={createdTo}
              onChange={(from, to) => {
                setCreatedFrom(from);
                setCreatedTo(to);
              }}
            />
          }
        />
        {/* Secondary filters — revealed via "+ Add filter" and removable
            from their pill. Render in the order they were added. */}
        {revealed.includes('invoiceStatus') && (
          <FilterPill
            icon={CircleDot}
            label="Status"
            value={
              statusCatalog.find((o) => o.id === invoiceStatusId)?.name ?? undefined
            }
            removable
            onRemove={() => {
              setInvoiceStatusId('');
              hideSecondary('invoiceStatus');
            }}
            onClear={() => setInvoiceStatusId('')}
            popover={
              statusCatalog.length === 0 ? (
                <div className="px-3 py-3 text-[11.5px] text-fg-subtle">
                  Loading options from recent invoices…
                </div>
              ) : (
                <ComboPicker
                  title="Invoice status"
                  options={statusCatalog}
                  value={invoiceStatusId}
                  onChange={(v) => setInvoiceStatusId(v)}
                />
              )
            }
          />
        )}
        {revealed.includes('service') && (
          <FilterPill
            icon={FileText}
            label="Service"
            value={serviceOptions.find((o) => o.id === serviceId)?.name}
            removable
            onRemove={() => {
              setServiceId('');
              hideSecondary('service');
            }}
            onClear={() => setServiceId('')}
            popover={
              servicesCatalog.isLoading ? (
                <div className="flex items-center gap-2 px-3 py-3 text-[11.5px] text-fg-subtle">
                  <Loader2 className="size-3.5 animate-spin" /> Loading services…
                </div>
              ) : (
                <ComboPicker
                  title="Service"
                  options={serviceOptions}
                  value={serviceId}
                  onChange={(v) => setServiceId(v)}
                />
              )
            }
          />
        )}

        <AddFilterMenu
          items={[
            { key: 'invoiceStatus', label: 'Invoice status', icon: CircleDot },
            { key: 'service', label: 'Service', icon: FileText },
          ]}
          revealed={revealed}
          onAdd={(k) => revealSecondary(k)}
        />
        {hasFilters && (
          <button
            type="button"
            onClick={clearAll}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg"
          >
            <X className="size-3.5" /> Clear
          </button>
        )}
      </div>

      {/* Quick-filter preset chips — common scans operators would
          otherwise rebuild manually. Date presets are derived state on
          `created_at`; Cancelled targets the status slug server-side. */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">
          Quick filters
        </span>
        <PresetChip
          label="Today"
          active={presetToday}
          onToggle={togglePresetToday}
          tone="slate"
          title="Invoices created today"
        />
        <PresetChip
          label="This month"
          active={presetThisMonth}
          onToggle={togglePresetThisMonth}
          tone="amber"
          title="Invoices created this calendar month"
        />
        <PresetChip
          label="Cancelled"
          active={presetCancelled}
          onToggle={togglePresetCancelled}
          tone="rose"
          title="Cancelled invoices only"
        />
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[10%] pl-4">Invoice</TableHead>
              <TableHead className="w-[16%]">Date</TableHead>
              <TableHead className="w-[18%]">Patient</TableHead>
              <TableHead className="w-[16%]">Centre</TableHead>
              <TableHead className="w-[10%]">Type</TableHead>
              <TableHead className="w-[10%]">Status</TableHead>
              <TableHead className="w-[10%] text-end">Total</TableHead>
              <TableHead className="w-[10%] pr-3 text-end">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-14" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-28" /></TableCell>
                  <TableCell className="py-2.5">
                    <div className="flex items-center gap-3">
                      <Skeleton className="size-8 rounded-full" />
                      <Skeleton className="h-4 w-32" />
                    </div>
                  </TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-16" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell className="py-2.5 text-end"><Skeleton className="h-4 w-16 ml-auto" /></TableCell>
                  <TableCell className="py-2.5 pr-3 text-end"><Skeleton className="h-7 w-16 ml-auto" /></TableCell>
                </TableRow>
              ))}
            {!query.isLoading &&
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

        {!query.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <FileText className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No invoices match your filters' : 'No invoices yet'}
            </h3>
            {hasFilters && (
              <Button size="sm" variant="secondary" className="mt-3" onClick={clearAll}>
                Clear filters
              </Button>
            )}
          </div>
        )}

        {query.error && (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load invoices: {(query.error as Error).message}
          </div>
        )}

        {!!meta && rows.length > 0 && (
          <div className="flex flex-col items-center justify-between gap-3 border-t border-hairline px-4 py-3 sm:flex-row">
            <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
              <span>Rows per page</span>
              <Select
                value={String(perPage)}
                onChange={(e) => setPerPage(Number(e.target.value))}
                className="h-8 w-20"
              >
                {PAGE_SIZE_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
              <span className="ml-2">
                {(page - 1) * perPage + 1}–{Math.min(page * perPage, total)} of {total.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="secondary" size="sm" disabled={page <= 1 || query.isFetching} onClick={() => setPage(page - 1)}>
                <ChevronLeft className="size-3.5" /> Prev
              </Button>
              <div className="px-2 text-[12.5px] text-fg-muted">
                Page <span className="font-medium text-fg">{page}</span> of {totalPages}
              </div>
              <Button variant="secondary" size="sm" disabled={page >= totalPages || query.isFetching} onClick={() => setPage(page + 1)}>
                Next <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </Card>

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
    </div>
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
      <TableCell className="py-2.5">
        {inv.patient_name && inv.patient_id ? (
          <div className="flex items-center gap-3">
            <Avatar className="size-8 shrink-0">
              <AvatarFallback>{initials(inv.patient_name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <Link
                to={`/patients/${inv.patient_id}`}
                onClick={(e) => e.stopPropagation()}
                className="block truncate text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan-hover hover:underline"
              >
                {inv.patient_name}
              </Link>
              {inv.patient_phone && (
                <div className="mt-0.5 truncate text-[11.5px] text-fg-subtle nums-tabular">
                  {formatPhone(inv.patient_phone)}
                </div>
              )}
            </div>
          </div>
        ) : inv.patient_name ? (
          <div className="flex items-center gap-3">
            <Avatar className="size-8 shrink-0">
              <AvatarFallback>{initials(inv.patient_name)}</AvatarFallback>
            </Avatar>
            <span className="truncate text-[13px] font-medium text-fg">{inv.patient_name}</span>
          </div>
        ) : (
          <span className="text-[12.5px] text-fg-subtle">—</span>
        )}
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
        'inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors',
        'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
        destructive ? 'hover:text-danger' : 'hover:text-fg',
      )}
    >
      <Icon className="size-3.5" />
    </button>
  );
}

/** Secondary filters the user can opt into via the "+ Add filter" menu.
 *  Primary filters (patient, centre, type, created range) are always
 *  visible and don't participate in this catalogue. */
type SecondaryKey = 'invoiceStatus' | 'service';


type PatientSelection = { id: number; name: string; phone: string | null };

/**
 * Server-side patient typeahead. Hits `GET /api/patients/search?q=…` (the
 * shared search endpoint the appointments/plans flows already use) and
 * debounces at 250ms. When a patient is picked, the trigger collapses to
 * a chip the user can clear to drop the filter.
 */
function PatientSearch({
  value,
  onChange,
}: {
  value: PatientSelection | null;
  onChange: (next: PatientSelection | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query.trim(), 250);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const results = useQuery({
    queryKey: ['patients', 'search', debouncedQuery],
    queryFn: () =>
      api.get<{ patients: { id: number; name: string; phone: string | null }[] }>(
        `/api/patients/search?q=${encodeURIComponent(debouncedQuery)}`,
      ),
    enabled: open && debouncedQuery.length >= 2,
    staleTime: 30_000,
  });

  if (value && !open) {
    return (
      <div className="inline-flex h-8 items-center overflow-hidden rounded-lg bg-accent-cyan/10 ring-1 ring-inset ring-accent-cyan/30">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex items-center gap-1.5 px-2.5 text-[12.5px] font-medium text-fg"
        >
          <User className="size-3.5 text-accent-cyan-hover" />
          <span>Patient</span>
          <span className="text-fg-subtle">·</span>
          <span className="truncate max-w-[180px]">{value.name}</span>
        </button>
        <button
          type="button"
          aria-label="Clear patient filter"
          onClick={() => {
            onChange(null);
            setQuery('');
          }}
          className="flex h-full items-center border-l border-accent-cyan/20 px-1.5 text-fg-subtle transition-colors hover:bg-surface hover:text-fg"
        >
          <X className="size-3" />
        </button>
      </div>
    );
  }

  return (
    <div ref={rootRef} className="relative min-w-[240px] flex-1 basis-[280px]">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
      <input
        ref={inputRef}
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder="Search by patient name or phone…"
        aria-label="Search invoices by patient"
        className="h-8 w-full rounded-lg bg-elevated pl-9 pr-8 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
      />
      {query && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setQuery('');
            setOpen(false);
          }}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded text-fg-subtle hover:bg-surface hover:text-fg"
        >
          <X className="size-3" />
        </button>
      )}

      {open && (
        <div className="absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden rounded-lg bg-elevated shadow-lg ring-1 ring-inset ring-hairline">
          {debouncedQuery.length < 2 ? (
            <div className="px-3 py-3 text-[12px] text-fg-subtle">
              Type at least 2 characters to search.
            </div>
          ) : results.isLoading ? (
            <div className="flex items-center gap-2 px-3 py-3 text-[12px] text-fg-subtle">
              <Loader2 className="size-3.5 animate-spin" /> Searching…
            </div>
          ) : results.error ? (
            <div className="px-3 py-3 text-[12px] text-danger">
              {(results.error as Error).message}
            </div>
          ) : (results.data?.patients ?? []).length === 0 ? (
            <div className="px-3 py-3 text-[12px] text-fg-subtle">No matches.</div>
          ) : (
            <ul className="max-h-[280px] overflow-y-auto py-1">
              {(results.data?.patients ?? []).map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange({ id: p.id, name: p.name, phone: p.phone ?? null });
                      setQuery('');
                      setOpen(false);
                    }}
                    className={cn(
                      'flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12.5px] text-fg',
                      'hover:bg-surface focus-visible:outline-none focus-visible:bg-surface',
                    )}
                  >
                    <User className="size-3 shrink-0 text-fg-subtle" aria-hidden />
                    <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                    {p.phone && (
                      <span className="shrink-0 text-[11px] text-fg-subtle nums-tabular">
                        {formatPhone(p.phone)}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function InvoiceStatusBadge({
  slug,
  name,
}: {
  slug: string | null;
  name: string | null;
}) {
  if (!name) return <span className="text-[12px] text-fg-subtle">—</span>;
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
 * Standalone cancel-confirm modal triggered by the row's Cancel action.
 * Kept separate from the detail dialog so the row click goes straight to
 * confirm without rendering the heavier detail UI underneath. The detail
 * dialog still has its own footer Cancel button for the in-dialog flow.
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
              {invoice.patient_name ? (
                <>
                  {' '}
                  for <span className="font-medium text-fg">{invoice.patient_name}</span>
                </>
              ) : null}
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
