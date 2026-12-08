/**
 * Column sorting shared by the dashboard tables (Sector / Schemes drill-ins,
 * Projects, CoS/EoT, Management Action, Pre-Tender and Tender dashboards).
 *
 * Sorting is purely presentational: it always returns a NEW array (or the
 * input untouched when no sort is active) and never mutates the rows it was
 * given, so the fetched/cached data and its original order are preserved.
 */

export type SortDirection = 'asc' | 'desc';

export interface SortState<K extends string = string> {
  key: K;
  dir: SortDirection;
}

/** A cell's sortable value. Blank values (see `isBlankSortValue`) sort last. */
export type SortValue = string | number | null | undefined;

/**
 * The three-state cycle behind every sort icon (bhaveshTask.md, 08-Dec):
 *   default → descending → ascending → default → …
 * First click = descending (largest amount, latest date, highest priority
 * first), second = ascending, third = back to the table's own order.
 * Clicking a different column starts that column at descending.
 */
export function nextSortState<K extends string>(
  current: SortState<K> | null,
  key: K,
): SortState<K> | null {
  if (!current || current.key !== key) return { key, dir: 'desc' };
  if (current.dir === 'desc') return { key, dir: 'asc' };
  return null;
}

/** null, undefined, NaN and empty/whitespace strings count as "no value". */
export function isBlankSortValue(value: SortValue): value is null | undefined {
  if (value === null || value === undefined) return true;
  if (typeof value === 'number') return Number.isNaN(value);
  return value.trim() === '';
}

/**
 * Compares two cell values for `dir`. Numbers compare numerically (so 9 < 10,
 * and percentages/crore amounts by their real value); text compares
 * case-insensitively with numeric awareness ("Phase 2" < "Phase 10").
 * Blank values always go to the bottom, in BOTH directions, so flipping the
 * direction never floods the top of the table with empty rows.
 */
export function compareSortValues(a: SortValue, b: SortValue, dir: SortDirection): number {
  const aBlank = isBlankSortValue(a);
  const bBlank = isBlankSortValue(b);
  if (aBlank && bBlank) return 0;
  if (aBlank) return 1;
  if (bBlank) return -1;
  const result =
    typeof a === 'number' && typeof b === 'number'
      ? a - b
      : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
  return dir === 'asc' ? result : -result;
}

/**
 * Returns `rows` ordered by `sort`, or `rows` itself (same reference, original
 * order) when `sort` is null. Stable: rows with equal values keep their
 * original relative order. Each value is computed once per row, which keeps
 * derived values (delay days, progress ratios) cheap to sort on.
 */
export function sortRows<T, K extends string>(
  rows: readonly T[],
  sort: SortState<K> | null,
  getValue: (row: T, key: K) => SortValue,
): T[] {
  if (!sort) return rows as T[];
  return rows
    .map((row, index) => ({ row, index, value: getValue(row, sort.key) }))
    .sort((x, y) => compareSortValues(x.value, y.value, sort.dir) || x.index - y.index)
    .map((entry) => entry.row);
}

/**
 * Turns a text value into its position in a predefined order, for columns
 * whose values have a meaningful order that is not alphabetical. Values
 * outside the order (and blanks) become null, so they sort last.
 */
export function rankIn(order: readonly string[], value: string | null | undefined): number | null {
  if (!value) return null;
  const index = order.indexOf(value);
  return index === -1 ? null : index;
}

/**
 * Execution Status order: the same order every Status dropdown in the app
 * lists them in (DrillTable, Projects, Tender Dashboard), so sorted rows read
 * in the order users already know.
 */
export const STATUS_SORT_ORDER = ['Not Started', 'In Progress', 'Completed', 'On Hold', 'Delayed'] as const;

/**
 * Priority order, lowest to highest: ascending puts Low first, descending puts
 * High first. "N/A" (no priority assigned) is deliberately absent, so it
 * sorts with the blanks at the bottom in both directions.
 */
export const PRIORITY_SORT_ORDER = ['Low', 'Medium', 'High'] as const;

/** Value for a header's `aria-sort` attribute. */
export function ariaSortOf(direction: SortDirection | null): 'ascending' | 'descending' | 'none' {
  return direction === 'asc' ? 'ascending' : direction === 'desc' ? 'descending' : 'none';
}
