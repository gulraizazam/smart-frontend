import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Ban,
  ChevronLeft,
  History,
  Pencil,
  Plus,
  Receipt,
  Search,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  type StaffAdvanceItem,
  type StaffReturnItem,
  fetchStaffAdvanceAudit,
  fetchStaffLedger,
  fetchStaffRecentActivity,
  fetchStaffReturnAudit,
  fetchStaffSummary,
  voidStaffAdvance,
  voidStaffReturn,
} from '@/lib/cashflow-api';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import { StaffAdvanceDialog } from '@/components/cashflow/staff-advance-dialog';
import { ReasonPromptDialog } from '@/components/cashflow/reason-prompt-dialog';
import { AuditTrailDialog } from '@/components/cashflow/audit-trail-dialog';

type Dialog =
  | { kind: 'closed' }
  | { kind: 'advance-create'; userId?: number }
  | { kind: 'return-create'; userId?: number }
  | { kind: 'advance-edit'; advance: StaffAdvanceItem; staffName: string }
  | { kind: 'advance-void'; advance: StaffAdvanceItem }
  | { kind: 'return-void'; ret: StaffReturnItem }
  | { kind: 'advance-audit'; advance: StaffAdvanceItem }
  | { kind: 'return-audit'; ret: StaffReturnItem };

export default function CashFlowStaffPage() {
  const { has } = usePermissions();
  const canView = has('cashflow_staff_advance_view') || has('cashflow_staff_advance') || has('cashflow_manage');
  const canCreateAdvance = has('cashflow_staff_advance_create');
  const canCreateReturn = has('cashflow_staff_return_create');
  const canEditAdvance = has('cashflow_staff_advance_edit');
  const canVoidAdvance = has('cashflow_staff_advance_void');
  const canVoidReturn = has('cashflow_staff_return_void');
  const canAudit = has('cashflow_audit_view');

  const [search, setSearch] = useState('');
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [dialog, setDialog] = useState<Dialog>({ kind: 'closed' });

  const summary = useQuery({
    queryKey: ['cashflow', 'staff-summary'] as const,
    queryFn: ({ signal }) => fetchStaffSummary(signal),
    enabled: canView,
  });

  const filteredSummary = useMemo(() => {
    const rows = summary.data ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.name.toLowerCase().includes(q));
  }, [summary.data, search]);

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Staff Advances</h1>
          <p className="mt-2 text-[13px] text-fg-muted">You don't have permission to view staff advances.</p>
        </Card>
      </div>
    );
  }

  const totals = summarise(summary.data ?? []);

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Staff Advances</h1>
        <div className="ml-auto flex items-center gap-2">
          {canCreateReturn && (
            <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'return-create' })}>
              <ArrowDownToLine className="size-3.5" /> Record return
            </Button>
          )}
          {canCreateAdvance && (
            <Button size="sm" onClick={() => setDialog({ kind: 'advance-create' })}>
              <ArrowUpFromLine className="size-3.5" /> Record advance
            </Button>
          )}
        </div>
      </div>

      {/* KPI tiles */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiTile tone="info" label="Active staff" value={String(totals.staffCount)} sub={`${totals.eligibleCount} eligible`} />
        <KpiTile tone="warning" label="Total advances" value={formatCurrency(totals.totalAdvances)} />
        <KpiTile tone="success" label="Total returns" value={formatCurrency(totals.totalReturns)} />
        <KpiTile tone="danger" label="Outstanding" value={formatCurrency(totals.outstanding)} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: summary list */}
        <div className="lg:col-span-5 xl:col-span-4">
          <Card className="overflow-hidden">
            <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
              <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
                <Users className="size-4 text-fg-muted" /> Staff
                <span className="text-[11.5px] font-normal text-fg-subtle">
                  {filteredSummary.length}
                </span>
              </h2>
            </header>
            <div className="border-b border-hairline p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search staff…"
                  className="h-8 w-full rounded-lg bg-elevated pl-9 pr-8 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                />
                {search && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearch('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded text-fg-subtle hover:bg-surface hover:text-fg"
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
            </div>
            <div className="max-h-[calc(100vh-360px)] min-h-[300px] divide-y divide-hairline overflow-y-auto">
              {summary.isLoading &&
                Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="p-3">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="mt-1 h-3 w-20" />
                  </div>
                ))}
              {!summary.isLoading && filteredSummary.length === 0 && (
                <p className="px-3 py-8 text-center text-[12.5px] text-fg-muted">
                  {search ? `No staff matches "${search}".` : 'No staff with advances or expenses yet.'}
                </p>
              )}
              {!summary.isLoading &&
                filteredSummary.map((r) => {
                  const selected = r.user_id === selectedUserId;
                  return (
                    <button
                      type="button"
                      key={r.user_id}
                      onClick={() => setSelectedUserId(r.user_id)}
                      className={cn(
                        'flex w-full items-center gap-3 px-3 py-2 text-start transition-colors hover:bg-surface',
                        selected && 'bg-accent-cyan/10',
                      )}
                    >
                      <div className={cn(
                        'flex size-8 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold uppercase',
                        r.is_advance_eligible ? 'bg-accent-cyan/10 text-accent-cyan' : 'bg-surface text-fg-subtle',
                      )}>
                        {initialsOf(r.name)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[12.5px] font-medium text-fg">{r.name}</span>
                          {!r.is_advance_eligible && (
                            <Badge variant="neutral" className="text-[10px]">ineligible</Badge>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-fg-subtle">
                          <span>
                            +{formatCurrency(r.total_advances)} /
                            -{formatCurrency(r.total_returns + r.total_expenses)}
                          </span>
                          <span
                            className={cn(
                              'shrink-0 tabular-nums',
                              r.outstanding > 0 ? 'text-danger' : 'text-success',
                            )}
                          >
                            {formatCurrency(r.outstanding)}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              {summary.error && (
                <ErrorBox className="rounded-none border-t border-hairline">
                  Couldn't load staff: {(summary.error as Error).message}
                </ErrorBox>
              )}
            </div>
          </Card>
        </div>

        {/* Right pane */}
        <div className="lg:col-span-7 xl:col-span-8">
          {selectedUserId == null ? (
            <RecentActivityPanel
              onAdvanceClick={(id) => setDialog({ kind: 'advance-create', userId: id })}
              onReturnClick={(id) => setDialog({ kind: 'return-create', userId: id })}
              canAdvance={canCreateAdvance}
              canReturn={canCreateReturn}
            />
          ) : (
            <StaffLedgerPanel
              userId={selectedUserId}
              onBack={() => setSelectedUserId(null)}
              permissions={{
                editAdvance: canEditAdvance,
                voidAdvance: canVoidAdvance,
                voidReturn: canVoidReturn,
                audit: canAudit,
                advanceCreate: canCreateAdvance,
                returnCreate: canCreateReturn,
              }}
              onCreateAdvance={(id) => setDialog({ kind: 'advance-create', userId: id })}
              onCreateReturn={(id) => setDialog({ kind: 'return-create', userId: id })}
              onEditAdvance={(adv, name) => setDialog({ kind: 'advance-edit', advance: adv, staffName: name })}
              onVoidAdvance={(adv) => setDialog({ kind: 'advance-void', advance: adv })}
              onVoidReturn={(ret) => setDialog({ kind: 'return-void', ret })}
              onAuditAdvance={(adv) => setDialog({ kind: 'advance-audit', advance: adv })}
              onAuditReturn={(ret) => setDialog({ kind: 'return-audit', ret })}
            />
          )}
        </div>
      </div>

      {/* Dialogs */}
      <StaffAdvanceDialog
        mode="advance-create"
        open={dialog.kind === 'advance-create'}
        onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        preselectUserId={dialog.kind === 'advance-create' ? dialog.userId : undefined}
      />
      <StaffAdvanceDialog
        mode="return-create"
        open={dialog.kind === 'return-create'}
        onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        preselectUserId={dialog.kind === 'return-create' ? dialog.userId : undefined}
      />
      {dialog.kind === 'advance-edit' && (
        <StaffAdvanceDialog
          mode="advance-edit"
          advance={dialog.advance}
          staffName={dialog.staffName}
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        />
      )}
      <ReasonPromptDialog
        open={dialog.kind === 'advance-void'}
        onClose={() => setDialog({ kind: 'closed' })}
        icon={Ban}
        title="Void advance?"
        description="The pool will be re-credited. The entry stays in the audit log."
        mutate={(reason) =>
          voidStaffAdvance((dialog as { advance?: StaffAdvanceItem }).advance?.id ?? 0, reason)
        }
        successMessage="Advance voided."
        invalidateKey={['cashflow', 'staff']}
        submitLabel="Void"
        minLength={5}
        maxLength={100}
      />
      <ReasonPromptDialog
        open={dialog.kind === 'return-void'}
        onClose={() => setDialog({ kind: 'closed' })}
        icon={Ban}
        title="Void return?"
        description="The pool credit will be reversed. The entry stays in the audit log."
        mutate={(reason) =>
          voidStaffReturn((dialog as { ret?: StaffReturnItem }).ret?.id ?? 0, reason)
        }
        successMessage="Return voided."
        invalidateKey={['cashflow', 'staff']}
        submitLabel="Void"
        minLength={5}
        maxLength={100}
      />
      {dialog.kind === 'advance-audit' && (
        <AuditTrailDialog
          open
          onClose={() => setDialog({ kind: 'closed' })}
          title={`Audit · advance #${dialog.advance.id}`}
          description={<>{formatCurrency(Number(dialog.advance.amount))}</>}
          queryKey={['cashflow', 'staff-advance-audit', dialog.advance.id]}
          fetcher={(signal) => fetchStaffAdvanceAudit(dialog.advance.id, signal)}
        />
      )}
      {dialog.kind === 'return-audit' && (
        <AuditTrailDialog
          open
          onClose={() => setDialog({ kind: 'closed' })}
          title={`Audit · return #${dialog.ret.id}`}
          description={<>{formatCurrency(Number(dialog.ret.amount))}</>}
          queryKey={['cashflow', 'staff-return-audit', dialog.ret.id]}
          fetcher={(signal) => fetchStaffReturnAudit(dialog.ret.id, signal)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Right pane — overview when no staff member selected.
// ---------------------------------------------------------------------------

function RecentActivityPanel({
  onAdvanceClick,
  onReturnClick,
  canAdvance,
  canReturn,
}: {
  onAdvanceClick: (id?: number) => void;
  onReturnClick: (id?: number) => void;
  canAdvance: boolean;
  canReturn: boolean;
}) {
  const recent = useQuery({
    queryKey: ['cashflow', 'staff-recent'] as const,
    queryFn: ({ signal }) => fetchStaffRecentActivity(signal),
  });

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card className="overflow-hidden">
        <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
          <h3 className="flex items-center gap-2 text-[13.5px] font-semibold text-fg">
            <ArrowUpFromLine className="size-4 text-danger" /> Recent advances
          </h3>
          {canAdvance && (
            <Button variant="ghost" size="sm" onClick={() => onAdvanceClick()}>
              <Plus className="size-3.5" /> New
            </Button>
          )}
        </header>
        <ul className="divide-y divide-hairline">
          {recent.isLoading && (
            <li className="p-3"><Skeleton className="h-12 w-full" /></li>
          )}
          {!recent.isLoading && (recent.data?.advances ?? []).length === 0 && (
            <li className="px-4 py-8 text-center text-[12.5px] text-fg-muted">No recent advances.</li>
          )}
          {(recent.data?.advances ?? []).map((a) => (
            <ActivityRow key={`adv-${a.id}`} item={a} kind="advance" />
          ))}
        </ul>
      </Card>
      <Card className="overflow-hidden">
        <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
          <h3 className="flex items-center gap-2 text-[13.5px] font-semibold text-fg">
            <ArrowDownToLine className="size-4 text-success" /> Recent returns
          </h3>
          {canReturn && (
            <Button variant="ghost" size="sm" onClick={() => onReturnClick()}>
              <Plus className="size-3.5" /> New
            </Button>
          )}
        </header>
        <ul className="divide-y divide-hairline">
          {recent.isLoading && (
            <li className="p-3"><Skeleton className="h-12 w-full" /></li>
          )}
          {!recent.isLoading && (recent.data?.returns ?? []).length === 0 && (
            <li className="px-4 py-8 text-center text-[12.5px] text-fg-muted">No recent returns.</li>
          )}
          {(recent.data?.returns ?? []).map((r) => (
            <ActivityRow key={`ret-${r.id}`} item={r} kind="return" />
          ))}
        </ul>
      </Card>
    </div>
  );
}

function ActivityRow({
  item,
  kind,
}: {
  item: { description: string | null; staff_name: string | null; pool_name: string | null; amount: number; date: string | null };
  kind: 'advance' | 'return';
}) {
  return (
    <li className="px-4 py-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12.5px] font-medium text-fg">
            {item.staff_name ?? '—'}
          </div>
          <div className="truncate text-[11px] text-fg-subtle">
            {item.date ?? '—'}
            {item.pool_name && ` · ${item.pool_name}`}
            {item.description && ` · ${item.description}`}
          </div>
        </div>
        <span
          className={cn(
            'shrink-0 text-[13px] font-semibold tabular-nums',
            kind === 'advance' ? 'text-danger' : 'text-success',
          )}
        >
          {kind === 'advance' ? '+' : '-'}
          {formatCurrency(item.amount)}
        </span>
      </div>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Right pane — full ledger when a staff member is selected.
// ---------------------------------------------------------------------------

function StaffLedgerPanel({
  userId,
  onBack,
  permissions,
  onCreateAdvance,
  onCreateReturn,
  onEditAdvance,
  onVoidAdvance,
  onVoidReturn,
  onAuditAdvance,
  onAuditReturn,
}: {
  userId: number;
  onBack: () => void;
  permissions: {
    editAdvance: boolean;
    voidAdvance: boolean;
    voidReturn: boolean;
    audit: boolean;
    advanceCreate: boolean;
    returnCreate: boolean;
  };
  onCreateAdvance: (id: number) => void;
  onCreateReturn: (id: number) => void;
  onEditAdvance: (a: StaffAdvanceItem, staffName: string) => void;
  onVoidAdvance: (a: StaffAdvanceItem) => void;
  onVoidReturn: (r: StaffReturnItem) => void;
  onAuditAdvance: (a: StaffAdvanceItem) => void;
  onAuditReturn: (r: StaffReturnItem) => void;
}) {
  const ledger = useQuery({
    queryKey: ['cashflow', 'staff', 'ledger', userId] as const,
    queryFn: ({ signal }) => fetchStaffLedger(userId, signal),
  });

  if (ledger.isLoading || !ledger.data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-20" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)}
        </div>
        <Skeleton className="h-72" />
      </div>
    );
  }

  if (ledger.error) {
    return (
      <ErrorBox>
        Couldn't load ledger: {(ledger.error as Error).message}
      </ErrorBox>
    );
  }

  const data = ledger.data;
  const u = data.user;

  return (
    <div className="space-y-4">
      <Card className="px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onBack}
                aria-label="Back to overview"
                title="Back to overview"
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg"
              >
                <ChevronLeft className="size-4" />
              </button>
              <h2 className="text-lg font-semibold text-fg">{u.name}</h2>
              {u.is_advance_eligible ? (
                <Badge variant="success" className="text-[10px]">
                  <UserCheck className="mr-1 inline size-3" /> Eligible
                </Badge>
              ) : (
                <Badge variant="neutral" className="text-[10px]">Ineligible</Badge>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {permissions.returnCreate && (
              <Button variant="secondary" size="sm" onClick={() => onCreateReturn(userId)}>
                <ArrowDownToLine className="size-3.5" /> Return
              </Button>
            )}
            {permissions.advanceCreate && (
              <Button size="sm" onClick={() => onCreateAdvance(userId)}>
                <ArrowUpFromLine className="size-3.5" /> Advance
              </Button>
            )}
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiTile tone="warning" label="Total advances" value={formatCurrency(data.total_advances)} />
        <KpiTile tone="success" label="Total returns" value={formatCurrency(data.total_returns)} />
        <KpiTile tone="info" label="Settled via expenses" value={formatCurrency(data.total_expenses)} />
        <KpiTile tone="danger" label="Outstanding" value={formatCurrency(data.outstanding)} />
      </div>

      {/* Advances */}
      <Card className="overflow-hidden">
        <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
          <h3 className="flex items-center gap-2 text-[13.5px] font-semibold text-fg">
            <ArrowUpFromLine className="size-4 text-danger" /> Advances
            <span className="text-[11.5px] font-normal text-fg-subtle">{data.advances.length}</span>
          </h3>
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[12%] pl-4">Date</TableHead>
              <TableHead className="w-[20%]">Pool</TableHead>
              <TableHead className="w-[40%]">Notes</TableHead>
              <TableHead className="w-[14%] text-end">Amount</TableHead>
              <TableHead className="w-[14%] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.advances.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-6 text-center text-[12.5px] text-fg-muted">
                  No advances recorded.
                </TableCell>
              </TableRow>
            )}
            {data.advances.map((a) => {
              const voided = !!a.voided_at;
              return (
                <TableRow key={a.id} className={cn('group', voided && 'opacity-70')}>
                  <TableCell className="py-2 pl-4 text-[12px] text-fg-muted nums-tabular">
                    {a.created_at.slice(0, 10)}
                  </TableCell>
                  <TableCell className="text-[12.5px] text-fg-muted">{a.pool?.name ?? '—'}</TableCell>
                  <TableCell className="text-[12.5px] text-fg-muted">
                    <span className="line-clamp-1">{a.description ?? '—'}</span>
                    {voided && <Badge variant="neutral" className="ml-1 text-[10px]">voided</Badge>}
                  </TableCell>
                  <TableCell className="text-end text-[13px] font-medium tabular-nums text-danger">
                    +{formatCurrency(Number(a.amount))}
                  </TableCell>
                  <TableCell className="pr-3 text-end">
                    <div className="flex items-center justify-end gap-0.5">
                      {!voided && permissions.editAdvance && (
                        <RowAction icon={Pencil} label="Edit" onClick={() => onEditAdvance(a, u.name)} />
                      )}
                      {!voided && permissions.voidAdvance && (
                        <RowAction icon={Ban} label="Void" tone="danger" onClick={() => onVoidAdvance(a)} />
                      )}
                      {permissions.audit && (
                        <RowAction icon={History} label="Audit trail" onClick={() => onAuditAdvance(a)} />
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>

      {/* Returns */}
      <Card className="overflow-hidden">
        <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
          <h3 className="flex items-center gap-2 text-[13.5px] font-semibold text-fg">
            <ArrowDownToLine className="size-4 text-success" /> Returns
            <span className="text-[11.5px] font-normal text-fg-subtle">{data.returns.length}</span>
          </h3>
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[12%] pl-4">Date</TableHead>
              <TableHead className="w-[20%]">Pool</TableHead>
              <TableHead className="w-[40%]">Notes</TableHead>
              <TableHead className="w-[14%] text-end">Amount</TableHead>
              <TableHead className="w-[14%] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.returns.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-6 text-center text-[12.5px] text-fg-muted">
                  No returns recorded.
                </TableCell>
              </TableRow>
            )}
            {data.returns.map((r) => {
              const voided = !!r.voided_at;
              return (
                <TableRow key={r.id} className={cn('group', voided && 'opacity-70')}>
                  <TableCell className="py-2 pl-4 text-[12px] text-fg-muted nums-tabular">
                    {r.created_at.slice(0, 10)}
                  </TableCell>
                  <TableCell className="text-[12.5px] text-fg-muted">{r.pool?.name ?? '—'}</TableCell>
                  <TableCell className="text-[12.5px] text-fg-muted">
                    <span className="line-clamp-1">{r.description ?? '—'}</span>
                    {voided && <Badge variant="neutral" className="ml-1 text-[10px]">voided</Badge>}
                  </TableCell>
                  <TableCell className="text-end text-[13px] font-medium tabular-nums text-success">
                    -{formatCurrency(Number(r.amount))}
                  </TableCell>
                  <TableCell className="pr-3 text-end">
                    <div className="flex items-center justify-end gap-0.5">
                      {!voided && permissions.voidReturn && (
                        <RowAction icon={Ban} label="Void" tone="danger" onClick={() => onVoidReturn(r)} />
                      )}
                      {permissions.audit && (
                        <RowAction icon={History} label="Audit trail" onClick={() => onAuditReturn(r)} />
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>

      {/* Expenses settled via this staff */}
      <Card className="overflow-hidden">
        <header className="flex items-center justify-between border-b border-hairline px-4 py-3">
          <h3 className="flex items-center gap-2 text-[13.5px] font-semibold text-fg">
            <Receipt className="size-4 text-fg-muted" /> Expenses (settled via this staff)
            <span className="text-[11.5px] font-normal text-fg-subtle">{data.expenses.length}</span>
          </h3>
        </header>
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[12%] pl-4">Date</TableHead>
              <TableHead className="w-[20%]">Category</TableHead>
              <TableHead className="w-[40%]">Description</TableHead>
              <TableHead className="w-[14%] text-end">Amount</TableHead>
              <TableHead className="w-[14%]">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.expenses.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-6 text-center text-[12.5px] text-fg-muted">
                  No expenses settled via this staff member.
                </TableCell>
              </TableRow>
            )}
            {data.expenses.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="py-2 pl-4 text-[12px] text-fg-muted nums-tabular">
                  {e.expense_date.slice(0, 10)}
                </TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">{e.category?.name ?? '—'}</TableCell>
                <TableCell className="text-[12.5px] text-fg-muted">
                  <span className="line-clamp-1">{e.description}</span>
                </TableCell>
                <TableCell className="text-end text-[13px] font-medium tabular-nums">
                  {formatCurrency(Number(e.amount))}
                </TableCell>
                <TableCell>
                  <Badge
                    variant={e.status === 'approved' ? 'success' : e.status === 'rejected' ? 'danger' : 'warning'}
                    dot
                    className="text-[10.5px]"
                  >
                    {e.status}
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helpers.
// ---------------------------------------------------------------------------

function summarise(rows: Array<{ total_advances: number; total_returns: number; outstanding: number; is_advance_eligible: number | boolean }>) {
  let totalAdvances = 0;
  let totalReturns = 0;
  let outstanding = 0;
  let eligibleCount = 0;
  for (const r of rows) {
    totalAdvances += Number(r.total_advances);
    totalReturns += Number(r.total_returns);
    outstanding += Number(r.outstanding);
    if (r.is_advance_eligible) eligibleCount += 1;
  }
  return {
    staffCount: rows.length,
    eligibleCount,
    totalAdvances,
    totalReturns,
    outstanding,
  };
}

function initialsOf(name: string | null | undefined): string {
  if (!name) return '?';
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || '?'
  );
}

function KpiTile({
  tone,
  label,
  value,
  sub,
}: {
  tone: 'info' | 'success' | 'warning' | 'danger';
  label: string;
  value: string;
  sub?: string;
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
    <Card className={cn('border-l-4 px-3 py-2.5', accent)}>
      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">{label}</div>
      <div className="mt-0.5 text-[18px] font-semibold tabular-nums text-fg">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-fg-subtle">{sub}</div>}
    </Card>
  );
}

function RowAction({
  icon: Icon,
  label,
  tone,
  onClick,
}: {
  icon: typeof Pencil;
  label: string;
  tone?: 'danger';
  onClick: () => void;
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
        tone === 'danger' ? 'hover:text-danger' : 'hover:text-fg',
      )}
    >
      <Icon className="size-3.5" />
    </button>
  );
}
