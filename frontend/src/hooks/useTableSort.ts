import { useCallback, useState } from 'react';
import { nextSortState, type SortDirection, type SortState } from '../lib/tableSort';

/**
 * Per-table sort state for the three-state sort icons (see lib/tableSort.ts).
 * State lives in the component that calls this hook, so every table (and
 * every module) sorts independently and nothing is persisted.
 */
export function useTableSort<K extends string>(
  initial: SortState<K> | null = null,
): {
  sort: SortState<K> | null;
  setSort: React.Dispatch<React.SetStateAction<SortState<K> | null>>;
  /** Advances `key` through default → descending → ascending → default. */
  toggleSort: (key: K) => void;
  /** The column's current direction, or null when it is not the sorted column. */
  directionOf: (key: K) => SortDirection | null;
  resetSort: () => void;
} {
  const [sort, setSort] = useState<SortState<K> | null>(initial);
  const toggleSort = useCallback((key: K) => setSort((current) => nextSortState(current, key)), []);
  const resetSort = useCallback(() => setSort(null), []);
  const directionOf = (key: K): SortDirection | null => (sort?.key === key ? sort.dir : null);
  return { sort, setSort, toggleSort, directionOf, resetSort };
}
