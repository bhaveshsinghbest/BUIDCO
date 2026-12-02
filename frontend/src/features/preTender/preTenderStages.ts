/**
 * Pre-Tender stages for the dashboard — mirrors backend
 * src/lib/preTenderStages.ts (stage order, SLA days, fields and gates).
 * The server re-validates every save and move; this copy only drives the
 * layout and the "pending" indicators while a row is being edited.
 */
import { toDisplayDate } from '../../lib/formatters';
import type { PreTenderFieldKey, PreTenderStageKey, StageFields } from '../../types/preTender';

export type FieldType = 'text' | 'date' | 'number' | 'select' | 'textarea';

export interface StageField {
  key: PreTenderFieldKey;
  label: string;
  type: FieldType;
  options?: readonly string[];
  required?: boolean;
  mustEqual?: string;
}

export interface StageDef {
  key: PreTenderStageKey;
  label: string;
  slaDays: number;
  gate: string;
  fields: StageField[];
  requiresBoqDocument?: boolean;
}

const APPROVAL = ['Pending', 'Approved', 'Sent Back', 'On Hold'] as const;

export const PRE_TENDER_STAGES: readonly StageDef[] = [
  {
    key: 'DPR_CONSULTANT',
    label: 'DPR – Consultant Hiring',
    slaDays: 60,
    gate: 'Consultant appointed and Feasibility Report received',
    fields: [
      { key: 'consultantName', label: 'Consultant Name', type: 'text', required: true },
      { key: 'consultantHiredOn', label: 'Hiring Date', type: 'date', required: true },
      { key: 'feasibilityReceivedOn', label: 'FR Received On', type: 'date', required: true },
    ],
  },
  {
    key: 'FEASIBILITY',
    label: 'Feasibility Report',
    slaDays: 30,
    gate: 'Feasibility Report accepted',
    fields: [
      { key: 'feasibilityStatus', label: 'FR Status', type: 'select', options: ['Pending', 'Accepted', 'Rejected'], required: true, mustEqual: 'Accepted' },
      { key: 'feasibilityAcceptedOn', label: 'Acceptance Date', type: 'date', required: true },
      { key: 'feasibilityReviewRemarks', label: 'Review Remarks', type: 'textarea' },
    ],
  },
  {
    key: 'FINAL_DPR',
    label: 'Final DPR Submission',
    slaDays: 45,
    gate: 'Technical Approval (TA) granted',
    fields: [
      { key: 'dprSubmittedOn', label: 'DPR Submitted', type: 'date', required: true },
      { key: 'taNumber', label: 'TA Number', type: 'text', required: true },
      { key: 'taDate', label: 'TA Approval Date', type: 'date', required: true },
      { key: 'taStatus', label: 'TA Status', type: 'select', options: ['Pending', 'Approved', 'Not Approved'], required: true, mustEqual: 'Approved' },
    ],
  },
  {
    key: 'SLTC',
    label: 'SLTC (Stage 1)',
    slaDays: 30,
    gate: 'SLTC clearance',
    fields: [
      { key: 'sltcMeetingDate', label: 'SLTC Meeting', type: 'date', required: true },
      { key: 'sltcRef', label: 'SLTC Ref. No.', type: 'text', required: true },
      { key: 'sltcDecision', label: 'Decision Status', type: 'select', options: ['Pending', 'Cleared', 'Sent Back', 'On Hold'], required: true, mustEqual: 'Cleared' },
      { key: 'sltcRemarks', label: 'SLTC Remarks', type: 'textarea' },
    ],
  },
  {
    key: 'AA',
    label: 'Administrative Approval (Stage 2)',
    slaDays: 30,
    gate: 'Administrative Approval granted',
    fields: [
      { key: 'aaNumber', label: 'AA Number', type: 'text', required: true },
      { key: 'aaDate', label: 'AA Date', type: 'date', required: true },
      { key: 'aaAmountCr', label: 'Sanctioned (₹ Cr)', type: 'number', required: true },
      { key: 'aaStatus', label: 'Approval Status', type: 'select', options: APPROVAL, required: true, mustEqual: 'Approved' },
    ],
  },
  {
    key: 'TS_BOQ',
    label: 'TS & BOQ Approval',
    slaDays: 30,
    gate: 'TS & BOQ approved → ready for Tender',
    requiresBoqDocument: true,
    fields: [
      { key: 'tsNumber', label: 'TS Number', type: 'text', required: true },
      { key: 'tsDate', label: 'TS Date', type: 'date', required: true },
      { key: 'boqAmountCr', label: 'BOQ (₹ Cr)', type: 'number', required: true },
      { key: 'tsStatus', label: 'TS Approval', type: 'select', options: APPROVAL, required: true, mustEqual: 'Approved' },
      { key: 'boqStatus', label: 'BOQ Approval', type: 'select', options: APPROVAL, required: true, mustEqual: 'Approved' },
    ],
  },
];

export const STAGE_INDEX: Record<PreTenderStageKey, number> = Object.fromEntries(
  PRE_TENDER_STAGES.map((s, i) => [s.key, i]),
) as Record<PreTenderStageKey, number>;
export const FIRST_STAGE: PreTenderStageKey = 'DPR_CONSULTANT';
export const LAST_STAGE: PreTenderStageKey = 'TS_BOQ';
export const TENDER_ENTRY_SUBSTAGE = 'NIT Published';

export function stageDef(key: string): StageDef | undefined {
  return PRE_TENDER_STAGES.find((s) => s.key === key);
}
export function stageLabel(key: string | null | undefined): string {
  if (!key) return '';
  return stageDef(key)?.label ?? key;
}

const isFilled = (v: unknown): boolean => v !== undefined && v !== null && String(v).trim() !== '';

/** Reasons a project cannot leave its current stage (empty = ready) — same rules as the server. */
export function missingForStage(
  stage: PreTenderStageKey,
  fields: Partial<StageFields> | Record<string, unknown>,
  hasBoqDocument: boolean,
): string[] {
  const def = stageDef(stage);
  if (!def) return ['Unknown stage'];
  const reasons: string[] = [];
  for (const f of def.fields) {
    if (!f.required) continue;
    const v = (fields as Record<string, unknown>)[f.key];
    if (!isFilled(v)) reasons.push(`${f.label} is required`);
    else if (f.mustEqual && v !== f.mustEqual) reasons.push(`${f.label} must be "${f.mustEqual}"`);
    else if (f.type === 'number' && !(Number(v) > 0)) reasons.push(`${f.label} must be greater than 0`);
  }
  if (def.requiresBoqDocument && !hasBoqDocument) reasons.push('BOQ Document (PDF) must be uploaded');
  return reasons;
}

export const todayISO = (): string => new Date().toISOString().slice(0, 10);

export function daysSince(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86_400_000));
}

/** Days at the current stage and days beyond the stage's SLA. */
export function delayInfo(p: { stage: PreTenderStageKey; stageEnteredAt: string }): { inStage: number | null; overdue: number | null } {
  const def = stageDef(p.stage);
  const inStage = daysSince(p.stageEnteredAt);
  if (inStage === null || !def) return { inStage, overdue: null };
  return { inStage, overdue: Math.max(0, inStage - def.slaDays) };
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = toDisplayDate(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export const plural = (n: number, w = 'project'): string => `${n} ${w}${n === 1 ? '' : 's'}`;
export const includesCI = (hay: unknown, needle: string): boolean =>
  !needle || String(hay ?? '').toLowerCase().includes(needle.trim().toLowerCase());

export const HISTORY_LABEL: Record<string, string> = {
  CREATED: 'Created',
  FIELDS_UPDATED: 'Fields updated',
  REMARKS_UPDATED: 'Remarks updated',
  DOCUMENT_UPLOADED: 'Document uploaded',
  MOVED_NEXT: 'Moved to next stage',
  MOVED_PREVIOUS: 'Moved to previous stage',
  SENT_BACK: 'Sent back',
  TRANSFERRED: 'Transferred to Tender Dashboard',
};
