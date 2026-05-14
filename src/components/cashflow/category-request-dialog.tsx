import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Tags } from 'lucide-react';
import {
  createCategorySuggestion,
  type CategorySuggestion,
} from '@/lib/cashflow-api';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import { Dialog, DialogContent, DialogHero } from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';

const schema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(255),
  description: z.string().trim().max(500).optional().or(z.literal('')),
});

type Values = z.infer<typeof schema>;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Inline "Category not listed? Suggest one →" flow opened from the expense
 * form. Users without `cashflow_category_manage` can still propose new
 * categories — an admin reviews via the Categories page before they show
 * up in the create-expense dropdown.
 *
 * Rules mirror `StoreCategorySuggestionRequest.php`:
 *   name → required, max 255
 *   description → optional, max 500
 */
export function CategoryRequestDialog({ open, onOpenChange }: Props) {
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', description: '' },
  });

  useEffect(() => {
    if (!open) reset({ name: '', description: '' });
  }, [open, reset]);

  const mutation = useFormDialogMutation<CategorySuggestion, Values, Values>({
    mutationFn: (v) => createCategorySuggestion({ name: v.name, description: v.description || null }),
    // Refreshes the expense form's category dropdown once the admin approves
    // the suggestion. Invalidating now is harmless: pending suggestions are
    // filtered server-side, so the dropdown won't surface the row until
    // approved.
    invalidateKeys: [['cashflow', 'expense-form-data']],
    successMessage: 'Suggestion submitted. An admin will review.',
    errorFallback: 'Could not submit suggestion',
    setError,
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHero
          icon={Tags}
          title="Suggest a category"
          description="Admins review suggestions before they appear in the payment form."
        />
        <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="px-5 py-4 space-y-3">
          <FormField label="Category name" error={errors.name?.message} required>
            <Input {...register('name')} placeholder="e.g. Vehicle maintenance" />
          </FormField>
          <FormField
            label="Description"
            error={errors.description?.message}
            description="Optional. Help the admin understand what kinds of payments this category covers."
          >
            <textarea
              {...register('description')}
              rows={3}
              className="block w-full rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
          </FormField>
        </form>
        <FormDialogFooter
          mode="create"
          isSubmitting={mutation.isPending}
          isDirty={isDirty}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          submitLabel="Submit suggestion"
        />
      </DialogContent>
    </Dialog>
  );
}
