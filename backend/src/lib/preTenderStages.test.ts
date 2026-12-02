import { describe, expect, it } from 'vitest';
import {
  FIELD_STAGE,
  FIRST_PRE_TENDER_STAGE,
  LAST_PRE_TENDER_STAGE,
  PRE_TENDER_FIELD_KEYS,
  PRE_TENDER_STAGE_KEYS,
  PRE_TENDER_STAGES,
  STAGE_INDEX,
  missingForStage,
} from './preTenderStages.js';

/** A set of values that satisfies every required field of a stage. */
function complete(stageKey: string): Record<string, string> {
  const def = PRE_TENDER_STAGES.find((s) => s.key === stageKey)!;
  return Object.fromEntries(
    def.fields
      .filter((f) => f.required)
      .map((f) => [f.key, f.mustEqual ?? (f.type === 'number' ? '12.5' : f.type === 'date' ? '2026-01-15' : 'X')]),
  );
}

describe('pre-tender stage definitions', () => {
  it('lists the six stages in order, first to last', () => {
    expect(PRE_TENDER_STAGES.map((s) => s.key)).toEqual([...PRE_TENDER_STAGE_KEYS]);
    expect(STAGE_INDEX[FIRST_PRE_TENDER_STAGE]).toBe(0);
    expect(STAGE_INDEX[LAST_PRE_TENDER_STAGE]).toBe(5);
  });

  it('gives every recordable field exactly one stage', () => {
    const all = PRE_TENDER_STAGES.flatMap((s) => s.fields.map((f) => f.key));
    expect([...all].sort()).toEqual([...PRE_TENDER_FIELD_KEYS].sort());
    expect(Object.keys(FIELD_STAGE)).toHaveLength(PRE_TENDER_FIELD_KEYS.length);
  });
});

describe('missingForStage — the gate for leaving a stage', () => {
  it.each(PRE_TENDER_STAGE_KEYS)('%s: empty is blocked, complete passes', (key) => {
    expect(missingForStage(key, {}, true).length).toBeGreaterThan(0);
    expect(missingForStage(key, complete(key), true)).toEqual([]);
  });

  it('treats whitespace as empty', () => {
    const values = { ...complete('DPR_CONSULTANT'), consultantName: '   ' };
    expect(missingForStage('DPR_CONSULTANT', values, false)).toEqual(['Consultant Name is required']);
  });

  it.each([
    ['FEASIBILITY', 'feasibilityStatus', 'Rejected'],
    ['FINAL_DPR', 'taStatus', 'Not Approved'],
    ['SLTC', 'sltcDecision', 'Sent Back'],
    ['AA', 'aaStatus', 'On Hold'],
    ['TS_BOQ', 'boqStatus', 'Pending'],
  ])('%s: %s = %s does not open the gate', (stage, field, value) => {
    expect(missingForStage(stage, { ...complete(stage), [field]: value }, true)).toHaveLength(1);
  });

  it.each(['0', '-1', 'abc'])('rejects a sanctioned amount of %s', (amount) => {
    expect(missingForStage('AA', { ...complete('AA'), aaAmountCr: amount }, false)).toEqual([
      'Sanctioned (₹ Cr) must be greater than 0',
    ]);
  });

  it('requires the BOQ PDF at the last stage only', () => {
    expect(missingForStage('TS_BOQ', complete('TS_BOQ'), false)).toEqual(['BOQ Document (PDF) must be uploaded']);
    expect(missingForStage('AA', complete('AA'), false)).toEqual([]);
  });

  it('never opens the gate for an unknown stage', () => {
    expect(missingForStage('NOPE', {}, true)).toEqual(['Unknown stage']);
  });
});
