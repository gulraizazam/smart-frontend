import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import { ApiError } from '@/lib/api';
import {
  type WrongConversionRow,
  fetchWrongConversions,
  resetWrongConversion,
  resetWrongConversions,
} from '@/lib/wrong-conversions-api';
import { toast } from '@/lib/toast';
import { usePermissions } from '@/lib/permissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ErrorBox } from '@/components/ui/error-box';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const QK = ['wrong-conversions'] as const;

function yesterdayIso(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function WrongConversionsPage() {
  const { has } = usePermissions();
  const canViewContact = has('contact');
  const queryClient = useQueryClient();

  const [date, setDate] = useState<string>(yesterdayIso);
  const [confirmTarget, setConfirmTarget] = useState<WrongConversionRow | 'all' | null>(null);

  const query = useQuery({
    queryKey: [...QK, date] as const,
    queryFn: ({ signal }) => fetchWrongConversions(date, signal),
  });

  const resetOne = useMutation({
    mutationFn: (id: number) => resetWrongConversion(id),
    onSuccess: (_data, id) => {
      toast.success(`Appointment #${id} reset to Arrived.`);
      queryClient.invalidateQueries({ queryKey: QK });
      setConfirmTarget(null);
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    },
  });

  const resetAll = useMutation({
    mutationFn: (ids: number[]) => resetWrongConversions(ids),
    onSuccess: (data) => {
      toast.success(`${data.reset_ids.length} appointments reset to Arrived.`);
      queryClient.invalidateQueries({ queryKey: QK });
      setConfirmTarget(null);
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    },
  });

  const rows = query.data?.appointments ?? [];
  const totalConverted = query.data?.total_converted ?? 0;
  const validCount = query.data?.valid_count ?? 0;
  const invalidCount = query.data?.invalid_count ?? 0;

  const isResetting = resetOne.isPending || resetAll.isPending;

  const confirmCopy = useMemo(() => {
    if (!confirmTarget) return null;
    if (confirmTarget === 'all') {
      return {
        title: `Reset ${invalidCount} appointments?`,
        body: 'Each one is reverted from Converted to Arrived. The lead status, leads-services row, and Meta CAPI dedup flags are reset. The plan and any payments stay intact.',
        action: () => resetAll.mutate(rows.map((r) => r.id)),
      } as const;
    }
    return {
      title: `Reset appointment #${confirmTarget.id}?`,
      body: `${confirmTarget.patient.name ?? 'Patient'} — reverts to Arrived. The plan and any payments stay intact.`,
      action: () => resetOne.mutate(confirmTarget.id),
    } as const;
  }, [confirmTarget, invalidCount, resetAll, resetOne, rows]);

  return (
    <div className="mx-auto max-w-[1400px] space-y-4 px-4 py-4 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Wrong Conversions</h1>
          <p className="text-sm text-muted-foreground">
            Appointments marked Converted that no longer satisfy the conversion rules — fully refunded, missing
            invoice, deleted package, or otherwise stale. Refund / payment-delete / plan-delete normally
            auto-revert; this list is the safety net for the rest.
          </p>
        </div>
        <div className="flex items-end gap-2">
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-muted-foreground">Converted on</span>
            <Input
              type="date"
              value={date}
              max={yesterdayIso()}
              onChange={(e) => setDate(e.target.value)}
              className="h-9 w-44"
            />
          </label>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => query.refetch()}
            disabled={query.isFetching}
          >
            <RefreshCw className={`size-3.5 ${query.isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </header>

      <Card className="p-3">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Badge variant="neutral">Total Converted: {totalConverted}</Badge>
          <Badge variant="success">Valid: {validCount}</Badge>
          <Badge variant="warning">Invalid: {invalidCount}</Badge>
          <div className="ml-auto">
            <Button
              variant="danger"
              size="sm"
              onClick={() => setConfirmTarget('all')}
              disabled={rows.length === 0 || isResetting}
            >
              <AlertTriangle className="size-3.5" />
              Reset all {rows.length || ''}
            </Button>
          </div>
        </div>
      </Card>

      {query.isError && (
        <ErrorBox tone="danger">
          Couldn&rsquo;t load wrong conversions:{' '}
          {query.error instanceof ApiError ? query.error.message : (query.error as Error).message}
        </ErrorBox>
      )}

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-16">ID</TableHead>
              <TableHead>Patient</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>Service</TableHead>
              <TableHead>Centre</TableHead>
              <TableHead>Doctor</TableHead>
              <TableHead>Scheduled</TableHead>
              <TableHead>Converted At</TableHead>
              <TableHead className="w-32 text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={`s-${i}`}>
                  {Array.from({ length: 9 }).map((__, j) => (
                    <TableCell key={`s-${i}-${j}`}>
                      <Skeleton className="h-4 w-full" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="py-10 text-center text-sm text-muted-foreground">
                  No wrong conversions on this date. Pick another date or refresh.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.id}</TableCell>
                  <TableCell>{row.patient.name ?? '—'}</TableCell>
                  <TableCell>{canViewContact ? (row.patient.phone ?? '—') : '•••••••••••'}</TableCell>
                  <TableCell>{row.service.name ?? '—'}</TableCell>
                  <TableCell>{row.location.name ?? '—'}</TableCell>
                  <TableCell>{row.doctor.name ?? '—'}</TableCell>
                  <TableCell>{row.scheduled_date ?? '—'}</TableCell>
                  <TableCell>{formatDateTime(row.converted_at)}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => setConfirmTarget(row)}
                      disabled={isResetting}
                    >
                      Reset
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>

      <Dialog
        open={confirmTarget !== null}
        onOpenChange={(open) => {
          if (!open && !isResetting) setConfirmTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirmCopy?.title}</DialogTitle>
          </DialogHeader>
          <p className="px-5 text-sm text-muted-foreground">{confirmCopy?.body}</p>
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => setConfirmTarget(null)} disabled={isResetting}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={() => confirmCopy?.action()} disabled={isResetting}>
              {isResetting && <Loader2 className="size-3.5 animate-spin" />}
              Confirm reset
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
