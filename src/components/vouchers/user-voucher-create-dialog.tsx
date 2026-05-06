import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Search, Ticket, User as UserIcon } from 'lucide-react';
import { ApiError } from '@/lib/api';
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
import { searchPatients, type PatientSearchResult } from '@/lib/plan-api';
import { useStoreUserVoucher } from '@/lib/user-vouchers-api';
import { useVoucherTypeListing } from '@/lib/voucher-types-api';

/**
 * Issue a voucher — global form, lets the operator pick any patient +
 * voucher type. Patient search hits the same optimized lookup the Plans
 * module uses; voucher type list comes from /api/vouchersTypes/getListing.
 */
interface Props {
  /** Optional preselected patient (from the patient detail page). */
  patient?: { id: number; name: string };
  /**
   * Optional preselected voucher type (from the voucher-types row action).
   * When passed, the type selector is locked and the amount field
   * prefills with the type's default amount.
   */
  voucherType?: { id: number; name: string; amount?: number | null };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function UserVoucherCreateDialog({ patient, voucherType, open, onOpenChange }: Props) {
  const [voucherId, setVoucherId] = useState('');
  const [amount, setAmount] = useState('');
  const [patientId, setPatientId] = useState<number | null>(null);
  const [patientLabel, setPatientLabel] = useState('');
  const [patientQuery, setPatientQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (voucherType) {
      setVoucherId(String(voucherType.id));
      setAmount(
        voucherType.amount != null && Number.isFinite(voucherType.amount)
          ? String(voucherType.amount)
          : '',
      );
    } else {
      setVoucherId('');
      setAmount('');
    }
    if (patient) {
      setPatientId(patient.id);
      setPatientLabel(patient.name);
      setPatientQuery('');
    } else {
      setPatientId(null);
      setPatientLabel('');
      setPatientQuery('');
    }
  }, [open, patient, voucherType]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(patientQuery.trim()), 250);
    return () => clearTimeout(t);
  }, [patientQuery]);

  const patientSearch = useQuery({
    queryKey: ['patient-search', debouncedQuery],
    queryFn: () => searchPatients(debouncedQuery),
    enabled: !patient && open && debouncedQuery.length >= 2,
    staleTime: 30_000,
  });

  // Skip the listing fetch when a voucher type is preselected — the
  // selector is hidden and we already have the name + default amount.
  const listing = useVoucherTypeListing('', open && !voucherType);
  const submit = useStoreUserVoucher();

  const onPickPatient = (p: PatientSearchResult) => {
    setPatientId(p.id);
    setPatientLabel(p.name);
    setPatientQuery('');
  };

  const onSubmit = async () => {
    setError(null);
    if (!patientId) return setError('Pick a patient.');
    if (!voucherId) return setError('Pick a voucher type.');
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) return setError('Enter a positive amount.');
    try {
      await submit.mutateAsync({
        patient_id: patientId,
        voucher_id: Number(voucherId),
        amount: n,
      });
      toast.success('Voucher issued.');
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  const candidates = useMemo(() => patientSearch.data ?? [], [patientSearch.data]);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !submit.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={Ticket}
          title="Issue voucher"
          description="Pick a patient and voucher type, then set the credit amount."
        />

        <div className="px-5 py-4 space-y-3">
          <div className="space-y-1">
            <Label className="text-[11.5px]">Patient</Label>
            {patient ? (
              <div className="flex items-center gap-2 rounded-lg bg-surface/50 px-3 py-2 text-[13px]">
                <UserIcon className="size-3.5 text-fg-subtle" />
                <span className="text-fg">{patient.name}</span>
              </div>
            ) : patientId ? (
              <div className="flex items-center justify-between gap-2 rounded-lg bg-surface/50 px-3 py-2 text-[13px]">
                <div className="flex items-center gap-2">
                  <UserIcon className="size-3.5 text-fg-subtle" />
                  <span className="text-fg">{patientLabel}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPatientId(null);
                    setPatientLabel('');
                  }}
                  className="text-[11.5px] text-fg-subtle hover:text-fg"
                >
                  Change
                </button>
              </div>
            ) : (
              <div className="space-y-1">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
                  <input
                    type="search"
                    value={patientQuery}
                    onChange={(e) => setPatientQuery(e.target.value)}
                    placeholder="Search by name or phone…"
                    className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] text-fg ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                  />
                </div>
                {debouncedQuery.length >= 2 && (
                  <div className="max-h-[180px] overflow-y-auto rounded-lg ring-1 ring-inset ring-hairline">
                    {patientSearch.isLoading ? (
                      <div className="flex items-center gap-2 px-3 py-2 text-[12.5px] text-fg-subtle">
                        <Loader2 className="size-3.5 animate-spin" /> Searching…
                      </div>
                    ) : candidates.length === 0 ? (
                      <div className="px-3 py-2 text-[12.5px] text-fg-subtle">No matches.</div>
                    ) : (
                      <ul className="divide-y divide-hairline/60">
                        {candidates.map((p) => (
                          <li key={p.id}>
                            <button
                              type="button"
                              onClick={() => onPickPatient(p)}
                              className="flex w-full items-center justify-between px-3 py-2 text-left text-[12.5px] hover:bg-surface"
                            >
                              <span className="truncate text-fg">{p.name}</span>
                              {p.phone && (
                                <span className="ml-2 shrink-0 text-fg-subtle nums-tabular">{p.phone}</span>
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <Label className="text-[11.5px]">Voucher type</Label>
            {voucherType ? (
              <div className="flex items-center gap-2 rounded-lg bg-surface/50 px-3 py-2 text-[13px]">
                <Ticket className="size-3.5 text-fg-subtle" />
                <span className="text-fg">{voucherType.name}</span>
              </div>
            ) : (
              <>
                <select
                  value={voucherId}
                  onChange={(e) => {
                    const next = e.target.value;
                    setVoucherId(next);
                    // Prefill the amount field with the voucher type's
                    // configured default. Operators can still overwrite it
                    // before submitting; clearing the selection does not
                    // wipe whatever the operator has typed in by hand.
                    const picked = (listing.data ?? []).find((v) => String(v.id) === next);
                    if (picked && picked.amount != null && Number.isFinite(picked.amount)) {
                      setAmount(String(picked.amount));
                    }
                  }}
                  disabled={listing.isLoading}
                  className="h-9 w-full rounded-lg bg-elevated px-3 text-[13px] text-fg ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:opacity-60"
                >
                  <option value="">{listing.isLoading ? 'Loading…' : 'Select…'}</option>
                  {(listing.data ?? []).map((v) => (
                    <option key={v.id} value={v.id}>{v.name}</option>
                  ))}
                </select>
                {!listing.isLoading && (listing.data?.length ?? 0) === 0 && (
                  <p className="text-[11px] text-fg-subtle">
                    No voucher types available. Create one under Catalog → Voucher Types.
                  </p>
                )}
              </>
            )}
          </div>

          <div className="space-y-1">
            <Label className="text-[11.5px]">Amount</Label>
            <Input
              type="number"
              step="0.01"
              min="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 5000"
              className="h-9 nums-tabular"
            />
          </div>

          {error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {error}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={submit.isPending}>
            Cancel
          </Button>
          <Button size="sm" onClick={onSubmit} disabled={submit.isPending}>
            {submit.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Issue voucher
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
