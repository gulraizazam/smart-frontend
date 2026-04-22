import { useParams } from 'react-router';
import { EmployeeForm } from '@/components/hr/employee-form';

export default function HrEmployeeEditPage({ mode }: { mode: 'create' | 'edit' }) {
  const { id } = useParams<{ id: string }>();
  const userId = id ? Number(id) : undefined;
  return <EmployeeForm mode={mode} userId={Number.isFinite(userId as number) ? userId : undefined} />;
}
