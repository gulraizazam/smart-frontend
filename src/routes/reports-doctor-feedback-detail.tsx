import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, MessageSquare, Star, Stethoscope } from 'lucide-react';
import {
  type DoctorFeedbackService,
  fetchDoctorFeedbackByService,
} from '@/lib/reports/doctor-ratings-api';
import { formatDateRangeLabel } from '@/components/filters/date-range-picker';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBox } from '@/components/ui/error-box';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Doctor feedback breakdown — category + per-treatment averages for one
 * doctor. All-time scope, mirrors the legacy
 * `/admin/dashboard/feedback/view/{id}` Blade view.
 */
export default function DoctorFeedbackDetailPage() {
  const { has } = usePermissions();
  const canView = has('feedbacks_manage');
  const { doctorId } = useParams<{ doctorId: string }>();
  const id = Number(doctorId);
  // Date window carried from the Doctor Ratings report (?from=&to=). Both must
  // be present to scope the breakdown; otherwise it stays all-time.
  const [searchParams] = useSearchParams();
  const from = searchParams.get('from');
  const to = searchParams.get('to');
  const hasRange = Boolean(from && to);

  const breakdown = useQuery({
    queryKey: ['reports', 'doctor-ratings', 'by-service', id, from, to] as const,
    queryFn: ({ signal }) => fetchDoctorFeedbackByService(id, { from, to }, signal),
    enabled: canView && Number.isFinite(id) && id > 0,
    staleTime: 60_000,
  });

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Doctor feedback</h1>
          <p className="mt-2 text-13 text-fg-muted">
            You don't have permission to view this report.
          </p>
        </Card>
      </div>
    );
  }

  const data = breakdown.data;
  const services = data?.services ?? [];
  const doctorName = data?.doctor_name ?? `Doctor #${id}`;

  return (
    <div className="mx-auto max-w-[1400px] space-y-4 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild size="sm" variant="secondary">
          <Link to="/reports/feedbacks">
            <ArrowLeft className="size-3.5" /> Back
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-cyan/10 text-accent-cyan">
              <Stethoscope className="size-4" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-xl font-semibold tracking-tight">
                {breakdown.isLoading ? <Skeleton className="h-6 w-48" /> : doctorName}
              </h1>
              <p className="text-12 text-fg-subtle">
                Feedback breakdown · {hasRange ? formatDateRangeLabel(from as string, to as string) : 'all-time'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {breakdown.error && (
        <ErrorBox>
          Couldn't load breakdown: {(breakdown.error as Error).message}
        </ErrorBox>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <KpiTile
          icon={Star}
          tone="success"
          label="Overall avg"
          value={
            breakdown.isLoading
              ? '—'
              : data?.overall_avg_rating
                ? `${data.overall_avg_rating.toFixed(2)} / 10`
                : '—'
          }
        />
        <KpiTile
          icon={MessageSquare}
          tone="info"
          label="Total feedbacks"
          value={breakdown.isLoading ? '—' : (data?.total_feedbacks ?? 0).toLocaleString()}
        />
        <KpiTile
          icon={Stethoscope}
          tone="warning"
          label="Categories rated"
          value={breakdown.isLoading ? '—' : services.length.toString()}
        />
      </div>

      {breakdown.isLoading ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card key={i} className="space-y-2 px-3 py-3">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-1.5 w-full" />
              <Skeleton className="h-1.5 w-3/4" />
              <Skeleton className="h-1.5 w-1/2" />
            </Card>
          ))}
        </div>
      ) : services.length === 0 ? (
        <Card className="px-6 py-10 text-center">
          <p className="text-13 text-fg-muted">
            No category-wise feedback recorded for this doctor yet.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {services.map((s) => (
            <CategoryCard key={s.id} service={s} />
          ))}
        </div>
      )}
    </div>
  );
}

function CategoryCard({ service }: { service: DoctorFeedbackService }) {
  const accent = service.color || 'var(--accent-cyan, #2bb7d6)';
  const tone = ratingTone(service.avg_rating);
  return (
    <div className="overflow-hidden rounded-xl bg-elevated shadow-xs ring-1 ring-inset ring-hairline">
      <div className="flex items-center gap-3 border-b border-hairline px-3 py-2.5">
        <span aria-hidden className="h-7 w-1 rounded-full" style={{ backgroundColor: accent }} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-13p5 font-semibold text-fg">{service.name}</div>
          <div className="mt-0.5 text-11 uppercase tracking-wider text-fg-subtle">
            {service.treatments.length} {service.treatments.length === 1 ? 'treatment' : 'treatments'}
          </div>
        </div>
        {service.avg_rating > 0 ? (
          <Badge variant={tone} dot className="text-11p5 tabular-nums">
            {service.avg_rating.toFixed(2)}
            <span className="ml-0.5 opacity-60">/ 10</span>
          </Badge>
        ) : (
          <span className="text-11 text-fg-subtle">—</span>
        )}
      </div>
      {service.treatments.length === 0 ? (
        <div className="px-3 py-2.5 text-11p5 text-fg-subtle">
          No per-treatment feedback yet.
        </div>
      ) : (
        <ul className="divide-y divide-hairline/60">
          {service.treatments.map((t) => (
            <li
              key={`trt-${service.id}-${t.id}`}
              className="flex items-center gap-3 px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-12p5 text-fg" title={t.name}>
                  {t.name}
                </div>
                <div
                  className="mt-1 h-1 w-full overflow-hidden rounded-full bg-hairline/60"
                  aria-hidden
                >
                  <div
                    className="h-full rounded-full transition-[width]"
                    style={{
                      width: `${Math.max(0, Math.min(100, (t.avg_rating / 10) * 100))}%`,
                      backgroundColor: t.color || accent,
                    }}
                  />
                </div>
              </div>
              <span
                className={cn(
                  'shrink-0 text-11p5 font-medium tabular-nums',
                  ratingClass(t.avg_rating),
                )}
              >
                {t.avg_rating > 0 ? t.avg_rating.toFixed(2) : '—'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function KpiTile({
  icon: Icon,
  tone,
  label,
  value,
}: {
  icon: typeof Star;
  tone: 'info' | 'success' | 'warning' | 'danger';
  label: string;
  value: string;
}) {
  const accent =
    tone === 'success'
      ? 'border-l-success'
      : tone === 'warning'
        ? 'border-l-warning'
        : tone === 'danger'
          ? 'border-l-danger'
          : 'border-l-accent-cyan';
  return (
    <Card className={cn('border-l-4 px-3 py-2.5', accent)}>
      <div className="flex items-center gap-1.5 text-11 font-semibold uppercase tracking-wide text-fg-subtle">
        <Icon className="size-3" /> {label}
      </div>
      <div className="mt-0.5 truncate text-16 font-semibold tabular-nums text-fg">
        {value}
      </div>
    </Card>
  );
}

function ratingTone(avg: number): 'success' | 'warning' | 'danger' | 'neutral' {
  if (avg >= 8) return 'success';
  if (avg >= 6) return 'warning';
  if (avg > 0) return 'danger';
  return 'neutral';
}

function ratingClass(avg: number): string {
  if (avg >= 8) return 'text-success';
  if (avg >= 6) return 'text-warning';
  if (avg > 0) return 'text-danger';
  return 'text-fg-subtle';
}
