import { useEffect, useMemo, useRef, useState } from 'react';
import { useGetLookupsQuery } from '../../app/api/lookupsApi';
import {
  useArchiveTenderMutation,
  useListTenderProjectsQuery,
  useTransferTenderMutation,
  useUpdateProjectNitMutation,
} from '../../app/api/projectsApi';
import { useAppSelector } from '../../app/hooks';
import { selectCurrentUser } from '../../features/auth/authSlice';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useSectionHistory } from '../../hooks/useSectionHistory';
import { useTableSort } from '../../hooks/useTableSort';
import {
  bucketByTenderSubStage,
  displayNitDate,
  displayNitNumber,
  FINAL_TENDER_SUB_STAGE,
  FIRST_TENDER_SUB_STAGE,
  PENDING_TENDER_SUB_STAGES,
  pendingTenderProjects,
  TENDER_SUB_STAGES,
} from '../../features/tender/tenderWorkflow';
import type { Lookups, ProjectListItem, TenderSubStage } from '../../types/api';
import { cn } from '../../lib/utils';
import { formatDate } from '../../lib/formatters';
import { delayDaysOf, matchesDelayWindow, type DelayWindowKey } from '../../lib/projectDelay';
import { ariaSortOf, sortRows, type SortValue } from '../../lib/tableSort';
import { DelayFilterDropdown } from '../ui/DelayFilterDropdown';
import { SortableHeading } from '../ui/SortableHeading';
import { BackButton } from '../ui/BackButton';
import { Button } from '../ui/button';
import { ColumnFilterText, ColumnFilterSelect, textMatches, selectMatches } from '../ui/ColumnFilter';
import { ProjectProfileModal } from '../projects/ProjectProfileModal';
import { RemarksButton, RemarksDialog } from '../projects/RemarksDialog';
import { Skeleton } from '../ui/skeleton';
import { ArchivedTab } from './ArchivedTab';
import { TenderArchiveDialog, type TenderArchiveAction } from './TenderArchiveDialog';

interface Props {
  open: boolean;
  onClose: () => void;
}

type TabKey = 'dashboard' | 'stages' | 'archived';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'stages', label: 'Project Stages' },
  { key: 'archived', label: 'Archived' },
];

/**
 * What the Dashboard tab's drill-down is showing: one sub-stage, or the
 * Cumulative Pending Projects roll-up (bhaveshTask.md Task 3).
 */
type DrillSelection = TenderSubStage | 'pending';

/** An Archive / Re-tender waiting for the user's confirmation. */
interface ArchiveRequest {
  action: TenderArchiveAction;
  projects: ProjectListItem[];
}

export function TenderDashboardModal({ open, onClose }: Props): JSX.Element | null {
  const [tab, setTab] = useState<TabKey>('dashboard');
  const [selectedStage, setSelectedStage] = useState<DrillSelection | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [stagesActive, setStagesActive] = useState<TenderSubStage>(FIRST_TENDER_SUB_STAGE);
  const [flash, setFlash] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);
  const [remarksProject, setRemarksProject] = useState<ProjectListItem | null>(null);
  // Task 4 (bhaveshTask.md) — clicking a project opens its details inline,
  // stacked on top of this dashboard, instead of navigating to /projects/:id
  // and closing the dashboard behind it.
  const [openProjectId, setOpenProjectId] = useState<string | null>(null);
  const [archiveRequest, setArchiveRequest] = useState<ArchiveRequest | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);

  // Back (bhaveshTask.md) walks back through the sections visited in this
  // panel — tabs, the stage card whose projects are listed, the sub-stage
  // shown under Project Stages — and only then closes it, returning to the
  // page underneath. Emptied whenever the panel closes.
  const sections = useSectionHistory(
    { tab, selectedStage, stagesActive },
    (s) => {
      setTab(s.tab);
      setSelectedStage(s.selectedStage);
      setStagesActive(s.stagesActive);
    },
    { active: open, register: false },
  );
  const goBack = (): void => {
    if (!sections.back()) onClose();
  };

  const lookupsQuery = useGetLookupsQuery(undefined, { skip: !open });
  // `tender` scope: every Tender-stage project that is not archived —
  // MMSVY (Tender-Dashboard-only) projects included, which no other screen
  // lists. All pages are read, so counts never stop at the 100-row page size.
  const projectsQuery = useListTenderProjectsQuery({ scope: 'tender' }, { skip: !open });
  const archivedQuery = useListTenderProjectsQuery({ scope: 'tender-archive' }, { skip: !open });
  const [transferTender, transferState] = useTransferTenderMutation();
  const [archiveTender, archiveState] = useArchiveTenderMutation();
  const currentUser = useAppSelector(selectCurrentUser);
  // Same rule the API enforces on /tender-transfer and /tender-archive
  // (requireProjectUpdate): MD, or any user granted Update Projects. PDs are
  // further limited to their own division by the server.
  const canTransfer =
    currentUser?.role === 'MD' || Boolean(currentUser?.canUpdateProjects);

  const tenderProjects = useMemo(
    () => (projectsQuery.data ?? []).filter((p) => p.projectStageV2 === 'Tender' && !p.tenderArchivedAt),
    [projectsQuery.data],
  );
  const archivedProjects = archivedQuery.data ?? [];

  // Reset transient state on close so re-opens start fresh.
  useEffect(() => {
    if (!open) {
      setSelectedStage(null);
      setSelectedIds(new Set());
      setStagesActive(FIRST_TENDER_SUB_STAGE);
      setTab('dashboard');
      setFlash(null);
      setRemarksProject(null);
      setOpenProjectId(null);
      setArchiveRequest(null);
      setArchiveError(null);
    }
  }, [open]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [stagesActive, tab]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 4000);
    return () => clearTimeout(t);
  }, [flash]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      // While the Archive / Re-tender confirmation or a project's profile is
      // up, Escape belongs to it (each closes itself) — it must not also
      // close the dashboard underneath (bhaveshTask.md: going back from a
      // project's details must not close the whole module).
      if (archiveRequest || openProjectId) return;
      // The remarks dialog has no Escape of its own: close just that.
      if (remarksProject) {
        setRemarksProject(null);
        return;
      }
      onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open, onClose, archiveRequest, openProjectId, remarksProject]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;

  const byStage = bucketByTenderSubStage(tenderProjects);
  const pendingProjects = pendingTenderProjects(byStage);
  const drillProjects =
    selectedStage === 'pending'
      ? pendingProjects
      : selectedStage
        ? byStage.get(selectedStage) ?? []
        : [];
  const activeStageProjects = byStage.get(stagesActive) ?? [];

  const toggleSelect = (projectId: string): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(projectId)) next.delete(projectId);
      else next.add(projectId);
      return next;
    });
  };
  // Takes the ids to select rather than deriving them here, since StagesTab
  // may have its own column filters narrowing which rows are visible —
  // "Select all" should only select what's currently shown.
  const selectAllActive = (ids: string[]): void => {
    setSelectedIds(new Set(ids));
  };
  const clearSelection = (): void => setSelectedIds(new Set());

  const activeIdx = TENDER_SUB_STAGES.indexOf(stagesActive);
  const canPrev = activeIdx > 0;
  // Task 5 — "Transfer to Next Stage" stays enabled at the final sub-stage
  // (Work Order Issued); there it archives instead of transferring.
  const atFinalStage = stagesActive === FINAL_TENDER_SUB_STAGE;
  const canNext = activeIdx >= 0;

  const requestArchive = (action: TenderArchiveAction, projects: ProjectListItem[]): void => {
    if (!canTransfer || projects.length === 0) return;
    setArchiveError(null);
    setArchiveRequest({ action, projects });
  };

  const confirmArchive = async (remarks: string): Promise<void> => {
    if (!archiveRequest || archiveState.isLoading) return;
    const { action, projects } = archiveRequest;
    setArchiveError(null);
    try {
      const result = await archiveTender({
        projectIds: projects.map((p) => p.projectId),
        action,
        ...(remarks ? { remarks } : {}),
      }).unwrap();
      const done = result.archived.length;
      const skipped = result.skipped.length;
      const verb = action === 'archive' ? 'Archived' : 'Re-tendered';
      if (done === 0) {
        // Nothing changed — keep the dialog open with the reason, so the
        // user sees why rather than a flash behind the overlay.
        setArchiveError(result.skipped[0]?.reason ?? 'No projects were changed.');
        return;
      }
      setFlash({
        text: `${verb} ${done} project${done === 1 ? '' : 's'} — moved to the Archived tab${
          skipped > 0 ? ` · ${skipped} skipped (${result.skipped[0]?.reason ?? 'see Archived tab'})` : ''
        }.`,
        kind: 'ok',
      });
      setArchiveRequest(null);
      setSelectedIds(new Set());
    } catch (err) {
      setArchiveError(readError(err, action === 'archive' ? 'Archive failed. Please retry.' : 'Re-tender failed. Please retry.'));
    }
  };

  const runTransfer = async (direction: 'next' | 'prev'): Promise<void> => {
    if (!canTransfer || selectedIds.size === 0) return;
    // Task 5 — at Work Order Issued there is no next sub-stage: the
    // "transfer" is the hand-off to the archive, behind the same
    // confirmation as the row's Archive button.
    if (direction === 'next' && atFinalStage) {
      requestArchive(
        'archive',
        activeStageProjects.filter((p) => selectedIds.has(p.projectId)),
      );
      return;
    }
    // NIT_addition_instructions.md §2 — pre-flight validation: moving forward
    // out of NIT Published requires every selected project to have both
    // NIT Number AND NIT Date. Backend re-checks; this saves a round trip
    // and gives the user the exact spec-worded message.
    if (direction === 'next' && stagesActive === 'NIT Published') {
      const missing = tenderProjects
        .filter((p) => selectedIds.has(p.projectId))
        .filter((p) => !p.nitNumber || !p.nitDate);
      if (missing.length > 0) {
        setFlash({
          text:
            missing.length === 1
              ? `Please enter both NIT Number and NIT Date before transferring "${missing[0]!.projectName}" to the next Tender stage.`
              : `Please enter both NIT Number and NIT Date on ${missing.length} selected project${missing.length === 1 ? '' : 's'} before transferring to the next Tender stage.`,
          kind: 'err',
        });
        return;
      }
    }
    try {
      const result = await transferTender({
        projectIds: [...selectedIds],
        direction,
        fromSubStage: stagesActive,
      }).unwrap();
      const movedCount = result.moved.length;
      const skippedCount = result.skipped.length;
      if (movedCount === 0) {
        setFlash({
          text: skippedCount > 0
            ? `No projects moved — ${skippedCount} skipped (${result.skipped[0]?.reason ?? 'unknown reason'}).`
            : 'No projects moved.',
          kind: 'err',
        });
      } else {
        setFlash({
          text: `Moved ${movedCount} project${movedCount === 1 ? '' : 's'} ${direction === 'next' ? 'forward' : 'back'}${
            skippedCount > 0 ? ` · ${skippedCount} skipped` : ''
          }.`,
          kind: 'ok',
        });
      }
      setSelectedIds(new Set());
    } catch (err) {
      setFlash({ text: readError(err, 'Bulk transfer failed. Please retry.'), kind: 'err' });
    }
  };

  return (
    <div
      // Task 5 — this used to be a bare `fixed inset-0`, so opening the Tender
      // Dashboard painted over the whole viewport and the left nav vanished;
      // every other section kept it, which is the inconsistency reported.
      //
      // It docks below the top bar at EVERY width, and from `lg` up also to
      // the right of the sidebar (tracking --sidebar-w, so collapsing still
      // works while it is open).
      //
      // The `top-[50px]` is not cosmetic. This element is a sibling of the
      // app shell, so it paints above the whole shell no matter what
      // z-indexes TopNav and Sidebar use internally — the only way to keep
      // the top bar usable is to not cover it. Without that, below `lg`
      // (where the sidebar is an off-canvas drawer reached via the hamburger)
      // the panel buried the hamburger and there was no way to open the left
      // nav at all while the dashboard was up.
      //
      // With the nav reachable this is no longer a modal dialog, so
      // `aria-modal` is gone — leaving it set would tell screen readers the
      // sidebar is inert when it is not.
      className="fixed inset-0 top-[var(--topnav-h,100px)] z-50 flex flex-col overflow-hidden border-t border-[#E5E7EB] bg-white lg:left-[var(--sidebar-w,220px)] lg:border-l"
      role="dialog"
      aria-label="Tender Dashboard"
    >
      <header
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-3 sm:px-5 sm:py-3.5"
        style={{ background: 'linear-gradient(100deg,#1E3A5F 0%,#2563EB 100%)' }}
      >
        <div className="flex min-w-0 items-center gap-3">
          <BackButton tone="dark" onClick={goBack} title="Back to the previous section or page" testId="tender-back" />
          <div className="min-w-0">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#93C5FD]">
              ⚖ Tender Workflow
            </p>
            <h2 className="mt-0.5 text-[15px] font-bold text-white">Tender Dashboard</h2>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-full border border-white/30 bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white">
            {tenderProjects.length} project{tenderProjects.length === 1 ? '' : 's'} in tender
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={onClose}
            aria-label="Close"
            className="border-white/40 bg-white/15 text-white hover:bg-white/25"
          >
            ✕ Close
          </Button>
        </div>
      </header>

      <nav
        role="tablist"
        aria-label="Tender Dashboard tabs"
        className="flex shrink-0 flex-wrap gap-1 border-b-2 border-[#E5E7EB] px-2 pt-2.5 sm:px-4"
      >
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              '-mb-0.5 whitespace-nowrap rounded-t-md border-b-[3px] px-6 py-3 text-[14px] font-bold transition-colors sm:px-7',
              tab === t.key
                ? 'border-[#1E3A5F] text-[#1E3A5F]'
                : 'border-transparent text-[#6B7280] hover:bg-[#F9FAFB] hover:text-[#374151]',
            )}
          >
            {t.label}
            {t.key === 'archived' && archivedProjects.length > 0 ? (
              <span className="ml-1.5 rounded-full bg-[#E5E7EB] px-1.5 py-0.5 text-[10.5px] font-bold tabular-nums text-[#4B5563]">
                {archivedProjects.length}
              </span>
            ) : null}
          </button>
        ))}
      </nav>

      {/* flex-1 + its own overflow-y-auto — fills whatever height remains
          below the header/nav (whatever their actual rendered height is)
          instead of the old max-h-[calc(100vh-160px)] guess. */}
      <div className="flex-1 overflow-y-auto px-3 py-4 sm:px-5 sm:py-5">
        {flash ? (
          <div
            className={cn(
              'mb-3 rounded border px-3 py-2 text-[12.5px]',
              flash.kind === 'ok'
                ? 'border-[#86EFAC] bg-[#F0FDF4] text-[#15803D]'
                : 'border-[#FCA5A5] bg-[#FEF2F2] text-[#B91C1C]',
            )}
            role="status"
          >
            {flash.text}
          </div>
        ) : null}

        {tab === 'archived' ? (
          <ArchivedTab
            projects={archivedProjects}
            loading={archivedQuery.isLoading}
            error={archivedQuery.isError}
            lookups={lookupsQuery.data}
            onOpenProject={setOpenProjectId}
          />
        ) : projectsQuery.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : projectsQuery.isError ? (
          <p className="rounded border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-4 text-center text-[12.5px] text-[#B91C1C]">
            Could not load tender projects. Please close and reopen the Tender Dashboard to retry.
          </p>
        ) : tab === 'dashboard' ? (
          <DashboardTab
            byStage={byStage}
            pendingProjects={pendingProjects}
            selectedStage={selectedStage}
            onSelect={setSelectedStage}
            drillProjects={drillProjects}
            lookups={lookupsQuery.data}
            onOpenRemarks={setRemarksProject}
            onOpenProject={setOpenProjectId}
          />
        ) : (
          <StagesTab
            stagesActive={stagesActive}
            onStageChange={setStagesActive}
            byStage={byStage}
            projects={activeStageProjects}
            selectedIds={selectedIds}
            onToggleSelect={toggleSelect}
            onSelectAll={selectAllActive}
            onClearSelection={clearSelection}
            canPrev={canPrev}
            canNext={canNext}
            atFinalStage={atFinalStage}
            canTransfer={canTransfer}
            busy={transferState.isLoading || archiveState.isLoading}
            onTransferPrev={() => void runTransfer('prev')}
            onTransferNext={() => void runTransfer('next')}
            onArchive={(p) => requestArchive('archive', [p])}
            onRetender={(p) => requestArchive('retender', [p])}
            lookups={lookupsQuery.data}
            onOpenProject={setOpenProjectId}
          />
        )}
      </div>

      {archiveRequest ? (
        <TenderArchiveDialog
          action={archiveRequest.action}
          projects={archiveRequest.projects}
          busy={archiveState.isLoading}
          error={archiveError}
          onCancel={() => {
            if (archiveState.isLoading) return;
            setArchiveRequest(null);
            setArchiveError(null);
          }}
          onConfirm={(remarks) => void confirmArchive(remarks)}
        />
      ) : null}

      {remarksProject ? (
        <RemarksDialog
          projectId={remarksProject.projectId}
          projectName={remarksProject.projectName}
          initialRemark={remarksProject.remark}
          onClose={() => setRemarksProject(null)}
        />
      ) : null}

      {/* Task 4 (bhaveshTask.md) — stacked on top of this dashboard rather
          than navigating away, so closing it returns exactly here. */}
      <ProjectProfileModal
        projectId={openProjectId}
        onClose={() => setOpenProjectId(null)}
        // Projects transferred from the Pre-Tender Dashboard get a read-only
        // Pre-Tender History tab (bhaveshTask.md §13); nothing else changes.
        showPreTenderHistory
      />
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
 * Dashboard tab
 * ──────────────────────────────────────────────────────────────────────── */

/*
 * `delayDaysOf` now lives in lib/projectDelay.ts — it was moved there
 * verbatim so the Projects section can filter on exactly the same numbers
 * (Task 9). The behaviour here is unchanged.
 */

type DashboardSortKey = 'projectName' | 'division' | 'nitDate' | 'delay' | 'lastUpdated';

/** Project Stages table: the two date columns with a three-state sort (bhaveshTask.md §10). */
type StageSortKey = 'nitDate' | 'lastUpdated';

/**
 * Date sort values. NIT dates are ISO calendar dates and Last Updated an ISO
 * timestamp, both of which order chronologically as text — descending puts
 * the most recent first. A missing date sorts last in either direction.
 */
function tenderDateSortValue(p: ProjectListItem, key: StageSortKey): SortValue {
  return key === 'nitDate' ? p.nitDate : p.lastUpdated;
}

const EXECUTION_STATUSES = ['Not Started', 'In Progress', 'Completed', 'On Hold', 'Delayed'];

type DelayBucket = 15 | 30 | 60 | 90;
const DELAY_BUCKETS: Array<{ key: DelayBucket; label: string }> = [
  { key: 15, label: '> 15 Days' },
  { key: 30, label: '> 30 Days' },
  { key: 60, label: '> 60 Days' },
  { key: 90, label: '> 90 Days' },
];

/**
 * The Delay column's own filter (bhaveshTask.md) — a small "Delay ▾" toggle
 * embedded in the header, same spot every other column's filter control
 * sits, opening a compact checkbox panel instead of a single text/select
 * input since this one needs multiple tick-boxes.
 */
function DelayColumnFilter({
  buckets,
  onToggle,
}: {
  buckets: Set<DelayBucket>;
  onToggle: (b: DelayBucket) => void;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, open, () => setOpen(false));

  return (
    <div className="relative mt-1" ref={ref}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((p) => !p);
        }}
        aria-expanded={open}
        className="flex h-6 w-full min-w-[74px] items-center justify-between rounded border border-[#D1D5DB] bg-white px-1.5 text-[10.5px] font-normal normal-case tracking-normal text-[#111827] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#1E3A5F]"
      >
        {buckets.size > 0 ? `${buckets.size} selected` : 'All'}
        <span aria-hidden className={cn('text-[8px] transition-transform', open && 'rotate-180')}>▾</span>
      </button>
      {open ? (
        <div className="absolute left-0 top-full z-20 mt-1 w-32 rounded border border-[#E5E7EB] bg-white p-1.5 normal-case tracking-normal shadow-lg">
          {DELAY_BUCKETS.map((b) => (
            <label
              key={b.key}
              className="flex cursor-pointer items-center gap-1.5 rounded px-1 py-1 text-[11px] font-normal text-[#374151] hover:bg-[#F3F4F6]"
            >
              <input
                type="checkbox"
                checked={buckets.has(b.key)}
                onChange={() => onToggle(b.key)}
                className="h-3 w-3 cursor-pointer accent-[#1D4ED8]"
              />
              {b.label}
            </label>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function schemeNamesOf(project: ProjectListItem, lookups: Lookups | undefined): string[] {
  if (!project.schemes || project.schemes.length === 0) return [];
  const byId = new Map((lookups?.schemes ?? []).map((s) => [s.schemeId, s.schemeName]));
  return project.schemes.map((id) => byId.get(id)).filter((n): n is string => Boolean(n));
}

function sectorNameOf(project: ProjectListItem, lookups: Lookups | undefined): string | null {
  return project.sectorId
    ? (lookups?.sectors.find((s) => s.sectorId === project.sectorId)?.sectorName ?? null)
    : null;
}

function DashboardTab({
  byStage, pendingProjects, selectedStage, onSelect, drillProjects, lookups, onOpenRemarks, onOpenProject,
}: {
  byStage: Map<TenderSubStage, ProjectListItem[]>;
  pendingProjects: ProjectListItem[];
  selectedStage: DrillSelection | null;
  onSelect: (s: DrillSelection | null) => void;
  drillProjects: ProjectListItem[];
  lookups: Lookups | undefined;
  onOpenRemarks: (project: ProjectListItem) => void;
  onOpenProject: (projectId: string) => void;
}): JSX.Element {
  // Task: Table Column Filter for the stage drill-in table — same
  // independent-per-column pattern as StagesTab below.
  const [colFilters, setColFilters] = useState<Record<string, string>>({});
  const setColFilter = (key: string, value: string): void =>
    setColFilters((prev) => ({ ...prev, [key]: value }));
  const isPending = selectedStage === 'pending';
  const drillTitle = isPending ? 'Cumulative Pending Projects' : selectedStage;

  // The sub-stage column filter only means something in the pending
  // roll-up, where rows come from five sub-stages; drop it when the drill
  // switches to a single stage so it cannot hide rows invisibly.
  useEffect(() => {
    if (!isPending) setColFilters((prev) => (prev.subStage ? { ...prev, subStage: '' } : prev));
  }, [isPending]);

  // bhaveshTask.md — 4 prominent dropdown filters shown above the table,
  // independent of (and combined with) the per-column filters above.
  const [filterStatus, setFilterStatus] = useState('');
  const [filterDivisionTop, setFilterDivisionTop] = useState('');
  const [filterScheme, setFilterScheme] = useState('');
  const [filterSector, setFilterSector] = useState('');
  const [delayBuckets, setDelayBuckets] = useState<Set<DelayBucket>>(() => new Set());
  // Task 9 — "Delayed Projects" window, shared with the Projects section.
  const [delayWindow, setDelayWindow] = useState<DelayWindowKey | ''>('');
  const toggleDelayBucket = (b: DelayBucket): void => {
    setDelayBuckets((prev) => {
      const next = new Set(prev);
      if (next.has(b)) next.delete(b);
      else next.add(b);
      return next;
    });
  };

  const activeFilterCount =
    Object.values(colFilters).filter((v) => v.trim() !== '').length +
    (filterStatus ? 1 : 0) + (filterDivisionTop ? 1 : 0) + (filterScheme ? 1 : 0) + (filterSector ? 1 : 0) +
    delayBuckets.size + (delayWindow ? 1 : 0);
  const clearAllFilters = (): void => {
    setColFilters({});
    setFilterStatus('');
    setFilterDivisionTop('');
    setFilterScheme('');
    setFilterSector('');
    setDelayBuckets(new Set());
    setDelayWindow('');
  };

  // Standard table sorting — same click-header / arrow-indicator pattern as
  // the Projects section's table (bhaveshTask.md Task 3). Project Name and
  // Division keep that two-state sort; Delay, NIT Date and Last Updated use
  // the three-state sort icon (descending → ascending → back to the default
  // order). One shared state, so only one column is sorted at a time.
  const { sort, setSort, toggleSort, directionOf } = useTableSort<DashboardSortKey>();
  const onSort = (key: DashboardSortKey): void =>
    setSort((s) => (s?.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));
  const arrow = (key: DashboardSortKey): string => {
    const dir = directionOf(key);
    return dir === 'asc' ? ' ↑' : dir === 'desc' ? ' ↓' : '';
  };

  const divisionOptions = useMemo(() => {
    const names = new Set((lookups?.divisions ?? []).map((d) => d.divisionName));
    return Array.from(names).sort();
  }, [lookups]);
  const schemeOptions = useMemo(() => {
    const names = new Set((lookups?.schemes ?? []).map((s) => s.schemeName));
    return Array.from(names).sort();
  }, [lookups]);
  const sectorOptions = useMemo(() => {
    const names = new Set((lookups?.sectors ?? []).map((s) => s.sectorName));
    return Array.from(names).sort();
  }, [lookups]);

  const filteredDrillProjects = useMemo(() => {
    return drillProjects.filter((p) => {
      // Per-column filters.
      if (!textMatches(colFilters.projectName ?? '', p.projectName)) return false;
      if (!selectMatches(colFilters.division ?? '', divisionNameOf(p, lookups))) return false;
      if (!textMatches(colFilters.department ?? '', p.sponsoringDept)) return false;
      if (!textMatches(colFilters.agreementNumber ?? '', p.agreementNumber)) return false;
      if (!textMatches(colFilters.contractor ?? '', p.contractor)) return false;
      if (!textMatches(colFilters.nitNumber ?? '', p.nitNumber)) return false;
      if (!textMatches(colFilters.nitDate ?? '', p.nitDate)) return false;
      if (!textMatches(colFilters.lastUpdated ?? '', p.lastUpdated?.slice(0, 10))) return false;
      if (!textMatches(colFilters.remark ?? '', p.remark)) return false;
      // Same value the cell shows: a project with no sub-stage yet is listed
      // under the first one.
      if (!selectMatches(colFilters.subStage ?? '', p.tenderSubStage ?? FIRST_TENDER_SUB_STAGE)) return false;

      // Prominent above-table dropdown filters.
      if (filterStatus && p.status !== filterStatus) return false;
      if (filterDivisionTop && divisionNameOf(p, lookups) !== filterDivisionTop) return false;
      if (filterScheme && !schemeNamesOf(p, lookups).includes(filterScheme)) return false;
      if (filterSector && sectorNameOf(p, lookups) !== filterSector) return false;

      // Delay bucket filter — OR across checked buckets (matches "at least
      // one selected threshold"), never double-counts a row either way
      // since this is an inclusion test per row, not a list concatenation.
      if (delayBuckets.size > 0) {
        const delay = delayDaysOf(p);
        const matchesAnyBucket = Array.from(delayBuckets).some((b) => delay !== null && delay > b);
        if (!matchesAnyBucket) return false;
      }
      // "More than N" delay window, using the shared calculation.
      if (!matchesDelayWindow(p, delayWindow)) return false;
      return true;
    });
  }, [drillProjects, colFilters, lookups, filterStatus, filterDivisionTop, filterScheme, filterSector, delayBuckets, delayWindow]);

  const sortedDrillProjects = useMemo(() => {
    const sortValue = (p: ProjectListItem, key: DashboardSortKey): SortValue => {
      switch (key) {
        case 'projectName': return p.projectName;
        case 'division': return divisionNameOf(p, lookups);
        case 'nitDate':
        case 'lastUpdated': return tenderDateSortValue(p, key);
        // Same delay maths as the Delay filters; no target date → bottom.
        case 'delay': return delayDaysOf(p);
      }
    };
    return sortRows(filteredDrillProjects, sort, sortValue);
  }, [filteredDrillProjects, sort, lookups]);

  // Current Sub-Stage filter options: the sub-stages the open list actually
  // holds, in workflow order.
  const subStageOptions = useMemo(() => {
    const present = new Set(drillProjects.map((p) => p.tenderSubStage ?? FIRST_TENDER_SUB_STAGE));
    return TENDER_SUB_STAGES.filter((s) => present.has(s));
  }, [drillProjects]);

  const pendingActive = selectedStage === 'pending';

  return (
    <div className="space-y-4">
      {/* Task 3 — Cumulative Pending Projects: full width, above the eight
          stage boxes. Counted from the same live, de-duplicated buckets the
          boxes use (archived projects are never in them), so it always equals
          the sum of the five pending boxes below. */}
      <button
        type="button"
        onClick={() => onSelect(pendingActive ? null : 'pending')}
        aria-pressed={pendingActive}
        className={cn(
          'flex w-full flex-col gap-2 rounded-lg border p-3 text-left shadow-sm transition-colors sm:flex-row sm:items-center sm:justify-between sm:p-4',
          pendingActive
            ? 'border-[#B45309] bg-[#FFFBEB]'
            : 'border-[#FCD34D] bg-gradient-to-r from-[#FFFBEB] to-white hover:border-[#F59E0B]',
        )}
      >
        <span className="flex min-w-0 flex-col gap-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#92400E]">
            Cumulative Pending Projects
          </span>
          <span className="text-[11.5px] text-[#6B7280]">
            Projects currently in {PENDING_TENDER_SUB_STAGES.join(', ')}
          </span>
        </span>
        <span className="flex shrink-0 items-baseline gap-2">
          <span className="text-[30px] font-extrabold leading-none tabular-nums text-[#111827]">
            {pendingProjects.length}
          </span>
          <span className="text-[12px] text-[#6B7280]">
            {pendingProjects.length === 1 ? 'Project' : 'Projects'}
          </span>
        </span>
      </button>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {TENDER_SUB_STAGES.map((stage) => {
          const count = byStage.get(stage)?.length ?? 0;
          const active = selectedStage === stage;
          return (
            <button
              key={stage}
              type="button"
              onClick={() => onSelect(active ? null : stage)}
              className={cn(
                'flex flex-col items-start gap-1 rounded-lg border p-3 text-left shadow-sm transition-colors',
                active
                  ? 'border-[#1E3A5F] bg-[#EFF6FF]'
                  : 'border-[#E5E7EB] bg-white hover:border-[#93C5FD] hover:bg-[#F0F7FF]',
              )}
              aria-pressed={active}
            >
              <span
                className={cn(
                  'text-[10.5px] font-bold uppercase tracking-wider',
                  active ? 'text-[#1E3A5F]' : 'text-[#6B7280]',
                )}
              >
                {stage}
              </span>
              <span className="text-[22px] font-extrabold tabular-nums text-[#111827]">
                {count}
              </span>
              <span className="text-[11px] text-[#6B7280]">
                {count === 1 ? 'Project' : 'Projects'}
              </span>
            </button>
          );
        })}
      </div>

      {selectedStage ? (
        <section className="rounded-lg border border-[#E5E7EB] bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F3F4F6] bg-[#F9FAFB] px-3 py-2">
            <span className="text-[12px] font-bold text-[#111827]">
              {drillTitle}
              <span className="ml-2 text-[11px] font-normal text-[#6B7280]">
                — {activeFilterCount > 0
                  ? `${filteredDrillProjects.length} of ${drillProjects.length} project${drillProjects.length === 1 ? '' : 's'} match ${activeFilterCount} filter${activeFilterCount === 1 ? '' : 's'}`
                  : `${drillProjects.length} project${drillProjects.length === 1 ? '' : 's'}`}
              </span>
            </span>
            <div className="flex items-center gap-3">
              {activeFilterCount > 0 ? (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="text-[11px] font-semibold text-[#B91C1C] hover:underline"
                >
                  Clear/Reset Filters ({activeFilterCount})
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => onSelect(null)}
                className="text-[11px] font-semibold text-[#6B7280] hover:text-[#B91C1C]"
              >
                Clear
              </button>
            </div>
          </div>

          {/* bhaveshTask.md — 4 prominent dropdowns shown above the table,
              combined via AND with each other, the Delay column's own
              checkbox filter, and the per-column filters below. */}
          <div className="grid grid-cols-2 gap-2 border-b border-[#F3F4F6] bg-[#FAFBFC] px-3 py-3 sm:grid-cols-4">
            <label className="grid gap-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">Execution Status</span>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="h-8 rounded border border-[#D1D5DB] bg-white px-2 text-[12px]"
              >
                <option value="">All</option>
                {EXECUTION_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="grid gap-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">Division</span>
              <select
                value={filterDivisionTop}
                onChange={(e) => setFilterDivisionTop(e.target.value)}
                className="h-8 rounded border border-[#D1D5DB] bg-white px-2 text-[12px]"
              >
                <option value="">All</option>
                {divisionOptions.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </label>
            <label className="grid gap-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">Scheme</span>
              <select
                value={filterScheme}
                onChange={(e) => setFilterScheme(e.target.value)}
                className="h-8 rounded border border-[#D1D5DB] bg-white px-2 text-[12px]"
              >
                <option value="">All</option>
                {schemeOptions.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="grid gap-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">Sector</span>
              <select
                value={filterSector}
                onChange={(e) => setFilterSector(e.target.value)}
                className="h-8 rounded border border-[#D1D5DB] bg-white px-2 text-[12px]"
              >
                <option value="">All</option>
                {sectorOptions.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            {/* A <div>, not a <label>: <button> is a labelable element, so a
                wrapping label would override the control's own accessible
                name — screen readers would announce it as "Delay" instead of
                "Delayed Projects". The siblings above are real <select>s and
                are correctly wrapped. */}
            <div className="grid gap-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">Delay</span>
              <DelayFilterDropdown value={delayWindow} onChange={setDelayWindow} />
            </div>
          </div>

          {/*
            Task 7 — the table structure stays put no matter what the filters
            return. It used to be swapped for a bare paragraph, so narrowing
            the Delay filter to zero matches made the whole thing vanish
            (headers, filter inputs and all) and left the user with nothing to
            adjust. Now only the body changes.
          */}
          {(
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] border-collapse text-[12px]">
                <thead>
                  <tr className="bg-[#F9FAFB] text-[10.5px] font-bold uppercase tracking-wider text-[#6B7280]">
                    <th className="px-3 py-2 text-left align-top">
                      <button type="button" onClick={() => onSort('projectName')} className="cursor-pointer hover:text-[#1E3A5F]">
                        Project Name<span aria-hidden>{arrow('projectName')}</span>
                      </button>
                      <ColumnFilterText value={colFilters.projectName ?? ''} onChange={(v) => setColFilter('projectName', v)} />
                    </th>
                    <th className="px-3 py-2 text-left align-top">
                      <button type="button" onClick={() => onSort('division')} className="cursor-pointer hover:text-[#1E3A5F]">
                        Division<span aria-hidden>{arrow('division')}</span>
                      </button>
                      <ColumnFilterSelect
                        value={colFilters.division ?? ''}
                        onChange={(v) => setColFilter('division', v)}
                        options={divisionOptions.map((d) => ({ value: d, label: d }))}
                      />
                    </th>
                    {/* Department (sponsoring department) and Agreement Number are
                        part of the list payload, so they filter client-side with no
                        extra requests. */}
                    <th className="px-3 py-2 text-left align-top">
                      <div>Department</div>
                      <ColumnFilterText value={colFilters.department ?? ''} onChange={(v) => setColFilter('department', v)} />
                    </th>
                    <th className="px-3 py-2 text-left align-top">
                      <div>Agreement Number</div>
                      <ColumnFilterText
                        value={colFilters.agreementNumber ?? ''}
                        onChange={(v) => setColFilter('agreementNumber', v)}
                      />
                    </th>
                    <th className="px-3 py-2 text-left align-top">
                      <div>Contractor</div>
                      <ColumnFilterText value={colFilters.contractor ?? ''} onChange={(v) => setColFilter('contractor', v)} />
                    </th>
                    <th className="px-3 py-2 text-left align-top">
                      <div>NIT Number</div>
                      <ColumnFilterText value={colFilters.nitNumber ?? ''} onChange={(v) => setColFilter('nitNumber', v)} />
                    </th>
                    <th className="px-3 py-2 text-left align-top" aria-sort={ariaSortOf(directionOf('nitDate'))}>
                      <SortableHeading
                        label="NIT Date"
                        direction={directionOf('nitDate')}
                        onToggle={() => toggleSort('nitDate')}
                      />
                      <ColumnFilterText
                        value={colFilters.nitDate ?? ''}
                        onChange={(v) => setColFilter('nitDate', v)}
                        placeholder="e.g. 2026-08"
                      />
                    </th>
                    {/* Options are the sub-stages present in the open list: the
                        pending roll-up mixes five, a single card lists its own. */}
                    <th className="px-3 py-2 text-left align-top">
                      <div>Current Sub-Stage</div>
                      <ColumnFilterSelect
                        value={colFilters.subStage ?? ''}
                        onChange={(v) => setColFilter('subStage', v)}
                        options={subStageOptions.map((s) => ({ value: s, label: s }))}
                      />
                    </th>
                    <th className="px-3 py-2 text-left align-top" aria-sort={ariaSortOf(directionOf('delay'))}>
                      {/* No `uppercase`: this header was already a button, so it
                          keeps the written case like its sortable neighbours. */}
                      <SortableHeading
                        label="Delay"
                        direction={directionOf('delay')}
                        onToggle={() => toggleSort('delay')}
                      />
                      <DelayColumnFilter buckets={delayBuckets} onToggle={toggleDelayBucket} />
                    </th>
                    <th className="px-3 py-2 text-left align-top" aria-sort={ariaSortOf(directionOf('lastUpdated'))}>
                      <SortableHeading
                        label="Last Updated"
                        direction={directionOf('lastUpdated')}
                        onToggle={() => toggleSort('lastUpdated')}
                      />
                      <ColumnFilterText
                        value={colFilters.lastUpdated ?? ''}
                        onChange={(v) => setColFilter('lastUpdated', v)}
                        placeholder="e.g. 2026-08"
                      />
                    </th>
                    <th className="px-3 py-2 text-left align-top">
                      <div>Remarks</div>
                      <ColumnFilterText value={colFilters.remark ?? ''} onChange={(v) => setColFilter('remark', v)} />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sortedDrillProjects.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="px-3 py-10 text-center">
                        <div className="text-[13px] font-semibold text-[#374151]">
                          No Projects Found
                        </div>
                        <div className="mt-1 text-[11.5px] text-[#6B7280]">
                          {drillProjects.length === 0
                            ? isPending
                              ? 'No projects are currently pending in the tender workflow.'
                              : 'No projects are currently in this sub-stage.'
                            : `None of the ${drillProjects.length} project${drillProjects.length === 1 ? '' : 's'} ${isPending ? 'pending' : 'in this sub-stage'} match the selected filters.`}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    sortedDrillProjects.map((p) => (
                      <ProjectDrillRow
                        key={p.projectId}
                        project={p}
                        lookups={lookups}
                        subStage={p.tenderSubStage ?? FIRST_TENDER_SUB_STAGE}
                        onOpenRemarks={onOpenRemarks}
                        onOpenProject={onOpenProject}
                      />
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <p className="rounded border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-4 text-center text-[12px] text-[#6B7280]">
          Click Cumulative Pending Projects or a sub-stage card above to see its projects.
        </p>
      )}
    </div>
  );
}

/**
 * One drill-in row. Department and Agreement Number come straight from the
 * list payload (they used to need a per-row ProjectDetail fetch).
 */
function ProjectDrillRow({
  project, lookups, subStage, onOpenRemarks, onOpenProject,
}: {
  project: ProjectListItem;
  lookups: Lookups | undefined;
  subStage: TenderSubStage;
  onOpenRemarks: (project: ProjectListItem) => void;
  onOpenProject: (projectId: string) => void;
}): JSX.Element {
  const division = project.divisionId
    ? lookups?.divisions.find((d) => d.divisionId === project.divisionId)?.divisionName ?? '—'
    : '—';
  const delayDays = delayDaysOf(project);
  return (
    <tr className="border-b border-[#F3F4F6] hover:bg-[#F0F7FF]">
      <td className="px-3 py-2 font-semibold">
        <button
          type="button"
          onClick={() => onOpenProject(project.projectId)}
          className="text-left text-[#1D4ED8] hover:underline"
          title="Open project details"
        >
          {project.projectName}
        </button>
      </td>
      <td className="px-3 py-2 text-[#374151]">{division}</td>
      <td className="px-3 py-2 text-[#374151]">{project.sponsoringDept ?? '—'}</td>
      <td className="px-3 py-2 text-[#374151]">{project.agreementNumber ?? '—'}</td>
      <td className="px-3 py-2 text-[#374151]">{project.contractor ?? '—'}</td>
      <td className="px-3 py-2">
        <NitReadOnly value={project.nitNumber} kind="number" />
      </td>
      <td className="px-3 py-2">
        <NitReadOnly value={project.nitDate} kind="date" />
      </td>
      <td className="px-3 py-2">
        {/* Task 8 — the pill background was removed from Current Sub-Stage.
            Text, value and alignment are unchanged, and no other column's
            colour coding is touched. */}
        <span className="text-[12px] text-[#111827]">{subStage}</span>
      </td>
      <td className="px-3 py-2 tabular-nums">
        {delayDays === null ? (
          <span className="text-[#D1D5DB]">—</span>
        ) : delayDays > 0 ? (
          <span className="font-semibold text-[#B91C1C]">{delayDays}d overdue</span>
        ) : (
          <span className="text-[#15803D]">On track</span>
        )}
      </td>
      <td className="px-3 py-2 tabular-nums text-[#6B7280]">
        {project.lastUpdated ? formatDate(project.lastUpdated.slice(0, 10)) : '—'}
      </td>
      <td className="px-3 py-2">
        <RemarksButton remark={project.remark} onClick={() => onOpenRemarks(project)} />
      </td>
    </tr>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
 * Project Stages tab
 * ──────────────────────────────────────────────────────────────────────── */

/** Division name for a project, resolved via the lookups list (same as the row cells use). */
function divisionNameOf(project: ProjectListItem, lookups: Lookups | undefined): string | null {
  return project.divisionId
    ? (lookups?.divisions.find((d) => d.divisionId === project.divisionId)?.divisionName ?? null)
    : null;
}

function StagesTab({
  stagesActive, onStageChange, byStage, projects, selectedIds,
  onToggleSelect, onSelectAll, onClearSelection,
  canPrev, canNext, atFinalStage, canTransfer, busy, onTransferPrev, onTransferNext,
  onArchive, onRetender, lookups, onOpenProject,
}: {
  stagesActive: TenderSubStage;
  onStageChange: (s: TenderSubStage) => void;
  byStage: Map<TenderSubStage, ProjectListItem[]>;
  projects: ProjectListItem[];
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onSelectAll: (ids: string[]) => void;
  onClearSelection: () => void;
  canPrev: boolean;
  canNext: boolean;
  /** At Work Order Issued, Transfer to Next Stage archives (Task 5). */
  atFinalStage: boolean;
  canTransfer: boolean;
  busy: boolean;
  onTransferPrev: () => void;
  onTransferNext: () => void;
  onArchive: (project: ProjectListItem) => void;
  onRetender: (project: ProjectListItem) => void;
  lookups: Lookups | undefined;
  onOpenProject: (projectId: string) => void;
}): JSX.Element {
  const selectionCount = selectedIds.size;
  const isNitPublished = stagesActive === 'NIT Published';
  // Checkbox, name, division, scheme, contractor, NIT no., NIT date,
  // [NIT save], last updated, actions.
  const columnCount = isNitPublished ? 10 : 9;

  // Task: Table Column Filter for the Project Stages table — same
  // independent-per-column pattern as every other table in the app.
  const [colFilters, setColFilters] = useState<Record<string, string>>({});
  const setColFilter = (key: string, value: string): void =>
    setColFilters((prev) => ({ ...prev, [key]: value }));
  const activeFilterCount = Object.values(colFilters).filter((v) => v.trim() !== '').length;

  const divisionOptions = useMemo(() => {
    const names = new Set((lookups?.divisions ?? []).map((d) => d.divisionName));
    return Array.from(names).sort();
  }, [lookups]);
  // Every scheme, MMSVY included — this is the one screen its projects live on.
  const schemeOptions = useMemo(() => {
    const names = new Set((lookups?.schemes ?? []).map((s) => s.schemeName));
    return Array.from(names).sort();
  }, [lookups]);

  const filteredProjects = useMemo(() => {
    return projects.filter((p) => {
      if (!textMatches(colFilters.projectName ?? '', p.projectName)) return false;
      if (!selectMatches(colFilters.division ?? '', divisionNameOf(p, lookups))) return false;
      if (colFilters.scheme && !schemeNamesOf(p, lookups).includes(colFilters.scheme)) return false;
      if (!textMatches(colFilters.contractor ?? '', p.contractor)) return false;
      if (!textMatches(colFilters.nitNumber ?? '', p.nitNumber)) return false;
      return true;
    });
  }, [projects, colFilters, lookups]);

  // NIT Date / Last Updated three-state sort; the third click restores the
  // sub-stage's own order. Selection still works on the filtered set.
  const { sort: stageSort, toggleSort: toggleStageSort, directionOf: stageDirectionOf } = useTableSort<StageSortKey>();
  const sortedProjects = useMemo(
    () => sortRows(filteredProjects, stageSort, tenderDateSortValue),
    [filteredProjects, stageSort],
  );

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto">
        <ol className="flex min-w-max items-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-1.5">
          {TENDER_SUB_STAGES.map((stage, i) => {
            const count = byStage.get(stage)?.length ?? 0;
            const active = stage === stagesActive;
            return (
              <li key={stage} className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onStageChange(stage)}
                  className={cn(
                    'flex flex-col items-center gap-0.5 rounded-md px-3 py-1.5 text-[11px] font-semibold transition-colors',
                    active
                      ? 'bg-[#1E3A5F] text-white shadow'
                      : 'bg-white text-[#374151] hover:bg-[#EFF6FF] hover:text-[#1E3A5F]',
                  )}
                  aria-pressed={active}
                >
                  <span className="whitespace-nowrap">{stage}</span>
                  <span
                    className={cn(
                      'rounded-full px-1.5 text-[9.5px] font-bold tabular-nums',
                      active ? 'bg-white/20 text-white' : 'bg-[#E5E7EB] text-[#6B7280]',
                    )}
                  >
                    {count}
                  </span>
                </button>
                {i < TENDER_SUB_STAGES.length - 1 ? (
                  <span aria-hidden className="text-[14px] text-[#9CA3AF]">
                    →
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2">
        <div className="flex items-center gap-2 text-[12px]">
          <span className="font-semibold text-[#111827]">Selected:</span>
          <span className="tabular-nums text-[#374151]">
            {selectionCount} of {filteredProjects.length}
          </span>
          {filteredProjects.length > 0 ? (
            <>
              <button
                type="button"
                onClick={() => onSelectAll(filteredProjects.map((p) => p.projectId))}
                className="text-[11px] font-semibold text-[#1D4ED8] hover:underline"
                disabled={busy}
              >
                Select all
              </button>
              {selectionCount > 0 ? (
                <button
                  type="button"
                  onClick={onClearSelection}
                  className="text-[11px] font-semibold text-[#6B7280] hover:text-[#B91C1C] hover:underline"
                  disabled={busy}
                >
                  Clear
                </button>
              ) : null}
            </>
          ) : null}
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
        <div className="flex flex-wrap items-center gap-2">
          {!canTransfer ? (
            <span className="text-[11px] italic text-[#B45309]">
              Read-only — needs Update Projects permission.
            </span>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            onClick={onTransferPrev}
            disabled={!canTransfer || !canPrev || selectionCount === 0 || busy}
            title={!canPrev ? 'Already at the first sub-stage' : undefined}
          >
            ← Transfer to Previous Stage
          </Button>
          <Button
            size="sm"
            onClick={onTransferNext}
            disabled={!canTransfer || !canNext || selectionCount === 0 || busy}
            title={
              atFinalStage
                ? 'Work Order Issued is the final stage — the selected projects will be archived'
                : undefined
            }
          >
            {atFinalStage ? 'Transfer to Next Stage → Archive' : 'Transfer to Next Stage →'}
          </Button>
        </div>
      </div>

      <section className="rounded-lg border border-[#E5E7EB] bg-white shadow-sm">
        <div className="border-b border-[#F3F4F6] bg-[#F9FAFB] px-3 py-2 text-[12px] font-bold text-[#111827]">
          {stagesActive}
          <span className="ml-2 text-[11px] font-normal text-[#6B7280]">
            — {activeFilterCount > 0
              ? `${filteredProjects.length} of ${projects.length} project${projects.length === 1 ? '' : 's'} match ${activeFilterCount} column filter${activeFilterCount === 1 ? '' : 's'}`
              : `${projects.length} project${projects.length === 1 ? '' : 's'}`}
            {stagesActive === FINAL_TENDER_SUB_STAGE ? (
              <span className="ml-2 rounded bg-[#F0FDF4] px-1.5 py-0.5 text-[10px] font-semibold text-[#15803D]">
                ✓ Tender complete — eligible for Construction · Archive to move to the Archived tab
              </span>
            ) : null}
          </span>
        </div>
        {projects.length === 0 ? (
          <p className="px-3 py-6 text-center text-[12.5px] text-[#6B7280]">
            No projects currently in this sub-stage.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] border-collapse text-[12px]">
              <thead>
                <tr className="bg-[#F9FAFB] text-[10.5px] font-bold uppercase tracking-wider text-[#6B7280]">
                  <th className="w-8 px-2 py-2 align-top">
                    <span className="sr-only">Select</span>
                  </th>
                  <th className="px-3 py-2 text-left align-top">
                    <div>Project Name</div>
                    <ColumnFilterText value={colFilters.projectName ?? ''} onChange={(v) => setColFilter('projectName', v)} />
                  </th>
                  <th className="px-3 py-2 text-left align-top">
                    <div>Division</div>
                    <ColumnFilterSelect
                      value={colFilters.division ?? ''}
                      onChange={(v) => setColFilter('division', v)}
                      options={divisionOptions.map((d) => ({ value: d, label: d }))}
                    />
                  </th>
                  <th className="px-3 py-2 text-left align-top">
                    <div>Scheme</div>
                    <ColumnFilterSelect
                      value={colFilters.scheme ?? ''}
                      onChange={(v) => setColFilter('scheme', v)}
                      options={schemeOptions.map((s) => ({ value: s, label: s }))}
                    />
                  </th>
                  <th className="px-3 py-2 text-left align-top">
                    <div>Contractor</div>
                    <ColumnFilterText value={colFilters.contractor ?? ''} onChange={(v) => setColFilter('contractor', v)} />
                  </th>
                  <th className="px-3 py-2 text-left align-top">
                    <div>NIT Number</div>
                    <ColumnFilterText value={colFilters.nitNumber ?? ''} onChange={(v) => setColFilter('nitNumber', v)} />
                  </th>
                  <th className="px-3 py-2 text-left align-top" aria-sort={ariaSortOf(stageDirectionOf('nitDate'))}>
                    <SortableHeading
                      label="NIT Date"
                      direction={stageDirectionOf('nitDate')}
                      onToggle={() => toggleStageSort('nitDate')}
                    />
                  </th>
                  {isNitPublished ? (
                    <th className="px-3 py-2 text-left align-top">
                      <span className="sr-only">NIT actions</span>
                    </th>
                  ) : null}
                  <th className="px-3 py-2 text-left align-top" aria-sort={ariaSortOf(stageDirectionOf('lastUpdated'))}>
                    <SortableHeading
                      label="Last Updated"
                      direction={stageDirectionOf('lastUpdated')}
                      onToggle={() => toggleStageSort('lastUpdated')}
                    />
                  </th>
                  <th className="px-3 py-2 text-left align-top">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredProjects.length === 0 ? (
                  <tr>
                    <td
                      colSpan={columnCount}
                      className="px-3 py-6 text-center text-[#6B7280]"
                    >
                      No projects match the current column filters.
                    </td>
                  </tr>
                ) : (
                  sortedProjects.map((p) => (
                    <StageProjectRow
                      key={p.projectId}
                      project={p}
                      lookups={lookups}
                      checked={selectedIds.has(p.projectId)}
                      onToggle={() => onToggleSelect(p.projectId)}
                      disableCheckbox={!canTransfer || busy}
                      isNitPublished={isNitPublished}
                      canEditNit={canTransfer}
                      onOpenProject={onOpenProject}
                      canArchive={canTransfer && !busy && atFinalStage}
                      canRetender={canTransfer && !busy}
                      archiveDisabledReason={
                        !canTransfer
                          ? 'Read-only — needs Update Projects permission'
                          : !atFinalStage
                            ? `Archive is available once the project reaches ${FINAL_TENDER_SUB_STAGE}; use Re-tender to archive an unfinished tender`
                            : undefined
                      }
                      onArchive={() => onArchive(p)}
                      onRetender={() => onRetender(p)}
                    />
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

/* ─────────────────────────────────────────────────────────────────────────
 * StageProjectRow — one row inside the Project Stages tab's table.
 *
 * Splits out its own state so NIT edits stay local (no lifting drafts up
 * to the parent). When the active sub-stage is NIT Published we render an
 * inline text + date input pair + a Save button that only lights up when
 * the row is dirty. Elsewhere the NIT columns render read-only with the
 * "Yet to be Published / Yet to Declare" placeholders.
 * ──────────────────────────────────────────────────────────────────────── */

function StageProjectRow({
  project, lookups, checked, onToggle, disableCheckbox,
  isNitPublished, canEditNit, onOpenProject,
  canArchive, canRetender, archiveDisabledReason, onArchive, onRetender,
}: {
  project: ProjectListItem;
  lookups: Lookups | undefined;
  checked: boolean;
  onToggle: () => void;
  disableCheckbox: boolean;
  isNitPublished: boolean;
  canEditNit: boolean;
  onOpenProject: (projectId: string) => void;
  /** Task 4 — Archive: only at Work Order Issued, only with update rights. */
  canArchive: boolean;
  /** Task 4 — Re-tender: any sub-stage, only with update rights. */
  canRetender: boolean;
  archiveDisabledReason: string | undefined;
  onArchive: () => void;
  onRetender: () => void;
}): JSX.Element {
  const schemeNames = schemeNamesOf(project, lookups);
  const division = project.divisionId
    ? lookups?.divisions.find((d) => d.divisionId === project.divisionId)?.divisionName ?? '—'
    : '—';
  const [updateNit, nitState] = useUpdateProjectNitMutation();
  const [nitNumber, setNitNumber] = useState<string>(project.nitNumber ?? '');
  const [nitDate, setNitDate] = useState<string>(project.nitDate ?? '');
  const [saveErr, setSaveErr] = useState<string | null>(null);

  // Server value can shift under us (e.g. after a bulk transfer refetch or
  // audit tag invalidation). Re-hydrate the row's local edits from the
  // authoritative list-item so the display stays consistent.
  useEffect(() => {
    setNitNumber(project.nitNumber ?? '');
    setNitDate(project.nitDate ?? '');
  }, [project.nitNumber, project.nitDate]);

  const dirty =
    (project.nitNumber ?? '') !== nitNumber || (project.nitDate ?? '') !== nitDate;

  const handleSave = async (): Promise<void> => {
    setSaveErr(null);
    try {
      await updateNit({
        projectId: project.projectId,
        body: {
          nitNumber: nitNumber.trim() === '' ? null : nitNumber.trim(),
          nitDate: nitDate === '' ? null : nitDate,
        },
      }).unwrap();
    } catch (err) {
      setSaveErr(readError(err));
    }
  };

  return (
    <tr
      className={cn(
        'border-b border-[#F3F4F6]',
        checked ? 'bg-[#EFF6FF]' : 'hover:bg-[#F0F7FF]',
      )}
    >
      <td className="px-2 py-2 text-center">
        <input
          type="checkbox"
          checked={checked}
          onChange={onToggle}
          aria-label={`Select ${project.projectName}`}
          className="h-3.5 w-3.5 cursor-pointer accent-[#1D4ED8]"
          disabled={disableCheckbox}
        />
      </td>
      <td className="px-3 py-2 font-semibold">
        <button
          type="button"
          onClick={() => onOpenProject(project.projectId)}
          className="text-left text-[#1D4ED8] hover:underline"
          title="Open project details"
        >
          {project.projectName}
        </button>
      </td>
      <td className="px-3 py-2 text-[#374151]">{division}</td>
      <td className="px-3 py-2 text-[#374151]">
        {schemeNames.length > 0 ? schemeNames.join(', ') : '—'}
      </td>
      <td className="px-3 py-2 text-[#374151]">{project.contractor ?? '—'}</td>

      {/* NIT Number cell — editable only during NIT Published */}
      <td className="px-3 py-2">
        {isNitPublished ? (
          <input
            type="text"
            value={nitNumber}
            onChange={(e) => setNitNumber(e.target.value)}
            placeholder="e.g. NIT/BUIDCO/2026/07"
            className="h-8 w-40 rounded border border-[#D1D5DB] bg-white px-2 text-[12px] disabled:cursor-not-allowed disabled:bg-[#F9FAFB]"
            disabled={!canEditNit || nitState.isLoading}
          />
        ) : (
          <NitReadOnly value={project.nitNumber} kind="number" />
        )}
      </td>

      {/* NIT Date cell — editable only during NIT Published */}
      <td className="px-3 py-2">
        {isNitPublished ? (
          <input
            type="date"
            value={nitDate}
            onChange={(e) => setNitDate(e.target.value)}
            className="h-8 w-36 rounded border border-[#D1D5DB] bg-white px-2 text-[12px] disabled:cursor-not-allowed disabled:bg-[#F9FAFB]"
            disabled={!canEditNit || nitState.isLoading}
          />
        ) : (
          <NitReadOnly value={project.nitDate} kind="date" />
        )}
      </td>

      {/* Save button — only rendered during NIT Published */}
      {isNitPublished ? (
        <td className="px-3 py-2">
          <div className="flex flex-col items-start gap-1">
            <Button
              size="xs"
              onClick={() => void handleSave()}
              disabled={!canEditNit || nitState.isLoading || !dirty}
              title={
                !canEditNit
                  ? 'Read-only — needs Update Projects permission'
                  : !dirty
                    ? 'No changes to save'
                    : undefined
              }
            >
              {nitState.isLoading ? 'Saving…' : dirty ? 'Save' : '✓ Saved'}
            </Button>
            {saveErr ? (
              <span className="text-[10.5px] text-[#B91C1C]">{saveErr}</span>
            ) : null}
          </div>
        </td>
      ) : null}

      <td className="px-3 py-2 tabular-nums text-[#6B7280]">
        {project.lastUpdated ? formatDate(project.lastUpdated.slice(0, 10)) : '—'}
      </td>

      {/* Task 4 — row actions. Transfer to Previous / Next Stage stay on the
          toolbar above (they act on the selection); these act on this row,
          each behind a confirmation dialog. */}
      <td className="px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="xs"
            variant="outline"
            onClick={onRetender}
            disabled={!canRetender}
            title={canRetender ? 'Close this tender and move the project to Archived as Re-tendered' : 'Read-only — needs Update Projects permission'}
            aria-label={`Re-tender ${project.projectName}`}
            className="border-[#FCD34D] text-[#92400E] hover:bg-[#FFFBEB]"
          >
            ↻ Re-tender
          </Button>
          <Button
            size="xs"
            variant="outline"
            onClick={onArchive}
            disabled={!canArchive}
            title={canArchive ? 'Move this completed tender to Archived' : archiveDisabledReason}
            aria-label={`Archive ${project.projectName}`}
            className="border-[#86EFAC] text-[#166534] hover:bg-[#F0FDF4]"
          >
            ⤓ Archive
          </Button>
        </div>
      </td>
    </tr>
  );
}

/**
 * Render helper — actual NIT value in text-000 or the placeholder styled in
 * amber italic so users see the difference between "not yet entered" and
 * a real value at a glance.
 */
function NitReadOnly({
  value,
  kind,
}: {
  value: string | null;
  kind: 'number' | 'date';
}): JSX.Element {
  if (!value || value.trim() === '') {
    const placeholder = kind === 'number' ? displayNitNumber(null) : displayNitDate(null);
    return <span className="italic text-[#B45309]">{placeholder}</span>;
  }
  if (kind === 'date') {
    return <span className="tabular-nums text-[#111827]">{formatDate(value)}</span>;
  }
  return <span className="text-[#111827]">{value}</span>;
}

function readError(err: unknown, fallback = 'Something went wrong. Please retry.'): string {
  if (err && typeof err === 'object' && 'data' in err) {
    const data = (err as { data?: unknown }).data;
    if (data && typeof data === 'object' && 'error' in data) {
      const e = (data as {
        error?: { message?: string; details?: { fieldErrors?: Record<string, string[] | undefined> } };
      }).error;
      // A validation failure's useful text is in the field errors (e.g. the
      // re-tender reason being too short), not the generic summary.
      const fieldMsg = Object.values(e?.details?.fieldErrors ?? {}).flat()[0];
      if (fieldMsg) return fieldMsg;
      if (e?.message) return e.message;
    }
  }
  return fallback;
}
