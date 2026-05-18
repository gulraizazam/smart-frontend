import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Tags } from 'lucide-react';
import {
  createCashFlowCategory,
  updateCashFlowCategory,
  type CashFlowCategory,
} from '@/lib/cashflow-api';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import { Dialog, DialogContent, DialogHero } from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(255),
  // 500 mirrors the backend rule (CashFlowCategoriesController store/update
  // + StoreCategorySuggestionRequest, all `description ... max:500`). Keep
  // in lockstep — a looser client cap just yields a 422 on submit.
  description: z
    .string()
    .trim()
    .max(500, 'Description must be 500 characters or less')
    .optional()
    .or(z.literal('')),
  vendor_emphasis: z.boolean(),
});

type Values = z.infer<typeof schema>;

interface Props {
  mode: 'create' | 'edit';
  category?: CashFlowCategory;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CategoryFormDialog({ mode, category, open, onOpenChange }: Props) {
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', description: '', vendor_emphasis: false },
  });

  useEffect(() => {
    if (!open) return;
    if (mode === 'edit' && category) {
      reset({
        name: category.name,
        description: category.description ?? '',
        vendor_emphasis: Boolean(category.vendor_emphasis),
      });
    } else {
      reset({ name: '', description: '', vendor_emphasis: false });
    }
  }, [open, mode, category, reset]);

  const mutation = useFormDialogMutation<CashFlowCategory, Values, Values>({
    mutationFn: (v) => {
      const payload = {
        name: v.name,
        description: v.description || null,
        vendor_emphasis: v.vendor_emphasis ? (1 as const) : (0 as const),
      };
      return mode === 'create'
        ? createCashFlowCategory(payload)
        : updateCashFlowCategory(category!.id, payload);
    },
    invalidateKeys: [['cashflow', 'categories'], ['cashflow', 'settings']],
    successMessage: mode === 'create' ? 'Category created.' : 'Category updated.',
    errorFallback: 'Could not save category',
    setError,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHero
          icon={Tags}
          title={mode === 'create' ? 'Add category' : 'Edit category'}
          description="Categories tag every payment and roll up into the category-trend report."
        />
        <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3">
          <FormField label="Name" error={errors.name?.message} required>
            <Input {...register('name')} placeholder="e.g. Utilities, Vendor Stock" />
          </FormField>
          <FormField
            label="Description"
            error={errors.description?.message}
            description="Optional. Shown to staff when they pick the category on a new payment."
          >
            <textarea
              {...register('description')}
              rows={3}
              className="block w-full rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
          </FormField>
          <FormField
            label="Vendor emphasis"
            description="When this category is selected on a payment, highlight the vendor field — useful for stock or supplier categories where a vendor is mandatory."
          >
            <label className="flex items-center gap-2 text-[13px] text-fg">
              <input type="checkbox" {...register('vendor_emphasis')} className="size-4 rounded border-hairline" />
              <span>Highlight vendor field for this category</span>
            </label>
          </FormField>
        </form>
        <FormDialogFooter
          mode={mode}
          isSubmitting={mutation.isPending}
          isDirty={isDirty}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
        />
      </DialogContent>
    </Dialog>
  );
}
