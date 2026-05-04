import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Target } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import {
  Dialog,
  DialogContent,
  DialogHero,
} from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import type {
  CentreTarget,
  CentreTargetFormData,
  LoadCentresResponse,
} from './types';

interface Props {
  mode: 'create' | 'edit';
  centreTargetId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CentreTargetFormDialog({
  mode,
  centreTargetId,
  open,
  onOpenChange,
}: Props) {
  const existing = useQuery({
    queryKey: ['centre-targets', 'detail', centreTargetId],
    queryFn: () => api.get<CentreTarget>(`/api/centre_targets/${centreTargetId}`),
    enabled: open && mode === 'edit' && !!centreTargetId,
    refetchOnMount: 'always',
    staleTime: 0,
    gcTime: 0,
  });

  const ready = mode === 'create' || (!!existing.data && !existing.isFetching);

  return (
    <Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={Target}
          title={mode === 'create' ? 'Add centre target' : 'Edit centre target'}
          description="Monthly revenue targets per centre. Create once per month/year; re-save to upsert."
        />
        {ready ? (
          <CentreTargetFormBody
            key={mode === 'edit' ? `edit-${centreTargetId}` : 'create'}
            mode={mode}
            centreTargetId={centreTargetId}
            existing={mode === 'edit' ? existing.data ?? null : null}
            onClose={() => onOpenChange(false)}
          />
        ) : (
          <div className="px-5 py-4 space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CentreTargetFormBody({
  mode,
  centreTargetId,
  existing,
  onClose,
}: {
  mode: 'create' | 'edit';
  centreTargetId?: number;
  existing: CentreTarget | null;
  onClose: () => void;
}) {
  const formData = useQuery({
    queryKey: ['centre-targets', 'form-data'],
    queryFn: () => api.get<CentreTargetFormData>('/api/centre_targets/form-data'),
  });

  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth() + 1;

  const [month, setMonth] = useState<string>(() =>
    existing?.month != null ? String(existing.month) : String(currentMonth),
  );
  const [year, setYear] = useState<string>(() =>
    existing?.year != null ? String(existing.year) : String(currentYear),
  );
  const [workingDays, setWorkingDays] = useState<string>(() =>
    existing?.working_days != null ? String(existing.working_days) : '',
  );
  // Per-centre target amounts, keyed by location_id as string (so it maps
  // cleanly into the form-data submission shape).
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  // Touch flag — flips true on the first user-driven change to month,
  // year, working days, or any per-centre amount. Lets us disable Save
  // until the operator actually edits something. The seeding effect
  // (which populates amounts from server responses) doesn't flip it.
  const [touched, setTouched] = useState(false);

  // Refresh the centres list whenever month/year change. For edit, we
  // seed from the existing record's `centres` array the first time so
  // saved amounts render before the network returns.
  const centresQuery = useQuery({
    queryKey: ['centre-targets', 'centres', month, year],
    queryFn: () =>
      api.post<LoadCentresResponse>('/api/centre_targets/centres', {
        month: Number(month),
        year: Number(year),
      }),
    enabled: !!month && !!year,
  });

  // Seed amounts from incoming data sources. Priority: server-reported
  // `target_location` (always the freshest for the chosen month/year),
  // then the edit record's `centres` as a fallback on first render.
  useEffect(() => {
    const next: Record<string, string> = {};

    if (centresQuery.data?.target_location) {
      for (const row of Object.values(centresQuery.data.target_location)) {
        const id = String(row.location_id);
        const amt = Number(row.target_amount);
        next[id] = Number.isFinite(amt) && amt > 0 ? String(amt) : '';
      }
      setAmounts(next);
      if (centresQuery.data.center_target_working_days) {
        // Only seed working_days from the server response when the user
        // hasn't explicitly typed a value yet — preserves local edits on
        // month/year changes within the same session.
        setWorkingDays((prev) =>
          prev === '' && centresQuery.data?.center_target_working_days
            ? String(centresQuery.data.center_target_working_days)
            : prev,
        );
      }
      return;
    }

    // Fallback: first render of edit mode, use the record's own centres.
    if (mode === 'edit' && existing?.centres) {
      for (const c of existing.centres) {
        next[String(c.location_id)] = c.target_amount ? String(c.target_amount) : '';
      }
      setAmounts(next);
    }
  }, [centresQuery.data, mode, existing]);

  const centres = useMemo(() => {
    const rows = Object.values(centresQuery.data?.target_location ?? {});
    return rows.map((r) => ({
      id: String(r.location_id),
      name: r.location_name ?? `Centre #${r.location_id}`,
    }));
  }, [centresQuery.data?.target_location]);

  const total = useMemo(
    () =>
      Object.values(amounts).reduce((sum, v) => {
        const n = Number(v);
        return Number.isFinite(n) ? sum + n : sum;
      }, 0),
    [amounts],
  );

  const mutation = useFormDialogMutation<unknown, void>({
    mutationFn: () => {
      // Coerce to numbers; drop empty strings so the server sees null→0
      // defaults rather than "NaN" coming through the wire.
      const target_amount: Record<string, number> = {};
      for (const [id, val] of Object.entries(amounts)) {
        const n = Number(val);
        target_amount[id] = Number.isFinite(n) ? n : 0;
      }
      const body = {
        month: Number(month),
        year: Number(year),
        working_days: workingDays === '' ? null : Number(workingDays),
        target_amount,
      };
      // Both POST /create (upsert) and PATCH /{id} are accepted. Create
      // upserts by month+year+account, so it's safe in both modes — but
      // we prefer PATCH for edits so downstream audit logs show the
      // expected verb.
      return mode === 'create'
        ? api.post<unknown>('/api/centre_targets/create', body)
        : api.patch<unknown>(`/api/centre_targets/${centreTargetId}`, body);
    },
    invalidateKeys: [['centre-targets']],
    successMessage:
      mode === 'create' ? 'Centre target saved.' : 'Centre target updated.',
    errorFallback: 'Could not save centre target',
    onClose,
    onSuccessExtra: () => setFormError(null),
  });

  // Surface field-level error inline (no RHF here, so we capture it in
  // local state via a side-effect on the mutation error.)
  useEffect(() => {
    if (!mutation.error) return;
    const e = mutation.error as ApiError;
    setFormError(e.fieldErrors?.target_amount?.[0] ?? e.message ?? 'Could not save.');
  }, [mutation.error]);

  const disabledPickers = mode === 'edit';

  return (
    <>
      <div className="px-5 py-4 space-y-3 max-h-[70vh] overflow-y-auto">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <FormField label="Month" required>
            <Select
              value={month}
              onChange={(e) => {
                setMonth(e.target.value);
                setFormError(null);
                setTouched(true);
              }}
              disabled={disabledPickers || formData.isLoading}
              defaultValue={month}
            >
              <option value="">Select month…</option>
              {(formData.data?.months ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Year" required>
            <Select
              value={year}
              onChange={(e) => {
                setYear(e.target.value);
                setFormError(null);
                setTouched(true);
              }}
              disabled={disabledPickers || formData.isLoading}
              defaultValue={year}
            >
              <option value="">Select year…</option>
              {(formData.data?.years ?? []).map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Working days">
            <Input
              type="number"
              min="0"
              max="31"
              value={workingDays}
              onChange={(e) => {
                setWorkingDays(e.target.value);
                setTouched(true);
              }}
              placeholder="e.g. 26"
            />
          </FormField>
        </div>

        <div>
          <Label className="mb-1 block text-[11.5px] font-medium text-fg-muted">
            Targets per centre
          </Label>
          {centresQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : centresQuery.error ? (
            <div className="rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger ring-1 ring-inset ring-danger/20">
              Couldn't load centres: {(centresQuery.error as Error).message}
            </div>
          ) : centres.length === 0 ? (
            <div className="rounded-lg bg-surface px-3 py-4 text-center text-[12.5px] text-fg-muted">
              No active centres to target.
            </div>
          ) : (
            <div className="rounded-lg ring-1 ring-inset ring-hairline">
              <ul className="divide-y divide-hairline/70">
                {centres.map((c) => (
                  <li
                    key={c.id}
                    className="flex items-center gap-2 bg-elevated px-3 py-2"
                  >
                    <div className="min-w-0 flex-1 truncate text-[13px] text-fg">
                      {c.name}
                    </div>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={amounts[c.id] ?? ''}
                      onChange={(e) => {
                        setAmounts((prev) => ({ ...prev, [c.id]: e.target.value }));
                        setTouched(true);
                      }}
                      placeholder="0.00"
                      className="h-8 w-36 text-end"
                    />
                  </li>
                ))}
              </ul>
              <div className="flex items-center justify-between border-t border-hairline bg-surface/30 px-3 py-2 text-[12.5px]">
                <span className="text-fg-muted">Total</span>
                <span className="font-medium text-fg nums-tabular">
                  {total.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
              </div>
            </div>
          )}
        </div>

        {formError && (
          <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
            {formError}
          </div>
        )}
      </div>

      <FormDialogFooter
        isSubmitting={mutation.isPending}
        isDirty={touched}
        submitDisabled={centresQuery.isLoading}
        submitLabel={mode === 'create' ? 'Save' : 'Save changes'}
        onCancel={onClose}
        onSubmit={() => {
          if (!month || !year) {
            setFormError('Pick a month and year first.');
            return;
          }
          if (centres.length === 0) {
            setFormError('No centres available for this account.');
            return;
          }
          setFormError(null);
          mutation.mutate();
        }}
      />
    </>
  );
}
