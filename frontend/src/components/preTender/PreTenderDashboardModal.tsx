import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useGetLookupsQuery } from '../../app/api/lookupsApi';
import {
  useCreatePreTenderProjectMutation,
  useGetPreTenderHistoryQuery,
  useListPreTenderProjectsQuery,
  useSavePreTenderFieldsMutation,
  useSavePreTenderRemarksMutation,
  useTransferPreTenderStageMutation,
  useTransferPreTenderToTenderMutation,
  useUploadPreTenderBoqMutation,
} from '../../app/api/preTenderApi';
import { useAppSelector } from '../../app/hooks';
import { useSectionHistory } from '../../hooks/useSectionHistory';
import { selectCurrentUser } from '../../features/auth/authSlice';
import {
  LAST_STAGE,
  PRE_TENDER_STAGES,
  STAGE_INDEX,
  TENDER_ENTRY_SUBSTAGE,
  delayInfo,
  fmtDate,
  includesCI,
  missingForStage,
  plural,
  stageDef,
  stageLabel,
  todayISO,
  type StageField,
} from '../../features/preTender/preTenderStages';
import type { Lookups } from '../../types/api';
import type { MoveResult, PreTenderFieldKey, PreTenderProject, PreTenderStageKey } from '../../types/preTender';
import { ProjectProfileModal } from '../projects/ProjectProfileModal';
import { PreTenderHistoryContent, documentHref } from './PreTenderHistoryContent';
import { nameFromColumn } from '../../lib/a11y';
import { ariaSortOf, nextSortState, sortRows, type SortState, type SortValue } from '../../lib/tableSort';
import { SortableHeading } from '../ui/SortableHeading';
import { BackButton } from '../ui/BackButton';
import './preTenderDashboard.css';

/**
 * Pre-Tender Dashboard (bhaveshTask.md), built on the reference
 * PreTenderDashboard.jsx: header band, Dashboard / Project Stages tabs,
 * pending box, stage cards, filters, filterable tables, stage chips,
 * selection bar, dialogs, history drawer and toasts — connected to the real
 * API (no demo data). Docked beside the sidebar exactly like the Tender
 * Dashboard, which it hands projects to at "NIT Published".
 */

interface Props {
  open: boolean;
  onClose: () => void;
}

type Toast = { kind: 'ok' | 'err'; text: string };
type DialogState =
  | { type: 'reason'; ids: string[]; title: string; label: string; optional?: boolean; danger?: boolean; action: (r: string) => void }
  | { type: 'confirm'; title: string; text: string; action: () => void }
  | { type: 'failures'; failed: MoveResult['failed']; movedCount: number; verb: string };

const MAX_PDF_BYTES = 10 * 1024 * 1024;

function readError(err: unknown, fallback = 'Something went wrong'): string {
  if (err && typeof err === 'object' && 'data' in err) {
    const data = (err as { data?: { error?: { message?: string; details?: { fieldErrors?: Record<string, string[]> } } } }).data;
    const fieldMsg = Object.values(data?.error?.details?.fieldErrors ?? {}).flat()[0];
    if (fieldMsg) return fieldMsg;
    if (data?.error?.message) return data.error.message;
    if ((err as { status?: unknown }).status === 413) return 'The file is larger than the server allows.';
  }
  return fallback;
}

export function PreTenderDashboardModal({ open, onClose }: Props): JSX.Element | null {
  const user = useAppSelector(selectCurrentUser);
  // Same rule as the Tender Dashboard: MD, or "Can update projects".
  const canUpdate = user?.role === 'MD' || Boolean(user?.canUpdateProjects);
  // Registering a project is a Fixed Input: MD, or Admin with "Can create projects".
  const canCreate = user?.role === 'MD' || (user?.role === 'Admin' && Boolean(user?.canCreateProjects));

  const list = useListPreTenderProjectsQuery(undefined, { skip: !open });
  const lookups = useGetLookupsQuery(undefined, { skip: !open });
  const [createProject] = useCreatePreTenderProjectMutation();
  const [saveFields] = useSavePreTenderFieldsMutation();
  const [saveRemarks] = useSavePreTenderRemarksMutation();
  const [transferStage] = useTransferPreTenderStageMutation();
  const [transferToTender] = useTransferPreTenderToTenderMutation();
  const [uploadBoq] = useUploadPreTenderBoqMutation();

  const [tab, setTab] = useState<'dashboard' | 'stages'>('dashboard');
  // The Dashboard tab's stage card ('ALL' = Cumulative Pending). Held here,
  // not in DashboardTab, so Back can return to it; reset whenever the
  // Dashboard tab is left or the panel closes, as when it was local state.
  const [card, setCard] = useState<PreTenderStageKey | 'ALL'>('ALL');
  const [stagesTabStage, setStagesTabStage] = useState<PreTenderStageKey>(PRE_TENDER_STAGES[0]!.key);
  const [toast, setToast] = useState<Toast | null>(null);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [openProjectId, setOpenProjectId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const projects = useMemo(() => list.data?.items ?? [], [list.data]);
  // PDs are scoped by the server; the Division filter is shown locked.
  const lockedDivision =
    user?.role === 'PD' && user.divisionId !== undefined
      ? lookups.data?.divisions.find((d) => d.divisionId === user.divisionId)?.divisionName ?? null
      : null;

  // Back (bhaveshTask.md) walks back through the sections visited in this
  // panel — tab, stage card, the stage shown under Project Stages — and only
  // then closes it, returning to the page underneath.
  const sections = useSectionHistory(
    { tab, card, stagesTabStage },
    (s) => {
      setTab(s.tab);
      setCard(s.card);
      setStagesTabStage(s.stagesTabStage);
    },
    { active: open, register: false },
  );
  const goBack = (): void => {
    if (!sections.back()) onClose();
  };

  useEffect(() => {
    if (!open) {
      setTab('dashboard');
      setCard('ALL');
      setDialog(null);
      setHistoryFor(null);
      setShowCreate(false);
      setOpenProjectId(null);
      setToast(null);
    }
  }, [open]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  // Escape closes the panel only when nothing is open on top of it.
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !dialog && !historyFor && !showCreate && !openProjectId) onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open, onClose, dialog, historyFor, showCreate, openProjectId]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;

  const run = async <T,>(fn: () => Promise<T>, okMsg?: string): Promise<T | null> => {
    setBusy(true);
    try {
      const res = await fn();
      if (okMsg) setToast({ kind: 'ok', text: okMsg });
      return res;
    } catch (e) {
      setToast({ kind: 'err', text: readError(e) });
      return null;
    } finally {
      setBusy(false);
    }
  };

  const report = (res: MoveResult, verb: string): void => {
    if (res.failed.length) setDialog({ type: 'failures', failed: res.failed, movedCount: res.moved.length, verb });
    else setToast({ kind: 'ok', text: `${res.moved.length} project(s) ${verb}` });
  };
  const doTransfer = async (ids: string[], direction: 'next' | 'previous' | 'sendBack', remarks?: string): Promise<void> => {
    const res = await run(() =>
      transferStage({ projectIds: ids, direction, fromStage: stagesTabStage, ...(remarks ? { remarks } : {}) }).unwrap(),
    );
    if (!res) return;
    report(res, direction === 'next' ? 'moved to the next stage' : direction === 'sendBack' ? 'sent back' : 'moved to the previous stage');
  };
  const doTransferToTender = async (ids: string[]): Promise<void> => {
    const res = await run(() => transferToTender({ projectIds: ids }).unwrap());
    if (!res) return;
    report(res, `transferred to the Tender Dashboard (${TENDER_ENTRY_SUBSTAGE})`);
  };
  const doSaveFields = async (id: string, fields: Partial<Record<PreTenderFieldKey, string>>): Promise<boolean> => {
    const res = await run(() => saveFields({ projectId: id, fields }).unwrap().then(() => true), 'Saved');
    return res === true;
  };
  const doSaveRemarks = async (id: string, remarks: string): Promise<void> => {
    await run(() => saveRemarks({ projectId: id, remarks: remarks.trim() || null }).unwrap(), 'Remarks saved');
  };
  const doUploadBoq = async (id: string, file: File): Promise<void> => {
    await run(() => uploadBoq({ projectId: id, file }).unwrap(), 'BOQ document uploaded');
  };
  const doCreate = async (data: { projectName: string; divisionId: number; department: string; schemeId: number; sectorId: number }): Promise<void> => {
    const res = await run(
      () =>
        createProject({
          projectName: data.projectName,
          divisionId: data.divisionId,
          schemeIds: [data.schemeId],
          sectorId: data.sectorId,
          ...(data.department.trim() ? { department: data.department.trim() } : {}),
        }).unwrap(),
      'Project created at DPR – Consultant Hiring',
    );
    if (res) setShowCreate(false);
  };

  return (
    // Docked below the top bar and beside the sidebar, like the Tender Dashboard.
    <div
      className="fixed inset-0 top-[var(--topnav-h,100px)] z-50 flex flex-col overflow-hidden border-t border-[#E5E7EB] bg-white lg:left-[var(--sidebar-w,220px)] lg:border-l"
      role="dialog"
      aria-label="Pre-Tender Dashboard"
    >
      <div className="ptd docked">
        <header className="ptd-band">
          <div className="flex min-w-0 items-center gap-3">
            <BackButton tone="dark" onClick={goBack} title="Back to the previous section or page" testId="pre-tender-back" />
            <div className="min-w-0">
              <div className="ptd-eyebrow">
                <span aria-hidden>📋</span> Pre-Tender Workflow
              </div>
              <h2 className="ptd-title">Pre-Tender Dashboard</h2>
            </div>
          </div>
          <div className="ptd-band-actions">
            {canCreate && canUpdate ? (
              <button type="button" className="ptd-band-btn" onClick={() => setShowCreate(true)}>
                + New Project
              </button>
            ) : null}
            <span className="ptd-count-pill">{plural(projects.length)} in pre-tender</span>
            <button type="button" className="ptd-band-btn" onClick={onClose}>
              ✕ Close
            </button>
          </div>
        </header>

        <nav className="ptd-tabs" role="tablist">
          {([
            ['dashboard', 'Dashboard'],
            ['stages', 'Project Stages'],
          ] as const).map(([k, l]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              className={`ptd-tab ${tab === k ? 'on' : ''}`}
              onClick={() => {
                setTab(k);
                if (k !== 'dashboard') setCard('ALL');
              }}
            >
              {l}
            </button>
          ))}
        </nav>

        <div className="ptd-body">
          {list.isError ? (
            <div className="ptd-alert">
              {readError(list.error, 'Could not load projects')}{' '}
              <button type="button" className="btn-outline sm" onClick={() => void list.refetch()}>
                Retry
              </button>
            </div>
          ) : null}
          {list.isLoading ? (
            <div className="ptd-empty">Loading projects…</div>
          ) : tab === 'dashboard' ? (
            <DashboardTab
              card={card}
              setCard={setCard}
              projects={projects}
              lockedDivision={lockedDivision}
              canUpdate={canUpdate}
              onOpenProject={setOpenProjectId}
              onSaveRemarks={doSaveRemarks}
              onHistory={setHistoryFor}
            />
          ) : (
            <StagesTab
              stage={stagesTabStage}
              setStage={setStagesTabStage}
              projects={projects}
              canUpdate={canUpdate}
              busy={busy}
              lockedDivision={lockedDivision}
              onOpenProject={setOpenProjectId}
              onSaveFields={doSaveFields}
              onUploadBoq={doUploadBoq}
              onHistory={setHistoryFor}
              onWarn={(text) => setToast({ kind: 'err', text })}
              onNext={(ids) => void doTransfer(ids, 'next')}
              onPrev={(ids) =>
                setDialog({
                  type: 'reason',
                  ids,
                  title: 'Transfer to Previous Stage',
                  label: 'Reason (optional)',
                  optional: true,
                  action: (r) => void doTransfer(ids, 'previous', r),
                })
              }
              onSendBack={(id) =>
                setDialog({
                  type: 'reason',
                  ids: [id],
                  title: 'Send back for revision',
                  label: 'Reason for sending back (mandatory)',
                  danger: true,
                  action: (r) => void doTransfer([id], 'sendBack', r),
                })
              }
              onToTender={(ids) =>
                setDialog({
                  type: 'confirm',
                  title: 'Transfer to Tender Dashboard',
                  text: `Move ${ids.length} project(s) to the Tender Dashboard at “${TENDER_ENTRY_SUBSTAGE}”? They will leave the Pre-Tender Dashboard. Their pre-tender history is kept.`,
                  action: () => void doTransferToTender(ids),
                })
              }
            />
          )}
        </div>

        {showCreate ? (
          <CreateDialog lookups={lookups.data} lockedDivisionId={user?.role === 'PD' ? user.divisionId ?? null : null} busy={busy} onCancel={() => setShowCreate(false)} onCreate={(d) => void doCreate(d)} />
        ) : null}
        {dialog?.type === 'reason' ? (
          <ReasonDialog
            {...dialog}
            onCancel={() => setDialog(null)}
            onSubmit={(r) => {
              const a = dialog.action;
              setDialog(null);
              a(r);
            }}
          />
        ) : null}
        {dialog?.type === 'confirm' ? (
          <ConfirmDialog
            title={dialog.title}
            text={dialog.text}
            onCancel={() => setDialog(null)}
            onConfirm={() => {
              const a = dialog.action;
              setDialog(null);
              a();
            }}
          />
        ) : null}
        {dialog?.type === 'failures' ? <FailuresDialog {...dialog} onClose={() => setDialog(null)} /> : null}
        {historyFor ? <HistoryDrawer projectId={historyFor} onClose={() => setHistoryFor(null)} /> : null}
        {toast ? (
          <div className={`ptd-toast ${toast.kind}`} role="status">
            {toast.text}
          </div>
        ) : null}
      </div>

      {/* The existing Project Profile, stacked on top (same as the Tender Dashboard). */}
      <ProjectProfileModal projectId={openProjectId} onClose={() => setOpenProjectId(null)} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Dashboard tab                                                       */
/* ------------------------------------------------------------------ */

const EMPTY_TOP = { stage: '', division: '', scheme: '', sector: '', delay: '' };
const EMPTY_COL = { name: '', division: '', department: '', scheme: '', stage: '', delay: '' };

type Row = PreTenderProject & { inStage: number | null; overdue: number | null };
type SortKey = 'name' | 'division' | 'stage' | 'inStage' | 'overdue' | 'updatedOn';

/**
 * The table's default order (most overdue first). It applies whenever no
 * column sort is chosen, which is what the third click of a three-state sort
 * icon (Days in Stage / Delay) returns to.
 */
const DEFAULT_SORT: SortState<SortKey> = { key: 'overdue', dir: 'desc' };

function preTenderSortValue(p: Row, key: SortKey): SortValue {
  switch (key) {
    case 'name':
      return p.projectName;
    case 'division':
      return p.divisionName;
    case 'stage':
      return STAGE_INDEX[p.stage];
    case 'inStage':
      return p.inStage;
    case 'overdue':
      return p.overdue;
    case 'updatedOn':
      return p.updatedAt;
  }
}

const delayPass = (p: Row, v: string): boolean =>
  !v || (v === 'delayed' ? (p.overdue ?? 0) > 0 : v === 'ontrack' ? p.overdue === 0 : (p.overdue ?? 0) > Number(v));

function uniq(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.filter((v): v is string => Boolean(v)))].sort();
}

function DashboardTab({
  card,
  setCard,
  projects,
  lockedDivision,
  canUpdate,
  onOpenProject,
  onSaveRemarks,
  onHistory,
}: {
  card: PreTenderStageKey | 'ALL';
  setCard: (card: PreTenderStageKey | 'ALL') => void;
  projects: PreTenderProject[];
  lockedDivision: string | null;
  canUpdate: boolean;
  onOpenProject: (id: string) => void;
  onSaveRemarks: (id: string, v: string) => Promise<void>;
  onHistory: (id: string) => void;
}): JSX.Element {
  const [top, setTop] = useState({ ...EMPTY_TOP, division: lockedDivision ?? '' });
  const [col, setCol] = useState(EMPTY_COL);
  // null = no column sort chosen → DEFAULT_SORT order.
  const [sort, setSort] = useState<SortState<SortKey> | null>(null);

  useEffect(() => {
    if (lockedDivision) setTop((t) => ({ ...t, division: lockedDivision }));
  }, [lockedDivision]);

  const counts = useMemo(() => {
    const c = Object.fromEntries(PRE_TENDER_STAGES.map((s) => [s.key, { total: 0, late: 0 }])) as Record<PreTenderStageKey, { total: number; late: number }>;
    for (const p of projects) {
      const bucket = c[p.stage];
      if (!bucket) continue;
      bucket.total++;
      if ((delayInfo(p).overdue ?? 0) > 0) bucket.late++;
    }
    return c;
  }, [projects]);

  const divisionOpts = uniq(projects.map((p) => p.divisionName));
  const schemeOpts = uniq(projects.flatMap((p) => p.schemeNames));
  const sectorOpts = uniq(projects.map((p) => p.sectorName));

  const rows = useMemo(() => {
    const r: Row[] = projects
      .map((p) => ({ ...p, ...delayInfo(p) }))
      .filter((p) => card === 'ALL' || p.stage === card)
      .filter((p) => !top.stage || p.stage === top.stage)
      .filter((p) => !top.division || p.divisionName === top.division)
      .filter((p) => !top.scheme || p.schemeNames.includes(top.scheme))
      .filter((p) => !top.sector || p.sectorName === top.sector)
      .filter((p) => delayPass(p, top.delay))
      .filter((p) => includesCI(p.projectName, col.name) && includesCI(p.department, col.department))
      .filter((p) => (!col.division || p.divisionName === col.division) && (!col.scheme || p.schemeNames.includes(col.scheme)) && (!col.stage || p.stage === col.stage))
      .filter((p) => delayPass(p, col.delay));
    // Blank values (no stage date / no target) stay at the bottom either way.
    return sortRows(r, sort ?? DEFAULT_SORT, preTenderSortValue);
  }, [projects, card, top, col, sort]);

  const setT = (k: keyof typeof EMPTY_TOP) => (e: React.ChangeEvent<HTMLSelectElement>) => setTop((f) => ({ ...f, [k]: e.target.value }));
  const setC = (k: keyof typeof EMPTY_COL) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setCol((f) => ({ ...f, [k]: e.target.value }));
  const reset = (): void => {
    setCard('ALL');
    setTop({ ...EMPTY_TOP, division: lockedDivision ?? '' });
    setCol(EMPTY_COL);
  };
  const tableTitle = card === 'ALL' ? 'Cumulative Pending Projects' : stageLabel(card);

  return (
    <section>
      <button type="button" className={`ptd-pending ${card === 'ALL' ? 'on' : ''}`} onClick={() => setCard('ALL')}>
        <div>
          <div className="ptd-pending-title">CUMULATIVE PENDING PROJECTS</div>
          <div className="ptd-pending-sub">Projects currently in {PRE_TENDER_STAGES.map((s) => s.label).join(', ')}</div>
        </div>
        <div className="ptd-pending-num">
          <b>{projects.length}</b> Projects
        </div>
      </button>

      <div className="ptd-stage-grid">
        {PRE_TENDER_STAGES.map((s) => (
          <button
            key={s.key}
            type="button"
            className={`ptd-stage-card ${card === s.key ? 'on' : ''}`}
            onClick={() => setCard(s.key)}
            title={`Moves forward when: ${s.gate}`}
            aria-pressed={card === s.key}
          >
            <span className="ptd-stage-name">{s.label}</span>
            <span className="ptd-stage-num">{counts[s.key].total}</span>
            <span className="ptd-stage-foot">Projects · target {s.slaDays} days</span>
            {counts[s.key].late > 0 ? <span className="ptd-stage-late">{counts[s.key].late} beyond target</span> : null}
          </button>
        ))}
      </div>

      <div className="ptd-panel">
        <div className="ptd-panel-head">
          <div>
            <b>{tableTitle}</b> <span className="muted">— {plural(rows.length)}</span>
          </div>
          <button type="button" className="btn-link" onClick={reset}>
            Clear / Reset Filters
          </button>
        </div>

        <div className="ptd-topfilters">
          <label>
            <span>STAGE</span>
            <select value={top.stage} onChange={setT('stage')}>
              <option value="">All</option>
              {PRE_TENDER_STAGES.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>DIVISION</span>
            <select value={top.division} onChange={setT('division')} disabled={Boolean(lockedDivision)}>
              <option value="">All</option>
              {(lockedDivision ? [lockedDivision] : divisionOpts).map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
          <label>
            <span>SCHEME</span>
            <select value={top.scheme} onChange={setT('scheme')}>
              <option value="">All</option>
              {schemeOpts.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
          <label>
            <span>SECTOR</span>
            <select value={top.sector} onChange={setT('sector')}>
              <option value="">All</option>
              {sectorOpts.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
          {/* Same grid as the other filters, as in the Tender Dashboard. */}
          <label>
            <span>DELAY</span>
            <select value={top.delay} onChange={setT('delay')} aria-label="Delay status">
              <option value="">All Projects</option>
              <option value="delayed">Delayed Projects</option>
              <option value="ontrack">On Track Projects</option>
              <option value="15">&gt; 15 days</option>
              <option value="30">&gt; 30 days</option>
              <option value="60">&gt; 60 days</option>
              <option value="90">&gt; 90 days</option>
            </select>
          </label>
        </div>

        <div className="ptd-table-wrap">
          <table className="ptd-table">
            <thead>
              <tr>
                <ColHead label="Project Name" sortKey="name" sort={sort} setSort={setSort}>
                  <input placeholder="Filter..." value={col.name} onChange={setC('name')} />
                </ColHead>
                <ColHead label="Division" sortKey="division" sort={sort} setSort={setSort}>
                  <select value={col.division} onChange={setC('division')}>
                    <option value="">All</option>
                    {divisionOpts.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                </ColHead>
                <ColHead label="DEPARTMENT" caps>
                  <input placeholder="Filter..." value={col.department} onChange={setC('department')} />
                </ColHead>
                <ColHead label="SCHEME" caps>
                  <select value={col.scheme} onChange={setC('scheme')}>
                    <option value="">All</option>
                    {schemeOpts.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                </ColHead>
                <ColHead label="CURRENT STAGE" caps sortKey="stage" sort={sort} setSort={setSort}>
                  <select value={col.stage} onChange={setC('stage')}>
                    <option value="">All</option>
                    {PRE_TENDER_STAGES.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </ColHead>
                <ColHead label="DAYS IN STAGE" caps sortKey="inStage" sort={sort} setSort={setSort} cycle />
                <ColHead label="Delay" sortKey="overdue" sort={sort} setSort={setSort} cycle>
                  <select value={col.delay} onChange={setC('delay')}>
                    <option value="">All</option>
                    <option value="delayed">Delayed</option>
                    <option value="ontrack">On track</option>
                    <option value="15">&gt; 15 d</option>
                    <option value="30">&gt; 30 d</option>
                    <option value="60">&gt; 60 d</option>
                    <option value="90">&gt; 90 d</option>
                  </select>
                </ColHead>
                <ColHead label="LAST UPDATED" caps sortKey="updatedOn" sort={sort} setSort={setSort} cycle />
                <ColHead label="REMARKS" caps />
                <ColHead label="ACTION" caps />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="ptd-empty">
                    {projects.length === 0 ? 'No projects in the Pre-Tender Dashboard yet.' : 'No projects match these filters.'}
                  </td>
                </tr>
              ) : (
                rows.map((p) => (
                  <tr key={p.projectId}>
                    <td className="w-name">
                      <button type="button" className="link" onClick={() => onOpenProject(p.projectId)}>
                        {p.projectName}
                      </button>
                    </td>
                    <td>{p.divisionName ?? '—'}</td>
                    <td className="w-dept">{p.department || '—'}</td>
                    <td className="w-scheme">{p.schemeNames.join(', ') || '—'}</td>
                    <td className="w-stage">{stageLabel(p.stage)}</td>
                    <td>{p.inStage ?? '—'}</td>
                    <td>
                      {p.overdue == null ? '—' : p.overdue > 0 ? <span className="txt-red">{p.overdue}d overdue</span> : <span className="txt-green">On track</span>}
                    </td>
                    <td className="nowrap">{fmtDate(p.updatedAt)}</td>
                    <td className="w-rem">
                      <InlineRemarks value={p.remarks} editable={canUpdate} onSave={(v) => void onSaveRemarks(p.projectId, v)} />
                    </td>
                    <td className="nowrap">
                      <div className="ptd-icon-actions">
                        <button type="button" className="icon-btn" title="Stage history" aria-label={`Stage history of ${p.projectName}`} onClick={() => onHistory(p.projectId)}>
                          🕒
                        </button>
                        <button type="button" className="icon-btn" title="Project details" aria-label={`Project details of ${p.projectName}`} onClick={() => onOpenProject(p.projectId)}>
                          ⓘ
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Project Stages tab                                                  */
/* ------------------------------------------------------------------ */

function StagesTab({
  stage,
  setStage,
  projects,
  canUpdate,
  busy,
  lockedDivision,
  onOpenProject,
  onSaveFields,
  onUploadBoq,
  onHistory,
  onWarn,
  onNext,
  onPrev,
  onSendBack,
  onToTender,
}: {
  stage: PreTenderStageKey;
  setStage: (s: PreTenderStageKey) => void;
  projects: PreTenderProject[];
  canUpdate: boolean;
  busy: boolean;
  lockedDivision: string | null;
  onOpenProject: (id: string) => void;
  onSaveFields: (id: string, fields: Partial<Record<PreTenderFieldKey, string>>) => Promise<boolean>;
  onUploadBoq: (id: string, file: File) => Promise<void>;
  onHistory: (id: string) => void;
  onWarn: (text: string) => void;
  onNext: (ids: string[]) => void;
  onPrev: (ids: string[]) => void;
  onSendBack: (id: string) => void;
  onToTender: (ids: string[]) => void;
}): JSX.Element {
  const [selected, setSelected] = useState<string[]>([]);
  const [col, setCol] = useState({ name: '', division: '', scheme: '' });
  const [drafts, setDrafts] = useState<Record<string, Partial<Record<PreTenderFieldKey, string>>>>({});
  // Last Updated three-state sort (bhaveshTask.md §9); null = the stage's own order.
  const [sort, setSort] = useState<SortState<'updatedOn'> | null>(null);

  const def = stageDef(stage)!;
  const idx = STAGE_INDEX[stage];
  const isLast = stage === LAST_STAGE;
  const inStage = useMemo(() => projects.filter((p) => p.stage === stage), [projects, stage]);
  const rows = sortRows(
    inStage
      .filter((p) => includesCI(p.projectName, col.name))
      .filter((p) => (!col.division || p.divisionName === col.division) && (!col.scheme || p.schemeNames.includes(col.scheme))),
    sort,
    // ISO timestamps order chronologically as text: descending = most recent first.
    (p) => p.updatedAt,
  );
  const divisionOpts = uniq(inStage.map((p) => p.divisionName));
  const schemeOpts = uniq(inStage.flatMap((p) => p.schemeNames));

  useEffect(() => {
    setSelected([]);
    setDrafts({});
    setCol({ name: '', division: '', scheme: '' });
    setSort(null);
  }, [stage]);
  // Projects that moved away drop out of the selection.
  useEffect(() => {
    setSelected((s) => s.filter((id) => inStage.some((r) => r.projectId === id)));
  }, [inStage]);

  const toggle = (id: string): void => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const allOn = rows.length > 0 && rows.every((r) => selected.includes(r.projectId));
  const count = (k: PreTenderStageKey): number => projects.filter((p) => p.stage === k).length;

  const valueOf = (p: PreTenderProject, k: PreTenderFieldKey): string => {
    const d = drafts[p.projectId];
    if (d && k in d) return d[k] ?? '';
    const v = p.fields[k];
    return v === null || v === undefined ? '' : String(v);
  };
  const setDraft = (id: string, k: PreTenderFieldKey, v: string): void => setDrafts((d) => ({ ...d, [id]: { ...(d[id] ?? {}), [k]: v } }));
  const dirty = (id: string): boolean => Boolean(drafts[id]) && Object.keys(drafts[id]!).length > 0;
  const saveRow = async (id: string): Promise<void> => {
    const fields = drafts[id];
    if (!fields) return;
    if (await onSaveFields(id, fields)) {
      setDrafts((d) => {
        const n = { ...d };
        delete n[id];
        return n;
      });
    }
  };

  const guard = (fn: (ids: string[]) => void) => () => {
    if (!selected.length) return;
    if (selected.some(dirty)) {
      onWarn('Save the edited rows before transferring.');
      return;
    }
    fn(selected);
  };

  const colCount = (canUpdate ? 1 : 0) + 3 + def.fields.length + (def.requiresBoqDocument ? 1 : 0) + 3;

  return (
    <section>
      <div className="ptd-chips-wrap">
        <div className="ptd-chips">
          {PRE_TENDER_STAGES.map((s, i) => (
            <Fragment key={s.key}>
              <button type="button" className={`ptd-chip ${stage === s.key ? 'on' : ''}`} onClick={() => setStage(s.key)} aria-pressed={stage === s.key}>
                <span>{s.label}</span>
                <span className="ptd-chip-count">{count(s.key)}</span>
              </button>
              <span className="ptd-chip-arrow" aria-hidden>
                →
              </span>
              {i === PRE_TENDER_STAGES.length - 1 ? (
                <span className="ptd-chip ext" title="First stage of the Tender Dashboard">
                  <span>Tender: {TENDER_ENTRY_SUBSTAGE}</span>
                  <span className="ptd-chip-count">↗</span>
                </span>
              ) : null}
            </Fragment>
          ))}
        </div>
      </div>

      <div className="ptd-selbar">
        <div>
          <b>Selected:</b>&nbsp; {selected.length} of {rows.length}
          {canUpdate && rows.length > 0 ? (
            <button type="button" className="btn-link" onClick={() => setSelected(allOn ? [] : rows.map((r) => r.projectId))}>
              {allOn ? 'Clear selection' : 'Select all'}
            </button>
          ) : null}
        </div>
        {canUpdate ? (
          <div className="ptd-selbar-actions">
            <button type="button" className="btn-outline" disabled={!selected.length || idx === 0 || busy} onClick={guard(onPrev)}>
              ← Transfer to Previous Stage
            </button>
            {isLast ? (
              <button type="button" className="btn-solid green" disabled={!selected.length || busy} onClick={guard(onToTender)}>
                Transfer to Tender Dashboard →
              </button>
            ) : (
              <button type="button" className="btn-solid" disabled={!selected.length || busy} onClick={guard(onNext)}>
                Transfer to Next Stage →
              </button>
            )}
          </div>
        ) : (
          <span className="muted small">Read-only — needs “Can update projects”.</span>
        )}
      </div>

      <div className="ptd-panel">
        <div className="ptd-panel-head">
          <div>
            <b>{def.label}</b> <span className="muted">— {plural(rows.length)}</span>
          </div>
          <span className="muted small">
            Moves forward when: {def.gate} · Target {def.slaDays} days
          </span>
        </div>
        <div className="ptd-table-wrap">
          <table className="ptd-table">
            <thead>
              <tr>
                {canUpdate ? <th className="chk" /> : null}
                <ColHead label="PROJECT NAME" caps>
                  <input placeholder="Filter..." value={col.name} onChange={(e) => setCol((c) => ({ ...c, name: e.target.value }))} />
                </ColHead>
                <ColHead label="DIVISION" caps>
                  <select value={col.division} onChange={(e) => setCol((c) => ({ ...c, division: e.target.value }))} disabled={Boolean(lockedDivision)}>
                    <option value="">All</option>
                    {divisionOpts.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                </ColHead>
                <ColHead label="SCHEME" caps>
                  <select value={col.scheme} onChange={(e) => setCol((c) => ({ ...c, scheme: e.target.value }))}>
                    <option value="">All</option>
                    {schemeOpts.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                </ColHead>
                {def.fields.map((f) => (
                  <ColHead
                    key={f.key}
                    label={
                      <>
                        {f.label.toUpperCase()} {f.required ? <span className="req">*</span> : null}
                      </>
                    }
                    caps
                  />
                ))}
                {def.requiresBoqDocument ? (
                  <ColHead
                    label={
                      <>
                        BOQ DOCUMENT <span className="req">*</span>
                      </>
                    }
                    caps
                  />
                ) : null}
                <th />
                <ColHead label="LAST UPDATED" caps sortKey="updatedOn" sort={sort} setSort={setSort} cycle />
                <ColHead label="ACTIONS" caps />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={colCount} className="ptd-empty">
                    No projects at this stage.
                  </td>
                </tr>
              ) : (
                rows.map((p) => {
                  const merged = { ...p.fields, ...(drafts[p.projectId] ?? {}) };
                  const missing = missingForStage(p.stage, merged, Boolean(p.boqDocument));
                  return (
                    <tr key={p.projectId} className={selected.includes(p.projectId) ? 'sel' : ''}>
                      {canUpdate ? (
                        <td className="chk">
                          <input type="checkbox" aria-label={`Select ${p.projectName}`} checked={selected.includes(p.projectId)} onChange={() => toggle(p.projectId)} />
                        </td>
                      ) : null}
                      <td className="w-name">
                        <button type="button" className="link" onClick={() => onOpenProject(p.projectId)}>
                          {p.projectName}
                        </button>
                      </td>
                      <td>{p.divisionName ?? '—'}</td>
                      <td className="w-scheme">{p.schemeNames.join(', ') || '—'}</td>
                      {def.fields.map((f) => (
                        <td key={f.key}>
                          {canUpdate ? (
                            <FieldInput field={f} value={valueOf(p, f.key)} onChange={(v) => setDraft(p.projectId, f.key, v)} />
                          ) : (
                            <ReadValue field={f} value={p.fields[f.key]} />
                          )}
                        </td>
                      ))}
                      {def.requiresBoqDocument ? (
                        <td>
                          <BoqCell
                            project={p}
                            // Approved freezes the document; the first upload is still allowed (server rule).
                            editable={canUpdate && (p.fields.boqStatus !== 'Approved' || !p.boqDocument)}
                            onUpload={onUploadBoq}
                            onWarn={onWarn}
                          />
                        </td>
                      ) : null}
                      <td className="nowrap">
                        {dirty(p.projectId) ? (
                          <button type="button" className="btn-solid sm" disabled={busy} onClick={() => void saveRow(p.projectId)}>
                            Save
                          </button>
                        ) : missing.length === 0 ? (
                          <span className="ready-badge" title="All mandatory fields are saved — ready to move">
                            ✓ Ready
                          </span>
                        ) : (
                          <span className="pending-badge" title={missing.join('\n')}>
                            {missing.length} pending
                          </span>
                        )}
                      </td>
                      <td className="nowrap">{fmtDate(p.updatedAt)}</td>
                      <td className="nowrap">
                        <div className="ptd-icon-actions">
                          <button type="button" className="icon-btn" title="Stage history" aria-label={`Stage history of ${p.projectName}`} onClick={() => onHistory(p.projectId)}>
                            🕒
                          </button>
                          {canUpdate && idx > 0 ? (
                            <button type="button" className="icon-btn amber" title="Send back for revision" aria-label={`Send back ${p.projectName}`} onClick={() => onSendBack(p.projectId)}>
                              ↩
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Building blocks                                                     */
/* ------------------------------------------------------------------ */

function ColHead<K extends string>({
  label,
  caps,
  sortKey,
  sort,
  setSort,
  cycle,
  children,
}: {
  label: ReactNode;
  caps?: boolean;
  sortKey?: K;
  sort?: SortState<K> | null;
  setSort?: (s: SortState<K> | null) => void;
  /**
   * Three-state sort icon (descending → ascending → table default) instead
   * of the two-state click-the-label sort. Needs a plain-text label.
   */
  cycle?: boolean;
  children?: ReactNode;
}): JSX.Element {
  const on = sortKey !== undefined && sort?.key === sortKey;
  const direction = on ? sort!.dir : null;
  const cycleLabel = cycle && typeof label === 'string' ? label : null;
  return (
    <th
      className={caps ? 'caps' : ''}
      aria-sort={cycleLabel !== null ? ariaSortOf(direction) : on ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}
    >
      {sortKey && setSort && cycleLabel !== null ? (
        <SortableHeading
          label={cycleLabel}
          direction={direction}
          onToggle={() => setSort(nextSortState(sort ?? null, sortKey))}
          className="th-sort"
        />
      ) : sortKey && setSort ? (
        <button type="button" className="th-sort" onClick={() => setSort({ key: sortKey, dir: on && sort!.dir === 'asc' ? 'desc' : 'asc' })}>
          {label}
          <span aria-hidden>{on ? (sort!.dir === 'asc' ? ' ↑' : ' ↓') : ''}</span>
        </button>
      ) : (
        label
      )}
      {children ? (
        <div className="th-filter" ref={(box) => nameFromColumn(box?.querySelector<HTMLElement>('input,select') ?? null)}>
          {children}
        </div>
      ) : null}
    </th>
  );
}

function FieldInput({ field, value, onChange }: { field: StageField; value: string; onChange: (v: string) => void }): JSX.Element {
  if (field.type === 'select') {
    return (
      <select className="cell-inp" value={value} onChange={(e) => onChange(e.target.value)} aria-label={field.label}>
        <option value="">Select…</option>
        {(field.options ?? []).map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    );
  }
  return (
    <input
      className="cell-inp"
      type={field.type === 'textarea' ? 'text' : field.type}
      min={field.type === 'number' ? 0 : undefined}
      step={field.type === 'number' ? '0.01' : undefined}
      max={field.type === 'date' ? todayISO() : undefined}
      maxLength={field.type === 'textarea' ? 2000 : field.type === 'text' ? 200 : undefined}
      value={value}
      placeholder={field.type === 'date' ? undefined : field.label}
      aria-label={field.label}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function ReadValue({ field, value }: { field: StageField; value: string | number | null }): JSX.Element {
  if (value === null || value === '') return <i className="muted">Yet to be entered</i>;
  return <span>{field.type === 'date' ? fmtDate(String(value)) : String(value)}</span>;
}

function BoqCell({
  project,
  editable,
  onUpload,
  onWarn,
}: {
  project: PreTenderProject;
  editable: boolean;
  onUpload: (id: string, file: File) => Promise<void>;
  onWarn: (text: string) => void;
}): JSX.Element {
  const doc = project.boqDocument;
  const href = doc ? documentHref(doc.url) : undefined;
  return (
    <div className="boq-cell">
      {doc && href ? (
        <a className="link" href={href} target="_blank" rel="noopener noreferrer" title={`Uploaded by ${doc.uploadedByLabel}`}>
          📄 {doc.fileName} (v{doc.version})
        </a>
      ) : (
        <i className="muted">Not uploaded</i>
      )}
      {editable ? (
        <input
          type="file"
          accept="application/pdf,.pdf"
          aria-label={`Upload BOQ document for ${project.projectName}`}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) return onWarn('Only PDF documents can be uploaded.');
            if (f.size > MAX_PDF_BYTES) return onWarn('The file is larger than 10 MB.');
            void onUpload(project.projectId, f);
          }}
        />
      ) : null}
    </div>
  );
}

function InlineRemarks({ value, editable, onSave }: { value: string | null; editable: boolean; onSave: (v: string) => void }): JSX.Element {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(value ?? '');
  useEffect(() => setV(value ?? ''), [value]);
  if (!editable) return <span className="remarks-ro" title={value ?? undefined}>{value || '—'}</span>;
  if (!edit) {
    return (
      <button type="button" className="remarks-btn" onClick={() => setEdit(true)} title={value ? `${value}\n\n(click to edit)` : 'Edit remarks'}>
        {value || <i className="muted">Add remark</i>}
      </button>
    );
  }
  return (
    <span className="remarks-edit">
      <input className="cell-inp" value={v} onChange={(e) => setV(e.target.value)} autoFocus maxLength={500} aria-label="Remarks" />
      <button
        type="button"
        className="btn-solid sm"
        onClick={() => {
          onSave(v);
          setEdit(false);
        }}
      >
        Save
      </button>
      <button
        type="button"
        className="btn-outline sm"
        onClick={() => {
          setV(value ?? '');
          setEdit(false);
        }}
        aria-label="Cancel"
      >
        ✕
      </button>
    </span>
  );
}

function Modal({ title, children, onClose, footer }: { title: string; children: ReactNode; onClose: () => void; footer?: ReactNode }): JSX.Element {
  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="ptd-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ptd-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="ptd-modal-head">
          <h3>{title}</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="ptd-modal-body">{children}</div>
        {footer ? <div className="ptd-modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

function ConfirmDialog({ title, text, onCancel, onConfirm }: { title: string; text: string; onCancel: () => void; onConfirm: () => void }): JSX.Element {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn-outline" autoFocus onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn-solid" onClick={onConfirm}>
            Confirm
          </button>
        </>
      }
    >
      <p>{text}</p>
    </Modal>
  );
}

function ReasonDialog({
  title,
  label,
  ids,
  optional,
  danger,
  onCancel,
  onSubmit,
}: {
  title: string;
  label: string;
  ids: string[];
  optional?: boolean;
  danger?: boolean;
  onCancel: () => void;
  onSubmit: (r: string) => void;
}): JSX.Element {
  const [r, setR] = useState('');
  const ok = optional || r.trim().length >= 5;
  return (
    <Modal
      title={title}
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn-outline" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className={`btn-solid ${danger ? 'red' : ''}`} disabled={!ok} onClick={() => onSubmit(r.trim())}>
            Confirm
          </button>
        </>
      }
    >
      <p>{ids.length} project(s) selected.</p>
      <label className="fld">
        <span>{label}</span>
        <textarea rows={3} value={r} onChange={(e) => setR(e.target.value)} autoFocus maxLength={500} />
      </label>
      {!optional && !ok ? <small className="muted">Minimum 5 characters.</small> : null}
    </Modal>
  );
}

function FailuresDialog({ failed, movedCount, verb, onClose }: { failed: MoveResult['failed']; movedCount: number; verb: string; onClose: () => void }): JSX.Element {
  return (
    <Modal
      title="Some projects could not move"
      onClose={onClose}
      footer={
        <button type="button" className="btn-solid" onClick={onClose}>
          OK
        </button>
      }
    >
      <p>
        {movedCount} project(s) {verb}. {failed.length} could not move:
      </p>
      <ul className="ptd-fail">
        {failed.map((f) => (
          <li key={f.projectId}>
            <b>{f.name}</b>
            <ul>
              {f.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function CreateDialog({
  lookups,
  lockedDivisionId,
  busy,
  onCancel,
  onCreate,
}: {
  lookups: Lookups | undefined;
  lockedDivisionId: number | null;
  busy: boolean;
  onCancel: () => void;
  onCreate: (d: { projectName: string; divisionId: number; department: string; schemeId: number; sectorId: number }) => void;
}): JSX.Element {
  const [f, setF] = useState({
    name: '',
    division: lockedDivisionId ? String(lockedDivisionId) : '',
    department: 'Urban Development & Housing Department, Govt. of Bihar',
    scheme: '',
    sector: '',
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const ok = f.name.trim().length >= 5 && f.division && f.scheme && f.sector;
  const divisions = [...(lookups?.divisions ?? [])].sort((a, b) => a.divisionName.localeCompare(b.divisionName));
  return (
    <Modal
      title="New Pre-Tender Project"
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn-outline" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-solid"
            disabled={!ok || busy}
            onClick={() =>
              onCreate({ projectName: f.name.trim(), divisionId: Number(f.division), department: f.department, schemeId: Number(f.scheme), sectorId: Number(f.sector) })
            }
          >
            {busy ? 'Creating…' : 'Create Project'}
          </button>
        </>
      }
    >
      <p className="muted">New projects start at Stage 1 — DPR – Consultant Hiring.</p>
      <label className="fld">
        <span>Project Name *</span>
        <input value={f.name} onChange={set('name')} autoFocus maxLength={300} />
      </label>
      <label className="fld">
        <span>Division *</span>
        <select value={f.division} onChange={set('division')} disabled={Boolean(lockedDivisionId)}>
          <option value="">Select…</option>
          {divisions.map((d) => (
            <option key={d.divisionId} value={d.divisionId}>
              {d.divisionName}
            </option>
          ))}
        </select>
      </label>
      <label className="fld">
        <span>Department</span>
        <input value={f.department} onChange={set('department')} maxLength={150} />
      </label>
      <label className="fld">
        <span>Scheme *</span>
        <select value={f.scheme} onChange={set('scheme')}>
          <option value="">Select…</option>
          {(lookups?.schemes ?? []).map((s) => (
            <option key={s.schemeId} value={s.schemeId}>
              {s.schemeName}
            </option>
          ))}
        </select>
      </label>
      <label className="fld">
        <span>Sector *</span>
        <select value={f.sector} onChange={set('sector')}>
          <option value="">Select…</option>
          {(lookups?.sectors ?? []).map((s) => (
            <option key={s.sectorId} value={s.sectorId}>
              {s.sectorName}
            </option>
          ))}
        </select>
      </label>
      {f.name.trim().length > 0 && f.name.trim().length < 5 ? <small className="muted">Project name: minimum 5 characters.</small> : null}
    </Modal>
  );
}

function HistoryDrawer({ projectId, onClose }: { projectId: string; onClose: () => void }): JSX.Element {
  const q = useGetPreTenderHistoryQuery(projectId);
  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="ptd-overlay right" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="ptd-drawer" role="dialog" aria-label={`History of ${q.data?.projectName ?? 'project'}`}>
        <div className="ptd-modal-head">
          <div className="flex min-w-0 items-center gap-3">
            <BackButton onClick={onClose} title="Back to the Pre-Tender Dashboard" testId="history-back" />
            <h3>Stage History</h3>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="ptd-drawer-body">
          {q.isLoading ? (
            <p className="muted">Loading history…</p>
          ) : q.isError || !q.data ? (
            <p className="txt-red">{readError(q.error, 'Could not load the history.')}</p>
          ) : (
            <PreTenderHistoryContent data={q.data} />
          )}
        </div>
      </aside>
    </div>
  );
}
