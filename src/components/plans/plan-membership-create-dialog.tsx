import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Gift, Loader2, Search } from 'lucide-react';
import {
  fetchMembershipTypes,
  fetchPlanCreateData,
  saveMembershipPlan,
  searchMembershipCodes,
  type MembershipCode,
  type PatientSearchResult,
} from '@/lib/plan-api';
import { ApiError } from '@/lib/api';
import { useDebouncedValue } from '@/lib/use-debounced-value';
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
import { PlanHeaderPicker } from './plan-header-picker';

/**
 * Membership assign dialog.
 *
 * Different workflow from plan/bundle:
 *   - Single row (one membership per plan)
 *   - Server-pre-generated code (must be reserved at save; membership table
 *     gets patient_id set at that point)
 *   - Price = membership_type.amount; server computes tax on save
 *   - No per-row AJAX pre-stage; full payload goes through savepackages
 *
 * Legacy form-key shape (matches PlanService::storeMembershipData):
 *   package_memberships: [{
 *     membershipId, membershipCodeId,
 *     RegularPrice, Amount, Tax, DiscountName, Type, DiscountValue
 *   }]
 */

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lockedPatient?: PatientSearchResult;
};

export function PlanMembershipCreateDialog({ open, onOpenChange, lockedPatient }: Props) {
  const qc = useQueryClient();

  const [patient, setPatient] = useState<PatientSearchResult | null>(lockedPatient ?? null);
  const [locationId, setLocationId] = useState<string>('');
  const [appointmentId, setAppointmentId] = useState<string>('');

  // Patient-aware formdata fetch — same URL convention as the
  // plan/bundle dialog. Coalescing patient.id ?? 0 keeps "no patient"
  // and "patient X" as distinct React Query keys (undefined would be
  // stripped from the hash and collide with later fetches).
  const formData = useQuery({
    queryKey: ['plans', 'create', 'form-data', 'membership', patient?.id ?? 0],
    queryFn: () => fetchPlanCreateData(patient?.id),
    enabled: open,
    staleTime: 60_000,
  });

  const randomId = formData.data?.random_id ?? '';
  const paymentmodes = formData.data?.paymentmodes ?? {};

  const [membershipTypeId, setMembershipTypeId] = useState<string>('');
  const [codeQuery, setCodeQuery] = useState('');
  const debouncedCodeQuery = useDebouncedValue(codeQuery.trim(), 250);
  const [selectedCode, setSelectedCode] = useState<MembershipCode | null>(null);

  const [paymentMode, setPaymentMode] = useState<string>('');
  const [cashAmount, setCashAmount] = useState<string>('');

  useEffect(() => {
    if (lockedPatient) setPatient(lockedPatient);
  }, [lockedPatient]);

  const membershipTypes = useQuery({
    queryKey: ['plans', 'create', 'membership-types', locationId, patient?.id],
    queryFn: () => fetchMembershipTypes(Number(locationId), patient!.id),
    enabled: !!locationId && !!patient,
  });

  const codeMatches = useQuery({
    queryKey: ['plans', 'create', 'membership-codes', debouncedCodeQuery, membershipTypeId],
    queryFn: () =>
      searchMembershipCodes(debouncedCodeQuery, membershipTypeId ? Number(membershipTypeId) : undefined),
    enabled: debouncedCodeQuery.length >= 2 && !!membershipTypeId,
    staleTime: 15_000,
  });

  const selectedType = useMemo(
    () => (membershipTypes.data ?? []).find((t) => String(t.id) === membershipTypeId),
    [membershipTypes.data, membershipTypeId],
  );

  const regularPrice = Number(selectedType?.amount ?? 0);
  const total = regularPrice;
  const cashNumber = Number(cashAmount || 0);
  const balance = total - cashNumber;

  const save = useMutation({
    mutationFn: async () => {
      if (!patient || !locationId || !appointmentId || !membershipTypeId || !selectedCode) {
        throw new Error('All fields are required.');
      }
      if (cashNumber > 0 && !paymentMode) {
        throw new Error('Payment mode is required when a cash amount is entered.');
      }
      const resp = await saveMembershipPlan({
        random_id: randomId,
        patient_id: patient.id,
        location_id: Number(locationId),
        appointment_id: appointmentId,
        plan_type: 'membership',
        total: total.toFixed(2),
        package_memberships: [
          {
            membershipId: Number(membershipTypeId),
            membershipCodeId: selectedCode.id,
            RegularPrice: regularPrice.toFixed(2),
            Amount: regularPrice.toFixed(2),
            // Tax is computed server-side in addMembershipService/storeMembershipData;
            // we pass 0 here — the server's tax_price takes precedence on insert.
            Tax: '0',
          },
        ],
        payment_mode_id: paymentMode ? Number(paymentMode) : undefined,
        cash_amount: cashNumber || undefined,
      });
      if (!resp.status) throw new Error(resp.message ?? 'Save failed.');
      return resp;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['plans'] });
      qc.invalidateQueries({ queryKey: ['plans-global'] });
      setMembershipTypeId('');
      setSelectedCode(null);
      setCodeQuery('');
      setPaymentMode('');
      setCashAmount('');
      setAppointmentId('');
      onOpenChange(false);
    },
  });

  const handleClose = () => {
    if (save.isPending) return;
    setMembershipTypeId('');
    setSelectedCode(null);
    setCodeQuery('');
    setPaymentMode('');
    setCashAmount('');
    setAppointmentId('');
    if (!lockedPatient) setPatient(null);
    setLocationId('');
    onOpenChange(false);
  };

  const fmt = (n: number) =>
    n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && handleClose()}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden" aria-describedby={undefined}>
        <DialogHero
          icon={Gift}
          title="Assign membership"
          description="Pick a patient, centre, membership type, and unassigned code."
        />

        {formData.isLoading ? (
          <div className="px-5 py-4"><Skeleton className="h-60 w-full" /></div>
        ) : (
          <div className="max-h-[70vh] space-y-3 overflow-y-auto px-5 py-4">
            {/* Header: patient + arrived consultation. Shared with the
                plan/bundle dialog via PlanHeaderPicker — see its file
                for the full state machine (auto-select, blocker, branch
                derivation). Membership flow only needs to react to
                appointment changes by clearing its downstream selection
                (membership type + code). */}
            <PlanHeaderPicker
              lockedPatient={lockedPatient ?? null}
              patient={patient}
              onPatientChange={(next) => {
                // Patient swap or clear ⇒ wipe every downstream pick. The
                // membership type list, the unassigned code, the staged
                // payment — all of those were resolved against the
                // previous patient (eligibility, available codes, etc.).
                // Carrying them over could let an operator pre-stage a
                // Gold-tier code reservation for one patient and submit
                // it for another. Save is the only point that hits the
                // server, so no API teardown is needed here — just clear
                // the local state.
                const prevId = patient?.id ?? null;
                const nextId = next?.id ?? null;
                setPatient(next);
                if (prevId !== null && prevId !== nextId) {
                  setMembershipTypeId('');
                  setSelectedCode(null);
                  setCodeQuery('');
                  setPaymentMode('');
                  setCashAmount('');
                  setAppointmentId('');
                  setLocationId('');
                }
              }}
              appointmentId={appointmentId}
              onAppointmentChange={(nextApt, nextLoc) => {
                setAppointmentId(nextApt);
                if (nextLoc !== locationId) {
                  setLocationId(nextLoc);
                  setMembershipTypeId('');
                  setSelectedCode(null);
                }
              }}
              formData={formData.data}
              isFormDataLoading={formData.isLoading}
            />

            {/* Membership type + code */}
            <section className="rounded-lg border border-hairline bg-elevated p-3 space-y-3">
              <div>
                <Label htmlFor="ms-type">Membership type</Label>
                <Select
                  id="ms-type"
                  value={membershipTypeId}
                  onChange={(e) => {
                    setMembershipTypeId(e.target.value);
                    setSelectedCode(null);
                    setCodeQuery('');
                  }}
                  disabled={!locationId || membershipTypes.isLoading}
                >
                  <option value="">Select…</option>
                  {(membershipTypes.data ?? []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} · {fmt(Number(t.amount))}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <Label htmlFor="ms-code">Code</Label>
                {selectedCode ? (
                  <div className="mt-1 flex items-center gap-2 rounded-md bg-elevated px-3 py-2 text-[13px] text-fg ring-1 ring-inset ring-hairline">
                    <span className="font-mono">{selectedCode.code}</span>
                    <button
                      type="button"
                      aria-label="Clear code"
                      onClick={() => setSelectedCode(null)}
                      className="ml-auto text-fg-subtle hover:text-fg"
                    >
                      ×
                    </button>
                  </div>
                ) : (
                  <div className="relative mt-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
                    <input
                      id="ms-code"
                      type="search"
                      value={codeQuery}
                      onChange={(e) => setCodeQuery(e.target.value)}
                      placeholder="Search unassigned code…"
                      disabled={!membershipTypeId}
                      className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:opacity-50"
                    />
                    {debouncedCodeQuery.length >= 2 && codeMatches.data && codeMatches.data.length > 0 && (
                      <div className="absolute z-10 mt-1 w-full max-h-48 overflow-y-auto rounded-lg bg-elevated shadow-lg ring-1 ring-inset ring-hairline">
                        {codeMatches.data.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setSelectedCode(c);
                              setCodeQuery('');
                            }}
                            className="flex w-full items-center justify-between px-3 py-2 text-left text-[12.5px] font-mono transition-colors hover:bg-surface"
                          >
                            <span>{c.code}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {selectedType && (
                <div className="flex items-center justify-between rounded-md bg-elevated px-3 py-2 text-[12.5px] ring-1 ring-inset ring-hairline">
                  <span className="text-fg-subtle">Amount</span>
                  <span className="nums-tabular font-medium text-fg">{fmt(regularPrice)}</span>
                </div>
              )}
            </section>

            {/* Payment */}
            {selectedType && selectedCode && (
              <section className="rounded-lg border border-hairline bg-elevated p-3">
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                  Payment received
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                  <div>
                    <Label htmlFor="ms-payment-mode">Mode</Label>
                    <Select
                      id="ms-payment-mode"
                      value={paymentMode}
                      onChange={(e) => setPaymentMode(e.target.value)}
                    >
                      <option value="">None</option>
                      {Object.entries(paymentmodes).map(([id, name]) => (
                        <option key={id} value={id}>{name}</option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="ms-cash">Amount</Label>
                    <Input
                      id="ms-cash"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={cashAmount}
                      onChange={(e) => setCashAmount(e.target.value)}
                      disabled={!paymentMode}
                    />
                  </div>
                  <div>
                    <Label>Outstanding</Label>
                    <div
                      className={
                        'mt-1 rounded-md bg-elevated px-3 py-2 text-[13px] nums-tabular ring-1 ring-inset ring-hairline ' +
                        (balance > 0 ? 'text-warning' : 'text-fg')
                      }
                    >
                      {fmt(balance)}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {save.error && (
              <div role="alert" className="flex items-start gap-2 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>{save.error instanceof ApiError ? save.error.message : (save.error as Error).message}</span>
              </div>
            )}
          </div>
        )}

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={handleClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => save.mutate()}
            disabled={
              save.isPending ||
              !patient ||
              !locationId ||
              !appointmentId ||
              !membershipTypeId ||
              !selectedCode
            }
          >
            {save.isPending && <Loader2 className="size-4 animate-spin" />}
            Assign membership
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

