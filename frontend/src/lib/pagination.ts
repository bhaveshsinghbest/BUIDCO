/**
 * Page arithmetic shared by every paged table. Pages are 0-based inside the
 * code and 1-based on screen. Keeping the maths in one place is what stops
 * serial numbers, "showing X–Y of N" and the Last button from drifting apart
 * (the Projects register once restarted S.No. at 1 on every page).
 */

export const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;

/** How many pages `total` rows make at `size` rows a page; an empty set is still one (empty) page. */
export function pageCount(total: number, size: number): number {
  if (size <= 0) return 1;
  return Math.max(1, Math.ceil(Math.max(0, total) / size));
}

/** Keeps a page index inside 0..lastPage, e.g. after a filter shrinks the result set. */
export function clampPage(page: number, total: number, size: number): number {
  return Math.min(Math.max(0, page), pageCount(total, size) - 1);
}

/** The row offset a page starts at — also the number to add to a row's index for its serial number. */
export function pageStartOffset(page: number, size: number): number {
  return Math.max(0, page) * size;
}

/**
 * 1-based inclusive range of the rows a page shows, for "Showing 51–97 of 97".
 * `shown` is the number of rows actually on the page (the last page is short).
 */
export function pageRange(page: number, size: number, shown: number): { from: number; to: number } {
  if (shown <= 0) return { from: 0, to: 0 };
  const start = pageStartOffset(page, size);
  return { from: start + 1, to: start + shown };
}
