import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, UserRound } from 'lucide-react';
import { api } from '@/lib/api';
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

/**
 * Unified create + edit form for leads. Same fields, same validation —
 * only the submit endpoint and modal copy change between modes.
 *
 * Field set mirrors the legacy form (resources/views/admin/leads/create.blade.php):
 *   name, phone, gender, city → centre (cascading), source, status,
 *   service → child service (cascading), referred_by, email
 *
 * Endpoints used:
 *   • GET  /api/leads/create                   — bundles all lookups in one
 *     call (cities, services, sources, statuses, employees, gender).
 *   • POST /api/appointments/load-locations    — centres for a given city
 *   • POST /api/leads/load_child_services      — child services for a service
 *   • POST /api/leads                          — create
 *   • PUT  /api/leads/{id}                     — update
 *   • GET  /api/leads/detail/{id}              — prefill on edit
 */

/* Required fields here are stricter than `StoreLeadRequest::rules()` on the
 * server. The reason: the `leads_services` table has NOT NULL on
 * `service_id`, but the request validation marks it nullable — so the
 * server happily accepts `service_id: null`, then the lead-create transaction
 * blows up at the DB layer with an integrity violation.
 *
 * Centre + Source aren't strictly DB-required, but the legacy admin form
 * marks them required and downstream reports rely on them being populated.
 *
 * CUTERA-REVIEW (backend): align StoreLeadRequest with the schema by
 * making service_id required, OR change LeadService::createLead to skip
 * the leads_services insert when no service is supplied. Until then, this
 * stricter SPA validation prevents the 500 error path. */
const schema = z.object({
  name: z.string().min(1, 'Name is required').max(255),
  phone: z.string().min(10, 'Phone must be at least 10 digits').max(15),
  gender: z.enum(['1', '2'], { errorMap: () => ({ message: 'Pick a gender' }) }),
  city_id: z.string().min(1, 'City is required'),
  location_id: z.string().min(1, 'Centre is required'),
  service_id: z.string().min(1, 'Category is required'),
  lead_source_id: z.string().min(1, 'Source is required'),
  email: z.string().email('Invalid email').or(z.literal('')).optional(),
  lead_status_id: z.string().optional(),
  child_service_id: z.string().optional(),
  referred_by: z.string().optional(),
  // Optional per plan §Lead form: department is a display-only segmentation
  // for the Marketing dashboard; existing leads may not have one.
  department_id: z.string().optional(),
});

type FormValues = z.infer<typeof schema>;

/** /api/leads/create envelope.data shape — verified by curl probe. */
type CreateFormData = {
  Services?: Record<string, string>;
  cities?: Record<string, string>;
  lead_sources?: Record<string, string>;
  lead_statuses?: Record<string, string>;
  employees?: Record<string, string>;
  gender?: Record<string, string>;
};

/** Cascading lookup envelope from POST endpoints. */
type DropdownResponse = { dropdown?: Record<string, string> | string[] };

type Named = { id?: number; name?: string };
type LeadDetail = {
  id: number;
  name?: string;
  phone?: string;
  email?: string | null;
  gender?: number;
  city?: Named | null;
  city_id?: number;
  towns?: Named | null;
  location_id?: number;
  referred_by?: number;
  lead_status?: Named | null;
  lead_source?: Named | null;
  lead_service?: Array<{ service?: Named | null; child_service_id?: number | null }>;
  department?: Named | null;
  department_id?: number | null;
};

type Mode = 'create' | 'edit';

interface LeadFormDialogProps {
  mode: Mode;
  /** Required when mode === 'edit' */
  leadId?: number | string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function LeadFormDialog({ mode, leadId, open, onOpenChange }: LeadFormDialogProps) {
  // Single fetch for all primary lookups.
  const formData = useQuery({
    queryKey: ['leads', 'create-form-data'],
    queryFn: () => api.get<CreateFormData>('/api/leads/create'),
    enabled: open,
    staleTime: 5 * 60_000,
  });

  // Separate flagged statuses query — /api/leads/create returns a flat
  // name map without the system flags, so we need this to know which IDs
  // to exclude from the user-pickable dropdown.
  const statusFlags = useQuery({
    queryKey: ['leads', 'statuses', 'v2'],
    queryFn: () =>
      api.get<Array<{ value: number; text: string; is_booked?: boolean; is_arrived?: boolean; is_converted?: boolean; is_junk?: boolean }>>(
        '/api/leads/lead_statuses',
        { raw: true },
      ),
    enabled: open,
    staleTime: 5 * 60_000,
  });

  // Edit mode prefill — shares cache with the drawer's detail query.
  const detail = useQuery({
    queryKey: ['leads', 'detail', leadId],
    queryFn: () => api.get<{ lead: LeadDetail }>(`/api/leads/detail/${leadId}`),
    enabled: open && mode === 'edit' && leadId != null,
  });

  // Medical / service departments — feeds the Marketing dashboard's
  // Department split. Cached for 5 minutes so the dropdown is instant
  // on repeat opens.
  const departments = useQuery({
    queryKey: ['leads', 'departments-lookup'],
    queryFn: () => api.get<Array<{ id: number; name: string }>>('/api/lead-departments/lookup'),
    enabled: open,
    staleTime: 5 * 60_000,
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors, isDirty },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { gender: '1' as const },
  });

  // Watched values drive the cascading lookups. RHF re-renders only the
  // bound fields, so this is cheap.
  const watchedCity = watch('city_id');
  const watchedService = watch('service_id');

  const centres = useQuery({
    queryKey: ['leads', 'centres-by-city', watchedCity],
    queryFn: () =>
      api.post<DropdownResponse>('/api/appointments/load-locations', {
        city_id: Number(watchedCity),
      }),
    enabled: open && !!watchedCity,
    staleTime: 5 * 60_000,
  });

  const childServices = useQuery({
    queryKey: ['leads', 'child-services', watchedService],
    queryFn: () =>
      // Backend reads camelCase: $request->serviceId (see
      // LeadsController::loadChildServices). Sending snake_case here
      // makes the int-cast resolve to 0, which `rootServices()` happens
      // to match (parent_id IS NULL OR = 0), so the dropdown silently
      // showed the parent categories. Match the legacy admin payload.
      api.post<DropdownResponse>('/api/leads/load_child_services', {
        serviceId: Number(watchedService),
      }),
    enabled: open && !!watchedService,
    staleTime: 5 * 60_000,
  });

  // Reset form when (a) opening in create mode or (b) edit data loads.
  //
  // Edit mode waits for `formData.data` too, otherwise the cities / services /
  // sources / statuses / employees lookups haven't mounted their <option> nodes
  // yet — and a native <select> silently drops a programmatic value when no
  // matching <option> is in the DOM. Centre + child-service still come in
  // through their own cascading queries (handled by the effects below), but
  // every other prefill field needs formData to be live before reset() fires.
  useEffect(() => {
    if (!open) return;
    if (mode === 'create') {
      reset({ gender: '1' as const });
    } else if (detail.data?.lead && formData.data) {
      const l = detail.data.lead;
      reset({
        name: l.name ?? '',
        phone: l.phone ?? '',
        email: l.email ?? '',
        gender: (l.gender === 2 ? '2' : '1') as '1' | '2',
        city_id: l.city?.id != null ? String(l.city.id) : (l.city_id != null ? String(l.city_id) : ''),
        location_id: l.location_id != null ? String(l.location_id) : '',
        lead_source_id: l.lead_source?.id != null ? String(l.lead_source.id) : '',
        lead_status_id: l.lead_status?.id != null ? String(l.lead_status.id) : '',
        service_id: l.lead_service?.[0]?.service?.id != null ? String(l.lead_service[0].service.id) : '',
        child_service_id: l.lead_service?.[0]?.child_service_id != null
          ? String(l.lead_service[0].child_service_id) : '',
        referred_by: l.referred_by != null ? String(l.referred_by) : '',
        department_id: l.department?.id != null
          ? String(l.department.id)
          : (l.department_id != null ? String(l.department_id) : ''),
      });
    }
  }, [open, mode, detail.data, formData.data, reset]);

  // When city changes, clear stale centre selection (unless prefilling).
  useEffect(() => {
    if (!open || mode === 'edit') return;
    setValue('location_id', '');
  }, [watchedCity, open, mode, setValue]);

  // Same for child service when service changes.
  useEffect(() => {
    if (!open || mode === 'edit') return;
    setValue('child_service_id', '');
  }, [watchedService, open, mode, setValue]);

  // Re-apply prefill values for cascading selects once their option lists
  // arrive. Native <select> drops a programmatic value when there's no
  // matching <option> in the DOM yet — and on edit-open we call reset()
  // before the centres/child-services queries resolve, so the saved
  // location_id / child_service_id silently fall through. When the data
  // finally lands, push the ID back into the form so the option pins.
  useEffect(() => {
    if (!open || mode !== 'edit' || !detail.data?.lead || !centres.data) return;
    const loc = detail.data.lead.location_id;
    if (loc != null) setValue('location_id', String(loc));
  }, [open, mode, detail.data, centres.data, setValue]);

  useEffect(() => {
    if (!open || mode !== 'edit' || !detail.data?.lead || !childServices.data) return;
    const cs = detail.data.lead.lead_service?.[0]?.child_service_id;
    if (cs != null) setValue('child_service_id', String(cs));
  }, [open, mode, detail.data, childServices.data, setValue]);

  const submit = useFormDialogMutation<unknown, FormValues, FormValues>({
    mutationFn: (values) => {
      const num = (v: string | undefined) => (v ? Number(v) : undefined);
      const body = {
        name: values.name,
        phone: values.phone,
        gender: Number(values.gender),
        city_id: Number(values.city_id),
        email: values.email || undefined,
        lead_source_id: num(values.lead_source_id),
        lead_status_id: num(values.lead_status_id),
        service_id: num(values.service_id),
        child_service_id: num(values.child_service_id),
        location_id: num(values.location_id),
        referred_by: num(values.referred_by),
        department_id: num(values.department_id),
      };
      return mode === 'create'
        ? api.post('/api/leads', body)
        : api.put(`/api/leads/${leadId}`, body);
    },
    invalidateKeys: [
      ['leads', 'datatable'],
      ...(mode === 'edit' && leadId != null ? [['leads', 'detail', leadId]] : []),
    ],
    successMessage: mode === 'create' ? 'Lead created.' : 'Lead updated.',
    errorFallback: mode === 'create' ? 'Could not create lead' : 'Could not update lead',
    setError,
    onClose: () => onOpenChange(false),
  });

  // Convert dropdown payload (object map or array) → ordered options.
  const optionsFrom = (raw?: Record<string, string> | string[]): Array<{ value: string; label: string }> => {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw.map((label, i) => ({ value: String(i), label }));
    return Object.entries(raw).map(([value, label]) => ({ value, label }));
  };

  const cities = optionsFrom(formData.data?.cities);
  const services = optionsFrom(formData.data?.Services);
  const sources = optionsFrom(formData.data?.lead_sources);
  // The /api/leads/create response gives status options as a flat name
  // map without flags. Cross-reference the flagged statuses query to drop
  // every system-derived status (Booked, Arrived, Converted, Junk) from
  // the user-pickable list.
  const flaggedStatusIds = useMemo(() => {
    const raw = statusFlags.data ?? [];
    return new Set(
      raw
        .filter((s) => s.is_booked || s.is_arrived || s.is_converted || s.is_junk)
        .map((s) => String(s.value)),
    );
  }, [statusFlags.data]);
  const statuses = optionsFrom(formData.data?.lead_statuses)
    .filter((s) => !flaggedStatusIds.has(String(s.value)));
  const employees = optionsFrom(formData.data?.employees);
  // Trust the backend response. `/api/appointments/load-locations` already
  // scopes by `ACL::getUserCentres()`, so any centre in the response is one
  // the user is allowed to pick. A previous client-side re-filter against the
  // cached `assigned_centre_ids` dropped every option whenever that cache
  // diverged from server ACL — including the demo superadmin case.
  const centresOpts = optionsFrom(centres.data?.dropdown);
  const childServicesOpts = optionsFrom(childServices.data?.dropdown);

  const isLoading = (mode === 'edit' && detail.isLoading) || formData.isLoading;
  const title = mode === 'create' ? 'Add a new lead' : 'Edit lead';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={UserRound}
          title={title}
          description={mode === 'create' ? 'Capture a new lead and route it to a centre.' : 'Update contact, service, or routing.'}
        />

        {isLoading ? (
          <div className="flex items-center justify-center px-5 py-10 text-fg-muted text-13">
            <Loader2 className="size-4 animate-spin mr-2" /> Loading form…
          </div>
        ) : (
          <>
            <form onSubmit={handleSubmit((v) => submit.mutate(v))} className="max-h-[70vh] overflow-y-auto px-5 py-4 space-y-3" noValidate>
              {/* Single dense grid — no section headers. Logical clusters
                  still read clearly via row order: contact, then geography,
                  then service, then tracking. */}
              <div className="grid grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-2">
                <FormField label="Full name" required error={errors.name?.message}>
                  <Input {...register('name')} placeholder="e.g. Ayesha Khan" autoComplete="name" className="h-9" />
                </FormField>
                <FormField label="Phone" required error={errors.phone?.message}>
                  <Input {...register('phone')} placeholder="0314 115 0209" inputMode="tel" autoComplete="tel" className="h-9" />
                </FormField>
                <FormField label="Gender" required error={errors.gender?.message}>
                  <Select {...register('gender')} className="h-9">
                    <option value="1">Male</option>
                    <option value="2">Female</option>
                  </Select>
                </FormField>
                <FormField label="Email" error={errors.email?.message}>
                  <Input {...register('email')} type="email" placeholder="optional" autoComplete="email" className="h-9" />
                </FormField>

                <FormField label="City" required error={errors.city_id?.message}>
                  <Select {...register('city_id')} className="h-9">
                    <option value="">Select a city</option>
                    {cities.map((c) => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                  </Select>
                </FormField>
                <FormField
                  label="Centre"
                  required
                  description={!watchedCity ? 'Pick a city first' : centres.isLoading ? 'Loading…' : undefined}
                  error={errors.location_id?.message}
                >
                  <Select {...register('location_id')} disabled={!watchedCity || centres.isLoading} className="h-9">
                    <option value="">{centresOpts.length ? 'Select a centre' : 'No centres'}</option>
                    {centresOpts.map((c) => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                  </Select>
                </FormField>

                <FormField label="Category" required error={errors.service_id?.message}>
                  <Select {...register('service_id')} className="h-9">
                    <option value="">Select a category</option>
                    {services.map((s) => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </Select>
                </FormField>
                <FormField
                  label="Service"
                  description={!watchedService ? 'Pick a category first' : childServices.isLoading ? 'Loading…' : (!childServicesOpts.length ? 'None' : undefined)}
                  error={errors.child_service_id?.message}
                >
                  <Select {...register('child_service_id')} disabled={!watchedService || childServices.isLoading || !childServicesOpts.length} className="h-9">
                    <option value="">—</option>
                    {childServicesOpts.map((c) => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                  </Select>
                </FormField>

                {/* Department is optional segmentation for the Marketing
                    dashboard's Department split — no forced value. Empty
                    list is silently hidden so tenants that haven't
                    seeded any departments don't see a stray empty picker. */}
                {(departments.data?.length ?? 0) > 0 && (
                  <FormField label="Department" description="Segmentation for the Marketing dashboard" error={errors.department_id?.message}>
                    <Select {...register('department_id')} className="h-9">
                      <option value="">—</option>
                      {(departments.data ?? []).map((d) => (
                        <option key={d.id} value={String(d.id)}>{d.name}</option>
                      ))}
                    </Select>
                  </FormField>
                )}

                <FormField label="Source" required error={errors.lead_source_id?.message}>
                  <Select {...register('lead_source_id')} className="h-9">
                    <option value="">Select a source</option>
                    {sources.map((s) => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Status" error={errors.lead_status_id?.message}>
                  <Select {...register('lead_status_id')} className="h-9">
                    <option value="">—</option>
                    {statuses.map((s) => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </Select>
                </FormField>

                <FormField label="Referred by" error={errors.referred_by?.message} className="sm:col-span-2">
                  <Select {...register('referred_by')} className="h-9">
                    <option value="">—</option>
                    {employees.map((e) => (
                      <option key={e.value} value={e.value}>{e.label}</option>
                    ))}
                  </Select>
                </FormField>
              </div>
            </form>

            <FormDialogFooter
              mode={mode}
              isSubmitting={submit.isPending}
              isDirty={isDirty}
              submitLabel={mode === 'create' ? 'Create lead' : 'Save changes'}
              onCancel={() => onOpenChange(false)}
              onSubmit={handleSubmit((v) => submit.mutate(v))}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
