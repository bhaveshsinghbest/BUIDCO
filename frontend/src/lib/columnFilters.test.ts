import { describe, expect, it } from 'vitest';
import {
  applyColumnFilters,
  calendarDayOf,
  countActiveFilters,
  dateRangeMatches,
  decodeRange,
  encodeRange,
  isFilterActive,
  rangeMatches,
  selectFilterMatches,
  selectOptionsFor,
  textFilterMatches,
  type ColumnFilterSpec,
} from './columnFilters';

describe('range packing', () => {
  it('packs both ends and stores an empty range as ""', () => {
    expect(encodeRange('10', '20')).toBe('10~20');
    expect(encodeRange(' 5 ', '')).toBe('5~');
    expect(encodeRange('', '')).toBe('');
    expect(decodeRange('10~20')).toEqual({ min: '10', max: '20' });
    expect(decodeRange('~7')).toEqual({ min: '', max: '7' });
    expect(decodeRange('')).toEqual({ min: '', max: '' });
  });

  it('treats "" and "~" as inactive', () => {
    expect(isFilterActive('')).toBe(false);
    expect(isFilterActive('~')).toBe(false);
    expect(isFilterActive('1~')).toBe(true);
    expect(countActiveFilters({ a: '', b: 'x', c: '~3' })).toBe(2);
  });
});

describe('rangeMatches', () => {
  it('is inclusive at both ends', () => {
    expect(rangeMatches('10~20', 10)).toBe(true);
    expect(rangeMatches('10~20', 20)).toBe(true);
    expect(rangeMatches('10~20', 20.01)).toBe(false);
  });
  it('supports one open end and swaps a reversed range', () => {
    expect(rangeMatches('50~', 49)).toBe(false);
    expect(rangeMatches('~50', 49)).toBe(true);
    expect(rangeMatches('20~10', 15)).toBe(true);
  });
  it('drops rows with no value once a bound is set', () => {
    expect(rangeMatches('0~', null)).toBe(false);
    expect(rangeMatches('', null)).toBe(true);
  });
});

describe('dates', () => {
  it('keeps a bare date and takes the local day of a timestamp', () => {
    expect(calendarDayOf('2026-03-05')).toBe('2026-03-05');
    const ts = new Date(2026, 2, 5, 23, 30).toISOString();
    expect(calendarDayOf(ts)).toBe('2026-03-05');
    expect(calendarDayOf('not a date')).toBeNull();
    expect(calendarDayOf(null)).toBeNull();
  });
  it('filters on calendar days, inclusive', () => {
    expect(dateRangeMatches('2026-01-01~2026-01-31', '2026-01-31')).toBe(true);
    expect(dateRangeMatches('2026-01-01~2026-01-31', '2026-02-01')).toBe(false);
    expect(dateRangeMatches('2026-02-01~', '2026-01-31')).toBe(false);
    expect(dateRangeMatches('~2026-02-01', null)).toBe(false);
  });
});

describe('text and select', () => {
  it('text is a case-insensitive contains', () => {
    expect(textFilterMatches('stp', 'Patna STP Phase II')).toBe(true);
    expect(textFilterMatches('', null)).toBe(true);
    expect(textFilterMatches('x', null)).toBe(false);
  });
  it('select is exact, with blanks matching the blank label', () => {
    expect(selectFilterMatches('High', 'High')).toBe(true);
    expect(selectFilterMatches('High', 'Highest')).toBe(false);
    expect(selectFilterMatches('N/A', null, 'N/A')).toBe(true);
  });
});

interface Row {
  name: string;
  status: string | null;
  amount: number | null;
}
const ROWS: Row[] = [
  { name: 'Alpha', status: 'Delayed', amount: 120 },
  { name: 'Bravo', status: 'In Progress', amount: 40 },
  { name: 'Charlie', status: null, amount: 75 },
  { name: 'Delta', status: 'Delayed', amount: null },
];
const SPECS: Record<string, ColumnFilterSpec<Row>> = {
  name: { kind: 'text', value: (r) => r.name },
  status: { kind: 'select', value: (r) => r.status, blankLabel: '—' },
  amount: { kind: 'range', value: (r) => r.amount },
};

describe('applyColumnFilters', () => {
  it('ANDs every active filter and never mutates the input', () => {
    const before = [...ROWS];
    const out = applyColumnFilters(ROWS, SPECS, { status: 'Delayed', amount: '100~' });
    expect(out.map((r) => r.name)).toEqual(['Alpha']);
    expect(ROWS).toEqual(before);
  });
  it('ignores filters with no matching column spec', () => {
    expect(applyColumnFilters(ROWS, SPECS, { hiddenColumn: 'x' })).toHaveLength(4);
  });
  it('offers the distinct values plus the blank label', () => {
    expect(selectOptionsFor(SPECS.status as Extract<ColumnFilterSpec<Row>, { kind: 'select' }>, ROWS)).toEqual([
      'Delayed',
      'In Progress',
      '—',
    ]);
  });
});
