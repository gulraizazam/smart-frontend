import { Plus } from 'lucide-react';

/**
 * Dashed-ghost placeholder used to balance dashboard rows where one
 * slot is reserved for a future widget. Shared between Overview and
 * FDM so both tabs read with the same row rhythm.
 */
export function ReservedSlot() {
  return (
    <div className="flex min-h-[140px] flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-hairline/80 bg-surface/40 p-5 text-center">
      <span className="flex size-7 items-center justify-center rounded-full bg-slate-100 text-slate-400">
        <Plus className="size-4" strokeWidth={2} />
      </span>
      <div className="text-[11.5px] font-medium text-slate-400">Future section to come</div>
    </div>
  );
}
