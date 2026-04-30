import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CalendarCheck, ClipboardList, Lock, Loader2, Plus, Trash2 } from 'lucide-react';
import {
  addBundleRow,
  addServiceRow,
  deleteServiceRow,
  fetchBundlesForLocation,
  fetchCustomDiscountInfo,
  fetchDiscountInfo,
  fetchPlanCreateData,
  fetchPlanEditData,
  fetchServiceInfo,
  fetchServicesForLocation,
  refundVoucher,
  reserveVoucher,
  savePlan,
  updatePlan,
  type PatientSearchResult,
  type StagedPlanRow,
} from '@/lib/plan-api';
import { ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogHero,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { PlanHeaderPicker } from './plan-header-picker';
import { PaymentHistoryList } from './payment-history-list';
import { PlanServicesTable } from './plan-services-table';

/**
 * Plan create dialog (plan subtype only — bundle/membership follow).
 *
 * Flow:
 *   1. Dialog opens → GET /api/packages/create fetches random_id + lookups.
 *   2. User picks patient (async search) → centre → appointment.
 *   3. Row builder: service + discount → Add row → POST savepackagesservice
 *      stages a package_bundles row (random_id, no package_id).
 *   4. Repeat. Running total comes from summing staged rows.
 *   5. Optional payment mode + cash amount.
 *   6. Submit → POST /api/packages/savepackages { package_bundles: [ids...] }
 *      server binds rows to a new package inside a transaction.
 *   7. If user cancels, we POST deletepackagesservice for each staged row to
 *      avoid orphans (legacy has a cleanup job as a backstop).
 *
 * Deferred for follow-up PRs: voucher discounts (client ledger complexity),
 * custom discount percentage entry, student-verification document upload,
 * "create new appointment from consultation" (the `.N` suffix path).
 */

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-fill patient (used from patient-detail page). */
  lockedPatient?: PatientSearchResult;
  /** Subtype: 'plan' (services) or 'bundle' (pre-configured groupings).
   *  Membership has its own dialog (different payload shape). */
  subtype?: 'plan' | 'bundle';
  /** When set, dialog opens in edit mode and preloads the existing plan. */
  editPackageId?: number;
};

export function PlanCreateDialog({
  open,
  onOpenChange,
  lockedPatient,
  subtype = 'plan',
  editPackageId,
}: Props) {
  const qc = useQueryClient();
  const isEdit = editPackageId != null;

  // Header state — declared before the formData query so the query key
  // can depend on the live `patient` selection (not just the prop). The
  // earlier version keyed only on `lockedPatient?.id`, so picking a
  // patient via the inline picker never re-keyed the query and the cached
  // "no patient" payload (all centres) kept rendering.
  const [patient, setPatient] = useState<PatientSearchResult | null>(lockedPatient ?? null);
  const [locationId, setLocationId] = useState<string>('');
  const [appointmentId, setAppointmentId] = useState<string>('');

  // Lookups. Coalesce to `0` (not undefined) so React Query's queryKey
  // hashing treats "no patient" as a distinct key from "patient X" —
  // undefined values are stripped during hashing, which masked the
  // patient-pick case as a cache hit on the no-patient response.
  //
  // Edit mode also needs this payload (paymentmodes, discounts catalog,
  // service list) — but it must wait until the patient is hydrated from
  // editData so the request goes out scoped to the correct patient.
  const formData = useQuery({
    queryKey: ['plans', 'create', 'form-data', patient?.id ?? 0],
    queryFn: () => fetchPlanCreateData(patient?.id),
    enabled: open && (!isEdit || !!patient?.id),
    staleTime: 60_000,
    // Keep the previous payload visible while a new one (different
    // patient) is in flight — without this, picking a patient flashed
    // the entire form to a skeleton because the queryKey changed and
    // React Query treated it as a brand-new query. The brief stale
    // render is fine here: the only patient-scoped fields are
    // `appointmentArray` and `locations`, both of which the operator
    // typically interacts with AFTER the patient pick anyway.
    placeholderData: (prev) => prev,
  });

  const editData = useQuery({
    queryKey: ['plans', 'edit', 'form-data', editPackageId],
    queryFn: () => fetchPlanEditData(editPackageId!),
    enabled: open && isEdit,
  });

  const randomId = isEdit
    ? editData.data?.package.random_id ?? ''
    : formData.data?.random_id ?? '';
  const paymentmodes = formData.data?.paymentmodes ?? {};
  const discountCatalog = formData.data?.discounts ?? [];
  const settled = isEdit && editData.data?.is_settled === true;
  // Configurable-discount Add-lock — backend computes this from
  // `validateConsumptionOrder`'s predicate. Disables the Add row button +
  // shows a banner. The save mutation also throws server-side if the
  // operator somehow bypasses, so this is a UX gate not a security gate.
  const addLocked = isEdit && editData.data?.add_locked === true;
  const addLockReason = editData.data?.add_lock_reason ?? null;

  // Prefill from edit payload. We hydrate the patient picker straight
  // from the eager-loaded user relation so PlanHeaderPicker doesn't sit
  // empty waiting for the operator to re-search the patient — which
  // would also have re-armed the patient-swap teardown effect.
  useEffect(() => {
    if (!isEdit || !editData.data) return;
    const pkg = editData.data.package;
    if (pkg.user) {
      setPatient((prev) => {
        if (prev?.id === pkg.user!.id) return prev;
        return {
          id: pkg.user!.id,
          name: pkg.user!.name,
          phone: pkg.user!.phone ?? null,
        };
      });
    }
    setLocationId(String(pkg.location_id));
    if (pkg.appointment_id) setAppointmentId(`${pkg.appointment_id}.A`);
    setStagedRows(editData.data.packagebundles ?? []);
  }, [isEdit, editData.data]);

  useEffect(() => {
    if (lockedPatient) setPatient(lockedPatient);
  }, [lockedPatient]);

  // Edit mode no longer fetches the per-location appointment list — the
  // consultation is rendered as static display info inside the summary
  // header (its label is pre-formatted server-side as
  // `selectedAppointmentLabel`). Create mode reads its cross-branch list
  // straight from `formData.appointmentArray` via PlanHeaderPicker.

  const services = useQuery({
    queryKey: ['plans', 'create', 'services', locationId, subtype],
    queryFn: () =>
      subtype === 'bundle'
        ? fetchBundlesForLocation(Number(locationId))
        : fetchServicesForLocation(Number(locationId)),
    enabled: !!locationId && !settled,
  });

  // Row builder state
  const [draftServiceId, setDraftServiceId] = useState<string>('');
  const [draftDiscountId, setDraftDiscountId] = useState<string>('');
  const [stagedRows, setStagedRows] = useState<StagedPlanRow[]>([]);

  // Custom discount inline form (revealed when getdiscountinfo returns custom_checked=1).
  const [customDiscountOpen, setCustomDiscountOpen] = useState(false);
  const [customDiscountType, setCustomDiscountType] = useState<'Fixed' | 'Percentage'>('Percentage');
  const [customDiscountValue, setCustomDiscountValue] = useState('');

  // Pending-voucher ledger — tracks voucher_id + amount per staged row so
  // we can refund on delete/cancel. Keyed by staged row id.
  const [voucherLedger, setVoucherLedger] = useState<
    Map<number, { voucher_id: number; amount: number }>
  >(new Map());

  // Payment
  const [paymentMode, setPaymentMode] = useState<string>('');
  const [cashAmount, setCashAmount] = useState<string>('');

  // `Sold by` is the doctor who owns the consultation that anchors the
  // plan — same as the legacy plan-form.js (`#add_sold_by` is pre-set
  // from `selected_doctor_id`). We derive it from the picked
  // appointment so each staged service row carries the right
  // attribution; without this every package_services row was saving
  // sold_by = NULL and the detail "Sold by" column rendered "—".
  const soldByUserId = useMemo<number | null>(() => {
    if (!appointmentId) return null;
    const apt = formData.data?.appointmentArray?.find((a) => a.id === appointmentId);
    return apt?.doctor_id ?? null;
  }, [appointmentId, formData.data]);

  // Compute the net amount the legacy backend expects alongside the
  // discount_id. The discount endpoint returns the net_amount and
  // discount_price; if no discount, fall back to service price.
  const addRow = useMutation({
    mutationFn: async () => {
      if (!patient || !locationId || !draftServiceId) {
        throw new Error('Patient, centre, and service are required.');
      }
      const serviceId = Number(draftServiceId);
      const discountId = draftDiscountId ? Number(draftDiscountId) : null;

      if (subtype === 'bundle') {
        // Bundle price is read from the catalog; server re-validates on add.
        const bundle = (services.data ?? []).find((s) => s.id === serviceId);
        const netAmount = Number(bundle?.price ?? 0);
        // Keep the return shape consistent with the plan path below so
        // onSuccess can destructure uniformly — bundles never carry a
        // voucher, so it's always null here.
        const row = await addBundleRow({
          bundle_id: serviceId,
          location_id: Number(locationId),
          net_amount: netAmount,
          random_id: randomId,
          sold_by: soldByUserId,
        });
        return { rows: [row], voucher: null };
      }

      // Plan subtype — server computes tax/net via getserviceinfo/getdiscountinfo.
      let netAmount = 0;
      let discountPrice = 0;
      let isVoucher = false;

      if (discountId) {
        const info = await fetchDiscountInfo({
          service_id: serviceId,
          discount_id: discountId,
          patient_id: patient.id,
          location_id: Number(locationId),
          subtype,
        });
        if (info?.custom_checked) {
          // Custom discount requires extra form input — reveal inline form
          // and abort. The submit happens in handleAddCustomDiscount below.
          setCustomDiscountOpen(true);
          throw new Error('CUSTOM_DISCOUNT_FORM_OPEN');
        }
        if (info) {
          netAmount = Number(info.net_amount || 0);
          discountPrice = Number(info.discount_price || 0);
          isVoucher = info.discount_is_voucher === true;
        }

        // Vouchers must be reserved server-side BEFORE creating the package_bundles
        // row — otherwise the ledger (user_vouchers.amount) could drift.
        if (isVoucher && discountPrice > 0) {
          await reserveVoucher({
            voucher_id: discountId,
            patient_id: patient.id,
            amount: discountPrice,
          });
        }
      } else {
        const info = await fetchServiceInfo({
          service_id: serviceId,
          location_id: Number(locationId),
          patient_id: patient.id,
          subtype,
        });
        netAmount = Number(info?.net_amount ?? info?.service_price ?? 0);
      }

      const rows = await addServiceRow({
        bundle_id: serviceId,
        discount_id: discountId,
        discount_price: discountPrice,
        net_amount: netAmount,
        random_id: randomId,
        location_id: Number(locationId),
        user_id: patient.id,
        sold_by: soldByUserId,
        plan_type: 'plan',
      });

      // Voucher reservation only attaches to the BUY row (rows[0]) — GETs
      // are server-generated freebies that can't carry a voucher of their
      // own. Vouchers always come back as a single-row simple discount,
      // so length-1 here is the expected case.
      return {
        rows,
        voucher:
          isVoucher && discountId && rows.length > 0
            ? { row_id: rows[0].id, voucher_id: discountId, amount: discountPrice }
            : null,
      };
    },
    onSuccess: ({ rows, voucher }) => {
      setStagedRows((prev) => [...prev, ...rows]);
      if (voucher) {
        setVoucherLedger((prev) =>
          new Map(prev).set(voucher.row_id, {
            voucher_id: voucher.voucher_id,
            amount: voucher.amount,
          }),
        );
      }
      setDraftServiceId('');
      setDraftDiscountId('');
    },
  });

  // Separate mutation for custom-discount Add. Runs after the user enters a
  // value in the inline form; calls getdiscountinfo_custom to compute + validate,
  // then stages the row via savepackagesservice.
  const addCustomDiscountRow = useMutation({
    mutationFn: async () => {
      if (!patient || !locationId || !draftServiceId || !draftDiscountId) {
        throw new Error('Patient, centre, service, and discount are required.');
      }
      const value = Number(customDiscountValue);
      if (!value || value <= 0) throw new Error('Enter a discount value greater than zero.');

      const info = await fetchCustomDiscountInfo({
        service_id: Number(draftServiceId),
        discount_id: Number(draftDiscountId),
        discount_value: value,
        discount_type: customDiscountType,
        patient_id: patient.id,
        location_id: Number(locationId),
        subtype,
      });
      if (!info) {
        throw new Error('Discount value is outside the allowed range for this service.');
      }

      const netAmount = Number(info.net_amount || 0);
      const rows = await addServiceRow({
        bundle_id: Number(draftServiceId),
        discount_id: Number(draftDiscountId),
        discount_price: value,
        net_amount: netAmount,
        random_id: randomId,
        location_id: Number(locationId),
        user_id: patient.id,
        sold_by: soldByUserId,
        plan_type: 'plan',
      });
      return rows;
    },
    onSuccess: (rows) => {
      setStagedRows((prev) => [...prev, ...rows]);
      setDraftServiceId('');
      setDraftDiscountId('');
      setCustomDiscountOpen(false);
      setCustomDiscountValue('');
    },
  });

  const removeRow = useMutation({
    mutationFn: async (row: StagedPlanRow) => {
      // Refund the voucher reservation first (if any) — don't block delete
      // on a voucher-refund network hiccup; worst case the voucher ledger
      // is briefly inconsistent and a manual reconciliation is needed.
      const voucher = voucherLedger.get(row.id);
      if (voucher && patient) {
        try {
          await refundVoucher({
            voucher_id: voucher.voucher_id,
            patient_id: patient.id,
            amount: voucher.amount,
          });
        } catch {
          /* log only; still proceed with row delete */
        }
      }

      // Configurable Buy/Get rows are saved as a group — removing the
      // BUY anchor (or any row in the group) tears down the whole set.
      // Mirrors legacy `deleteConfigurablePlanRows`.
      const groupId = row.configurable_group_id ?? null;
      const idsToDelete = groupId !== null
        ? stagedRows.filter((r) => r.configurable_group_id === groupId).map((r) => r.id)
        : [row.id];
      await Promise.all(
        idsToDelete.map((id) => deleteServiceRow(id, randomId)),
      );
      return idsToDelete;
    },
    onSuccess: (deletedIds) => {
      const ids = new Set(deletedIds);
      setStagedRows((prev) => prev.filter((r) => !ids.has(r.id)));
      setVoucherLedger((prev) => {
        const next = new Map(prev);
        for (const id of deletedIds) next.delete(id);
        return next;
      });
    },
  });

  const total = useMemo(
    () => stagedRows.reduce((sum, r) => sum + Number(r.tax_including_price || 0), 0),
    [stagedRows],
  );

  // Existing payments on this plan (edit mode only). Mirrors PlanDetailDialog's
  // filter exactly: only `cash_flow='in'` rows that aren't adjustment/cancel
  // bookkeeping count as revenue, and only `is_refund` outflows count as
  // money returned. Anything else (e.g. `is_setteled` ledger entries) is
  // internal accounting that must NOT enter the balance calc — same trap the
  // legacy edit form fell into.
  const existingPayments = useMemo(() => {
    if (!isEdit) return { cashIn: 0, refundsOut: 0 };
    const advances = editData.data?.packageadvances ?? [];
    const truthy = (v: number | boolean | string | undefined) =>
      v === true || v === 1 || v === '1';
    let cashIn = 0;
    let refundsOut = 0;
    for (const a of advances) {
      const amt = Number(a.cash_amount || 0);
      if (a.cash_flow === 'in' && !truthy(a.is_adjustment) && !truthy(a.is_cancel)) {
        cashIn += amt;
      } else if (a.cash_flow === 'out' && truthy(a.is_refund)) {
        refundsOut += amt;
      }
    }
    return { cashIn, refundsOut };
  }, [isEdit, editData.data]);

  const cashNumber = Number(cashAmount || 0);
  // Outstanding = plan value − money already received + refunds already paid
  // out − the new cash being entered now. Signed: positive = patient still
  // owes us; negative = patient has credit on the plan (e.g. a partial
  // refund hasn't been issued yet, or the operator deleted services after
  // payment). Matches the datatable's signed balance and the detail dialog
  // — the three views were drifting before this change.
  const owedBeforeNewCash = total - existingPayments.cashIn + existingPayments.refundsOut;
  const balance = owedBeforeNewCash - cashNumber;
  // Overpayment is a legitimate state (advance / credit) — no warning
  // shown. The Outstanding box still goes negative + info-tone so the
  // operator sees the credit, but we don't gate the save on it and we
  // don't flag it as a problem.

  const save = useMutation({
    mutationFn: async () => {
      if (!patient || !locationId || !appointmentId) {
        throw new Error('Patient, centre, and appointment are required.');
      }
      if (stagedRows.length === 0) {
        throw new Error('Add at least one service.');
      }
      if (cashNumber > 0 && !paymentMode) {
        throw new Error('Payment mode is required when a cash amount is entered.');
      }

      if (isEdit) {
        if (settled) {
          throw new Error('This plan is settled and cannot be modified.');
        }
        const resp = await updatePlan({
          random_id: randomId,
          patient_id: patient.id,
          location_id: Number(locationId),
          appointment_id: appointmentId,
          total: total.toFixed(2),
          package_bundles: stagedRows.map((r) => r.id),
          payment_mode_id: paymentMode ? Number(paymentMode) : undefined,
          cash_amount: cashNumber || undefined,
        });
        if (!resp.status) {
          throw new Error(resp.message ?? 'Update failed.');
        }
        return resp;
      }

      const resp = await savePlan({
        random_id: randomId,
        patient_id: patient.id,
        location_id: Number(locationId),
        appointment_id: appointmentId,
        plan_type: subtype,
        total: total.toFixed(2),
        package_bundles: stagedRows.map((r) => r.id),
        payment_mode_id: paymentMode ? Number(paymentMode) : undefined,
        cash_amount: cashNumber || undefined,
      });
      if (!resp.status) {
        throw new Error(resp.message ?? 'Save failed.');
      }
      return resp;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['plans'] });
      qc.invalidateQueries({ queryKey: ['plans-global'] });
      // Clear local state; backend has committed the rows into a real package.
      // Voucher reservations transfer to the package on save — no refund needed.
      setStagedRows([]);
      setDraftServiceId('');
      setDraftDiscountId('');
      setCashAmount('');
      setPaymentMode('');
      setAppointmentId('');
      setVoucherLedger(new Map());
      setCustomDiscountOpen(false);
      setCustomDiscountValue('');
      onOpenChange(false);
    },
  });

  // Reset every piece of in-progress plan state — server-staged rows,
  // pending voucher reservations, draft service / discount picks,
  // payment fields, the consultation/branch anchors. Used by both
  // cancel and patient-change.
  //
  // Why patient-change must wipe everything: each staged row was saved
  // server-side via `savepackagesservice` referencing the *previous*
  // patient — the discount qualifier (Gold tier, role gate, etc.) was
  // resolved against THAT patient. Carrying those rows over to a
  // different patient would let an operator stage a Gold-tier discount
  // for a Gold member, swap the patient to a non-member, then save —
  // applying the discount to someone who never qualified for it. Edit
  // mode is exempt: rows already belong to a saved package and the
  // patient is locked.
  const teardownStagedPlan = async () => {
    if (isEdit) return;
    if (stagedRows.length > 0 && randomId) {
      if (voucherLedger.size > 0 && patient) {
        await Promise.allSettled(
          Array.from(voucherLedger.values()).map((v) =>
            refundVoucher({
              voucher_id: v.voucher_id,
              patient_id: patient.id,
              amount: v.amount,
            }),
          ),
        );
      }
      await Promise.allSettled(stagedRows.map((r) => deleteServiceRow(r.id, randomId)));
    }
    setVoucherLedger(new Map());
    setCustomDiscountOpen(false);
    setCustomDiscountValue('');
    setStagedRows([]);
    setDraftServiceId('');
    setDraftDiscountId('');
    setCashAmount('');
    setPaymentMode('');
    setAppointmentId('');
    setLocationId('');
  };

  // Patient change ⇒ different qualifier set ⇒ full reset. Covers the
  // clear-X case (next === null) and the swap-to-different-patient case.
  // Fires teardown only when the previous patient was set; on the very
  // first pick (null → patient) there's nothing staged to reset.
  const handlePatientChange = (next: PatientSearchResult | null) => {
    const prevId = patient?.id ?? null;
    const nextId = next?.id ?? null;
    if (prevId !== null && prevId !== nextId) {
      void teardownStagedPlan();
    }
    setPatient(next);
  };

  const handleClose = async () => {
    if (save.isPending || addRow.isPending || removeRow.isPending) return;
    await teardownStagedPlan();
    if (!lockedPatient) setPatient(null);
    onOpenChange(false);
  };

  const fmt = (n: number) =>
    n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && handleClose()}>
      <DialogContent
        // Fixed height (not max-height) so the dialog is the same size
        // whether the patient/services payload is loading or loaded.
        // Eliminates the first-click "jump" the operator saw on cold
        // cache when the dialog grew from skeleton-size to full size.
        //
        // `max-w-5xl` matches the detail dialog so the cross-fade
        // between View → Manage looks like a content swap instead of a
        // 128px width snap. Both dialogs are now geometrically
        // identical (h-[85vh] × max-w-5xl, centered), so Radix's
        // built-in fade animation actually looks like one.
        className="flex h-[85vh] max-w-5xl flex-col p-0 overflow-hidden"
        aria-describedby={undefined}
      >
        {isEdit ? (
          // Always render <PlanEditHero> in edit mode — even before
          // editData arrives — so the dialog opens at its final height
          // on the first click. Earlier we rendered <DialogHero> as a
          // loading shell and swapped to the rich hero on data arrival;
          // the two had different heights and the swap caused a visible
          // jump on the cold-cache path. Placeholder values (`Plan`,
          // 0/—) render cleanly, and React Query's optimistic update
          // re-renders into the real values without a relayout.
          <PlanEditHero
            planId={String(editData.data?.package.name ?? editPackageId)}
            patientName={editData.data?.package.user?.name ?? null}
            patientPhone={editData.data?.package.user?.phone ?? null}
            consultationLabel={editData.data?.selectedAppointmentLabel ?? null}
            total={total}
            cashIn={existingPayments.cashIn}
            refundsOut={existingPayments.refundsOut}
            outstanding={total - existingPayments.cashIn + existingPayments.refundsOut}
            sessions={editData.data?.session_count ?? 0}
            consumed={editData.data?.consumed_count ?? 0}
            settled={settled}
            fmt={fmt}
          />
        ) : (
          <DialogHero
            icon={ClipboardList}
            title={subtype === 'bundle' ? 'New bundle' : 'New plan'}
            description="Stage services, discounts, and payments, then commit as one plan."
          />
        )}

        {/* Body — scrolls in its own flex track between the fixed hero
            and the fixed footer, so the dialog stays at most 90vh tall
            and the form area always has a clear scrollable boundary
            regardless of how tall the hero ends up. */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {settled && (
          <div
            role="alert"
            className="mb-2 flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-[12.5px] text-warning ring-1 ring-inset ring-warning/20"
          >
            <Lock className="mt-0.5 size-3.5 shrink-0" />
            <span>This plan is settled. Mutations are blocked server-side; the form is read-only.</span>
          </div>
        )}

        {/* Only show the full-body skeleton when there's NO cached
            payload yet. Once we have anything (even from a previous
            patient), keep the form mounted — React Query is using
            `placeholderData: (prev) => prev` to keep `formData.data`
            populated across query-key changes, so picking a different
            patient doesn't flash the whole form. */}
        {(isEdit
          ? editData.isLoading && !editData.data
          : formData.isLoading && !formData.data) ? (
          <Skeleton className="h-60 w-full" />
        ) : (isEdit ? editData.error : formData.error) ? (
          <ErrorBanner message={((isEdit ? editData.error : formData.error) as Error).message} />
        ) : (
          <div className="space-y-4">
            {/* Edit-mode header — patient identity, consultation, and the
                live financial state all live in <PlanEditHero> above this
                container, so edit mode jumps straight into the form. */}

            {/* Create mode keeps the interactive patient + arrived
                consultation pickers via PlanHeaderPicker. */}
            {!isEdit && (
              <PlanHeaderPicker
                lockedPatient={lockedPatient ?? null}
                patient={patient}
                onPatientChange={handlePatientChange}
                appointmentId={appointmentId}
                onAppointmentChange={(nextApt, nextLoc) => {
                  setAppointmentId(nextApt);
                  if (nextLoc !== locationId) {
                    setLocationId(nextLoc);
                    setDraftServiceId('');
                  }
                }}
                formData={formData.data}
                isFormDataLoading={formData.isLoading}
                mode="create"
              />
            )}

            {/* Configurable-discount Add-lock banner — surfaces the same
                rule the backend's validateConsumptionOrder enforces, so
                the operator sees WHY the Add row button is disabled
                instead of getting a 400 after clicking. */}
            {addLocked && addLockReason && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-[12.5px] text-warning ring-1 ring-inset ring-warning/20"
              >
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>{addLockReason}</span>
              </div>
            )}

            {/* Row builder — hidden on a settled plan. Visual weight
                lifted (border + elevated bg + brighter header) so the
                section doesn't read as disabled when the operator has
                Patient + Consultation set and the next action is here. */}
            {!settled && (
              <section className="rounded-lg border border-hairline bg-elevated p-3">
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                  {subtype === 'bundle' ? 'Add bundle' : 'Add service'}
                </div>
                <div
                  className={
                    'grid grid-cols-1 gap-2 ' +
                    (subtype === 'bundle' ? 'md:grid-cols-[1fr_auto]' : 'md:grid-cols-[1fr_1fr_auto]')
                  }
                >
                  <Select
                    aria-label={subtype === 'bundle' ? 'Bundle' : 'Service'}
                    value={draftServiceId}
                    onChange={(e) => setDraftServiceId(e.target.value)}
                    disabled={!locationId || services.isLoading}
                  >
                    <option value="">
                      {subtype === 'bundle' ? 'Select bundle…' : 'Select service…'}
                    </option>
                    {(services.data ?? []).map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </Select>
                  {subtype !== 'bundle' && (
                    <Select
                      aria-label="Discount"
                      value={draftDiscountId}
                      onChange={(e) => setDraftDiscountId(e.target.value)}
                      disabled={!draftServiceId}
                    >
                      <option value="">No discount</option>
                      {discountCatalog.map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </Select>
                  )}
                  <Button
                    size="sm"
                    onClick={() => addRow.mutate()}
                    disabled={!draftServiceId || addRow.isPending || addLocked}
                    title={addLocked ? (addLockReason ?? undefined) : undefined}
                  >
                    {addRow.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                    Add row
                  </Button>
                </div>
                {addRow.error && (addRow.error as Error).message !== 'CUSTOM_DISCOUNT_FORM_OPEN' && (
                  <div className="mt-2 text-[12px] text-danger">
                    {addRow.error instanceof ApiError ? addRow.error.message : (addRow.error as Error).message}
                  </div>
                )}

                {/* Custom discount inline form — only shows when the discount's
                    slug === 'custom' and getdiscountinfo flagged it. */}
                {customDiscountOpen && (
                  <div className="mt-3 rounded-md bg-elevated p-3 ring-1 ring-inset ring-accent-cyan/30">
                    <div className="mb-2 flex items-center justify-between">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
                        Custom discount
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomDiscountOpen(false);
                          setCustomDiscountValue('');
                        }}
                        className="text-fg-subtle hover:text-fg"
                        aria-label="Cancel custom discount"
                      >
                        ×
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 md:grid-cols-[auto_1fr_auto]">
                      <Select
                        aria-label="Custom discount type"
                        value={customDiscountType}
                        onChange={(e) => setCustomDiscountType(e.target.value as 'Fixed' | 'Percentage')}
                      >
                        <option value="Percentage">%</option>
                        <option value="Fixed">Flat</option>
                      </Select>
                      <Input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={customDiscountValue}
                        onChange={(e) => setCustomDiscountValue(e.target.value)}
                        placeholder={customDiscountType === 'Percentage' ? '0–100' : 'Amount'}
                        autoFocus
                      />
                      <Button
                        size="sm"
                        onClick={() => addCustomDiscountRow.mutate()}
                        disabled={!customDiscountValue || addCustomDiscountRow.isPending}
                      >
                        {addCustomDiscountRow.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                        Apply
                      </Button>
                    </div>
                    {formData.data?.range && (
                      <div className="mt-1 text-[11px] text-fg-subtle">
                        Allowed range: {formData.data.range[0]}–{formData.data.range[1]}
                      </div>
                    )}
                    {addCustomDiscountRow.error && (
                      <div className="mt-2 text-[12px] text-danger">
                        {addCustomDiscountRow.error instanceof ApiError
                          ? addCustomDiscountRow.error.message
                          : (addCustomDiscountRow.error as Error).message}
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* Staged rows */}
            {stagedRows.length > 0 && (
              <section>
                <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                  {isEdit ? 'Services on this plan' : 'Staged services'}
                  <span className="text-fg-subtle">· {stagedRows.length}</span>
                </div>
                <PlanServicesTable
                  rows={stagedRows.map((r) => {
                    const taxInc = Number(r.tax_including_price);
                    const tax = Number(r.tax_price);
                    return {
                      id: r.id,
                      serviceName: r.service_name,
                      regularPrice: Number(r.service_price),
                      discountName: r.discount_name ?? null,
                      discountDelta: Number(r.discount_price ?? 0),
                      preTaxAmount: taxInc - tax,
                      taxPrice: tax,
                      totalPrice: taxInc,
                      // Edit-mode aggregates: backend pre-computes per-bundle
                      // consumed/total session counts. Newly-staged rows in
                      // create mode have these undefined → Consumed column
                      // renders the neutral "Pending" badge for them.
                      consumedCount: r.consumed_count,
                      sessionCount: r.session_count,
                      soldByName: r.sold_by_name ?? null,
                    };
                  })}
                  showConsumed={isEdit}
                  showSoldBy={isEdit}
                  showTotalFooter
                  renderRowAction={(row) => {
                    const original = stagedRows.find((s) => s.id === row.id);
                    // Backend pre-computes `can_remove` per bundle in edit
                    // mode (mirrors deleteConfigurablePackageService rules).
                    // For staged-but-not-saved rows in create mode the
                    // field is undefined → always removable.
                    const blocked = original?.can_remove === false;
                    const reason = original?.remove_blocked_reason ?? undefined;
                    const label = blocked
                      ? (reason ?? 'Cannot remove')
                      : 'Remove row';
                    return (
                      <button
                        type="button"
                        aria-label={label}
                        title={label}
                        onClick={() => {
                          if (blocked || !original) return;
                          removeRow.mutate(original);
                        }}
                        disabled={removeRow.isPending || blocked}
                        className="inline-flex size-6 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
                      >
                        <Trash2 className="size-3" />
                      </button>
                    );
                  }}
                />
              </section>
            )}

            {/* Payment history — edit mode only. Read-only here; cash edits
                live behind their own permission gate on the detail surface. */}
            {isEdit && (editData.data?.packageadvances?.length ?? 0) > 0 && (
              <section className="rounded-lg border border-hairline bg-elevated p-3">
                <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                  Payment history
                  <span className="text-fg-subtle">· {editData.data?.packageadvances?.length ?? 0}</span>
                </div>
                <PaymentHistoryList advances={editData.data?.packageadvances ?? []} />
              </section>
            )}

            {/* Payment */}
            {stagedRows.length > 0 && (
              <section className="rounded-lg border border-hairline bg-elevated p-3">
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                  {isEdit ? 'Add payment' : 'Payment received'}
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                  <div>
                    <Label htmlFor="plan-payment-mode">Mode</Label>
                    <Select
                      id="plan-payment-mode"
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
                    <Label htmlFor="plan-cash">Amount</Label>
                    <Input
                      id="plan-cash"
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
                    <Label>
                      {isEdit ? 'Outstanding after payment' : 'Outstanding'}
                    </Label>
                    {/* Read-only indicator — flat panel, no extra ring so it
                        sits cleanly inside the parent section without
                        double-nesting. */}
                    <div
                      className={
                        'mt-1 flex h-9 items-center rounded-md bg-surface px-3 text-[13px] nums-tabular ' +
                        (balance > 0
                          ? 'text-warning'
                          : balance < 0
                            ? 'text-info'
                            : 'text-fg')
                      }
                      title={
                        balance > 0
                          ? 'Patient still owes this amount after the payment'
                          : balance < 0
                            ? 'Payment exceeds plan total — patient will have a credit'
                            : 'Settled — nothing owed after this payment'
                      }
                    >
                      {fmt(balance)}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {save.error && (
              <ErrorBanner
                message={save.error instanceof ApiError ? save.error.message : (save.error as Error).message}
              />
            )}
          </div>
        )}
        </div>

        <DialogFooter className="shrink-0 border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={handleClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => save.mutate()}
            disabled={
              save.isPending ||
              settled ||
              !patient ||
              !locationId ||
              !appointmentId ||
              stagedRows.length === 0
            }
          >
            {save.isPending && <Loader2 className="size-4 animate-spin" />}
            {isEdit ? 'Update plan' : subtype === 'bundle' ? 'Save bundle' : 'Save plan'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ErrorBanner({ message }: { message: string }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

interface PlanEditHeroProps {
  planId: string;
  patientName: string | null;
  patientPhone: string | null;
  consultationLabel: string | null;
  total: number;
  cashIn: number;
  refundsOut: number;
  outstanding: number;
  sessions: number;
  consumed: number;
  settled: boolean;
  fmt: (n: number) => string;
}

/**
 * Edit-mode hero. Three zones, in order of glance priority:
 *   1. Patient identity row — name (anchor), phone + consultation as one
 *      tidy meta line, plan id chip pulled left-of-X so it never collides
 *      with the dialog close button.
 *   2. Stats grid — four mini-cards (Total / Paid / Outstanding / Sessions)
 *      so the numbers read as framed data, not dot-separated text.
 *   3. Hairline paid-progress fill at the bottom edge — passive cue, no
 *      extra height.
 */
function PlanEditHero({
  planId,
  patientName,
  patientPhone,
  consultationLabel,
  total,
  cashIn,
  refundsOut,
  outstanding,
  sessions,
  consumed,
  settled,
  fmt,
}: PlanEditHeroProps) {
  const sessionsLabel = sessions > 0 ? `${consumed} / ${sessions}` : '—';
  const outstandingTooltip =
    outstanding > 0
      ? `Patient still owes ${fmt(outstanding)}`
      : outstanding < 0
        ? `Patient has a credit of ${fmt(-outstanding)} on this plan`
        : 'Settled — nothing owed';
  const paidPct = total > 0 ? Math.min(100, Math.max(0, (cashIn / total) * 100)) : 0;
  const chipClass = settled
    ? 'bg-warning-soft text-warning ring-warning/30'
    : 'bg-white/80 text-fg-muted ring-hairline';

  return (
    <DialogHeader className="relative shrink-0 space-y-1.5 bg-gradient-to-br from-accent-cyan/[0.08] to-brand-blue/[0.06] px-5 pb-2.5 pt-3">
      {/* Row 1 — identity. Right padding (pr-10) clears the dialog X
          button so the plan chip never overlaps it. */}
      <div className="flex items-center gap-2.5 pr-10">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-gradient-to-b from-accent-cyan to-brand-blue text-white shadow-sm">
          <ClipboardList className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <DialogTitle className="truncate text-[15px] font-semibold leading-tight text-fg">
              {patientName ?? 'Plan'}
            </DialogTitle>
            {patientPhone && (
              <span className="text-[11.5px] text-fg-subtle nums-tabular">
                · {patientPhone}
              </span>
            )}
          </div>
        </div>
        <span
          className={
            'shrink-0 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wider ring-1 ring-inset '
            + chipClass
          }
        >
          {settled && <span className="size-1.5 rounded-full bg-warning" />}
          {settled && <span>Settled ·</span>}
          <span className="nums-tabular">#{planId}</span>
        </span>
      </div>

      {/* Row 2 — consultation context, single line. Always rendered
          (with a `…` placeholder when the label hasn't loaded yet) so
          the hero's height stays constant on the cold-cache path —
          otherwise the consultation row appearing on data arrival
          jumps the dialog by ~20px on the first open. */}
      <div
        className="flex min-w-0 items-center gap-1.5 pl-[38px] text-[11.5px] text-fg-subtle"
        title={consultationLabel ?? undefined}
      >
        <CalendarCheck className="size-3 shrink-0" />
        <span className="truncate">{consultationLabel ?? '…'}</span>
      </div>

      {/* Row 3 — financial state, plain inline pills with vertical
          dividers. No inner boxed card; the gradient header is the
          card. Outstanding stays color-coded so the eye lands on the
          number operators act on. */}
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 pl-[38px] text-[12px] nums-tabular">
        <HeroStat label="Total" value={fmt(total)} />
        <HeroDivider />
        <HeroStat
          label="Paid"
          value={fmt(cashIn)}
          tone={cashIn > 0 ? 'success' : 'default'}
        />
        {refundsOut > 0 && (
          <>
            <HeroDivider />
            <HeroStat label="Refunded" value={fmt(refundsOut)} tone="warning" />
          </>
        )}
        <HeroDivider />
        <HeroStat
          label="Outstanding"
          value={fmt(outstanding)}
          tone={outstanding > 0 ? 'warning' : outstanding < 0 ? 'info' : 'default'}
          title={outstandingTooltip}
        />
        <HeroDivider />
        <HeroStat label="Sessions" value={sessionsLabel} />
      </div>

      {total > 0 && (
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-0.5 bg-hairline/60"
        >
          <div
            className="h-full bg-success/60 transition-[width] duration-300"
            style={{ width: `${paidPct}%` }}
          />
        </div>
      )}
    </DialogHeader>
  );
}

function HeroDivider() {
  return <span aria-hidden className="text-fg-subtle/30">·</span>;
}

function HeroStat({
  label,
  value,
  tone = 'default',
  title,
}: {
  label: string;
  value: string;
  tone?: 'default' | 'success' | 'warning' | 'info';
  title?: string;
}) {
  const valueClass =
    tone === 'success'
      ? 'text-success'
      : tone === 'warning'
        ? 'text-warning'
        : tone === 'info'
          ? 'text-info'
          : 'text-fg';
  return (
    <span title={title} className="inline-flex items-baseline gap-1 whitespace-nowrap">
      <span className="text-[10px] uppercase tracking-wider text-fg-subtle">
        {label}
      </span>
      <span className={'font-semibold ' + valueClass}>{value}</span>
    </span>
  );
}

