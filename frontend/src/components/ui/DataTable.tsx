import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useTableSort } from '../../hooks/useTableSort';
import { applyColumnFilters, type ColumnFilterSpec } from '../../lib/columnFilters';
import { ariaSortOf, sortRows, type SortValue } from '../../lib/tableSort';
import { cn } from '../../lib/utils';
import { ColumnFilterControl } from './ColumnFilter';
import { SortableHeading } from './SortableHeading';

/**
 * One column of a DataTable. A column with `sortValue` gets the shared
 * three-state sort icon; one with `filter` gets the matching header filter.
 */
export interface DataColumn<T> {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  minWidth?: number;
  /** `index` is the row's position in the displayed (filtered + sorted) order. */
  render: (row: T, index: number) => ReactNode;
  sortValue?: (row: T) => SortValue;
  filter?: ColumnFilterSpec<T>;
  /** Extra classes for this column's cells. */
  cellClassName?: string;
  /** Inline style for a cell (e.g. a per-row colour). */
  cellStyle?: (row: T) => CSSProperties | undefined;
}

const ALIGN = { left: 'text-left', right: 'text-right', center: 'text-center' } as const;

/**
 * A table with column-wise filters and three-state sorting on every column
 * that declares them (bhaveshTask.md, 08-Dec). Filtering runs first, then
 * sorting, both on the rows given — the caller's array and its order (the
 * "default order" a third sort click returns to) are never changed.
 *
 * Styling is passed in, so each module keeps its own look: the Funds tables
 * pass their `thClass`, for example.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  rowTitle,
  selectedKey,
  footer,
  emptyMessage = 'No records.',
  noMatchMessage = 'No records match the current column filters.',
  thClassName = 'whitespace-nowrap border-b border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-[10.5px] font-bold uppercase tracking-wider text-[#6B7280]',
  tdClassName = 'px-3 py-2 text-[#111827]',
  tableClassName = 'w-full border-collapse text-[12.5px]',
  stickyHeader = false,
  scrollClassName = 'overflow-x-auto',
  testId,
  scrollTestId,
}: {
  columns: ReadonlyArray<DataColumn<T>>;
  rows: readonly T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  rowTitle?: string;
  selectedKey?: string | null;
  /** Rows pinned below the data (e.g. a TOTAL line); receives the displayed rows. */
  footer?: (visibleRows: T[]) => ReactNode;
  emptyMessage?: string;
  noMatchMessage?: string;
  thClassName?: string;
  tdClassName?: string;
  tableClassName?: string;
  stickyHeader?: boolean;
  /**
   * Classes for the box the table scrolls in. A sticky header sticks to this
   * box, so a height-capped table passes e.g. 'max-h-[340px] overflow-auto'.
   */
  scrollClassName?: string;
  testId?: string;
  /** Test id for the scrolling box itself (the element whose scrollTop moves). */
  scrollTestId?: string;
}): JSX.Element {
  const { values, setFilter, clearFilters, activeCount } = useColumnFilters();
  const { sort, toggleSort, directionOf } = useTableSort<string>();

  const specs = useMemo(
    () => Object.fromEntries(columns.map((c) => [c.key, c.filter])) as Record<string, ColumnFilterSpec<T> | undefined>,
    [columns],
  );
  const filtered = useMemo(() => applyColumnFilters(rows, specs, values), [rows, specs, values]);
  const displayed = useMemo(() => {
    const col = sort ? columns.find((c) => c.key === sort.key) : undefined;
    if (!col?.sortValue) return filtered;
    const valueOf = col.sortValue;
    return sortRows(filtered, sort, (row) => valueOf(row));
  }, [filtered, sort, columns]);

  return (
    <div data-testid={testId}>
      {activeCount > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F3F4F6] bg-[#F9FAFB] px-3 py-1.5 text-[11px] text-[#6B7280]">
          <span>
            {filtered.length} of {rows.length} row{rows.length === 1 ? '' : 's'} match {activeCount} column filter
            {activeCount === 1 ? '' : 's'}
          </span>
          <button type="button" onClick={clearFilters} className="text-[11px] font-semibold text-[#1D4ED8] hover:underline">
            Clear column filters ({activeCount})
          </button>
        </div>
      ) : null}
      <div className={scrollClassName} data-testid={scrollTestId}>
        <table className={tableClassName}>
          <thead>
            <tr>
              {columns.map((c) => {
                const dir = c.sortValue ? directionOf(c.key) : null;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    className={cn(thClassName, 'align-top', ALIGN[c.align ?? 'left'], stickyHeader && 'sticky top-0 z-[1]')}
                    style={c.minWidth ? { minWidth: c.minWidth } : undefined}
                    aria-sort={c.sortValue ? ariaSortOf(dir) : undefined}
                  >
                    <div>
                      {c.sortValue ? (
                        <SortableHeading label={c.label} direction={dir} onToggle={() => toggleSort(c.key)} className="uppercase" />
                      ) : (
                        c.label
                      )}
                    </div>
                    {c.filter ? (
                      <ColumnFilterControl
                        spec={c.filter}
                        value={values[c.key] ?? ''}
                        onChange={(v) => setFilter(c.key, v)}
                        rows={rows}
                        align={c.align ?? 'left'}
                      />
                    ) : null}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {displayed.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="p-6 text-center text-[12.5px] text-[#9CA3AF]">
                  {rows.length === 0 ? emptyMessage : noMatchMessage}
                </td>
              </tr>
            ) : (
              displayed.map((row, i) => {
                const key = rowKey(row);
                const selected = selectedKey !== undefined && selectedKey !== null && key === selectedKey;
                return (
                  <tr
                    key={key}
                    {...(onRowClick
                      ? {
                          onClick: () => onRowClick(row),
                          onKeyDown: (e: React.KeyboardEvent) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onRowClick(row);
                            }
                          },
                          tabIndex: 0,
                          ...(rowTitle ? { title: rowTitle } : {}),
                        }
                      : {})}
                    aria-selected={selectedKey !== undefined ? selected : undefined}
                    className={cn(
                      'border-b border-[#F3F4F6]',
                      onRowClick && 'cursor-pointer hover:bg-[#EFF6FF] focus-visible:bg-[#EFF6FF] focus-visible:outline-none',
                    )}
                    style={{ background: selected ? '#EFF6FF' : i % 2 ? '#FAFAFA' : 'white' }}
                  >
                    {columns.map((c) => (
                      <td
                        key={c.key}
                        className={cn(tdClassName, ALIGN[c.align ?? 'left'], c.align === 'right' && 'tabular-nums', c.cellClassName)}
                        style={c.cellStyle?.(row)}
                      >
                        {c.render(row, i)}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
            {footer && displayed.length > 0 ? footer(displayed) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
