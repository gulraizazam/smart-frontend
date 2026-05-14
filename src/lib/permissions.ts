import { useAuth } from './auth';

/**
 * Permission helper — thin wrapper around `user.permissions` (list of gate
 * names mirroring Laravel's Gate::allows). Keep gate names in sync with the
 * legacy admin.
 *
 * Fallback semantics: if the user object is missing a `permissions` array
 * (legacy token mode, pre-permissions deployment), we default to allow so
 * existing flows don't regress. The server still enforces every gate.
 */
export function hasPermission(
  permissions: string[] | undefined,
  gate: string,
): boolean {
  if (!permissions) return true;
  return permissions.includes(gate);
}

export function hasAnyPermission(
  permissions: string[] | undefined,
  gates: string[],
): boolean {
  if (!permissions) return true;
  return gates.some((g) => permissions.includes(g));
}

/**
 * Super-admin bypass for client-side gate checks. Mirrors the Laravel
 * `Gate::before` hook that grants every gate to super-admin roles — without
 * it the SPA hides actions on pages whose per-feature gate slugs aren't
 * explicitly listed in the super-admin's permissions array (HR is the
 * canonical case). This is UX only; the backend still enforces every gate.
 */
function isSuperAdminRole(role: unknown): boolean {
  return typeof role === 'string' && role.toLowerCase().includes('super');
}

export function usePermissions() {
  const { user } = useAuth();
  const perms = Array.isArray(user?.permissions) ? user?.permissions : undefined;
  const superAdmin = isSuperAdminRole(user?.role);
  return {
    has: (gate: string) => (superAdmin ? true : hasPermission(perms, gate)),
    hasAny: (gates: string[]) => (superAdmin ? true : hasAnyPermission(perms, gates)),
    list: perms,
    isSuperAdmin: superAdmin,
  };
}
