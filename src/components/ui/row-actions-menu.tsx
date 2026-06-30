import { Fragment } from 'react';
import { MoreHorizontal, type LucideIcon } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

/**
 * Row actions collapsed into a single kebab (⋯) → dropdown, replacing a
 * row of inline `RowIconAction` icons. One menu keeps the row tail tidy and
 * scales as more actions are added.
 *
 * Pass the same actions you'd otherwise render as icons. Permission-gated
 * actions set `hidden` rather than being conditionally spread, so the caller
 * stays declarative; an all-hidden list renders nothing (no empty kebab). A
 * separator is auto-inserted before the first destructive action that follows
 * a normal one, so "Delete" reads as set apart.
 */
export interface RowSubItem {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
}

export interface RowAction {
  icon: LucideIcon;
  label: string;
  /** Click handler for a leaf action. Omit when `submenu` is set. */
  onClick?: () => void;
  /** Red tone + grouped to the bottom behind a separator. */
  destructive?: boolean;
  /** Drop the item entirely (e.g. failed a permission check). */
  hidden?: boolean;
  disabled?: boolean;
  /** Render as a nested submenu (e.g. a status quick-change) rather than a leaf. */
  submenu?: RowSubItem[];
}

export function RowActionsMenu({
  actions,
  label = 'Row actions',
  align = 'end',
}: {
  actions: RowAction[];
  /** Accessible name for the trigger (e.g. `Actions for ${name}`). */
  label?: string;
  align?: 'start' | 'end';
}) {
  const visible = actions.filter((a) => !a.hidden);
  if (visible.length === 0) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-fg-subtle transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50 data-[state=open]:bg-surface data-[state=open]:text-fg"
        >
          <MoreHorizontal className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="min-w-[9rem] max-w-[17rem]">
        {visible.map((action, i) => {
          const Icon = action.icon;
          const needsSeparator = action.destructive && i > 0 && !visible[i - 1].destructive;
          return (
            <Fragment key={action.label}>
              {needsSeparator && <DropdownMenuSeparator />}
              {/* `items-start` + a wrapping label so a long item (e.g. a
                  disabled "can't delete because…" explanation) wraps within
                  the max width instead of stretching the menu wide. */}
              {action.submenu ? (
                action.disabled ? (
                  // Locked / unavailable: a single disabled item conveying the
                  // state, with no options to choose from.
                  <DropdownMenuItem disabled className="items-start">
                    <Icon className="mt-px size-4 shrink-0" />
                    <span className="min-w-0 whitespace-normal leading-snug">{action.label}</span>
                  </DropdownMenuItem>
                ) : (
                  // Inline labelled group: the sub-options render as top-level
                  // items under a header. Simpler and far more reliable than a
                  // nested Radix submenu (which is awkward to open/drive).
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel className="flex items-center gap-2 normal-case tracking-normal text-fg-muted">
                      <Icon className="size-3.5 shrink-0" />
                      {action.label}
                    </DropdownMenuLabel>
                    {action.submenu.map((sub) => (
                      <DropdownMenuItem
                        key={sub.label}
                        disabled={sub.disabled}
                        onSelect={() => sub.onSelect()}
                        className="items-start pl-7"
                      >
                        <span className="min-w-0 whitespace-normal leading-snug">{sub.label}</span>
                      </DropdownMenuItem>
                    ))}
                  </>
                )
              ) : (
                <DropdownMenuItem
                  destructive={action.destructive}
                  disabled={action.disabled}
                  onSelect={() => action.onClick?.()}
                  className="items-start"
                >
                  <Icon className="mt-px size-4 shrink-0" />
                  <span className="min-w-0 whitespace-normal leading-snug">{action.label}</span>
                </DropdownMenuItem>
              )}
            </Fragment>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
