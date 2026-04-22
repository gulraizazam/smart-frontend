import { useEffect, useMemo, useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  LayoutGrid,
  List,
  Plus,
  Search,
  Tag,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { ComboPicker, FilterPill } from '@/components/filters/filter-pill';
import { AUTH_MODE, api, tokenStore } from '@/lib/api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { LeaveBalanceAllocateDialog } from '@/components/hr/leave-balance-allocate-dialog';
import { LeaveBalanceBulkAllocateDialog } from '@/components/hr/leave-balance-bulk-allocate-dialog';
import type {
  FiscalYearHint,
  LeaveBalanceMatrix,
  LeaveBalancesListResponse,
} from '@/components/hr/leave-balance-types';
import type { LeaveTypeRow } from '@/components/hr/leave-type-entity-types';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  closeDialog,
  openDialog,
  setEmployeeSearch,
  setFiscalYear,
  setLeaveTypeFilter,
  setPage,
  setPerPage,
  setView,
  clearFilters,
} from '@/store/hr-leave-balances-slice';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export default function HrLeaveBalancesPage() {
  const dispatch = useAppDispatch();
  const { view, filters, page, perPage, dialog } = useAppSelector((s) => s.hrLeaveBalances);
  const { has } = usePermissions();

  const canManage = has('hr_leave_manage');

  // Seed the fiscal-year filter with the server-resolved current FY on first
  // load. Subsequent changes are user-driven.
  const fyHint = useQuery({
    queryKey: ['hr-leave-balances', 'fiscal-year'],
    queryFn: () => api.get<FiscalYearHint>('/api/hr/leave-balances/fiscal-year'),
    staleTime: 24 * 60 * 60 * 1000,
  });
  useEffect(() => {
    if (!filters.fiscalYear && fyHint.data?.fiscal_year) {
      dispatch(setFiscalYear(fyHint.data.fiscal_year));
    }
  }, [fyHint.data, filters.fiscalYear, dispatch]);

  const fiscalYear = filters.fiscalYear || fyHint.data?.fiscal_year || '';

  // Matrix is manager-only. The list endpoint is accessible to anyone with
  // `hr_leave_view` (self-scoped for non-managers) — we fall back to list
  // when matrix isn't available.
  const activeView: 'matrix' | 'list' = canManage ? view : 'list';

  const matrix = useQuery({
    queryKey: ['hr-leave-balances', 'matrix', fiscalYear],
    queryFn: () =>
      api.get<LeaveBalanceMatrix>(
        `/api/hr/leave-balances/matrix?fiscal_year=${encodeURIComponent(fiscalYear)}`,
      ),
    enabled: canManage && activeView === 'matrix' && !!fiscalYear,
  });

  // Leave type lookup for the filter pill. Shared with other HR pages;
  // cached 5 min so filter-shelf renders instantly across navigations.
  const leaveTypesLookup = useQuery({
    queryKey: ['hr-leave-types', 'list'],
    queryFn: () => api.get<LeaveTypeRow[]>('/api/hr/leave-types'),
    enabled: canManage && !!fiscalYear,
    staleTime: 5 * 60 * 1000,
  });
  const leaveTypeFilterOptions = useMemo(
    () =>
      (leaveTypesLookup.data ?? []).map((t) => ({
        id: String(t.id),
        name: t.name,
      })),
    [leaveTypesLookup.data],
  );
  const leaveTypeFilterLabel = leaveTypeFilterOptions.find((o) => o.id === filters.leaveTypeId)?.name;

  // Debounced employee search — same pattern as users/doctors/employees.
  const [searchInput, setSearchInput] = useState(filters.employeeSearch);
  useEffect(() => {
    const t = setTimeout(() => {
      if (searchInput !== filters.employeeSearch) {
        dispatch(setEmployeeSearch(searchInput.trim()));
      }
    }, 250);
    return () => clearTimeout(t);
  }, [searchInput, filters.employeeSearch, dispatch]);

  const hasFilters = !!filters.employeeSearch || !!filters.leaveTypeId;
  const clearAll = () => {
    setSearchInput('');
    dispatch(clearFilters());
  };

  const list = useQuery({
    queryKey: [
      'hr-leave-balances',
      'list',
      fiscalYear,
      filters.userId,
      filters.leaveTypeId,
      page,
      perPage,
    ],
    placeholderData: keepPreviousData,
    queryFn: () => {
      const qs = new URLSearchParams();
      if (fiscalYear) qs.set('fiscal_year', fiscalYear);
      if (filters.userId) qs.set('user_id', filters.userId);
      if (filters.leaveTypeId) qs.set('leave_type_id', filters.leaveTypeId);
      qs.set('per_page', String(perPage));
      qs.set('page', String(page));
      return api.get<LeaveBalancesListResponse>(`/api/hr/leave-balances?${qs.toString()}`);
    },
    enabled: activeView === 'list' && !!fiscalYear,
  });

  const leaveTypes = matrix.data?.leave_types ?? [];
  const rows = matrix.data?.rows ?? [];

  const onExport = async () => {
    try {
      await downloadCsv(fiscalYear);
    } catch (err) {
      toast.error((err as Error).message || 'Export failed');
    }
  };

  const fyOptions = useMemo(() => buildFiscalYearOptions(fyHint.data?.fiscal_year), [fyHint.data]);

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Leave Balances</h1>
          <p className="text-[12.5px] text-fg-muted">
            Allocate and track leave days per employee per fiscal year.
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <Select
            value={fiscalYear}
            onChange={(e) => dispatch(setFiscalYear(e.target.value))}
            className="h-9 w-[140px]"
            searchable={false}
          >
            {fyOptions.map((fy) => (
              <option key={fy} value={fy}>
                FY {fy}
              </option>
            ))}
          </Select>
          {canManage && (
            <div className="inline-flex rounded-lg ring-1 ring-inset ring-hairline bg-elevated p-0.5">
              <ViewTab active={view === 'matrix'} onClick={() => dispatch(setView('matrix'))} icon={LayoutGrid}>
                Matrix
              </ViewTab>
              <ViewTab active={view === 'list'} onClick={() => dispatch(setView('list'))} icon={List}>
                List
              </ViewTab>
            </div>
          )}
          {canManage && (
            <>
              <Button variant="secondary" size="sm" onClick={onExport} disabled={!fiscalYear}>
                <Download className="size-3.5" /> Export CSV
              </Button>
              <Button variant="secondary" size="sm" onClick={() => dispatch(openDialog({ kind: 'bulk' }))}>
                <Users className="size-3.5" /> Bulk allocate
              </Button>
              <Button size="sm" onClick={() => dispatch(openDialog({ kind: 'allocate' }))}>
                <Plus className="size-3.5" /> Allocate
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Shared filter shelf — visible above both views. Non-managers
          don't see it since they only ever see their own rows. */}
      {canManage && (
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative min-w-[220px] flex-1 basis-[260px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by employee…"
              aria-label="Search employees"
              className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
          </div>
          <FilterPill
            icon={Tag}
            label="Leave type"
            value={leaveTypeFilterLabel}
            onClear={() => dispatch(setLeaveTypeFilter(''))}
            popover={
              <ComboPicker
                title="Leave type"
                options={leaveTypeFilterOptions}
                value={filters.leaveTypeId}
                onChange={(v) => dispatch(setLeaveTypeFilter(v))}
              />
            }
          />
          {hasFilters && (
            <button
              type="button"
              onClick={clearAll}
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            >
              <X className="size-3.5" /> Clear
            </button>
          )}
        </div>
      )}

      {activeView === 'matrix' ? (
        <MatrixView
          matrix={matrix}
          rows={rows}
          leaveTypes={leaveTypes}
          employeeSearch={filters.employeeSearch}
          leaveTypeFilterId={filters.leaveTypeId}
        />
      ) : (
        <ListView
          list={list}
          page={page}
          perPage={perPage}
          onPage={(n) => dispatch(setPage(n))}
          onPerPage={(n) => dispatch(setPerPage(n))}
          employeeSearch={filters.employeeSearch}
        />
      )}

      {canManage && (
        <LeaveBalanceAllocateDialog
          fiscalYear={fiscalYear}
          open={dialog.kind === 'allocate'}
          presetUserId={dialog.kind === 'allocate' ? dialog.presetUserId : undefined}
          presetLeaveTypeId={dialog.kind === 'allocate' ? dialog.presetLeaveTypeId : undefined}
          onOpenChange={(o) => !o && dispatch(closeDialog())}
        />
      )}
      {canManage && (
        <LeaveBalanceBulkAllocateDialog
          fiscalYear={fiscalYear}
          open={dialog.kind === 'bulk'}
          onOpenChange={(o) => !o && dispatch(closeDialog())}
        />
      )}

    </div>
  );
}

/* ───────── Matrix view ───────── */

function MatrixView({
  matrix,
  rows,
  leaveTypes,
  employeeSearch,
  leaveTypeFilterId,
}: {
  matrix: ReturnType<typeof useQuery<LeaveBalanceMatrix>>;
  rows: LeaveBalanceMatrix['rows'];
  leaveTypes: LeaveBalanceMatrix['leave_types'];
  employeeSearch: string;
  leaveTypeFilterId: string;
}) {
  // Matrix endpoint returns everything for the fiscal year, so filters
  // are applied client-side: filter rows by employee name, and collapse
  // columns to the selected leave type when one is picked.
  const needle = employeeSearch.trim().toLowerCase();
  const filteredRows = needle
    ? rows.filter((r) => r.user_name.toLowerCase().includes(needle))
    : rows;
  const filteredLeaveTypes = leaveTypeFilterId
    ? leaveTypes.filter((lt) => String(lt.id) === leaveTypeFilterId)
    : leaveTypes;
  // If a single type is selected, drop the other cells from each row too
  // so column alignment matches the thead.
  const narrowedRows = leaveTypeFilterId
    ? filteredRows.map((r) => ({
        ...r,
        balances: r.balances.filter((b) => String(b.leave_type_id) === leaveTypeFilterId),
      }))
    : filteredRows;
  const hasActiveFilter = !!needle || !!leaveTypeFilterId;
  if (matrix.isLoading) {
    return (
      <Card className="p-4 space-y-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-full" />
        ))}
      </Card>
    );
  }
  if (matrix.error) {
    return (
      <Card className="border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
        Couldn't load matrix: {(matrix.error as Error).message}
      </Card>
    );
  }
  if (leaveTypes.length === 0 || rows.length === 0) {
    return (
      <Card className="flex flex-col items-center justify-center p-12 text-center">
        <Wallet className="size-6 text-fg-subtle" />
        <div className="mt-2 text-[13px] font-medium text-fg">Nothing to show yet</div>
        <p className="mt-0.5 max-w-md text-[12px] text-fg-muted">
          {leaveTypes.length === 0
            ? 'Create leave types first, then allocate balances to employees.'
            : 'No employees or allocations in this fiscal year yet — use Allocate to get started.'}
        </p>
      </Card>
    );
  }

  if (narrowedRows.length === 0 || filteredLeaveTypes.length === 0) {
    return (
      <Card className="flex flex-col items-center justify-center p-12 text-center">
        <Wallet className="size-6 text-fg-subtle" />
        <div className="mt-2 text-[13px] font-medium text-fg">No matches</div>
        <p className="mt-0.5 max-w-md text-[12px] text-fg-muted">
          {hasActiveFilter
            ? 'No employees match your current filter — try clearing it.'
            : 'Nothing to show.'}
        </p>
      </Card>
    );
  }

  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-hairline bg-surface/50">
              <th className="sticky left-0 z-10 bg-surface/50 px-4 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Employee
              </th>
              {filteredLeaveTypes.map((lt) => (
                <th key={lt.id} className="px-2 py-2 text-center">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                    {lt.name}
                  </div>
                  <div className="mt-0.5 grid grid-cols-3 gap-1 text-[10px] font-medium text-fg-subtle">
                    <span>Alloc</span>
                    <span>Used</span>
                    <span>Left</span>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {narrowedRows.map((r) => (
              <tr key={r.user_id} className="border-b border-hairline/70 last:border-0 hover:bg-surface/40">
                <td className="sticky left-0 z-10 bg-elevated px-4 py-2.5 text-[13px] font-medium text-fg">
                  {r.user_name}
                </td>
                {r.balances.map((cell) => {
                  const empty = cell.allocated === 0 && cell.used === 0;
                  const low = !empty && cell.remaining <= 1;
                  return (
                    <td key={cell.leave_type_id} className="px-2 py-2 text-center">
                      <div
                        className={cn(
                          'mx-auto grid w-full grid-cols-3 gap-1 rounded-md px-2 py-1.5 text-[12px] nums-tabular',
                          empty && 'text-fg-subtle',
                          low && 'text-danger',
                        )}
                      >
                        <span>{cell.allocated}</span>
                        <span className="text-fg-muted">{cell.used}</span>
                        <span className={cn('font-semibold', low && 'text-danger')}>{cell.remaining}</span>
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/* ───────── List view ───────── */

function ListView({
  list,
  page,
  perPage,
  onPage,
  onPerPage,
  employeeSearch,
}: {
  list: ReturnType<typeof useQuery<LeaveBalancesListResponse>>;
  page: number;
  perPage: number;
  onPage: (n: number) => void;
  onPerPage: (n: number) => void;
  employeeSearch: string;
}) {
  const rawItems = list.data?.items ?? [];
  const meta = list.data?.meta;

  // Employee search is applied client-side because the list endpoint
  // doesn't support a `name` param — only `user_id`. Substring matching
  // wouldn't fit a single-id filter. Works fine because leave balances
  // is a small dataset per fiscal year.
  const needle = employeeSearch.trim().toLowerCase();
  const items = needle
    ? rawItems.filter((r) => (r.user?.name ?? '').toLowerCase().includes(needle))
    : rawItems;
  // When filtering client-side the server's `total` is misleading — fall
  // back to the on-page match count so pagination reflects what's visible.
  const total = needle ? items.length : meta?.total ?? 0;
  const totalPages = needle ? 1 : meta?.last_page ?? 1;

  return (
    <Card className="overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[34%] pl-4">Employee</TableHead>
            <TableHead className="w-[26%]">Leave type</TableHead>
            <TableHead className="w-[13%]">Allocated</TableHead>
            <TableHead className="w-[13%]">Used</TableHead>
            <TableHead className="w-[14%] pr-4">Remaining</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {list.isLoading &&
            Array.from({ length: 5 }).map((_, i) => (
              <TableRow key={`sk-${i}`}>
                <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-40" /></TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-4 w-28" /></TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-4 w-10" /></TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-4 w-10" /></TableCell>
                <TableCell className="py-2.5 pr-4"><Skeleton className="h-4 w-10" /></TableCell>
              </TableRow>
            ))}
          {!list.isLoading &&
            items.map((row) => {
              const low = row.remaining <= 1 && row.allocated > 0;
              return (
                <TableRow key={row.id} className="group">
                  <TableCell className="py-2.5 pl-4 text-[13px] font-medium text-fg">
                    {row.user?.name ?? `User #${row.user_id}`}
                  </TableCell>
                  <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
                    {row.leave_type?.name ?? `Type #${row.leave_type_id}`}
                    {row.leave_type && !row.leave_type.is_paid && (
                      <Badge variant="neutral" className="ml-1">Unpaid</Badge>
                    )}
                  </TableCell>
                  <TableCell className="py-2.5 text-[12.5px] text-fg-muted nums-tabular">
                    {row.allocated}
                  </TableCell>
                  <TableCell className="py-2.5 text-[12.5px] text-fg-muted nums-tabular">
                    {row.used}
                  </TableCell>
                  <TableCell className={cn('py-2.5 pr-4 text-[12.5px] nums-tabular font-semibold', low ? 'text-danger' : 'text-fg')}>
                    {row.remaining}
                  </TableCell>
                </TableRow>
              );
            })}
        </TableBody>
      </Table>

      {!list.isLoading && items.length === 0 && (
        <div className="flex flex-col items-center justify-center py-12 text-center">
          <Wallet className="size-5 text-fg-subtle" />
          <div className="mt-2 text-[13px] font-medium text-fg">No balances yet</div>
          <p className="mt-1 max-w-xs text-[12px] text-fg-muted">
            Allocate leave days to employees from the page header to populate this list.
          </p>
        </div>
      )}

      {list.error && (
        <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
          Couldn't load balances: {(list.error as Error).message}
        </div>
      )}

      {!!meta && items.length > 0 && (
        <div className="flex flex-col items-center justify-between gap-3 border-t border-hairline px-4 py-3 sm:flex-row">
          <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
            <span>Rows per page</span>
            <Select
              value={String(perPage)}
              onChange={(e) => onPerPage(Number(e.target.value))}
              className="h-8 w-20"
              searchable={false}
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
            <Button variant="secondary" size="sm" disabled={page <= 1 || list.isFetching} onClick={() => onPage(page - 1)}>
              <ChevronLeft className="size-3.5" /> Prev
            </Button>
            <div className="px-2 text-[12.5px] text-fg-muted">
              Page <span className="font-medium text-fg">{page}</span> of {totalPages}
            </div>
            <Button variant="secondary" size="sm" disabled={page >= totalPages || list.isFetching} onClick={() => onPage(page + 1)}>
              Next <ChevronRight className="size-3.5" />
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

/* ───────── Helpers ───────── */

function ViewTab({
  active,
  onClick,
  icon: Icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof LayoutGrid;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12.5px] font-medium transition-colors',
        active
          ? 'bg-surface text-fg shadow-[0_1px_0_rgb(255_255_255/0.5)_inset]'
          : 'text-fg-muted hover:text-fg',
      )}
    >
      <Icon className="size-3.5" /> {children}
    </button>
  );
}

/**
 * Build a small set of fiscal years around the current one so managers can
 * look at past allocations / prep the next year. The server accepts any
 * "YYYY-YY" string; we just provide ±2 years of convenience.
 */
function buildFiscalYearOptions(current?: string): string[] {
  if (!current) return [];
  const match = /^(\d{4})-(\d{2})$/.exec(current);
  if (!match) return [current];
  const startYear = Number(match[1]);
  const out: string[] = [];
  for (let offset = -2; offset <= 2; offset++) {
    const s = startYear + offset;
    const e = String(s + 1).slice(-2).padStart(2, '0');
    out.push(`${s}-${e}`);
  }
  return out;
}

/**
 * Hit the CSV export endpoint. The api client only speaks JSON envelopes
 * so we do a bare fetch here, forwarding the same auth the rest of the
 * app uses, and trigger a browser download.
 */
async function downloadCsv(fiscalYear: string): Promise<void> {
  const base = import.meta.env.VITE_API_BASE_URL ?? '';
  const url = `${base}/api/hr/leave-balances/export?fiscal_year=${encodeURIComponent(fiscalYear)}`;

  const headers: Record<string, string> = {};
  if (AUTH_MODE === 'bearer') {
    const token = tokenStore.get();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  // cookie/passport modes: credentials: 'include' covers auth.

  const res = await fetch(url, {
    method: 'GET',
    headers,
    credentials: 'include',
  });

  if (!res.ok) {
    throw new Error(`Export failed (HTTP ${res.status}).`);
  }

  const blob = await res.blob();
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = `leave_balances_${fiscalYear}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(href);
}
