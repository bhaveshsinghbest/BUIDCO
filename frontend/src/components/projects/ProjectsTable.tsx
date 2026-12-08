import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ProjectListItem } from '../../types/api';
import type { Lookups } from '../../types/api';
import { useDeleteProjectMutation } from '../../app/api/projectsApi';
import { useAppSelector } from '../../app/hooks';
import { selectCurrentUser } from '../../features/auth/authSlice';
import { displayNitDate, displayNitNumber } from '../../features/tender/tenderWorkflow';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useTableSort } from '../../hooks/useTableSort';
import { daysBetween, formatCurrencyCr, formatDate, formatPercent } from '../../lib/formatters';
import { ariaSortOf, sortRows, type SortState } from '../../lib/tableSort';
import { downloadProjectsExcel, downloadProjectsPdf, downloadProjectsPptx } from '../../lib/projectsExport';
import { matchesDelayWindow, type DelayWindowKey } from '../../lib/projectDelay';
import { remarkStyleOf } from '../../lib/remarkTone';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { ColumnFilterText, ColumnFilterSelect, textMatches, selectMatches, minMatches } from '../ui/ColumnFilter';
import { DelayFilterDropdown } from '../ui/DelayFilterDropdown';
import { SortableHeading } from '../ui/SortableHeading';
import { OmAlertCell } from './OmAlertCell';
import { InsuranceAlertCell } from './InsuranceAlertCell';
import { PbgAlertCell } from './PbgAlertCell';
import { CostOverrunBadge } from './CostOverrunBadge';
import { COST_OVERRUN_FILTER_OPTIONS, costOverrunAmountCr, costOverrunStatus } from '../../lib/projectCost';
import { PriorityBadge } from './PriorityBadge';
import { ProgressBar } from './ProgressBar';
import { ProjectProfileModal } from './ProjectProfileModal';
import { StatusBadge } from './StatusBadge';
import { safeHttpUrl } from '../../lib/safeUrl';

/** Columns match the reference JSX register (with schema-backed field names). */
export interface Column {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  minWidth?: number;
  /**
   * Let this column wrap instead of inheriting the table's default
   * `whitespace-nowrap`. The width cap that makes wrapping actually happen
   * has to be set on the cell's CONTENT, not here: with `table-layout: auto`
   * a cell is sized to fit its content and `max-width` on the <td> is
   * effectively ignored.
   */
  wrap?: boolean;
  defaultVisible?: boolean;
  render: (row: ProjectListItem, index: number, ctx: LookupCtx) => React.ReactNode;
  sortValue?: (row: ProjectListItem) => string | number | null;
  /**
   * Use the three-state sort icon (ascending → descending → default order)
   * instead of the original two-state click-the-label sort. Both share one
   * sort state, so only one column is ever sorted at a time.
   */
  sortCycle?: boolean;
  /** Plain-text/number value used by the Excel/PDF export (render() returns JSX, so exports need their own accessor). */
  exportValue?: (row: ProjectListItem, ctx: LookupCtx, index: number) => string | number;
}

export interface LookupCtx {
  sectorById: Map<number, string>;
  districtById: Map<number, string>;
  schemeById: Map<number, string>;
  divisionById: Map<number, { name: string; regionName: string }>;
}

/** Mirrors PbgAlertCell's label logic in plain text, for export. */
function pbgAlertExportLabel(row: ProjectListItem): string {
  if (!row.pbgExpiryDate) return '—';
  const days = daysBetween(new Date(), row.pbgExpiryDate);
  if (days < 0 || days > 30) return '—';
  return days === 0 ? 'Expires TODAY' : `Expiring in ${days}d`;
}

/** Mirrors InsuranceAlertCell's label logic in plain text, for export. */
function insuranceAlertExportLabel(row: ProjectListItem): string {
  if (!row.insuranceExpiryDate) return '—';
  const days = daysBetween(new Date(), row.insuranceExpiryDate);
  if (days < 0 || days > 30) return '—';
  return days === 0 ? 'Expires TODAY' : `Expiring in ${days}d`;
}

/** Mirrors OmAlertCell's label logic in plain text, for export. */
function omAlertExportLabel(row: ProjectListItem): string {
  if (row.status !== 'Completed' || !row.omApplicable || !row.omStartDate) return '—';
  const endDate = row.omEndDate
    ? new Date(row.omEndDate)
    : row.omPeriodMonths !== null && row.omPeriodMonths !== undefined
      ? (() => {
          const d = new Date(row.omStartDate as string);
          d.setMonth(d.getMonth() + Math.round(row.omPeriodMonths as number));
          return d;
        })()
      : null;
  const daysLeft = endDate ? daysBetween(new Date(), endDate) : null;
  let status: string | null = row.omStatusOverride ?? null;
  if (!status && daysLeft !== null) {
    const startDate = row.omStartDate ? new Date(row.omStartDate) : null;
    if (startDate && new Date() < startDate) status = 'Not Started';
    else if (daysLeft < 0) status = 'Expired';
    else if (daysLeft <= 30) status = 'Expiring Soon';
    else status = 'Ongoing';
  }
  if (!status) return '—';
  if (status === 'Expired' && daysLeft !== null) return `Expired ${Math.abs(daysLeft)}d ago`;
  if (status === 'Expiring Soon' && daysLeft !== null) return `${daysLeft}d left`;
  return status;
}

const COLUMNS: Column[] = [
  {
    key: 'sno',
    label: 'S.No.',
    align: 'center',
    minWidth: 50,
    defaultVisible: true,
    render: (_r, i) => <span className="text-[#9CA3AF] tabular-nums">{i + 1}</span>,
    exportValue: (_r, _ctx, i) => i + 1,
  },
  {
    key: 'projectName',
    label: 'Project Name',
    minWidth: 220,
    defaultVisible: true,
    render: (r) => (
      <span className="font-semibold text-[#1D4ED8]">{r.projectName || '—'}</span>
    ),
    sortValue: (r) => r.projectName,
    exportValue: (r) => r.projectName || '—',
  },
  {
    key: 'city',
    label: 'City',
    minWidth: 100,
    defaultVisible: true,
    render: (r) => r.city ?? '—',
    sortValue: (r) => r.city,
    exportValue: (r) => r.city ?? '—',
  },
  {
    key: 'division',
    label: 'Division',
    minWidth: 130,
    defaultVisible: true,
    render: (r, _i, ctx) =>
      r.divisionId ? (ctx.divisionById.get(r.divisionId)?.name ?? '—') : '—',
    sortValue: (r) => r.divisionId,
    exportValue: (r, ctx) => (r.divisionId ? (ctx.divisionById.get(r.divisionId)?.name ?? '—') : '—'),
  },
  {
    key: 'region',
    label: 'Region',
    minWidth: 110,
    defaultVisible: false,
    render: (r, _i, ctx) =>
      r.divisionId ? (ctx.divisionById.get(r.divisionId)?.regionName ?? '—') : '—',
    // Sort proxies on divisionId (South Bihar IDs precede North Bihar per the
    // migration insert order) so we don't need lookup ctx in sortValue.
    sortValue: (r) => r.divisionId,
    exportValue: (r, ctx) => (r.divisionId ? (ctx.divisionById.get(r.divisionId)?.regionName ?? '—') : '—'),
  },
  {
    key: 'contractor',
    label: 'Contractor',
    minWidth: 160,
    defaultVisible: true,
    render: (r) => (r.contractor ? <span className="truncate">{r.contractor}</span> : '—'),
    sortValue: (r) => r.contractor,
    exportValue: (r) => r.contractor ?? '—',
  },
  {
    key: 'pd',
    label: 'PD',
    minWidth: 90,
    defaultVisible: false,
    render: (r) => r.pd ?? '—',
    sortValue: (r) => r.pd,
    exportValue: (r) => r.pd ?? '—',
  },
  {
    key: 'sectorName',
    label: 'Sector',
    minWidth: 110,
    defaultVisible: true,
    render: (r, _i, ctx) => (r.sectorId ? (ctx.sectorById.get(r.sectorId) ?? '—') : '—'),
    sortValue: (r) => r.sectorId,
    exportValue: (r, ctx) => (r.sectorId ? (ctx.sectorById.get(r.sectorId) ?? '—') : '—'),
  },
  {
    key: 'schemes',
    label: 'Scheme(s)',
    minWidth: 180,
    defaultVisible: true,
    render: (r, _i, ctx) => {
      if (!r.schemes || r.schemes.length === 0) return <span className="text-[#D1D5DB]">—</span>;
      const names = r.schemes.map((id) => ctx.schemeById.get(id) ?? `#${id}`);
      return (
        <div className="flex flex-wrap gap-1">
          {names.map((n) => (
            <span
              key={n}
              className="inline-flex rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D4ED8]"
            >
              {n}
            </span>
          ))}
        </div>
      );
    },
    sortValue: (r) => (r.schemes && r.schemes.length > 0 ? r.schemes[0] ?? null : null),
    exportValue: (r, ctx) =>
      r.schemes && r.schemes.length > 0
        ? r.schemes.map((id) => ctx.schemeById.get(id) ?? `#${id}`).join(', ')
        : '—',
  },
  // Note: 'division' + 'region' columns are defined above, following 'city'.
  {
    key: 'projectStageV2',
    label: 'Stage',
    minWidth: 130,
    defaultVisible: false,
    render: (r) => r.projectStageV2 ?? '—',
    sortValue: (r) => r.projectStageV2,
    exportValue: (r) => r.projectStageV2 ?? '—',
  },
  {
    key: 'contractType',
    label: 'Contract Type',
    minWidth: 140,
    defaultVisible: false,
    render: (r) => r.contractType ?? '—',
    sortValue: (r) => r.contractType,
    exportValue: (r) => r.contractType ?? '—',
  },
  {
    key: 'aaAmountCr',
    label: 'AA (₹ Cr.)',
    minWidth: 110,
    align: 'right',
    defaultVisible: true,
    render: (r) => <span className="tabular-nums">{formatCurrencyCr(r.aaAmountCr)}</span>,
    sortValue: (r) => r.aaAmountCr,
    sortCycle: true,
    exportValue: (r) => formatCurrencyCr(r.aaAmountCr),
  },
  {
    key: 'revisedAaAmountCr',
    label: 'Revised AA (₹ Cr.)',
    minWidth: 130,
    align: 'right',
    defaultVisible: false,
    render: (r) => <span className="tabular-nums">{formatCurrencyCr(r.revisedAaAmountCr)}</span>,
    sortValue: (r) => r.revisedAaAmountCr,
    sortCycle: true,
    exportValue: (r) => formatCurrencyCr(r.revisedAaAmountCr),
  },
  {
    key: 'agreementAmountCr',
    label: 'Agreement (₹ Cr.)',
    minWidth: 130,
    align: 'right',
    defaultVisible: true,
    render: (r) => <span className="tabular-nums">{formatCurrencyCr(r.agreementAmountCr)}</span>,
    sortValue: (r) => r.agreementAmountCr,
    sortCycle: true,
    exportValue: (r) => formatCurrencyCr(r.agreementAmountCr),
  },
  {
    // Sits immediately after the two figures it compares, so the answer is
    // next to the evidence for it.
    key: 'costOverrun',
    label: 'Cost Overrun',
    minWidth: 120,
    align: 'center',
    defaultVisible: true,
    render: (r) => <CostOverrunBadge status={costOverrunStatus(r)} amountCr={costOverrunAmountCr(r)} />,
    // Sort by the amount, not the Yes/No label — "how far over" is the
    // useful ordering, and it keeps N/A rows together at the bottom.
    sortValue: (r) => costOverrunAmountCr(r),
    exportValue: (r) => costOverrunStatus(r),
  },
  {
    key: 'physicalProgressPct',
    label: 'Physical %',
    minWidth: 130,
    defaultVisible: true,
    render: (r) => (
      <ProgressBar value={r.effectivePhysicalPct ?? r.physicalProgressPct} color="#1D4ED8" />
    ),
    sortValue: (r) => r.effectivePhysicalPct ?? r.physicalProgressPct,
    sortCycle: true,
    exportValue: (r) => formatPercent(r.effectivePhysicalPct ?? r.physicalProgressPct),
  },
  {
    key: 'financialProgressCr',
    label: 'Financial (₹ Cr.)',
    minWidth: 130,
    align: 'right',
    defaultVisible: false,
    render: (r) => <span className="tabular-nums">{formatCurrencyCr(r.financialProgressCr)}</span>,
    sortValue: (r) => r.financialProgressCr,
    sortCycle: true,
    exportValue: (r) => formatCurrencyCr(r.financialProgressCr),
  },
  {
    key: 'financialProgressPct',
    label: 'Financial %',
    minWidth: 130,
    defaultVisible: true,
    render: (r) => <ProgressBar value={r.financialProgressPct} color="#22C55E" />,
    sortValue: (r) => r.financialProgressPct,
    sortCycle: true,
    exportValue: (r) => formatPercent(r.financialProgressPct),
  },
  {
    key: 'expectedCompletion',
    label: 'Expected Completion',
    minWidth: 150,
    defaultVisible: true,
    render: (r) =>
      r.expectedCompletionDate ? formatDate(r.expectedCompletionDate) : (r.expectedCompletionRaw ?? '—'),
    sortValue: (r) => r.expectedCompletionDate,
    exportValue: (r) =>
      r.expectedCompletionDate ? formatDate(r.expectedCompletionDate) : (r.expectedCompletionRaw ?? '—'),
  },
  {
    key: 'status',
    label: 'Execution Status',
    minWidth: 140,
    defaultVisible: true,
    render: (r) => <StatusBadge status={r.status} />,
    sortValue: (r) => r.status,
    exportValue: (r) => r.status ?? '—',
  },
  {
    key: 'remark',
    label: 'Outstanding Gap',
    minWidth: 240,
    wrap: true,
    defaultVisible: true,
    render: (r) => {
      if (!r.remark) return <span className="text-[#D1D5DB]">—</span>;
      const style = remarkStyleOf(r.remark);
      return (
        <span
          title={`${style.label}: ${r.remark}`}
          className={cn(
            // max-w + whitespace-normal are what make the text stack inside
            // the cell instead of running under the next column (Task 7).
            'inline-block max-w-[280px] whitespace-normal break-words rounded border px-2 py-1 text-[11px] leading-snug',
            style.chip,
          )}
        >
          {/*
            The tone is named for screen readers on the glyph itself. NOT via
            a `sr-only` span: Tailwind's .sr-only is `position:absolute`, and
            the nearest positioned ancestor here lives OUTSIDE the table's
            horizontal scroll container — so one per row, parked at a static
            offset deep inside a 2800px-wide table, silently stretched the
            document's scrollWidth to 2346px and gave the whole page a
            horizontal scrollbar.
          */}
          <span role="img" aria-label={style.label}>
            {style.icon}
          </span>{' '}
          {r.remark}
        </span>
      );
    },
    sortValue: (r) => r.remark,
    exportValue: (r) => r.remark ?? '—',
  },
  {
    key: 'priority',
    label: 'Priority',
    minWidth: 100,
    align: 'center',
    defaultVisible: true,
    render: (r) => <PriorityBadge priority={r.priority} />,
    sortValue: (r) => r.priority,
    exportValue: (r) => r.priority ?? '—',
  },
  {
    key: 'pbgAlert',
    label: 'PBG Alert',
    minWidth: 150,
    align: 'center',
    defaultVisible: true,
    render: (r) => <PbgAlertCell pbgExpiryDate={r.pbgExpiryDate} />,
    sortValue: (r) => r.pbgExpiryDate,
    exportValue: (r) => pbgAlertExportLabel(r),
  },
  {
    key: 'insuranceAlert',
    label: 'Insurance Alert',
    minWidth: 150,
    align: 'center',
    defaultVisible: true,
    render: (r) => <InsuranceAlertCell insuranceExpiryDate={r.insuranceExpiryDate} />,
    sortValue: (r) => r.insuranceExpiryDate,
    exportValue: (r) => insuranceAlertExportLabel(r),
  },
  {
    key: 'omAlert',
    label: 'O&M Status',
    minWidth: 150,
    align: 'center',
    defaultVisible: true,
    render: (r) => (
      <OmAlertCell
        status={r.status}
        omApplicable={r.omApplicable}
        omStartDate={r.omStartDate}
        omEndDate={r.omEndDate}
        omPeriodMonths={r.omPeriodMonths}
        omStatusOverride={r.omStatusOverride}
      />
    ),
    exportValue: (r) => omAlertExportLabel(r),
  },
  {
    key: 'geoTagging',
    label: 'GeoTag',
    minWidth: 80,
    align: 'center',
    defaultVisible: false,
    render: (r) =>
      safeHttpUrl(r.geoTaggingUrl) ? (
        <a
          href={safeHttpUrl(r.geoTaggingUrl) ?? undefined}
          target="_blank"
          rel="noreferrer noopener"
          className="text-[11px] font-semibold text-[#1D4ED8] hover:underline"
          onClick={(e) => e.stopPropagation()}
        >
          📍 View
        </a>
      ) : (
        <span className="text-[#D1D5DB]">—</span>
      ),
    exportValue: (r) => r.geoTaggingUrl ?? '—',
  },
  {
    // NIT_addition_instructions.md §5/§6 — always show the value or the
    // "Yet to be Published" placeholder so Project Directors can spot rows
    // that still need NIT publication at a glance. Off by default (per the
    // user preference); toggle from the ⚙ Columns picker.
    key: 'nitNumber',
    label: 'NIT Number',
    minWidth: 160,
    defaultVisible: false,
    render: (r) => {
      const val = r.nitNumber;
      return val && val.trim() !== '' ? (
        <span className="text-[#111827]">{val}</span>
      ) : (
        <span className="italic text-[#B45309]">{displayNitNumber(null)}</span>
      );
    },
    sortValue: (r) => r.nitNumber,
  },
  {
    key: 'nitDate',
    label: 'NIT Date',
    minWidth: 130,
    defaultVisible: false,
    render: (r) =>
      r.nitDate ? (
        <span className="tabular-nums text-[#111827]">{formatDate(r.nitDate)}</span>
      ) : (
        <span className="italic text-[#B45309]">{displayNitDate(null)}</span>
      ),
    sortValue: (r) => r.nitDate,
  },
];

/** Same joined-names text the 'schemes' column already exports, reused for its filter. */
function schemesText(row: ProjectListItem, ctx: LookupCtx): string {
  if (!row.schemes || row.schemes.length === 0) return '';
  return row.schemes.map((id) => ctx.schemeById.get(id) ?? `#${id}`).join(', ');
}

/** Mirrors the Project Stage / Contract Type / Execution Status / Priority
 *  option lists already used by ProjectsFilterBar, for consistency. */
const STAGE_OPTIONS = ['Conceptualisation', 'Design', 'Pre-Tender', 'Tender', 'Construction', 'O&M', 'Other'];
const CONTRACT_TYPE_OPTIONS = ['Work Contract', 'Service Contract', 'O&M Contract', 'Others'];
const STATUS_OPTIONS = ['Not Started', 'In Progress', 'Completed', 'On Hold', 'Delayed'];
const PRIORITY_OPTIONS = ['High', 'Medium', 'Low', 'N/A'];

type FilterConfig =
  | { kind: 'text'; getValue: (row: ProjectListItem, ctx: LookupCtx) => string | null | undefined }
  | { kind: 'min'; getValue: (row: ProjectListItem) => number | null | undefined; placeholder: string }
  | {
      kind: 'select';
      getValue: (row: ProjectListItem, ctx: LookupCtx) => string | null | undefined;
      /** `rows` lets a column derive its options from the data actually
       *  present (Task 6) rather than a fixed list — the date columns list
       *  only the years that really occur. Lookup-backed columns ignore it. */
      getOptions: (ctx: LookupCtx, lookups: Lookups | undefined, rows: ProjectListItem[]) => string[];
    };

/* ── Task 6 — categorisers for the four alert/date columns ───────────────
 * Each turns a cell into a small, stable set of choices. The alert columns
 * reuse the very logic their cells render with, so a filter option always
 * means the same thing the badge does. */

/** PBG Alert bucket — mirrors PbgAlertCell's thresholds. */
function pbgAlertCategory(row: ProjectListItem): string {
  if (!row.pbgExpiryDate) return 'No PBG date';
  const days = daysBetween(new Date(), row.pbgExpiryDate);
  if (days < 0) return 'Expired';
  if (days === 0) return 'Expires today';
  if (days <= 30) return 'Expiring in 30 days';
  return 'No alert';
}
const PBG_ALERT_OPTIONS = ['Expired', 'Expires today', 'Expiring in 30 days', 'No alert', 'No PBG date'];

/** Insurance Alert bucket — same thresholds as pbgAlertCategory. */
function insuranceAlertCategory(row: ProjectListItem): string {
  if (!row.insuranceExpiryDate) return 'No insurance date';
  const days = daysBetween(new Date(), row.insuranceExpiryDate);
  if (days < 0) return 'Expired';
  if (days === 0) return 'Expires today';
  if (days <= 30) return 'Expiring in 30 days';
  return 'No alert';
}
const INSURANCE_ALERT_OPTIONS = ['Expired', 'Expires today', 'Expiring in 30 days', 'No alert', 'No insurance date'];

/** O&M status bucket — same derivation omAlertExportLabel uses. */
function omStatusCategory(row: ProjectListItem): string {
  if (row.status !== 'Completed' || !row.omApplicable || !row.omStartDate) return 'Not applicable';
  const endDate = row.omEndDate
    ? new Date(row.omEndDate)
    : row.omPeriodMonths !== null && row.omPeriodMonths !== undefined
      ? (() => {
          const d = new Date(row.omStartDate as string);
          d.setMonth(d.getMonth() + Math.round(row.omPeriodMonths as number));
          return d;
        })()
      : null;
  const daysLeft = endDate ? daysBetween(new Date(), endDate) : null;
  if (row.omStatusOverride) return row.omStatusOverride;
  if (daysLeft === null) return 'Not applicable';
  const startDate = row.omStartDate ? new Date(row.omStartDate) : null;
  if (startDate && new Date() < startDate) return 'Not Started';
  if (daysLeft < 0) return 'Expired';
  if (daysLeft <= 30) return 'Expiring Soon';
  return 'Ongoing';
}
const OM_STATUS_OPTIONS = ['Ongoing', 'Expiring Soon', 'Expired', 'Not Started', 'Not applicable'];

/** Year of a date-ish cell, or null. Used to build the date dropdowns. */
function yearOf(value: string | null | undefined): string | null {
  if (!value) return null;
  const y = String(value).slice(0, 4);
  return /^\d{4}$/.test(y) ? y : null;
}

/** Distinct years present in a column, newest first, plus "Not set". */
function yearOptions(rows: ProjectListItem[], pick: (r: ProjectListItem) => string | null | undefined): string[] {
  const years = new Set<string>();
  let hasBlank = false;
  for (const r of rows) {
    const y = yearOf(pick(r));
    if (y) years.add(y);
    else hasBlank = true;
  }
  const sorted = [...years].sort((a, b) => Number(b) - Number(a));
  return hasBlank ? [...sorted, 'Not set'] : sorted;
}

/**
 * Task: Table Column Filter for Projects — matches the same per-column
 * filter behavior already on the Sectors/Schemes/Divisions/CoS-EoT/
 * Management Action/O&M tables. Lookup-backed selects (District/Division/
 * Region/Sector) filter by the resolved NAME (what the cell actually
 * displays), not the raw id. Columns not listed here (S.No., PBG/O&M alert
 * cells, GeoTag link, dates) are computed/visual/date fields, left
 * unfiltered — consistent with how the other tables treat that class of
 * column.
 */
const FILTER_CONFIG: Record<string, FilterConfig> = {
  projectName: { kind: 'text', getValue: (r) => r.projectName },
  city: { kind: 'text', getValue: (r) => r.city },
  division: {
    kind: 'select',
    getValue: (r, ctx) => (r.divisionId ? (ctx.divisionById.get(r.divisionId)?.name ?? null) : null),
    getOptions: (_ctx, lookups) => (lookups?.divisions ?? []).map((d) => d.divisionName),
  },
  region: {
    kind: 'select',
    getValue: (r, ctx) => (r.divisionId ? (ctx.divisionById.get(r.divisionId)?.regionName ?? null) : null),
    getOptions: (_ctx, lookups) => (lookups?.regions ?? []).map((rg) => rg.regionName),
  },
  contractor: { kind: 'text', getValue: (r) => r.contractor },
  pd: { kind: 'text', getValue: (r) => r.pd },
  sectorName: {
    kind: 'select',
    getValue: (r, ctx) => (r.sectorId ? (ctx.sectorById.get(r.sectorId) ?? null) : null),
    getOptions: (_ctx, lookups) => (lookups?.sectors ?? []).map((s) => s.sectorName),
  },
  schemes: { kind: 'text', getValue: (r, ctx) => schemesText(r, ctx) },
  projectStageV2: { kind: 'select', getValue: (r) => r.projectStageV2, getOptions: () => STAGE_OPTIONS },
  contractType: { kind: 'select', getValue: (r) => r.contractType, getOptions: () => CONTRACT_TYPE_OPTIONS },
  aaAmountCr: { kind: 'min', getValue: (r) => r.aaAmountCr, placeholder: '≥ Cr' },
  revisedAaAmountCr: { kind: 'min', getValue: (r) => r.revisedAaAmountCr, placeholder: '≥ Cr' },
  agreementAmountCr: { kind: 'min', getValue: (r) => r.agreementAmountCr, placeholder: '≥ Cr' },
  physicalProgressPct: { kind: 'min', getValue: (r) => r.effectivePhysicalPct ?? r.physicalProgressPct, placeholder: '≥ %' },
  financialProgressCr: { kind: 'min', getValue: (r) => r.financialProgressCr, placeholder: '≥ Cr' },
  financialProgressPct: { kind: 'min', getValue: (r) => r.financialProgressPct, placeholder: '≥ %' },
  status: { kind: 'select', getValue: (r) => r.status, getOptions: () => STATUS_OPTIONS },
  remark: { kind: 'text', getValue: (r) => r.remark },
  priority: { kind: 'select', getValue: (r) => r.priority, getOptions: () => PRIORITY_OPTIONS },
  // Only Yes/No are offered: "N/A" means the AA or agreement value is
  // missing, which is absence of data rather than a status to filter on.
  costOverrun: {
    kind: 'select',
    getValue: (r) => costOverrunStatus(r),
    getOptions: () => [...COST_OVERRUN_FILTER_OPTIONS],
  },
  nitNumber: { kind: 'text', getValue: (r) => r.nitNumber },

  // Task 6 — dropdown filters on the four columns that previously had none.
  pbgAlert: {
    kind: 'select',
    getValue: (r) => pbgAlertCategory(r),
    getOptions: () => PBG_ALERT_OPTIONS,
  },
  insuranceAlert: {
    kind: 'select',
    getValue: (r) => insuranceAlertCategory(r),
    getOptions: () => INSURANCE_ALERT_OPTIONS,
  },
  omAlert: {
    kind: 'select',
    getValue: (r) => omStatusCategory(r),
    getOptions: () => OM_STATUS_OPTIONS,
  },
  expectedCompletion: {
    kind: 'select',
    // Falls back to the raw text when no parsed date exists, so rows showing
    // a free-text completion still land in a bucket rather than vanishing.
    getValue: (r) => yearOf(r.expectedCompletionDate) ?? yearOf(r.expectedCompletionRaw) ?? 'Not set',
    getOptions: (_ctx, _lookups, rows) =>
      yearOptions(rows, (r) => r.expectedCompletionDate ?? r.expectedCompletionRaw),
  },
  nitDate: {
    kind: 'select',
    getValue: (r) => yearOf(r.nitDate) ?? 'Not set',
    getOptions: (_ctx, _lookups, rows) => yearOptions(rows, (r) => r.nitDate),
  },
};

/** Orders rows by the sorted column's `sortValue`; null sort = original (S.No.) order. */
function sortProjectRows(rows: ProjectListItem[], sort: SortState | null): ProjectListItem[] {
  const col = sort ? COLUMNS.find((c) => c.key === sort.key) : undefined;
  if (!col?.sortValue) return rows;
  const valueOf = col.sortValue;
  return sortRows(rows, sort, (row) => valueOf(row));
}

const LS_KEY = 'buidco.projects.columnVisibility.v1';

function loadVisibility(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) return JSON.parse(raw) as Record<string, boolean>;
  } catch {
    /* localStorage unavailable */
  }
  const defaults: Record<string, boolean> = {};
  for (const c of COLUMNS) defaults[c.key] = c.defaultVisible !== false;
  return defaults;
}

function saveVisibility(v: Record<string, boolean>): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(v));
  } catch {
    /* localStorage unavailable */
  }
}

interface ProjectsTableProps {
  rows: ProjectListItem[];
  lookups: Lookups | undefined;
  isFetching?: boolean;
  /** Fetches every project matching the current filters (not just this page), for export. */
  fetchAllRows: () => Promise<ProjectListItem[]>;
}

export function ProjectsTable({ rows, lookups, isFetching, fetchAllRows }: ProjectsTableProps): JSX.Element {
  const navigate = useNavigate();
  const currentUser = useAppSelector(selectCurrentUser);
  const isMd = currentUser?.role === 'MD';
  const [deleteProject, deleteState] = useDeleteProjectMutation();
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [visibility, setVisibility] = useState<Record<string, boolean>>(() => loadVisibility());
  const [showPicker, setShowPicker] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [exporting, setExporting] = useState<'excel' | 'pdf' | 'pptx' | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  // null = no sort, i.e. the original S.No. order the page arrived in.
  const { sort, setSort, toggleSort, directionOf } = useTableSort<string>();
  const [profileProjectId, setProfileProjectId] = useState<string | null>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  useClickOutside(exportMenuRef, showExportMenu, () => setShowExportMenu(false));

  const handleEdit = (e: React.MouseEvent, projectId: string): void => {
    e.stopPropagation();
    navigate(`/input-sheet/${projectId}`);
  };

  const handleDelete = async (e: React.MouseEvent, row: ProjectListItem): Promise<void> => {
    e.stopPropagation();
    setDeleteError(null);
    if (!window.confirm(`Delete "${row.projectName}"? This permanently removes the project and all of its linked data (milestones, CoS/EoT, photos, etc.). This cannot be undone.`)) {
      return;
    }
    try {
      await deleteProject(row.projectId).unwrap();
    } catch {
      setDeleteError(`Could not delete "${row.projectName}". Please try again.`);
    }
  };

  // Task: Table Column Filter — each filterable column narrows the table
  // independently, combined with AND, layered on top of the existing
  // sort/visibility/download features without touching any of them.
  // "Delayed Projects" window (More than 30/60/90 days, 6 months, 1 year).
  const [delayWindow, setDelayWindow] = useState<DelayWindowKey | ''>('');
  const [colFilters, setColFilters] = useState<Record<string, string>>({});
  const setColFilter = (key: string, value: string): void =>
    setColFilters((prev) => ({ ...prev, [key]: value }));
  const activeFilterCount = Object.values(colFilters).filter((v) => v.trim() !== '').length;

  const ctx = useMemo<LookupCtx>(() => {
    const regionById = new Map(
      (lookups?.regions ?? []).map((r) => [r.regionId, r.regionName]),
    );
    return {
      sectorById: new Map((lookups?.sectors ?? []).map((s) => [s.sectorId, s.sectorName])),
      districtById: new Map((lookups?.districts ?? []).map((d) => [d.districtId, d.districtName])),
      schemeById: new Map((lookups?.schemes ?? []).map((s) => [s.schemeId, s.schemeName])),
      divisionById: new Map(
        (lookups?.divisions ?? []).map((d) => [
          d.divisionId,
          { name: d.divisionName, regionName: regionById.get(d.regionId) ?? '' },
        ]),
      ),
    };
  }, [lookups]);

  const matchesAllFilters = (row: ProjectListItem): boolean => {
    for (const [key, filterValue] of Object.entries(colFilters)) {
      if (filterValue.trim() === '') continue;
      const config = FILTER_CONFIG[key];
      if (!config) continue;
      if (config.kind === 'min') {
        if (!minMatches(filterValue, config.getValue(row))) return false;
      } else if (config.kind === 'select') {
        if (!selectMatches(filterValue, config.getValue(row, ctx))) return false;
      } else {
        if (!textMatches(filterValue, config.getValue(row, ctx))) return false;
      }
    }
    return true;
  };

  const filteredRows = useMemo(
    () => rows.filter((r) => matchesAllFilters(r) && matchesDelayWindow(r, delayWindow)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- matchesAllFilters closes over colFilters/ctx, both already deps
    [rows, colFilters, ctx, delayWindow],
  );

  const visibleColumns = COLUMNS.filter((c) => visibility[c.key] !== false);
  const toggle = (key: string): void => {
    setVisibility((prev) => {
      const next = { ...prev, [key]: !(prev[key] !== false) };
      saveVisibility(next);
      return next;
    });
  };
  const setAllVisibility = (val: boolean): void => {
    const next: Record<string, boolean> = {};
    for (const c of COLUMNS) next[c.key] = val;
    setVisibility(next);
    saveVisibility(next);
  };

  // Sorts only the rows already filtered, and only for display (the
  // current page as delivered by the server stays untouched in `rows`).
  const sortedRows = useMemo(() => sortProjectRows(filteredRows, sort), [filteredRows, sort]);

  // Original two-state sort (click the label: ascending ⇄ descending), kept
  // as-is for every column not marked `sortCycle`.
  const onSort = (key: string): void =>
    setSort((s) => (s?.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));
  const arrow = (key: string): string => {
    const dir = directionOf(key);
    return dir === 'asc' ? ' ↑' : dir === 'desc' ? ' ↓' : '';
  };

  const runExport = async (format: 'excel' | 'pdf' | 'pptx'): Promise<void> => {
    setShowExportMenu(false);
    setExportError(null);
    setExporting(format);
    try {
      // Column filters AND the Delayed Projects window apply to the export,
      // exactly as they do to the visible rows (filteredRows above) —
      // fetchAllRows() bypasses pagination, not the user's filters. The
      // delay window used to be left out, so "More than 90 Days" on screen
      // still downloaded every project.
      // The active column sort applies too, so the file reads in the same
      // order as the table.
      const allRows = sortProjectRows(
        (await fetchAllRows()).filter((r) => matchesAllFilters(r) && matchesDelayWindow(r, delayWindow)),
        sort,
      );
      if (format === 'excel') await downloadProjectsExcel(visibleColumns, allRows, ctx);
      else if (format === 'pdf') await downloadProjectsPdf(visibleColumns, allRows, ctx);
      else await downloadProjectsPptx(visibleColumns, allRows, ctx);
    } catch {
      setExportError('Export failed. Please try again.');
    } finally {
      setExporting(null);
    }
  };

  const exportingLabel =
    exporting === 'excel' ? 'Excel' : exporting === 'pdf' ? 'PDF' : exporting === 'pptx' ? 'PowerPoint' : '';

  return (
    <div className="rounded-lg border border-[#E5E7EB] bg-white shadow-sm">
      {/* Wraps at narrow widths: adding the Delay control (Task 9) pushed
          this row 3px past a 390px viewport and gave the page a horizontal
          scrollbar. `min-w-0` lets the status text shrink rather than
          forcing the row wider than its container. */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F3F4F6] px-3 py-2">
        <span className="min-w-0 text-[10.5px] font-semibold uppercase tracking-wider text-[#6B7280]">
          {activeFilterCount > 0
            ? `${filteredRows.length} of ${rows.length} project${rows.length === 1 ? '' : 's'} match ${activeFilterCount} column filter${activeFilterCount === 1 ? '' : 's'}`
            : `${rows.length} project${rows.length === 1 ? '' : 's'} on this page`}
          {isFetching ? ' · refreshing…' : ''}
          {activeFilterCount > 0 ? (
            <button
              type="button"
              onClick={() => setColFilters({})}
              className="ml-2 normal-case text-[#B91C1C] hover:underline"
            >
              Clear column filters
            </button>
          ) : null}
          {exportError ? <span className="ml-2 normal-case text-[#B91C1C]">{exportError}</span> : null}
          {deleteError ? <span className="ml-2 normal-case text-[#B91C1C]">{deleteError}</span> : null}
        </span>
        <div className="flex items-center gap-2">
          {/* Task 9 — same control and same delay maths as the Tender
              Dashboard drill-in, so both agree on what "late" means. */}
          <DelayFilterDropdown value={delayWindow} onChange={setDelayWindow} />
          <div className="relative" ref={exportMenuRef}>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowExportMenu((p) => !p)}
              aria-expanded={showExportMenu}
              disabled={exporting !== null}
            >
              {exporting ? `Exporting ${exportingLabel}…` : '⬇ Download'}
            </Button>
            {showExportMenu ? (
              <div className="absolute right-0 top-full z-30 mt-1 w-40 rounded-lg border border-[#E5E7EB] bg-white p-1 shadow-lg">
                <button
                  type="button"
                  onClick={() => void runExport('excel')}
                  className="block w-full rounded px-2 py-1.5 text-left text-xs text-[#374151] hover:bg-[#F3F4F6]"
                >
                  Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => void runExport('pdf')}
                  className="block w-full rounded px-2 py-1.5 text-left text-xs text-[#374151] hover:bg-[#F3F4F6]"
                >
                  PDF (.pdf)
                </button>
                <button
                  type="button"
                  onClick={() => void runExport('pptx')}
                  className="block w-full rounded px-2 py-1.5 text-left text-xs text-[#374151] hover:bg-[#F3F4F6]"
                >
                  PowerPoint (.pptx)
                </button>
              </div>
            ) : null}
          </div>
          <div className="relative">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowPicker((p) => !p)}
              aria-expanded={showPicker}
            >
              ⚙ Columns ({visibleColumns.length}/{COLUMNS.length})
            </Button>
            {showPicker ? (
              <div className="absolute right-0 top-full z-30 mt-1 w-64 rounded-lg border border-[#E5E7EB] bg-white p-3 shadow-lg">
                <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-[#374151]">
                  Column visibility
                  <div className="flex gap-1">
                    <Button variant="ghost" size="xs" onClick={() => setAllVisibility(true)}>
                      Show all
                    </Button>
                    <Button variant="ghost" size="xs" onClick={() => setAllVisibility(false)}>
                      Hide all
                    </Button>
                  </div>
                </div>
                <div className="max-h-60 space-y-1 overflow-y-auto">
                  {COLUMNS.map((c) => (
                    <label key={c.key} className="flex items-center gap-2 text-xs text-[#374151]">
                      <input
                        type="checkbox"
                        checked={visibility[c.key] !== false}
                        onChange={() => toggle(c.key)}
                        className="h-3.5 w-3.5"
                      />
                      {c.label}
                    </label>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        {/* min-w-[960px]: on phones/tablets the many-column table would squish
            below readability. Force a min width so the wrapper scrolls
            horizontally instead. */}
        <table className="w-full min-w-[960px] border-collapse text-xs">
          <thead className="bg-[#F9FAFB]">
            <tr>
              {visibleColumns.map((c) => {
                const filter = FILTER_CONFIG[c.key];
                return (
                  <th
                    key={c.key}
                    scope="col"
                    className={cn(
                      'sticky top-0 z-10 whitespace-nowrap align-top border-b border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-[10.5px] font-semibold uppercase tracking-wider text-[#374151]',
                      c.align === 'right' ? 'text-right' : c.align === 'center' ? 'text-center' : 'text-left',
                    )}
                    style={c.minWidth ? { minWidth: c.minWidth } : undefined}
                    aria-sort={c.sortValue ? ariaSortOf(directionOf(c.key)) : undefined}
                  >
                    <div>
                      {c.sortValue && c.sortCycle ? (
                        // No `uppercase` here: this table's sortable labels are
                        // buttons, which already render in their written case.
                        <SortableHeading
                          label={c.label}
                          direction={directionOf(c.key)}
                          onToggle={() => toggleSort(c.key)}
                        />
                      ) : c.sortValue ? (
                        <button
                          type="button"
                          onClick={() => onSort(c.key)}
                          className="cursor-pointer hover:text-[#1E3A5F]"
                        >
                          {c.label}
                          <span aria-hidden>{arrow(c.key)}</span>
                        </button>
                      ) : (
                        c.label
                      )}
                    </div>
                    {filter ? (
                      filter.kind === 'select' ? (
                        <ColumnFilterSelect
                          value={colFilters[c.key] ?? ''}
                          onChange={(v) => setColFilter(c.key, v)}
                          options={filter.getOptions(ctx, lookups, rows).map((o) => ({ value: o, label: o }))}
                        />
                      ) : (
                        <ColumnFilterText
                          value={colFilters[c.key] ?? ''}
                          onChange={(v) => setColFilter(c.key, v)}
                          align={c.align === 'right' ? 'right' : 'left'}
                          {...(filter.kind === 'min' ? { placeholder: filter.placeholder } : {})}
                        />
                      )
                    ) : null}
                  </th>
                );
              })}
              {isMd ? (
                <th
                  scope="col"
                  className="sticky top-0 z-10 whitespace-nowrap border-b border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-left text-[10.5px] font-semibold uppercase tracking-wider text-[#374151]"
                >
                  Actions
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {sortedRows.length === 0 ? (
              <tr>
                <td colSpan={visibleColumns.length + (isMd ? 1 : 0)} className="px-3 py-10 text-center">
                  {/* Task 9 — the table keeps its headers and filter controls;
                      only the body reports the empty result, so the user can
                      adjust the filter that produced it. */}
                  {/* Bilingual, because the search box now accepts Hindi
                      (bhaveshTask.md Task 8): someone who typed a Devanagari
                      query should not be answered only in English. */}
                  <div className="text-[13px] font-semibold text-[#374151]">
                    No projects found / कोई परियोजना नहीं मिली
                  </div>
                  <div className="mt-1 text-[11.5px] text-[#6B7280]">
                    No projects match the selected filters.
                  </div>
                </td>
              </tr>
            ) : (
              sortedRows.map((row, i) => (
                <tr
                  key={row.projectId}
                  role="button"
                  tabIndex={0}
                  onClick={() => setProfileProjectId(row.projectId)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setProfileProjectId(row.projectId);
                    }
                  }}
                  className="cursor-pointer border-b border-[#F3F4F6] hover:bg-[#F0F7FF] focus:bg-[#EFF6FF] focus:outline-none"
                >
                  {visibleColumns.map((c) => (
                    <td
                      key={c.key}
                      className={cn(
                        'px-3 py-2 text-[12px] text-[#374151]',
                        // Wrapping columns align to the top so a two-line gap
                        // doesn't push its row's single-line cells off-centre.
                        c.wrap
                          ? 'whitespace-normal break-words align-top'
                          : 'whitespace-nowrap align-middle',
                        c.align === 'right'
                          ? 'text-right'
                          : c.align === 'center'
                            ? 'text-center'
                            : 'text-left',
                      )}
                    >
                      {c.render(row, i, ctx)}
                    </td>
                  ))}
                  {isMd ? (
                    <td className="whitespace-nowrap px-3 py-2 align-middle text-[12px]">
                      <div className="flex items-center gap-1">
                        <Button size="xs" variant="outline" onClick={(e) => handleEdit(e, row.projectId)}>
                          Edit
                        </Button>
                        <Button
                          size="xs"
                          variant="destructive"
                          onClick={(e) => void handleDelete(e, row)}
                          disabled={deleteState.isLoading}
                        >
                          Delete
                        </Button>
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ProjectProfileModal
        projectId={profileProjectId}
        onClose={() => setProfileProjectId(null)}
      />
    </div>
  );
}
