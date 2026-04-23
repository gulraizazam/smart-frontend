import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDown, ArrowUp, ArrowUpDown, GripVertical, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Lead status reorder.
 *
 *   GET  /api/lead_statuses/sorted  → LeadStatusSortItem[] (ordered)
 *   POST /api/lead_statuses/sort    → {}  body: { item_ids: number[] }
 */

type LeadStatusSortItem = {
  id: number;
  name: string;
  parent_name?: string | null;
  parent_id?: number | string | null;
};

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function LeadStatusesSortDialog({ open, onOpenChange }: Props) {
  const qc = useQueryClient();
  const [items, setItems] = useState<LeadStatusSortItem[]>([]);
  const [dirty, setDirty] = useState(false);

  const list = useQuery({
    queryKey: ['lead-statuses', 'sort'],
    queryFn: () => api.get<LeadStatusSortItem[]>('/api/lead_statuses/sorted'),
    enabled: open,
    refetchOnWindowFocus: false,
    refetchOnMount: 'always',
    staleTime: 0,
    gcTime: 0,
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

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const saveSort = useMutation({
    mutationFn: (ids: number[]) =>
      api.post('/api/lead_statuses/sort', { item_ids: ids }),
    onSuccess: () => {
      toast.success('Sort order saved.');
      qc.invalidateQueries({ queryKey: ['lead-statuses'] });
      onOpenChange(false);
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not save sort order'),
  });

  const handleDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    setItems((list) => {
      const oldIndex = list.findIndex((s) => s.id === Number(active.id));
      const newIndex = list.findIndex((s) => s.id === Number(over.id));
      if (oldIndex < 0 || newIndex < 0) return list;
      return arrayMove(list, oldIndex, newIndex);
    });
    setDirty(true);
  };

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    setItems((prev) => arrayMove(prev, index, target));
    setDirty(true);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !saveSort.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHero
          icon={ArrowUpDown}
          title="Reorder lead statuses"
          description="Drag to reorder, or use the arrow buttons. Controls the order across dropdowns and reports."
        />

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
              No lead statuses to sort.
            </div>
          )}

          {items.length > 0 && (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={items.map((s) => s.id)}
                strategy={verticalListSortingStrategy}
              >
                <ul className="divide-y divide-hairline/70 rounded-lg ring-1 ring-inset ring-hairline">
                  {items.map((s, i) => (
                    <SortableStatusRow
                      key={s.id}
                      status={s}
                      index={i}
                      isFirst={i === 0}
                      isLast={i === items.length - 1}
                      onUp={() => move(i, -1)}
                      onDown={() => move(i, 1)}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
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

function SortableStatusRow({
  status,
  index,
  isFirst,
  isLast,
  onUp,
  onDown,
}: {
  status: LeadStatusSortItem;
  index: number;
  isFirst: boolean;
  isLast: boolean;
  onUp: () => void;
  onDown: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: status.id,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const parentLabel =
    status.parent_name && status.parent_name !== '-' ? status.parent_name : null;

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={cn(
        'flex items-center gap-2 bg-elevated px-3 py-2',
        isDragging && 'relative z-10 opacity-60 shadow-lg ring-1 ring-accent-cyan/30',
      )}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Reorder ${status.name}`}
        className="inline-flex size-6 cursor-grab items-center justify-center rounded-md text-fg-subtle hover:bg-surface hover:text-fg active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
      >
        <GripVertical className="size-3.5" />
      </button>
      <span className="mr-1 text-[11px] font-medium tabular-nums text-fg-subtle">
        {index + 1}.
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium text-fg">{status.name}</div>
        {parentLabel && (
          <div className="truncate text-[11px] text-fg-subtle">Under {parentLabel}</div>
        )}
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label="Move up"
          disabled={isFirst}
          onClick={onUp}
          className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ArrowUp className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Move down"
          disabled={isLast}
          onClick={onDown}
          className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ArrowDown className="size-3.5" />
        </button>
      </div>
    </li>
  );
}
