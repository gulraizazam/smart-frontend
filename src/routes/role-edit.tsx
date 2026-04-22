import { useParams } from 'react-router';
import { RoleForm, type RoleFormMode } from '@/components/roles/role-form';

/**
 * Single entry point for /roles/new, /roles/:id/edit, /roles/:id/duplicate.
 * The mode is passed by the router config rather than inferred from the URL
 * so we don't have to pattern-match route strings at runtime.
 */
export default function RoleEditPage({ mode }: { mode: RoleFormMode }) {
  const { id } = useParams<{ id: string }>();
  const roleId = id ? Number(id) : undefined;
  return <RoleForm mode={mode} roleId={Number.isFinite(roleId as number) ? roleId : undefined} />;
}
