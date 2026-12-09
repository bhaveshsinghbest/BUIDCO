import { describe, expect, it } from 'vitest';
import { clampPage, pageCount, pageRange, pageStartOffset } from './pagination';

describe('pagination maths', () => {
  it('pageCount: partial and exact last pages, empty set is one page', () => {
    expect(pageCount(97, 50)).toBe(2);
    expect(pageCount(100, 50)).toBe(2);
    expect(pageCount(101, 50)).toBe(3);
    expect(pageCount(1, 50)).toBe(1);
    expect(pageCount(0, 50)).toBe(1);
    expect(pageCount(-5, 50)).toBe(1);
    expect(pageCount(10, 0)).toBe(1);
  });

  it('clampPage keeps the page inside the result set', () => {
    expect(clampPage(5, 97, 50)).toBe(1);
    expect(clampPage(-1, 97, 50)).toBe(0);
    expect(clampPage(1, 97, 50)).toBe(1);
    expect(clampPage(3, 0, 50)).toBe(0);
  });

  it('pageStartOffset is the number of rows on earlier pages', () => {
    expect(pageStartOffset(0, 50)).toBe(0);
    expect(pageStartOffset(1, 50)).toBe(50);
    expect(pageStartOffset(3, 25)).toBe(75);
  });

  it('pageRange: 1-based inclusive, short last page, empty page', () => {
    expect(pageRange(0, 50, 50)).toEqual({ from: 1, to: 50 });
    expect(pageRange(1, 50, 47)).toEqual({ from: 51, to: 97 });
    expect(pageRange(0, 50, 0)).toEqual({ from: 0, to: 0 });
  });

  it('walking every page covers each row exactly once', () => {
    for (const [total, size] of [[97, 50], [100, 50], [1, 25], [0, 25], [250, 100], [26, 25]] as const) {
      let next = 1;
      for (let p = 0; p < pageCount(total, size); p++) {
        const shown = Math.min(size, Math.max(0, total - pageStartOffset(p, size)));
        const { from, to } = pageRange(p, size, shown);
        if (shown === 0) continue;
        expect(from).toBe(next);
        next = to + 1;
      }
      expect(next - 1).toBe(total);
    }
  });
});
