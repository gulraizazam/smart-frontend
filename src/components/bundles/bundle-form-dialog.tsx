import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Package2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';

/**
 * Create/edit dialog for `ServiceBundle` (the simple "1 service × N
 * sessions" catalog at legacy `/admin/service-bundles`). NOT the
 * multi-service `Bundles` model — that lives at SPA `/packages` and
 * legacy `/admin/bundles`.
 *
 * Endpoints (all `Api\ServiceBundlesController`):
 *   • POST /api/service-bundles/datatable     — list (categories+rows, with `filter_values.services`)
 *   • POST /api/service-bundles               — create   (StoreServiceBundleRequest)
 *   • GET  /api/service-bundles/{id}/edit     — hydrate  (returns { bundle, services })
 *   • PUT  /api/service-bundles/{id}          — update   (UpdateServiceBundleRequest)
 *
 * Form fields mirror legacy `service-bundles/create.blade.php`:
 *   service_id · sessions · discount_percentage (optional) · price.
 *
 * Pricing math mirrors legacy `service-bundles.js::calculatePriceInfo`:
 *   regularTotal = unitPrice × sessions
 *   bundlePrice  = round(regularTotal × (1 − discount/100), 2)
 *
 * The price field auto-fills from the discount until the operator
 * types into it directly — at which point we mark the field "manual"
 * and stop overwriting (legacy `data('manual')` flag). This lets an
 * operator round prices manually without having to clear the discount.
 */

type CatalogService = {
  id: number;
  name: string;
  price: number | string;
  parent_id: number | null;
  parent?: { id: number; name: string } | null;
};

type EditResp = {
  bundle: {
    id: number;
    service_id: number;
    sessions: number;
    price: number | string;
    discount_percentage: number | string | null;
    active: number;
    service?: CatalogService | null;
  } | null;
  services: CatalogService[];
};

type DatatableResp = {
  filter_values?: { services?: CatalogService[] };
};

const schema = z.object({
  service_id: z.coerce.number().int().positive('Pick a service'),
  sessions: z.coerce.number().int().min(1, 'At least 1 session').max(999),
  discount_percentage: z.coerce.number().min(0).max(100).optional(),
  price: z.coerce.number().min(0, 'Price must be ≥ 0'),
});

type FormValues = z.infer<typeof schema>;

const EMPTY: FormValues = {
  service_id: 0,
  sessions: 1,
  discount_percentage: undefined,
  price: 0,
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Provide for edit mode; omit for create. */
  bundleId?: number;
};

export function BundleFormDialog({ open, onOpenChange, bundleId }: Props) {
  const qc = useQueryClient();
  const mode: 'create' | 'edit' = bundleId ? 'edit' : 'create';

  // The simple service-bundles flow has no `create-form` endpoint —
  // legacy embeds the services list in the index page server-side. We
  // piggyback on the datatable's `filter_values.services` for create
  // mode, and on the edit endpoint's nested `services` for edit mode.
  // Either way we end up with the same `CatalogService[]` shape.
  const formData = useQuery({
    queryKey: ['service-bundles', 'form-data', mode, bundleId ?? 0],
    enabled: open,
    staleTime: 60_000,
    queryFn: async (): Promise<EditResp> => {
      if (mode === 'edit' && bundleId) {
        return api.get<EditResp>(`/api/service-bundles/${bundleId}/edit`);
      }
      const dt = await api.post<DatatableResp>(
        '/api/service-bundles/datatable',
        { pagination: { page: 1, perpage: 1 } },
        { raw: true },
      );
      return { bundle: null, services: dt.filter_values?.services ?? [] };
    },
  });

  const services = formData.data?.services ?? [];

  // Group services by category (matches legacy `<optgroup>` rendering).
  // Services with no parent fall under "Uncategorised".
  const grouped = useMemo(() => {
    const m = new Map<string, CatalogService[]>();
    for (const s of services) {
      const cat = s.parent?.name ?? 'Uncategorised';
      if (!m.has(cat)) m.set(cat, []);
      m.get(cat)!.push(s);
    }
    return Array.from(m.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [services]);

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    setError,
    watch,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY,
  });

  // Sticky-manual flag — once the operator edits Bundle Price directly
  // we stop auto-filling from discount. Reset whenever the dialog opens
  // (new context) or the service/sessions change (fresh discount basis).
  const [priceManual, setPriceManual] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (mode === 'create' || !formData.data?.bundle) {
      reset(EMPTY);
      setPriceManual(false);
      return;
    }
    const b = formData.data.bundle;
    reset({
      service_id: Number(b.service_id),
      sessions: Number(b.sessions),
      discount_percentage:
        b.discount_percentage != null ? Number(b.discount_percentage) : undefined,
      price: Number(b.price),
    });
    setPriceManual(true);
  }, [open, mode, formData.data, reset]);

  const watchedServiceId = watch('service_id');
  const watchedSessions = watch('sessions');
  const watchedDiscount = watch('discount_percentage');
  const watchedPrice = watch('price');

  const selectedService = useMemo(
    () => services.find((s) => s.id === Number(watchedServiceId)) ?? null,
    [services, watchedServiceId],
  );

  const unitPrice = Number(selectedService?.price ?? 0);
  const sessions = Number(watchedSessions || 0);
  const discount = Number(watchedDiscount || 0);
  const regularTotal = unitPrice * sessions;
  const computedPrice = Math.round(regularTotal * (1 - discount / 100) * 100) / 100;
  const youSave = Math.max(0, regularTotal - Number(watchedPrice || 0));

  // Auto-fill price from discount when it's not "manual". Mirrors
  // legacy: typing in Bundle Price directly turns auto-fill off until
  // the user changes the service or sessions (which resets the basis).
  useEffect(() => {
    if (priceManual) return;
    if (!selectedService) return;
    setValue('price', computedPrice, { shouldDirty: true, shouldValidate: false });
  }, [computedPrice, priceManual, selectedService, setValue]);

  // Service / sessions change → reset manual flag so auto-fill kicks in.
  useEffect(() => {
    setPriceManual(false);
  }, [watchedServiceId, watchedSessions]);

  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      const payload = {
        service_id: values.service_id,
        sessions: values.sessions,
        price: values.price,
        // Normalise empty/undefined to null so the backend's
        // `nullable|numeric` validator passes (sending an empty string
        // fails the numeric rule).
        discount_percentage:
          values.discount_percentage === undefined || Number.isNaN(values.discount_percentage)
            ? null
            : values.discount_percentage,
      };
      return mode === 'create'
        ? api.post('/api/service-bundles', payload)
        : api.put(`/api/service-bundles/${bundleId}`, payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['service-bundles', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['service-bundles', 'form-data'] });
      onOpenChange(false);
    },
    onError: (err) => {
      if (!(err instanceof ApiError)) return;
      for (const [field, messages] of Object.entries(err.fieldErrors)) {
        const known: Array<keyof FormValues> = [
          'service_id',
          'sessions',
          'price',
          'discount_percentage',
        ];
        if ((known as string[]).includes(field)) {
          setError(field as keyof FormValues, { message: (messages as string[])[0] });
        }
      }
    },
  });

  const onSubmit = handleSubmit((values) => mutation.mutate(values));

  const fmt = (n: number) =>
    n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const loading = formData.isLoading;
  const title = mode === 'create' ? 'Add bundle' : 'Edit bundle';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl p-0 overflow-hidden" aria-describedby={undefined}>
        <DialogHero
          icon={Package2}
          title={title}
          description="One service × N sessions, sold at a fixed bundle price."
        />

        <form onSubmit={onSubmit} className="space-y-4 px-5 py-4">
          <div>
            <Label htmlFor="sb-service">
              Service <span className="text-danger">*</span>
            </Label>
            <Select
              id="sb-service"
              disabled={loading || mode === 'edit'}
              {...register('service_id', { valueAsNumber: true })}
            >
              <option value={0}>Select service…</option>
              {grouped.map(([cat, items]) => (
                <optgroup key={cat} label={cat}>
                  {items.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {fmt(Number(s.price))}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
            {errors.service_id && (
              <p role="alert" className="mt-1 text-[12px] text-danger">
                {errors.service_id.message}
              </p>
            )}
            {mode === 'edit' && (
              <p className="mt-1 text-[11.5px] text-fg-subtle">
                Service can&rsquo;t change after a bundle is created — delete and re-add to switch.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div>
              <Label htmlFor="sb-sessions">
                Sessions <span className="text-danger">*</span>
              </Label>
              <Input
                id="sb-sessions"
                type="number"
                inputMode="numeric"
                min={1}
                max={999}
                step={1}
                disabled={loading}
                {...register('sessions', { valueAsNumber: true })}
              />
              {errors.sessions && (
                <p role="alert" className="mt-1 text-[12px] text-danger">
                  {errors.sessions.message}
                </p>
              )}
            </div>

            <div>
              <Label htmlFor="sb-discount">Discount %</Label>
              <Input
                id="sb-discount"
                type="number"
                inputMode="decimal"
                min={0}
                max={100}
                step={0.1}
                disabled={loading}
                {...register('discount_percentage', { valueAsNumber: true })}
              />
              {errors.discount_percentage && (
                <p role="alert" className="mt-1 text-[12px] text-danger">
                  {errors.discount_percentage.message}
                </p>
              )}
            </div>

            <div>
              <Label htmlFor="sb-price">
                Bundle price <span className="text-danger">*</span>
              </Label>
              <Input
                id="sb-price"
                type="number"
                inputMode="decimal"
                min={0}
                step={0.01}
                disabled={loading}
                {...register('price', {
                  valueAsNumber: true,
                  // Any direct input event flips the auto-fill off
                  // until the basis (service/sessions) changes again.
                  onChange: () => setPriceManual(true),
                })}
              />
              {errors.price && (
                <p role="alert" className="mt-1 text-[12px] text-danger">
                  {errors.price.message}
                </p>
              )}
            </div>
          </div>

          {/* Live pricing banner — same trio as legacy
              `#bundle_price_info`. Only renders once a service is
              picked so create mode doesn't show "0.00 · 0.00" before
              the operator does anything. */}
          {selectedService && (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-md bg-elevated px-3 py-2 text-[12.5px] ring-1 ring-inset ring-hairline">
              <Stat label="Unit price" value={fmt(unitPrice)} />
              <Stat label="Regular total" value={fmt(regularTotal)} />
              <Stat
                label="You save"
                value={fmt(youSave)}
                tone={youSave > 0 ? 'success' : 'muted'}
              />
            </div>
          )}

          {mutation.error && !((mutation.error as ApiError)?.fieldErrors) && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {(mutation.error as Error).message}
            </div>
          )}

          <DialogFooter className="-mx-5 -mb-4 mt-4 border-t border-hairline bg-surface/30 px-5 py-3">
            <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isSubmitting || mutation.isPending || loading || !isDirty}>
              {(mutation.isPending || isSubmitting) && <Loader2 className="size-4 animate-spin" />}
              {mode === 'create' ? 'Create bundle' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Stat({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: string;
  tone?: 'default' | 'success' | 'muted';
}) {
  const valueClass =
    tone === 'success'
      ? 'text-success'
      : tone === 'muted'
        ? 'text-fg-subtle'
        : 'text-fg';
  return (
    <div className="inline-flex items-baseline gap-1.5">
      <span className="text-[11px] uppercase tracking-wider text-fg-subtle">{label}</span>
      <span className={'nums-tabular font-medium ' + valueClass}>{value}</span>
    </div>
  );
}
