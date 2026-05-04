import type { ReactNode } from 'react';

/**
 * Section inside the "More filters" popover — uppercase label header
 * over a wrapping pill stack. Used by Treatments and Consultations to
 * group secondary filters (e.g. "Place" → Location/Doctor;
 * "Audit" → Created at/by, Updated by, Rescheduled by).
 */
export function FilterPanelSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div>
      <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">
        {title}
      </div>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}
