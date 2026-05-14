import { useEffect, useId, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Gift, Loader2, Ticket, UserPlus2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useVoucherTypeListing } from '@/lib/voucher-types-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/**
 * Three small action dialogs for the patient profile:
 *   • AssignMembershipDialog  — POST /api/patients/assignmembership { patient_id, code }
 *   • AssignVoucherDialog     — POST /api/voucherTypes/assignToPatient { patient_id, voucher_id, amount }
 *   • AddReferralDialog       — POST /api/patients/{id}/addreferral { code }
 *
 * Server enforces business rules (existing membership conflict, Gold-only
 * referral, max 2 per code, expiry); we surface the message verbatim.
 */

type RefreshKeys = (string | number)[][];

function useDialogMutation(opts: {
  fn: () => Promise<unknown>;
  refreshKeys: RefreshKeys;
  onSuccess: () => void;
}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: opts.fn,
    onSuccess: () => {
      opts.refreshKeys.forEach((key) => qc.invalidateQueries({ queryKey: key }));
      opts.onSuccess();
    },
  });
}

interface BaseProps {
  patientId: number | string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AssignMembershipDialog({ patientId, open, onOpenChange }: BaseProps) {
  const codeId = useId();
  const [code, setCode] = useState('');
  useEffect(() => { if (open) setCode(''); }, [open]);

  const submit = useDialogMutation({
    fn: () => api.post('/api/patients/assignmembership', { patient_id: patientId, code }),
    refreshKeys: [
      ['patients', 'detail', patientId],
      ['patients', 'datatable'],
      ['memberships', 'datatable'],
    ],
    onSuccess: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm p-0 overflow-hidden">
        <DialogHero
          icon={Gift}
          title="Assign membership"
          description="Enter a membership code to assign it to this patient. Server will reject if the patient already has an active membership."
        />

        <div className="px-5 py-4 space-y-3">
        {submit.error && (
          <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
            {(submit.error as ApiError).message}
          </div>
        )}

        <div className="space-y-1">
          <Label htmlFor={codeId} className="text-[11.5px]">Membership code</Label>
          <Input
            id={codeId}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="e.g. CA4850"
            className="h-9 nums-tabular tracking-wide"
            autoFocus
          />
        </div>
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={submit.isPending}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => submit.mutate()} disabled={!code.trim() || submit.isPending}>
            {submit.isPending && <Loader2 className="size-4 animate-spin" />}
            Assign
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface AssignVoucherDialogProps extends BaseProps {
  /** Optional patient name for the dialog header — falls back to "this patient". */
  patientName?: string;
}

export function AssignVoucherDialog({ patientId, open, onOpenChange }: AssignVoucherDialogProps) {
  const voucherSelectId = useId();
  const amountId = useId();
  const [voucherId, setVoucherId] = useState('');
  const [amount, setAmount] = useState('');
  useEffect(() => { if (open) { setVoucherId(''); setAmount(''); } }, [open]);

  // Voucher catalogue lives on the voucher-types listing endpoint —
  // /api/vouchersTypes/getListing. The dialog owns its data fetch (gated
  // on `open`) instead of waiting for the parent to thread vouchers in,
  // which was the source of the empty-dropdown bug: callers were rendering
  // the dialog with no `vouchers` prop and getting the dead fallback path.
  const voucherListing = useVoucherTypeListing('', open);
  const vouchers = voucherListing.data ?? [];
  // Map id → default amount so picking a voucher with a configured default
  // pre-fills the amount field. Users can still override before submit.
  const voucherDefaults = useMemo(() => {
    const map = new Map<number, number | null>();
    for (const v of vouchers) map.set(v.id, v.amount ?? null);
    return map;
  }, [vouchers]);

  const submit = useDialogMutation({
    fn: () =>
      api.post('/api/patients/assignvoucher', {
        patient_id: patientId,
        voucher_id: Number(voucherId),
        amount: Number(amount),
      }),
    refreshKeys: [['patients', 'detail', patientId]],
    onSuccess: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm p-0 overflow-hidden">
        <DialogHero
          icon={Ticket}
          title="Assign voucher"
          description="Pick a voucher and the amount to credit."
        />

        <div className="px-5 py-4 space-y-3">
        {submit.error && (
          <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
            {(submit.error as ApiError).message}
          </div>
        )}

        <div className="space-y-2">
          <div className="space-y-1">
            <Label htmlFor={voucherSelectId} className="text-[11.5px]">Voucher</Label>
            <select
              id={voucherSelectId}
              value={voucherId}
              onChange={(e) => {
                const next = e.target.value;
                setVoucherId(next);
                // Pre-fill amount when the chosen voucher type has a
                // configured default. If the user already typed a custom
                // amount, leave it alone — only fill when blank.
                const dflt = voucherDefaults.get(Number(next));
                if (dflt != null && amount === '') setAmount(String(dflt));
              }}
              disabled={voucherListing.isLoading || vouchers.length === 0}
              className="h-9 w-full rounded-lg bg-elevated px-3 text-[13px] text-fg ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:opacity-60"
            >
              <option value="">
                {voucherListing.isLoading
                  ? 'Loading vouchers…'
                  : vouchers.length === 0
                    ? 'No vouchers configured'
                    : 'Select…'}
              </option>
              {vouchers.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.amount != null ? `${v.name} · ${v.amount.toLocaleString()}` : v.name}
                </option>
              ))}
            </select>
            {voucherListing.error && (
              <p className="text-[11px] text-danger">
                Couldn't load vouchers: {(voucherListing.error as Error).message}
              </p>
            )}
            {!voucherListing.isLoading && !voucherListing.error && vouchers.length === 0 && (
              <p className="text-[11px] text-fg-subtle">
                No active voucher types yet. Create one under Catalogue → Vouchers.
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label htmlFor={amountId} className="text-[11.5px]">Amount</Label>
            <Input
              id={amountId}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 5000"
              inputMode="numeric"
              className="h-9 nums-tabular"
            />
          </div>
        </div>
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={submit.isPending}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => submit.mutate()} disabled={!voucherId || !amount || submit.isPending}>
            {submit.isPending && <Loader2 className="size-4 animate-spin" />}
            Assign
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AddReferralDialog({ patientId, open, onOpenChange }: BaseProps) {
  const codeId = useId();
  const [code, setCode] = useState('');
  // Debounce the code input so the lookup endpoint isn't hit on every
  // keystroke. 250ms is short enough to feel live but cheap enough to
  // not hammer the server while the user is typing.
  const debouncedCode = useDebouncedValue(code.trim(), 250);
  useEffect(() => { if (open) setCode(''); }, [open]);

  type CountResponse = { code: string; count: number; max: number; limit_reached: boolean };
  const countQuery = useQuery({
    queryKey: ['patients', 'referral-count', debouncedCode],
    queryFn: () =>
      api.get<CountResponse>(
        `/api/patients/membership/referral-count?code=${encodeURIComponent(debouncedCode)}`,
      ),
    enabled: open && debouncedCode.length > 0,
    staleTime: 5_000,
  });

  const limitReached = countQuery.data?.limit_reached === true;

  const submit = useDialogMutation({
    fn: () => api.post(`/api/patients/${patientId}/addreferral`, { code }),
    refreshKeys: [
      ['patients', 'detail', patientId],
      ['patients', 'referral-count', debouncedCode],
    ],
    onSuccess: () => onOpenChange(false),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm p-0 overflow-hidden">
        <DialogHero
          icon={UserPlus2}
          title="Add Gold referral"
          description="Referrals are only valid for active Gold memberships. Each code allows up to two referrals."
        />

        <div className="px-5 py-4 space-y-3">
        {submit.error && (
          <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
            {(submit.error as ApiError).message}
          </div>
        )}

        <div className="space-y-1">
          <Label htmlFor={codeId} className="text-[11.5px]">Parent membership code</Label>
          <Input
            id={codeId}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="e.g. CA4850"
            className="h-9 nums-tabular tracking-wide"
            autoFocus
          />
          {/* Live count hint: starts blank, fills in as soon as the
              debounced lookup returns. Red copy + disabled submit when
              the code already has 2 referrals, so the user never wastes
              a click submitting a guaranteed-failure request. */}
          {debouncedCode.length > 0 && countQuery.data && (
            <p
              className={
                limitReached
                  ? 'mt-1 text-[11.5px] font-medium text-danger'
                  : 'mt-1 text-[11.5px] text-fg-subtle'
              }
            >
              {limitReached
                ? `Limit reached — ${countQuery.data.count} of ${countQuery.data.max} referrals used.`
                : `${countQuery.data.count} of ${countQuery.data.max} referrals used.`}
            </p>
          )}
        </div>
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={submit.isPending}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => submit.mutate()}
            disabled={!code.trim() || submit.isPending || limitReached}
          >
            {submit.isPending && <Loader2 className="size-4 animate-spin" />}
            Add referral
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
