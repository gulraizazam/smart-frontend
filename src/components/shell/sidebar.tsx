import { useEffect, useMemo, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { cn } from '@/lib/cn';
import { WhatsAppNavBadge } from '@/components/whatsapp/nav-badge';
import { WhatsAppNotifier } from '@/components/whatsapp/use-whatsapp-notifier';
import { useAuth } from '@/lib/auth';
import { usePermissions } from '@/lib/permissions';
import { recordVisit } from '@/lib/page-frecency';
import { UserAvatar } from '@/components/ui/user-avatar';
import { NAV, filterNavByPermissions, isSubsection, type NavItem, type NavLeaf, type NavSubsection } from './sidebar-data';

interface SidebarProps {
  mobileOpen: boolean;
  onMobileClose: () => void;
  collapsed: boolean;
  onCollapsedChange: (next: boolean) => void;
}

export function Sidebar({ mobileOpen, onMobileClose, collapsed, onCollapsedChange }: SidebarProps) {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  // Search box is currently commented out in the markup; `query` stays an
  // empty constant so the menu filter is a no-op. Restore state when re-enabling.
  const [query] = useState('');

  const { has } = usePermissions();
  const permitted = useMemo(() => filterNavByPermissions(NAV, has), [has]);
  const filtered = useMemo(() => filterNav(permitted, query.trim().toLowerCase()), [permitted, query]);

  const userRole = typeof user?.role === 'string' ? user.role : 'Member';
  const userName = typeof user?.name === 'string' ? user.name : 'User';

  // Auto-close mobile drawer on route change so tapping a link doesn't
  // leave the overlay open.
  useEffect(() => {
    if (mobileOpen) onMobileClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  return (
    <>
      <WhatsAppNotifier />
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-fg/40 backdrop-blur-sm lg:hidden"
          onClick={onMobileClose}
          aria-hidden
        />
      )}
      <aside
        aria-label="Primary navigation"
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex flex-col bg-brand-gradient text-fg-on-dark transition-[width,transform] duration-200 ease-out',
          collapsed ? 'w-[68px]' : 'w-[260px]',
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
        )}
      >
        {/* Brand */}
        <div className={cn(
          'flex h-16 shrink-0 items-center',
          collapsed ? 'justify-center px-2' : 'justify-between px-4',
        )}>
          {collapsed ? (
            <div
              aria-label="Smart"
              className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-accent-cyan to-accent-cyan-hover text-13 font-bold text-white shadow-lg shadow-accent-cyan/30"
            >
              SA
            </div>
          ) : (
            <NavLink to="/" className="inline-flex items-center gap-3" aria-label="Smart Aesthetics home">
              <span
                aria-hidden
                className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-accent-cyan to-accent-cyan-hover text-13 font-bold text-white shadow-lg shadow-accent-cyan/30"
              >
                SA
              </span>
              <span className="flex flex-col leading-tight">
                <span className="text-15 font-semibold tracking-tight text-white">Smart Aesthetics</span>
                <span className="text-11 text-white/45">Admin</span>
              </span>
            </NavLink>
          )}
          <button
            type="button"
            onClick={() => onCollapsedChange(!collapsed)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-pressed={collapsed}
            className="hidden size-8 items-center justify-center rounded-md text-white/60 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan lg:inline-flex"
          >
            {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
        </div>

        {/* Menu — flat sections with uppercase headers */}
        <nav
          className="flex-1 overflow-y-auto overflow-x-hidden px-3 pb-4 [scrollbar-width:thin] [scrollbar-color:rgb(255_255_255/0.12)_transparent]"
          aria-label="Main menu"
        >
          {filtered.map((item, i) => {
            if (item.type === 'link') {
              return (
                <TopLink
                  key={item.to}
                  to={item.to}
                  icon={item.icon}
                  label={item.label}
                  implemented={item.implemented}
                  collapsed={collapsed}
                  onNavigate={onMobileClose}
                  onExpand={() => onCollapsedChange(false)}
                />
              );
            }
            const g = item.group;
            return (
              <div key={g.key} className={cn('flex flex-col', i > 0 && 'mt-2')}>
                {!collapsed && (
                  <div className="px-3 pb-1.5 pt-3 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-white/40">
                    {g.label}
                  </div>
                )}
                {collapsed && i > 0 && (
                  <div className="mx-2 mb-1 mt-2 h-px bg-white/10" aria-hidden />
                )}
                <div className="flex flex-col gap-0.5">
                  {g.items.map((sub, j) =>
                    isSubsection(sub) ? (
                      <div key={`sub-${j}`}>
                        {!collapsed && (
                          <div className="px-3 pb-1 pt-2 text-11 font-semibold text-white/35">
                            {sub.label}
                          </div>
                        )}
                        {sub.items.map((leaf) => (
                          <LeafLink
                            key={leaf.to}
                            leaf={leaf}
                            collapsed={collapsed}
                            onNavigate={onMobileClose}
                            onExpand={() => onCollapsedChange(false)}
                            navigate={navigate}
                          />
                        ))}
                      </div>
                    ) : (
                      <LeafLink
                        key={sub.to}
                        leaf={sub}
                        collapsed={collapsed}
                        onNavigate={onMobileClose}
                        onExpand={() => onCollapsedChange(false)}
                        navigate={navigate}
                      />
                    ),
                  )}
                </div>
              </div>
            );
          })}

          {filtered.length === 0 && (
            <div className="px-3 py-6 text-center text-12 text-white/40">
              No menu matches
            </div>
          )}
        </nav>

        {/* User card */}
        <div className={cn('shrink-0 border-t border-white/[0.06] p-3', collapsed && 'px-2')}>
          <div
            className={cn(
              'flex items-center gap-2.5 rounded-xl bg-white/[0.05] px-3 py-2.5 ring-1 ring-inset ring-white/[0.06] transition-colors hover:bg-white/[0.08]',
              collapsed && 'justify-center px-1.5',
            )}
          >
            <UserAvatar className="size-8 shrink-0" name={userName} />
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <div className="truncate text-12p5 font-semibold text-white">{userName}</div>
                <div className="truncate text-11 text-white/55">{userRole}</div>
              </div>
            )}
          </div>
        </div>

        {/* Build provenance */}
        {!collapsed && (
          <div className="shrink-0 px-4 pb-2 text-11 text-white/25" title="Deployed build">
            build {__APP_COMMIT__}
          </div>
        )}
      </aside>
    </>
  );
}

function SoonPill() {
  return (
    <span className="ml-auto rounded-full bg-accent-cyan/20 px-2 py-0.5 text-10 font-semibold uppercase tracking-wide text-accent-cyan">
      Soon
    </span>
  );
}

/** Top-level `type: 'link'` items — currently unused in the flat tree,
 *  kept for back-compat if the data ever contains a bare link. */
function TopLink({
  to,
  icon: Icon,
  label,
  implemented,
  collapsed,
  onNavigate,
  onExpand,
}: {
  to: string;
  icon: NavItem extends { type: 'link' } ? never : any; // eslint-disable-line @typescript-eslint/no-explicit-any
  label: string;
  implemented?: boolean;
  collapsed: boolean;
  onNavigate: () => void;
  onExpand: () => void;
}) {
  return (
    <NavLink
      to={to}
      end
      onClick={() => {
        if (collapsed) onExpand();
        if (implemented !== false) recordVisit(to);
        onNavigate();
      }}
      className={({ isActive }) =>
        cn(
          'group flex items-center gap-3 rounded-lg px-3 py-2 text-13 font-medium text-white/75 transition-all hover:bg-white/[0.06] hover:text-white',
          isActive && 'bg-accent-cyan text-white shadow-lg shadow-accent-cyan/30',
          collapsed && 'justify-center px-2',
        )
      }
      title={collapsed ? label : undefined}
    >
      <Icon className="size-[18px] shrink-0" />
      {!collapsed && <span className="truncate">{label}</span>}
      {!collapsed && implemented === false && <SoonPill />}
    </NavLink>
  );
}

function LeafLink({
  leaf,
  collapsed,
  navigate,
  onNavigate,
  onExpand,
}: {
  leaf: NavLeaf;
  collapsed: boolean;
  navigate: ReturnType<typeof useNavigate>;
  onNavigate: () => void;
  onExpand: () => void;
}) {
  const handleClick = (e: React.MouseEvent) => {
    if (collapsed) onExpand();
    onNavigate();
    if (leaf.implemented === false) {
      e.preventDefault();
      navigate(`/coming-soon?from=${encodeURIComponent(leaf.to)}`);
      return;
    }
    recordVisit(leaf.to);
  };
  const Icon = leaf.icon;
  return (
    <NavLink
      to={leaf.to}
      end
      onClick={handleClick}
      className={({ isActive }) =>
        cn(
          'group relative flex items-center gap-3 rounded-lg px-3 py-2 text-13 font-medium text-white/70 transition-all hover:bg-white/[0.06] hover:text-white',
          isActive && leaf.implemented !== false && 'bg-accent-cyan text-white shadow-md shadow-accent-cyan/30',
          collapsed && 'justify-center px-2',
        )
      }
      title={collapsed ? leaf.label : undefined}
    >
      {Icon ? (
        <Icon className="size-[18px] shrink-0" />
      ) : (
        <span className="ml-0.5 size-1.5 shrink-0 rounded-full bg-current opacity-40" aria-hidden />
      )}
      {!collapsed && <span className="truncate">{leaf.label}</span>}
      {!collapsed && leaf.to === '/whatsapp' && <WhatsAppNavBadge />}
      {!collapsed && leaf.implemented === false && <SoonPill />}
    </NavLink>
  );
}

function filterNav(items: NavItem[], q: string): NavItem[] {
  if (!q) return items;
  const matches = (label: string) => label.toLowerCase().includes(q);
  const out: NavItem[] = [];
  for (const item of items) {
    if (item.type === 'link') {
      if (matches(item.label)) out.push(item);
      continue;
    }
    const g = item.group;
    if (matches(g.label)) {
      out.push(item);
      continue;
    }
    const filteredItems = g.items
      .map((sub): NavLeaf | NavSubsection | null => {
        if (isSubsection(sub)) {
          const filteredLeaves = sub.items.filter((l) => matches(l.label));
          if (filteredLeaves.length === 0 && !matches(sub.label)) return null;
          return { ...sub, items: filteredLeaves.length ? filteredLeaves : sub.items };
        }
        return matches(sub.label) ? sub : null;
      })
      .filter((x): x is NavLeaf | NavSubsection => x !== null);
    if (filteredItems.length) {
      out.push({ type: 'group', group: { ...g, items: filteredItems } });
    }
  }
  return out;
}
