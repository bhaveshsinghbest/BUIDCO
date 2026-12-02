import { afterEach, describe, expect, it, vi } from 'vitest';
import * as server from '../../../../backend/src/lib/preTenderStages';
import { PRE_TENDER_STAGES, delayInfo, missingForStage } from './preTenderStages';

describe('pre-tender stages: browser copy matches the server', () => {
  it('has identical stages, SLA days, fields and gates', () => {
    expect(JSON.parse(JSON.stringify(PRE_TENDER_STAGES))).toEqual(
      JSON.parse(JSON.stringify(server.PRE_TENDER_STAGES)),
    );
  });

  it('gives the same blocking reasons as the server', () => {
    for (const s of PRE_TENDER_STAGES) {
      const partial = Object.fromEntries(s.fields.slice(0, 1).map((f) => [f.key, 'x']));
      expect(missingForStage(s.key, partial, false)).toEqual(server.missingForStage(s.key, partial, false));
    }
  });
});

describe('delayInfo', () => {
  afterEach(() => vi.useRealTimers());

  it('counts days beyond the stage target, never negative', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-31T12:00:00Z'));
    const at = (stageEnteredAt: string) => delayInfo({ stage: 'FEASIBILITY', stageEnteredAt });
    expect(at('2026-02-19T12:00:00Z')).toEqual({ inStage: 40, overdue: 10 });
    expect(at('2026-03-30T12:00:00Z')).toEqual({ inStage: 1, overdue: 0 });
    expect(at('bad')).toEqual({ inStage: null, overdue: null });
  });
});
