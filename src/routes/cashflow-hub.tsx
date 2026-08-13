import { useMemo } from 'react';
import { Link } from 'react-router';
import {
  DollarSign,
  ChevronRight,
  ClipboardList,
  ArrowRightLeft,
  Building2,
  Wallet,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import { usePermissions } from '@/lib/permissions';
import { cn } from '@/lib/cn';

/**
 * Cash Flow Hub — one landing page at /cashflow, replaces the old
 * `cashflow-index` redirector (which quietly jumped the user into whatever
 * page they happened to be permitted for). The hub is explicit: shows the
 * user every Cash Flow area they can open, they pick.
 *
 * 5 items — flat card grid, no tabs (tabs feel like overkill for 5).
 * Individual /cashflow/* routes stay wired in main.tsx.
 *
 * Permission slugs mirror the leaves they replace — see
 * `sidebar-data.ts` for the same OR-arrays that used to hide leaves.
 */

type CashCard = {
  label: string;
  to: string;
  description: string;
  icon: LucideIcon;
  permission: string | string[];
};

const CARDS: CashCard[] = [
  {
    label: 'Payments',
    to: '/cashflow/payments',
    description: 'Expense payments, approvals and the pending queue',
    icon: DollarSign,
    permission: ['cashflow.expense.view', 'cashflow.manage'],
  },
  {
    label: 'Cash Movements',
    to: '/cashflow/movements',
    description: 'Transfers, staff advances, returns and staff-to-staff handovers',
    icon: ArrowRightLeft,
    permission: ['cashflow.transfer.view', 'cashflow.staff_advance.view', 'cashflow.manage'],
  },
  {
    label: 'Vendors',
    to: '/cashflow/vendors',
    description: 'Payables to vendors and vendor master list',
    icon: Building2,
    permission: ['cashflow.vendor.view', 'cashflow.vendor.manage', 'cashflow.manage'],
  },
  {
    label: 'Front Desk Cash',
    to: '/cashflow/fdm',
    description: 'Per-branch front-desk cash: opening, receipts, closing',
    icon: Wallet,
    permission: ['cashflow.fdm.view', 'cashflow.manage'],
  },
  {
    label: 'Cash Flow Settings',
    to: '/cashflow/settings',
    description: 'Categories, approval rules and expense caps',
    icon: Settings,
    permission: 'cashflow.settings.manage',
  },
];

export default function CashflowHubPage() {
  const { has } = usePermissions();
  const visible = useMemo(() => {
    const allow = (p: CashCard['permission']) =>
      Array.isArray(p) ? p.some((g) => has(g)) : has(p);
    return CARDS.filter((c) => allow(c.permission));
  }, [has]);

  return (
    <div className="mx-auto max-w-[1500px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-22 font-semibold tracking-tight text-fg">Cash Flow</h1>
          <p className="mt-1 text-13 text-fg-subtle">
            {visible.length > 0
              ? `${visible.length} area${visible.length === 1 ? '' : 's'} available`
              : 'You don’t have access to any Cash Flow areas yet'}
          </p>
        </div>
        <div className="flex size-11 items-center justify-center rounded-xl bg-accent-cyan-soft text-accent-cyan">
          <DollarSign className="size-5" strokeWidth={2} />
        </div>
      </header>

      {visible.length === 0 ? (
        <NoAccess />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((item) => (
            <CashTile key={item.to} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}

function CashTile({ item }: { item: CashCard }) {
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      className={cn(
        'group relative flex items-start gap-4 rounded-2xl border border-hairline bg-elevated p-5 shadow-sm transition-all',
        'hover:border-accent-cyan/40 hover:shadow-md hover:-translate-y-0.5',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan',
      )}
    >
      <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-cyan-soft text-accent-cyan">
        <Icon className="size-5" strokeWidth={2} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <div className="text-14 font-semibold text-fg">{item.label}</div>
          <ChevronRight
            className="size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-accent-cyan"
            aria-hidden
          />
        </div>
        <p className="mt-1 text-12p5 leading-relaxed text-fg-muted">{item.description}</p>
      </div>
    </Link>
  );
}

function NoAccess() {
  return (
    <div className="rounded-2xl border border-hairline bg-elevated px-6 py-12 text-center">
      <ClipboardList className="mx-auto size-8 text-fg-subtle" strokeWidth={1.75} />
      <div className="mt-3 text-14 font-medium text-fg">No Cash Flow access</div>
      <div className="mx-auto mt-1 max-w-md text-12p5 text-fg-subtle">
        Your role doesn’t include Cash Flow permissions. Ask an administrator
        to grant a Cash Flow permission if you need one.
      </div>
    </div>
  );
}
