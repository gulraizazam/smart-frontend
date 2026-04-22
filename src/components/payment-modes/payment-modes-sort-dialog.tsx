import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpDown, GripVertical, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import type { PaymentMode } from './types';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PaymentModesSortDialog({ open, onOpenChange }: Props) {
  const qc = useQueryClient();
  const [items, setItems] = useState<PaymentMode[]>([]);
  const [dirty, setDirty] = useState(false);

  const list = useQuery({
    queryKey: ['payment-modes', 'sort-order'],
    queryFn: () => api.get<PaymentMode[]>('/api/payment_modes_sort'),
    enabled: open,
  });

  useEffect(() => {
    if (list.data) {
      setItems(list.data);
      setDirty(false);
    }
  }, [list.data]);

  useEffect(() => {
    if (!open) {
      setItems([]);
      setDirty(false);
    }
  }, [open]);

  const saveSort = useMutation({
    mutationFn: (ids: number[]) =>
      api.post('/api/payment_modes_sort_save', { item_ids: ids }),
    onSuccess: () => {
      toast.success('Sort order saved.');
      qc.invalidateQueries({ queryKey: ['payment-modes'] });
      onOpenChange(false);
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not save sort order'),
  });

  const move = (index: number, delta: number) => {
    const next = [...items];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setItems(next);
    setDirty(true);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !saveSort.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHeader className="bg-gradient-to-br from-accent-cyan/10 to-brand-blue/10 px-5 pt-5 pb-4 space-y-0">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-lg bg-accent-cyan text-white shadow-sm">
              <ArrowUpDown className="size-4" />
            </span>
            <div>
              <DialogTitle className="text-[15px]">Reorder payment modes</DialogTitle>
              <p className="text-[11.5px] text-fg-subtle">
                Order here controls the dropdown sequence everywhere payment modes appear.
              </p>
            </div>
          </div>
        </DialogHeader>

        <div className="max-h-[60vh] overflow-y-auto px-5 py-4">
          {list.isLoading && (
            <div className="space-y-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          )}

          {!list.isLoading && items.length === 0 && (
            <div className="py-10 text-center text-[12.5px] text-fg-muted">
              No payment modes to sort.
            </div>
          )}

          {items.length > 0 && (
            <ul className="divide-y divide-hairline/70 rounded-lg ring-1 ring-inset ring-hairline">
              {items.map((p, i) => (
                <li
                  key={p.id}
                  className="flex items-center gap-2 bg-elevated px-3 py-2"
                >
                  <GripVertical className="size-3.5 text-fg-subtle" aria-hidden />
                  <span className="mr-1 text-[11px] font-medium tabular-nums text-fg-subtle">
                    {i + 1}.
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium text-fg">{p.name}</div>
                    <div className="truncate text-[11px] text-fg-subtle">
                      {String(p.type).replace(/^\w/, (c) => c.toUpperCase())}
                      {p.payment_type && <> · {p.payment_type}</>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Move up"
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                      className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ArrowUp className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Move down"
                      disabled={i === items.length - 1}
                      onClick={() => move(i, 1)}
                      className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ArrowDown className="size-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={saveSort.isPending}
          >
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => saveSort.mutate(items.map((i) => i.id))}
            disabled={saveSort.isPending || !dirty || items.length === 0}
          >
            {saveSort.isPending && <Loader2 className="size-4 animate-spin" />}
            Save order
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
