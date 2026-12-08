/**
 * Column-wise filtering shared by the dashboard tables (bhaveshTask.md, 08-Dec).
 *
 * Every filter value is a plain string, so one `Record<string, string>` holds
 * a whole table's filters and "is this filter active?" is just "is the string
 * non-empty?" — the same contract the older text/select/≥ filters already use
 * (components/ui/ColumnFilter.tsx), so the new kinds mix freely with them.
 *
 * Range kinds pack their two ends into that one string as `min~max` (either
 * end may be blank). An empty range is stored as '' rather than '~', so it
 * never counts as an active filter.
 *
 * Filtering is purely presentational: it returns a new array and never
 * mutates the rows it was given.
 */

/** What a column filters on, and how. `value` reads the cell's raw value. */
export type ColumnFilterSpec<T> =
  /** Case-insensitive "contains" search — names, identifiers, free text. */
  | { kind: 'text'; value: (row: T) => string | null | undefined; placeholder?: string }
  /**
   * Exact match from a dropdown — statuses, priorities, categories. Options
   * default to the distinct values present in the rows; pass `options` for a
   * fixed list in a meaningful order.
   */
  | {
      kind: 'select';
      value: (row: T) => string | null | undefined;
      options?: readonly string[];
      /** Label for rows with no value, offered as its own option. */
      blankLabel?: string;
    }
  /** Numeric min–max (both inclusive) — amounts, percentages, counts. */
  | { kind: 'range'; value: (row: T) => number | null | undefined; unit?: string }
  /** Calendar from–to (both inclusive) on a YYYY-MM-DD (or ISO timestamp) value. */
  | { kind: 'dateRange'; value: (row: T) => string | null | undefined };

export type ColumnFilterValues = Record<string, string>;

const RANGE_SEPARATOR = '~';

/** Packs a range's two ends into one filter string ('' when both are blank). */
export function encodeRange(min: string, max: string): string {
  const lo = min.trim();
  const hi = max.trim();
  return lo === '' && hi === '' ? '' : `${lo}${RANGE_SEPARATOR}${hi}`;
}

/** The two ends of a packed range string. Tolerates '' and a bare value. */
export function decodeRange(value: string | null | undefined): { min: string; max: string } {
  if (!value) return { min: '', max: '' };
  const at = value.indexOf(RANGE_SEPARATOR);
  if (at === -1) return { min: value.trim(), max: '' };
  return { min: value.slice(0, at).trim(), max: value.slice(at + 1).trim() };
}

/** True when a filter string holds an active filter. */
export function isFilterActive(value: string | null | undefined): boolean {
  return Boolean(value && value.trim() !== '' && value.trim() !== RANGE_SEPARATOR);
}

/** Number of active filters in a table's filter record. */
export function countActiveFilters(values: ColumnFilterValues): number {
  return Object.values(values).filter(isFilterActive).length;
}

function finiteOrNull(text: string): number | null {
  if (text === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

/**
 * Numeric range test. A blank or non-numeric end is ignored; when either end
 * is set, rows with no value are excluded (an unknown amount can't be shown
 * to fall inside a range). Min above max is read as the range between them.
 */
export function rangeMatches(filterValue: string, cellValue: number | null | undefined): boolean {
  const { min, max } = decodeRange(filterValue);
  let lo = finiteOrNull(min);
  let hi = finiteOrNull(max);
  if (lo === null && hi === null) return true;
  if (cellValue === null || cellValue === undefined || Number.isNaN(cellValue)) return false;
  if (lo !== null && hi !== null && lo > hi) [lo, hi] = [hi, lo];
  if (lo !== null && cellValue < lo) return false;
  if (hi !== null && cellValue > hi) return false;
  return true;
}

const DAY = /^\d{4}-\d{2}-\d{2}/;
const BARE_DAY = /^\d{4}-\d{2}-\d{2}$/;

const pad2 = (n: number): string => String(n).padStart(2, '0');

/**
 * The calendar day (YYYY-MM-DD) of a value, else null.
 *
 * A bare date is already a calendar day. A timestamp (Last Login, Last
 * Updated) is an instant, so it takes the local day — the same day
 * formatDate shows in the cell — rather than its UTC prefix, which can be a
 * day out in IST.
 */
export function calendarDayOf(value: string | null | undefined): string | null {
  if (!value) return null;
  const text = value.trim();
  if (BARE_DAY.test(text)) return text;
  if (!DAY.test(text)) return null;
  const instant = new Date(text);
  if (Number.isNaN(instant.getTime())) return DAY.exec(text)![0];
  return `${instant.getFullYear()}-${pad2(instant.getMonth() + 1)}-${pad2(instant.getDate())}`;
}

/**
 * Date range test on calendar days (YYYY-MM-DD compares correctly as text,
 * and comparing days avoids any timezone shift). Both ends are inclusive;
 * rows without a date are excluded once either end is set.
 */
export function dateRangeMatches(filterValue: string, cellValue: string | null | undefined): boolean {
  const { min, max } = decodeRange(filterValue);
  let from = calendarDayOf(min);
  let to = calendarDayOf(max);
  if (from === null && to === null) return true;
  const day = calendarDayOf(cellValue);
  if (day === null) return false;
  if (from !== null && to !== null && from > to) [from, to] = [to, from];
  if (from !== null && day < from) return false;
  if (to !== null && day > to) return false;
  return true;
}

/** Case-insensitive substring match; empty filter always passes. */
export function textFilterMatches(filterValue: string, cellValue: string | null | undefined): boolean {
  const term = filterValue.trim().toLowerCase();
  if (!term) return true;
  return (cellValue ?? '').toLowerCase().includes(term);
}

/** Exact match for a dropdown; blank cells match the spec's blank label. */
export function selectFilterMatches(
  filterValue: string,
  cellValue: string | null | undefined,
  blankLabel?: string,
): boolean {
  if (!filterValue) return true;
  const cell = cellValue === null || cellValue === undefined || cellValue === '' ? (blankLabel ?? '') : cellValue;
  return cell === filterValue;
}

/** Does `row` pass the filter `filterValue` under `spec`? */
export function matchesColumnFilter<T>(spec: ColumnFilterSpec<T>, filterValue: string, row: T): boolean {
  if (!isFilterActive(filterValue)) return true;
  switch (spec.kind) {
    case 'text':
      return textFilterMatches(filterValue, spec.value(row));
    case 'select':
      return selectFilterMatches(filterValue, spec.value(row), spec.blankLabel);
    case 'range':
      return rangeMatches(filterValue, spec.value(row));
    case 'dateRange':
      return dateRangeMatches(filterValue, spec.value(row));
  }
}

/**
 * Rows passing EVERY active filter (AND across columns). `specs` maps a
 * column key to its spec; filter keys with no spec are ignored, so a filter
 * left behind by a column that has since been hidden can't hide rows.
 */
export function applyColumnFilters<T>(
  rows: readonly T[],
  specs: Readonly<Record<string, ColumnFilterSpec<T> | undefined>>,
  values: ColumnFilterValues,
): T[] {
  const active = Object.entries(values).filter(([key, v]) => isFilterActive(v) && specs[key]);
  if (active.length === 0) return rows as T[];
  return rows.filter((row) => active.every(([key, v]) => matchesColumnFilter(specs[key]!, v, row)));
}

/**
 * Dropdown options for a select spec: its fixed list, or else the distinct
 * values present in `rows` (sorted, number-aware), plus the blank label
 * when some rows have no value.
 */
export function selectOptionsFor<T>(spec: Extract<ColumnFilterSpec<T>, { kind: 'select' }>, rows: readonly T[]): string[] {
  if (spec.options) return [...spec.options];
  const values = new Set<string>();
  let hasBlank = false;
  for (const row of rows) {
    const v = spec.value(row);
    if (v === null || v === undefined || v === '') hasBlank = true;
    else values.add(v);
  }
  const sorted = [...values].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  return hasBlank && spec.blankLabel ? [...sorted, spec.blankLabel] : sorted;
}
