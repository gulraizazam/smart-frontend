import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertTriangle,
  Calculator,
  CreditCard,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Tags,
  Trash2,
  TriangleAlert,
  UserCheck,
  Wallet,
  ToggleLeft,
  X,
} from 'lucide-react';
import { ApiError } from '@/lib/api';
import {
  type CashFlowCategory,
  type CashFlowPaymentMode,
  type CashFlowPoolDetailed,
  type CashFlowSettings,
  type CashFlowSettingsData,
  type EligibleStaffMember,
  deleteCashFlowPool,
  fetchCashFlowSettings,
  fetchEligibleStaff,
  initializeBranchPools,
  recalculateCashFlowPools,
  resetCashFlowModule,
  saveCashFlowSettings,
  toggleCashFlowCategory,
  toggleStaffEligibility,
} from '@/lib/cashflow-api';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { ErrorBox } from '@/components/ui/error-box';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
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
import { CategoryFormDialog } from '@/components/cashflow/category-form-dialog';
import { PoolFormDialog } from '@/components/cashflow/pool-form-dialog';

type DialogState =
  | { kind: 'closed' }
  | { kind: 'pool-create' }
  | { kind: 'pool-edit'; pool: CashFlowPoolDetailed }
  | { kind: 'pool-delete'; pool: CashFlowPoolDetailed }
  | { kind: 'category-create' }
  | { kind: 'category-edit'; category: CashFlowCategory }
  | { kind: 'reset' };

export default function CashFlowSettingsPage() {
  const { has } = usePermissions();
  const canManage = has('cashflow_settings');

  const settings = useQuery({
    queryKey: ['cashflow', 'settings'],
    queryFn: ({ signal }) => fetchCashFlowSettings(signal),
    enabled: canManage,
  });

  const [dialog, setDialog] = useState<DialogState>({ kind: 'closed' });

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
    <div className="mx-auto max-w-[1400px] space-y-4 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight">Cash Flow Settings</h1>
          {settings.data?.has_period_locks && (
            <Badge variant="warning">
              Period locked
            </Badge>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {!settings.data?.has_period_locks && (
            <Button
              variant="ghost"
              size="sm"
              className="text-danger hover:text-danger"
              onClick={() => setDialog({ kind: 'reset' })}
            >
              <TriangleAlert className="size-3.5" /> Reset module
            </Button>
          )}
        </div>
      </div>

      {settings.error && (
        <ErrorBox>Couldn't load settings: {(settings.error as Error).message}</ErrorBox>
      )}

      <GeneralSettingsCard data={settings.data} loading={settings.isLoading} />

      <PoolsCard
        pools={settings.data?.pools ?? []}
        loading={settings.isLoading}
        hasLocks={settings.data?.has_period_locks ?? false}
        onAdd={() => setDialog({ kind: 'pool-create' })}
        onEdit={(p) => setDialog({ kind: 'pool-edit', pool: p })}
        onDelete={(p) => setDialog({ kind: 'pool-delete', pool: p })}
      />

      <CategoriesCard
        categories={settings.data?.categories ?? []}
        loading={settings.isLoading}
        onAdd={() => setDialog({ kind: 'category-create' })}
        onEdit={(c) => setDialog({ kind: 'category-edit', category: c })}
      />

      <PaymentMethodMappingCard
        paymentModes={settings.data?.payment_modes ?? []}
        pools={settings.data?.pools ?? []}
        currentSettings={settings.data?.settings ?? {}}
        loading={settings.isLoading}
      />

      <EligibleStaffCard />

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
      <DeletePoolDialog
        pool={dialog.kind === 'pool-delete' ? dialog.pool : null}
        onClose={() => setDialog({ kind: 'closed' })}
      />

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

// ---------------------------------------------------------------------------
// General settings — the eight scalar knobs that drive expense flagging,
// digest cadence, and approval thresholds.
// ---------------------------------------------------------------------------

const settingsSchema = z.object({
  go_live_date: z.string().trim().min(1, 'Go-live date is required'),
  approval_threshold: z.coerce.number().min(0).default(10000),
  backdate_flag_days: z.coerce.number().int().min(1).max(90).default(7),
  daily_auto_approved_limit: z.coerce.number().min(0).default(50000),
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
      backdate_flag_days: numberSetting(s.backdate_flag_days, 7),
      daily_auto_approved_limit: numberSetting(s.daily_auto_approved_limit, 50000),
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
        backdate_flag_days: v.backdate_flag_days,
        daily_auto_approved_limit: v.daily_auto_approved_limit,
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
    <Card className="overflow-hidden">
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
              description="Expenses above this need admin approval."
            >
              <Input type="number" min="0" step="1" {...register('approval_threshold')} />
            </FormField>
            <FormField
              label="Backdate flag days"
              error={errors.backdate_flag_days?.message}
              description="Expenses backdated beyond this are flagged."
            >
              <Input type="number" min="1" max="90" step="1" {...register('backdate_flag_days')} />
            </FormField>
            <FormField
              label="Daily auto-approved limit (PKR)"
              error={errors.daily_auto_approved_limit?.message}
              description="Daily total before splitting is flagged."
            >
              <Input type="number" min="0" step="1" {...register('daily_auto_approved_limit')} />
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
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Pools card — list + admin actions (initialize, recalculate, edit, delete).
// ---------------------------------------------------------------------------

function PoolsCard({
  pools,
  loading,
  hasLocks,
  onAdd,
  onEdit,
  onDelete,
}: {
  pools: CashFlowPoolDetailed[];
  loading: boolean;
  hasLocks: boolean;
  onAdd: () => void;
  onEdit: (p: CashFlowPoolDetailed) => void;
  onDelete: (p: CashFlowPoolDetailed) => void;
}) {
  const qc = useQueryClient();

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
    <Card className="overflow-hidden">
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
                    <Badge variant={active ? 'success' : 'neutral'} dot>
                      {active ? 'Active' : 'Inactive'}
                    </Badge>
                  </TableCell>
                  <TableCell className="pr-4 text-end">
                    <div className="flex items-center justify-end gap-0.5">
                      <RowIcon icon={Pencil} label="Edit" onClick={() => onEdit(p)} />
                      <RowIcon
                        icon={Trash2}
                        label="Delete"
                        destructive
                        onClick={() => onDelete(p)}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
        </TableBody>
      </Table>
    </Card>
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
    <Card className="overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-5 py-3">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold text-fg">
          <Tags className="size-4 text-fg-muted" /> Expense categories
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
                    <button
                      type="button"
                      onClick={() => toggle.mutate(c.id)}
                      disabled={togglingThis}
                      className="inline-flex items-center gap-1 rounded-full transition-opacity disabled:opacity-60"
                      title={active ? 'Click to deactivate' : 'Click to activate'}
                    >
                      <Badge variant={active ? 'success' : 'neutral'} dot>
                        {active ? 'Active' : 'Inactive'}
                      </Badge>
                      {togglingThis && <Spinner className="size-3" />}
                    </button>
                  </TableCell>
                  <TableCell className="pr-4 text-end">
                    <RowIcon icon={Pencil} label="Edit" onClick={() => onEdit(c)} />
                  </TableCell>
                </TableRow>
              );
            })}
        </TableBody>
      </Table>
    </Card>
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
    <Card className="overflow-hidden">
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
    </Card>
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
    <Card className="overflow-hidden">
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
                    <button
                      type="button"
                      role="switch"
                      aria-checked={eligible}
                      aria-label={`Toggle eligibility for ${s.name}`}
                      disabled={pending}
                      onClick={() => mutate.mutate({ id: s.id, eligible: !eligible })}
                      className={cn(
                        'relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full p-0.5 transition-colors',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-accent-cyan',
                        'disabled:cursor-not-allowed disabled:opacity-50',
                        eligible ? 'bg-success' : 'bg-hairline-strong',
                      )}
                    >
                      <span
                        className={cn(
                          'inline-block size-[18px] rounded-full bg-white shadow-[0_1px_2px_rgb(15_23_42/0.15)] transition-transform',
                          eligible ? 'translate-x-[18px]' : 'translate-x-0',
                        )}
                      />
                    </button>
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
    </Card>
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

function DeletePoolDialog({
  pool,
  onClose,
}: {
  pool: CashFlowPoolDetailed | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const mut = useMutation({
    mutationFn: (id: number) => deleteCashFlowPool(id),
    onSuccess: () => {
      toast.success('Pool deleted.');
      onClose();
      qc.invalidateQueries({ queryKey: ['cashflow', 'settings'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not delete pool'),
  });

  return (
    <Dialog open={!!pool} onOpenChange={(o) => !o && !mut.isPending && onClose()}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        {pool && (
          <>
            <DialogHero
              icon={Trash2}
              tone="danger"
              title="Delete cash pool?"
              description={
                <>
                  <span className="font-medium text-fg">{pool.name}</span> will be removed. If any
                  expense or transfer references this pool, the deletion will be blocked.
                </>
              }
            />
            {mut.error && (
              <div role="alert" className="mx-5 mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
                {(mut.error as ApiError).message}
              </div>
            )}
            <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
              <Button variant="secondary" size="sm" onClick={onClose} disabled={mut.isPending}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => mut.mutate(pool.id)}
                disabled={mut.isPending}
              >
                {mut.isPending && <Spinner />} Delete
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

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
          description="This deletes every expense, transfer, vendor transaction, and staff advance. Pool balances revert to their opening values. Allowed only before the first period lock."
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
  destructive,
}: {
  icon: typeof Pencil | typeof Trash2 | typeof ToggleLeft;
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
