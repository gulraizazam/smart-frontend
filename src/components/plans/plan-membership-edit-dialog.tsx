import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Gift,
  GraduationCap,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import {
  deletePackageAdvance,
  fetchPlanCreateData,
  fetchPlanEditData,
  STUDENT_DOC_RULES,
  updateMembershipPlan,
} from '@/lib/plan-api';
import { ApiError } from '@/lib/api';
import { studentVerificationFileUrl } from '@/lib/legacy-asset-urls';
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
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { PaymentHistoryList } from './payment-history-list';
import { PlanCashEditDialog } from './plan-cash-edit-dialog';

/**
 * Membership edit dialog — companion to `plan-membership-create-dialog.tsx`.
 *
 * Why a separate dialog from `plan-create-dialog`:
 *   The plan/bundle edit dialog is wired to a row-list-of-services
 *   model. Memberships are exactly one bundle + one membership_code
 *   record, with state on `memberships.start_date` / `end_date` and
 *   (for student types) a `student_verifications` row. The legacy
 *   admin's edit-membership Blade was a separate page for the same
 *   reason — the operations don't overlap meaningfully.
 *
 * Operations supported (all flow through one POST to
 * `/api/packages/update_membership_plan`):
 *   • Add new student verification documents (up to the cap).
 *   • Remove existing student verification documents.
 *   • Add a single payment (mode + amount) — only enabled when
 *     `outstanding > 0`.
 *
 * Operations NOT supported here, deliberately:
 *   • Change membership type or code — locks behind any payment /
 *     consumption; legacy treats the same way (delete + recreate).
 *   • Refunds — separate legacy flow, out of scope.
 *
 * Existing-payment edit and per-row payment delete are reused from the
 * plan/bundle dialog's components: `PlanCashEditDialog` for the pencil
 * and `deletePackageAdvance` for the trash. Keeps the surface
 * consistent across all plan types.
 *
 * Activation rule (handled server-side after this save lands):
 *   A membership is consumed ONLY when fully paid AND (for student
 *   types) at least one verification document exists. The dialog
 *   surfaces the gating in the activation banner so the operator knows
 *   why a card is or isn't active.
 */
interface Props {
  packageId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Gate for *recording a new* payment toward an outstanding balance.
   *  Recording a payment is authorised by `plans.edit` server-side
   *  (PackagesController::updateMembershipPlan gates on plans.edit, NOT
   *  plans.cash.edit), so this maps to the plan-edit capability — the same
   *  reason the regular plan dialog never gates its add-payment box behind
   *  a cash perm. The cash-edit perm governs *altering recorded* payments,
   *  which is a separate prop. This is what lets e.g. FDM take payment but
   *  not touch payments already on the ledger. */
  canRecordPayment?: boolean;
  /** Gate for *editing an existing* payment (the pencil → PlanCashEditDialog;
   *  maps to the `plans_cash_edit_amount|date|payment_mode` field perms). */
  canEditExistingCash?: boolean;
  /** Gate for *deleting* an existing payment (the trash; maps to
   *  `plans_cash_delete`). */
  canDeleteCash?: boolean;
}

export function PlanMembershipEditDialog({
  packageId,
  open,
  onOpenChange,
  canRecordPayment = true,
  canEditExistingCash = true,
  canDeleteCash = true,
}: Props) {
  const qc = useQueryClient();

  const editData = useQuery({
    queryKey: ['plans', 'edit', 'form-data', packageId],
    queryFn: () => fetchPlanEditData(packageId),
    enabled: open,
  });

  const formData = useQuery({
    queryKey: [
      'plans',
      'create',
      'form-data',
      'membership-edit',
      editData.data?.package?.patient_id ?? 0,
    ],
    queryFn: () => fetchPlanCreateData(editData.data?.package?.patient_id),
    enabled: open && !!editData.data?.package?.patient_id,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });

  const pkg = editData.data?.package;
  const bundle = editData.data?.packagebundles?.[0];
  const advances = editData.data?.packageadvances ?? [];
  const paymentmodes = formData.data?.paymentmodes ?? {};

  // `membership_type_id`, `membership_type_name`, `membership_code`
  // are surfaced flat on the bundle row by `getEditFormData` for
  // membership packages. See StagedPlanRow's membership-only fields.
  const membershipTypeId = bundle?.membership_type_id ?? null;
  const membershipTypeName = bundle?.membership_type_name ?? '—';
  const membershipCode = bundle?.membership_code ?? null;
  const isStudentMembership = useMemo(
    () => !!bundle?.membership_type_name?.toLowerCase().includes('student'),
    [bundle?.membership_type_name],
  );

  const total = Number(bundle?.tax_including_price ?? 0);
  const truthy = (v: number | boolean | string | undefined | null) =>
    v === true || v === 1 || v === '1';
  const cashIn = advances
    .filter((a) => a.cash_flow === 'in' && !truthy(a.is_adjustment) && !truthy(a.is_cancel))
    .reduce((s, a) => s + Number(a.cash_amount || 0), 0);
  const refundsOut = advances
    .filter((a) => a.cash_flow === 'out' && truthy(a.is_refund))
    .reduce((s, a) => s + Number(a.cash_amount || 0), 0);
  const outstanding = total - cashIn + refundsOut;
  const isFullyPaid = outstanding <= 0;

  // Document state
  const [existingDocs, setExistingDocs] = useState<string[]>([]);
  const [docsToRemove, setDocsToRemove] = useState<string[]>([]);
  const [newDocs, setNewDocs] = useState<File[]>([]);
  const [docError, setDocError] = useState<string | null>(null);
  const [isDraggingDocs, setIsDraggingDocs] = useState(false);
  const docInputRef = useRef<HTMLInputElement | null>(null);

  // Pull existing documents off editData when it lands. Compare by
  // ref to skip the no-op re-seed that React Query's refetches would
  // otherwise trigger every focus.
  const lastSeededDocsRef = useRef<string[] | null>(null);
  useEffect(() => {
    const docs = editData.data?.student_documents ?? [];
    if (lastSeededDocsRef.current === docs) return;
    lastSeededDocsRef.current = docs;
    setExistingDocs(docs);
    setDocsToRemove([]);
    setNewDocs([]);
    setDocError(null);
  }, [editData.data?.student_documents]);

  const visibleExistingDocs = useMemo(
    () => existingDocs.filter((path) => !docsToRemove.includes(path)),
    [existingDocs, docsToRemove],
  );
  const totalDocCount = visibleExistingDocs.length + newDocs.length;
  const docCapReached = totalDocCount >= STUDENT_DOC_RULES.maxFiles;

  // Image previews for newly-picked files (existing server docs render
  // with a generic icon since we don't have signed URLs at this layer).
  const newDocPreviews = useMemo(
    () =>
      newDocs.map((f) =>
        f.type.startsWith('image/') ? URL.createObjectURL(f) : null,
      ),
    [newDocs],
  );
  useEffect(() => {
    return () => {
      for (const url of newDocPreviews) {
        if (url) URL.revokeObjectURL(url);
      }
    };
  }, [newDocPreviews]);

  const addDocs = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const accepted: File[] = [];
    const errors: string[] = [];
    for (const file of Array.from(files)) {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      const mimeOk = (STUDENT_DOC_RULES.allowedMimes as readonly string[]).includes(file.type);
      const extOk = (STUDENT_DOC_RULES.allowedExtensions as readonly string[]).includes(ext);
      if (!mimeOk || !extOk) {
        errors.push(`${file.name}: only JPG, PNG, GIF, WEBP or PDF allowed.`);
        continue;
      }
      if (file.size > STUDENT_DOC_RULES.maxFileSizeBytes) {
        errors.push(`${file.name}: max file size is 10MB.`);
        continue;
      }
      accepted.push(file);
    }
    setNewDocs((prev) => {
      const combined = [...prev, ...accepted];
      const room = STUDENT_DOC_RULES.maxFiles - visibleExistingDocs.length;
      if (combined.length > room) {
        errors.push(`Maximum ${STUDENT_DOC_RULES.maxFiles} documents per plan — extras ignored.`);
        return combined.slice(0, room);
      }
      return combined;
    });
    setDocError(errors.length > 0 ? errors.join(' ') : null);
    if (docInputRef.current) docInputRef.current.value = '';
  };

  // Native drag handlers (Radix Portal + React synthetic events have
  // known incompatibilities — same workaround we use in the create
  // dialog's drop zone).
  const dropZoneRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!isStudentMembership) return;
    const node = dropZoneRef.current;
    if (!node) return;
    const onWindowDragOver = (e: DragEvent) => e.preventDefault();
    const onWindowDrop = (e: DragEvent) => e.preventDefault();
    const onDragEnter = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingDocs(true);
    };
    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      setIsDraggingDocs(true);
    };
    const onDragLeave = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!node.contains(e.relatedTarget as Node | null)) {
        setIsDraggingDocs(false);
      }
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingDocs(false);
      addDocs(e.dataTransfer?.files ?? null);
    };
    window.addEventListener('dragover', onWindowDragOver);
    window.addEventListener('drop', onWindowDrop);
    node.addEventListener('dragenter', onDragEnter);
    node.addEventListener('dragover', onDragOver);
    node.addEventListener('dragleave', onDragLeave);
    node.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onWindowDragOver);
      window.removeEventListener('drop', onWindowDrop);
      node.removeEventListener('dragenter', onDragEnter);
      node.removeEventListener('dragover', onDragOver);
      node.removeEventListener('dragleave', onDragLeave);
      node.removeEventListener('drop', onDrop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStudentMembership]);

  // Payment add state
  const [paymentMode, setPaymentMode] = useState<string>('');
  const [cashAmount, setCashAmount] = useState<string>('');
  const cashNumber = Number(cashAmount || 0);
  const balanceAfter = outstanding - cashNumber;

  // Per-payment-row pencil reuses PlanCashEditDialog (same component
  // the plan/bundle detail surface uses).
  const [cashEditId, setCashEditId] = useState<number | null>(null);
  // Per-payment-row trash — direct delete via the same endpoint the
  // plan/bundle edit flow uses. Mirrors the trash gesture there: hard
  // delete on confirm, then refetch editData so totals reconcile.
  const deletePayment = useMutation({
    mutationFn: async (id: number) => {
      const remainingCashIn = advances
        .filter((p) => p.id !== id && p.cash_flow === 'in' && !truthy(p.is_cancel))
        .reduce((s, p) => s + Number(p.cash_amount || 0), 0);
      return deletePackageAdvance({ packageAdvanceId: id, cashReceiveRemain: remainingCashIn });
    },
    onSuccess: () => {
      toast.success('Payment deleted.');
      editData.refetch();
      qc.invalidateQueries({ queryKey: ['plans'] });
      qc.invalidateQueries({ queryKey: ['plans-global'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Could not delete payment.');
    },
  });

  // Aggregate "is there anything to save?" — gates Update plan.
  const hasChanges = useMemo(
    () =>
      docsToRemove.length > 0
      || newDocs.length > 0
      || (cashNumber > 0 && !!paymentMode),
    [docsToRemove.length, newDocs.length, cashNumber, paymentMode],
  );

  const save = useMutation({
    mutationFn: async () => {
      if (!pkg || !bundle || membershipTypeId == null) {
        throw new Error('Plan data not loaded yet.');
      }
      if (cashNumber > 0 && !paymentMode) {
        throw new Error('Payment mode is required when a cash amount is entered.');
      }
      // Overpayment is allowed by product rule (advance / credit — the
      // outstanding balance may go negative). No cap here or server-side.
      // Enforce the activation gate at the dialog layer too — backend
      // already does this, but the operator sees the failure pre-submit.
      if (
        isStudentMembership
        && totalDocCount === 0
        && (cashNumber > 0 || isFullyPaid)
      ) {
        throw new Error(
          'Student memberships need at least one verification document before payment can activate the card.',
        );
      }

      const resp = await updateMembershipPlan({
        packageId: pkg.id,
        patientId: pkg.patient_id,
        locationId: pkg.location_id,
        appointmentId: pkg.appointment_id,
        membershipTypeId,
        isStudentMembership,
        documentsToRemove: docsToRemove,
        studentDocuments: newDocs,
        paymentModeId: paymentMode ? Number(paymentMode) : null,
        cashAmount: cashNumber || 0,
        grandTotal: total,
      });
      if (!resp.status) throw new Error(resp.message ?? 'Update failed.');
      return resp;
    },
    onSuccess: (resp) => {
      qc.invalidateQueries({ queryKey: ['plans'] });
      qc.invalidateQueries({ queryKey: ['plans-global'] });
      qc.invalidateQueries({ queryKey: ['plans', 'edit', 'form-data', packageId] });
      qc.invalidateQueries({ queryKey: ['plans', 'detail', packageId] });
      toast.success(resp.message ?? 'Membership updated.');
      onOpenChange(false);
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    },
  });

  const fmt = (n: number) =>
    n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const handleClose = () => {
    if (save.isPending) return;
    setDocsToRemove([]);
    setNewDocs([]);
    setDocError(null);
    setPaymentMode('');
    setCashAmount('');
    onOpenChange(false);
  };

  // Activation status for the operator — explains is_consumed=0 in plain words.
  const activationStatus = useMemo(() => {
    const consumed = !!editData.data?.is_settled
      || (bundle?.consumed_count != null && bundle.consumed_count > 0);
    if (consumed) {
      return { label: 'Active', tone: 'success' as const, blockers: [] as string[] };
    }
    const blockers: string[] = [];
    if (!isFullyPaid) blockers.push('payment outstanding');
    if (isStudentMembership && totalDocCount === 0) {
      blockers.push('no verification documents');
    }
    return blockers.length === 0
      ? { label: 'Pending', tone: 'warning' as const, blockers }
      : { label: 'Inactive', tone: 'warning' as const, blockers };
  }, [editData.data?.is_settled, bundle?.consumed_count, isFullyPaid, isStudentMembership, totalDocCount]);

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && handleClose()}>
        <DialogContent
          className="flex h-[85vh] max-w-2xl flex-col p-0 overflow-hidden"
          aria-describedby={undefined}
        >
          <DialogHero
            icon={Gift}
            title={`Manage membership #${pkg?.name ?? packageId}`}
            description="Add payment, manage student documents, or delete the plan to recreate it."
            className="shrink-0"
          />

          {editData.isLoading ? (
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <Skeleton className="h-60 w-full" />
            </div>
          ) : !pkg || !bundle ? (
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
                Could not load membership data.
              </div>
            </div>
          ) : (
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
              {/* Header summary */}
              <section className="grid grid-cols-2 gap-3 rounded-lg bg-surface p-3 text-[12.5px] sm:grid-cols-4">
                <SummaryCell label="Patient" value={pkg.user?.name ?? '—'} />
                <SummaryCell label="Centre" value={pkg.location?.name ?? '—'} />
                <SummaryCell label="Total" value={fmt(total)} highlight />
                <SummaryCell label="Outstanding" value={fmt(outstanding)} tone={outstanding > 0 ? 'warning' : 'default'} />
              </section>

              {/* Membership identity (read-only) + activation status */}
              <section className="rounded-lg border border-hairline bg-elevated p-3 space-y-2">
                <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                  Membership
                </div>
                <div className="flex items-center gap-2 text-[13px]">
                  <span className="font-medium text-fg">{membershipTypeName}</span>
                  {membershipCode && (
                    <span className="rounded bg-surface px-2 py-0.5 font-mono text-[11.5px] text-fg-subtle ring-1 ring-inset ring-hairline">
                      {membershipCode}
                    </span>
                  )}
                  <span
                    className={
                      'ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium '
                      + (activationStatus.tone === 'success'
                        ? 'bg-success-soft text-success'
                        : 'bg-warning-soft text-warning')
                    }
                  >
                    {activationStatus.tone === 'success' ? (
                      <CheckCircle2 className="size-3" />
                    ) : (
                      <AlertTriangle className="size-3" />
                    )}
                    {activationStatus.label}
                  </span>
                </div>
                {activationStatus.blockers.length > 0 && (
                  <p className="text-[11.5px] text-fg-subtle">
                    Blocked by: {activationStatus.blockers.join(' + ')}.
                  </p>
                )}
                <p className="text-[11px] text-fg-subtle">
                  To change the type or code, delete this plan and recreate it — the membership code
                  is reserved against the patient and can't be swapped after assignment.
                </p>
              </section>

              {/* Student verification — student types only */}
              {isStudentMembership && (
                <section
                  ref={dropZoneRef}
                  className={
                    'cursor-pointer rounded-lg border-2 border-dashed p-3 transition-colors '
                    + (isDraggingDocs
                      ? 'border-accent-cyan bg-accent-cyan/15 ring-2 ring-accent-cyan/40'
                      : 'border-warning/40 bg-warning-soft/40')
                  }
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest('button, label')) return;
                    if (docCapReached) return;
                    docInputRef.current?.click();
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return;
                    if (docCapReached) return;
                    e.preventDefault();
                    docInputRef.current?.click();
                  }}
                >
                  <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-warning">
                    <GraduationCap className="size-3.5" />
                    Student verification
                    <span className="ml-auto text-[11px] font-normal text-fg-subtle">
                      {totalDocCount} of {STUDENT_DOC_RULES.maxFiles}
                    </span>
                  </div>

                  <label
                    onClick={(e) => e.stopPropagation()}
                    className={
                      'relative flex items-center justify-center gap-2 rounded-md px-3 py-2 text-center transition-colors '
                      + (isDraggingDocs ? 'text-accent-cyan' : 'text-fg hover:bg-warning-soft')
                      + (docCapReached ? ' cursor-not-allowed opacity-60' : ' cursor-pointer')
                    }
                  >
                    <Upload className="size-4 shrink-0" />
                    <div className="text-[12.5px]">
                      <span className="font-medium">
                        {isDraggingDocs ? 'Drop to upload' : 'Drag files here, or click to browse'}
                      </span>
                      <span className="ml-1.5 text-[11.5px] text-fg-subtle">
                        · JPG / PNG / GIF / WEBP / PDF · 10MB each
                      </span>
                    </div>
                    <input
                      ref={docInputRef}
                      type="file"
                      multiple
                      title=""
                      accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,image/*,application/pdf"
                      disabled={docCapReached}
                      onChange={(e) => {
                        addDocs(e.target.files);
                        e.currentTarget.value = '';
                      }}
                      className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-not-allowed"
                    />
                  </label>

                  {/* Existing docs (already on server). Image
                      thumbnails are streamed through the auth'd
                      `/files/student-verification/{filename}` route —
                      the browser sends the session cookie automatically.
                      PDFs fall back to the generic icon. */}
                  {visibleExistingDocs.length > 0 && (
                    <ul className="mt-2 divide-y divide-hairline/60 rounded-md bg-elevated ring-1 ring-inset ring-hairline">
                      {visibleExistingDocs.map((path) => {
                        const name = path.split('/').pop() ?? path;
                        const ext = name.split('.').pop()?.toLowerCase() ?? '';
                        const isImage = ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext);
                        // URL builder lives in `src/lib/legacy-asset-urls.ts`
                        // — pointing at /api/files/student-verification/...
                        // (same controller method as the legacy /admin/* route).
                        // Sanctum cookie + same-origin = browser sends auth
                        // automatically on the <img> load, no plumbing needed.
                        const url = studentVerificationFileUrl(name);
                        return (
                          <li
                            key={path}
                            className="flex items-center gap-2 px-2 py-1.5 text-[12.5px]"
                          >
                            {isImage ? (
                              <img
                                src={url}
                                alt=""
                                loading="lazy"
                                className="size-8 shrink-0 rounded object-cover ring-1 ring-inset ring-hairline"
                              />
                            ) : (
                              <span className="flex size-8 shrink-0 items-center justify-center rounded bg-surface text-fg-subtle ring-1 ring-inset ring-hairline">
                                <FileText className="size-4" />
                              </span>
                            )}
                            <span className="min-w-0 flex-1 truncate text-fg">{name}</span>
                            <span className="text-[11px] text-fg-subtle">on file</span>
                            <button
                              type="button"
                              aria-label={`Mark ${name} for removal`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setDocsToRemove((prev) => [...prev, path]);
                              }}
                              className="text-fg-subtle hover:text-danger"
                            >
                              <X className="size-3.5" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {/* New docs (this session) */}
                  {newDocs.length > 0 && (
                    <ul className="mt-2 divide-y divide-hairline/60 rounded-md bg-elevated ring-1 ring-inset ring-hairline">
                      {newDocs.map((file, i) => {
                        const preview = newDocPreviews[i];
                        return (
                          <li
                            key={`${file.name}-${i}`}
                            className="flex items-center gap-2 px-2 py-1.5 text-[12.5px]"
                          >
                            {preview ? (
                              <img
                                src={preview}
                                alt=""
                                className="size-8 shrink-0 rounded object-cover ring-1 ring-inset ring-hairline"
                              />
                            ) : (
                              <span className="flex size-8 shrink-0 items-center justify-center rounded bg-surface text-fg-subtle ring-1 ring-inset ring-hairline">
                                <FileText className="size-4" />
                              </span>
                            )}
                            <span className="min-w-0 flex-1 truncate text-fg">{file.name}</span>
                            <span className="text-[11px] text-fg-subtle">
                              {(file.size / 1024).toFixed(0)} KB
                            </span>
                            <button
                              type="button"
                              aria-label={`Remove ${file.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setNewDocs((prev) => prev.filter((_, idx) => idx !== i));
                                setDocError(null);
                              }}
                              className="text-fg-subtle hover:text-danger"
                            >
                              <X className="size-3.5" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {docError && (
                    <p role="alert" className="mt-2 text-[12px] text-danger">
                      {docError}
                    </p>
                  )}

                  {docsToRemove.length > 0 && (
                    <p className="mt-2 text-[11.5px] text-fg-muted">
                      {docsToRemove.length} document(s) will be removed when you click Update plan.
                    </p>
                  )}
                </section>
              )}

              {/* Payment history */}
              {advances.length > 0 && (
                <section className="rounded-lg border border-hairline bg-elevated p-3">
                  <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                    Payment history
                    <span className="text-fg-subtle">· {advances.length}</span>
                  </div>
                  <PaymentHistoryList
                    advances={advances}
                    onEdit={canEditExistingCash ? (id) => setCashEditId(id) : undefined}
                    onDelete={
                      canDeleteCash
                        ? (id) => {
                            if (window.confirm('Delete this payment? The plan total will be recomputed.')) {
                              deletePayment.mutate(id);
                            }
                          }
                        : undefined
                    }
                    busy={deletePayment.isPending}
                  />
                </section>
              )}

              {/* Add payment — shown whenever money is owed and the operator
                  can record a payment (plans.edit). Editing/deleting payments
                  already on the ledger is gated separately below. */}
              {canRecordPayment && outstanding > 0 && (
                <section className="rounded-lg border border-hairline bg-elevated p-3">
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                    Add payment
                  </div>
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                    <div>
                      <Label htmlFor="ms-edit-mode">Mode</Label>
                      <Select
                        id="ms-edit-mode"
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
                      <Label htmlFor="ms-edit-cash">Amount</Label>
                      <Input
                        id="ms-edit-cash"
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
                      <Label>Outstanding after</Label>
                      <div
                        className={
                          'mt-1 flex h-9 items-center rounded-md bg-surface px-3 text-[13px] nums-tabular '
                          + (balanceAfter > 0
                            ? 'text-warning'
                            : balanceAfter < 0
                              ? 'text-danger'
                              : 'text-success')
                        }
                      >
                        {fmt(balanceAfter)}
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {!canRecordPayment && outstanding > 0 && (
                <div role="alert" className="rounded-lg bg-warning-soft px-3 py-2 text-[12.5px] text-warning ring-1 ring-inset ring-warning/20">
                  This plan has an outstanding balance, but your role doesn't allow recording
                  payments. Ask an operator who can edit plans.
                </div>
              )}

              {save.error && (
                <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
                  {save.error instanceof ApiError ? save.error.message : (save.error as Error).message}
                </div>
              )}
            </div>
          )}

          <DialogFooter className="shrink-0 border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={handleClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => save.mutate()}
              disabled={save.isPending || !pkg || !bundle || !hasChanges}
              title={!hasChanges ? 'No changes to save' : undefined}
            >
              {save.isPending && <Loader2 className="size-4 animate-spin" />}
              Update plan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cash-edit pencil — opens the shared PlanCashEditDialog. */}
      <PlanCashEditDialog
        packageId={packageId}
        advanceId={cashEditId}
        open={cashEditId !== null}
        onOpenChange={(o) => !o && setCashEditId(null)}
      />
    </>
  );
}

function SummaryCell({
  label,
  value,
  highlight,
  tone = 'default',
}: {
  label: string;
  value: string;
  highlight?: boolean;
  tone?: 'default' | 'success' | 'warning';
}) {
  return (
    <div>
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-fg-subtle">
        {label}
      </div>
      <div
        className={
          'mt-0.5 truncate '
          + (highlight ? 'text-[14px] font-semibold ' : 'text-[13px] ')
          + (tone === 'success'
            ? 'text-success'
            : tone === 'warning'
              ? 'text-warning'
              : 'text-fg')
        }
      >
        {value}
      </div>
    </div>
  );
}
