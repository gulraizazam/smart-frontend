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
import type { Region } from './types';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function RegionsSortDialog({ open, onOpenChange }: Props) {
  const qc = useQueryClient();
  const [items, setItems] = useState<Region[]>([]);
  const [dirty, setDirty] = useState(false);

  const list = useQuery({
    queryKey: ['regions', 'sorted'],
    queryFn: () => api.get<Region[]>('/api/regions/sorted'),
    enabled: open,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (list.data) {
      // Root `all` row is internal — hide it from the reorder UI.
      setItems(list.data.filter((r) => !r.is_root));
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
    mutationFn: (ids: number[]) => api.post('/api/regions/sort', { item_ids: ids }),
    onSuccess: () => {
      toast.success('Sort order saved.');
      qc.invalidateQueries({ queryKey: ['regions'] });
      onOpenChange(false);
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not save sort order'),
  });

  const handleDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    setItems((list) => {
      const oldIndex = list.findIndex((r) => r.id === Number(active.id));
      const newIndex = list.findIndex((r) => r.id === Number(over.id));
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
          title="Reorder regions"
          description="Drag to reorder, or use the arrow buttons. Controls dropdown + report order."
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
              No regions to sort.
            </div>
          )}

          {items.length > 0 && (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={items.map((r) => r.id)}
                strategy={verticalListSortingStrategy}
              >
                <ul className="divide-y divide-hairline/70 rounded-lg ring-1 ring-inset ring-hairline">
                  {items.map((r, i) => (
                    <SortableRegionRow
                      key={r.id}
                      region={r}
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

function SortableRegionRow({
  region,
  index,
  isFirst,
  isLast,
  onUp,
  onDown,
}: {
  region: Region;
  index: number;
  isFirst: boolean;
  isLast: boolean;
  onUp: () => void;
  onDown: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: region.id,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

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
        aria-label={`Reorder ${region.name}`}
        className="inline-flex size-6 cursor-grab items-center justify-center rounded-md text-fg-subtle hover:bg-surface hover:text-fg active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
      >
        <GripVertical className="size-3.5" />
      </button>
      <span className="mr-1 text-[11px] font-medium tabular-nums text-fg-subtle">
        {index + 1}.
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium text-fg">{region.name}</div>
        {typeof region.locations_count === 'number' && (
          <div className="truncate text-[11px] text-fg-subtle">
            {region.locations_count} location{region.locations_count === 1 ? '' : 's'}
          </div>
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
