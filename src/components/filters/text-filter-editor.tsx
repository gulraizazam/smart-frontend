import { useEffect, useState } from 'react';
import { PopoverClose } from '@/components/ui/popover';

/**
 * Popover editor for substring filters (email / phone / any text field).
 * Debouncing on keystroke would force a refetch mid-type, so the filter
 * commits via **Enter** or the **Apply** button. Apply also closes the
 * popover via Radix's PopoverClose so clicking feels like a single action.
 *
 * Used by the users + doctors "Add filter" shelves — extract further only
 * if a third consumer shows up with a meaningfully different shape.
 */
interface TextFilterEditorProps {
  title: string;
  value: string;
  onSubmit: (next: string) => void;
  placeholder?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
}

export function TextFilterEditor({
  title,
  value,
  onSubmit,
  placeholder,
  inputMode,
}: TextFilterEditorProps) {
  const [local, setLocal] = useState(value);
  useEffect(() => setLocal(value), [value]);
  const commit = () => onSubmit(local.trim());

  return (
    <div className="flex flex-col gap-2 p-3 w-[240px]">
      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
        {title}
      </div>
      <input
        autoFocus
        type="text"
        inputMode={inputMode}
        value={local}
        placeholder={placeholder}
        onChange={(e) => setLocal(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          }
        }}
        className="h-9 rounded-lg bg-surface px-2.5 text-[13px] text-fg ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-accent-cyan/50"
      />
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            setLocal('');
            onSubmit('');
          }}
          className="text-[12px] font-medium text-fg-subtle transition-colors hover:text-fg"
        >
          Clear
        </button>
        <PopoverClose asChild>
          <button
            type="button"
            onClick={commit}
            className="rounded-md bg-accent-cyan px-3 py-1.5 text-[12.5px] font-medium text-white transition-colors hover:bg-accent-cyan-hover"
          >
            Apply
          </button>
        </PopoverClose>
      </div>
    </div>
  );
}
