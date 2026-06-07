import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, UserCog } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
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

/**
 * Reassign the sold-by user for a service line on a plan.
 *
 * Two modes, picked by which id prop is non-null:
 *
 *   • `packageServiceId` — single `package_services` row. Used from the
 *     read-only detail dialog where each table row IS a service. Saves via
 *     `updatesoldby { package_service_id, sold_by }` and the backend
 *     updates that one row.
 *
 *   • `packageBundleId` — every service line under a `package_bundles`
 *     row gets the same new sold-by. Used from the edit dialog where
 *     each table row aggregates a bundle's sessions. The lookup fetches
 *     the bundle's child service ids in `package_services[]` and the save
 *     posts them all so a multi-session bundle stays internally
 *     consistent.
 *
 * Eligibility (patient-context ONLY, 2026-05-02 rule): the doctor on the
 * patient's most-recent arrived/converted consultancy at this centre, plus
 * doctors who treated this patient at this centre in the last 30 days, plus
 * the current sold-by (always kept for audit continuity on legacy/transferred
 * plans). NO allocation pool, NO FDM bypass — the Add-row and Reassign
 * dropdowns share one rule via PlanService::patientContextSoldByUsers
 * (called by getSoldByData here).
 */

type SoldByResp = {
  users: Record<string, string>;
  current_sold_by: number | null;
  package_services: { id: number; sold_by: number | null }[];
};

interface Props {
  packageId: number;
  /** Single-service mode (detail dialog). */
  packageServiceId?: number | null;
  /** Bundle mode (edit dialog) — updates every service line in the
   *  bundle in one save. Mutually exclusive with packageServiceId; if
   *  both are set, packageServiceId wins. */
  packageBundleId?: number | null;
  /** Configurable-discount group: when set, the lookup spans every
   *  bundle in the group and the save cascades across all of them so
   *  the whole group ends up with the same sold-by. Only meaningful in
   *  bundle mode (ignored in service mode). */
  configBundleIds?: number[] | null;
  locationId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PlanSoldByDialog({
  packageId,
  packageServiceId = null,
  packageBundleId = null,
  configBundleIds = null,
  locationId,
  open,
  onOpenChange,
}: Props) {
  const qc = useQueryClient();
  const [soldBy, setSoldBy] = useState<string>('');

  // packageServiceId wins if both are passed — single-row callers
  // shouldn't accidentally cascade to a whole bundle.
  const mode: 'service' | 'bundle' | null =
    packageServiceId != null ? 'service' : packageBundleId != null ? 'bundle' : null;

  // Stable key for config_bundle_ids so cache hits don't mix up groups.
  const configBundleKey = (configBundleIds ?? []).slice().sort((a, b) => a - b).join(',');

  const data = useQuery({
    queryKey: ['plans', 'sold-by-options', mode, packageServiceId, packageBundleId, configBundleKey, locationId],
    queryFn: () => {
      const params = new URLSearchParams();
      params.append('location_id', String(locationId));
      if (mode === 'service') params.append('package_service_id', String(packageServiceId));
      if (mode === 'bundle') params.append('package_bundle_id', String(packageBundleId));
      // PHP reads `config_bundle_ids[]` as a real array. Without the
      // bracket suffix Laravel's request parser would only keep the
      // last value and the whole-group cascade would silently
      // collapse back to single-bundle mode.
      if (mode === 'bundle' && configBundleIds && configBundleIds.length > 1) {
        for (const id of configBundleIds) {
          params.append('config_bundle_ids[]', String(id));
        }
      }
      return api.get<SoldByResp>(`/api/packages/getsoldbydata?${params.toString()}`);
    },
    enabled: open && mode !== null && !!locationId,
  });

  useEffect(() => {
    if (data.data?.current_sold_by != null) {
      setSoldBy(String(data.data.current_sold_by));
    }
  }, [data.data]);

  const save = useMutation({
    mutationFn: () => {
      if (mode === 'service') {
        return api.post('/api/packages/updatesoldby', {
          package_service_id: packageServiceId,
          sold_by: Number(soldBy),
        });
      }
      // Bundle mode: backend supports a `package_services` array so every
      // session in the bundle gets the new sold-by in one transaction —
      // matches the user's expectation of "I reassigned this row, all
      // its sessions should reflect the new doctor".
      const ids = (data.data?.package_services ?? []).map((ps) => ps.id);
      return api.post('/api/packages/updatesoldby', {
        package_services: ids,
        sold_by: Number(soldBy),
      });
    },
    onSuccess: () => {
      // Invalidate every surface that displays the sold-by name so the
      // parent re-renders with the new value without each caller having
      // to refetch manually.
      qc.invalidateQueries({ queryKey: ['plans', 'detail', packageId] });
      qc.invalidateQueries({ queryKey: ['plans', 'edit', 'form-data', packageId] });
      qc.invalidateQueries({ queryKey: ['plans', 'datatable'] });
      onOpenChange(false);
    },
  });

  const users = Object.entries(data.data?.users ?? {});

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !save.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden" aria-describedby={undefined}>
        <DialogHero
          icon={UserCog}
          title="Reassign sold by"
          description={
            mode === 'bundle' && configBundleIds && configBundleIds.length > 1
              ? 'Change the sold-by user across every service in this configurable-discount group.'
              : mode === 'bundle'
                ? 'Change which user is credited with the sale of every session in this bundle.'
                : 'Change which user is credited with the sale of this service line.'
          }
        />

        {data.isLoading ? (
          <div className="px-5 py-4"><Skeleton className="h-20 w-full" /></div>
        ) : (
          <div className="px-5 py-4 space-y-3">
            <div>
              <Label htmlFor="sold-by">Sold by</Label>
              <Select
                id="sold-by"
                value={soldBy}
                onChange={(e) => setSoldBy(e.target.value)}
                disabled={save.isPending}
              >
                <option value="">Select…</option>
                {users.map(([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </Select>
            </div>

            {save.error && (
              <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-12p5 text-danger ring-1 ring-inset ring-danger/20">
                {save.error instanceof ApiError ? save.error.message : (save.error as Error).message}
              </div>
            )}
          </div>
        )}

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={save.isPending}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => save.mutate()}
            disabled={save.isPending || data.isLoading || !soldBy}
          >
            {save.isPending && <Loader2 className="size-4 animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
