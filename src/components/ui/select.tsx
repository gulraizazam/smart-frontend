import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  isValidElement,
  Children,
  type ReactNode,
} from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';

/**
 * Select — drop-in replacement for native <select>, styled like a
 * select2-style searchable combobox.
 *
 * Why it's a drop-in:
 *   • accepts the same `<option>` children as native <select>
 *   • forwards its ref + every select prop (`name`, `disabled`, `value`,
 *     `defaultValue`, `onChange`, …) onto a **hidden** native select
 *   • react-hook-form's `{...register('field')}` attaches its handlers
 *     to the hidden select — when the visible UI picks an option we
 *     dispatch a synthetic `change` event on it, so RHF sees the update
 *     exactly as it would from a real user pick
 *
 * Extra props:
 *   • `searchable` — force-enable / disable the search box (default: auto
 *     once more than 5 selectable options are present)
 *   • `clearable`  — show an `x` to reset to the empty value
 *   • `placeholder` — shown when no selection. Native selects use the
 *     first option as the visual placeholder; we honour that too but also
 *     accept an explicit prop for clarity.
 */
export type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement> & {
  searchable?: boolean;
  clearable?: boolean;
  placeholder?: string;
};

type Opt = {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
};

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      className,
      children,
      searchable,
      clearable = false,
      placeholder,
      onChange,
      ...props
    },
    forwardedRef,
  ) => {
    const hiddenRef = useRef<HTMLSelectElement | null>(null);
    useImperativeHandle(forwardedRef, () => hiddenRef.current as HTMLSelectElement);

    // `tick` forces a re-render when the hidden select's value changes via
    // programmatic routes (RHF reset, controlled value prop, user pick).
    const [tick, bump] = useState(0);
    const rerender = useCallback(() => bump((t) => t + 1), []);

    const { options, placeholderFromChildren } = useMemo(
      () => parseOptions(children),
      [children],
    );
    // Resolve the placeholder from the explicit prop first, then fall
    // back to the `<option value="">` sentinel that native selects use.
    const resolvedPlaceholder = placeholder ?? placeholderFromChildren ?? 'Select…';

    const selectedValue =
      props.value !== undefined
        ? String(props.value)
        : hiddenRef.current?.value ?? (props.defaultValue != null ? String(props.defaultValue) : '');
    const selectedOption = options.find((o) => o.value === selectedValue);

    // Autodetect: show the search box when the catalogue is large enough
    // to warrant it. Under 6 options, a click-list is faster than typing.
    const shouldSearch = searchable ?? options.length > 5;

    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [activeIdx, setActiveIdx] = useState(0);

    const filtered = useMemo(() => {
      if (!query.trim()) return options;
      const q = query.trim().toLowerCase();
      return options.filter((o) => o.label.toLowerCase().includes(q));
    }, [options, query]);

    useEffect(() => {
      if (!open) {
        setQuery('');
        return;
      }
      // Seed the active index to the currently selected option if it's
      // visible, otherwise the first enabled option.
      const idx = filtered.findIndex((o) => o.value === selectedValue && !o.disabled);
      const firstEnabled = filtered.findIndex((o) => !o.disabled);
      setActiveIdx(idx >= 0 ? idx : firstEnabled >= 0 ? firstEnabled : 0);
    }, [open]);
    // filtered + selectedValue are intentionally not dependencies — we only
    // want to re-seed when the popover opens, not while the user types.

    useEffect(() => {
      // Keep the active index inside bounds while the user types.
      if (activeIdx >= filtered.length) setActiveIdx(Math.max(0, filtered.length - 1));
    }, [filtered.length, activeIdx]);

    const commit = (value: string) => {
      const el = hiddenRef.current;
      if (!el) return;
      if (el.value === value) {
        setOpen(false);
        return;
      }
      el.value = value;
      // Pair onInput + onChange so any listener style is happy. RHF uses
      // onChange — the event object's `.target.value` is what it reads.
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      rerender();
      setOpen(false);
    };

    // Intercept the hidden select's change event so we can rerender the
    // visible UI. We chain the caller's onChange after our bump so any
    // consumer-side update happens with the latest DOM state.
    const handleHiddenChange: React.ChangeEventHandler<HTMLSelectElement> = (e) => {
      rerender();
      onChange?.(e);
    };

    const isDisabled = !!props.disabled;

    return (
      <Popover open={open && !isDisabled} onOpenChange={(o) => !isDisabled && setOpen(o)}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={isDisabled}
            aria-haspopup="listbox"
            aria-expanded={open}
            className={cn(
              'relative flex h-10 w-full items-center justify-between gap-2 rounded-lg bg-elevated pl-3 pr-9 text-sm text-fg ring-1 ring-inset ring-hairline transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue',
              'disabled:cursor-not-allowed disabled:opacity-50',
              !selectedOption && 'text-fg-subtle',
              className,
            )}
          >
            <span className="min-w-0 flex-1 truncate text-start">
              {selectedOption?.label || resolvedPlaceholder}
            </span>
            {clearable && selectedOption && !isDisabled && (
              // Nested <button> is invalid HTML, so this stays a span with
              // explicit role/tabIndex/key handlers for keyboard users.
              <span
                role="button"
                aria-label="Clear"
                tabIndex={0}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  commit('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    commit('');
                  }
                }}
                className="inline-flex size-5 items-center justify-center rounded text-fg-subtle hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue"
              >
                <X className="size-3" />
              </span>
            )}
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          // Portaled (default). Inline rendering kept the popover trapped
          // inside the dialog's `overflow-y-auto` form, so a long option
          // list got clipped at the form's bottom edge. With the portal,
          // Radix positions the popover against the viewport and the
          // built-in collision detection flips it above when needed.
          // The listbox below has its own onWheel handler that keeps
          // scrolling working even when react-remove-scroll (used by
          // Radix Dialog) is locking body-level wheel events.
          align="start"
          className="p-0 w-[var(--radix-popover-trigger-width)] max-w-none"
          sideOffset={4}
        >
          {shouldSearch && (
            <div className="border-b border-hairline p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
                <input
                  autoFocus
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => handleListKeyDown(e, filtered, activeIdx, setActiveIdx, commit, setOpen)}
                  placeholder="Search…"
                  className="h-8 w-full rounded-md bg-surface pl-7 pr-2 text-[13px] text-fg ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                />
              </div>
            </div>
          )}
          <ul
            role="listbox"
            tabIndex={shouldSearch ? -1 : 0}
            onKeyDown={(e) => handleListKeyDown(e, filtered, activeIdx, setActiveIdx, commit, setOpen)}
            // Wheel handler runs BEFORE Radix Dialog's `react-remove-scroll`
            // document-level listener, so we get to decide what happens
            // first. The library blocks wheel events on body to keep the
            // dialog's underlying page from scrolling, but the popover is
            // portaled to body too — so by default our wheel events get
            // killed alongside the page's. Manually applying `scrollTop`
            // here, then `stopPropagation` + `preventDefault`, makes the
            // list scroll while keeping the page locked.
            onWheel={(e) => {
              const list = e.currentTarget;
              if (list.scrollHeight <= list.clientHeight) return;
              const atTop = list.scrollTop <= 0 && e.deltaY < 0;
              const atBottom =
                list.scrollTop + list.clientHeight >= list.scrollHeight && e.deltaY > 0;
              if (atTop || atBottom) {
                // At a boundary — let the wheel feel "soft", don't fight it.
                e.stopPropagation();
                return;
              }
              list.scrollTop += e.deltaY;
              e.preventDefault();
              e.stopPropagation();
            }}
            // Inline style guarantees the cap survives even when a
            // class purge or Tailwind config drops the arbitrary value.
            style={{ maxHeight: 280 }}
            className="overflow-y-auto overscroll-contain py-1 focus:outline-none"
          >
            {filtered.length === 0 ? (
              <li className="px-3 py-6 text-center text-[12.5px] text-fg-subtle">No matches.</li>
            ) : (
              renderOptions(filtered, selectedValue, activeIdx, setActiveIdx, commit)
            )}
          </ul>
        </PopoverContent>
        {/* Hidden native select — the source of truth. Screen readers and
            form libraries see a real <select>. */}
        <select
          ref={hiddenRef}
          {...props}
          onChange={handleHiddenChange}
          aria-hidden="true"
          tabIndex={-1}
          className="sr-only"
          // value/defaultValue from props pass through above; when user picks
          // via our UI, commit() writes directly to the DOM element below.
        >
          {children}
        </select>
        {/* Reference tick so React doesn't tree-shake our re-render bump. */}
        <span aria-hidden className="hidden">{tick}</span>
      </Popover>
    );
  },
);
Select.displayName = 'Select';

/* ───────── internals ───────── */

function parseOptions(
  children: ReactNode,
): { options: Opt[]; placeholderFromChildren: string | null } {
  const out: Opt[] = [];
  let placeholderFromChildren: string | null = null;
  let currentGroup: string | undefined;

  const visit = (nodes: ReactNode) => {
    Children.forEach(nodes, (child) => {
      if (!isValidElement(child)) return;
      // <optgroup> — set label as group, recurse into children
      if (child.type === 'optgroup') {
        const prev = currentGroup;
        currentGroup = (child.props as { label?: string }).label ?? undefined;
        visit((child.props as { children?: ReactNode }).children);
        currentGroup = prev;
        return;
      }
      // <option>
      if (child.type === 'option') {
        const p = child.props as {
          value?: string | number | readonly string[];
          children?: ReactNode;
          disabled?: boolean;
        };
        const value = p.value != null ? String(p.value) : '';
        const label = reactChildrenToString(p.children);
        // Option with empty value acts as the placeholder — don't put it
        // in the clickable list, use its label as the trigger default.
        if (value === '') {
          if (placeholderFromChildren == null) placeholderFromChildren = label;
          return;
        }
        out.push({ value, label, disabled: !!p.disabled, group: currentGroup });
      }
    });
  };

  visit(children);
  return { options: out, placeholderFromChildren };
}

function reactChildrenToString(children: ReactNode): string {
  if (children == null) return '';
  if (typeof children === 'string' || typeof children === 'number') return String(children);
  if (Array.isArray(children)) return children.map(reactChildrenToString).join('');
  if (isValidElement(children)) {
    return reactChildrenToString((children.props as { children?: ReactNode }).children);
  }
  return '';
}

function renderOptions(
  options: Opt[],
  selectedValue: string,
  activeIdx: number,
  setActiveIdx: (n: number) => void,
  commit: (v: string) => void,
): ReactNode {
  const out: ReactNode[] = [];
  let lastGroup: string | undefined;

  options.forEach((opt, i) => {
    if (opt.group && opt.group !== lastGroup) {
      lastGroup = opt.group;
      out.push(
        <li
          key={`g-${opt.group}-${i}`}
          role="presentation"
          className="px-3 pt-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle"
        >
          {opt.group}
        </li>,
      );
    } else if (!opt.group && lastGroup !== undefined) {
      lastGroup = undefined;
    }

    const active = i === activeIdx;
    const selected = opt.value === selectedValue;

    out.push(
      <li
        key={`${opt.value}-${i}`}
        role="option"
        aria-selected={selected}
        aria-disabled={opt.disabled || undefined}
        onMouseEnter={() => setActiveIdx(i)}
        onMouseDown={(e) => {
          // onMouseDown so the hidden select's focus doesn't steal the
          // tap away from the click handler.
          e.preventDefault();
          if (!opt.disabled) commit(opt.value);
        }}
        className={cn(
          'flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[13px]',
          opt.disabled && 'opacity-50 cursor-not-allowed',
          !opt.disabled && active && 'bg-surface',
          selected && 'text-accent-cyan font-medium',
        )}
      >
        <span className="flex-1 truncate">{opt.label}</span>
        {selected && <Check className="size-3.5" />}
      </li>,
    );
  });

  return out;
}

function handleListKeyDown(
  e: React.KeyboardEvent,
  filtered: Opt[],
  activeIdx: number,
  setActiveIdx: (n: number) => void,
  commit: (v: string) => void,
  setOpen: (o: boolean) => void,
) {
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (filtered.length === 0) return;
    let next = activeIdx + 1;
    while (next < filtered.length && filtered[next].disabled) next++;
    setActiveIdx(next < filtered.length ? next : activeIdx);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (filtered.length === 0) return;
    let prev = activeIdx - 1;
    while (prev >= 0 && filtered[prev].disabled) prev--;
    setActiveIdx(prev >= 0 ? prev : activeIdx);
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const opt = filtered[activeIdx];
    if (opt && !opt.disabled) commit(opt.value);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    setOpen(false);
  }
}
