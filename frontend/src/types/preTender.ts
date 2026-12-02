/** Pre-Tender Dashboard API types (backend services/preTenderService.ts). */

export type LifecycleModule = 'LEGACY' | 'PRE_TENDER' | 'TENDER';

export type PreTenderStageKey = 'DPR_CONSULTANT' | 'FEASIBILITY' | 'FINAL_DPR' | 'SLTC' | 'AA' | 'TS_BOQ';

export type PreTenderFieldKey =
  | 'consultantName'
  | 'consultantHiredOn'
  | 'feasibilityReceivedOn'
  | 'feasibilityStatus'
  | 'feasibilityAcceptedOn'
  | 'feasibilityReviewRemarks'
  | 'dprSubmittedOn'
  | 'taNumber'
  | 'taDate'
  | 'taStatus'
  | 'sltcMeetingDate'
  | 'sltcRef'
  | 'sltcDecision'
  | 'sltcRemarks'
  | 'aaNumber'
  | 'aaDate'
  | 'aaAmountCr'
  | 'aaStatus'
  | 'tsNumber'
  | 'tsDate'
  | 'boqAmountCr'
  | 'tsStatus'
  | 'boqStatus';

export type StageFields = Record<PreTenderFieldKey, string | number | null>;

export interface BoqDocument {
  documentId: number;
  fileName: string;
  version: number;
  sizeBytes: number;
  uploadedByLabel: string;
  uploadedAt: string;
  /** Same-origin link signed for the viewer, valid 30 minutes. */
  url: string;
}

export interface PreTenderProject {
  projectId: string;
  projectName: string;
  divisionId: number | null;
  divisionName: string | null;
  department: string | null;
  schemeNames: string[];
  sectorName: string | null;
  stage: PreTenderStageKey;
  stageEnteredAt: string;
  updatedAt: string;
  remarks: string | null;
  fields: StageFields;
  boqDocument: BoqDocument | null;
  missing: string[];
}

export interface MoveResult {
  moved: Array<{ projectId: string; from: string; to: string }>;
  failed: Array<{ projectId: string; name: string; reasons: string[] }>;
}

export interface CreatePreTenderPayload {
  projectName: string;
  divisionId: number;
  department?: string;
  schemeIds: number[];
  sectorId: number;
}

export type PreTenderHistoryAction =
  | 'CREATED'
  | 'FIELDS_UPDATED'
  | 'REMARKS_UPDATED'
  | 'DOCUMENT_UPLOADED'
  | 'MOVED_NEXT'
  | 'MOVED_PREVIOUS'
  | 'SENT_BACK'
  | 'TRANSFERRED';

export interface PreTenderHistory {
  projectId: string;
  projectName: string;
  lifecycleModule: LifecycleModule;
  stage: PreTenderStageKey;
  stageEnteredAt: string;
  createdAt: string;
  createdByLabel: string | null;
  transferredAt: string | null;
  transferredByLabel: string | null;
  fields: StageFields;
  documents: Array<BoqDocument & { isCurrent: boolean }>;
  history: Array<{
    historyId: number;
    action: PreTenderHistoryAction;
    fromStage: string | null;
    toStage: string | null;
    remarks: string | null;
    detail: string | null;
    performedByLabel: string;
    performedByRole: string | null;
    performedAt: string;
  }>;
}
