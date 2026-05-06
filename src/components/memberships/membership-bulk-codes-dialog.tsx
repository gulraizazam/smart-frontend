import { useEffect, useState } from 'react';
import { ListPlus, Loader2 } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import {
  useMembershipCreateData,
  usePreviewBulkMembershipCodes,
  useStoreBulkMembershipCodes,
  type BulkCodesPreview,
} from '@/lib/memberships-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';

/**
 * Bulk membership-code generator.
 *
 * Operator picks a membership type and a code range (start + end, same
 * prefix, same length, e.g. `SLV-0001` → `SLV-0050`). The Preview button
 * runs `POST /api/memberships/bulk-codes/preview` (no writes) so the
 * operator can sanity-check exactly which codes would be created and
 * which already exist. Submitting hits the create endpoint, which silently
 * skips the duplicates and stamps the rest active + unassigned.
 */

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface FormValues {
  membership_type_id: string;
  start_code: string;
  end_code: string;
}

const EMPTY: FormValues = {
  membership_type_id: '',
  start_code: '',
  end_code: '',
};

export function MembershipBulkCodesDialog({ open, onOpenChange }: Props) {
  const [values, setValues] = useState<FormValues>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<BulkCodesPreview | null>(null);

  const createData = useMembershipCreateData(open);
  const lookups = createData.data?.membershipType;

  const previewMut = usePreviewBulkMembershipCodes();
  const storeMut = useStoreBulkMembershipCodes();

  // Whenever the form is reopened, reset everything — old previews from a
  // previous open shouldn't leak into a fresh session.
  useEffect(() => {
    if (open) {
      setValues(EMPTY);
      setError(null);
      setPreview(null);
    }
  }, [open]);

  // Editing the form invalidates a stale preview — operators have been
  // burned before by submitting a range that no longer matches the
  // numbers shown in the preview panel.
  const update = (k: keyof FormValues, v: string) => {
    setValues((prev) => ({ ...prev, [k]: v }));
    if (preview) setPreview(null);
    if (error) setError(null);
  };

  const validate = (): string | null => {
    if (!values.membership_type_id) return 'Pick a membership type.';
    if (!values.start_code.trim()) return 'Start code is required.';
    if (!values.end_code.trim()) return 'End code is required.';
    return null;
  };

  const onPreview = async () => {
    const v = validate();
    if (v) return setError(v);

    try {
      const res = await previewMut.mutateAsync({
        membership_type_id: Number(values.membership_type_id),
        start_code: values.start_code.trim(),
        end_code: values.end_code.trim(),
      });
      setPreview(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
      setPreview(null);
    }
  };

  const onSubmit = async () => {
    const v = validate();
    if (v) return setError(v);

    try {
      const res = await storeMut.mutateAsync({
        membership_type_id: Number(values.membership_type_id),
        start_code: values.start_code.trim(),
        end_code: values.end_code.trim(),
      });
      const skipped = res.skipped > 0 ? `, skipped ${res.skipped} existing` : '';
      toast.success(`Created ${res.created} code${res.created === 1 ? '' : 's'}${skipped}.`);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  const busy = previewMut.isPending || storeMut.isPending;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onOpenChange(false)}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHero
          icon={ListPlus}
          title="Generate bulk membership codes"
          description="Pick a type and a code range. Preview to see exactly which codes will be created — duplicates are skipped on create."
        />

        <div className="space-y-3 px-5 py-4">
          <div className="space-y-1">
            <Label className="text-[11.5px]">Membership type</Label>
            <Select
              value={values.membership_type_id}
              onChange={(e) => update('membership_type_id', e.target.value)}
              disabled={createData.isLoading || busy}
              className="h-9"
              searchable={false}
            >
              <option value="">{createData.isLoading ? 'Loading…' : 'Select…'}</option>
              {lookups &&
                Object.entries(lookups).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[11.5px]">Start code</Label>
              <Input
                value={values.start_code}
                onChange={(e) => update('start_code', e.target.value)}
                placeholder="e.g. SLV-0001"
                disabled={busy}
                className="h-9"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11.5px]">End code</Label>
              <Input
                value={values.end_code}
                onChange={(e) => update('end_code', e.target.value)}
                placeholder="e.g. SLV-0050"
                disabled={busy}
                className="h-9"
              />
            </div>
          </div>
          <p className="text-[11px] text-fg-subtle">
            Same prefix, same length, end greater than start. Up to 10,000 codes per batch.
          </p>

          {preview && <PreviewPanel preview={preview} />}

          {error && (
            <div
              role="alert"
              className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20"
            >
              {error}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={onPreview}
            disabled={busy}
          >
            {previewMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Preview
          </Button>
          <Button
            size="sm"
            onClick={onSubmit}
            disabled={busy || (preview != null && preview.to_create_count === 0)}
            title={
              preview && preview.to_create_count === 0
                ? 'Every code in this range already exists.'
                : undefined
            }
          >
            {storeMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Generate codes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PreviewPanel({ preview }: { preview: BulkCodesPreview }) {
  return (
    <div className="space-y-2 rounded-lg bg-surface/40 px-3 py-2 ring-1 ring-inset ring-hairline">
      <div className="flex flex-wrap gap-3 text-[12px]">
        <Stat label="Total" value={preview.total} tone="muted" />
        <Stat label="Will create" value={preview.to_create_count} tone="success" />
        <Stat label="Will skip" value={preview.existing_count} tone="warning" />
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <CodeList
          title={`To create (${preview.to_create_count})`}
          codes={preview.to_create_codes}
          tone="success"
          empty="Every code in this range already exists."
        />
        <CodeList
          title={`Already exist (${preview.existing_count})`}
          codes={preview.existing_codes}
          tone="warning"
          empty="No conflicts in this range."
        />
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'muted' | 'success' | 'warning';
}) {
  const valueColor =
    tone === 'success'
      ? 'text-success'
      : tone === 'warning'
        ? 'text-accent-amber'
        : 'text-fg';
  return (
    <div className="inline-flex items-baseline gap-1.5">
      <span className="text-[10.5px] uppercase tracking-wide text-fg-subtle">{label}</span>
      <span className={`text-[14px] font-semibold tabular-nums ${valueColor}`}>{value}</span>
    </div>
  );
}

function CodeList({
  title,
  codes,
  tone,
  empty,
}: {
  title: string;
  codes: string[];
  tone: 'success' | 'warning';
  empty: string;
}) {
  const headerColor = tone === 'success' ? 'text-success' : 'text-accent-amber';
  return (
    <div className="rounded-md bg-elevated px-2 py-1.5 ring-1 ring-inset ring-hairline">
      <div className={`text-[10.5px] font-semibold uppercase tracking-wide ${headerColor}`}>
        {title}
      </div>
      {codes.length === 0 ? (
        <div className="mt-1 text-[11.5px] text-fg-subtle">{empty}</div>
      ) : (
        <ul className="mt-1 max-h-[140px] overflow-y-auto font-mono text-[11.5px] text-fg-muted">
          {codes.map((c) => (
            <li key={c} className="truncate">
              {c}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
