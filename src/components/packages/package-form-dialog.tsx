import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useFieldArray, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ChevronDown, Layers, Loader2, Minus, Plus, Search, Trash2 } from 'lucide-react';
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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ComboPicker } from '@/components/filters/filter-pill';

/**
 * Create/edit dialog for Packages.
 *
 * Two data sources:
 *   • GET  /api/packages/datatable `filter_values`  — provides the
 *     service catalog for the picker plus tax treatment types.
 *     Server-cached. Also drives the create-mode scaffold.
 *   • GET  /api/packages/{id}/edit                  — edit-mode prefill:
 *     { bundle, relationships, ... }. The table is named `bundles`
 *     server-side (UI label "Packages"), so the payload keys are
 *     `bundle` / `bundle_services`. `relationships` is the source of
 *     truth for which services belong to the package.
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

type DatatableResponse = {
  data: { id: number }[];
  filter_values?: {
    status?: Record<string, string> | string[];
    services?: CatalogService[];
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
    /** Persisted pricing input mode — `'discount'` (operator typed a
     *  % off) or `'net'` (operator typed the final price). NULL on
     *  legacy rows that pre-date the column; the form treats NULL as
     *  "default to net". */
    pricing_mode?: 'discount' | 'net' | null;
    start?: string | null;
    end?: string | null;
  } | null;
  services: CatalogService[];
  relationships: Relationship[];
};

const schema = z
  .object({
    name: z.string().min(1, 'Package name is required.').max(255),
    price: z.coerce.number({ invalid_type_error: 'Price must be a number.' }).min(0),
    start: z.string().optional().or(z.literal('')),
    end: z.string().optional().or(z.literal('')),
    services: z
      .array(
        z.object({
          service_id: z.coerce.number().int().positive(),
          service_name: z.string(),
          service_price: z.coerce.number().min(0),
          qty: z.coerce.number().int().min(1).max(99),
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
  services: [],
};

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
    formState: { errors, isSubmitting, isDirty },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY,
  });

  const { fields, append, remove } = useFieldArray({ control, name: 'services' });
  const watchedServices = useWatch({ control, name: 'services' });
  const watchedPrice = useWatch({ control, name: 'price' });

  const services = catalog.data?.filter_values?.services ?? [];

  const [pickerOpen, setPickerOpen] = useState(false);

  // Prefill on open / when data lands.
  useEffect(() => {
    if (!open) return;

    if (mode === 'create') {
      if (!catalog.data) return;
      reset(EMPTY);
      setPickerOpen(false);
      return;
    }

    // Edit mode — wait for both the catalog (for service names) and the
    // package payload.
    if (!catalog.data || !editPayload.data) return;
    const b = editPayload.data.bundle;
    if (!b) {
      reset(EMPTY);
      return;
    }

    const catalogById = new Map(services.map((s) => [s.id, s]));
    // Backend stores one row per session — collapse repeats of the
    // same `service_id` (with the same per-row price) into a single
    // row with `qty`. Different prices stay as separate rows.
    type PrefillRow = { service_id: number; service_name: string; service_price: number; qty: number };
    const collapseKey = (id: number, price: number) => `${id}:${price.toFixed(2)}`;
    const map = new Map<string, PrefillRow>();
    for (const r of editPayload.data.relationships) {
      const price = Number(r.service_price) || 0;
      const key = collapseKey(r.service_id, price);
      const existing = map.get(key);
      if (existing) {
        existing.qty += 1;
      } else {
        const svc = catalogById.get(r.service_id);
        map.set(key, {
          service_id: r.service_id,
          service_name: svc?.name ?? `Service #${r.service_id}`,
          service_price: price,
          qty: 1,
        });
      }
    }
    const rows = Array.from(map.values());

    const price = Number(b.price) || 0;

    reset({
      name: b.name ?? '',
      price,
      start: b.start ?? '',
      end: b.end ?? '',
      services: rows,
    });
    setPickerOpen(false);
    // services derives from catalog.data which is already a dep.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, catalog.data, editPayload.data, reset]);

  const summary = useMemo(() => {
    const rows = (watchedServices ?? []) as FormValues['services'];
    const regular = rows.reduce(
      (s, r) => s + (Number(r.service_price) || 0) * (Number(r.qty) || 0),
      0,
    );
    const total = rows.reduce((s, r) => s + (Number(r.qty) || 0), 0);
    const pkgPrice = Number(watchedPrice) || 0;
    const save = Math.max(0, regular - pkgPrice);
    return { regular, total, save };
  }, [watchedServices, watchedPrice]);

  const addServiceRow = (id: number) => {
    if (!id) return;
    const svc = services.find((s) => s.id === id);
    if (!svc) return;
    append({
      service_id: svc.id,
      service_name: svc.name,
      service_price: Number(svc.price) || 0,
      qty: 1,
    });
  };

  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      // Backend contract is one row per session, so expand `qty`.
      const ids: number[] = [];
      const prices: number[] = [];
      for (const s of values.services) {
        const n = Math.max(1, Number(s.qty) || 1);
        for (let i = 0; i < n; i++) {
          ids.push(s.service_id);
          prices.push(s.service_price);
        }
      }
      const payload = {
        name: values.name,
        price: values.price,
        // Net price is the only authoring path now — keep `pricing_mode`
        // pinned to 'net' so the persisted column stays in sync with the
        // simplified UI. The legacy 'discount' option was removed
        // because we always quote a final number.
        pricing_mode: 'net',
        start: values.start || null,
        end: values.end || null,
        // Discounts are not applied to packages — locked off at the form layer.
        apply_discount: 0,
        // Tax treatment is centralized at the org level (sys-tax-treatment).
        // The backend ignores this for price math but the column is NOT NULL,
        // so send the canonical "Inclusive" id (3) to satisfy the schema.
        tax_treatment_type_id: 3,
        service_id: ids,
        service_price: prices,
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

          <div className="min-w-0">
            <Label htmlFor="add-service-trigger">Add service</Label>
            <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
              <PopoverTrigger asChild>
                <button
                  id="add-service-trigger"
                  type="button"
                  disabled={loading}
                  className="flex h-9 w-full items-center justify-between gap-2 rounded-lg bg-elevated px-3 text-[13px] ring-1 ring-inset ring-hairline transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                >
                  <span className="flex min-w-0 items-center gap-2 text-fg-subtle">
                    <Search className="size-3.5 shrink-0" />
                    <span className="truncate">Search and add a service…</span>
                  </span>
                  <ChevronDown className="size-3.5 shrink-0 text-fg-subtle" />
                </button>
              </PopoverTrigger>
              <PopoverContent
                inline
                align="start"
                className="w-[var(--radix-popover-trigger-width)] p-0"
              >
                <ComboPicker
                  title="Service"
                  options={services.map((s) => ({
                    id: s.id,
                    name: `${s.name} · ${fmt(Number(s.price) || 0)}`,
                  }))}
                  value=""
                  onChange={(id) => addServiceRow(Number(id))}
                />
              </PopoverContent>
            </Popover>
          </div>

          <div className="rounded-lg ring-1 ring-inset ring-hairline overflow-hidden">
            <div className="grid grid-cols-[1fr_112px_120px_36px] items-center gap-2 border-b border-hairline bg-surface px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
              <div>Service</div>
              <div className="text-center">Qty</div>
              <div className="text-right">Line total</div>
              <div />
            </div>
            {fields.length === 0 && (
              <div className="px-3 py-6 text-center text-[12.5px] text-fg-muted">
                No services yet — search above to add one.
              </div>
            )}
            <div className="divide-y divide-hairline/60">
              {fields.map((field, idx) => {
                const row = watchedServices?.[idx];
                const qty = Math.max(1, Number(row?.qty ?? field.qty) || 1);
                const unit = Number(row?.service_price ?? field.service_price) || 0;
                const line = unit * qty;
                const setQty = (next: number) =>
                  setValue(
                    `services.${idx}.qty`,
                    Math.min(99, Math.max(1, next)),
                    { shouldDirty: true, shouldValidate: false },
                  );
                return (
                  <div
                    key={field.id}
                    className="grid grid-cols-[1fr_112px_120px_36px] items-center gap-2 px-3 py-2 text-[13px]"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-fg">
                        {row?.service_name ?? field.service_name}
                      </div>
                      <div className="text-[11.5px] text-fg-subtle nums-tabular">
                        {fmt(unit)} each
                      </div>
                    </div>
                    <div className="flex items-center justify-center gap-0.5">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        onClick={() => setQty(qty - 1)}
                        disabled={qty <= 1}
                        className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg disabled:opacity-40 disabled:hover:bg-transparent"
                      >
                        <Minus className="size-3.5" />
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={99}
                        aria-label={`Quantity for service ${idx + 1}`}
                        className="no-spinner h-7 w-10 rounded-md bg-transparent text-center text-[13px] nums-tabular focus:outline-none focus:ring-2 focus:ring-accent-cyan/40"
                        {...register(`services.${idx}.qty`, { valueAsNumber: true })}
                      />
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() => setQty(qty + 1)}
                        disabled={qty >= 99}
                        className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg disabled:opacity-40 disabled:hover:bg-transparent"
                      >
                        <Plus className="size-3.5" />
                      </button>
                    </div>
                    <div className="text-right nums-tabular font-medium text-fg">
                      {fmt(line)}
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

          {/* Summary — read-only stat strip, not inputs */}
          <div className="grid grid-cols-3 divide-x divide-hairline rounded-lg bg-surface/40 ring-1 ring-inset ring-hairline">
            <div className="px-4 py-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">Regular</div>
              <div className="mt-0.5 text-[15px] font-semibold nums-tabular text-fg">
                {fmt(summary.regular)}
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">Sessions</div>
              <div className="mt-0.5 text-[15px] font-semibold nums-tabular text-fg">
                {summary.total}
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-success/80">You save</div>
              <div className="mt-0.5 text-[15px] font-semibold nums-tabular text-success">
                {summary.save > 0 ? fmt(summary.save) : '—'}
              </div>
            </div>
          </div>

          {/* Pricing — Net price is the only authoring path. Operator
              types the all-in package price; the derived "% off" hint
              keeps the savings visible without making them author it. */}
          <div className="flex flex-wrap items-center gap-3">
            <Label htmlFor="package-price" className="text-[12.5px] font-medium">
              Net price
            </Label>
            <Input
              id="package-price"
              type="number"
              step="0.01"
              min="0"
              disabled={loading}
              className="no-spinner h-9 w-32 nums-tabular"
              placeholder="0.00"
              aria-label="Package price"
              {...register('price')}
            />
            {summary.regular > 0 && (
              <span className="text-[12px] text-fg-subtle nums-tabular">
                ≈{' '}
                <span className="font-medium text-fg">
                  {Math.max(
                    0,
                    Math.round(
                      ((summary.regular - (Number(watchedPrice) || 0)) / summary.regular) *
                        1000,
                    ) / 10,
                  )}
                  %
                </span>{' '}
                off regular
              </span>
            )}
            {errors.price && (
              <span role="alert" className="text-[12px] text-danger">
                {errors.price.message}
              </span>
            )}
          </div>

          {/* Valid period — two date inputs share one labeled row */}
          <div>
            <Label htmlFor="package-start">
              Valid period <span className="text-danger">*</span>
            </Label>
            <div className="flex items-center gap-2">
              <label htmlFor="package-start" className="sr-only">Valid from</label>
              <Input
                id="package-start"
                type="date"
                disabled={loading}
                className="flex-1"
                {...register('start')}
              />
              <span aria-hidden className="text-fg-subtle text-[13px]">→</span>
              <label htmlFor="package-end" className="sr-only">Valid to</label>
              <Input
                id="package-end"
                type="date"
                disabled={loading}
                className="flex-1"
                {...register('end')}
              />
            </div>
            {errors.end && (
              <p role="alert" className="mt-1 text-[12px] text-danger">
                {errors.end.message}
              </p>
            )}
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
            <Button type="submit" size="sm" disabled={isSubmitting || mutation.isPending || loading || !isDirty}>
              {(isSubmitting || mutation.isPending) && <Loader2 className="size-3.5 animate-spin" />}
              {mode === 'create' ? 'Create' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
