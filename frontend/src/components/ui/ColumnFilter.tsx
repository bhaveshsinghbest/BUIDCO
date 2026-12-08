import { nameFromColumn, nameFromColumnAs } from '../../lib/a11y';
import {
  decodeRange,
  encodeRange,
  selectOptionsFor,
  type ColumnFilterSpec,
} from '../../lib/columnFilters';
import { cn } from '../../lib/utils';

const FIELD =
  'h-6 w-full rounded border border-[#D1D5DB] bg-white px-1 text-[10.5px] font-normal normal-case tracking-normal text-[#111827] placeholder:text-[#9CA3AF] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#1E3A5F]';

/** Keeps typing/clicking inside a header filter from reaching a clickable row or sort button. */
const stop = {
  onClick: (e: React.MouseEvent) => e.stopPropagation(),
  onKeyDown: (e: React.KeyboardEvent) => e.stopPropagation(),
};

/**
 * Per-column filter controls embedded directly in a `<th>`, below the
 * column label. Used across every "Table Column Filter" table (Sectors,
 * Schemes, Divisions, Management Action, CoS/EoT, O&M) so each column
 * narrows the table's rows independently, in place of a single shared
 * "Filter" popover button.
 *
 * `stopPropagation` on click/keydown keeps typing/selecting from also
 * triggering a parent `<tr>`'s onClick (several of these tables have
 * clickable rows that open a profile/modal).
 */
export function ColumnFilterText({
  value,
  onChange,
  placeholder = 'Filter…',
  align = 'left',
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  align?: 'left' | 'right';
}): JSX.Element {
  return (
    <input
      ref={nameFromColumn}
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      placeholder={placeholder}
      className={cn(
        'mt-1 h-6 w-full min-w-[64px] rounded border border-[#D1D5DB] bg-white px-1.5',
        'text-[10.5px] font-normal normal-case tracking-normal text-[#111827]',
        'placeholder:text-[#9CA3AF] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#1E3A5F]',
        align === 'right' && 'text-right',
      )}
    />
  );
}

export function ColumnFilterSelect({
  value,
  onChange,
  options,
  allLabel = 'All',
}: {
  value: string;
  onChange: (v: string) => void;
  options: ReadonlyArray<{ value: string; label: string }>;
  allLabel?: string;
}): JSX.Element {
  return (
    <select
      ref={nameFromColumn}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      className="mt-1 h-6 w-full min-w-[74px] rounded border border-[#D1D5DB] bg-white px-1 text-[10.5px] font-normal normal-case tracking-normal text-[#111827] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#1E3A5F]"
    >
      <option value="">{allLabel}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}

/**
 * Numeric min–max filter (amounts, percentages, counts): two small fields
 * side by side. The value is packed as `min~max` (lib/columnFilters.ts).
 */
export function ColumnFilterRange({
  value,
  onChange,
  unit,
  align = 'left',
}: {
  value: string;
  onChange: (v: string) => void;
  /** Shown in the placeholders, e.g. "Cr" → "Min Cr" / "Max Cr". */
  unit?: string;
  align?: 'left' | 'right';
}): JSX.Element {
  const { min, max } = decodeRange(value);
  const suffix = unit ? ` ${unit}` : '';
  return (
    <div className="mt-1 flex min-w-[92px] items-center gap-0.5">
      <input
        ref={nameFromColumnAs('minimum')}
        type="number"
        inputMode="decimal"
        value={min}
        onChange={(e) => onChange(encodeRange(e.target.value, max))}
        {...stop}
        placeholder={`Min${suffix}`}
        className={cn(FIELD, 'min-w-[44px] px-1', align === 'right' && 'text-right')}
      />
      <span aria-hidden className="text-[10px] font-normal text-[#9CA3AF]">–</span>
      <input
        ref={nameFromColumnAs('maximum')}
        type="number"
        inputMode="decimal"
        value={max}
        onChange={(e) => onChange(encodeRange(min, e.target.value))}
        {...stop}
        placeholder={`Max${suffix}`}
        className={cn(FIELD, 'min-w-[44px] px-1', align === 'right' && 'text-right')}
      />
    </div>
  );
}

/**
 * Calendar from–to filter: two date fields, stacked so the column stays
 * narrow. The value is packed as `from~to` (lib/columnFilters.ts).
 */
export function ColumnFilterDateRange({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}): JSX.Element {
  const { min, max } = decodeRange(value);
  return (
    <div className="mt-1 flex min-w-[112px] flex-col gap-0.5">
      <input
        ref={nameFromColumnAs('from date')}
        type="date"
        value={min}
        max={max || undefined}
        onChange={(e) => onChange(encodeRange(e.target.value, max))}
        {...stop}
        title="From date"
        className={FIELD}
      />
      <input
        ref={nameFromColumnAs('to date')}
        type="date"
        value={max}
        min={min || undefined}
        onChange={(e) => onChange(encodeRange(min, e.target.value))}
        {...stop}
        title="To date"
        className={FIELD}
      />
    </div>
  );
}

/**
 * The right control for a column's filter spec (lib/columnFilters.ts) —
 * text box, dropdown, numeric range or date range. `rows` supplies a
 * dropdown's options when the spec has no fixed list.
 */
export function ColumnFilterControl<T>({
  spec,
  value,
  onChange,
  rows,
  align = 'left',
}: {
  spec: ColumnFilterSpec<T>;
  value: string;
  onChange: (v: string) => void;
  rows: readonly T[];
  align?: 'left' | 'right' | 'center';
}): JSX.Element {
  const side = align === 'right' ? 'right' : 'left';
  switch (spec.kind) {
    case 'text':
      return (
        <ColumnFilterText
          value={value}
          onChange={onChange}
          align={side}
          {...(spec.placeholder ? { placeholder: spec.placeholder } : {})}
        />
      );
    case 'select':
      return (
        <ColumnFilterSelect
          value={value}
          onChange={onChange}
          options={selectOptionsFor(spec, rows).map((o) => ({ value: o, label: o }))}
        />
      );
    case 'range':
      return <ColumnFilterRange value={value} onChange={onChange} align={side} {...(spec.unit ? { unit: spec.unit } : {})} />;
    case 'dateRange':
      return <ColumnFilterDateRange value={value} onChange={onChange} />;
  }
}

/** Case-insensitive substring match; empty filter always passes. */
export function textMatches(filterValue: string, cellValue: string | null | undefined): boolean {
  const term = filterValue.trim().toLowerCase();
  if (!term) return true;
  return (cellValue ?? '').toLowerCase().includes(term);
}

/** Exact match against a select-style filter; empty filter always passes. */
export function selectMatches(filterValue: string, cellValue: string | null | undefined): boolean {
  if (!filterValue) return true;
  return cellValue === filterValue;
}

/** "≥ N" numeric filter; empty or non-numeric filter always passes. */
export function minMatches(filterValue: string, cellValue: number | null | undefined): boolean {
  const term = filterValue.trim();
  if (!term) return true;
  const min = Number(term);
  if (!Number.isFinite(min)) return true;
  return (cellValue ?? 0) >= min;
}
