import { useMemo, useState } from 'react';
import { TENDER_ARCHIVE_LABELS } from '../../features/tender/tenderWorkflow';
import { formatDate } from '../../lib/formatters';
import { cn } from '../../lib/utils';
import type { Lookups, ProjectListItem, TenderArchiveType } from '../../types/api';
import { ColumnFilterSelect, ColumnFilterText, selectMatches, textMatches } from '../ui/ColumnFilter';
import { Skeleton } from '../ui/skeleton';

type TypeFilter = 'all' | TenderArchiveType;

const TYPE_FILTERS: Array<{ key: TypeFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'Work Order Issued', label: 'Archived (Work Order Issued)' },
  { key: 'Re-tendered', label: 'Re-tendered' },
];

/** Archive time in Indian Standard Time: who did what is reported with date AND time. */
const archivedAtFmt = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

function formatArchivedAt(value: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : archivedAtFmt.format(d);
}

/**
 * Tender Dashboard → Archived (bhaveshTask.md Tasks 5-6).
 *
 * The historical view of every project that left the active workflow,
 * archived after Work Order Issued or re-tendered. The two are kept visibly
 * apart: a type filter, a distinct badge per row, and separate counts.
 * Rows open the full project record, which is untouched by archiving.
 */
export function ArchivedTab({
  projects,
  loading,
  error,
  lookups,
  onOpenProject,
}: {
  projects: ProjectListItem[];
  loading: boolean;
  error: boolean;
  lookups: Lookups | undefined;
  onOpenProject: (projectId: string) => void;
}): JSX.Element {
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [colFilters, setColFilters] = useState<Record<string, string>>({});
  const setColFilter = (key: string, value: string): void =>
    setColFilters((prev) => ({ ...prev, [key]: value }));
  const activeFilterCount = Object.values(colFilters).filter((v) => v.trim() !== '').length;

  const divisionById = useMemo(
    () => new Map((lookups?.divisions ?? []).map((d) => [d.divisionId, d.divisionName])),
    [lookups],
  );
  const schemeById = useMemo(
    () => new Map((lookups?.schemes ?? []).map((s) => [s.schemeId, s.schemeName])),
    [lookups],
  );
  const divisionOptions = useMemo(
    () => Array.from(new Set(divisionById.values())).sort().map((d) => ({ value: d, label: d })),
    [divisionById],
  );
  const schemeOptions = useMemo(
    () => Array.from(new Set(schemeById.values())).sort().map((s) => ({ value: s, label: s })),
    [schemeById],
  );

  const counts = useMemo(() => {
    let wo = 0;
    let re = 0;
    for (const p of projects) {
      if (p.tenderArchiveType === 'Re-tendered') re++;
      else if (p.tenderArchiveType === 'Work Order Issued') wo++;
    }
    return { all: projects.length, 'Work Order Issued': wo, 'Re-tendered': re } as Record<TypeFilter, number>;
  }, [projects]);

  const rows = useMemo(() => {
    const schemeNames = (p: ProjectListItem): string[] =>
      p.schemes.map((id) => schemeById.get(id)).filter((n): n is string => Boolean(n));
    return projects
      .filter((p) => typeFilter === 'all' || p.tenderArchiveType === typeFilter)
      .filter((p) => {
        if (!textMatches(colFilters.projectName ?? '', p.projectName)) return false;
        const division = p.divisionId ? divisionById.get(p.divisionId) ?? null : null;
        if (!selectMatches(colFilters.division ?? '', division)) return false;
        if (colFilters.scheme && !schemeNames(p).includes(colFilters.scheme)) return false;
        if (!textMatches(colFilters.nitNumber ?? '', p.nitNumber)) return false;
        if (!textMatches(colFilters.reason ?? '', p.tenderArchiveRemarks)) return false;
        return true;
      })
      // Newest archive first — the order a historical log is read in.
      .sort((a, b) => (b.tenderArchivedAt ?? '').localeCompare(a.tenderArchivedAt ?? ''));
  }, [projects, typeFilter, colFilters, divisionById, schemeById]);

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Archive type">
        {TYPE_FILTERS.map((t) => {
          const active = typeFilter === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTypeFilter(t.key)}
              aria-pressed={active}
              className={cn(
                'flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-semibold transition-colors',
                active
                  ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                  : 'border-[#E5E7EB] bg-white text-[#374151] hover:border-[#93C5FD] hover:bg-[#F0F7FF]',
              )}
            >
              {t.label}
              <span
                className={cn(
                  'rounded-full px-1.5 text-[10px] font-bold tabular-nums',
                  active ? 'bg-white/20 text-white' : 'bg-[#E5E7EB] text-[#6B7280]',
                )}
              >
                {counts[t.key]}
              </span>
            </button>
          );
        })}
        {activeFilterCount > 0 ? (
          <button
            type="button"
            onClick={() => setColFilters({})}
            className="text-[11px] font-semibold text-[#B91C1C] hover:underline"
          >
            Clear column filters ({activeFilterCount})
          </button>
        ) : null}
      </div>

      <p className="text-[11.5px] text-[#6B7280]">
        Archived and re-tendered tenders are kept as historical records for 2 years from the
        archive date and cannot be deleted before the date shown under “Retained until”.
      </p>

      <section className="rounded-lg border border-[#E5E7EB] bg-white shadow-sm">
        <div className="border-b border-[#F3F4F6] bg-[#F9FAFB] px-3 py-2 text-[12px] font-bold text-[#111827]">
          Archived projects
          <span className="ml-2 text-[11px] font-normal text-[#6B7280]">
            — {rows.length} of {projects.length} shown
          </span>
        </div>
        {error ? (
          <p className="px-3 py-6 text-center text-[12.5px] text-[#B91C1C]">
            Could not load archived projects. Please retry.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] border-collapse text-[12px]">
              <thead>
                <tr className="bg-[#F9FAFB] text-[10.5px] font-bold uppercase tracking-wider text-[#6B7280]">
                  <th className="px-3 py-2 text-left align-top">
                    <div>Project Name</div>
                    <ColumnFilterText value={colFilters.projectName ?? ''} onChange={(v) => setColFilter('projectName', v)} />
                  </th>
                  <th className="px-3 py-2 text-left align-top">
                    <div>Division</div>
                    <ColumnFilterSelect value={colFilters.division ?? ''} onChange={(v) => setColFilter('division', v)} options={divisionOptions} />
                  </th>
                  <th className="px-3 py-2 text-left align-top">
                    <div>Scheme</div>
                    <ColumnFilterSelect value={colFilters.scheme ?? ''} onChange={(v) => setColFilter('scheme', v)} options={schemeOptions} />
                  </th>
                  <th className="px-3 py-2 text-left align-top">
                    <div>NIT Number</div>
                    <ColumnFilterText value={colFilters.nitNumber ?? ''} onChange={(v) => setColFilter('nitNumber', v)} />
                  </th>
                  <th className="px-3 py-2 text-left align-top">Archived at Stage</th>
                  <th className="px-3 py-2 text-left align-top">Type</th>
                  <th className="px-3 py-2 text-left align-top">Archived On</th>
                  <th className="px-3 py-2 text-left align-top">Archived By</th>
                  <th className="px-3 py-2 text-left align-top">
                    <div>Reason</div>
                    <ColumnFilterText value={colFilters.reason ?? ''} onChange={(v) => setColFilter('reason', v)} />
                  </th>
                  <th className="px-3 py-2 text-left align-top">Retained Until</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-3 py-10 text-center">
                      <div className="text-[13px] font-semibold text-[#374151]">No archived projects</div>
                      <div className="mt-1 text-[11.5px] text-[#6B7280]">
                        {projects.length === 0
                          ? 'Projects archived after Work Order Issued, or re-tendered, will appear here.'
                          : 'None of the archived projects match the selected filters.'}
                      </div>
                    </td>
                  </tr>
                ) : (
                  rows.map((p) => (
                    <tr key={p.projectId} className="border-b border-[#F3F4F6] hover:bg-[#F0F7FF]">
                      <td className="px-3 py-2 font-semibold">
                        <button
                          type="button"
                          onClick={() => onOpenProject(p.projectId)}
                          className="text-left text-[#1D4ED8] hover:underline"
                          title="Open project details"
                        >
                          {p.projectName}
                        </button>
                      </td>
                      <td className="px-3 py-2 text-[#374151]">
                        {p.divisionId ? divisionById.get(p.divisionId) ?? '—' : '—'}
                      </td>
                      <td className="px-3 py-2 text-[#374151]">
                        {p.schemes.length > 0
                          ? p.schemes.map((id) => schemeById.get(id) ?? `#${id}`).join(', ')
                          : '—'}
                      </td>
                      <td className="px-3 py-2 text-[#111827]">{p.nitNumber ?? '—'}</td>
                      <td className="px-3 py-2 text-[#111827]">{p.tenderArchivedSubStage ?? '—'}</td>
                      <td className="px-3 py-2">
                        {p.tenderArchiveType ? <ArchiveTypeBadge type={p.tenderArchiveType} /> : '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums text-[#374151]">
                        {formatArchivedAt(p.tenderArchivedAt)}
                      </td>
                      <td className="px-3 py-2 text-[#374151]">{p.tenderArchivedByLabel ?? '—'}</td>
                      <td className="max-w-[260px] px-3 py-2 text-[#374151]">
                        <span className="line-clamp-3" title={p.tenderArchiveRemarks ?? undefined}>
                          {p.tenderArchiveRemarks ?? '—'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums text-[#374151]">
                        {formatDate(p.tenderArchiveRetainUntil)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export function ArchiveTypeBadge({ type }: { type: TenderArchiveType }): JSX.Element {
  return (
    <span
      className={cn(
        'inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-semibold',
        type === 'Re-tendered' ? 'bg-[#FEF3C7] text-[#92400E]' : 'bg-[#DCFCE7] text-[#166534]',
      )}
    >
      {TENDER_ARCHIVE_LABELS[type]}
    </span>
  );
}
