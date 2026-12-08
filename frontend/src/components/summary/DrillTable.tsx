import { useMemo, useState } from 'react';
import { useListProjectsQuery } from '../../app/api/projectsApi';
import { ColumnFilterControl } from '../ui/ColumnFilter';
import { ColumnsButton, ExportButton, useColumnVisibility, type ToolbarColumn } from '../ui/TableToolbar';
import { useTableExport, type ExportColumn, type ExportFormat } from '../../lib/tableExport';
import { PriorityBadge } from '../projects/PriorityBadge';
import { ProgressBar } from '../projects/ProgressBar';
import { ProjectProfileModal } from '../projects/ProjectProfileModal';
import { StatusBadge } from '../projects/StatusBadge';
import { Skeleton } from '../ui/skeleton';
import { SortableHeading } from '../ui/SortableHeading';
import { cn } from '../../lib/utils';
import { formatPercent } from '../../lib/formatters';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useTableSort } from '../../hooks/useTableSort';
import { applyColumnFilters, type ColumnFilterSpec } from '../../lib/columnFilters';
import {
  ariaSortOf,
  PRIORITY_SORT_ORDER,
  rankIn,
  sortRows,
  STATUS_SORT_ORDER,
  type SortValue,
} from '../../lib/tableSort';
import type { ProjectListItem } from '../../types/api';

interface Props {
  /** Scoping filters — any combination may be set; all combine with AND. */
  schemeId?: number;
  sectorId?: number;
  divisionId?: number;
  /** Region roll-up (North/South Bihar) — the backend expands it to the
   *  region's divisions, so it combines with the other filters. */
  regionId?: number;
  /** Execution status (e.g. 'Completed', 'Delayed') — used by the
   *  clickable portfolio-metric blocks on Divisions/Schemes/etc. */
  status?: string;
  labelOfContext: string;
  onClose: () => void;
}

const STATUS_OPTIONS = ['Not Started', 'In Progress', 'Completed', 'On Hold', 'Delayed'] as const;
const PRIORITY_OPTIONS = ['High', 'Medium', 'Low', 'N/A'] as const;

// Task 8 — Customizable Fields / Download. One shared column-visibility
// preference across every drill-in (Sectors/Schemes/Divisions all show the
// same project-register slice), matching the Projects page's persisted
// ⚙ Columns picker.
const DRILL_COLUMNS: ToolbarColumn[] = [
  { key: 'sno', label: '#' },
  { key: 'project', label: 'Project' },
  { key: 'city', label: 'City' },
  { key: 'contractor', label: 'Contractor' },
  { key: 'status', label: 'Status' },
  { key: 'priority', label: 'Priority' },
  { key: 'physicalPct', label: 'Physical %' },
  { key: 'financialPct', label: 'Financial %' },
];
const DRILL_STORAGE_KEY = 'buidco.drillTable.columns.v1';

/**
 * Every data column filters and sorts (bhaveshTask.md §5, 08-Dec): text
 * search on the names, dropdowns on Status / Priority, a min–max range on the
 * two percentages. Status and Priority sort in their logical order, not
 * alphabetically; the percentages sort on the values their bars draw. The
 * `#` column is a row counter, so it has neither.
 */
interface DrillColumn {
  key: string;
  label: string;
  filter?: ColumnFilterSpec<ProjectListItem>;
  sortValue?: (p: ProjectListItem) => SortValue;
  cellClassName: string;
  render: (p: ProjectListItem, index: number) => React.ReactNode;
}

const DRILL_COLUMN_DEFS: DrillColumn[] = [
  { key: 'sno', label: '#', cellClassName: 'text-[#9CA3AF]', render: (_p, i) => i + 1 },
  {
    key: 'project',
    label: 'Project',
    filter: { kind: 'text', value: (p) => p.projectName },
    sortValue: (p) => p.projectName,
    cellClassName: 'font-semibold text-[#1D4ED8]',
    render: (p) => p.projectName,
  },
  {
    key: 'city',
    label: 'City',
    filter: { kind: 'text', value: (p) => p.city },
    sortValue: (p) => p.city,
    cellClassName: 'text-[#374151]',
    render: (p) => p.city ?? '—',
  },
  {
    key: 'contractor',
    label: 'Contractor',
    filter: { kind: 'text', value: (p) => p.contractor },
    sortValue: (p) => p.contractor,
    cellClassName: 'text-[#374151]',
    render: (p) => p.contractor ?? '—',
  },
  {
    key: 'status',
    label: 'Status',
    filter: { kind: 'select', value: (p) => p.status, options: STATUS_OPTIONS },
    sortValue: (p) => rankIn(STATUS_SORT_ORDER, p.status),
    cellClassName: '',
    render: (p) => <StatusBadge status={p.status} />,
  },
  {
    key: 'priority',
    label: 'Priority',
    filter: { kind: 'select', value: (p) => p.priority, options: PRIORITY_OPTIONS, blankLabel: 'N/A' },
    sortValue: (p) => rankIn(PRIORITY_SORT_ORDER, p.priority),
    cellClassName: '',
    render: (p) => <PriorityBadge priority={p.priority} />,
  },
  {
    key: 'physicalPct',
    label: 'Physical %',
    filter: { kind: 'range', value: (p) => p.effectivePhysicalPct, unit: '%' },
    sortValue: (p) => p.effectivePhysicalPct,
    cellClassName: '',
    render: (p) => <ProgressBar value={p.effectivePhysicalPct} color="#3B82F6" />,
  },
  {
    key: 'financialPct',
    label: 'Financial %',
    filter: { kind: 'range', value: (p) => p.financialProgressPct, unit: '%' },
    sortValue: (p) => p.financialProgressPct,
    cellClassName: '',
    render: (p) => <ProgressBar value={p.financialProgressPct} color="#22C55E" />,
  },
];

const EXPORT_COLUMNS: ExportColumn<ProjectListItem>[] = [
  { key: 'sno', label: '#', align: 'right', exportValue: (_r, i) => i + 1 },
  { key: 'project', label: 'Project', exportValue: (r) => r.projectName || '—' },
  { key: 'city', label: 'City', exportValue: (r) => r.city ?? '—' },
  { key: 'contractor', label: 'Contractor', exportValue: (r) => r.contractor ?? '—' },
  { key: 'status', label: 'Status', exportValue: (r) => r.status ?? '—' },
  { key: 'priority', label: 'Priority', exportValue: (r) => r.priority ?? '—' },
  { key: 'physicalPct', label: 'Physical %', align: 'right', exportValue: (r) => formatPercent(r.effectivePhysicalPct) },
  { key: 'financialPct', label: 'Financial %', align: 'right', exportValue: (r) => formatPercent(r.financialProgressPct) },
];

export function DrillTable({
  schemeId,
  sectorId,
  divisionId,
  regionId,
  status,
  labelOfContext,
  onClose,
}: Props): JSX.Element {
  const args = {
    limit: 100,
    ...(schemeId ? { schemeId } : {}),
    ...(sectorId ? { sectorId } : {}),
    ...(divisionId ? { divisionId } : {}),
    ...(regionId ? { regionId } : {}),
    ...(status ? { status } : {}),
  };
  const { data, isLoading } = useListProjectsQuery(args);
  const items = useMemo(() => data?.items ?? [], [data?.items]);
  const [modalProjectId, setModalProjectId] = useState<string | null>(null);

  const { visibility, isVisible, toggle, showAll, hideAll } = useColumnVisibility(DRILL_STORAGE_KEY, DRILL_COLUMNS);
  const { exporting, error: exportError, run } = useTableExport<ProjectListItem>();
  const visibleColumns = DRILL_COLUMN_DEFS.filter((c) => isVisible(c.key));

  // Table Column Filter: each column narrows independently, combined with
  // AND, applied client-side on top of the server-scoped set. A hidden
  // column's filter is ignored, so it can't hide rows invisibly.
  const { values: colFilters, setFilter, clearFilters, activeCount } = useColumnFilters();
  const filterSpecs = useMemo(
    () => Object.fromEntries(visibleColumns.map((c) => [c.key, c.filter])),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- visibleColumns derives from `visibility`
    [visibility],
  );
  const filteredItems = useMemo(
    () => applyColumnFilters(items, filterSpecs, colFilters),
    [items, filterSpecs, colFilters],
  );

  // Sorting is layered on top of the column filters: it re-orders whatever
  // they let through and never touches the fetched data itself.
  const { sort, toggleSort, directionOf } = useTableSort<string>();
  const sortedItems = useMemo(() => {
    const valueOf = sort ? DRILL_COLUMN_DEFS.find((c) => c.key === sort.key)?.sortValue : undefined;
    return valueOf ? sortRows(filteredItems, sort, (p) => valueOf(p)) : filteredItems;
  }, [filteredItems, sort]);

  const runExport = (format: ExportFormat): void => {
    void run(
      format,
      EXPORT_COLUMNS.filter((c) => isVisible(c.key)),
      sortedItems,
      { title: `BUIDCO - ${labelOfContext}`, sheetName: 'Projects', fileNamePrefix: 'Projects' },
    );
  };

  return (
    <>
      <div className="overflow-hidden rounded-lg border border-[#E5E7EB] bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] bg-[#F9FAFB] px-4 py-2">
          <div className="text-[13px] font-bold text-[#111827]">
            {labelOfContext}
            <span className="ml-2 text-[12px] font-normal text-[#6B7280]">
              — {filteredItems.length} of {items.length} project{items.length !== 1 ? 's' : ''}
              {data?.nextCursor ? ' (showing first page)' : ''} · click any row to open profile
            </span>
            {exportError ? <span className="ml-2 text-[12px] font-normal text-[#B91C1C]">{exportError}</span> : null}
          </div>
          <div className="flex items-center gap-2">
            {activeCount > 0 ? (
              <button
                type="button"
                onClick={clearFilters}
                className="text-[11px] font-semibold text-[#B91C1C] hover:underline"
              >
                Clear column filters
              </button>
            ) : null}
            <ColumnsButton
              columns={DRILL_COLUMNS}
              visibility={visibility}
              onToggle={toggle}
              onShowAll={showAll}
              onHideAll={hideAll}
            />
            <ExportButton onExport={runExport} exporting={exporting} />
            <button
              type="button"
              onClick={onClose}
              className="text-[18px] leading-none text-[#9CA3AF] hover:text-[#B91C1C]"
              aria-label="Close drill-in"
            >
              ×
            </button>
          </div>
        </div>
        {isLoading ? (
          <div className="p-4">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : items.length === 0 ? (
          <div className="p-6 text-center text-[12.5px] text-[#6B7280]">
            No projects in this bucket yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[840px] border-collapse text-[12.5px]">
              <thead>
                <tr className="bg-[#F9FAFB] text-[10.5px] font-bold uppercase tracking-wider text-[#6B7280]">
                  {visibleColumns.map((c) => {
                    const dir = c.sortValue ? directionOf(c.key) : null;
                    return (
                      <th
                        key={c.key}
                        className="px-3 py-2 text-left align-top"
                        aria-sort={c.sortValue ? ariaSortOf(dir) : undefined}
                      >
                        <div>
                          {c.sortValue ? (
                            <SortableHeading
                              label={c.label}
                              direction={dir}
                              onToggle={() => toggleSort(c.key)}
                              className="uppercase"
                            />
                          ) : (
                            c.label
                          )}
                        </div>
                        {c.filter ? (
                          <ColumnFilterControl
                            spec={c.filter}
                            value={colFilters[c.key] ?? ''}
                            onChange={(v) => setFilter(c.key, v)}
                            rows={items}
                          />
                        ) : null}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {sortedItems.length === 0 ? (
                  <tr>
                    <td colSpan={Math.max(visibleColumns.length, 1)} className="px-3 py-6 text-center text-[#6B7280]">
                      No projects match the current column filters.
                    </td>
                  </tr>
                ) : (
                  sortedItems.map((p, idx) => (
                    <tr
                      key={p.projectId}
                      role="button"
                      tabIndex={0}
                      onClick={() => setModalProjectId(p.projectId)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setModalProjectId(p.projectId);
                        }
                      }}
                      className={cn(
                        'cursor-pointer border-b border-[#F3F4F6] hover:bg-[#F0F7FF] focus:bg-[#EFF6FF] focus:outline-none',
                        idx % 2 === 1 && 'bg-[#FAFAFA]',
                      )}
                    >
                      {visibleColumns.map((c) => (
                        <td key={c.key} className={cn('px-3 py-2', c.cellClassName)}>
                          {c.render(p, idx)}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ProjectProfileModal
        projectId={modalProjectId}
        onClose={() => setModalProjectId(null)}
      />
    </>
  );
}
