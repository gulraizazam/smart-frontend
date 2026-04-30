import { useEffect } from 'react';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { PatientPicker } from './patient-picker';
import type {
  PatientSearchResult,
  PlanCreateFormData,
  PlanAppointmentEntry,
} from '@/lib/plan-api';

/**
 * Shared header for every "create plan" surface (services / bundle /
 * membership). Renders the two anchors a plan is built around — the
 * patient and the arrived/converted consultation — and derives the
 * plan's `locationId` from whichever consultation is picked.
 *
 * Why this exists:
 *   The three create dialogs each had their own copy of this section,
 *   each re-rolled the same auto-select / no-arrived-blocker / branch-
 *   derivation logic, and silently diverged when bug fixes only landed
 *   on one of them. This component is the single source of truth.
 *
 * Behaviour:
 *   - Patient picker (or locked patient chip when `lockedPatient` is set).
 *   - Arrived-consultation Select. The label of each option already
 *     carries date + doctor + branch, so a separate "Centre" field would
 *     be redundant; we removed it.
 *   - In **create** mode the dropdown comes from `formData.appointmentArray`
 *     (cross-branch list, latest first). The picker auto-selects the
 *     latest consultation as soon as the list arrives, and re-validates
 *     when the patient changes (a new patient → new list → previous
 *     selection becomes invalid → first of the new list is picked).
 *   - In **edit** mode the dropdown comes from `editAppointments`
 *     (caller-provided, single-location legacy list); no auto-select,
 *     since the parent has already pre-filled `appointmentId` from the
 *     existing plan.
 *   - When the patient has no qualifying consultation in the operator's
 *     accessible centres, a "no arrived consultation" blocker appears
 *     in place of the empty dropdown's silent dead-end.
 *
 * Controlled API: parent owns `patient` and `appointmentId` state; this
 * component just renders inputs and reports changes via callbacks. The
 * appointment-change callback gets `(appointmentId, locationId)` so the
 * parent can update both atomically.
 */
export interface PlanHeaderPickerProps {
  /** Optional pre-locked patient (e.g. from patient detail page) — search input swaps for a read-only chip. */
  lockedPatient?: PatientSearchResult | null;
  /** Currently selected patient (controlled). */
  patient: PatientSearchResult | null;
  onPatientChange: (p: PatientSearchResult | null) => void;
  /** Currently selected consultation id (composite "<id>.A" / "<id>.N"). */
  appointmentId: string;
  /**
   * Called when the operator picks a different consultation. The second
   * argument is the derived `locationId` (string for parity with the
   * existing form state). In edit mode it's an empty string — the
   * parent owns the locationId from the saved plan.
   */
  onAppointmentChange: (appointmentId: string, locationId: string) => void;
  /** Loaded /api/plans/{id}/createplan payload. The picker reads `appointmentArray` + `patient_specific_data_loaded`. */
  formData?: PlanCreateFormData;
  isFormDataLoading?: boolean;
  /** Default 'create'. */
  mode?: 'create' | 'edit';
  /** Edit mode only — caller-provided legacy single-location appointment list. */
  editAppointments?: PlanAppointmentEntry[];
  isEditAppointmentsLoading?: boolean;
}

export function PlanHeaderPicker({
  lockedPatient,
  patient,
  onPatientChange,
  appointmentId,
  onAppointmentChange,
  formData,
  isFormDataLoading,
  mode = 'create',
  editAppointments,
  isEditAppointmentsLoading,
}: PlanHeaderPickerProps) {
  const createAppointments = formData?.appointmentArray ?? [];

  // Auto-select / re-validate the appointment in create mode whenever
  // the list changes. Edit mode keeps its own pre-filled appointmentId.
  useEffect(() => {
    if (mode === 'edit') return;
    if (createAppointments.length === 0) {
      if (appointmentId) onAppointmentChange('', '');
      return;
    }
    const stillValid = createAppointments.some((a) => a.id === appointmentId);
    if (!stillValid) {
      const first = createAppointments[0];
      onAppointmentChange(first.id, String(first.location_id ?? ''));
    }
  }, [createAppointments, appointmentId, mode, onAppointmentChange]);

  const dropdownAppointments =
    mode === 'edit'
      ? (editAppointments ?? [])
      : createAppointments.map((a) => ({ id: a.id, label: a.name, type: 'A' as const }));

  // Show the blocker when patient context is loaded but the
  // appointment list is empty. Suppressed for locked-patient surfaces
  // (patient came from the parent page; they're already aware) and for
  // edit mode (already-saved plan, banner doesn't apply).
  const noArrivedConsultation =
    mode !== 'edit'
    && !lockedPatient
    && !!patient
    && formData?.patient_specific_data_loaded === true
    && createAppointments.length === 0;

  const handleAppointmentSelect = (next: string) => {
    if (mode === 'edit') {
      onAppointmentChange(next, '');
      return;
    }
    const apt = createAppointments.find((a) => a.id === next);
    onAppointmentChange(next, String(apt?.location_id ?? ''));
  };

  // Patient is locked in edit mode — re-pointing a saved plan at a
  // different patient via the form is a foot-gun (the backend treats
  // patient_id as immutable on packages, and the legacy form rendered
  // it as a static label). Render the same chip we use for
  // `lockedPatient` callers so both surfaces look identical.
  const displayLockedPatient = lockedPatient ?? (mode === 'edit' ? patient : null);

  return (
    <div className="space-y-3">
      <section className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div>
          <Label htmlFor="plan-patient">Patient</Label>
          {displayLockedPatient ? (
            // h-9 to match the search input height — keeps the dialog
            // from jumping when this lockedPatient chip swaps in for a
            // (hypothetical) picker variant on the same surface.
            <div className="mt-1 flex h-9 items-center gap-2 rounded-md bg-surface px-3 text-[13px] text-fg ring-1 ring-inset ring-hairline">
              <span className="font-medium">{displayLockedPatient.name}</span>
              {displayLockedPatient.phone && (
                <span className="text-[12px] text-fg-subtle">· {displayLockedPatient.phone}</span>
              )}
            </div>
          ) : (
            <PatientPicker id="plan-patient" value={patient} onChange={onPatientChange} />
          )}
        </div>
        <div>
          <Label htmlFor="plan-appointment">Arrived consultation</Label>
          <Select
            id="plan-appointment"
            value={appointmentId}
            onChange={(e) => handleAppointmentSelect(e.target.value)}
            disabled={
              !patient
              || isFormDataLoading
              || (mode === 'edit' && isEditAppointmentsLoading)
              || dropdownAppointments.length === 0
            }
          >
            <option value="">Select consultation…</option>
            {dropdownAppointments.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </Select>
        </div>
      </section>
      {noArrivedConsultation && (
        <div
          role="alert"
          className="rounded-lg bg-warning-soft px-3 py-2 text-[12.5px] text-warning ring-1 ring-inset ring-warning/20"
        >
          <span className="font-medium">No arrived consultation found for this patient.</span>{' '}
          Plans require an Arrived or Converted consultation first. Book and arrive a
          consultation, then come back to create the plan.
        </div>
      )}
    </div>
  );
}
