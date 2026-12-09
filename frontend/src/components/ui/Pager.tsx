import { PAGE_SIZE_OPTIONS, pageCount, pageRange } from '../../lib/pagination';
import { Button } from './button';

interface PagerProps {
  /** 0-based index of the page on screen. */
  page: number;
  pageSize: number;
  /** Rows across every page (server total). */
  total: number;
  /** Rows actually on this page — fewer than `pageSize` on the last page. */
  shown: number;
  onPageChange: (page: number) => void;
  /** Omit to hide the rows-per-page selector (tables with a fixed size). */
  onPageSizeChange?: (size: number) => void;
  /** Disables the controls while a page is loading so a click can't race the fetch. */
  busy?: boolean;
  /** Plural noun for the status line, e.g. "projects". */
  noun?: string;
}

/**
 * First / Previous / Next / Last, "Page X of Y", "Showing 51–97 of 97" and an
 * optional rows-per-page selector. Presentation only: the page owner holds the
 * page index, so the same control serves offset- and total-aware tables.
 */
export function Pager({
  page,
  pageSize,
  total,
  shown,
  onPageChange,
  onPageSizeChange,
  busy = false,
  noun = 'rows',
}: PagerProps): JSX.Element {
  const lastPage = pageCount(total, pageSize) - 1;
  const { from, to } = pageRange(page, pageSize, shown);
  const atFirst = page <= 0;
  const atLast = page >= lastPage;

  return (
    <nav
      aria-label="Pagination"
      className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280]"
    >
      <span aria-live="polite" className="tabular-nums">
        {total === 0 ? (
          `No ${noun}`
        ) : (
          <>
            Showing <span className="font-semibold text-[#374151]">{from}–{to}</span> of{' '}
            <span className="font-semibold text-[#374151]">{total}</span> {noun}
          </>
        )}
        {busy ? ' · loading…' : ''}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        {onPageSizeChange ? (
          <label className="flex items-center gap-1.5">
            <span>Rows per page</span>
            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="h-8 rounded border border-[#D1D5DB] bg-white px-2 text-xs text-[#374151]"
            >
              {PAGE_SIZE_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <Button
          variant="outline"
          size="sm"
          aria-label="First page"
          disabled={atFirst || busy}
          onClick={() => onPageChange(0)}
        >
          ⏮ First
        </Button>
        <Button
          variant="outline"
          size="sm"
          aria-label="Previous page"
          disabled={atFirst || busy}
          onClick={() => onPageChange(page - 1)}
        >
          ← Previous
        </Button>
        <span className="px-1 tabular-nums">
          Page {page + 1} of {lastPage + 1}
        </span>
        <Button
          variant="outline"
          size="sm"
          aria-label="Next page"
          disabled={atLast || busy}
          onClick={() => onPageChange(page + 1)}
        >
          Next →
        </Button>
        <Button
          variant="outline"
          size="sm"
          aria-label="Last page"
          disabled={atLast || busy}
          onClick={() => onPageChange(lastPage)}
        >
          Last ⏭
        </Button>
      </div>
    </nav>
  );
}
