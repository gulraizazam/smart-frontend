import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useFieldArray, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Layers, Loader2, Plus, Trash2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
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
 * Create/edit dialog for Packages.
 *
 * Two data sources:
 *   • GET  /api/packages/datatable `filter_values`  — provides the
 *     catalog for both "Add service" and "Add bundle" dropdowns, plus
 *     tax treatment types. Server-cached. Also drives the create-mode
 *     scaffold (no /edit seed required).
 *   • GET  /api/packages/{id}/edit                  — edit-mode prefill:
 *     { bundle, relationships, ... }. The table is named `bundles`
 *     server-side (UI label "Packages"), so the payload keys are
 *     `bundle` / `bundle_services`. `relationships` is the source of
 *     truth for which services belong to the package.
 *
 * Layout mirrors the legacy admin modal (resources/views/admin/bundles/
 * create.blade.php): two top-level add-row pickers, a read-only service
 * list, then a summary block (Regular, Total, You Save) and the pricing
 * controls (Discount % / Net Price → Package Price).
 *
 * Server contract on save: parallel arrays `service_id[]` + `service_price[]`
 * plus scalar `price`. Server recalculates per-row proportional prices
 * and REPLACES the package's services on update.
 */

type CatalogService = {
  id: number;
  name: string;
  price: number | string;
};

type ServiceBundle = {
  /** ServiceBundle row id — NOT used on save; we only care about its service. */
  id: number;
  /** Label, e.g. "10x Hydrafacial". */
  name: string;
  service_id: number;
  service_name: string;
  service_price: number | string;
  sessions: number;
  category?: string | null;
};

type TaxType = { id: number; name: string };

type DatatableResponse = {
  data: { id: number }[];
  filter_values?: {
    status?: Record<string, string> | string[];
    services?: CatalogService[];
    service_bundles?: ServiceBundle[];
    tax_treatment_types?: TaxType[];
  };
};

type Relationship = {
  service_id: number;
  service_price: number | string;
  calculated_price?: number | string;
  end_node?: number;
};

type EditResponse = {
  bundle: {
    id?: number;
    name?: string;
    price?: number | string;
    services_price?: number | string;
    apply_discount?: boolean | number;
    start?: string | null;
    end?: string | null;
    tax_treatment_type_id?: number | null;
  } | null;
  services: CatalogService[];
  relationships: Relationship[];
  tax_treatment_types: TaxType[];
};

const schema = z
  .object({
    name: z.string().min(1, 'Package name is required.').max(255),
    price: z.coerce.number({ invalid_type_error: 'Price must be a number.' }).min(0),
    start: z.string().optional().or(z.literal('')),
    end: z.string().optional().or(z.literal('')),
    apply_discount: z.boolean(),
    tax_treatment_type_id: z.coerce.number().int().optional(),
    services: z
      .array(
        z.object({
          service_id: z.coerce.number().int().positive(),
          service_name: z.string(),
          service_price: z.coerce.number().min(0),
        }),
      )
      .min(1, 'Add at least one service.'),
  })
  .superRefine((values, ctx) => {
    if (values.start && values.end && values.end < values.start) {
      ctx.addIssue({ code: 'custom', path: ['end'], message: 'End date must be on or after start date.' });
    }
  });

type FormValues = z.infer<typeof schema>;

interface Props {
  mode: 'create' | 'edit';
  packageId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const EMPTY: FormValues = {
  name: '',
  price: 0,
  start: '',
  end: '',
  apply_discount: true,
  tax_treatment_type_id: undefined,
  services: [],
};

type PricingMode = 'discount' | 'net';

export function PackageFormDialog({ mode, packageId, open, onOpenChange }: Props) {
  const qc = useQueryClient();

  /**
   * Catalog query — hits the datatable endpoint with a 1-row page so the
   * server returns its cached `filter_values` bundle (services + service
   * bundles + tax types). Shared across create and edit so both modes use
   * the same dropdowns.
   */
  const catalog = useQuery({
    queryKey: ['packages', 'catalog'],
    queryFn: () =>
      api.post<DatatableResponse>(
        '/api/packages/datatable',
        { pagination: { page: 1, perpage: 1 } },
        { raw: true },
      ),
    enabled: open,
    staleTime: 60_000,
  });

  /** Edit-mode prefill. */
  const editPayload = useQuery({
    queryKey: ['packages', 'edit', packageId],
    queryFn: () => api.get<EditResponse>(`/api/packages/${packageId}/edit`),
    enabled: open && mode === 'edit' && !!packageId,
  });

  const {
    register,
    handleSubmit,
    reset,
    control,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY,
  });

  const { fields, append, remove } = useFieldArray({ control, name: 'services' });
  const watchedServices = useWatch({ control, name: 'services' });
  const watchedPrice = useWatch({ control, name: 'price' });
  const watchedTax = useWatch({ control, name: 'tax_treatment_type_id' });
  const watchedApplyDiscount = useWatch({ control, name: 'apply_discount' });

  const services = catalog.data?.filter_values?.services ?? [];
  const serviceBundles = catalog.data?.filter_values?.service_bundles ?? [];
  const taxTypes =
    catalog.data?.filter_values?.tax_treatment_types ??
    editPayload.data?.tax_treatment_types ??
    [];

  /** Pricing mode + discount % are UI-only (server doesn't receive them). */
  const [pricingMode, setPricingMode] = useState<PricingMode>('discount');
  const [discountPct, setDiscountPct] = useState<string>('');

  // Top-of-form picker state for the two "Add …" dropdowns.
  const [pickService, setPickService] = useState<string>('');
  const [pickBundle, setPickBundle] = useState<string>('');

  // Prefill on open / when data lands.
  useEffect(() => {
    if (!open) return;

    // Create mode — reset to empty as soon as we know the default tax type.
    if (mode === 'create') {
      if (!catalog.data) return;
      const defaultTax = taxTypes[0]?.id;
      reset({ ...EMPTY, tax_treatment_type_id: defaultTax });
      setPricingMode('discount');
      setDiscountPct('');
      setPickService('');
      setPickBundle('');
      return;
    }

    // Edit mode — wait for both the catalog (for service names) and the
    // package payload.
    if (!catalog.data || !editPayload.data) return;
    const b = editPayload.data.bundle;
    const defaultTax = taxTypes[0]?.id;
    if (!b) {
      reset({ ...EMPTY, tax_treatment_type_id: defaultTax });
      return;
    }

    const catalogById = new Map(services.map((s) => [s.id, s]));
    const rows = editPayload.data.relationships.map((r) => {
      const svc = catalogById.get(r.service_id);
      return {
        service_id: r.service_id,
        service_name: svc?.name ?? `Service #${r.service_id}`,
        service_price: Number(r.service_price) || 0,
      };
    });

    const regular = rows.reduce((s, r) => s + r.service_price, 0);
    const price = Number(b.price) || 0;
    // Infer pricing mode from the stored price: if it cleanly divides out
    // of the services total, surface Discount %; otherwise Net Price.
    if (regular > 0 && price <= regular) {
      const pct = Math.round(((regular - price) / regular) * 10000) / 100;
      setPricingMode('discount');
      setDiscountPct(String(pct));
    } else {
      setPricingMode('net');
      setDiscountPct('');
    }

    reset({
      name: b.name ?? '',
      price,
      start: b.start ?? '',
      end: b.end ?? '',
      apply_discount: b.apply_discount === true || Number(b.apply_discount) === 1,
      tax_treatment_type_id: b.tax_treatment_type_id ?? defaultTax,
      services: rows,
    });
    setPickService('');
    setPickBundle('');
    // taxTypes / services derive from catalog.data which is already a dep.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, catalog.data, editPayload.data, reset]);

  const summary = useMemo(() => {
    const rows = (watchedServices ?? []) as FormValues['services'];
    const regular = rows.reduce((s, r) => s + (Number(r.service_price) || 0), 0);
    const total = rows.length;
    const pkgPrice = Number(watchedPrice) || 0;
    const save = Math.max(0, regular - pkgPrice);
    return { regular, total, save };
  }, [watchedServices, watchedPrice]);

  /**
   * In "Discount %" mode the package price is derived from the services
   * total and the discount %. Run this whenever either input changes so
   * the display price stays synchronised.
   */
  useEffect(() => {
    if (pricingMode !== 'discount') return;
    const pct = Math.min(100, Math.max(0, Number(discountPct) || 0));
    const next = Math.round(summary.regular * (1 - pct / 100) * 100) / 100;
    setValue('price', next, { shouldDirty: true, shouldValidate: false });
  }, [pricingMode, discountPct, summary.regular, setValue]);

  const addServiceRow = () => {
    const id = Number(pickService);
    if (!id) return;
    const svc = services.find((s) => s.id === id);
    if (!svc) return;
    append({
      service_id: svc.id,
      service_name: svc.name,
      service_price: Number(svc.price) || 0,
    });
    setPickService('');
  };

  const addBundleRow = () => {
    const id = Number(pickBundle);
    if (!id) return;
    const sb = serviceBundles.find((b) => b.id === id);
    if (!sb || !sb.service_id || sb.sessions <= 0) return;
    const row = {
      service_id: sb.service_id,
      service_name: sb.service_name,
      service_price: Number(sb.service_price) || 0,
    };
    for (let i = 0; i < sb.sessions; i++) append(row);
    setPickBundle('');
  };

  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      const payload = {
        name: values.name,
        price: values.price,
        start: values.start || null,
        end: values.end || null,
        apply_discount: values.apply_discount ? 1 : 0,
        tax_treatment_type_id: values.tax_treatment_type_id ?? null,
        service_id: values.services.map((s) => s.service_id),
        service_price: values.services.map((s) => s.service_price),
      };
      return mode === 'create'
        ? api.post('/api/packages/create', payload)
        : api.patch(`/api/packages/${packageId}`, payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['packages', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['packages', 'edit'] });
      qc.invalidateQueries({ queryKey: ['packages', 'catalog'] });
      onOpenChange(false);
    },
    onError: (err) => {
      if (!(err instanceof ApiError)) return;
      for (const [field, messages] of Object.entries(err.fieldErrors)) {
        const flat = field.split('.')[0];
        const known: Array<keyof FormValues> = [
          'name',
          'price',
          'start',
          'end',
          'apply_discount',
          'tax_treatment_type_id',
        ];
        if ((known as string[]).includes(flat)) {
          setError(flat as keyof FormValues, { message: (messages as string[])[0] });
        } else if (flat === 'service_id' || flat === 'service_price') {
          setError('services', { message: (messages as string[])[0] });
        }
      }
    },
  });

  const onSubmit = handleSubmit((values) => mutation.mutate(values));

  const title = mode === 'create' ? 'Add package' : 'Edit package';
  const loading = catalog.isLoading || (mode === 'edit' && editPayload.isLoading);
  const discountMode = pricingMode === 'discount';

  const fmt = (n: number) =>
    n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl p-0 overflow-hidden">
        <DialogHero
          icon={Layers}
          title={title}
          description="Group services at a fixed price. Optional date window controls visibility."
        />

        <form onSubmit={onSubmit} className="max-h-[70vh] overflow-y-auto px-5 py-4 space-y-4">
          <div>
            <Label htmlFor="package-name">
              Package Name <span className="text-danger">*</span>
            </Label>
            <Input id="package-name" autoFocus disabled={loading} {...register('name')} />
            {errors.name && (
              <p role="alert" className="mt-1 text-[12px] text-danger">
                {errors.name.message}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <Label htmlFor="add-service">Add Service</Label>
              <div className="flex min-w-0 items-center gap-2">
                <Select
                  id="add-service"
                  value={pickService}
                  disabled={loading}
                  onChange={(e) => setPickService(e.target.value)}
                  className="min-w-0 flex-1"
                >
                  <option value="">Select Service</option>
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({fmt(Number(s.price) || 0)})
                    </option>
                  ))}
                </Select>
                <Button
                  type="button"
                  size="icon"
                  aria-label="Add service"
                  onClick={addServiceRow}
                  disabled={loading || !pickService}
                  className="shrink-0"
                >
                  <Plus className="size-4" />
                </Button>
              </div>
            </div>

            <div className="min-w-0">
              <Label htmlFor="add-bundle">Add Bundle</Label>
              <div className="flex min-w-0 items-center gap-2">
                <Select
                  id="add-bundle"
                  value={pickBundle}
                  disabled={loading}
                  onChange={(e) => setPickBundle(e.target.value)}
                  className="min-w-0 flex-1"
                >
                  <option value="">Select Bundle</option>
                  {groupByCategory(serviceBundles).map(([cat, items]) => (
                    <optgroup key={cat} label={cat}>
                      {items.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} (
                          {fmt((Number(b.service_price) || 0) * (Number(b.sessions) || 0))})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </Select>
                <Button
                  type="button"
                  size="icon"
                  aria-label="Add bundle"
                  onClick={addBundleRow}
                  disabled={loading || !pickBundle}
                  className="shrink-0"
                >
                  <Plus className="size-4" />
                </Button>
              </div>
            </div>
          </div>

          <div className="rounded-lg ring-1 ring-inset ring-hairline overflow-hidden">
            <div className="grid grid-cols-[1fr_120px_60px] items-center gap-2 border-b border-hairline bg-surface px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
              <div>Service Name</div>
              <div className="text-right">Price</div>
              <div className="text-center">Action</div>
            </div>
            {fields.length === 0 && (
              <div className="px-3 py-6 text-center text-[12.5px] text-fg-muted">
                No services yet — add at least one above.
              </div>
            )}
            <div className="divide-y divide-hairline/60">
              {fields.map((field, idx) => {
                const row = watchedServices?.[idx];
                return (
                  <div
                    key={field.id}
                    className="grid grid-cols-[1fr_120px_60px] items-center gap-2 px-3 py-2 text-[13px]"
                  >
                    <div className="truncate text-fg">
                      {row?.service_name ?? field.service_name}
                    </div>
                    <div className="text-right nums-tabular text-fg-muted">
                      {fmt(Number(row?.service_price ?? field.service_price) || 0)}
                    </div>
                    <div className="flex justify-center">
                      <button
                        type="button"
                        aria-label={`Remove service ${idx + 1}`}
                        onClick={() => remove(idx)}
                        className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            {errors.services && (
              <p role="alert" className="border-t border-hairline bg-danger-soft px-3 py-1.5 text-[12px] text-danger">
                {(errors.services as unknown as { message?: string }).message ?? 'Check the services list.'}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="regular-price">Regular Price</Label>
              <Input
                id="regular-price"
                readOnly
                value={fmt(summary.regular)}
                className="bg-surface"
              />
            </div>
            <div>
              <Label htmlFor="total-services">Total Services</Label>
              <Input
                id="total-services"
                readOnly
                value={summary.total}
                className="bg-surface"
              />
            </div>
            <div>
              <Label htmlFor="you-save" className="text-success">You Save</Label>
              <Input
                id="you-save"
                readOnly
                value={summary.save > 0 ? fmt(summary.save) : '-'}
                className="bg-surface text-success font-semibold"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <Label>Pricing</Label>
              <div className="flex flex-col gap-1.5 pt-1.5 text-[13px]">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="radio"
                    name="pricing_mode"
                    value="discount"
                    checked={pricingMode === 'discount'}
                    onChange={() => setPricingMode('discount')}
                  />
                  Discount %
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="radio"
                    name="pricing_mode"
                    value="net"
                    checked={pricingMode === 'net'}
                    onChange={() => setPricingMode('net')}
                  />
                  Net Price
                </label>
              </div>
            </div>

            <div className={discountMode ? '' : 'opacity-40 pointer-events-none'}>
              <Label htmlFor="discount-pct">Discount %</Label>
              <Input
                id="discount-pct"
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={discountPct}
                disabled={!discountMode || loading}
                onChange={(e) => setDiscountPct(e.target.value)}
                placeholder="e.g. 20"
              />
            </div>

            <div>
              <Label htmlFor="package-price">
                Package Price <span className="text-danger">*</span>
              </Label>
              <Input
                id="package-price"
                type="number"
                step="0.01"
                min="0"
                readOnly={discountMode}
                disabled={loading}
                className={discountMode ? 'bg-surface' : undefined}
                {...register('price')}
              />
              {errors.price && (
                <p role="alert" className="mt-1 text-[12px] text-danger">
                  {errors.price.message}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="package-start">
                Valid From <span className="text-danger">*</span>
              </Label>
              <Input id="package-start" type="date" disabled={loading} {...register('start')} />
            </div>
            <div>
              <Label htmlFor="package-end">
                Valid To <span className="text-danger">*</span>
              </Label>
              <Input id="package-end" type="date" disabled={loading} {...register('end')} />
              {errors.end && (
                <p role="alert" className="mt-1 text-[12px] text-danger">
                  {errors.end.message}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label
              className={cn(
                'flex cursor-pointer items-start gap-3 rounded-lg p-3 ring-1 ring-inset transition-colors',
                watchedApplyDiscount
                  ? 'bg-accent-cyan/5 ring-accent-cyan/30'
                  : 'bg-elevated ring-hairline hover:bg-surface',
              )}
            >
              <input
                type="checkbox"
                disabled={loading}
                className="mt-0.5 size-4 shrink-0 rounded border-hairline accent-accent-cyan"
                {...register('apply_discount')}
              />
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-fg">
                  Apply Discounts on this Package?
                </div>
                <div className="mt-0.5 text-[12px] text-fg-muted">
                  Let promotional discounts apply to this package at checkout.
                </div>
              </div>
            </label>

            <div className="rounded-lg bg-elevated p-3 ring-1 ring-inset ring-hairline">
              <div className="text-[13px] font-medium text-fg">Tax</div>
              <div className="mt-0.5 text-[12px] text-fg-muted">
                How the package price is treated for tax.
              </div>
              <div
                role="radiogroup"
                aria-label="Tax treatment"
                className="mt-2 inline-flex rounded-lg bg-surface p-0.5 ring-1 ring-inset ring-hairline"
              >
                {taxTypes.map((t) => {
                  const selected = Number(watchedTax) === t.id;
                  return (
                    <label
                      key={t.id}
                      className={cn(
                        'cursor-pointer rounded-md px-3 py-1.5 text-[12.5px] font-medium transition-colors',
                        selected
                          ? 'bg-elevated text-fg shadow-xs ring-1 ring-inset ring-hairline'
                          : 'text-fg-muted hover:text-fg',
                      )}
                    >
                      <input
                        type="radio"
                        value={t.id}
                        disabled={loading}
                        className="sr-only"
                        {...register('tax_treatment_type_id')}
                      />
                      {t.name}
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          {mutation.error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {(mutation.error as Error).message}
            </div>
          )}

          <DialogFooter className="-mx-5 -mb-4 mt-4 border-t border-hairline bg-surface/30 px-5 py-3">
            <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isSubmitting || mutation.isPending || loading}>
              {(isSubmitting || mutation.isPending) && <Loader2 className="size-3.5 animate-spin" />}
              {mode === 'create' ? 'Create' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function groupByCategory(bundles: ServiceBundle[]): Array<[string, ServiceBundle[]]> {
  const map = new Map<string, ServiceBundle[]>();
  for (const b of bundles) {
    const cat = b.category || 'Uncategorized';
    const arr = map.get(cat) ?? [];
    arr.push(b);
    map.set(cat, arr);
  }
  return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
}
