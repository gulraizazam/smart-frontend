import { Badge } from '@/components/ui/badge';

/**
 * Activity-feed tag badge — used by the global activity-logs report
 * (`src/routes/reports-activity-logs.tsx`) and the per-consultation
 * timeline panel inside the consultation detail dialog.
 *
 * The backend renders activity descriptions through
 * `App\Helpers\ActivityLogRenderer`, which prefixes each line with a
 * short uppercase tag (LEAD / APT / RESC / EDIT / RCVD / DEL …). This
 * component peels the tag off the front of the string and renders it
 * as a coloured pill, leaving the body of the description as plain
 * text. Tags + colours mirror `config/activity_log.php tag_colors` on
 * the backend so the SPA stays in sync if the catalogue grows.
 *
 * Unknown tags fall through as plain text — the SPA should never drop
 * information just because the backend introduced a new tag we haven't
 * mapped yet.
 */
type TagVariant = NonNullable<React.ComponentProps<typeof Badge>['variant']>;

export const ACTIVITY_TAG_VARIANTS: Record<string, TagVariant> = {
  LEAD: 'brand',
  VISIT: 'accent',
  APT: 'brand',
  RESC: 'warning',
  EDIT: 'neutral',
  DEL: 'danger',
  RCVD: 'success',
  CONS: 'accent',
  BACK: 'warning',
  REF: 'danger',
  ADJ: 'warning',
  VCH: 'brand',
  TRMT: 'accent',
  PLAN: 'brand',
  USER: 'outline',
  AUTH: 'neutral',
  ACCESS: 'neutral',
  EXPORT: 'neutral',
  CFG: 'neutral',
  HR: 'success',
  STK: 'outline',
  MSG: 'success',
  CASH: 'warning',
};

export function DescriptionWithTag({ text }: { text: string }) {
  if (!text) return <>—</>;

  const match = text.match(/^([A-Z]+)\s+(.*)$/s);
  const variant = match ? ACTIVITY_TAG_VARIANTS[match[1]] : undefined;
  if (!match || !variant) return <>{text}</>;

  return (
    <>
      <Badge variant={variant} className="mr-1.5 text-[10px] font-semibold uppercase">
        {match[1]}
      </Badge>
      {match[2]}
    </>
  );
}
