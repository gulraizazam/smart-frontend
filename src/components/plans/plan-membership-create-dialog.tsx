import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, FileText, Gift, GraduationCap, Loader2, Search, Upload, X } from 'lucide-react';
import {
  addMembershipRow,
  fetchMembershipTypes,
  fetchPlanCreateData,
  fetchSoldByCandidates,
  saveMembershipPlan,
  searchMembershipCodes,
  STUDENT_DOC_RULES,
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
import { SoldBySelect } from './sold-by-select';

/**
 * Membership assign dialog.
 *
 * Different workflow from plan/bundle:
 *   - Single row (one membership per plan)
 *   - Server-pre-generated code (must be reserved at save; membership table
 *     gets patient_id set at that point)
 *   - Tax is computed server-side via `addMembershipRow` (POST
 *     savemembership_service) — same call legacy create-membership.js
 *     makes when the operator picks a type. Skipping it caused the
 *     final-save payload to omit `Tax` and `Total`, and
 *     `storeMembershipData` (line 2708) does
 *     `str_replace(',', '', $membership['Total'])` with no
 *     null-coalesce — i.e. 500'd on every membership ADD.
 *
 * Legacy form-key shape (matches PlanService::storeMembershipData):
 *   package_memberships: [{
 *     membershipId, membershipCodeId,
 *     RegularPrice, Amount, Tax, Total,
 *     DiscountName, Type, DiscountValue, sold_by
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
    // Keep the previous payload mounted while the new patient's data
    // is in flight — without this the query-key change on patient pick
    // flipped `isLoading` true and the body swapped to the loading
    // skeleton for a frame, producing a visible "jump". The plan/bundle
    // dialog uses the same trick on its formData query for the same
    // reason.
    placeholderData: (prev) => prev,
  });

  const randomId = formData.data?.random_id ?? '';
  const paymentmodes = formData.data?.paymentmodes ?? {};

  const [membershipTypeId, setMembershipTypeId] = useState<string>('');
  const [codeQuery, setCodeQuery] = useState('');
  const debouncedCodeQuery = useDebouncedValue(codeQuery.trim(), 250);
  const [selectedCode, setSelectedCode] = useState<MembershipCode | null>(null);

  const [paymentMode, setPaymentMode] = useState<string>('');
  const [cashAmount, setCashAmount] = useState<string>('');

  // "Sold by" dropdown — same eligibility rules and source-of-truth as
  // the plan/bundle add-row flow (`PlanService::getAppointmentInfo`).
  // See `<SoldBySelect>` and `fetchSoldByCandidates` for the rules.
  const soldByQuery = useQuery({
    queryKey: ['plans', 'sold-by-candidates', patient?.id, locationId],
    queryFn: () => fetchSoldByCandidates(Number(patient!.id), Number(locationId)),
    enabled: !!patient?.id && !!locationId,
    staleTime: 30_000,
  });
  const [soldByPick, setSoldByPick] = useState<string>('');
  const lastAutoPickRef = useRef<number | null>(null);
  useEffect(() => {
    const auto = soldByQuery.data?.selectedDoctorId ?? null;
    if (auto !== lastAutoPickRef.current) {
      lastAutoPickRef.current = auto;
      setSoldByPick(auto != null ? String(auto) : '');
    }
  }, [soldByQuery.data?.selectedDoctorId]);
  const soldByUserId = soldByPick ? Number(soldByPick) : null;

  // Student-membership document upload. The legacy admin treats these
  // as optional at submit but the backend gates the membership's
  // `is_consumed` flag on having documents — so a student card saved
  // without docs silently lands inactive forever (the verification
  // record is never written, the activate-on-save branch never fires).
  // We close that footgun here by requiring at least one doc before
  // Save is enabled.
  const [studentDocs, setStudentDocs] = useState<File[]>([]);
  const [studentDocError, setStudentDocError] = useState<string | null>(null);
  const [isDraggingDocs, setIsDraggingDocs] = useState(false);
  const studentDocInputRef = useRef<HTMLInputElement | null>(null);
  const studentDropZoneRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (lockedPatient) setPatient(lockedPatient);
  }, [lockedPatient]);

  // Image previews via Blob URLs — pure browser API, no dependency.
  // PDFs fall back to a generic icon (rendering PDF thumbnails would
  // need a library). Revoke the previous URL set on every change so we
  // don't leak — `URL.createObjectURL` keeps the file alive in memory
  // until the URL is revoked OR the document unloads.
  const studentDocPreviews = useMemo(
    () =>
      studentDocs.map((f) =>
        f.type.startsWith('image/') ? URL.createObjectURL(f) : null,
      ),
    [studentDocs],
  );
  useEffect(() => {
    return () => {
      for (const url of studentDocPreviews) {
        if (url) URL.revokeObjectURL(url);
      }
    };
  }, [studentDocPreviews]);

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

  // Mirror the backend's `StudentVerificationService::isStudentMembership`
  // exactly — name-based, case-insensitive substring on "student". The
  // dialog reveals the document upload when this is true.
  const isStudentMembership = useMemo(
    () => !!selectedType && selectedType.name.toLowerCase().includes('student'),
    [selectedType],
  );

  // Reset attached docs whenever the operator switches off a student
  // membership type — leftover files from a prior pick would otherwise
  // ride along on the next save.
  useEffect(() => {
    if (!isStudentMembership) {
      setStudentDocs([]);
      setStudentDocError(null);
    }
  }, [isStudentMembership]);

  // Window-level dragover/drop swallow keeps the browser from
  // navigating away when a drag misses the zone. Section listeners
  // (below) are bound natively because React's synthetic event system
  // has long-known quirks with drag events nested inside Radix
  // Portal content — the synthetic handlers occasionally just don't
  // fire, which matches the symptom of "drop highlight never appears".
  useEffect(() => {
    if (!isStudentMembership) return;
    const node = studentDropZoneRef.current;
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
      // Only flip off when the cursor truly leaves the zone — child
      // elements firing dragleave shouldn't unhighlight us.
      if (!node.contains(e.relatedTarget as Node | null)) {
        setIsDraggingDocs(false);
      }
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingDocs(false);
      addStudentDocs(e.dataTransfer?.files ?? null);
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
  // addStudentDocs is referentially stable enough for our purpose;
  // re-creating this effect on every render would re-bind listeners.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStudentMembership]);

  const regularPrice = Number(selectedType?.price ?? 0);

  // Pre-stage breakdown — server computes tax-inclusive split (same
  // formula as bundle: tax_excl = ceil(100*net/(taxPct+100))). Drives
  // the UI subtotal/tax/total trio AND populates `Tax`/`Total` on the
  // save payload (legacy storeMembershipData reads them directly with
  // no null-coalesce). React Query stays scoped to (location, type,
  // amount) so a different membership type re-fetches.
  const breakdown = useQuery({
    queryKey: ['plans', 'create', 'membership-breakdown', locationId, membershipTypeId, regularPrice],
    queryFn: () =>
      addMembershipRow({
        membership_id: Number(membershipTypeId),
        location_id: Number(locationId),
        net_amount: regularPrice,
      }),
    enabled: !!locationId && !!membershipTypeId && regularPrice > 0,
    staleTime: 60_000,
  });

  const taxPrice = Number(breakdown.data?.tax_price ?? 0);
  const taxIncluding = Number(breakdown.data?.tax_including_price ?? regularPrice);
  const taxExclusive = Number(breakdown.data?.tax_exclusive_net_amount ?? regularPrice);
  const total = taxIncluding;
  const cashNumber = Number(cashAmount || 0);
  const balance = total - cashNumber;

  const save = useMutation({
    mutationFn: async () => {
      if (!patient || !locationId || !appointmentId || !membershipTypeId || !selectedCode) {
        throw new Error('All fields are required.');
      }
      if (!soldByUserId) {
        throw new Error('Pick a Sold by before saving.');
      }
      if (cashNumber > 0 && !paymentMode) {
        throw new Error('Payment mode is required when a cash amount is entered.');
      }
      if (!breakdown.data) {
        throw new Error('Pricing breakdown not ready — wait a moment and try again.');
      }
      // Stricter than legacy: refuse to save a student membership with
      // no documents. The backend would otherwise accept the row but
      // never set `is_consumed=1` on the membership service, so the
      // card lands silently inactive — a real footgun the legacy admin
      // ships with.
      if (isStudentMembership && studentDocs.length === 0) {
        throw new Error(
          'Upload at least one student verification document before saving — required to activate the card.',
        );
      }
      const resp = await saveMembershipPlan(
        {
          random_id: randomId,
          patient_id: patient.id,
          location_id: Number(locationId),
          appointment_id: appointmentId,
          plan_type: 'membership',
          total: taxIncluding.toFixed(2),
          package_memberships: [
            {
              membershipId: Number(membershipTypeId),
              membershipCodeId: selectedCode.id,
              serviceName: breakdown.data.service_name,
              // Mirror the legacy create-membership.js form keys exactly —
              // every field storeMembershipData touches must be present
              // because the backend reads them with `str_replace(',', '',
              // $membership['Total'])` etc. (no null-coalesce).
              RegularPrice: regularPrice.toFixed(2),
              Amount: taxExclusive.toFixed(2),
              Tax: taxPrice.toFixed(2),
              Total: taxIncluding.toFixed(2),
              DiscountName: '-',
              Type: '-',
              DiscountValue: '0.00',
              sold_by: soldByUserId,
            },
          ],
          payment_mode_id: paymentMode ? Number(paymentMode) : undefined,
          cash_amount: cashNumber || undefined,
        },
        isStudentMembership ? studentDocs : undefined,
      );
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
      setStudentDocs([]);
      setStudentDocError(null);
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
    setStudentDocs([]);
    setStudentDocError(null);
    if (!lockedPatient) setPatient(null);
    setLocationId('');
    onOpenChange(false);
  };

  const fmt = (n: number) =>
    n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  /**
   * Append picked files to the student-docs queue with the same
   * validation rules the backend's `StudentVerificationService` enforces
   * (mime, extension, size). Errors surface inline rather than getting
   * silently dropped at upload time, matching the legacy admin's
   * per-row error indicator pattern but without the legacy form's
   * "max 4" being only a JS hint — here it's enforced.
   */
  const addStudentDocs = (files: FileList | null) => {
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
    setStudentDocs((prev) => {
      const merged = [...prev, ...accepted];
      if (merged.length > STUDENT_DOC_RULES.maxFiles) {
        errors.push(`Maximum ${STUDENT_DOC_RULES.maxFiles} documents per submit — extras ignored.`);
        return merged.slice(0, STUDENT_DOC_RULES.maxFiles);
      }
      return merged;
    });
    setStudentDocError(errors.length > 0 ? errors.join(' ') : null);
    if (studentDocInputRef.current) studentDocInputRef.current.value = '';
  };

  const removeStudentDoc = (index: number) => {
    setStudentDocs((prev) => prev.filter((_, i) => i !== index));
    setStudentDocError(null);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && handleClose()}>
      <DialogContent
        // Fixed height (not max-height) so the dialog stays the same
        // size whether the form is in its initial collapsed state or
        // has expanded with the membership-type / code section after a
        // patient is picked. Without `h-[85vh]` the dialog grew on
        // patient-pick and re-centred itself, producing a visible
        // "jump" — same fix the plan/bundle dialog has.
        className="flex h-[85vh] max-w-2xl flex-col p-0 overflow-hidden"
        aria-describedby={undefined}
      >
        <DialogHero
          icon={Gift}
          title="Assign membership"
          description="Pick a patient, centre, membership type, and unassigned code."
          className="shrink-0"
        />

        {formData.isLoading ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            <Skeleton className="h-60 w-full" />
          </div>
        ) : (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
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
                      {t.name} · {fmt(Number(t.price))}
                    </option>
                  ))}
                </Select>
              </div>

              <SoldBySelect
                id="ms-sold-by"
                users={soldByQuery.data?.users ?? {}}
                value={soldByPick}
                onChange={setSoldByPick}
                loading={soldByQuery.isLoading}
                disabled={!locationId || !patient}
                required
              />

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
                <div className="space-y-1 rounded-md bg-elevated px-3 py-2 text-[12.5px] ring-1 ring-inset ring-hairline">
                  {breakdown.data && taxPrice > 0 ? (
                    <>
                      <Row label="Subtotal" value={fmt(taxExclusive)} />
                      <Row label={`Tax (${Math.round(Number(breakdown.data.tax_percentage))}%)`} value={fmt(taxPrice)} />
                      <div className="mt-1 flex items-center justify-between border-t border-hairline pt-1">
                        <span className="font-medium text-fg">Total</span>
                        <span className="nums-tabular font-semibold text-fg">{fmt(total)}</span>
                      </div>
                    </>
                  ) : (
                    <Row label="Amount" value={fmt(regularPrice)} bold />
                  )}
                </div>
              )}
            </section>

            {/* Student verification documents — only when the picked
                membership type's name contains "student". Required to
                save (stricter than legacy, which let operators submit
                without docs and silently land an inactive card). */}
            {isStudentMembership && (
              <section
                ref={studentDropZoneRef}
                // Drag listeners are bound natively in the useEffect
                // above (against `studentDropZoneRef`). React's
                // synthetic onDrag* props were unreliable inside the
                // Radix Portal'd dialog — the native binding is the
                // working path. Click + keyboard fall through to the
                // nested `<label>` / `<input>` for picker open.
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('button, label')) return;
                  if (studentDocs.length >= STUDENT_DOC_RULES.maxFiles) return;
                  studentDocInputRef.current?.click();
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== ' ') return;
                  if (studentDocs.length >= STUDENT_DOC_RULES.maxFiles) return;
                  e.preventDefault();
                  studentDocInputRef.current?.click();
                }}
                className={
                  'cursor-pointer rounded-lg border-2 border-dashed p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50 '
                  + (isDraggingDocs
                    ? 'border-accent-cyan bg-accent-cyan/15 ring-2 ring-accent-cyan/40'
                    : 'border-warning/40 bg-warning-soft/40 hover:border-warning/60')
                }
              >
                <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-warning">
                  <GraduationCap className="size-3.5" />
                  Student verification
                  <span className="ml-0.5 text-danger">*</span>
                  <span className="ml-auto text-[11px] font-normal text-fg-subtle">
                    {studentDocs.length} of {STUDENT_DOC_RULES.maxFiles}
                  </span>
                </div>

                {/* The whole panel is the drop target AND the click
                    target. The native file input lives invisibly on top
                    so the browser handles the picker without any JS
                    plumbing — just click anywhere and pick, or drag
                    files from Finder / Explorer onto the area.
                    `title=""` suppresses the browser's "No file chosen"
                    tooltip on hover (Chromium quirk for opacity-0
                    inputs). */}
                <label
                  onClick={(e) => e.stopPropagation()}
                  className={
                    'relative flex items-center justify-center gap-2 rounded-md px-3 py-2 text-center transition-colors '
                    + (isDraggingDocs
                      ? 'bg-accent-cyan/15 text-accent-cyan'
                      : 'text-fg hover:bg-warning-soft')
                    + (studentDocs.length >= STUDENT_DOC_RULES.maxFiles
                      ? ' cursor-not-allowed opacity-60'
                      : ' cursor-pointer')
                  }
                >
                  <Upload className="size-4 shrink-0" />
                  <div className="text-[12.5px]">
                    <span className="font-medium">
                      {isDraggingDocs
                        ? 'Drop to upload'
                        : 'Drag files here, or click to browse'}
                    </span>
                    <span className="ml-1.5 text-[11.5px] text-fg-subtle">
                      · JPG / PNG / GIF / WEBP / PDF · 10MB each
                    </span>
                  </div>
                  <input
                    ref={studentDocInputRef}
                    type="file"
                    multiple
                    title=""
                    accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,image/*,application/pdf"
                    disabled={studentDocs.length >= STUDENT_DOC_RULES.maxFiles}
                    onChange={(e) => {
                      addStudentDocs(e.target.files);
                      e.currentTarget.value = '';
                    }}
                    className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-not-allowed"
                  />
                </label>

                {studentDocs.length > 0 && (
                  <ul className="mt-2 divide-y divide-hairline/60 rounded-md bg-elevated ring-1 ring-inset ring-hairline">
                    {studentDocs.map((file, i) => {
                      const preview = studentDocPreviews[i];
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
                          <span className="text-[11.5px] text-fg-subtle">
                            {(file.size / 1024).toFixed(0)} KB
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove ${file.name}`}
                            onClick={(e) => {
                              // Stop the section's onClick from also
                              // firing the picker on remove.
                              e.stopPropagation();
                              removeStudentDoc(i);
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

                {studentDocError && (
                  <p
                    role="alert"
                    className="mt-2 text-[12px] text-danger"
                  >
                    {studentDocError}
                  </p>
                )}
              </section>
            )}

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

        <DialogFooter className="shrink-0 border-t border-hairline bg-surface/30 px-5 py-3">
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
              !selectedCode ||
              !soldByPick ||
              (isStudentMembership && studentDocs.length === 0)
            }
            title={
              isStudentMembership && studentDocs.length === 0
                ? 'Upload at least one student verification document'
                : !soldByPick
                  ? 'Pick a Sold by'
                  : undefined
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

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className={bold ? 'text-fg-subtle' : 'text-fg-subtle'}>{label}</span>
      <span className={'nums-tabular ' + (bold ? 'font-medium text-fg' : 'text-fg')}>
        {value}
      </span>
    </div>
  );
}

