import * as PopoverPrimitive from '@radix-ui/react-popover';
import { cn } from '@/lib/cn';

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;
export const PopoverPortal = PopoverPrimitive.Portal;
export const PopoverClose = PopoverPrimitive.Close;

export function PopoverContent({
  className,
  align = 'start',
  sideOffset = 6,
  inline = false,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content> & {
  /**
   * Render the popover inline (skipping the portal). Use this when the
   * popover is opened inside a Radix Dialog — the dialog uses
   * `react-remove-scroll` which blocks wheel events on body-portaled
   * elements, so a portaled dropdown can't scroll its option list.
   * Inline rendering keeps the popover inside the dialog's scroll-allowed
   * subtree and wheel events work normally. The trade-off: a parent with
   * `overflow: hidden` will clip the popover, so use `inline` only when
   * the immediate scroll container has the room.
   */
  inline?: boolean;
}) {
  const content = (
    <PopoverPrimitive.Content
      align={align}
      sideOffset={sideOffset}
      collisionPadding={8}
      className={cn(
        'z-50 w-[260px] rounded-xl bg-elevated p-1 shadow-lg ring-1 ring-inset ring-hairline',
        'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
        'data-[side=bottom]:slide-in-from-top-1 data-[side=top]:slide-in-from-bottom-1',
        className,
      )}
      {...props}
    />
  );
  if (inline) return content;
  return <PopoverPrimitive.Portal>{content}</PopoverPrimitive.Portal>;
}
