import { useEffect, useState } from 'react';
import { Layers, Loader2, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { ServicePicker } from '@/components/discounts/service-picker';
import { ApiError } from '@/lib/api';
import {
  useDeleteAllocation,
  useSaveAllocation,
  useServicesForLocation,
  useVoucherTypeAllocations,
  type LocationTreeNode,
} from '@/lib/voucher-types-api';

/**
 * Voucher Type allocations.
 *
 * A voucher type isn't usable until it's allocated to one or more
 * (centre, service) combinations. The legacy admin reuses the discounts
 * pivot table (`discount_has_locations`), so the SPA reuses the same
 * service-picker primitive and the same /api/saveDervice + deleteDservice
 * endpoints — just keyed on `voucher_id`.
 */

interface Props {
  voucherId?: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface Draft {
  key: string;
  locationId: number;
  locationName: string;
  serviceIds: number[];
}

export function VoucherTypeAllocationsDialog({ voucherId, open, onOpenChange }: Props) {
  const [locationId, setLocationId] = useState<string>('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [stageError, setStageError] = useState<string | null>(null);

  const data = useVoucherTypeAllocations(open ? voucherId : null);
  const services = useServicesForLocation(
    open && locationId ? voucherId : null,
    locationId,
  );
  const saveMut = useSaveAllocation(voucherId);
  const deleteMut = useDeleteAllocation(voucherId);

  useEffect(() => {
    if (!open) {
      setLocationId('');
      setSelected(new Set());
      setDrafts([]);
      setStageError(null);
    }
  }, [open]);

  const tree = data.data?.location ?? {};
  const existing = data.data?.discount_has_location ?? [];
  const headerName = data.data?.discount?.name ?? '';

  const toggleService = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const addToDraft = () => {
    if (!voucherId || !locationId) return;
    if (selected.size === 0) {
      setStageError('Pick at least one service.');
      return;
    }
    const locName = findLocationName(tree, Number(locationId));
    setDrafts((prev) => [
      ...prev,
      {
        key: localId(),
        locationId: Number(locationId),
        locationName: locName,
        serviceIds: Array.from(selected),
      },
    ]);
    setStageError(null);
    setLocationId('');
    setSelected(new Set());
  };

  const removeDraft = (key: string) =>
    setDrafts((prev) => prev.filter((d) => d.key !== key));

  const commit = async () => {
    if (!voucherId) return;
    setStageError(null);
    // If the user filled the form but didn't click "Add to list", fold
    // that selection into the drafts so Save just works.
    const pending: Draft[] = [];
    if (locationId && selected.size > 0) {
      pending.push({
        key: localId(),
        locationId: Number(locationId),
        locationName: findLocationName(tree, Number(locationId)),
        serviceIds: Array.from(selected),
      });
    }
    const allDrafts = [...drafts, ...pending];
    if (allDrafts.length === 0) return;
    // Server takes one (location, service) row at a time. Walk the
    // drafts and fan out per service; remove only fully-saved drafts so
    // a partial failure leaves the rest visible to retry.
    const remaining = allDrafts.map((d) => ({ ...d, serviceIds: [...d.serviceIds] }));
    if (pending.length > 0) {
      setDrafts(allDrafts);
      setLocationId('');
      setSelected(new Set());
    }
    try {
      while (remaining.length > 0) {
        const next = remaining[0];
        while (next.serviceIds.length > 0) {
          const svc = next.serviceIds[0];
          await saveMut.mutateAsync({
            location_id: next.locationId,
            service_id: svc,
          });
          next.serviceIds.shift();
        }
        remaining.shift();
        setDrafts([...remaining]);
      }
      onOpenChange(false);
    } catch (err) {
      setStageError(
        err instanceof ApiError
          ? err.message
          : (err as Error).message || 'Could not save allocations.',
      );
      setDrafts(remaining.filter((d) => d.serviceIds.length > 0));
    }
  };

  const canSave = !!locationId && selected.size > 0;
  const totalCount = existing.length + drafts.length;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saveMut.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={Layers}
          title={headerName ? `“${headerName}” — where does it apply?` : 'Where does this voucher apply?'}
          description="Add a centre and pick the services covered. Operators can only issue this voucher at the centres listed below."
        />

        {data.isLoading ? (
          <div className="px-5 py-4"><Skeleton className="h-32 w-full" /></div>
        ) : (
          <div className="space-y-6 max-h-[65vh] overflow-y-auto px-5 py-4">
            <section>
              <div className="mb-3 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Allocations <span className="text-fg-muted">· {totalCount}</span>
                {drafts.length > 0 && (
                  <span className="ml-1 text-brand-blue">({drafts.length} pending)</span>
                )}
              </div>
              {totalCount === 0 ? (
                <div className="rounded-lg border border-dashed border-hairline px-3 py-6 text-center text-[12.5px] text-fg-muted">
                  No allocations yet — fill the form below and click Add to list.
                </div>
              ) : (
                <ul className="divide-y divide-hairline/60 rounded-lg ring-1 ring-inset ring-hairline">
                  {existing.map((a) => (
                    <li key={`saved-${a.id}`} className="flex items-start justify-between gap-2 px-3 py-2 text-[12.5px]">
                      <div className="min-w-0">
                        <div className="truncate text-fg">
                          {a.service?.name ?? `Service #${a.service_id}`}
                        </div>
                        <div className="text-fg-subtle">
                          {a.location?.city?.name ? `${a.location.city.name} — ` : ''}
                          {a.location?.name ?? `Centre #${a.location_id}`}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove allocation ${a.id}`}
                        onClick={() => deleteMut.mutate(a.id)}
                        disabled={deleteMut.isPending}
                        className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </li>
                  ))}
                  {drafts.map((d) => (
                    <li
                      key={d.key}
                      className="flex items-center justify-between gap-2 bg-brand-blue-soft/30 px-3 py-2 text-[12.5px]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-fg">{d.locationName}</span>
                          <Badge variant="brand">Pending</Badge>
                        </div>
                        <div className="text-fg-subtle">
                          {d.serviceIds.length} {d.serviceIds.length === 1 ? 'service' : 'services'}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label="Remove draft"
                        onClick={() => removeDraft(d.key)}
                        className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-lg ring-1 ring-inset ring-hairline">
              <div className="border-b border-hairline px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Add allocation
              </div>
              <div className="space-y-4 p-4">
                <div>
                  <Label htmlFor="vt-alloc-loc">Centre</Label>
                  <Select
                    id="vt-alloc-loc"
                    value={locationId}
                    onChange={(e) => {
                      setLocationId(e.target.value);
                      setSelected(new Set());
                    }}
                  >
                    <option value="">Choose centre…</option>
                    {Object.values(tree).map((region) => (
                      <optgroup key={region.id} label={region.optgroup}>
                        {Object.values(region.children).map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name.replace(/&nbsp;/g, '').trim()}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </Select>
                </div>

                {locationId && (
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <Label>Services</Label>
                      {selected.size > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelected(new Set())}
                          className="text-[11.5px] font-medium text-fg-subtle hover:text-fg"
                        >
                          Clear ({selected.size})
                        </button>
                      )}
                    </div>
                    {services.isLoading ? (
                      <Skeleton className="h-32 w-full" />
                    ) : (
                      <ServicePicker
                        nodes={services.data?.services ?? []}
                        selected={selected}
                        onToggle={toggleService}
                      />
                    )}
                  </div>
                )}

                {stageError && (
                  <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
                    {stageError}
                  </div>
                )}

                <div className="flex items-center justify-end pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={!canSave || saveMut.isPending}
                    onClick={addToDraft}
                  >
                    <Plus className="size-3.5" /> Add to list
                  </Button>
                </div>
              </div>
            </section>
          </div>
        )}

        <DialogFooter className="flex-col items-stretch gap-2 border-t border-hairline bg-surface/30 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-[12px] text-fg-subtle">
            {drafts.length > 0
              ? <><span className="font-medium text-fg">{drafts.length}</span> {drafts.length === 1 ? 'draft' : 'drafts'} ready to save{canSave ? ' (+1 in form)' : ''}</>
              : canSave
                ? <>Click Save to commit, or Add to list to stage another.</>
                : existing.length > 0
                  ? <>Pick a centre to add another allocation.</>
                  : <>Add allocations above, then Save.</>}
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={saveMut.isPending}
              onClick={() => {
                setDrafts([]);
                onOpenChange(false);
              }}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={(drafts.length === 0 && !canSave) || saveMut.isPending}
              onClick={commit}
            >
              {saveMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Save {drafts.length + (canSave ? 1 : 0) > 0 ? `(${drafts.length + (canSave ? 1 : 0)})` : ''}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

let _counter = 0;
function localId(): string {
  _counter += 1;
  return `vt-${Date.now().toString(36)}-${_counter}`;
}

function findLocationName(tree: Record<string, LocationTreeNode>, id: number): string {
  for (const region of Object.values(tree)) {
    for (const child of Object.values(region.children)) {
      if (child.id === id) return child.name.replace(/&nbsp;/g, '').trim();
    }
  }
  return `Centre #${id}`;
}
