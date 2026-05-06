import { Link } from 'react-router';
import { classifySearch, highlightDigits, highlightMatch } from '@/lib/highlight';
import { PhoneLink } from '@/components/ui/phone-link';
import { CopyableId } from '@/components/ui/copyable-id';
import { UserAvatar } from '@/components/ui/user-avatar';

/**
 * Patient cell — initials avatar + name + "C-{patient_id} · phone"
 * stacked, with search-token highlighting. Used in every list-route's
 * patient column (Plans, Treatments, Consultations, Patients) so the
 * pages look like one family.
 *
 * Both the C-ID and the phone are copyable: C-ID via click on the
 * "C-218250" pill (`<CopyableId>` flashes a green ✓), phone via the
 * small icon button in `<PhoneLink>`.
 */
export function PatientCell({
  name,
  patientId,
  phone,
  search,
}: {
  name: string;
  patientId: number | string | null;
  phone: string | null;
  search: string;
}) {
  const shape = classifySearch(search);
  const renderedName =
    shape.type === 'text' ? highlightMatch(name, search, { tokens: true }) : name;
  const idDigits =
    shape.type === 'patient_code' || shape.type === 'short_id'
      ? highlightDigits(String(patientId), search)
      : patientId;

  return (
    <div className="flex min-w-0 items-center gap-3">
      <UserAvatar className="size-8 shrink-0" name={name} />
      <div className="min-w-0 flex-1">
        {patientId ? (
          <Link
            to={`/patients/${patientId}`}
            className="block truncate text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan-hover hover:underline"
          >
            {renderedName}
          </Link>
        ) : (
          <div className="truncate text-[13px] font-medium text-fg">{renderedName}</div>
        )}
        <div className="mt-0.5 flex items-center gap-x-1.5 text-[11px] text-fg-subtle whitespace-nowrap">
          {patientId != null && (
            <CopyableId
              value={String(patientId)}
              ariaLabel={`Copy patient id C-${patientId}`}
            >
              C-{idDigits}
            </CopyableId>
          )}
          {phone && (
            <>
              {patientId != null && <span className="text-fg-subtle/40">·</span>}
              <PhoneLink phone={phone} search={search} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
