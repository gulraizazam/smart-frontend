import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Bell, ChevronRight, LogOut, Menu, Moon, Plane, Search, Sun, User } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/use-theme';
import { Button } from '@/components/ui/button';
import { UserAvatar } from '@/components/ui/user-avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { CommandPalette } from './command-palette';

interface TopbarProps {
  onMobileMenuOpen: () => void;
}

export function Topbar({ onMobileMenuOpen }: TopbarProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { theme, toggle } = useTheme();
  const crumbs = breadcrumbsFor(location.pathname);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Global ⌘K / Ctrl+K opens the command palette.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-2 border-b border-hairline bg-elevated px-4 backdrop-blur sm:px-6">
      {/* Mobile-only hamburger — 44×44 tap target (CLAUDE.md UX rule). */}
      <Button
        variant="ghost"
        className="size-11 p-0 [&_svg]:size-6 lg:hidden"
        onClick={onMobileMenuOpen}
        aria-label="Open navigation"
      >
        <Menu />
      </Button>

      <nav aria-label="Breadcrumb" className="hidden min-w-0 flex-1 items-center gap-1.5 text-13 sm:flex">
        {crumbs.map((c, i) => (
          <div key={i} className="flex min-w-0 items-center gap-1.5">
            {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-fg-subtle" />}
            <span className={cn('truncate', i === crumbs.length - 1 ? 'font-medium text-fg' : 'text-fg-muted')}>
              {c}
            </span>
          </div>
        ))}
      </nav>

      <div className="flex flex-1 items-center justify-end gap-2 sm:flex-none">
        {/* Search trigger — desktop full-width, mobile icon-only */}
        <Button
          variant="ghost"
          size="sm"
          className="hidden h-10 w-64 justify-start gap-2 rounded-full border border-hairline bg-surface px-4 text-fg-subtle hover:bg-elevated-2 md:inline-flex"
          onClick={() => setPaletteOpen(true)}
        >
          <Search className="size-3.5" />
          <span className="text-13 font-normal">Jump to a page…</span>
          <kbd className="ml-auto rounded px-1 py-px font-mono text-11 text-fg-subtle">⌘K</kbd>
        </Button>
        <button
          className="grid size-10 place-items-center rounded-full border border-hairline bg-elevated text-fg-muted transition-colors hover:border-hairline-strong hover:text-fg md:hidden"
          aria-label="Open command palette"
          onClick={() => setPaletteOpen(true)}
        >
          <Search className="size-4" />
        </button>

        {/* Theme toggle */}
        <button
          className="grid size-10 place-items-center rounded-full border border-hairline bg-elevated text-fg-muted transition-colors hover:border-hairline-strong hover:text-fg"
          onClick={toggle}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
        >
          {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>

        {/* Notifications */}
        <button
          className="relative grid size-10 place-items-center rounded-full border border-hairline bg-elevated text-fg-muted transition-colors hover:border-hairline-strong hover:text-fg"
          aria-label="Notifications"
        >
          <Bell className="size-4" />
          <span className="absolute right-2 top-2 size-2 rounded-full bg-accent-cyan ring-2 ring-elevated" />
        </button>

        {/* User chip */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="flex items-center gap-2.5 rounded-full border border-hairline bg-elevated py-1 pl-1 pr-3 transition-colors hover:border-hairline-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan"
              aria-label="User menu"
            >
              <UserAvatar
                className="size-8"
                name={typeof user?.name === 'string' ? user.name : ''}
              />
              <div className="hidden text-left sm:block">
                <div className="max-w-[10rem] truncate text-12p5 font-medium text-fg leading-none">
                  {(typeof user?.name === 'string' && user.name) || 'User'}
                </div>
                <div className="mt-0.5 text-11 text-fg-subtle leading-none">
                  {typeof user?.email === 'string' && user.email ? user.email.split('@')[0] : ''}
                </div>
              </div>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[12rem]">
            <DropdownMenuLabel>
              <div className="truncate text-13 font-medium text-fg">
                {(typeof user?.name === 'string' && user.name) || 'User'}
              </div>
              <div className="truncate text-11 font-normal text-fg-muted">
                {(typeof user?.email === 'string' && user.email) || ''}
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigate('/my/leaves')}>
              <Plane className="size-3.5" /> My Leaves
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate('/_design')}>
              <User className="size-3.5" /> Design system
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              destructive
              onSelect={() => {
                logout();
                navigate('/login');
              }}
            >
              <LogOut className="size-3.5" /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </header>
  );
}

function breadcrumbsFor(pathname: string): string[] {
  if (pathname === '/') return ['Dashboard'];
  const parts = pathname.split('/').filter(Boolean);
  return ['Home', ...parts.map((p) => p.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()))];
}
