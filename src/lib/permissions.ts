import { useAuth } from './auth';

/**
 * Permission helper — thin wrapper around `user.permissions` (list of gate
 * names mirroring Laravel's Gate::allows). Keep gate names in sync with the
 * legacy admin.
 *
 * Fallback semantics: a missing `permissions` array means **deny**. The
 * backend (`User::toAuthPayload`) always emits the full permission list for
 * the signed-in user, so the only time `permissions` is absent is a stale
 * cached payload from before the payload-enrichment fix — defaulting to
 * allow there silently grants every gated surface to every user. Super-admin
 * still short-circuits via `isSuperAdminRole`.
 */
export function hasPermission(
  permissions: string[] | undefined,
  gate: string,
): boolean {
  if (!permissions) return false;
  return permissions.includes(gate);
}

export function hasAnyPermission(
  permissions: string[] | undefined,
  gates: string[],
): boolean {
  if (!permissions) return false;
  return gates.some((g) => permissions.includes(g));
}

/**
 * Super-admin detection mirrors Laravel's `Gate::before` short-circuit —
 * the backend never lists every gate in the serialized permissions array
 * for a super admin, it just bypasses the gate check entirely. We do the
 * same on the client so UX gates don't hide actions the server will allow.
 *
 * Match the canonical role ONLY. A substring test for "super" wrongly
 * classified roles like "CSR Supervisor" (contains "super") as super-admin,
 * bypassing every gate and leaking the whole sidebar. The backend short-
 * circuits on the exact `Super-Admin` role, so we normalise separators/case
 * and compare to that single token — "Super Admin", "Super-Admin" and
 * "superadmin" all collapse to `superadmin`; "CSR Supervisor" does not.
 */
export function isSuperAdminRole(role: unknown): boolean {
  if (typeof role !== 'string') return false;
  return role.toLowerCase().replace(/[\s_-]+/g, '') === 'superadmin';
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
