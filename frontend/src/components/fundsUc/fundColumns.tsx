/**
 * Column building blocks for the Funds Flow & UC tables (bhaveshTask.md
 * §12–13): every amount column sorts numerically and filters by a ₹ Cr.
 * range, and the "Where is the money?" / UC columns get a sort and a
 * dropdown that mean something for a bar or a status.
 */
import type { CSSProperties, ReactNode } from 'react';
import type { DataColumn } from '../ui/DataTable';
import { cr, isoDate, parseCalendarDate, stageSegments, type FundFlow, type FundProject } from '../../lib/fundsUc';

/** An amount (₹ Cr.) column: right-aligned, numeric sort, min–max filter. */
export function amountColumn<T>(
  key: string,
  label: string,
  valueOf: (row: T) => number,
  opts: {
    render?: (row: T) => ReactNode;
    cellClassName?: string;
    cellStyle?: (row: T) => CSSProperties | undefined;
  } = {},
): DataColumn<T> {
  return {
    key,
    label,
    align: 'right',
    render: opts.render ?? ((row) => cr(valueOf(row))),
    sortValue: valueOf,
    filter: { kind: 'range', value: valueOf, unit: 'Cr' },
    ...(opts.cellClassName ? { cellClassName: opts.cellClassName } : {}),
    ...(opts.cellStyle ? { cellStyle: opts.cellStyle } : {}),
  };
}

type StageFigures = Pick<FundFlow, 'paid' | 'balance' | 'withUDHD' | 'yetToRelease'>;

/** Stage labels in chain order — the "Where is the money?" dropdown. */
export const MONEY_STAGE_OPTIONS = stageSegments({ paid: 0, balance: 0, withUDHD: 0, yetToRelease: 0 }).map((s) => s.l);

/** Where most of the money sits right now (the bar's widest segment); null when there is none. */
export function dominantStageOf(f: StageFigures): string | null {
  const segs = stageSegments(f).filter((s) => s.v > 0.004);
  if (segs.length === 0) return null;
  return segs.reduce((best, s) => (s.v > best.v ? s : best)).l;
}

/**
 * Share of the bar already paid out (0–1), the "Where is the money?" sort
 * key: descending puts the projects that have spent most of their money
 * first. Null (sorts last) when the bar is empty.
 */
export function paidShareOf(f: StageFigures): number | null {
  const total = stageSegments(f).reduce((s, x) => s + x.v, 0);
  return total > 0 ? f.paid / total : null;
}

/** The UC column's states, in dropdown order; "—" (no UC due yet) is the blank option. */
export const UC_STATE_OPTIONS = ['Sent', 'Overdue', 'Not sent'] as const;
export type UcState = (typeof UC_STATE_OPTIONS)[number];

/**
 * A project's UC position as the UC cells show it: sent (overdue when the
 * last UC is older than a quarter), not sent although money has moved, or
 * null when no UC is due yet.
 */
export function ucStateOf(f: Pick<FundFlow, 'ucSent' | 'ucStatus' | 'paid' | 'received'>): UcState | null {
  if (f.ucSent) return f.ucStatus === 'Overdue' ? 'Overdue' : 'Sent';
  return f.paid > 0 || f.received > 0 ? 'Not sent' : null;
}

/** UC submission date as YYYY-MM-DD (sorts chronologically as text), else null. */
export function ucDateOf(p: Pick<FundProject, 'ucSubmissionDate'>): string | null {
  const d = parseCalendarDate(p.ucSubmissionDate);
  return d ? isoDate(d) : null;
}
