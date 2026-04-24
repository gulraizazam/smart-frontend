import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { User } from 'lucide-react';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import {
  mdCurrencyCompact,
  mdCurrencyFull,
  mdPercent,
} from '@/lib/management-dashboard/format';
import type { PeopleRow } from '@/lib/management-dashboard/types';
import { MdPanel } from '../shared/panel';
import { ViewToggle } from '../shared/view-toggle';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

type Role = 'doctor' | 'therapist' | 'consultant';

/**
 * Practitioners section — segmented role control + outlier filter
 * (±2σ on revenue, client-side) + split-pane list/detail. Detail pane is
 * a placeholder in the legacy too; kept as an explicit stub here so
 * feature parity is obvious.
 */
export function PractitionersSection() {
  const { committed } = useManagementFilters();
  const [role, setRole] = useState<Role>('doctor');
  const [outliersOnly, setOutliersOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const q = useQuery({
    queryKey: ['md', 'people', committed, role],
    queryFn: () => mdApi.people(committed, role),
  });

  const rows = useMemo(() => {
    const list = q.data?.rows ?? [];
    if (!outliersOnly || list.length < 3) return list;
    const revs = list.map((r) => r.revenue || 0);
    const mean = revs.reduce((a, b) => a + b, 0) / revs.length;
    const variance = revs.reduce((sum, v) => sum + (v - mean) ** 2, 0) / revs.length;
    const stddev = Math.sqrt(variance);
    if (stddev === 0) return list;
    return list.filter((r) => Math.abs((r.revenue || 0) - mean) > 2 * stddev);
  }, [q.data, outliersOnly]);

  const selected = rows.find((r) => r.resource_id === selectedId) ?? null;

  return (
    <MdPanel
      title="Practitioners"
      actions={
        <div className="flex items-center gap-3">
          <ViewToggle
            value={role}
            onChange={setRole}
            options={[
              { value: 'doctor', label: 'Doctors' },
              { value: 'therapist', label: 'Therapists' },
              { value: 'consultant', label: 'Consultants' },
            ]}
            ariaLabel="Practitioner role"
          />
          <label className="flex cursor-pointer items-center gap-1.5 text-[11.5px] text-fg-muted">
            <input
              type="checkbox"
              checked={outliersOnly}
              onChange={(e) => setOutliersOnly(e.target.checked)}
              className="accent-brand-blue"
            />
            <span>Outliers only (±2σ)</span>
          </label>
        </div>
      }
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div>
          {q.isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-7 w-full" />)}
            </div>
          ) : rows.length === 0 ? (
            <div className="flex items-center justify-center rounded-md bg-surface px-4 py-8 text-[12.5px] text-fg-subtle">
              No people in scope
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[12.5px]">
                <thead>
                  <tr className="border-b border-hairline/70 text-[11px] uppercase tracking-wide text-fg-subtle">
                    <th className="py-1.5 text-left">Resource</th>
                    <th className="py-1.5 text-right">Revenue</th>
                    <th className="py-1.5 text-right">Conv %</th>
                    <th className="py-1.5 text-right">Feedback</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline/40">
                  {rows.map((r) => (
                    <Row
                      key={r.resource_id}
                      row={r}
                      selected={r.resource_id === selectedId}
                      onClick={() => setSelectedId(r.resource_id)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <aside className="rounded-md bg-surface p-4">
          {selected ? (
            <div className="space-y-2 text-[13px]">
              <div className="text-base font-semibold text-fg">{selected.resource_name}</div>
              <div className="text-[11.5px] uppercase tracking-wide text-fg-subtle">{selected.resource_type}</div>
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[12.5px]">
                <dt className="text-fg-subtle">Revenue</dt>
                <dd className="text-right tabular-nums">{mdCurrencyFull(selected.revenue)}</dd>
                <dt className="text-fg-subtle">Conversion</dt>
                <dd className="text-right tabular-nums">{mdPercent(selected.conversion_rate)}</dd>
                <dt className="text-fg-subtle">Feedback</dt>
                <dd className="text-right tabular-nums">
                  {selected.feedback_score ? selected.feedback_score.toFixed(1) : '—'}
                </dd>
              </dl>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 py-8 text-center text-[12.5px] text-fg-subtle">
              <User className="size-5" />
              <span>Select a person to see their detail</span>
            </div>
          )}
        </aside>
      </div>
    </MdPanel>
  );
}

function Row({
  row,
  selected,
  onClick,
}: {
  row: PeopleRow;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <tr
      onClick={onClick}
      className={cn('cursor-pointer transition-colors hover:bg-surface', selected && 'bg-surface')}
    >
      <td className="py-1.5 text-left">{row.resource_name}</td>
      <td className="py-1.5 text-right tabular-nums">{mdCurrencyCompact(row.revenue)}</td>
      <td className="py-1.5 text-right tabular-nums">{mdPercent(row.conversion_rate)}</td>
      <td className="py-1.5 text-right tabular-nums">
        {row.feedback_score ? row.feedback_score.toFixed(1) : '—'}
      </td>
    </tr>
  );
}
