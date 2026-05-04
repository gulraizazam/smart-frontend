import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Check, Loader2, Search, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { toast } from '@/lib/toast';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import {
  Dialog,
  DialogContent,
  DialogHero,
} from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import type {
  BulkAllocateLeaveBalancePayload,
  LeaveBalanceMatrix,
} from './leave-balance-types';
import type { LeaveTypeRow } from './leave-type-entity-types';

/**
 * Bulk-allocate a single leave type × allocation to many employees at once.
 *
 *   POST /api/hr/leave-balances/bulk-allocate
 *     { user_ids[] (1..500), leave_type_id, allocated, fiscal_year }
 *
 * Server upserts — safe to re-run. Existing balances at the same key get
 * overwritten in place.
 */
const schema = z.object({
  leave_type_id: z.string().min(1, 'Pick a leave type'),
  allocated: z
    .string()
    .min(1, 'Days is required')
    .refine((v) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 && n <= 365;
    }, 'Days must be between 0 and 365'),
  fiscal_year: z
    .string()
    .regex(/^\d{4}-\d{2}$/, 'Format: 2025-26'),
});

type Values = z.infer<typeof schema>;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fiscalYear: string;
}

export function LeaveBalanceBulkAllocateDialog({ open, onOpenChange, fiscalYear }: Props) {
  const matrix = useQuery({
    queryKey: ['hr-leave-balances', 'matrix', fiscalYear],
    queryFn: () =>
      api.get<LeaveBalanceMatrix>(
        `/api/hr/leave-balances/matrix?fiscal_year=${encodeURIComponent(fiscalYear)}`,
      ),
    enabled: open,
    staleTime: 30_000,
  });

  const leaveTypesQuery = useQuery({
    queryKey: ['hr-leave-types', 'list'],
    queryFn: () => api.get<LeaveTypeRow[]>('/api/hr/leave-types'),
    enabled: open,
    staleTime: 60_000,
  });

  const employees = useMemo(
    () => matrix.data?.rows ?? [],
    [matrix.data],
  );
  const leaveTypeOptions = useMemo(
    () => (leaveTypesQuery.data ?? []).filter((t) => t.active),
    [leaveTypesQuery.data],
  );

  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const [filter, setFilter] = useState('');

  const filteredEmployees = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter((e) => e.user_name.toLowerCase().includes(q));
  }, [filter, employees]);

  const allFilteredSelected =
    filteredEmployees.length > 0 &&
    filteredEmployees.every((e) => selectedIds.has(e.user_id));

  const toggleAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filteredEmployees.forEach((e) => next.delete(e.user_id));
      } else {
        filteredEmployees.forEach((e) => next.add(e.user_id));
      }
      return next;
    });
  };

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    // zod's default() on optional/union gives cross-generic noise in RHF;
    // casting here keeps the resolver happy without changing runtime.
    resolver: zodResolver(schema) as unknown as import('react-hook-form').Resolver<Values>,
    defaultValues: { leave_type_id: '', allocated: '', fiscal_year: fiscalYear },
  });

  useEffect(() => {
    if (!open) return;
    reset({ leave_type_id: '', allocated: '', fiscal_year: fiscalYear });
    setSelectedIds(new Set());
    setFilter('');
  }, [open, fiscalYear, reset]);

  const submit = useFormDialogMutation<{ allocated_count: number }, Values, Values>({
    mutationFn: (values) => {
      const body: BulkAllocateLeaveBalancePayload = {
        user_ids: Array.from(selectedIds),
        leave_type_id: Number(values.leave_type_id),
        allocated: Number(values.allocated),
        fiscal_year: values.fiscal_year,
      };
      return api.post<{ allocated_count: number }>('/api/hr/leave-balances/bulk-allocate', body);
    },
    invalidateKeys: [['hr-leave-balances']],
    // Custom message uses the server-reported count, so set it dynamically below.
    successMessage: null,
    errorFallback: 'Could not bulk-allocate',
    setError,
    onClose: () => onOpenChange(false),
    onSuccessExtra: (data) => {
      const n = (data as { allocated_count?: number } | null)?.allocated_count ?? selectedIds.size;
      toast.success(`Allocated to ${n} employee${n === 1 ? '' : 's'}`);
    },
  });

  const onSubmit = (values: Values) => {
    if (selectedIds.size === 0) {
      toast.error('Pick at least one employee');
      return;
    }
    if (selectedIds.size > 500) {
      toast.error('Maximum 500 employees per bulk allocation');
      return;
    }
    submit.mutate(values);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !submit.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={Users}
          title="Bulk allocate"
          description="Apply the same leave-type allocation to many employees in one go. Existing balances at the same key are overwritten."
        />

        <form onSubmit={handleSubmit(onSubmit)} className="max-h-[70vh] overflow-y-auto px-5 py-4 space-y-3" noValidate>
          <div className="grid grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-2">
            <FormField label="Leave type" required error={errors.leave_type_id?.message}>
              <Select {...register('leave_type_id')} className="h-9" disabled={leaveTypesQuery.isLoading}>
                <option value="">Select a leave type</option>
                {leaveTypeOptions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Days allocated" required error={errors.allocated?.message}>
              <Input
                {...register('allocated')}
                type="number"
                step="0.5"
                min={0}
                max={365}
                className="h-9 nums-tabular"
              />
            </FormField>
            <FormField label="Fiscal year" required error={errors.fiscal_year?.message} className="sm:col-span-2">
              <Input {...register('fiscal_year')} className="h-9 nums-tabular" />
            </FormField>
          </div>

          {/* Employee picker */}
          <div className="rounded-lg ring-1 ring-inset ring-hairline overflow-hidden">
            <div className="flex items-center gap-2 border-b border-hairline bg-surface/50 px-3 py-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
                <input
                  type="search"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Filter employees…"
                  className="h-7 w-full rounded-md bg-elevated pl-7 pr-2 text-[12.5px] text-fg ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                />
              </div>
              <button
                type="button"
                onClick={toggleAllFiltered}
                disabled={filteredEmployees.length === 0}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-fg-muted hover:bg-elevated hover:text-fg disabled:opacity-50"
              >
                {allFilteredSelected ? 'Unselect all' : 'Select all'}
              </button>
              <span className="text-[11.5px] text-fg-subtle nums-tabular">
                {selectedIds.size} / {employees.length}
              </span>
            </div>

            <div className="max-h-[260px] overflow-y-auto">
              {matrix.isLoading ? (
                <div className="flex items-center justify-center py-8 text-fg-muted text-[12.5px]">
                  <Loader2 className="size-4 animate-spin mr-2" /> Loading employees…
                </div>
              ) : filteredEmployees.length === 0 ? (
                <div className="py-8 text-center text-[12.5px] text-fg-muted">
                  No employees match.
                </div>
              ) : (
                <ul className="divide-y divide-hairline/70">
                  {filteredEmployees.map((e) => {
                    const checked = selectedIds.has(e.user_id);
                    return (
                      <li key={e.user_id}>
                        <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-surface">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(ev) => {
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (ev.target.checked) next.add(e.user_id);
                                else next.delete(e.user_id);
                                return next;
                              });
                            }}
                            className="size-3.5 rounded accent-accent-cyan"
                          />
                          <span className="truncate text-[13px] text-fg">{e.user_name}</span>
                          {checked && <Check className="ml-auto size-3 text-accent-cyan" />}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </form>

        <FormDialogFooter
          isSubmitting={submit.isPending}
          isDirty={isDirty}
          submitDisabled={selectedIds.size === 0}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit(onSubmit)}
          submitLabel={`Allocate to ${selectedIds.size} employee${selectedIds.size === 1 ? '' : 's'}`}
        />
      </DialogContent>
    </Dialog>
  );
}
