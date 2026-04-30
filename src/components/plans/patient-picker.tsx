import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { Skeleton } from '@/components/ui/skeleton';
import { searchPatients, type PatientSearchResult } from '@/lib/plan-api';

/**
 * Async patient search input. Used by every "create plan" surface
 * (services / bundle / membership) to pick the patient the plan is
 * being built for. Selecting a patient swaps the input for a chip;
 * clicking × clears it back to a search box.
 *
 * Extracted from `plan-create-dialog.tsx` (and the duplicated
 * `InlinePatientPicker` in `plan-membership-create-dialog.tsx`) so
 * both call sites share a single implementation.
 */
export function PatientPicker({
  id,
  value,
  onChange,
}: {
  id?: string;
  value: PatientSearchResult | null;
  onChange: (p: PatientSearchResult | null) => void;
}) {
  const [query, setQuery] = useState('');
  const debounced = useDebouncedValue(query.trim(), 250);
  const [open, setOpen] = useState(false);

  const results = useQuery({
    queryKey: ['plans', 'create', 'patient-search', debounced],
    queryFn: () => searchPatients(debounced),
    enabled: debounced.length >= 2 && open,
    staleTime: 30_000,
  });

  if (value) {
    // Pin to h-9 + px-3 (no py) so the chip's outer height matches the
    // search input it replaces — otherwise picking a patient bumps the
    // dialog by ~12px and the frame "jumps and settles".
    return (
      <div className="mt-1 flex h-9 items-center gap-2 rounded-md bg-elevated px-3 text-[13px] text-fg ring-1 ring-inset ring-hairline">
        <span className="truncate">{value.name}</span>
        {value.phone && <span className="text-[12px] text-fg-subtle">· {value.phone}</span>}
        <button
          type="button"
          aria-label="Clear patient"
          onClick={() => {
            onChange(null);
            setQuery('');
          }}
          className="ml-auto text-fg-subtle hover:text-fg"
        >
          ×
        </button>
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="relative mt-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
        <input
          id={id}
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          placeholder="Search patient name or phone…"
          autoComplete="off"
          className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
        />
      </div>
      {open && debounced.length >= 2 && (
        <div className="absolute z-10 mt-1 w-full max-h-56 overflow-y-auto rounded-lg bg-elevated shadow-lg ring-1 ring-inset ring-hairline">
          {results.isLoading ? (
            <div className="p-3"><Skeleton className="h-8 w-full" /></div>
          ) : (results.data ?? []).length === 0 ? (
            <div className="px-3 py-2 text-[12.5px] text-fg-muted">No matches</div>
          ) : (
            (results.data ?? []).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  onChange(p);
                  setOpen(false);
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12.5px] transition-colors hover:bg-surface"
              >
                <span className="truncate text-fg">{p.name}</span>
                {p.phone && <span className="text-fg-subtle">· {p.phone}</span>}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
