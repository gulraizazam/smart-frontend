import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';

/**
 * Single source of truth for the "Sold by" picker that lives on every
 * Add-row surface (plan service add, bundle add, membership add). The
 * eligible candidate set is computed server-side by
 * `PlanService::getAppointmentInfo` (see `lib/plan-api.ts:fetchSoldByCandidates`),
 * which shares `PlanService::patientContextSoldByUsers` with the Reassign
 * pencil so the two dropdowns never diverge. Patient-context ONLY (2026-05-02):
 *
 *   • eligible       — the doctor on the patient's most-recent arrived/converted
 *                      consultancy at this centre, ∪ doctors who treated this
 *                      patient at this centre in the last 30 days. NO allocation
 *                      filter, NO FDM bypass.
 *   • default value  — `selectedDoctorId` (auto-pick = the consulting doctor).
 *
 * Mirrors the legacy admin's `add_sold_by` / `add_sold_by_bundle` /
 * `add_sold_by_membership` triplet — same data, same auto-pick, same
 * required-to-Add gating. Centralising here keeps every Add path on a
 * single rule set instead of duplicating selection logic per dialog.
 *
 * Empty options surface a hint instead of a silent disabled select —
 * the patient has no qualifying consultancy AND no recent treatment at
 * this centre, so attribution is impossible until they gain clinical
 * context here (the create-side `validateSoldBy` requires a pick first).
 */
interface Props {
  /** Map of user_id (string) → display name, from `SoldByCandidates.users`. */
  users: Record<string, string>;
  /** Currently selected user id as a string (matches `<option value>`). Empty string = no pick yet. */
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  /** When true, append a hint that the field must be picked before Add. */
  required?: boolean;
  /** Loading flag — keeps the operator from interacting before the candidate
   *  list resolves. Mirrors the legacy form's "wait for getappointmentinfo". */
  loading?: boolean;
  /** Optional id for the underlying `<select>` so adjacent labels can
   *  bind via `htmlFor`. */
  id?: string;
  /** When true, render with the inline `<Label>`. Default true; pass false
   *  for cases where the surrounding layout already supplies a label. */
  showLabel?: boolean;
  className?: string;
}

export function SoldBySelect({
  users,
  value,
  onChange,
  disabled,
  required,
  loading,
  id = 'add-sold-by',
  showLabel = true,
  className,
}: Props) {
  const entries = Object.entries(users);
  // Only call out "no eligible staff" when we KNOW that's the answer:
  // not while loading, and not while the caller has the field disabled
  // (which signals "inputs aren't ready yet — query hasn't fired").
  // Showing the warning before patient + centre are picked would be a
  // false claim; we have no data to back it up at that point.
  const isEmpty = !loading && !disabled && entries.length === 0;
  const placeholder = loading
    ? 'Loading…'
    : disabled
      ? 'Pick centre first'
      : isEmpty
        ? 'No eligible staff'
        : 'Select…';

  return (
    <div className={className}>
      {showLabel && (
        <Label htmlFor={id}>
          Sold by{required && <span className="ml-0.5 text-danger">*</span>}
        </Label>
      )}
      <Select
        id={id}
        aria-label="Sold by"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled || loading || isEmpty}
        required={required}
      >
        <option value="">{placeholder}</option>
        {entries.map(([userId, name]) => (
          <option key={userId} value={userId}>{name}</option>
        ))}
      </Select>
      {isEmpty && (
        <p className="mt-1 text-11 text-warning">
          No eligible staff at this centre.
        </p>
      )}
    </div>
  );
}
