import { forwardRef } from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { cn } from '@/lib/cn';

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;
export const PopoverPortal = PopoverPrimitive.Portal;
export const PopoverClose = PopoverPrimitive.Close;

export const PopoverContent = forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>
>(({ className, align = 'start', sideOffset = 6, onWheel, onTouchMove, ...props }, ref) => (
  <PopoverPrimitive.Portal>
    <PopoverPrimitive.Content
      ref={ref}
      align={align}
      sideOffset={sideOffset}
      collisionPadding={8}
      // Stop wheel + touch-move propagation so the document-level scroll
      // lock added by react-remove-scroll (Radix Dialog opens with this
      // active) doesn't preventDefault our overlay's scroll. Without this
      // the popover's scrollable list ignores mouse-wheel and only the
      // scrollbar thumb drag works. Composing with consumer handlers in
      // case a caller wires their own logic.
      onWheel={(event) => {
        onWheel?.(event);
        if (!event.defaultPrevented) event.stopPropagation();
      }}
      onTouchMove={(event) => {
        onTouchMove?.(event);
        if (!event.defaultPrevented) event.stopPropagation();
      }}
      className={cn(
        'z-50 w-[260px] rounded-xl bg-elevated p-1 shadow-lg ring-1 ring-inset ring-hairline',
        'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
        'data-[side=bottom]:slide-in-from-top-1 data-[side=top]:slide-in-from-bottom-1',
        className,
      )}
      {...props}
    />
  </PopoverPrimitive.Portal>
));
PopoverContent.displayName = PopoverPrimitive.Content.displayName;
