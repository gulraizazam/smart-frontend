import { cn } from '@/lib/cn';
import { EmptyState } from '@/components/ui/empty-state';

/**
 * Consistent panel frame for the Management Dashboard. The header aligns
 * title + subtitle on the left with toolbar actions on the right.
 * `inlineSubtitle` pushes the subtitle to the right of the title and
 * drops the header divider — used by the compact KPI strip so the tiles
 * read as single blocks instead of stacked header+body.
 */
export function MdPanel({
  title,
  subtitle,
  inlineSubtitle,
  actions,
  children,
  className,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  inlineSubtitle?: boolean;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        'relative flex min-h-0 flex-col rounded-2xl bg-gradient-to-b from-[#2c3543] to-[#252c37] ring-1 ring-inset ring-white/[0.07] shadow-lg shadow-black/30',
        className,
      )}
    >
      <header
        className={cn(
          'flex flex-wrap items-center justify-between gap-2 px-4 pt-4 pb-3',
          inlineSubtitle ? 'pb-1' : 'border-b border-white/[0.06]',
        )}
      >
        <div className={cn('min-w-0 flex-1', inlineSubtitle ? 'flex items-baseline justify-between gap-3' : '')}>
          <h3 className="text-14 font-semibold tracking-tight text-fg">{title}</h3>
          {subtitle && (
            <div className={cn('text-12 text-fg-subtle', inlineSubtitle ? '' : 'mt-0.5')}>
              {subtitle}
            </div>
          )}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </header>
      <div className={cn('min-h-0 flex-1 px-4 pb-4', inlineSubtitle ? 'pt-2' : 'pt-4')}>{children}</div>
    </section>
  );
}

/**
 * Dashboard-flavoured empty state. Thin wrapper over the shared `<EmptyState>`
 * primitive so panel callers keep their existing import while the underlying
 * styling stays in sync with non-dashboard empty states.
 */
export function MdEmpty({ children }: { children: React.ReactNode }) {
  return <EmptyState>{children}</EmptyState>;
}
