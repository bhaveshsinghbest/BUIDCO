import { useCallback, useEffect, useState } from 'react';
import { useGetLookupsQuery } from '../app/api/lookupsApi';
import {
  useLazyListProjectsQuery,
  useListProjectsQuery,
  type ListProjectsQuery,
} from '../app/api/projectsApi';
import { ProjectsFilterBar } from '../components/projects/ProjectsFilterBar';
import { ProjectsTable } from '../components/projects/ProjectsTable';
import { Button } from '../components/ui/button';
import { Pager } from '../components/ui/Pager';
import { Skeleton } from '../components/ui/skeleton';
import { useProjectFilters } from '../hooks/useProjectFilters';
import { clampPage, pageStartOffset } from '../lib/pagination';
import type { ProjectListItem } from '../types/api';

const DEFAULT_PAGE_SIZE = 50;
/** Backend caps `limit` at 100 (Zod schema in projectsService.ts) — used when paging through everything for export. */
const EXPORT_PAGE_SIZE = 100;

/** Everything the server filters on — page position is added separately. */
function buildFilterQuery(f: ReturnType<typeof useProjectFilters>['filters']): ListProjectsQuery {
  const q: ListProjectsQuery = {};
  if (f.search) q.search = f.search;
  if (f.status) q.status = f.status;
  if (f.projectStage) q.projectStage = f.projectStage;
  if (f.contractType) q.contractType = f.contractType;
  if (f.priority) q.priority = f.priority;
  if (f.sectorId) q.sectorId = Number(f.sectorId);
  if (f.divisionId) q.divisionId = Number(f.divisionId);
  if (f.regionId) q.regionId = Number(f.regionId);
  if (f.schemeId) q.schemeId = Number(f.schemeId);
  return q;
}

export function ProjectsPage(): JSX.Element {
  const filterState = useProjectFilters();
  const { filters, activeCount } = filterState;
  // 0-based page index. Serial numbers, the offset sent to the API and the
  // "Showing X–Y" range are all derived from it, so they cannot disagree.
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  // Filters can change from outside the filter bar too (the header's universal
  // search writes the same URL params), so go back to page 1 on any change.
  // Adjusted during render, before the query runs, so no request is ever made
  // for the old page number under the new filters.
  const filterKey = JSON.stringify(filters);
  const [pagedFilterKey, setPagedFilterKey] = useState(filterKey);
  if (pagedFilterKey !== filterKey) {
    setPagedFilterKey(filterKey);
    setPage(0);
  }

  const query = useListProjectsQuery({
    ...buildFilterQuery(filters),
    limit: pageSize,
    offset: pageStartOffset(page, pageSize),
  });

  const lookups = useGetLookupsQuery();
  const [triggerListProjects] = useLazyListProjectsQuery();

  const items = query.data?.items ?? [];
  const total = query.data?.total ?? items.length;

  // The result set can shrink under the user (a project deleted, or another
  // session removing the last row of the last page). Step back to the last
  // real page instead of showing an empty one.
  useEffect(() => {
    if (!query.data) return;
    const clamped = clampPage(page, query.data.total ?? 0, pageSize);
    if (clamped !== page) setPage(clamped);
  }, [query.data, page, pageSize]);

  // Export needs every project matching the current filters, not just the
  // current page — loop through cursors at the backend's max page size.
  const fetchAllProjects = useCallback(async (): Promise<ProjectListItem[]> => {
    const all: ProjectListItem[] = [];
    let nextCursor: string | undefined;
    for (;;) {
      const result = await triggerListProjects({
        ...buildFilterQuery(filters),
        ...(nextCursor ? { cursor: nextCursor } : {}),
        limit: EXPORT_PAGE_SIZE,
      }).unwrap();
      all.push(...result.items);
      if (!result.nextCursor) break;
      nextCursor = result.nextCursor;
    }
    return all;
  }, [filters, triggerListProjects]);

  return (
    <div className="space-y-4">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#111827]">Projects Register</h1>
          <p className="mt-0.5 text-sm text-[#6B7280]">
            Every project managed by BUIDCO. Sort, filter, or click a row for the detail view.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {query.isFetching ? (
            <span className="text-xs text-[#6B7280]">Loading…</span>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setPage(0);
              void query.refetch();
            }}
          >
            ↻ Refresh
          </Button>
        </div>
      </header>

      <ProjectsFilterBar
        filters={filterState.filters}
        setFilter={(k, v) => {
          filterState.setFilter(k, v);
          setPage(0);
        }}
        clearAll={() => {
          filterState.clearAll();
          setPage(0);
        }}
        activeCount={activeCount}
        totalRows={query.data ? total : undefined}
      />

      {query.isLoading ? (
        <Skeleton className="h-72 w-full" />
      ) : query.error ? (
        <div className="rounded border border-[#FCA5A5] bg-[#FEF2F2] p-3 text-sm text-[#B91C1C]">
          Could not load projects. Try refresh.
        </div>
      ) : (
        <>
          <ProjectsTable
            rows={items}
            lookups={lookups.data}
            isFetching={query.isFetching}
            fetchAllRows={fetchAllProjects}
            startIndex={pageStartOffset(page, pageSize)}
          />
          <Pager
            page={page}
            pageSize={pageSize}
            total={total}
            shown={items.length}
            busy={query.isFetching}
            noun={total === 1 ? 'project' : 'projects'}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(0);
            }}
          />
        </>
      )}
    </div>
  );
}
