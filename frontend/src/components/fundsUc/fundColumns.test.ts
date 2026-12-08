import { describe, expect, it } from 'vitest';
import { dominantStageOf, MONEY_STAGE_OPTIONS, paidShareOf, ucDateOf, ucStateOf } from './fundColumns';

describe('Where is the money?', () => {
  it('lists the stages in chain order', () => {
    expect(MONEY_STAGE_OPTIONS).toEqual([
      'Paid by BUIDCo',
      'Balance with BUIDCo',
      'Lying with UDHD',
      'Yet to be released by agency',
    ]);
  });
  it('names the widest segment and the paid share', () => {
    const f = { paid: 30, balance: 10, withUDHD: 5, yetToRelease: 55 };
    expect(dominantStageOf(f)).toBe('Yet to be released by agency');
    expect(paidShareOf(f)).toBeCloseTo(0.3);
  });
  it('is blank for an empty bar and ignores a negative balance', () => {
    expect(dominantStageOf({ paid: 0, balance: 0, withUDHD: 0, yetToRelease: 0 })).toBeNull();
    expect(paidShareOf({ paid: 0, balance: 0, withUDHD: 0, yetToRelease: 0 })).toBeNull();
    expect(paidShareOf({ paid: 10, balance: -4, withUDHD: 0, yetToRelease: 10 })).toBeCloseTo(0.5);
  });
});

describe('UC state', () => {
  it('matches what the UC cells show', () => {
    expect(ucStateOf({ ucSent: true, ucStatus: 'Submitted', paid: 5, received: 5 })).toBe('Sent');
    expect(ucStateOf({ ucSent: true, ucStatus: 'Overdue', paid: 5, received: 5 })).toBe('Overdue');
    expect(ucStateOf({ ucSent: false, ucStatus: 'Pending', paid: 5, received: 0 })).toBe('Not sent');
    expect(ucStateOf({ ucSent: false, ucStatus: 'Not Due', paid: 0, received: 0 })).toBeNull();
  });
  it('sorts by the UC date as YYYY-MM-DD', () => {
    expect(ucDateOf({ ucSubmissionDate: '2026-04-09' })).toBe('2026-04-09');
    expect(ucDateOf({ ucSubmissionDate: null })).toBeNull();
  });
});
