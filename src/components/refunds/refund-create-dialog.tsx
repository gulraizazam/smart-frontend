import { useEffect, useMemo, useState } from 'react';
import { Loader2, RotateCcw, Search, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { searchPatients, type PatientSearchResult } from '@/lib/plan-api';
import {
  paymentModesToList,
  useRefundCalculation,
  usePlansForPatient,
  useStoreRefund,
  type RefundCalculation,
} from '@/lib/refunds-api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHero } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';

interface Props {
  /** Pass an id to pre-select the plan and skip patient/plan pickers. Pass
   *  null when the dialog is opened from a top-level "Add refund" button —
   *  the operator will pick a patient first, then a plan. */
  packageId: number | null;
  /** When `packageId` is given by the caller, this can also be passed so
   *  the SPA can attribute the refund to the patient (echoed back to the
   *  backend's `patient_id` field). When `packageId` is null, the dialog
   *  derives this from the patient picker. */
  patientId?: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function useDebounced<T>(value: T, delay = 300): T {
  const [out, setOut] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setOut(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return out;
}

/**
 * Refund creation dialog. Two modes:
 *
 *   Preset:  caller supplies `packageId` → goes straight to calculation +
 *            form. Used by the "Refund" button on a row.
 *   Standalone:  caller passes `packageId={null}` → operator picks a
 *            patient (typeahead) and one of their plans before the form
 *            unlocks. Used by the "Add refund" button at the top of /refunds.
 */
export function RefundCreateDialog({ packageId, patientId, open, onOpenChange }: Props) {
  const presetMode = packageId !== null;

  // ─── Patient + plan picker state (only used in standalone mode) ───
  const [pickedPatient, setPickedPatient] = useState<PatientSearchResult | null>(null);
  const [pickedPlanId, setPickedPlanId] = useState<number | null>(null);

  const effectivePatientId =
    pickedPatient?.id ?? (patientId ?? null);
  const effectivePackageId = packageId ?? pickedPlanId ?? null;

  const calc = useRefundCalculation(open ? effectivePackageId : null);
  const storeMut = useStoreRefund();

  const calcEnvelope = calc.data;
  const calcOk = calcEnvelope?.status === true;
  const calcData: RefundCalculation | null = calcOk ? calcEnvelope.data : null;
  const calcMsg = calcEnvelope && !calcOk
    ? calcEnvelope.message ?? (calcEnvelope as { msg?: string }).msg ?? 'Unable to calculate refund.'
    : null;

  // ─── Form state ───
  const [refundAmount, setRefundAmount] = useState<string>('');
  const [paymentModeId, setPaymentModeId] = useState<string>('');
  const [refundNote, setRefundNote] = useState('');
  const [createdAt, setCreatedAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [caseSettled, setCaseSettled] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const paymentModes = useMemo(
    () => (calcData ? paymentModesToList(calcData.paymentmodes) : []),
    [calcData],
  );

  // Default the refund amount to the calculated refundable amount once it
  // arrives, but only if the operator hasn't started typing.
  useEffect(() => {
    if (calcData && refundAmount === '') {
      setRefundAmount(String(calcData.refundable_amount));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calcData]);

  // Reset on close.
  useEffect(() => {
    if (!open) {
      setPickedPatient(null);
      setPickedPlanId(null);
      setRefundAmount('');
      setPaymentModeId('');
      setRefundNote('');
      setCreatedAt(new Date().toISOString().slice(0, 10));
      setCaseSettled(false);
      setError(null);
    }
  }, [open]);

  // When the operator switches to a different plan, drop the prior amount
  // so the default re-applies from the new calculation.
  useEffect(() => {
    if (!presetMode) {
      setRefundAmount('');
      setError(null);
    }
  }, [pickedPlanId, presetMode]);

  // When the patient changes, reset the plan choice.
  useEffect(() => {
    setPickedPlanId(null);
  }, [pickedPatient?.id]);

  const submit = async () => {
    setError(null);
    if (!effectivePackageId || !calcData) return;

    const amt = Number(refundAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      return setError('Enter a refund amount greater than zero.');
    }
    if (amt > calcData.cash_amount) {
      return setError(`Refund amount cannot exceed received cash (${calcData.cash_amount}).`);
    }
    if (!paymentModeId) {
      return setError('Select a payment mode.');
    }
    if (!refundNote.trim()) {
      return setError('A refund note is required.');
    }
    if (!createdAt) {
      return setError('Pick a refund date.');
    }

    try {
      const res = await storeMut.mutateAsync({
        package_id: effectivePackageId,
        refund_amount: amt,
        refund_note: refundNote.trim(),
        payment_mode_id: paymentModeId ? Number(paymentModeId) : null,
        created_at: createdAt,
        date_backend: calcData.date_backend ?? null,
        case_setteled: caseSettled ? '1' : '0',
        patient_id: effectivePatientId ?? null,
      });
      if (res?.status) {
        toast.success(res.message || 'Refund recorded.');
        onOpenChange(false);
      } else {
        setError(res?.message || 'Refund failed.');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  const closingDisabled = storeMut.isPending;
  const refundable = calcData?.refundable_amount ?? 0;
  const received = calcData?.cash_amount ?? 0;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !closingDisabled && onOpenChange(false)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={RotateCcw}
          title="Refund"
          description={
            presetMode
              ? `Issue a refund against Plan #${packageId}.`
              : 'Pick a patient and one of their plans, then enter the refund details.'
          }
        />

        <div className="px-5 py-4 space-y-4">
          {!presetMode && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label>
                  Patients <span className="text-danger">*</span>
                </Label>
                <PatientPicker
                  selected={pickedPatient}
                  onChange={setPickedPatient}
                  disabled={storeMut.isPending}
                />
              </div>
              <div>
                <Label htmlFor="plan-picker">
                  Plans <span className="text-danger">*</span>
                </Label>
                <PlanPicker
                  patientId={pickedPatient?.id ?? null}
                  selected={pickedPlanId}
                  onChange={setPickedPlanId}
                  disabled={storeMut.isPending || !pickedPatient}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="received-amount">Total Received Amount</Label>
              <Input
                id="received-amount"
                value={calcData ? received.toLocaleString() : ''}
                readOnly
                disabled
                placeholder="—"
              />
            </div>
            <div>
              <Label htmlFor="balance-amount">Balance</Label>
              <Input
                id="balance-amount"
                value={calcData ? refundable.toLocaleString() : ''}
                readOnly
                disabled
                placeholder="—"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="refund-amount">
                Refund Amount <span className="text-danger">*</span>
              </Label>
              <Input
                id="refund-amount"
                type="number"
                inputMode="numeric"
                min={1}
                max={received || undefined}
                value={refundAmount}
                onChange={(e) => setRefundAmount(e.target.value)}
                disabled={!calcData}
              />
            </div>
            <div>
              <Label htmlFor="payment-mode">
                Payment Mode <span className="text-danger">*</span>
              </Label>
              <select
                id="payment-mode"
                value={paymentModeId}
                onChange={(e) => setPaymentModeId(e.target.value)}
                disabled={!calcData}
                className="block h-9 w-full rounded-md bg-elevated px-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:opacity-60"
              >
                <option value="">Select Payment Mode</option>
                {paymentModes.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="refund-date">
                Date <span className="text-danger">*</span>
              </Label>
              <Input
                id="refund-date"
                type="date"
                value={createdAt}
                min={calcData?.date_backend ?? undefined}
                onChange={(e) => setCreatedAt(e.target.value)}
                disabled={!calcData}
              />
            </div>
            <div className="flex items-end">
              <label className="inline-flex h-9 items-center gap-2 text-[13px] text-fg-muted">
                <span>Case Setteled</span>
                <input
                  type="checkbox"
                  checked={caseSettled}
                  onChange={(e) => setCaseSettled(e.target.checked)}
                  className="size-4"
                  disabled={!calcData}
                />
              </label>
            </div>
          </div>

          <div>
            <Label htmlFor="refund-note">
              Refund Note <span className="text-danger">*</span>
            </Label>
            <textarea
              id="refund-note"
              rows={4}
              value={refundNote}
              onChange={(e) => setRefundNote(e.target.value)}
              disabled={!calcData}
              className="block w-full rounded-md bg-elevated px-2 py-1.5 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:opacity-60"
              placeholder="Enter Reason Here"
            />
          </div>

          {calc.isLoading && (
            <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
              <Loader2 className="size-3.5 animate-spin" /> Calculating refundable amount…
            </div>
          )}

          {calcMsg && (
            <div className="rounded-md bg-warning/10 px-3 py-2 text-[12.5px] text-warning ring-1 ring-inset ring-warning/30">
              {calcMsg}
            </div>
          )}

          {error && (
            <div className="rounded-md bg-danger/10 px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/30">
              {error}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={closingDisabled}>
            Cancel
          </Button>
          <Button size="sm" onClick={submit} disabled={!calcData || storeMut.isPending}>
            {storeMut.isPending && <Loader2 className="size-3.5 animate-spin" />} Submit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Patient typeahead ───────────────────────────────────────────────

function PatientPicker({
  selected,
  onChange,
  disabled,
}: {
  selected: PatientSearchResult | null;
  onChange: (p: PatientSearchResult | null) => void;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const debounced = useDebounced(query.trim(), 300);

  const search = useQuery({
    queryKey: ['refunds', 'patient-search', debounced],
    queryFn: () => searchPatients(debounced),
    enabled: open && debounced.length >= 2,
    staleTime: 30_000,
  });

  const display = selected ? `${selected.name}${selected.phone ? ` · ${selected.phone}` : ''}` : query;

  const clear = () => {
    onChange(null);
    setQuery('');
  };

  return (
    <Popover open={open && !selected} onOpenChange={setOpen}>
      <PopoverAnchor>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
          <Input
            type="text"
            value={display}
            readOnly={!!selected}
            placeholder="Patient Search"
            className="pl-8 pr-8"
            onChange={(e) => {
              if (selected) onChange(null);
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => !selected && setOpen(true)}
            disabled={disabled}
          />
          {(selected || query) && !disabled && (
            <button
              type="button"
              aria-label="Clear patient"
              onClick={clear}
              className="absolute right-2 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded text-fg-subtle hover:bg-surface hover:text-fg"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
      </PopoverAnchor>
      <PopoverContent
        inline
        align="start"
        sideOffset={4}
        className="w-[var(--radix-popover-trigger-width)] max-w-none p-0"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {debounced.length < 2 ? (
          <div className="px-3 py-6 text-center text-[12px] text-fg-subtle">
            Type at least 2 characters to search.
          </div>
        ) : search.isLoading ? (
          <div className="flex items-center gap-2 px-3 py-3 text-[12.5px] text-fg-muted">
            <Loader2 className="size-3.5 animate-spin" /> Searching…
          </div>
        ) : !search.data || search.data.length === 0 ? (
          <div className="px-3 py-6 text-center text-[12px] text-fg-subtle">No patient found.</div>
        ) : (
          <ul role="listbox" className="max-h-[240px] overflow-y-auto overscroll-contain py-1">
            {search.data.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onChange(p);
                    setQuery('');
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-md px-3 py-1.5 text-left text-[13px] text-fg-muted transition-colors hover:bg-surface hover:text-fg"
                >
                  <span className="truncate">
                    {p.name}
                    <span className="ml-1 text-[11px] text-fg-subtle">#{p.id}</span>
                  </span>
                  {p.phone && <span className="shrink-0 text-[11.5px] tabular-nums text-fg-subtle">{p.phone}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

// ─── Plan dropdown (dependent on patient) ────────────────────────────

function PlanPicker({
  patientId,
  selected,
  onChange,
  disabled,
}: {
  patientId: number | null;
  selected: number | null;
  onChange: (id: number | null) => void;
  disabled?: boolean;
}) {
  const plansQ = usePlansForPatient(patientId);
  const plans = plansQ.data?.data?.plans ?? [];

  // Reset selection when patient changes and the chosen plan no longer fits.
  useEffect(() => {
    if (selected && !plans.some((p) => p.id === selected)) {
      onChange(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plansQ.data]);

  return (
    <select
      id="plan-picker"
      value={selected ?? ''}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
      disabled={disabled || !patientId || plansQ.isLoading}
      className="block h-9 w-full rounded-md bg-elevated px-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:opacity-60"
    >
      <option value="">
        {!patientId
          ? 'Pick a patient first'
          : plansQ.isLoading
            ? 'Loading plans…'
            : plans.length === 0
              ? 'No plans found'
              : 'Select Plan'}
      </option>
      {plans.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name} (#{p.id})
        </option>
      ))}
    </select>
  );
}
