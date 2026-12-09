import { useContext, useMemo, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { SectionBackContext, createSectionBackRegistry } from '../../hooks/useSectionHistory';
import { backFallback, canGoBackInApp } from '../../lib/backNavigation';
import { BackButton } from '../ui/BackButton';

/** Lets pages register their sections with the page-level Back button. */
export function SectionBackProvider({ children }: { children: ReactNode }): JSX.Element {
  const registry = useMemo(() => createSectionBackRegistry(), []);
  return <SectionBackContext.Provider value={registry}>{children}</SectionBackContext.Provider>;
}

/**
 * Back for a module page (AppShell shows it on every page except Overview).
 * In order:
 *   1. the previous section of this page (useSectionHistory), if any;
 *   2. the previous page of this visit — browser-history Back, so the page
 *      comes back with its address (and the Projects filters in it) intact;
 *   3. otherwise the page's parent, or Overview — never out of the dashboard.
 */
export function PageBackButton(): JSX.Element {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const sections = useContext(SectionBackContext);

  const goBack = (): void => {
    if (sections.back()) return;
    if (canGoBackInApp()) navigate(-1);
    else navigate(backFallback(pathname));
  };

  return <BackButton onClick={goBack} title="Back to the previous section or page" testId="page-back" />;
}
