import { useMemo } from 'react';
import {
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  Cell,
} from 'recharts';
import type { PeopleRow } from '@/lib/management-dashboard/types';

/**
 * Retention vs leak scatter — X = same-doctor return rate (loyalty),
 * Y = institutional return rate (any-doctor). Diagonal y=x reference.
 * Points below the diagonal are "patient leak": the practice retains the
 * patient but they don't come back to *this* doctor.
 *
 * Renders a placeholder when `return_rate_any_doctor` isn't yet populated
 * (Stage 2 backend addition).
 */
export function RetentionLeakScatter({
  rows,
  selectedId,
  onSelect,
}: {
  rows: PeopleRow[];
  selectedId: number | null;
  onSelect: (id: number) => void;
}) {
  const data = useMemo(() => {
    return rows
      .filter(
        (r) =>
          typeof r.return_rate === 'number' &&
          typeof r.return_rate_any_doctor === 'number',
      )
      .map((r) => ({
        id: r.resource_id,
        name: r.resource_name,
        x: r.return_rate ?? 0,
        y: r.return_rate_any_doctor ?? 0,
        leak: (r.return_rate_any_doctor ?? 0) - (r.return_rate ?? 0),
      }));
  }, [rows]);

  return (
    <div className="rounded-lg border border-hairline/60 bg-elevated px-4 py-3">
      <div className="mb-2 flex items-baseline justify-between">
        <div>
          <h3 className="text-[12.5px] font-semibold tracking-tight text-fg">
            Retention vs patient leak
          </h3>
          <p className="mt-0.5 text-[11px] text-fg-subtle">
            X = same-doctor return · Y = any-doctor return · below diagonal = leak
          </p>
        </div>
      </div>

      {data.length === 0 ? (
        <div className="flex min-h-[180px] items-center justify-center rounded-md bg-surface px-4 py-6 text-center text-[12px] text-fg-subtle">
          Awaiting institutional retention signal — surfaces once the
          <code className="mx-1 rounded bg-elevated px-1 text-[11px]">return_rate_any_doctor</code>
          field is live on the backend.
        </div>
      ) : (
        <div style={{ width: '100%', height: 240 }}>
          <ResponsiveContainer>
            <ScatterChart margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
              <CartesianGrid stroke="rgb(226 232 240 / 0.6)" strokeDasharray="2 4" />
              <XAxis
                type="number"
                dataKey="x"
                name="same-doctor return %"
                domain={[0, 100]}
                stroke="currentColor"
                tick={{ fontSize: 10, fill: 'currentColor' }}
                tickFormatter={(v) => `${v}%`}
                label={{ value: 'Loyalty (same-doctor)', position: 'insideBottom', offset: -2, fontSize: 10 }}
              />
              <YAxis
                type="number"
                dataKey="y"
                name="any-doctor return %"
                domain={[0, 100]}
                stroke="currentColor"
                tick={{ fontSize: 10, fill: 'currentColor' }}
                tickFormatter={(v) => `${v}%`}
                label={{
                  value: 'Institutional (any-doctor)',
                  angle: -90,
                  position: 'insideLeft',
                  fontSize: 10,
                  offset: 10,
                }}
              />
              <ReferenceLine
                segment={[
                  { x: 0, y: 0 },
                  { x: 100, y: 100 },
                ]}
                stroke="rgb(148 163 184 / 0.5)"
                strokeDasharray="3 3"
              />
              <Tooltip
                cursor={{ stroke: 'rgb(148 163 184 / 0.4)' }}
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const p = payload[0]!.payload as (typeof data)[number];
                  return (
                    <div className="rounded-md bg-elevated px-2.5 py-1.5 text-[11.5px] shadow-md ring-1 ring-inset ring-hairline">
                      <div className="font-semibold text-fg">{p.name}</div>
                      <div className="text-fg-subtle">
                        Loyalty: <span className="font-medium text-fg">{p.x.toFixed(1)}%</span>
                      </div>
                      <div className="text-fg-subtle">
                        Institutional: <span className="font-medium text-fg">{p.y.toFixed(1)}%</span>
                      </div>
                      {p.leak > 1 ? (
                        <div className="mt-1 text-rose-700">
                          Leak: {p.leak.toFixed(1)} pts
                        </div>
                      ) : null}
                    </div>
                  );
                }}
              />
              <Scatter
                data={data}
                onClick={(e: { id?: number } | undefined) => {
                  const id = e?.id;
                  if (typeof id === 'number') onSelect(id);
                }}
              >
                {data.map((d) => {
                  const isSelected = selectedId === d.id;
                  const isLeak = d.leak > 5;
                  return (
                    <Cell
                      key={d.id}
                      fill={isLeak ? 'rgb(244 63 94 / 0.7)' : 'rgb(16 185 129 / 0.65)'}
                      stroke={isSelected ? 'rgb(15 23 42)' : 'transparent'}
                      strokeWidth={isSelected ? 2 : 0}
                    />
                  );
                })}
              </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
