import { Search } from 'lucide-react';

/**
 * List-page search input — single source of truth for the leading
 * search box on every list route. Identical sizing, icon position, and
 * focus ring across Plans, Treatments, Vouchers, Patients, Leads, etc.
 *
 * Lays out as a flex item that prefers `260px` and grows; consumers
 * just drop it into a `flex-wrap` filter shelf and it cooperates with
 * the surrounding `FilterPill`s.
 */
export function ListSearchInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  ariaLabel: string;
}) {
  return (
    <div className="relative min-w-[220px] flex-1 basis-[260px]">
      <Search
        className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle"
        aria-hidden
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
      />
    </div>
  );
}
