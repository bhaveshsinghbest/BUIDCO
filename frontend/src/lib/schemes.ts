import type { Lookups } from '../types/api';

/**
 * Schemes that may appear in filters and pickers outside the Tender
 * Dashboard.
 *
 * A Tender-Dashboard-only scheme (MMSVY, backend drizzle/0022) has its
 * projects excluded from every portfolio list and summary, so offering it as
 * a filter anywhere else would only ever return an empty result.
 */
export function portfolioSchemes(lookups: Lookups | undefined): Lookups['schemes'] {
  return (lookups?.schemes ?? []).filter((s) => !s.tenderDashboardOnly);
}
