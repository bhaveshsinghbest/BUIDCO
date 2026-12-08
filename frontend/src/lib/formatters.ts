/**
 * Government-facing number / date formatting.
 *
 * Money → ₹ prefix + Indian grouping (`8,076.62 Cr`, not `8076.62`).
 * Percentages → 1 decimal, `%` suffix; nulls display as an em-dash.
 * Dates → `05 Jul 2026` in en-IN.
 */

const inrNumber = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const inrInteger = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

const dateFmt = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

export function formatCurrencyCr(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `₹ ${inrNumber.format(value)} Cr`;
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined) return '—';
  return `${value.toFixed(digits)}%`;
}

export function formatInteger(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return inrInteger.format(value);
}

/**
 * A bare YYYY-MM-DD is a calendar date, not an instant: `new Date()` reads it
 * as UTC midnight, which shows as the previous day west of Greenwich (QA-15).
 * Build it as local midnight instead. Timestamps keep their normal meaning.
 */
export function toDisplayDate(value: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return new Date(value);
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  // Reject impossible dates (2026-02-31) instead of rolling them over.
  return date.getDate() === Number(m[3]) ? date : new Date(Number.NaN);
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = value instanceof Date ? value : toDisplayDate(value);
  if (Number.isNaN(date.getTime())) return '—';
  return dateFmt.format(date);
}

/**
 * Whole calendar days from `from` to `to`, counted on the user's own
 * calendar: a 'YYYY-MM-DD' string is that day, and a Date counts as the day
 * it falls on. The time of day does not matter, the same as the server's
 * `date - CURRENT_DATE`. (Reading the string as midnight UTC and rounding
 * made a date due tomorrow read "Expires TODAY" every evening after 17:30
 * in India — QA-35.)
 */
export function daysBetween(from: Date | string, to: Date | string = new Date()): number {
  const day = (v: Date | string): number => {
    const d = typeof v === 'string' ? toDisplayDate(v) : v;
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  };
  return Math.round((day(to) - day(from)) / 86_400_000);
}

/** Clamp a value between 0 and 100, defaulting nulls to 0. */
export function clampPct(value: number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return Math.max(0, Math.min(100, value));
}
