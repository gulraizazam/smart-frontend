import { Award, Crown, GraduationCap } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * Structured membership snapshot, mirroring `PlanDatatableResource::formatMembership`.
 * Both the global plans datatable and the patient-scoped plans subtable
 * share this shape, so the same badge renders the same way on both.
 */
export type MembershipInfo = {
  type: string;
  code: string | null;
  status: 'Active' | 'Inactive' | 'Expired';
  is_referral: boolean;
};

const TONE_STYLES = {
  gold: {
    bg: 'bg-amber-50',
    ring: 'ring-amber-200',
    text: 'text-amber-800',
    iconText: 'text-amber-600',
  },
  student: {
    bg: 'bg-sky-50',
    ring: 'ring-sky-200',
    text: 'text-sky-800',
    iconText: 'text-sky-600',
  },
  referral: {
    bg: 'bg-violet-50',
    ring: 'ring-violet-200',
    text: 'text-violet-800',
    iconText: 'text-violet-600',
  },
  neutral: {
    bg: 'bg-indigo-50',
    ring: 'ring-indigo-200',
    text: 'text-indigo-800',
    iconText: 'text-indigo-600',
  },
} as const;

/**
 * Patient-membership pill — flags a patient as Gold/Student/Referral
 * cardholder at a glance. Tone keys off `is_referral` first (referral
 * wins over the underlying type), then keywords in `type` so
 * "Gold", "Renewal-Gold", "Student", "Renewal-Student" all bucket
 * cleanly. Status dot follows Active/Inactive/Expired.
 */
export function MembershipBadge({ membership }: { membership: MembershipInfo }) {
  const isReferral = membership.is_referral;
  const lowerType = membership.type.toLowerCase();
  const tone: keyof typeof TONE_STYLES = isReferral
    ? 'referral'
    : lowerType.includes('student')
      ? 'student'
      : lowerType.includes('gold')
        ? 'gold'
        : 'neutral';
  const styles = TONE_STYLES[tone];
  const Icon = tone === 'student' ? GraduationCap : tone === 'referral' ? Award : Crown;

  const statusDotClass =
    membership.status === 'Active'
      ? 'bg-success'
      : membership.status === 'Expired'
        ? 'bg-danger'
        : 'bg-fg-subtle/50';

  // Referrals are always Gold-tier by definition, so the underlying type
  // adds no information — just say "Ref" and let the code carry the
  // identity. Non-referrals keep their explicit type ("Gold", "Student",
  // etc.) since that's the differentiator there.
  const label = isReferral ? 'Ref' : membership.type;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-medium ring-1 ring-inset',
        styles.bg,
        styles.ring,
        styles.text,
      )}
      title={`${isReferral ? 'Referral · ' : ''}${membership.type}${membership.code ? ` · ${membership.code}` : ''} · ${membership.status}`}
    >
      <Icon className={cn('size-3 shrink-0', styles.iconText)} />
      <span className="font-semibold">{label}</span>
      {membership.code && (
        <>
          <span className="opacity-50">·</span>
          <span className="nums-tabular font-normal">{membership.code}</span>
        </>
      )}
      <span
        className={cn('size-1.5 rounded-full', statusDotClass)}
        title={membership.status}
      />
    </span>
  );
}
