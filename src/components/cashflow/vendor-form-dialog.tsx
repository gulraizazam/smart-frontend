import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Store } from 'lucide-react';
import {
  type CashFlowVendor,
  type VendorPaymentTerms,
  type VendorRequest,
  type VendorRequestInput,
  type VendorUpsertInput,
  createVendor,
  createVendorRequest,
  fetchVendorFormData,
  updateVendor,
} from '@/lib/cashflow-api';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import { Dialog, DialogContent, DialogHero } from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';

interface Props {
  /**
   * - `create` — POST /vendors/store; creates the vendor immediately.
   * - `edit` — POST /vendors/{id}/update; admin override, can flip status.
   * - `request` — POST /vendor-requests/store; submits a suggestion that
   *   an admin can later approve. Used when the current user lacks the
   *   `cashflow_vendor_create` gate but has `cashflow_vendor_request`.
   */
  mode: 'create' | 'edit' | 'request';
  vendor?: CashFlowVendor;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Optional callback when a vendor is created/updated — used by the parent to auto-select it. */
  onSaved?: (vendor: CashFlowVendor) => void;
}

const PAYMENT_TERMS: Array<{ value: VendorPaymentTerms; label: string }> = [
  { value: 'upfront', label: 'Upfront (pay immediately)' },
  { value: 'net_7', label: 'Net 7 (within 7 days)' },
  { value: 'net_15', label: 'Net 15 (within 15 days)' },
  { value: 'net_30', label: 'Net 30 (within 30 days)' },
  { value: 'custom', label: 'Custom' },
];

const schema = z.object({
  name: z.string().trim().min(1, 'Vendor name is required').max(255),
  contact_person: z.string().trim().min(1, 'Contact person is required').max(255),
  phone: z.string().trim().min(1, 'Phone is required').max(50),
  email: z.string().trim().email('Invalid email').or(z.literal('')).optional(),
  payment_terms: z.enum(['upfront', 'net_7', 'net_15', 'net_30', 'custom']),
  category_id: z.coerce.number().int().min(1, 'Category is required'),
  opening_balance: z.coerce.number().min(0, 'Cannot be negative').default(0),
  address: z.string().trim().max(1000).optional().default(''),
  notes: z.string().trim().max(1000).optional().default(''),
  is_active: z.enum(['0', '1']).default('1'),
});

type Values = z.infer<typeof schema>;

export function VendorFormDialog({ mode, vendor, open, onOpenChange, onSaved }: Props) {
  const formData = useQuery({
    queryKey: ['cashflow', 'vendor-form-data'],
    queryFn: ({ signal }) => fetchVendorFormData(signal),
    enabled: open,
    staleTime: 60_000,
  });

  const {
    control,
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: vendorToValues(vendor),
  });

  useEffect(() => {
    if (open) reset(vendorToValues(vendor));
  }, [open, vendor, reset]);

  const isEdit = mode === 'edit';
  const isRequest = mode === 'request';

  const mutation = useFormDialogMutation<CashFlowVendor | VendorRequest, Values, Values>({
    mutationFn: (v) => {
      if (isRequest) {
        const payload: VendorRequestInput = {
          name: v.name,
          contact_person: v.contact_person,
          phone: v.phone,
          email: v.email || null,
          payment_terms: v.payment_terms,
          category_id: v.category_id,
          opening_balance: v.opening_balance,
          address: v.address || null,
          notes: v.notes || null,
        };
        return createVendorRequest(payload);
      }
      const payload: VendorUpsertInput = {
        name: v.name,
        contact_person: v.contact_person,
        phone: v.phone,
        email: v.email || null,
        address: v.address || null,
        payment_terms: v.payment_terms,
        category_id: v.category_id,
        opening_balance: v.opening_balance,
        notes: v.notes || null,
      };
      if (isEdit) payload.is_active = v.is_active === '1' ? 1 : 0;
      return mode === 'create'
        ? createVendor(payload)
        : updateVendor(vendor!.id, payload);
    },
    invalidateKeys: isRequest
      ? [['cashflow', 'vendor-requests']]
      : [['cashflow', 'vendors'], ['cashflow', 'vendors-overview']],
    successMessage: isRequest
      ? 'Vendor request submitted for review.'
      : isEdit
        ? 'Vendor updated.'
        : 'Vendor created.',
    errorFallback: isRequest ? 'Could not submit request' : 'Could not save vendor',
    setError: setError as never,
    fields: ['name', 'contact_person', 'phone', 'email', 'payment_terms', 'category_id', 'opening_balance', 'address', 'notes'] as const,
    onSuccessExtra: (saved) => {
      if (!isRequest) onSaved?.(saved as CashFlowVendor);
    },
    onClose: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={Store}
          title={isRequest ? 'Request a vendor' : isEdit ? 'Edit vendor' : 'Add vendor'}
          description={
            isRequest
              ? 'An admin will review this request. The vendor becomes selectable once approved.'
              : "Vendors appear on payment / purchase forms when their category has 'vendor emphasis' enabled."
          }
        />
        <form
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          className="max-h-[70vh] overflow-y-auto px-5 py-4"
        >
          {formData.isLoading || !formData.data ? (
            <FormSkeleton />
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField label="Vendor name" error={errors.name?.message} required>
                  <Input {...register('name')} placeholder="e.g. MedSource Supplies" />
                </FormField>
                <FormField label="Contact person" error={errors.contact_person?.message} required>
                  <Input {...register('contact_person')} placeholder="Full name" />
                </FormField>
                <FormField label="Phone" error={errors.phone?.message} required>
                  <Input {...register('phone')} placeholder="+92 300 0000000" />
                </FormField>
                <FormField label="Email" error={errors.email?.message}>
                  <Input type="email" {...register('email')} placeholder="vendor@example.com" />
                </FormField>
                <FormField label="Payment terms" error={errors.payment_terms?.message} required>
                  <Controller
                    control={control}
                    name="payment_terms"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onChange={(e) => field.onChange(e.target.value)}
                        onBlur={field.onBlur}
                        ref={field.ref}
                      >
                        {PAYMENT_TERMS.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </Select>
                    )}
                  />
                </FormField>
                <FormField
                  label="Category"
                  error={errors.category_id?.message}
                  required
                  description="Only categories with vendor emphasis are listed."
                >
                  <Controller
                    control={control}
                    name="category_id"
                    render={({ field }) => (
                      <Select
                        value={field.value == null ? '' : String(field.value)}
                        onChange={(e) => field.onChange(e.target.value === '' ? 0 : Number(e.target.value))}
                        onBlur={field.onBlur}
                        ref={field.ref}
                      >
                        <option value="">Select category…</option>
                        {formData.data!.categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </Select>
                    )}
                  />
                </FormField>
                <FormField
                  label="Opening balance (PKR)"
                  error={errors.opening_balance?.message}
                  description="Outstanding amount owed before tracking started. 0 if none."
                >
                  <Input type="number" min="0" step="1" {...register('opening_balance')} />
                </FormField>
                {(isEdit || isRequest) && (
                  <FormField
                    label="Status"
                    error={errors.is_active?.message}
                    description={
                      isRequest
                        ? 'Suggested status — an admin will confirm on approval.'
                        : undefined
                    }
                  >
                    <Switch {...register('is_active')} />
                  </FormField>
                )}
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3">
                <FormField label="Address" error={errors.address?.message}>
                  <textarea
                    rows={2}
                    {...register('address')}
                    className="block w-full rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                    placeholder="Street, city"
                  />
                </FormField>
                <FormField label="Notes" error={errors.notes?.message} description="Internal notes about this vendor.">
                  <textarea
                    rows={2}
                    {...register('notes')}
                    className="block w-full rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                  />
                </FormField>
              </div>
            </>
          )}
        </form>
        <FormDialogFooter
          mode={isRequest ? 'create' : mode}
          submitLabel={
            isRequest ? 'Submit request' : isEdit ? 'Save changes' : 'Save vendor'
          }
          isSubmitting={mutation.isPending}
          isDirty={isDirty}
          submitDisabled={formData.isLoading}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
        />
      </DialogContent>
    </Dialog>
  );
}

function FormSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="space-y-1.5">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-9 w-full" />
        </div>
      ))}
    </div>
  );
}

function vendorToValues(v?: CashFlowVendor): Values {
  return {
    name: v?.name ?? '',
    contact_person: v?.contact_person ?? '',
    phone: v?.phone ?? '',
    email: v?.email ?? '',
    payment_terms: (v?.payment_terms as VendorPaymentTerms) ?? 'upfront',
    category_id: v?.category_id ?? 0,
    opening_balance: Number(v?.opening_balance ?? 0),
    address: v?.address ?? '',
    notes: v?.notes ?? '',
    is_active: v ? (v.is_active ? '1' : '0') : '1',
  };
}
