import { describe, expect, it } from 'vitest';
import { tenderSubStages } from '../../../../backend/src/db/enums';
import type { ProjectListItem } from '../../types/api';
import {
  TENDER_SUB_STAGES,
  bucketByTenderSubStage,
  displayNitDate,
  displayNitNumber,
  isTenderCompleted,
  pendingTenderProjects,
} from './tenderWorkflow';

const project = (over: Record<string, unknown>) =>
  ({ projectStageV2: 'Tender', tenderSubStage: null, tenderArchivedAt: null, ...over }) as unknown as ProjectListItem;

describe('tender workflow', () => {
  it('uses the same sub-stages, in the same order, as the server', () => {
    expect([...TENDER_SUB_STAGES]).toEqual([...tenderSubStages]);
  });

  it('buckets each active tender project once and leaves out other and archived ones', () => {
    const buckets = bucketByTenderSubStage([
      project({}),
      project({ tenderSubStage: 'LoA Issued' }),
      project({ projectStageV2: 'Design' }),
      project({ tenderArchivedAt: '2026-01-01T00:00:00Z' }),
    ]);
    expect(buckets.get('NIT Published')).toHaveLength(1);
    expect(buckets.get('LoA Issued')).toHaveLength(1);
    expect([...buckets.values()].flat()).toHaveLength(2);
    expect(pendingTenderProjects(buckets)).toHaveLength(1);
  });

  it('treats a tender as complete only at the final sub-stage', () => {
    expect(isTenderCompleted({ projectStageV2: 'Tender', tenderSubStage: 'Work Order Issued' })).toBe(true);
    expect(isTenderCompleted({ projectStageV2: 'Tender', tenderSubStage: 'Agreement Signing' })).toBe(false);
    expect(isTenderCompleted({ projectStageV2: 'Design', tenderSubStage: 'Work Order Issued' })).toBe(false);
  });

  it('shows placeholders until NIT details exist', () => {
    expect(displayNitNumber('  ')).toBe('Yet to be Published');
    expect(displayNitNumber('NIT/7')).toBe('NIT/7');
    expect(displayNitDate(null)).toBe('Yet to Declare');
  });
});
