import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus, Trash2, Building2, Users } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHero,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import type {
  DoctorAllocationLookup,
  DoctorLocationAllocation,
  DoctorServiceTreeNode,
  DoctorServicesLookup,
  LocationDropdownNode,
} from './types';

/**
 * Allocate a doctor to location-service pairs.
 *
 *   GET  /api/doctors/locations/{id}     → location tree + existing pairs
 *   GET  /api/doctors/get-service        → service tree for the picked location
 *   POST /api/doctors/save_service       → add a pair
 *   POST /api/doctors/delete_service     → remove a pair
 *
 * Behaviour quirks honoured:
 *   • `save_service` takes a composite `id` — `"locationId,serviceId"`. The
 *     backend splits on comma before looking up the service row.
 *   • The service-list query param is the misleadingly-named `id` (not
 *     `location_id`). And the returned payload carries a typo —
 *     `locaiton_id_1`. Both preserved so we don't drift from the server.
 *   • A successful response lands with HTTP 200 *and* `status: false` when
 *     the service conflicts with an existing "all" or parent row; the api
 *     client's envelope-failure branch surfaces that as an ApiError.
 */
interface DoctorAllocateDialogProps {
  doctorId: number;
  doctorName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DoctorAllocateDialog({
  doctorId,
  doctorName,
  open,
  onOpenChange,
}: DoctorAllocateDialogProps) {
  const qc = useQueryClient();
  const [locationId, setLocationId] = useState<string>('');
  const [serviceId, setServiceId] = useState<string>('');

  // Reset the composer every time the dialog opens against a new doctor.
  useEffect(() => {
    if (open) {
      setLocationId('');
      setServiceId('');
    }
  }, [open, doctorId]);

  const lookup = useQuery({
    queryKey: ['doctors', 'allocate', doctorId],
    queryFn: () => api.get<DoctorAllocationLookup>(`/api/doctors/locations/${doctorId}`),
    enabled: open && doctorId != null,
  });

  const services = useQuery({
    queryKey: ['doctors', 'allocate', 'services', doctorId, locationId],
    queryFn: () =>
      api.get<DoctorServicesLookup>(
        `/api/doctors/get-service?doctor_id=${doctorId}&id=${encodeURIComponent(locationId)}`,
      ),
    enabled: open && !!locationId,
    staleTime: 30_000,
  });

  const locationOptions = useMemo(
    () => flattenLocations(lookup.data?.location),
    [lookup.data?.location],
  );

  const serviceOptions = useMemo(
    () => flattenServices(services.data?.services),
    [services.data?.services],
  );

  const existing = lookup.data?.doctor_has_location ?? [];

  const save = useMutation({
    mutationFn: () =>
      api.post<unknown>('/api/doctors/save_service', {
        doctor_id: doctorId,
        id: `${locationId},${serviceId}`,
      }),
    onSuccess: () => {
      toast.success('Service allocated');
      setServiceId('');
      qc.invalidateQueries({ queryKey: ['doctors', 'allocate', doctorId] });
    },
    onError: (err) => {
      // Server rejects with messages like "Service already exist!" or
      // "Parent Service / All Service already exist!" — surface verbatim.
      toast.error((err as ApiError).message || 'Could not allocate service');
    },
  });

  const remove = useMutation({
    mutationFn: (allocationId: number) =>
      api.post<unknown>('/api/doctors/delete_service', { id: allocationId }),
    onSuccess: () => {
      toast.error('Allocation removed');
      qc.invalidateQueries({ queryKey: ['doctors', 'allocate', doctorId] });
    },
    onError: (err) => {
      toast.error((err as ApiError).message || 'Could not remove allocation');
    },
  });

  const canSubmit = !!locationId && !!serviceId && !save.isPending;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !save.isPending && !remove.isPending && onOpenChange(false)}>
      {/* No `overflow-hidden` on DialogContent — that clips the inline-rendered
          Select popover (centres / services dropdowns) when its option list
          extends past the dialog edge. The hero's own `rounded-t-xl` keeps the
          gradient banding nicely against the dialog's top corners now that
          there's no parent clip. */}
      <DialogContent className="max-w-2xl p-0">
        <DialogHero
          className="rounded-t-xl"
          icon={Users}
          title="Allocate locations & services"
          description={<>Manage the centres and services <span className="font-medium text-fg">{doctorName}</span> can be booked for.</>}
        />

        {lookup.isLoading ? (
          <div className="space-y-2 px-5 py-4">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : lookup.error ? (
          <div role="alert" className="mx-5 my-4 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
            {(lookup.error as Error).message}
          </div>
        ) : (
          /* overflow-visible so the centre/service Select popovers — which
             render inline (see PopoverContent) to keep wheel scrolling
             working inside Radix Dialog — aren't clipped by the dialog
             body. Only the allocations list below needs to scroll when it
             grows long; the composer + dropdowns sit above it with no
             clipping ancestor. */
          <div className="px-5 py-4 space-y-4">
            {/* Composer — pick a centre, then a service, then Add. */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (canSubmit) save.mutate();
              }}
              className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
            >
              <div className="space-y-1">
                <Label className="text-[11.5px]">Centre</Label>
                <Select
                  value={locationId}
                  onChange={(e) => {
                    setLocationId(e.target.value);
                    setServiceId('');
                  }}
                  className="h-9"
                >
                  <option value="">Select a centre</option>
                  {locationOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-[11.5px]">Service</Label>
                <Select
                  value={serviceId}
                  onChange={(e) => setServiceId(e.target.value)}
                  className="h-9"
                  disabled={!locationId || services.isLoading}
                >
                  <option value="">
                    {!locationId
                      ? 'Pick a centre first'
                      : services.isLoading
                        ? 'Loading…'
                        : 'Select a service'}
                  </option>
                  {serviceOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.indent ? `   ${o.name}` : o.name}
                    </option>
                  ))}
                </Select>
              </div>
              <Button type="submit" size="sm" disabled={!canSubmit}>
                {save.isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Plus className="size-3.5" />
                )}
                Add
              </Button>
            </form>

            {/* Existing allocations list */}
            <div className="rounded-lg ring-1 ring-inset ring-hairline overflow-hidden">
              <div className="flex items-center justify-between border-b border-hairline px-3 py-2 bg-surface/50">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                  Current allocations
                </h3>
                <span className="text-[11px] text-fg-subtle nums-tabular">
                  {existing.length} record{existing.length === 1 ? '' : 's'}
                </span>
              </div>

              {existing.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
                  <Building2 className="size-5 text-fg-subtle" />
                  <div className="mt-2 text-[13px] font-medium text-fg">No allocations yet</div>
                  <div className="mt-0.5 max-w-xs text-[12px] text-fg-muted">
                    Pick a centre and service above to add the first one.
                  </div>
                </div>
              ) : (
                <ul className="max-h-[40vh] divide-y divide-hairline/70 overflow-y-auto">
                  {existing.map((row) => (
                    <AllocationRow
                      key={row.id}
                      row={row}
                      onDelete={() => remove.mutate(row.id)}
                      deleting={remove.isPending}
                    />
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AllocationRow({
  row,
  onDelete,
  deleting,
}: {
  row: DoctorLocationAllocation;
  onDelete: () => void;
  deleting: boolean;
}) {
  const locationLabel = row.location?.name
    ? stripCityPrefix(row.location.name)
    : `Location #${row.location_id}`;
  const serviceLabel = row.service?.name ?? `Service #${row.service_id}`;

  return (
    <li className="flex items-center gap-3 px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium text-fg">{serviceLabel}</div>
        <div className="truncate text-[11.5px] text-fg-subtle">{locationLabel}</div>
      </div>
      <button
        type="button"
        aria-label="Remove allocation"
        title="Remove"
        onClick={() => {
          if (window.confirm('Remove this allocation?')) onDelete();
        }}
        disabled={deleting}
        className={cn(
          'inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors',
          'hover:bg-surface hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
          'disabled:opacity-50',
        )}
      >
        {deleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
      </button>
    </li>
  );
}

/**
 * Flatten the location tree into `{ id, name }` pairs. The dropdown shows
 * the bare location name — region wrappers are walked but their label is
 * dropped, and the legacy `<city> - <name>` prefix from the backend's
 * `full_address` accessor is trimmed too. Mirrors the users-form treatment.
 */
function flattenLocations(
  raw:
    | Array<LocationDropdownNode>
    | Record<string, LocationDropdownNode | string>
    | undefined,
): Array<{ id: string; name: string }> {
  if (!raw) return [];
  const nodes: LocationDropdownNode[] = Array.isArray(raw)
    ? raw
    : Object.entries(raw).map(([id, v]) =>
        typeof v === 'string' ? { id, name: v } : ({ ...v, id: v.id ?? id } as LocationDropdownNode),
      );

  const out: Array<{ id: string; name: string }> = [];
  for (const node of nodes) {
    const children = node.children;
    if (children && (Array.isArray(children) ? children.length : Object.keys(children).length)) {
      const items = Array.isArray(children) ? children : Object.values(children);
      for (const c of items) {
        const label = stripCityPrefix((c.name ?? '').replace(/&nbsp;/g, '').trim()) || `#${c.id}`;
        out.push({ id: String(c.id), name: label });
      }
      continue;
    }
    out.push({
      id: String(node.id),
      name:
        stripCityPrefix(
          (node.name ?? node.optgroup ?? `#${node.id}`).replace(/&nbsp;/g, '').trim(),
        ) || `#${node.id}`,
    });
  }
  return out;
}

/**
 * The backend's `Locations::full_address` accessor renders as
 * `"<city> - <location-name>"`. Operators here only need the location name,
 * so trim everything up to and including the first ` - `. Other consumers
 * of the same accessor still get the prefixed string.
 */
function stripCityPrefix(s: string): string {
  const idx = s.indexOf(' - ');
  return idx >= 0 ? s.slice(idx + 3).trim() : s;
}

/**
 * Flatten the service tree one level deep. Parents render un-indented,
 * children indented — matches what the legacy admin does via &nbsp;s
 * in option text. Also collapses the special "All Services" row to the
 * top so it's easy to spot.
 */
function flattenServices(
  raw: Record<string, DoctorServiceTreeNode> | DoctorServiceTreeNode[] | undefined,
): Array<{ id: string; name: string; indent: boolean }> {
  if (!raw) return [];
  const nodes = Array.isArray(raw) ? raw : Object.values(raw);
  const out: Array<{ id: string; name: string; indent: boolean }> = [];
  for (const node of nodes) {
    out.push({ id: String(node.id), name: node.name, indent: false });
    const kids = node.children;
    if (!kids) continue;
    for (const c of Object.values(kids)) {
      out.push({ id: String(c.id), name: c.name, indent: true });
    }
  }
  return out;
}
