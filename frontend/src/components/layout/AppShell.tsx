import { useCallback, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigationType } from 'react-router-dom';
import { BUIDCO_LOGO_URI } from '../../assets/buidcoLogo';
import { markOpenPanel, openPanelOf } from '../../lib/backNavigation';
import { useAppDispatch, useAppSelector } from '../../app/hooks';
import { useLogoutMutation } from '../../app/api/authApi';
import {
  dismissMdBriefing,
  selectIsAuthenticated,
  selectShowMdBriefing,
} from '../../features/auth/authSlice';
import { useInactivityLogout } from '../../hooks/useInactivityLogout';
import { useOnNavigation } from '../../hooks/useOnNavigation';
import { MdSchemeSummaryModal } from '../md/MdSchemeSummaryModal';
import { PreTenderDashboardModal } from '../preTender/PreTenderDashboardModal';
import { TenderDashboardModal } from '../tender/TenderDashboardModal';
import { PageBackButton, SectionBackProvider } from './PageBackButton';
import { Sidebar } from './Sidebar';
import { TopNav } from './TopNav';

/** localStorage key for the desktop sidebar collapsed preference. */
const LS_SIDEBAR = 'buidco_sidebar_collapsed_v1';

function loadCollapsed(): boolean {
  try {
    return localStorage.getItem(LS_SIDEBAR) === '1';
  } catch {
    return false;
  }
}

function saveCollapsed(v: boolean): void {
  try { localStorage.setItem(LS_SIDEBAR, v ? '1' : '0'); } catch { /* quota */ }
}

export function AppShell(): JSX.Element {
  const dispatch = useAppDispatch();
  const showMdBriefing = useAppSelector(selectShowMdBriefing);
  const [collapsed, setCollapsed] = useState<boolean>(() => loadCollapsed());
  const [mobileOpen, setMobileOpen] = useState<boolean>(false);
  const [tenderOpen, setTenderOpen] = useState<boolean>(false);
  // Pre-Tender Dashboard — same docked-panel model as Tender; only one of the
  // two is open at a time, so switching between them is a single click.
  const [preTenderOpen, setPreTenderOpen] = useState<boolean>(false);
  // Opening a panel marks the current history entry with it, and closing it
  // by hand clears the mark (lib/backNavigation.ts). Leaving it open by
  // navigating away keeps the mark, so Back to this entry reopens the panel.
  const openTender = useCallback((): void => {
    setPreTenderOpen(false);
    setTenderOpen(true);
    markOpenPanel('tender');
  }, []);
  const openPreTender = useCallback((): void => {
    setTenderOpen(false);
    setPreTenderOpen(true);
    markOpenPanel('preTender');
  }, []);
  const closeTender = useCallback((): void => {
    setTenderOpen(false);
    markOpenPanel(null);
  }, []);
  const closePreTender = useCallback((): void => {
    setPreTenderOpen(false);
    markOpenPanel(null);
  }, []);
  // The dashboard panels have no route, so navigating is what dismisses them —
  // including a link to the page already underneath (Overview while on "/").
  // Otherwise the user would stay behind a panel docked over the section they
  // asked for. Closes the mobile drawer too.
  const closeOverlays = useCallback((): void => {
    setMobileOpen(false);
    setTenderOpen(false);
    setPreTenderOpen(false);
  }, []);
  useOnNavigation(closeOverlays);

  // Back (or Forward) onto an entry a panel was open on brings the panel
  // back — e.g. Back from a project's "Other Details" page opened out of the
  // Tender Dashboard returns to the dashboard, not to the page beneath it.
  // Runs after closeOverlays above, so the reopen wins. Not on first load:
  // a reload starts with the panels closed, as it always has.
  const location = useLocation();
  const navigationType = useNavigationType();
  const lastLocationKey = useRef(location.key);
  useEffect(() => {
    const from = lastLocationKey.current;
    lastLocationKey.current = location.key;
    if (from === location.key || navigationType !== 'POP') return;
    const panel = openPanelOf(location.state);
    if (panel === 'tender') openTender();
    else if (panel === 'preTender') openPreTender();
  }, [location, navigationType, openTender, openPreTender]);

  // Session ends after a full hour with no interaction — and only then.
  // Mounted here rather than in App so the timer exists exactly as long as
  // the authenticated shell does. The logout mutation revokes the refresh
  // token server-side, so the session is really gone, not just forgotten
  // by this tab.
  const authed = useAppSelector(selectIsAuthenticated);
  const [logout] = useLogoutMutation();
  const handleInactivityTimeout = useCallback((): void => {
    void logout();
  }, [logout]);
  useInactivityLogout({ enabled: authed, onTimeout: handleInactivityTimeout });

  // Publish the real top-bar height.
  //
  // The Sidebar and the Tender Dashboard both need to sit below TopNav, and
  // both hard-coded 50px — the height of its FIRST row. TopNav actually
  // renders a second, unconditional row (the universal search bar), so it is
  // ~100px. The sidebar was therefore sticking 50px too high AND sizing
  // itself 50px too tall, hanging off the bottom of the screen: on a short
  // viewport its last items sat below the fold with no way to reach them,
  // which reads exactly like a sidebar that won't scroll.
  //
  // Measured rather than re-hard-coded, because the search row's height is
  // content-driven and changes with breakpoint.
  const shellRef = useRef<HTMLDivElement | null>(null);
  const [topNavH, setTopNavH] = useState<number>(100);

  useEffect(() => {
    const header = shellRef.current?.querySelector('header');
    if (!header) return;
    const measure = (): void => setTopNavH(Math.round(header.getBoundingClientRect().height));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(header);
    return () => ro.disconnect();
  }, []);

  const toggleCollapsed = (): void => {
    setCollapsed((prev) => {
      const next = !prev;
      saveCollapsed(next);
      return next;
    });
  };

  return (
    <div
      ref={shellRef}
      className="relative min-h-screen bg-[#F4F6F9] font-sans text-[#111827]"
      // Published so full-screen overlays rendered outside the flex row (the
      // Tender Dashboard) can dock beside the sidebar instead of covering it,
      // and keep following it when it collapses. Matches Sidebar's own
      // lg:w-[64px] / lg:w-[220px].
      style={{
        '--sidebar-w': collapsed ? '64px' : '220px',
        '--topnav-h': `${topNavH}px`,
      } as React.CSSProperties}
    >
      {/* Keyboard users can jump past the header and navigation (QA-14).
          Visible only while it has focus. */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded focus:bg-[#1E3A5F] focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>
      {/* Faded BUIDCO watermark — same pattern as the reference JSX. */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 z-0 bg-[length:480px_480px] bg-center bg-no-repeat opacity-[0.08]"
        style={{ backgroundImage: `url(${BUIDCO_LOGO_URI})` }}
      />
      <div className="relative z-10 flex min-h-screen flex-col">
        <TopNav
          onOpenMobileNav={() => {
            // Below `lg` the nav is an off-canvas drawer that lives inside
            // the shell, so it cannot paint over the Tender Dashboard (a
            // sibling of the shell). Reaching for the hamburger means "I want
            // to navigate", so close the dashboard and show the drawer rather
            // than sliding it open behind the panel where nothing appears to
            // happen. On desktop the two coexist and this never fires.
            setTenderOpen(false);
            setPreTenderOpen(false);
            markOpenPanel(null);
            setMobileOpen(true);
          }}
        />
        <div className="flex flex-1">
          <Sidebar
            collapsed={collapsed}
            onToggleCollapsed={toggleCollapsed}
            mobileOpen={mobileOpen}
            onCloseMobile={() => setMobileOpen(false)}
            onOpenTenderDashboard={openTender}
            tenderOpen={tenderOpen}
            onOpenPreTenderDashboard={openPreTender}
            preTenderOpen={preTenderOpen}
          />
          <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 px-3 py-4 focus:outline-none sm:px-4 sm:py-6">
            <div className="mx-auto max-w-[1400px]">
              {/* Back on every module page except Overview, the home page
                  (bhaveshTask.md). One place, so it sits identically above
                  every page's own header; the provider lets the page under
                  it hand over its sections first (useSectionHistory). */}
              <SectionBackProvider>
                {location.pathname !== '/' ? (
                  <nav aria-label="Back" className="mb-3 flex">
                    <PageBackButton />
                  </nav>
                ) : null}
                <Outlet />
              </SectionBackProvider>
            </div>
          </main>
        </div>
      </div>
      <MdSchemeSummaryModal
        open={showMdBriefing}
        onClose={() => dispatch(dismissMdBriefing())}
      />
      <PreTenderDashboardModal
        open={preTenderOpen}
        onClose={closePreTender}
      />
      <TenderDashboardModal
        open={tenderOpen}
        onClose={closeTender}
      />
    </div>
  );
}
