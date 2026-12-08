/**
 * PBG / Insurance / O&M alert buckets for a project row, shared by the
 * Projects register and the MD Portfolio Briefing so a filter option or a
 * sort position always means the same thing the cell's badge shows.
 * (Moved out of components/projects/ProjectsTable.tsx, unchanged.)
 */
import type { ProjectListItem } from '../types/api';
import { daysBetween } from './formatters';

type AlertRow = Pick<ProjectListItem, 'pbgExpiryDate' | 'insuranceExpiryDate'>;
type OmRow = Pick<
  ProjectListItem,
  'status' | 'omApplicable' | 'omStartDate' | 'omEndDate' | 'omPeriodMonths' | 'omStatusOverride'
>;

/** Bucket for an expiry date, with the same 30-day threshold as the alert cells. */
function expiryCategory(date: string | null | undefined, missing: string): string {
  if (!date) return missing;
  const days = daysBetween(new Date(), date);
  if (days < 0) return 'Expired';
  if (days === 0) return 'Expires today';
  if (days <= 30) return 'Expiring in 30 days';
  return 'No alert';
}

/** PBG Alert bucket — mirrors PbgAlertCell's thresholds. */
export function pbgAlertCategory(row: AlertRow): string {
  return expiryCategory(row.pbgExpiryDate, 'No PBG date');
}
export const PBG_ALERT_OPTIONS = ['Expired', 'Expires today', 'Expiring in 30 days', 'No alert', 'No PBG date'];

/** Insurance Alert bucket — same thresholds as pbgAlertCategory. */
export function insuranceAlertCategory(row: AlertRow): string {
  return expiryCategory(row.insuranceExpiryDate, 'No insurance date');
}
export const INSURANCE_ALERT_OPTIONS = ['Expired', 'Expires today', 'Expiring in 30 days', 'No alert', 'No insurance date'];

/** O&M status bucket — the same derivation OmAlertCell and the exports use. */
export function omStatusCategory(row: OmRow): string {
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
export const OM_STATUS_OPTIONS = ['Ongoing', 'Expiring Soon', 'Expired', 'Not Started', 'Handed Over to ULB', 'Not applicable'];

/**
 * O&M Status sort order, least to most urgent: descending (the first click)
 * puts Expired first, then Expiring Soon. "Not applicable" is deliberately
 * absent, so those rows sort with the blanks at the bottom.
 */
export const OM_STATUS_SORT_ORDER = ['Handed Over to ULB', 'Not Started', 'Ongoing', 'Expiring Soon', 'Expired'] as const;
