import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Ban,
  Check,
  FileText,
  Loader2,
  MapPin,
  MessageSquare,
  Phone,
  Printer,
  RotateCcw,
  User,
  X,
} from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatCurrency, formatPhone, formatTableDate } from '@/lib/format';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';
import type { InvoiceDetail, InvoiceSMSLog } from './types';

interface Props {
  invoiceId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canCancel?: boolean;
  canResendSms?: boolean;
}

export function InvoiceDetailDialog({
  invoiceId,
  open,
  onOpenChange,
  canCancel,
  canResendSms,
}: Props) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<'summary' | 'sms'>('summary');
  const [confirmingCancel, setConfirmingCancel] = useState(false);

  const handlePrint = () => {
    if (!invoiceId) return;
    // SPA print route — shares the same Tailwind layout family as the
    // consultation / treatment / plan receipts, so an invoice reprinted
    // from this module reads visually identical to one issued from the
    // originating module. `?auto=1` makes the new tab fire window.print()
    // once the data + logo settle, then closes itself.
    const base = import.meta.env.BASE_URL.replace(/\/$/, '');
    window.open(`${base}/invoices/${invoiceId}/print?auto=1`, '_blank', 'noopener,noreferrer');
  };

  const detail = useQuery({
    queryKey: ['invoices', 'detail', invoiceId],
    queryFn: () => api.get<InvoiceDetail>(`/api/invoices/${invoiceId}`),
    enabled: open && !!invoiceId,
    refetchOnMount: 'always',
    staleTime: 0,
    gcTime: 0,
  });

  const smsLogs = useQuery({
    queryKey: ['invoices', 'sms-logs', invoiceId],
    queryFn: () => api.get<InvoiceSMSLog[]>(`/api/invoices/${invoiceId}/sms-logs`),
    enabled: open && !!invoiceId && tab === 'sms',
    refetchOnWindowFocus: false,
  });

  const cancelMut = useMutation({
    mutationFn: () => api.post<unknown>(`/api/invoices/${invoiceId}/cancel`),
    onSuccess: () => {
      toast.success('Invoice cancelled.');
      setConfirmingCancel(false);
      qc.invalidateQueries({ queryKey: ['invoices'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not cancel invoice'),
  });

  const resendMut = useMutation({
    mutationFn: (smsLogId: number) =>
      api.post<unknown>(`/api/invoices/${invoiceId}/resend-sms`, { id: smsLogId }),
    onSuccess: () => {
      toast.success('SMS resent.');
      qc.invalidateQueries({ queryKey: ['invoices', 'sms-logs', invoiceId] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not resend SMS'),
  });

  const data = detail.data;
  const isCancelled = data?.invoice_status?.slug === 'cancelled';

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setConfirmingCancel(false);
          setTab('summary');
        }
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={FileText}
          title={data ? `Invoice #${data.invoice_number}` : 'Invoice'}
          description={
            data?.patient?.name
              ? `${data.patient.name}${data.location?.name ? ` · ${data.location.name}` : ''}`
              : 'Line items, payments, and SMS logs.'
          }
        />

        <div className="max-h-[70vh] overflow-y-auto">
          {detail.isLoading && (
            <div className="px-5 py-4 space-y-3">
              <Skeleton className="h-6 w-full" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          )}
          {detail.error && (
            <div className="m-5 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              Couldn't load invoice: {(detail.error as Error).message}
            </div>
          )}
          {data && (
            <Tabs value={tab} onValueChange={(v) => setTab(v as 'summary' | 'sms')}>
              <div className="border-b border-hairline px-5 pt-3">
                <TabsList>
                  <TabsTrigger value="summary">Summary</TabsTrigger>
                  <TabsTrigger value="sms">SMS logs</TabsTrigger>
                </TabsList>
              </div>
              <TabsContent value="summary" className="px-5 py-4 space-y-4">
                <SummaryHeader data={data} />
                <Parties data={data} />
                <PricingBreakdown data={data} />
              </TabsContent>
              <TabsContent value="sms" className="px-5 py-4">
                <SmsLogs
                  logs={smsLogs.data ?? []}
                  loading={smsLogs.isLoading}
                  error={smsLogs.error as Error | null}
                  canResend={!!canResendSms}
                  onResend={(id) => resendMut.mutate(id)}
                  resendingId={resendMut.isPending ? resendMut.variables ?? null : null}
                />
              </TabsContent>
            </Tabs>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          {data && (
            <Button
              variant="secondary"
              size="sm"
              onClick={handlePrint}
            >
              <Printer className="size-3.5" /> Print invoice
            </Button>
          )}
          {data && canCancel && !isCancelled && (
            <Button
              variant="danger"
              size="sm"
              onClick={() => setConfirmingCancel(true)}
              disabled={cancelMut.isPending}
            >
              <Ban className="size-3.5" /> Cancel invoice
            </Button>
          )}
        </DialogFooter>
      </DialogContent>

      {/* Nested confirm dialog for cancel — rendered as a sibling so the
          main dialog stays open underneath. */}
      <Dialog
        open={confirmingCancel}
        onOpenChange={(o) => !o && !cancelMut.isPending && setConfirmingCancel(false)}
      >
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHero
            icon={AlertTriangle}
            title="Cancel invoice?"
            description="This marks the invoice as cancelled. The action is logged and typically irreversible."
            tone="danger"
          />
          {data && (
            <div className="px-5 py-4">
              <p className="text-[13px] text-fg-muted">
                Invoice{' '}
                <span className="font-medium text-fg">#{data.invoice_number}</span>
                {data.patient?.name ? (
                  <>
                    {' '}
                    for <span className="font-medium text-fg">{data.patient.name}</span>
                  </>
                ) : null}
                {' will be cancelled.'}
              </p>
            </div>
          )}
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setConfirmingCancel(false)}
              disabled={cancelMut.isPending}
            >
              Keep
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => cancelMut.mutate()}
              disabled={cancelMut.isPending}
            >
              {cancelMut.isPending && <Loader2 className="size-4 animate-spin" />}
              Cancel invoice
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}

function SummaryHeader({ data }: { data: InvoiceDetail }) {
  const createdAt = formatTableDate(data.created_at ?? null);
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <span className="text-[13px] text-fg-muted">Invoice</span>
          <span className="text-[15px] font-semibold tracking-tight text-fg">
            #{data.invoice_number}
          </span>
          <InvoiceStatusBadge
            slug={data.invoice_status?.slug ?? null}
            name={data.invoice_status?.name ?? null}
          />
          {data.is_settlement && <Badge variant="brand">Settlement</Badge>}
        </div>
        <div className="text-[12.5px] text-fg-subtle">
          {createdAt.date} {createdAt.time}
          {data.appointment_type_label ? ` · ${data.appointment_type_label}` : ''}
        </div>
      </div>
      <div className="text-end">
        <div className="text-[11.5px] uppercase tracking-wide text-fg-subtle">
          Total
        </div>
        <div className="text-[18px] font-semibold tracking-tight text-fg nums-tabular">
          {formatCurrency(data.total_price)}
        </div>
      </div>
    </div>
  );
}

function Parties({ data }: { data: InvoiceDetail }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <InfoBlock
        icon={User}
        title="Patient"
        lines={[
          data.patient?.name ?? '—',
          data.patient?.phone ? formatPhone(data.patient.phone) : null,
          data.patient?.email,
          data.patient?.address,
        ].filter((v): v is string => !!v)}
      />
      <InfoBlock
        icon={MapPin}
        title="Centre"
        lines={[data.location?.name ?? '—', data.location?.address].filter(
          (v): v is string => !!v,
        )}
      />
      {data.doctor?.name && (
        <InfoBlock icon={User} title="Doctor" lines={[data.doctor.name]} />
      )}
      {data.detail?.service_name && (
        <InfoBlock icon={FileText} title="Service" lines={[data.detail.service_name]} />
      )}
    </div>
  );
}

function InfoBlock({
  icon: Icon,
  title,
  lines,
}: {
  icon: typeof User;
  title: string;
  lines: string[];
}) {
  return (
    <div className="rounded-lg bg-surface px-3 py-2.5 ring-1 ring-inset ring-hairline">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
        <Icon className="size-3" aria-hidden /> {title}
      </div>
      <div className="mt-1 space-y-0.5">
        {lines.length === 0 ? (
          <div className="text-[12.5px] text-fg-subtle">—</div>
        ) : (
          lines.map((l, i) => (
            <div
              key={i}
              className={cn(
                'text-[12.5px]',
                i === 0 ? 'font-medium text-fg' : 'text-fg-muted',
              )}
            >
              {i === 1 && title === 'Patient' ? (
                <span className="inline-flex items-center gap-1 nums-tabular">
                  <Phone className="size-3 text-fg-subtle" aria-hidden /> {l}
                </span>
              ) : (
                l
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function PricingBreakdown({ data }: { data: InvoiceDetail }) {
  const d = data.detail;
  if (!d) return null;
  return (
    <div className="rounded-lg ring-1 ring-inset ring-hairline">
      <div className="border-b border-hairline px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
        Pricing
      </div>
      <dl className="divide-y divide-hairline/70">
        <PriceRow label="Service price" value={d.service_price} />
        {d.discount_price != null && d.discount_price > 0 && (
          <PriceRow
            label={`Discount${d.discount_type ? ` · ${d.discount_type}` : ''}`}
            value={-d.discount_price}
            tone="muted"
          />
        )}
        <PriceRow label="Net" value={d.net_amount} />
        {d.tax_price != null && d.tax_price > 0 && (
          <PriceRow
            label={`Tax${d.tax_percentage ? ` (${d.tax_percentage}%)` : ''}`}
            value={d.tax_price}
            tone="muted"
          />
        )}
        <PriceRow label="Total" value={data.total_price} bold />
      </dl>
    </div>
  );
}

function PriceRow({
  label,
  value,
  tone,
  bold,
}: {
  label: string;
  value: number | null;
  tone?: 'muted';
  bold?: boolean;
}) {
  return (
    <div className="flex items-center justify-between px-3 py-2 text-[12.5px]">
      <dt className={cn(tone === 'muted' ? 'text-fg-muted' : 'text-fg')}>{label}</dt>
      <dd
        className={cn(
          'nums-tabular',
          bold ? 'text-[14px] font-semibold text-fg' : 'text-fg',
        )}
      >
        {value != null ? formatCurrency(value) : '—'}
      </dd>
    </div>
  );
}

function InvoiceStatusBadge({
  slug,
  name,
}: {
  slug: string | null;
  name: string | null;
}) {
  if (!name) return null;
  const tone: 'success' | 'warning' | 'danger' | 'neutral' | 'brand' =
    slug === 'paid'
      ? 'success'
      : slug === 'cancelled'
        ? 'danger'
        : slug === 'pending'
          ? 'warning'
          : 'brand';
  return (
    <Badge variant={tone} dot>
      {name}
    </Badge>
  );
}

function SmsLogs({
  logs,
  loading,
  error,
  canResend,
  onResend,
  resendingId,
}: {
  logs: InvoiceSMSLog[];
  loading: boolean;
  error: Error | null;
  canResend: boolean;
  onResend: (id: number) => void;
  resendingId: number | null;
}) {
  if (loading) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
        Couldn't load SMS logs: {error.message}
      </div>
    );
  }
  if (logs.length === 0) {
    return (
      <div className="rounded-lg bg-surface px-3 py-6 text-center text-[12.5px] text-fg-muted">
        <MessageSquare className="mx-auto mb-2 size-5 text-fg-subtle" aria-hidden />
        No SMS has been sent for this invoice.
      </div>
    );
  }
  return (
    <ul className="space-y-2">
      {logs.map((log) => {
        const stamp = formatTableDate(log.created_at ?? null);
        return (
          <li
            key={log.id}
            className="rounded-lg bg-surface px-3 py-2.5 ring-1 ring-inset ring-hairline"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 text-[12.5px]">
                  <span className="font-medium text-fg nums-tabular">
                    {log.to ? formatPhone(log.to) : '—'}
                  </span>
                  {log.sent_successfully ? (
                    <Badge variant="success" dot>
                      <Check className="size-3" /> Delivered
                    </Badge>
                  ) : (
                    <Badge variant="danger" dot>
                      <X className="size-3" /> Failed
                    </Badge>
                  )}
                </div>
                <div className="text-[11.5px] text-fg-subtle">
                  {stamp.date} {stamp.time}
                </div>
                {log.text && (
                  <p className="mt-1 whitespace-pre-wrap text-[12.5px] text-fg-muted">
                    {log.text}
                  </p>
                )}
              </div>
              {canResend && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onResend(log.id)}
                  disabled={resendingId === log.id}
                >
                  {resendingId === log.id ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="size-3.5" />
                  )}
                  Resend
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
