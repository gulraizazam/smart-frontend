import { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { ChevronRight, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { cn } from '@/lib/cn';
import { WhatsAppNavBadge } from '@/components/whatsapp/nav-badge';
import { WhatsAppNotifier } from '@/components/whatsapp/use-whatsapp-notifier';
import { useAuth } from '@/lib/auth';
import { usePermissions } from '@/lib/permissions';
import { recordVisit } from '@/lib/page-frecency';
import { UserAvatar } from '@/components/ui/user-avatar';
import { NAV, activeGroupForPath, filterNavByPermissions, isSubsection, type NavItem, type NavLeaf, type NavSubsection } from './sidebar-data';

interface SidebarProps {
  mobileOpen: boolean;
  onMobileClose: () => void;
  /* Collapsed state is owned by Shell so the main content's left offset
     can track the sidebar width. The sidebar renders based on the
     incoming value and asks the parent to toggle it. */
  collapsed: boolean;
  onCollapsedChange: (next: boolean) => void;
}

export function Sidebar({ mobileOpen, onMobileClose, collapsed, onCollapsedChange }: SidebarProps) {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const searchRef = useRef<HTMLInputElement>(null);

  const [openGroup, setOpenGroup] = useState<string>(() => activeGroupForPath(location.pathname));
  // Search box is currently commented out in the markup; `query` stays an
  // empty constant so the menu filter is a no-op. Restore `setQuery` (and the
  // `Search` import) when re-enabling the filter input.
  const [query] = useState('');

  useEffect(() => {
    setOpenGroup(activeGroupForPath(location.pathname));
  }, [location.pathname]);

  // ⌘K / Ctrl+K focuses the menu search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Permission filter runs BEFORE the search filter so users never even
  // see entries they can't open (sidebar, ⌘K search, or otherwise). The
  // route guards still need to enforce — direct URL nav skips this.
  const { has } = usePermissions();
  const permitted = useMemo(() => filterNavByPermissions(NAV, has), [has]);
  const filtered = useMemo(() => filterNav(permitted, query.trim().toLowerCase()), [permitted, query]);

  const userRole = typeof user?.role === 'string' ? user.role : 'Member';
  const userName = typeof user?.name === 'string' ? user.name : 'User';

  return (
    <>
      {/* App-wide WhatsApp alerting (renders nothing); permission-gated inside. */}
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
          'fixed inset-y-0 left-0 z-50 flex flex-col bg-gradient-to-b from-[#222c3b] to-[#1a212e] text-fg-on-dark transition-[width,transform] duration-200 ease-out',
          collapsed ? 'w-[68px]' : 'w-[260px]',
          'border-r border-white/[0.06]',
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
        )}
      >
        {/* Brand */}
        <div className={cn(
          'flex h-14 shrink-0 items-center border-b border-white/5',
          collapsed ? 'justify-center px-2' : 'justify-between px-4',
        )}>
          {/* Collapsed state shows a compact "S" mark; expanded shows the
              "Smart Aesthetics" wordmark as white text on the dark rail. */}
          {collapsed ? (
            <div
              aria-label="Smart"
              className="flex size-7 items-center justify-center rounded-lg bg-gradient-to-br from-accent-cyan to-accent-cyan-hover text-11 font-bold text-brand-navy shadow-sm shadow-accent-cyan/20"
            >
              S
            </div>
          ) : (
            <NavLink to="/" className="inline-flex items-center gap-2" aria-label="Smart Aesthetics home">
              <span
                aria-hidden
                className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-accent-cyan to-accent-cyan-hover text-12 font-bold text-brand-navy shadow-sm shadow-accent-cyan/20"
              >
                S
              </span>
              <span className="select-none text-15 font-semibold tracking-tight text-white">
                Smart <span className="text-accent-cyan">Aesthetics</span>
              </span>
            </NavLink>
          )}
          <button
            type="button"
            onClick={() => onCollapsedChange(!collapsed)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-pressed={collapsed}
            className="hidden size-8 items-center justify-center rounded-md text-white/60 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue lg:inline-flex"
          >
            {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
        </div>

        {/* Search */}
        {/* {!collapsed && (
          <div className="px-3 pb-3.5 pt-3">
            <label className="group flex items-center gap-2 rounded-sm bg-[#1e2633] px-2.5 py-2 ring-1 ring-inset ring-white/10 transition-colors focus-within:bg-black/30 focus-within:ring-accent-cyan/50">
              <Search className="size-3.5 text-white/40 transition-colors group-focus-within:text-accent-cyan" aria-hidden />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter menu…"
                className="min-w-0 flex-1 bg-transparent text-13 text-white/90 placeholder:text-white/40 focus:outline-none"
                aria-label="Filter menu"
              />
            </label>
          </div>
        )} */}

        {/* Menu */}
        <nav
          className="flex-1 overflow-y-auto overflow-x-hidden px-2 pt-3 pb-3 [scrollbar-width:thin] [scrollbar-color:rgb(255_255_255/0.12)_transparent]"
          aria-label="Main menu"
        >
          {filtered.map((item) => {
            if (item.type === 'link') {
              const Icon = item.icon;
              const active = location.pathname === item.to;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end
                  onClick={() => {
                    if (collapsed) onCollapsedChange(false);
                    if (item.implemented !== false) recordVisit(item.to);
                    onMobileClose();
                  }}
                  className={cn(
                    "group relative flex items-center gap-3 rounded-lg px-2.5 py-2 text-13 font-medium text-white/70 transition-all hover:bg-white/[0.06] hover:text-white",
                    active && "bg-[#3f4e64] text-white shadow-sm before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-r-full before:bg-accent-cyan before:content-['']",
                    collapsed && 'justify-center px-2',
                  )}
                  title={collapsed ? item.label : undefined}
                >
                  <Icon className={cn('size-[18px] shrink-0 transition-colors', active ? 'text-accent-cyan' : 'text-white/55 group-hover:text-white/90')} />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                  {!collapsed && item.to === '/whatsapp' && <WhatsAppNavBadge />}
                  {!collapsed && item.implemented === false && <SoonPill />}
                </NavLink>
              );
            }

            const g = item.group;
            const Icon = g.icon;
            // When a search is active, auto-expand every surviving group
            // so the matching sub-menu items are visible — otherwise the
            // user types "invoice", sees only the collapsed "Finance"
            // parent, and has to click to discover where the match is.
            const isFiltering = query.trim().length > 0;
            const isOpen = !collapsed && (isFiltering || openGroup === g.key);
            const groupHasActive = activeGroupForPath(location.pathname) === g.key;

            return (
              <div key={g.key} className="mt-0.5">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => {
                    if (collapsed) {
                      onCollapsedChange(false);
                      setOpenGroup(g.key);
                    } else {
                      setOpenGroup(openGroup === g.key ? '' : g.key);
                    }
                  }}
                  className={cn(
                    'group flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-13 font-medium text-white/70 transition-colors hover:bg-white/[0.06] hover:text-white',
                    (isOpen || groupHasActive) && 'text-white',
                    collapsed && 'justify-center px-2',
                  )}
                  title={collapsed ? g.label : undefined}
                >
                  <Icon className={cn('size-[18px] shrink-0 transition-colors', groupHasActive ? 'text-accent-cyan' : 'text-white/55 group-hover:text-white/90')} />
                  {!collapsed && (
                    <>
                      <span className="flex-1 truncate text-start">{g.label}</span>
                      <ChevronRight
                        className={cn('size-3.5 text-white/40 transition-transform', isOpen && 'rotate-90 text-white/70')}
                        aria-hidden
                      />
                    </>
                  )}
                </button>

                {!collapsed && (
                  <div
                    className={cn(
                      'overflow-hidden transition-[max-height] duration-300 ease-out',
                      isOpen ? 'max-h-[2400px]' : 'max-h-0',
                    )}
                  >
                    <div className="mt-0.5">
                      {g.items.map((sub, i) =>
                        isSubsection(sub) ? (
                          <div key={`sub-${i}`}>
                            <div className="px-3 pb-1 pt-3 text-11 font-semibold uppercase tracking-[0.1em] text-white/30">
                              {sub.label}
                            </div>
                            {sub.items.map((leaf) => (
                              <SubLink key={leaf.to} leaf={leaf} onNavigate={onMobileClose} navigate={navigate} />
                            ))}
                          </div>
                        ) : (
                          <SubLink key={sub.to} leaf={sub} onNavigate={onMobileClose} navigate={navigate} />
                        ),
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {filtered.length === 0 && (
            <div className="px-3 py-6 text-center text-12 text-white/40">
              No menu matches “{query}”
            </div>
          )}
        </nav>

        {/* User card */}
        <div className={cn('shrink-0 border-t border-white/[0.06] p-2', collapsed && 'px-2')}>
          <div
            className={cn(
              'flex items-center gap-2.5 rounded-xl bg-white/[0.04] px-2.5 py-2 ring-1 ring-inset ring-white/[0.06] transition-colors hover:bg-white/[0.07]',
              collapsed && 'justify-center px-1.5',
            )}
          >
            <UserAvatar className="size-8 shrink-0 ring-2 ring-accent-cyan/40" name={userName} />
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <div className="truncate text-12p5 font-semibold text-white">{userName}</div>
                <div className="truncate text-11 text-accent-cyan/80">{userRole}</div>
              </div>
            )}
          </div>
        </div>

        {/* Build provenance — what commit is live. deploy-crm3.sh stamps the
            git short SHA (VITE_COMMIT); a plain local build shows 'dev'. */}
        {!collapsed && (
          <div className="shrink-0 px-3 pb-2 text-11 text-white/25" title="Deployed build">
            build {__APP_COMMIT__}
          </div>
        )}
      </aside>
    </>
  );
}

function SoonPill() {
  return (
    <span className="ml-auto rounded-full bg-accent-cyan/15 px-1.5 py-px text-11 font-semibold uppercase tracking-wide text-accent-cyan">
      Soon
    </span>
  );
}

function SubLink({
  leaf,
  navigate,
  onNavigate,
}: {
  leaf: NavLeaf;
  navigate: ReturnType<typeof useNavigate>;
  onNavigate: () => void;
}) {
  const handleClick = (e: React.MouseEvent) => {
    onNavigate();
    if (leaf.implemented === false) {
      e.preventDefault();
      navigate(`/coming-soon?from=${encodeURIComponent(leaf.to)}`);
      return;
    }
    recordVisit(leaf.to);
  };
  return (
    <NavLink
      to={leaf.to}
      end
      onClick={handleClick}
      className={({ isActive }) =>
        cn(
          'group relative flex items-center gap-2 rounded-md py-1.5 pl-9 pr-2.5 text-12p5 text-white/60 transition-colors hover:bg-white/[0.06] hover:text-white',
          isActive && leaf.implemented !== false && 'bg-[#3f4e64] font-medium text-white',
        )
      }
    >
      <span className="absolute left-5 size-1 rounded-full bg-current opacity-40" aria-hidden />
      <span className="truncate">{leaf.label}</span>
      {leaf.implemented === false && <SoonPill />}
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
