import { Link } from 'react-router';
import { classifySearch, highlightDigits, highlightMatch } from '@/lib/highlight';
import { PhoneLink } from '@/components/ui/phone-link';
import { CopyableId } from '@/components/ui/copyable-id';
import { UserAvatar } from '@/components/ui/user-avatar';

/**
 * Patient cell — name + "C-{patient_id} · phone" stacked, with
 * search-token highlighting. Used in every list-route's patient column
 * (Plans, Treatments, Consultations, Patients) so the pages look like
 * one family.
 *
 * The default density has no avatar — most listings are dense and the
 * avatar isn't load-bearing for distinguishing rows. Pass `avatar` to
 * opt-in to the leads-style "avatar + stacked text" layout when the
 * page wants stronger row anchors (Consultations + Treatments do).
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
  avatar = false,
}: {
  name: string;
  patientId: number | string | null;
  phone: string | null;
  search: string;
  avatar?: boolean;
}) {
  const shape = classifySearch(search);
  const renderedName =
    shape.type === 'text' ? highlightMatch(name, search, { tokens: true }) : name;
  const idDigits =
    shape.type === 'patient_code' || shape.type === 'short_id'
      ? highlightDigits(String(patientId), search)
      : patientId;

  const body = (
    <div className="min-w-0">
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
  );

  if (!avatar) return body;

  return (
    <div className="flex items-center gap-3">
      <UserAvatar className="size-8 shrink-0" name={name} />
      {body}
    </div>
  );
}
