import { forwardRef } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogPortal = DialogPrimitive.Portal;
export const DialogClose = DialogPrimitive.Close;

export const DialogOverlay = forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      'fixed inset-0 z-50 bg-fg/40 backdrop-blur-sm',
      'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

export const DialogContent = forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { hideClose?: boolean }
>(({ className, children, hideClose, ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      // Radix emits a console warning when no DialogDescription is present
      // and aria-describedby isn't explicitly passed. Most of our dialogs
      // don't need a description element (title + inline content is enough),
      // so default-opt-out at the primitive level; callers can still override
      // via props if they want an actual description linked up.
      aria-describedby={undefined}
      className={cn(
        'fixed left-1/2 top-1/2 z-50 w-full max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-xl bg-elevated p-6 shadow-lg ring-1 ring-inset ring-hairline',
        'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
        className,
      )}
      {...props}
    >
      {children}
      {!hideClose && (
        <DialogPrimitive.Close className="absolute right-4 top-4 rounded-md p-1 text-fg-subtle opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue">
          <X className="size-4" />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      )}
    </DialogPrimitive.Content>
  </DialogPortal>
));
DialogContent.displayName = DialogPrimitive.Content.displayName;

export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('mb-4 flex flex-col gap-1', className)} {...props} />;
}

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
      {...props}
    />
  );
}

export const DialogTitle = forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn('text-base font-semibold tracking-tight', className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

export const DialogDescription = forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn('text-[13px] text-fg-muted', className)} {...props} />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

/**
 * DialogHero — the shared modal header used across every dialog in the
 * app. Icon tile on the left, title on top, subtle description below. A
 * gradient band gives each dialog a calm, consistent sense of place.
 *
 * Pair with `<DialogContent className="max-w-… p-0 overflow-hidden">` so
 * the hero's internal padding controls the top chrome and the dialog
 * body can supply its own padding (usually `px-5 py-4`). That matches
 * the pattern established by the centres/cities/towns form dialogs.
 *
 * Tones:
 *   - brand (default): cyan/blue gradient, cyan tile — neutral + data
 *   - danger: red wash, red tile — destructive confirms (delete, etc.)
 *   - warning: amber wash — reversible-but-load-bearing confirms
 *     (deactivate, force-close a session, etc.)
 */
export type DialogHeroTone = 'brand' | 'danger' | 'warning';

const HERO_TONE_STYLES: Record<DialogHeroTone, { bg: string; tile: string }> = {
  brand: {
    bg: 'bg-gradient-to-br from-accent-cyan/10 to-brand-blue/10',
    tile: 'bg-accent-cyan text-white',
  },
  danger: {
    bg: 'bg-gradient-to-br from-danger-soft to-danger/5',
    tile: 'bg-danger text-white',
  },
  warning: {
    bg: 'bg-gradient-to-br from-warning-soft to-warning/5',
    tile: 'bg-warning text-white',
  },
};

export function DialogHero({
  icon: Icon,
  title,
  description,
  tone = 'brand',
  className,
}: {
  icon: LucideIcon;
  title: React.ReactNode;
  description?: React.ReactNode;
  tone?: DialogHeroTone;
  className?: string;
}) {
  const styles = HERO_TONE_STYLES[tone];
  return (
    <DialogHeader className={cn(styles.bg, 'px-5 pt-5 pb-4 space-y-0', className)}>
      <div className="flex items-center gap-2.5">
        <span
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-lg shadow-sm',
            styles.tile,
          )}
        >
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <DialogTitle className="text-[15px]">{title}</DialogTitle>
          {description && (
            <p className="text-[11.5px] text-fg-subtle">{description}</p>
          )}
        </div>
      </div>
    </DialogHeader>
  );
}

/* Side-anchored variant — used for the lead detail drawer. The `data-side`
   attribute is consumed by global CSS in styles/globals.css to drive the
   slide animation; without it the drawer would still appear, just instantly. */
export const DialogSheet = forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { side?: 'right' | 'left' }
>(({ className, children, side = 'right', ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      data-side={side}
      aria-describedby={undefined}
      className={cn(
        'fixed top-0 z-50 flex h-full w-full max-w-md flex-col bg-elevated shadow-lg ring-1 ring-inset ring-hairline',
        side === 'right' ? 'right-0' : 'left-0',
        className,
      )}
      {...props}
    >
      {children}
      <DialogPrimitive.Close className="absolute right-4 top-4 rounded-md p-1 text-fg-subtle opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue">
        <X className="size-4" />
        <span className="sr-only">Close</span>
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPortal>
));
DialogSheet.displayName = 'DialogSheet';
