import { lazy, Suspense, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CalendarRange,
  Eye,
  MapPin,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { MembershipBadge, type MembershipInfo } from '@/components/plans/membership-badge';
import { classifySearch, highlightDigits, highlightMatch } from '@/lib/highlight';
import { usePermissions } from '@/lib/permissions';
import { FilterPill, RadioPicker } from '@/components/filters/filter-pill';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import { ListPageHeader } from '@/components/ui/list-page-header';
import { ListSearchInput } from '@/components/ui/list-search-input';
import { PhoneLink } from '@/components/ui/phone-link';
import { CopyableId } from '@/components/ui/copyable-id';
import { UserAvatar } from '@/components/ui/user-avatar';
import { SortHeader } from '@/components/ui/sort-header';
import { PresetChip } from '@/components/ui/preset-chip';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useDataTable } from '@/lib/use-data-table';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { ErrorBox } from '@/components/ui/error-box';
import { RowIconAction } from '@/components/ui/row-icon-action';
import { DataTablePagination } from '@/components/ui/data-table-pagination';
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
// Plan dialogs are heavy (create dialog is ~900 lines + form/validation tree;
// membership create + detail each pull their own subgraphs). They never
// render on the list view's initial paint — only when the user opens a
// row or hits "New". Lazy-loading them moves their code out of the
// `plans` chunk so the list paints faster on cold cache.
// Module-level chunk preloaders. Calling these on row hover warms
// the lazy chunks so the first View/Manage click after a hard refresh
// doesn't pay for both chunk-fetch AND data-fetch — the chunks are
// already in the module cache by the time the dialog mounts. Both
// return the same Promise import() returns, so calling them multiple
// times is free (the bundler dedupes the network request).
const preloadDetailChunk = () => import('@/components/plans/plan-detail-dialog');
const preloadCreateChunk = () => import('@/components/plans/plan-create-dialog');
const preloadMembershipChunk = () => import('@/components/plans/plan-membership-create-dialog');
const preloadMembershipEditChunk = () =>
  import('@/components/plans/plan-membership-edit-dialog');

const PlanDetailDialog = lazy(() =>
  preloadDetailChunk().then((m) => ({ default: m.PlanDetailDialog })),
);
const PlanCreateDialog = lazy(() =>
  preloadCreateChunk().then((m) => ({ default: m.PlanCreateDialog })),
);
const PlanMembershipCreateDialog = lazy(() =>
  preloadMembershipChunk().then((m) => ({
    default: m.PlanMembershipCreateDialog,
  })),
);
const PlanMembershipEditDialog = lazy(() =>
  preloadMembershipEditChunk().then((m) => ({
    default: m.PlanMembershipEditDialog,
  })),
);
import { ChevronDown, Package, Pencil, Plus, Ticket } from 'lucide-react';

/**
 * PlanDatatableResource row shape. Numbers have both formatted strings
 * ("19,498") and raw values ("19498.5"); the SPA prefers raw when doing
 * math and formatted when rendering.
 *
 * Server filter keys (see PlanDatatableRequest + PlanService::applyUnifiedSearch):
 *   q              — unified search; backend routes by shape
 *                    (`C-<id>` / `P-<id>` → patient_id;
 *                     digits with leading `0`/`+`/`92` → phone (FT-indexed);
 *                     ≥7-digit numeric → phone;
 *                     1–6-digit numeric → plan_id OR patient_id;
 *                     text → FULLTEXT name match)
 *   location_id    — centre
 *   plan_type      — plan | bundle | membership
 *   status         — 0 | 1
 *   created_at     — "YYYY-MM-DD - YYYY-MM-DD" range string
 *   has_balance / stale_90d / unused_inventory / mostly_done — preset chips
 */
type PlanRow = {
  id: number;
  patient_id: number | string;
  name: string;
  phone: string | null;
  package_id: string;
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
  membership: MembershipInfo | null;
  plan_type: 'plan' | 'bundle' | 'membership';
  /** Server-side delete-rule pre-check. Mirrors `PlanService::deletePlan`'s
   *  child-record check so we can disable the row trash icon ahead of time
   *  and surface the reason in a tooltip. */
  can_delete: boolean;
  delete_blocked_reason: string | null;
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
    plans_cash_delete?: boolean;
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
  };
};

type SortField = 'created_at' | 'latest_activity' | 'total' | 'cash_receive' | 'settle_amount' | 'session_count' | 'consumed_count';
type SortDir = 'asc' | 'desc';

export default function PlansPage() {
  const qc = useQueryClient();
  // Phone visibility on the listing follows the legacy `@can('contact')`
  // gate. Derived once per render and passed down to the row renderers.
  const { has: hasPermission } = usePermissions();
  const canSeePhone = hasPermission('contact');
  // Page-entry gate. Datatable and writes are also server-enforced; this
  // turns the API 403 into a clean no-permission card.
  const canView = hasPermission('plans.list.view');
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 300);
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [locationFilter, setLocationFilter] = useState<string>('');
  const [createdFrom, setCreatedFrom] = useState<string>('');
  const [createdTo, setCreatedTo] = useState<string>('');
  const [detailId, setDetailId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PlanRow | null>(null);
  const [createSubtype, setCreateSubtype] = useState<'plan' | 'bundle' | 'membership' | null>(null);
  const [editPackageId, setEditPackageId] = useState<number | null>(null);
  // Membership edits go through their own dialog — `plan-create-dialog`
  // is wired only to the plan/bundle subtypes.
  const [editMembershipId, setEditMembershipId] = useState<number | null>(null);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [sortField, setSortField] = useState<SortField>('created_at');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [presetHasBalance, setPresetHasBalance] = useState(false);
  const [presetStale90d, setPresetStale90d] = useState(false);
  const [presetUnused, setPresetUnused] = useState(false);
  const [presetMostlyDone, setPresetMostlyDone] = useState(false);

  const createdAt = createdFrom && createdTo ? `${createdFrom} - ${createdTo}` : '';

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
      // Unified search — frontend just forwards the raw input. Backend
      // (PlanService::applyUnifiedSearch) handles all four lookup
      // buckets via shape detection: `C-<id>` / `P-<id>` → patient,
      // ≥7-digit numeric → phone, ≤6-digit numeric → plan id OR
      // patient id (whichever matches), text → name FULLTEXT match.
      q: debouncedSearch || undefined,
      plan_type: typeFilter || undefined,
      location_id: locationFilter || undefined,
      created_at: createdAt || undefined,
    },
    filterDeps: [
      debouncedSearch,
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

  /** Adapter for the shared `<SortHeader>` — flips direction when the
   * active column is clicked, otherwise switches to the new column at
   * desc (most-recent / largest first is the conventional first-click
   * direction for the columns plans exposes). */
  const sortState = { field: sortField, sort: sortDir };
  const toggleSort = (f: SortField) => {
    if (sortField === f) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(f);
      setSortDir('desc');
    }
  };

  const deleteRow = useMutation({
    mutationFn: (id: number) => api.delete(`/api/plans/destroy/${id}`),
    onSuccess: () => {
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: ['plans'] });
      qc.invalidateQueries({ queryKey: ['plans-global'] });
    },
  });

  const { rows, total, totalPages } = dt;
  const perms = dt.permissions ?? {};
  const locationOptions = dt.filterValues?.locations ?? {};
  const hasFilters = !!(
    debouncedSearch
    || typeFilter
    || locationFilter
    || createdAt
    || presetHasBalance
    || presetStale90d
    || presetUnused
    || presetMostlyDone
  );

  const clearFilters = () => {
    setSearchInput('');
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

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Plans</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view plans.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Plans"
        total={total}
        actions={
          perms.create !== false && (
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
          )
        }
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <ListSearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search by name, phone, plan ID, or client ID (C-…)"
          ariaLabel="Search plans"
        />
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
                <TableHead className="w-[100px] pl-4 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                  <SortHeader field="created_at" label="Plan #" sort={sortState} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="min-w-[220px] whitespace-nowrap text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Patient</TableHead>
                <TableHead className="hidden w-[160px] whitespace-nowrap text-[11px] font-semibold uppercase tracking-wide text-fg-subtle xl:table-cell">Centre</TableHead>
                <TableHead
                  className="hidden w-[100px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle text-right md:table-cell"
                  title="Consumed sessions / total sessions on this plan"
                >
                  <SortHeader field="consumed_count" label="Sessions" align="right" sort={sortState} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="w-[110px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle text-right">
                  <SortHeader field="total" label="Total" align="right" sort={sortState} onToggle={toggleSort} />
                </TableHead>
                <TableHead
                  className="hidden w-[110px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle text-right lg:table-cell"
                  title="Sum of all payments received against this plan (cash_flow=in, excluding cancelled)"
                >
                  <SortHeader field="cash_receive" label="Cash in" align="right" sort={sortState} onToggle={toggleSort} />
                </TableHead>
                <TableHead
                  className="hidden w-[110px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle text-right lg:table-cell"
                  title="Sum of amounts settled against this plan (cash_flow=out, excluding refunds)"
                >
                  <SortHeader field="settle_amount" label="Settled" align="right" sort={sortState} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="hidden w-[100px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle text-right lg:table-cell">Outstanding</TableHead>
                <TableHead
                  className="hidden w-[110px] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle md:table-cell"
                  title="Latest payment, bundle update, or session consumed"
                >
                  <SortHeader field="latest_activity" label="Activity" sort={sortState} onToggle={toggleSort} />
                </TableHead>
                <TableHead className="w-[130px] pr-3 text-end" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.isLoading && Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-16" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-full max-w-[280px]" /></TableCell>
                  <TableCell className="hidden py-2.5 xl:table-cell"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="hidden py-2.5 md:table-cell"><Skeleton className="ml-auto h-4 w-12" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="ml-auto h-4 w-20" /></TableCell>
                  <TableCell className="hidden py-2.5 lg:table-cell"><Skeleton className="ml-auto h-4 w-20" /></TableCell>
                  <TableCell className="hidden py-2.5 lg:table-cell"><Skeleton className="ml-auto h-4 w-20" /></TableCell>
                  <TableCell className="hidden py-2.5 lg:table-cell"><Skeleton className="ml-auto h-4 w-16" /></TableCell>
                  <TableCell className="hidden py-2.5 md:table-cell"><Skeleton className="h-4 w-16" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
              {!list.isLoading && rows.map((row) => {
                const balanceNum = Number(String(row.balance).replace(/,/g, ''));
                return (
                  <TableRow
                    key={row.id}
                    className="group cursor-pointer"
                    onClick={() => setDetailId(row.id)}
                    // Warm both the lazy chunk and the data fetch on
                    // hover so the first View click after a hard
                    // refresh doesn't pay for chunk-load AND data-load
                    // sequentially. Both promises are idempotent — the
                    // bundler/React Query dedupe re-hovers.
                    onMouseEnter={() => {
                      preloadDetailChunk();
                      // Manage dialog often follows a view, so warm it
                      // too — cheap and pre-empts the "click view then
                      // manage" double-jump after a hard refresh.
                      preloadCreateChunk();
                      qc.prefetchQuery({
                        queryKey: ['plans', 'detail', row.id],
                        queryFn: () => api.get(`/api/plans/display/${row.id}`),
                      });
                    }}
                  >
                    <TableCell className="py-2.5 pl-4 nums-tabular text-[12.5px] text-fg-muted">
                      #{highlightDigits(row.package_id, debouncedSearch)}
                    </TableCell>
                    <TableCell className="py-2 min-w-[200px]">
                      <PatientCell
                        name={row.name}
                        patientId={row.patient_id}
                        membership={row.membership}
                        phone={row.phone}
                        search={debouncedSearch}
                        canSeePhone={canSeePhone}
                      />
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
                        row.cash_receive_raw > 0 ? 'text-fg' : 'text-fg-subtle',
                      )}
                      title="Sum of all payments received on this plan"
                    >
                      {row.cash_receive}
                    </TableCell>
                    <TableCell
                      className={cn(
                        'hidden py-2.5 text-right nums-tabular text-[12.5px] lg:table-cell',
                        row.settle_amount_raw > 0 ? 'text-fg' : 'text-fg-subtle',
                      )}
                      title="Sum of settled amounts on this plan"
                    >
                      {row.settle_amount}
                    </TableCell>
                    <TableCell
                      className={cn(
                        'hidden py-2.5 text-right nums-tabular text-[12.5px] lg:table-cell',
                        balanceNum > 0
                          ? 'text-warning font-medium'
                          : balanceNum < 0
                            ? 'text-info font-medium'
                            : 'text-fg-subtle',
                      )}
                      title={
                        balanceNum > 0
                          ? 'Patient still owes this amount'
                          : balanceNum < 0
                            ? 'Patient has a credit on this plan (over-paid or no services attached yet)'
                            : 'Settled — nothing owed'
                      }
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
                            label="Manage plan"
                            onClick={() => setEditPackageId(row.id)}
                          />
                        )}
                        {perms.edit !== false && row.plan_type === 'membership' && (
                          <RowIconAction
                            icon={Pencil}
                            label="Manage membership"
                            onClick={() => setEditMembershipId(row.id)}
                          />
                        )}
                        {perms.delete !== false && (
                          <RowIconAction
                            icon={Trash2}
                            label={row.can_delete ? 'Delete' : (row.delete_blocked_reason ?? 'Cannot delete')}
                            destructive
                            disabled={!row.can_delete}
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
              onMouseEnter={() => {
                preloadDetailChunk();
                preloadCreateChunk();
                qc.prefetchQuery({
                  queryKey: ['plans', 'detail', row.id],
                  queryFn: () => api.get(`/api/plans/display/${row.id}`),
                });
              }}
              className="flex w-full items-start gap-3 p-4 text-left transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[14px] font-medium text-fg">{row.name}</span>
                  <Badge variant={typeTone(row.plan_type)}>{row.plan_type}</Badge>
                </div>
                <div className="mt-0.5 truncate text-[12px] text-fg-subtle nums-tabular">
                  C-{row.patient_id} · #{row.package_id}
                  {canSeePhone && row.phone && <> · {row.phone}</>}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-fg-subtle">
                  <span className="nums-tabular text-fg">{row.total}</span>
                  {Number(String(row.balance).replace(/,/g, '')) > 0 && (
                    <span className="nums-tabular text-warning">Balance: {row.balance}</span>
                  )}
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
          <ErrorBox className="rounded-none border-t border-hairline">
            Couldn't load plans: {list.error.message}
          </ErrorBox>
        )}

        {rows.length > 0 && (
          <DataTablePagination
            page={page}
            perPage={perPage}
            total={total}
            totalPages={totalPages}
            onPageChange={setPage}
            onPerPageChange={setPerPage}
            isFetching={list.isFetching}
          />
        )}
      </Card>

      {/* Mount the dialog tree only once the user has opened something —
          the list view renders much faster when these heavy chunks aren't
          parsed/instantiated up front. The lazy boundary handles a brief
          fallback while the chunk fetches; from a warm cache it's instant. */}
      <Suspense fallback={null}>
        {(createSubtype === 'plan' || createSubtype === 'bundle') && (
          <PlanCreateDialog
            open
            onOpenChange={(o) => !o && setCreateSubtype(null)}
            subtype={createSubtype === 'bundle' ? 'bundle' : 'plan'}
          />
        )}
        {createSubtype === 'membership' && (
          <PlanMembershipCreateDialog
            open
            onOpenChange={(o) => !o && setCreateSubtype(null)}
          />
        )}
        {editPackageId != null && (
          <PlanCreateDialog
            open
            onOpenChange={(o) => !o && setEditPackageId(null)}
            editPackageId={editPackageId}
            // Mirror PlanDetailDialog gating exactly — pencil shows if the
            // operator holds the master OR any field-level cash-edit perm.
            // Without this prop wired, edit-mode previously rendered the
            // pencil unconditionally and revoking `plans.cash.edit` had no
            // visual effect on the EDIT plan surface.
            canEditCash={
              perms.plans_cash_edit === true ||
              perms.plans_cash_edit_amount === true ||
              perms.plans_cash_edit_date === true ||
              perms.plans_cash_edit_payment_mode === true
            }
            canDeleteCash={perms.plans_cash_delete === true}
            cashPermissions={{
              paymentMode: perms.plans_cash_edit === true || perms.plans_cash_edit_payment_mode === true,
              amount: perms.plans_cash_edit === true || perms.plans_cash_edit_amount === true,
              date: perms.plans_cash_edit === true || perms.plans_cash_edit_date === true,
            }}
            canViewLog={hasPermission('plans.log.view')}
            // STRICT gate on `plans.service.delete`. The backend would also
            // accept `plans.edit` (legacy compatibility — Admin\PackagesController
            // ::deletePackageService treats either as sufficient), but the SPA
            // must respect the explicit revocation: if the admin unticked
            // "Delete service from plan" in the role editor, the trash icon
            // should disappear even when the operator can still edit the plan.
            canDeleteService={hasPermission('plans.service.delete')}
            canPrint={hasPermission('plans.print')}
            canEditSoldBy={perms.plans_edit_sold_by !== false}
          />
        )}
        {editMembershipId != null && (
          <PlanMembershipEditDialog
            packageId={editMembershipId}
            open
            onOpenChange={(o) => !o && setEditMembershipId(null)}
            // Recording a NEW payment is authorised by plans.edit server-side
            // (updateMembershipPlan), so anyone who can edit the plan can
            // settle its balance — same as the regular plan dialog. This is
            // what lets FDM take the outstanding payment.
            canRecordPayment={perms.edit !== false}
            // EDITING a payment already on the ledger stays behind the
            // cash-edit perms — the master gate OR any field-level gate (the
            // dialog renders each field read-only when its specific gate is
            // missing). FDM lacks these, so recorded payments are read-only.
            canEditExistingCash={
              perms.plans_cash_edit === true ||
              perms.plans_cash_edit_amount === true ||
              perms.plans_cash_edit_date === true ||
              perms.plans_cash_edit_payment_mode === true
            }
            canDeleteCash={perms.plans_cash_delete === true}
          />
        )}
        {detailId !== null && (
          <PlanDetailDialog
            planId={detailId}
            open
            onOpenChange={(o) => !o && setDetailId(null)}
            canEditCash={
              perms.plans_cash_edit === true ||
              perms.plans_cash_edit_amount === true ||
              perms.plans_cash_edit_date === true ||
              perms.plans_cash_edit_payment_mode === true
            }
            canPrint={hasPermission('plans.print')}
            canViewLog={hasPermission('plans.log.view')}
            canEditSoldBy={perms.plans_edit_sold_by !== false}
            // Field perms default to the master when not specified
            // individually; `=== true` is strict because the backend always
            // emits the explicit boolean (see globalPermissions).
            cashPermissions={{
              paymentMode: perms.plans_cash_edit === true || perms.plans_cash_edit_payment_mode === true,
              amount: perms.plans_cash_edit === true || perms.plans_cash_edit_amount === true,
              date: perms.plans_cash_edit === true || perms.plans_cash_edit_date === true,
            }}
            canEdit={perms.edit !== false}
            onEdit={(id) => {
              // Route by plan_type — bundle/plan goes to the standard
              // edit dialog; membership uses its dedicated edit dialog.
              const row = rows.find((r) => r.id === id);
              setDetailId(null);
              if (row?.plan_type === 'membership') {
                setEditMembershipId(id);
              } else {
                setEditPackageId(id);
              }
            }}
          />
        )}
      </Suspense>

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
          {deleteTarget?.delete_blocked_reason && (
            <ErrorBox className="mx-5 mt-3">
              {deleteTarget.delete_blocked_reason}
            </ErrorBox>
          )}
          {deleteRow.error && (
            <ErrorBox className="mx-5 mt-3">
              {(deleteRow.error as Error).message}
            </ErrorBox>
          )}
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)} disabled={deleteRow.isPending}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => deleteTarget && deleteRow.mutate(deleteTarget.id)}
              disabled={deleteRow.isPending || (deleteTarget?.can_delete === false)}
            >
              {deleteRow.isPending && <Spinner />}
              Delete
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
  patientId,
  membership,
  phone,
  search,
  canSeePhone,
}: {
  name: string;
  patientId: number | string;
  membership: MembershipInfo | null;
  phone: string | null;
  /** Active search query — drives substring highlighting. */
  search: string;
  /** Mirrors the `@can('contact')` legacy gate; hides phone when off. */
  canSeePhone: boolean;
}) {
  const shape = classifySearch(search);
  const idDigits =
    shape.type === 'patient_code' || shape.type === 'short_id'
      ? highlightDigits(String(patientId), search)
      : patientId;

  return (
    <div className="flex items-center gap-3">
      <UserAvatar className="size-8 shrink-0" name={name} />
      <div className="min-w-0">
      <div
        className="truncate text-[13px] font-medium text-fg"
        title={canSeePhone && phone ? `${name} · ${phone}` : name}
      >
        {shape.type === 'text'
          ? highlightMatch(name, search, { tokens: true })
          : name}
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-fg-subtle">
        <CopyableId
          value={String(patientId)}
          ariaLabel={`Copy patient id C-${patientId}`}
        >
          C-{idDigits}
        </CopyableId>
        {canSeePhone && phone && (
          <>
            <span className="text-fg-subtle/40">·</span>
            <PhoneLink phone={phone} search={search} />
          </>
        )}
      </div>
      {membership && (
        <div className="mt-1">
          <MembershipBadge membership={membership} />
        </div>
      )}
      </div>
    </div>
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
  // Recency band: muted (active) → amber (cooling) → rose (cold/at-risk).
  // Active plans use the default muted text — only stale ones recruit
  // a colour, so the at-risk signal pops without painting every row.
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
      <div className="text-[10.5px]">{days}d ago</div>
    </div>
  );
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
