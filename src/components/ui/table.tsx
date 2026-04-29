import { cn } from '@/lib/cn';

export function Table({ className, ...props }: React.ComponentProps<'table'>) {
  return (
    <div className="relative w-full">
      {/* No horizontal scroll — the table is always sized to its container.
          table-fixed makes <th> widths authoritative and lets long cell
          content truncate inside its column instead of stretching it.
          Pages should hide less-critical columns at narrow breakpoints
          (hidden lg:table-cell etc.) rather than relying on overflow. */}
      <table
        className={cn('w-full caption-bottom text-[13px] table-fixed', className)}
        {...props}
      />
    </div>
  );
}

export function TableHeader({ className, ...props }: React.ComponentProps<'thead'>) {
  return (
    <thead
      className={cn('sticky top-0 z-10 bg-surface/95 backdrop-blur', className)}
      {...props}
    />
  );
}

export function TableBody({ className, ...props }: React.ComponentProps<'tbody'>) {
  return <tbody className={cn('[&_tr:last-child]:border-0', className)} {...props} />;
}

export function TableRow({ className, ...props }: React.ComponentProps<'tr'>) {
  return (
    <tr
      className={cn(
        'border-b border-hairline/70 transition-colors hover:bg-surface/60 data-[state=selected]:bg-brand-blue-soft',
        className,
      )}
      {...props}
    />
  );
}

export function TableHead({ className, ...props }: React.ComponentProps<'th'>) {
  return (
    <th
      className={cn(
        'h-10 px-3 text-start align-middle text-[11px] font-semibold uppercase tracking-wide text-fg-subtle',
        className,
      )}
      {...props}
    />
  );
}

export function TableCell({ className, ...props }: React.ComponentProps<'td'>) {
  return <td className={cn('px-3 py-3 align-middle text-fg', className)} {...props} />;
}
