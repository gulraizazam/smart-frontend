import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Eye,
  Loader2,
  MapPin,
  Power,
  PowerOff,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { FilterPill, RadioPicker } from '@/components/filters/filter-pill';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useDataTable } from '@/lib/use-data-table';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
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
import { PlanDetailDialog } from '@/components/plans/plan-detail-dialog';
import { PlanCreateDialog } from '@/components/plans/plan-create-dialog';
import { PlanMembershipCreateDialog } from '@/components/plans/plan-membership-create-dialog';
import { ChevronDown, Package, Pencil, Plus, Ticket } from 'lucide-react';

/**
 * PlanDatatableResource row shape. Numbers have both formatted strings
 * ("19,498") and raw values ("19498.5"); the SPA prefers raw when doing
 * math and formatted when rendering.
 *
 * Server filter keys (see PlanDatatableRequest + PlanService::addPatientFilter):
 *   patient_name   — LIKE match on patient name (supports "name - phone")
 *   package_id     — exact plan-id match
 *   location_id    — centre
 *   plan_type      — plan | bundle | membership  (applied at PlanService:1117)
 *   status         — 0 | 1
 *   created_at     — "YYYY-MM-DD - YYYY-MM-DD" range string
 */
type PlanRow = {
  id: number;
  patient_id: number;
  name: string;
  phone: string | null;
  package_id: string;
  plan_name: string;
  location_id: string;
  location_name: string;
  city_name: string;
  session_count: number;
  consumed_count: number;
  total: string;
  total_raw: number;
  cash_receive: string;
  cash_receive_raw: number;
  settle_amount: string;
  settle_amount_raw: number;
  refunded: string;
  balance: string;
  active: boolean;
  status: 'Active' | 'Inactive';
  date: string;
  created_at: string;
  /** ISO timestamp of latest payment / bundle update / service consumption. */
  latest_activity: string | null;
  /**
   * True when the patient is in the dashboard at-risk pool (any of the three
   * slippage signals: cadence_break, abandoned_package, broken_commitment) AND
   * the plan still has unused sessions. Mirrors `AtRiskPatientsMetric` —
   * see the dashboard at-risk panel.
   */
  is_at_risk: boolean;
  membership_info: string | null;
  plan_type: 'plan' | 'bundle' | 'membership';
};

type DatatableTotals = {
  plan_count: number;
  total_value: number;
  total_received: number;
  total_refunded: number;
  total_outstanding: number;
  total_sessions: number;
  total_consumed: number;
};

type DatatableResponse = {
  data: PlanRow[];
  permissions?: {
    edit?: boolean;
    delete?: boolean;
    active?: boolean;
    inactive?: boolean;
    create?: boolean;
    log?: boolean;
    sms_log?: boolean;
    plans_cash_edit?: boolean;
    plans_cash_edit_payment_mode?: boolean;
    plans_cash_edit_amount?: boolean;
    plans_cash_edit_date?: boolean;
    plans_edit_sold_by?: boolean;
  };
  filter_values?: {
    locations?: Record<string, string>;
  };
  meta: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
    totals?: DatatableTotals;
  };
};

type SortField = 'created_at' | 'latest_activity' | 'total' | 'session_count' | 'consumed_count';
type SortDir = 'asc' | 'desc';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export default function PlansPage() {
  const qc = useQueryClient();
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 300);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [locationFilter, setLocationFilter] = useState<string>('');
  const [createdFrom, setCreatedFrom] = useState<string>('');
  const [createdTo, setCreatedTo] = useState<string>('');
  const [detailId, setDetailId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PlanRow | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [createSubtype, setCreateSubtype] = useState<'plan' | 'bundle' | 'membership' | null>(null);
  const [editPackageId, setEditPackageId] = useState<number | null>(null);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [sortField, setSortField] = useState<SortField>('created_at');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [presetHasBalance, setPresetHasBalance] = useState(false);
  const [presetStale90d, setPresetStale90d] = useState(false);
  const [presetUnused, setPresetUnused] = useState(false);
  const [presetMostlyDone, setPresetMostlyDone] = useState(false);

  const createdAt = createdFrom && createdTo ? `${createdFrom} - ${createdTo}` : '';

  // Selection lives outside the data-table hook, so we still need to
  // wipe it whenever the filtered set changes (a row visible on page 3
  // of yesterday's filter shouldn't stay "selected" once the operator
  // narrows down to a different cohort).
  useEffect(() => {
    setSelected(new Set());
  }, [debouncedSearch, statusFilter, typeFilter, locationFilter, createdAt, presetHasBalance, presetStale90d, presetUnused, presetMostlyDone]);

  const dt = useDataTable<PlanRow, NonNullable<DatatableResponse['permissions']>, NonNullable<DatatableResponse['filter_values']>>({
    feature: 'plans-global',
    endpoint: '/api/plans-optimized/global/datatable',
    search: {
      // Preset chips sit inside `search` because the backend's
      // PlanDatatableRequest::filters() reads `query.search`
      // preferentially; top-level keys on `query` are ignored
      // when search is present.
      has_balance: presetHasBalance ? 1 : undefined,
      stale_90d: presetStale90d ? 1 : undefined,
      unused_inventory: presetUnused ? 1 : undefined,
      mostly_done: presetMostlyDone ? 1 : undefined,
      // Server accepts patient_name (LIKE on name + phone) and
      // package_id (exact). Short numeric strings (≤6 digits)
      // look like package IDs; longer numerics are almost always
      // phone numbers, so route them through patient_name where
      // the backend will LIKE-match against the phone column.
      patient_name:
        debouncedSearch && (!/^\d+$/.test(debouncedSearch) || debouncedSearch.length > 6)
          ? debouncedSearch
          : undefined,
      package_id:
        debouncedSearch && /^\d+$/.test(debouncedSearch) && debouncedSearch.length <= 6
          ? debouncedSearch
          : undefined,
      status: statusFilter || undefined,
      plan_type: typeFilter || undefined,
      location_id: locationFilter || undefined,
      created_at: createdAt || undefined,
    },
    filterDeps: [
      debouncedSearch,
      statusFilter,
      typeFilter,
      locationFilter,
      createdAt,
      presetHasBalance,
      presetStale90d,
      presetUnused,
      presetMostlyDone,
    ],
    sort: { field: sortField, dir: sortDir },
  });
  const list = dt.query;
  const { page, perPage, setPage, setPerPage } = dt;

  const toggleStatus = useMutation({
    mutationFn: ({ id, active }: { id: number; active: 0 | 1 }) =>
      api.post('/api/plans/status', { id, status: active }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['plans'] }),
  });

  const deleteRow = useMutation({
    mutationFn: (id: number) => api.delete(`/api/plans/destroy/${id}`),
    onSuccess: () => {
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: ['plans'] });
    },
  });

  const bulkDelete = useMutation({
    mutationFn: (ids: number[]) =>
      api.post<{ success: boolean; message: string }>(
        '/api/plans-optimized/global/datatable',
        { delete: ids.join(',') },
        { raw: true },
      ),
    onSuccess: () => {
      setBulkOpen(false);
      setSelected(new Set());
      qc.invalidateQueries({ queryKey: ['plans'] });
    },
  });

  const { rows, total, totalPages } = dt;
  // The hook types `meta` as the standard envelope without `totals`,
  // but the global plans endpoint adds a footer-totals payload here.
  // Cast at the read site to keep the hook's type narrow elsewhere.
  const meta = list.data?.meta as DatatableResponse['meta'] | undefined;
  const perms = dt.permissions ?? {};
  const locationOptions = dt.filterValues?.locations ?? {};
  const hasFilters = !!(
    debouncedSearch
    || statusFilter
    || typeFilter
    || locationFilter
    || createdAt
    || presetHasBalance
    || presetStale90d
    || presetUnused
    || presetMostlyDone
  );

  const visibleIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const allSelectedOnPage = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
  const someSelectedOnPage = visibleIds.some((id) => selected.has(id));

  const togglePageSelection = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allSelectedOnPage) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const toggleRowSelection = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const clearFilters = () => {
    setSearchInput('');
    setStatusFilter('');
    setTypeFilter('');
    setLocationFilter('');
    setCreatedFrom('');
    setCreatedTo('');
    setPresetHasBalance(false);
    setPresetStale90d(false);
    setPresetUnused(false);
    setPresetMostlyDone(false);
  };

  const typeTone = (t: PlanRow['plan_type']) =>
    t === 'membership' ? 'brand' : t === 'bundle' ? 'warning' : 'neutral';

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Plans</h1>
          {total > 0 && (
            <span className="text-[13px] text-fg-subtle nums-tabular">
              <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> total
            </span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {selected.size > 0 && perms.delete !== false && (
            <>
              <span className="text-[12.5px] text-fg-muted">{selected.size} selected</span>
              <Button size="sm" variant="danger" onClick={() => setBulkOpen(true)}>
                <Trash2 className="size-3.5" /> Delete selected
              </Button>
            </>
          )}
          {perms.create !== false && (
            <div className="relative">
              <Button size="sm" onClick={() => setNewMenuOpen((v) => !v)}>
                <Plus className="size-3.5" /> New
                <ChevronDown className="size-3.5" />
              </Button>
              {newMenuOpen && (
                <>
                  {/* Backdrop to close */}
                  <div
                    className="fixed inset-0 z-10"
                    onClick={() => setNewMenuOpen(false)}
                  />
                  <div className="absolute right-0 z-20 mt-1 w-[180px] rounded-lg bg-elevated p-1 shadow-lg ring-1 ring-inset ring-hairline">
                    <NewMenuItem
                      icon={Plus}
                      label="Plan (services)"
                      onClick={() => {
                        setNewMenuOpen(false);
                        setCreateSubtype('plan');
                      }}
                    />
                    <NewMenuItem
                      icon={Package}
                      label="Bundle"
                      onClick={() => {
                        setNewMenuOpen(false);
                        setCreateSubtype('bundle');
                      }}
                    />
                    <NewMenuItem
                      icon={Ticket}
                      label="Membership"
                      onClick={() => {
                        setNewMenuOpen(false);
                        setCreateSubtype('membership');
                      }}
                    />
                  </div>
                </>
              )}
            </div>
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
            placeholder="Search by patient name, phone, or plan ID…"
            aria-label="Search plans"
            className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
        </div>
        <FilterPill
          icon={Tag}
          label="Type"
          value={typeFilter || undefined}
          onClear={() => setTypeFilter('')}
          popover={
            <RadioPicker
              title="Type"
              options={[
                { id: 'plan', name: 'Plan' },
                { id: 'bundle', name: 'Bundle' },
                { id: 'membership', name: 'Membership' },
              ]}
              value={typeFilter}
              onChange={setTypeFilter}
            />
          }
        />
        <FilterPill
          icon={Tag}
          label="Status"
          value={statusFilter === '1' ? 'Active' : statusFilter === '0' ? 'Inactive' : undefined}
          onClear={() => setStatusFilter('')}
          popover={
            <RadioPicker
              title="Status"
              options={[
                { id: '1', name: 'Active' },
                { id: '0', name: 'Inactive' },
              ]}
              value={statusFilter}
              onChange={setStatusFilter}
            />
          }
        />
        {Object.keys(locationOptions).length > 0 && (
          <FilterPill
            icon={MapPin}
            label="Centre"
            value={locationOptions[locationFilter] ?? undefined}
            onClear={() => setLocationFilter('')}
            popoverWidth="min-w-[280px]"
            popover={
              <RadioPicker
                title="Centre"
                options={Object.entries(locationOptions).map(([id, name]) => ({ id, name }))}
                value={locationFilter}
                onChange={setLocationFilter}
              />
            }
          />
        )}
        <FilterPill
          icon={CalendarRange}
          label="Created"
          value={createdAt || undefined}
          onClear={() => {
            setCreatedFrom('');
            setCreatedTo('');
          }}
          popoverWidth="min-w-[280px]"
          popover={
            <div className="p-3">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Created between</div>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={createdFrom}
                  onChange={(e) => setCreatedFrom(e.target.value)}
                  className="h-8 flex-1 rounded-md bg-elevated px-2 text-[12.5px] ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                  aria-label="From date"
                />
                <span className="text-fg-subtle">→</span>
                <input
                  type="date"
                  value={createdTo}
                  onChange={(e) => setCreatedTo(e.target.value)}
                  className="h-8 flex-1 rounded-md bg-elevated px-2 text-[12.5px] ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                  aria-label="To date"
                />
              </div>
            </div>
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

      {/* Quick-filter preset chips — saved scans ops would otherwise
          rebuild manually. Additive: toggling several narrows the set
          (e.g. "Stale 90d+ × Has balance" = ignored plans with money
          still owed). */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">
          Quick filters
        </span>
        <PresetChip
          label="Has outstanding"
          active={presetHasBalance}
          onToggle={() => setPresetHasBalance((v) => !v)}
          tone="amber"
          title="Patient still owes money on the plan"
        />
        <PresetChip
          label="Stale 90d+"
          active={presetStale90d}
          onToggle={() => setPresetStale90d((v) => !v)}
          tone="rose"
          title="No payment or session activity in the last 90 days"
        />
        <PresetChip
          label="Unused inventory"
          active={presetUnused}
          onToggle={() => setPresetUnused((v) => !v)}
          tone="slate"
          title="Sessions remain but none consumed yet — fresh purchases that never started"
        />
        <PresetChip
          label="Mostly done"
          active={presetMostlyDone}
          onToggle={() => setPresetMostlyDone((v) => !v)}
          tone="emerald"
          title="80%+ consumed — upsell candidates, ready for the next plan"
        />
      </div>

      <Card className="overflow-hidden">
        <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow className="border-b border-hairline">
                {perms.delete !== false && (
                  <TableHead className="w-[44px] pl-4">
                    <input
                      type="checkbox"
                      aria-label="Select all on page"
                      checked={allSelectedOnPage}
                      ref={(el) => {
                        if (el) el.indeterminate = !allSelectedOnPage && someSelectedOnPage;
                      }}
                      onChange={togglePageSelection}
                      className="size-3.5 rounded border-hairline text-brand-blue focus:ring-2 focus:ring-accent-cyan/50"
                    />
                  </TableHead>
                )}
                <TableHead className="w-[100px] pl-4 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                  <SortableHeaderLabel
                    field="created_at"
                    label="Plan #"
                    activeField={sortField}
                    activeDir={sortDir}
                    onSort={(f, d) => { setSortField(f); setSortDir(d); }}
                  />
                </TableHead>
                <TableHead className="min-w-[220px] whitespace-nowrap text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Patient & plan</TableHead>
                <TableHead
                  className="w-[80px] whitespace-nowrap text-[11px] font-semibold uppercase tracking-wide text-fg-subtle"
                  title="Plan has unused sessions and no future booking at the branch"
                >
                  At-risk
                </TableHead>
                <TableHead className="hidden w-[160px] whitespace-nowrap text-[11px] font-semibold uppercase tracking-wide text-fg-subtle xl:table-cell">Centre</TableHead>
                <TableHead
                  className="hidden w-[100px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle text-right md:table-cell"
                  title="Consumed sessions / total sessions on this plan"
                >
                  <SortableHeaderLabel
                    field="consumed_count"
                    label="Sessions"
                    align="right"
                    activeField={sortField}
                    activeDir={sortDir}
                    onSort={(f, d) => { setSortField(f); setSortDir(d); }}
                  />
                </TableHead>
                <TableHead className="w-[110px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle text-right">
                  <SortableHeaderLabel
                    field="total"
                    label="Total"
                    align="right"
                    activeField={sortField}
                    activeDir={sortDir}
                    onSort={(f, d) => { setSortField(f); setSortDir(d); }}
                  />
                </TableHead>
                <TableHead className="hidden w-[100px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle text-right lg:table-cell">Outstanding</TableHead>
                <TableHead
                  className="hidden w-[110px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle md:table-cell"
                  title="Latest payment, bundle update, or session consumed"
                >
                  <SortableHeaderLabel
                    field="latest_activity"
                    label="Last activity"
                    activeField={sortField}
                    activeDir={sortDir}
                    onSort={(f, d) => { setSortField(f); setSortDir(d); }}
                  />
                </TableHead>
                <TableHead className="w-[130px] pr-3 text-end" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.isLoading && Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  {perms.delete !== false && <TableCell className="pl-4"><Skeleton className="size-3.5" /></TableCell>}
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-16" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-full max-w-[280px]" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell className="hidden py-2.5 xl:table-cell"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="hidden py-2.5 md:table-cell"><Skeleton className="ml-auto h-4 w-12" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="ml-auto h-4 w-20" /></TableCell>
                  <TableCell className="hidden py-2.5 lg:table-cell"><Skeleton className="ml-auto h-4 w-16" /></TableCell>
                  <TableCell className="hidden py-2.5 md:table-cell"><Skeleton className="h-4 w-16" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
              {!list.isLoading && rows.map((row) => {
                const balanceNum = Number(String(row.balance).replace(/,/g, ''));
                const isSelected = selected.has(row.id);
                return (
                  <TableRow
                    key={row.id}
                    className={cn(
                      'group cursor-pointer',
                      isSelected && 'bg-surface',
                      // Inactive plans recede so the active rows pop —
                      // ops attention should land on what's still live.
                      !row.active && 'opacity-60',
                    )}
                    onClick={() => setDetailId(row.id)}
                  >
                    {perms.delete !== false && (
                      <TableCell className="pl-4" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select plan #${row.package_id}`}
                          checked={isSelected}
                          onChange={() => toggleRowSelection(row.id)}
                          className="size-3.5 rounded border-hairline text-brand-blue focus:ring-2 focus:ring-accent-cyan/50"
                        />
                      </TableCell>
                    )}
                    <TableCell className="py-2.5 pl-4 nums-tabular text-[12.5px] text-fg-muted">
                      #{row.package_id}
                    </TableCell>
                    <TableCell className="py-2 min-w-[200px]">
                      <PatientCell
                        name={row.name}
                        planName={row.plan_name}
                        membershipInfo={row.membership_info}
                        phone={row.phone}
                      />
                    </TableCell>
                    <TableCell className="py-2.5">
                      {row.is_at_risk ? (
                        <span
                          className="inline-flex items-center whitespace-nowrap rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200"
                          title={
                            'Patient is in the at-risk pool — one or more slippage signals are firing:\n' +
                            '• Cadence break — overdue vs. their personal visit cadence (>1.5× median gap, 30d floor)\n' +
                            '• Abandoned package — active package with unused sessions, no upcoming booking, last 6 months\n' +
                            '• Broken commitment — no-showed or cancelled after last visit, last 90 days\n' +
                            '\nThis plan still has unused sessions, so it sits inside the recoverable bucket.'
                          }
                        >
                          At-risk
                        </span>
                      ) : (
                        <span className="text-[11.5px] text-fg-subtle/60">—</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden py-2.5 text-[12.5px] text-fg-muted xl:table-cell">
                      <div className="truncate">{row.city_name}</div>
                      <div className="truncate text-[11px] text-fg-subtle">{row.location_name}</div>
                    </TableCell>
                    <TableCell
                      className="hidden py-2.5 text-right nums-tabular text-[12px] md:table-cell"
                      title={`${row.consumed_count} of ${row.session_count} sessions consumed`}
                    >
                      <SessionsCell consumed={row.consumed_count} total={row.session_count} />
                    </TableCell>
                    <TableCell className="py-2.5 text-right nums-tabular text-[13px] font-medium text-fg">
                      {row.total}
                    </TableCell>
                    <TableCell
                      className={cn(
                        'hidden py-2.5 text-right nums-tabular text-[12.5px] lg:table-cell',
                        balanceNum > 0 ? 'text-warning font-medium' : 'text-fg-subtle',
                      )}
                    >
                      {row.balance}
                    </TableCell>
                    <TableCell className="hidden py-2.5 md:table-cell">
                      <LastActivityCell iso={row.latest_activity} />
                    </TableCell>
                    <TableCell className="py-2.5 pr-3 text-end" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-0.5">
                        <RowIconAction icon={Eye} label="View detail" onClick={() => setDetailId(row.id)} />
                        {perms.edit !== false && row.plan_type !== 'membership' && (
                          <RowIconAction
                            icon={Pencil}
                            label="Edit plan"
                            onClick={() => setEditPackageId(row.id)}
                          />
                        )}
                        {(perms.active || perms.inactive) && (
                          <RowIconAction
                            icon={row.active ? PowerOff : Power}
                            label={row.active ? 'Deactivate' : 'Activate'}
                            onClick={() => toggleStatus.mutate({ id: row.id, active: row.active ? 0 : 1 })}
                          />
                        )}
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
                );
              })}
            </TableBody>
          </Table>
          {meta?.totals && (meta.totals.plan_count > 0) && (
            <FooterTotalsRow totals={meta.totals} />
          )}
        </div>

        <div className="divide-y divide-hairline/70 md:hidden">
          {list.isLoading && Array.from({ length: 4 }).map((_, i) => (
            <div key={`m-sk-${i}`} className="p-4"><Skeleton className="h-14 w-full" /></div>
          ))}
          {!list.isLoading && rows.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => setDetailId(row.id)}
              className="flex w-full items-start gap-3 p-4 text-left transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[14px] font-medium text-fg">{row.name}</span>
                  <Badge variant={typeTone(row.plan_type)}>{row.plan_type}</Badge>
                </div>
                <div className="mt-0.5 truncate text-[12px] text-fg-subtle">{row.plan_name}</div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-fg-subtle">
                  <span className="nums-tabular text-fg">{row.total}</span>
                  {Number(String(row.balance).replace(/,/g, '')) > 0 && (
                    <span className="nums-tabular text-warning">Balance: {row.balance}</span>
                  )}
                  <span>{row.active ? 'Active' : 'Inactive'}</span>
                </div>
              </div>
            </button>
          ))}
        </div>

        {!list.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Search className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {hasFilters ? 'No plans match your filters' : 'No plans yet'}
            </h3>
            <p className="mt-1 max-w-xs text-[12.5px] text-fg-muted">
              {hasFilters
                ? 'Try clearing filters or adjusting your search.'
                : 'Plans sold to patients will appear here. Create flow is in the legacy admin while the SPA catches up.'}
            </p>
            {hasFilters && (
              <Button size="sm" variant="secondary" className="mt-4" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
          </div>
        )}

        {list.error && (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load plans: {(list.error as Error).message}
          </div>
        )}

        {!!meta && rows.length > 0 && (
          <div className="flex flex-col items-center justify-between gap-3 border-t border-hairline px-4 py-3 sm:flex-row">
            <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
              <span>Rows per page</span>
              <Select value={String(perPage)} onChange={(e) => setPerPage(Number(e.target.value))} className="h-8 w-20">
                {PAGE_SIZE_OPTIONS.map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </Select>
              <span className="ml-2">
                {(page - 1) * perPage + 1}–{Math.min(page * perPage, total)} of {total.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="secondary" size="sm" disabled={page <= 1 || list.isFetching} onClick={() => setPage(Math.max(1, page - 1))}>
                <ChevronLeft className="size-3.5" /> Prev
              </Button>
              <div className="px-2 text-[12.5px] text-fg-muted">
                Page <span className="font-medium text-fg">{page}</span> of {totalPages}
              </div>
              <Button variant="secondary" size="sm" disabled={page >= totalPages || list.isFetching} onClick={() => setPage(page + 1)}>
                Next <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      <PlanCreateDialog
        open={createSubtype === 'plan' || createSubtype === 'bundle'}
        onOpenChange={(o) => !o && setCreateSubtype(null)}
        subtype={createSubtype === 'bundle' ? 'bundle' : 'plan'}
      />
      <PlanMembershipCreateDialog
        open={createSubtype === 'membership'}
        onOpenChange={(o) => !o && setCreateSubtype(null)}
      />
      {editPackageId != null && (
        <PlanCreateDialog
          open
          onOpenChange={(o) => !o && setEditPackageId(null)}
          editPackageId={editPackageId}
        />
      )}

      <PlanDetailDialog
        planId={detailId ?? undefined}
        open={detailId !== null}
        onOpenChange={(o) => !o && setDetailId(null)}
        canViewSmsLogs={perms.sms_log !== false}
        canEditCash={perms.plans_cash_edit !== false}
        canEditSoldBy={perms.plans_edit_sold_by !== false}
        canRefund={perms.edit !== false}
        canViewLog={perms.log !== false}
        cashPermissions={{
          paymentMode: perms.plans_cash_edit_payment_mode !== false,
          amount: perms.plans_cash_edit_amount !== false,
          date: perms.plans_cash_edit_date !== false,
        }}
      />

      <Dialog open={deleteTarget !== null} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete plan?"
            description={deleteTarget
              ? <>This will permanently remove plan <span className="font-medium text-fg">#{deleteTarget.package_id}</span> for <span className="font-medium text-fg">{deleteTarget.name}</span>. The server blocks deletion if any invoice or cash advance still references this plan.</>
              : undefined}
          />
          {deleteRow.error && (
            <div role="alert" className="mx-5 mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {(deleteRow.error as Error).message}
            </div>
          )}
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)} disabled={deleteRow.isPending}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => deleteTarget && deleteRow.mutate(deleteTarget.id)}
              disabled={deleteRow.isPending}
            >
              {deleteRow.isPending && <Loader2 className="size-4 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={bulkOpen} onOpenChange={setBulkOpen}>
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title={`Delete ${selected.size} plans?`}
            description="This will permanently delete the selected plans. The server skips any plan that still has invoices or cash advances referencing it."
          />
          {bulkDelete.error && (
            <div role="alert" className="mx-5 mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {(bulkDelete.error as Error).message}
            </div>
          )}
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => setBulkOpen(false)} disabled={bulkDelete.isPending}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => bulkDelete.mutate(Array.from(selected))}
              disabled={bulkDelete.isPending || selected.size === 0}
            >
              {bulkDelete.isPending && <Loader2 className="size-4 animate-spin" />}
              Delete {selected.size}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function NewMenuItem({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof Plus;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] transition-colors hover:bg-surface"
    >
      <Icon className="size-3.5 text-fg-subtle" />
      <span>{label}</span>
    </button>
  );
}

/**
 * Patient cell — compact two-line layout so the column doesn't feel
 * crowded even at narrow viewport widths. Membership info drops in as
 * a small badge instead of inline text. Empty/dash plan names are
 * suppressed so rows never render "— · No Membership".
 */
function PatientCell({
  name,
  planName,
  membershipInfo,
  phone,
}: {
  name: string;
  planName: string;
  membershipInfo: string | null;
  phone: string | null;
}) {
  const trimmedPlan = (planName ?? '').trim();
  const showPlanName = trimmedPlan !== '' && trimmedPlan !== '-';
  const trimmedMembership = (membershipInfo ?? '').trim();
  const showMembership =
    trimmedMembership !== '' && trimmedMembership !== 'No Membership';
  return (
    <div className="min-w-0">
      <div className="truncate text-[13px] font-medium text-fg" title={name}>
        {name}
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-fg-subtle">
        {phone && (
          <a
            href={`tel:${phone}`}
            onClick={(e) => e.stopPropagation()}
            className="tabular-nums hover:text-fg"
          >
            {phone}
          </a>
        )}
        {showPlanName && (
          <>
            {phone && <span className="text-fg-subtle/40">·</span>}
            <span className="truncate" title={trimmedPlan}>
              {trimmedPlan}
            </span>
          </>
        )}
        {showMembership && (
          <span
            className="whitespace-nowrap rounded-sm bg-indigo-50 px-1 py-[1px] text-[9.5px] font-medium text-indigo-700 ring-1 ring-indigo-100"
            title={trimmedMembership}
          >
            {trimmedMembership}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Quick-filter preset chip. Toggles a boolean filter on the server
 * (has_balance / stale_90d / unused_inventory / mostly_done). When
 * active, renders with a filled accent; inactive chips are outlined.
 */
function PresetChip({
  label,
  active,
  onToggle,
  tone = 'slate',
  title,
}: {
  label: string;
  active: boolean;
  onToggle: () => void;
  tone?: 'slate' | 'amber' | 'rose' | 'emerald';
  title?: string;
}) {
  const toneActive =
    tone === 'amber'
      ? 'bg-amber-100 text-amber-800 ring-amber-300'
      : tone === 'rose'
        ? 'bg-rose-100 text-rose-800 ring-rose-300'
        : tone === 'emerald'
          ? 'bg-emerald-100 text-emerald-800 ring-emerald-300'
          : 'bg-slate-200 text-slate-800 ring-slate-300';
  return (
    <button
      type="button"
      onClick={onToggle}
      title={title}
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium transition',
        active
          ? cn('ring-1', toneActive)
          : 'bg-elevated text-fg-subtle ring-1 ring-hairline hover:ring-slate-300 hover:text-fg',
      )}
    >
      {label}
      {active && <span className="text-[10px] opacity-70">✕</span>}
    </button>
  );
}

/**
 * Sortable header label — click toggles direction, second click on a
 * different field switches to that field at desc. Indicator arrow only
 * shows on the active field.
 */
function SortableHeaderLabel({
  field,
  label,
  align = 'left',
  activeField,
  activeDir,
  onSort,
}: {
  field: SortField;
  label: string;
  align?: 'left' | 'right';
  activeField: SortField;
  activeDir: SortDir;
  onSort: (f: SortField, d: SortDir) => void;
}) {
  const isActive = activeField === field;
  const handleClick = () => {
    if (isActive) {
      onSort(field, activeDir === 'asc' ? 'desc' : 'asc');
    } else {
      onSort(field, 'desc');
    }
  };
  return (
    <button
      type="button"
      onClick={handleClick}
      className={cn(
        'inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle hover:text-fg',
        align === 'right' && 'flex-row-reverse',
      )}
      title={`Sort by ${label}`}
    >
      <span>{label}</span>
      {isActive && (
        <span aria-hidden className="text-[9px]">
          {activeDir === 'asc' ? '▲' : '▼'}
        </span>
      )}
    </button>
  );
}

/**
 * Last-activity cell — shows the date of the most recent payment,
 * bundle update, or session consumption. Coloured by recency band so
 * stale plans stand out:
 *   • green/none  ≤30d (active)
 *   • amber       31–90d (cooling)
 *   • rose        >90d (cold — at-risk signal)
 */
function LastActivityCell({ iso }: { iso: string | null }) {
  if (!iso) {
    return <span className="text-[11.5px] text-fg-subtle/60">—</span>;
  }
  const ms = Date.now() - new Date(iso).getTime();
  const days = Math.max(0, Math.floor(ms / 86400000));
  const tone =
    days <= 30
      ? 'text-fg-muted'
      : days <= 90
        ? 'text-amber-600'
        : 'text-rose-600';
  const dateStr = new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: '2-digit' });
  return (
    <div className={cn('text-[11.5px] tabular-nums', tone)} title={`Last activity: ${dateStr} (${days}d ago)`}>
      <div>{dateStr}</div>
      <div className="text-[10.5px] opacity-80">{days}d ago</div>
    </div>
  );
}

/**
 * Footer totals strip — sums across the FILTERED query (not just the
 * visible page) so the operator gets a magnitude check that respects
 * the current scan. Renders as a compact pill-bar below the table to
 * stay out of the way until you look for it.
 */
function FooterTotalsRow({ totals }: { totals: DatatableTotals }) {
  const sessionsPct = totals.total_sessions > 0
    ? Math.round((totals.total_consumed / totals.total_sessions) * 100)
    : 0;
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-hairline bg-slate-50/60 px-4 py-2 text-[11.5px]">
      <span className="text-fg-subtle">
        <span className="font-semibold text-fg tabular-nums">{totals.plan_count.toLocaleString()}</span> plans
      </span>
      <span className="text-fg-subtle">·</span>
      <span className="text-fg-subtle">
        Total <span className="font-semibold text-fg tabular-nums">{fmtPKRCompact(totals.total_value)}</span>
      </span>
      <span className="text-fg-subtle">·</span>
      <span className="text-fg-subtle">
        Received <span className="font-semibold text-emerald-700 tabular-nums">{fmtPKRCompact(totals.total_received)}</span>
      </span>
      <span className="text-fg-subtle">·</span>
      <span className="text-fg-subtle">
        Outstanding{' '}
        <span
          className={cn(
            'font-semibold tabular-nums',
            totals.total_outstanding > 0 ? 'text-warning' : 'text-fg-subtle',
          )}
        >
          {fmtPKRCompact(totals.total_outstanding)}
        </span>
      </span>
      <span className="text-fg-subtle">·</span>
      <span className="text-fg-subtle">
        Sessions{' '}
        <span className="font-semibold text-fg tabular-nums">
          {totals.total_consumed.toLocaleString()} / {totals.total_sessions.toLocaleString()}
        </span>{' '}
        <span className="text-fg-subtle">({sessionsPct}%)</span>
      </span>
    </div>
  );
}

/** Compact PKR formatter for the totals pill. */
function fmtPKRCompact(n: number): string {
  if (!n || n <= 0) return 'PKR 0';
  if (n >= 1e6) return `PKR ${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `PKR ${(n / 1e3).toFixed(1)}K`;
  return `PKR ${Math.round(n).toLocaleString()}`;
}

/**
 * Sessions cell — "consumed / total" with a thin progress bar so plan
 * exhaustion is scannable at a glance. Coloured by completion band:
 *   • green  ≥80% consumed (mostly done — upsell candidate)
 *   • amber  20–80% (mid-plan, on track)
 *   • rose   <20% with sessions left (barely touched — abandonment risk)
 *   • slate  zero sessions / no data
 */
function SessionsCell({ consumed, total }: { consumed: number; total: number }) {
  if (total === 0) {
    return <span className="text-fg-subtle/60">—</span>;
  }
  const pct = Math.round((consumed / total) * 100);
  const tone =
    pct >= 80
      ? 'bg-emerald-500'
      : pct >= 20
        ? 'bg-amber-500'
        : 'bg-rose-400';
  return (
    <div className="inline-flex flex-col items-end gap-0.5">
      <span className="text-fg-muted">
        <span className="font-medium text-fg">{consumed}</span>
        <span className="text-fg-subtle"> / {total}</span>
      </span>
      <span className="block h-[3px] w-12 overflow-hidden rounded-full bg-surface">
        <span className={cn('block h-full rounded-full', tone)} style={{ width: `${pct}%` }} />
      </span>
    </div>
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
