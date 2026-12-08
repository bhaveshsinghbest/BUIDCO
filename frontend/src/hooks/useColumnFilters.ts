import { useCallback, useState } from 'react';
import { countActiveFilters, type ColumnFilterValues } from '../lib/columnFilters';

/**
 * Per-table column-filter state (see lib/columnFilters.ts). State lives in
 * the component that calls this hook, so every table filters independently
 * and nothing is persisted.
 */
export function useColumnFilters(): {
  values: ColumnFilterValues;
  setFilter: (key: string, value: string) => void;
  clearFilters: () => void;
  activeCount: number;
} {
  const [values, setValues] = useState<ColumnFilterValues>({});
  const setFilter = useCallback(
    (key: string, value: string) => setValues((prev) => ({ ...prev, [key]: value })),
    [],
  );
  const clearFilters = useCallback(() => setValues({}), []);
  return { values, setFilter, clearFilters, activeCount: countActiveFilters(values) };
}
