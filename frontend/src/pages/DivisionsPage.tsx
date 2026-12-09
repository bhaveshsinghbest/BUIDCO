import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  useGetDivisionSummaryQuery,
  useGetRegionSummaryQuery,
} from '../app/api/kpisApi';
import { DrillTable } from '../components/summary/DrillTable';
import { SummaryCard } from '../components/summary/SummaryCard';
import { Card, CardContent } from '../components/ui/card';
import { Skeleton } from '../components/ui/skeleton';
import { useSectionHistory } from '../hooks/useSectionHistory';
import { cn } from '../lib/utils';
import { formatPercent } from '../lib/formatters';

const CARD_COLORS = [
  '#1E3A5F', '#2563EB', '#3B82F6', '#60A5FA', '#93C5FD', '#A5B4FC',
];

type SortKey = 'total' | 'delayed' | 'completion' | 'name';

/**
 * The portfolio-metric blocks — each drills into the matching slice of
 * projects, shown below the blocks (DrillTable has its own per-column
 * filters). All five execution statuses are represented, so the counts add
 * up to the total rather than leaving projects unaccounted for.
 */
type MetricKey = 'totalProjects' | 'completed' | 'delayed' | 'notStarted' | 'inProgress' | 'onHold';

const METRIC_LABELS: Record<MetricKey, string> = {
  totalProjects: 'All projects',
  completed: 'Completed projects',
  delayed: 'Delayed projects',
  notStarted: 'Not Started projects',
  inProgress: 'In Progress projects',
  onHold: 'On Hold projects',
};

/** Maps a block to the execution status it drills into. `totalProjects` has
 *  none — it drills into every project in scope. */
const METRIC_STATUS: Partial<Record<MetricKey, string>> = {
  completed: 'Completed',
  delayed: 'Delayed',
  notStarted: 'Not Started',
  inProgress: 'In Progress',
  onHold: 'On Hold',
};

/**
 * Division-wise Summary (Phase B §7) — summary-card layout grouped by
 * division, with a region roll-up strip on top. (The District-wise page was
 * removed with the District field, bhaveshTask.md §3, 08-Dec-2026.)
 */
export function DivisionsPage(): JSX.Element {
  const regions = useGetRegionSummaryQuery();
  const summary = useGetDivisionSummaryQuery();
  const [regionFilter, setRegionFilter] = useState<number | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('total');
  const [search, setSearch] = useState('');
  const [activeMetric, setActiveMetric] = useState<MetricKey | null>(null);
  /** The division box whose project table is open beneath it (bhaveshTask.md §5). */
  const [selectedDivisionId, setSelectedDivisionId] = useState<number | null>(null);

  // Back steps out of what was opened here — a division's projects, a status
  // list, the region in focus — before leaving the page. Sort and search are
  // filters of the same grid, not places, so they are not part of it.
  useSectionHistory(
    { regionFilter, activeMetric, selectedDivisionId },
    (s) => {
      setRegionFilter(s.regionFilter);
      setActiveMetric(s.activeMetric);
      setSelectedDivisionId(s.selectedDivisionId);
    },
  );

  const items = useMemo(() => summary.data?.items ?? [], [summary.data?.items]);

  /**
   * Divisions in the selected region — the scope every status block counts
   * over. Deliberately NOT `filtered`: that also applies the search box and
   * sort, which are only meant to narrow the division card list below. The
   * blocks answer "how does this region stand?", so typing in the search box
   * must not change them.
   */
  const regionScoped = useMemo(
    () => (regionFilter ? items.filter((d) => d.regionId === regionFilter) : items),
    [items, regionFilter],
  );

  /** Name of the focused region, for the drill-in header. */
  const regionLabel = useMemo(
    () =>
      regionFilter
        ? (regions.data?.items ?? []).find((r) => r.regionId === regionFilter)?.regionName ?? null
        : null,
    [regionFilter, regions.data?.items],
  );

  const totals = useMemo(
    () => ({
      projects: regionScoped.reduce((s, r) => s + r.total, 0),
      completed: regionScoped.reduce((s, r) => s + r.completed, 0),
      delayed: regionScoped.reduce((s, r) => s + r.delayed, 0),
      notStarted: regionScoped.reduce((s, r) => s + r.notStarted, 0),
      inProgress: regionScoped.reduce((s, r) => s + r.inProgress, 0),
      onHold: regionScoped.reduce((s, r) => s + r.onHold, 0),
    }),
    [regionScoped],
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    let list = regionFilter ? items.filter((d) => d.regionId === regionFilter) : items;
    if (term) list = list.filter((d) => d.divisionName.toLowerCase().includes(term));
    list = [...list].sort((a, b) => {
      if (sortKey === 'name') return a.divisionName.localeCompare(b.divisionName);
      if (sortKey === 'delayed') return b.delayed - a.delayed;
      if (sortKey === 'completion') {
        return (b.completionRatePct ?? -1) - (a.completionRatePct ?? -1);
      }
      return b.total - a.total;
    });
    return list;
  }, [items, search, sortKey, regionFilter]);

  // A region chip or the search box can take the open division out of the
  // grid; close its table rather than leave it attached to nothing.
  useEffect(() => {
    if (selectedDivisionId !== null && !filtered.some((d) => d.divisionId === selectedDivisionId)) {
      setSelectedDivisionId(null);
    }
  }, [filtered, selectedDivisionId]);

  return (
    <article className="space-y-4">
      <header>
        <h1 className="text-lg font-bold text-[#111827]">Division-wise Summary</h1>
        <p className="text-[12.5px] text-[#6B7280]">
          Click a region chip to focus, then a division card to see its projects underneath it.
        </p>
      </header>

      {/* Region roll-up strip */}
      {regions.isLoading ? (
        <Skeleton className="h-16 w-full" />
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {(regions.data?.items ?? []).map((r) => (
            <button
              key={r.regionId}
              type="button"
              onClick={() =>
                setRegionFilter(regionFilter === r.regionId ? null : r.regionId)
              }
              aria-pressed={regionFilter === r.regionId}
              className={cn(
                'flex items-center justify-between rounded-lg border p-3 text-left shadow-sm transition-all',
                regionFilter === r.regionId
                  ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                  : 'border-[#E5E7EB] bg-white hover:-translate-y-0.5 hover:shadow-md',
              )}
            >
              <div>
                <div className={cn(
                  'text-[13px] font-bold',
                  regionFilter === r.regionId ? 'text-white' : 'text-[#111827]',
                )}>
                  {r.regionName}
                </div>
                <div className={cn(
                  'text-[11px]',
                  regionFilter === r.regionId ? 'text-[#93C5FD]' : 'text-[#6B7280]',
                )}>
                  {r.divisionCount} divisions · {r.total} projects
                </div>
              </div>
              <div className="flex items-center gap-2 text-[11px]">
                <span className={cn(
                  'rounded-full px-2 py-0.5 font-bold',
                  regionFilter === r.regionId
                    ? 'bg-white/15 text-white'
                    : 'bg-[#DCFCE7] text-[#15803D]',
                )}>
                  ✓ {r.completed}
                </span>
                <span className={cn(
                  'rounded-full px-2 py-0.5 font-bold',
                  regionFilter === r.regionId
                    ? 'bg-white/15 text-white'
                    : 'bg-[#DBEAFE] text-[#1D4ED8]',
                )}>
                  ⟳ {r.inProgress}
                </span>
                <span className={cn(
                  'rounded-full px-2 py-0.5 font-bold',
                  regionFilter === r.regionId
                    ? 'bg-[#EF4444]/30 text-[#FCA5A5]'
                    : 'bg-[#FEE2E2] text-[#B91C1C]',
                )}>
                  ! {r.delayed}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Six status blocks — every execution status, so the five status
          counts sum to Total projects. Counts follow the selected region. */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Metric
          label="Total projects"
          value={totals.projects}
          tone="brand"
          active={activeMetric === 'totalProjects'}
          onClick={() => setActiveMetric((k) => (k === 'totalProjects' ? null : 'totalProjects'))}
        />
        <Metric
          label="Completed"
          value={totals.completed}
          tone="success"
          active={activeMetric === 'completed'}
          onClick={() => setActiveMetric((k) => (k === 'completed' ? null : 'completed'))}
        />
        <Metric
          label="Delayed"
          value={totals.delayed}
          tone="danger"
          active={activeMetric === 'delayed'}
          onClick={() => setActiveMetric((k) => (k === 'delayed' ? null : 'delayed'))}
        />
        <Metric
          label="Not Started"
          value={totals.notStarted}
          tone="neutral"
          active={activeMetric === 'notStarted'}
          onClick={() => setActiveMetric((k) => (k === 'notStarted' ? null : 'notStarted'))}
        />
        <Metric
          label="In Progress"
          value={totals.inProgress}
          tone="info"
          active={activeMetric === 'inProgress'}
          onClick={() => setActiveMetric((k) => (k === 'inProgress' ? null : 'inProgress'))}
        />
        <Metric
          label="On Hold"
          value={totals.onHold}
          tone="warning"
          active={activeMetric === 'onHold'}
          onClick={() => setActiveMetric((k) => (k === 'onHold' ? null : 'onHold'))}
        />
      </div>

      {activeMetric ? (
        <DrillTable
          {...(METRIC_STATUS[activeMetric] ? { status: METRIC_STATUS[activeMetric] } : {})}
          // Scope the drill-in to the selected region so the table below the
          // blocks only ever contains that region's projects.
          {...(regionFilter ? { regionId: regionFilter } : {})}
          labelOfContext={
            regionLabel ? `${METRIC_LABELS[activeMetric]} · ${regionLabel}` : METRIC_LABELS[activeMetric]
          }
          onClose={() => setActiveMetric(null)}
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'total', label: 'Sort: Total ↓' },
            { id: 'delayed', label: 'Sort: Delayed ↓' },
            { id: 'completion', label: 'Sort: Completion % ↓' },
            { id: 'name', label: 'Sort: A–Z' },
          ] satisfies Array<{ id: SortKey; label: string }>
        ).map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSortKey(s.id)}
            className={cn(
              'rounded-full border px-3 py-1 text-[11.5px] font-semibold transition-colors',
              sortKey === s.id
                ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                : 'border-[#D1D5DB] bg-white text-[#6B7280] hover:text-[#374151]',
            )}
          >
            {s.label}
          </button>
        ))}
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search division"
          placeholder="Search division…"
          className="ml-auto h-8 w-64 rounded border border-[#D1D5DB] px-3 text-[12.5px]"
        />
      </div>

      {summary.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-center text-[12.5px] text-[#6B7280]">
            {items.length === 0
              ? 'No divisions configured yet.'
              : 'No divisions match the current filter.'}
          </CardContent>
        </Card>
      ) : (
        /*
          The selected division's table is a full-width grid item placed right
          after its card. `grid-flow-row-dense` lets the cards that follow
          backfill the rest of the selected card's row, so the table always
          opens on the row directly beneath the clicked box — at any column
          count (1 on phones, 2 on tablets, 4 on desktops) — and no other box
          moves out of order.
        */
        <div className="grid grid-flow-row-dense grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {filtered.map((row, idx) => {
            const isSelected = row.divisionId === selectedDivisionId;
            return (
              <Fragment key={row.divisionId}>
                <SummaryCard
                  name={`${row.divisionName} · ${row.regionName}`}
                  color={CARD_COLORS[idx % CARD_COLORS.length] ?? '#1E3A5F'}
                  total={row.total}
                  completed={row.completed}
                  inProgress={row.inProgress}
                  delayed={row.delayed}
                  extraStat={
                    row.completionRatePct !== null
                      ? { label: 'Completion', value: formatPercent(row.completionRatePct) }
                      : undefined
                  }
                  active={isSelected}
                  onClick={() => setSelectedDivisionId(isSelected ? null : row.divisionId)}
                />
                {isSelected ? (
                  <div className="col-span-full" data-testid="division-projects">
                    {/* Keyed by division: switching boxes starts the new
                        table with fresh filters and sort. */}
                    <DrillTable
                      key={row.divisionId}
                      divisionId={row.divisionId}
                      labelOfContext={`${row.divisionName} Division · ${row.regionName}`}
                      onClose={() => setSelectedDivisionId(null)}
                    />
                  </div>
                ) : null}
              </Fragment>
            );
          })}
        </div>
      )}
    </article>
  );
}

function Metric({
  label, value, tone, active, onClick,
}: {
  label: string;
  value: number;
  tone: 'brand' | 'success' | 'danger' | 'neutral' | 'info' | 'warning';
  active?: boolean;
  onClick?: () => void;
}): JSX.Element {
  // Tones mirror the status colours used elsewhere in the app (StatusBadge,
  // the Sector Snapshot chips) so a status reads the same wherever it lands.
  const palette: Record<typeof tone, { border: string; text: string; activeBg: string }> = {
    brand: { border: 'border-t-[#1E3A5F]', text: 'text-[#1E3A5F]', activeBg: 'bg-[#1E3A5F]' },
    success: { border: 'border-t-[#15803D]', text: 'text-[#15803D]', activeBg: 'bg-[#15803D]' },
    danger: { border: 'border-t-[#B91C1C]', text: 'text-[#B91C1C]', activeBg: 'bg-[#B91C1C]' },
    neutral: { border: 'border-t-[#6B7280]', text: 'text-[#374151]', activeBg: 'bg-[#6B7280]' },
    info: { border: 'border-t-[#1D4ED8]', text: 'text-[#1D4ED8]', activeBg: 'bg-[#1D4ED8]' },
    warning: { border: 'border-t-[#B45309]', text: 'text-[#B45309]', activeBg: 'bg-[#B45309]' },
  };
  const p = palette[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'rounded border-t-4 border-x border-b px-3 py-2 text-left shadow-sm transition-all',
        active
          ? cn(p.activeBg, p.border, 'border-x-transparent border-b-transparent text-white')
          : cn('border-[#E5E7EB] bg-white hover:-translate-y-0.5 hover:shadow-md', p.border),
      )}
    >
      <div
        className={cn(
          'text-[10.5px] font-bold uppercase tracking-wider',
          active ? 'text-white/80' : 'text-[#6B7280]',
        )}
      >
        {label}
      </div>
      <div className={cn('text-xl font-extrabold tabular-nums', active ? 'text-white' : p.text)}>
        {value}
      </div>
    </button>
  );
}
