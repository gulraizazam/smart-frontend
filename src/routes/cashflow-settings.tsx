import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  History,
  Inbox,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Tags,
  TriangleAlert,
  Unlock,
  UserCheck,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { ApiError } from '@/lib/api';
import {
  type CashflowAuditEntry,
  type CashFlowCategory,
  type CashFlowPaymentMode,
  type CashFlowPoolDetailed,
  type CashFlowSettings,
  type CashFlowSettingsData,
  type CategorySuggestion,
  type EligibleStaffMember,
  type PeriodLock,
  type VendorRequest,
  approveCategorySuggestion,
  approveVendorRequest,
  dismissCategorySuggestion,
  dismissVendorRequest,
  fetchCashFlowSettings,
  fetchCashflowAuditLogs,
  fetchCategorySuggestions,
  fetchEligibleStaff,
  fetchPeriodLocks,
  fetchVendorRequests,
  initializeBranchPools,
  recalculateCashFlowPools,
  resetCashFlowModule,
  saveCashFlowSettings,
  toggleCashFlowCategory,
  toggleStaffEligibility,
  unlockPeriod,
  updateCashFlowPool,
} from '@/lib/cashflow-api';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DateTimeCell } from '@/components/ui/date-time-cell';
import { ListPageHeader } from '@/components/ui/list-page-header';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { ErrorBox } from '@/components/ui/error-box';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { StatusToggle } from '@/components/ui/status-toggle';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { CategoryFormDialog } from '@/components/cashflow/category-form-dialog';
import { PeriodLockFormDialog } from '@/components/cashflow/period-lock-form-dialog';
import { PoolFormDialog } from '@/components/cashflow/pool-form-dialog';
import { ReasonPromptDialog } from '@/components/cashflow/reason-prompt-dialog';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// Left-nav sections. `key` is the `?section=` deep-link token; `general`
// is the implicit default and is omitted from the URL. Order = nav order.
const SECTIONS = [
  { key: 'general', label: 'General', icon: Settings },
  { key: 'pools', label: 'Pools', icon: Wallet },
  { key: 'categories', label: 'Categories', icon: Tags },
  { key: 'payment-mapping', label: 'Payment mapping', icon: CreditCard },
  { key: 'eligible-staff', label: 'Eligible staff', icon: UserCheck },
  { key: 'period-locks', label: 'Period locks', icon: Lock },
  { key: 'requests', label: 'Pending requests', icon: Inbox },
  { key: 'audit', label: 'Audit log', icon: History },
  { key: 'danger', label: 'Danger zone', icon: TriangleAlert },
] as const;

type SectionKey = (typeof SECTIONS)[number]['key'];

type DialogState =
  | { kind: 'closed' }
  | { kind: 'pool-create' }
  | { kind: 'pool-edit'; pool: CashFlowPoolDetailed }
  | { kind: 'category-create' }
  | { kind: 'category-edit'; category: CashFlowCategory }
  | { kind: 'reset' }
  | { kind: 'period-lock-create' }
  | { kind: 'period-lock-unlock'; lock: PeriodLock };

export default function CashFlowSettingsPage() {
  const { has } = usePermissions();
  const canManage = has('cashflow.settings.manage');

  const settings = useQuery({
    queryKey: ['cashflow', 'settings'],
    queryFn: ({ signal }) => fetchCashFlowSettings(signal),
    enabled: canManage,
  });

  const [dialog, setDialog] = useState<DialogState>({ kind: 'closed' });

  // The URL is the source of truth for the active section so the page is
  // deep-linkable / reload-stable. `general` is the implicit default and
  // is kept out of the URL; anything unknown falls back to it.
  const [searchParams, setSearchParams] = useSearchParams();
  const rawSection = searchParams.get('section');
  const activeSection: SectionKey =
    SECTIONS.find((s) => s.key === rawSection)?.key ?? 'general';
  const selectSection = (key: SectionKey) => {
    const next = new URLSearchParams(searchParams);
    if (key === 'general') next.delete('section');
    else next.set('section', key);
    // replace: section nav clicks shouldn't stack browser history — one
    // Back press should leave Settings, not walk back through tabs.
    setSearchParams(next, { replace: true });
  };

  if (!canManage) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Cash Flow Settings</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view cash-flow settings.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto flex h-[calc(100vh-3.5rem)] max-w-[1500px] flex-col space-y-3 overflow-hidden px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Cash Flow Settings"
        actions={
          settings.data?.has_period_locks ? (
            <Badge variant="warning">Period locked</Badge>
          ) : undefined
        }
      />

      {settings.error && (
        <ErrorBox>Couldn't load settings: {(settings.error as Error).message}</ErrorBox>
      )}

      {/* Master–detail settings console: a left section-nav over a single
          contextual pane. Same fixed-height workspace shell as Cash
          Movements / Vendors (3.5rem = the sticky h-14 Topbar); nav + pane
          each own their scroll. SQUARE shared <Card> surface, one hairline
          split. The destructive Reset action is isolated in its own
          bottom "Danger zone" section, off the page header. */}
      <Card className="flex min-h-0 flex-1 flex-col rounded-none lg:flex-row">
        <nav
          aria-label="Settings sections"
          className="flex shrink-0 gap-1 overflow-x-auto border-b border-hairline p-2 lg:w-[240px] lg:flex-col lg:gap-0.5 lg:overflow-x-visible lg:overflow-y-auto lg:border-b-0 lg:border-r"
        >
          {SECTIONS.map((s) => (
            <SectionNavRow
              key={s.key}
              icon={s.icon}
              label={s.label}
              isSelected={activeSection === s.key}
              danger={s.key === 'danger'}
              onClick={() => selectSection(s.key)}
            />
          ))}
        </nav>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {activeSection === 'general' && (
            <GeneralSettingsCard data={settings.data} loading={settings.isLoading} />
          )}
          {activeSection === 'pools' && (
            <PoolsCard
              pools={settings.data?.pools ?? []}
              loading={settings.isLoading}
              hasLocks={settings.data?.has_period_locks ?? false}
              onAdd={() => setDialog({ kind: 'pool-create' })}
              onEdit={(p) => setDialog({ kind: 'pool-edit', pool: p })}
            />
          )}
          {activeSection === 'categories' && (
            <CategoriesCard
              categories={settings.data?.categories ?? []}
              loading={settings.isLoading}
              onAdd={() => setDialog({ kind: 'category-create' })}
              onEdit={(c) => setDialog({ kind: 'category-edit', category: c })}
            />
          )}
          {activeSection === 'payment-mapping' && (
            <PaymentMethodMappingCard
              paymentModes={settings.data?.payment_modes ?? []}
              pools={settings.data?.pools ?? []}
              currentSettings={settings.data?.settings ?? {}}
              loading={settings.isLoading}
            />
          )}
          {activeSection === 'eligible-staff' && <EligibleStaffCard />}
          {activeSection === 'period-locks' && (
            <PeriodLockManagerCard
              onLock={() => setDialog({ kind: 'period-lock-create' })}
              onUnlock={(lock) => setDialog({ kind: 'period-lock-unlock', lock })}
            />
          )}
          {activeSection === 'requests' && <PendingRequestsCard />}
          {activeSection === 'audit' && <AuditLogViewerCard />}
          {activeSection === 'danger' && (
            <DangerZoneSection
              hasLocks={settings.data?.has_period_locks ?? false}
              onReset={() => setDialog({ kind: 'reset' })}
            />
          )}
        </div>
      </Card>

      <PeriodLockFormDialog
        open={dialog.kind === 'period-lock-create'}
        onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
      />
      {dialog.kind === 'period-lock-unlock' && (
        <ReasonPromptDialog
          open
          onClose={() => setDialog({ kind: 'closed' })}
          icon={Unlock}
          title={`Unlock ${MONTH_NAMES[dialog.lock.month - 1]} ${dialog.lock.year}?`}
          description="Unlocking lets users post or edit entries against this month again. The reason is recorded in the audit log."
          mutate={(reason) => unlockPeriod(dialog.lock.id, reason)}
          successMessage="Period unlocked."
          invalidateKey={[
            ['cashflow', 'period-locks'],
            ['cashflow', 'settings'],
            ['cashflow', 'expense-form-data'],
          ]}
          submitLabel="Unlock"
          submitVariant="danger"
          reasonLabel="Reason for unlocking"
          minLength={5}
        />
      )}

      <PoolFormDialog
        mode="create"
        openingFrozen={settings.data?.has_period_locks ?? false}
        open={dialog.kind === 'pool-create'}
        onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
      />
      {dialog.kind === 'pool-edit' && (
        <PoolFormDialog
          mode="edit"
          pool={dialog.pool}
          openingFrozen={settings.data?.has_period_locks ?? false}
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        />
      )}
      <CategoryFormDialog
        mode="create"
        open={dialog.kind === 'category-create'}
        onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
      />
      {dialog.kind === 'category-edit' && (
        <CategoryFormDialog
          mode="edit"
          category={dialog.category}
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'closed' })}
        />
      )}

      <ResetModuleDialog
        open={dialog.kind === 'reset'}
        onClose={() => setDialog({ kind: 'closed' })}
      />
    </div>
  );
}

// One nav entry. Mirrors the Cash Movements / Vendors rail selection
// language (flat left accent + tint + accent icon + firmer label + the
// trailing master-detail chevron that nudges toward the pane on select)
// adapted for a settings nav: no figure, responsive (horizontal chips
// below `lg`, vertical rail at `lg` — the chevron only reads in the rail
// so it's `lg:`-only), with a `danger` variant for Danger zone.
function SectionNavRow({
  icon: Icon,
  label,
  isSelected,
  danger = false,
  onClick,
}: {
  icon: typeof Settings;
  label: string;
  isSelected: boolean;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={isSelected ? 'page' : undefined}
      data-state={isSelected ? 'selected' : undefined}
      className={cn(
        'group flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-left text-[12.5px] transition-colors',
        'lg:w-full lg:justify-between lg:rounded-none lg:border-l-2',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-cyan/40',
        isSelected
          ? danger
            ? 'bg-danger/10 font-semibold text-danger lg:border-danger'
            : 'bg-accent-cyan/10 font-semibold text-fg lg:border-accent-cyan'
          : cn(
              'font-medium lg:border-transparent hover:bg-surface',
              danger ? 'text-danger/80 hover:text-danger' : 'text-fg-muted hover:text-fg',
            ),
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <Icon
          className={cn(
            'size-3.5 shrink-0',
            isSelected
              ? danger
                ? 'text-danger'
                : 'text-accent-cyan'
              : danger
                ? 'text-danger/70'
                : 'text-fg-subtle',
          )}
        />
        <span className="truncate">{label}</span>
      </span>
      {/* Master-detail affordance — only the `lg` rail layout reads as a
          rail, so the chevron is `lg:`-only (a chip strip doesn't need
          it). Mirrors the Movements/Vendors RailRow caret. */}
      <ChevronRight
        aria-hidden
        className={cn(
          'hidden size-4 shrink-0 transition-all lg:block',
          isSelected
            ? danger
              ? 'translate-x-0.5 text-danger'
              : 'translate-x-0.5 text-accent-cyan'
            : danger
              ? 'text-danger/30 group-hover:text-danger/60'
              : 'text-fg-subtle/40 group-hover:text-fg-subtle',
        )}
      />
    </button>
  );
}

// Isolated destructive surface. The Reset action lived in the page
// header before; it now sits here, one nav-click away, so it can't be
// fired by accident. Same flat section shape as every other pane so it
// reads as "just another section, but red". Period locks block a reset
// (mirrors the old `!has_period_locks` header gate) — we say why instead
// of silently hiding the control.
function DangerZoneSection({
  hasLocks,
  onReset,
}: {
  hasLocks: boolean;
  onReset: () => void;
}) {
  return (
    <section className="overflow-hidden">
      <header className="flex items-center justify-between border-b border-hairline px-5 py-3">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <TriangleAlert className="size-4 text-danger" /> Danger zone
        </h2>
      </header>
      <div className="px-5 py-4">
        <div className="flex flex-col gap-3 rounded-lg border border-danger/30 bg-danger/5 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-fg">Reset cash-flow module</p>
            <p className="mt-0.5 text-[12.5px] text-fg-muted">
              Wipes pools, categories, mappings, and ledger configuration back
              to defaults. This cannot be undone.
            </p>
          </div>
          {hasLocks ? (
            <span className="shrink-0 rounded-md border border-hairline bg-surface px-3 py-1.5 text-[12px] text-fg-muted">
              Unlock all periods before resetting
            </span>
          ) : (
            <Button
              variant="danger"
              size="sm"
              className="shrink-0"
              onClick={onReset}
            >
              <TriangleAlert className="size-3.5" /> Reset module
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// General settings — scalar knobs that drive expense flagging, digest
// cadence, and approval thresholds. The backdate-flag-days and
// daily-auto-approved-limit knobs were retired 2026-05-13 with their flag
// rules.
// ---------------------------------------------------------------------------

const settingsSchema = z.object({
  go_live_date: z.string().trim().min(1, 'Go-live date is required'),
  approval_threshold: z.coerce.number().min(0).default(10000),
  // Backdate-flag-days and daily-auto-approved-limit fields were retired
  // alongside their flag rules on 2026-05-13.
  advance_aging_days: z.coerce.number().int().min(1).max(365).default(30),
  cumulative_advance_threshold: z.coerce.number().min(0).default(100000),
  dormant_vendor_days: z.coerce.number().int().min(1).max(365).default(90),
  digest_send_time: z.string().trim().min(1).default('18:00'),
  digest_recipients: z.string().trim().optional().default(''),
});

type SettingsValues = z.infer<typeof settingsSchema>;

function GeneralSettingsCard({
  data,
  loading,
}: {
  data: CashFlowSettingsData | undefined;
  loading: boolean;
}) {
  const qc = useQueryClient();

  const initialValues = useMemo<SettingsValues>(() => {
    const s = data?.settings ?? {};
    return {
      go_live_date: stringSetting(s.go_live_date) ?? '',
      approval_threshold: numberSetting(s.approval_threshold, 10000),
      advance_aging_days: numberSetting(s.advance_aging_days, 30),
      cumulative_advance_threshold: numberSetting(s.cumulative_advance_threshold, 100000),
      dormant_vendor_days: numberSetting(s.dormant_vendor_days, 90),
      digest_send_time: stringSetting(s.digest_send_time) ?? '18:00',
      digest_recipients: stringSetting(s.digest_recipients) ?? '',
    };
  }, [data]);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<SettingsValues>({
    resolver: zodResolver(settingsSchema),
    defaultValues: initialValues,
  });

  // Re-seed the form when the server payload arrives.
  useEffect(() => {
    reset(initialValues);
  }, [initialValues, reset]);

  const goLiveFrozen = data?.has_period_locks ?? false;

  const save = useMutation({
    mutationFn: (v: SettingsValues) => {
      const payload: Record<string, string | number> = {
        approval_threshold: v.approval_threshold,
        advance_aging_days: v.advance_aging_days,
        cumulative_advance_threshold: v.cumulative_advance_threshold,
        dormant_vendor_days: v.dormant_vendor_days,
        digest_send_time: v.digest_send_time,
        digest_recipients: v.digest_recipients ?? '',
      };
      // The server silently drops `go_live_date` after a period lock —
      // skip sending it to keep the audit log free of no-op entries.
      if (!goLiveFrozen) {
        payload.go_live_date = v.go_live_date;
      }
      return saveCashFlowSettings(payload);
    },
    onSuccess: () => {
      toast.success('Settings saved.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'settings'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not save settings'),
  });

  return (
    <section className="overflow-hidden">
      <header className="flex items-center justify-between border-b border-hairline px-5 py-3">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <Settings className="size-4 text-fg-muted" /> General settings
        </h2>
        <Button
          size="sm"
          onClick={handleSubmit((v) => save.mutate(v))}
          disabled={save.isPending || loading || !isDirty}
        >
          {save.isPending && <Spinner />} Save
        </Button>
      </header>
      <form onSubmit={handleSubmit((v) => save.mutate(v))} className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-2 lg:grid-cols-3">
        {loading ? (
          Array.from({ length: 9 }).map((_, i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-3 w-28" />
              <Skeleton className="h-9 w-full" />
            </div>
          ))
        ) : (
          <>
            <FormField
              label="Go-live date"
              error={errors.go_live_date?.message}
              required
              description={
                goLiveFrozen
                  ? 'Frozen — the first period has been locked.'
                  : 'Patient inflows are counted from this date.'
              }
            >
              <Input type="date" readOnly={goLiveFrozen} {...register('go_live_date')} />
            </FormField>
            <FormField
              label="Approval threshold (PKR)"
              error={errors.approval_threshold?.message}
              description="Payments above this need admin approval."
            >
              <Input type="number" min="0" step="1" {...register('approval_threshold')} />
            </FormField>
            <FormField
              label="Advance aging days"
              error={errors.advance_aging_days?.message}
              description="Days before an uncleared advance is flagged."
            >
              <Input type="number" min="1" max="365" step="1" {...register('advance_aging_days')} />
            </FormField>
            <FormField
              label="Cumulative advance threshold (PKR)"
              error={errors.cumulative_advance_threshold?.message}
              description="Per-staff outstanding cap before flagging."
            >
              <Input type="number" min="0" step="1" {...register('cumulative_advance_threshold')} />
            </FormField>
            <FormField
              label="Dormant vendor days"
              error={errors.dormant_vendor_days?.message}
              description="No transactions in this many days = dormant."
            >
              <Input type="number" min="1" max="365" step="1" {...register('dormant_vendor_days')} />
            </FormField>
            <FormField
              label="Digest send time"
              error={errors.digest_send_time?.message}
              description="Daily summary email time (24-hour, server tz)."
            >
              <Input type="time" {...register('digest_send_time')} />
            </FormField>
            <FormField
              label="Digest recipients"
              error={errors.digest_recipients?.message}
              description="Comma-separated emails."
              className="sm:col-span-2 lg:col-span-1"
            >
              <Input
                type="text"
                placeholder="ops@example.com, finance@example.com"
                {...register('digest_recipients')}
              />
            </FormField>
          </>
        )}
      </form>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Pools card — list + admin actions (initialize, recalculate, edit,
// activate/deactivate). Pools are NOT hard-deletable: they're referenced
// by ledger history, so they're retired via the status toggle instead
// (same model as Categories).
// ---------------------------------------------------------------------------

function PoolsCard({
  pools,
  loading,
  hasLocks,
  onAdd,
  onEdit,
}: {
  pools: CashFlowPoolDetailed[];
  loading: boolean;
  hasLocks: boolean;
  onAdd: () => void;
  onEdit: (p: CashFlowPoolDetailed) => void;
}) {
  const qc = useQueryClient();

  // Activate/deactivate reuses the tested `/pools/{id}/update` endpoint
  // (is_active is the only field sent). No dedicated toggle endpoint and
  // no hard delete — deactivation keeps the pool's history intact.
  const toggle = useMutation({
    mutationFn: (p: CashFlowPoolDetailed) =>
      updateCashFlowPool(p.id, { is_active: p.is_active ? 0 : 1 }),
    onSuccess: () => {
      toast.success('Pool status updated.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'settings'] });
    },
    onError: (err) =>
      toast.error((err as ApiError).message || 'Could not update pool status'),
  });

  const init = useMutation({
    mutationFn: () => initializeBranchPools(),
    onSuccess: () => {
      toast.success('Branch pools initialized.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'settings'] });
    },
    onError: (err) =>
      toast.error((err as ApiError).message || 'Could not initialize branch pools'),
  });

  const recalc = useMutation({
    mutationFn: () => recalculateCashFlowPools(),
    onSuccess: (results) => {
      toast.success(
        results.length === 0
          ? 'All pool balances were already correct.'
          : `${results.length} pool(s) adjusted.`,
      );
      qc.invalidateQueries({ queryKey: ['cashflow', 'settings'] });
    },
    onError: (err) =>
      toast.error((err as ApiError).message || 'Could not recalculate balances'),
  });

  return (
    <section className="overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-5 py-3">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <Wallet className="size-4 text-fg-muted" /> Cash pools
          <span className="text-[12px] font-normal text-fg-subtle">
            {pools.length} total
          </span>
        </h2>
        <div className="flex items-center gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => recalc.mutate()}
            disabled={recalc.isPending}
          >
            {recalc.isPending ? <Spinner /> : <Calculator className="size-3.5" />} Recalculate
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => init.mutate()}
            disabled={init.isPending}
          >
            {init.isPending ? <Spinner /> : <RefreshCw className="size-3.5" />} Initialize branches
          </Button>
          <Button size="sm" onClick={onAdd}>
            <Plus className="size-3.5" /> Add pool
          </Button>
        </div>
      </header>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[28%] pl-5">Name</TableHead>
            <TableHead className="w-[16%]">Type</TableHead>
            <TableHead className="w-[18%]">Branch</TableHead>
            <TableHead className="w-[14%] text-end">Opening</TableHead>
            <TableHead className="w-[14%] text-end">Current</TableHead>
            <TableHead className="w-[6%]">Status</TableHead>
            <TableHead className="w-[100px] pr-4 text-end" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading &&
            Array.from({ length: 4 }).map((_, i) => (
              <TableRow key={`pool-sk-${i}`}>
                <TableCell className="py-2.5 pl-5"><Skeleton className="h-4 w-44" /></TableCell>
                <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                <TableCell><Skeleton className="h-4 w-28" /></TableCell>
                <TableCell className="text-end"><Skeleton className="ml-auto h-4 w-20" /></TableCell>
                <TableCell className="text-end"><Skeleton className="ml-auto h-4 w-20" /></TableCell>
                <TableCell><Skeleton className="h-5 w-14 rounded-full" /></TableCell>
                <TableCell />
              </TableRow>
            ))}
          {!loading && pools.length === 0 && (
            <TableRow>
              <TableCell colSpan={7} className="py-8 text-center text-[13px] text-fg-muted">
                No pools yet. Use <span className="font-medium">Initialize branches</span> to create one per active centre.
              </TableCell>
            </TableRow>
          )}
          {!loading &&
            pools.map((p) => {
              const active = !!p.is_active;
              const togglingThis = toggle.isPending && toggle.variables?.id === p.id;
              const balanceFrozen = hasLocks || Boolean(p.opening_balance_frozen);
              const isBranch = p.type === 'branch_cash';
              return (
                <TableRow key={p.id} className="group">
                  <TableCell className="py-2.5 pl-5">
                    <div className="flex items-center gap-2">
                      <div className={cn(
                        'flex size-7 shrink-0 items-center justify-center rounded-lg',
                        p.type === 'bank_account'
                          ? 'bg-accent-cyan/10 text-accent-cyan'
                          : p.type === 'head_office_cash'
                            ? 'bg-accent-amber/10 text-accent-amber'
                            : 'bg-accent-emerald/10 text-accent-emerald',
                      )}>
                        <Wallet className="size-3.5" />
                      </div>
                      <button
                        type="button"
                        onClick={() => onEdit(p)}
                        className="block max-w-full truncate text-start text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan focus-visible:outline-none focus-visible:underline"
                      >
                        {p.name}
                      </button>
                      {balanceFrozen && (
                        <Badge variant="neutral" className="text-[10px]">frozen</Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-[12.5px] text-fg-muted">
                    {formatPoolType(p.type)}
                  </TableCell>
                  <TableCell className="text-[12.5px] text-fg-muted">
                    {p.location?.name ?? (isBranch ? '—' : 'Account-wide')}
                  </TableCell>
                  <TableCell className="text-end text-[12.5px] tabular-nums text-fg-muted">
                    {formatCurrency(Number(p.opening_balance ?? 0))}
                  </TableCell>
                  <TableCell className="text-end text-[12.5px] tabular-nums font-medium text-fg">
                    {formatCurrency(Number(p.cached_balance ?? 0))}
                  </TableCell>
                  <TableCell>
                    <StatusToggle
                      active={active}
                      pending={togglingThis}
                      onToggle={() => toggle.mutate(p)}
                    />
                  </TableCell>
                  <TableCell className="pr-4 text-end">
                    <RowIcon icon={Pencil} label="Edit" onClick={() => onEdit(p)} />
                  </TableCell>
                </TableRow>
              );
            })}
        </TableBody>
      </Table>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Categories card — list with toggle status + add/edit. Delete isn't exposed
// by the API; the Toggle endpoint flips the active flag instead.
// ---------------------------------------------------------------------------

function CategoriesCard({
  categories,
  loading,
  onAdd,
  onEdit,
}: {
  categories: CashFlowCategory[];
  loading: boolean;
  onAdd: () => void;
  onEdit: (c: CashFlowCategory) => void;
}) {
  const qc = useQueryClient();
  const toggle = useMutation({
    mutationFn: (id: number) => toggleCashFlowCategory(id),
    onSuccess: () => {
      toast.success('Category status updated.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'settings'] });
    },
    onError: (err) =>
      toast.error((err as ApiError).message || 'Could not toggle category'),
  });

  return (
    <section className="overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-5 py-3">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <Tags className="size-4 text-fg-muted" /> Payment categories
          <span className="text-[12px] font-normal text-fg-subtle">
            {categories.length} total
          </span>
        </h2>
        <Button size="sm" onClick={onAdd}>
          <Plus className="size-3.5" /> Add category
        </Button>
      </header>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[26%] pl-5">Name</TableHead>
            <TableHead className="w-[44%]">Description</TableHead>
            <TableHead className="w-[16%]">Vendor emphasis</TableHead>
            <TableHead className="w-[8%]">Status</TableHead>
            <TableHead className="w-[80px] pr-4 text-end" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading &&
            Array.from({ length: 4 }).map((_, i) => (
              <TableRow key={`cat-sk-${i}`}>
                <TableCell className="py-2.5 pl-5"><Skeleton className="h-4 w-36" /></TableCell>
                <TableCell><Skeleton className="h-4 w-72" /></TableCell>
                <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                <TableCell><Skeleton className="h-5 w-14 rounded-full" /></TableCell>
                <TableCell />
              </TableRow>
            ))}
          {!loading && categories.length === 0 && (
            <TableRow>
              <TableCell colSpan={5} className="py-8 text-center text-[13px] text-fg-muted">
                No categories yet. Add one before staff can log expenses.
              </TableCell>
            </TableRow>
          )}
          {!loading &&
            categories.map((c) => {
              const active = !!c.is_active;
              const togglingThis = toggle.isPending && toggle.variables === c.id;
              return (
                <TableRow key={c.id} className="group">
                  <TableCell className="py-2.5 pl-5">
                    <div className="flex items-center gap-2">
                      <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-amber/10 text-accent-amber">
                        <Tags className="size-3.5" />
                      </div>
                      <button
                        type="button"
                        onClick={() => onEdit(c)}
                        className="block max-w-full truncate text-start text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan focus-visible:outline-none focus-visible:underline"
                      >
                        {c.name}
                      </button>
                      {!!c.is_system && (
                        <Badge variant="neutral" className="text-[10px]">system</Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-[12.5px] text-fg-muted">
                    <span className="line-clamp-1">{c.description || '—'}</span>
                  </TableCell>
                  <TableCell className="text-[12.5px] text-fg-muted">
                    {c.vendor_emphasis ? 'Yes' : '—'}
                  </TableCell>
                  <TableCell>
                    <StatusToggle
                      active={active}
                      pending={togglingThis}
                      onToggle={() => toggle.mutate(c.id)}
                    />
                  </TableCell>
                  <TableCell className="pr-4 text-end">
                    <RowIcon icon={Pencil} label="Edit" onClick={() => onEdit(c)} />
                  </TableCell>
                </TableRow>
              );
            })}
        </TableBody>
      </Table>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Payment Method → Pool mapping. Stored as `pm_pool_<paymentModeId>` settings
// keys. The legacy UI mirrors a flat-form save, but our `saveCashFlowSettings`
// wraps in `{ settings: ... }` which the controller also accepts.
// ---------------------------------------------------------------------------

function PaymentMethodMappingCard({
  paymentModes,
  pools,
  currentSettings,
  loading,
}: {
  paymentModes: CashFlowPaymentMode[];
  pools: CashFlowPoolDetailed[];
  currentSettings: CashFlowSettings;
  loading: boolean;
}) {
  const qc = useQueryClient();

  // Local edit state — lifts the persisted mapping into a per-payment-mode
  // dictionary keyed by id, so the Save button can diff vs. the server.
  const initialMap = useMemo(() => {
    const out: Record<number, string> = {};
    for (const pm of paymentModes) {
      const v = currentSettings[`pm_pool_${pm.id}`];
      out[pm.id] = v == null || v === '' ? '' : String(v);
    }
    return out;
  }, [paymentModes, currentSettings]);

  const [draft, setDraft] = useState<Record<number, string>>(initialMap);

  useEffect(() => {
    setDraft(initialMap);
  }, [initialMap]);

  const isDirty = useMemo(() => {
    for (const pm of paymentModes) {
      if ((draft[pm.id] ?? '') !== (initialMap[pm.id] ?? '')) return true;
    }
    return false;
  }, [draft, initialMap, paymentModes]);

  const save = useMutation({
    mutationFn: () => {
      // Send only the keys whose value changed, but always emit empties so
      // unmapping clears the stored value.
      const payload: Record<string, string> = {};
      for (const pm of paymentModes) {
        payload[`pm_pool_${pm.id}`] = draft[pm.id] ?? '';
      }
      return saveCashFlowSettings(payload);
    },
    onSuccess: () => {
      toast.success('Payment method mapping saved.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'settings'] });
    },
    onError: (err) =>
      toast.error((err as ApiError).message || 'Could not save mapping'),
  });

  return (
    <section className="overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-5 py-3">
        <div>
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
            <CreditCard className="size-4 text-fg-muted" /> Payment method → pool mapping
          </h2>
          <p className="mt-0.5 text-[11.5px] text-fg-subtle">
            Map each payment method to the cash pool that should be credited when a patient pays. Unmapped methods
            fall through to the default routing in <span className="font-mono">CashflowHelper</span>.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => save.mutate()}
          disabled={save.isPending || loading || !isDirty}
        >
          {save.isPending && <Spinner />} Save mapping
        </Button>
      </header>
      <div className="px-5 py-4">
        {loading ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : paymentModes.length === 0 ? (
          <p className="text-[13px] text-fg-muted">No active payment methods configured.</p>
        ) : (
          <div className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
            {paymentModes.map((pm) => (
              <label
                key={pm.id}
                className="flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-surface/40"
              >
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">
                  {pm.name}
                </span>
                <select
                  value={draft[pm.id] ?? ''}
                  onChange={(e) => setDraft((d) => ({ ...d, [pm.id]: e.target.value }))}
                  className="h-8 w-44 rounded-md bg-elevated px-2 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                >
                  <option value="">— Not mapped —</option>
                  {pools.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Advance-Eligible Staff. Lists every active non-patient user with a per-row
// toggle. The mutation flips the flag on the server, then refetches so the
// list shows the persisted truth.
// ---------------------------------------------------------------------------

function EligibleStaffCard() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');

  const query = useQuery({
    queryKey: ['cashflow', 'eligible-staff'],
    queryFn: ({ signal }) => fetchEligibleStaff(signal),
  });

  const mutate = useMutation({
    mutationFn: ({ id, eligible }: { id: number; eligible: boolean }) =>
      toggleStaffEligibility(id, eligible),
    onMutate: async ({ id, eligible }) => {
      // Optimistic flip — keeps the toggle responsive even on slow links.
      await qc.cancelQueries({ queryKey: ['cashflow', 'eligible-staff'] });
      const previous = qc.getQueryData<EligibleStaffMember[]>(['cashflow', 'eligible-staff']);
      if (previous) {
        qc.setQueryData<EligibleStaffMember[]>(
          ['cashflow', 'eligible-staff'],
          previous.map((s) => (s.id === id ? { ...s, is_advance_eligible: eligible } : s)),
        );
      }
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(['cashflow', 'eligible-staff'], ctx.previous);
      toast.error((err as ApiError).message || 'Could not update eligibility');
    },
    onSuccess: () => {
      toast.success('Eligibility updated.');
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['cashflow', 'eligible-staff'] });
      // The expense form's "Paid from" dropdown sources its staff list from
      // `expense-form-data`. When eligibility flips, the form must refresh
      // so newly-eligible (or newly-ineligible) staff appear correctly.
      qc.invalidateQueries({ queryKey: ['cashflow', 'expense-form-data'] });
    },
  });

  const rows = query.data ?? [];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        (r.email ?? '').toLowerCase().includes(q),
    );
  }, [rows, search]);

  const eligibleCount = useMemo(() => rows.filter((r) => !!r.is_advance_eligible).length, [rows]);

  return (
    <section className="overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-5 py-3">
        <div>
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
            <UserCheck className="size-4 text-fg-muted" /> Advance-eligible staff
            <span className="text-[12px] font-normal text-fg-subtle">
              {eligibleCount} of {rows.length} eligible
            </span>
          </h2>
          <p className="mt-0.5 text-[11.5px] text-fg-subtle">
            Only eligible users appear in the staff-advance dropdown. Patient-type users are excluded automatically.
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or email…"
            aria-label="Search staff"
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
      </header>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-hairline">
            <TableHead className="w-[36%] pl-5">Name</TableHead>
            <TableHead className="w-[44%]">Email</TableHead>
            <TableHead className="w-[20%] pr-4 text-end">Eligible</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {query.isLoading &&
            Array.from({ length: 5 }).map((_, i) => (
              <TableRow key={`stf-sk-${i}`}>
                <TableCell className="py-2.5 pl-5"><Skeleton className="h-4 w-44" /></TableCell>
                <TableCell><Skeleton className="h-4 w-56" /></TableCell>
                <TableCell className="text-end"><Skeleton className="ml-auto h-5 w-12 rounded-full" /></TableCell>
              </TableRow>
            ))}
          {!query.isLoading && filtered.length === 0 && (
            <TableRow>
              <TableCell colSpan={3} className="py-8 text-center text-[13px] text-fg-muted">
                {search ? `No staff matches "${search}".` : 'No staff to show.'}
              </TableCell>
            </TableRow>
          )}
          {!query.isLoading &&
            filtered.map((s) => {
              const eligible = !!s.is_advance_eligible;
              const pending =
                mutate.isPending && (mutate.variables as { id: number } | undefined)?.id === s.id;
              return (
                <TableRow key={s.id} className="group">
                  <TableCell className="py-2.5 pl-5">
                    <div className="flex items-center gap-2">
                      <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-cyan/10 text-[10px] font-semibold uppercase text-accent-cyan">
                        {initialsOf(s.name)}
                      </div>
                      <span className="truncate text-[13px] font-medium text-fg">{s.name}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-[12.5px] text-fg-muted">
                    {s.email || '—'}
                  </TableCell>
                  <TableCell className="pr-4 text-end">
                    <StatusToggle
                      active={eligible}
                      pending={pending}
                      onToggle={() => mutate.mutate({ id: s.id, eligible: !eligible })}
                      label={`Toggle eligibility for ${s.name}`}
                    />
                  </TableCell>
                </TableRow>
              );
            })}
        </TableBody>
      </Table>
      {query.error && (
        <ErrorBox className="rounded-none border-t border-hairline">
          Couldn't load staff: {(query.error as Error).message}
        </ErrorBox>
      )}
    </section>
  );
}

function initialsOf(name: string | null | undefined): string {
  if (!name) return 'U';
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'U'
  );
}

// ---------------------------------------------------------------------------
// Confirmation dialogs.
// ---------------------------------------------------------------------------

function ResetModuleDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState('');
  const valid = confirm === 'RESET';

  useEffect(() => {
    if (!open) setConfirm('');
  }, [open]);

  const mut = useMutation({
    mutationFn: () => resetCashFlowModule('RESET'),
    onSuccess: () => {
      toast.success('Cash-flow module reset. All transaction data cleared.');
      onClose();
      qc.invalidateQueries({ queryKey: ['cashflow'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not reset module'),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !mut.isPending && onClose()}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={AlertTriangle}
          tone="danger"
          title="Reset the cash-flow module?"
          description="This deletes every payment, transfer, vendor transaction, and staff advance. Pool balances revert to their opening values. Allowed only before the first period lock."
        />
        <div className="px-5 py-4 space-y-2">
          <label className="block text-[11.5px] font-medium text-fg-muted" htmlFor="cashflow-reset-confirm">
            Type <span className="font-mono text-fg">RESET</span> to confirm
          </label>
          <Input
            id="cashflow-reset-confirm"
            autoFocus
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="RESET"
          />
        </div>
        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={mut.isPending}>
            Cancel
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={() => mut.mutate()}
            disabled={!valid || mut.isPending}
          >
            {mut.isPending && <Spinner />} Reset module
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Tiny helpers.
// ---------------------------------------------------------------------------

function RowIcon({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof Pencil;
  label: string;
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
        'hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
      )}
    >
      <Icon className="size-3.5" />
    </button>
  );
}

function formatPoolType(t: CashFlowPoolDetailed['type']): string {
  switch (t) {
    case 'branch_cash':
      return 'Branch cash';
    case 'head_office_cash':
      return 'Head office';
    case 'bank_account':
      return 'Bank account';
    default:
      return t;
  }
}

function stringSetting(v: string | number | null | undefined): string | null {
  if (v == null) return null;
  return String(v);
}

function numberSetting(v: string | number | null | undefined, fallback: number): number {
  if (v == null || v === '') return fallback;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

// ---------------------------------------------------------------------------
// Period locks card — admin view of every locked month/year. Lock + unlock
// surfaces from here. Was previously surfaced as just a `has_period_locks`
// boolean badge on the page header (Plan A Phase 1).
// ---------------------------------------------------------------------------

function PeriodLockManagerCard({
  onLock,
  onUnlock,
}: {
  onLock: () => void;
  onUnlock: (lock: PeriodLock) => void;
}) {
  const locks = useQuery({
    queryKey: ['cashflow', 'period-locks'],
    queryFn: ({ signal }) => fetchPeriodLocks(signal),
    staleTime: 30_000,
  });

  const rows = locks.data ?? [];
  const activeLocks = rows.filter((l) => !l.unlocked_at);
  const historyLocks = rows.filter((l) => !!l.unlocked_at);

  return (
    <section className="overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-5 py-3">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <Lock className="size-4 text-fg-muted" /> Period locks
          <span className="text-[12px] font-normal text-fg-subtle">
            {activeLocks.length} active
          </span>
        </h2>
        <Button size="sm" onClick={onLock}>
          <Plus className="size-3.5" /> Lock a period
        </Button>
      </header>

      {locks.isLoading && (
        <div className="space-y-2 px-5 py-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      )}

      {locks.error && (
        <ErrorBox className="rounded-none border-t border-hairline">
          Couldn't load period locks: {(locks.error as Error).message}
        </ErrorBox>
      )}

      {!locks.isLoading && rows.length === 0 && (
        <div className="px-5 py-8 text-center text-[13px] text-fg-muted">
          No period locks yet. Locking a month blocks backdated writes against it.
        </div>
      )}

      {!locks.isLoading && rows.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="pl-5">Period</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Locked by</TableHead>
              <TableHead>Locked at</TableHead>
              <TableHead className="pr-5 text-end">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...activeLocks, ...historyLocks].map((lock) => {
              const isActive = !lock.unlocked_at;
              return (
                <TableRow key={lock.id}>
                  <TableCell className="pl-5 text-[13px] font-medium text-fg">
                    {MONTH_NAMES[lock.month - 1]} {lock.year}
                  </TableCell>
                  <TableCell>
                    {isActive ? (
                      <Badge variant="warning" dot>Locked</Badge>
                    ) : (
                      <Badge variant="neutral" dot title={lock.unlock_reason ?? undefined}>
                        Unlocked
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-[12.5px] text-fg-muted">
                    {lock.lockedByUser?.name ?? '—'}
                  </TableCell>
                  <TableCell className="text-[12.5px] text-fg-muted nums-tabular">
                    <DateTimeCell value={lock.created_at} dateOnly />
                  </TableCell>
                  <TableCell className="pr-5 text-end">
                    {isActive ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-warning hover:text-warning"
                        onClick={() => onUnlock(lock)}
                      >
                        <Unlock className="size-3.5" /> Unlock
                      </Button>
                    ) : (
                      <span className="text-[11.5px] text-fg-subtle">
                        Reason: {lock.unlock_reason ?? '—'}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Audit log viewer (Plan A Phase 2) — paginated, filtered timeline of every
// cashflow write. Per-entity audit dialogs (on Expenses/Vendors/etc) cover
// single-row history; this card is the cross-entity admin view.
// ---------------------------------------------------------------------------

// Mirror the backend's full vocabulary, not a subset — the viewer must be
// able to filter to the rows the cashflow module actually writes. Source
// of truth: app/Models/CashFlow/CashflowAuditLog.php (ENTITY_* / ACTION_*
// consts) plus the ad-hoc entity_type='user' written by the eligibility
// toggle (CashFlowSettingsController::toggleStaffEligibility). The server
// applies whatever value is passed with no whitelist, so an omitted option
// here is the *only* thing that hides those entries. Keep in lockstep.
const AUDIT_ENTITY_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'All entities' },
  { value: 'expense', label: 'Expense' },
  { value: 'transfer', label: 'Transfer' },
  { value: 'vendor', label: 'Vendor' },
  { value: 'vendor_transaction', label: 'Vendor transaction' },
  { value: 'vendor_request', label: 'Vendor request' },
  { value: 'category', label: 'Category' },
  { value: 'category_request', label: 'Category request' },
  { value: 'staff_advance', label: 'Staff advance' },
  { value: 'staff_return', label: 'Staff return' },
  { value: 'staff_transfer', label: 'Staff transfer' },
  { value: 'period_lock', label: 'Period lock' },
  { value: 'cash_pool', label: 'Cash pool' },
  { value: 'setting', label: 'Setting' },
  { value: 'user', label: 'Staff eligibility' },
  { value: 'module', label: 'Module' },
];

const AUDIT_ACTION_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'All actions' },
  { value: 'created', label: 'Created' },
  { value: 'auto_created', label: 'Auto-created' },
  { value: 'updated', label: 'Updated' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'voided', label: 'Voided' },
  { value: 'deleted', label: 'Deleted' },
  { value: 'deactivated', label: 'Deactivated' },
  { value: 'resubmitted', label: 'Resubmitted' },
  { value: 'unflagged', label: 'Unflagged' },
  { value: 'locked', label: 'Locked' },
  { value: 'unlocked', label: 'Unlocked' },
  { value: 'reset', label: 'Reset' },
];

const AUDIT_PAGE_SIZE = 25;

// Reuse the filter option lists as the value→label source so the table and
// the dropdowns can never drift apart. Unknown values fall back to a
// humanised form ("staff_transfer" → "Staff transfer").
const AUDIT_ENTITY_LABELS: Record<string, string> = Object.fromEntries(
  AUDIT_ENTITY_OPTIONS.filter((o) => o.value).map((o) => [o.value, o.label]),
);
const AUDIT_ACTION_LABELS: Record<string, string> = Object.fromEntries(
  AUDIT_ACTION_OPTIONS.filter((o) => o.value).map((o) => [o.value, o.label]),
);

function titleCase(s: string): string {
  return s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

function auditEntityLabel(type: string): string {
  return AUDIT_ENTITY_LABELS[type] ?? titleCase(type);
}

// Map every backend action to a semantic tone so the timeline reads at a
// glance: additions/approvals green, removals/rejections red, state
// transitions amber, plain edits neutral.
const AUDIT_ACTION_VARIANT: Record<
  string,
  'success' | 'danger' | 'warning' | 'neutral'
> = {
  created: 'success',
  auto_created: 'success',
  approved: 'success',
  unlocked: 'success',
  unflagged: 'success',
  deleted: 'danger',
  deactivated: 'danger',
  voided: 'danger',
  rejected: 'danger',
  reset: 'danger',
  locked: 'warning',
  resubmitted: 'warning',
  updated: 'neutral',
};

function isAuditRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// Render any captured value compactly without ever throwing on odd JSON.
function formatAuditValue(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number' || typeof v === 'string') {
    const s = String(v);
    return s.length > 80 ? `${s.slice(0, 80)}…` : s;
  }
  try {
    const s = JSON.stringify(v);
    return s.length > 80 ? `${s.slice(0, 80)}…` : s;
  } catch {
    return String(v);
  }
}

type AuditChange = { field: string; from: string; to: string };

// Diff old→new. Both may be null (create/delete), scalars, or full
// snapshots — only surface keys that actually changed.
function auditChanges(oldValues: unknown, newValues: unknown): AuditChange[] {
  const oldRec = isAuditRecord(oldValues) ? oldValues : {};
  const newRec = isAuditRecord(newValues) ? newValues : {};
  const keys = Array.from(
    new Set([...Object.keys(oldRec), ...Object.keys(newRec)]),
  );
  const changes: AuditChange[] = [];
  for (const k of keys) {
    const from = formatAuditValue(oldRec[k]);
    const to = formatAuditValue(newRec[k]);
    if (from !== to) changes.push({ field: k, from, to });
  }
  return changes;
}

function AuditLogViewerCard() {
  const [entityType, setEntityType] = useState('');
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);

  // Reset to page 1 when filters change.
  useEffect(() => {
    setPage(1);
  }, [entityType, action]);

  const logs = useQuery({
    queryKey: ['cashflow', 'audit-logs', entityType, action, page] as const,
    queryFn: ({ signal }) =>
      fetchCashflowAuditLogs(
        { entity_type: entityType || undefined, action: action || undefined },
        page,
        AUDIT_PAGE_SIZE,
        signal,
      ),
    staleTime: 30_000,
  });

  const rows = logs.data?.data ?? [];
  const meta = logs.data?.meta;

  return (
    <section className="overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-5 py-3">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <History className="size-4 text-fg-muted" /> Audit log
          {meta && (
            <span className="text-[12px] font-normal text-fg-subtle">
              {meta.total} {meta.total === 1 ? 'entry' : 'entries'}
            </span>
          )}
        </h2>
        <div className="flex items-center gap-1.5">
          <Select
            value={entityType}
            onChange={(e) => setEntityType(e.target.value)}
            aria-label="Filter by entity"
            className="w-[160px]"
          >
            {AUDIT_ENTITY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </Select>
          <Select
            value={action}
            onChange={(e) => setAction(e.target.value)}
            aria-label="Filter by action"
            className="w-[140px]"
          >
            {AUDIT_ACTION_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </Select>
        </div>
      </header>

      {logs.isLoading && (
        <div className="space-y-2 px-5 py-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      )}

      {logs.error && (
        <ErrorBox className="rounded-none border-t border-hairline">
          Couldn't load audit log: {(logs.error as Error).message}
        </ErrorBox>
      )}

      {!logs.isLoading && rows.length === 0 && !logs.error && (
        <div className="px-5 py-8 text-center text-[13px] text-fg-muted">
          No audit entries match the current filters.
        </div>
      )}

      {!logs.isLoading && rows.length > 0 && (
        <>
          <Table>
            <TableHeader>
              <TableRow className="border-b border-hairline">
                <TableHead className="pl-5">When</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Entity</TableHead>
                <TableHead>By</TableHead>
                <TableHead className="pr-5">Reason</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((entry) => (
                <AuditLogRow key={entry.id} entry={entry} />
              ))}
            </TableBody>
          </Table>
          {meta && meta.last_page > 1 && (
            <footer className="flex items-center justify-between border-t border-hairline px-5 py-2.5 text-[12.5px] text-fg-muted">
              <span>
                Page {meta.current_page} of {meta.last_page}
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={meta.current_page <= 1 || logs.isFetching}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={meta.current_page >= meta.last_page || logs.isFetching}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </footer>
          )}
        </>
      )}
    </section>
  );
}

function AuditLogRow({ entry }: { entry: CashflowAuditEntry }) {
  const [open, setOpen] = useState(false);
  const changes = useMemo(
    () => auditChanges(entry.old_values, entry.new_values),
    [entry.old_values, entry.new_values],
  );
  const expandable = changes.length > 0;
  // entity_id 0 is the sentinel for module-wide rows (settings update,
  // module reset) — there's no record to point at, so don't show "#0".
  const hasId = entry.entity_id !== 0;

  return (
    <>
      <TableRow
        className={cn(expandable && 'cursor-pointer')}
        onClick={expandable ? () => setOpen((o) => !o) : undefined}
      >
        <TableCell className="pl-5 text-[12.5px] text-fg-muted whitespace-nowrap">
          <span className="inline-flex items-center gap-1.5">
            {expandable ? (
              <button
                type="button"
                aria-label={open ? 'Hide changes' : 'Show changes'}
                aria-expanded={open}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen((o) => !o);
                }}
                className="text-fg-subtle hover:text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-cyan/40"
              >
                <ChevronRight
                  className={cn('size-3.5 transition-transform', open && 'rotate-90')}
                />
              </button>
            ) : (
              <span className="inline-block size-3.5 shrink-0" aria-hidden />
            )}
            <DateTimeCell value={entry.created_at} inline />
          </span>
        </TableCell>
        <TableCell>
          <Badge variant={AUDIT_ACTION_VARIANT[entry.action] ?? 'neutral'}>
            {AUDIT_ACTION_LABELS[entry.action] ?? titleCase(entry.action)}
          </Badge>
        </TableCell>
        <TableCell className="text-[12.5px] text-fg-muted">
          <span>{auditEntityLabel(entry.entity_type)}</span>
          {hasId && (
            <span className="ml-1 text-fg-subtle">#{entry.entity_id}</span>
          )}
        </TableCell>
        <TableCell className="text-[12.5px] text-fg-muted">
          {entry.user?.name ?? 'system'}
        </TableCell>
        <TableCell className="pr-5 text-[12px] text-fg-muted">
          {entry.reason || <span className="text-fg-subtle">—</span>}
        </TableCell>
      </TableRow>
      {open && expandable && (
        <TableRow className="bg-surface/40">
          <TableCell colSpan={5} className="px-5 py-3 pl-[2.9rem]">
            <dl className="grid gap-1.5 text-[12px]">
              {changes.map((c) => (
                <div
                  key={c.field}
                  className="flex flex-wrap items-baseline gap-x-2"
                >
                  <dt className="min-w-[9rem] font-medium text-fg">
                    {titleCase(c.field)}
                  </dt>
                  <dd className="text-fg-muted">
                    <span className="text-fg-subtle line-through">{c.from}</span>
                    <span className="mx-1.5 text-fg-subtle">→</span>
                    <span className="text-fg">{c.to}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Pending-requests card (Plan A Phase 3) — admin review surface for vendor
// and category suggestions that non-admin users submitted via the inline
// links on the expense form. Approve/dismiss buttons hit the existing
// backend endpoints; SPA invalidates the relevant dropdowns so freshly
// approved entries appear immediately.
// ---------------------------------------------------------------------------

function PendingRequestsCard() {
  const qc = useQueryClient();
  const { has } = usePermissions();
  // Backend gates approve/dismiss on these slugs — hide the buttons for users
  // who'd just get a 403 on click. We still render the rows so admins without
  // manage rights can see what's pending and ask the right person to act.
  const canManageVendors = has('cashflow.vendor.manage');
  const canManageCategories = has('cashflow.category.manage');

  const vendorRequests = useQuery({
    queryKey: ['cashflow', 'vendor-requests', 'pending'] as const,
    queryFn: ({ signal }) => fetchVendorRequests('pending', signal),
    staleTime: 30_000,
  });

  const categorySuggestions = useQuery({
    queryKey: ['cashflow', 'category-requests', 'pending'] as const,
    queryFn: ({ signal }) => fetchCategorySuggestions('pending', signal),
    staleTime: 30_000,
  });

  const vendorRows = vendorRequests.data?.data ?? [];
  const categoryRows = categorySuggestions.data?.data ?? [];
  const pendingTotal = vendorRows.length + categoryRows.length;

  // Dismissal goes through ReasonPromptDialog so the admin's reason lands
  // in `admin_notes` + the audit log (legacy parity — the old Blade
  // prompt()'d for it; the SPA had been sending null). Same required-reason
  // convention as Reject/Void/period-unlock elsewhere in the module.
  const [dismissTarget, setDismissTarget] = useState<
    | { kind: 'vendor'; id: number; name: string }
    | { kind: 'category'; id: number; name: string }
    | null
  >(null);

  const approveVendor = useMutation({
    mutationFn: (id: number) => approveVendorRequest(id),
    onSuccess: () => {
      toast.success('Vendor request approved. New vendor created.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendor-requests'] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendors'] });
      // Expense form's vendor dropdown reads `expense-form-data`; the
      // Vendors page's vendor form reads `vendor-form-data`. Both should
      // refresh so the newly-approved vendor appears in either picker.
      qc.invalidateQueries({ queryKey: ['cashflow', 'expense-form-data'] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'vendor-form-data'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not approve vendor'),
  });

  const approveCategory = useMutation({
    mutationFn: (id: number) => approveCategorySuggestion(id),
    onSuccess: () => {
      toast.success('Category suggestion approved. Category created.');
      qc.invalidateQueries({ queryKey: ['cashflow', 'category-requests'] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'categories'] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'settings'] });
      qc.invalidateQueries({ queryKey: ['cashflow', 'expense-form-data'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not approve category'),
  });

  return (
    <section className="overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-5 py-3">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <Inbox className="size-4 text-fg-muted" /> Pending requests
          <span className="text-[12px] font-normal text-fg-subtle">
            {pendingTotal} waiting
          </span>
        </h2>
      </header>

      {(vendorRequests.isLoading || categorySuggestions.isLoading) && (
        <div className="space-y-2 px-5 py-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      )}

      {(vendorRequests.error || categorySuggestions.error) && (
        <ErrorBox className="rounded-none border-t border-hairline">
          Couldn't load pending requests:{' '}
          {((vendorRequests.error ?? categorySuggestions.error) as Error).message}
        </ErrorBox>
      )}

      {!vendorRequests.isLoading
        && !categorySuggestions.isLoading
        && pendingTotal === 0 && (
        <div className="px-5 py-8 text-center text-[13px] text-fg-muted">
          No pending vendor or category suggestions.
        </div>
      )}

      {pendingTotal > 0 && (
        <div className="divide-y divide-hairline">
          {vendorRows.length > 0 && (
            <section>
              <h3 className="px-5 pt-3 pb-1 text-[11.5px] font-semibold uppercase tracking-wide text-fg-subtle">
                Vendors ({vendorRows.length})
              </h3>
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-hairline">
                    <TableHead className="pl-5">Name</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>Submitted by</TableHead>
                    <TableHead className="pr-5 text-end">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {vendorRows.map((req) => (
                    <PendingVendorRow
                      key={req.id}
                      request={req}
                      canManage={canManageVendors}
                      busy={approveVendor.isPending}
                      onApprove={() => approveVendor.mutate(req.id)}
                      onDismiss={() =>
                        setDismissTarget({ kind: 'vendor', id: req.id, name: req.name })
                      }
                    />
                  ))}
                </TableBody>
              </Table>
            </section>
          )}
          {categoryRows.length > 0 && (
            <section>
              <h3 className="px-5 pt-3 pb-1 text-[11.5px] font-semibold uppercase tracking-wide text-fg-subtle">
                Categories ({categoryRows.length})
              </h3>
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-hairline">
                    <TableHead className="pl-5">Name</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead>Submitted by</TableHead>
                    <TableHead className="pr-5 text-end">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {categoryRows.map((suggestion) => (
                    <PendingCategoryRow
                      key={suggestion.id}
                      suggestion={suggestion}
                      canManage={canManageCategories}
                      busy={approveCategory.isPending}
                      onApprove={() => approveCategory.mutate(suggestion.id)}
                      onDismiss={() =>
                        setDismissTarget({
                          kind: 'category',
                          id: suggestion.id,
                          name: suggestion.name,
                        })
                      }
                    />
                  ))}
                </TableBody>
              </Table>
            </section>
          )}
        </div>
      )}

      {dismissTarget && (
        <ReasonPromptDialog
          open
          onClose={() => setDismissTarget(null)}
          icon={XCircle}
          title={`Dismiss "${dismissTarget.name}"?`}
          description={
            dismissTarget.kind === 'vendor'
              ? 'The vendor request is rejected and no vendor is created. The reason is saved to the request and the audit log.'
              : 'The category suggestion is rejected and no category is created. The reason is saved to the request and the audit log.'
          }
          mutate={(reason) =>
            dismissTarget.kind === 'vendor'
              ? dismissVendorRequest(dismissTarget.id, reason)
              : dismissCategorySuggestion(dismissTarget.id, reason)
          }
          successMessage={
            dismissTarget.kind === 'vendor'
              ? 'Vendor request dismissed.'
              : 'Category suggestion dismissed.'
          }
          invalidateKey={
            dismissTarget.kind === 'vendor'
              ? [['cashflow', 'vendor-requests']]
              : [['cashflow', 'category-requests']]
          }
          submitLabel="Dismiss"
          submitVariant="danger"
          reasonLabel="Reason for dismissal"
          reasonPlaceholder="e.g. Duplicate of an existing entry; not a legitimate request."
        />
      )}
    </section>
  );
}

function PendingVendorRow({
  request,
  canManage,
  busy,
  onApprove,
  onDismiss,
}: {
  request: VendorRequest;
  canManage: boolean;
  busy: boolean;
  onApprove: () => void;
  onDismiss: () => void;
}) {
  return (
    <TableRow>
      <TableCell className="pl-5 text-[13px] font-medium text-fg">{request.name}</TableCell>
      <TableCell className="text-[12.5px] text-fg-muted">
        <div>{request.contact_person ?? '—'}</div>
        {request.phone && <div className="text-fg-subtle">{request.phone}</div>}
      </TableCell>
      <TableCell className="text-[12.5px] text-fg-muted">
        {request.requester?.name ?? '—'}
      </TableCell>
      <TableCell className="pr-5 text-end">
        {canManage ? (
          <div className="inline-flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="text-success hover:text-success"
              disabled={busy}
              onClick={onApprove}
              title="Approve and create the vendor"
            >
              <CheckCircle2 className="size-3.5" /> Approve
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-danger hover:text-danger"
              disabled={busy}
              onClick={onDismiss}
              title="Dismiss this request"
            >
              <XCircle className="size-3.5" /> Dismiss
            </Button>
          </div>
        ) : (
          <span className="text-[11.5px] text-fg-subtle">
            Needs vendor-manage permission
          </span>
        )}
      </TableCell>
    </TableRow>
  );
}

function PendingCategoryRow({
  suggestion,
  canManage,
  busy,
  onApprove,
  onDismiss,
}: {
  suggestion: CategorySuggestion;
  canManage: boolean;
  busy: boolean;
  onApprove: () => void;
  onDismiss: () => void;
}) {
  return (
    <TableRow>
      <TableCell className="pl-5 text-[13px] font-medium text-fg">{suggestion.name}</TableCell>
      <TableCell className="text-[12.5px] text-fg-muted">
        {suggestion.description || <span className="text-fg-subtle">—</span>}
      </TableCell>
      <TableCell className="text-[12.5px] text-fg-muted">
        {suggestion.requester?.name ?? '—'}
      </TableCell>
      <TableCell className="pr-5 text-end">
        {canManage ? (
          <div className="inline-flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="text-success hover:text-success"
              disabled={busy}
              onClick={onApprove}
              title="Approve and create the category"
            >
              <CheckCircle2 className="size-3.5" /> Approve
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-danger hover:text-danger"
              disabled={busy}
              onClick={onDismiss}
              title="Dismiss this suggestion"
            >
              <XCircle className="size-3.5" /> Dismiss
            </Button>
          </div>
        ) : (
          <span className="text-[11.5px] text-fg-subtle">
            Needs category-manage permission
          </span>
        )}
      </TableCell>
    </TableRow>
  );
}
