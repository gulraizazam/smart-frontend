import { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  MapPin,
  Map,
  Plus,
  Sparkles,
  Tag,
  UserCircle2,
  Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  ComboPicker,
  FilterPill,
  RadioPicker,
  type LookupOption,
} from '@/components/filters/filter-pill';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';

export type { LookupOption };

/* Modern filter shelf for the Leads page.
   Pattern: always-visible primary pills (Centre, Service) + a "+ Add filter"
   menu that surfaces secondary filters on demand (Date, City, Region, Gender,
   Created by). Each pill is a popover trigger that shows the current value
   inline and opens a searchable picker / date-pair / radio list depending
   on the filter's shape. Matches Linear / Vercel / Attio conventions.

   Pill/picker primitives live in '@/components/filters/filter-pill' so other
   modules (patients, services, lead-statuses, …) render the same shape. */

export type LeadFilters = {
  centreId: string;
  serviceId: string;
  dateFrom: string;
  dateTo: string;
  cityId: string;
  regionId: string;
  gender: string;
  createdBy: string;
};

export const EMPTY_LEAD_FILTERS: LeadFilters = {
  centreId: '',
  serviceId: '',
  dateFrom: '',
  dateTo: '',
  cityId: '',
  regionId: '',
  gender: '',
  createdBy: '',
};

export type LeadFilterLookups = {
  centres: LookupOption[];
  services: LookupOption[];
  cities: LookupOption[];
  regions: LookupOption[];
  users: LookupOption[];
};

type Props = {
  filters: LeadFilters;
  onChange: (next: LeadFilters) => void;
  lookups: LeadFilterLookups;
  /* Status is a top-level filter (not one of the generic secondary ones)
     because it's owned by page-level URL state and has a short curated list
     of options. We render it as the first primary pill for layout parity
     with Centre/Service. Pass empty statusOptions to hide the pill. */
  statusId: string;
  onStatusChange: (id: string) => void;
  statusOptions: LookupOption[];
};

const GENDER_OPTIONS: LookupOption[] = [
  { id: '1', name: 'Male' },
  { id: '2', name: 'Female' },
];

type SecondaryKey = 'serviceId' | 'createdAt' | 'cityId' | 'regionId' | 'gender' | 'createdBy';

const SECONDARY_META: Record<
  SecondaryKey,
  { label: string; icon: LucideIcon }
> = {
  serviceId: { label: 'Category', icon: Sparkles },
  createdAt: { label: 'Created at', icon: Calendar },
  cityId: { label: 'City', icon: MapPin },
  regionId: { label: 'Region', icon: Map },
  gender: { label: 'Gender', icon: Users },
  createdBy: { label: 'Agent', icon: UserCircle2 },
};

function isSecondaryActive(key: SecondaryKey, f: LeadFilters): boolean {
  switch (key) {
    case 'serviceId':
      return !!f.serviceId;
    case 'createdAt':
      return !!(f.dateFrom || f.dateTo);
    case 'cityId':
      return !!f.cityId;
    case 'regionId':
      return !!f.regionId;
    case 'gender':
      return !!f.gender;
    case 'createdBy':
      return !!f.createdBy;
  }
}

export function LeadFilterShelf({
  filters,
  onChange,
  lookups,
  statusId,
  onStatusChange,
  statusOptions,
}: Props) {
  // Secondary filters visible because the user opted-in via "+ Add filter",
  // or because they're already populated from URL/state. Keep in a Set so
  // order is stable (insertion order = left-to-right visual order).
  const [revealed, setRevealed] = useState<Set<SecondaryKey>>(() => {
    const s = new Set<SecondaryKey>();
    (Object.keys(SECONDARY_META) as SecondaryKey[]).forEach((k) => {
      if (isSecondaryActive(k, filters)) s.add(k);
    });
    return s;
  });

  // When a filter becomes active externally (e.g. URL load), reveal it.
  useEffect(() => {
    setRevealed((prev) => {
      let changed = false;
      const next = new Set(prev);
      (Object.keys(SECONDARY_META) as SecondaryKey[]).forEach((k) => {
        if (isSecondaryActive(k, filters) && !next.has(k)) {
          next.add(k);
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [filters]);

  const set = <K extends keyof LeadFilters>(key: K, value: LeadFilters[K]) =>
    onChange({ ...filters, [key]: value });

  const hideSecondary = (key: SecondaryKey) => {
    // Clearing the values is part of hiding so the table state and the UI
    // stay in sync (no "hidden but still filtering" ghost state).
    const next = { ...filters };
    if (key === 'serviceId') next.serviceId = '';
    else if (key === 'createdAt') {
      next.dateFrom = '';
      next.dateTo = '';
    }
    else if (key === 'cityId') next.cityId = '';
    else if (key === 'regionId') next.regionId = '';
    else if (key === 'gender') next.gender = '';
    else if (key === 'createdBy') next.createdBy = '';
    onChange(next);
    setRevealed((prev) => {
      const n = new Set(prev);
      n.delete(key);
      return n;
    });
  };

  const addSecondary = (key: SecondaryKey) => {
    setRevealed((prev) => new Set(prev).add(key));
  };

  const availableToAdd = (Object.keys(SECONDARY_META) as SecondaryKey[])
    .filter((k) => !revealed.has(k));

  const centreLabel = useMemo(
    () => lookups.centres.find((o) => String(o.id) === filters.centreId)?.name,
    [lookups.centres, filters.centreId],
  );
  const serviceLabel = useMemo(
    () => lookups.services.find((o) => String(o.id) === filters.serviceId)?.name,
    [lookups.services, filters.serviceId],
  );
  const cityLabel = useMemo(
    () => lookups.cities.find((o) => String(o.id) === filters.cityId)?.name,
    [lookups.cities, filters.cityId],
  );
  const regionLabel = useMemo(
    () => lookups.regions.find((o) => String(o.id) === filters.regionId)?.name,
    [lookups.regions, filters.regionId],
  );
  const userLabel = useMemo(
    () => lookups.users.find((o) => String(o.id) === filters.createdBy)?.name,
    [lookups.users, filters.createdBy],
  );
  const genderLabel = useMemo(
    () => GENDER_OPTIONS.find((o) => o.id === filters.gender)?.name,
    [filters.gender],
  );

  const statusLabel = useMemo(
    () => statusOptions.find((o) => String(o.id) === statusId)?.name,
    [statusOptions, statusId],
  );

  const dateLabel = formatDateRangeLabel(filters.dateFrom, filters.dateTo);

  return (
    <>
      {statusOptions.length > 0 && (
        <FilterPill
          icon={Tag}
          label="Status"
          value={statusLabel}
          onClear={() => onStatusChange('')}
          popover={
            <RadioPicker
              title="Status"
              options={statusOptions}
              value={statusId}
              onChange={onStatusChange}
            />
          }
        />
      )}
      <FilterPill
        icon={Building2}
        label="Centre"
        value={centreLabel}
        onClear={() => set('centreId', '')}
        popover={
          <ComboPicker
            title="Centre"
            options={lookups.centres}
            value={filters.centreId}
            onChange={(v) => set('centreId', v)}
          />
        }
      />

      {Array.from(revealed).map((key) => {
        const meta = SECONDARY_META[key];
        if (key === 'createdAt') {
          return (
            <FilterPill
              key={key}
              icon={meta.icon}
              label={meta.label}
              value={dateLabel}
              removable
              onRemove={() => hideSecondary('createdAt')}
              onClear={() => onChange({ ...filters, dateFrom: '', dateTo: '' })}
              popoverWidth="w-[300px]"
              popover={
                <DateRangePicker
                  from={filters.dateFrom}
                  to={filters.dateTo}
                  presets={['today', 'yesterday', 'last7days', 'last30days', 'thismonth', 'lastmonth']}
                  onChange={(from, to) => onChange({ ...filters, dateFrom: from, dateTo: to })}
                />
              }
            />
          );
        }
        if (key === 'serviceId') {
          return (
            <FilterPill
              key={key}
              icon={meta.icon}
              label={meta.label}
              value={serviceLabel}
              removable
              onRemove={() => hideSecondary('serviceId')}
              onClear={() => set('serviceId', '')}
              popover={
                <ComboPicker
                  title="Category"
                  options={lookups.services}
                  value={filters.serviceId}
                  onChange={(v) => set('serviceId', v)}
                />
              }
            />
          );
        }
        if (key === 'gender') {
          return (
            <FilterPill
              key={key}
              icon={meta.icon}
              label={meta.label}
              value={genderLabel}
              removable
              onRemove={() => hideSecondary('gender')}
              onClear={() => set('gender', '')}
              popover={
                <RadioPicker
                  title="Gender"
                  options={GENDER_OPTIONS}
                  value={filters.gender}
                  onChange={(v) => set('gender', v)}
                />
              }
            />
          );
        }
        if (key === 'cityId') {
          return (
            <FilterPill
              key={key}
              icon={meta.icon}
              label={meta.label}
              value={cityLabel}
              removable
              onRemove={() => hideSecondary('cityId')}
              onClear={() => set('cityId', '')}
              popover={
                <ComboPicker
                  title="City"
                  options={lookups.cities}
                  value={filters.cityId}
                  onChange={(v) => set('cityId', v)}
                />
              }
            />
          );
        }
        if (key === 'regionId') {
          return (
            <FilterPill
              key={key}
              icon={meta.icon}
              label={meta.label}
              value={regionLabel}
              removable
              onRemove={() => hideSecondary('regionId')}
              onClear={() => set('regionId', '')}
              popover={
                <ComboPicker
                  title="Region"
                  options={lookups.regions}
                  value={filters.regionId}
                  onChange={(v) => set('regionId', v)}
                />
              }
            />
          );
        }
        // createdBy
        return (
          <FilterPill
            key={key}
            icon={meta.icon}
            label={meta.label}
            value={userLabel}
            removable
            onRemove={() => hideSecondary('createdBy')}
            onClear={() => set('createdBy', '')}
            popover={
              <ComboPicker
                title="Agent"
                options={lookups.users}
                value={filters.createdBy}
                onChange={(v) => set('createdBy', v)}
              />
            }
          />
        );
      })}

      {availableToAdd.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-dashed border-hairline px-2.5 text-[12.5px] font-medium text-fg-subtle transition-colors hover:border-fg-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            >
              <Plus className="size-3.5" /> Add filter
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-[180px]">
            {availableToAdd.map((k) => {
              const { label, icon: Icon } = SECONDARY_META[k];
              return (
                <DropdownMenuItem key={k} onSelect={() => addSecondary(k)}>
                  <Icon className="size-3.5 text-fg-subtle" /> {label}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  );
}

