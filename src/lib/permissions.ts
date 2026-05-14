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
 * Super-admin detection mirrors Laravel's `Gate::before` short-circuit —
 * the backend never lists every gate in the serialized permissions array
 * for a super admin, it just bypasses the gate check entirely. We do the
 * same on the client so UX gates don't hide actions the server will allow.
 */
export function isSuperAdminRole(role: unknown): boolean {
  return typeof role === 'string' && role.toLowerCase().includes('super');
}

export function usePermissions() {
  const { user } = useAuth();
  const perms = Array.isArray(user?.permissions) ? user?.permissions : undefined;
  const superAdmin = isSuperAdminRole(user?.role);
  return {
    has: (gate: string) => superAdmin || hasPermission(perms, gate),
    hasAny: (gates: string[]) => superAdmin || hasAnyPermission(perms, gates),
    list: perms,
    isSuperAdmin: superAdmin,
  };
}
