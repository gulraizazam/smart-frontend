import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Wallet } from 'lucide-react';
import {
  createCashFlowPool,
  updateCashFlowPool,
  type CashFlowPoolDetailed,
} from '@/lib/cashflow-api';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import { Dialog, DialogContent, DialogHero } from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';

interface Props {
  mode: 'create' | 'edit';
  pool?: CashFlowPoolDetailed;
  /** True once any period has been locked — opening balance becomes read-only. */
  openingFrozen: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const createSchema = z.object({
  name: z.string().trim().min(1, 'Pool name is required').max(255),
  type: z.enum(['head_office_cash', 'bank_account'], {
    errorMap: () => ({ message: 'Pick a pool type' }),
  }),
  opening_balance: z.coerce.number().min(0, 'Opening balance cannot be negative').default(0),
});

const editSchema = z.object({
  name: z.string().trim().min(1, 'Pool name is required').max(255),
  opening_balance: z.coerce.number().min(0, 'Opening balance cannot be negative').default(0),
  is_active: z.enum(['0', '1']),
});

type CreateValues = z.infer<typeof createSchema>;
type EditValues = z.infer<typeof editSchema>;

export function PoolFormDialog({ mode, pool, openingFrozen, open, onOpenChange }: Props) {
  if (mode === 'edit' && pool) {
    return (
      <EditDialog
        pool={pool}
        openingFrozen={openingFrozen}
        open={open}
        onOpenChange={onOpenChange}
      />
    );
  }
  return <CreateDialog open={open} onOpenChange={onOpenChange} />;
}

function CreateDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<CreateValues>({
    resolver: zodResolver(createSchema),
    defaultValues: { name: '', type: 'head_office_cash', opening_balance: 0 },
  });

  useEffect(() => {
    if (!open) reset();
  }, [open, reset]);

  const mutation = useFormDialogMutation<CashFlowPoolDetailed, CreateValues, CreateValues>({
    mutationFn: (v) =>
      createCashFlowPool({
        name: v.name,
        type: v.type,
        opening_balance: v.opening_balance,
      }),
    invalidateKeys: [['cashflow', 'pools'], ['cashflow', 'settings']],
    successMessage: 'Pool created.',
    errorFallback: 'Could not create pool',
    setError,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHero
          icon={Wallet}
          title="Add cash pool"
          description="Head-office and bank pools live above any single branch. Branch pools auto-create when you add a centre."
        />
        <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3">
          <FormField label="Name" error={errors.name?.message} required>
            <Input {...register('name')} placeholder="e.g. Head Office Cash, HBL Main" />
          </FormField>
          <FormField label="Type" error={errors.type?.message} required>
            <Select {...register('type')}>
              <option value="head_office_cash">Head Office Cash</option>
              <option value="bank_account">Bank Account</option>
            </Select>
          </FormField>
          <FormField
            label="Opening balance"
            error={errors.opening_balance?.message}
            description="Balance on the go-live date. Frozen once the first period is locked."
          >
            <Input type="number" min="0" step="0.01" {...register('opening_balance')} />
          </FormField>
        </form>
        <FormDialogFooter
          mode="create"
          isSubmitting={mutation.isPending}
          isDirty={isDirty}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
        />
      </DialogContent>
    </Dialog>
  );
}

function EditDialog({
  pool,
  openingFrozen,
  open,
  onOpenChange,
}: {
  pool: CashFlowPoolDetailed;
  openingFrozen: boolean;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<EditValues>({
    resolver: zodResolver(editSchema),
    defaultValues: {
      name: pool.name,
      opening_balance: Number(pool.opening_balance ?? 0),
      is_active: pool.is_active ? '1' : '0',
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        name: pool.name,
        opening_balance: Number(pool.opening_balance ?? 0),
        is_active: pool.is_active ? '1' : '0',
      });
    }
  }, [open, pool, reset]);

  const balanceLocked = openingFrozen || Boolean(pool.opening_balance_frozen);

  const mutation = useFormDialogMutation<CashFlowPoolDetailed, EditValues, EditValues>({
    mutationFn: (v) => {
      const payload: Parameters<typeof updateCashFlowPool>[1] = {
        name: v.name,
        is_active: v.is_active === '1' ? 1 : 0,
      };
      if (!balanceLocked) {
        payload.opening_balance = v.opening_balance;
      }
      return updateCashFlowPool(pool.id, payload);
    },
    invalidateKeys: [['cashflow', 'pools'], ['cashflow', 'settings']],
    successMessage: 'Pool updated.',
    errorFallback: 'Could not update pool',
    setError,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHero
          icon={Wallet}
          title="Edit cash pool"
          description={`Type: ${formatPoolType(pool.type)}${pool.location?.name ? ` · ${pool.location.name}` : ''}`}
        />
        <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3">
          <FormField label="Name" error={errors.name?.message} required>
            <Input {...register('name')} />
          </FormField>
          <FormField
            label="Opening balance"
            error={errors.opening_balance?.message}
            description={
              balanceLocked
                ? 'Frozen — a period has been locked and the opening balance is now part of the audit trail.'
                : 'Used as the starting point for balance recalculation.'
            }
          >
            <Input
              type="number"
              min="0"
              step="0.01"
              readOnly={balanceLocked}
              {...register('opening_balance')}
            />
          </FormField>
          <FormField label="Status" error={errors.is_active?.message}>
            <Select {...register('is_active')}>
              <option value="1">Active</option>
              <option value="0">Inactive</option>
            </Select>
          </FormField>
        </form>
        <FormDialogFooter
          mode="edit"
          isSubmitting={mutation.isPending}
          isDirty={isDirty}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
        />
      </DialogContent>
    </Dialog>
  );
}

function formatPoolType(t: CashFlowPoolDetailed['type']): string {
  switch (t) {
    case 'branch_cash':
      return 'Branch cash';
    case 'head_office_cash':
      return 'Head office cash';
    case 'bank_account':
      return 'Bank account';
    default:
      return t;
  }
}
