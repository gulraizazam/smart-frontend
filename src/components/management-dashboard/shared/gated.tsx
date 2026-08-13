import type { ReactNode } from 'react';
import { usePermissions } from '@/lib/permissions';

/**
 * Wraps a panel in a permission check. Renders children only when the
 * user has the gate; renders nothing otherwise. Permissions on the SPA
 * are UX hints (server still enforces) — see CLAUDE.md.
 *
 * Used per-panel in the dashboard sections to auto-hide panels the
 * user lacks access to. The grid layout fills the gap naturally; if a
 * paired row ends up with one hidden side, the visible panel just
 * stretches the available column.
 */
export function Gated({
  gate,
  fallback = null,
  children,
}: {
  gate: string;
  fallback?: ReactNode;
  children: ReactNode;
}) {
  const { has } = usePermissions();
  if (!has(gate)) return <>{fallback}</>;
  return <>{children}</>;
}
