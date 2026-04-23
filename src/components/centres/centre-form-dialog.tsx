import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Building, ImageIcon, Loader2, Upload, X } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { ServicePicker, type ServiceNode } from '@/components/discounts/service-picker';
import type { Region } from '@/components/regions/types';
import type { CityDropdownItem } from '@/components/cities/types';
import type { Centre } from './types';

/**
 * Services catalog payload from legacy `GET /api/locations/create` and
 * `GET /api/locations/{id}/edit`. Only the fields we actually read are
 * typed — `cities`, `location`, etc. come along for the ride on the
 * edit variant but we already have those from `/api/centres/{id}`.
 */
type ServicesCatalog = {
  services: ServiceNode[];
  service_location?: number[];
};

interface Props {
  mode: 'create' | 'edit';
  centreId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Validated against StoreCentreRequest / UpdateCentreRequest backend rules.
 *   name, fdo_name, fdo_phone, address, google_map, ntn, stn, city_id:
 *     required.
 *   tax_percentage, parent_id, file (logo), active: optional.
 *
 * `region_id` is a UI-only helper to scope the city dropdown — the
 * backend derives region from city at save time, so we do NOT submit it.
 */
const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(255),
  region_id: z.string().min(1, 'Region is required'),
  city_id: z.string().min(1, 'City is required'),
  fdo_name: z.string().trim().min(1, 'FDO name is required').max(255),
  fdo_phone: z.string().trim().min(1, 'FDO phone is required').max(50),
  address: z.string().trim().min(1, 'Address is required').max(1000),
  google_map: z.string().trim().min(1, 'Google Map is required').max(2000),
  ntn: z.string().trim().min(1, 'NTN is required').max(100),
  stn: z.string().trim().min(1, 'STN is required').max(100),
  tax_percentage: z
    .string()
    .trim()
    .refine((v) => v === '' || (!Number.isNaN(Number(v)) && Number(v) >= 0 && Number(v) <= 100), {
      message: 'Tax percentage must be between 0 and 100',
    }),
  active: z.enum(['0', '1']),
});

type Values = z.infer<typeof schema>;

const CREATE_DEFAULTS: Values = {
  name: '',
  region_id: '',
  city_id: '',
  fdo_name: '',
  fdo_phone: '',
  address: '',
  google_map: '',
  ntn: '',
  stn: '',
  tax_percentage: '',
  active: '1',
};

export function CentreFormDialog({ mode, centreId, open, onOpenChange }: Props) {
  const existing = useQuery({
    queryKey: ['centres', 'detail', centreId],
    queryFn: () => api.get<Centre>(`/api/centres/${centreId}`),
    enabled: open && mode === 'edit' && !!centreId,
    refetchOnMount: 'always',
    staleTime: 0,
    gcTime: 0,
  });

  const ready =
    mode === 'create' || (!!existing.data && !existing.isFetching);

  return (
    <Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={Building}
          title={mode === 'create' ? 'Add centre' : 'Edit centre'}
          description="Physical locations where services are delivered."
        />

        {ready ? (
          <CentreFormBody
            key={mode === 'edit' ? `edit-${centreId}` : 'create'}
            mode={mode}
            centreId={centreId}
            initial={
              mode === 'edit' && existing.data
                ? {
                    name: existing.data.name ?? '',
                    region_id: String(existing.data.region_id ?? ''),
                    city_id: String(existing.data.city_id ?? ''),
                    fdo_name: existing.data.fdo_name ?? '',
                    fdo_phone: existing.data.fdo_phone ?? '',
                    address: existing.data.address ?? '',
                    google_map: existing.data.google_map ?? '',
                    ntn: existing.data.ntn ?? '',
                    stn: existing.data.stn ?? '',
                    tax_percentage:
                      existing.data.tax_percentage != null
                        ? String(existing.data.tax_percentage)
                        : '',
                    active: existing.data.active ? '1' : '0',
                  }
                : CREATE_DEFAULTS
            }
            initialLogoUrl={existing.data?.image_url ?? null}
            initialServiceIds={existing.data?.service_ids ?? []}
            onClose={() => onOpenChange(false)}
          />
        ) : (
          <div className="px-5 py-4 space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CentreFormBody({
  mode,
  centreId,
  initial,
  initialLogoUrl,
  initialServiceIds,
  onClose,
}: {
  mode: 'create' | 'edit';
  centreId?: number;
  initial: Values;
  initialLogoUrl: string | null;
  initialServiceIds: number[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(initialLogoUrl);
  const [logoCleared, setLogoCleared] = useState(false);
  const [selectedServices, setSelectedServices] = useState<Set<number>>(
    () => new Set(initialServiceIds),
  );

  const regions = useQuery({
    queryKey: ['regions', 'dropdown'],
    queryFn: () => api.get<Region[]>('/api/regions/dropdown'),
  });

  // Services catalog. The new /api/centres surface doesn't expose a
  // generic services tree for picker population, so we fall back to the
  // legacy admin endpoints that already ship one. Same backend table,
  // same account scoping — no divergence risk.
  const servicesCatalog = useQuery({
    queryKey: ['centres', 'services-catalog', mode === 'edit' ? centreId : 'create'],
    queryFn: () => {
      const url =
        mode === 'edit' && centreId
          ? `/api/locations/${centreId}/edit`
          : '/api/locations/create';
      return api.get<ServicesCatalog>(url);
    },
  });

  // Flatten every id in the tree so the "All Services" master toggle
  // can cascade selection in either direction. Also locate the
  // "All Services" node itself (the backend unshifts it to the front
  // with name "All Services" / slug "all" — we match on name since
  // slug isn't typed on ServiceNode).
  const { allServiceIds, allServicesNodeId } = useMemo(() => {
    const ids = new Set<number>();
    const nodes = servicesCatalog.data?.services ?? [];
    const walk = (n: ServiceNode) => {
      ids.add(n.id);
      n.children?.forEach(walk);
    };
    nodes.forEach(walk);
    const allNode = nodes.find(
      (n) => n.name?.toLowerCase() === 'all services',
    );
    return { allServiceIds: ids, allServicesNodeId: allNode?.id };
  }, [servicesCatalog.data?.services]);

  const handleServiceToggle = (id: number) => {
    setSelectedServices((prev) => {
      const next = new Set(prev);
      const isMaster = allServicesNodeId !== undefined && id === allServicesNodeId;

      if (isMaster) {
        // Master toggle: represent "all selected" with ONLY the master id
        // — backend's generateservicearray special-cases this and stores a
        // single service_has_locations row for the `all` service. Keeping
        // the set to {masterId} also makes the chip strip show one pill.
        if (next.has(id)) next.clear();
        else {
          next.clear();
          next.add(id);
        }
        return next;
      }

      // Toggling a specific service. If the master was currently holding
      // the selection, expand it to concrete non-master ids first so the
      // user's toggle has something to act on.
      if (allServicesNodeId !== undefined && next.has(allServicesNodeId)) {
        next.delete(allServicesNodeId);
        allServiceIds.forEach((i) => {
          if (i !== allServicesNodeId) next.add(i);
        });
      }

      if (next.has(id)) next.delete(id);
      else next.add(id);

      // Collapse: if the user has now individually checked every other
      // service, switch back to the single master representation.
      if (allServicesNodeId !== undefined) {
        const nonMasterIds = Array.from(allServiceIds).filter(
          (i) => i !== allServicesNodeId,
        );
        const allChildrenPicked =
          nonMasterIds.length > 0 && nonMasterIds.every((i) => next.has(i));
        if (allChildrenPicked) {
          nonMasterIds.forEach((i) => next.delete(i));
          next.add(allServicesNodeId);
        }
      }
      return next;
    });
  };

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: initial,
  });

  const selectedRegionId = watch('region_id');

  const cities = useQuery({
    queryKey: ['cities', 'dropdown', selectedRegionId || 'all'],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (selectedRegionId) qs.set('region_id', selectedRegionId);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return api.get<CityDropdownItem[]>(`/api/cities/dropdown${suffix}`);
    },
  });

  const citiesForRegion = cities.data ?? [];
  const currentCityId = watch('city_id');
  const cityStillValid = useMemo(
    () =>
      !currentCityId ||
      citiesForRegion.some((c) => String(c.id) === currentCityId),
    [citiesForRegion, currentCityId],
  );
  if (!cityStillValid && !cities.isLoading) {
    setValue('city_id', '', { shouldDirty: true, shouldValidate: false });
  }

  const pickLogo = (file: File | null) => {
    setLogoFile(file);
    setLogoCleared(false);
    if (file) {
      const reader = new FileReader();
      reader.onload = (e) => setLogoPreview(e.target?.result as string);
      reader.readAsDataURL(file);
    } else {
      setLogoPreview(initialLogoUrl);
    }
  };

  const clearLogo = () => {
    setLogoFile(null);
    setLogoPreview(null);
    setLogoCleared(true);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const mutation = useMutation({
    mutationFn: (v: Values) => {
      const fd = new FormData();
      fd.append('name', v.name);
      fd.append('city_id', v.city_id);
      fd.append('fdo_name', v.fdo_name);
      fd.append('fdo_phone', v.fdo_phone);
      fd.append('address', v.address);
      fd.append('google_map', v.google_map);
      fd.append('ntn', v.ntn);
      fd.append('stn', v.stn);
      if (v.tax_percentage !== '') fd.append('tax_percentage', v.tax_percentage);
      fd.append('active', v.active);
      // Services list — one `services[]` entry per selected id. The
      // backend validates `services.*` as integers.
      for (const id of selectedServices) fd.append('services[]', String(id));
      // Backend rule name is `file`, not `logo`.
      if (logoFile) fd.append('file', logoFile);
      if (logoCleared) fd.append('remove_logo', '1');

      if (mode === 'create') {
        return api.post<Centre>('/api/centres/create', fd);
      }
      // Laravel's router doesn't parse multipart on PATCH — use POST
      // with `_method=PATCH` spoof so validation + file parsing work.
      fd.append('_method', 'PATCH');
      return api.post<Centre>(`/api/centres/${centreId}`, fd);
    },
    onSuccess: () => {
      toast.success(mode === 'create' ? 'Centre created.' : 'Centre updated.');
      qc.invalidateQueries({ queryKey: ['centres'] });
      onClose();
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        for (const [field, messages] of Object.entries(err.fieldErrors)) {
          if (field in schema.shape) {
            setError(field as keyof Values, { message: messages[0] });
            return;
          }
        }
      }
      toast.error((err as ApiError).message || 'Could not save centre');
    },
  });

  return (
    <>
      <form
        onSubmit={handleSubmit((v) => mutation.mutate(v))}
        className="px-5 py-4 space-y-3 max-h-[70vh] overflow-y-auto"
      >
        <Field label="Centre name" error={errors.name?.message} required>
          <Input {...register('name')} placeholder="e.g. Dubai Marina Clinic" />
        </Field>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Region" error={errors.region_id?.message} required>
            <Select
              {...register('region_id')}
              defaultValue={initial.region_id}
              disabled={regions.isLoading}
            >
              <option value="">Select a region…</option>
              {(regions.data ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="City" error={errors.city_id?.message} required>
            <Select
              {...register('city_id')}
              defaultValue={initial.city_id}
              disabled={!selectedRegionId || cities.isLoading}
            >
              <option value="">
                {!selectedRegionId
                  ? 'Pick a region first…'
                  : cities.isLoading
                    ? 'Loading cities…'
                    : citiesForRegion.length === 0
                      ? 'No cities in this region'
                      : 'Select a city…'}
              </option>
              {citiesForRegion.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <Field label="Address" error={errors.address?.message} required>
          <Input {...register('address')} placeholder="Street, building, landmark…" />
        </Field>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="FDO name" error={errors.fdo_name?.message} required>
            <Input {...register('fdo_name')} placeholder="Front-desk officer" />
          </Field>
          <Field label="FDO phone" error={errors.fdo_phone?.message} required>
            <Input {...register('fdo_phone')} placeholder="+971…" />
          </Field>
        </div>

        <Field label="Google Map URL" error={errors.google_map?.message} required>
          <Input
            {...register('google_map')}
            placeholder="https://maps.google.com/…"
          />
        </Field>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="NTN" error={errors.ntn?.message} required>
            <Input {...register('ntn')} />
          </Field>
          <Field label="STN" error={errors.stn?.message} required>
            <Input {...register('stn')} />
          </Field>
          <Field label="Tax %" error={errors.tax_percentage?.message}>
            <Input
              type="number"
              step="0.01"
              min="0"
              max="100"
              {...register('tax_percentage')}
              placeholder="e.g. 5"
            />
          </Field>
        </div>

        <div>
          <Label className="mb-1 block text-[11.5px] font-medium text-fg-muted">
            Services
          </Label>
          {servicesCatalog.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : servicesCatalog.error ? (
            <div className="rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger ring-1 ring-inset ring-danger/20">
              Couldn't load services: {(servicesCatalog.error as Error).message}
            </div>
          ) : (
            <ServicePicker
              nodes={servicesCatalog.data?.services ?? []}
              selected={selectedServices}
              onToggle={handleServiceToggle}
              placeholder="Filter services…"
            />
          )}
        </div>

        <div>
          <Label className="mb-1 block text-[11.5px] font-medium text-fg-muted">Logo</Label>
          <div className="flex items-center gap-3">
            <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-surface ring-1 ring-inset ring-hairline">
              {logoPreview ? (
                <img
                  src={logoPreview}
                  alt="Logo preview"
                  className="h-full w-full object-contain"
                />
              ) : (
                <ImageIcon className="size-5 text-fg-subtle" aria-hidden />
              )}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="size-3.5" /> Upload
                </Button>
                {logoPreview && (
                  <Button type="button" variant="ghost" size="sm" onClick={clearLogo}>
                    <X className="size-3.5" /> Remove
                  </Button>
                )}
              </div>
              <p className="text-[11px] text-fg-subtle">
                PNG, JPG, WEBP or SVG, up to 5MB.
              </p>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                pickLogo(file);
              }}
            />
          </div>
        </div>

        <Field label="Status" error={errors.active?.message}>
          <Switch defaultValue={initial.active} {...register('active')} />
        </Field>
      </form>

      <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onClose}
          disabled={mutation.isPending}
        >
          Cancel
        </Button>
        <Button
          size="sm"
          onClick={handleSubmit((v) => mutation.mutate(v))}
          disabled={mutation.isPending}
        >
          {mutation.isPending && <Loader2 className="size-4 animate-spin" />}
          {mode === 'create' ? 'Create' : 'Save changes'}
        </Button>
      </DialogFooter>
    </>
  );
}

function Field({
  label,
  error,
  required,
  children,
}: {
  label: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <Label className="mb-1 block text-[11.5px] font-medium text-fg-muted">
        {label}
        {required && <span className="ml-0.5 text-danger">*</span>}
      </Label>
      {children}
      {error && <div className="mt-1 text-[11px] text-danger">{error}</div>}
    </div>
  );
}
