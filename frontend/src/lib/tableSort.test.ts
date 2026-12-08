import { describe, expect, it } from 'vitest';
import {
  ariaSortOf,
  compareSortValues,
  isBlankSortValue,
  nextSortState,
  PRIORITY_SORT_ORDER,
  rankIn,
  sortRows,
  STATUS_SORT_ORDER,
  type SortState,
} from './tableSort';

describe('nextSortState — three-state cycle', () => {
  it('goes default → desc → asc → default, then repeats', () => {
    let s: SortState<'amount'> | null = null;
    s = nextSortState(s, 'amount');
    expect(s).toEqual({ key: 'amount', dir: 'desc' });
    s = nextSortState(s, 'amount');
    expect(s).toEqual({ key: 'amount', dir: 'asc' });
    s = nextSortState(s, 'amount');
    expect(s).toBeNull();
    s = nextSortState(s, 'amount');
    expect(s).toEqual({ key: 'amount', dir: 'desc' });
  });

  it('starts a different column at descending', () => {
    expect(nextSortState<'a' | 'b'>({ key: 'a', dir: 'desc' }, 'b')).toEqual({ key: 'b', dir: 'desc' });
    expect(nextSortState<'a' | 'b'>({ key: 'a', dir: 'asc' }, 'b')).toEqual({ key: 'b', dir: 'desc' });
  });
});

describe('isBlankSortValue', () => {
  it('treats null, undefined, NaN and empty text as blank, but not 0', () => {
    expect(isBlankSortValue(null)).toBe(true);
    expect(isBlankSortValue(undefined)).toBe(true);
    expect(isBlankSortValue(Number.NaN)).toBe(true);
    expect(isBlankSortValue('   ')).toBe(true);
    expect(isBlankSortValue(0)).toBe(false);
    expect(isBlankSortValue('0')).toBe(false);
  });
});

describe('compareSortValues', () => {
  it('compares numbers numerically, not as text', () => {
    expect(compareSortValues(9, 10, 'asc')).toBeLessThan(0);
    expect(compareSortValues(9, 10, 'desc')).toBeGreaterThan(0);
    expect(compareSortValues(-5, 2.5, 'asc')).toBeLessThan(0);
  });

  it('compares text case-insensitively and number-aware', () => {
    expect(compareSortValues('apple', 'Banana', 'asc')).toBeLessThan(0);
    expect(compareSortValues('Phase 2', 'Phase 10', 'asc')).toBeLessThan(0);
  });

  it('puts blanks last in both directions', () => {
    expect(compareSortValues(null, 5, 'asc')).toBeGreaterThan(0);
    expect(compareSortValues(null, 5, 'desc')).toBeGreaterThan(0);
    expect(compareSortValues(5, undefined, 'asc')).toBeLessThan(0);
    expect(compareSortValues(5, undefined, 'desc')).toBeLessThan(0);
    expect(compareSortValues(null, undefined, 'asc')).toBe(0);
  });
});

describe('sortRows', () => {
  interface R { id: string; v: number | null }
  const rows: R[] = [
    { id: 'a', v: 12.5 },
    { id: 'b', v: null },
    { id: 'c', v: 3 },
    { id: 'd', v: 100 },
    { id: 'e', v: 3 },
  ];
  const ids = (list: R[]): string[] => list.map((r) => r.id);
  const get = (r: R): number | null => r.v;

  it('returns the original array (same order, same reference) when unsorted', () => {
    expect(sortRows(rows, null, get)).toBe(rows);
  });

  it('sorts ascending and descending with blanks last, stably', () => {
    expect(ids(sortRows(rows, { key: 'v', dir: 'asc' }, get))).toEqual(['c', 'e', 'a', 'd', 'b']);
    expect(ids(sortRows(rows, { key: 'v', dir: 'desc' }, get))).toEqual(['d', 'a', 'c', 'e', 'b']);
  });

  it('never mutates the input rows', () => {
    const before = ids(rows);
    sortRows(rows, { key: 'v', dir: 'desc' }, get);
    expect(ids(rows)).toEqual(before);
  });
});

describe('predefined orders', () => {
  it('ranks Priority Low < Medium < High, with N/A and blanks unranked', () => {
    expect(rankIn(PRIORITY_SORT_ORDER, 'Low')).toBe(0);
    expect(rankIn(PRIORITY_SORT_ORDER, 'High')).toBe(2);
    expect(rankIn(PRIORITY_SORT_ORDER, 'N/A')).toBeNull();
    expect(rankIn(PRIORITY_SORT_ORDER, null)).toBeNull();
  });

  it('orders Status the way the app lists it, unknown values last', () => {
    const statuses = ['Delayed', null, 'Completed', 'Not Started', 'Mystery', 'In Progress', 'On Hold'];
    const sorted = sortRows(statuses, { key: 's', dir: 'asc' }, (s) => rankIn(STATUS_SORT_ORDER, s));
    expect(sorted).toEqual(['Not Started', 'In Progress', 'Completed', 'On Hold', 'Delayed', null, 'Mystery']);
  });
});

describe('ariaSortOf', () => {
  it('maps directions to aria-sort values', () => {
    expect(ariaSortOf('asc')).toBe('ascending');
    expect(ariaSortOf('desc')).toBe('descending');
    expect(ariaSortOf(null)).toBe('none');
  });
});
