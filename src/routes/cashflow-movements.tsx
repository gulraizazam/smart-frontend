import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  ArrowRightLeft,
  Ban,
  CalendarDays,
  ChevronRight,
  ExternalLink,
  History,
  Landmark,
  Layers,
  PanelLeft,
  Plus,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  type Movement,
  type MovementKind,
  type MovementWallet,
  type StaffLedger,
  fetchCashFlowPools,
  fetchExpenseById,
  fetchMovementAudit,
  fetchMovements,
  fetchMovementsFormData,
  fetchPoolLedger,
  fetchStaffLedger,
  fetchStaffSummary,
  getMovementAttachmentSignedUrl,
  getStaffMovementAttachmentSignedUrl,
  voidMovement,
} from '@/lib/cashflow-api';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';
import { CurrencyFigure } from '@/components/ui/currency-figure';
import { DateTimeCell } from '@/components/ui/date-time-cell';
import { usePermissions } from '@/lib/permissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTablePagination } from '@/components/ui/data-table-pagination';
import { Dialog, DialogSheet, DialogTitle } from '@/components/ui/dialog';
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
import { FilterPill, RadioPicker } from '@/components/filters/filter-pill';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import { ListSearchInput } from '@/components/ui/list-search-input';
import { ListPageHeader } from '@/components/ui/list-page-header';
import { MovementFormDialog } from '@/components/cashflow/movement-form-dialog';
import { ExpenseViewDialog } from '@/components/cashflow/expense-view-dialog';
import { ReasonPromptDialog } from '@/components/cashflow/reason-prompt-dialog';
import { AuditTrailTimeline } from '@/components/cashflow/audit-trail-timeline';
import { AttachmentOpenButton } from '@/components/cashflow/attachment-open-button';

/**
 * Cash Movements — single-table workspace.
 *
 * One table of every movement, with a filter shelf above (kind / date /
 * search). Clicking any wallet name in any row opens a right-side
 * slide-over with that wallet's full ledger — no separate pages, no
 * persistent rail, no KPI strip competing for attention.
 *
 * Deep links:
 *   ?wallet=<kind>:<id>  → open the wallet ledger sheet on mount
 *   ?focus=<kind>:<id>   → scroll-and-highlight a specific row
 */

type LedgerWallet =
  | { type: 'pool'; id: number; name: string }
  | { type: 'staff'; id: number; name: string }
  | null;

type DialogState =
  | { kind: 'closed' }
  | { kind: 'create'; initialSource?: string }
  | { kind: 'void'; movement: Movement };

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

const KIND_LABEL: Record<MovementKind, string> = {
  transfer: 'Transfer',
  staff_advance: 'Advance',
  staff_return: 'Return',
  staff_transfer: 'Handover',
};

const KIND_BADGE_VARIANT: Record<MovementKind, 'accent' | 'warning' | 'success' | 'brand'> = {
  transfer: 'accent',
  staff_advance: 'warning',
  staff_return: 'success',
  staff_transfer: 'brand',
};

const KIND_FILTER_OPTIONS = [
  { id: '', name: 'All kinds' },
  { id: 'transfer', name: 'Transfers' },
  { id: 'staff_advance', name: 'Advances' },
  { id: 'staff_return', name: 'Returns' },
  { id: 'staff_transfer', name: 'Handovers' },
];

export default function CashFlowMovementsPage() {
  const { has } = usePermissions();
  const canView =
    has('cashflow.transfer.view') ||
    has('cashflow.staff_advance.view') ||
    has('cashflow.staff_advance.view') ||
    has('cashflow.manage');
  const canCreateAny =
    has('cashflow.transfer.create') ||
    has('cashflow.staff_advance.create') ||
    has('cashflow.staff_return.create') ||
    has('cashflow.manage');
  const canAudit = has('cashflow.audit.view');
  const canVoidAny =
    has('cashflow.transfer.void') ||
    has('cashflow.staff_advance.void') ||
    has('cashflow.staff_return.void') ||
    has('cashflow.manage');

  const [ledgerWallet, setLedgerWallet] = useState<LedgerWallet>(null);
  // Right pane shows the movement detail when a row is clicked. Mutually
  // exclusive with a wallet ledger — selecting one clears the other.
  const [selectedMovement, setSelectedMovement] = useState<Movement | null>(null);
  const [dialog, setDialog] = useState<DialogState>({ kind: 'closed' });
  const [railDrawerOpen, setRailDrawerOpen] = useState(false);

  // Picking a wallet (rail / detail counterparty link) swaps the pane to
  // that ledger and drops any open movement detail.
  const pickWallet = (w: LedgerWallet) => {
    setSelectedMovement(null);
    setLedgerWallet(w);
  };
  // Clicking a row opens that movement's detail and drops any wallet
  // ledger so the pane isn't ambiguous.
  const openMovement = (m: Movement) => {
    setLedgerWallet(null);
    setSelectedMovement(m);
  };

  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    const walletToken = searchParams.get('wallet');
    const parsed = parseWalletToken(walletToken);
    if (parsed) {
      setLedgerWallet({ type: parsed.type, id: parsed.id, name: '' });
      const next = new URLSearchParams(searchParams);
      next.delete('wallet');
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, []);

  // Filter state — debounced search is what hits the network.
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<MovementKind | ''>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [kindFilter, debouncedSearch, dateFrom, dateTo, perPage]);

  // Filters are scoped to whatever the right panel currently shows.
  // Switching wallet — or going back to All movements — starts that
  // view clean (the bar lives with the data now, not as a global
  // strip). Keyed on wallet identity so re-selecting the same wallet
  // doesn't thrash.
  const walletKey = ledgerWallet
    ? `${ledgerWallet.type}:${ledgerWallet.id}`
    : 'all';
  useEffect(() => {
    setSearch('');
    setDebouncedSearch('');
    setKindFilter('');
    setDateFrom('');
    setDateTo('');
  }, [walletKey]);

  // Pre-fetch form data so the create dialog opens instantly.
  useQuery({
    queryKey: ['cashflow', 'movements-form-data'] as const,
    queryFn: ({ signal }) => fetchMovementsFormData(signal),
    enabled: canView,
    staleTime: 60_000,
  });

  // These are still useful for the create dialog (the form needs fresh
  // pool + staff lists) and to populate the wallet name when the URL
  // pre-opens a ledger sheet.
  useQuery({
    queryKey: ['cashflow', 'pools'] as const,
    queryFn: ({ signal }) => fetchCashFlowPools(signal),
    enabled: canView,
    staleTime: 30_000,
  });
  useQuery({
    queryKey: ['cashflow', 'staff-summary', null] as const,
    queryFn: ({ signal }) => fetchStaffSummary(undefined, signal),
    enabled: canView,
    staleTime: 30_000,
  });

  const focusToken = searchParams.get('focus');
  const focus = parseFocusToken(focusToken);
  const focusedRef = useRef<HTMLTableRowElement | null>(null);

  const list = useQuery({
    queryKey: [
      'cashflow', 'movements',
      kindFilter, debouncedSearch, dateFrom, dateTo, page, perPage,
    ] as const,
    queryFn: ({ signal }) =>
      fetchMovements(
        {
          kind: kindFilter || undefined,
          search: debouncedSearch || undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
        },
        page,
        perPage,
        signal,
      ),
    // When a wallet is selected the movements list is hidden — pause the
    // network query but keep filter state in memory so re-opening "All
    // movements" restores the same view.
    enabled: canView && ledgerWallet == null,
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    if (!focus) return;
    requestAnimationFrame(() => {
      focusedRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }, [focus, list.data]);

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Cash Movements</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view cash movements.</p>
        </Card>
      </div>
    );
  }

  const clearAll = () => {
    setSearch('');
    setKindFilter('');
    setDateFrom('');
    setDateTo('');
  };
  // Immediate (un-debounced) so Clear appears as you type; also gates
  // the ledger client-filter + the "no match" empty copy in both modes.
  const hasFilters = !!search || !!kindFilter || !!dateFrom || !!dateTo;
  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;

  const pickWalletAndCloseDrawer = (w: LedgerWallet) => {
    pickWallet(w);
    setRailDrawerOpen(false);
  };

  return (
    <div className="mx-auto flex h-[calc(100vh-3.5rem)] max-w-[1500px] flex-col space-y-3 overflow-hidden px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Cash Movements"
        actions={
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              aria-label="Show pools and balances"
              className="lg:hidden"
              onClick={() => setRailDrawerOpen(true)}
            >
              <PanelLeft className="size-3.5" /> Pools
            </Button>
            {canCreateAny && (
              <Button size="sm" onClick={() => setDialog({ kind: 'create' })}>
                <Plus className="size-3.5" /> New movement
              </Button>
            )}
          </div>
        }
      />

      {/* One unified master–detail WORKSPACE (not the page-flow list
          shell — this page is master-detail). The outer wrapper is a
          fixed `h-[calc(100vh-3.5rem)]` flex column (3.5rem = the sticky
          `h-14` app Topbar), header+search are shrink-0, and this Card
          is `flex-1 min-h-0` so it fills exactly to the bottom edge of
          the screen — no page scroll, no dead space. Each pane owns its
          OWN scroll (`overflow-y-auto`): the left rail scrolls in ONE
          smooth motion (no page-scroll→sticky hand-off two-phase), the
          right content scrolls independently. Shared <Card> surface,
          SQUARE corners. Two panes split by one hairline. */}
      <Card className="flex min-h-0 flex-1 rounded-none">
        {/* Rail pane — desktop only (narrow screens use the drawer
            below). Full card height; its own `overflow-y-auto` is the
            left vertical slider — a single, self-contained scroll that
            reaches every wallet without any sticky/page-scroll handoff.
            The single divider is its right hairline. */}
        <div className="hidden w-[300px] shrink-0 overflow-y-auto border-r border-hairline lg:block">
          <CashFlowRail selected={ledgerWallet} onSelect={pickWallet} />
        </div>

        {/* Right pane = a contextual filter bar pinned shrink-0 over a
            scroll region that owns the vertical slider. The bar filters
            whatever the pane shows: the server movements list (All
            movements) or the loaded ledger rows client-side (search +
            Kind + date, identical behaviour both ways). It resets on
            wallet switch — each view starts clean. The rail keeps its
            own separate branches+staff finder. */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-hairline px-4 py-3">
            <ListSearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search movements…"
              ariaLabel="Search movements"
            />

            <FilterPill
              icon={Layers}
              label="Kind"
              value={
                kindFilter
                  ? KIND_FILTER_OPTIONS.find((o) => o.id === kindFilter)?.name
                  : undefined
              }
              onClear={() => setKindFilter('')}
              popover={
                <RadioPicker
                  title="Kind"
                  options={KIND_FILTER_OPTIONS}
                  value={kindFilter}
                  onChange={(v) => setKindFilter(v as MovementKind | '')}
                />
              }
            />

            <FilterPill
              icon={CalendarDays}
              label="Date range"
              value={formatDateRangeLabel(dateFrom, dateTo)}
              onClear={() => {
                setDateFrom('');
                setDateTo('');
              }}
              popoverWidth="w-[300px]"
              popover={
                <DateRangePicker
                  from={dateFrom}
                  to={dateTo}
                  presets={['today', 'last7days', 'thisweek', 'thismonth', 'lastmonth']}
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
                onClick={clearAll}
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
              >
                <X className="size-3.5" /> Clear
              </button>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
          {ledgerWallet == null ? (
              <>
                <Table>
                  <TableHeader>
                    <TableRow className="border-b border-hairline">
                      <TableHead className="h-10 w-[14%] pl-4 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Date</TableHead>
                      <TableHead className="h-10 w-[54%] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Movement</TableHead>
                      <TableHead className="h-10 w-[14%] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Kind</TableHead>
                      <TableHead className="h-10 w-[18%] pr-4 text-end text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {list.isLoading &&
                      Array.from({ length: 8 }).map((_, i) => (
                        <TableRow key={`mv-sk-${i}`}>
                          <TableCell className="py-3 pl-4"><Skeleton className="h-4 w-20" /></TableCell>
                          <TableCell><Skeleton className="h-4 w-60" /></TableCell>
                          <TableCell><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                          <TableCell className="pr-4 text-end"><Skeleton className="ml-auto h-4 w-20" /></TableCell>
                        </TableRow>
                      ))}

                    {!list.isLoading &&
                      rows.map((m) => (
                        <MovementRow
                          key={`${m.kind}-${m.id}`}
                          movement={m}
                          isFocused={focus != null && focus.kind === m.kind && focus.id === m.id}
                          focusedRef={focusedRef}
                          onOpen={() => openMovement(m)}
                        />
                      ))}
                  </TableBody>
                </Table>

                {!list.isLoading && rows.length === 0 && (
                  <div className="flex flex-col items-center justify-center py-16 text-center">
                    <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
                      <ArrowRightLeft className="size-5" />
                    </div>
                    <h3 className="mt-4 text-[14px] font-medium text-fg">
                      {hasFilters ? 'No movements match these filters' : 'No cash movements recorded yet'}
                    </h3>
                    {!hasFilters && canCreateAny && (
                      <Button size="sm" className="mt-3" onClick={() => setDialog({ kind: 'create' })}>
                        <Plus className="size-3.5" /> Record your first movement
                      </Button>
                    )}
                  </div>
                )}

                {list.error && (
                  <ErrorBox className="rounded-none border-t border-hairline">
                    Couldn't load movements: {(list.error as Error).message}
                  </ErrorBox>
                )}

                {meta && rows.length > 0 && (
                  <DataTablePagination
                    page={page}
                    perPage={perPage}
                    total={meta.total}
                    totalPages={meta.last_page}
                    onPageChange={setPage}
                    onPerPageChange={setPerPage}
                    isFetching={list.isFetching}
                    pageSizeOptions={PAGE_SIZE_OPTIONS}
                  />
                )}
              </>
          ) : ledgerWallet.type === 'pool' ? (
            <PoolLedgerContent
              wallet={ledgerWallet}
              onOpenMovement={openMovement}
              search={search}
              kindFilter={kindFilter}
              dateFrom={dateFrom}
              dateTo={dateTo}
            />
          ) : (
            <StaffLedgerContent
              wallet={ledgerWallet}
              onOpenMovement={openMovement}
              search={search}
              kindFilter={kindFilter}
              dateFrom={dateFrom}
              dateTo={dateTo}
            />
          )}
          </div>
        </div>
      </Card>

      {/* Movement detail — right-side slide-over, same drawer pattern as
          the lead detail (DialogSheet, ESC / X to close, no outside-click
          dismissal). The table stays mounted underneath. */}
      <Dialog
        open={selectedMovement != null}
        onOpenChange={(o) => !o && setSelectedMovement(null)}
      >
        <DialogSheet aria-describedby={undefined}>
          <DialogTitle className="sr-only">Movement detail</DialogTitle>
          {selectedMovement && (
            <MovementDetailContent
              movement={selectedMovement}
              canVoid={canVoidAny}
              canAudit={canAudit}
              onVoid={() => setDialog({ kind: 'void', movement: selectedMovement })}
              onPickWallet={pickWallet}
            />
          )}
        </DialogSheet>
      </Dialog>

      {/* Rail drawer for narrow screens. The rail is the same component;
          selecting a wallet closes the drawer so the main pane is visible. */}
      <Dialog open={railDrawerOpen} onOpenChange={setRailDrawerOpen}>
        <DialogSheet
          aria-describedby={undefined}
          className="max-w-[320px] bg-bg p-3"
          side="left"
          onPointerDownOutside={undefined}
          onInteractOutside={undefined}
        >
          <DialogTitle className="sr-only">Pools and balances</DialogTitle>
          {/* The rail no longer self-scrolls (the desktop pane owns that
              via sticky+overflow); in the sheet it needs its own scroll
              region so a long wallet list stays reachable. */}
          <div className="min-h-0 flex-1 overflow-y-auto">
            <CashFlowRail selected={ledgerWallet} onSelect={pickWalletAndCloseDrawer} />
          </div>
        </DialogSheet>
      </Dialog>

      <MovementFormDialog
        open={dialog.kind === 'create'}
        onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        initialSource={dialog.kind === 'create' ? dialog.initialSource : undefined}
      />

      <ReasonPromptDialog
        open={dialog.kind === 'void'}
        onClose={() => setDialog({ kind: 'closed' })}
        icon={Ban}
        title="Void movement?"
        description="The underlying ledger entry will be reversed (pool credit/debit reversed). The row remains in the audit log."
        mutate={(reason) => {
          if (dialog.kind !== 'void') return Promise.resolve();
          return voidMovement(dialog.movement.kind, dialog.movement.id, reason);
        }}
        successMessage="Movement voided."
        invalidateKey={[
          ['cashflow', 'movements'],
          ['cashflow', 'transfers'],
          ['cashflow', 'staff-summary'],
          ['cashflow', 'settings'],
          ['cashflow', 'pools'],
        ]}
        submitLabel="Void"
        minLength={5}
        maxLength={100}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Movement row. The whole row is the click target — it opens that
// movement's detail in the right pane (wallet-ledger navigation lives in
// the rail now, not on the row). Action buttons stop propagation so they
// don't also trigger the row.
// ---------------------------------------------------------------------------

function MovementRow({
  movement: m,
  isFocused,
  focusedRef,
  onOpen,
}: {
  movement: Movement;
  isFocused: boolean;
  focusedRef: React.RefObject<HTMLTableRowElement | null>;
  onOpen: () => void;
}) {
  const voided = m.status === 'voided';
  return (
    <TableRow
      ref={isFocused ? focusedRef : undefined}
      onClick={onOpen}
      tabIndex={0}
      data-testid={`movement-row-${m.kind}-${m.id}`}
      aria-label={`Open movement detail: ${KIND_LABEL[m.kind]} ${formatCurrency(m.amount)}`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
      className={cn(
        'group cursor-pointer transition-colors hover:bg-surface focus:outline-none focus-visible:bg-surface focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent-cyan/40',
        voided && 'opacity-70',
        isFocused && 'bg-accent-cyan/10 ring-1 ring-inset ring-accent-cyan/30',
      )}
    >
      <TableCell className="py-2.5 pl-4 text-fg-muted">
        <DateTimeCell value={m.date} dateOnly />
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-2">
          <WalletLabel wallet={m.source} />
          <ArrowRight className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />
          <WalletLabel wallet={m.dest} />
        </div>
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-1.5">
          <Badge variant={KIND_BADGE_VARIANT[m.kind]} className="text-[10.5px]" dot>
            {KIND_LABEL[m.kind]}
          </Badge>
          {voided && <Badge variant="neutral" className="text-[10px]">voided</Badge>}
        </div>
      </TableCell>
      <TableCell className="pr-4 text-end text-[13px] font-medium tabular-nums">
        {formatCurrency(m.amount)}
      </TableCell>
    </TableRow>
  );
}

/**
 * Cash pools follow the org convention `CUTERA <centre> Cash`. The org
 * prefix and the "Cash" suffix are noise in a movement label — show just
 * the centre (e.g. "CUTERA Bahadurabad Karachi Cash" → "Bahadurabad
 * Karachi"). Display-only: the stored name is never mutated, so search,
 * deep links, and wallet identity keep the full string. Pools WITHOUT
 * the `CUTERA ` prefix (Head Office, HQ Cash, …) are left exactly as-is
 * — this only de-noises the centre-named branch pools the user flagged.
 */
function shortenPoolName(name: string): string {
  if (!/^\s*CUTERA\s+/i.test(name)) return name;
  const short = name
    .replace(/^\s*CUTERA\s+/i, '')
    .replace(/\s+Cash\s*$/i, '')
    .trim();
  return short.length > 0 ? short : name.trim();
}

function WalletLabel({ wallet }: { wallet: MovementWallet }) {
  const Icon = wallet.type === 'pool' ? Landmark : UserIcon;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Icon className="size-3.5 shrink-0 text-fg-subtle" />
      <span className="truncate text-[12.5px] font-medium text-fg">
        {wallet.type === 'pool' ? shortenPoolName(wallet.name) : wallet.name}
      </span>
    </span>
  );
}

// AttachmentOpenButton moved to @/components/cashflow/attachment-open-button
// (shared with the Vendors surface — single source of truth).

// ---------------------------------------------------------------------------
// Pool / staff ledger panes — rendered in the right pane when a wallet
// is selected in the rail (or via the `?wallet=` deep link). Share the
// `SheetHeader` chrome with the rest of the cash-flow surfaces.
// ---------------------------------------------------------------------------

// The right-panel filters now apply in BOTH modes: the server handles
// them for the All-movements list; for an open ledger we mirror that
// here over the loaded rows so search / Kind / date behave identically.
// One predicate, fed by both ledgers (pool rows are `Movement`s, staff
// rows are `StaffLedgerRow`s) — map each to these primitives.
export function isoDay(value: string | null | undefined): string {
  // API dates are machine ISO ("2026-04-06T13:36:27Z" /
  // "2026-04-06 18:26:23") or bare "2026-05-13"; the day prefix is
  // directly comparable to the YYYY-MM-DD range bounds. Anything else
  // (shouldn't happen on raw API data) is treated as undated.
  return value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : '';
}

export function ledgerRowMatches(
  row: {
    sourceName: string;
    destName: string;
    description: string | null | undefined;
    kind: MovementKind | null;
    amount: number;
    date: string;
  },
  f: { term: string; kind: MovementKind | ''; from: string; to: string },
): boolean {
  if (
    f.term &&
    !row.sourceName.toLowerCase().includes(f.term) &&
    !row.destName.toLowerCase().includes(f.term) &&
    !(row.description ?? '').toLowerCase().includes(f.term) &&
    // Raw numeric string: "5000" matches 5000 (server CASTs the
    // decimal, so its "5000.00" also matches a "5000" query; a
    // ".00"-suffixed query only matches server-side — acceptable).
    !String(row.amount).includes(f.term)
  ) {
    return false;
  }
  if (f.kind && row.kind !== f.kind) return false;
  const day = isoDay(row.date);
  if (f.from && (!day || day < f.from)) return false;
  if (f.to && (!day || day > f.to)) return false;
  return true;
}

function PoolLedgerContent({
  wallet,
  onOpenMovement,
  search,
  kindFilter,
  dateFrom,
  dateTo,
}: {
  wallet: { type: 'pool'; id: number; name: string };
  onOpenMovement: (m: Movement) => void;
  /** Right-panel filters — applied to the loaded ledger rows
   *  client-side so search / Kind / date behave the same as the
   *  server-side All-movements list. */
  search: string;
  kindFilter: MovementKind | '';
  dateFrom: string;
  dateTo: string;
}) {
  const pools = useQuery({
    queryKey: ['cashflow', 'pools'] as const,
    queryFn: ({ signal }) => fetchCashFlowPools(signal),
    staleTime: 30_000,
  });
  const ledger = useQuery({
    queryKey: ['cashflow', 'movements', 'pool-ledger', wallet.id] as const,
    queryFn: ({ signal }) => fetchPoolLedger(wallet.id, undefined, signal),
    enabled: !!wallet.id,
  });

  const pool = pools.data?.find((p) => p.id === wallet.id);
  const allRows = ledger.data ?? [];
  const term = search.trim().toLowerCase();
  const anyFilter = !!term || !!kindFilter || !!dateFrom || !!dateTo;
  const rows = useMemo(
    () =>
      anyFilter
        ? allRows.filter((m) =>
            ledgerRowMatches(
              {
                sourceName: m.source.name,
                destName: m.dest.name,
                description: m.description,
                kind: m.kind,
                amount: m.amount,
                date: m.date,
              },
              { term, kind: kindFilter, from: dateFrom, to: dateTo },
            ),
          )
        : allRows,
    [allRows, anyFilter, term, kindFilter, dateFrom, dateTo],
  );

  return (
    <div className="flex flex-col">
      <SheetHeader
        title={shortenPoolName(pool?.name || wallet.name || 'Pool')}
        subtitle={`${rows.length} ${rows.length === 1 ? 'transaction' : 'transactions'} · newest first`}
        statLabel="Current balance"
        statAmount={pool ? Number(pool.cached_balance ?? 0) : null}
        icon={Landmark}
      />

      <div>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="h-10 w-[14%] pl-6 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Date</TableHead>
              <TableHead className="h-10 w-[48%] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Movement</TableHead>
              <TableHead className="h-10 w-[16%] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Kind</TableHead>
              <TableHead className="h-10 w-[22%] pr-6 text-end text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ledger.isLoading &&
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={`pl-sk-${i}`}>
                  <TableCell className="py-2.5 pl-6"><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-48" /></TableCell>
                  <TableCell className="text-end pr-6"><Skeleton className="ml-auto h-4 w-20" /></TableCell>
                </TableRow>
              ))}

            {!ledger.isLoading && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="py-12 text-center text-[12.5px] text-fg-muted">
                  {anyFilter
                    ? 'No movements match these filters.'
                    : 'No movements have touched this pool yet.'}
                </TableCell>
              </TableRow>
            )}

            {!ledger.isLoading &&
              rows.map((m) => {
                const isInflow = m.dest.type === 'pool' && m.dest.id === wallet.id;
                // Plain (non-link, non-truncating) From → To — wallet
                // navigation is the rail's job, and the whole row opens
                // the movement detail, exactly like the main movements
                // table. Keeps the two surfaces behaving identically.
                const renderEnd = (w: MovementWallet) => {
                  const Icon = w.type === 'pool' ? Landmark : UserIcon;
                  return (
                    <span className="inline-flex items-center gap-1.5">
                      <Icon className="size-3.5 shrink-0 text-fg-subtle" />
                      <span className="text-[12.5px] font-medium text-fg">
                        {w.type === 'pool' ? shortenPoolName(w.name) : w.name}
                      </span>
                    </span>
                  );
                };
                return (
                  <TableRow
                    key={`${m.kind}-${m.id}`}
                    onClick={() => onOpenMovement(m)}
                    tabIndex={0}
                    data-testid={`movement-row-${m.kind}-${m.id}`}
                    aria-label={`Open movement detail: ${KIND_LABEL[m.kind]} ${formatCurrency(m.amount)}`}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenMovement(m);
                      }
                    }}
                    className={cn(
                      'group cursor-pointer transition-colors hover:bg-surface focus:outline-none focus-visible:bg-surface focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent-cyan/40',
                      m.status === 'voided' && 'opacity-60',
                    )}
                  >
                    <TableCell className="py-2.5 pl-6 text-fg-muted">
                      <DateTimeCell value={m.date} dateOnly />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {renderEnd(m.source)}
                        <ArrowRight className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />
                        {renderEnd(m.dest)}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={KIND_BADGE_VARIANT[m.kind]} className="text-[10.5px]" dot>
                        {KIND_LABEL[m.kind]}
                      </Badge>
                    </TableCell>
                    <TableCell className={cn(
                      'pr-6 text-end text-[13px] font-medium tabular-nums',
                      isInflow ? 'text-success' : 'text-danger',
                    )}>
                      {isInflow ? '+' : '-'}{formatCurrency(m.amount)}
                    </TableCell>
                  </TableRow>
                );
              })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function StaffLedgerContent({
  wallet,
  onOpenMovement,
  search,
  kindFilter,
  dateFrom,
  dateTo,
}: {
  wallet: { type: 'staff'; id: number; name: string };
  onOpenMovement: (m: Movement) => void;
  /** Right-panel filters — applied to the loaded ledger rows
   *  client-side so search / Kind / date behave the same as the
   *  server-side All-movements list. Expense rows have no movement
   *  kind, so a Kind filter excludes them (correct — not a movement). */
  search: string;
  kindFilter: MovementKind | '';
  dateFrom: string;
  dateTo: string;
}) {
  const ledger = useQuery({
    queryKey: ['cashflow', 'staff', 'ledger', wallet.id, null] as const,
    queryFn: ({ signal }) => fetchStaffLedger(wallet.id, undefined, signal),
    enabled: !!wallet.id,
  });

  // A fronted-cash expense isn't a movement (no counter-wallet), so it
  // can't open the movement drawer — but the user still needs to drill
  // into it. Reuse the canonical read-only payment viewer; fetch the
  // full record by id on demand (the ledger row only carries a summary).
  const [viewExpenseId, setViewExpenseId] = useState<number | null>(null);
  const expenseQuery = useQuery({
    queryKey: ['cashflow', 'expenses', 'detail', viewExpenseId] as const,
    queryFn: ({ signal }) => fetchExpenseById(viewExpenseId as number, signal),
    enabled: viewExpenseId != null,
  });
  useEffect(() => {
    if (viewExpenseId != null && (expenseQuery.isError || expenseQuery.data === null)) {
      toast.error("Couldn't load that payment.");
      setViewExpenseId(null);
    }
  }, [viewExpenseId, expenseQuery.isError, expenseQuery.data]);

  // Hoisted above the loading/error early-returns so these stay
  // unconditional hooks. buildStaffLedgerRows rebuilds the whole
  // row+movement graph, so memoise it (and the filter) — otherwise it
  // re-runs on every keystroke in the shared search box.
  const staffName = ledger.data?.user?.name || wallet.name;
  const allRows = useMemo(
    () =>
      ledger.data
        ? buildStaffLedgerRows(ledger.data, wallet.id, staffName)
        : [],
    [ledger.data, wallet.id, staffName],
  );
  const term = search.trim().toLowerCase();
  const anyFilter = !!term || !!kindFilter || !!dateFrom || !!dateTo;
  const rows = useMemo(
    () =>
      anyFilter
        ? allRows.filter((r) =>
            ledgerRowMatches(
              {
                sourceName: r.source.name,
                destName: r.dest.name,
                description: r.description,
                kind: r.movement?.kind ?? null,
                amount: r.amount,
                date: r.date,
              },
              { term, kind: kindFilter, from: dateFrom, to: dateTo },
            ),
          )
        : allRows,
    [allRows, anyFilter, term, kindFilter, dateFrom, dateTo],
  );

  if (ledger.isLoading || !ledger.data) {
    return (
      <div className="flex flex-col">
        <div className="border-b border-hairline px-6 py-4">
          <Skeleton className="h-12 w-full" />
        </div>
        <div className="p-6">
          <Skeleton className="h-72 w-full" />
        </div>
      </div>
    );
  }

  if (ledger.error) {
    return (
      <div className="p-6">
        <ErrorBox>Couldn't load ledger: {(ledger.error as Error).message}</ErrorBox>
      </div>
    );
  }

  const data = ledger.data;

  return (
    <div className="flex flex-col">
      <SheetHeader
        title={staffName}
        subtitle={`${rows.length} ${rows.length === 1 ? 'transaction' : 'transactions'} · newest first`}
        statLabel="Outstanding"
        statAmount={data.outstanding}
        statTone={data.outstanding > 0 ? 'danger' : 'success'}
        icon={UserIcon}
      />

      <div>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="h-10 w-[14%] pl-6 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Date</TableHead>
              <TableHead className="h-10 w-[48%] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Movement</TableHead>
              <TableHead className="h-10 w-[16%] text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Kind</TableHead>
              <TableHead className="h-10 w-[22%] pr-6 text-end text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="py-12 text-center text-[12.5px] text-fg-muted">
                  {anyFilter
                    ? 'No movements match these filters.'
                    : 'No activity for this staff member yet.'}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((r) => {
                const m = r.movement;
                // Advance / return / handover open the movement drawer;
                // a fronted-cash expense opens the read-only payment
                // viewer instead (it has no counter-wallet / movement).
                const open = m
                  ? () => onOpenMovement(m)
                  : r.expenseId != null
                    ? () => setViewExpenseId(r.expenseId!)
                    : undefined;
                return (
                  <TableRow
                    key={r.key}
                    onClick={open}
                    tabIndex={open ? 0 : undefined}
                    data-testid={
                      m ? `movement-row-${m.kind}-${m.id}` : `ledger-row-${r.key}`
                    }
                    aria-label={
                      m
                        ? `Open movement detail: ${KIND_LABEL[m.kind]} ${formatCurrency(r.amount)}`
                        : r.expenseId != null
                          ? `Open payment detail: ${formatCurrency(r.amount)}`
                          : undefined
                    }
                    onKeyDown={
                      open
                        ? (e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              open();
                            }
                          }
                        : undefined
                    }
                    className={cn(
                      'transition-colors',
                      open &&
                        'group cursor-pointer hover:bg-surface focus:outline-none focus-visible:bg-surface focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent-cyan/40',
                      r.voided && 'opacity-60',
                    )}
                  >
                    <TableCell className="py-2.5 pl-6 text-fg-muted">
                      <DateTimeCell value={r.date} dateOnly />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <LedgerEnd endpoint={r.source} />
                        <ArrowRight className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />
                        <LedgerEnd endpoint={r.dest} />
                        {r.voided && (
                          <Badge variant="neutral" className="ml-1 text-[10px]">voided</Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      {m ? (
                        <Badge variant={KIND_BADGE_VARIANT[m.kind]} className="text-[10.5px]" dot>
                          {KIND_LABEL[m.kind]}
                        </Badge>
                      ) : (
                        <Badge variant="brand" className="text-[10.5px]" dot>
                          Expense
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className={cn(
                      'pr-6 text-end text-[13px] font-medium tabular-nums',
                      r.isInflow ? 'text-success' : 'text-danger',
                    )}>
                      {r.isInflow ? '+' : '-'}{formatCurrency(r.amount)}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {expenseQuery.data && (
        <ExpenseViewDialog
          open
          onClose={() => setViewExpenseId(null)}
          expense={expenseQuery.data}
        />
      )}
    </div>
  );
}

/**
 * One end of a staff-ledger row's From → To label. Plain (non-interactive)
 * to match the pool ledger — the whole row opens the movement detail, and
 * counter-wallet navigation lives in that drawer. `category` is the only
 * non-wallet endpoint (fronted-cash expenses have a spend category, not a
 * counter-wallet).
 */
function LedgerEnd({ endpoint }: { endpoint: LedgerEndpoint }) {
  const Icon =
    endpoint.kind === 'pool'
      ? Landmark
      : endpoint.kind === 'staff'
        ? UserIcon
        : Layers;
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon className="size-3.5 shrink-0 text-fg-subtle" />
      <span className="text-[12.5px] font-medium text-fg">
        {endpoint.kind === 'pool' ? shortenPoolName(endpoint.name) : endpoint.name}
      </span>
    </span>
  );
}

/**
 * Shared sheet header — icon + big title on the left, single big stat
 * on the right. Matches the proportions of the payment-details drawer
 * in components/cashflow/expense-view-dialog.tsx so the two read as a
 * family. (No kicker line — the pool/staff type is already obvious
 * from context.)
 */
function SheetHeader({
  title,
  subtitle,
  statLabel,
  statAmount,
  statTone = 'default',
  icon: Icon,
}: {
  title: string;
  /** Small muted line under the name — e.g. "26 transactions · newest
   *  first". Replaces the old standalone "Ledger N" strip so the count
   *  rides with the wallet identity instead of a separate bar. */
  subtitle?: React.ReactNode;
  statLabel: string;
  /** Raw amount — rendered via the shared `CurrencyFigure` (quiet
   *  symbol + bold figure). Null while the wallet is still loading →
   *  em dash. */
  statAmount: number | null | undefined;
  statTone?: 'default' | 'danger' | 'success';
  icon: typeof Landmark;
}) {
  const valueClass =
    statTone === 'danger' ? 'text-danger'
    : statTone === 'success' ? 'text-success'
    : 'text-fg';
  return (
    <div className="border-b border-hairline px-6 py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-cyan/10 text-accent-cyan">
            <Icon className="size-5" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold tracking-tight">{title}</h2>
            {subtitle != null && (
              <p className="mt-0.5 truncate text-[11.5px] text-fg-subtle">{subtitle}</p>
            )}
          </div>
        </div>
        <div className="text-end shrink-0">
          <div className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
            {statLabel}
          </div>
          <CurrencyFigure
            amount={statAmount}
            className="mt-0.5"
            symbolClassName="text-[13px]"
            valueClassName={cn('text-[20px]', valueClass)}
          />
        </div>
      </div>
    </div>
  );
}

function CounterpartyLink({
  wallet,
  onPick,
}: {
  wallet: MovementWallet;
  onPick: (w: LedgerWallet) => void;
}) {
  const Icon = wallet.type === 'pool' ? Landmark : UserIcon;
  // Display-only shortening; the picked wallet keeps its full name so
  // the ledger header / deep link still resolve correctly.
  const label = wallet.type === 'pool' ? shortenPoolName(wallet.name) : wallet.name;
  return (
    <button
      type="button"
      onClick={() => onPick({ type: wallet.type, id: wallet.id, name: wallet.name })}
      title={`Open ${label}'s ledger`}
      className="group inline-flex items-center gap-1.5 text-start focus:outline-none"
    >
      <Icon className="size-3.5 shrink-0 text-fg-subtle group-hover:text-accent-cyan" />
      <span className="text-[12.5px] font-medium text-fg group-hover:text-accent-cyan">
        {label}
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// MovementDetailContent — right-side slide-over body. Same drawer layout
// as the lead detail (`src/routes/leads.tsx` LeadDrawer): header with a
// border-b, scrollable body, footer with actions. Rendered inside a
// <DialogSheet> by the page; the sheet supplies the X / ESC close.
// This is where Notes lives now (column removed from the table).
// ---------------------------------------------------------------------------

// Mirrors LeadDrawer's DetailRow (leads.tsx) so the two drawers read
// the same: a fixed label column + flexible value column.
function DetailRow({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[120px_1fr] items-start gap-2">
      <dt className="text-[11.5px] font-medium uppercase tracking-wide text-fg-subtle">
        {label}
      </dt>
      <dd className="text-[13px] text-fg">{value}</dd>
    </div>
  );
}

function MovementDetailContent({
  movement: m,
  canVoid,
  canAudit,
  onVoid,
  onPickWallet,
}: {
  movement: Movement;
  canVoid: boolean;
  canAudit: boolean;
  onVoid: () => void;
  onPickWallet: (w: LedgerWallet) => void;
}) {
  const voided = m.status === 'voided';
  return (
    <>
      <div className="border-b border-hairline px-6 py-4">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-accent-cyan-hover">
            {KIND_LABEL[m.kind]}
          </span>
          <span aria-hidden className="text-fg-subtle">·</span>
          <span className="select-all font-mono text-[11px] text-fg-subtle">
            #{m.id}
          </span>
        </div>
        <h2 className="mt-1 text-lg font-semibold tracking-tight">
          {m.source.type === 'pool' ? shortenPoolName(m.source.name) : m.source.name}{' '}
          <span className="text-fg-subtle">→</span>{' '}
          {m.dest.type === 'pool' ? shortenPoolName(m.dest.name) : m.dest.name}
        </h2>
        <div className="mt-1 text-[15px] font-semibold tabular-nums text-fg">
          {formatCurrency(m.amount)}
        </div>
        <div className="mt-2 flex items-center gap-2">
          <Badge variant={KIND_BADGE_VARIANT[m.kind]} dot>
            {KIND_LABEL[m.kind]}
          </Badge>
          {voided ? (
            <Badge variant="danger" dot>Voided</Badge>
          ) : (
            <Badge variant="success" dot>Active</Badge>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-5">
        <dl className="space-y-4">
          <DetailRow label="Date" value={<DateTimeCell value={m.date} dateOnly />} />
          <DetailRow
            label="From"
            value={<CounterpartyLink wallet={m.source} onPick={onPickWallet} />}
          />
          <DetailRow
            label="To"
            value={<CounterpartyLink wallet={m.dest} onPick={onPickWallet} />}
          />
          <DetailRow
            label="Amount"
            value={
              <span className="font-medium tabular-nums">
                {formatCurrency(m.amount)}
              </span>
            }
          />
          <DetailRow
            label="Notes"
            value={
              m.description ? (
                <span className="whitespace-pre-wrap">{m.description}</span>
              ) : (
                <span className="text-fg-subtle">—</span>
              )
            }
          />
          {m.method && (
            <DetailRow
              label="Method"
              value={m.method === 'physical_cash' ? 'Physical cash' : 'Bank deposit'}
            />
          )}
          {m.reference_no && (
            <DetailRow label="Reference no." value={m.reference_no} />
          )}
          <DetailRow
            label="Attachments"
            value={
              m.attachment_url || (m.attachments && m.attachments.length > 0) ? (
                <div className="flex flex-wrap items-center gap-2">
                  {m.attachment_url && (
                    <a
                      href={m.attachment_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-md bg-surface px-2 py-1 text-[12px] font-medium text-fg transition-colors hover:text-accent-cyan"
                    >
                      <ExternalLink className="size-3.5" /> Drive link
                    </a>
                  )}
                  {m.attachments && m.attachments.length > 0 && (
                    <span className="inline-flex items-center gap-1.5 rounded-md bg-surface px-1 py-0.5">
                      <AttachmentOpenButton
                        attachmentIds={m.attachments.map((a) => a.id)}
                        count={m.attachments.length}
                        fetchSignedUrl={
                          m.kind === 'transfer'
                            ? getMovementAttachmentSignedUrl
                            : getStaffMovementAttachmentSignedUrl
                        }
                      />
                      <span className="pr-1 text-[12px] text-fg-muted">
                        {m.attachments.length} file
                        {m.attachments.length === 1 ? '' : 's'}
                      </span>
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-fg-subtle">None</span>
              )
            }
          />
          {voided && (
            <DetailRow
              label="Void reason"
              value={
                <span className="text-danger">{m.void_reason || '—'}</span>
              }
            />
          )}
          <DetailRow
            label="Recorded by"
            value={
              <span>
                {m.creator?.name ?? `User #${m.created_by}`}
                {m.created_at && (
                  <span className="ml-1 text-fg-subtle">
                    · {m.created_at.slice(0, 10)}
                  </span>
                )}
              </span>
            }
          />
        </dl>

        {canAudit && (
          <div className="mt-6 border-t border-hairline pt-4">
            <h3 className="mb-3 flex items-center gap-2 text-[12.5px] font-semibold text-fg">
              <History className="size-3.5 text-fg-muted" /> Audit trail
            </h3>
            <AuditTrailTimeline
              queryKey={['cashflow', 'movements', 'audit', m.kind, m.id]}
              fetcher={(signal) => fetchMovementAudit(m.kind, m.id, signal)}
              enabled={canAudit}
            />
          </div>
        )}
      </div>

      {canVoid && !voided && (
        <div className="flex items-center gap-2 border-t border-hairline px-6 py-3">
          <Button size="sm" variant="secondary" onClick={onVoid}>
            <Ban className="size-3.5" /> Void movement
          </Button>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// CashFlowRail — persistent left rail. Its own "Filter branches &
// staff" box over a flat "Branches" list and a "Staff" list (no type
// grouping, no totals) — a fast wallet picker, separate from the
// right-pane filter bar.
//
// Reads from the same query caches the page itself populates — React
// Query dedups, so no extra fetches.
// ---------------------------------------------------------------------------

function CashFlowRail({
  selected,
  onSelect,
}: {
  selected: LedgerWallet;
  onSelect: (w: LedgerWallet) => void;
}) {
  const poolsQuery = useQuery({
    queryKey: ['cashflow', 'pools'] as const,
    queryFn: ({ signal }) => fetchCashFlowPools(signal),
    staleTime: 30_000,
  });
  const staffQuery = useQuery({
    queryKey: ['cashflow', 'staff-summary', null] as const,
    queryFn: ({ signal }) => fetchStaffSummary(undefined, signal),
    staleTime: 30_000,
  });

  // Bank accounts hold money but it isn't physical cash — this page is
  // about cash movements, so they don't belong in the rail. One flat,
  // alphabetically-sorted list (stable: balances shift, names don't).
  const pools = useMemo(() => {
    return (poolsQuery.data ?? [])
      .filter((p) => p.type !== 'bank_account')
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [poolsQuery.data]);

  // One rail filter over BOTH lists — branches and staff. Lists are
  // already in memory, so filter on every keystroke; no debounce. For
  // pools, match the displayed
  // shortened name first, then fall back to the full pool name so a
  // query like "CUTERA" still finds a branch whose row only shows the
  // short label.
  const [railFilter, setRailFilter] = useState('');
  const filteredPools = useMemo(() => {
    const q = railFilter.trim().toLowerCase();
    if (!q) return pools;
    return pools.filter(
      (p) =>
        shortenPoolName(p.name).toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q),
    );
  }, [pools, railFilter]);

  // Every staff member who has had ANY cash transaction — the backend
  // (getStaffSummary) already filters to advance/return/expense history
  // regardless of eligibility or whether they've fully settled. Don't
  // re-filter to outstanding > 0 here: a staff who borrowed and repaid
  // still has a ledger worth jumping to. Those who still owe sort to
  // the top (and get the warning tint); settled ones list below.
  const staff = useMemo(
    () =>
      (staffQuery.data ?? []).slice().sort((a, b) => {
        const d = Number(b.outstanding) - Number(a.outstanding);
        return d !== 0 ? d : a.name.localeCompare(b.name);
      }),
    [staffQuery.data],
  );

  const filteredStaff = useMemo(() => {
    const q = railFilter.trim().toLowerCase();
    if (!q) return staff;
    return staff.filter((s) => s.name.toLowerCase().includes(q));
  }, [staff, railFilter]);

  // Active query that matched nothing in EITHER list — one combined
  // empty line rather than a per-section "no match" in each.
  const railQuery = railFilter.trim();
  const noMatches =
    railQuery.length > 0 &&
    filteredPools.length === 0 &&
    filteredStaff.length === 0;

  const nothing =
    !poolsQuery.isLoading && pools.length === 0 && staff.length === 0;

  return (
    <aside
      data-testid="cashflow-rail"
      className="flex w-full flex-col"
    >
      <div className="py-1.5">
        {(pools.length > 0 || staff.length > 0) && (
          <div className="px-3 pb-1.5 pt-2">
            <ListSearchInput
              value={railFilter}
              onChange={setRailFilter}
              placeholder="Search wallets…"
              ariaLabel="Search wallets"
            />
          </div>
        )}
        <button
          type="button"
          onClick={() => onSelect(null)}
          aria-current={selected == null ? 'true' : undefined}
          data-testid="rail-all-movements"
          className={cn(
            // Full-bleed band (no rounded inset pill, no ring) — the
            // only rounded element on the page is the shared <Card>
            // frame. Trailing chevron = same master-detail affordance as
            // the wallet rows ("opens the panel on the right").
            'group flex w-full cursor-pointer items-center gap-2 border-l-2 px-3 py-2 text-left text-[12.5px] font-medium transition-colors',
            selected == null
              ? 'border-accent-cyan bg-accent-cyan/10 text-fg'
              : 'border-transparent text-fg hover:bg-surface',
            'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-cyan/40',
          )}
        >
          <ArrowRightLeft
            className={cn(
              'size-3.5 shrink-0',
              selected == null ? 'text-accent-cyan' : 'text-fg-subtle',
            )}
          />
          All movements
          <ChevronRight
            aria-hidden
            className={cn(
              'ml-auto size-4 shrink-0 transition-all',
              selected == null
                ? 'translate-x-0.5 text-accent-cyan'
                : 'text-fg-subtle/40 group-hover:text-fg-subtle',
            )}
          />
        </button>

        {poolsQuery.isLoading && (
          <div className="space-y-1 px-3 py-2">
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-full" />
          </div>
        )}

        {nothing && (
          <div className="px-3 py-4 text-center text-[12px] text-fg-subtle">
            No pools yet.
          </div>
        )}

        {filteredPools.length > 0 && (
          <div className="mt-1">
            <div className="px-3 py-1">
              <h4 className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
                Branches
              </h4>
            </div>
            <div className="flex flex-col divide-y divide-hairline">
              {filteredPools.map((p) => (
                <RailRow
                  key={`pool-${p.id}`}
                  isSelected={selected?.type === 'pool' && selected.id === p.id}
                  icon={Landmark}
                  name={shortenPoolName(p.name)}
                  amount={Number(p.cached_balance)}
                  onClick={() => onSelect({ type: 'pool', id: p.id, name: p.name })}
                />
              ))}
            </div>
          </div>
        )}

        {noMatches && (
          <p
            className="px-3 py-3 text-[12px] text-fg-subtle"
            data-testid="rail-no-match"
          >
            No branches or staff match “{railQuery}”.
          </p>
        )}

        {filteredStaff.length > 0 && (
          <div className="mt-2 border-t border-hairline pt-2">
            <div className="px-3 py-1">
              <h4 className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
                Staff
              </h4>
            </div>
            <div className="flex flex-col divide-y divide-hairline">
              {filteredStaff.map((s) => {
                const owes = Number(s.outstanding) > 0;
                return (
                  <RailRow
                    key={`staff-${s.user_id}`}
                    isSelected={selected?.type === 'staff' && selected.id === s.user_id}
                    icon={UserIcon}
                    name={s.name}
                    amount={Number(s.outstanding)}
                    amountTone={owes ? 'warning' : 'default'}
                    onClick={() => onSelect({ type: 'staff', id: s.user_id, name: s.name })}
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

function RailRow({
  isSelected,
  icon: Icon,
  name,
  amount,
  amountTone = 'default',
  onClick,
}: {
  isSelected: boolean;
  icon: typeof Landmark;
  name: string;
  amount: number;
  amountTone?: 'default' | 'warning';
  onClick: () => void;
}) {
  const valueClass = amountTone === 'warning' ? 'text-warning' : 'text-fg';
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={isSelected ? 'true' : undefined}
      data-state={isSelected ? 'selected' : undefined}
      className={cn(
        // Full-bleed band — no rounded pill, no ring. Selected = flat
        // left accent + tint spanning the entire rail column width. The
        // trailing chevron is the master-detail affordance: every row
        // signals "opens a panel on the right"; selected = accent caret
        // nudged toward the detail (Stripe/Linear/iOS pattern).
        'group flex w-full cursor-pointer items-center justify-between gap-2 border-l-2 px-3 py-2 text-left transition-colors',
        isSelected
          ? 'border-accent-cyan bg-accent-cyan/10'
          : 'border-transparent hover:bg-surface',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-cyan/40',
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <Icon
          className={cn(
            'size-3.5 shrink-0',
            isSelected ? 'text-accent-cyan' : 'text-fg-subtle',
          )}
        />
        <span
          className={cn(
            'min-w-0 truncate text-[12.5px] text-fg',
            // Selected row's label firms up — the only weight change
            // needed; tint + accent rail already carry the selection.
            isSelected ? 'font-semibold' : 'font-medium',
          )}
        >
          {name}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {/* Fixed-width right-aligned figure column so every amount lines
            up like a ledger. Quiet muted "Rs", bold tabular number. */}
        <CurrencyFigure
          amount={amount}
          className="min-w-[4.75rem] justify-end"
          symbolClassName="text-[10px]"
          valueClassName={cn('text-[12.5px]', valueClass)}
        />
        <ChevronRight
          aria-hidden
          className={cn(
            'size-4 shrink-0 transition-all',
            isSelected
              ? 'translate-x-0.5 text-accent-cyan'
              : 'text-fg-subtle/40 group-hover:text-fg-subtle',
          )}
        />
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Staff timeline builder — merges advances / returns / peer transfers /
// expenses into one chronological feed, ordered newest-first.
// ---------------------------------------------------------------------------

type LedgerEndpoint = { name: string; kind: 'pool' | 'staff' | 'category' };

type StaffLedgerRow = {
  key: string;
  /** ISO `YYYY-MM-DD`. */
  date: string;
  source: LedgerEndpoint;
  dest: LedgerEndpoint;
  amount: number;
  /** The staff member is the cash *destination* → green “+”. Mirrors the
   *  pool ledger's direction-based colouring exactly — no debt semantics,
   *  no per-kind tone table. */
  isInflow: boolean;
  voided: boolean;
  /** Free text — fed into the page's single client-side search filter. */
  description: string | null;
  /** Real movement for advance / return / handover rows; the whole row
   *  opens the detail drawer just like the pool ledger. `null` for
   *  fronted-cash expense rows — an expense has a spend category, not a
   *  counter-wallet, so there is no movement detail to open. */
  movement: Movement | null;
  /** Set only on fronted-cash expense rows — the row opens the read-only
   *  payment viewer (fetched by id) instead of the movement drawer. */
  expenseId?: number;
};

/**
 * Builds the staff ledger as From → To rows that look and behave exactly
 * like the pool (branch) ledger: advance = pool→staff, return = staff→pool,
 * handover = staff↔peer, expense = staff→category. Direction-based +/−
 * colouring; newest first.
 */
function buildStaffLedgerRows(
  data: StaffLedger,
  staffId: number,
  staffName: string,
): StaffLedgerRow[] {
  const rows: StaffLedgerRow[] = [];
  const staffEnd: LedgerEndpoint = { name: staffName, kind: 'staff' };
  const staffWallet: MovementWallet = { type: 'staff', id: staffId, name: staffName };

  for (const a of data.advances) {
    // Prefer the persisted movement date; created_at only for
    // pre-2026-05-15 stragglers (matches the server's mapStaffAdvance).
    const date = (a.advance_date ?? a.created_at ?? '').slice(0, 10);
    const pool: MovementWallet = {
      type: 'pool',
      id: a.pool?.id ?? a.pool_id,
      name: a.pool?.name ?? 'Pool',
    };
    rows.push({
      key: `adv-${a.id}`,
      date,
      source: { name: pool.name, kind: 'pool' },
      dest: staffEnd,
      amount: Number(a.amount),
      isInflow: true,
      voided: !!a.voided_at,
      description: a.description,
      movement: {
        id: a.id,
        kind: 'staff_advance',
        date,
        amount: Number(a.amount),
        source: pool,
        dest: staffWallet,
        description: a.description,
        status: a.voided_at ? 'voided' : 'active',
        voided_at: a.voided_at,
        void_reason: a.void_reason,
        created_by: a.creator?.id ?? 0,
        creator: a.creator ?? null,
        created_at: a.created_at,
      },
    });
  }

  for (const r of data.returns) {
    const date = (r.return_date ?? r.created_at ?? '').slice(0, 10);
    const pool: MovementWallet = {
      type: 'pool',
      id: r.pool?.id ?? r.pool_id,
      name: r.pool?.name ?? 'Pool',
    };
    rows.push({
      key: `ret-${r.id}`,
      date,
      source: staffEnd,
      dest: { name: pool.name, kind: 'pool' },
      amount: Number(r.amount),
      isInflow: false,
      voided: !!r.voided_at,
      description: r.description,
      movement: {
        id: r.id,
        kind: 'staff_return',
        date,
        amount: Number(r.amount),
        source: staffWallet,
        dest: pool,
        description: r.description,
        status: r.voided_at ? 'voided' : 'active',
        voided_at: r.voided_at,
        void_reason: r.void_reason,
        created_by: r.creator?.id ?? 0,
        creator: r.creator ?? null,
        created_at: r.created_at,
      },
    });
  }

  for (const t of data.transfers_in ?? []) {
    const date = (t.transfer_date ?? t.created_at ?? '').slice(0, 10);
    const peer: MovementWallet = {
      type: 'staff',
      id: t.from_user_id,
      name: t.fromUser?.name ?? 'Staff',
    };
    rows.push({
      key: `tin-${t.id}`,
      date,
      source: { name: peer.name, kind: 'staff' },
      dest: staffEnd,
      amount: Number(t.amount),
      isInflow: true,
      voided: !!t.voided_at,
      description: t.description,
      movement: {
        id: t.id,
        kind: 'staff_transfer',
        date,
        amount: Number(t.amount),
        source: peer,
        dest: staffWallet,
        description: t.description,
        status: t.voided_at ? 'voided' : 'active',
        voided_at: t.voided_at,
        void_reason: t.void_reason,
        created_by: t.creator?.id ?? 0,
        creator: t.creator ?? null,
        created_at: t.created_at,
      },
    });
  }

  for (const t of data.transfers_out ?? []) {
    const date = (t.transfer_date ?? t.created_at ?? '').slice(0, 10);
    const peer: MovementWallet = {
      type: 'staff',
      id: t.to_user_id,
      name: t.toUser?.name ?? 'Staff',
    };
    rows.push({
      key: `tout-${t.id}`,
      date,
      source: staffEnd,
      dest: { name: peer.name, kind: 'staff' },
      amount: Number(t.amount),
      isInflow: false,
      voided: !!t.voided_at,
      description: t.description,
      movement: {
        id: t.id,
        kind: 'staff_transfer',
        date,
        amount: Number(t.amount),
        source: staffWallet,
        dest: peer,
        description: t.description,
        status: t.voided_at ? 'voided' : 'active',
        voided_at: t.voided_at,
        void_reason: t.void_reason,
        created_by: t.creator?.id ?? 0,
        creator: t.creator ?? null,
        created_at: t.created_at,
      },
    });
  }

  for (const e of data.expenses) {
    rows.push({
      key: `exp-${e.id}`,
      date: (e.expense_date ?? '').slice(0, 10),
      source: staffEnd,
      dest: { name: e.category?.name ?? 'Uncategorised', kind: 'category' },
      amount: Number(e.amount),
      isInflow: false,
      voided: !!e.voided_at,
      description: e.description,
      movement: null,
      expenseId: e.id,
    });
  }

  rows.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return a.key < b.key ? 1 : -1;
  });

  return rows;
}


function parseWalletToken(token: string | null): { type: 'pool' | 'staff'; id: number } | null {
  if (!token || !token.includes(':')) return null;
  const [type, idStr] = token.split(':');
  if (type !== 'pool' && type !== 'staff') return null;
  const id = Number(idStr);
  if (!Number.isFinite(id) || id <= 0) return null;
  return { type, id };
}

function parseFocusToken(token: string | null): { kind: MovementKind; id: number } | null {
  if (!token) return null;
  if (token.includes(':')) {
    const [k, idStr] = token.split(':');
    if (k === 'transfer' || k === 'staff_advance' || k === 'staff_return' || k === 'staff_transfer') {
      const id = Number(idStr);
      if (Number.isFinite(id) && id > 0) return { kind: k, id };
    }
    return null;
  }
  const id = Number(token);
  if (Number.isFinite(id) && id > 0) return { kind: 'transfer', id };
  return null;
}

