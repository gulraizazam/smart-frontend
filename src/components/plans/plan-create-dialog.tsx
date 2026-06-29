import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CalendarCheck, ClipboardList, Lock, Loader2, Plus, ScrollText, Trash2, Undo2 } from 'lucide-react';
import {
  addBundleRow,
  addServiceRow,
  cascadeDeleteGroup,
  deletePackageAdvance,
  fetchBundlesForLocation,
  fetchCustomDiscountInfo,
  fetchDiscountInfo,
  fetchPlanCreateData,
  fetchPlanEditData,
  fetchServiceInfo,
  fetchServicesForLocation,
  fetchSoldByCandidates,
  reserveVoucher,
  savePlan,
  updatePlan,
  type BundleCatalogItem,
  type PatientSearchResult,
  type PlanCreateFormData,
  type StagedPlanRow,
} from '@/lib/plan-api';
import { ApiError } from '@/lib/api';
import { deriveRowPricing } from '@/lib/plan-row-pricing';
import { PlanCashEditDialog, type PlanCashEditPermissions } from './plan-cash-edit-dialog';
import { PlanLogDialog } from './plan-log-dialog';
import { PlanSoldByDialog } from './plan-sold-by-dialog';
import { toast } from '@/lib/toast';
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
import { SoldBySelect } from './sold-by-select';
import { ConfigurableDiscountPreview } from './configurable-discount-preview';
import { ServicePricePreview } from './service-price-preview';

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
  /** Edit-mode payment-history gates. Default-true so non-edit / create
   *  flows are unaffected; callers wire from the plans datatable perms
   *  using any-of (master OR field-level). */
  canEditCash?: boolean;
  canDeleteCash?: boolean;
  cashPermissions?: PlanCashEditPermissions;
  /** Gates the "View log" footer button in edit mode. Backend re-checks
   *  `patients_plan_log` (aliased from `plans.log.view`). */
  canViewLog?: boolean;
  /** Gates the per-row trash that removes services from an existing plan.
   *  Backend re-checks `plans.service.delete || plans.edit` on save (see
   *  Admin\PackagesController::deletePackageService). Default-true so the
   *  create-only flow keeps its inline "remove staged row" UX. */
  canDeleteService?: boolean;
  /** Gates the "Print" / "Save PDF" buttons. Defaults true for backwards
   *  compatibility; wire from `plans.print` permission to hide for roles
   *  without print rights. */
  canPrint?: boolean;
  /** Gates the per-row Sold-by reassignment pencil. Backend re-checks
   *  `plans.sold_by.edit` on save (Admin\PackagesController::updateSoldBy). */
  canEditSoldBy?: boolean;
};

export function PlanCreateDialog({
  open,
  onOpenChange,
  lockedPatient,
  subtype: subtypeProp = 'plan',
  editPackageId,
  canEditCash = true,
  canDeleteCash = true,
  cashPermissions,
  canViewLog = false,
  canDeleteService = true,
  canPrint = true,
  canEditSoldBy = false,
}: Props) {
  const qc = useQueryClient();
  void canPrint; // the Print / Save-PDF affordance lives in PlanDetailDialog; accepted here for prop-parity with plans.tsx
  const isEdit = editPackageId != null;
  const [logOpen, setLogOpen] = useState(false);
  // Edit mode keys reassignment by `package_bundles.id` (the row the user
  // clicks). The dialog opens in bundle-mode and updates every service
  // line under that bundle in one save. For a configurable-discount
  // group, `configBundleIds` carries every bundle in the group so the
  // save cascades across all of them (matches the trash, which deletes
  // the whole group).
  const [soldByCtx, setSoldByCtx] = useState<{ bundleId: number; configBundleIds: number[] | null } | null>(null);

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
    // gcTime 0 so the cached random_id does NOT survive an unmount. The /plans
    // page mounts this dialog on demand and unmounts it on close; the default
    // 5-min cache let the NEXT plan reuse the PREVIOUS plan's random_id, which
    // tripped the backend one-bundle guard on a 2nd bundle create. Discarding
    // on unmount forces a fresh random_id per create session.
    gcTime: 0,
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

  // In edit mode the prop is ignored — `routes/plans.tsx` opens the edit
  // dialog without a `subtype` set (it doesn't know the saved plan's
  // type ahead of time), so we derive it from the loaded package's
  // `plan_type`. Without this, deleting the bundle row in an edit
  // session left the dialog rendering "Select service…" + a discount
  // picker because subtype defaulted to `'plan'`.
  const subtype: 'plan' | 'bundle' = isEdit
    ? editData.data?.package.plan_type === 'bundle'
      ? 'bundle'
      : 'plan'
    : subtypeProp;

  // Stable random_id for the create session. The backend regenerates
  // `random_id` on every `getCreateFormData` call (the
  // `Str::random(32)` line in PlanService), so reading
  // `formData.data?.random_id` directly meant the value silently
  // rotated on any formData refetch — including the ones we trigger
  // ourselves via `qc.invalidateQueries(['plans','create','form-data',…])`
  // after voucher reservations and row deletes. When that happened
  // between addServiceRow and savePlan, the save sent the NEW random_id
  // while the staged `package_bundles` rows still carried the OLD one;
  // `storePackageBundlesOptimized`'s bind step (which filters on
  // `id + random_id`) silently no-op'd and the saved package landed
  // empty — exactly the plan #47288 symptom. Capture the random_id
  // on first read and pin it for the rest of the session.
  const [stableCreateRandomId, setStableCreateRandomId] = useState<string>('');
  useEffect(() => {
    if (isEdit) return;
    const fromServer = formData.data?.random_id ?? '';
    if (fromServer && !stableCreateRandomId) {
      setStableCreateRandomId(fromServer);
    }
  }, [formData.data?.random_id, isEdit, stableCreateRandomId]);

  const randomId = isEdit
    ? editData.data?.package.random_id ?? ''
    : stableCreateRandomId;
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

  // Fresh random_id per CREATE session. On the patient-detail page the
  // dialog is permanently mounted, so without this the captured
  // `stableCreateRandomId` (set once) leaks into the NEXT plan — and since
  // the plan-create idempotency key is `plan-create-<random_id>`, a second
  // plan would replay the first's response and silently NOT save. On close
  // we drop the captured id AND remove the cached form-data so the next
  // open refetches a brand-new random_id (removeQueries, not invalidate, so
  // the capture effect can't grab the stale value before the refetch lands).
  const prevOpenRef = useRef(open);
  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;
    // Permanently-mounted (patient) page: drop the captured id + cached
    // form-data on CLOSE so the next open refetches a fresh random_id. The
    // /plans page unmounts the dialog on close instead — `gcTime: 0` on the
    // form-data query (below) covers that path by discarding the cache on
    // unmount, so a remount can't reuse the previous plan's random_id.
    if (wasOpen && !open && !isEdit) {
      setStableCreateRandomId('');
      qc.removeQueries({ queryKey: ['plans', 'create', 'form-data', patient?.id ?? 0] });
    }
  }, [open, isEdit, qc, patient?.id]);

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

  // Proactive discount-info fetch — when a configurable Buy/Get
  // discount is picked, the response carries `preview_rows` describing
  // the BUY + GET breakdown that *would* be staged on Add row click.
  // Fetching here (before commit) lets us render
  // `<ConfigurableDiscountPreview>` so the operator sees the expanded
  // structure first, instead of clicking Add and watching N rows
  // materialise out of nowhere. Mirrors the legacy admin's
  // `#configurable_preview` alert box behaviour.
  // Disabled in `bundle` subtype because the discount picker isn't
  // shown on bundles.
  const discountPreview = useQuery({
    queryKey: ['plans', 'discount-preview', locationId, draftServiceId, draftDiscountId, subtype],
    queryFn: () => fetchDiscountInfo({
      service_id: Number(draftServiceId),
      discount_id: Number(draftDiscountId),
      patient_id: patient!.id,
      location_id: Number(locationId),
      subtype,
    }),
    enabled: subtype !== 'bundle' && !!patient && !!locationId && !!draftServiceId && !!draftDiscountId,
    // The Add-row mutation issues the SAME fetch on click — keeping a
    // short cache here means the second call is essentially free, and
    // the operator's preview stays consistent with what gets staged.
    staleTime: 30_000,
  });

  // Discount Type (%/Flat) + Value inputs sit inline in the add-service row
  // (matching crm2). For a PRESET discount they display the configured rate
  // read-only; for a CUSTOM discount (getdiscountinfo → custom_checked=1)
  // they become editable and feed the addCustomDiscountRow apply path.
  const [customDiscountType, setCustomDiscountType] = useState<'Fixed' | 'Percentage'>('Percentage');
  const [customDiscountValue, setCustomDiscountValue] = useState('');
  const discInfo = subtype === 'bundle' ? undefined : discountPreview.data;
  const isCustomDiscount = discInfo?.custom_checked === 1 && discInfo?.is_configurable !== true;
  // Preset (non-custom, non-configurable) discounts surface their configured
  // Type + amount read-only, so the operator sees the rate without a field.
  const presetRateType =
    discInfo && !isCustomDiscount && discInfo.is_configurable !== true
      ? String(discInfo.discount_type ?? '')
      : '';
  const presetRateValue =
    discInfo && !isCustomDiscount && discInfo.is_configurable !== true
      ? String(discInfo.discount_price ?? '')
      : '';
  // Custom (cap) discounts: the real allowed range, from the allocation —
  // a % input is capped at max_percentage ("up to 30%"); a flat input at
  // max_fixed_amount (= 30% of the price). These drive the placeholder,
  // the range hint, and the over-cap error so the operator sees the EXACT
  // limit, not a generic 0–100. (See PlanDiscountService custom validation.)
  const customMaxPct = isCustomDiscount ? Number(discInfo?.max_percentage ?? 0) : 0;
  const customMaxFixed = isCustomDiscount ? Number(discInfo?.max_fixed_amount ?? 0) : 0;
  const customCapMax = customDiscountType === 'Percentage' ? customMaxPct : customMaxFixed;
  // "0–30" for %, "0–4,500" for a flat-rupee cap.
  const customRangeText = `0–${customDiscountType === 'Percentage'
    ? customMaxPct
    : Math.round(customMaxFixed).toLocaleString()}`;
  // Human label for the cap, reused in the hint + over-cap error.
  const customCapLabel = customDiscountType === 'Percentage'
    ? `${customMaxPct}%`
    : `Rs ${Math.round(customMaxFixed).toLocaleString()} (${customMaxPct}% of the price)`;

  // Pending-voucher ledger — tracks voucher_id + amount per staged row so
  // we can refund on delete/cancel. Keyed by staged row id.
  const [voucherLedger, setVoucherLedger] = useState<
    Map<number, { voucher_id: number; amount: number }>
  >(new Map());

  // Edit-mode pending removals. Trash clicks in edit mode now stage rows
  // for deletion locally instead of committing immediately; the actual
  // cascadeDeleteGroup / deletePackageAdvance calls fire inside the save
  // mutation so Update plan becomes the single commit point and Cancel
  // reverts everything (adds and removals alike). Create mode still uses
  // the immediate-delete `removeRow` mutation since its rows are orphans
  // tied to random_id and `teardownStagedPlan` already cleans them up.
  const [pendingRemovedServiceIds, setPendingRemovedServiceIds] = useState<Set<number>>(new Set());
  const [pendingRemovedPaymentIds, setPendingRemovedPaymentIds] = useState<Set<number>>(new Set());

  // Payment
  const [paymentMode, setPaymentMode] = useState<string>('');
  const [cashAmount, setCashAmount] = useState<string>('');

  // "Sold by" candidate set + auto-pick. Source-of-truth lives on the
  // backend's `getAppointmentInfo(patient, location)` — the same call
  // the legacy plan form makes to populate `#add_sold_by`. Edit mode
  // already received the resolved set via `editData.users` /
  // `editData.selectedUserId`; create mode fires the lookup the moment
  // both anchors are picked.
  //
  // Eligibility rules (centralised server-side):
  //   • Universe        — doctors `is_allocated = 1` at this centre,
  //   • Visible options — auto-pick ∪ doctors who treated this patient
  //                       at this centre in the last 30 days,
  //   • Auto-pick       — most-recent consultation's doctor, only if
  //                       still allocated to the centre.
  const soldByQuery = useQuery({
    queryKey: ['plans', 'sold-by-candidates', patient?.id, locationId],
    queryFn: () => fetchSoldByCandidates(Number(patient!.id), Number(locationId)),
    enabled: !!patient?.id && !!locationId && !isEdit,
    staleTime: 30_000,
  });

  // Unified read for both modes: edit gets the pre-resolved bundle off
  // editData; create runs `soldByQuery`. Same shape either way so the
  // `<SoldBySelect>` and the Add mutations don't need to branch.
  const soldByCandidates = useMemo(() => {
    if (isEdit) {
      return {
        users: editData.data?.users ?? {},
        selectedDoctorId: editData.data?.selectedUserId ?? null,
      };
    }
    return soldByQuery.data ?? { users: {}, selectedDoctorId: null };
  }, [isEdit, editData.data?.users, editData.data?.selectedUserId, soldByQuery.data]);

  // Operator-controlled value of the dropdown. Defaults to the auto-pick
  // and sticks once the operator overrides it; we deliberately don't
  // re-snap to selectedDoctorId on every render so a deliberate change
  // is preserved across multiple Add clicks. Resets when the underlying
  // candidate set's auto-pick changes (patient or centre swap), which
  // also matches what the legacy form does on those triggers.
  const [soldByPick, setSoldByPick] = useState<string>('');
  const lastAutoPickRef = useRef<number | null>(null);
  useEffect(() => {
    const auto = soldByCandidates.selectedDoctorId;
    if (auto !== lastAutoPickRef.current) {
      lastAutoPickRef.current = auto;
      setSoldByPick(auto != null ? String(auto) : '');
    }
  }, [soldByCandidates.selectedDoctorId]);

  const soldByUserId = soldByPick ? Number(soldByPick) : null;

  // Compute the net amount the legacy backend expects alongside the
  // discount_id. The discount endpoint returns the net_amount and
  // discount_price; if no discount, fall back to service price.
  const addRow = useMutation({
    mutationFn: async () => {
      if (!patient || !locationId || !draftServiceId) {
        throw new Error('Patient, centre, and service are required.');
      }
      if (!soldByUserId) {
        // Belt-and-braces — the Add button is also disabled in this
        // state, but a runtime check protects against ever writing a
        // package_services row with sold_by NULL again. Reports rely on
        // this column to attribute upsell revenue.
        throw new Error('Pick a Sold by before adding.');
      }
      const serviceId = Number(draftServiceId);
      const discountId = draftDiscountId ? Number(draftDiscountId) : null;

      if (subtype === 'bundle') {
        // Mirrors the disabled-button guard above. Catches the case
        // where someone re-enables the button via devtools or hits the
        // mutation programmatically — same rule legacy enforced.
        if (visibleStagedRows.length > 0) {
          throw new Error(
            'A plan can have only one bundle. Remove the current bundle to add a different one.',
          );
        }
        // Bundle price is read from the catalog; server re-validates on add.
        // In the `bundle` subtype the query returns BundleCatalogItem rows
        // (with `regular_price` + `source_type`); cast at the use site so
        // we don't leak those bundle-only fields into ServiceCatalogItem.
        const bundle = ((services.data ?? []) as BundleCatalogItem[]).find(
          (s) => s.id === serviceId,
        );
        const netAmount = Number(bundle?.price ?? 0);
        // Pass the catalog regular through so the staged row carries
        // bundle.services_price (or service_bundle.service.price ×
        // sessions) immediately. Without this, the freshly-added row
        // falls back to `service_price` for the Regular column and
        // reads the SOLD value — the bug the user flagged.
        const catalogRegular = bundle?.regular_price !== undefined
          ? Number(bundle.regular_price)
          : undefined;
        const sourceType = bundle?.source_type;
        // Keep the return shape consistent with the plan path below so
        // onSuccess can destructure uniformly — bundles never carry a
        // voucher, so it's always null here.
        const row = await addBundleRow({
          bundle_id: serviceId,
          location_id: Number(locationId),
          net_amount: netAmount,
          random_id: randomId,
          sold_by: soldByUserId,
          catalog_regular_price: catalogRegular,
          catalog_source_type: sourceType,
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
          // Custom discount: the Type + Value inputs are inline in the row.
          // Abort the preset-add path — once the preview resolves the Add
          // button routes to addCustomDiscountRow instead. (Reached only if
          // Add is clicked before the discount preview has loaded.)
          throw new Error('This is a custom discount — set the Type and Value, then Add.');
        }
        if (!info) {
          // Price lookup failed (network blip / server error). DO NOT fall
          // through with netAmount=0 and stage a row — that silently
          // undercharges the plan by the full service price (the realistic
          // P0 the audit flagged). Abort so nothing is staged and the
          // operator sees the error (onError below). The server-side price
          // cap is the backstop, but failing here is the right UX.
          throw new Error('PRICE_LOOKUP_FAILED');
        }
        netAmount = Number(info.net_amount || 0);
        discountPrice = Number(info.discount_price || 0);
        isVoucher = info.discount_is_voucher === true;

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
        if (!info) {
          // Same guard as the discount branch — a failed catalog lookup
          // must NOT stage a 0-priced (undercharged) row.
          throw new Error('PRICE_LOOKUP_FAILED');
        }
        netAmount = Number(info.net_amount ?? info.service_price ?? 0);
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
        // Tell the backend the SPA has already reserved the voucher
        // balance for this row — without the flag, the backend's
        // `consumeVoucherForBundle` would decrement `user_vouchers`
        // a second time, double-charging the patient. The save path
        // still writes the PackageVouchers journal so delete-time
        // refunds use the right amount.
        voucher_pre_reserved: isVoucher && discountPrice > 0,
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
        // Drop the just-reserved voucher from the cached form data so
        // the dropdown doesn't keep offering it for the next row
        // (where the freshly-zeroed balance would land in the
        // depleted-voucher branch and produce a row tagged with the
        // voucher but with no actual discount applied).
        //
        // CRITICAL: must NOT invalidate the form-data query — the
        // server regenerates `random_id` on every fetch
        // (`PlanService::getCreateFormData` → `Str::random(32)`), so a
        // refetch rotates the id the dialog has been threading
        // through `addServiceRow`. The next `savePlan` would send the
        // NEW random_id and the backend's bind step
        // (`PlanService::storePackageBundlesOptimized`) would no-op:
        // `package_bundles.random_id` still holds the OLD value, the
        // bundles never get `package_id` stamped on them, and the
        // saved `packages` row ends up with `total_price` set but
        // zero bundles attached. That's the empty-plan-after-save bug
        // observed on plan #47288. Surgically updating the cached
        // payload keeps the random_id stable.
        qc.setQueryData<PlanCreateFormData>(
          ['plans', 'create', 'form-data', patient?.id ?? 0],
          (old) => old
            ? { ...old, discounts: old.discounts.filter((d) => d.id !== voucher.voucher_id) }
            : old,
        );
      }
      setDraftServiceId('');
      setDraftDiscountId('');
    },
    onError: (err) => {
      // PRICE_LOOKUP_FAILED (and any other add-row error): nothing was
      // staged. Tell the operator so they retry rather than silently
      // saving an undercharged 0 row or losing the click. Plain-Error
      // messages (e.g. the custom-discount guard) pass through verbatim.
      const msg =
        err instanceof Error && err.message === 'PRICE_LOOKUP_FAILED'
          ? 'Could not fetch the price for this service. Please try adding it again.'
          : err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Could not add the service. Please try again.';
      toast.error(msg);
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
      if (!soldByUserId) {
        throw new Error('Pick a Sold by before adding.');
      }
      const value = Number(customDiscountValue);
      if (!value || value <= 0) throw new Error('Enter a discount value greater than zero.');
      // Pre-check against the exact cap so the operator gets a specific
      // message instantly (the server is still the authority below).
      if (customCapMax > 0 && value > customCapMax) {
        throw new Error(`Maximum allowed is ${customCapLabel}.`);
      }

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
        throw new Error(`Maximum allowed is ${customCapLabel}.`);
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
      setCustomDiscountValue('');
    },
  });

  const removeRow = useMutation({
    mutationFn: async (rawIds: number[]) => {
      // Dedup defensively — if `groupRows` ever produced duplicates the
      // second delete would hit a row that's already been force-deleted
      // by the first, and the legacy backend reads `$pkg->package_id`
      // unguarded which 500s.
      const ids = Array.from(new Set(rawIds));

      // Atomic cascade: voucher refunds + per-row deletes in a single
      // backend DB transaction (`/api/plans/cascade-delete`). Replaces
      // the earlier "best-effort sequential loop" that left half-state
      // on partial failure (voucher refunded but row still here, or
      // rows 1–3 gone with row 4 failed). Closes G6.
      const vouchers: Array<{ voucher_id: number; amount: number }> = [];
      for (const id of ids) {
        const v = voucherLedger.get(id);
        if (v) vouchers.push({ voucher_id: v.voucher_id, amount: v.amount });
      }

      const result = await cascadeDeleteGroup({
        ids,
        random_id: randomId,
        patient_id: patient?.id,
        vouchers: vouchers.length > 0 ? vouchers : undefined,
      });

      return { removed: result.removed_ids, failures: [] as { id: number; error: unknown }[] };
    },
    onSuccess: ({ removed }) => {
      // removeRow runs in create mode, AND in edit mode for voucher-
      // discounted rows (immediate cascade so the voucher balance is
      // freed up in the same dialog session). For unbound create-mode
      // rows there's no cached plan to invalidate. For edit-mode
      // voucher rows the backend just refunded the user_vouchers
      // ledger, so the formData query needs to refetch — otherwise
      // the catalog still believes the voucher is depleted and the
      // operator can't pick it for another row without saving and
      // reopening the dialog.
      const removedSet = new Set(removed);
      setStagedRows((prev) => prev.filter((r) => !removedSet.has(r.id)));
      setVoucherLedger((prev) => {
        const next = new Map(prev);
        for (const id of removed) next.delete(id);
        return next;
      });
      qc.invalidateQueries({ queryKey: ['plans', 'create', 'form-data', patient?.id ?? 0] });
    },
    onError: (err) => {
      // The cascade endpoint returns a single error message when the
      // transaction rolls back. Show it verbatim — it's the only way
      // the operator knows whether the failure was a consumed-service
      // guard, a network hiccup, or a voucher-refund issue.
      const msg = err instanceof ApiError ? err.message : 'Could not remove services.';
      toast.error(msg);
    },
  });

  // Edit-mode payment ledger management — pencil opens the cash-edit
  // dialog (existing component used by the detail surface). Trash now
  // stages the row in pendingRemovedPaymentIds; the actual
  // `deletePackageAdvance` call fires inside the save mutation so
  // Update plan is the single commit point.
  const [cashEditId, setCashEditId] = useState<number | null>(null);

  // Pending-removal-aware views over the staged service list and the
  // server-loaded payment ledger. Everything downstream — totals, table
  // render, Update-plan validation, the empty-state banner — reads
  // through these so a Trash click in edit mode reflects in the UI
  // without touching the server.
  const visibleStagedRows = useMemo(
    () => stagedRows.filter((r) => !pendingRemovedServiceIds.has(r.id)),
    [stagedRows, pendingRemovedServiceIds],
  );
  const visiblePackageAdvances = useMemo(
    () =>
      (editData.data?.packageadvances ?? []).filter((a) => !pendingRemovedPaymentIds.has(a.id)),
    [editData.data?.packageadvances, pendingRemovedPaymentIds],
  );

  // Bundle subtype is strictly one-per-plan (legacy `create-bundle.js`
  // enforced this with a toastr; the SPA dropped the guard during the
  // port and operators were able to stack multiple bundles onto a
  // single bundle-type plan, which then mis-priced and confused the
  // detail view). Block the Add row button + ship a tooltip that
  // explains why; the backend `addBundleService` should also reject
  // for defense in depth.
  const bundleAlreadyAdded =
    subtype === 'bundle' && visibleStagedRows.length > 0;

  const total = useMemo(
    () => visibleStagedRows.reduce((sum, r) => sum + Number(r.tax_including_price || 0), 0),
    [visibleStagedRows],
  );

  // Derive session totals from the current staged rows so the hero
  // updates the moment a bundle is removed/added — `editData.session_count`
  // is a server snapshot from the load-time fetch and we deliberately
  // don't refetch editData on remove (would stomp any not-yet-bound
  // orphan rows the operator just added). Falls back to children.length
  // when the row didn't pre-aggregate (newly-added rows in this session).
  const localSessions = useMemo(() => {
    let total = 0;
    let consumed = 0;
    for (const r of visibleStagedRows) {
      total += r.session_count ?? r.children?.length ?? 0;
      consumed += r.consumed_count != null
        ? r.consumed_count
        : (r.children?.filter((c) => c.is_consumed).length ?? 0);
    }
    return { total, consumed };
  }, [visibleStagedRows]);

  // Existing payments on this plan (edit mode only). Mirrors PlanDetailDialog's
  // filter exactly: only `cash_flow='in'` rows that aren't adjustment/cancel
  // bookkeeping count as revenue, and only `is_refund` outflows count as
  // money returned. Anything else (e.g. `is_setteled` ledger entries) is
  // internal accounting that must NOT enter the balance calc — same trap the
  // legacy edit form fell into. Filters out pending-removed advances so the
  // outstanding balance reflects the post-Update-plan state immediately.
  const existingPayments = useMemo(() => {
    if (!isEdit) return { cashIn: 0, refundsOut: 0 };
    const truthy = (v: number | boolean | string | undefined) =>
      v === true || v === 1 || v === '1';
    let cashIn = 0;
    let refundsOut = 0;
    for (const a of visiblePackageAdvances) {
      const amt = Number(a.cash_amount || 0);
      if (a.cash_flow === 'in' && !truthy(a.is_adjustment) && !truthy(a.is_cancel)) {
        cashIn += amt;
      } else if (a.cash_flow === 'out' && truthy(a.is_refund)) {
        refundsOut += amt;
      }
    }
    return { cashIn, refundsOut };
  }, [isEdit, visiblePackageAdvances]);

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

  // Edit-mode "is there anything to save?" gate. Without this, the
  // Update plan button stayed enabled the moment the dialog opened —
  // an idle click would post `updatePlan` with the same package_bundles
  // list and zero ledger movement, which is a no-op on the server but
  // a confusing affordance for the operator (it implied something
  // changed). A change is anything that would actually move data:
  //   • a service marked for removal
  //   • a payment marked for removal
  //   • a row added in this session (id absent from the loaded plan)
  //   • a cash amount entered with a payment mode picked
  const hasChanges = useMemo(() => {
    if (!isEdit) return true;
    if (pendingRemovedServiceIds.size > 0) return true;
    if (pendingRemovedPaymentIds.size > 0) return true;
    if (cashNumber > 0 && paymentMode) return true;
    const originalIds = new Set((editData.data?.packagebundles ?? []).map((r) => r.id));
    return stagedRows.some((r) => !originalIds.has(r.id));
  }, [
    isEdit,
    pendingRemovedServiceIds,
    pendingRemovedPaymentIds,
    cashNumber,
    paymentMode,
    editData.data?.packagebundles,
    stagedRows,
  ]);

  const save = useMutation({
    mutationFn: async () => {
      if (!patient || !locationId || !appointmentId) {
        throw new Error('Patient, centre, and appointment are required.');
      }
      // Create mode must have at least one row — there's nothing to bind
      // otherwise. Edit mode is allowed to drop to zero services since
      // legacy admin let operators delete every row in sequence and
      // leave the plan empty (a refund-style end state). Update plan
      // commits the deletes; the package row stays.
      if (!isEdit && visibleStagedRows.length === 0) {
        throw new Error('Add at least one service.');
      }
      if (cashNumber > 0 && !paymentMode) {
        throw new Error('Payment mode is required when a cash amount is entered.');
      }

      if (isEdit) {
        if (settled) {
          throw new Error('This plan is settled and cannot be modified.');
        }

        // Flush pending service removals before updatePlan so the
        // package binds to the kept set only. Voucher refunds run as a
        // best-effort prelude (legacy semantics — a network hiccup
        // shouldn't block the row delete; worst case the voucher
        // ledger needs manual reconciliation, which is the existing
        // recovery path). Service deletes are sequential to avoid the
        // session-lock + soft-delete race the legacy plan-form.js
        // walked into when it issued concurrent deletes.
        if (pendingRemovedServiceIds.size > 0) {
          const removalIds = Array.from(pendingRemovedServiceIds);
          // Atomic cascade — voucher refunds + per-row deletes in one
          // backend transaction. If anything fails the whole batch
          // rolls back, the operator sees the failure message, and
          // the staged-removal state survives so they can retry.
          // The earlier sequential loop here had the same drift
          // problem as the create-mode removeRow path (G6).
          const vouchers: Array<{ voucher_id: number; amount: number }> = [];
          for (const id of removalIds) {
            const v = voucherLedger.get(id);
            if (v) vouchers.push({ voucher_id: v.voucher_id, amount: v.amount });
          }
          await cascadeDeleteGroup({
            ids: removalIds,
            random_id: randomId,
            patient_id: patient.id,
            vouchers: vouchers.length > 0 ? vouchers : undefined,
          });
        }

        // Flush pending payment removals before updatePlan so the
        // backend's cash-total recompute reads the post-delete ledger.
        // `cashReceiveRemain` matches the legacy "remaining cash in"
        // hint — the visible advances already exclude the rows being
        // removed (see the memo above), so the sum is the right
        // post-flush total.
        if (pendingRemovedPaymentIds.size > 0) {
          const remainingCashIn = visiblePackageAdvances
            .filter((p) => p.cash_flow === 'in' && !p.is_cancel)
            .reduce((s, p) => s + Number(p.cash_amount || 0), 0);
          for (const id of pendingRemovedPaymentIds) {
            await deletePackageAdvance({
              packageAdvanceId: id,
              cashReceiveRemain: remainingCashIn,
            });
          }
        }

        const resp = await updatePlan({
          random_id: randomId,
          patient_id: patient.id,
          location_id: Number(locationId),
          appointment_id: appointmentId,
          total: total.toFixed(2),
          package_bundles: visibleStagedRows.map((r) => r.id),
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
        package_bundles: visibleStagedRows.map((r) => r.id),
        payment_mode_id: paymentMode ? Number(paymentMode) : undefined,
        cash_amount: cashNumber || undefined,
      });
      if (!resp.status) {
        throw new Error(resp.message ?? 'Save failed.');
      }
      return resp;
    },
    onSuccess: (resp) => {
      // Confirm the write — every sibling create/edit dialog
      // (consultation, treatment, membership) toasts on success; this
      // dialog never did, so plan/bundle creation silently closed with
      // no feedback (most noticeable from the patient card). Prefer the
      // backend message, fall back to a mode/subtype-specific string.
      toast.success(
        resp?.message ??
          (isEdit
            ? 'Plan updated.'
            : subtype === 'bundle'
              ? 'Bundle created.'
              : 'Plan created.'),
      );
      qc.invalidateQueries({ queryKey: ['plans'] });
      qc.invalidateQueries({ queryKey: ['plans-global'] });
      // Cross-entity refresh — first plan payment may flip the lead
      // to Converted (and the appointment to Converted). Refresh the
      // lead drawer/list so they show fresh state.
      qc.invalidateQueries({ queryKey: ['leads'] });
      // Clear local state; backend has committed the rows into a real package.
      // Voucher reservations transfer to the package on save — no refund needed.
      setStagedRows([]);
      setDraftServiceId('');
      setDraftDiscountId('');
      setCashAmount('');
      setPaymentMode('');
      setAppointmentId('');
      setVoucherLedger(new Map());
      setPendingRemovedServiceIds(new Set());
      setPendingRemovedPaymentIds(new Set());
      setCustomDiscountValue('');
      onOpenChange(false);
    },
    onError: () => {
      // Mid-flush failure (e.g. consumed-row guard tripped during a
      // staged delete) leaves the deletes that already came down
      // server-side committed. Refetch editData so the staged list
      // reflects ground truth, and reset the pending sets — keeping
      // them would hide rows the server still has, leaving the
      // operator stuck retrying the same failing flush. The inline
      // ErrorBanner below the form surfaces the message.
      if (isEdit) {
        editData.refetch();
        setPendingRemovedServiceIds(new Set());
        setPendingRemovedPaymentIds(new Set());
      }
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
    if (!randomId) {
      // Reset local state regardless and bail.
      setVoucherLedger(new Map());
      setCustomDiscountValue('');
      setStagedRows([]);
      setDraftServiceId('');
      setDraftDiscountId('');
      setCashAmount('');
      setPaymentMode('');
      setAppointmentId('');
      if (!isEdit) setLocationId('');
      return;
    }

    // What needs to be deleted server-side on cancel:
    //   • Create mode: every staged row — they're orphans tied to
    //     `random_id` with `package_id=null` until savePlan binds them.
    //   • Edit mode: only rows ADDED in this session. The backend's
    //     addBundleService binds new rows to the existing package
    //     immediately (`package_id` set, `is_allocate=1`), so without
    //     this targeted cleanup an "Add row → Cancel" flow leaves the
    //     row stuck on the plan even though the operator never hit
    //     Update plan. Existing rows from `editData` are preserved.
    const originalIds = isEdit
      ? new Set((editData.data?.packagebundles ?? []).map((r) => r.id))
      : new Set<number>();
    const toRemove = isEdit
      ? stagedRows.filter((r) => !originalIds.has(r.id))
      : stagedRows;

    if (toRemove.length > 0) {
      // Cancel-cleanup: same atomic cascade the staged-removal flush
      // uses, so a partial failure here can't leave a half-deleted
      // group behind. Best-effort wrapper (`.catch(() => {})`) keeps
      // the dialog close path resilient — the user clicked Cancel,
      // they shouldn't be blocked by a network failure on cleanup.
      const vouchers: Array<{ voucher_id: number; amount: number }> = [];
      for (const r of toRemove) {
        const v = voucherLedger.get(r.id);
        if (v) vouchers.push({ voucher_id: v.voucher_id, amount: v.amount });
      }
      await cascadeDeleteGroup({
        ids: toRemove.map((r) => r.id),
        random_id: randomId,
        patient_id: patient?.id,
        vouchers: vouchers.length > 0 ? vouchers : undefined,
      }).catch(() => { /* Cancel-path is best-effort; orphans get caught by daily cleanup. */ });
    }

    if (isEdit) {
      // Edit-mode cleanup invalidates list-level caches that may have
      // pre-fetched the in-progress add (plan datatable, patient sidebar).
      qc.invalidateQueries({ queryKey: ['plans-global'] });
      qc.invalidateQueries({ queryKey: ['plans'] });
      // A payment recorded during the edit session may have cascaded
      // to the lead — refresh leads too.
      qc.invalidateQueries({ queryKey: ['leads'] });
    }

    setVoucherLedger(new Map());
    setCustomDiscountValue('');
    setStagedRows([]);
    setDraftServiceId('');
    setDraftDiscountId('');
    setCashAmount('');
    setPaymentMode('');
    setAppointmentId('');
    if (!isEdit) setLocationId('');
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
    // Pending removals never hit the server, so a Cancel is just
    // dropping the local set — the rows reappear on next open.
    setPendingRemovedServiceIds(new Set());
    setPendingRemovedPaymentIds(new Set());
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
            sessions={localSessions.total}
            consumed={localSessions.consumed}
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

            {/* One-bundle-per-plan banner — same UX as the addLocked
                banner above. The button is disabled and tooltipped, but
                a tooltip on a greyed-out control is easy to miss; an
                inline banner tells the operator exactly why and what to
                do next. */}
            {bundleAlreadyAdded && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-[12.5px] text-warning ring-1 ring-inset ring-warning/20"
              >
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>
                  A plan can have only one bundle. Remove the current bundle to add a different one.
                </span>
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
                    (subtype === 'bundle'
                      ? 'md:grid-cols-[1fr_1fr_auto]'
                      : 'md:grid-cols-[1.2fr_1.2fr_auto_auto_1.2fr_auto]')
                  }
                >
                  <Select
                    aria-label={subtype === 'bundle' ? 'Bundle' : 'Service'}
                    value={draftServiceId}
                    onChange={(e) => {
                      setDraftServiceId(e.target.value);
                      setCustomDiscountValue('');
                      // Clear any stale add error so a previous discount's
                      // message (e.g. "Maximum allowed is 30%") doesn't linger
                      // over the new pick.
                      addRow.reset();
                      addCustomDiscountRow.reset();
                    }}
                    disabled={!locationId || services.isLoading}
                  >
                    <option value="">
                      {subtype === 'bundle' ? 'Select bundle…' : 'Select service…'}
                    </option>
                    {(services.data ?? []).map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </Select>
                  {subtype !== 'bundle' && (() => {
                    // Filter the dropdown to discounts the operator's
                    // selected service is actually allocated against:
                    //   • Configurable → BUY services from
                    //     `base_discount_services` (the GET rows are
                    //     auto-added at save time, so they're not
                    //     surfaced here).
                    //   • Simple → service allocations from
                    //     `discount_has_locations`.
                    // Backend collapses both into `service_ids` per
                    // discount; we just check membership.
                    const selectedServiceId = draftServiceId ? Number(draftServiceId) : null;
                    const eligibleDiscounts = selectedServiceId == null
                      ? []
                      : discountCatalog.filter((d) =>
                          (d.service_ids ?? []).includes(selectedServiceId),
                        );
                    return (
                      <Select
                        aria-label="Discount"
                        value={draftDiscountId}
                        onChange={(e) => {
                          setDraftDiscountId(e.target.value);
                          setCustomDiscountValue('');
                          // Same: drop a stale over-cap / lookup error when the
                          // operator switches discounts.
                          addRow.reset();
                          addCustomDiscountRow.reset();
                        }}
                        disabled={!draftServiceId || eligibleDiscounts.length === 0}
                      >
                        <option value="">
                          {!draftServiceId
                            ? 'No discount'
                            : eligibleDiscounts.length === 0
                              ? 'No discounts available'
                              : 'No discount'}
                        </option>
                        {/* Configurable Buy/Get discounts get a "·
                            Buy/Get" suffix so the operator knows
                            BEFORE picking that the discount will
                            expand into multiple rows. The full
                            preview still appears under the row
                            builder once selected — this just primes
                            expectations on the dropdown step itself.
                            Closes G8 (no backend change needed:
                            `discounts.type` is already on the
                            catalog enum).
                            Vouchers and discounts share this table —
                            tag each option with `(voucher)` /
                            `(discount)` so the operator can tell
                            them apart at a glance (the kind drives
                            different downstream behaviour: vouchers
                            decrement `user_vouchers.amount`, regular
                            discounts don't). */}
                        {eligibleDiscounts.map((d) => {
                          const kindLabel = d.discount_type === 'voucher' ? ' (voucher)' : ' (discount)';
                          const configurableSuffix = d.type === 'Configurable' ? ' · Buy/Get' : '';
                          return (
                            <option key={d.id} value={d.id}>
                              {d.name}{kindLabel}{configurableSuffix}
                            </option>
                          );
                        })}
                      </Select>
                    );
                  })()}
                  {/* Discount Type + Value (crm2 parity). Read-only display
                      of the chosen discount's configured rate; for a Custom
                      discount they're editable and drive addCustomDiscountRow. */}
                  {subtype !== 'bundle' && (
                    <Select
                      aria-label="Discount type"
                      value={
                        isCustomDiscount
                          ? customDiscountType
                          : presetRateType === 'Percentage' || presetRateType === 'Fixed'
                            ? presetRateType
                            : ''
                      }
                      onChange={(e) => setCustomDiscountType(e.target.value as 'Fixed' | 'Percentage')}
                      disabled={!isCustomDiscount}
                      title={isCustomDiscount ? undefined : 'Set by the chosen discount'}
                    >
                      <option value="">Type</option>
                      <option value="Percentage">%</option>
                      <option value="Fixed">Flat</option>
                    </Select>
                  )}
                  {subtype !== 'bundle' && (
                    <Input
                      aria-label="Discount value"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      className="md:w-24"
                      value={isCustomDiscount ? customDiscountValue : presetRateValue}
                      onChange={(e) => setCustomDiscountValue(e.target.value)}
                      placeholder={
                        isCustomDiscount ? customRangeText : 'Value'
                      }
                      disabled={!isCustomDiscount}
                      readOnly={!isCustomDiscount}
                      title={isCustomDiscount ? undefined : 'Set by the chosen discount'}
                    />
                  )}
                  <SoldBySelect
                    users={soldByCandidates.users}
                    value={soldByPick}
                    onChange={setSoldByPick}
                    loading={!isEdit && soldByQuery.isLoading}
                    disabled={!locationId || !patient}
                    showLabel={false}
                    required
                  />
                  <Button
                    size="sm"
                    onClick={() => (isCustomDiscount ? addCustomDiscountRow.mutate() : addRow.mutate())}
                    disabled={
                      !draftServiceId
                      || !soldByPick
                      || addRow.isPending
                      || addCustomDiscountRow.isPending
                      || addLocked
                      || bundleAlreadyAdded
                      // Wait for the discount preview so the Add routes to the
                      // right path (preset vs custom) and never acts on a stale rate.
                      || (!!draftDiscountId && discountPreview.isLoading)
                      || (isCustomDiscount && (!customDiscountValue || Number(customDiscountValue) <= 0))
                    }
                    title={
                      bundleAlreadyAdded
                        ? 'A plan can have only one bundle. Remove the current bundle to add a different one.'
                        : addLocked
                          ? (addLockReason ?? undefined)
                          : !soldByPick
                            ? 'Pick a Sold by before adding'
                            : isCustomDiscount && (!customDiscountValue || Number(customDiscountValue) <= 0)
                              ? 'Enter the custom discount value before adding'
                              : undefined
                    }
                  >
                    {addRow.isPending || addCustomDiscountRow.isPending
                      ? <Loader2 className="size-3.5 animate-spin" />
                      : <Plus className="size-3.5" />}
                    Add row
                  </Button>
                </div>

                {/* Inline price read-out — shows the catalog price the
                    instant a service is picked, and the server's
                    after-discount net once a simple discount is selected.
                    Hidden for configurable Buy/Get discounts (their own
                    richer preview renders below) and for the bundle subtype
                    (no per-service discount picker there). */}
                {subtype !== 'bundle' && draftServiceId && !discountPreview.data?.is_configurable && (() => {
                  const selected = (services.data ?? []).find((s) => s.id === Number(draftServiceId));
                  const price = selected ? Number(selected.price) : null;
                  const discountedNet =
                    draftDiscountId && discountPreview.data
                      ? Number(discountPreview.data.net_amount)
                      : null;
                  return <ServicePricePreview price={price} discountedNet={discountedNet} />;
                })()}
                {addRow.error && (
                  <div className="mt-2 text-[12px] text-danger">
                    {addRow.error instanceof ApiError ? addRow.error.message : (addRow.error as Error).message}
                  </div>
                )}
                {addCustomDiscountRow.error && (
                  <div className="mt-2 text-[12px] text-danger">
                    {addCustomDiscountRow.error instanceof ApiError
                      ? addCustomDiscountRow.error.message
                      : (addCustomDiscountRow.error as Error).message}
                  </div>
                )}

                {/* Configurable Buy/Get preview — only renders when the
                    backend signals `is_configurable: true` for the
                    chosen discount. Shows the BUY + GET breakdown with
                    per-row net amounts so the operator confirms the
                    expansion BEFORE clicking Add row. Without this,
                    Add row would silently materialise N rows. */}
                {discountPreview.data?.is_configurable && (
                  <ConfigurableDiscountPreview
                    rows={discountPreview.data.preview_rows}
                    discountName={
                      discountCatalog.find((d) => d.id === Number(draftDiscountId))?.name ?? null
                    }
                  />
                )}

                {/* No separate "allowed range" hint — the Value placeholder
                    ("0–30" / "0–<30% of price>") already shows the cap, and
                    the over-cap error names it exactly. */}
              </section>
            )}

            {/* Staged rows */}
            {stagedRows.length > 0 && (
              <section>
                {/* Section header is redundant on the bundle subtype — the
                    bundle parent + indented children already read as a
                    single labelled card. Plan subtype keeps it because
                    operators stage many independent rows there. */}
                {subtype !== 'bundle' && (
                  <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                    {isEdit ? 'Services on this plan' : 'Staged services'}
                    <span className="text-fg-subtle">· {stagedRows.length}</span>
                  </div>
                )}
                <PlanServicesTable
                  rows={stagedRows.flatMap((r) => {
                    // Configurable-discount group membership. The group
                    // consists of every stagedRow with the same group key;
                    // the FIRST member (lowest id, deterministic) acts as
                    // the anchor — the only row to carry the sold-by
                    // pencil + the delete trash for the whole group.
                    // Mirrors the trash logic below (`renderRowAction`),
                    // so both affordances stay in lockstep visually.
                    const rowGroupKey = (r.config_group_id ?? r.configurable_group_id) ?? null;
                    const groupMembers = rowGroupKey != null
                      ? stagedRows.filter((s) => (s.config_group_id ?? s.configurable_group_id) === rowGroupKey)
                      : [];
                    const groupMemberIds = groupMembers.map((g) => g.id).sort((a, b) => a - b);
                    const isInConfigGroup = groupMembers.length > 1;
                    const isGroupAnchor = isInConfigGroup && groupMemberIds[0] === r.id;
                    // Only the anchor exposes sold-by editing on a config
                    // group. Solo rows / bundle parents stay editable via
                    // the prop. Non-anchor group members never get a pencil.
                    const rowCanEditSoldBy = isInConfigGroup ? (isGroupAnchor && canEditSoldBy) : canEditSoldBy;

                    const taxInc = Number(r.tax_including_price);
                    const tax = Number(r.tax_price);
                    // A row marked for removal renders struck-through
                    // and is skipped by the table's footer total. The
                    // flag also propagates to children so a bundle's
                    // session slices visually carry the same state as
                    // their parent.
                    const isMarkedForRemoval = pendingRemovedServiceIds.has(r.id);
                    // crm2 parity: Regular/Discount come straight from the
                    // stored package_bundles row (service_price /
                    // discount_price), never the live catalog — so a
                    // single-service line whose bundle_id collides with an
                    // unrelated bundles.id can't pull a phantom Regular.
                    // Shared with PlanDetailDialog via deriveRowPricing.
                    const { regularPrice, discountDelta } = deriveRowPricing(r);
                    const parent = {
                      id: r.id,
                      serviceName: r.service_name,
                      regularPrice,
                      discountName: r.discount_name ?? null,
                      discountDelta,
                      discountType: r.discount_type ?? null,
                      // Configurable discount grouping — tells the table
                      // to render this row under a "discount group" header
                      // and hide its individual trash. Deleting any row
                      // tears down the whole group server-side; the
                      // header trash makes that visible up front.
                      // The edit payload sends `config_group_id` (matches
                      // the DB column); the save-row response uses the
                      // legacy `configurable_group_id`. Accept either.
                      groupId: (r.config_group_id ?? r.configurable_group_id) ?? null,
                      groupName: r.discount_name ?? null,
                      // Configurable Buy/Get queue position — bubbled
                      // up from the first packageservice child by
                      // `fetchPlanEditData`. Renders a "1st / 2nd /
                      // 3rd" chip on the row so the operator can see
                      // which session must clear next without trial-
                      // and-error against the backend's 4xx.
                      consumptionOrder: r.consumption_order,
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
                      // Reassignment is a post-hoc correction — gated by
                      // permission alone, not by consumption state. The
                      // detail dialog applies the same rule. Config-group
                      // children get false (only anchor shows the pencil);
                      // see rowCanEditSoldBy computation above.
                      canEditSoldBy: rowCanEditSoldBy,
                      isPendingRemoval: isMarkedForRemoval,
                    };
                    // Bundle children render indented below the parent —
                    // mirrors `display.blade.php` showing each
                    // `package_services` row under its `package_bundles`
                    // parent. PlanServicesTable's footer already excludes
                    // `parentRowId != null` rows from the total sum.
                    //
                    // Skip the session-slice expansion for:
                    //   • rows already inside a configurable-discount
                    //     group — the synthesised group header (showing
                    //     the discount name) is the container the
                    //     operator reads, and expanding sessions there
                    //     duplicates each service ("↳ CoolGlide - Chin"
                    //     appearing twice).
                    //   • single-child rows — the parent already
                    //     represents the full picture, and a sole
                    //     indented child with the same name reads as
                    //     duplicate noise. The parent + ↳ children
                    //     hierarchy only earns its keep when the bundle
                    //     actually packs multiple sessions/services.
                    const inDiscountGroup =
                      (r.config_group_id ?? r.configurable_group_id) != null;
                    if (!r.children || r.children.length <= 1 || inDiscountGroup) return [parent];
                    const children = r.children.map((c) => {
                      const cTaxInc = Number(c.tax_including_price ?? 0);
                      const cTax = Number(c.tax_price ?? 0);
                      const cExcl = Number(c.tax_exclusive_price ?? cTaxInc - cTax);
                      return {
                        id: `${r.id}.${c.service_id}`,
                        serviceName: c.name,
                        parentRowId: r.id,
                        regularPrice: 0,
                        discountDelta: 0,
                        preTaxAmount: cExcl,
                        taxPrice: cTax,
                        totalPrice: cTaxInc,
                        isConsumed: !!c.is_consumed,
                        soldByName: c.sold_by_name ?? null,
                        // Synthesized child rows don't carry the child's
                        // package_services row id — only the parent row
                        // exposes a valid id for the reassign endpoint.
                        // Reassign at the parent level.
                        canEditSoldBy: false,
                        isPendingRemoval: isMarkedForRemoval,
                      };
                    });
                    return [parent, ...children];
                  })}
                  showConsumed={isEdit}
                  showSoldBy={isEdit}
                  // Parent rows in edit mode carry the `package_bundles.id`
                  // (the stagedRows shape). Children are synthesized strings
                  // ("123.45") and gated off above, so rowId is always a
                  // number-coercible bundle id. For a config-group anchor
                  // (only anchors are eligible — see rowCanEditSoldBy), the
                  // reassignment must cascade across every bundle in the
                  // group, so we gather the sibling bundle ids and pass
                  // them as configBundleIds.
                  onEditSoldBy={(rowId) => {
                    const id = Number(rowId);
                    if (!Number.isFinite(id)) return;
                    const row = stagedRows.find((s) => s.id === id);
                    const groupKey = (row?.config_group_id ?? row?.configurable_group_id) ?? null;
                    const groupSiblings = groupKey != null
                      ? stagedRows
                          .filter((s) => (s.config_group_id ?? s.configurable_group_id) === groupKey)
                          .map((s) => s.id)
                      : [];
                    setSoldByCtx({
                      bundleId: id,
                      configBundleIds: groupSiblings.length > 1 ? groupSiblings : null,
                    });
                  }}
                  showTotalFooter
                  renderRowAction={(row) => {
                    // Edit-mode removals require `plans.service.delete` (or
                    // `plans.edit`, which the backend treats as sufficient).
                    // Create-mode keeps the inline trash for staging — the
                    // staged rows aren't persisted yet, so there's nothing
                    // for the permission to protect.
                    if (isEdit && !canDeleteService) {
                      return null;
                    }
                    // The table calls this for both: (a) the GROUP ANCHOR
                    // row (for the header trash that tears the group
                    // down) and (b) ungrouped solo rows. For grouped
                    // children, the table renders null in the trash
                    // column (no individual trash) — this fn isn't
                    // reached for them.
                    const groupRows = row.groupId != null
                      ? stagedRows.filter(
                          (s) => (s.config_group_id ?? s.configurable_group_id) === row.groupId,
                        )
                      : null;
                    const groupSize = groupRows?.length ?? 0;
                    const isGroupAnchor = groupSize > 1;

                    // For the group anchor, the gate is "no service in
                    // the group is consumed" — backend sets can_remove
                    // on every row in the group, so checking any of
                    // them is fine. For solo rows, gate on the row
                    // itself.
                    const checkRows = isGroupAnchor
                      ? groupRows!
                      : stagedRows.filter((s) => s.id === row.id);
                    const blockedRow = checkRows.find((s) => s.can_remove === false);
                    const blocked = !!blockedRow;
                    const reason = blockedRow?.remove_blocked_reason ?? undefined;

                    // Detect bundle parent rows — they cascade-delete
                    // their child PackageService rows server-side via
                    // PlanService::deletePackageService. Mirrors the
                    // legacy edit-bundle confirm: any destructive
                    // cascade or edit-mode commit must be gated.
                    const stagedRow = stagedRows.find((s) => s.id === row.id);
                    const childCount = stagedRow?.children?.length ?? 0;
                    const hasChildren = childCount > 0;

                    // In edit mode the trash is a TOGGLE — first click
                    // marks the row(s) for removal (struck-through), a
                    // second click undoes the marking. Update plan is
                    // the single commit; Cancel discards every staged
                    // change (including marked-for-removal rows).
                    const isMarked = isEdit && row.isPendingRemoval === true;
                    const label = blocked
                      ? (reason ?? 'Cannot remove')
                      : isMarked
                        ? 'Undo removal'
                        : isGroupAnchor
                          ? `Remove discount group (${groupSize} services)`
                          : hasChildren
                            ? `Remove bundle (${childCount} ${childCount === 1 ? 'service' : 'services'})`
                            : 'Remove row';
                    return (
                      <button
                        type="button"
                        aria-label={label}
                        title={label}
                        onClick={() => {
                          if (blocked) return;
                          const ids = isGroupAnchor
                            ? groupRows!.map((g) => g.id)
                            : checkRows.map((s) => s.id);
                          if (ids.length === 0) return;
                          // Detect voucher-discounted rows in the targeted
                          // set. Vouchers ride a different teardown path
                          // because deferring the refund until "Update
                          // plan" would leave the patient's balance at 0
                          // server-side, so a follow-up Add row in the
                          // SAME dialog session can't re-use the voucher
                          // (it's filtered out of the catalog and
                          // reserveVoucher returns VOUCHER_EXHAUSTED).
                          // Triggering the cascade immediately commits
                          // the refund, the formData refetch picks the
                          // voucher back up, and the operator can apply
                          // it elsewhere without saving + reopening the
                          // dialog first.
                          const hasVoucherRow = ids.some((id) => {
                            const r = stagedRows.find((s) => s.id === id);
                            return r?.discount?.discount_type === 'voucher';
                          });
                          if (isEdit && !hasVoucherRow) {
                            // Toggle: undo if already marked, otherwise
                            // mark. The marked state renders the row
                            // struck-through so the operator sees the
                            // pending change instead of the row vanishing
                            // — important when more than one bundle is
                            // staged and a row's disappearance would be
                            // ambiguous next to the others.
                            if (isMarked) {
                              setPendingRemovedServiceIds((prev) => {
                                const next = new Set(prev);
                                for (const id of ids) next.delete(id);
                                return next;
                              });
                              return;
                            }
                            // Confirm only destructive cascades — group
                            // teardown or bundle parent dropping its
                            // children. Solo rows are revertible via the
                            // toggle itself.
                            let confirmMsg: string | null = null;
                            if (isGroupAnchor) {
                              confirmMsg = `Mark this discount group for removal? All ${groupSize} services in it will be removed when you click Update plan.`;
                            } else if (hasChildren) {
                              confirmMsg = `Mark "${row.serviceName}" for removal? All ${childCount} ${childCount === 1 ? 'service' : 'services'} in this bundle will be removed when you click Update plan.`;
                            }
                            if (confirmMsg && !window.confirm(confirmMsg)) return;
                            setPendingRemovedServiceIds((prev) => {
                              const next = new Set(prev);
                              for (const id of ids) next.add(id);
                              return next;
                            });
                          } else if (isEdit && hasVoucherRow) {
                            // Voucher path — immediate cascade. The row
                            // delete and the voucher refund commit
                            // together; reopening the dialog isn't
                            // required. Cancel from this point can't
                            // undo the deletion — call that out in the
                            // confirm so the operator knows.
                            const confirmMsg = isGroupAnchor
                              ? `Remove this discount group? All ${groupSize} services will be deleted now and any voucher balance refunded immediately. This can't be undone via Cancel.`
                              : hasChildren
                                ? `Remove "${row.serviceName}"? Its ${childCount} ${childCount === 1 ? 'service' : 'services'} will be deleted now and any voucher balance refunded immediately. This can't be undone via Cancel.`
                                : `Remove "${row.serviceName}"? The voucher balance will be refunded immediately. This can't be undone via Cancel.`;
                            if (!window.confirm(confirmMsg)) return;
                            removeRow.mutate(ids);
                          } else {
                            // Create-mode rows are server-side orphans
                            // tied to random_id; immediate cleanup keeps
                            // the legacy teardown semantics.
                            let confirmMsg: string | null = null;
                            if (isGroupAnchor) {
                              confirmMsg = `Remove this discount group? All ${groupSize} services in it will be removed.`;
                            } else if (hasChildren) {
                              confirmMsg = `Remove "${row.serviceName}"? All ${childCount} ${childCount === 1 ? 'service' : 'services'} in this bundle will also be removed.`;
                            }
                            if (confirmMsg && !window.confirm(confirmMsg)) return;
                            removeRow.mutate(ids);
                          }
                        }}
                        disabled={removeRow.isPending || save.isPending || blocked}
                        className={
                          'inline-flex size-6 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent '
                          + (isMarked
                            ? 'text-warning hover:bg-surface hover:text-fg'
                            : 'text-fg-subtle hover:bg-surface hover:text-danger')
                        }
                      >
                        {isMarked ? <Undo2 className="size-3" /> : <Trash2 className="size-3" />}
                      </button>
                    );
                  }}
                />
              </section>
            )}

            {/* Edit-mode empty state — kicks in once the visible-row
                count drops to zero. Two flavours: the operator either
                marked every existing service for removal in this
                session (Update plan commits the removals; Cancel
                reverts), or the plan loaded with nothing to begin
                with (the operator must add a row before saving). This
                banner keeps the empty
                surface from looking broken. */}
            {isEdit && visibleStagedRows.length === 0 && !editData.isLoading && (
              <section className="rounded-lg border border-dashed border-hairline bg-elevated/40 px-3 py-5 text-center text-[12.5px] text-fg-muted">
                <div className="text-[13px] font-medium text-fg">
                  {pendingRemovedServiceIds.size > 0
                    ? 'All services marked for removal'
                    : 'Plan has no services'}
                </div>
                <div className="mt-1">
                  {pendingRemovedServiceIds.size > 0
                    ? `Click Update plan to commit the removals, add a ${subtype === 'bundle' ? 'bundle' : 'service'} above to keep some on the plan, or Cancel to revert.`
                    : `Add a ${subtype === 'bundle' ? 'bundle' : 'service'} above to update the plan, or close this dialog.`}
                </div>
              </section>
            )}

            {/* Payment history — edit mode only. Read-only here; cash edits
                live behind their own permission gate on the detail surface. */}
            {isEdit && (editData.data?.packageadvances?.length ?? 0) > 0 && (
              <section className="rounded-lg border border-hairline bg-elevated p-3">
                <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                  Payment history
                  <span className="text-fg-subtle">
                    · {editData.data?.packageadvances?.length ?? 0}
                  </span>
                </div>
                <PaymentHistoryList
                  advances={editData.data?.packageadvances ?? []}
                  pendingRemovedIds={pendingRemovedPaymentIds}
                  // `onEdit` / `onDelete` are opt-in — passing undefined
                  // hides the affordance on every row. Backend re-checks
                  // each gate on submit, so this is UX only, but it stops
                  // operators clicking a pencil that would just 403.
                  onEdit={canEditCash ? (id) => setCashEditId(id) : undefined}
                  onDelete={canDeleteCash ? (id) => {
                    // Toggle: undo if already marked, otherwise stage
                    // for removal. Save flushes the set before updatePlan
                    // so the cash-total recompute reads the correct
                    // ledger; Cancel discards it.
                    setPendingRemovedPaymentIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(id)) next.delete(id);
                      else next.add(id);
                      return next;
                    });
                  } : undefined}
                  busy={save.isPending}
                />
              </section>
            )}

            {/* Payment */}
            {visibleStagedRows.length > 0 && (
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
          {isEdit && canViewLog && editPackageId != null && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setLogOpen(true)}
              className="mr-auto"
            >
              <ScrollText className="size-3.5" />
              View log
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={handleClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => save.mutate()}
            disabled={
              save.isPending ||
              // Block Save while a row add/remove is still in flight —
              // otherwise a trash-then-quick-Save can persist a total that
              // doesn't match the rows, and a late add-row onSuccess can
              // append a phantom staged row after the dialog has saved.
              addRow.isPending ||
              addCustomDiscountRow.isPending ||
              removeRow.isPending ||
              settled ||
              !patient ||
              !locationId ||
              !appointmentId ||
              (!isEdit && visibleStagedRows.length === 0) ||
              !hasChanges
            }
            title={isEdit && !hasChanges ? 'No changes to save' : undefined}
          >
            {save.isPending && <Loader2 className="size-4 animate-spin" />}
            {isEdit ? 'Update plan' : subtype === 'bundle' ? 'Save bundle' : 'Save plan'}
          </Button>
        </DialogFooter>
      </DialogContent>

      {/* Cash-edit dialog — opens when the operator clicks the edit pencil
          on a payment row. Reuses the same component the detail dialog
          mounts, so a single visual update lands on both surfaces. The
          edit dialog refetches editData on close so the new amount /
          payment mode flows back into the payment-history list. */}
      {isEdit && editPackageId != null && (
        <PlanCashEditDialog
          packageId={editPackageId}
          advanceId={cashEditId}
          open={cashEditId !== null}
          onOpenChange={(o) => {
            if (!o) {
              setCashEditId(null);
              editData.refetch();
            }
          }}
          permissions={cashPermissions}
        />
      )}

      {isEdit && editPackageId != null && editData.data?.package?.patient_id != null && (
        <PlanLogDialog
          planId={editPackageId}
          patientId={Number(editData.data.package.patient_id)}
          open={logOpen}
          onOpenChange={setLogOpen}
        />
      )}

      {isEdit && editPackageId != null && editData.data?.package?.location_id != null && (
        <PlanSoldByDialog
          packageId={editPackageId}
          packageBundleId={soldByCtx?.bundleId ?? null}
          configBundleIds={soldByCtx?.configBundleIds ?? null}
          locationId={Number(editData.data.package.location_id)}
          open={soldByCtx !== null}
          onOpenChange={(o) => {
            if (!o) {
              setSoldByCtx(null);
              // Belt-and-suspenders alongside the dialog's own
              // invalidateQueries — refetch directly so the table
              // re-renders without waiting for the cache GC to drop the
              // stale snapshot.
              editData.refetch();
            }
          }}
        />
      )}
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
    : 'bg-elevated text-fg-muted ring-hairline';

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

