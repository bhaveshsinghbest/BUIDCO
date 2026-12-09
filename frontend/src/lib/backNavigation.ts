/**
 * Helpers for the Back button (bhaveshTask.md — Back button across all
 * modules). The button itself is components/layout/PageBackButton.tsx; the
 * per-module "previous section" memory is hooks/useSectionHistory.ts.
 */

/**
 * True when the previous browser-history entry belongs to this app, so
 * `navigate(-1)` lands on the page the user came from. React Router stores the
 * entry's position as `idx` in `history.state`; 0 means this is the first page
 * of the visit (opened from a bookmark, a typed address, or after sign-in,
 * which replaces the login page), and going back would leave the dashboard.
 */
export function canGoBackInApp(): boolean {
  const state: unknown = window.history.state;
  if (!state || typeof state !== 'object') return false;
  const idx = (state as { idx?: unknown }).idx;
  return typeof idx === 'number' && idx > 0;
}

/**
 * Where Back goes when there is no earlier page in this visit: the parent of
 * the current page, else Overview (the dashboard's home page).
 */
export function backFallback(pathname: string): string {
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] === 'projects' && parts[1]) return '/projects';
  if (parts[0] === 'input-sheet') return parts[1] ? `/projects/${parts[1]}` : '/projects';
  return '/';
}

/**
 * The Tender and Pre-Tender dashboards are panels without a route of their
 * own. While one is open, the current history entry is marked with it, so that
 * coming back to this entry later — Back from a page reached out of the panel,
 * e.g. a project's "Other Details" — opens the panel again instead of leaving
 * the user on the page that was underneath it.
 *
 * The mark lives in the entry's own state (React Router keeps the app's state
 * under `usr`, next to its `key` and `idx`, which are left untouched), and is
 * written with replaceState, which is not a navigation: nothing re-renders and
 * nothing else in the app sees it until the user returns to this entry.
 */
export type DashboardPanel = 'tender' | 'preTender';

const PANEL_KEY = 'openPanel';

export function markOpenPanel(panel: DashboardPanel | null): void {
  try {
    const raw: unknown = window.history.state;
    const state = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const usr: Record<string, unknown> =
      state.usr && typeof state.usr === 'object' ? { ...(state.usr as Record<string, unknown>) } : {};
    if (openPanelOf(usr) === panel) return; // already recorded
    if (panel) usr[PANEL_KEY] = panel;
    else delete usr[PANEL_KEY];
    window.history.replaceState({ ...state, usr: Object.keys(usr).length > 0 ? usr : null }, '');
  } catch {
    // History not writable (sandboxed frame): the panel just isn't restored.
  }
}

/** The panel recorded on a location's state by markOpenPanel, if any. */
export function openPanelOf(locationState: unknown): DashboardPanel | null {
  if (!locationState || typeof locationState !== 'object') return null;
  const panel = (locationState as Record<string, unknown>)[PANEL_KEY];
  return panel === 'tender' || panel === 'preTender' ? panel : null;
}
