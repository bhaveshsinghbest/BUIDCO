/**
 * The six Pre-Tender stages (drizzle/0023; bhaveshTask.md §8, §10).
 *
 * Single definition on the server of: stage order, SLA (target days in a
 * stage, used for the delay indicators), the fields each stage records, and
 * the gate a project must pass to leave the stage. Mirrored for display in
 * frontend/src/features/preTender/preTenderStages.ts — the server is the
 * authority, and every move is validated here.
 */

export const PRE_TENDER_STAGE_KEYS = [
  'DPR_CONSULTANT',
  'FEASIBILITY',
  'FINAL_DPR',
  'SLTC',
  'AA',
  'TS_BOQ',
] as const;
export type PreTenderStageKey = (typeof PRE_TENDER_STAGE_KEYS)[number];

export const FIRST_PRE_TENDER_STAGE: PreTenderStageKey = 'DPR_CONSULTANT';
export const LAST_PRE_TENDER_STAGE: PreTenderStageKey = 'TS_BOQ';
/** Where a transferred project lands in the existing Tender Dashboard. */
export const TENDER_ENTRY_SUB_STAGE = 'NIT Published' as const;

export type FieldType = 'text' | 'date' | 'number' | 'select' | 'textarea';

export interface StageField {
  key: PreTenderFieldKey;
  label: string;
  type: FieldType;
  options?: readonly string[];
  /** Must be filled before the project can leave the stage. */
  required?: boolean;
  /** Required value (e.g. a status that must read "Approved"). */
  mustEqual?: string;
}

export interface StageDef {
  key: PreTenderStageKey;
  label: string;
  slaDays: number;
  gate: string;
  fields: StageField[];
  /** Stage-6 BOQ document must be uploaded. */
  requiresBoqDocument?: boolean;
}

export const PRE_TENDER_FIELD_KEYS = [
  'consultantName',
  'consultantHiredOn',
  'feasibilityReceivedOn',
  'feasibilityStatus',
  'feasibilityAcceptedOn',
  'feasibilityReviewRemarks',
  'dprSubmittedOn',
  'taNumber',
  'taDate',
  'taStatus',
  'sltcMeetingDate',
  'sltcRef',
  'sltcDecision',
  'sltcRemarks',
  'aaNumber',
  'aaDate',
  'aaAmountCr',
  'aaStatus',
  'tsNumber',
  'tsDate',
  'boqAmountCr',
  'tsStatus',
  'boqStatus',
] as const;
export type PreTenderFieldKey = (typeof PRE_TENDER_FIELD_KEYS)[number];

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

export function stageDef(key: string): StageDef | undefined {
  return PRE_TENDER_STAGES.find((s) => s.key === key);
}

export function stageLabel(key: string): string {
  return stageDef(key)?.label ?? key;
}

/** Which stage a field belongs to. */
export const FIELD_STAGE: Record<PreTenderFieldKey, PreTenderStageKey> = Object.fromEntries(
  PRE_TENDER_STAGES.flatMap((s) => s.fields.map((f) => [f.key, s.key])),
) as Record<PreTenderFieldKey, PreTenderStageKey>;

const filled = (v: unknown): boolean => v !== undefined && v !== null && String(v).trim() !== '';

/**
 * Reasons a project cannot leave its current stage (empty = ready). Same
 * rules as the reference UI's missingForStage, plus the BOQ document.
 */
export function missingForStage(
  stage: string,
  fields: Partial<Record<PreTenderFieldKey, unknown>>,
  hasBoqDocument: boolean,
): string[] {
  const def = stageDef(stage);
  if (!def) return ['Unknown stage'];
  const reasons: string[] = [];
  for (const f of def.fields) {
    if (!f.required) continue;
    const v = fields[f.key];
    if (!filled(v)) reasons.push(`${f.label} is required`);
    else if (f.mustEqual && v !== f.mustEqual) reasons.push(`${f.label} must be "${f.mustEqual}"`);
    else if (f.type === 'number' && !(Number(v) > 0)) reasons.push(`${f.label} must be greater than 0`);
  }
  if (def.requiresBoqDocument && !hasBoqDocument) reasons.push('BOQ Document (PDF) must be uploaded');
  return reasons;
}
