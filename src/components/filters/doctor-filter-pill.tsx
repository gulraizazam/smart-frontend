import { Stethoscope } from 'lucide-react';
import { SearchableSelectPill, type LookupOption } from '@/components/filters/filter-pill';

/**
 * Searchable "All doctors" filter for the report shelves — a thin wrapper over
 * {@link SearchableSelectPill} with the Doctor icon/label. An empty `value`
 * means "All doctors" (the unset pill; clear via the pill's ✕).
 */
export function DoctorFilterPill({
  doctors,
  value,
  onChange,
}: {
  doctors: LookupOption[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <SearchableSelectPill icon={Stethoscope} label="Doctor" options={doctors} value={value} onChange={onChange} />
  );
}
