import { cn } from '../../lib/utils';
import type { SortDirection } from '../../lib/tableSort';

const ACTIVE = '#1E3A5F';
const IDLE = '#9CA3AF';
const FAINT = '#D1D5DB';

/**
 * The small stacked-caret sort indicator used beside every sortable column
 * heading. Both carets grey = default order; the dark caret shows the current
 * direction (up = ascending, down = descending).
 *
 * It deliberately has no <title>: header filters take their accessible name
 * from the heading's text (lib/a11y.ts → nameFromColumn), and an SVG title
 * would leak into that text.
 */
export function SortIcon({ direction }: { direction: SortDirection | null }): JSX.Element {
  const up = direction === 'asc' ? ACTIVE : direction === 'desc' ? FAINT : IDLE;
  const down = direction === 'desc' ? ACTIVE : direction === 'asc' ? FAINT : IDLE;
  return (
    <svg
      viewBox="0 0 8 12"
      width="7"
      height="11"
      aria-hidden="true"
      focusable="false"
      className="shrink-0"
      data-sort-icon={direction ?? 'none'}
    >
      <path d="M4 .75 7.5 4.75H.5z" fill={up} />
      <path d="M4 11.25 .5 7.25h7z" fill={down} />
    </svg>
  );
}

/**
 * A column heading with a three-state sort control: the heading text and the
 * icon form one button, so the whole label is a comfortable tap target on
 * touch screens without making the column any wider than label + icon.
 *
 * Each click moves default → descending → ascending → default. The caller
 * keeps the state (hooks/useTableSort.ts) and should also set `aria-sort` on
 * the surrounding <th> (lib/tableSort.ts → ariaSortOf).
 *
 * Buttons don't inherit `text-transform` (Tailwind preflight resets it), so a
 * header whose label used to sit in a plain <div> passes `className="uppercase"`
 * to keep looking exactly as it did.
 */
export function SortableHeading({
  label,
  direction,
  onToggle,
  className,
}: {
  label: string;
  direction: SortDirection | null;
  onToggle: () => void;
  className?: string;
}): JSX.Element {
  const state =
    direction === 'asc' ? 'sorted ascending' : direction === 'desc' ? 'sorted descending' : 'default order';
  const next =
    direction === 'desc'
      ? 'Sort ascending'
      : direction === 'asc'
        ? 'Clear sorting (restore default order)'
        : 'Sort descending';
  return (
    <button
      type="button"
      onClick={(e) => {
        // Some of these tables have clickable rows; keep the header click to itself.
        e.stopPropagation();
        onToggle();
      }}
      title={next}
      aria-label={`${label}: ${state}. ${next}.`}
      className={cn(
        'inline-flex max-w-full cursor-pointer items-center gap-1 rounded-sm align-middle',
        'hover:text-[#1E3A5F] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#1E3A5F]',
        className,
      )}
    >
      <span>{label}</span>
      <SortIcon direction={direction} />
    </button>
  );
}
